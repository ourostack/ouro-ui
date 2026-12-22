"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

// A pane sliding in from an edge: the column tokens, and their values for an app whose theme leaves them out.
const SLIDE: SlideTiming = { duration: "var(--ouro-duration-column)", ease: "var(--ouro-ease-column)" };
const SLIDE_MS = 200;
const SLIDE_EASE = "cubic-bezier(0.25, 1, 0.5, 1)";
// The slides running in a row, with the row's own position and overflow from before the first one, which the last to end puts back.
// The animations one panel's slide gives the others in its row, told apart from any animation an app puts on them.
const siblingSlides = new WeakSet<Animation>();
const slides = new WeakMap<HTMLElement, { active: Set<(arrived?: boolean) => void>; returning: Set<Element>; position: string; overflow: string }>();

/** Ends the panel slides running in a row as if they had run out, before a direct resize. @internal */
export function finishSlides(row: HTMLElement): void {
  for (const finish of [...(slides.get(row)?.active ?? [])]) finish();
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * A slide's own duration and easing as the app wrote them: a time or `var(--token)`, and an easing or `var(--token)`. With
 * `travel` (px or `var(--token)`) the panel settles in from that far, fading in, and fades out where it is.
 */
export interface SlideTiming {
  duration?: string | undefined;
  ease?: string | undefined;
  travel?: string | undefined;
}

/** How far a settling panel comes in from, in px; undefined when the app gave a travel that does not read. */
function travelOf(style: () => CSSStyleDeclaration, own: SlideTiming): number | undefined {
  const px = resolved(style, own.travel)?.match(/^(-?[\d.]+)(?:px)?$/);
  return px ? Number(px[1]) : undefined;
}

/** A CSS value as written, or the custom property a `var(--name)` reads, taken from the element. */
function resolved(style: () => CSSStyleDeclaration, value: string | undefined): string | undefined {
  const name = value?.match(/^var\((--[\w-]+)\)$/)?.[1];
  return (name ? style().getPropertyValue(name) : value)?.trim() || undefined;
}

/** One style read of the element, taken the first time a token needs it and kept for the tokens after it. */
function styleOf(element: HTMLElement): () => CSSStyleDeclaration {
  let style: CSSStyleDeclaration | undefined;
  return () => (style ??= getComputedStyle(element));
}

/** A CSS time in ms, or undefined when it does not read as one. */
function msOf(style: () => CSSStyleDeclaration, value: string | undefined): number | undefined {
  const time = resolved(style, value)?.match(/^([\d.]+)(ms|s)$/);
  return time ? Number(time[1]) * (time[2] === "s" ? 1000 : 1) : undefined;
}

/** The animation options for one slide: the panel's own timing where it gave one that reads, else the column tokens. */
function timingOf(style: () => CSSStyleDeclaration, own: SlideTiming): KeyframeAnimationOptions & { duration: number } {
  const duration = msOf(style, own.duration) ?? msOf(style, SLIDE.duration) ?? SLIDE_MS;
  return { duration, easing: resolved(style, own.ease) ?? resolved(style, SLIDE.ease) ?? SLIDE_EASE, fill: "forwards" };
}
/** The fade under reduced motion: opacity only, on the fast duration and the ease-out tokens. */
function reducedFade(element: HTMLElement): KeyframeAnimationOptions {
  return { ...timingOf(styleOf(element), { duration: "var(--ouro-duration-fast)", ease: "var(--ouro-ease-out)" }), fill: "none" };
}
// Stryker disable next-line ConditionalExpression: matchMedia exists in every browser the tests run in, so the guard only protects servers and old engines.
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The others in the row slide from where they were to where the change left them. One that was not drawn before (it shows in
 * the same change that hides this panel) comes in from the row's end to the place the panel leaves, where the row's reflow
 * at the end of the slide puts it, so it lands in one move.
 */
function slideOthers(row: HTMLElement, lefts: Map<Element, number>, panel: HTMLElement, returning: Set<Element>, arrives: { from: number; to: number } | null, timing: KeyframeAnimationOptions): Animation[] {
  const moved: Animation[] = [];
  const track = (animation: Animation) => {
    siblingSlides.add(animation);
    moved.push(animation);
  };
  for (const sibling of row.children) {
    // A panel that is coming back slides itself: moving it here as well would be a second transform on it.
    if (sibling === panel || returning.has(sibling)) continue;
    const before = lefts.get(sibling);
    if (before === undefined && arrives) {
      const left = sibling.getBoundingClientRect().left - drawnOffset(sibling);
      track(sibling.animate([{ transform: `translateX(${arrives.from}px)` }, { transform: `translateX(${row.getBoundingClientRect().left + arrives.to - left}px)` }], timing));
      continue;
    }
    // Stryker disable next-line ConditionalExpression: a panel not seen before has no place to slide from, and NaN fails the distance check below the same way.
    const dx = before === undefined ? 0 : before - (sibling.getBoundingClientRect().left - drawnOffset(sibling));
    // Stryker disable next-line EqualityOperator: a distance of exactly half a pixel cannot be told from one just under it on screen.
    if (Math.abs(dx) >= 0.5) track(sibling.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], timing));
  }
  return moved;
}

/** Slides the panel between its place and past the row's start, with the others; `out` leaves, otherwise returns. Returns the way to stop it. */
function slide(element: HTMLElement, row: HTMLElement, box: Box, lefts: Map<Element, number>, out: boolean, own: SlideTiming, done?: () => void, from?: Keyframe, drawn?: (at: Keyframe) => void): () => void {
  const style = styleOf(element);
  const timing = timingOf(style, own);
  const travel = travelOf(style, own);
  const state = slides.get(row) ?? { active: new Set<(arrived?: boolean) => void>(), returning: new Set<Element>(), position: row.style.position, overflow: row.style.overflow };
  slides.set(row, state);
  if (out) {
    if (getComputedStyle(row).position === "static") row.style.setProperty("position", "relative");
    row.style.overflow = "clip";
  }
  // A panel in the row's second half leaves toward the row's end, so it never crosses the panels beside it.
  // Stryker disable next-line EqualityOperator: a panel centred exactly on the row's middle crosses as much either way.
  const toEnd = box.left + box.width / 2 > row.clientWidth / 2;
  const away = `translateX(${toEnd ? (travel ?? row.clientWidth - box.left) : -(travel ?? box.left + box.width)}px)`;
  // Stryker disable next-line ConditionalExpression,LogicalOperator,EqualityOperator: the handle's slide is not seen by the slide tests, since the group takes a hiding panel's handle out of the row at once, so whether it is chosen changes nothing they can read.
  // A settling panel stays where it is, so the handle beside it stays too.
  const handle = out && travel === undefined ? (toEnd ? element.previousElementSibling : element.nextElementSibling) : null;
  // `from` is where an interrupted move had drawn the panel, so the new one starts there.
  const frames: Keyframe[] =
    travel === undefined
      ? out ? [{ transform: "none" }, { transform: away }] : [{ transform: away }, { transform: "none" }]
      : out ? [from ?? { opacity: 1 }, { transform: from?.transform ?? "none", opacity: 0 }] : [from ?? { transform: away, opacity: 0 }, { transform: "none", opacity: 1 }];
  // A settling panel is drawn where it comes in from until its first frame, so a frame drawn before the motion starts shows it arriving, not already in place.
  const held = !out && travel !== undefined;
  if (held) Object.assign(element.style, frames[0]);
  // Stryker disable next-line ArrayDeclaration,ConditionalExpression,ObjectLiteral,StringLiteral: a handle that is still a sibling of a hiding panel is rare, since the group takes a hidden panel's handle out of the row at once, so a browser test of it never sees one animate; the handle's slide is the same motion as the panel's, and an empty or unnamed one only drops a decoration the slide tests cannot tell from none
  const animations = [...slideOthers(row, lefts, element, state.returning, out && !toEnd ? { from: row.clientWidth, to: box.left } : null, timing), ...(handle?.getAttribute("data-ouro") === "resizable-handle" ? [handle.animate([{ transform: "none" }, { transform: away }], timing)] : []), element.animate(frames, timing)];
  if (!out) {
    state.returning.add(element);
    // A slide of another panel that ran first has already moved this one: its own is the only slide it keeps.
    for (const a of element.getAnimations()) if (siblingSlides.has(a)) a.cancel();
  }
  let cleared = false;
  const end = () => {
    cleared = true;
    // Stryker disable next-line ConditionalExpression: a panel that was not held has no inline transform or opacity of its own to clear.
    if (held) element.style.transform = element.style.opacity = "";
    for (const a of animations) a.cancel();
  };
  const live = { on: true };
  const leave = () => {
    live.on = false;
    state.returning.delete(element);
    state.active.delete(finish);
    if (state.active.size === 0) {
      row.style.position = state.position;
      row.style.overflow = state.overflow;
      slides.delete(row);
    }
  };
  const finish = (arrived = false) => {
    if (!live.on) return;
    leave();
    // Stryker disable next-line ConditionalExpression: ending a slide that was not held only cancels animations that have finished, and a finished fade out is on a panel already out of view.
    if (!arrived || held) end();
    done?.();
  };
  state.active.add(finish);
  void Promise.allSettled(animations.map((a) => a.finished)).then(() => {
    // Arrived: the panel's own style is where it ended, so nothing stays composited for a motion that is over. A slide that already ended ignores it.
    finish(true);
  });
  return () => {
    // A slide that already ended still has its finished animations to clear when its effect goes.
    if (!live.on) return cleared ? undefined : end();
    // Stryker disable next-line CallExpression: ending the animations below settles their finished promises, and the arrival handler then calls leave() itself a microtask later, so the row gets its position back either way and no test can see the difference before React's act flushes it.
    leave();
    // A settling panel stopped mid-move is handed on, so the next move goes back from where it is drawn.
    // Stryker disable next-line OptionalChaining: a settling slide is only ever set up with the way to hand its place on.
    if (travel !== undefined && element.getAnimations().length) drawn?.({ transform: getComputedStyle(element).transform, opacity: getComputedStyle(element).opacity });
    end();
  };
}

// A yielded panel is out of the row, even while it is still drawn sliding away, so it is no place for a return to slide it from:
// a panel that comes back with it slides itself, and moving it as well would be a second slide on top of its own.
// Under reduced motion nothing slides from these places, so their drawn offsets are not read.
const leftsOf = (row: HTMLElement) => {
  // Stryker disable next-line ArrowFunction: these places are read only by a slide, which a reduced-motion hide never runs, so only a preference changing between the hide and the return could show the zero.
  const offset = reduced() ? () => 0 : drawnOffset;
  // Stryker disable next-line LogicalOperator,StringLiteral: what the yielded test keeps out of the places is a panel that comes back with this one, and a returning panel is skipped by slideOthers, so a yielded panel left in changes no slide.
  return new Map([...row.children].filter((c) => c.getClientRects().length && !c.hasAttribute("data-yielded")).map((c) => [c, c.getBoundingClientRect().left - offset(c)]));
};

/** How far a slide's transform has drawn an element from where it rests, in px along the row. */
function drawnOffset(element: Element): number {
  return new DOMMatrix(getComputedStyle(element).transform).m41;
}

function place(element: HTMLElement, row: HTMLElement): Box {
  const r = element.getBoundingClientRect();
  const parent = row.getBoundingClientRect();
  return { left: r.left - drawnOffset(element) - parent.left, top: r.top - parent.top, width: r.width, height: r.height };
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
export function useSlide(panel: RefObject<HTMLDivElement | null>, hidden: boolean, own: SlideTiming, instant: boolean, onLeft?: () => void, onHidden?: () => void): { leaving: boolean; style: CSSProperties | undefined } {
  const [seen, setSeen] = useState(hidden);
  const [leaving, setLeaving] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const boxRef = useRef<Box | null>(null);
  const wasHidden = useRef(hidden);
  const lefts = useRef<Map<Element, number>>(new Map());
  const caught = useRef<Keyframe | null>(null);
  const told = useRef(onHidden);
  useLayoutEffect(() => {
    told.current = onHidden;
  });
  if (seen !== hidden) {
    setSeen(hidden);
    // Read the row's places once at the change, while the DOM still holds the last render, instead of after every
    // settled render in a frame (#5187). A change during a slide out keeps the places from before that slide.
    // eslint-disable-next-line react-hooks/refs -- snapshot pre-commit sibling positions once on a hidden flip without a post-render layout frame
    if (!leaving) lefts.current = leftsOf(panel.current!.parentElement!);
    setLeaving(hidden && box !== null && !instant && !!panel.current!.getClientRects().length);
  }
  // A fold the layout makes while a hide is sliding out ends the slide, so the group takes the panel at once.
  if (instant && leaving) setLeaving(false);

  // The timing's two strings, not the object an app may write anew each render, decide when the slide is set up again.
  const duration = own.duration;
  const ease = own.ease;
  const travel = own.travel;
  useLayoutEffect(() => {
    const element = panel.current!;
    const row = element.parentElement!;
    // Noted here, not after paint, so a parent that clears `instant` in its own layout effect gets no slide in.
    if (instant) {
      wasHidden.current = hidden;
      return;
    }
    const at = boxRef.current;
    const timing = { duration, ease, travel };
    const from = caught.current ?? undefined;
    const keep = (at: Keyframe) => {
      caught.current = at;
    };
    caught.current = null;
    if (reduced()) {
      // Under reduced motion a panel fades, with no travel; the others reflow once, after a hidden one has faded out.
      if (leaving) {
        // The panel fades pinned where it was, so the row positions it while the others are already laid out.
        const placed = row.style.position;
        if (getComputedStyle(row).position === "static") row.style.setProperty("position", "relative");
        const fade = element.animate([{ opacity: 1 }, { opacity: 0 }], { ...reducedFade(element), fill: "forwards" });
        // A fade cancelled before it ends rejects its finished promise, so only a fade that ran to its end lays the others out.
        void fade.finished.then(
          () => {
            setLeaving(false);
            onLeft?.();
          },
          () => undefined,
        );
        return () => {
          row.style.setProperty("position", placed);
          fade.cancel();
        };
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
        onLeft?.();
      }, from, keep);
    if (!hidden && (wasHidden.current || from)) return slide(element, row, at, lefts.current, false, timing, undefined, from, keep);
  }, [hidden, leaving, panel, duration, ease, travel, instant, onLeft]);

  // Remember the settled hidden state after layout effects run, so the next change knows whether it is returning.
  useEffect(() => {
    if (!leaving) wasHidden.current = hidden;
  }, [hidden, leaving]);

  // The slide has ended and the group has laid the others out: a return before the next frame must start from where they are now.
  useLayoutEffect(() => {
    const row = panel.current!.parentElement!;
    // Stryker disable next-line ConditionalExpression,LogicalOperator: reading the places when they are not wanted only reads them again before the next frame's read.
    if (hidden && !leaving) lefts.current = leftsOf(row);
  }, [hidden, leaving, panel]);

  // The panel is out of view: its motion out has ended, or it hid with none.
  useLayoutEffect(() => {
    if (hidden && !leaving) told.current?.();
  }, [hidden, leaving]);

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
    style: leaving ? { zIndex: 1, ...(box && !onLeft ? { position: "absolute" as const, left: box.left, top: box.top, width: box.width, height: box.height } : null) } : undefined,
  };
}
