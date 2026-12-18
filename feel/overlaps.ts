// What layoutStability() and inspect() share when they judge overlap: which elements are interactive controls, which
// layer an element sits in, and whether a text line or a control overlaps a sibling control on screen. One judgement,
// so the two report the same findings for the same page.

export interface OverlapBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** An element on screen: its visible box, the overlay layer it is in (a menu, a dialog) and the fixed box it is in. */
export interface Placed {
  element: Element;
  box: OverlapBox;
  overlay: Element | null;
  fixed: Element | null;
}

/** Overlaps of this many CSS px or less, in either dimension, are touching edges, not a collision. */
export const OVERLAP_PX = 1;
export const INTERACTIVE_CONTROL = 'button, [role="button"], input, select, [data-ouro-control]';
const LEAF_CONTROL = 'button, [role="button"], [role="tab"], [role="option"], [role="switch"], [role="checkbox"], [role="radio"], [role="menuitem"], input, select, textarea, a[href]';
const CONTAINER_WIDGET = 'article, [role="grid"], [role="treegrid"], [role="listbox"], [role="tree"], [role="feed"], [role="tablist"], [role="toolbar"], [role="radiogroup"]';
export const OVERLAY_LAYER = 'dialog, [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="tooltip"], [popover], [data-ouro$="-portal"], [data-ouro="toast"], [data-ouro="toaster"]';
const FIELD_CONTROL = 'textarea, [contenteditable], [role="textbox"], [role="combobox"], [data-ouro-composer-editor]';

/** Whether an element is an interactive control the overlap checks judge: not a container widget, nor allowed to overlap. */
export function isOverlapControl(element: Element): boolean {
  return element.matches(INTERACTIVE_CONTROL) && !(element.matches(CONTAINER_WIDGET) && !element.matches(LEAF_CONTROL)) && !element.closest('[data-ouro-allow~="overlap"]');
}

/** The part two boxes share, when it is more than OVERLAP_PX in both dimensions. */
export function overlapOf(a: OverlapBox, b: OverlapBox): OverlapBox | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > OVERLAP_PX && height > OVERLAP_PX ? { x, y, width, height } : null;
}

/** A computed color's alpha: 0 for transparent, rgba()'s fourth value, the value after a slash, else 1. */
function alphaOf(color: string): number {
  if (color === "transparent" || color === "") return 0;
  const alpha = /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)(%?)\s*\)$/.exec(color) ?? /\/\s*([\d.]+)(%?)\s*\)$/.exec(color);
  return alpha ? Number(alpha[1]) / (alpha[2] ? 100 : 1) : 1;
}

/**
 * Whether `over` is drawn over `under` on purpose where they meet: a positioned layer around `over`, from `from` up,
 * that doesn't hold `under`, is topmost at the middle of the overlap and is painted there, by itself or by an opaque (or
 * blurred) element inside it from `from` up, as a popover panel is, or a floating pill in a positioned row that paints
 * nothing itself.
 */
function drawnOver(over: Element, from: Element | null, under: Element, overlap: OverlapBox): boolean {
  const top = document.elementFromPoint(overlap.x + overlap.width / 2, overlap.y + overlap.height / 2);
  if (!top) return false;
  let painted = false;
  for (let layer = from; layer; layer = layer.parentElement) {
    if (layer.contains(under) || under.contains(layer)) return false;
    const style = getComputedStyle(layer);
    if ((alphaOf(style.backgroundColor) > 0 || (style.backdropFilter && style.backdropFilter !== "none")) && layer.contains(top)) painted = true;
    if (style.position !== "absolute" && style.position !== "fixed") continue;
    if (painted && layer.contains(top) && layer.contains(over)) return true;
  }
  return false;
}

/** Whether two placed elements are siblings the checks compare: neither holds the other, and they share a layer. */
export function siblings(a: Placed, b: Placed): boolean {
  return a.element !== b.element && !a.element.contains(b.element) && !b.element.contains(a.element) && a.overlay === b.overlay && a.fixed === b.fixed;
}

/**
 * Where a visible text line (`line.element` is the element holding the text) overlaps a sibling leaf control, or null:
 * not for a region a control marks (a scroller, a carousel), which a floating label may sit over by design; not for a
 * control around or inside the text, another overlay or fixed layer, a field's own mirror text behind it, text on an
 * opaque positioned surface drawn over the control, or a control on one drawn over the text (a raised bar of a row's
 * actions).
 */
export function textCollides(line: Placed, control: Placed): OverlapBox | null {
  if (!siblings(line, control) || !control.element.matches(LEAF_CONTROL)) return null;
  if (control.element.matches(FIELD_CONTROL)) {
    const hidden = line.element.closest('[aria-hidden="true"]');
    const field = control.element.closest('[data-ouro="text-area"], [data-slot="composer-rich"], [data-ouro-composer-body]') ?? control.element.parentElement;
    if (hidden && field?.contains(hidden)) return null;
  }
  const overlap = overlapOf(line.box, control.box);
  if (!overlap || drawnOver(line.element, line.element, control.element, overlap) || drawnOver(control.element, control.element.parentElement, line.element, overlap)) return null;
  return overlap;
}

/** A loading skeleton's bone: Ouro's Skeleton, or shadcn's by its slot. */
export const SKELETON = '[data-ouro="skeleton"], [data-slot="skeleton"]';
const SKELETON_TEXT_EXEMPT = '[role="alert"], [aria-hidden="true"], [data-ouro-allow~="overlap"], [data-ouro-allow~="skeleton-overlay"]';

/** Text over a loading skeleton: where it overlaps, the bone or pane it sits on, and whether it floats over the pane. */
export interface SkeletonOverlap {
  overlap: OverlapBox;
  skeleton: Placed;
  floating: boolean;
}

/** The smallest box around every box given. */
function hull(boxes: readonly OverlapBox[]): OverlapBox {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y };
}

/**
 * Where a visible text line sits on a loading skeleton, or null. The skeleton already says the screen is loading, so
 * words over it are clutter: a line that overlaps a bone, or a line in an absolutely positioned or fixed layer floating
 * over the pane of bones (inside the box around them, even in a gap between them). Not for an error (`role="alert"`),
 * text hidden from assistive technology, text inside a bone or holding it, another overlay layer, or text or a bone
 * marked `data-ouro-allow="overlap"` or `"skeleton-overlay"`.
 */
export function textOverSkeleton(line: Placed, skeletons: readonly Placed[]): SkeletonOverlap | null {
  const text = line.element;
  if (text.closest(SKELETON_TEXT_EXEMPT) || text.closest(SKELETON)) return null;
  const bones = skeletons.filter((bone) =>
    bone.overlay === line.overlay && !bone.element.contains(text) && !text.contains(bone.element) && !bone.element.closest('[data-ouro-allow~="overlap"], [data-ouro-allow~="skeleton-overlay"]'));
  // A line's range box is its font's content area, which overhangs a tight line-height by a pixel or two; the block that
  // holds the line is where layout put it, so a heading set directly on a bone does not count as on it.
  let block: Element = text;
  while (block.parentElement && getComputedStyle(block).display.startsWith("inline")) block = block.parentElement;
  const laid = block.getBoundingClientRect();
  const top = Math.max(line.box.y, laid.top);
  const bottom = Math.min(line.box.y + line.box.height, laid.bottom);
  const box = bottom > top ? { ...line.box, y: top, height: bottom - top } : line.box;
  for (const bone of bones) {
    const overlap = overlapOf(box, bone.box);
    if (overlap) return { overlap, skeleton: bone, floating: false };
  }
  let layer: Element | null = null;
  for (let node: Element | null = text; node && node !== document.body; node = node.parentElement) {
    if (bones.some((bone) => node!.contains(bone.element))) break;
    if (/^(absolute|fixed)$/.test(getComputedStyle(node).position)) layer = node;
  }
  if (!layer) return null;
  for (let pane = layer.parentElement; pane; pane = pane.parentElement) {
    const inPane = bones.filter((bone) => pane.contains(bone.element));
    if (inPane.length === 0) continue;
    const overlap = overlapOf(box, hull(inPane.map((bone) => bone.box)));
    return overlap ? { overlap, skeleton: inPane[0]!, floating: true } : null;
  }
  return null;
}

/** Whether an element draws an edge someone sees: a border, a painted background, a shadow or a backdrop blur. */
function drawsEdge(style: CSSStyleDeclaration): boolean {
  const border = (["Top", "Right", "Bottom", "Left"] as const).some((side) =>
    Number.parseFloat(style[`border${side}Width`]) > 0 && style[`border${side}Style`] !== "none" && alphaOf(style[`border${side}Color`]) > 0);
  return border || alphaOf(style.backgroundColor) > 0 || style.boxShadow !== "none" || (Boolean(style.backdropFilter) && style.backdropFilter !== "none");
}

/** Whether one box holds the other whole, within half a CSS px. */
function holds(outer: OverlapBox, inner: OverlapBox): boolean {
  return inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5;
}

/**
 * Where two visible sibling leaf controls (buttons, fields, links, options) that each draw their box (a border, a fill,
 * a shadow) overlap part way, or null: a ghost control or a transparent hit area draws nothing where it overlaps, and
 * its words are textControlCollisions' to judge; not for a region
 * a control marks (a panel, a scroller, a carousel), which a splitter's hit area or a floating button may sit over by
 * design; not for a control wholly inside another's box, as a row's own action sits on the row; not for one around or
 * inside the other, another overlay or fixed layer, or a control on an opaque positioned surface (a panel around it,
 * not the control itself) drawn over the other.
 */
export function controlsCollide(a: Placed, b: Placed): OverlapBox | null {
  if (!siblings(a, b) || !a.element.matches(LEAF_CONTROL) || !b.element.matches(LEAF_CONTROL)) return null;
  if (holds(a.box, b.box) || holds(b.box, a.box)) return null;
  if (!drawsEdge(getComputedStyle(a.element)) || !drawsEdge(getComputedStyle(b.element))) return null;
  const overlap = overlapOf(a.box, b.box);
  if (!overlap || drawnOver(a.element, a.element.parentElement, b.element, overlap) || drawnOver(b.element, b.element.parentElement, a.element, overlap)) return null;
  return overlap;
}

/** An element that escapes the edge its container draws: how far past it, and on which side. */
export interface EdgeEscape {
  item: Placed;
  container: Element;
  px: number;
  side: "left" | "right" | "top" | "bottom";
}

/**
 * The controls and text lines that run past the edge of the box around them that draws one (a sidecar's border, a
 * card's background, a pill's own outline for its label) where that box doesn't clip them, by more than OVERLAP_PX.
 * A text line is judged against its own element first; a control that draws its own box against its parent and up (a
 * ghost control or a transparent hit area shows nothing past the edge; its words are judged as text lines). The walk stops at the
 * first box that draws an edge, and an element on the way that is absolutely or fixed positioned without one (a
 * badge hung over a corner), or transformed (moving), is not judged, nor is one marked data-ouro-allow="edge-escape".
 * `framed` counts the items that had such a box, so a scene with none is unmeasured rather than clean.
 */
export function edgeEscapes(items: readonly Placed[], texts: ReadonlySet<Placed>): { escapes: EdgeEscape[]; framed: number } {
  const escapes: EdgeEscape[] = [];
  let framed = 0;
  const containers = new Map<Element, Element | null>();
  const containerOf = (from: Element): Element | null => {
    const path: Element[] = [];
    let found: Element | null = null;
    for (let node: Element | null = from; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      const known = containers.get(node);
      if (known !== undefined) {
        found = known;
        break;
      }
      path.push(node);
      const style = getComputedStyle(node);
      if (drawsEdge(style)) {
        found = node;
        break;
      }
      if (style.position === "absolute" || style.position === "fixed" || style.transform !== "none" || style.display === "contents") break;
    }
    for (const node of path) containers.set(node, found);
    return found;
  };
  for (const item of items) {
    if (item.element.closest('[data-ouro-allow~="edge-escape"]')) continue;
    if (!texts.has(item) && !drawsEdge(getComputedStyle(item.element))) continue;
    const container = containerOf(texts.has(item) ? item.element : item.element.parentElement ?? item.element);
    if (!container) continue;
    framed++;
    const style = getComputedStyle(container);
    const edge = container.getBoundingClientRect();
    const past = [
      ["left", style.overflowX === "visible" ? edge.left - item.box.x : 0],
      ["right", style.overflowX === "visible" ? item.box.x + item.box.width - edge.right : 0],
      ["top", style.overflowY === "visible" ? edge.top - item.box.y : 0],
      ["bottom", style.overflowY === "visible" ? item.box.y + item.box.height - edge.bottom : 0],
    ] as const;
    const [side, px] = past.reduce((worst, next) => (next[1] > worst[1] ? next : worst));
    if (px > OVERLAP_PX) escapes.push({ item, container, px, side });
  }
  return { escapes, framed };
}
