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
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The others in the row slide from where they were to where the change left them. */
function slideOthers(element: HTMLElement, row: HTMLElement, lefts: Map<Element, number>): Animation[] {
  const moved: Animation[] = [];
  for (const sibling of row.children) {
    const before = lefts.get(sibling);
    const dx = before === undefined ? 0 : before - sibling.getBoundingClientRect().left;
    if (sibling !== element && Math.abs(dx) >= 0.5) moved.push(sibling.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], timing));
  }
  return moved;
}

/** Slides the panel between its place and past the row's start, with the others; `out` leaves, otherwise returns. Returns the way to stop it. */
function slide(element: HTMLElement, row: HTMLElement, box: Box, lefts: Map<Element, number>, out: boolean, done: () => void): () => void {
  const was = { position: row.style.position, overflow: row.style.overflow };
  if (out) {
    if (getComputedStyle(row).position === "static") row.style.position = "relative";
    row.style.overflow = "clip";
  }
  const away = `translateX(${-(box.left + box.width)}px)`;
  const animations = [...slideOthers(element, row, lefts), element.animate(out ? [{ transform: "none" }, { transform: away }] : [{ transform: away }, { transform: "none" }], timing)];
  const live = { on: true };
  void Promise.allSettled(animations.map((a) => a.finished)).then(() => {
    if (live.on) done();
  });
  return () => {
    live.on = false;
    Object.assign(row.style, was);
    for (const a of animations) a.cancel();
  };
}

function place(element: HTMLElement, row: HTMLElement): Box {
  const r = element.getBoundingClientRect();
  const parent = row.getBoundingClientRect();
  return { left: r.left - parent.left, top: r.top - parent.top, width: r.width, height: r.height };
}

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
    const element = panel.current;
    const row = element?.parentElement;
    const at = boxRef.current;
    if (!element || !row || !at || reduced()) return;
    if (leaving) return slide(element, row, at, lefts.current, true, () => setLeaving(false));
    if (!hidden && wasHidden.current) return slide(element, row, at, lefts.current, false, () => {});
  }, [hidden, leaving, panel]);

  // Where everything is after each settled render, read after paint, for the next change to slide from.
  useEffect(() => {
    const element = panel.current;
    const row = element?.parentElement;
    if (!element || !row || leaving) return;
    wasHidden.current = hidden;
    requestAnimationFrame(() => {
      if (!row.isConnected) return;
      lefts.current = new Map([...row.children].filter((c) => c.getClientRects().length).map((c) => [c, c.getBoundingClientRect().left]));
    });
  });

  // Where the panel sits while it shows, for the slide out to start from.
  useLayoutEffect(() => {
    const element = panel.current;
    const row = element?.parentElement;
    if (!element || !row || hidden || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      if (!element.getClientRects().length) return;
      const next = place(element, row);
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
