import type { Box } from "./transition-check.ts";

export interface PairAnimation {
  kind: string;
  playState: string;
  pending: boolean;
  currentTime: number | null;
  fill: string;
  properties: string[];
}

export interface PairNode {
  tag: string;
  rect: Box;
  transform: string;
  translate: string;
  scale: string;
  rotate: string;
  opacity: string;
  /** The one supported translation these styles add, or null when they add anything else. */
  ty: number | null;
  tx: number | null;
  animations: PairAnimation[];
}

/** One frame's reading of a tracked element, its ancestors and its neighbours, all taken in the same synchronous step. */
export interface PairSample {
  frame: number;
  atMs: number;
  self: PairNode;
  offsetY: number;
  /** Every scroll offset that can move the element's rect without moving its layout: each ancestor's, the window's and the visual viewport's. */
  scroll: number[];
  /** Every ancestor up to the root, nearest first. */
  chain: PairNode[];
  previous: PairNode | null;
  next: PairNode | null;
}

export type PairVerdict = "layout-moved" | "transform-only" | "unknown";

export interface PairClassification {
  verdict: PairVerdict;
  reason: string;
  dy: number;
  translationDy: number | null;
  layoutDy: number | null;
  movedAncestor: number | null;
}

export interface PairEvidence {
  beforeFrame: number | null;
  afterFrame: number;
  before: PairSample | null;
  after: PairSample | null;
  /** The dock's top edge and translation on every sampled frame between the two, oldest first, up to the cap. */
  between: { frame: number; atMs: number; y: number; ty: number | null }[];
  classification: PairClassification;
}

export const PAIR_SELECTOR = '[data-ouro="queue-dock"]';
const EPS = 0.01;
const BETWEEN_CAP = 16;

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** A pure 2D translation from `transform` and `translate` alone, or null when anything else is set or both are. */
export function translationOf(style: { transform: string; translate: string; scale: string; rotate: string }): { tx: number; ty: number } | null {
  const { transform, translate, scale, rotate } = style;
  if (scale !== "none" || rotate !== "none") return null;
  const [hasTransform, hasTranslate] = [transform !== "none", translate !== "none"];
  if (hasTransform && hasTranslate) return null;
  if (hasTranslate) {
    const parts = translate.split(/\s+/).map(parseFloat);
    if (parts.some((part) => Number.isNaN(part)) || (parts.length > 2 && parts[2] !== 0)) return null;
    return { tx: parts[0] ?? 0, ty: parts[1] ?? 0 };
  }
  if (!hasTransform) return { tx: 0, ty: 0 };
  const m = /^matrix\((.+)\)$/.exec(transform);
  if (m) {
    const v = m[1]!.split(",").map(parseFloat);
    return v.length === 6 && near(v[0]!, 1) && near(v[1]!, 0) && near(v[2]!, 0) && near(v[3]!, 1) ? { tx: v[4]!, ty: v[5]! } : null;
  }
  const m3 = /^matrix3d\((.+)\)$/.exec(transform);
  if (m3) {
    const v = m3[1]!.split(",").map(parseFloat);
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    return v.length === 16 && identity.every((w, i) => near(v[i]!, w)) && near(v[14]!, 0) && near(v[15]!, 1) ? { tx: v[12]!, ty: v[13]! } : null;
  }
  return null;
}

function nodeOf(element: Element): PairNode {
  const style = getComputedStyle(element);
  const r = element.getBoundingClientRect();
  const styles = { transform: style.transform, translate: style.translate, scale: style.scale, rotate: style.rotate };
  const translation = translationOf(styles);
  return {
    tag: element.tagName.toLowerCase(),
    rect: { x: r.x, y: r.y, width: r.width, height: r.height },
    ...styles,
    opacity: style.opacity,
    ty: translation ? translation.ty : null,
    tx: translation ? translation.tx : null,
    animations: element.getAnimations().map((animation) => {
      const effect = animation.effect as KeyframeEffect | null;
      const timing = effect?.getComputedTiming();
      return {
        kind: animation.constructor.name,
        playState: animation.playState,
        pending: animation.pending,
        currentTime: typeof animation.currentTime === "number" ? animation.currentTime : null,
        fill: timing?.fill ?? "unknown",
        properties: effect && "getKeyframes" in effect ? [...new Set(effect.getKeyframes().flatMap((frame) => Object.keys(frame).filter((key) => !["offset", "easing", "composite", "computedOffset"].includes(key))))] : [],
      };
    }),
  };
}

/** Reads the element, every ancestor and its two neighbours now, without setting anything. */
export function samplePair(element: Element, frame: number, atMs: number): PairSample {
  let offsetY = 0;
  for (let node: Element | null = element; node instanceof HTMLElement; node = node.offsetParent) offsetY += node.offsetTop;
  const chain: PairNode[] = [];
  const scroll: number[] = [window.scrollX, window.scrollY, window.visualViewport?.offsetLeft ?? 0, window.visualViewport?.offsetTop ?? 0];
  for (let node = element.parentElement; node; node = node.parentElement) {
    chain.push(nodeOf(node));
    scroll.push(node.scrollLeft, node.scrollTop);
  }
  return {
    frame,
    atMs: Math.round(atMs),
    self: nodeOf(element),
    offsetY,
    scroll,
    chain,
    previous: element.previousElementSibling ? nodeOf(element.previousElementSibling) : null,
    next: element.nextElementSibling ? nodeOf(element.nextElementSibling) : null,
  };
}

const unknown = (reason: string, dy = 0, translationDy: number | null = null, layoutDy: number | null = null): PairClassification => ({ verdict: "unknown", reason, dy, translationDy, layoutDy, movedAncestor: null });

/**
 * Says whether a rect move between two samples is layout or a transform, only when the samples agree. A missing animation or an
 * unchanged offset is no proof of layout, so anything incomplete, animated, unsupported or mixed stays unknown.
 */
export function classifyPair(before: PairSample | null, after: PairSample | null): PairClassification {
  if (!before || !after) return unknown("a sample is missing");
  const nodes = (sample: PairSample) => [sample.self, ...sample.chain];
  if (before.chain.length !== after.chain.length || before.chain.length === 0) return unknown("the ancestor chains differ or are empty");
  if (before.scroll.length !== after.scroll.length || before.scroll.some((offset, i) => Math.abs(offset - after.scroll[i]!) >= EPS)) return unknown("a scroll offset changed");
  for (const node of [...nodes(before), ...nodes(after)]) {
    if (node.animations.length > 0) return unknown("an animation is listed on the element or an ancestor");
    if (node.ty === null || node.tx === null) return unknown("a transform is not a single translation");
  }
  const dy = after.self.rect.y - before.self.rect.y;
  if (Math.abs(dy) < EPS) return unknown("the element's rect did not move", dy);
  if (Math.abs(after.self.rect.x - before.self.rect.x) >= EPS || Math.abs(after.self.rect.height - before.self.rect.height) >= EPS) return unknown("the element also moved sideways or changed height", dy);
  const ancestorTranslated = before.chain.some((node, i) => Math.abs(node.ty! - after.chain[i]!.ty!) >= EPS);
  if (ancestorTranslated) return unknown("an ancestor's translation changed", dy);
  const translationDy = after.self.ty! - before.self.ty!;
  const layoutDy = dy - translationDy;
  const moved = before.chain.findIndex((node, i) => Math.abs(after.chain[i]!.rect.y - node.rect.y) >= EPS);
  const neighboursMoved = [[before.previous, after.previous], [before.next, after.next]].some(([was, is]) => was && is && Math.abs(is.rect.y - was.rect.y) >= EPS);
  if (Math.abs(layoutDy) < EPS && Math.abs(translationDy) >= EPS) {
    if (moved >= 0) return unknown("the translation matches the move, but an ancestor's rect moved too", dy, translationDy, layoutDy);
    if (neighboursMoved) return unknown("the translation matches the move, but a neighbour moved too", dy, translationDy, layoutDy);
    return { verdict: "transform-only", reason: "the move equals the element's own translation change, and no ancestor or neighbour moved", dy, translationDy, layoutDy, movedAncestor: null };
  }
  if (Math.abs(translationDy) < EPS && Math.abs(layoutDy) >= EPS) {
    return { verdict: "layout-moved", reason: moved >= 0 ? `the translation held and the rect moved with ancestor ${moved}` : "the translation held and the element's own rect moved", dy, translationDy, layoutDy, movedAncestor: moved >= 0 ? moved : null };
  }
  return unknown("the move is neither the translation change alone nor layout alone", dy, translationDy, layoutDy);
}

/** Keeps the last frames' samples of each tracked element, so a finding can pair its comparison frames from one source. */
export function pairRecorder() {
  const ring = new Map<Element, Map<number, PairSample>>();
  return {
    sample(frame: number, atMs: number): void {
      for (const element of document.querySelectorAll(PAIR_SELECTOR)) {
        let frames = ring.get(element);
        if (!frames) ring.set(element, (frames = new Map()));
        frames.set(frame, samplePair(element, frame, atMs));
        frames.delete(frame - 600);
      }
    },
    evidence(element: Element, beforeFrame: number | null, afterFrame: number): PairEvidence | undefined {
      const tracked = element.closest(PAIR_SELECTOR);
      const frames = tracked ? ring.get(tracked) : undefined;
      if (!frames) return undefined;
      const before = beforeFrame === null ? null : frames.get(beforeFrame) ?? null;
      const after = frames.get(afterFrame) ?? null;
      const between: PairEvidence["between"] = [];
      if (beforeFrame !== null) {
        for (let f = Math.max(beforeFrame, afterFrame - BETWEEN_CAP + 1); f <= afterFrame; f++) {
          const sample = frames.get(f);
          if (sample) between.push({ frame: f, atMs: sample.atMs, y: sample.self.rect.y, ty: sample.self.ty });
        }
      }
      return { beforeFrame, afterFrame, before, after, between, classification: classifyPair(before, after) };
    },
  };
}
