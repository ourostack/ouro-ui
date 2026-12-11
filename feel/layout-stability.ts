import { moves, type Box } from "./transition-check.ts";

type LayoutPhase = "boot" | "panel-toggle" | "split";

interface LayoutDetail {
  measure: "bootGeometryJumps" | "bootScrollJumps" | "panelToggleGeometryJumps" | "splitContainerMotion" | "splitContentMotion" | "capsuleOverflows" | "restingOffPixelElements" | "subpixelShifts" | "focusRingDrops" | "scrollAffordanceMissing" | "textNudges" | "pinnedControlDrift" | "radiusSnaps";
  phase: LayoutPhase;
  element: string;
  measurement: string;
  frame: number;
  atMs: number;
  valuePx: number;
  before?: Box;
  after?: Box;
  devicePixelRatio?: number;
  physicalPosition?: number;
  /** For a cut focus ring: each clip around it, nearest first, with its box, overflow and transform. */
  clippers?: string[];
}

interface LayoutResult {
  measures: Record<string, number>;
  unmeasured?: Record<string, string>;
  details: LayoutDetail[];
}

interface LayoutWatch {
  ready(): Promise<void>;
  phase(name: LayoutPhase, scope?: Element | null): void;
  endBoot(): void;
  stop(): LayoutResult;
}

interface Hooks {
  painted(): Promise<void>;
  quietly<T>(fn: () => T): T;
}

interface Snapshot {
  boxes: Map<Element, Box>;
  /** Each boxed element's text, so a box that grew because words arrived at its end can be told from one that moved. */
  texts: Map<Element, string>;
  edges: Map<Element, Map<string, number>>;
  /** For each element with edges: the vertical translation its own and its ancestors' transforms add, and whether any of them is more than a translation. */
  shifts: Map<Element, { y: number; reshaped: boolean }>;
  inked: Set<Element>;
  splitContainers: Map<Element, Box>;
  splitContent: Map<Element, Box>;
  capsules: Map<Element, { box: Box; overflowX: number; overflowY: number }>;
  animated: Set<Element>;
  scroll: Map<Element | Window, [number, number]>;
  focus: FocusSample;
  scrollers: Map<Element, Scroller>;
  /** Elements with a line of their own text (a direct text node with words). */
  worded: Set<Element>;
  /** Controls inside a fixed or sticky box, which stay where they are while the page scrolls under them. */
  pinned: Map<Element, Box>;
  /** Each boxed element's corners: as computed, and the largest one drawn (a radius past half the box's short side draws as half). */
  corners: Map<Element, { computed: string; drawnPx: number; surface: boolean; seen: boolean }>;
  /** Targets of running opacity or background-color animations and transitions, of border-radius ones, and of transform or translate ones. */
  opacityFades: Set<Element>;
  backgroundFades: Set<Element>;
  rounding: Set<Element>;
  sliding: Set<Element>;
  viewportWidth: number;
}

type Side = "top" | "right" | "bottom" | "left";

/** What draws focus for the focused element: its own outline, an outline an element around it draws for it, or a field cue's border. */
interface FocusIndicator {
  owner: Element;
  kind: "outline" | "field-cue";
  /** The indicator's outer edge: the outline's, or the cue's border box. */
  box: Box;
  /** What every clip leaves of it, or null when nothing is left. */
  visible: Box | null;
  /** The deepest cut no other element draws the indicator along, or undefined when it is whole or unmeasurable. */
  cut?: { side: Side; px: number };
  clippers?: string[];
  stroke: number;
}

interface FocusSample {
  element: Element | null;
  indicator?: FocusIndicator;
}

type Axis = "x" | "y";

/** An Ouro element that scrolls: how far its content runs past it on each axis, and the axes it shows no affordance for. */
interface Scroller {
  box: Box;
  hidden: Record<Axis, number>;
  missing: Axis[];
}

type Finding = LayoutDetail;

const BOX_THRESHOLD_PX = 0.5;
const CAPSULE_OVERFLOW_THRESHOLD_PX = 1;
/** An element Ouro draws to show that its scroll surface scrolls, inside the surface or beside it (in its parent). */
const SCROLL_AFFORDANCE = '[data-ouro-scroll-affordance], [data-slot="composer-scroll-thumb"]';
const FOCUS_CUT_THRESHOLD_PX = 0.5;
/** Under a line of text: a nudge this small or smaller is no line arriving or leaving above it. */
const TEXT_NUDGE_MAX_PX = 4;
const PINNED_DRIFT_THRESHOLD_PX = 0.5;
const RADIUS_SNAP_THRESHOLD_PX = 4;
const CONTROL = 'button, a[href], input, select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="switch"], [role="checkbox"], [data-ouro-control]';
const numbersOf = (value: string): number[] | null => {
  const text = value.trim();
  if (text === "none") return [1, 0, 0, 1, 0, 0];
  const found = text.match(/-?\d*\.?\d+(?:e-?\d+)?/g);
  return found ? found.map(Number) : null;
};

/** WebKit can list a transition as finished while the element's computed value still sits mid-transition for a frame or more. It counts as animating only while that computed value differs from the transition's end value; once they match the element is at rest and is judged. */
function staleFinishedTransition(animation: Animation): boolean {
  if (!(animation instanceof CSSTransition) || animation.playState !== "finished" || !(animation.effect instanceof KeyframeEffect)) return false;
  const target = animation.effect.target;
  if (!(target instanceof Element)) return false;
  try {
    const property = animation.transitionProperty;
    const keyframes = animation.effect.getKeyframes();
    const end = (keyframes[keyframes.length - 1] as Record<string, unknown> | undefined)?.[property.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())];
    if (typeof end !== "string") return false;
    // Resolve the end keyframe the way the browser resolves the computed value (a transform's `translateY(101px)` computes to a matrix).
    const probe = document.createElement("div");
    probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none";
    (probe.style as unknown as Record<string, string>)[property.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())] = end;
    document.body.append(probe);
    const resolved = getComputedStyle(probe).getPropertyValue(property);
    probe.remove();
    const want = numbersOf(resolved);
    const have = numbersOf(getComputedStyle(target).getPropertyValue(property));
    if (!want || !have || want.length !== have.length) return false;
    return want.some((number, index) => Math.abs(number - (have[index] ?? 0)) > 1e-3);
  } catch {
    return false;
  }
}

const GEOMETRY_PROPERTIES = new Set([
  "blockSize",
  "bottom",
  "columnGap",
  "flex",
  "flexBasis",
  "gap",
  "gridTemplateColumns",
  "gridTemplateRows",
  "height",
  "inlineSize",
  "inset",
  "insetBlock",
  "insetInline",
  "left",
  "margin",
  "marginBottom",
  "marginLeft",
  "marginRight",
  "marginTop",
  "maxHeight",
  "maxWidth",
  "minHeight",
  "minWidth",
  "padding",
  "paddingBottom",
  "paddingLeft",
  "paddingRight",
  "paddingTop",
  "right",
  "rotate",
  "scale",
  "top",
  "transform",
  "translate",
  "width",
]);
const MEASURES: LayoutResult["measures"] = {
  bootGeometryJumps: 0,
  bootScrollJumps: 0,
  panelToggleGeometryJumps: 0,
  splitContainerMotion: 0,
  splitContentMotion: 0,
  capsuleOverflows: 0,
  restingOffPixelElements: 0,
  subpixelShifts: 0,
  focusRingDrops: 0,
  scrollAffordanceMissing: 0,
  textNudges: 0,
  pinnedControlDrift: 0,
  radiusSnaps: 0,
};

function describe(element: Element): string {
  const parts: string[] = [];
  for (let node: Element | null = element; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    const ouro = node.getAttribute("data-ouro");
    const part = node.getAttribute("data-ouro-part");
    const id = node.id ? `#${node.id}` : "";
    const index = node.parentElement ? [...node.parentElement.children].indexOf(node) : 0;
    parts.unshift(`${node.tagName.toLowerCase()}${id}${ouro ? `[${ouro}${part ? `:${part}` : ""}]` : ""}:${index}`);
  }
  return parts.join(">");
}

function radiusPx(value: string): number {
  return Math.max(0, ...value.split(/[ /]+/).map((part) => Number.parseFloat(part) || 0));
}

function alpha(color: string): number {
  if (color === "transparent") return 0;
  const slash = /\/\s*([\d.]+)(%?)\s*\)$/.exec(color);
  if (slash) return Number(slash[1]) / (slash[2] ? 100 : 1);
  const rgba = /^rgba\(\s*[^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)$/.exec(color);
  return rgba ? Number(rgba[1]) : 1;
}

function shadowRings(value: string): number[] {
  if (value === "none") return [];
  const layers: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === "(") depth += 1;
    else if (value[i] === ")") depth -= 1;
    else if (value[i] === "," && depth === 0) {
      layers.push(value.slice(from, i));
      from = i + 1;
    }
  }
  layers.push(value.slice(from));
  const spreads: number[] = [];
  for (const layer of layers) {
    if (/\binset\b/.test(layer) || alpha(layer.replace(/-?[\d.]+px/g, "").trim()) === 0) continue;
    const lengths = [...layer.matchAll(/(-?[\d.]+)px/g)].map((match) => Number(match[1]));
    const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
    if (x === 0 && y === 0 && blur === 0 && spread > 0) spreads.push(spread);
  }
  return spreads;
}

/** The edges a person can see at the element's own box: a border, a hairline ring, an outline or a line of text. */
function visibleEdges(element: Element, style: CSSStyleDeclaration, box: Box): Map<string, number> {
  const edges = new Map<string, number>();
  const solid = (side: "Top" | "Bottom") => {
    const lineStyle = style[`border${side}Style`];
    return parseFloat(style[`border${side}Width`]) > 0 && lineStyle !== "none" && lineStyle !== "hidden" && alpha(style[`border${side}Color`]) > 0;
  };
  if (solid("Top")) edges.set("top-border", box.y);
  if (solid("Bottom")) edges.set("bottom-border", box.y + box.height);
  const [spread] = shadowRings(style.boxShadow).sort((a, b) => b - a);
  if (spread !== undefined) {
    edges.set("top-ring", box.y - spread);
    edges.set("bottom-ring", box.y + box.height + spread);
  }
  const outline = parseFloat(style.outlineWidth);
  if (outline > 0 && style.outlineStyle !== "none" && alpha(style.outlineColor) > 0) {
    const reach = outline + (parseFloat(style.outlineOffset) || 0);
    edges.set("top-outline", box.y - reach);
    edges.set("bottom-outline", box.y + box.height + reach);
  }
  const leading = parseFloat(style.lineHeight);
  if (alpha(style.color) > 0 && leading > 0) {
    // Glyph rect tops depend on font ascent; the line box top is the grid-relevant edge.
    const content = box.y + (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.paddingTop) || 0);
    let line = 0;
    for (const node of element.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const tops = new Set<number>();
      for (const rect of range.getClientRects()) if (rect.width > 0 && rect.height > 0) tops.add(Math.round((rect.top - content) / leading));
      for (const index of [...tops].sort((a, b) => a - b)) edges.set(`text-baseline-${line++}`, content + index * leading);
    }
  }
  return edges;
}

function hasInk(element: Element, style: CSSStyleDeclaration, edges: Map<string, number>): boolean {
  if (edges.size > 0 || alpha(style.backgroundColor) > 0 || style.backgroundImage !== "none") return true;
  return element.matches("img, svg, canvas, video, picture, input, textarea, select, progress, meter");
}

/** Whether the element paints a surface whose corners show: a fill, a border or a shadow. */
function paintsSurface(style: CSSStyleDeclaration): boolean {
  if (alpha(style.backgroundColor) > 0 || style.backgroundImage !== "none" || style.boxShadow !== "none") return true;
  return (["Top", "Right", "Bottom", "Left"] as const).some((side) => {
    const lineStyle = style[`border${side}Style`];
    return parseFloat(style[`border${side}Width`]) > 0 && lineStyle !== "none" && lineStyle !== "hidden" && alpha(style[`border${side}Color`]) > 0;
  });
}

/** A computed length in px: px, a percentage of `basis`, or calc(), min() and max() of them. NaN for anything else (em, var()). */
function lengthPx(value: string, basis: number): number {
  const tokens: string[] = [];
  const pattern = /\s*(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?:px|%)?|calc\(|min\(|max\(|[()+\-*/,])/iy;
  for (let at = 0; at < value.trim().length;) {
    pattern.lastIndex = at;
    const match = pattern.exec(value.trim());
    if (!match) return Number.NaN;
    tokens.push(match[1]!.toLowerCase());
    at = pattern.lastIndex;
  }
  let i = 0;
  const sum = (): number => {
    let total = product();
    while (tokens[i] === "+" || tokens[i] === "-") total = tokens[i++] === "+" ? total + product() : total - product();
    return total;
  };
  const product = (): number => {
    let total = factor();
    while (tokens[i] === "*" || tokens[i] === "/") total = tokens[i++] === "*" ? total * factor() : total / factor();
    return total;
  };
  const factor = (): number => {
    const token = tokens[i++];
    if (token === undefined) return Number.NaN;
    if (token === "-") return -factor();
    if (token === "(" || token === "calc(") {
      const inner = sum();
      return tokens[i++] === ")" ? inner : Number.NaN;
    }
    if (token === "min(" || token === "max(") {
      const values = [sum()];
      while (tokens[i] === ",") {
        i += 1;
        values.push(sum());
      }
      if (tokens[i++] !== ")") return Number.NaN;
      return token === "min(" ? Math.min(...values) : Math.max(...values);
    }
    const number = Number.parseFloat(token);
    if (Number.isNaN(number)) return Number.NaN;
    return token.endsWith("%") ? (basis * number) / 100 : number;
  };
  const result = sum();
  return i === tokens.length ? result : Number.NaN;
}

/** Splits at `separator` outside parentheses. */
function splitTop(value: string, separator: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === "(") depth += 1;
    else if (value[i] === ")") depth -= 1;
    else if (depth === 0 && separator.test(value[i]!)) {
      parts.push(value.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(value.slice(from));
  return parts.map((part) => part.trim()).filter(Boolean);
}

function intersect(a: Box, b: Box): Box | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
}

const BOX_KEYWORDS = /(?:^|\s)(border-box|padding-box|content-box|margin-box|fill-box|stroke-box|view-box)(?=\s|$)/;

/**
 * The box an element's `clip-path` leaves, in viewport px: an `inset()` exactly, a `polygon()` by its bounding box. Null for
 * no clip; undefined for a shape this cannot read (circle(), ellipse(), path(), shape(), url()), which therefore cuts nothing.
 */
function clipPathBox(style: CSSStyleDeclaration, rect: DOMRect): Box | null | undefined {
  const value = style.clipPath;
  if (!value || value === "none") return null;
  const keyword = BOX_KEYWORDS.exec(value)?.[1] ?? "border-box";
  const shape = /^(inset|polygon)\((.*)\)$/s.exec(value.replace(BOX_KEYWORDS, " ").trim());
  const px = (name: string) => Number.parseFloat(style.getPropertyValue(name)) || 0;
  const [top, right, bottom, left] =
    keyword === "padding-box" ? [px("border-top-width"), px("border-right-width"), px("border-bottom-width"), px("border-left-width")]
    : keyword === "content-box" ? (["top", "right", "bottom", "left"] as const).map((side) => px(`border-${side}-width`) + px(`padding-${side}`))
    : keyword === "margin-box" ? (["top", "right", "bottom", "left"] as const).map((side) => -px(`margin-${side}`))
    : [0, 0, 0, 0];
  const reference = { x: rect.x + left!, y: rect.y + top!, width: rect.width - left! - right!, height: rect.height - top! - bottom! };
  if (!shape) return undefined;
  if (shape[1] === "inset") {
    const lengths = splitTop(shape[2]!.split(/\sround\s/)[0]!, /\s/);
    const [t, r = t, b = t, l = r] = lengths;
    const cut = [lengthPx(t!, reference.height), lengthPx(r!, reference.width), lengthPx(b!, reference.height), lengthPx(l!, reference.width)];
    if (cut.some(Number.isNaN)) return undefined;
    return { x: reference.x + cut[3]!, y: reference.y + cut[0]!, width: reference.width - cut[1]! - cut[3]!, height: reference.height - cut[0]! - cut[2]! };
  }
  const points = splitTop(shape[2]!, /,/).filter((point) => !/^(nonzero|evenodd)$/.test(point));
  const xs: number[] = [];
  const ys: number[] = [];
  for (const point of points) {
    const [x, y] = splitTop(point, /\s/);
    xs.push(lengthPx(x ?? "", reference.width));
    ys.push(lengthPx(y ?? "", reference.height));
  }
  if (xs.length === 0 || [...xs, ...ys].some(Number.isNaN)) return undefined;
  return { x: reference.x + Math.min(...xs), y: reference.y + Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

/**
 * The boxes that clip what an element paints, outline included: its own and every ancestor's `clip-path`, and the padding box
 * of each ancestor on its containing-block chain whose overflow on an axis is not `visible` or that contains paint.
 */
function clipsOf(element: Element, who?: string[]): Box[] {
  const clips: Box[] = [];
  const name = (el: Element, style: CSSStyleDeclaration, box: Box) =>
    who?.push(`${describe(el)} box=${[box.x, box.y, box.width, box.height].map((n) => n.toFixed(2)).join(",")} overflow=${style.overflowX}/${style.overflowY} transform=${style.transform} scale=${style.scale}`);
  const own = getComputedStyle(element);
  const ownClip = clipPathBox(own, element.getBoundingClientRect());
  if (ownClip) {
    clips.push(ownClip);
    name(element, own, ownClip);
  }
  let position = own.position;
  for (let around = element.parentElement; around && around !== document.body && around !== document.documentElement; around = around.parentElement) {
    const style = getComputedStyle(around);
    const rect = around.getBoundingClientRect();
    const clip = clipPathBox(style, rect);
    if (clip) {
      clips.push(clip);
      name(around, style, clip);
    }
    const holdsFixed = [style.transform, style.translate, style.rotate, style.scale, style.perspective, style.filter, style.backdropFilter].some((value) => Boolean(value) && value !== "none") ||
      /paint|layout|strict|content/.test(style.contain) || /transform|perspective|filter/.test(style.willChange);
    const holds = position === "fixed" ? holdsFixed : position === "absolute" ? holdsFixed || style.position !== "static" : true;
    if (!holds) continue;
    position = style.position;
    const paint = /paint|strict|content/.test(style.contain);
    const clipX = paint || style.overflowX !== "visible";
    const clipY = paint || style.overflowY !== "visible";
    if (!clipX && !clipY) continue;
    const border = (side: string) => Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) || 0;
    const padding = {
      x: clipX ? rect.x + border("left") : -Infinity,
      y: clipY ? rect.y + border("top") : -Infinity,
      width: clipX ? rect.width - border("left") - border("right") : Infinity,
      height: clipY ? rect.height - border("top") - border("bottom") : Infinity,
    };
    clips.push(padding);
    name(around, style, padding);
  }
  return clips;
}

function shown(box: Box, clips: Box[]): Box | null {
  let left: Box | null = box;
  for (const clip of clips) left = left && intersect(left, clip);
  return left;
}

function grow(rect: Box, by: number): Box {
  return { x: rect.x - by, y: rect.y - by, width: rect.width + 2 * by, height: rect.height + 2 * by };
}

function drawsOutline(style: CSSStyleDeclaration): boolean {
  return style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0 && alpha(style.outlineColor) > 0;
}

function outlineReach(style: CSSStyleDeclaration): number {
  return Number.parseFloat(style.outlineWidth) + (Number.parseFloat(style.outlineOffset) || 0);
}

const SIDE_NAMES: Record<Side, "Top" | "Right" | "Bottom" | "Left"> = { top: "Top", right: "Right", bottom: "Bottom", left: "Left" };

function drawsBorder(style: CSSStyleDeclaration, side: Side): boolean {
  const name = SIDE_NAMES[side];
  const lineStyle = style[`border${name}Style`];
  return Number.parseFloat(style[`border${name}Width`]) > 0 && lineStyle !== "none" && lineStyle !== "hidden" && alpha(style[`border${name}Color`]) > 0;
}

/** Ouro's field cue: after a press, a field marks focus with its border in the ring colour (ouro-base's keyboard-only focus rings). */
function isFieldCue(element: Element, style: CSSStyleDeclaration): boolean {
  return element.matches(".ouro-field-cue[data-ouro-pressed-within]") && (["top", "right", "bottom", "left"] as const).some((side) => drawsBorder(style, side));
}

function cuts(box: Box, visible: Box | null): [Side, number][] {
  if (!visible) return [["top", box.height], ["right", box.width], ["bottom", box.height], ["left", box.width]];
  return [
    ["top", visible.y - box.y],
    ["right", box.x + box.width - (visible.x + visible.width)],
    ["bottom", box.y + box.height - (visible.y + visible.height)],
    ["left", visible.x - box.x],
  ];
}

/**
 * Whether another element draws the indicator along a cut side: the same outline colour (or, for a field cue, that side's
 * border colour), its own edge on that side, after its own clips, at the clipped edge or no further out than its outline
 * reaches, and spanning the visible edge. This is how a component keeps a ring whole over a clip (Composer's ring layer).
 */
function redrawn(indicator: FocusIndicator, side: Side): boolean {
  const { owner, kind, visible } = indicator;
  if (!visible) return false;
  const ownerStyle = getComputedStyle(owner);
  const color = kind === "outline" ? ownerStyle.outlineColor : ownerStyle[`border${SIDE_NAMES[side]}Color`];
  const scope = owner.parentElement?.closest("[data-ouro]") ?? owner.parentElement;
  if (!scope) return false;
  for (const other of scope.querySelectorAll("*")) {
    if (other === owner) continue;
    const style = getComputedStyle(other);
    if (style.display === "none" || style.visibility !== "visible" || style.opacity === "0") continue;
    let reach = 0;
    if (kind === "outline") {
      if (!drawsOutline(style) || style.outlineColor !== color) continue;
      reach = Math.max(0, outlineReach(style));
    } else if (!drawsBorder(style, side) || style[`border${SIDE_NAMES[side]}Color`] !== color) continue;
    const edge = shown(grow(other.getBoundingClientRect(), kind === "outline" ? outlineReach(style) : 0), clipsOf(other));
    if (!edge) continue;
    const spansX = edge.x <= visible.x + 1 && edge.x + edge.width >= visible.x + visible.width - 1;
    const spansY = edge.y <= visible.y + 1 && edge.y + edge.height >= visible.y + visible.height - 1;
    const near = (at: number, to: number, outward: number) => outward * (to - at) >= -1 && outward * (to - at) <= reach + 1;
    if (side === "top" && spansX && near(edge.y, visible.y, 1)) return true;
    if (side === "bottom" && spansX && near(edge.y + edge.height, visible.y + visible.height, -1)) return true;
    if (side === "left" && spansY && near(edge.x, visible.x, 1)) return true;
    if (side === "right" && spansY && near(edge.x + edge.width, visible.x + visible.width, -1)) return true;
  }
  return false;
}

/**
 * The element a focus indicator was handed to: its owner keeps the ring's or the cue's stroke but paints it in a transparent
 * colour, and another element in its component draws the same stroke around all the owner still shows of it (Composer's
 * ring layer while its box moves, so the edge is painted once). Null when none does, and the ring has gone.
 */
function handedTo(owner: Element, kind: FocusIndicator["kind"], ownerStyle: CSSStyleDeclaration): Element | null {
  const sides = ["top", "right", "bottom", "left"] as const;
  const handed = kind === "outline"
    ? ownerStyle.outlineStyle !== "none" && Number.parseFloat(ownerStyle.outlineWidth) > 0 && alpha(ownerStyle.outlineColor) === 0
    : owner.matches(".ouro-field-cue[data-ouro-pressed-within]") && sides.every((side) => Number.parseFloat(ownerStyle[`border${SIDE_NAMES[side]}Width`]) > 0 && alpha(ownerStyle[`border${SIDE_NAMES[side]}Color`]) === 0);
  const scope = owner.parentElement?.closest("[data-ouro]") ?? owner.parentElement;
  const visible = handed ? shown(grow(owner.getBoundingClientRect(), kind === "outline" ? outlineReach(ownerStyle) : 0), clipsOf(owner)) : null;
  if (!scope || !visible) return null;
  for (const other of scope.querySelectorAll("*")) {
    if (other === owner || owner.contains(other)) continue;
    const style = getComputedStyle(other);
    if (style.display === "none" || style.visibility !== "visible" || style.opacity === "0") continue;
    const same = kind === "outline"
      ? drawsOutline(style) && style.outlineWidth === ownerStyle.outlineWidth && style.outlineOffset === ownerStyle.outlineOffset
      : sides.every((side) => drawsBorder(style, side) && style[`border${SIDE_NAMES[side]}Width`] === ownerStyle[`border${SIDE_NAMES[side]}Width`]);
    if (!same) continue;
    const reach = kind === "outline" ? outlineReach(style) : 0;
    const edge = grow(other.getBoundingClientRect(), reach);
    // Around what the owner shows, within a pixel, or out by no more than its own ring where a clip cut the owner's.
    const outward = [visible.x - edge.x, visible.y - edge.y, edge.x + edge.width - (visible.x + visible.width), edge.y + edge.height - (visible.y + visible.height)];
    if (outward.every((px) => px >= -1 && px <= reach + 1)) return other;
  }
  return null;
}

/**
 * The focused element and what draws its focus: its own outline (unless it is visually hidden, as a native input a
 * custom control wraps is), else the nearest element around it that draws an outline or is a pressed field cue, or the
 * element either was handed to.
 */
function focusSample(): FocusSample {
  let element = document.activeElement;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  if (!element || element === document.body || element === document.documentElement) return { element: null };
  const rect = element.getBoundingClientRect();
  const hidden = rect.width <= 1 && rect.height <= 1;
  for (let owner: Element | null = element; owner && owner !== document.body && owner !== document.documentElement; owner = owner.parentElement) {
    let style = getComputedStyle(owner);
    let outline = drawsOutline(style) && !(owner === element && hidden);
    const cue = !outline && isFieldCue(owner, style);
    if (!outline && !cue) {
      const ring = handedTo(owner, "outline", style);
      const stand = ring ?? handedTo(owner, "field-cue", style);
      if (!stand) continue;
      outline = ring !== null;
      owner = stand;
      style = getComputedStyle(stand);
    }
    const kind = outline ? "outline" : "field-cue";
    const box = grow(owner.getBoundingClientRect(), outline ? outlineReach(style) : 0);
    const clippers: string[] = [];
    const visible = shown(box, clipsOf(owner, clippers));
    const stroke = outline ? Number.parseFloat(style.outlineWidth) : Math.max(...(["Top", "Right", "Bottom", "Left"] as const).map((side) => Number.parseFloat(style[`border${side}Width`]) || 0));
    const indicator: FocusIndicator = { owner, kind, box, visible, stroke, clippers };
    for (const [side, px] of cuts(box, visible).sort((a, b) => b[1] - a[1])) {
      if (px <= FOCUS_CUT_THRESHOLD_PX) break;
      if (redrawn(indicator, side)) continue;
      indicator.cut = { side, px };
      break;
    }
    return { element, indicator };
  }
  return { element };
}

/** A scroll thumb shows by 2 s at the latest (its owed-scroll cap), so a surface is judged only once it has been at rest from load for that long plus a margin. */
const SCROLL_REST_MS = 2500;

/** Whether an Ouro-drawn affordance inside the scroll surface or beside it is on screen: a box, visible, not fully transparent. */
function drawnAffordance(scroller: Element): boolean {
  const around = scroller.parentElement ?? scroller;
  for (const mark of around.querySelectorAll(SCROLL_AFFORDANCE)) {
    const { width, height } = mark.getBoundingClientRect();
    if (width <= 0 || height <= 0 || getComputedStyle(mark).visibility !== "visible") continue;
    let transparent = false;
    for (let node: Element | null = mark; node && node !== around.parentElement; node = node.parentElement) {
      if (getComputedStyle(node).opacity === "0") transparent = true;
    }
    if (!transparent) return true;
  }
  return false;
}

/**
 * An element inside an Ouro component that scrolls (`auto` or `scroll` overflow on an axis, with more than 1 CSS px hidden),
 * and the axes on which it shows neither a classic scrollbar that takes room nor an Ouro-drawn affordance. An overlay
 * scrollbar takes no room and shows nothing at rest, so it counts as none.
 */
function scrollerOf(element: Element, style: CSSStyleDeclaration, box: Box): Scroller | undefined {
  if (!element.closest("[data-ouro]") || !(element instanceof HTMLElement)) return undefined;
  const scrolls = (overflow: string) => overflow === "auto" || overflow === "scroll";
  const hidden = {
    x: scrolls(style.overflowX) ? element.scrollWidth - element.clientWidth : 0,
    y: scrolls(style.overflowY) ? element.scrollHeight - element.clientHeight : 0,
  };
  const axes = (["x", "y"] as const).filter((axis) => hidden[axis] > 1);
  if (axes.length === 0) return undefined;
  const border = (side: string) => Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) || 0;
  const bars = style.scrollbarWidth !== "none";
  const gutter = {
    // A vertical scrollbar takes room across the element, a horizontal one down it.
    y: bars && element.offsetWidth - element.clientWidth - border("left") - border("right") > 0,
    x: bars && element.offsetHeight - element.clientHeight - border("top") - border("bottom") > 0,
  };
  const drawn = axes.some((axis) => !gutter[axis]) && drawnAffordance(element);
  return { box, hidden, missing: axes.filter((axis) => !gutter[axis] && !drawn) };
}

function paintsOpaque(element: Element): boolean {
  const own = getComputedStyle(element);
  const color = own.backgroundColor.trim();
  const alpha = /\/\s*([\d.]+%?)\s*\)$/.exec(color) ?? /^rgba\(\s*[^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)$/.exec(color);
  const colorAlpha = alpha ? (() => { const value = alpha[1] ?? "1"; return value.endsWith("%") ? parseFloat(value) / 100 : parseFloat(value); })() : color === "" || color === "transparent" ? 0 : 1;
  if (colorAlpha !== 1) return false;
  for (let current: Element | null = element; current; current = current.parentElement) {
    const style = getComputedStyle(current);
    if (parseFloat(style.opacity) !== 1) return false;
    if (style.mixBlendMode !== "normal") return false;
    const backdrop = style.backdropFilter || (style as CSSStyleDeclaration & { webkitBackdropFilter?: string }).webkitBackdropFilter;
    if (backdrop && backdrop !== "none") return false;
  }
  return true;
}
function snapshot(): Snapshot {
  const boxes = new Map<Element, Box>();
  const texts = new Map<Element, string>();
  const edges = new Map<Element, Map<string, number>>();
  const inked = new Set<Element>();
  const contexts = new Map<Element, { transparent: boolean; transformed: boolean }>();
  function context(element: Element, suppliedStyle?: CSSStyleDeclaration): { transparent: boolean; transformed: boolean } {
    const cached = contexts.get(element);
    if (cached) return cached;
    const style = suppliedStyle ?? getComputedStyle(element);
    const parent = element.parentElement ? context(element.parentElement) : undefined;
    const result = {
      transparent: style.opacity === "0" || parent?.transparent === true,
      transformed: [style.transform, style.translate, style.rotate, style.scale, style.perspective].some((value) => Boolean(value) && value !== "none") || parent?.transformed === true,
    };
    contexts.set(element, result);
    return result;
  }
  const shifts = new Map<Element, { y: number; reshaped: boolean }>();
  const shiftMemo = new Map<Element, { y: number; reshaped: boolean }>();
  function shiftOf(element: Element, suppliedStyle?: CSSStyleDeclaration): { y: number; reshaped: boolean } {
    const cached = shiftMemo.get(element);
    if (cached) return cached;
    const style = suppliedStyle ?? getComputedStyle(element);
    const parent = element.parentElement ? shiftOf(element.parentElement) : { y: 0, reshaped: false };
    let { y, reshaped } = parent;
    if (style.transform && style.transform !== "none") {
      const matrix = new DOMMatrix(style.transform);
      if (matrix.a !== 1 || matrix.b !== 0 || matrix.c !== 0 || matrix.d !== 1 || !matrix.is2D) reshaped = true;
      else y += matrix.f;
    }
    if ((style.rotate && style.rotate !== "none") || (style.scale && style.scale !== "none") || (style.perspective && style.perspective !== "none")) reshaped = true;
    if (style.translate && style.translate !== "none") {
      const second = style.translate.trim().split(/\s+/)[1];
      if (second !== undefined) y += second.endsWith("%") ? (parseFloat(second) / 100) * (element as HTMLElement).offsetHeight : parseFloat(second) || 0;
    }
    const result = { y, reshaped };
    shiftMemo.set(element, result);
    return result;
  }
  const splitContainers = new Map<Element, Box>();
  const splitContent = new Map<Element, Box>();
  const capsules = new Map<Element, { box: Box; overflowX: number; overflowY: number }>();
  const animated = new Set<Element>();
  const scroll = new Map<Element | Window, [number, number]>([[window, [window.scrollX, window.scrollY]]]);
  const scrollers = new Map<Element, Scroller>();
  const continuous = new Set<Element>();
  const hiddenClips = new Set<Element>();
  const resizableComposers = new Set<Element>();
  const resizableEditors = new Set<Element>();
  for (const composer of document.body.querySelectorAll('[data-ouro="composer"]')) {
    if (!composer.querySelector('[data-ouro-part="resize-edge"]')) continue;
    resizableComposers.add(composer);
    for (const editor of composer.querySelectorAll('textarea, [data-ouro-part="editor"]')) resizableEditors.add(editor);
  }
  const active = document.getAnimations().filter((animation) => {
    if (animation.playState !== "running" && !animation.pending && !staleFinishedTransition(animation)) return false;
    if (!(animation.effect instanceof KeyframeEffect)) return false;
    try {
      return animation.effect.getKeyframes().some((keyframe) => Object.keys(keyframe).some((property) => GEOMETRY_PROPERTIES.has(property)));
    } catch {
      return false;
    }
  });
  const opacityFades = new Set<Element>();
  const backgroundFades = new Set<Element>();
  const rounding = new Set<Element>();
  const sliding = new Set<Element>();
  for (const animation of document.getAnimations()) {
    if (animation.playState !== "running" && !animation.pending) continue;
    if (!(animation.effect instanceof KeyframeEffect) || !(animation.effect.target instanceof Element)) continue;
    const target = animation.effect.target;
    let properties: string[];
    try {
      properties = animation.effect.getKeyframes().flatMap((keyframe) => Object.keys(keyframe));
    } catch {
      continue;
    }
    if (properties.includes("opacity")) opacityFades.add(target);
    if (properties.includes("backgroundColor")) backgroundFades.add(target);
    if (properties.some((property) => /Radius$/.test(property))) rounding.add(target);
    if (properties.includes("transform") || properties.includes("translate")) sliding.add(target);
  }
  const pinnedMemo = new Map<Element, boolean>();
  function pinnedBox(element: Element, suppliedStyle?: CSSStyleDeclaration): boolean {
    const cached = pinnedMemo.get(element);
    if (cached !== undefined) return cached;
    const { position } = suppliedStyle ?? getComputedStyle(element);
    const result = position === "fixed" || position === "sticky" || (element.parentElement ? pinnedBox(element.parentElement) : false);
    pinnedMemo.set(element, result);
    return result;
  }
  const worded = new Set<Element>();
  const pinned = new Map<Element, Box>();
  const corners = new Map<Element, { computed: string; drawnPx: number; surface: boolean; seen: boolean }>();
  for (const animation of active) {
    const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
    if (target instanceof Element) {
      if (animation.effect?.getComputedTiming().iterations === Infinity) {
        continuous.add(target);
        continue;
      }
      animated.add(target);
      if (target.parentElement && target.parentElement !== document.body && target.parentElement !== document.documentElement) animated.add(target.parentElement);
      const componentRoot = target.closest("[data-ouro]");
      if (componentRoot) animated.add(componentRoot);
    }
  }
  for (const element of document.body.querySelectorAll("*")) {
    if (element.scrollLeft !== 0 || element.scrollTop !== 0) scroll.set(element, [element.scrollLeft, element.scrollTop]);
    if (element.tagName === "SCRIPT" || element.tagName === "STYLE") continue;
    if ([...continuous].some((target) => target === element || target.contains(element))) continue;
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const { x, y, width, height } = element.getBoundingClientRect();
    if (width <= 0 || height <= 0) continue;
    if (
      (element.parentElement && hiddenClips.has(element.parentElement)) ||
      (width <= 1 && height <= 1 && style.position === "absolute" && style.overflowX === "hidden" && style.overflowY === "hidden" && (style.clip !== "auto" || style.clipPath !== "none"))
    ) {
      hiddenClips.add(element);
      continue;
    }
    const box = { x, y, width, height };
    boxes.set(element, box);
    texts.set(element, element.textContent ?? "");
    const ownContext = context(element, style);
    const parentContext = element.parentElement ? context(element.parentElement) : undefined;
    if (style.visibility === "visible" && !ownContext.transparent) {
      const own = visibleEdges(element, style, box);
      if (hasInk(element, style, own)) inked.add(element);
      // Under a transformed ancestor a line of text is left out: only a transform's fraction blurs an edge, and the text is judged by its snap.
      if (parentContext?.transformed) for (const edge of [...own.keys()]) if (edge.startsWith("text-baseline-")) own.delete(edge);
      if (own.size > 0) {
        edges.set(element, own);
        shifts.set(element, shiftOf(element, style));
      }
    }
    if (element.matches('[data-ouro="resizable"]') || resizableComposers.has(element)) splitContainers.set(element, box);
    if (element.matches('[data-ouro="resizable-panel"]') || resizableEditors.has(element)) splitContent.set(element, box);
    const scroller = scrollerOf(element, style, box);
    if (scroller) scrollers.set(element, scroller);
    const shortest = Math.min(width, height);
    const radius = Math.max(radiusPx(style.borderTopLeftRadius), radiusPx(style.borderTopRightRadius), radiusPx(style.borderBottomLeftRadius), radiusPx(style.borderBottomRightRadius));
    if ([...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "")) worded.add(element);
    if (element.matches(CONTROL) && pinnedBox(element, style)) pinned.set(element, box);
    corners.set(element, {
      computed: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].join(" "),
      drawnPx: Math.min(radius, shortest / 2),
      surface: paintsSurface(style),
      seen: style.visibility === "visible" && !ownContext.transparent,
    });
    if (radius > 0 && radius >= shortest / 2 - BOX_THRESHOLD_PX) {
      capsules.set(element, {
        box,
        overflowX: style.overflowX === "visible" ? 0 : Math.max(0, element.scrollWidth - element.clientWidth),
        overflowY: style.overflowY === "visible" ? 0 : Math.max(0, element.scrollHeight - element.clientHeight),
      });
    }
  }
  return {
    boxes, texts, edges, shifts, inked, splitContainers, splitContent, capsules, animated, scroll, focus: focusSample(), scrollers,
    worded, pinned, corners, opacityFades, backgroundFades, rounding, sliding, viewportWidth: document.documentElement.clientWidth,
  };
}

function scrolled(before: Snapshot, after: Snapshot): boolean {
  for (const element of new Set([...before.scroll.keys(), ...after.scroll.keys()])) {
    const old = before.scroll.get(element) ?? [0, 0];
    const next = after.scroll.get(element) ?? [0, 0];
    if (old[0] !== next[0] || old[1] !== next[1]) return true;
  }
  return false;
}

function comparable(before: Map<Element, Box> | undefined, after: Map<Element, Box>, previous: Snapshot | undefined, sample: Snapshot): number {
  if (!before || !previous || previous.animated.size > 0 || sample.animated.size > 0) return 0;
  return [...after.keys()].filter((element) => before.has(element)).length;
}

function createWatch(hooks: Hooks): LayoutWatch {
  const started = performance.now();
  const measures = { ...MEASURES };
  const unmeasured: Record<string, string> = {};
  const seenPhases = new Set<LayoutPhase>();
  const phaseFrames: Record<LayoutPhase, number> = { boot: 0, "panel-toggle": 0, split: 0 };
  const suppressedFrames: Record<LayoutPhase, number> = { boot: 0, "panel-toggle": 0, split: 0 };
  const observed = { boot: 0, panel: 0, container: 0, content: 0, capsule: 0, focus: 0, scroller: 0, text: 0, pinned: 0, fade: 0 };
  let capsuleSuppressedFrames = 0;
  const findings = new Map<string, Finding>();
  const elementIds = new Map<Element, number>();
  const foundElements = new Map<Finding["measure"], Set<Element>>();
  let phase: LayoutPhase = "boot";
  // Boot geometry and scroll jumps are judged only until endBoot(), so a later wait for a scroll thumb widens nothing they judge.
  let bootJudged = true;
  seenPhases.add(phase);
  let previous: Snapshot | undefined;
  let active = true;
  let inputSinceSample = false;
  let intended: Element | undefined;
  // Elements animated one sample before the previous one: an engine can paint an animation's last step a frame after it reports finished.
  let finishing = new Set<Element>();
  let lastAnimated = new Set<Element>();
  const precisionComparisons: Record<LayoutPhase, number> = { boot: 0, "panel-toggle": 0, split: 0 };
  const restingEdges: Record<LayoutPhase, number> = { boot: 0, "panel-toggle": 0, split: 0 };
  const inputEvents = ["pointerdown", "pointerup", "pointermove", "mousedown", "mouseup", "mousemove", "click", "keydown", "keyup", "wheel", "touchstart", "touchmove", "touchend", "input", "scroll"];
  const onInput = () => { inputSinceSample = true; };
  for (const event of inputEvents) window.addEventListener(event, onInput, true);
  // Whether a person has done anything yet: a press, a key, a wheel or a touch. A scroll event is not one, since the page
  // fires it for its own scrolls too.
  let prompted = false;
  const promptEvents = inputEvents.filter((event) => event !== "scroll");
  const onPrompt = () => { prompted = true; };
  for (const event of promptEvents) window.addEventListener(event, onPrompt, true);
  // A press takes a keyboard-only ring away on purpose (ouro-base's keyboard-only focus rings).
  let pressSinceSample = false;
  const pressEvents = ["pointerdown", "mousedown", "touchstart"];
  const onPress = () => { pressSinceSample = true; };
  for (const event of pressEvents) window.addEventListener(event, onPress, true);
  let frame = 0;
  let readyResolve!: () => void;
  const ready = new Promise<void>((resolve) => (readyResolve = resolve));

  function record(finding: Finding, element: Element): void {
    if (!elementIds.has(element)) elementIds.set(element, elementIds.size);
    const key = `${finding.measure}\u0000${elementIds.get(element)}${finding.measure === "restingOffPixelElements" ? `\u0000${finding.measurement}` : ""}`;
    const old = findings.get(key);
    if (old === undefined || finding.valuePx > old.valuePx) findings.set(key, finding);
    if (!foundElements.has(finding.measure)) foundElements.set(finding.measure, new Set());
    foundElements.get(finding.measure)!.add(element);
  }

  function recordMoves(
    before: Map<Element, Box>,
    after: Map<Element, Box>,
    measure: Finding["measure"],
    atMs: number,
    wasAnimated: Set<Element>,
    nowAnimated: Set<Element>,
    texts?: { before: Map<Element, string>; after: Map<Element, string> },
    seenOnly = false,
  ): void {
    if (wasAnimated.size > 0 || nowAnimated.size > 0) return;
    // A box outside the viewport both before and after moved where no one can see it, as a windowed list's spacer above the
    // view does when its estimate is measured and the scroll pays for it in the same frame.
    const seen = (box: Box) => box.x <= innerWidth && box.x + box.width >= 0 && box.y <= innerHeight && box.y + box.height >= 0;
    // A box that kept its start and changed only at its far end, past what shows of it before and after, as a long list's
    // content does when the windowing measures a row below the view: the change is where no one sees it. What shows is the
    // viewport cut by each box around it that clips its overflow.
    const endUnseen = (element: Element, before: Box, after: Box) => {
      if (Math.abs(after.x - before.x) >= 1 || Math.abs(after.y - before.y) >= 1) return false;
      let [left, top, right, bottom] = [0, 0, innerWidth, innerHeight];
      for (let node = element.parentElement; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.overflowX === "visible" && style.overflowY === "visible") continue;
        const box = node.getBoundingClientRect();
        [left, top, right, bottom] = [Math.max(left, box.left), Math.max(top, box.top), Math.min(right, box.right), Math.min(bottom, box.bottom)];
      }
      const past = (was: number, is: number, low: number, high: number) => Math.abs(is - was) < 1 || (Math.min(was, is) >= high) || (Math.max(was, is) <= low);
      return past(before.x + before.width, after.x + after.width, left, right) && past(before.y + before.height, after.y + after.height, top, bottom);
    };
    // Words arriving at the end of an element grow it at its end: the page filling in, not a jump. Its text only gained words
    // after what it said, its start edges stayed, and it grew rather than shrank. Anything already drawn that moves for them,
    // a line after them pushed down, text before them reflowing or a column lifting its lines, still counts.
    const arrived = (element: Element, before: Box, after: Box) => {
      const [said, says] = [texts?.before.get(element), texts?.after.get(element)];
      if (said === undefined || says === undefined || says.length <= said.length || !says.startsWith(said)) return false;
      return Math.abs(after.x - before.x) < 1 && Math.abs(after.y - before.y) < 1 && after.width > before.width - 1 && after.height > before.height - 1;
    };
    const named = new Map([...after.keys()].map((element) => [describe(element), element]));
    const panelBefore = intended && before.get(intended);
    const panelAfter = intended && after.get(intended);
    // A panel that leaves the layout (unmounted or display: none) shrinks to nothing, and one that enters grows from nothing.
    const panelDh = panelBefore || panelAfter ? (panelAfter?.height ?? 0) - (panelBefore?.height ?? 0) : 0;
    // The panel's own subtree, the elements that wrap it (they grow with it) and the ones after it that its height pushes down are the toggle working.
    const intendedReflow = (element: Element, dy: number, dx: number, dw: number, dh: number) => {
      if (phase !== "panel-toggle" || intended === undefined) return false;
      if (intended.contains(element)) return true;
      if (element.contains(intended)) return Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(dw) < 1 && Math.abs(dh - panelDh) < 1;
      const follows = Boolean(intended.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING);
      return follows && Math.abs(dx) < 1 && Math.abs(dw) < 1 && Math.abs(dh) < 1 && Math.abs(dy - panelDh) < 1;
    };
    for (const move of moves(before, after, frame, Math.round(atMs), describe)) {
      const element = named.get(move.element);
      if (!element || intendedReflow(element, move.dy, move.dx, move.dw, move.dh)) continue;
      const beforeBox = before.get(element)!;
      const afterBox = after.get(element)!;
      if (arrived(element, beforeBox, afterBox) || (seenOnly && (!seen(beforeBox) && !seen(afterBox) || endUnseen(element, beforeBox, afterBox)))) continue;
      const valuePx = Math.max(Math.abs(move.dx), Math.abs(move.dy), Math.abs(move.dw), Math.abs(move.dh));
      record({ measure, phase, element: move.element, measurement: "bounding-box", frame, atMs: Math.round(atMs), valuePx, before: beforeBox, after: afterBox }, element);
    }
  }

  function recordCapsules(sample: Snapshot, atMs: number): void {
    if (sample.animated.size > 0) {
      capsuleSuppressedFrames += 1;
      return;
    }
    for (const [element, capsule] of sample.capsules) {
      observed.capsule += 1;
      const valuePx = Math.max(capsule.overflowX, capsule.overflowY);
      if (valuePx < CAPSULE_OVERFLOW_THRESHOLD_PX) continue;
      const measurement = capsule.overflowX >= capsule.overflowY ? "horizontal-overflow" : "vertical-overflow";
      record({
        measure: "capsuleOverflows",
        phase,
        element: describe(element),
        measurement,
        frame,
        atMs: Math.round(atMs),
        valuePx,
        after: capsule.box,
      }, element);
    }
  }

  // Every frame counts, moving or not: a clip that cuts a ring mid-move is what this is for.
  function recordFocus(sample: Snapshot, atMs: number): void {
    const was = previous?.focus;
    const now = sample.focus;
    if (!now.element || was?.element !== now.element || (!was.indicator && !now.indicator)) return;
    observed.focus += 1;
    if (now.indicator?.cut) {
      const { owner, kind, box, visible, cut, clippers } = now.indicator;
      record({ measure: "focusRingDrops", phase, element: describe(owner), measurement: `${kind}-cut-${cut.side}`, frame, atMs: Math.round(atMs), valuePx: cut.px, before: box, ...(visible ? { after: visible } : {}), ...(clippers?.length ? { clippers } : {}) }, owner);
    } else if (was.indicator && !now.indicator && !pressSinceSample) {
      const { owner, kind, box, stroke } = was.indicator;
      record({ measure: "focusRingDrops", phase, element: describe(owner), measurement: `${kind}-dropped`, frame, atMs: Math.round(atMs), valuePx: stroke, before: box }, owner);
    }
  }

  // At rest only: a surface that overflows for a frame while it opens or grows is not one a person scrolls.
  function recordScrollers(sample: Snapshot, atMs: number): void {
    if (!previous || atMs < SCROLL_REST_MS || previous.animated.size > 0 || sample.animated.size > 0) return;
    for (const [element, now] of sample.scrollers) {
      const was = previous.scrollers.get(element);
      if (!was || was.hidden.x !== now.hidden.x || was.hidden.y !== now.hidden.y) continue;
      observed.scroller += 1;
      const [axis] = now.missing;
      if (axis === undefined) continue;
      record({ measure: "scrollAffordanceMissing", phase, element: describe(element), measurement: `${axis}-scroll-without-affordance`, frame, atMs: Math.round(atMs), valuePx: Math.max(...now.missing.map((missing) => now.hidden[missing])), after: now.box }, element);
    }
  }

  /**
   * A scroller that moves its own content after it was painted, before a person did anything: a list drawn at one place that
   * then scrolls itself to another. A scroll set before the scroller's first painted frame is where it opens, and a scroll
   * that pays for content changing above the view (the content stays where it was on screen) moves nothing a person sees, so
   * neither counts: what counts is the content the scroller shows moving on screen, read as the median move of the
   * elements in its view.
   */
  function recordScrollJumps(before: Snapshot, after: Snapshot, atMs: number): void {
    for (const element of new Set([...before.scroll.keys(), ...after.scroll.keys()])) {
      if (!(element instanceof Element)) continue;
      // Painted in the frame before: a scroller that first paints in this one opens where it is.
      const was = before.boxes.get(element);
      const box = after.boxes.get(element);
      if (!was || !box) continue;
      const [x0, y0] = before.scroll.get(element) ?? [0, 0];
      const [x1, y1] = after.scroll.get(element) ?? [0, 0];
      if (x0 === x1 && y0 === y1) continue;
      const moved: number[] = [];
      for (const [inner, now] of after.boxes) {
        const then = before.boxes.get(inner);
        if (!then || inner === element || !element.contains(inner)) continue;
        if (now.x >= box.x + box.width || now.x + now.width <= box.x || now.y >= box.y + box.height || now.y + now.height <= box.y) continue;
        moved.push(Math.max(Math.abs(now.x - then.x), Math.abs(now.y - then.y)));
      }
      if (moved.length === 0) continue;
      moved.sort((a, b) => a - b);
      const valuePx = moved[Math.floor(moved.length / 2)]!;
      if (valuePx < 1) continue;
      record({ measure: "bootScrollJumps", phase, element: describe(element), measurement: Math.abs(y1 - y0) >= Math.abs(x1 - x0) ? "scroll-top" : "scroll-left", frame, atMs: Math.round(atMs), valuePx, before: was, after: box }, element);
    }
  }

  /**
   * Text that a state change nudges up or down by less than a line, as a badge or button taller than the line it joins does
   * to the heading beside it. A press, a key or a hover does not excuse it: it is the text that should hold still. A frame
   * that scrolls, lays out fonts or runs a finite geometry animation is left out, as are text that changes size and moves
   * of a line or more.
   */
  function recordTextNudges(before: Snapshot, after: Snapshot, atMs: number): void {
    if (before.animated.size > 0 || after.animated.size > 0 || scrolled(before, after)) return;
    if (document.readyState !== "complete" || document.fonts?.status === "loading") return;
    for (const element of after.worded) {
      const was = before.boxes.get(element);
      const now = after.boxes.get(element);
      if (!was || !now || !before.worded.has(element)) continue;
      if ([...finishing].some((target) => target === element || target.contains(element))) continue;
      if (now.y + now.height < 0 || now.y > innerHeight || now.x + now.width < 0 || now.x > innerWidth) continue;
      observed.text += 1;
      const dy = Math.abs(now.y - was.y);
      if (Math.abs(now.x - was.x) >= BOX_THRESHOLD_PX || Math.abs(now.width - was.width) >= BOX_THRESHOLD_PX || Math.abs(now.height - was.height) >= BOX_THRESHOLD_PX) continue;
      if (dy <= BOX_THRESHOLD_PX || dy > TEXT_NUDGE_MAX_PX) continue;
      record({ measure: "textNudges", phase, element: describe(element), measurement: "vertical-nudge", frame, atMs: Math.round(atMs), valuePx: dy, before: was, after: now }, element);
    }
  }

  /**
   * A control in a fixed or sticky box that moves sideways while the page scrolls up or down under it, as when the bar
   * around it gains padding once the page has scrolled. A transition of that padding still counts; a control that slides
   * on purpose (a transform or translate animation on it or a box around it) does not.
   */
  function recordPinnedDrift(before: Snapshot, after: Snapshot, atMs: number): void {
    if (!scrolled(before, after) || before.viewportWidth !== after.viewportWidth) return;
    for (const element of new Set([...before.scroll.keys(), ...after.scroll.keys()])) {
      if ((before.scroll.get(element) ?? [0, 0])[0] !== (after.scroll.get(element) ?? [0, 0])[0]) return;
    }
    const slides = [...before.sliding, ...after.sliding];
    for (const [element, now] of after.pinned) {
      const was = before.pinned.get(element);
      if (!was) continue;
      if (slides.some((target) => target === element || target.contains(element))) continue;
      observed.pinned += 1;
      const valuePx = Math.max(Math.abs(now.x - was.x), Math.abs(now.x + now.width - (was.x + was.width)));
      if (valuePx <= PINNED_DRIFT_THRESHOLD_PX) continue;
      record({ measure: "pinnedControlDrift", phase, element: describe(element), measurement: "horizontal-drift-during-scroll", frame, atMs: Math.round(atMs), valuePx, before: was, after: now }, element);
    }
  }

  /**
   * A surface whose corners jump while it fades: its opacity, or an ancestor's, or its background color is transitioning
   * and its border-radius changes at once, so a square box shows for the length of the fade. A radius that animates with
   * the fade, or that changes only because the box grew past a capsule's half-height, does not count.
   */
  function recordRadiusSnaps(before: Snapshot, after: Snapshot, atMs: number): void {
    const fading = (element: Element) =>
      [before, after].some((sample) => sample.backgroundFades.has(element) || [...sample.opacityFades].some((target) => target === element || target.contains(element)));
    for (const [element, now] of after.corners) {
      const was = before.corners.get(element);
      if (!was || !was.seen || !now.seen || !was.surface || !now.surface) continue;
      if (before.rounding.has(element) || after.rounding.has(element) || !fading(element)) continue;
      observed.fade += 1;
      const valuePx = Math.abs(now.drawnPx - was.drawnPx);
      if (was.computed === now.computed || valuePx <= RADIUS_SNAP_THRESHOLD_PX) continue;
      record({ measure: "radiusSnaps", phase, element: describe(element), measurement: "corner-radius-snap-during-fade", frame, atMs: Math.round(atMs), valuePx, before: before.boxes.get(element)!, after: after.boxes.get(element)! }, element);
    }
  }

  const rowParents = new Map<Element, number>();
  const snappedRows = new Map<string, { element: Element; physicalPosition: number; after: Box }[]>();

  function update(sample: Snapshot, atMs: number): void {
    frame += 1;
    phaseFrames[phase] += 1;
    if (sample.animated.size > 0) suppressedFrames[phase] += 1;
    if (previous && !inputSinceSample && !scrolled(previous, sample) && previous.animated.size === 0 && sample.animated.size === 0) {
      for (const [element, after] of sample.boxes) {
        const before = previous.boxes.get(element);
        if (!before || !previous.inked.has(element) || !sample.inked.has(element)) continue;
        if ([...finishing].some((target) => target === element || target.contains(element))) continue;
        precisionComparisons[phase] += 1;
        const changes = [after.x - before.x, after.y - before.y, after.width - before.width, after.height - before.height].map(Math.abs);
        const valuePx = Math.max(0, ...changes.filter((value) => value > 0 && value < 1));
        if (valuePx > 0) {
          record({ measure: "subpixelShifts", phase, element: describe(element), measurement: "bounding-box", frame, atMs: Math.round(atMs), valuePx, before, after }, element);
        }
      }
      for (const [element, now] of sample.edges) {
        const was = previous.edges.get(element);
        const after = sample.boxes.get(element);
        if (!was || !after) continue;
        for (const [edge, position] of now) {
          if (was.get(edge) !== position) continue;
          restingEdges[phase] += 1;
          const dpr = window.devicePixelRatio;
          const physicalPosition = position * dpr;
          if (edge.startsWith("text-baseline-")) {
            // Browsers draw a line of text at the nearest device pixel whatever the box's own fraction, so the box edge blurs nothing.
            // What a person can see is two lines meant for one row snapping to different rows.
            const parent = element.parentElement;
            if (parent && !rowParents.has(parent)) rowParents.set(parent, rowParents.size);
            const key = `${parent ? rowParents.get(parent) : -1}\u0000${edge}`;
            const row = snappedRows.get(key) ?? [];
            row.push({ element, physicalPosition, after });
            snappedRows.set(key, row);
            continue;
          }
          const distance = Math.abs(physicalPosition - Math.round(physicalPosition));
          // Layout positions snap to whole pixels in both engines: only a fraction a transform adds, or a resting scale or rotation, blurs an edge.
          const shift = sample.shifts.get(element);
          const shiftPhysical = (shift?.y ?? 0) * dpr;
          const shiftDistance = Math.abs(shiftPhysical - Math.round(shiftPhysical));
          if (!shift || (!shift.reshaped && shiftDistance < 1e-6)) continue;
          if (shift.reshaped && distance < 1e-6) continue;
          // An edge another element paints over is not seen, as with the far edge of a scaled toast behind the front one: an
          // element hit above it there, its own or not, whose background is opaque, though what is hit first (the front
          // toast's content) paints none.
          const probeY = edge.startsWith("top-") ? after.y + 1 : after.y + after.height - 1;
          const stack = document.elementsFromPoint(after.x + after.width / 2, probeY);
          const under = stack.indexOf(element);
          if (under > 0 && stack.slice(0, under).some((over) => !element.contains(over) && paintsOpaque(over))) continue;
          record({ measure: "restingOffPixelElements", phase, element: describe(element), measurement: `${edge}-off-physical-pixel`, frame, atMs: Math.round(atMs), valuePx: (shift.reshaped ? distance : shiftDistance) / dpr, after, devicePixelRatio: dpr, physicalPosition }, element);
        }
      }
    }
    for (const row of snappedRows.values()) {
      for (const { element, physicalPosition, after } of row) {
        const mate = row.find((other) => other.element !== element && Math.abs(other.physicalPosition - physicalPosition) < 1 && Math.round(other.physicalPosition) !== Math.round(physicalPosition));
        if (!mate) continue;
        const dpr = window.devicePixelRatio;
        record({ measure: "restingOffPixelElements", phase, element: describe(element), measurement: "text-baseline-snaps-apart", frame, atMs: Math.round(atMs), valuePx: Math.abs(mate.physicalPosition - physicalPosition) / dpr, after, devicePixelRatio: dpr, physicalPosition }, element);
      }
    }
    snappedRows.clear();
    if (previous) {
      recordTextNudges(previous, sample, atMs);
      recordPinnedDrift(previous, sample, atMs);
      recordRadiusSnaps(previous, sample, atMs);
    }
    finishing = lastAnimated;
    lastAnimated = sample.animated;
    inputSinceSample = false;
    if (phase === "boot") {
      observed.boot += comparable(previous?.boxes, sample.boxes, previous, sample);
      const painting = document.readyState !== "complete" || document.fonts?.status === "loading";
      if (bootJudged && previous && !painting && !scrolled(previous, sample)) recordMoves(previous.boxes, sample.boxes, "bootGeometryJumps", atMs, previous.animated, sample.animated, { before: previous.texts, after: sample.texts }, true);
      if (bootJudged && previous && !prompted) recordScrollJumps(previous, sample, atMs);
    } else if (phase === "panel-toggle") {
      observed.panel += comparable(previous?.boxes, sample.boxes, previous, sample);
      if (previous && !scrolled(previous, sample)) recordMoves(previous.boxes, sample.boxes, "panelToggleGeometryJumps", atMs, previous.animated, sample.animated);
    } else {
      observed.container += comparable(previous?.splitContainers, sample.splitContainers, previous, sample);
      observed.content += comparable(previous?.splitContent, sample.splitContent, previous, sample);
      if (previous) {
        recordMoves(previous.splitContainers, sample.splitContainers, "splitContainerMotion", atMs, previous.animated, sample.animated);
        recordMoves(previous.splitContent, sample.splitContent, "splitContentMotion", atMs, previous.animated, sample.animated);
      }
    }
    recordCapsules(sample, atMs);
    recordScrollers(sample, atMs);
    recordFocus(sample, atMs);
    pressSinceSample = false;
    previous = sample;
  }

  function everyFrameSuppressed(name: LayoutPhase): boolean {
    return phaseFrames[name] > 0 && suppressedFrames[name] === phaseFrames[name];
  }

  async function sampleLoop(): Promise<void> {
    await hooks.painted();
    if (!active) {
      readyResolve();
      return;
    }
    update(hooks.quietly(snapshot), performance.now() - started);
    readyResolve();
    while (active) {
      await hooks.painted();
      if (!active) break;
      const current = hooks.quietly(snapshot);
      update(current, performance.now() - started);
    }
  }

  void sampleLoop();

  return {
    ready: () => ready,
    phase(name, scope) {
      phase = name;
      intended = scope ?? undefined;
      seenPhases.add(name);
      if (previous !== undefined) previous = hooks.quietly(snapshot);
    },
    endBoot() {
      bootJudged = false;
    },
    stop() {
      active = false;
      for (const event of inputEvents) window.removeEventListener(event, onInput, true);
      for (const event of promptEvents) window.removeEventListener(event, onPrompt, true);
      for (const event of pressEvents) window.removeEventListener(event, onPress, true);
      if (precisionComparisons[phase] === 0) unmeasured.subpixelShifts = "no comparable frames in this phase without input, scrolling or finite geometry animation";
      if (restingEdges[phase] === 0) unmeasured.restingOffPixelElements = "no resting edges were measured in this phase without input, scrolling or finite geometry animation";
      if (phaseFrames.boot < 2) unmeasured.bootScrollJumps = "fewer than two painted boot frames, so no scroll after first paint could be seen";
      for (const [measure, seen] of [
        ["bootGeometryJumps", observed.boot],
        ["panelToggleGeometryJumps", observed.panel],
        ["splitContainerMotion", observed.container],
        ["splitContentMotion", observed.content],
        ["capsuleOverflows", observed.capsule],
        ["focusRingDrops", observed.focus],
        ["scrollAffordanceMissing", observed.scroller],
        ["textNudges", observed.text],
        ["pinnedControlDrift", observed.pinned],
        ["radiusSnaps", observed.fade],
      ] as const) {
        if (measure === "bootGeometryJumps" && (seen === 0 || phaseFrames.boot < 2)) {
          unmeasured[measure] = everyFrameSuppressed("boot") ? "all painted frames overlapped a finite geometry animation" : "no painted frames contained measurable elements";
        }
        else if (measure === "panelToggleGeometryJumps" && (!seenPhases.has("panel-toggle") || phaseFrames["panel-toggle"] < 2 || seen === 0)) {
          unmeasured[measure] = !seenPhases.has("panel-toggle")
            ? "the panel-toggle phase was not observed"
            : everyFrameSuppressed("panel-toggle")
              ? "all panel-toggle frames overlapped a finite geometry animation"
              : "no painted panel-toggle frames contained measurable elements";
        } else if (measure === "splitContainerMotion" && (!seenPhases.has("split") || phaseFrames.split < 2 || seen === 0)) {
          unmeasured[measure] = !seenPhases.has("split")
            ? "the split phase was not observed"
            : everyFrameSuppressed("split")
              ? "all split frames overlapped a finite geometry animation"
              : "no resizable split container was measured";
        } else if (measure === "splitContentMotion" && (!seenPhases.has("split") || phaseFrames.split < 2 || seen === 0)) {
          unmeasured[measure] = !seenPhases.has("split")
            ? "the split phase was not observed"
            : everyFrameSuppressed("split")
              ? "all split frames overlapped a finite geometry animation"
              : "no resizable panel content was measured";
        } else if (measure === "capsuleOverflows" && seen === 0) {
          unmeasured[measure] = capsuleSuppressedFrames > 0 ? "capsule samples overlapped finite geometry animations" : "no capsule-shaped element was measured";
        } else if (measure === "focusRingDrops" && seen === 0) {
          unmeasured[measure] = "no two sampled frames in a row held focus on one element with a focus indicator drawn";
        } else if (measure === "scrollAffordanceMissing" && seen === 0) {
          unmeasured[measure] = "no Ouro element that scrolls was measured at rest in two frames in a row";
        } else if (measure === "textNudges" && seen === 0) {
          unmeasured[measure] = "no text was seen in two frames in a row without scrolling, font loading or finite geometry animation";
        } else if (measure === "pinnedControlDrift" && seen === 0) {
          unmeasured[measure] = "no frame that scrolled up or down held a control in a fixed or sticky box in both frames";
        } else if (measure === "radiusSnaps" && seen === 0) {
          unmeasured[measure] = "no painted surface was seen in two frames in a row while its opacity or background color was transitioning";
        }
      }
      for (const measure of Object.keys(measures) as Finding["measure"][]) {
        measures[measure] = foundElements.get(measure)?.size ?? 0;
      }
      const result: LayoutResult = { measures, details: [...findings.values()] };
      if (Object.keys(unmeasured).length > 0) {
        for (const measure of Object.keys(unmeasured)) delete result.measures[measure];
        result.unmeasured = unmeasured;
      }
      return result;
    },
  };
}

const install = window as unknown as { ouroFeelLayoutStability?: (hooks: Hooks) => LayoutWatch };
install.ouroFeelLayoutStability = createWatch;
