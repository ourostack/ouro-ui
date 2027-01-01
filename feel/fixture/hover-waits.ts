import type { TimerFunction } from "./timers";

/** The longest a hover may take to show what it shows, and still be waited for. */
export const HOVER_MS = 1500;

/** Something the page set to happen while the pointer was on a control: whether it has begun to, whether it has with two frames since for the page to draw it, and what set it. */
type Wait = { ran: () => boolean; ended: () => boolean; made: string };
/** `outer` names the controls around this one that the pointer came into in the same move. */
type Hover = { name: string; element: Element; since: number; outer: string[]; waits: Set<Wait>; counts: Map<string, number>; ran: Set<string> };

/**
 * Notes each control the pointer left, or a press or key interrupted, while something the page had set to happen since the
 * pointer came in was still to come: a timer or a delayed animation of up to 1.5 s. What it would have shown was not seen.
 * Whose timer it is isn't asked, so a story that ticks on its own is noted as well. The one exception is a pointer that goes
 * straight to a button in a row: as many as the row set the same way when the pointer came into it alone are the row's, not the button's.
 *
 * What a page shows late by other means, such as a request, an interval or an animation with no delay, isn't followed.
 *
 * `nameOf` gives the name of a control the sweep knows, and nothing for any other element.
 */
export function followHoverWaits({ nameOf, setTimer, clearTimer, frame }: {
  nameOf: (element: Element) => string | undefined;
  setTimer: TimerFunction;
  clearTimer: (id?: number) => void;
  frame: () => Promise<unknown>;
}) {
  const cut = new Map<string, { made: Map<string, number>; outer: string[] }[]>();
  // What each control set when the pointer came into it alone, with the most of each still to come at once.
  const sets = new Map<string, Map<string, number>>();
  // What the page set with the pointer on no control, or since a press or a key, as a story that ticks by itself does.
  const unasked = new Set<string>();
  // The animations already noted.
  let read = new WeakSet<Animation>();
  const timers = new Map<number, { hover: Hover; wait: Wait }>();
  // The controls the pointer is on, outermost first: it stays on a row when it goes to a button inside it.
  let on: Hover[] = [];
  let following = false;
  let runningHoverTimer = false;

  const leave = (hovers: Hover[]) => {
    for (const { name, outer, waits, counts } of hovers) {
      if (waits.size > 0) cut.set(name, [...(cut.get(name) ?? []), { made: new Map([...waits].map(({ made }) => [made, counts.get(made)!])), outer }]);
    }
    on = on.filter((hover) => !hovers.includes(hover));
  };
  const add = (hover: Hover, wait: Wait) => {
    hover.waits.add(wait);
    // Keep simultaneous waits counted until a look sees their result, without counting sequential stages twice.
    const pending = Math.max(1, [...hover.waits].filter((other) => other.made === wait.made && !other.ran()).length);
    hover.counts.set(wait.made, Math.max(hover.counts.get(wait.made) ?? 0, pending));
    if (hover.outer.length > 0) return;
    const own = sets.get(hover.name) ?? new Map<string, number>();
    sets.set(hover.name, own.set(wait.made, Math.max(own.get(wait.made) ?? 0, pending)));
  };
  /** Notes each delayed animation that began since the pointer came into a control, as the innermost such control's. */
  const readAnimations = () => {
    if (on.length === 0) return;
    for (const animation of document.getAnimations()) {
      if (read.has(animation)) continue;
      const timing = animation.effect?.getComputedTiming();
      const delay = timing?.delay ?? 0;
      if (!timing || delay <= 0 || delay > HOVER_MS || timing.iterations === Infinity || animation.playState !== "running") continue;
      const hover = on.findLast(({ since }) => animation.startTime === null || Number(animation.startTime) >= since);
      if (!hover) continue;
      read.add(animation);
      const end = Math.min(Number(timing.endTime), delay + HOVER_MS);
      const target = (animation.effect as KeyframeEffect).target;
      const ended = () => animation.playState !== "running" || Number(animation.currentTime ?? 0) >= end;
      add(hover, { made: `${delay} ${target?.localName} ${target?.getAttribute("class")}`, ran: ended, ended });
    }
  };
  /** Reads the delayed animations two frames in: by the time the pointer leaves, CSS has already cancelled them. */
  const enter = async (element: Element, name: string, outer: string[]) => {
    const hover: Hover = { name, element, since: Number(document.timeline.currentTime ?? 0), outer, waits: new Set(), counts: new Map(), ran: new Set() };
    on.push(hover);
    await frame();
    await frame();
    readAnimations();
  };

  window.setTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
    const hover = on.at(-1);
    if (typeof handler !== "function" || !following || (timeout ?? 0) > HOVER_MS) return setTimer(handler, timeout, ...args);
    const made = `${timeout} ${handler}`;
    if (!hover) {
      // A timer continuing an interrupted hover is not the story's independent ticking.
      if (!runningHoverTimer) unasked.add(made);
      return setTimer(handler, timeout, ...args);
    }
    let ran = false;
    let ended = false;
    const wait: Wait = { made, ran: () => ran, ended: () => ended };
    add(hover, wait);
    const id = setTimer(function (this: unknown, ...given: unknown[]) {
      timers.delete(id);
      ran = true;
      // Two frames on, what it changed is most often drawn, and what follows the change, an effect's timer or a delayed
      // animation, is set. On a slower page those come later, and `add` and the next look find them.
      void frame().then(frame).then(() => {
        readAnimations();
        hover.ran.add(made);
        ended = true;
      });
      const wasRunning = runningHoverTimer;
      runningHoverTimer = true;
      try {
        handler.apply(this, given);
      } finally {
        runningHoverTimer = wasRunning;
      }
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
    readAnimations();
    let element = to instanceof Element ? to : null;
    while (element && nameOf(element) === undefined) element = element.parentElement;
    leave(on.filter((hover) => !element || !hover.element.contains(element)));
    if (!element || on.some((hover) => hover.element === element)) return;
    const outer: string[] = [];
    for (let around = element.parentElement; around; around = around.parentElement) {
      const name = nameOf(around);
      if (name !== undefined && !on.some((hover) => hover.element === around)) outer.push(name);
    }
    void enter(element, nameOf(element)!, outer);
  };
  // Before the page's own handlers, which clear a timer because the pointer left. React runs its onPointerEnter on the
  // pointerout of what the pointer left, so a hover starts there; pointerover starts one from outside the page.
  window.addEventListener("pointerout", (event) => { if (following && event.isTrusted) move(event.relatedTarget); }, true);
  window.addEventListener("pointerover", (event) => { if (following && event.isTrusted) move(event.target); }, true);
  for (const type of ["pointerdown", "keydown"]) {
    window.addEventListener(type, () => {
      readAnimations();
      leave(on);
    }, true);
  }

  return {
    /** Starts afresh, for a story about to be drawn. */
    start() {
      cut.clear();
      sets.clear();
      unasked.clear();
      read = new WeakSet();
      on = [];
      following = true;
    },
    stop() {
      following = false;
    },
    /** The page was looked at: what has happened with the pointer still there was seen. */
    looked() {
      readAnimations();
      for (const hover of on) {
        const { name, waits } = hover;
        if (waits.size === 0) continue;
        for (const wait of waits) if (wait.ended()) waits.delete(wait);
        for (const made of hover.counts.keys()) if (![...waits].some((wait) => wait.made === made)) hover.counts.delete(made);
        if (waits.size > 0) continue;
        cut.delete(name);
      }
    },
    /** Whether nothing the hover set is still to come. A story's own ticking, once it has run in this hover, doesn't count. */
    settled() {
      readAnimations();
      return on.every(({ waits, ran }) => [...waits].every(({ ended, made }) => ended() || (ran.has(made) && unasked.has(made))));
    },
    cut: () => [...cut].filter(([, hovers]) => hovers.some(({ made, outer }) =>
      [...made].some(([what, count]) => count > outer.reduce((sum, name) => sum + (sets.get(name)?.get(what) ?? 0), 0)))).map(([name]) => name),
  };
}
