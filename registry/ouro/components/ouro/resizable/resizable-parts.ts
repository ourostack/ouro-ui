"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

const SLIDE_MS = 240;
const SLIDE_EASE = "cubic-bezier(0.25, 0.1, 0.25, 1)";

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const timing: KeyframeAnimationOptions = { duration: SLIDE_MS, easing: SLIDE_EASE, fill: "forwards" };
const slides = new WeakMap<HTMLElement, { active: Set<() => void>; after: Set<() => void>; position: string; overflow: string }>();

/** Ends the row's panel slides before a direct resize. @internal */
export function finishSlides(row: HTMLElement): void {
  for (const finish of [...(slides.get(row)?.active ?? [])]) finish();
}

// Stryker disable next-line ConditionalExpression: matchMedia exists in every browser the tests run in, so the guard only protects servers and old engines.
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The others in the row slide from where they were to where the change left them. */
function slideOthers(row: HTMLElement, lefts: Map<Element, number>, panel: HTMLElement): Animation[] {
  const moved: Animation[] = [];
  for (const sibling of row.children) {
    if (sibling === panel) continue;
    const before = lefts.get(sibling);
    // Stryker disable next-line ConditionalExpression: a panel not seen before has no place to slide from, and NaN fails the distance check below the same way.
    const dx = before === undefined ? 0 : before - sibling.getBoundingClientRect().left;
    // Stryker disable next-line EqualityOperator: a distance of exactly half a pixel cannot be told from one just under it on screen.
    if (Math.abs(dx) >= 0.5) moved.push(sibling.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], timing));
  }
  return moved;
}

/** Slides the panel between its place and past the row's start, with the others; `out` leaves, otherwise returns. Returns the way to stop it. */
function slide(element: HTMLElement, row: HTMLElement, box: Box, lefts: Map<Element, number>, out: boolean, done?: () => void): () => void {
  const state = slides.get(row) ?? { active: new Set<() => void>(), after: new Set<() => void>(), position: row.style.position, overflow: row.style.overflow };
  slides.set(row, state);
  if (out) {
    if (getComputedStyle(row).position === "static") row.style.position = "relative";
    row.style.overflow = "clip";
  }
  // A panel in the row's second half leaves toward the row's end, so it never crosses the panels beside it.
  // Stryker disable next-line EqualityOperator: a panel centred exactly on the row's middle crosses as much either way.
  const toEnd = box.left + box.width / 2 > row.clientWidth / 2;
  const away = `translateX(${toEnd ? row.clientWidth - box.left : -(box.left + box.width)}px)`;
  const animations = [...slideOthers(row, lefts, element), element.animate(out ? [{ transform: "none" }, { transform: away }] : [{ transform: away }, { transform: "none" }], timing)];
  const live = { on: true };
  const stop = () => {
    if (!live.on) return;
    live.on = false;
    state.active.delete(finish);
    for (const a of animations) a.cancel();
    if (state.active.size === 0) {
      row.style.position = state.position;
      row.style.overflow = state.overflow;
      slides.delete(row);
      for (const schedule of state.after) schedule();
    }
  };
  const finish = () => {
    if (!live.on) return;
    stop();
    done?.();
  };
  state.active.add(finish);
  void Promise.allSettled(animations.map((a) => a.finished)).then(finish);
  return stop;
}

const leftsOf = (row: HTMLElement) => new Map([...row.children].filter((c) => c.getClientRects().length).map((c) => [c, c.getBoundingClientRect().left]));

function place(element: HTMLElement, row: HTMLElement): Box {
  const r = element.getBoundingClientRect();
  const parent = row.getBoundingClientRect();
  return { left: r.left - parent.left, top: r.top - parent.top, width: r.width, height: r.height };
}

// Stryker disable next-line ArrowFunction,ConditionalExpression,EqualityOperator,ArithmeticOperator: a box that is read again when it has not moved only draws the same panel twice; the top is always 0 and half a pixel is a boundary.
const near = (a: Box, b: Box) => (Object.keys(a) as (keyof Box)[]).every((k) => Math.abs(a[k] - b[k]) < 0.5);

/**
 * The slide of a panel the app hides or shows, on transforms only. The group lays out once, at the change, and the frames
 * after are the compositor's: hiding, the panel leaves the row at once (the others take its room) but is still drawn where it
 * was while it slides out and the others slide in after it; showing, both come back. Under reduced motion nothing slides.
 *
 * @internal
 */
export function useSlide(panel: RefObject<HTMLDivElement | null>, hidden: boolean): { leaving: boolean; style: CSSProperties | undefined } {
  const [seen, setSeen] = useState(hidden);
  const [leaving, setLeaving] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const boxRef = useRef<Box | null>(null);
  const wasHidden = useRef(hidden);
  const lefts = useRef<Map<Element, number>>(new Map());
  if (seen !== hidden) {
    setSeen(hidden);
    setLeaving(hidden && box !== null && !reduced());
  }

  useLayoutEffect(() => {
    const element = panel.current!;
    const row = element.parentElement!;
    const at = boxRef.current;
    if (!at || reduced()) return;
    if (leaving) return slide(element, row, at, lefts.current, true, () => {
        // The slide has ended, so the others are where the hide left them, and a return before the next frame must start from there.
        lefts.current = leftsOf(row);
        setLeaving(false);
      });
    if (!hidden && wasHidden.current) return slide(element, row, at, lefts.current, false);
  }, [hidden, leaving, panel]);

  // Where everything is after each settled render, read after paint, for the next change to slide from.
  useEffect(() => {
    const row = panel.current!.parentElement!;
    if (leaving) return;
    wasHidden.current = hidden;
    let waiting: ReturnType<typeof slides.get>;
    let frame: number;
    const schedule = () => {
      waiting = undefined;
      frame = requestAnimationFrame(() => {
        waiting = slides.get(row);
        if (waiting) waiting.after.add(schedule);
        else lefts.current = leftsOf(row);
      });
    };
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      waiting?.after.delete(schedule);
    };
  });

  // Where the panel sits while it shows, for the slide out to start from.
  useLayoutEffect(() => {
    const element = panel.current!;
    const row = element.parentElement!;
    // Stryker disable next-line ConditionalExpression: the observer of a panel that is hidden reads the box it already has, since it is pinned or not drawn.
    if (hidden) return;
    const measure = () => {
      if (!element.getClientRects().length) return;
      const next = place(element, row);
      // Stryker disable next-line ConditionalExpression: measuring a box that has not changed again only draws the panel twice.
      if (boxRef.current && near(next, boxRef.current)) return;
      boxRef.current = next;
      setBox(next);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [hidden, panel]);

  return {
    leaving,
    style: leaving && box ? { display: "flex", position: "absolute", ...box, flexGrow: 0, flexShrink: 0, flexBasis: "auto", zIndex: 1 } : undefined,
  };
}
