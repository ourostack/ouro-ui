import type { TimerFunction } from "./timers";

/** The longest a hover may take to show what it shows, and still be waited for. */
export const HOVER_MS = 1500;

/** Something the page set to happen while the pointer was on a control: whether it has, and been drawn. */
type Wait = { ended: () => boolean };
type Hover = { name: string; element: Element; waits: Set<Wait> };

/**
 * Notes each control the pointer left, or a press or key interrupted, while something the page had set to happen since the
 * pointer came in was still to come: a timer or a delayed animation of up to 1.5 s. What it would have shown was not seen.
 * Whose timer it is isn't asked, so a story that ticks on its own is noted as well.
 *
 * `nameOf` gives the name of a control the sweep knows, and nothing for any other element.
 */
export function followHoverWaits({ nameOf, setTimer, clearTimer, frame }: {
  nameOf: (element: Element) => string | undefined;
  setTimer: TimerFunction;
  clearTimer: (id?: number) => void;
  frame: () => Promise<unknown>;
}) {
  const cut = new Set<string>();
  // The controls whose every wait was seen to end once with the pointer there.
  const seen = new Set<string>();
  const timers = new Map<number, { hover: Hover; wait: Wait }>();
  // The controls the pointer is on, outermost first: it stays on a row when it goes to a button inside it.
  let on: Hover[] = [];
  let following = false;

  const leave = (hovers: Hover[]) => {
    for (const { name, waits } of hovers) if (waits.size > 0 && !seen.has(name)) cut.add(name);
    on = on.filter((hover) => !hovers.includes(hover));
  };
  const readAnimations = (hover: Hover, since: number) => {
    for (const animation of document.getAnimations()) {
      const timing = animation.effect?.getComputedTiming();
      const delay = timing?.delay ?? 0;
      if (!timing || delay <= 0 || delay > HOVER_MS || timing.iterations === Infinity || animation.playState !== "running") continue;
      if (animation.startTime !== null && Number(animation.startTime) < since) continue;
      const end = Math.min(Number(timing.endTime), delay + HOVER_MS);
      hover.waits.add({ ended: () => animation.playState !== "running" || Number(animation.currentTime ?? 0) >= end });
    }
  };
  /** Reads the delayed animations two frames in: by the time the pointer leaves, CSS has already cancelled them. */
  const enter = async (element: Element, name: string) => {
    const hover: Hover = { name, element, waits: new Set() };
    const since = Number(document.timeline.currentTime ?? 0);
    on.push(hover);
    reading = { hover, since };
    await frame();
    await frame();
    if (reading?.hover !== hover) return;
    reading = undefined;
    if (on.includes(hover)) readAnimations(hover, since);
  };
  let reading: { hover: Hover; since: number } | undefined;

  window.setTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
    const hover = on.at(-1);
    if (typeof handler !== "function" || !following || !hover || (timeout ?? 0) > HOVER_MS) return setTimer(handler, timeout, ...args);
    let ended = false;
    const wait: Wait = { ended: () => ended };
    hover.waits.add(wait);
    const id = setTimer(function (this: unknown, ...given: unknown[]) {
      timers.delete(id);
      // Two frames on, what it changed is drawn, and an effect that follows the change has set its own timer.
      void frame().then(frame).then(() => { ended = true; });
      handler.apply(this, given);
    }, timeout, ...args);
    timers.set(id, { hover, wait });
    return id;
  }) as unknown as typeof window.setTimeout;
  window.clearTimeout = ((id?: number) => {
    const timer = id === undefined ? undefined : timers.get(id);
    timer?.hover.waits.delete(timer.wait);
    timers.delete(id!);
    clearTimer(id);
  }) as typeof window.clearTimeout;

  const move = (to: EventTarget | null) => {
    let element = to instanceof Element ? to : null;
    while (element && nameOf(element) === undefined) element = element.parentElement;
    leave(on.filter((hover) => !element || !hover.element.contains(element)));
    if (element && !on.some((hover) => hover.element === element)) void enter(element, nameOf(element)!);
  };
  // Before the page's own handlers, which clear a timer because the pointer left. React runs its onPointerEnter on the
  // pointerout of what the pointer left, so a hover starts there; pointerover starts one from outside the page.
  window.addEventListener("pointerout", (event) => { if (following && event.isTrusted) move(event.relatedTarget); }, true);
  window.addEventListener("pointerover", (event) => { if (following && event.isTrusted) move(event.target); }, true);
  for (const type of ["pointerdown", "keydown"]) {
    window.addEventListener(type, () => {
      if (reading && on.includes(reading.hover)) readAnimations(reading.hover, reading.since);
      reading = undefined;
      leave(on);
    }, true);
  }

  return {
    /** Starts afresh, for a story about to be drawn. */
    start() {
      cut.clear();
      seen.clear();
      on = [];
      following = true;
    },
    stop() {
      following = false;
    },
    /** The page was looked at: what has happened with the pointer still there was seen. */
    looked() {
      for (const { name, waits } of on) {
        if (waits.size === 0) continue;
        for (const wait of waits) if (wait.ended()) waits.delete(wait);
        if (waits.size > 0) continue;
        seen.add(name);
        cut.delete(name);
      }
    },
    cut: () => [...cut],
  };
}
