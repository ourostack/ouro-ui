import type { TimerFunction } from "./timers";

/** The longest a hover may take to show what it shows, and still be waited for. */
const HOVER_MS = 1500;
/** The longest a delayed animation is waited for once it has started: a bar that fades in can be used before its fade ends. */
const FADE_MS = 1500;

/** One wait a hover started: a timer, a chain of them, or a delayed animation. */
type Wait = {
  /** What tells it from the control's other waits, the same on each hover. */
  key: string;
  name: string;
  /** How long after the hover it ends. */
  after: number;
  element: Element;
  /** The waits of the same hover, by key. */
  used: Set<string>;
  /** `ran`: it ended with the pointer still on the control, and the page has had two frames to draw. `over`: it ended any other way. */
  state: "waiting" | "ran" | "over";
};

/** The two frames in which what the page sets to happen is a hover's: after the hover itself, or after a wait it started. */
type Opening = { name: string; element: Element; used: Set<string>; from?: Wait; since: number; left?: Element };

/**
 * Follows what each hover of a control sets to happen later, up to 1.5 s: a timer set in the hover's own events or in the
 * two frames after them (an effect sets one there), an animation that starts there with a delay, in the control or beside it
 * (a bar CSS shows), and what each of those sets in turn. `cut` names the controls the pointer left, or an input
 * interrupted, before that happened: what they would have shown was never seen. One whose wait ended with the pointer on
 * it, before a `looked`, is answered for good.
 *
 * `nameOf` gives the name of a control the sweep knows, and nothing for any other element.
 */
export function followHoverWaits({ nameOf, setTimer, clearTimer, frame }: {
  nameOf: (element: Element) => string | undefined;
  setTimer: TimerFunction;
  clearTimer: (id?: number) => void;
  frame: () => Promise<unknown>;
}) {
  const waits = new Map<string, Map<string, Wait>>();
  const answered = new Map<string, Set<string>>();
  const timers = new Map<number, Wait>();
  // The delays the story sets for itself, with no hover to set them: one that re-arms in an effect sets it again and again.
  const own = new Set<number>();
  let opening: Opening | undefined;
  let last: Element | undefined;
  // The wait whose callback runs now, or "own" for a callback no hover set.
  let running: Wait | "own" | undefined;
  let ownRan = -Infinity;
  let following = false;

  const time = () => Number(document.timeline.currentTime ?? 0);
  const add = ({ name, element, used, from }: Pick<Opening, "name" | "element" | "used" | "from">, what: string, delay: number): Wait | undefined => {
    const after = (from?.after ?? 0) + delay;
    if (!following || after > HOVER_MS) return undefined;
    const base = from ? `${from.key} > ${what}` : what;
    let turn = 0;
    while (used.has(`${base} #${turn}`)) turn++;
    const key = `${base} #${turn}`;
    used.add(key);
    if (answered.get(name)?.has(key)) return undefined;
    const wait: Wait = { key, name, after, element, used, state: "waiting" };
    waits.set(name, (waits.get(name) ?? new Map<string, Wait>()).set(key, wait));
    return wait;
  };
  const drop = (wait: Wait) => {
    wait.used.delete(wait.key);
    if (waits.get(wait.name)?.get(wait.key) === wait) waits.get(wait.name)!.delete(wait.key);
  };
  const readAnimations = ({ name, element, used, from, since, left }: Opening) => {
    for (const animation of (element.parentElement ?? element).getAnimations({ subtree: true })) {
      const effect = animation.effect;
      const timing = effect?.getComputedTiming();
      const delay = timing?.delay ?? 0;
      if (!timing || animation.playState !== "running" || delay <= 0 || timing.iterations === Infinity) continue;
      // One that was under way before is the story's, and one in the control the pointer came from is that one's leaving.
      if (animation.startTime !== null && Number(animation.startTime) < since) continue;
      const target = effect && "target" in effect ? effect.target : undefined;
      if (left && target instanceof Element && left.contains(target) && !element.contains(target)) continue;
      const what = "transitionProperty" in animation ? animation.transitionProperty : "animationName" in animation ? animation.animationName : animation.id;
      const wait = add({ name, element, used, from }, `animation ${String(what)} ${delay}`, delay);
      if (!wait) continue;
      const ends = Math.min(Number(timing.endTime), delay + FADE_MS) - Number(animation.currentTime ?? 0);
      setTimer(() => {
        if (animation.playState === "idle") wait.state = "over";
        else void end(wait);
      }, Math.max(0, ends));
    }
  };
  /** Follows what the page sets to happen in the next two frames. */
  const open = async (now: Opening) => {
    opening = now;
    await frame();
    await frame();
    if (opening !== now) return;
    opening = undefined;
    readAnimations(now);
  };
  /** An input the sweep made: what the hover has started by now is still its own, and what comes after is the input's. */
  const interrupt = () => {
    const now = opening;
    opening = undefined;
    if (now) readAnimations(now);
  };
  const hovered = (wait: Wait) => wait.element.isConnected && wait.element.matches(":hover");
  const end = async (wait: Wait) => {
    if (hovered(wait) && !opening) await open({ name: wait.name, element: wait.element, used: wait.used, from: wait, since: time() });
    else {
      await frame();
      await frame();
    }
    wait.state = hovered(wait) ? "ran" : "over";
  };
  const started = (timeout: number): Wait | undefined => {
    if (running && running !== "own") return add({ name: running.name, element: running.element, used: running.used, from: running }, `timer ${timeout}`, timeout);
    if (running === "own" || !opening) {
      own.add(timeout);
      return undefined;
    }
    // The story's own timer has just run, and sets the delay the story sets for itself: that is the story's again.
    if (own.has(timeout) && time() - ownRan < 50) return undefined;
    return add(opening, `timer ${timeout}`, timeout);
  };

  window.setTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
    if (typeof handler !== "function" || !following) return setTimer(handler, timeout, ...args);
    const wait = started(timeout ?? 0);
    const id = setTimer(function (this: unknown, ...given: unknown[]) {
      timers.delete(id);
      const outer = running;
      running = wait ?? "own";
      if (wait) void end(wait);
      else ownRan = time();
      try {
        handler.apply(this, given);
      } finally {
        running = outer;
      }
    }, timeout, ...args);
    if (wait) timers.set(id, wait);
    return id;
  }) as unknown as typeof window.setTimeout;
  window.clearTimeout = ((id?: number) => {
    const wait = id === undefined ? undefined : timers.get(id);
    if (wait) {
      timers.delete(id!);
      // One cleared while what started it is still being answered (an effect run twice) was replaced, never cut short.
      if (opening?.used === wait.used) drop(wait);
      else wait.state = "over";
    }
    clearTimer(id);
  }) as typeof window.clearTimeout;

  window.addEventListener("pointerover", (event) => {
    if (!following || !event.isTrusted || !(event.target instanceof Element)) return;
    let element: Element | null = event.target;
    while (element && nameOf(element) === undefined) element = element.parentElement;
    const left = last;
    last = element ?? undefined;
    opening = undefined;
    if (element) void open({ name: nameOf(element)!, element, used: new Set(), since: time(), left });
  }, true);
  // Before the page's own handlers, so a timer they clear because the pointer left was cut short, not replaced.
  window.addEventListener("pointerout", (event) => {
    if (event.isTrusted && !(event.relatedTarget instanceof Node && opening?.element.contains(event.relatedTarget))) opening = undefined;
  }, true);
  for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, interrupt, true);

  return {
    /** Starts afresh, for a story about to be drawn. */
    start() {
      waits.clear();
      answered.clear();
      own.clear();
      last = undefined;
      following = true;
    },
    stop() {
      following = false;
      opening = undefined;
    },
    /** The page was looked at: what ended with the pointer still where it was has been seen. */
    looked() {
      for (const [name, held] of waits) {
        for (const wait of held.values()) {
          if (wait.state !== "ran" || !wait.element.matches(":hover")) continue;
          answered.set(name, (answered.get(name) ?? new Set<string>()).add(wait.key));
          held.delete(wait.key);
        }
      }
    },
    /** The controls whose hover set something to happen that was not seen to, each with what tells its waits apart. */
    cut: () => [...waits].filter(([, held]) => held.size > 0).map(([name, held]) => ({ name, waits: [...held.keys()] })),
    /** Whether something the hover the pointer rests in set is still to happen. */
    waiting: () => opening !== undefined || [...waits.values()].some((held) => [...held.values()].some(({ state, element }) => state === "waiting" && element.matches(":hover"))),
  };
}
