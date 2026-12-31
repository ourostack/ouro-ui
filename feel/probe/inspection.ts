import { OVERLAY_LAYER, SKELETON, controlsCollide, edgeEscapes, isOverlapControl, overlapOf, siblings, textCollides, textOverSkeleton, type OverlapBox, type Placed } from "../overlaps.ts";

/** A finding with a structural selector, without text or attribute values. */
export interface InspectionDetail {
  measure: string;
  index: number;
  selector: string;
  rect: { x: number; y: number; width: number; height: number };
  value: number;
  /** copyHygiene only: the rule the text broke, never the text. */
  rule?: string;
}

/** An on-demand inspection. `primary` is meaningful only in the same document. */
export interface FeelInspection {
  measures: Record<string, number>;
  unmeasured: Record<string, string>;
  details: InspectionDetail[];
  primary: number[];
  /** Structural locations of the primary controls in the same order as `primary`. */
  primaryDetails: InspectionDetail[];
  /** Opaque identity for the document that produced the snapshot. */
  document: string;
}

export interface InspectionOptions {
  /** Pass the returned inspection object directly; separator baselines are kept privately by the probe. */
  previous?: FeelInspection;
  /** The caller has just completed a drag of a separator. */
  dragged?: boolean;
  /** Pointer position after the drag, in viewport CSS pixels. */
  pointer?: { x: number; y: number };
}

const primaryIds = new WeakMap<Element, number>();
const primaryElements = new Map<number, WeakRef<Element>>();
let nextPrimaryId = 1;
const documentId = `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
const separatorSnapshots = new WeakMap<FeelInspection, Map<Element, { paint: string; hovered: boolean }>>();
const paintProperties = [
  "color", "background-color", "background-image", "border-top-color", "border-right-color",
  "border-bottom-color", "border-left-color", "border-top-style", "border-right-style",
  "border-bottom-style", "border-left-style", "border-top-width", "border-right-width",
  "border-bottom-width", "border-left-width", "box-shadow", "outline-color", "outline-style",
  "outline-width", "text-decoration-color", "text-decoration-line", "opacity", "filter", "transform",
];

function selector(element: Element): string {
  const parts: string[] = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    let position = 1;
    for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
      if (sibling.localName === node.localName) position++;
    }
    parts.push(`${node.localName}:nth-of-type(${position})`);
  }
  return parts.reverse().join(" > ");
}

function box(element: Element): InspectionDetail["rect"] {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
}

function fullyClips(rect: DOMRect, style: CSSStyleDeclaration): boolean {
  const inset = /^inset\(([^)]*)\)/.exec(style.clipPath)?.[1];
  if (inset) {
    const values = inset.split(/\s+/).slice(0, 4);
    if (values.every((value) => /^\d+(?:\.\d+)?(?:%|px)?$/.test(value))) {
      const [topValue = "0", rightValue = topValue, bottomValue = topValue, leftValue = rightValue] = values;
      const resolve = (value: string, length: number) => value.endsWith("%") ? Number.parseFloat(value) * length / 100 : Number.parseFloat(value);
      const vertical = resolve(topValue, rect.height) + resolve(bottomValue, rect.height);
      const horizontal = resolve(rightValue, rect.width) + resolve(leftValue, rect.width);
      if (vertical >= rect.height || horizontal >= rect.width) return true;
    }
  }
  return /^rect\(\s*0(?:px)?\s*,\s*0(?:px)?\s*,\s*0(?:px)?\s*,\s*0(?:px)?\s*\)$/.test(style.clip);
}

function visible(element: Element): boolean {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === "none" || style.contentVisibility === "hidden" || Number(style.opacity) === 0) return false;
    if (fullyClips(node.getBoundingClientRect(), style)) return false;
  }
  if (getComputedStyle(element).visibility !== "visible") return false;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function clippedRect(element: Element, scrollReveals = false): { left: number; right: number; top: number; bottom: number } {
  const rect = element.getBoundingClientRect();
  let left = rect.left;
  let right = rect.right;
  let top = rect.top;
  let bottom = rect.bottom;
  for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
    const style = getComputedStyle(ancestor);
    // The root's overflow is the viewport's edge, which is what an overlay is measured against, not a clip of it.
    if (!(ancestor instanceof HTMLElement) || ancestor === document.body || ancestor === document.documentElement) continue;
    const bounds = ancestor.getBoundingClientRect();
    const scrolls = (overflow: string, scrollSize: number, clientSize: number) => scrollReveals && /^(auto|scroll)$/.test(overflow) && scrollSize > clientSize;
    if (/(hidden|clip|auto|scroll)/.test(style.overflowX) && !scrolls(style.overflowX, ancestor.scrollWidth, ancestor.clientWidth)) {
      left = Math.max(left, bounds.left + ancestor.clientLeft);
      right = Math.min(right, bounds.left + ancestor.clientLeft + ancestor.clientWidth);
    }
    if (/(hidden|clip|auto|scroll)/.test(style.overflowY) && !scrolls(style.overflowY, ancestor.scrollHeight, ancestor.clientHeight)) {
      top = Math.max(top, bounds.top + ancestor.clientTop);
      bottom = Math.min(bottom, bounds.top + ancestor.clientTop + ancestor.clientHeight);
    }
  }
  return { left, right, top, bottom };
}

// A divider can be the border of the pane beside the handle: the line is drawn where the handle sits, so it is not invisible.
function neighbourDrawsEdge(separator: Element, surface: number[]): boolean {
  const at = separator.getBoundingClientRect();
  const vertical = at.height >= at.width;
  const scope = separator.parentElement;
  if (!scope) return false;
  const near = (a: number, b: number) => Math.abs(a - b) <= 1.5;
  return [scope, ...scope.querySelectorAll("*")].some((node) => {
    if (node === separator || separator.contains(node) || !visible(node)) return false;
    const box = node.getBoundingClientRect();
    const overlap = vertical
      ? Math.min(box.bottom, at.bottom) - Math.max(box.top, at.top)
      : Math.min(box.right, at.right) - Math.max(box.left, at.left);
    if (overlap < (vertical ? at.height : at.width) / 2) return false;
    const style = getComputedStyle(node);
    const sides = vertical
      ? [["left", near(box.left, at.right)], ["right", near(box.right, at.left)]]
      : [["top", near(box.top, at.bottom)], ["bottom", near(box.bottom, at.top)]];
    return sides.some(([side, touching]) => {
      if (!touching) return false;
      const width = Number.parseFloat(style.getPropertyValue(`border-${side}-width`));
      const color = rgba(style.getPropertyValue(`border-${side}-color`));
      return width > 0 && style.getPropertyValue(`border-${side}-style`) !== "none" && color?.[3] === 1 && !sameColor(color, surface);
    });
  });
}

function onScreen(element: Element, scrollReveals = false): boolean {
  if (!visible(element)) return false;
  const rect = clippedRect(element, scrollReveals);
  return Math.min(innerWidth, rect.right) > Math.max(0, rect.left) &&
    Math.min(innerHeight, rect.bottom) > Math.max(0, rect.top);
}

/** A box cut to what its clipping ancestors and the viewport show, or null when none of it is shown. */
function shownBox(rect: { left: number; right: number; top: number; bottom: number }, clip: { left: number; right: number; top: number; bottom: number }): OverlapBox | null {
  const left = Math.max(rect.left, clip.left, 0);
  const top = Math.max(rect.top, clip.top, 0);
  const right = Math.min(rect.right, clip.right, innerWidth);
  const bottom = Math.min(rect.bottom, clip.bottom, innerHeight);
  return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}

type Clip = { left: number; right: number; top: number; bottom: number };

/**
 * The visible controls, text line boxes and loading skeleton bones on screen, each with its overlay and fixed layer, for
 * the overlap checks.
 * What each ancestor hides, clips and fixes is read once and shared by everything inside it, as visible() and
 * clippedRect() would find it one element at a time.
 */
function placed(): { controls: Placed[]; lines: Placed[]; skeletons: Placed[] } {
  const controls: Placed[] = [];
  const skeletons: Placed[] = [];
  const lines: Placed[] = [];
  const everything: Clip = { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity };
  const chains = new Map<Element, { shown: boolean; clip: Clip; fixed: Element | null }>();
  // Whether the element and every ancestor draw at all, the clip its overflow puts on what is inside it, and its fixed box.
  const chain = (node: Element): { shown: boolean; clip: Clip; fixed: Element | null } => {
    const known = chains.get(node);
    if (known) return known;
    const up = node.parentElement ? chain(node.parentElement) : { shown: true, clip: everything, fixed: null };
    const style = getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    const shown = up.shown && style.display !== "none" && style.contentVisibility !== "hidden" && Number(style.opacity) !== 0 && !fullyClips(rect, style);
    let clip = up.clip;
    if (node instanceof HTMLElement && node !== document.body && node !== document.documentElement) {
      const clipsX = /(hidden|clip|auto|scroll)/.test(style.overflowX);
      const clipsY = /(hidden|clip|auto|scroll)/.test(style.overflowY);
      if (clipsX || clipsY) {
        clip = {
          left: clipsX ? Math.max(clip.left, rect.left + node.clientLeft) : clip.left,
          right: clipsX ? Math.min(clip.right, rect.left + node.clientLeft + node.clientWidth) : clip.right,
          top: clipsY ? Math.max(clip.top, rect.top + node.clientTop) : clip.top,
          bottom: clipsY ? Math.min(clip.bottom, rect.top + node.clientTop + node.clientHeight) : clip.bottom,
        };
      }
    }
    const result = { shown, clip, fixed: style.position === "fixed" ? node : up.fixed };
    chains.set(node, result);
    return result;
  };
  for (const element of document.body.querySelectorAll("*")) {
    if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(element.tagName)) continue;
    const control = isOverlapControl(element);
    const texts = /^(TEXTAREA|INPUT|SELECT|OPTION)$/.test(element.tagName) ? [] : [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
    const bone = element.matches(SKELETON);
    if (!control && !bone && !texts.length) continue;
    const own = chain(element);
    if (!own.shown || getComputedStyle(element).visibility !== "visible") continue;
    const layer = { overlay: element.closest(OVERLAY_LAYER), fixed: own.fixed };
    const clip = element.parentElement ? chain(element.parentElement).clip : everything;
    if (control || bone) {
      const shown = shownBox(element.getBoundingClientRect(), clip);
      if (shown && control) controls.push({ element, box: shown, ...layer });
      if (shown && bone) skeletons.push({ element, box: shown, ...layer });
    }
    for (const text of texts) {
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const line of range.getClientRects()) {
        // A text element's own overflow clips its own lines, as an ellipsis does.
        const shown = shownBox(line, own.clip);
        if (shown) lines.push({ element, box: shown, ...layer });
      }
    }
  }
  return { controls, lines, skeletons };
}

/**
 * The rules an app opts copy into with data-ouro-feel-copy (a space-separated list of these names, or none for all):
 * machine identifiers, Markdown no one rendered, and placeholders no one filled, in words written for people.
 */
const COPY_RULES: Readonly<Record<string, RegExp>> = {
  // A colon-separated address with a numeric type (8:orgid:…, 29:…) or a GUID.
  "protocol-id": /\b\d{1,3}:[a-z]+:[\w.-]{4,}|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
  // Strong or emphasis markers, a link's [text](, a heading's # at the start, or a code span's backticks.
  "unrendered-markdown": /\*\*\S[^*]*\*\*|__\S[^_]*__|\[[^\]\n]+\]\(|^\s*#{1,6}\s|`[^`\n]+`/,
  // A template's {name} or {{name}}, a printf %s, or a value a script printed by mistake.
  placeholder: /\{\{?\s*[\w.]+\s*\}\}?|%[sdif]\b|\[object Object\]|\b(?:undefined|NaN)\b/,
};
// Where copy is code, an example of syntax, or what the person typed: never judged.
const NOT_COPY = 'code, pre, kbd, samp, textarea, input, select, [contenteditable]:not([contenteditable="false"]), [data-ouro-feel-copy="off"]';

/** A line box with area inside the viewport; a line no content box clips but the page never shows is not a cut. */
function lineShown(line: DOMRect): boolean {
  return line.width > 0 && line.height > 0 &&
    Math.min(line.right, innerWidth) > Math.max(line.left, 0) &&
    Math.min(line.bottom, innerHeight) > Math.max(line.top, 0);
}

function separatorPaint(element: Element): string {
  const surfaces: string[] = [];
  for (const node of [element, ...element.querySelectorAll("*")]) {
    for (const target of [node, "::before", "::after"] as const) {
      const style = getComputedStyle(node, typeof target === "string" ? target : undefined);
      surfaces.push(paintProperties.map((property) => style.getPropertyValue(property)).join("|"));
    }
  }
  return surfaces.join(";");
}

function rgba(color: string): number[] | undefined {
  const match = /^rgba?\(\s*([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/.exec(color);
  if (!match) return undefined;
  return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? 1 : Number(match[4])];
}

/** A solid opaque background, without guessing about images or translucent layers. */
function background(element: Element | null): number[] | undefined {
  for (let node = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.backgroundImage !== "none" || Number(style.opacity) < 1) return undefined;
    const color = rgba(style.backgroundColor);
    if (!color) return undefined;
    if (color[3] === 1) return color;
    if (color[3] !== 0) return undefined;
  }
  return undefined;
}

function sameColor(a: number[], b: number[]): boolean {
  return a.slice(0, 3).every((value, index) => value === b[index]);
}

/** Read the rendered scene once. No observer, animation frame, or page data is retained. */
export function inspect(options: InspectionOptions = {}): FeelInspection {
  const result: FeelInspection = { measures: {}, unmeasured: {}, details: [], primary: [], primaryDetails: [], document: documentId };
  const currentSeparators = new Map<Element, { paint: string; hovered: boolean }>();
  const count = (name: string) => { result.measures[name] = 0; };
  const unknown = (name: string, reason: string) => { delete result.measures[name]; result.unmeasured[name] = reason; };
  const found = (name: string, element: Element, index: number, value = 1) => {
    if (result.measures[name] !== undefined) result.measures[name]!++;
    result.details.push({ measure: name, index, selector: selector(element), rect: box(element), value });
  };
  const overlays = [...document.querySelectorAll('[role="menu"], [role="listbox"], [role="dialog"], [popover]')];
  count("offscreenOverlays");
  overlays.forEach((element, index) => {
    if (!visible(element)) return;
    const clipped = clippedRect(element);
    if (clipped.right <= clipped.left || clipped.bottom <= clipped.top) return;
    const overflow = Math.max(0, -clipped.left, -clipped.top, clipped.right - innerWidth, clipped.bottom - innerHeight);
    if (overflow > 0) found("offscreenOverlays", element, index, overflow);
  });

  count("clippedTextLines");
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let text: Node | null;
  let textIndex = 0;
  while ((text = walker.nextNode())) {
    const parent = text.parentElement;
    if (!parent || !text.textContent?.trim() || !onScreen(parent) || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(parent.tagName)) continue;
    const index = textIndex++;
    const range = document.createRange();
    range.selectNodeContents(text);
    const lines = [...range.getClientRects()].filter(lineShown);
    let clipped = false;
    const scrollable: { x: [number, number] | null; y: [number, number] | null } = { x: null, y: null };
    for (let ancestor: Element | null = parent; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      if (!(ancestor instanceof HTMLElement)) continue;
      if (!/(hidden|clip|auto|scroll)/.test(style.overflowX) && !/(hidden|clip|auto|scroll)/.test(style.overflowY)) continue;
      const bounds = ancestor.getBoundingClientRect();
      const left = bounds.left + ancestor.clientLeft;
      const right = left + ancestor.clientWidth;
      const top = bounds.top + ancestor.clientTop;
      const bottom = top + ancestor.clientHeight;
      const verticalWriting = /^(vertical|sideways)/.test(style.writingMode);
      let sameLineContainer = true;
      for (let node: Element | null = parent; node && node !== ancestor; node = node.parentElement) {
        if (getComputedStyle(node).display !== "inline") sameLineContainer = false;
      }
      const ellipsis = style.textOverflow.includes("ellipsis") && sameLineContainer &&
        style.display !== "inline";
      // Newer WebKit also computes line-clamp from -webkit-line-clamp, with this value for continue, even on a block it does not clamp.
      const legacyClamp = style.getPropertyValue("continue") === "-webkit-legacy";
      const clamp = (!legacyClamp && Number.parseInt(style.getPropertyValue("line-clamp"), 10) > 0) ||
        (Number.parseInt(style.getPropertyValue("-webkit-line-clamp"), 10) > 0 &&
          (style.display.includes("box") || style.display === "flow-root") && style.getPropertyValue("-webkit-box-orient") === "vertical");
      const intentionallyHandled = (axis: "x" | "y") =>
        (ellipsis && (axis === "y") === verticalWriting) ||
        (clamp && (axis === "x") === verticalWriting);
      const cut = (line: DOMRect, axis: "x" | "y") => {
        const overflow = axis === "x" ? style.overflowX : style.overflowY;
        if (!/(hidden|clip|auto|scroll)/.test(overflow)) return false;
        const start = axis === "x" ? line.left : line.top;
        const end = axis === "x" ? line.right : line.bottom;
        const min = axis === "x" ? left : top;
        const max = axis === "x" ? right : bottom;
        if (start >= min && end <= max) return false;
        // An outer clip, such as a scroll-locked root or a sheet's window, does not cut text an inner scroller reveals inside it.
        const reach = scrollable[axis];
        if (reach && reach[0] >= min && reach[1] <= max) return false;
        if (intentionallyHandled(axis)) return false;
        const clientSize = axis === "x" ? ancestor.clientWidth : ancestor.clientHeight;
        const scrollSize = axis === "x" ? ancestor.scrollWidth : ancestor.scrollHeight;
        const inlineAxis = (axis === "y") === verticalWriting;
        if (/^(auto|scroll)$/.test(overflow) && scrollSize > clientSize) {
          const offset = axis === "x" ? ancestor.scrollLeft : ancestor.scrollTop;
          const reverse = axis === "x"
            ? verticalWriting ? style.writingMode.endsWith("-rl") : style.direction === "rtl"
            : verticalWriting && style.direction === "rtl";
          const towardStart = reverse ? offset + scrollSize - clientSize : offset;
          const towardEnd = reverse ? -offset : scrollSize - clientSize - offset;
          const revealStart = start >= min || (inlineAxis ? towardStart > 0 : towardStart >= min - start);
          const revealEnd = end <= max || (inlineAxis ? towardEnd > 0 : towardEnd >= end - max);
          if (revealStart && revealEnd && (inlineAxis || end - start <= clientSize)) return false;
        }
        return true;
      };
      if (lines.some((line) => line.width > 0 && line.height > 0 && (
        cut(line, "x") || cut(line, "y")
      ))) {
        clipped = true;
        break;
      }
      if (!scrollable.x && /^(auto|scroll)$/.test(style.overflowX) && ancestor.scrollWidth > ancestor.clientWidth) scrollable.x = [left, right];
      if (!scrollable.y && /^(auto|scroll)$/.test(style.overflowY) && ancestor.scrollHeight > ancestor.clientHeight) scrollable.y = [top, bottom];
    }
    if (clipped) found("clippedTextLines", parent, index);
  }

  // Text over a sibling control, and two sibling controls over each other (feel/overlaps.ts, as layoutStability() judges them).
  const { controls, lines, skeletons } = placed();
  const pairs = { text: false, control: false };
  count("textControlCollisions");
  count("controlOverlaps");
  const seen = { text: new Set<Element>(), control: new Set<Element>() };
  controls.forEach((control, index) => {
    for (const line of lines) {
      // Boxes first, which is cheap; the DOM is asked only about boxes that overlap, and once to know a pair was seen.
      if ((pairs.text && !overlapOf(line.box, control.box)) || !siblings(line, control)) continue;
      pairs.text = true;
      const overlap = textCollides(line, control);
      if (overlap && !seen.text.has(line.element)) {
        seen.text.add(line.element);
        found("textControlCollisions", line.element, index, Math.min(overlap.width, overlap.height));
      }
    }
    for (const other of controls.slice(index + 1)) {
      if ((pairs.control && !overlapOf(control.box, other.box)) || !siblings(control, other)) continue;
      pairs.control = true;
      const overlap = controlsCollide(control, other);
      // The later control in document order is the one that moved onto the other.
      const later = control.element.compareDocumentPosition(other.element) & Node.DOCUMENT_POSITION_FOLLOWING ? other.element : control.element;
      if (overlap && !seen.control.has(later)) {
        seen.control.add(later);
        found("controlOverlaps", later, index, Math.min(overlap.width, overlap.height));
      }
    }
  });
  if (!pairs.text) unknown("textControlCollisions", "no visible text line box and sibling interactive control were seen together");
  if (!pairs.control) unknown("controlOverlaps", "no two visible sibling interactive controls were seen together");

  // Words on a loading skeleton, which already says the screen is loading (feel/overlaps.ts).
  count("textOverSkeleton");
  const onBones = new Set<Element>();
  lines.forEach((line, index) => {
    if (onBones.has(line.element)) return;
    const over = textOverSkeleton(line, skeletons);
    if (!over) return;
    onBones.add(line.element);
    found("textOverSkeleton", line.element, index, Math.min(over.overlap.width, over.overlap.height));
  });
  if (!skeletons.length || !lines.length) unknown("textOverSkeleton", "no visible text line was seen with a loading skeleton");

  // Controls and text lines that run past the edge their container draws, where it doesn't clip them.
  count("containerEdgeEscapes");
  const edges = edgeEscapes([...controls, ...lines], new Set(lines));
  const escaped = new Set<Element>();
  edges.escapes.forEach(({ item, px }, index) => {
    if (escaped.has(item.element)) return;
    escaped.add(item.element);
    found("containerEdgeEscapes", item.element, index, px);
  });
  if (!edges.framed) unknown("containerEdgeEscapes", "no visible control or text line was seen inside a box that draws an edge");

  const separators = [...document.querySelectorAll('[role="separator"]')].filter((element) => onScreen(element));
  count("invisibleSeparators");
  let unknownPaint = false;
  separators.forEach((element, index) => {
    currentSeparators.set(element, { paint: separatorPaint(element), hovered: element.matches(":hover") });
    const style = getComputedStyle(element);
    const surface = background(element.parentElement);
    const paint = background(element);
    if (!surface || !paint || style.backgroundImage !== "none") { unknownPaint = true; return; }
    let distinct = !sameColor(paint, surface);
    for (const part of [element, ...element.querySelectorAll("*")]) {
      if (!visible(part)) continue;
      const partStyle = getComputedStyle(part);
      const partPaint = background(part);
      if (!partPaint || partStyle.boxShadow !== "none" || partStyle.filter !== "none") { unknownPaint = true; continue; }
      if (!sameColor(partPaint, surface)) distinct = true;
      if (["top", "right", "bottom", "left"].some((side) => {
        const width = Number.parseFloat(partStyle.getPropertyValue(`border-${side}-width`));
        const color = rgba(partStyle.getPropertyValue(`border-${side}-color`));
        return width > 0 && color?.[3] === 1 && !sameColor(color, surface);
      })) distinct = true;
    }
    if (!distinct && neighbourDrawsEdge(element, surface)) distinct = true;
    if (!distinct) found("invisibleSeparators", element, index);
  });
  if (unknownPaint) unknown("invisibleSeparators", "a separator's paint or background is not a solid opaque color");

  if (!options.dragged) unknown("stuckSeparatorHover", "no completed separator drag was supplied");
  else if (!separators.length) unknown("stuckSeparatorHover", "no visible separator was found after the drag");
  else if (!options.pointer) unknown("stuckSeparatorHover", "the pointer position after the drag was not supplied");
  else if (!options.previous) unknown("stuckSeparatorHover", "no resting inspection was supplied for comparison");
  else if (options.previous.document !== documentId) unknown("stuckSeparatorHover", "the resting inspection belongs to another document");
  else {
    const restingSeparators = separatorSnapshots.get(options.previous);
    if (!restingSeparators) {
      unknown("stuckSeparatorHover", "the resting inspection has no separator paint snapshot");
    } else {
      let unmatched = false;
      let hoveredBaseline = false;
      count("stuckSeparatorHover");
      const pointer = options.pointer;
      separators.forEach((element, index) => {
        const resting = restingSeparators.get(element);
        if (!resting) {
          unmatched = true;
          return;
        }
        if (resting.hovered) {
          hoveredBaseline = true;
          return;
        }
        const rect = element.getBoundingClientRect();
        const outside = pointer.x < rect.left || pointer.x >= rect.right || pointer.y < rect.top || pointer.y >= rect.bottom;
        if (outside && resting.paint !== currentSeparators.get(element)?.paint) found("stuckSeparatorHover", element, index);
      });
      if ([...restingSeparators.keys()].some((element) => !currentSeparators.has(element))) unmatched = true;
      if (hoveredBaseline) unknown("stuckSeparatorHover", "a separator was already hovered in the resting inspection");
      else if (unmatched) unknown("stuckSeparatorHover", "a visible separator was not present in the resting inspection");
    }
  }
  separatorSnapshots.set(result, currentSeparators);

  const primary = [...document.querySelectorAll("[data-ouro-feel-primary]")];
  for (const [index, element] of primary.filter((element) => onScreen(element)).entries()) {
    if (!primaryIds.has(element)) primaryIds.set(element, nextPrimaryId++);
    const id = primaryIds.get(element)!;
    primaryElements.set(id, new WeakRef(element));
    result.primary.push(id);
    result.primaryDetails.push({ measure: "disappearedPrimaryControls", index, selector: selector(element), rect: box(element), value: 1 });
  }
  if (!options.previous) unknown("disappearedPrimaryControls", "no earlier inspection was supplied");
  else if (options.previous.document !== documentId) unknown("disappearedPrimaryControls", "the earlier inspection belongs to another document");
  else if (!options.previous.primary.length) unknown("disappearedPrimaryControls", "the earlier inspection had no visible marked primary controls");
  else {
    const missing = options.previous.primary.filter((id) => !result.primary.includes(id)).filter((id) => {
      const element = primaryElements.get(id)?.deref();
      // Still attached and shown, only scrolled out of a scroller that can bring it back: reachable, not lost.
      return !(element?.isConnected && onScreen(element, true));
    });
    const added = result.primary.some((id) => !options.previous!.primary.includes(id));
    if (missing.length && added) unknown("disappearedPrimaryControls", "marked controls were replaced or added, so their identities cannot be compared");
    else if (missing.some((id) => !options.previous!.primaryDetails?.[options.previous!.primary.indexOf(id)])) unknown("disappearedPrimaryControls", "the earlier inspection's control locations are unavailable");
    else {
      result.measures.disappearedPrimaryControls = missing.length;
      result.details.push(...missing.map((id) => options.previous!.primaryDetails[options.previous!.primary.indexOf(id)]!));
    }
  }

  // Copy an app marks as written for people, judged by the rules it names; the report names the rule, never the text.
  const surfaces = [...document.querySelectorAll("[data-ouro-feel-copy]")].filter((element) => element.getAttribute("data-ouro-feel-copy") !== "off" && visible(element));
  if (!surfaces.length) unknown("copyHygiene", "no visible surface marked data-ouro-feel-copy was found");
  else {
    count("copyHygiene");
    const judged = new Set<string>();
    let copyIndex = 0;
    for (const surface of surfaces) {
      const named = (surface.getAttribute("data-ouro-feel-copy") ?? "").split(/\s+/).filter((name) => name in COPY_RULES);
      const rules = named.length ? named : Object.keys(COPY_RULES);
      const texts = document.createTreeWalker(surface, NodeFilter.SHOW_TEXT);
      for (let node = texts.nextNode(); node; node = texts.nextNode()) {
        const parent = node.parentElement;
        // Each text is judged by the surface nearest it, once, and only where it is copy someone sees.
        if (!parent || parent.closest("[data-ouro-feel-copy]") !== surface || parent.closest(NOT_COPY) || !node.textContent?.trim() || !visible(parent)) continue;
        for (const rule of rules) {
          if (!COPY_RULES[rule]!.test(node.textContent)) continue;
          const key = `${selector(parent)} ${rule}`;
          if (judged.has(key)) continue;
          judged.add(key);
          result.measures.copyHygiene!++;
          result.details.push({ measure: "copyHygiene", index: copyIndex++, selector: selector(parent), rect: box(parent), value: 1, rule });
        }
      }
    }
  }

  const counts = [...document.querySelectorAll("[data-ouro-feel-count]")].filter(visible);
  if (!counts.length) unknown("unformattedLargeCounts", "no visible marked count was found");
  else {
    count("unformattedLargeCounts");
    counts.forEach((element, index) => {
      if (/(?:^|[^\p{N}])\p{N}{4,}(?:$|[^\p{N}])/u.test(element.textContent ?? "")) found("unformattedLargeCounts", element, index);
    });
  }
  return result;
}
