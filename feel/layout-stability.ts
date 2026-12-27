import { CONTEXT_PER_COMPARISON, CONTEXT_PER_RUN, comparisonBuilder, keepWinner, moveContext, type Links, type MoveContext } from "./move-context.ts";
import { delta, moves, type Box } from "./transition-check.ts";
import { OVERLAP_PX, OVERLAY_LAYER, SKELETON, controlsCollide, edgeEscapes, isOverlapControl, siblings, textCollides, textOverSkeleton, type EdgeEscape, type Placed } from "./overlaps.ts";

type LayoutPhase = "boot" | "panel-toggle" | "split";

interface LayoutDetail {
  measure: "bootGeometryJumps" | "bootScrollJumps" | "panelToggleGeometryJumps" | "splitContainerMotion" | "splitContentMotion" | "capsuleOverflows" | "restingOffPixelElements" | "subpixelShifts" | "focusRingDrops" | "scrollAffordanceMissing" | "textNudges" | "pinnedControlDrift" | "radiusSnaps" | "transientDisappearances" | "textControlCollisions" | "controlOverlaps" | "containerEdgeEscapes" | "postSettleSnaps" | "unframedScrollClips" | "textOverSkeleton" | "fadeMaskedJumps";
  phase: LayoutPhase;
  element: string;
  measurement: string;
  frame: number;
  atMs: number;
  valuePx: number;
  before?: Box;
  after?: Box;
  /** For a boot jump: the neighbours, scroll and transforms the two samples held, so identical child motion under a moving or still parent can be told apart. */
  context?: MoveContext;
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
  /** In a panel-toggle sample with a transform animation running, each boxed element's box with that transform undone, or null where it cannot be (a rotation, nested transforms, percentages). */
  layouts: Map<Element, Box | null>;
  /** Each boxed element's visible rectangle after ancestor overflow and clip-path clips. */
  visibleBoxes: Map<Element, Box>;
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
  /** The part of animated that is not just a toggle's pending first frame: the only set a panel-toggle jump comparison is suppressed by. */
  moving: Set<Element>;
  hidden: Set<Element>;
  /** Targets of any running or pending finite animation or transition (geometry, clip, custom property, etc.). */
  finiteAnimated: Set<Element>;
  /** Elements mid-transform animation or still carrying data-starting-style: their box moves by design, and a rect may read the old scale until the animation ends. */
  transforming: Set<Element>;
  /** Elements a transform animation (not a data-starting-style marker) is playing on or about to start on. */
  transformers: Map<Element, Set<string>>;
  /** Finite animations that touch more than colours: a colour fade alone never ends a post-settle watch. */
  layoutFiniteAnimated: Set<Element>;
  /** Whether any finite animation touches more than opacity and colours, so it could move or resize a box. */
  boxesAnimated: boolean;
  /** Names of the CSS @keyframes animations that touch only opacity and colours. */
  paintKeyframes: Set<string>;
  /** The toggled panel's grid transition, sampled alongside the boxes it moves. */
  panelRow: { transition: CSSTransition; progress: number; height: number } | undefined;
  /** Declared moves, with their in-flow height including margins and whether they animate it. */
  declaredMoves: Map<Element, { height: number; resizing: boolean } | null>;
  /** Targets of running or pending border-width animations or transitions. */
  borderAnimated: Set<Element>;
  /** Targets of running or pending border-colour transitions, which fade a border in or out without moving it. */
  borderColorAnimated: Set<Element>;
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
  /** Per-element visibility state for transient-disappearance tracking. */
  visibility: Map<Element, ElementVisibility>;
  /** Visible interactive controls in this frame for text/control collision detection. */
  controls: ControlSample[];
  /** Visible text line boxes (clipped to ancestor clips and viewport) for text/control collision detection. */
  textLines: TextLineSample[];
  /** Painted and layout border widths [top, right, bottom, left] for post-settle border-snap detection. */
  borders: Map<Element, BorderWidths>;
  /** Overflowing vertical scroll viewports with visible text and any mid-glyph sliced edges (at rest). */
  scrollClips: ScrollClipSample[];
  /** Controls and text lines running past the edge of the box around them, and how many had such a box (at rest). */
  escapes: { escapes: EdgeEscape[]; framed: number } | null;
  /** Loading skeleton bones on screen. */
  skeletons: ControlSample[];
}

interface ElementVisibility {
  box: Box;
  visible: Box | null;
  opacity: number;
  painted: boolean;
  hidden: boolean;
  inViewport: boolean;
}

interface ControlSample {
  element: Element;
  box: Box;
  /** The element's own rectangle as read in the walk, before clipping. */
  raw: Box;
  overlay: Element | null;
  fixed: Element | null;
}

interface TextLineSample {
  parent: Element;
  textNode: Text;
  lineIndex: number;
  box: Box;
  /** The parent's rectangle as read in the walk. */
  raw: Box;
  overlay: Element | null;
  fixed: Element | null;
}

interface BorderWidths {
  painted: [number, number, number, number];
  layout: [number, number, number, number];
}

interface ScrollClipEdge {
  side: "top" | "bottom";
  line: Box;
  cutPx: number;
  framed: boolean;
}

interface ScrollClipSample {
  element: Element;
  box: Box;
  sliced: ScrollClipEdge[];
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
/** Controls that move a scroll surface from elsewhere in the dialog around it, as Lightbox's glass group steps a carousel whose own buttons give way. */
const SCROLL_AFFORDANCE_IN_DIALOG = "[data-ouro-scroll-affordance-in-dialog]";
const FOCUS_CUT_THRESHOLD_PX = 0.5;
/** Under a line of text: a nudge this small or smaller is no line arriving or leaving above it. */
const TEXT_NUDGE_MAX_PX = 4;
const PINNED_DRIFT_THRESHOLD_PX = 0.5;
const RADIUS_SNAP_THRESHOLD_PX = 4;
const FADE_MASKED_JUMP_PX = 2;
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

const TRANSIENT_VISIBLE_HEIGHT_PX = 2;
const TRANSIENT_VISIBLE_OPACITY = 0.1;
const TRANSIENT_GONE_HEIGHT_PX = 1;
const TRANSIENT_END_FRAME_MS = 6;
const TRANSIENT_GONE_OPACITY = 0.05;
const TEXT_CONTROL_OVERLAP_PX = OVERLAP_PX;
const POST_SETTLE_WINDOW_MS = 150;
// A gap this long between samples means the page stalled, so a transition that moves a box could have run in it unseen.
const STALLED_SAMPLE_GAP_MS = 100;
/** A property, as a keyframe or a transition event names it, that repaints a box and never moves or resizes one. --ouro-state only mixes colours. */
const PAINT_ONLY_PROPERTY = /^opacity$|color$|^--ouro-state$/i;
const POST_SETTLE_SHIFT_PX = 1;
const POST_SETTLE_BORDER_PX = 0.5;
const SCROLL_CLIP_OVERFLOW_PX = 2;
const SCROLL_CLIP_BORDER_PX = 0.5;
const SCROLL_CLIP_LUMINANCE_DELTA = 2.5;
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
  transientDisappearances: 0,
  textControlCollisions: 0,
  controlOverlaps: 0,
  containerEdgeEscapes: 0,
  postSettleSnaps: 0,
  unframedScrollClips: 0,
  textOverSkeleton: 0,
  fadeMaskedJumps: 0,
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

const pausedClipFrames = new WeakMap<Animation, number>();
const PAUSED_CLIP_FRAMES = 4;

function within(box: Box, band: Box): boolean {
  return box.x >= band.x - 0.5 && box.y >= band.y - 0.5 && box.x + box.width <= band.x + band.width + 0.5 && box.y + box.height <= band.y + band.height + 0.5;
}

// The regions an inset() clip cuts away from its target at this frame. Other shapes, or a clip held paused past its start, cut away nothing we may excuse.
function clipCuts(): { target: Element; bands: Box[] }[] {
  const result: { target: Element; bands: Box[] }[] = [];
  for (const animation of document.getAnimations()) {
    if (!(animation.effect instanceof KeyframeEffect) || (animation.playState !== "running" && animation.playState !== "paused")) continue;
    const target = animation.effect.target;
    if (!(target instanceof Element)) continue;
    const clip = getComputedStyle(target).clipPath;
    const match = /^inset\(([^)]*?)(?:\s+round\b[^)]*)?\)$/.exec(clip);
    if (!match) continue;
    if (animation.playState === "paused") {
      const frames = (pausedClipFrames.get(animation) ?? 0) + 1;
      pausedClipFrames.set(animation, frames);
      if (frames > PAUSED_CLIP_FRAMES) continue;
    }
    const parts = match[1]!.trim().split(/\s+/).map((part) => (/^-?[\d.]+px$/.test(part) ? parseFloat(part) : Number.NaN));
    if (parts.length < 1 || parts.length > 4 || parts.some(Number.isNaN)) continue;
    const [top, right = top, bottom = top, left = right] = parts as [number, number?, number?, number?];
    const { x, y, width, height } = target.getBoundingClientRect();
    const bands: Box[] = [];
    if (top! > 0) bands.push({ x, y, width, height: top! });
    if (bottom! > 0) bands.push({ x, y: y + height - bottom!, width, height: bottom! });
    if (left! > 0) bands.push({ x, y, width: left!, height });
    if (right! > 0) bands.push({ x: x + width - right!, y, width: right!, height });
    result.push({ target, bands });
  }
  return result;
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
  // A clip on one axis runs from -Infinity for Infinity on the other, and adding those is NaN.
  const end = (start: number, size: number) => (size === Infinity ? Infinity : start + size);
  const right = Math.min(end(a.x, a.width), end(b.x, b.width));
  const bottom = Math.min(end(a.y, a.height), end(b.y, b.height));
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
    const clips = clipsOf(owner, clippers);
    // A transition that advances between the reads leaves the owner's box and its clips in two moments: the owner moved, so judge no cut from this frame.
    const moved = grow(owner.getBoundingClientRect(), outline ? outlineReach(style) : 0);
    const steady = [box.x - moved.x, box.y - moved.y, box.width - moved.width, box.height - moved.height].every((px) => Math.abs(px) <= FOCUS_CUT_THRESHOLD_PX);
    const visible = shown(box, steady ? clips : []);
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
  const dialog = scroller.closest('[role="dialog"]');
  const marks = [...around.querySelectorAll(SCROLL_AFFORDANCE), ...(dialog ? dialog.querySelectorAll(SCROLL_AFFORDANCE_IN_DIALOG) : [])];
  for (const mark of marks) {
    const { width, height } = mark.getBoundingClientRect();
    if (width <= 0 || height <= 0 || getComputedStyle(mark).visibility !== "visible") continue;
    let transparent = false;
    for (let node: Element | null = mark; node && node !== document.documentElement; node = node.parentElement) {
      if (getComputedStyle(node).opacity === "0") transparent = true;
      if (node === around.parentElement || node === dialog) break;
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

let colorContext: CanvasRenderingContext2D | null | undefined;
const colorCache = new Map<string, [number, number, number, number]>();

/** Resolves any computed CSS colour (rgb, oklch, color-mix, keywords) into sRGB bytes and alpha 0..1. */
function resolveColor(color: string): [number, number, number, number] {
  const cached = colorCache.get(color);
  if (cached) return cached;
  if (color === "transparent" || color === "") {
    const empty: [number, number, number, number] = [0, 0, 0, 0];
    colorCache.set(color, empty);
    return empty;
  }
  const simple = /^rgba?\(\s*([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/.exec(color);
  if (simple) {
    const a = simple[4] === undefined ? 1 : Number(simple[4]) / (simple[5] ? 100 : 1);
    const parsed: [number, number, number, number] = [Number(simple[1]), Number(simple[2]), Number(simple[3]), a];
    colorCache.set(color, parsed);
    return parsed;
  }
  if (colorContext === undefined) {
    colorContext = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  }
  if (!colorContext) return [0, 0, 0, alpha(color)];
  colorContext.clearRect(0, 0, 1, 1);
  colorContext.fillStyle = "rgba(0, 0, 0, 0)";
  colorContext.fillStyle = color;
  colorContext.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = colorContext.getImageData(0, 0, 1, 1).data;
  const resolved: [number, number, number, number] = [r ?? 0, g ?? 0, b ?? 0, (a ?? 0) / 255];
  if (colorCache.size > 512) colorCache.clear();
  colorCache.set(color, resolved);
  return resolved;
}

function compositeOver(fg: [number, number, number, number], bg: [number, number, number]): [number, number, number] {
  const a = fg[3];
  return [
    fg[0] * a + bg[0] * (1 - a),
    fg[1] * a + bg[1] * (1 - a),
    fg[2] * a + bg[2] * (1 - a),
  ];
}

function colorDistance(a: [number, number, number], b: [number, number, number]): number {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
}

/** Perceptual lightness (CIE L*, 0..100), so dark-mode and light-mode surface steps compare on one scale. */
function perceptualLightness([r, g, b]: [number, number, number]): number {
  const linear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const y = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  return y > 0.008856 ? 116 * (y ** (1 / 3)) - 16 : 903.3 * y;
}

/** Effective composited sRGB background of an element, walking up through translucent layers to white. */
function effectiveBackground(element: Element | null, styles: Map<Element, CSSStyleDeclaration>): [number, number, number] {
  const chain: [number, number, number, number][] = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = styles.get(node) ?? getComputedStyle(node);
    const rgba = resolveColor(style.backgroundColor);
    if (rgba[3] > 0) chain.push(rgba);
    if (rgba[3] >= 0.999) break;
  }
  let rgb: [number, number, number] = [255, 255, 255];
  for (let i = chain.length - 1; i >= 0; i--) {
    rgb = compositeOver(chain[i]!, rgb);
  }
  return rgb;
}

function borderWidthsOf(style: CSSStyleDeclaration): BorderWidths {
  const layout: [number, number, number, number] = [0, 0, 0, 0];
  const painted: [number, number, number, number] = [0, 0, 0, 0];
  const sides = ["Top", "Right", "Bottom", "Left"] as const;
  for (let i = 0; i < 4; i++) {
    const side = sides[i]!;
    const lineStyle = style[`border${side}Style`];
    const width = lineStyle !== "none" && lineStyle !== "hidden" ? (parseFloat(style[`border${side}Width`]) || 0) : 0;
    layout[i] = width;
    painted[i] = width > 0 && alpha(style[`border${side}Color`]) > 0 ? width : 0;
  }
  return { painted, layout };
}

function visibleBorderOnSide(style: CSSStyleDeclaration, side: "top" | "bottom", surface: [number, number, number]): boolean {
  const name = side === "top" ? "Top" : "Bottom";
  const lineStyle = style[`border${name}Style`];
  const width = parseFloat(style[`border${name}Width`]) || 0;
  if (width < SCROLL_CLIP_BORDER_PX || lineStyle === "none" || lineStyle === "hidden") return false;
  const ink = resolveColor(style[`border${name}Color`]);
  if (ink[3] <= 0) return false;
  return colorDistance(compositeOver(ink, surface), surface) > 12;
}

function splitShadowLayers(value: string): string[] {
  if (!value || value === "none") return [];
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
  return layers;
}

function shadowColorOf(layer: string): [number, number, number, number] {
  const token = /(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^)]*\)|#[0-9a-f]{3,8}\b/i.exec(layer);
  if (!token) return [0, 0, 0, 0];
  return resolveColor(token[0]);
}

function hasEdgeShadow(style: CSSStyleDeclaration, side: "top" | "bottom", surface: [number, number, number], mode: "inset" | "outset"): boolean {
  for (const layer of splitShadowLayers(style.boxShadow)) {
    const isInset = /\binset\b/.test(layer);
    if (mode === "inset" ? !isInset : isInset) continue;
    const ink = shadowColorOf(layer);
    if (ink[3] <= 0 || colorDistance(compositeOver(ink, surface), surface) <= 12) continue;
    const lengths = [...layer.matchAll(/(-?[\d.]+)px/g)].map((match) => Number(match[1]));
    const [, y = 0, blur = 0, spread = 0] = lengths;
    if (mode === "inset") {
      if (side === "top" && (y >= 0.5 || blur >= 1 || spread >= 0.5)) return true;
      if (side === "bottom" && (y <= -0.5 || blur >= 1 || spread >= 0.5)) return true;
    } else {
      // An adjacent bar above casts downward (+y or blur/spread); a bar below casts upward (-y or blur/spread).
      if (side === "top" && (y >= 0.5 || blur >= 1 || spread >= 0.5)) return true;
      if (side === "bottom" && (y <= -0.5 || blur >= 1 || spread >= 0.5)) return true;
    }
  }
  if (mode === "inset") {
    const rings = shadowRings(style.boxShadow);
    if (rings.some((spread) => spread >= SCROLL_CLIP_BORDER_PX)) return true;
  }
  return false;
}

function gradientFades(image: string): boolean {
  if (!image || image === "none" || !/gradient\(/.test(image)) return false;
  const stops = image.match(/(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)|#[0-9a-f]{3,8}\b|\btransparent\b/gi) ?? [];
  if (stops.length < 2) return false;
  const alphas = stops.map((stop) => resolveColor(stop)[3]);
  return Math.max(...alphas) - Math.min(...alphas) > 0.05;
}

function hasMaskFade(style: CSSStyleDeclaration): boolean {
  const mask = style.maskImage || (style as CSSStyleDeclaration & { webkitMaskImage?: string }).webkitMaskImage || "none";
  return gradientFades(mask);
}

/** Whether a sliced scrollport clip edge has a visible physical boundary separating it from the adjacent chrome. */
function hasScrollBoundary(
  element: HTMLElement,
  style: CSSStyleDeclaration,
  rect: Box,
  side: "top" | "bottom",
  edgeY: number,
  styles: Map<Element, CSSStyleDeclaration>,
  rects: Map<Element, Box>,
): boolean {
  if (element.closest('[data-ouro-allow~="unframed-scroll"]')) return true;
  const scrollerBg = effectiveBackground(element, styles);

  // 1. Own visible border or inset divider shadow or gradient mask fade.
  if (visibleBorderOnSide(style, side, scrollerBg)) return true;
  if (hasEdgeShadow(style, side, scrollerBg, "inset")) return true;
  if (hasMaskFade(style)) return true;

  // 2. Ancestor wrapper border / inset shadow / mask fade whose own edge sits right at this clip edge (within 2px).
  const outerEdge = side === "top" ? rect.y : rect.y + rect.height;
  for (let ancestor = element.parentElement; ancestor && ancestor !== document.body && ancestor !== document.documentElement; ancestor = ancestor.parentElement) {
    const aStyle = styles.get(ancestor) ?? getComputedStyle(ancestor);
    if (hasMaskFade(aStyle)) return true;
    const aRect = rects.get(ancestor) ?? ancestor.getBoundingClientRect();
    const aEdge = side === "top" ? aRect.y : aRect.y + aRect.height;
    if (Math.abs(aEdge - outerEdge) <= 2) {
      if (visibleBorderOnSide(aStyle, side, scrollerBg)) return true;
      if (hasEdgeShadow(aStyle, side, scrollerBg, "inset")) return true;
    }
  }

  // 3. Adjacent chrome immediately outside this clip edge: distinct surface luminance, opposite border, drop shadow, or divider.
  const midX = Math.min(innerWidth - 1, Math.max(1, rect.x + rect.width / 2));
  const probeY = side === "top"
    ? Math.max(0, Math.min(innerHeight - 1, outerEdge - 2))
    : Math.max(0, Math.min(innerHeight - 1, outerEdge + 2));
  const hit = document.elementsFromPoint(midX, probeY);
  const adjacent = hit.find((node) => node !== element && !element.contains(node)) ?? element.parentElement;
  if (adjacent) {
    const adjBg = effectiveBackground(adjacent, styles);
    if (Math.abs(perceptualLightness(scrollerBg) - perceptualLightness(adjBg)) >= SCROLL_CLIP_LUMINANCE_DELTA) return true;
    if (colorDistance(scrollerBg, adjBg) >= 24) return true;
    const adjStyle = styles.get(adjacent) ?? getComputedStyle(adjacent);
    if (adjStyle.backgroundImage !== style.backgroundImage && (adjStyle.backgroundImage !== "none" || style.backgroundImage !== "none")) return true;
    // Check elements along the boundary stack for opposite border, shadow, or divider line.
    const opposite: "top" | "bottom" = side === "top" ? "bottom" : "top";
    for (const candidate of hit) {
      if (candidate === element || element.contains(candidate) || candidate === document.body || candidate === document.documentElement) continue;
      const cRect = rects.get(candidate) ?? candidate.getBoundingClientRect();
      const cEdge = side === "top" ? cRect.y + cRect.height : cRect.y;
      if (Math.abs(cEdge - outerEdge) <= 2) {
        const cStyle = styles.get(candidate) ?? getComputedStyle(candidate);
        if (visibleBorderOnSide(cStyle, opposite, adjBg)) return true;
        if (hasEdgeShadow(cStyle, side, adjBg, "outset")) return true;
      }
    }
  }

  // 4. Sibling or child divider line or positioned fade overlay right on the clip edge.
  const scope = element.parentElement ?? element;
  for (const node of scope.querySelectorAll("*")) {
    if (node === element) continue;
    const nStyle = styles.get(node) ?? getComputedStyle(node);
    if (nStyle.display === "none" || nStyle.visibility !== "visible" || parseFloat(nStyle.opacity) < 0.05) continue;
    const nRect = rects.get(node) ?? node.getBoundingClientRect();
    if (nRect.width < rect.width * 0.5 || nRect.height <= 0) continue;
    const touchesEdge = nRect.y <= edgeY + 4 && nRect.y + nRect.height >= edgeY - 4;
    if (!touchesEdge) continue;
    if (node.matches('[data-ouro-scroll-fade]')) return true;
    if (/^(absolute|fixed|sticky)$/.test(nStyle.position) && (gradientFades(nStyle.backgroundImage) || hasMaskFade(nStyle))) return true;
    if (!element.contains(node)) {
      // A thin horizontal rule / separator sitting right at the boundary.
      if (nRect.height <= 3 && (node.matches('hr, [role="separator"]') || colorDistance(compositeOver(resolveColor(nStyle.backgroundColor), scrollerBg), scrollerBg) > 12 || visibleBorderOnSide(nStyle, "top", scrollerBg) || visibleBorderOnSide(nStyle, "bottom", scrollerBg))) {
        return true;
      }
      const opposite: "top" | "bottom" = side === "top" ? "bottom" : "top";
      const nEdge = side === "top" ? nRect.y + nRect.height : nRect.y;
      if (Math.abs(nEdge - outerEdge) <= 2 && (visibleBorderOnSide(nStyle, opposite, scrollerBg) || hasEdgeShadow(nStyle, side, scrollerBg, "outset"))) {
        return true;
      }
    }
  }
  return false;
}
function snapshot(phase: LayoutPhase, intended: Element | undefined): Snapshot {
  const boxes = new Map<Element, Box>();
  const layouts = new Map<Element, Box | null>();
  const visibleBoxes = new Map<Element, Box>();
  const texts = new Map<Element, string>();
  const edges = new Map<Element, Map<string, number>>();
  const inked = new Set<Element>();
  const styles = new Map<Element, CSSStyleDeclaration>();
  const rects = new Map<Element, Box>();
  const styleOf = (element: Element): CSSStyleDeclaration => {
    let style = styles.get(element);
    if (!style) {
      style = getComputedStyle(element);
      styles.set(element, style);
    }
    return style;
  };
  const rectOf = (element: Element): Box => {
    let box = rects.get(element);
    if (!box) {
      const r = element.getBoundingClientRect();
      box = { x: r.x, y: r.y, width: r.width, height: r.height };
      rects.set(element, box);
    }
    return box;
  };
  // The box an element would have with the one transform animation above it undone, read at sample time so a fraction is
  // kept: a scale-in's first and last steps change only how a box is drawn, where a layout box that moved still shows.
  const layoutBox = (element: Element, box: Box): Box | null => {
    let transformer: Element | null = null;
    let count = 0;
    for (let node: Element | null = element; node; node = node.parentElement) {
      const style = styleOf(node);
      if (style.transform === "none" && style.translate === "none" && style.scale === "none" && style.rotate === "none") continue;
      count += 1;
      transformer ??= node;
    }
    if (count === 0) return box;
    const played = transformer && transformers.get(transformer);
    if (count > 1 || !transformer || !played) return null;
    const style = styleOf(transformer);
    // Only the properties the animation plays are undone; a discrete one beside it (a separate translate) is a mixture this cannot attribute.
    const set = { transform: style.transform !== "none", translate: style.translate !== "none", scale: style.scale !== "none", rotate: style.rotate !== "none" };
    if (Object.entries(set).some(([property, on]) => on && !played.has(property))) return null;
    if (set.rotate || style.translate.includes("%")) return null;
    const matrix = new DOMMatrix();
    if (set.translate) {
      const parts = style.translate.split(" ").map(parseFloat);
      if (parts.length > 2 || parts.some((part) => !Number.isFinite(part))) return null;
      matrix.translateSelf(parts[0], parts[1] ?? 0);
    }
    if (set.scale) {
      const parts = style.scale.split(" ").map(parseFloat);
      if (parts.length > 2 || parts.some((part) => !Number.isFinite(part))) return null;
      matrix.scaleSelf(parts[0], parts[1] ?? parts[0]);
    }
    if (set.transform) matrix.multiplySelf(new DOMMatrix(style.transform));
    const [ox = NaN, oy = NaN] = style.transformOrigin.split(" ").map(parseFloat);
    if (!matrix.is2D || Math.abs(matrix.b) > 1e-6 || Math.abs(matrix.c) > 1e-6 || !(matrix.a > 1e-6) || !(matrix.d > 1e-6) || !Number.isFinite(ox) || !Number.isFinite(oy)) return null;
    const outer = rectOf(transformer);
    const originX = outer.x + matrix.a * ox - matrix.e;
    const originY = outer.y + matrix.d * oy - matrix.f;
    return {
      x: (box.x - originX - matrix.e) / matrix.a + originX,
      y: (box.y - originY - matrix.f) / matrix.d + originY,
      width: box.width / matrix.a,
      height: box.height / matrix.d,
    };
  };
  const contexts = new Map<Element, { transparent: boolean; transformed: boolean; opacity: number; displayHidden: boolean; fixed: Element | null }>();
  function context(element: Element, suppliedStyle?: CSSStyleDeclaration): { transparent: boolean; transformed: boolean; opacity: number; displayHidden: boolean; fixed: Element | null } {
    const cached = contexts.get(element);
    if (cached) return cached;
    const style = suppliedStyle ?? styleOf(element);
    const parent = element.parentElement ? context(element.parentElement) : undefined;
    const ownOpacity = Number.isNaN(parseFloat(style.opacity)) ? 1 : parseFloat(style.opacity);
    const opacity = (parent?.opacity ?? 1) * ownOpacity;
    const result = {
      transparent: style.opacity === "0" || parent?.transparent === true,
      transformed: [style.transform, style.translate, style.rotate, style.scale, style.perspective].some((value) => Boolean(value) && value !== "none") || parent?.transformed === true,
      opacity,
      displayHidden: style.display === "none" || style.contentVisibility === "hidden" || parent?.displayHidden === true,
      fixed: style.position === "fixed" ? element : (parent?.fixed ?? null),
    };
    contexts.set(element, result);
    return result;
  }
  const clipCache = new Map<Element, Box[]>();
  function clipsCached(element: Element): Box[] {
    const cached = clipCache.get(element);
    if (cached) return cached;
    const clips: Box[] = [];
    const own = styleOf(element);
    const ownBox = rectOf(element);
    const ownClip = clipPathBox(own, ownBox as DOMRect);
    if (ownClip) clips.push(ownClip);
    let position = own.position;
    for (let around = element.parentElement; around && around !== document.body && around !== document.documentElement; around = around.parentElement) {
      const style = styleOf(around);
      const rect = rectOf(around);
      const clip = clipPathBox(style, rect as DOMRect);
      if (clip) clips.push(clip);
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
      clips.push({
        x: clipX ? rect.x + border("left") : -Infinity,
        y: clipY ? rect.y + border("top") : -Infinity,
        width: clipX ? rect.width - border("left") - border("right") : Infinity,
        height: clipY ? rect.height - border("top") - border("bottom") : Infinity,
      });
    }
    clipCache.set(element, clips);
    return clips;
  }
  const shifts = new Map<Element, { y: number; reshaped: boolean }>();
  const shiftMemo = new Map<Element, { y: number; reshaped: boolean }>();
  function shiftOf(element: Element, suppliedStyle?: CSSStyleDeclaration): { y: number; reshaped: boolean } {
    const cached = shiftMemo.get(element);
    if (cached) return cached;
    const style = suppliedStyle ?? styleOf(element);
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
  const moving = new Set<Element>();
  const finiteAnimated = new Set<Element>();
  const transforming = new Set<Element>(document.querySelectorAll("[data-starting-style]"));
  const transformers = new Map<Element, Set<string>>();
  const layoutFiniteAnimated = new Set<Element>();
  let boxesAnimated = false;
  const paintKeyframes = new Set<string>();
  let panelRow: Snapshot["panelRow"];
  const borderAnimated = new Set<Element>();
  const borderColorAnimated = new Set<Element>();
  const scroll = new Map<Element | Window, [number, number]>([[window, [window.scrollX, window.scrollY]]]);
  const scrollers = new Map<Element, Scroller>();
  const visibility = new Map<Element, ElementVisibility>();
  const controls: ControlSample[] = [];
  const textLines: TextLineSample[] = [];
  const skeletons: ControlSample[] = [];
  const borders = new Map<Element, BorderWidths>();
  const vScrollCandidates = new Set<HTMLElement>();
  const rawLinesByScroller = new Map<HTMLElement, Box[]>();
  const vScrollerMemo = new Map<Element, HTMLElement | null>();
  const nearestVScroller = (element: Element): HTMLElement | null => {
    const cached = vScrollerMemo.get(element);
    if (cached !== undefined) return cached;
    let found: HTMLElement | null = null;
    for (let node = element.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      if (node instanceof HTMLElement && vScrollCandidates.has(node)) {
        found = node;
        break;
      }
      const nStyle = styleOf(node);
      if (node instanceof HTMLElement && (nStyle.overflowY === "auto" || nStyle.overflowY === "scroll") && node.scrollHeight > node.clientHeight + SCROLL_CLIP_OVERFLOW_PX) {
        found = node;
        break;
      }
    }
    vScrollerMemo.set(element, found);
    return found;
  };
  const continuous = new Set<Element>();
  const hidden = new Set<Element>();
  const cuts = clipCuts();
  const continuousGeometry = new Set<Element>();
  const hiddenClips = new Set<Element>();
  const resizableComposers = new Set<Element>();
  const resizableEditors = new Set<Element>();
  for (const composer of document.body.querySelectorAll('[data-ouro="composer"]')) {
    if (!composer.querySelector('[data-ouro-part="resize-edge"]')) continue;
    resizableComposers.add(composer);
    for (const editor of composer.querySelectorAll('textarea, [data-ouro-part="editor"]')) resizableEditors.add(editor);
  }
  const opacityFades = new Set<Element>();
  const backgroundFades = new Set<Element>();
  const rounding = new Set<Element>();
  const sliding = new Set<Element>();
  const declaredMoves: Snapshot["declaredMoves"] = new Map();
  for (const element of document.querySelectorAll("[data-ouro-moving]")) {
    const style = styleOf(element);
    if (style.position === "absolute" || style.position === "fixed") {
      declaredMoves.set(element, null);
    } else {
      const height = rectOf(element).height + Number.parseFloat(style.marginTop) + Number.parseFloat(style.marginBottom);
      declaredMoves.set(element, { height, resizing: false });
    }
  }
  for (const animation of document.getAnimations()) {
    const isRunning = animation.playState === "running" || animation.pending;
    if ((!isRunning && !staleFinishedTransition(animation)) || !(animation.effect instanceof KeyframeEffect)) continue;
    const effect = animation.effect;
    const target = effect.target;
    if (!(target instanceof Element)) continue;
    let properties: string[];
    try {
      properties = effect.getKeyframes().flatMap((keyframe) => Object.keys(keyframe));
    } catch {
      continue;
    }
    if (isRunning) {
      if (properties.includes("opacity")) opacityFades.add(target);
      if (properties.includes("backgroundColor")) backgroundFades.add(target);
      if (properties.some((property) => /Radius$/.test(property))) rounding.add(target);
      if (properties.includes("transform") || properties.includes("translate")) sliding.add(target);
    }
    const infinite = effect.getComputedTiming().iterations === Infinity;
    const isGeometry = properties.some((property) => GEOMETRY_PROPERTIES.has(property));
    if (infinite) {
      if (isGeometry || properties.includes("opacity")) continuous.add(target);
      if (isGeometry) continuousGeometry.add(target);
      continue;
    }
    finiteAnimated.add(target);
    if (properties.some((property) => /^(?:transform|translate|scale|rotate)$/.test(property))) {
      transforming.add(target);
      const played = transformers.get(target) ?? new Set<string>();
      for (const property of properties) if (/^(?:transform|translate|scale|rotate)$/.test(property)) played.add(property);
      transformers.set(target, played);
    }
    const animatedProperties = properties.filter((property) => !/^(?:offset|computedOffset|easing|composite)$/.test(property));
    // Keyframes that name no property hide a custom one, which could size a box.
    if (animatedProperties.length === 0 || !animatedProperties.every((property) => PAINT_ONLY_PROPERTY.test(property))) boxesAnimated = true;
    else if (animation instanceof CSSAnimation) paintKeyframes.add(animation.animationName);
    // Registered custom-property @keyframes (such as Composer's --ouro-composer-inset) return only metadata keys from
    // getKeyframes() in WebKit and Chromium; treat them as layout-affecting while keeping colour fades (--ouro-state included) out.
    const isLayoutFinite =
      animatedProperties.length === 0
        ? animation instanceof CSSAnimation
        : animatedProperties.some((property) => !/Color$|^--ouro-state$/.test(property));
    if (isLayoutFinite) {
      // A child that only fades can stretch to match a resizing parent, not the other way round.
      const move = declaredMoves.get(target);
      if (move) {
        // When the engine hides custom properties, only the known inset keyframes prove a resize.
        const inset = animatedProperties.length === 0 && animation instanceof CSSAnimation && /^ouro-composer-(reveal|conceal)$/.test(animation.animationName);
        const sizing = animatedProperties.some((property) => /^(height|minHeight|maxHeight|blockSize|minBlockSize|maxBlockSize|margin|marginTop|marginBottom|marginBlock|marginBlockStart|marginBlockEnd|--ouro-composer-inset)$/.test(property));
        if (inset || sizing) move.resizing = true;
      }
      layoutFiniteAnimated.add(target);
      if (target.parentElement && target.parentElement !== document.body && target.parentElement !== document.documentElement) {
        layoutFiniteAnimated.add(target.parentElement);
      }
    }
    if (properties.some((property) => /^border(?:Top|Right|Bottom|Left)?Width$|^border(?:Top|Right|Bottom|Left)?$/.test(property))) {
      borderAnimated.add(target);
    }
    // --ouro-state is the registered property a control's border colour is mixed from, so its fade is a border-colour fade.
    if (properties.some((property) => /^border(?:Top|Right|Bottom|Left)?Color$|^--ouro-state$/.test(property))) borderColorAnimated.add(target);
    // An animation still pending, with its effect at its first keyframe, has not moved anything yet: a box that jumps in that
    // frame was not moved by it (WebKit paints a collapse's first frame with its animations pending, and a reversed one
    // starts at progress 1, which is its first keyframe). One with travel already (a reversal part-way, a negative delay,
    // whose currentTime is 0) excuses the frame.
    const timing = effect.getComputedTiming();
    const iteration = timing.currentIteration ?? 0;
    const reversed = timing.direction === "reverse" || (timing.direction === "alternate" && iteration % 2 === 1) || (timing.direction === "alternate-reverse" && iteration % 2 === 0);
    // An effect with no progress reading is unknown: it keeps excusing the frame, as before.
    const travelled = timing.progress == null ? null : reversed ? 1 - timing.progress : timing.progress;
    // Only a toggle's own first painted frame, and only for an animation that starts at once: boot and a delayed start keep their suppression.
    const unstarted = phase === "panel-toggle" && animation.pending && travelled === 0 && timing.delay === 0;
    if (
      phase === "panel-toggle" && target === intended && animation instanceof CSSTransition &&
      animation.transitionProperty === "grid-template-rows" && animation.playState === "running" && timing.progress != null
    ) {
      // A padding or border change alongside the row is a separate movement.
      const style = styleOf(target);
      const height = rectOf(target).height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
        - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth);
      panelRow = { transition: animation, progress: timing.progress, height };
    }
    if (isGeometry) {
      const mark = (element: Element) => {
        animated.add(element);
        if (!unstarted) moving.add(element);
      };
      mark(target);
      if (target.parentElement && target.parentElement !== document.body && target.parentElement !== document.documentElement) mark(target.parentElement);
      const componentRoot = target.closest("[data-ouro]");
      if (componentRoot) mark(componentRoot);
    }
  }
  const pinnedMemo = new Map<Element, boolean>();
  function pinnedBox(element: Element, suppliedStyle?: CSSStyleDeclaration): boolean {
    const cached = pinnedMemo.get(element);
    if (cached !== undefined) return cached;
    const { position } = suppliedStyle ?? styleOf(element);
    const result = position === "fixed" || position === "sticky" || (element.parentElement ? pinnedBox(element.parentElement) : false);
    pinnedMemo.set(element, result);
    return result;
  }
  const worded = new Set<Element>();
  const pinned = new Map<Element, Box>();
  const corners = new Map<Element, { computed: string; drawnPx: number; surface: boolean; seen: boolean }>();
  const viewport: Box = { x: 0, y: 0, width: innerWidth, height: innerHeight };
  for (const element of document.body.querySelectorAll("*")) {
    if (element.scrollLeft !== 0 || element.scrollTop !== 0) scroll.set(element, [element.scrollLeft, element.scrollTop]);
    if (element.tagName === "SCRIPT" || element.tagName === "STYLE" || element.tagName === "NOSCRIPT" || element.tagName === "TEMPLATE") continue;
    if ([...continuous].some((target) => target === element || target.contains(element))) {
      // A loading skeleton breathes without end, but only its opacity moves: its box holds still, so text over it is judged.
      if (element.matches(SKELETON) && ![...continuousGeometry].some((target) => target === element || target.contains(element))) {
        const ownContext = context(element);
        const visibleBox = ownContext.displayHidden || styleOf(element).visibility !== "visible" ? null : shown(rectOf(element), clipsCached(element));
        const inView = visibleBox ? intersect(visibleBox, viewport) : null;
        if (inView && inView.width > TEXT_CONTROL_OVERLAP_PX && inView.height > TEXT_CONTROL_OVERLAP_PX) {
          skeletons.push({ element, box: inView, raw: rectOf(element), overlay: element.closest(OVERLAY_LAYER), fixed: ownContext.fixed });
        }
      }
      continue;
    }
    const style = styleOf(element);
    const ownContext = context(element, style);
    if (ownContext.displayHidden || style.visibility === "hidden" || style.visibility === "collapse") {
      visibility.set(element, { box: { x: 0, y: 0, width: 0, height: 0 }, visible: null, opacity: 0, painted: false, hidden: true, inViewport: false });
      continue;
    }
    const box = rectOf(element);
    const { width, height } = box;
    if (
      (element.parentElement && hiddenClips.has(element.parentElement)) ||
      (width <= 1 && height <= 1 && style.overflowX === "hidden" && style.overflowY === "hidden" && ((style.position === "absolute" && style.clip !== "auto") || style.clipPath !== "none"))
    ) {
      hiddenClips.add(element);
      continue;
    }
    if (width <= 0 || height <= 0) {
      visibility.set(element, { box, visible: null, opacity: ownContext.opacity, painted: false, hidden: false, inViewport: false });
      continue;
    }
    boxes.set(element, box);
    if (phase === "panel-toggle" && transformers.size > 0) layouts.set(element, layoutBox(element, box));
    if (cuts.some((cut) => cut.target !== element && cut.target.contains(element) && cut.bands.some((band) => within(box, band)))) hidden.add(element);
    texts.set(element, element.textContent ?? "");
    const clips = clipsCached(element);
    const clipped = shown(box, clips);
    visibleBoxes.set(element, clipped ?? box);
    borders.set(element, borderWidthsOf(style));
    const parentContext = element.parentElement ? context(element.parentElement) : undefined;
    const textNodes: Text[] = [];
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE && (child.textContent ?? "").trim() !== "") textNodes.push(child as Text);
    }
    const hasDirectText = textNodes.length > 0;
    let painted = false;
    if (style.visibility === "visible" && !ownContext.transparent) {
      const own = visibleEdges(element, style, box);
      const inkedOwn = hasInk(element, style, own);
      if (inkedOwn) inked.add(element);
      painted = inkedOwn || style.boxShadow !== "none" || (hasDirectText && alpha(style.color) > 0);
      // Under a transformed ancestor a line of text is left out: only a transform's fraction blurs an edge, and the text is judged by its snap.
      if (parentContext?.transformed) for (const edge of [...own.keys()]) if (edge.startsWith("text-baseline-")) own.delete(edge);
      if (own.size > 0) {
        edges.set(element, own);
        shifts.set(element, shiftOf(element, style));
      }
    }
    const visibleInView = clipped ? intersect(clipped, viewport) : null;
    visibility.set(element, {
      box,
      visible: clipped,
      opacity: ownContext.opacity,
      painted,
      hidden: style.visibility !== "visible",
      inViewport: visibleInView !== null,
    });
    if (element instanceof HTMLElement && (style.overflowY === "auto" || style.overflowY === "scroll") && element.scrollHeight > element.clientHeight + SCROLL_CLIP_OVERFLOW_PX && element.clientHeight > 0 && element.clientWidth > 0) {
      vScrollCandidates.add(element);
    }
    if (style.visibility === "visible" && ownContext.opacity >= TRANSIENT_GONE_OPACITY) {
      if (isOverlapControl(element) && visibleInView && visibleInView.width > TEXT_CONTROL_OVERLAP_PX && visibleInView.height > TEXT_CONTROL_OVERLAP_PX) {
        controls.push({ element, box: visibleInView, raw: box, overlay: element.closest(OVERLAY_LAYER), fixed: ownContext.fixed });
      }
      if (element.matches(SKELETON) && visibleInView && visibleInView.width > TEXT_CONTROL_OVERLAP_PX && visibleInView.height > TEXT_CONTROL_OVERLAP_PX) {
        skeletons.push({ element, box: visibleInView, raw: box, overlay: element.closest(OVERLAY_LAYER), fixed: ownContext.fixed });
      }
      const textFillColor = (style as CSSStyleDeclaration & { webkitTextFillColor?: string }).webkitTextFillColor;
      const textVisible = resolveColor(style.color)[3] > 0 && (!textFillColor || resolveColor(textFillColor)[3] > 0);
      if (hasDirectText && textVisible && !/^(TEXTAREA|INPUT|SELECT|OPTION)$/.test(element.tagName)) {
        const allowOverlap = Boolean(element.closest('[data-ouro-allow~="overlap"]'));
        const overlay = allowOverlap ? null : element.closest(OVERLAY_LAYER);
        const ownerScroller = nearestVScroller(element);
        const ownPaint = /paint|strict|content/.test(style.contain);
        const ownClipX = ownPaint || style.overflowX !== "visible";
        const ownClipY = ownPaint || style.overflowY !== "visible";
        const textClips = ownClipX || ownClipY
          ? [
              ...clips,
              {
                x: ownClipX ? box.x + (parseFloat(style.borderLeftWidth) || 0) : -Infinity,
                y: ownClipY ? box.y + (parseFloat(style.borderTopWidth) || 0) : -Infinity,
                width: ownClipX ? Math.max(0, box.width - (parseFloat(style.borderLeftWidth) || 0) - (parseFloat(style.borderRightWidth) || 0)) : Infinity,
                height: ownClipY ? Math.max(0, box.height - (parseFloat(style.borderTopWidth) || 0) - (parseFloat(style.borderBottomWidth) || 0)) : Infinity,
              },
            ]
          : clips;
        for (const textNode of textNodes) {
          const range = document.createRange();
          range.selectNodeContents(textNode);
          const lineRects = range.getClientRects();
          for (let lineIndex = 0; lineIndex < lineRects.length; lineIndex += 1) {
            const line = lineRects[lineIndex]!;
            if (line.width <= TEXT_CONTROL_OVERLAP_PX || line.height <= TEXT_CONTROL_OVERLAP_PX) continue;
            const raw: Box = { x: line.x, y: line.y, width: line.width, height: line.height };
            if (ownerScroller) {
              let list = rawLinesByScroller.get(ownerScroller);
              if (!list) {
                list = [];
                rawLinesByScroller.set(ownerScroller, list);
              }
              list.push(raw);
            }
            if (!allowOverlap) {
              const vis = shown(raw, textClips);
              const visInView = vis ? intersect(vis, viewport) : null;
              if (visInView && visInView.width > TEXT_CONTROL_OVERLAP_PX && visInView.height > TEXT_CONTROL_OVERLAP_PX) {
                textLines.push({ parent: element, textNode, lineIndex, raw: box, box: visInView, overlay, fixed: ownContext.fixed });
              }
            }
          }
        }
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
      const clips = (value: string) => value === "hidden" || value === "clip";
      let [overflowX, overflowY] = [
        style.overflowX === "visible" ? 0 : Math.max(0, element.scrollWidth - element.clientWidth),
        style.overflowY === "visible" ? 0 : Math.max(0, element.scrollHeight - element.clientHeight),
      ];
      // A clipping capsule whose child slides endlessly (an indeterminate bar) clips that child by design: judge the rest of its content.
      if (overflowX + overflowY > 0 && clips(style.overflowX) && clips(style.overflowY) && [...sliding].some((mover) => element.contains(mover) && mover !== element)) {
        [overflowX, overflowY] = [0, 0];
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if ([...sliding].some((mover) => mover.contains(node))) continue;
          let rect: DOMRect;
          if (node.nodeType === Node.TEXT_NODE) {
            if ((node.textContent ?? "").trim() === "") continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            rect = range.getBoundingClientRect();
          } else rect = (node as Element).getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) continue;
          overflowX = Math.max(overflowX, rect.right - box.x - box.width, box.x - rect.left);
          overflowY = Math.max(overflowY, rect.bottom - box.y - box.height, box.y - rect.top);
        }
        [overflowX, overflowY] = [Math.max(0, overflowX), Math.max(0, overflowY)];
      }
      capsules.set(element, { box, overflowX, overflowY });
    }
  }
  const scrollClips: ScrollClipSample[] = [];
  if (animated.size === 0) {
    for (const scroller of vScrollCandidates) {
      const lines = rawLinesByScroller.get(scroller);
      if (!lines || lines.length === 0) continue;
      const style = styleOf(scroller);
      const box = rectOf(scroller);
      const portLeft = box.x + scroller.clientLeft;
      const portRight = portLeft + scroller.clientWidth;
      const portTop = box.y + scroller.clientTop;
      const portBottom = portTop + scroller.clientHeight;
      const sliced: ScrollClipEdge[] = [];
      for (const side of ["top", "bottom"] as const) {
        const edgeY = side === "top" ? portTop : portBottom;
        if (side === "top" ? edgeY <= 1 || edgeY >= innerHeight : edgeY <= 0 || edgeY >= innerHeight - 1) continue;
        let worst: { line: Box; cutPx: number } | undefined;
        for (const line of lines) {
          if (line.x + line.width <= portLeft + 1 || line.x >= portRight - 1) continue;
          if (line.y < edgeY - 0.5 && line.y + line.height > edgeY + 0.5) {
            const cutPx = Math.min(edgeY - line.y, line.y + line.height - edgeY);
            if (!worst || cutPx > worst.cutPx) worst = { line, cutPx };
          }
        }
        if (worst) {
          sliced.push({
            side,
            line: worst.line,
            cutPx: worst.cutPx,
            framed: hasScrollBoundary(scroller, style, box, side, edgeY, styles, rects),
          });
        }
      }
      scrollClips.push({ element: scroller, box, sliced });
    }
  }
  let escapes: { escapes: EdgeEscape[]; framed: number } | null = null;
  if (animated.size === 0) {
    const lines: Placed[] = textLines.map((line) => ({ element: line.parent, box: line.box, overlay: line.overlay, fixed: line.fixed }));
    escapes = edgeEscapes([...controls, ...lines], new Set(lines));
  }
  return {
    boxes, layouts, visibleBoxes, texts, edges, shifts, inked, splitContainers, splitContent, capsules, declaredMoves,
    animated, moving, hidden, finiteAnimated, transforming, transformers, layoutFiniteAnimated, boxesAnimated, paintKeyframes, panelRow, borderAnimated, borderColorAnimated, scroll, focus: focusSample(), scrollers,
    worded, pinned, corners, opacityFades, backgroundFades, rounding, sliding, viewportWidth: document.documentElement.clientWidth,
    visibility, controls, textLines, borders, scrollClips, escapes, skeletons,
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

function comparable(before: Map<Element, Box> | undefined, after: Map<Element, Box>, previous: Snapshot | undefined, sample: Snapshot, suppressing: (snapshot: Snapshot) => Set<Element> = (snapshot) => snapshot.animated): number {
  if (!before || !previous || suppressing(previous).size > 0 || suppressing(sample).size > 0) return 0;
  return [...after.keys()].filter((element) => before.has(element)).length;
}

function createWatch(hooks: Hooks): LayoutWatch {
  const started = performance.now();
  const measures = { ...MEASURES };
  const unmeasured: Record<string, string> = {};
  const seenPhases = new Set<LayoutPhase>();
  const phaseFrames: Record<LayoutPhase, number> = { boot: 0, "panel-toggle": 0, split: 0 };
  const suppressedFrames: Record<LayoutPhase, number> = { boot: 0, "panel-toggle": 0, split: 0 };
  const observed = { boot: 0, panel: 0, container: 0, content: 0, capsule: 0, focus: 0, scroller: 0, text: 0, pinned: 0, fade: 0, transient: 0, textControl: 0, controlOverlap: 0, edge: 0, postSettle: 0, scrollClip: 0, skeleton: 0, fadeMasked: 0 };
  let capsuleSuppressedFrames = 0;
  const findings = new Map<string, Finding>();
  const elementIds = new Map<Element, number>();
  const foundElements = new Map<Finding["measure"], Set<Element>>();
  let phase: LayoutPhase = "boot";
  // Boot geometry and scroll jumps are judged only until endBoot(), so a later wait for a scroll thumb widens nothing they judge.
  let bootJudged = true;
  seenPhases.add(phase);
  let previous: Snapshot | undefined;
  let prevPrev: Snapshot | undefined;
  let previousAtMs = 0;
  let prevPrevAtMs = 0;
  let active = true;
  let inputSinceSample = false;
  let discreteInputSinceSample = false;
  let intended: Element | undefined;
  // Elements animated one sample before the previous one: an engine can paint an animation's last step a frame after it reports finished.
  let finishing = new Set<Element>();
  let lastAnimated = new Set<Element>();
  const precisionComparisons: Record<LayoutPhase, number> = { boot: 0, "panel-toggle": 0, split: 0 };
  const restingEdges: Record<LayoutPhase, number> = { boot: 0, "panel-toggle": 0, split: 0 };
  const inputEvents = ["pointerdown", "pointerup", "pointermove", "mousedown", "mouseup", "mousemove", "click", "keydown", "keyup", "wheel", "touchstart", "touchmove", "touchend", "input", "scroll"];
  const onInput = () => { inputSinceSample = true; };
  for (const event of inputEvents) window.addEventListener(event, onInput, true);
  const discreteInputEvents = ["pointerdown", "mousedown", "click", "keydown", "wheel", "touchstart", "input"];
  const onDiscreteInput = () => { discreteInputSinceSample = true; };
  for (const event of discreteInputEvents) window.addEventListener(event, onDiscreteInput, true);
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
  const transientTrack = new Map<Element, { status: "visible" | "gone"; beforeBox: Box; goneReason?: string; goneAtEnd?: boolean; goneAnimations?: Animation[] }>();
  const motionTrack = new Map<Element, { movingFrames: number; stableFrames: number }>();
  const postSettleWatches = new Map<Element, { untilMs: number; baselineBox: Box; baselineBorders: BorderWidths; baselineSnapshot: Snapshot }>();
  const endedTransitions = new Set<Element>();
  // Whether an animation that could move a box ended since the last sample, and in the gap before that one.
  let boxAnimationEnded = false;
  let previousBoxAnimationEnded = false;
  const onTransitionEnd = (event: Event) => {
    const paintOnly = event instanceof TransitionEvent
      ? PAINT_ONLY_PROPERTY.test(event.propertyName)
      : event instanceof AnimationEvent && Boolean(previous?.paintKeyframes.has(event.animationName));
    if (!paintOnly) boxAnimationEnded = true;
    if (event.target instanceof Element) endedTransitions.add(event.target);
  };
  window.addEventListener("transitionend", onTransitionEnd, true);
  window.addEventListener("animationend", onTransitionEnd, true);
  let readyResolve!: () => void;
  const ready = new Promise<void>((resolve) => (readyResolve = resolve));

  const contextIds = new Map<Element, string>();
  const contexted = { kept: 0 };
  const contextLinks: Links<Element> = {
    parent: (node) => node.parentElement,
    previous: (node) => node.previousElementSibling,
    id: (node) => {
      if (!contextIds.has(node)) contextIds.set(node, `e${contextIds.size + 1}`);
      return contextIds.get(node)!;
    },
  };

  /** `context` is built only for a finding that wins its element's slot and fits the run's bound, so it stays with its winning frame. */
  function record(finding: Finding, element: Element, context?: () => MoveContext | undefined): void {
    if (!elementIds.has(element)) elementIds.set(element, elementIds.size);
    const key = `${finding.measure}\u0000${elementIds.get(element)}${finding.measure === "restingOffPixelElements" ? `\u0000${finding.measurement}` : ""}`;
    keepWinner(findings, key, finding, context, contexted, CONTEXT_PER_RUN);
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
    hidden?: [Set<Element>, Set<Element>],
    transformed?: [Snapshot, Snapshot],
    diagnostic?: [Snapshot, Snapshot],
  ): void {
    if (wasAnimated.size > 0 || nowAnimated.size > 0) return;
    const contextsHere = { made: 0 };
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
    // A toggle that says something else once it is pressed ("Show more", then "Show less") may change width with its words: it is
    // the control answering the press, and only its own text and the words inside it count. Its start edge and height still hold.
    const relabelled = (element: Element) => {
      const [said, says] = [texts?.before.get(element), texts?.after.get(element)];
      return said !== undefined && says !== undefined && said !== says && element.closest("button, [role='button'], a[href]") !== null;
    };
    // A panel that opens or closes along the inline axis takes its width from what sits beside it. Such an element keeps its
    // height, keeps either its start edge or its width, and ends where the panel starts once it is open: it gave up at least the
    // panel's width and no more than the room it shared with the panel. Anything else beside the panel that moves still counts.
    const panelDw = (panelAfter?.width ?? 0) - (panelBefore?.width ?? 0);
    const yieldsToPanel = (dy: number, dx: number, dw: number, dh: number, beforeBox: Box, afterBox: Box) => {
      const panel = panelDw > 0 ? panelAfter : panelBefore;
      if (!panel || Math.abs(panelDw) < 1 || Math.abs(dy) >= 1 || Math.abs(dh) >= 1 || (Math.abs(dx) >= 1 && Math.abs(dw) >= 1)) return false;
      const [closed, open] = panelDw > 0 ? [beforeBox, afterBox] : [afterBox, beforeBox];
      const gave = closed.x + closed.width - (open.x + open.width);
      return gave >= Math.abs(panelDw) - 1 && closed.x + closed.width <= panel.x + panel.width + 1 && open.x + open.width <= panel.x + 1;
    };
    const intendedReflow = (element: Element, dy: number, dx: number, dw: number, dh: number, beforeBox: Box, afterBox: Box) => {
      if (phase === "split" && intended !== undefined && intended.matches('[data-ouro="composer"]')) {
        // A composer's own edge sets its height: the box and the text in it take the new height and keep their sides and width.
        return (element === intended || (intended.contains(element) && element.matches('textarea, [data-ouro-part="editor"]'))) && Math.abs(dx) < 1 && Math.abs(dw) < 1;
      }
      if (phase === "split" && intended !== undefined) {
        // A separator sizes the panels either side of it: they trade length along the split's own axis, and nothing else about them moves.
        const sibling = element !== intended && element.parentElement === intended.parentElement;
        const stacked = element.parentElement !== null && getComputedStyle(element.parentElement).flexDirection.startsWith("column");
        const along = stacked ? Math.abs(dx) < 1 && Math.abs(dw) < 1 : Math.abs(dy) < 1 && Math.abs(dh) < 1;
        return (element === intended || sibling) && element.matches('[data-ouro="resizable-panel"]') && along;
      }
      if (phase !== "panel-toggle" || intended === undefined) return false;
      if (intended.contains(element)) return true;
      if (!element.contains(intended) && yieldsToPanel(dy, dx, dw, dh, beforeBox, afterBox)) return true;
      if (element.contains(intended)) return Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(dw) < 1 && Math.abs(dh - panelDh) < 1;
      const follows = Boolean(intended.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING);
      if (follows && Math.abs(dx) < 1 && Math.abs(dh) < 1 && Math.abs(dy - panelDh) < 1 && relabelled(element)) return true;
      return follows && Math.abs(dx) < 1 && Math.abs(dw) < 1 && Math.abs(dh) < 1 && Math.abs(dy - panelDh) < 1;
    };
    for (const move of moves(before, after, frame, Math.round(atMs), describe)) {
      const element = named.get(move.element);
      if (!element) continue;
      if (hidden && hidden[0].has(element) && hidden[1].has(element)) continue;
      // A box a transform animation scales or moves, whose own layout box held within the threshold between the samples, only
      // drew differently: the first or last step of a scale-in is a visual change, where a displaced layout box still counts.
      if (transformed) {
        const [was, is] = transformed;
        const drawn = (snapshot: Snapshot) => {
          for (let node: Element | null = element; node; node = node.parentElement) if (snapshot.transformers.has(node)) return true;
          return false;
        };
        const layoutOf = (snapshot: Snapshot) => (snapshot.layouts.has(element) ? snapshot.layouts.get(element) : snapshot.boxes.get(element));
        const [layoutBefore, layoutAfter] = [layoutOf(was), layoutOf(is)];
        if ((drawn(was) || drawn(is)) && layoutBefore && layoutAfter && !delta(layoutBefore, layoutAfter)) continue;
      }
      const beforeBox = before.get(element)!;
      const afterBox = after.get(element)!;
      if (intendedReflow(element, move.dy, move.dx, move.dw, move.dh, beforeBox, afterBox)) continue;
      if ((phase !== "panel-toggle" && arrived(element, beforeBox, afterBox)) || (seenOnly && (!seen(beforeBox) && !seen(afterBox) || endUnseen(element, beforeBox, afterBox)))) continue;
      const valuePx = Math.max(Math.abs(move.dx), Math.abs(move.dy), Math.abs(move.dw), Math.abs(move.dh));
      const context = diagnostic ? comparisonBuilder(() => moveContext(element, diagnostic[0], diagnostic[1], contextLinks), contextsHere, CONTEXT_PER_COMPARISON) : undefined;
      record({ measure, phase, element: move.element, measurement: "bounding-box", frame, atMs: Math.round(atMs), valuePx, before: beforeBox, after: afterBox }, element, context);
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
      // A control inside the panel the toggle names (a sidebar collapsing to its rail) moves as the toggle intends.
      if (phase === "panel-toggle" && intended?.contains(element)) continue;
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

  /**
   * An element whose opacity is fading whose box moves or resizes by at least 2 CSS px in one frame with no geometry
   * animation, no transform animation and no scrolling to carry it: the fade hides a layout jump instead of the layout
   * easing there.
   */
  function recordFadeMaskedJumps(before: Snapshot, after: Snapshot, atMs: number): void {
    if (scrolled(before, after)) return;
    for (const element of after.opacityFades) {
      const was = before.boxes.get(element);
      const now = after.boxes.get(element);
      if (!was || !now) continue;
      const own = (set: Set<Element>) => [...set].some((target) => target === element || target.contains(element));
      if (own(before.animated) || own(after.animated) || own(before.sliding) || own(after.sliding) || own(before.transforming) || own(after.transforming)) continue;
      observed.fadeMasked += 1;
      // A parent that carries the element along (content grew above it) is the parent's layout, not the fade hiding a jump.
      const parent = element.parentElement;
      const parentWas = parent ? before.boxes.get(parent) : undefined;
      const parentNow = parent ? after.boxes.get(parent) : undefined;
      const carried = (own: number, by: number) => (Math.abs(own - by) < FADE_MASKED_JUMP_PX ? own - by : own);
      const dx = parentWas && parentNow ? parentNow.x - parentWas.x : 0;
      const dy = parentWas && parentNow ? parentNow.y - parentWas.y : 0;
      const valuePx = Math.max(Math.abs(carried(now.x - was.x, dx)), Math.abs(carried(now.y - was.y, dy)), Math.abs(now.width - was.width), Math.abs(now.height - was.height));
      if (valuePx < FADE_MASKED_JUMP_PX) continue;
      record({ measure: "fadeMaskedJumps", phase, element: describe(element), measurement: "box-jump-during-fade", frame, atMs: Math.round(atMs), valuePx, before: was, after: now }, element);
    }
  }

  const isClearlyVisible = (state: ElementVisibility | undefined): state is ElementVisibility & { visible: Box } =>
    Boolean(
      state &&
      !state.hidden &&
      state.painted &&
      state.inViewport &&
      state.visible &&
      state.visible.height > TRANSIENT_VISIBLE_HEIGHT_PX &&
      state.visible.width > TRANSIENT_VISIBLE_HEIGHT_PX &&
      state.opacity > TRANSIENT_VISIBLE_OPACITY,
    );

  /**
   * Elements that were clearly visible (height > 2px, opacity > 0.1, not clipped away), vanish mid-transition
   * (height <= 1px, opacity < 0.05, hidden or completely clipped by an ancestor), and reappear without a second discrete user action.
   */
  let finishedLastSample = new WeakSet<Animation>();
  const isRunning = (a: Animation) => a.playState === "running" && Number(a.effect?.getComputedTiming().duration) > 0;
  const animationsAround = (element: Element): Animation[] => {
    const found: Animation[] = [];
    for (let node: Element | null = element; node; node = node.parentElement) found.push(...node.getAnimations().filter(isRunning));
    return found;
  };
  // WebKit also reads a transition's first value on its last frame, so an element read mid-fade as gone looks back for that frame: only the very animation that was running when it vanished, now ending, is excused; a new or reversed one is not.
  const finishesGoneAnimation = (element: Element, goneAnimations: Animation[] | undefined): boolean =>
    Boolean(goneAnimations?.some((a) => {
      if (a.playState === "finished") return !finishedLastSample.has(a);
      const duration = Number(a.effect?.getComputedTiming().duration);
      return a.playState === "running" && Number(a.currentTime) >= duration - TRANSIENT_END_FRAME_MS && animationsAround(element).includes(a);
    }));
  function recordTransientDisappearances(before: Snapshot | undefined, after: Snapshot, atMs: number): void {
    const goneReasonOf = (state: ElementVisibility | undefined): string | undefined => {
      if (!state) return undefined;
      if (state.hidden) return "vanished-hidden";
      if (state.box.height <= TRANSIENT_GONE_HEIGHT_PX) return "vanished-collapsed";
      if (state.opacity < TRANSIENT_GONE_OPACITY) return "vanished-opacity";
      if (!state.visible || state.visible.height <= TRANSIENT_GONE_HEIGHT_PX || state.visible.width <= TRANSIENT_GONE_HEIGHT_PX) return "vanished-clipped";
      return undefined;
    };
    const didScroll = Boolean(before && scrolled(before, after));
    // A second discrete user action while an element is already gone (close click then open click) is intentional, not transient.
    if (discreteInputSinceSample) {
      for (const [element, entry] of transientTrack) {
        if (entry.status === "gone") transientTrack.delete(element);
      }
    }
    const reappeared: { element: Element; beforeBox: Box; afterBox: Box; reason: string }[] = [];
    for (const [element, state] of after.visibility) {
      if (!isClearlyVisible(state)) continue;
      const entry = transientTrack.get(element);
      if (entry?.status === "gone" && !entry.goneAtEnd && !finishesGoneAnimation(element, entry.goneAnimations)) {
        reappeared.push({ element, beforeBox: entry.beforeBox, afterBox: state.visible, reason: entry.goneReason ?? "vanished-hidden" });
      }
      transientTrack.set(element, { status: "visible", beforeBox: state.visible });
      if (phaseFrames[phase] >= 3) observed.transient += 1;
    }
    for (const [element, entry] of transientTrack) {
      if (!element.isConnected) {
        transientTrack.delete(element);
        continue;
      }
      if (entry.status !== "visible") continue;
      const state = after.visibility.get(element);
      if (isClearlyVisible(state)) continue;
      if (didScroll) {
        transientTrack.delete(element);
        continue;
      }
      const reason = goneReasonOf(state);
      if (reason === "vanished-opacity" && element.parentElement?.closest("[data-ouro][data-loading]")) {
        // A loading control hands its label to the spinner by design; the control itself vanishing would not be excused.
        transientTrack.delete(element);
        continue;
      }
      if (reason) {
        entry.status = "gone";
        entry.goneReason = reason;
        entry.goneAnimations = animationsAround(element);
        // WebKit reads a transition's first value for the frame it ends on (an animation already finished, or finishing on this very sample, counts); the element is not gone, its clock is at the end.
        for (let node: Element | null = element; node && !entry.goneAtEnd; node = node.parentElement) {
          entry.goneAtEnd = node.getAnimations().some((a) => {
            const duration = Number(a.effect?.getComputedTiming().duration);
            if (a.playState === "finished") return !finishedLastSample.has(a);
            return a.playState === "running" && duration > 0 && Number(a.currentTime) >= duration - TRANSIENT_END_FRAME_MS;
          });
        }
      }
    }
    // An animation that finished on an earlier sample is not on its final frame: only one that finishes now is exempt above.
    finishedLastSample = new WeakSet(document.getAnimations().filter((a) => a.playState === "finished"));
    if (reappeared.length > 0) {
      const reappearedSet = new Set(reappeared.map((item) => item.element));
      for (const item of reappeared) {
        let ancestorReappeared = false;
        for (let node = item.element.parentElement; node; node = node.parentElement) {
          if (reappearedSet.has(node)) {
            ancestorReappeared = true;
            break;
          }
        }
        if (ancestorReappeared) continue;
        record({
          measure: "transientDisappearances",
          phase,
          element: describe(item.element),
          measurement: item.reason,
          frame,
          atMs: Math.round(atMs),
          valuePx: item.beforeBox.height,
          before: item.beforeBox,
          after: item.afterBox,
        }, item.element);
      }
    }
  }

  /**
   * Visible text line boxes overlapping sibling interactive controls by more than 1px in both dimensions, and visible
   * sibling controls overlapping each other, at rest or on any sampled animation frame (feel/overlaps.ts says what is
   * excluded: controls around or inside each other, different overlay or fixed layers, a surface drawn over on purpose,
   * and elements marked data-ouro-allow="overlap").
   */
  function recordOverlaps(sample: Snapshot, atMs: number): void {
    // A browser reads a running or finishing transform at the moment of each rectangle read, so two boxes (or a text
    // node's range and its parent) sampled during the DOM walk can differ by the time between their reads. Any apparent
    // overlap is re-read back to back and judged where both stand together; a pair whose boxes keep moving between reads
    // is not judged.
    const rectOf = (element: Element): Box => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    const drifted = (first: Box, second: Box): boolean =>
      Math.abs(first.x - second.x) > 0.5 ||
      Math.abs(first.y - second.y) > 0.5 ||
      Math.abs(first.width - second.width) > 0.5 ||
      Math.abs(first.height - second.height) > 0.5;
    const move = (box: Box, from: Box, to: Box): Box => {
      const sx = from.width > 0 ? to.width / from.width : 1;
      const sy = from.height > 0 ? to.height / from.height : 1;
      return {
        x: to.x + (box.x - from.x) * sx,
        y: to.y + (box.y - from.y) * sy,
        width: box.width * sx,
        height: box.height * sy,
      };
    };
    const viewport: Box = { x: 0, y: 0, width: innerWidth, height: innerHeight };
    const freshTextBox = (line: TextLineSample): Box | null => {
      if (!line.textNode.isConnected) return null;
      const range = document.createRange();
      range.selectNodeContents(line.textNode);
      const rect = range.getClientRects()[line.lineIndex];
      if (!rect || rect.width <= TEXT_CONTROL_OVERLAP_PX || rect.height <= TEXT_CONTROL_OVERLAP_PX) return null;
      const raw: Box = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      const parentBox = rectOf(line.parent);
      const style = getComputedStyle(line.parent);
      const ownPaint = /paint|strict|content/.test(style.contain);
      const ownClipX = ownPaint || style.overflowX !== "visible";
      const ownClipY = ownPaint || style.overflowY !== "visible";
      const clips = clipsOf(line.parent);
      if (ownClipX || ownClipY) {
        clips.push({
          x: ownClipX ? parentBox.x + (parseFloat(style.borderLeftWidth) || 0) : -Infinity,
          y: ownClipY ? parentBox.y + (parseFloat(style.borderTopWidth) || 0) : -Infinity,
          width: ownClipX ? Math.max(0, parentBox.width - (parseFloat(style.borderLeftWidth) || 0) - (parseFloat(style.borderRightWidth) || 0)) : Infinity,
          height: ownClipY ? Math.max(0, parentBox.height - (parseFloat(style.borderTopWidth) || 0) - (parseFloat(style.borderBottomWidth) || 0)) : Infinity,
        });
      }
      const vis = shown(raw, clips);
      const visInView = vis ? intersect(vis, viewport) : null;
      return visInView && visInView.width > TEXT_CONTROL_OVERLAP_PX && visInView.height > TEXT_CONTROL_OVERLAP_PX ? visInView : null;
    };
    const togetherText = (line: TextLineSample, control: ControlSample): [Box, Box] | null => {
      let first = freshTextBox(line);
      let second = rectOf(control.element);
      let again = freshTextBox(line);
      let againB = rectOf(control.element);
      if (!first || !again) return null;
      if (drifted(first, again) || drifted(second, againB)) {
        first = freshTextBox(line);
        second = rectOf(control.element);
        again = freshTextBox(line);
        againB = rectOf(control.element);
        if (!first || !again || drifted(first, again) || drifted(second, againB)) return null;
      }
      return [first, move(control.box, control.raw, second)];
    };
    const together = (a: Element, boxA: Box, rawA: Box, b: Element, boxB: Box, rawB: Box): [Box, Box] | null => {
      let first = rectOf(a);
      let second = rectOf(b);
      let again = rectOf(a);
      let againB = rectOf(b);
      if (drifted(first, again) || drifted(second, againB)) {
        first = rectOf(a);
        second = rectOf(b);
        again = rectOf(a);
        againB = rectOf(b);
        if (drifted(first, again) || drifted(second, againB)) return null;
      }
      return [move(boxA, rawA, first), move(boxB, rawB, second)];
    };
    if (sample.skeletons.length > 0) {
      for (const line of sample.textLines) {
        observed.skeleton += 1;
        const over = textOverSkeleton({ element: line.parent, box: line.box, overlay: line.overlay, fixed: line.fixed }, sample.skeletons);
        if (!over) continue;
        record({
          measure: "textOverSkeleton",
          phase,
          element: describe(line.parent),
          measurement: over.floating ? "text-floats-over-skeleton-pane" : "text-overlaps-skeleton",
          frame,
          atMs: Math.round(atMs),
          valuePx: Math.min(over.overlap.width, over.overlap.height),
          before: line.box,
          after: over.skeleton.box,
        }, line.parent);
      }
    }
    for (const [index, control] of sample.controls.entries()) {
      for (const line of sample.textLines) {
        const text = { element: line.parent, box: line.box, overlay: line.overlay, fixed: line.fixed };
        if (!siblings(text, control)) continue;
        observed.textControl += 1;
        let overlap = textCollides(text, control);
        if (overlap) {
          const pair = togetherText(line, control);
          if (!pair) continue;
          const [lineBox, controlBox] = pair;
          overlap = textCollides({ ...text, box: lineBox }, { ...control, box: controlBox });
        }
        if (!overlap) continue;
        record({
          measure: "textControlCollisions",
          phase,
          element: describe(line.parent),
          measurement: "text-overlaps-control",
          frame,
          atMs: Math.round(atMs),
          valuePx: Math.min(overlap.width, overlap.height),
          before: line.box,
          after: control.box,
        }, line.parent);
      }
      for (const other of sample.controls.slice(index + 1)) {
        if (!siblings(control, other)) continue;
        observed.controlOverlap += 1;
        let overlap = controlsCollide(control, other);
        if (overlap) {
          const pair = together(control.element, control.box, control.raw, other.element, other.box, other.raw);
          if (!pair) continue;
          const [controlBox, otherBox] = pair;
          overlap = controlsCollide({ ...control, box: controlBox }, { ...other, box: otherBox });
        }
        if (!overlap) continue;
        // The later control in document order is the one that moved onto the other.
        const [first, second] = control.element.compareDocumentPosition(other.element) & Node.DOCUMENT_POSITION_FOLLOWING ? [control, other] : [other, control];
        record({
          measure: "controlOverlaps",
          phase,
          element: describe(second.element),
          measurement: "control-overlaps-control",
          frame,
          atMs: Math.round(atMs),
          valuePx: Math.min(overlap.width, overlap.height),
          before: first.box,
          after: second.box,
        }, second.element);
      }
    }
  }

  function cleanBorderHandoff(
    element: Element,
    sideIndex: number,
    before: Snapshot,
    after: Snapshot,
    was: BorderWidths,
    now: BorderWidths,
  ): boolean {
    if (Math.abs(was.layout[sideIndex]! - now.layout[sideIndex]!) >= POST_SETTLE_BORDER_PX) return false;
    const scope = element.closest("[data-ouro]") ?? element.parentElement;
    if (!scope) return false;
    const elBefore = before.visibleBoxes.get(element) ?? after.visibleBoxes.get(element);
    const elAfter = after.visibleBoxes.get(element) ?? before.visibleBoxes.get(element);
    if (!elBefore || !elAfter) return false;
    const sameBox = (a: Box, b: Box) =>
      Math.abs(a.x - b.x) <= 1.5 && Math.abs(a.y - b.y) <= 1.5 && Math.abs(a.width - b.width) <= 1.5 && Math.abs(a.height - b.height) <= 1.5;
    if (was.painted[sideIndex] === 0 && now.painted[sideIndex]! >= POST_SETTLE_BORDER_PX) {
      for (const [other, otherBefore] of before.borders) {
        if (other === element || !scope.contains(other)) continue;
        const otherBox = before.visibleBoxes.get(other);
        if (!otherBox || !sameBox(elBefore, otherBox)) continue;
        if (Math.abs(otherBefore.painted[sideIndex]! - now.painted[sideIndex]!) >= POST_SETTLE_BORDER_PX) continue;
        const otherAfter = after.borders.get(other);
        if (!otherAfter || otherAfter.painted[sideIndex] === 0) return true;
      }
    } else if (was.painted[sideIndex]! >= POST_SETTLE_BORDER_PX && now.painted[sideIndex] === 0) {
      for (const [other, otherAfter] of after.borders) {
        if (other === element || !scope.contains(other)) continue;
        const otherBox = after.visibleBoxes.get(other);
        if (!otherBox || !sameBox(elAfter, otherBox)) continue;
        if (Math.abs(otherAfter.painted[sideIndex]! - was.painted[sideIndex]!) >= POST_SETTLE_BORDER_PX) continue;
        const otherBefore = before.borders.get(other);
        if (!otherBefore || otherBefore.painted[sideIndex] === 0) return true;
      }
    }
    return false;
  }

  /**
   * After a transition/animation reports finished or a moving element's box stabilizes for 2 consecutive frames,
   * continues sampling for 150ms and flags any >= 1px bounding-box snap or >= 0.5px painted border-width snap on
   * the transitioning container or its siblings.
   */
  function recordPostSettleSnaps(before: Snapshot, after: Snapshot, atMs: number): void {
    const didScroll = scrolled(before, after);
    if (discreteInputSinceSample || didScroll) {
      postSettleWatches.clear();
      motionTrack.clear();
      endedTransitions.clear();
      return;
    }

    const boxDelta = (a: Box, b: Box) =>
      Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.width - b.width), Math.abs(a.height - b.height));

    // A component that says it is moving (data-ouro-moving) in this frame, as the Composer does while its
    // pinned, clipped box plays its move, is in its own transition, as are the siblings it pushes: their jump is that move's, not a snap after settling.
    const movingNow = after.declaredMoves;
    // A slow tail can look still for two samples while it is still sizing the wrappers
    // above it. Follow only the subpixel height change carried unchanged through them.
    const carriedHeights = new Map<Element, number>();
    for (const [moving, move] of movingNow) {
      const prior = before.declaredMoves.get(moving);
      if (!move || !prior || (!move.resizing && !prior.resizing)) continue;
      // Computed margins serialize as decimal strings; compare them in the box's layout units.
      const dh = Math.round((move.height - prior.height) / LAYOUT_UNIT) * LAYOUT_UNIT;
      if (!dh || Math.abs(dh) >= POST_SETTLE_SHIFT_PX) continue;
      for (let parent = moving.parentElement; parent; parent = parent.parentElement) {
        const was = before.visibleBoxes.get(parent);
        const now = after.visibleBoxes.get(parent);
        if (!was || !now || now.y !== was.y || now.height - was.height !== dh) break;
        carriedHeights.set(parent, dh);
      }
    }
    const inOwnMove = (element: Element) => {
      for (let node: Element | null = element; node; node = node.parentElement) {
        if (movingNow.has(node)) return true;
        // The siblings a moving box pushes along are in its move too.
        for (const sibling of node.parentElement?.children ?? []) if (movingNow.has(sibling)) return true;
      }
      return false;
    };

    const watchGroup = (target: Element, baseline: Snapshot, windowEndMs: number) => {
      const members = target.parentElement ? [target, ...target.parentElement.children] : [target];
      for (const member of new Set(members)) {
        const baseBox = baseline.visibleBoxes.get(member);
        const baseBorders = baseline.borders.get(member);
        if (!baseBox || !baseBorders) continue;
        const existing = postSettleWatches.get(member);
        if (!existing || windowEndMs > existing.untilMs) {
          postSettleWatches.set(member, { untilMs: windowEndMs, baselineBox: baseBox, baselineBorders: baseBorders, baselineSnapshot: baseline });
        }
      }
    };

    const checkBorderSnap = (element: Element, baseSnapshot: Snapshot, baseBorders: BorderWidths, nowBorders: BorderWidths, baseBox: Box, nowBox: Box) => {
      if (baseSnapshot.borderAnimated.has(element) || after.borderAnimated.has(element)) return;
      if (after.borderColorAnimated.has(element)) baseSnapshot.borderColorAnimated.add(element);
      const colorFaded = baseSnapshot.borderColorAnimated.has(element);
      let worst = 0;
      for (let i = 0; i < 4; i++) {
        const diff = Math.abs(nowBorders.painted[i]! - baseBorders.painted[i]!);
        if (colorFaded && nowBorders.layout[i] === baseBorders.layout[i]) continue;
        if (diff >= POST_SETTLE_BORDER_PX && !cleanBorderHandoff(element, i, baseSnapshot, after, baseBorders, nowBorders)) {
          worst = Math.max(worst, diff);
        }
      }
      if (worst >= POST_SETTLE_BORDER_PX) {
        record({
          measure: "postSettleSnaps",
          phase,
          element: describe(element),
          measurement: "post-settle-border-snap",
          frame,
          atMs: Math.round(atMs),
          valuePx: worst,
          before: baseBox,
          after: nowBox,
        }, element);
      }
    };

    const hasAnimatedAncestor = (element: Element, animatedSet: Set<Element>): boolean => {
      if (animatedSet.size === 0) return false;
      for (let node: Element | null = element; node; node = node.parentElement) {
        if (animatedSet.has(node)) return true;
      }
      return false;
    };

    // Two identical samples can start a watch mid-collapse. Follow only the height the same
    // advancing grid row passes to a wrapper or to the position of a following row.
    const rowDh = before.panelRow && after.panelRow && before.panelRow.transition === after.panelRow.transition &&
      before.panelRow.progress !== after.panelRow.progress
      ? after.panelRow.height - before.panelRow.height
      : 0;

    // Nobody sees a box's own edges change while it is off screen or fully clipped, as a virtual list's spacer is above the fold.
    // Out of view at both ends only: one that enters or leaves is still compared.
    const outOfView = (element: Element, from: Snapshot) =>
      from.visibility.get(element)?.inViewport === false && after.visibility.get(element)?.inViewport === false;

    // 1. Evaluate active post-settle watch windows before opening new ones.
    for (const [element, watch] of postSettleWatches) {
      if (atMs > watch.untilMs || hasAnimatedAncestor(element, after.layoutFiniteAnimated)) {
        postSettleWatches.delete(element);
        continue;
      }
      const nowBox = after.visibleBoxes.get(element);
      const nowBorders = after.borders.get(element);
      if (!nowBox || !nowBorders) {
        postSettleWatches.delete(element);
        continue;
      }
      if (inOwnMove(element)) {
        // The declared move owns these frames, so the watch starts again from here and a snap when the move clears still counts.
        watch.baselineBox = nowBox;
        watch.baselineBorders = nowBorders;
        watch.baselineSnapshot = after;
        continue;
      }
      const carried = carriedHeights.get(element);
      if (carried !== undefined) watch.baselineBox = { ...watch.baselineBox, height: watch.baselineBox.height + carried };
      if (rowDh && intended) {
        const was = before.visibleBoxes.get(element);
        if (was && carried === undefined && nowBox.height - was.height === rowDh && element.contains(intended)) {
          watch.baselineBox = { ...watch.baselineBox, height: watch.baselineBox.height + rowDh };
        } else if (was && nowBox.y - was.y === rowDh && (intended.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING)) {
          watch.baselineBox = { ...watch.baselineBox, y: watch.baselineBox.y + rowDh };
        }
      }
      if (outOfView(element, watch.baselineSnapshot)) continue;
      observed.postSettle += 1;
      const shiftPx = boxDelta(watch.baselineBox, nowBox);
      if (shiftPx >= POST_SETTLE_SHIFT_PX) {
        record({
          measure: "postSettleSnaps",
          phase,
          element: describe(element),
          measurement: "post-settle-box-snap",
          frame,
          atMs: Math.round(atMs),
          valuePx: shiftPx,
          before: watch.baselineBox,
          after: nowBox,
        }, element);
      }
      checkBorderSnap(element, watch.baselineSnapshot, watch.baselineBorders, nowBorders, watch.baselineBox, nowBox);
    }

    // After a stall, a box may have changed because a transition moved it between two samples. A fade moves nothing, so when
    // only fades ran, a box that changed as one ended still jumped.
    const stalled = atMs - previousAtMs > STALLED_SAMPLE_GAP_MS || previousAtMs - prevPrevAtMs > STALLED_SAMPLE_GAP_MS;
    const movedUnseen = stalled &&
      (boxAnimationEnded || previousBoxAnimationEnded || after.boxesAnimated || before.boxesAnimated || Boolean(prevPrev?.boxesAnimated));

    // 2. Detect finite CSS / Web Animations that just reported finished (by polling or transitionend/animationend).
    const finishedTargets = new Set<Element>(endedTransitions);
    endedTransitions.clear();
    for (const target of before.finiteAnimated) {
      if (!hasAnimatedAncestor(target, after.finiteAnimated)) finishedTargets.add(target);
    }
    for (const target of finishedTargets) {
      if (hasAnimatedAncestor(target, after.finiteAnimated) || hasAnimatedAncestor(target, after.layoutFiniteAnimated)) continue;
      const prevBox = before.visibleBoxes.get(target);
      const prevPrevBox = prevPrev?.visibleBoxes.get(target);
      const inTransform = hasAnimatedAncestor(target, before.transforming) || Boolean(prevPrev && hasAnimatedAncestor(target, prevPrev.transforming));
      const alreadyStable = !inTransform && !movedUnseen && Boolean(prevBox && prevPrevBox && boxDelta(prevPrevBox, prevBox) < BOX_THRESHOLD_PX);
      const members = target.parentElement ? [target, ...target.parentElement.children] : [target];
      for (const member of new Set(members)) {
        const wasBox = before.visibleBoxes.get(member);
        const nowBox = after.visibleBoxes.get(member);
        const wasBorders = before.borders.get(member);
        const nowBorders = after.borders.get(member);
        if (wasBox && nowBox && wasBorders && nowBorders && !outOfView(member, before)) {
          if (alreadyStable && before.finiteAnimated.has(target)) {
            observed.postSettle += 1;
            const shiftPx = boxDelta(wasBox, nowBox);
            if (shiftPx >= POST_SETTLE_SHIFT_PX) {
              record({
                measure: "postSettleSnaps",
                phase,
                element: describe(member),
                measurement: "post-settle-box-snap",
                frame,
                atMs: Math.round(atMs),
                valuePx: shiftPx,
                before: wasBox,
                after: nowBox,
              }, member);
            }
          }
          if (before.finiteAnimated.has(target)) {
            checkBorderSnap(member, before, wasBorders, nowBorders, wasBox, nowBox);
          }
        }
      }
      watchGroup(target, after, atMs + POST_SETTLE_WINDOW_MS);
    }

    // 3. Detect JS / rAF height or transform transitions that stabilize for 2 consecutive frames.
    for (const [element, nowBox] of after.visibleBoxes) {
      if (
        hasAnimatedAncestor(element, after.finiteAnimated) ||
        hasAnimatedAncestor(element, before.finiteAnimated) ||
        hasAnimatedAncestor(element, after.layoutFiniteAnimated) ||
        hasAnimatedAncestor(element, before.layoutFiniteAnimated)
      ) {
        motionTrack.delete(element);
        continue;
      }
      const wasBox = before.visibleBoxes.get(element);
      if (!wasBox) continue;
      const moved = boxDelta(wasBox, nowBox) >= BOX_THRESHOLD_PX;
      const state = motionTrack.get(element) ?? { movingFrames: 0, stableFrames: 0 };
      if (moved) {
        state.movingFrames += 1;
        state.stableFrames = 0;
        motionTrack.set(element, state);
      } else if (state.movingFrames >= 2) {
        state.stableFrames += 1;
        if (state.stableFrames >= 2) {
          watchGroup(element, after, atMs + POST_SETTLE_WINDOW_MS);
          motionTrack.delete(element);
        } else {
          motionTrack.set(element, state);
        }
      } else {
        motionTrack.delete(element);
      }
    }
  }

  /** Controls and text lines that run past the edge their container draws, where it doesn't clip them (at rest). */
  function recordEdgeEscapes(sample: Snapshot, atMs: number): void {
    if (!sample.escapes) return;
    observed.edge += sample.escapes.framed;
    for (const { item, container, px, side } of sample.escapes.escapes) {
      const { x, y, width, height } = container.getBoundingClientRect();
      record({
        measure: "containerEdgeEscapes",
        phase,
        element: describe(item.element),
        measurement: `escapes-${side}-edge`,
        frame,
        atMs: Math.round(atMs),
        valuePx: px,
        before: item.box,
        after: { x, y, width, height },
      }, item.element);
    }
  }

  /**
   * Overflowing vertical scroll viewports whose rendered text line boxes are sliced mid-glyph at the top or bottom
   * clip edge without a visible physical boundary (border, luminance step, inset divider shadow, or fade affordance).
   */
  function recordUnframedScrollClips(sample: Snapshot, atMs: number): void {
    for (const clip of sample.scrollClips) {
      observed.scrollClip += 1;
      for (const edge of clip.sliced) {
        if (edge.framed) continue;
        record({
          measure: "unframedScrollClips",
          phase,
          element: describe(clip.element),
          measurement: `unframed-${edge.side}-scroll-clip`,
          frame,
          atMs: Math.round(atMs),
          valuePx: edge.cutPx,
          before: edge.line,
          after: clip.box,
        }, clip.element);
      }
    }
  }

  /** One engine layout unit (1/64 px): a size re-measured by a single unit is rounding, and paints the same pixels. */
  const LAYOUT_UNIT = 1 / 64;
  const rowParents = new Map<Element, number>();
  const snappedRows = new Map<string, { element: Element; physicalPosition: number; after: Box }[]>();

  function update(sample: Snapshot, atMs: number): void {
    frame += 1;
    phaseFrames[phase] += 1;
    if ((phase === "panel-toggle" ? sample.moving : sample.animated).size > 0) suppressedFrames[phase] += 1;
    if (previous && !inputSinceSample && !scrolled(previous, sample) && previous.animated.size === 0 && sample.animated.size === 0) {
      for (const [element, after] of sample.boxes) {
        const before = previous.boxes.get(element);
        if (!before || !previous.inked.has(element) || !sample.inked.has(element)) continue;
        if ([...finishing].some((target) => target === element || target.contains(element))) continue;
        precisionComparisons[phase] += 1;
        const changes = [after.x - before.x, after.y - before.y, after.width - before.width, after.height - before.height].map(Math.abs);
        const valuePx = Math.max(0, ...changes.filter((value) => value > LAYOUT_UNIT && value < 1));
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
      recordFadeMaskedJumps(previous, sample, atMs);
    }
    finishing = lastAnimated;
    lastAnimated = sample.animated;
    inputSinceSample = false;
    if (phase === "boot") {
      observed.boot += comparable(previous?.boxes, sample.boxes, previous, sample);
      const painting = document.readyState !== "complete" || document.fonts?.status === "loading";
      if (bootJudged && previous && !painting && !scrolled(previous, sample)) recordMoves(previous.boxes, sample.boxes, "bootGeometryJumps", atMs, previous.animated, sample.animated, { before: previous.texts, after: sample.texts }, true, undefined, undefined, [previous, sample]);
      if (bootJudged && previous && !prompted) recordScrollJumps(previous, sample, atMs);
    } else if (phase === "panel-toggle") {
      observed.panel += comparable(previous?.boxes, sample.boxes, previous, sample, (snapshot) => snapshot.moving);
      if (previous && !scrolled(previous, sample)) recordMoves(previous.boxes, sample.boxes, "panelToggleGeometryJumps", atMs, previous.moving, sample.moving, { before: previous.texts, after: sample.texts }, false, [previous.hidden, sample.hidden], [previous, sample]);
    } else {
      observed.container += comparable(previous?.splitContainers, sample.splitContainers, previous, sample);
      observed.content += comparable(previous?.splitContent, sample.splitContent, previous, sample);
      if (previous && !scrolled(previous, sample)) {
        recordMoves(previous.splitContainers, sample.splitContainers, "splitContainerMotion", atMs, previous.animated, sample.animated);
        recordMoves(previous.splitContent, sample.splitContent, "splitContentMotion", atMs, previous.animated, sample.animated);
      }
    }
    recordCapsules(sample, atMs);
    recordScrollers(sample, atMs);
    recordFocus(sample, atMs);
    recordTransientDisappearances(previous, sample, atMs);
    recordOverlaps(sample, atMs);
    if (previous) recordPostSettleSnaps(previous, sample, atMs);
    recordUnframedScrollClips(sample, atMs);
    recordEdgeEscapes(sample, atMs);
    pressSinceSample = false;
    discreteInputSinceSample = false;
    previousBoxAnimationEnded = boxAnimationEnded;
    boxAnimationEnded = false;
    prevPrev = previous;
    previous = sample;
    prevPrevAtMs = previousAtMs;
    previousAtMs = atMs;
  }

  function everyFrameSuppressed(name: LayoutPhase): boolean {
    return phaseFrames[name] > 0 && suppressedFrames[name] === phaseFrames[name];
  }

  const readSnapshot = () => hooks.quietly(() => snapshot(phase, intended));
  async function sampleLoop(): Promise<void> {
    await hooks.painted();
    if (!active) {
      readyResolve();
      return;
    }
    update(readSnapshot(), performance.now() - started);
    readyResolve();
    while (active) {
      await hooks.painted();
      if (!active) break;
      const current = readSnapshot();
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
      transientTrack.clear();
      motionTrack.clear();
      postSettleWatches.clear();
      endedTransitions.clear();
      boxAnimationEnded = false;
      previousBoxAnimationEnded = false;
      if (previous !== undefined) {
        prevPrev = undefined;
        previous = readSnapshot();
        for (const [element, state] of previous.visibility) {
          if (isClearlyVisible(state)) transientTrack.set(element, { status: "visible", beforeBox: state.visible });
        }
      }
    },
    endBoot() {
      bootJudged = false;
    },
    stop() {
      active = false;
      for (const event of inputEvents) window.removeEventListener(event, onInput, true);
      for (const event of discreteInputEvents) window.removeEventListener(event, onDiscreteInput, true);
      for (const event of promptEvents) window.removeEventListener(event, onPrompt, true);
      for (const event of pressEvents) window.removeEventListener(event, onPress, true);
      window.removeEventListener("transitionend", onTransitionEnd, true);
      window.removeEventListener("animationend", onTransitionEnd, true);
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
        ["transientDisappearances", observed.transient],
        ["textControlCollisions", observed.textControl],
        ["controlOverlaps", observed.controlOverlap],
        ["containerEdgeEscapes", observed.edge],
        ["postSettleSnaps", observed.postSettle],
        ["unframedScrollClips", observed.scrollClip],
        ["textOverSkeleton", observed.skeleton],
        ["fadeMaskedJumps", observed.fadeMasked],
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
        } else if (measure === "transientDisappearances" && seen === 0) {
          unmeasured[measure] = "fewer than three sampled frames held a visible element to check for transient disappearance";
        } else if (measure === "textControlCollisions" && seen === 0) {
          unmeasured[measure] = "no visible text line box and sibling interactive control were seen together in a sampled frame";
        } else if (measure === "controlOverlaps" && seen === 0) {
          unmeasured[measure] = "no two visible sibling interactive controls were seen together in a sampled frame";
        } else if (measure === "containerEdgeEscapes" && seen === 0) {
          unmeasured[measure] = "no visible control or text line was seen at rest inside a box that draws an edge";
        } else if (measure === "postSettleSnaps" && seen === 0) {
          unmeasured[measure] = "no element finished a transition or stabilized after motion with post-settle frames in view to compare";
        } else if (measure === "fadeMaskedJumps" && seen === 0) {
          unmeasured[measure] = "no element was seen in two frames in a row while its opacity was transitioning without a geometry or transform animation";
        } else if (measure === "unframedScrollClips" && seen === 0) {
          unmeasured[measure] = "no overflowing vertical scroll viewport with visible text content was measured at rest";
        } else if (measure === "textOverSkeleton" && seen === 0) {
          unmeasured[measure] = "no visible text line was seen with a loading skeleton in a sampled frame";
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
