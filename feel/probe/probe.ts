// Ouro Feel's probe: the one meter every host puts first in the page, before the page's own scripts
// (feel/README.md). It counts and measures; inspection reads text but never retains or reports
// page text. Loaded with `data-ouro-feel-bridge="<url>"` on its script tag, it also takes
// commands from that address by long-poll, so a runner can drive a page it does not own.
import { measureChrome, prepareChromeTokens } from "./chrome/index.ts";
import { resetLabelFrames, sampleLabelFrame } from "./chrome/label-grouping.ts";
import type { ChromeFinding } from "./chrome/common.ts";
import { createMotionProbe, nextOrder, type CustomPropertyEffect, type MotionDetail, type MotionOptions } from "./motion.ts";

import { inspect, type FeelInspection, type InspectionDetail, type InspectionOptions } from "./inspection.ts";

/** What a case tells the probe to watch. */
export interface WatchOptions {
  /** The case's name, such as `history-prepend` or `scroll`. */
  case: string;
  /**
   * The scrolling list, or a selector that finds it. A selector is looked up again each frame, so a list put in another's place
   * (an app that opens another conversation in a new list) is the one measured.
   */
  scroller: Element | string;
  /** What counts as a row in the list, for the anchor, blank frames and rows mounted. */
  rows: string;
  /**
   * The attribute that names a row, such as `data-message-id`: the reader's row is followed by it where the page draws the row
   * again as a new element. @default "id"
   */
  rowId?: string | undefined;
  /** What a loading placeholder is: one in view makes a `blankFramesInset` frame. @default "[data-ouro='skeleton'], [aria-busy='true'] [data-ouro='skeleton']" */
  skeleton?: string | undefined;
}

/** One run's measures, by name. */
export type Measures = Record<string, number>;

/** A chrome finding at stop: structural paths and CSS-pixel geometry, never text or attribute values. */
export interface ReadingChromeFinding {
  measure: "chromeBudgetOver" | "chromeOcclusion";
  pane: string;
  element: string;
  paneHeightPx: number;
  chromeHeightPx?: number;
  share?: number;
  content?: string;
  overlapWidthPx?: number;
  overlapHeightPx?: number;
}

/** What one run of a case reports. */
export interface RunResult {
  case: string;
  /** Whether the case came to rest before its time ran out. */
  settled: boolean;
  measures: Measures;
  /** Chrome findings in the state captured by stop(), not accumulated frame counts. */
  chrome?: ReadingChromeFinding[];
  /** Element references and device-pixel measurements for chrome checks. */
  evidence?: Record<string, ChromeFinding[]>;
  /** Findings omitted from the bounded evidence arrays, by check. */
  evidenceOmitted?: Record<string, number>;
  /**
   * The measures whose source saw nothing, checked against a second source, and why: they are left out of `measures` rather than
   * read as 0. Left out when every source saw something.
   */
  unmeasured?: Record<string, string>;
  /** Individual motion findings, with element selectors and measurements. */
  motionDetails?: MotionDetail[];
  /** What each animated custom property was seen to drive, and how it was judged, at most 50 records. */
  customProperties?: CustomPropertyEffect[];
  /** Records left out past the 50. */
  customPropertiesOmitted?: number;
  /** How many custom-property watches ran, how many frames they read and how long reading took, in ms. */
  customPropertySampling?: { watches: number; samples: number; ms: number };
  /** Privacy-safe findings from the final scene. */
  details?: InspectionDetail[];
  /** The engine's own name for itself. */
  userAgent: string;
}

export type LayoutPhase = "boot" | "panel-toggle" | "split";

export interface LayoutStabilityDetail {
  measure: "bootGeometryJumps" | "bootScrollJumps" | "panelToggleGeometryJumps" | "splitContainerMotion" | "splitContentMotion" | "capsuleOverflows" | "restingOffPixelElements" | "subpixelShifts" | "focusRingDrops" | "scrollAffordanceMissing" | "textNudges" | "pinnedControlDrift" | "radiusSnaps" | "transientDisappearances" | "textControlCollisions" | "controlOverlaps" | "containerEdgeEscapes" | "postSettleSnaps" | "unframedScrollClips" | "textOverSkeleton" | "fadeMaskedJumps";
  phase: LayoutPhase;
  element: string;
  measurement: string;
  frame: number;
  atMs: number;
  valuePx: number;
  before?: { x: number; y: number; width: number; height: number };
  after?: { x: number; y: number; width: number; height: number };
  /** A boot jump's parent, preceding sibling, scroll and transforms, from the two samples it was judged between. */
  context?: import("../move-context.ts").MoveContext;
  devicePixelRatio?: number;
  physicalPosition?: number;
}

export interface LayoutStabilityResult {
  /** Clean checks are reported as zero; checks that saw no measurable target are omitted and named in `unmeasured`. */
  measures: Record<string, number>;
  unmeasured?: Record<string, string>;
  details: LayoutStabilityDetail[];
}

export interface LayoutStabilityWatch {
  /** Resolves after the first painted DOM snapshot has been recorded. */
  ready(): Promise<void>;
  /** Starts a new measurement phase, taking its baseline immediately. `scope` is the panel the input toggles: its own subtree is the intended transition, so `panelToggleGeometryJumps` skips it. */
  phase(name: LayoutPhase, scope?: Element | null): void;
  /** Ends the boot judgment of geometry and scroll jumps; later frames still judge the resting measures. */
  endBoot(): void;
  /** Stops sampling and returns counts and element-level evidence. */
  stop(): LayoutStabilityResult;
}

interface LayoutStabilityHooks {
  painted(): Promise<void>;
  quietly<T>(fn: () => T): T;
}

/** The page's API, `window.ouroFeel`. */
export interface OuroFeel {
  version: 1;
  /** Inspects the current scene on demand, without recording its text. */
  inspect(options?: InspectionOptions): FeelInspection;
  /** Starts measuring. */
  watch(options: WatchOptions): void;
  /** Watches animations and an optional gesture target until stopMotion. */
  watchMotion(options: MotionOptions): void;
  /** Stops the motion watch and returns its counts and findings. */
  stopMotion(settled: boolean): RunResult;
  /**
   * Tells the motion watch that the sweep itself moved the page (a scroll to its next control): each settle under way is cut
   * short, as a new press cuts one, and is not judged as a whole settle. One that starts after is judged in full.
   */
  cutMotion(): void;
  /** Whether the motion watch is still judging a picture that changed, which it does for up to about a second after the change. */
  judgingMotion(): boolean;
  /** Tells the motion watch that the test is about to draw the page afresh, so the pictures it changes are not the app's cuts. */
  forgetMotion(): void;
  /** Tells the probe that input it cannot see (a scripted scroll) moved the list by `px`, down positive, so that move is no jump. */
  inputMoved(px: number): void;
  /**
   * Lets the motion watch see the page's own timers from now on: each `setTimeout` callback tells it when it was set, and by which
   * input's handler, so motion that a timer set before a hover starts as the hover lands is not put down to the hover, and a
   * hover handler's own delayed response is. The motion sweep calls it.
   */
  watchTimers(): void;
  /** Resolves `true` once nothing in the page has changed for `frames` painted frames in a row, or `false` after `timeoutMs`. */
  rest(frames?: number, timeoutMs?: number): Promise<boolean>;
  /** Resolves after the next frame has painted. */
  painted(): Promise<void>;
  /**
   * Starts the opt-in layout-stability sampler. Call before rendering, await `ready()` after the first painted frame, and mark
   * interaction phases before dispatching input. It samples only while this watch is active.
   */
  layoutStability(): LayoutStabilityWatch;
  /** Stops measuring and returns the run's measures. */
  stop(settled: boolean): RunResult;
  /** Runs a case the page registered in `window.ouroFeelCases`, and returns its result as JSON. */
  run(name: string): Promise<string>;
}

/** A case the page under test defines: it sets the scene, calls `watch`, acts, waits for rest, then `stop`s. */
export type FeelCase = (feel: OuroFeel) => Promise<RunResult>;

declare global {
  interface Window {
    ouroFeel?: OuroFeel;
    ouroFeelCases?: Record<string, FeelCase>;
    ouroFeelLayoutStability?: (hooks: LayoutStabilityHooks) => LayoutStabilityWatch;
  }
}

// The first app gate's definitions, under its names, so it reads the same numbers.
// `jumps`: the reader's row moving 100 px or more in one frame, net of the input's own movement.
// `shifts`: the same, 8 px or more. `blankFrames`: none of 5 points down the list falls in a row's box.
/** The page's own `setTimeout`, taken before `watchTimers` can wrap it, for the probe's own waits. */
const nativeSetTimeout: typeof setTimeout = typeof window === "undefined" ? setTimeout : window.setTimeout.bind(window);
const JUMP_PX = 100;
const SHIFT_PX = 8;
const BLANK_PROBES = 5;
// Its stricter options. `jumpsStrict`: a move over 2 px with no input in the last 300 ms, against
// the wheel, or beyond the wheel's summed |deltaY| in that time. `blankFramesInset`: no row inside
// the list's view inset 40 px, or a placeholder in view.
const STRICT_JUMP_PX = 2;
const INPUT_WINDOW_MS = 300;
const BLANK_INSET_PX = 40;
/** A wheel event that has moved nothing after this long, away from the list's ends, is dead input. */
const DEAD_INPUT_MS = 100;
// A chat app's frame meter's definitions, under its names. `lateFrames`: gaps between frames of 1.5 refreshes or more, where the
// refresh is the median gap, given at least 30 gaps. `longFrames`: gaps over 50 ms. `over16Share`: the share of gaps over 16.7 ms.
const LATE_REFRESHES = 1.5;
const REFRESH_GAPS = 30;
const LONG_FRAME_MS = 50;
const FRAME_60HZ_MS = 16.7;
// Compact Material bars (64 + 80) take 22.5% of a 640px view; keep at least three quarters for reading.
const CHROME_SHARE = 0.25;

/** Snapshot chrome without putting a whole-page geometry walk in the scroll frame meter. */
export function chromeFindings(panes?: readonly Element[]): ReadingChromeFinding[] {
  interface Rect { left: number; top: number; right: number; bottom: number }
  const found: ReadingChromeFinding[] = [];
  if (panes?.length === 0) return found;
  const styles = new Map<Element, CSSStyleDeclaration>();
  const styleOf = (element: Element) => {
    let style = styles.get(element);
    if (!style) styles.set(element, (style = getComputedStyle(element)));
    return style;
  };
  const intersect = (a: Rect, b: Rect): Rect | undefined => {
    const box = { left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) };
    return box.right > box.left && box.bottom > box.top ? box : undefined;
  };
  const viewport: Rect = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  const visible = (element: Element): boolean => {
    if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
    return !element.closest("[inert], [data-base-ui-inert]") && styleOf(element).clipPath !== "inset(50%)";
  };
  const clipped = (element: Element, rect: Rect): Rect | undefined => {
    let box = intersect(rect, viewport);
    for (let parent = element.parentElement; parent && box; parent = parent.parentElement) {
      const style = styleOf(parent);
      if (style.display === "contents") continue;
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const outer = parent.getBoundingClientRect();
      const bounds = {
        left: style.overflowX === "visible" ? box.left : outer.left + parent.clientLeft,
        right: style.overflowX === "visible" ? box.right : outer.left + parent.clientLeft + parent.clientWidth,
        top: style.overflowY === "visible" ? box.top : outer.top + parent.clientTop,
        bottom: style.overflowY === "visible" ? box.bottom : outer.top + parent.clientTop + parent.clientHeight,
      };
      box = intersect(box, bounds);
    }
    return box;
  };
  // Paths name elements without copying message ids, labels, classes or page text into a report.
  const path = (element: Element): string => {
    if (element === document.documentElement) return "html";
    if (element === document.body) return "body";
    const parts: string[] = [];
    for (let node: Element | null = element; node && node !== document.body; node = node.parentElement) {
      const siblings = node.parentElement ? [...node.parentElement.children].filter((other) => other.tagName === node!.tagName) : [node];
      parts.unshift(`${node.localName}:nth-of-type(${siblings.indexOf(node) + 1})`);
    }
    return `body > ${parts.join(" > ")}`;
  };
  const elements = [...document.querySelectorAll("*")];
  const emptyHitArea = (element: Element): boolean => {
    const style = styleOf(element);
    if (!(element instanceof HTMLSpanElement) || style.position !== "absolute" ||
      element.getAttribute("aria-hidden") !== "true" || element.childNodes.length ||
      !element.parentElement?.matches("[role=separator], button, a, input") ||
      style.backgroundColor !== "rgba(0, 0, 0, 0)" || style.backgroundImage !== "none" ||
      style.boxShadow !== "none" || style.filter !== "none" || style.backdropFilter !== "none" ||
      [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth].some((width) => parseFloat(width) !== 0) ||
      style.outlineStyle !== "none") return false;
    for (const pseudo of ["::before", "::after"]) {
      const content = getComputedStyle(element, pseudo).content;
      if (content !== "none" && content !== "normal") return false;
    }
    return true;
  };
  const chrome = elements.filter((element) => {
    const style = styleOf(element);
    if (!["sticky", "fixed", "absolute"].includes(style.position) || !visible(element) || element.matches('[data-ouro$="-backdrop"]')) return false;
    // Absolutely positioned images, icons, hidden inputs and virtualized reading rows are content, not chrome; a drawn
    // scroll thumb stands where the browser's own scrollbar would, which is never chrome either.
    if (style.position === "absolute" && (element.matches("img, svg, input[type=hidden], [role=img], [role=row], [role=listitem], [data-ouro='message'], [data-message-id], [data-bubble], [data-ouro-scroll-affordance]") ||
      element.closest("[data-ouro='avatar']"))) return false;
    if (emptyHitArea(element)) return false;
    const box = clipped(element, element.getBoundingClientRect());
    return box !== undefined && box.right - box.left > 1 && box.bottom - box.top > 0;
  });
  if (chrome.length === 0) return found;

  // Hit testing gives paint order, not z-index guesses. Pointer-events:none chrome is absent from it, so compare its
  // stacking contexts instead. This fallback does not write styles or change what the app is being measured doing.
  const isContext = (element: Element): boolean => {
    const style = styleOf(element);
    return style.position === "fixed" || style.position === "sticky" ||
      (style.position !== "static" && style.zIndex !== "auto") || Number(style.opacity) < 1 ||
      style.transform !== "none" || style.filter !== "none" || style.isolation === "isolate";
  };
  const contexts = (element: Element): Element[] => {
    const chain: Element[] = [];
    for (let node: Element | null = element; node; node = node.parentElement) {
      if (node === element || isContext(node)) chain.unshift(node);
    }
    return chain;
  };
  const inFront = (cover: Element, content: Element, overlap: Rect): boolean => {
    const hits = document.elementsFromPoint((overlap.left + overlap.right) / 2, (overlap.top + overlap.bottom) / 2);
    const coverAt = hits.findIndex((hit) => cover === hit || cover.contains(hit));
    const contentAt = hits.findIndex((hit) => !cover.contains(hit) && (content === hit || content.contains(hit)));
    if (coverAt >= 0 && contentAt >= 0) return coverAt < contentAt;
    const a = contexts(cover);
    const b = contexts(content);
    let common: Element | undefined;
    while (a.length && b.length && a[0] === b[0]) { common = a.shift(); b.shift(); }
    const first = a[0] ?? cover;
    const second = b[0] ?? content;
    const az = Number.parseInt(styleOf(first).zIndex) || 0;
    const bz = Number.parseInt(styleOf(second).zIndex) || 0;
    if (az !== bz) return az > bz;
    const positioned = (element: Element) => styleOf(element).position !== "static";
    let shared = first.parentElement;
    while (shared && !shared.contains(second)) shared = shared.parentElement;
    const unit = (element: Element): Element => {
      if (isContext(element)) return element;
      let result = element;
      for (let parent = element.parentElement; parent && parent !== common && parent !== shared; parent = parent.parentElement) {
        if (positioned(parent)) result = parent;
      }
      return result;
    };
    const au = unit(first);
    const bu = unit(second);
    if (positioned(au) !== positioned(bu)) return positioned(au);
    return Boolean(au.compareDocumentPosition(bu) & Node.DOCUMENT_POSITION_PRECEDING);
  };

  for (const pane of panes ?? elements) {
    const style = styleOf(pane);
    const root = pane === document.scrollingElement;
    if ((!root && !/^(auto|scroll|overlay)$/.test(style.overflowY)) || pane.scrollHeight <= (root ? viewport.bottom : pane.clientHeight) || !visible(pane)) continue;
    const outer = pane.getBoundingClientRect();
    const view = root ? viewport : clipped(pane, {
      left: outer.left + pane.clientLeft, right: outer.left + pane.clientLeft + pane.clientWidth,
      top: outer.top + pane.clientTop, bottom: outer.top + pane.clientTop + pane.clientHeight,
    });
    if (!view) continue;
    const covers = chrome.flatMap((element) => {
      if (element === pane || element.contains(pane)) return [];
      // An opened task surface is not persistent reading chrome. Its own reading panes still get checked.
      const popupSelector = "[role=dialog], [role=alertdialog], [role=menu], [role=listbox], [role=tooltip]";
      const popup = element.closest(popupSelector) ?? element.querySelector(popupSelector);
      if (popup && !popup.contains(pane)) return [];
      const box = clipped(element, element.getBoundingClientRect());
      const overlap = box && intersect(box, view);
      return overlap ? [{ element, box: overlap }] : [];
    }).filter(({ element, box }) => !chrome.some((ancestor) => {
      if (ancestor === element || !ancestor.contains(element) || ancestor.contains(pane)) return false;
      const bounds = clipped(ancestor, ancestor.getBoundingClientRect());
      return bounds && box.left >= bounds.left && box.right <= bounds.right && box.top >= bounds.top && box.bottom <= bounds.bottom;
    }));
    if (!covers.length) continue;

    const reading: { element: Element; box: Rect; raw: Rect }[] = [];
    const walker = document.createTreeWalker(pane, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const element = node instanceof Element ? node : node.parentElement;
        if (!element || covers.some(({ element: cover }) => cover.contains(element)) ||
          element.matches("script, style, template, textarea, input") || !visible(element)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const element = node instanceof Element ? node : node.parentElement!;
      let boxes: Iterable<DOMRect> = [];
      if (node.nodeType === Node.TEXT_NODE && /\S/.test(node.nodeValue ?? "")) {
        range.selectNodeContents(node);
        boxes = range.getClientRects();
      } else if (node instanceof Element && node.matches("img, svg[role=img], [data-ouro='avatar'], [data-ouro='message'], [data-message-id], [data-bubble]")) {
        boxes = [node.getBoundingClientRect()];
      }
      for (const box of boxes) {
        const shown = clipped(element, box);
        const inside = shown && intersect(shown, view);
        if (inside) reading.push({ element, box: inside, raw: box });
      }
    }
    if (!reading.length) continue;
    const paneHeightPx = view.bottom - view.top;
    const intervals = covers.map(({ box }) => [box.top, box.bottom] as const).sort(([a], [b]) => a - b);
    let end = -Infinity;
    let height = 0;
    for (const [top, bottom] of intervals) {
      height += Math.max(0, bottom - Math.max(top, end));
      end = Math.max(end, bottom);
    }
    if (height / paneHeightPx > CHROME_SHARE) found.push({
      measure: "chromeBudgetOver", pane: path(pane), element: covers.map(({ element }) => path(element)).join(", "),
      paneHeightPx, chromeHeightPx: height, share: height / paneHeightPx,
    });
    // Only a continuous band that stays at the pane edge can reduce the reading area.
    const pinnedToPane = (element: Element, edge: "top" | "bottom") => {
      if (!pane.contains(element)) return true;
      const style = styleOf(element);
      if (style.position !== "sticky" || style[edge] !== "0px") return false;
      for (let parent = element.parentElement; parent && parent !== pane; parent = parent.parentElement) {
        if (/^(auto|scroll|overlay|hidden)$/.test(styleOf(parent).overflowY)) return false;
      }
      return true;
    };
    const edgeBand = (edge: "top" | "bottom") => {
      const candidates = covers.filter(({ element, box }) =>
        pinnedToPane(element, edge) && (edge === "top" ? box.top <= view.top : box.bottom >= view.bottom));
      if (!candidates.length) return undefined;
      const boundary = edge === "top" ? Math.min(...candidates.map(({ box }) => box.bottom)) : Math.max(...candidates.map(({ box }) => box.top));
      const clearBoundary = edge === "top" ? Math.max(...candidates.map(({ box }) => box.bottom)) : Math.min(...candidates.map(({ box }) => box.top));
      const intervals = candidates.map(({ box }) => [box.left, box.right] as const).sort(([a], [b]) => a - b);
      let right = view.left;
      for (const [left, end] of intervals) {
        if (left > right) return undefined;
        right = Math.max(right, end);
      }
      return right >= view.right ? { boundary, clearBoundary, elements: new Set(candidates.map(({ element }) => element)) } : undefined;
    };
    const topBand = edgeBand("top");
    const bottomBand = edgeBand("bottom");
    const scrollTop = root ? window.scrollY : pane.scrollTop;
    const remaining = Math.max(0, pane.scrollHeight - (root ? viewport.bottom : pane.clientHeight) - scrollTop);
    const scrollsWithPane = (element: Element, raw: Rect) => {
      for (let node: Element | null = element; node && node !== pane; node = node.parentElement) {
        const style = styleOf(node);
        if (["sticky", "fixed", "absolute"].includes(style.position)) return false;
        if (/^(auto|scroll|overlay|hidden|clip)$/.test(style.overflowY)) {
          const bounds = node.getBoundingClientRect();
          const top = bounds.top + node.clientTop;
          if (raw.top < top || raw.bottom > top + node.clientHeight) return false;
        }
      }
      return pane.contains(element);
    };
    for (const { element: cover, box } of covers) {
      // One finding per chrome/content element pair, not one per fragment of the same wrapped line.
      const seen = new Set<Element>();
      for (const content of reading) {
        if (seen.has(content.element)) continue;
        const overlap = intersect(box, content.box);
        if (!overlap || !inFront(cover, content.element, overlap)) continue;
        const inEdgeBand = (topBand?.elements.has(cover) && overlap.bottom <= topBand.boundary) ||
          (bottomBand?.elements.has(cover) && overlap.top >= bottomBand.boundary);
        if (inEdgeBand && scrollsWithPane(content.element, content.raw)) {
          const safeTop = topBand?.clearBoundary ?? view.top;
          const safeBottom = bottomBand?.clearBoundary ?? view.bottom;
          // Intersect the content's permissible movement with the pane's available scroll range.
          const minMove = Math.max(-remaining, safeTop - content.raw.top);
          const maxMove = Math.min(scrollTop, safeBottom - content.raw.bottom);
          if (minMove <= maxMove) continue;
        }
        const surface = styleOf(cover);
        const alpha = Number(surface.backgroundColor.replace(/^color\([-\w]+\s+|^[a-z]+\(|\)$/g, "").split(/[\s,/]+/)[3] ?? "1");
        if (alpha >= 0.6 && /blur\(/.test(surface.backdropFilter) && scrollsWithPane(content.element, content.raw)) {
          const safeTop = topBand?.clearBoundary ?? view.top;
          const safeBottom = bottomBand?.clearBoundary ?? view.bottom;
          const above = Math.min(scrollTop, box.top - content.raw.bottom, safeBottom - content.raw.bottom);
          const below = Math.max(-remaining, box.bottom - content.raw.top, safeTop - content.raw.top);
          if (Math.max(-remaining, safeTop - content.raw.top) <= above ||
            below <= Math.min(scrollTop, safeBottom - content.raw.bottom)) continue;
        }
        seen.add(content.element);
        found.push({
          measure: "chromeOcclusion", pane: path(pane), element: path(cover), content: path(content.element), paneHeightPx,
          overlapWidthPx: overlap.right - overlap.left, overlapHeightPx: overlap.bottom - overlap.top,
        });
      }
    }
  }
  return found;
}

/**
 * The properties and methods that make the engine lay out (Paul Irish's list,
 * https://gist.github.com/paulirish/5d52fb081b3570c81e3a): reading one with a write pending forces a layout.
 */
const layoutGetters: [object, string][] = [
  [HTMLElement.prototype, "offsetTop"],
  [HTMLElement.prototype, "offsetLeft"],
  [HTMLElement.prototype, "offsetWidth"],
  [HTMLElement.prototype, "offsetHeight"],
  [HTMLElement.prototype, "offsetParent"],
  [HTMLElement.prototype, "innerText"],
  [Element.prototype, "clientTop"],
  [Element.prototype, "clientLeft"],
  [Element.prototype, "clientWidth"],
  [Element.prototype, "clientHeight"],
  [Element.prototype, "scrollTop"],
  [Element.prototype, "scrollLeft"],
  [Element.prototype, "scrollWidth"],
  [Element.prototype, "scrollHeight"],
];
const layoutMethods: [object, string][] = [
  [Element.prototype, "getBoundingClientRect"],
  [Element.prototype, "getClientRects"],
  [Element.prototype, "scrollIntoView"],
  [HTMLElement.prototype, "focus"],
  [Document.prototype, "elementFromPoint"],
  [Document.prototype, "elementsFromPoint"],
];

interface Wheel {
  at: number;
  deltaY: number;
}

/** A wheel event that turned the list one way or the other: when it came, and which way. */
interface Turn {
  at: number;
  direction: number;
}

/** A frame sampled while watching: when it began (its requestAnimationFrame time), and the list's scroll and how far it could go. */
interface Seen {
  at: number;
  /** When the frame was sampled, which can be after a wheel event that came after the frame began. */
  read: number;
  top: number;
  max: number;
}

/** A chat app's frame meter's placeholders: one in view makes a `blankFramesInset` frame. */
const PLACEHOLDERS = "[data-ouro='skeleton'], [aria-busy='true'] [data-ouro='skeleton']";
/** The measures from wheel input, from the reader's row, and from frames, for the cross-checks at stop. */
const INPUT_MEASURES = ["deadInput", "inputAtEdge", "inputNeverMoved", "inputToMotionP95Ms", "inputToMotionMaxMs", "inputToMotionP95Frames", "inputToMotionMaxFrames"];
const ANCHOR_MEASURES = ["jumps", "jumpMaxPx", "jumpsStrict", "jumpStrictMaxPx", "shifts", "anchorShiftPx", "anchorMovePx"];
const FRAME_MEASURES = ["blankFrames", "blankFramesInset", ...ANCHOR_MEASURES];
/** A move of the list under this many px between two frames is none, as the frame meter counts. */
const MOVE_PX = 0.5;

/** The value at the 95th percentile of `values`, which are not empty. */
function p95(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1]!;
}

function install(): OuroFeel {
  let motionWatch: ReturnType<typeof createMotionProbe> | undefined;
  let timersWatched = false;
  let motionCase = "";
  prepareChromeTokens();
  /** True while the probe itself reads layout, so its own reads count for nothing. */
  let own = false;
  let watching: WatchOptions | undefined;

  // A write is pending from the moment the DOM changes until the next frame has painted. The
  // observer's records say so synchronously (`takeRecords`), and its callback keeps the flag when
  // a microtask delivers them before the next read.
  let pending = false;
  let changedSinceSample = false;
  let added = 0;
  const observer = new MutationObserver((records) => {
    pending = true;
    changedSinceSample = true;
    countAdded(records);
  });
  observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });

  function countAdded(records: MutationRecord[]): void {
    if (watching === undefined) return;
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue;
        if (node.matches(watching.rows)) added += 1;
        added += node.querySelectorAll(watching.rows).length;
      }
    }
  }

  function writePending(): boolean {
    const records = observer.takeRecords();
    if (records.length > 0) {
      changedSinceSample = true;
      countAdded(records);
    }
    return pending || records.length > 0;
  }

  let layoutReads = 0;
  let forcedLayouts = 0;
  let readsThisFrame = 0;
  let mostReadsInAFrame = 0;

  function read(): void {
    if (own || watching === undefined) return;
    layoutReads += 1;
    readsThisFrame += 1;
    if (writePending()) {
      forcedLayouts += 1;
      pending = false;
    }
  }

  for (const [target, name] of layoutGetters) {
    const descriptor = Object.getOwnPropertyDescriptor(target, name);
    if (descriptor?.get === undefined) continue;
    const get = descriptor.get;
    Object.defineProperty(target, name, {
      ...descriptor,
      get(this: unknown) {
        read();
        return get.call(this);
      },
    });
  }
  for (const [target, name] of layoutMethods) {
    const host = target as Record<string, unknown>;
    const original = host[name];
    if (typeof original !== "function") continue;
    host[name] = function (this: unknown, ...args: unknown[]) {
      read();
      return (original as (...rest: unknown[]) => unknown).apply(this, args);
    };
  }

  /** Runs `fn` as the probe, whose reads count for nothing. */
  function quietly<T>(fn: () => T): T {
    own = true;
    try {
      return fn();
    } finally {
      own = false;
    }
  }

  /**
   * The list being watched now: a selector finds it again, as the page may have put another in its place. A list taken off the
   * page is none, however it was given.
   */
  function listOf(options: WatchOptions): Element | null {
    if (typeof options.scroller === "string") return document.querySelector(options.scroller);
    return options.scroller.isConnected ? options.scroller : null;
  }

  // Input the probe can see: trusted wheel events, from the OS or the DevTools Input domain alike.
  const wheels: Wheel[] = [];
  /** Input to motion is worked out when the case stops, from every wheel turn and frame, as the frame meter works it out. */
  const turns: Turn[] = [];
  const seen: Seen[] = [];
  addEventListener(
    "wheel",
    (event) => {
      if (watching === undefined) return;
      // Every wheel event while watching, a list on the page or none, as the frame meter takes them: one in a frame with no list
      // is at its end.
      const list = listOf(watching);
      // Lines and pages, which a mouse wheel may send, as pixels.
      const page = event.deltaMode === 2 && list !== null ? quietly(() => list.clientHeight) : 1;
      const deltaY = event.deltaY * (event.deltaMode === 1 ? 16 : page);
      inputSinceSample += deltaY;
      wheelInputs += 1;
      // The event's own time, or when it was seen where an engine gives none or one in the future; a millisecond ahead is a clock
      // rounded coarser than the event's (WebKit's), as the frame meter takes it.
      const now = performance.now();
      const at = event.timeStamp > 0 && event.timeStamp <= now + 1 ? event.timeStamp : now;
      wheels.push({ at, deltaY });
      if (deltaY !== 0) turns.push({ at, direction: Math.sign(deltaY) });
    },
    { capture: true, passive: true },
  );
  // A second source for the list's movement, to check the frames' against: its scroll events, which read no layout.
  addEventListener(
    "scroll",
    (event) => {
      const target = event.target;
      // From the first frame sampled on: a scroll the page made before watching fires in that frame, and is no move it missed.
      if (watching === undefined || frames === 0 || !(target instanceof Element)) return;
      if (typeof watching.scroller === "string" ? target.matches(watching.scroller) : target === watching.scroller) listScrolls += 1;
    },
    { capture: true, passive: true },
  );

  // Frames: a requestAnimationFrame loop marks each frame, and a task posted from it runs once the
  // engine has laid out and painted that frame, which is where the probe samples what the reader saw.
  const afterPaint = new MessageChannel();
  const paintWaiters: (() => void)[] = [];
  const paintedWaiters: (() => void)[][] = [];
  let lastFrameAt = 0;
  let longestFrame = 0;
  let frames = 0;
  /** The input's own movement since the last sample, in px down: wheel deltas and scripted scrolls. */
  let inputSinceSample = 0;
  let anchor: Element | undefined;
  let anchorTop = 0;
  let jumps = 0;
  let jumpMaxPx = 0;
  let jumpsStrict = 0;
  let jumpStrictMaxPx = 0;
  let shifts = 0;
  let anchorShiftPx = 0;
  let drift = 0;
  let anchorMovePx = 0;
  let blankFrames = 0;
  let blankFramesInset = 0;
  let wheelInputs = 0;
  let quietFrames = 0;
  /** For the cross-checks at stop: the list's scroll events, frames that held a row, and frames that followed the reader's row. */
  let listScrolls = 0;
  let rowFrames = 0;
  let anchored = 0;
  /** The gaps between frames while watching, and how long each wheel event took to move the list, in ms and in frames. */
  const gaps: number[] = [];

  // The loop runs only while there is something to do (a case watching, or a paint someone waits for), so a page with the probe
  // loaded and nothing watched asks for no frames, and idles as it would without it.
  let looping = false;
  function loop(): void {
    if (looping) return;
    looping = true;
    lastFrameAt = 0;
    requestAnimationFrame(frame);
  }
  function frame(at: number): void {
    if (lastFrameAt > 0 && watching !== undefined) {
      longestFrame = Math.max(longestFrame, at - lastFrameAt);
      gaps.push(at - lastFrameAt);
    }
    lastFrameAt = at;
    if (watching !== undefined) quietly(sampleLabelFrame);
    // Only waiters already registered before this frame resolve when its paint lands: a waiter
    // that arrives after postMessage waits for the next frame instead of a stale message.
    paintedWaiters.push(paintWaiters.splice(0));
    // The frame's own time goes with it: after a long task the next frame may begin before this one's sample runs.
    afterPaint.port2.postMessage(at);
    if (watching !== undefined) requestAnimationFrame(frame);
    else looping = false;
  }

  afterPaint.port1.onmessage = (event: MessageEvent<number>) => {
    // Everything written before this frame was laid out to paint it.
    writePending();
    pending = false;
    const changed = changedSinceSample;
    changedSinceSample = false;
    let moved = false;
    if (watching !== undefined) {
      const options = watching;
      frames += 1;
      mostReadsInAFrame = Math.max(mostReadsInAFrame, readsThisFrame);
      readsThisFrame = 0;
      moved = quietly(() => sample(options, event.data));
    }
    quietFrames = changed || moved ? 0 : quietFrames + 1;
    for (const resolve of paintedWaiters.shift()!) resolve();
  };

  /** Every row and its box. */
  function allRowBoxes(found: NodeListOf<Element>): [Element, DOMRect][] {
    return [...found].map((row) => [row, row.getBoundingClientRect()]);
  }

  /**
   * The rows in the list's view and their boxes, read once a frame. Every measure reads only the rows in view (the anchor
   * reads its own box when it has left it), so the probe reads those and not every row the list holds, which was most of
   * its cost a frame (ourostack/ouro-ui#2107). Rows follow the list's direction in document order, down or up (a list
   * drawn bottom to top), so a binary search finds the first in view. A row that draws nothing (display: none) has no
   * place to search by, and a view with no row in it is what the blank-frame measure needs to see, so either reads every
   * row, as before.
   */
  function rowBoxes(list: Element, rows: string, box: DOMRect): [Element, DOMRect][] {
    const found = list.querySelectorAll(rows);
    const count = found.length;
    if (count < 2) return allRowBoxes(found);
    const boxes = new Map<number, DOMRect>();
    const rectAt = (index: number) => {
      let rect = boxes.get(index);
      if (rect === undefined) boxes.set(index, (rect = found[index]!.getBoundingClientRect()));
      return rect;
    };
    const drawsNothing = (rect: DOMRect) => rect.width === 0 && rect.height === 0;
    const down = rectAt(0).top <= rectAt(count - 1).top;
    // The row at a place in the list's visual order, top to bottom.
    const at = (place: number) => (down ? place : count - 1 - place);
    let low = 0;
    let high = count;
    while (low < high) {
      const middle = (low + high) >> 1;
      const rect = rectAt(at(middle));
      if (drawsNothing(rect)) return allRowBoxes(found);
      if (rect.bottom < box.top) low = middle + 1;
      else high = middle;
    }
    const seen: [Element, DOMRect][] = [];
    for (let place = low; place < count; place++) {
      const rect = rectAt(at(place));
      if (drawsNothing(rect)) return allRowBoxes(found);
      if (rect.top > box.bottom) break;
      seen.push([found[at(place)]!, rect]);
    }
    return seen.length > 0 ? seen : allRowBoxes(found);
  }

  /** The row nearest the middle of the list's view, and its top in the view. */
  function middleRow(rows: [Element, DOMRect][], box: DOMRect): [Element, number] | undefined {
    const middle = box.top + box.height / 2;
    let best: [Element, number] | undefined;
    let distance = Infinity;
    for (const [row, rect] of rows) {
      if (rect.bottom < box.top || rect.top > box.bottom) continue;
      const away = Math.abs((rect.top + rect.bottom) / 2 - middle);
      if (away < distance) [best, distance] = [[row, rect.top - box.top], away];
    }
    return best;
  }

  /** Measures the frame just painted; true when the reader's row moved. A frame with no list in the page is a blank one. */
  function sample(options: WatchOptions, frameAt: number): boolean {
    const list = listOf(options);
    if (list === null) {
      blankFramesInset += 1;
      seen.push({ at: frameAt, read: performance.now(), top: 0, max: 0 });
      // As the meter does, the list that comes back is followed from its first frame: no reader's row, and no input, carry over.
      anchor = undefined;
      inputSinceSample = 0;
      return false;
    }
    const box = list.getBoundingClientRect();
    const rows = rowBoxes(list, options.rows, box);
    if (rows.length > 0) rowFrames += 1;
    const boxOf = new Map(rows);
    const now = performance.now();
    const recent = wheels.filter((wheel) => now - wheel.at <= INPUT_WINDOW_MS);
    const recentInput = recent.reduce((sum, wheel) => sum + wheel.deltaY, 0);
    let moved = false;

    // The anchor: the row at the middle of the view, followed into this frame by element, or by its id where the page drew it again
    // as a new element (a row re-keyed, or the list drawn again). One that moved out of view is found among all the list's rows,
    // which reads no layout but its own box.
    const name = options.rowId ?? "id";
    const named = anchor?.getAttribute(name);
    const sameName = (row: Element) => row.getAttribute(name) === named;
    const followed = anchor?.isConnected
      ? anchor
      : named
        ? (rows.find(([row]) => sameName(row))?.[0] ?? Array.from(list.querySelectorAll(options.rows)).find(sameName))
        : undefined;
    if (followed !== undefined) {
      anchored += 1;
      const move = (boxOf.get(followed) ?? followed.getBoundingClientRect()).top - box.top - anchorTop;
      moved = move !== 0;
      // Scrolling down (a positive delta) moves content up the screen.
      const net = move + inputSinceSample;
      if (Math.abs(net) >= JUMP_PX) {
        jumps += 1;
        jumpMaxPx = Math.max(jumpMaxPx, Math.abs(net));
        anchorShiftPx += Math.abs(net);
      }
      const summed = recent.reduce((sum, wheel) => sum + Math.abs(wheel.deltaY), 0) + Math.abs(inputSinceSample - recentInput);
      const direction = Math.sign(recentInput || inputSinceSample);
      const unexplained = summed === 0 || (direction !== 0 && Math.sign(move) === direction) || Math.abs(move) > summed;
      if (Math.abs(move) > STRICT_JUMP_PX && unexplained) {
        jumpsStrict += 1;
        jumpStrictMaxPx = Math.max(jumpStrictMaxPx, Math.abs(move));
      }
      if (Math.abs(net) >= SHIFT_PX) shifts += 1;
      drift += net;
      anchorMovePx = Math.max(anchorMovePx, Math.abs(drift));
    }
    inputSinceSample = 0;
    const next = middleRow(rows, box);
    anchor = next?.[0];
    anchorTop = next?.[1] ?? 0;

    seen.push({ at: frameAt, read: performance.now(), top: list.scrollTop, max: list.scrollHeight - list.clientHeight });
    const keep = wheels.filter((wheel) => now - wheel.at <= INPUT_WINDOW_MS);
    wheels.length = 0;
    wheels.push(...keep);

    // Blank frames, as a chat app's frame meter counts them (blankFramesInset): no row with height in the view less 40 px at its
    // top and bottom, or a placeholder anywhere in it, in any frame, rows or none. Read from the rows' boxes, not hit testing: a
    // list that turns off pointer events while it scrolls still shows its rows.
    const inTop = box.top + BLANK_INSET_PX;
    const inBottom = box.bottom - BLANK_INSET_PX;
    const content = rows.some(([, rect]) => rect.height > 0 && rect.bottom > inTop && rect.top < inBottom);
    const placeholder = [...list.querySelectorAll(options.skeleton ?? PLACEHOLDERS)].some((element) => {
      const rect = element.getBoundingClientRect();
      return rect.height > 0 && rect.bottom > box.top && rect.top < box.bottom;
    });
    if (!content || placeholder) blankFramesInset += 1;
    // The first gate's blank frames, while the list holds rows.
    if (rows.length > 0) {
      const x = box.left + box.width / 2;
      let blank = true;
      for (let probe = 1; probe <= BLANK_PROBES && blank; probe++) {
        const y = box.top + (box.height * probe) / (BLANK_PROBES + 1);
        blank = !rows.some(([, rect]) => rect.width > 0 && rect.left <= x && x < rect.right && rect.top <= y && y < rect.bottom);
      }
      if (blank) blankFrames += 1;
    }
    return moved;
  }

  /** The frame meter's late and long frames; the refresh and late frames only once there are enough gaps to tell the refresh. */
  function frameTimes(): Measures {
    const measures: Measures = {
      longFrames: gaps.filter((gap) => gap > LONG_FRAME_MS).length,
      over16Share: gaps.length === 0 ? 0 : Math.round((gaps.filter((gap) => gap > FRAME_60HZ_MS).length / gaps.length) * 1000) / 1000,
    };
    if (gaps.length >= REFRESH_GAPS) {
      // The median as the frame meter takes it: the lower middle of an even count.
      const refresh = [...gaps].sort((a, b) => a - b)[Math.ceil(gaps.length / 2) - 1]!;
      measures.refreshMs = Math.round(refresh * 10) / 10;
      measures.lateFrames = gaps.filter((gap) => gap >= LATE_REFRESHES * refresh).length;
    }
    return measures;
  }

  /**
   * Input to motion and dead input, worked out as the frame meter works them out. Each wheel turn is timed from its own time to
   * the start of the first frame, from the first that began after it, whose scroll moved its way from the frame before: at the
   * 95th percentile and at most, in ms and in frames counted from that first frame. One that never moved the list counts until the
   * last frame in ms, and as never in frames, which leaves the frames out once it reaches them. One no frame began after counts
   * in none, and one at the end of the list it turned toward, in the frame before, counts only as `inputAtEdge`. Dead input
   * moved the list 100 ms or more after it came, or never.
   */
  function inputToMotion(): [Measures, number, number] {
    const ms: number[] = [];
    const counted: number[] = [];
    let inputAtEdge = 0;
    let inputNeverMoved = 0;
    let dead = 0;
    for (const turn of turns) {
      const first = seen.findIndex((frame) => frame.at >= turn.at);
      if (first < 0) continue;
      // The list as it stood when the wheel came: the last frame sampled before it. A frame that began before the wheel can be
      // sampled after it, once the list has moved, and that frame shows the wheel's motion, not where the list was.
      let sampled = first - 1;
      while (sampled > 0 && seen[sampled]!.read > turn.at) sampled -= 1;
      const before = seen[Math.max(0, sampled)] ?? seen[first]!;
      if ((turn.direction < 0 && before.top <= MOVE_PX) || (turn.direction > 0 && before.top >= before.max - MOVE_PX)) {
        inputAtEdge += 1;
        continue;
      }
      let moved = -1;
      for (let index = Math.max(1, sampled + 1); index < seen.length && moved < 0; index++) {
        const step = seen[index]!.top - (seen[index - 1] ?? before).top;
        if (Math.sign(step) === turn.direction && Math.abs(step) >= MOVE_PX) moved = index;
      }
      const took = Math.max(0, seen[moved < 0 ? seen.length - 1 : moved]!.at - turn.at);
      ms.push(took);
      counted.push(moved < 0 ? Infinity : Math.max(1, moved - first + 1));
      if (moved < 0) inputNeverMoved += 1;
      if (moved < 0 || took >= DEAD_INPUT_MS) dead += 1;
    }
    const measures: Measures = { inputNeverMoved, inputAtEdge };
    if (ms.length === 0) return [measures, dead, inputAtEdge];
    measures.inputToMotionP95Ms = Math.round(p95(ms));
    measures.inputToMotionMaxMs = Math.round(Math.max(...ms));
    if (p95(counted) !== Infinity) measures.inputToMotionP95Frames = p95(counted);
    if (Math.max(...counted) !== Infinity) measures.inputToMotionMaxFrames = Math.max(...counted);
    return [measures, dead, ms.length + inputAtEdge];
  }

  /**
   * The measures whose source saw nothing, checked against a second source, with why: each is left out of the measures and named
   * here, so a source that sees nothing reads as unmeasured, never as 0. The wheel measures need a wheel event a frame began after,
   * and frames that read the list move when its scroll events say it did; the jump measures need the reader's row followed from one
   * frame to the next; the first gate's blank frames need a frame that held a row; and every frame measure needs a frame.
   */
  function blindSources(judged: number): Record<string, string> {
    const unmeasured: Record<string, string> = {};
    const mark = (names: readonly string[], why: string) => {
      for (const name of names) unmeasured[name] ??= why;
    };
    if (frames === 0) mark(FRAME_MEASURES, "no frame was sampled");
    const moved = seen.some((frame, index) => index > 0 && Math.abs(frame.top - seen[index - 1]!.top) >= MOVE_PX);
    if (turns.length === 0) {
      mark(INPUT_MEASURES, `no wheel event reached the probe${listScrolls > 0 ? `, though the list scrolled (${listScrolls} scroll events)` : ""}`);
    } else if (judged === 0) mark(INPUT_MEASURES, "no frame began after a wheel event");
    else if (listScrolls > 0 && !moved) mark(INPUT_MEASURES, `the list scrolled (${listScrolls} scroll events), but no frame the probe sampled read it move`);
    if (anchored === 0) mark(ANCHOR_MEASURES, "the reader's row was never followed from one frame to the next: rows matched no row in view");
    if (rowFrames === 0) mark(["blankFrames"], "no frame held a row that rows matched");
    return unmeasured;
  }

  let inspectionOptions: InspectionOptions | undefined;
  const feel: OuroFeel = {
    version: 1,
    watchMotion(options) {
      motionWatch?.stop();
      motionWatch = createMotionProbe(options, quietly);
      motionCase = options.case;
    },
    cutMotion() {
      motionWatch?.cut();
    },
    judgingMotion() {
      return motionWatch?.judging() ?? false;
    },
    forgetMotion() {
      motionWatch?.forget();
    },
    stopMotion(settled) {
      if (!motionWatch) throw new Error("Ouro Feel: call watchMotion before stopMotion.");
      const observed = motionWatch.stop();
      motionWatch = undefined;
      return { case: motionCase, settled, userAgent: navigator.userAgent, ...observed };
    },
    inspect(options) {
      inspectionOptions = options;
      return quietly(() => inspect(options));
    },
    watch(options) {
      inspectionOptions = undefined;
      resetLabelFrames();
      watching = options;
      layoutReads = forcedLayouts = readsThisFrame = mostReadsInAFrame = 0;
      jumps = jumpMaxPx = jumpsStrict = jumpStrictMaxPx = shifts = anchorShiftPx = drift = anchorMovePx = 0;
      blankFrames = blankFramesInset = wheelInputs = frames = added = 0;
      longestFrame = 0;
      gaps.length = turns.length = 0;
      listScrolls = rowFrames = anchored = 0;
      inputSinceSample = 0;
      wheels.length = 0;
      const list = listOf(options);
      const start = list === null ? undefined : quietly(() => {
        const box = list.getBoundingClientRect();
        return middleRow(rowBoxes(list, options.rows, box), box);
      });
      // Where the list is now stands for the frame before the first, which the meter, always running, would have: a wheel event
      // before any frame is sampled is measured from it. Its time is before every wheel's, so it is never a wheel's first frame.
      const [top, max] = list === null ? [0, 0] : quietly(() => [list.scrollTop, list.scrollHeight - list.clientHeight]);
      seen.length = 0;
      seen.push({ at: -Infinity, read: -Infinity, top, max });
      anchor = start?.[0];
      anchorTop = start?.[1] ?? 0;
      writePending();
      pending = false;
      loop();
    },
    inputMoved(px) {
      inputSinceSample += px;
    },
    watchTimers() {
      if (timersWatched) return;
      timersWatched = true;
      // The input whose handler set the timer running now, or set the one it descends from.
      let running: number | undefined;
      window.setTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
        // A string timer is the browser's to run: it is passed on as it came, unwatched.
        if (typeof handler !== "function") return nativeSetTimeout(handler, timeout, ...args);
        const set = nextOrder();
        const event = (globalThis as { event?: Event }).event;
        const input = running ?? (event && /^(pointer|mouse)/.test(event.type) ? event.timeStamp : undefined);
        // As the native timer runs it: with the receiver the browser gives it and the arguments.
        return nativeSetTimeout(function (this: unknown, ...given: unknown[]) {
          motionWatch?.timerFired(set, input);
          const outer = running;
          running = input;
          try {
            handler.apply(this, given);
          } finally {
            running = outer;
          }
        }, timeout, ...args);
      }) as unknown as typeof window.setTimeout;
    },
    painted() {
      const done = new Promise<void>((resolve) => paintWaiters.push(resolve));
      loop();
      return done;
    },
    layoutStability() {
      if (window.ouroFeelLayoutStability === undefined) throw new Error("Ouro Feel: the layout-stability sampler is missing from this probe.");
      return window.ouroFeelLayoutStability({
        painted: () => feel.painted(),
        quietly: (fn) => quietly(fn),
      });
    },
    async rest(frameCount = 30, timeoutMs = 15_000) {
      const deadline = performance.now() + timeoutMs;
      quietFrames = 0;
      while (quietFrames < frameCount || feel.judgingMotion()) {
        if (performance.now() > deadline) return false;
        await feel.painted();
      }
      return true;
    },
    stop(settled) {
      const [motion, deadInput, judged] = inputToMotion();
      const chrome = quietly(measureChrome);
      const readingChrome = quietly(chromeFindings);
      const result: RunResult = {
        case: watching?.case ?? "",
        settled,
        measures: {
          frames,
          blankFrames,
          blankFramesInset,
          jumps,
          jumpMaxPx: Math.round(jumpMaxPx * 10) / 10,
          jumpsStrict,
          jumpStrictMaxPx: Math.round(jumpStrictMaxPx * 10) / 10,
          shifts,
          anchorShiftPx: Math.round(anchorShiftPx),
          anchorMovePx: Math.round(anchorMovePx * 10) / 10,
          deadInput,
          wheelInputs,
          forcedLayouts,
          layoutReads,
          layoutReadsPerFrame: mostReadsInAFrame,
          rowsMounted: added,
          longestFrameMs: Math.round(longestFrame),
          ...frameTimes(),
          ...motion,
          ...chrome.measures,
          chromeBudgetOver: readingChrome.filter((finding) => finding.measure === "chromeBudgetOver").length,
          chromeOcclusion: readingChrome.filter((finding) => finding.measure === "chromeOcclusion").length,
        },
        chrome: readingChrome,
        evidence: chrome.evidence,
        evidenceOmitted: chrome.omitted,
        userAgent: navigator.userAgent,
      };
      const unmeasured = blindSources(judged);
      const inspection = quietly(() => inspect(inspectionOptions));
      inspectionOptions = undefined;
      Object.assign(result.measures, inspection.measures);
      Object.assign(unmeasured, inspection.unmeasured);
      if (inspection.details.length > 0) result.details = inspection.details;
      for (const name of Object.keys(unmeasured)) delete result.measures[name];
      if (Object.keys(unmeasured).length > 0) result.unmeasured = unmeasured;
      watching = undefined;
      return result;
    },
    async run(name) {
      if (document.readyState !== "complete") await new Promise((resolve) => addEventListener("load", resolve, { once: true }));
      const run = window.ouroFeelCases?.[name];
      if (run === undefined) throw new Error(`Ouro Feel: this page defines no case "${name}". It defines: ${Object.keys(window.ouroFeelCases ?? {}).join(", ") || "none"}.`);
      return JSON.stringify(await run(feel));
    },
  };
  return feel;
}

/**
 * The least time between two polls that found no command. A service that answers at once when it has none would otherwise have
 * the page ask again without pause, which keeps the page busy and changes what it measures.
 */
const POLL_FLOOR_MS = 1000;

/** A command from the runner, by long-poll. */
type Command = { id: number; type: "run"; case: string } | { id: number; type: "title"; title: string } | { id: number; type: "call"; name: string; args: unknown[] };

/** Takes commands from the runner at `base` until it stops answering. */
async function bridge(feel: OuroFeel, base: string): Promise<void> {
  const post = (path: string, body: unknown) => fetch(new URL(path, base), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  await post("hello", { userAgent: navigator.userAgent });
  for (;;) {
    let command: Command;
    try {
      const asked = performance.now();
      const response = await fetch(new URL("next", base), { cache: "no-store" });
      if (response.status === 204) {
        const waited = performance.now() - asked;
        if (waited < POLL_FLOOR_MS) await new Promise((resume) => nativeSetTimeout(resume, POLL_FLOOR_MS - waited));
        continue;
      }
      if (!response.ok) return;
      command = (await response.json()) as Command;
    } catch {
      return;
    }
    let reply: object;
    try {
      if (command.type === "run") reply = { ok: true, result: JSON.parse(await feel.run(command.case)) as RunResult };
      else if (command.type === "call") {
        // A page's own function, which a measure other than the cases drives (the corner measure's page, feel/fixture/corners.tsx).
        // The probe loads first in the head, so the page's module scripts, which define the calls, have not all run when the first command arrives, so a call waits for the page to load.
        if (document.readyState !== "complete") await new Promise((resume) => window.addEventListener("load", resume, { once: true }));
        const call = (window as unknown as { ouroFeelCalls?: Record<string, (...args: unknown[]) => unknown> }).ouroFeelCalls?.[command.name];
        if (call === undefined) throw new Error(`Ouro Feel: this page defines no call "${command.name}".`);
        reply = { ok: true, value: await call(...command.args) };
      } else {
        document.title = command.title;
        await feel.painted();
        reply = { ok: true };
      }
    } catch (error) {
      reply = { ok: false, error: String(error) };
    }
    await post("result", { id: command.id, ...reply });
  }
}

const base = (document.currentScript as HTMLScriptElement | null)?.dataset.ouroFeelBridge;
if (window.ouroFeel === undefined) {
  window.ouroFeel = install();
  if (base) void bridge(window.ouroFeel, new URL(base, location.href).href);
}
