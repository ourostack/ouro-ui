import { springAt } from "../../registry/ouro/lib/ouro/spring.ts";
import { createHardCuts } from "./hard-cut.ts";

/** Colour properties, which change how a part looks without moving it, as Web Animations name them; a transition may fade them. */
const INTERRUPTION_STILL = /^(color|backgroundColor|border(?:Top|Right|Bottom|Left|BlockStart|BlockEnd|InlineStart|InlineEnd)?Color|outlineColor|textDecorationColor|fill|stroke)$/;

/** A motion finding contains no page text or user input. */
export interface MotionDetail {
  measure: string;
  element: string;
  detail: string;
}

export interface MotionOptions {
  case: string;
  /** Element that follows the pointer during a drag. */
  gesture?: string;
  /** Axis the drag follows. */
  axis?: "x" | "y";
  /** Whether this case exercises a frequent interaction. */
  frequent?: boolean;
  /**
   * The properties beyond transform and opacity each component may animate, by its `data-ouro` name: the layout animations
   * scripts/layout-animation-allowed.json keeps, given to every component that imports the file that keeps them.
   */
  allowed?: Record<string, string[]> | undefined;
}

/** What an animated custom property was seen to drive, recorded by element and control part, never by text. */
export interface CustomPropertyEffect {
  /** The element whose custom properties animated. */
  element: string;
  /** Its nearest `data-ouro` root's name, its control's `data-ouro-control` and that control's `data-ouro-part`. */
  owner: string | null;
  control: string | null;
  part: string | null;
  properties: string[];
  /**
   * `finding` when what it drove breaks the property rules, `allowed` when the rules allow all of it, and `unmeasured` when
   * its effect could not be followed (`reason`).
   */
  verdict: "finding" | "allowed" | "unmeasured";
  /** The properties seen to change with it, in it and the elements it holds. */
  changed: string[];
  reason?: string;
  /** How many animations of the attempt this record stands for. */
  count: number;
}

/** Properties any animation may change: they move or fade an element without moving the boxes around it. */
const ALLOWED_PROPERTIES = new Set(["transform", "translate", "rotate", "scale", "opacity"]);
/** Spatial properties, which no animation changes under reduced motion. */
const REDUCED_FORBIDDEN = /^(transform|translate|rotate|scale|top|right|bottom|left|inset(?:Block|Inline)?(?:Start|End)?|(?:min|max)?(?:Width|Height|InlineSize|BlockSize)|width|height|inlineSize|blockSize|margin.*|padding.*|gap|rowGap|columnGap|flexBasis|gridTemplate(?:Columns|Rows)|fontSize|lineHeight|letterSpacing|wordSpacing)$/;
/**
 * The frames after a hover in which motion inside the hovered control or content is the hover's: the style change shows
 * in the next frame, or the one after when a handler answers it a frame later. What starts later (a value the page changes
 * on its own timer while the pointer rests there) is not the hover's, unless it is in what the control names or a popup
 * that opened since.
 */
const HOVER_FRAMES = 3;
/** A custom-property watch reads at most this many elements: the animated element and those it holds. */
const CUSTOM_ELEMENTS = 64;
/** The custom-property watches of one attempt spend at most this long, in ms, reading styles. */
const CUSTOM_BUDGET_MS = 1000;
/** Two reads further apart than this, in ms, could hide a change between them. */
const CUSTOM_GAP_MS = 100;
/** A colour as a computed value writes it. */
const COLOUR_VALUE = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\([^()]*\)|\b(?:transparent|currentcolor)\b/gi;
/** Whether a series of computed values differ only in their colours: a gradient or shadow whose colour fades. */
const colourOnly = (values: string[]) => {
  const shape = (value: string) => {
    let previous: string;
    do {
      previous = value;
      value = value.replace(COLOUR_VALUE, "<colour>");
    } while (value !== previous);
    return value;
  };
  const first = shape(values[0] ?? "");
  return values.every((value) => shape(value) === first);
};
/** A computed style's property name as Web Animations writes it: `padding-left` is `paddingLeft`. */
const camel = (property: string) => property.replace(/^-(?=webkit-|moz-)/, "").replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());

/** A settle shorter than this, in px, is too small to judge; a step this large onto the release is a jump. */
const SETTLE_MIN_PX = 4;
/** A 60 Hz frame, in ms: the frame the thresholds below are read at. */
const SETTLE_FRAME_MS = 1000 / 60;
/**
 * How the stiffest settle Ouro ships moves, from `springAt` at its defaults (the shortest response any Ouro settle uses,
 * critically damped), so the thresholds follow the spring if its defaults change: the largest share of a settle it covers
 * in one 60 Hz frame, and how long it takes to cover 95% of it.
 */
const STIFFEST_SPRING = (() => {
  const steps: number[] = [];
  let previous = 1;
  let at95 = Infinity;
  for (let ms = SETTLE_FRAME_MS; ms < 5000; ms += SETTLE_FRAME_MS) {
    const { value } = springAt(1, 0, 0, ms);
    steps.push(previous - value);
    previous = value;
    if (at95 === Infinity && value <= 0.05) at95 = ms;
  }
  return { peakShare: Math.max(...steps) / (1 - previous), at95Ms: at95 };
})();
/** One frame covering this share of a settle is a jump: twice the stiffest Ouro spring's largest frame. */
const SETTLE_JUMP_SHARE = 2 * STIFFEST_SPRING.peakShare;
/** A settle that covers 95% of its distance in under this, in ms, hurried: half the time the stiffest Ouro spring takes. */
const SETTLE_HURRY_MS = STIFFEST_SPRING.at95Ms / 2;
/** A frame longer than this, in ms, could hold most of a real spring, so a jump in it is unmeasured. */
const SETTLE_LONG_FRAME_MS = 50;

interface Box { left: number; top: number; right: number; bottom: number }
interface Settle {
  /** The box last read. */
  last: Box;
  /** When this box was last read, and the duration of its preceding read interval. */
  at: number;
  lastFrameMs: number;
  /**
   * Each change of the box: px moved by its furthest edge, the frame's length in ms, the longest frame it could have been
   * drawn in (`wait`), and whether it came onto the release.
   */
  steps: { px: number; ms: number; wait: number; release: boolean; span: number; scroll: number; lead?: number | undefined }[];
  /** Frames sampled since the watch began. */
  frames: number;
  /** Frames in a row the box held still. */
  still: number;
  /** Whether a pointer released this element's drag. */
  released: boolean;
  /** How far the boxes around it were scrolled, across and down, when the box was last read. */
  carried: { x: number; y: number };
  /** The last frame read, not yet judged: a frame that scrolled is judged with the one next to it. */
  pending?: Frame | undefined;
  // Non-scrolling frame duration right after a scroll ended that moved before the first recorded step.
  leadMs: number;
}
/**
 * One frame's read of a settling box: how far each edge moved (left, right, top, bottom), how far a scroll carried it, and
 * when. A change a frame's read finds may have been drawn in that frame or, by a script whose frame callback runs after the
 * probe's, in the one before, so `wait` is the longer of the two.
 */
interface Frame { edges: number[]; across: number; down: number; ms: number; wait: number; release: boolean; span: number }

/** The keys a keyboard finding names; every other key, typed text included, is reported only as keyboard input. */
const navigationKeys = new Set(["Tab", "Enter", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);

/** Watches browser animations and, when requested, a drag target. */
// Where the pointer last was, kept across watches: a pointer that came to rest before a watch began still hovers what is under
// it, such as a select's trigger once the popup over it closes.
let pointer: { x: number; y: number } | undefined;
if (typeof document !== "undefined") {
  for (const type of ["pointermove", "pointerover", "pointerdown"]) {
    document.addEventListener(type, (event) => {
      pointer = { x: (event as PointerEvent).clientX, y: (event as PointerEvent).clientY };
    }, { capture: true, passive: true });
  }
  // A pointer that leaves the page, or a finger or pen that lifts, hovers nothing.
  document.addEventListener("pointerout", (event) => {
    if (!event.relatedTarget) pointer = undefined;
  }, { capture: true, passive: true });
  for (const type of ["pointerup", "pointercancel"]) {
    document.addEventListener(type, (event) => {
      if ((event as PointerEvent).pointerType !== "mouse") pointer = undefined;
    }, { capture: true, passive: true });
  }
}
/**
 * Puts the page's timers and the hovers and presses in the order they came: two readings of the page clock can be equal at its
 * coarse resolution, so a timer set just before a hover could otherwise read as set with it.
 */
let order = 0;
export const nextOrder = (): number => ++order;
/** Whether the pointer is over the element now, read where it last was. */
const underPointer = (element: Element): boolean => {
  const at = pointer && document.elementFromPoint(pointer.x, pointer.y);
  return !!at && element.contains(at);
};

/** `quietly` runs a read of the page as the probe's own, which the app's counts of layout reads leave out. */
export function createMotionProbe(options: MotionOptions, quietly: <T>(read: () => T) => T = (read) => read()) {
  const details: MotionDetail[] = [];
  const seen = new WeakSet<Animation>();
  const findings = new WeakMap<Element, Map<string, { action: number; index: number }>>();
  const counts: Record<string, number> = { motionProperties: 0, motionDurations: 0, motionEasing: 0, motionKeyboard: 0, motionGesture: 0, motionInterruption: 0 };
  const unmeasured: Record<string, string> = {};
  const supportsAnimations = typeof document.getAnimations === "function" && typeof KeyframeEffect !== "undefined";
  let keyboard = false;
  const keyboardTargets = new Set<Element>();
  // The control a key was pressed on: its colour or an icon turning in it acknowledges the key, and delays neither focus,
  // selection, text nor the action's result (MC-02), so only its other motion counts. Its press scale does too, when the key
  // is one that presses a control.
  let pressedKey: Element | null = null;
  let pressingKey = false;
  let keyName = "keyboard input";
  // What a key moved focus to. MC-02 asks that focus, selection and text appear at once, so the measure judges those: the
  // element focus moved to, a selection in what the key's control names, and the text field typed in. A pressed control's
  // own crossfade, what it reveals and the overlays it opens are judged by the duration and interruption measures.
  const focusedByKey = new Set<Element>();
  const textEntry = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="searchbox"], [role="combobox"]';
  const selection = '[aria-selected="true"], [data-highlighted], [aria-current]:not([aria-current="false"])';
  // An overlay that takes focus itself (a sheet, a toast, a menu, a listbox, or a positioned popup, which Base UI marks with
  // the side it opens on): its entrance is the overlay's own motion.
  const overlay = '[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"], [role="tooltip"], [popover], [data-side]';
  // Controls that turned disabled or enabled since the last key: their dim or brighten is their state, not focus drawn late.
  let toggledDisabled = new Set<Element>();
  // The overlays already showing when the key went down, and not on their way out (Base UI marks a closing popup
  // data-closed and data-ending-style): one of them moving as focus enters it is not its entrance.
  let openBeforeKey = new WeakSet<Element>();
  // The elements a key moved focus to, each with the reads left in which its own move is not a settle's: focus a key moves
  // lands at once, as keyboard navigation should, in the read after the key or, paired with a scroll, the one after that.
  const keyedFocus = new Map<Element, number>();
  let keyGeneration = 0;
  let drag: { pointer: number; start: number; origin: number; distance: number; pending: boolean; bounded: boolean } | undefined;
  let active = true;
  let frame = 0;
  let sampled = false;
  let actionId = 0;
  let pointerClick = false;
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (options.frequent) counts.motionFrequent = 0;
  if (reduced) counts.motionReduced = 0;
  // Under reduced motion a settle lands at once, which is correct, so jumps are not judged.
  else counts.motionSettleJumps = 0;
  // Nor is a picture that changes at once, which is what reduced motion asks for.
  if (!reduced) counts.motionHardCuts = 0;
  const settles = new Map<Element, Settle>();

  const name = (el: Element): string => {
    if (el.id) return `${el.tagName.toLowerCase()}#${CSS.escape(el.id)}`;
    const parent = el.parentElement;
    return parent ? `${name(parent)} > ${el.tagName.toLowerCase()}:nth-child(${[...parent.children].indexOf(el) + 1})` : el.tagName.toLowerCase();
  };
  // An element named by its place alone: an id can be a person's own text.
    const shape = (el: Element): string => el.parentElement ? `${shape(el.parentElement)} > ${el.tagName.toLowerCase()}:nth-child(${[...el.parentElement.children].indexOf(el) + 1})` : el.tagName.toLowerCase();
  const add = (measure: string, element: Element, detail: string) => {
    let perMeasure = findings.get(element);
    if (!perMeasure) findings.set(element, perMeasure = new Map());
    const previous = perMeasure.get(measure);
    if (previous?.action === actionId) {
      const finding = details[previous.index]!;
      if (!finding.detail.split("; ").includes(detail)) finding.detail += `; ${detail}`;
      return;
    }
    perMeasure.set(measure, { action: actionId, index: details.length });
    counts[measure] = (counts[measure] ?? 0) + 1;
    details.push({ measure, element: name(element), detail });
  };
  const coordinate = (event: PointerEvent) => options.axis === "y" ? event.clientY : event.clientX;
  const position = (element: Element) => {
    const box = element.getBoundingClientRect();
    return options.axis === "y" ? box.y : box.x;
  };
  const target = () => options.gesture ? document.querySelector(options.gesture) : null;
  const box = (element: Element): Box => {
    const { left, top, right, bottom } = element.getBoundingClientRect();
    return { left, top, right, bottom };
  };
  // How far the boxes around an element are scrolled, up to a fixed box, which no scroll outside it carries.
  const carried = (element: Element): { x: number; y: number } => {
    const offset = { x: 0, y: 0 };
    for (let node = element; getComputedStyle(node).position !== "fixed" && node.parentElement;) {
      node = node.parentElement;
      offset.x += node.scrollLeft;
      offset.y += node.scrollTop;
    }
    return offset;
  };
  // How far an edge moved past what a scroll that carried it explains: a scroll is the person's input, so moving with it,
  // all the way or part of it (a list's row that lags the scroll), is no step of a settle; moving further, or against it, is.
  const pastScroll = (step: number, scrolled: number) =>
    scrolled !== 0 && Math.sign(step) === Math.sign(scrolled) ? Math.max(Math.abs(step) - Math.abs(scrolled), 0) : Math.abs(step);
  // What of the page an element can be seen in: the window, cut by every box around it that clips, up to a fixed one.
  const view = (element: Element): Box => {
    const seen: Box = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    for (let node = element; getComputedStyle(node).position !== "fixed" && node.parentElement;) {
      node = node.parentElement;
      const style = getComputedStyle(node);
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const clip = node.getBoundingClientRect();
      seen.left = Math.max(seen.left, clip.left);
      seen.top = Math.max(seen.top, clip.top);
      seen.right = Math.min(seen.right, clip.right);
      seen.bottom = Math.min(seen.bottom, clip.bottom);
    }
    return seen;
  };
  const hardCuts = reduced ? undefined : createHardCuts({
    visible: (element) => {
      const [own, seen] = [box(element), view(element)];
      return { left: Math.max(own.left, seen.left), top: Math.max(own.top, seen.top), right: Math.min(own.right, seen.right), bottom: Math.min(own.bottom, seen.bottom) };
    },
    found: (element, detail) => add("motionHardCuts", element, detail),
    unsure: (reason) => { unmeasured.motionHardCuts ??= reason; },
  });
  const inView = (a: Box, seen: Box) => a.right > seen.left && a.left < seen.right && a.bottom > seen.top && a.top < seen.bottom;
  const moved = (a: Box, b: Box) => Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.right - b.right), Math.abs(a.bottom - b.bottom));
  const watchSettle = (element: Element, released: boolean) => {
    if (reduced || !active) return;
    const current = settles.get(element);
    if (!current) {
      settles.set(element, { last: box(element), at: performance.now(), lastFrameMs: 0, steps: [], frames: 0, still: 0, released, carried: carried(element), leadMs: 0 });
      return;
    }
    // A settle that starts after the release: any change before its first moving frame came onto the release. An element
    // marked again with no release is read by the frames, where a scroll that carried it is left out.
    if (!current.released) return;
    const now = box(element);
    const px = moved(current.last, now);
    if (px >= 0.01) current.steps.push({ px, ms: 0, wait: 0, release: current.released && !current.steps.some((step) => !step.release), span: 1, scroll: 0 });
    current.last = now;
  };
  // A frame's step: how far its furthest edge moved past what a scroll that frame carried it.
  const stepPx = (frame: Frame) => {
    const [left, right, top, bottom] = frame.edges as [number, number, number, number];
    return Math.max(pastScroll(left, frame.across), pastScroll(right, frame.across), pastScroll(top, frame.down), pastScroll(bottom, frame.down));
  };
  const record = (settle: Settle, frame: Frame) => {
    const px = stepPx(frame);
    if (px >= 0.01) {
      const lead = settle.steps.length === 0 && settle.leadMs > 0 ? settle.leadMs + frame.ms : undefined;
      settle.leadMs = 0;
      settle.steps.push({ px, ms: frame.ms, wait: frame.wait, release: frame.release, span: frame.span, scroll: Math.max(Math.abs(frame.across), Math.abs(frame.down)), ...(lead !== undefined && { lead }) });
    } else if (frame.across === 0 && frame.down === 0) {
      settle.leadMs = 0;
    }
  };
  // A list answers a scroll in a frame's callbacks or in its resize observer, which can land a read before or after the
  // scroll itself, so a frame that scrolled is judged with the frame next to it: their moves and their scrolls added up.
  const takeStep = (settle: Settle, frame: Frame) => {
    const held = settle.pending;
    settle.pending = undefined;
    const scrolls = (read: Frame) => read.across !== 0 || read.down !== 0;
    const merge = (a: Frame, b: Frame): Frame => ({
      edges: a.edges.map((edge, index) => edge + b.edges[index]!),
      across: a.across + b.across,
      down: a.down + b.down,
      ms: a.ms + b.ms,
      wait: Math.max(a.wait, b.wait, a.ms + b.ms),
      release: a.release,
      span: a.span + b.span,
    });
    const remain = (a: number, b: number, scroll: number) => {
      const keep = (edge: number) => (scroll !== 0 && Math.sign(edge) === Math.sign(scroll) ? Math.min(Math.abs(edge), Math.abs(scroll)) : 0);
      return Math.sign(scroll) * Math.min(keep(a), keep(b));
    };
    if (held && scrolls(held) && scrolls(frame)) {
      if (stepPx(frame) < 0.01) {
        record(settle, held);
        settle.pending = frame;
        return;
      }
      const residual = [frame.edges[0]! - frame.across, frame.edges[1]! - frame.across, frame.edges[2]! - frame.down, frame.edges[3]! - frame.down];
      record(settle, merge(held, { ...frame, edges: residual, across: 0, down: 0 }));
      settle.pending = { ...frame, edges: [frame.across, frame.across, frame.down, frame.down] };
      return;
    }
    if (held && scrolls(held)) {
      const combined = merge(held, frame);
      record(settle, combined);
      if (settle.steps.length === 0 && stepPx(combined) < 0.01 && frame.edges.some((edge) => Math.abs(edge) >= 0.01)) {
        settle.leadMs = frame.ms;
      }
      return;
    }
    if (held && scrolls(frame)) {
      const combined = merge(held, frame);
      if (stepPx(held) >= 0.01 && stepPx(combined) < stepPx(held) + stepPx(frame)) {
        const across = remain(combined.edges[0]!, combined.edges[1]!, frame.across);
        const down = remain(combined.edges[2]!, combined.edges[3]!, frame.down);
        record(settle, combined);
        if (across !== 0 || down !== 0) {
          settle.pending = { ...frame, edges: [across, across, down, down], across, down };
        }
        return;
      }
      record(settle, held);
      settle.pending = frame;
      return;
    }
    if (held) record(settle, held);
    settle.pending = frame;
  };
  // "still": it came to rest. "pressed": a new press, or the sweep's own scroll, cut it short, so only a jump onto the release
  // is whole.
  // "stopped": the watch ended first.
  const judgeSettle = (element: Element, settle: Settle, end: "still" | "pressed" | "stopped") => {
    settles.delete(element);
    if (settle.pending) record(settle, settle.pending);
    const path = settle.steps.reduce((sum, step) => sum + step.px, 0);
    const onRelease = settle.steps.filter((step) => step.release).reduce((sum, step) => sum + step.px, 0);
    const notes: string[] = [];
    if (onRelease >= SETTLE_MIN_PX) notes.push(`jumped ${onRelease.toFixed(1)}px on the release, before any settle frame`);
    if (end === "still" && path >= SETTLE_MIN_PX) {
      // A step is judged per 60 Hz frame of the time it could have taken: one judged with the frame next to it spans two,
      // and a frame a loaded machine delayed holds as much of a spring as the frames it stood for. Past
      // SETTLE_LONG_FRAME_MS a frame could hold most of a real spring, so it stays one frame and a jump in it is unmeasured.
      const span = (step: Settle["steps"][number]) => Math.max(step.span, step.wait <= SETTLE_LONG_FRAME_MS ? step.wait / SETTLE_FRAME_MS : 1);
      const largest = settle.steps.reduce((best, step) => step.px / span(step) > best.px / span(best) ? step : best, settle.steps[0]!);
      const frames = settle.steps.filter((step) => step.px >= 0.01).length;
      // How long the settle took to cover 95% of its distance, from its first moving frame.
      let covered = 0;
      let elapsed = 0;
      let hurriedMs = Infinity;
      for (const [index, step] of settle.steps.entries()) {
        elapsed += index > 0 ? step.ms : (step.lead ?? 0);
        covered += step.px;
        if (covered >= path * 0.95) {
          hurriedMs = elapsed;
          break;
        }
      }
      const longIndex = settle.steps.findIndex((step, index) => index > 0 && step.wait > SETTLE_LONG_FRAME_MS);
      const longFrame = longIndex >= 0;
      // What a blind report keeps of the step: where it fell, how far it moved, the time its reads cover, and the window it
      // could have been drawn in (the longest gap before it, or its combined reads).
      const blind = (at: number) => {
        const step = settle.steps[at]!;
        return ` (${shape(element)}, step ${at + 1} of ${settle.steps.length}${step.release ? ", onto the release" : ""}: ${step.px.toFixed(1)}px of ${path.toFixed(1)}px, read over ${Math.round(step.ms)}ms across ${step.span} read${step.span === 1 ? "" : "s"}, within a window of up to ${Math.round(step.wait)}ms: the gap before its reads or its reads combined)`;
      };
      if (largest.px / span(largest) / path >= SETTLE_JUMP_SHARE) {
        if (largest.wait > SETTLE_LONG_FRAME_MS) unmeasured.motionSettleJumps ??= `a settle covered most of its distance within a window of up to ${Math.round(largest.wait)}ms, which could hold most of a real spring${blind(settle.steps.indexOf(largest))}`;
        else notes.push(`settled ${path.toFixed(1)}px with ${largest.px.toFixed(1)}px (${Math.round((largest.px / path) * 100)}%) in ${largest.release ? "one step onto the release" : largest.span > 1 ? `two frames, ${Math.round(largest.ms)}ms` : `one ${Math.round(largest.ms)}ms frame`}, over ${frames} moving step${frames === 1 ? "" : "s"}`);
      } else if (hurriedMs < SETTLE_HURRY_MS) {
        if (longFrame) unmeasured.motionSettleJumps ??= `a settle covered 95% of its distance across a window of over ${SETTLE_LONG_FRAME_MS}ms, which could hide a real spring's time${blind(longIndex)}`;
        else notes.push(`settled ${path.toFixed(1)}px, 95% of it in ${Math.round(hurriedMs)}ms, under the ${Math.round(SETTLE_HURRY_MS)}ms a settle as quick as Ouro's stiffest spring takes (steps, as px/ms/px scrolled: ${settle.steps.map((step) => `${step.px.toFixed(1)}/${Math.round(step.ms)}/${step.scroll.toFixed(1)}`).join(", ")})`);
      }
    } else if (end === "stopped" && (path >= SETTLE_MIN_PX || element.hasAttribute("data-ouro-settling"))) unmeasured.motionSettleJumps ??= `a settle was still moving when the watch stopped (${shape(element)}, ${path.toFixed(1)}px over ${settle.steps.length} step${settle.steps.length === 1 ? "" : "s"})`;
    if (notes.length) add("motionSettleJumps", element, notes.join("; "));
  };
  const sampleSettles = () => {
    for (const [element, settle] of settles) {
      if (!element.isConnected) {
        settles.delete(element);
        continue;
      }
      const current = box(element);
      const now = performance.now();
      const ms = now - settle.at;
      const wait = Math.max(ms, settle.lastFrameMs);
      settle.at = now;
      settle.lastFrameMs = ms;
      const previous = settle.last;
      settle.last = current;
      const offset = carried(element);
      // A scroll moves what it carries the other way on the screen: down the page moves the box up.
      const across = settle.carried.x - offset.x;
      const down = settle.carried.y - offset.y;
      settle.carried = offset;
      // A real settle has not moved by the first frame after the release: an animation or a spring starts there, so
      // the first frame shows where it starts. A change in that frame came with the release.
      const release = settle.released && settle.frames === 0;
      settle.frames++;
      const px = moved(previous, current);
      // A step out of sight, before and after, is one nobody sees: a list resting a row that has left its view.
      const hidden = (px >= 0.01 || across !== 0 || down !== 0) && !inView(previous, view(element)) && !inView(current, view(element));
      // The element a key moved focus to, or the one around it that moves it, lands at once: no step of a settle.
      const keyed = (px >= 0.01 || across !== 0 || down !== 0) && [...keyedFocus.keys()].some((focused) => element === focused || element.contains(focused));
      if (hidden || keyed) {
        if (settle.pending) {
          record(settle, settle.pending);
          settle.pending = undefined;
        }
        // A row that rested while out of sight or because keyboard focus landed it at once was cut short rather than
        // settling on its own: judging only the prefix before it left would treat a normal spring's start as hurried.
        if (!element.hasAttribute("data-ouro-settling")) {
          judgeSettle(element, settle, "pressed");
          continue;
        }
      } else {
        const edges = [current.left - previous.left, current.right - previous.right, current.top - previous.top, current.bottom - previous.bottom];
        takeStep(settle, { edges, across, down, ms, wait, release, span: 1 });
      }
      if (px >= 0.01) settle.still = 0;
      else settle.still++;
      // Still: data-ouro-settling gone, then two frames unchanged.
      if (!element.hasAttribute("data-ouro-settling") && settle.still >= 2) judgeSettle(element, settle, "still");
    }
    for (const [focused, reads] of keyedFocus) {
      if (reads > 1) keyedFocus.set(focused, reads - 1);
      else keyedFocus.delete(focused);
    }
  };
  // The last hover or press, and what the page added since: a frequent interaction's motion is what that action caused.
  let actionTarget: Element | null = null;
  let actionKind = "hover";
  let appeared: Element[] = [];
  // Frames sampled since the watch began, and the one the last hover or press came in, its place in `nextOrder` and its input's
  // time stamp; the action before it, while a hover's own first look runs; and, for each timer the page set (`watchTimers`), its
  // place, the input whose handler set it, if one did, and the frame it fired in.
  let ticks = 0;
  let actionTick = 0;
  let actionOrder = 0;
  let actionInput = -1;
  interface Action { target: Element; kind: string; tick: number; order: number; input: number; appeared: Element[] }
  let previousAction: Action | undefined;
  const pageTimers: { set: number; input: number | undefined; tick: number }[] = [];
  /** Whether `action` started what moves `el`, or why that is uncertain. */
  const causedBy = (action: Action, el: Element): "yes" | "no" | { unsure: string } => {
    // The control's own component: a hovered card link grows the card's picture, a hovered row shows the row's actions.
    // Plain content that is no control (a layout's padding the pointer crossed) answers for itself alone.
    const control = action.target.closest("[data-ouro-control]");
    const item = control?.getAttribute("data-ouro-control");
    const scope = (item ? control!.closest(`[data-ouro="${CSS.escape(item)}"]`) : null) ?? action.target;
    if (scope.contains(el)) {
      if (action.kind !== "hover") return "yes";
      const frames = ticks - action.tick;
      // A change the page timed itself that lands as the hover does (a replay of a setting) looks just like the hover's own.
      if (frames <= HOVER_FRAMES) {
        return pageTimers.some((timer) => timer.set < action.order && timer.tick >= action.tick - 1)
          ? { unsure: `a timer the page set before the hover on ${name(action.target)} fired as ${name(el)} began to move, so the hover may not have started it` }
          : "yes";
      }
      // Later, the hover's own handler may have started it on a timer (a debounce): one it set fired in this frame or the last.
      // A timer the page set before the hover alone (a replay) is not the hover's; one set after it by no handler of it may be.
      const fired = pageTimers.filter((timer) => timer.tick >= ticks - 1);
      const own = fired.filter((timer) => timer.set > action.order && timer.input === action.input);
      if (own.length > 0 && own.length === fired.length) return "yes";
      if (own.length > 0 || fired.some((timer) => timer.set > action.order)) {
        return { unsure: `${name(el)} began to move ${frames} frames after the hover on ${name(action.target)}, as ${own.length > 0 ? "a timer its handler set fired beside another" : "a timer that no handler of the hover set fired after it"}, so the hover may have started it` };
      }
    }
    // What the control names (a menu it controls, a tooltip that describes it), and a popup that opened since, in a portal.
    const naming = action.target.closest("[aria-controls], [aria-describedby], [aria-owns]");
    const named = ["aria-controls", "aria-describedby", "aria-owns"].flatMap((attribute) => (naming?.getAttribute(attribute) ?? "").split(/\s+/)).flatMap((id) => (id && document.getElementById(id)) || []);
    return [...named, ...action.appeared].some((root) => root.contains(el)) ? "yes" : "no";
  };
  /** The hover or press that started what moves `el`, if one did. */
  const caused = (el: Element): Action | undefined => {
    const actions = [...(actionTarget ? [{ target: actionTarget, kind: actionKind, tick: actionTick, order: actionOrder, input: actionInput, appeared }] : []), ...(previousAction ? [previousAction] : [])];
    const verdicts = actions.map((action) => causedBy(action, el));
    const cause = actions[verdicts.indexOf("yes")];
    if (cause) return cause;
    const unsure = verdicts.find((verdict) => typeof verdict === "object");
    if (unsure) unmeasured.motionFrequent ??= unsure.unsure;
    return undefined;
  };
  const marks = typeof MutationObserver === "function" ? new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "childList") {
        for (const node of record.addedNodes) if (node instanceof Element) appeared.push(node);
      } else if (record.attributeName !== "data-ouro-settling") {
        if (record.target instanceof Element) toggledDisabled.add(record.target);
      } else if (record.target instanceof Element && record.target.hasAttribute("data-ouro-settling")) watchSettle(record.target, false);
    }
  }) : undefined;
  const animations = () => supportsAnimations ? document.getAnimations() : [];
  const easingValue = (value: string): string => {
    const style = document.createElement("div").style;
    style.animationTimingFunction = value;
    const normalized = style.animationTimingFunction;
    const keywords: Record<string, string> = {
      linear: "cubic-bezier(0, 0, 1, 1)",
      ease: "cubic-bezier(0.25, 0.1, 0.25, 1)",
      "ease-in": "cubic-bezier(0.42, 0, 1, 1)",
      "ease-out": "cubic-bezier(0, 0, 0.58, 1)",
      "ease-in-out": "cubic-bezier(0.42, 0, 0.58, 1)",
      "step-start": "steps(1, start)",
      "step-end": "steps(1, end)",
    };
    const canonical = keywords[normalized] ?? normalized;
    const bezier = /^cubic-bezier\(([^)]+)\)$/.exec(canonical);
    if (bezier) return `cubic-bezier(${bezier[1]!.split(",").map((part) => Number(part.trim())).join(",")})`;
    return canonical.replace(/\s+/g, "");
  };
  // The component that owns the element, the nearest `data-ouro` root, keeps a property its allowance names; another
  // component nested inside it does not. An SVG stroke may draw in, a clip may reveal, and a loop that never ends may
  // step a sprite's object position.
  const keeps = (el: Element, key: string, iterations: number) => {
    const owner = el.closest("[data-ouro]")?.getAttribute("data-ouro");
    if (owner && options.allowed?.[owner]?.includes(key)) return true;
    return (key === "strokeDashoffset" && el instanceof SVGElement) || key === "clipPath" || (key === "objectPosition" && iterations === Infinity);
  };

  // An animated custom property draws nothing itself: what it drives shows in the computed styles of the element it animates
  // on and of the elements it holds (through var(), inheritance or a container style query), and nowhere else. So while one
  // runs, the probe reads those styles each frame, every property of each. In a frame where a custom property moved and a
  // style changed, the change is put down to that custom property only as far as setting it alone back to its value a frame
  // before undoes the change, so a focus ring or a class that changed beside it is not. Each custom property keeps its own
  // evidence, and what it drives is judged by the rules every other animation meets. Anything the probe cannot follow, or
  // cannot tell apart, leaves the measures unmeasured, with why.
  /** An element or pseudo-element a watch reads, its last values, and its computed style, which stays live. */
  interface CustomTarget { element: Element; pseudo: string | null; values: string[]; style?: CSSStyleDeclaration }
  /** One custom property's evidence on its element. */
  interface CustomEvidence {
    /** Whether every animation of it is a CSS transition, which may fade a colour. */
    transition: boolean;
    /** Whether its value was seen to change between two samples. */
    moved: boolean;
    /** What it was shown to change, per target and property: whether every change was one of colour only. */
    changed: Map<CustomTarget, Map<string, boolean>>;
  }
  interface CustomWatch {
    source: Element;
    properties: string[];
    evidence: Map<string, CustomEvidence>;
    animations: Set<Animation>;
    iterations: number;
    targets: CustomTarget[];
    /** How many elements it holds, and which, in order, so a change to what it holds is seen. */
    held: number;
    elements: Element[];
    /** Each element's ::before and ::after, with its live style, and its target while it shows (`content` other than none). */
    pseudos: { element: Element; pseudo: string; style: CSSStyleDeclaration; target?: CustomTarget | undefined }[];
    custom: string[];
    start: number;
    at: number;
    /** The animation frame it began in, whose styles it read as it began, and whether a sample has run since. */
    frame: number;
    sampled: boolean;
    /** A problem with the element as a whole, which leaves every custom property on it unmeasured. */
    problem?: string;
  }
  const customWatches = new Map<Element, CustomWatch>();
  const customEffects = new Map<string, CustomPropertyEffect>();
  let customOmitted = 0;
  const customSampling = { watches: 0, samples: 0, ms: 0 };
  let styleProperties: string[] | undefined;
  const readable = () => {
    if (!styleProperties) {
      const style = getComputedStyle(document.documentElement);
      styleProperties = Array.from({ length: style.length }, (_, index) => style.item(index)).filter((property) => !property.startsWith("--"));
    }
    return styleProperties;
  };
  const readTarget = (target: CustomTarget) => {
    const style = target.style ??= getComputedStyle(target.element, target.pseudo);
    const properties = readable();
    const values = new Array<string>(properties.length);
    for (let index = 0; index < properties.length; index++) values[index] = style.getPropertyValue(properties[index]!);
    return values;
  };
  const customValues = (watch: CustomWatch) => {
    const style = getComputedStyle(watch.source);
    return watch.properties.map((property) => style.getPropertyValue(property).trim());
  };
  const targetName = (target: CustomTarget) => `${name(target.element)}${target.pseudo ?? ""}`;
  /**
   * The values the changed properties would have, by their place in `checks`, had only the custom properties in `reset` stayed
   * where they were a frame before: the probe sets them back with an animation of its own, which outranks the page's and is
   * cancelled before the frame is drawn. It reads back every custom property of the element while it holds them, and again once
   * it lets go, so a value it did not set exactly, or one that did not come back, says why instead. The reason names the property
   * and the stage only, never a value: a custom property can hold the page's own text.
   */
  const counterfactual = (watch: CustomWatch, reset: Map<string, string>, current: string[], checks: { target: CustomTarget; index: number }[]): string[] | string => {
    let test: Animation | undefined;
    const names = [...reset.keys()].join(", ");
    let values: string[] | string;
    try {
      const frame = Object.fromEntries(reset);
      test = watch.source.animate([frame, frame], { duration: 1e9, fill: "both" });
      const held = customValues(watch);
      const off = watch.properties.findIndex((property, index) => held[index] !== (reset.get(property) ?? current[index]));
      values = off >= 0 ? `the probe set ${names} back a frame to test what ${reset.size > 1 ? "they drive" : "it drives"}, but ${watch.properties[off]} did not take the value it set` :
        checks.map(({ target, index }) => (target.style ??= getComputedStyle(target.element, target.pseudo)).getPropertyValue(readable()[index]!));
    } catch {
      values = `the probe could not set ${names} back a frame to test what ${reset.size > 1 ? "they drive" : "it drives"}`;
    } finally {
      test?.cancel();
    }
    if (typeof values === "string") return values;
    const back = customValues(watch);
    const lost = watch.properties.findIndex((_, index) => back[index] !== current[index]);
    return lost >= 0 ? `${watch.properties[lost]} did not come back to its value after the probe's test let go of it` : values;
  };
  const recordCustom = (effect: Omit<CustomPropertyEffect, "count">) => {
    const key = JSON.stringify(effect);
    const known = customEffects.get(key);
    if (known) known.count++;
    else if (customEffects.size < 50) customEffects.set(key, { ...effect, count: 1 });
    else customOmitted++;
  };
  const judgeCustom = (watch: CustomWatch) => {
    customWatches.delete(watch.source);
    const control = watch.source.closest("[data-ouro-control]");
    const who = {
      element: name(watch.source),
      owner: watch.source.closest("[data-ouro]")?.getAttribute("data-ouro") ?? null,
      control: control?.getAttribute("data-ouro-control") ?? null,
      part: control?.getAttribute("data-ouro-part") ?? null,
    };
    const unmeasure = (properties: string[], problem: string, changed: string[]) => {
      const reason = `animated custom properties (${properties.join(", ")}) on ${who.element}: ${problem}`;
      unmeasured.motionProperties ??= reason;
      if (reduced) unmeasured.motionReduced ??= reason;
      recordCustom({ ...who, properties, verdict: "unmeasured", changed, reason: problem });
    };
    const changedBy = (evidence: CustomEvidence) => [...new Set([...evidence.changed.values()].flatMap((properties) => [...properties.keys()]))].sort();
    if (watch.problem) {
      unmeasure(watch.properties, watch.problem, [...new Set([...watch.evidence.values()].flatMap(changedBy))].sort());
      return;
    }
    // Each custom property answers for itself: another's colour on the same element proves nothing about it.
    for (const property of watch.properties) {
      const evidence = watch.evidence.get(property)!;
      const changed = changedBy(evidence);
      if (!evidence.moved) {
        unmeasure([property], "its value was never seen to change between two samples", changed);
        continue;
      }
      if (!changed.length) {
        unmeasure([property], "no observed style change while it moved, so its effect, if any, lies where styles cannot show it (a script, a canvas)", changed);
        continue;
      }
      let finding = false;
      for (const [target, properties] of evidence.changed) {
        const driven = `driven by ${property} on ${who.element}`;
        const forbidden = [...properties].filter(([key, colour]) => !ALLOWED_PROPERTIES.has(key) && key !== "visibility" &&
          !(evidence.transition && (INTERRUPTION_STILL.test(key) || colour)) && !keeps(target.element, key, watch.iterations)).map(([key]) => key);
        const where = target.pseudo ? ` on ${target.pseudo}` : "";
        if (forbidden.length) {
          finding = true;
          add("motionProperties", target.element, `animated properties: ${forbidden.join(", ")}${where} (${driven})`);
        }
        const spatial = [...properties.keys()].filter((key) => REDUCED_FORBIDDEN.test(key));
        if (reduced && spatial.length) {
          finding = true;
          add("motionReduced", target.element, `reduced-motion animated properties: ${spatial.join(", ")}${where} (${driven})`);
        }
      }
      recordCustom({ ...who, properties: [property], verdict: finding ? "finding" : "allowed", changed });
    }
  };
  const customEnded = (watch: CustomWatch, now: number) => {
    const running = [...watch.animations].filter((animation) => animation.playState === "running" || animation.playState === "paused");
    if (!running.length) return true;
    // A loop that never ends is judged on its first iteration.
    const loops = running.every((animation) => animation.effect?.getComputedTiming().iterations === Infinity);
    const period = Math.max(...running.map((animation) => Number(animation.effect?.getComputedTiming().duration) || 0));
    return loops && now - watch.start >= period + CUSTOM_GAP_MS / 2;
  };
  /** Whether the element holds the same elements, in the same order, as when its watch began. */
  const sameElements = (watch: CustomWatch) => {
    const now = watch.source.getElementsByTagName("*");
    for (let index = 0; index < now.length; index++) if (now[index] !== watch.elements[index + 1]) return false;
    return true;
  };
  /**
   * A ::before or ::after that starts to show while the watch runs is read from then on, its first reading the one later
   * frames are compared with; one that stops showing draws nothing more, so it is no longer read.
   */
  const followPseudos = (watch: CustomWatch) => {
    for (const entry of watch.pseudos) {
      const shows = !["none", "normal"].includes(entry.style.content);
      if (shows && !entry.target) {
        const target: CustomTarget = { element: entry.element, pseudo: entry.pseudo, values: [], style: entry.style };
        target.values = readTarget(target);
        entry.target = target;
        watch.targets.push(target);
        if (target.values.some((value) => value.includes("paint("))) watch.problem ??= `${targetName(target)} is painted by a worklet, whose drawing its styles cannot show`;
      } else if (!shows && entry.target) {
        const gone = entry.target;
        watch.targets = watch.targets.filter((target) => target !== gone);
        entry.target = undefined;
      }
    }
  };
  /** Reads each watched element's styles once a frame, and puts each change down to its custom property, or to nothing. */
  const sampleCustom = () => {
    if (!customWatches.size) return;
    const started = performance.now();
    const frame = Number(document.timeline?.currentTime ?? Number.NaN);
    for (const watch of [...customWatches.values()]) {
      if (!watch.problem) {
        if (!watch.source.isConnected) watch.problem = "it was removed during the animation";
        else if (customSampling.ms + performance.now() - started > CUSTOM_BUDGET_MS) watch.problem = `the attempt's sampling budget of ${CUSTOM_BUDGET_MS} ms ran out`;
        else if (started - watch.at > CUSTOM_GAP_MS) watch.problem = `${Math.round(started - watch.at)} ms passed between two of its samples, which could hide a change`;
        else if (watch.source.getElementsByTagName("*").length + 1 !== watch.held || watch.targets.some((target) => !target.element.isConnected) || !sameElements(watch)) {
          watch.problem = "the elements it holds changed during the animation, so what changed in them has no single cause";
        } else followPseudos(watch);
      }
      if (!watch.problem) {
        const previous = watch.custom;
        const values = customValues(watch);
        const moved = watch.properties.filter((property, index) => values[index] !== previous[index]);
        for (const property of moved) watch.evidence.get(property)!.moved = true;
        watch.custom = values;
        // The frame a watch began in was read as it began, and no custom property it watches has moved since, so what else
        // changed in that frame is no custom property's: it is tested, and set aside, in the next frame one moves in.
        const began = !watch.sampled && frame === watch.frame && !moved.length;
        watch.sampled = true;
        const reads = began ? [] : watch.targets.map(readTarget);
        // Only a frame in which a custom property moved can hold its change; what changed in another is something else's. A
        // frame with no observed style change needs no test.
        const checks: { target: CustomTarget; index: number; at: number }[] = [];
        if (moved.length) {
          for (const [at, target] of watch.targets.entries()) {
            const read = reads[at]!;
            for (let index = 0; index < read.length; index++) if (read[index] !== target.values[index]) checks.push({ target, index, at });
          }
        }
        if (checks.length) {
          const previousOf = (property: string) => previous[watch.properties.indexOf(property)]!;
          // Each moved custom property is set back alone; and, when more than one moved, all of them together, so a change
          // they make only between them is seen too.
          const tests = moved.map((property) => counterfactual(watch, new Map([[property, previousOf(property)]]), values, checks));
          const together = moved.length > 1 ? counterfactual(watch, new Map(moved.map((property) => [property, previousOf(property)])), values, checks) : undefined;
          const failed = [...tests, together].find((test): test is string => typeof test === "string");
          if (failed) watch.problem = failed;
          else {
            for (const [check, { target, index, at }] of checks.entries()) {
              const now = reads[at]![index]!;
              const property = camel(readable()[index]!);
              const causes = moved.filter((_, test) => (tests[test] as string[])[check] !== now);
              if (causes.length > 1) {
                watch.problem = `${property} on ${targetName(target)} follows ${causes.join(" and ")} at once, so what each drives cannot be told apart`;
                break;
              }
              if (!causes.length) {
                if (together && (together as string[])[check] !== now) {
                  watch.problem = `${property} on ${targetName(target)} follows ${moved.join(" and ")} only together, so what each drives cannot be told apart`;
                  break;
                }
                continue;
              }
              const evidence = watch.evidence.get(causes[0]!)!;
              const without = (tests[moved.indexOf(causes[0]!)] as string[])[check]!;
              const properties = evidence.changed.get(target) ?? new Map<string, boolean>();
              properties.set(property, (properties.get(property) ?? true) && colourOnly([without, now]));
              evidence.changed.set(target, properties);
            }
          }
        }
        if (!watch.problem && !began) watch.targets.forEach((target, at) => { target.values = reads[at]!; });
      }
      watch.at = started;
      // The sample just taken counts toward the budget: a watch it ends is judged only if the attempt is still within it.
      if (!watch.problem && customSampling.ms + performance.now() - started > CUSTOM_BUDGET_MS) watch.problem = `the attempt's sampling budget of ${CUSTOM_BUDGET_MS} ms ran out`;
      if (watch.problem || customEnded(watch, started)) judgeCustom(watch);
    }
    customSampling.samples++;
    customSampling.ms += performance.now() - started;
  };
  const watchCustom = (animation: Animation, source: Element, properties: string[], transition: boolean) => {
    const started = performance.now();
    const watch = customWatches.get(source) ?? (() => {
      customSampling.watches++;
      const held = [source, ...source.querySelectorAll("*")];
      const watch: CustomWatch = {
        source, properties: [], evidence: new Map(), animations: new Set(), iterations: 1, targets: [], held: held.length, elements: held, pseudos: [],
        custom: [], start: started, at: started, frame: Number(document.timeline?.currentTime ?? Number.NaN), sampled: false,
      };
      const hidden = held.find((element) => element.shadowRoot || /^(canvas|iframe|object|embed|video)$/.test(element.localName));
      const lag = Number(animation.currentTime ?? 0) - Number(animation.effect?.getTiming().delay ?? 0);
      if (customSampling.ms > CUSTOM_BUDGET_MS) watch.problem = `the attempt's sampling budget of ${CUSTOM_BUDGET_MS} ms ran out`;
      else if (held.length > CUSTOM_ELEMENTS) watch.problem = `it holds ${held.length} elements, over the sampling budget of ${CUSTOM_ELEMENTS}`;
      else if (hidden) watch.problem = `${name(hidden)} draws what its styles cannot show (${hidden.shadowRoot ? "a shadow root" : `a ${hidden.localName}`})`;
      else if (lag > CUSTOM_GAP_MS) watch.problem = `it had run ${Math.round(lag)} ms before the probe saw it`;
      else {
        for (const element of held) {
          for (const pseudo of [null, "::before", "::after"]) {
            const style = getComputedStyle(element, pseudo);
            const entry: CustomWatch["pseudos"][number] | undefined = pseudo ? { element, pseudo, style } : undefined;
            if (entry) watch.pseudos.push(entry);
            if (pseudo && ["none", "normal"].includes(style.content)) continue;
            const target: CustomTarget = { element, pseudo, values: [], style };
            target.values = readTarget(target);
            watch.targets.push(target);
            if (entry) entry.target = target;
          }
        }
        const painted = watch.targets.find((target) => target.values.some((value) => value.includes("paint(")));
        if (painted) watch.problem = `${targetName(painted)} is painted by a worklet, whose drawing its styles cannot show`;
      }
      customWatches.set(source, watch);
      return watch;
    })();
    watch.animations.add(animation);
    for (const property of properties) {
      const evidence = watch.evidence.get(property) ?? { transition, moved: false, changed: new Map() };
      evidence.transition &&= transition;
      watch.evidence.set(property, evidence);
    }
    watch.iterations = Math.max(watch.iterations, Number(animation.effect?.getComputedTiming().iterations ?? 1));
    const added = properties.filter((property) => !watch.properties.includes(property));
    if (added.length || !watch.custom.length) {
      watch.properties = [...watch.properties, ...added];
      watch.custom = customValues(watch);
    }
    customSampling.ms += performance.now() - started;
    if (watch.problem) judgeCustom(watch);
  };

  const completed = new WeakMap<Element, Map<string, number>>();
  const scan = () => {
    for (const animation of animations()) {
      if (seen.has(animation) || animation.playState === "idle") continue;
      const effect = animation.effect;
      if (!(effect instanceof KeyframeEffect) || !(effect.target instanceof Element)) continue;
      seen.add(animation);
      const el = effect.target;
      const keyframes = effect.getKeyframes();
      const keys = [...new Set(keyframes.flatMap((keyframe) => Object.keys(keyframe)))];
      const metadata = new Set(["offset", "computedOffset", "easing", "composite"]);
      const allowed = ALLOWED_PROPERTIES;
      const transition = typeof CSSTransition !== "undefined" ? animation instanceof CSSTransition : "transitionProperty" in animation;
      const color = INTERRUPTION_STILL;
      // A scale, translate or rotate at its identity value is the same as none: from one to the other nothing moves.
      const identity: Record<string, RegExp> = { scale: /^1(?: 1){0,2}$/, translate: /^0(?:px)?(?: 0(?:px)?){0,2}$/, rotate: /^0(?:deg|rad|turn)?$/ };
      const same = (key: string, value: unknown) => typeof value === "string" && identity[key]?.test(value.trim()) ? "none" : value;
      const changes = (key: string) => {
        const values = keyframes.flatMap((keyframe) => key in keyframe ? [same(key, keyframe[key as keyof Keyframe])] : []);
        return values.length < 2 || values.some((value) => value !== values[0]);
      };
      // What an animated custom property drives is followed in the element and what it holds, and judged by the rules below.
      const custom = keys.filter((key) => key.startsWith("--") && changes(key));
      if (custom.length) watchCustom(animation, el, custom, transition);
      const kept = (key: string) => keeps(el, key, effect.getComputedTiming().iterations ?? 1);
      const forbidden = keys.filter((key) => !key.startsWith("--") && !metadata.has(key) && key !== "visibility" && !allowed.has(key) && !(transition && color.test(key)) && changes(key) && !kept(key));
      if (forbidden.length) add("motionProperties", el, `animated properties: ${forbidden.join(", ")}`);
      const reducedForbidden = keys.filter((key) => REDUCED_FORBIDDEN.test(key) && changes(key));
      if (reduced && reducedForbidden.length) add("motionReduced", el, `reduced-motion animated properties: ${reducedForbidden.join(", ")}`);
      const duration = effect.getComputedTiming().duration;
      if (typeof duration === "number" && duration > 0) {
        const style = getComputedStyle(el);
        const durations: number[] = [];
        const easings: string[] = [];
        let fast: number | undefined;
        let press: number | undefined;
        for (let i = 0; i < style.length; i++) {
          const property = style.item(i);
          const value = style.getPropertyValue(property).trim();
          if (property.startsWith("--ouro-duration-")) {
            const match = /^([\d.]+)\s*(ms|s)$/.exec(value);
            if (match) {
              const parsed = Number(match[1]) * (match[2] === "s" ? 1000 : 1);
              durations.push(parsed);
              if (property === "--ouro-duration-fast") fast = parsed;
              if (property === "--ouro-duration-press") press = parsed;
            }
          } else if (property.startsWith("--ouro-ease-")) {
            const normalized = easingValue(value);
            if (normalized) easings.push(normalized);
          }
        }
        const timing = effect.getTiming();
        if (timing.delay !== 0 || timing.iterations !== 1 || timing.endDelay !== 0) {
          details.push({ measure: "motionTiming", element: name(el), detail: `duration ${duration}ms; delay ${timing.delay}ms; end delay ${timing.endDelay}ms; iterations ${timing.iterations}` });
        }
        // A CSS reversal shortens a transition's effect, so a transition that runs no longer than a
        // token the element declares for it is that token, cut short.
        const declared = transition ? style.transitionDuration.split(",").map((part) => {
          const match = /^\s*([\d.]+)(ms|s)\s*$/.exec(part);
          return match ? Number(match[1]) * (match[2] === "s" ? 1000 : 1) : -1;
        }).filter((value) => durations.some((token) => Math.abs(token - value) < 0.1)) : [];
        const kind = transition ? `${(animation as CSSTransition).transitionProperty}` : "";
        const fullOn = durations.find((value) => Math.abs(value - duration) < 0.1);
        const earlier = transition ? (completed.get(el)?.get(kind) ?? 0) : 0;
        const onToken = fullOn !== undefined || declared.some((value) => duration <= value + 0.1) || (earlier > 0 && duration <= earlier + 0.1);
        if (transition && fullOn !== undefined) {
          const byProperty = completed.get(el) ?? new Map<string, number>();
          byProperty.set(kind, Math.max(byProperty.get(kind) ?? 0, fullOn));
          completed.set(el, byProperty);
        }
        // A loop that never ends (a spinner) is an indicator, not a state change: no token sets its period or easing.
        const continuous = effect.getComputedTiming().iterations === Infinity;
        if (continuous) { /* nothing to match */ }
        else if (!durations.length) unmeasured.motionDurations = "no readable --ouro-duration-* tokens on an animated element";
        else if (!onToken) add("motionDurations", el, `duration ${duration}ms, delay ${timing.delay}ms, iterations ${timing.iterations}: duration does not match a readable Ouro duration token`);
        const effectEasing = timing.easing ?? "linear";
        const segmentEasings = keyframes.slice(0, -1).map((keyframe) => keyframe.easing ?? "linear");
        const linear = easingValue("linear");
        const segmentsAreNeutral = segmentEasings.every((value) => easingValue(value) === linear);
        const colorOnly = transition && keys.filter((key) => !key.startsWith("--") && !metadata.has(key) && changes(key)).every((key) => color.test(key) || key === "opacity");
        if (colorOnly) easings.push(easingValue("ease"));
        const actualEasings = segmentsAreNeutral
          ? [effectEasing]
          : easingValue(effectEasing) === linear ? segmentEasings : [effectEasing, ...segmentEasings];
        if (continuous) { /* nothing to match */ }
        else if (!easings.length) unmeasured.motionEasing = "no readable --ouro-ease-* tokens on an animated element";
        else if (actualEasings.some((value) => !easings.includes(easingValue(value)))) add("motionEasing", el, `easing ${actualEasings.join(", ")} does not match a readable Ouro easing token (animating ${keys.filter((key) => !metadata.has(key) && changes(key)).join(", ")}${transition ? "; CSS transition" : ""})`);
        // A loop is an indicator that runs as long as its state does (a spinner), not the response to an interaction.
        // Only motion the measure would count needs its cause: a fast response is clean whichever action or timer started it.
        const slow = fast === undefined || duration > (kind === "scale" && press !== undefined ? Math.max(fast, press) : fast) + 0.1 || !onToken;
        if (options.frequent && !continuous && slow && !el.closest('[data-ouro="toaster"], [data-ouro="toast"], dialog:modal, [aria-modal="true"]')) {
          const cause = caused(el);
          if (!cause) { /* another action, or nothing the probe saw, started it */ }
          else if (fast === undefined) unmeasured.motionFrequent = "no readable --ouro-duration-fast token on an animated element";
          else add("motionFrequent", el, `frequent interaction duration ${duration}ms does not match a duration token at or under --ouro-duration-fast (${fast}ms), after a ${cause.kind} on ${name(cause.target)}`);
        }
        // Under reduced motion an opacity or colour fade is the allowed replacement, so only geometry counts as keyboard motion.
        const moving = keys.filter((key) => !metadata.has(key) && changes(key));
        // Nothing changes, or only the state wash, which shows hover, press or open and never focus or selection: no key waits on it.
        const acknowledges = moving.every((key) => key === "--ouro-state") || (!!pressedKey?.contains(el) &&
          (moving.every((key) => color.test(key)) || (el instanceof SVGElement && moving.every((key) => key === "rotate"))));
        const typedIn = pressedKey?.closest(textEntry);
        const dims = toggledDisabled.has(el) && moving.every((key) => key === "opacity");
        // A colour the pointer's hover changes as focus arrives (a popup closed from over the trigger) is the hover's; a focus
        // ring's colour is never left out.
        const hoverColour = moving.every((key) => color.test(key) && key !== "outlineColor") && underPointer(el);
        // A chart's marker that grows where it is, from a size already seen, as the arrows reach it: its place and its
        // tooltip are there at once. A point that grows from nothing, or a selection outside a chart, is drawn late.
        const scales = keyframes.map((keyframe) => {
          const value = String(keyframe["scale" as keyof Keyframe] ?? "none");
          const parts = value === "none" ? [1, 1] : value.split(/\s+/).map((part) => Number.parseFloat(part));
          return parts.length === 1 ? [parts[0]!, parts[0]!] : parts;
        });
        // The pressed control's own press feedback, which a selected one (the current tab, say) gives as any button does: a scale
        // between its size and --ouro-press-scale. A selection that pops, or a field that pulses as it is typed in, still counts.
        const pressScale = Number.parseFloat(style.getPropertyValue("--ouro-press-scale"));
        const pressFeedback = el === pressedKey && pressingKey && !el.matches(textEntry) && moving.every((key) => key === "scale") &&
          press !== undefined && duration <= press + 0.1 &&
          scales.every((parts) => parts.every((part) => part >= Math.min(1, pressScale) - 0.001 && part <= Math.max(1, pressScale) + 0.001));
        const area = (parts: number[]) => parts[0]! * parts[1]!;
        const pointGrows = el instanceof SVGElement && !!el.closest('[data-ouro="chart"]') && moving.every((key) => key === "scale") &&
          scales.every((parts) => parts.every((part) => part > 0)) && area(scales.at(-1)!) > area(scales[0]!);
        // The entrance of an overlay this key opened (it fades, slides or scales in) is the overlay's motion; anything else on
        // it, such as an outline as focus reaches it, and any motion of one already open, is focus drawn late.
        const entrance = el.matches(overlay) && !openBeforeKey.has(el) && moving.every((key) => ["opacity", "transform", "translate", "scale", "rotate"].includes(key));
        const delays = focusedByKey.has(el) && !entrance && !dims && !hoverColour ? `the element focus moved to${el.matches(overlay) ? ", an overlay open before the key" : ""}`
          : typedIn?.contains(el) ? "the text being typed"
          : el.matches(selection) && !pointGrows && [...keyboardTargets].some((target) => target.contains(el)) ? "a selection the key moved" : undefined;
        if (keyboard && delays && !acknowledges && !pressFeedback && !(reduced && !reducedForbidden.length)) add("motionKeyboard", el, `motion lasting ${duration}ms (animating ${moving.join(", ")}) on ${delays}, within two frames of ${keyName}`);
      }
    }
  };
  const tick = (now: number) => {
    if (!active) return;
    ticks++;
    sampled = true;
    sampleSettles();
    scan();
    sampleCustom();
    quietly(() => hardCuts?.frame(now));
    frame = requestAnimationFrame(tick);
  };
  const keydown = (event: KeyboardEvent) => {
    if (["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock", "NumLock", "ScrollLock"].includes(event.key)) return;
    scan();
    actionId++;
    pointerClick = false;
    keyboard = true;
    keyboardTargets.clear();
    pressedKey = event.target instanceof Element ? event.target : null;
    pressingKey = event.key === " " || event.key === "Enter";
    // Only a navigation key is named in a finding; anything else, typed text above all, is "keyboard input".
    keyName = event.key === " " ? "the Space key" : navigationKeys.has(event.key) ? `the ${event.key} key` : "keyboard input";
    focusedByKey.clear();
    toggledDisabled = new Set();
    openBeforeKey = new WeakSet([...document.querySelectorAll(overlay)].filter((open) => open.getClientRects().length > 0 && !open.matches("[data-closed], [data-ending-style]")));
    if (event.target instanceof Element) {
      keyboardTargets.add(event.target);
      for (const id of (event.target.getAttribute("aria-controls") ?? "").split(/\s+/)) {
        const controlled = document.getElementById(id);
        if (controlled) keyboardTargets.add(controlled);
      }
    }
    const generation = ++keyGeneration;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (keyGeneration === generation) keyboard = false;
    }));
  };
  const focus = (event: FocusEvent) => {
    if (keyboard && event.target instanceof Element) {
      keyboardTargets.add(event.target);
      focusedByKey.add(event.target);
      keyedFocus.set(event.target, 2);
    }
  };
  const down = (event: PointerEvent) => {
    scan();
    if (event.target instanceof Element) {
      actionTarget = event.target;
      actionTick = ticks;
      actionOrder = nextOrder();
      actionInput = event.timeStamp;
      actionKind = "press";
      appeared = [];
    }
    // A new press interrupts any settle under way: what it showed so far is not a whole settle.
    for (const [element, settle] of settles) judgeSettle(element, settle, "pressed");
    actionId++;
    pointerClick = true;
    // A press ends a key's two frames early: on a page slow to draw, what moves after the press is the press's, not the key's.
    keyboard = false;
    keyGeneration++;
    const el = target();
    if (!el || !(event.target instanceof Node) || !el.contains(event.target)) return;
    const before = position(el);
    // A separator that starts at its least or most size may resist or stop past it, which the follow check cannot judge.
    const value = el.getAttribute("aria-valuenow");
    const bounded = el.getAttribute("role") === "separator" && value !== null && (value === el.getAttribute("aria-valuemin") || value === el.getAttribute("aria-valuemax"));
    drag = { pointer: event.pointerId, start: coordinate(event), origin: before, distance: 0, pending: false, bounded };
    // Only motion is interrupted: a colour or opacity change that runs through the press (a pressed handle's fill) moves
    // nothing, and the frame after the press may already hold the drag that press begins.
    const moving = (animation: Animation) => {
      const effect = animation.effect;
      if (animation.playState !== "running" || !(effect instanceof KeyframeEffect) || effect.target !== el) return false;
      const keyframes = effect.getKeyframes();
      return [...new Set(keyframes.flatMap((keyframe) => Object.keys(keyframe)))].some((key) => {
        if (["offset", "computedOffset", "easing", "composite", "opacity", "visibility"].includes(key) || INTERRUPTION_STILL.test(key)) return false;
        const values = keyframes.flatMap((keyframe) => key in keyframe ? [keyframe[key as keyof Keyframe]] : []);
        return values.length < 2 || values.some((value) => value !== values[0]);
      });
    };
    const running = animations().some(moving);
    if (running) requestAnimationFrame(() => {
      if (!active || !el.isConnected) return;
      const change = position(el) - before;
      const stillRunning = animations().some(moving);
      if (Math.abs(change) >= 0.5 || stillRunning) add("motionInterruption", el, `after interruption moved ${change.toFixed(1)}px; animation ${stillRunning ? "still running" : "stopped"}`);
    });
  };
  const move = (event: PointerEvent) => {
    const el = target();
    const current = drag;
    if (!el || !current || current.pointer !== event.pointerId) return;
    current.distance = coordinate(event) - current.start;
    if (Math.abs(current.distance) < 1 || current.pending) return;
    current.pending = true;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!active || !el.isConnected) return;
      current.pending = false;
      const distance = current.distance;
      const followed = position(el) - current.origin;
      if (Math.abs(followed - distance) < 1) return;
      if (current.bounded) unmeasured.motionGesture ??= "the drag began at a separator's least or most size (aria-valuenow at aria-valuemin or aria-valuemax), where it may resist or stop";
      else add("motionGesture", el, `pointer moved ${distance.toFixed(1)}px, element moved ${followed.toFixed(1)}px`);
    }));
  };
  const up = (event: PointerEvent) => {
    if (drag?.pointer !== event.pointerId) return;
    drag = undefined;
    // The release: read the box before the page's own handlers run, so a jump onto the release counts.
    const el = target();
    if (!el) return;
    watchSettle(el, true);
    // A resize edge moves the box it sizes: the element it names, or the one it sits in.
    if (el.getAttribute("role") === "separator") {
      const named = (el.getAttribute("aria-controls") ?? "").split(/\s+/).flatMap((id) => document.getElementById(id) ?? []);
      for (const box of named.length ? named : el.parentElement ? [el.parentElement] : []) watchSettle(box, true);
    }
  };
  const hover = (event: PointerEvent) => {
    actionId++;
    // The hovered element's :hover style is already drawn when its event comes, so what the first look finds may be this
    // hover's own response or the last action's: it is put down to either.
    if (event.target instanceof Element) {
      previousAction = actionTarget ? { target: actionTarget, kind: actionKind, tick: actionTick, order: actionOrder, input: actionInput, appeared } : undefined;
      actionTarget = event.target;
      actionTick = ticks;
      actionOrder = nextOrder();
      actionInput = event.timeStamp;
      actionKind = "hover";
      appeared = [];
    }
    scan();
    previousAction = undefined;
  };
  const click = (event: MouseEvent) => {
    scan();
    if ((!pointerClick || event.detail === 0) && !keyboard) actionId++;
    pointerClick = false;
  };
  const existing = animations();
  for (const animation of existing) seen.add(animation);
  document.addEventListener("keydown", keydown, true);
  document.addEventListener("focusin", focus, true);
  document.addEventListener("pointerdown", down, true);
  document.addEventListener("pointermove", move, true);
  document.addEventListener("pointerup", up, true);
  document.addEventListener("pointercancel", up, true);
  document.addEventListener("pointerover", hover, true);
  document.addEventListener("click", click, true);
  document.addEventListener("animationstart", scan, true);
  document.addEventListener("transitionrun", scan, true);
  marks?.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-ouro-settling", "disabled", "aria-disabled", "data-ouro-off"] });
  if (supportsAnimations) frame = requestAnimationFrame(tick);
  return {
    /**
     * A timer the page set, at `set` in `nextOrder`, fired now; `input` is the time stamp of the input whose handler set it, or
     * set the timer it descends from. Only those that fired in a hover's frames, or the last two, are kept.
     */
    timerFired(set: number, input?: number) {
      while (pageTimers.length > 0 && pageTimers[0]!.tick < ticks - HOVER_FRAMES - 1) pageTimers.shift();
      pageTimers.push({ set, input, tick: ticks });
    },
    // The sweep is about to move the page itself, to reach its next control: each settle under way is cut short there, as a
    // new press cuts one, so what it showed so far is not judged as a whole settle.
    cut() {
      for (const [element, settle] of settles) judgeSettle(element, settle, "pressed");
      // The sweep scrolled the page to bring a control into view: what moves next, until a hover or press, is that scroll's.
      actionTarget = null;
      appeared = [];
    },
    /** Whether a change of picture is still being judged. */
    judging: () => hardCuts?.judging() ?? false,
    /** The page is about to be drawn afresh by the test, so a picture that changes then is no change the app made. */
    forget() {
      quietly(() => hardCuts?.forget());
    },
    stop() {
      quietly(() => hardCuts?.stop());
      scan();
      sampleCustom();
      for (const watch of [...customWatches.values()]) {
        watch.problem ??= "it was still running when the watch stopped";
        judgeCustom(watch);
      }
      active = false;
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", keydown, true);
      document.removeEventListener("focusin", focus, true);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
      document.removeEventListener("pointerover", hover, true);
      document.removeEventListener("click", click, true);
      document.removeEventListener("animationstart", scan, true);
      document.removeEventListener("transitionrun", scan, true);
      marks?.disconnect();
      for (const [element, settle] of settles) judgeSettle(element, settle, "stopped");
      const applicable = ["motionProperties", "motionDurations", "motionEasing", "motionKeyboard", ...(options.frequent ? ["motionFrequent"] : []), ...(reduced ? ["motionReduced"] : ["motionSettleJumps", "motionHardCuts"])];
      if (!supportsAnimations) for (const key of [...applicable, "motionInterruption"]) unmeasured[key] = "browser animation inspection is unavailable";
      if (!sampled) for (const key of applicable) unmeasured[key] ??= "no animation frame was sampled";
      if (typeof matchMedia !== "function") unmeasured.motionReduced ??= "reduced-motion preference is unavailable";
      for (const key of Object.keys(unmeasured)) if (counts[key] === 0) delete counts[key];
      return {
        measures: counts, unmeasured, motionDetails: details,
        customProperties: [...customEffects.values()], ...(customOmitted ? { customPropertiesOmitted: customOmitted } : {}),
        customPropertySampling: { ...customSampling, ms: Math.round(customSampling.ms * 10) / 10 },
      };
    },
  };
}
