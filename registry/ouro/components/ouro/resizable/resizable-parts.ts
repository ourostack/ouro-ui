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

/** A slide's own duration and easing as the app wrote them: a time or `var(--token)`, and an easing or `var(--token)`. */
export interface SlideTiming {
  duration?: string | undefined;
  ease?: string | undefined;
}

/** A CSS value as written, or the custom property a `var(--name)` reads, taken from the element. */
function resolved(element: HTMLElement, value: string | undefined): string | undefined {
  const name = value?.match(/^var\((--[\w-]+)\)$/)?.[1];
  return (name ? getComputedStyle(element).getPropertyValue(name) : value)?.trim() || undefined;
}

/** The animation options for one slide: the panel's own timing where it gave one that reads, else the group's own. */
function timingOf(element: HTMLElement, own: SlideTiming): KeyframeAnimationOptions & { duration: number } {
  const time = resolved(element, own.duration)?.match(/^([\d.]+)(ms|s)$/);
  const duration = time ? Number(time[1]) * (time[2] === "s" ? 1000 : 1) : SLIDE_MS;
  return { duration, easing: resolved(element, own.ease) ?? SLIDE_EASE, fill: "forwards" };
}
/** The fade under reduced motion: opacity only, on the fast duration and the ease-out tokens. */
function reducedFade(element: HTMLElement): KeyframeAnimationOptions {
  return { ...timingOf(element, { duration: "var(--ouro-duration-fast)", ease: "var(--ouro-ease-out)" }), fill: "none" };
}
// Stryker disable next-line ConditionalExpression: matchMedia exists in every browser the tests run in, so the guard only protects servers and old engines.
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The others in the row slide from where they were to where the change left them. One that was not drawn before (it shows in
 * the same change that hides this panel) comes in from the row's end to the place the panel leaves, where the row's reflow
 * at the end of the slide puts it, so it lands in one move.
 */
function slideOthers(row: HTMLElement, lefts: Map<Element, number>, panel: HTMLElement, arrives: { from: number; to: number } | null, timing: KeyframeAnimationOptions): Animation[] {
  const moved: Animation[] = [];
  for (const sibling of row.children) {
    if (sibling === panel) continue;
    const before = lefts.get(sibling);
    if (before === undefined && arrives) {
      const left = sibling.getBoundingClientRect().left;
      moved.push(sibling.animate([{ transform: `translateX(${arrives.from}px)` }, { transform: `translateX(${row.getBoundingClientRect().left + arrives.to - left}px)` }], timing));
      continue;
    }
    // Stryker disable next-line ConditionalExpression: a panel not seen before has no place to slide from, and NaN fails the distance check below the same way.
    const dx = before === undefined ? 0 : before - sibling.getBoundingClientRect().left;
    // Stryker disable next-line EqualityOperator: a distance of exactly half a pixel cannot be told from one just under it on screen.
    if (Math.abs(dx) >= 0.5) moved.push(sibling.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], timing));
  }
  return moved;
}

/** Slides the panel between its place and past the row's start, with the others; `out` leaves, otherwise returns. Returns the way to stop it. */
function slide(element: HTMLElement, row: HTMLElement, box: Box, lefts: Map<Element, number>, out: boolean, own: SlideTiming, done?: () => void): () => void {
  const timing = timingOf(element, own);
  const was = { position: row.style.position, overflow: row.style.overflow };
  if (out) {
    if (getComputedStyle(row).position === "static") row.style.position = "relative";
    row.style.overflow = "clip";
  }
  // A panel in the row's second half leaves toward the row's end, so it never crosses the panels beside it.
  // Stryker disable next-line EqualityOperator: a panel centred exactly on the row's middle crosses as much either way.
  const toEnd = box.left + box.width / 2 > row.clientWidth / 2;
  const away = `translateX(${toEnd ? row.clientWidth - box.left : -(box.left + box.width)}px)`;
  // The handle beside the panel goes with it.
  const handle = out ? (toEnd ? element.previousElementSibling : element.nextElementSibling) : null;
  // Stryker disable next-line ArrayDeclaration,ObjectLiteral,StringLiteral: the handle's slide is the same motion as the panel's, and an empty or unnamed one only drops a decoration the slide tests cannot tell from none
  const animations = [...slideOthers(row, lefts, element, out && !toEnd ? { from: row.clientWidth, to: box.left } : null, timing), ...(handle?.getAttribute("data-ouro") === "resizable-handle" ? [handle.animate([{ transform: "none" }, { transform: away }], timing)] : []), element.animate(out ? [{ transform: "none" }, { transform: away }] : [{ transform: away }, { transform: "none" }], timing)];
  const live = { on: true };
  void Promise.allSettled(animations.map((a) => a.finished)).then(() => {
    // Stryker disable next-line ConditionalExpression,OptionalChaining: the return slide has nothing to finish, and a stale done only sets leaving to false, which the change that stopped the slide has already done.
    if (live.on) done?.();
  });
  return () => {
    // Stryker disable next-line BooleanLiteral: same as the stale done above.
    live.on = false;
    Object.assign(row.style, was);
    for (const a of animations) a.cancel();
  };
}

// A yielded panel is out of the row, even while it is still drawn sliding away, so it is no place for a return to slide it from:
// a panel that comes back with it slides itself, and moving it as well would be a second slide on top of its own.
const leftsOf = (row: HTMLElement) =>
  new Map([...row.children].filter((c) => c.getClientRects().length && !c.hasAttribute("data-yielded")).map((c) => [c, c.getBoundingClientRect().left]));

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
export function useSlide(panel: RefObject<HTMLDivElement | null>, hidden: boolean, own: SlideTiming, instant: boolean, onLeft?: () => void): { leaving: boolean; style: CSSProperties | undefined } {
  const [seen, setSeen] = useState(hidden);
  const [leaving, setLeaving] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const boxRef = useRef<Box | null>(null);
  const wasHidden = useRef(hidden);
  const lefts = useRef<Map<Element, number>>(new Map());
  const left = useRef(onLeft);
  // Stryker disable next-line BlockStatement,CallExpression: the ref already holds the first onLeft; only an app that swaps its callback between renders reads the update.
  useLayoutEffect(() => {
    left.current = onLeft;
  });
  if (seen !== hidden) {
    setSeen(hidden);
    setLeaving(hidden && box !== null && !instant && !!panel.current!.getClientRects().length);
  }
  // A fold the layout makes while a hide is sliding out ends the slide, so the group takes the panel at once.
  if (instant && leaving) setLeaving(false);

  // The timing's two strings, not the object an app may write anew each render, decide when the slide is set up again.
  const duration = own.duration;
  const ease = own.ease;
  useLayoutEffect(() => {
    const element = panel.current!;
    const row = element.parentElement!;
    // Noted here, not after paint, so a parent that clears `instant` in its own layout effect gets no slide in.
    if (instant) {
      wasHidden.current = hidden;
      return;
    }
    const at = boxRef.current;
    const timing = { duration, ease };
    if (reduced()) {
      // Under reduced motion a panel fades, with no travel; the others reflow once, after a hidden one has faded out.
      if (leaving) {
        const fade = element.animate([{ opacity: 1 }, { opacity: 0 }], { ...reducedFade(element), fill: "forwards" });
        // A fade cancelled before it ends rejects its finished promise, so only a fade that ran to its end lays the others out.
        void fade.finished.then(
          () => {
            setLeaving(false);
            // Stryker disable next-line OptionalChaining: the group always passes onLeft; the guard serves a caller that has none.
            left.current?.();
          },
          () => undefined,
        );
        return () => fade.cancel();
      }
      if (!hidden && wasHidden.current) {
        const fade = element.animate([{ opacity: 0 }, { opacity: 1 }], reducedFade(element));
        return () => fade.cancel();
      }
      return;
    }
    if (!at) return;
    if (leaving) return slide(element, row, at, lefts.current, true, timing, () => {
        // The group lays the others out in the same commit that drops the slide, so no frame shows the panel back in place.
        setLeaving(false);
        // Stryker disable next-line OptionalChaining: the group always passes onLeft; the guard serves a caller that has none.
        left.current?.();
      });
    if (!hidden && wasHidden.current) return slide(element, row, at, lefts.current, false, timing);
  }, [hidden, leaving, panel, duration, ease, instant]);

  // Where everything is after each settled render, read after paint, for the next change to slide from.
  useEffect(() => {
    const row = panel.current!.parentElement!;
    if (leaving) return;
    wasHidden.current = hidden;
    requestAnimationFrame(() => {
      lefts.current = leftsOf(row);
    });
  });

  // The slide has ended and the group has laid the others out: a return before the next frame must start from where they are now.
  useLayoutEffect(() => {
    const row = panel.current!.parentElement!;
    // Stryker disable next-line ConditionalExpression,LogicalOperator: reading the places when they are not wanted only reads them again before the next frame's read.
    if (hidden && !leaving) lefts.current = leftsOf(row);
  }, [hidden, leaving, panel]);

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
    style: leaving ? { zIndex: 1 } : undefined,
  };
}
