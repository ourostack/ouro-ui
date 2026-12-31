import type { TimerFunction } from "./timers";

/** The longest a hover may take to show what it shows, and still be waited for. */
const HOVER_MS = 1500;

/** One wait a hover started: a timer, a chain of them, or a delayed animation. */
type Wait = {
  /** What tells it from the control's other waits, the same on each hover. */
  key: string;
  name: string;
  /** How long after the hover it ends. */
  after: number;
  element: Element;
  /** `ran`: it ended with the pointer still on the control, and the page has had two frames to draw. `over`: it ended any other way. */
  state: "waiting" | "ran" | "over";
};

/**
 * Follows what each hover of a control sets to happen later, up to 1.5 s: a timer set in the hover's own events or in the
 * two frames after them (an effect sets one there), and an animation with a delay in the control or beside it (a bar CSS
 * shows). `cut` names the controls the pointer left, or an input interrupted, before that happened: what they would have
 * shown was never seen. One whose wait ended with the pointer on it, before a `looked`, is answered for good.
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
  let hover: { name: string; element: Element; within: string[] } | undefined;
  let running: Wait | undefined;
  let following = false;

  const isAnswered = (name: string, key: string) => answered.get(name)?.has(key) ?? false;
  const add = (name: string, element: Element, within: string[], key: string, after: number): Wait | undefined => {
    if (!following || after > HOVER_MS || [name, ...within].some((each) => isAnswered(each, key))) return undefined;
    const wait: Wait = { key, name, after, element, state: "waiting" };
    waits.set(name, (waits.get(name) ?? new Map<string, Wait>()).set(key, wait));
    return wait;
  };
  const end = async (wait: Wait) => {
    await frame();
    await frame();
    wait.state = wait.element.isConnected && wait.element.matches(":hover") ? "ran" : "over";
  };
  const drop = (wait: Wait) => {
    if (waits.get(wait.name)?.get(wait.key) === wait) waits.get(wait.name)!.delete(wait.key);
  };

  window.setTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
    const from = running;
    const wait = typeof handler !== "function" ? undefined
      : from ? add(from.name, from.element, [], `${from.key}+${timeout ?? 0}`, from.after + (timeout ?? 0))
      : hover && add(hover.name, hover.element, hover.within, `timer ${timeout ?? 0}`, timeout ?? 0);
    if (!wait || typeof handler !== "function") return setTimer(handler, timeout, ...args);
    const id = setTimer(function (this: unknown, ...given: unknown[]) {
      timers.delete(id);
      const outer = running;
      running = wait;
      void end(wait);
      try {
        handler.apply(this, given);
      } finally {
        running = outer;
      }
    }, timeout, ...args);
    timers.set(id, wait);
    return id;
  }) as unknown as typeof window.setTimeout;
  window.clearTimeout = ((id?: number) => {
    const wait = id === undefined ? undefined : timers.get(id);
    if (wait) {
      timers.delete(id!);
      // One cleared while its hover is still being answered (an effect run twice) was replaced, never cut short.
      if (hover?.element === wait.element) drop(wait);
      else wait.state = "over";
    }
    clearTimer(id);
  }) as typeof window.clearTimeout;

  window.addEventListener("pointerover", (event) => {
    if (!following || !event.isTrusted || !(event.target instanceof Element)) return;
    const names: { name: string; element: Element }[] = [];
    for (let element: Element | null = event.target; element; element = element.parentElement) {
      const name = nameOf(element);
      if (name !== undefined) names.push({ name, element });
    }
    const [inner, ...outer] = names;
    const now = inner && { ...inner, within: outer.map(({ name }) => name) };
    hover = now;
    if (!now) return;
    void (async () => {
      await frame();
      await frame();
      if (hover !== now) return;
      hover = undefined;
      for (const animation of (now.element.parentElement ?? now.element).getAnimations({ subtree: true })) {
        const timing = animation.effect?.getComputedTiming();
        if (!timing || animation.playState !== "running" || (timing.delay ?? 0) <= 0 || timing.iterations === Infinity) continue;
        const what = "transitionProperty" in animation ? animation.transitionProperty : "animationName" in animation ? animation.animationName : animation.id;
        const wait = add(now.name, now.element, now.within, `animation ${String(what)} ${String(timing.endTime)}`, Number(timing.endTime));
        if (wait) void animation.finished.then(() => end(wait), () => { wait.state = "over"; });
      }
    })();
  }, true);
  // Before the page's own handlers, so a timer they clear because the pointer left was cut short, not replaced.
  window.addEventListener("pointerout", (event) => {
    if (event.isTrusted && !(event.relatedTarget instanceof Node && hover?.element.contains(event.relatedTarget))) hover = undefined;
  }, true);
  for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, () => { hover = undefined; }, true);

  return {
    /** Starts afresh, for a story just drawn. */
    start() {
      waits.clear();
      answered.clear();
      following = true;
    },
    stop() {
      following = false;
      hover = undefined;
    },
    /** The page was looked at: what ended with the pointer still where it was has been seen. */
    looked() {
      for (const [name, own] of waits) {
        for (const wait of own.values()) {
          if (wait.state !== "ran" || !wait.element.matches(":hover")) continue;
          answered.set(name, (answered.get(name) ?? new Set<string>()).add(wait.key));
          own.delete(wait.key);
        }
      }
    },
    /** The controls whose hover set something to happen that was not seen to. */
    cut: () => [...waits].filter(([, own]) => own.size > 0).map(([name]) => name),
    /** Whether something the hover the pointer rests in set is still to happen. */
    waiting: () => hover !== undefined || [...waits.values()].some((own) => [...own.values()].some(({ state, element }) => state === "waiting" && element.matches(":hover"))),
  };
}
