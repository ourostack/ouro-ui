// Ouro Feel's spatial check (MC-13 in ouro-ui-core's standard/hx/motion-craft.md): an overlay's motion matches where it comes from
// and where it goes. It freezes each entrance and exit at its first and last frame (the running animations paused and set to
// their ends, so no frame timing decides it) and reads the overlay's box:
//
// - origin mismatch: a popup anchored to its trigger (Base UI marks it with `data-side` and `data-align`; a sheet's own
//   `data-side` names the screen edge it comes from) that moves or grows as it enters must do
//   so from the trigger's side, its box starting nearer the trigger than it ends. One that grows from its own centre, or
//   travels in from elsewhere, reads as unrelated to what opened it.
// - exit mismatch: an exit that moves must leave the way the entrance came, toward the same side, not off in another direction
//   and not shrinking to its centre after it grew from the trigger.
//
// It takes no engine's help, so it runs the same in Chromium and WebKit; test/feel-origin.test.tsx runs it over every overlay
// every story opens.

/** What the check counts. */
export type OriginMeasure = "originMismatch" | "exitMismatch";

export interface OriginFinding {
  measure: OriginMeasure;
  /** The overlay's component and part markers and the start of its tag. */
  overlay: string;
  measurements: Record<string, number>;
}

/** An overlay's box at one frame. */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

const frameOf = (element: Element): Frame => {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2, width: box.width, height: box.height };
};

const nextFrame = () => new Promise<number>((done) => requestAnimationFrame(done));

/** The finite animations that move `element`'s box: on it or on an element around it. */
function animationsMoving(element: Element): Animation[] {
  return document.getAnimations().filter((animation) => {
    const target = (animation.effect as KeyframeEffect | null)?.target;
    return target instanceof Element && target.contains(element) && Number.isFinite(animation.effect?.getComputedTiming().endTime ?? Infinity) && animation.playState !== "finished";
  });
}

/**
 * Watches for the motion that moves an element's box and freezes it at its first and its last frame: reads the box at each, then
 * lets it finish. Start it before the input that sets the motion off (a click, a key), since it looks every frame. `find` names the
 * element, which may not exist yet (an overlay about to open). Returns null when no motion starts within `limitMs` of the element
 * appearing, as for an overlay that only appears.
 */
export async function motionEnds(find: () => Element | null, limitMs = 3000): Promise<{ first: Frame; last: Frame } | null> {
  const begin = performance.now();
  let seen: number | null = null;
  for (;;) {
    const element = find();
    // Gone before it moved: it left with no exit.
    if (element && !element.isConnected) return null;
    if (element) {
      seen ??= performance.now();
      const animations = animationsMoving(element);
      if (animations.length > 0) {
        for (const animation of animations) animation.pause();
        for (const animation of animations) animation.currentTime = 0;
        const first = frameOf(element);
        for (const animation of animations) {
          const end = Number(animation.effect!.getComputedTiming().endTime);
          // A hair before the end: at its end a transition is done and a fill-less exit animation snaps back.
          animation.currentTime = Math.max(0, end - 0.5);
        }
        const last = frameOf(element);
        for (const animation of animations) animation.finish();
        return { first, last };
      }
      // An element with its starting style but no transition yet starts moving on the next frame.
      if (performance.now() - seen > 300 && !element.matches("[data-starting-style], [data-ending-style]")) return null;
    }
    if (performance.now() - begin > limitMs) return null;
    await nextFrame();
  }
}

/** Whether a box moved or changed size between two frames by more than half a pixel. */
const moved = (a: Frame, b: Frame) => Math.hypot(a.x - b.x, a.y - b.y) > 0.5 || Math.abs(a.width - b.width) > 1 || Math.abs(a.height - b.height) > 1;

const cosine = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  const length = Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y);
  return length === 0 ? 0 : (a.x * b.x + a.y * b.y) / length;
};

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Judges one overlay from its entrance (`enter`, from first to last frame) and its exit (`exit`), each null when it had no motion.
 * `rest` is its box once open; `trigger` the box of what opened it, when it is anchored to it.
 */
export function judgeOrigin(input: { overlay: string; rest: Frame; enter: { first: Frame; last: Frame } | null; exit: { first: Frame; last: Frame } | null; trigger: Frame | null }): OriginFinding[] {
  const { overlay, rest, enter, exit, trigger } = input;
  const findings: OriginFinding[] = [];
  // Where the entrance came from: the step from its last frame's centre to its first frame's. Each motion is read from its own
  // frozen ends, so a box that moved between them (a popup placed again once open) does not count as motion.
  const came = enter && moved(enter.first, enter.last) ? { x: enter.first.x - enter.last.x, y: enter.first.y - enter.last.y } : null;
  if (came && trigger) {
    const toward = { x: trigger.x - rest.x, y: trigger.y - rest.y };
    // A popup laid over its trigger (a Select lined up on its chosen item) has no side to come from.
    const over = Math.abs(toward.x) < rest.width / 4 && Math.abs(toward.y) < rest.height / 4;
    const facing = cosine(came, toward);
    if (!over && facing <= 0.2) findings.push({ measure: "originMismatch", overlay, measurements: { cosineToTrigger: round(facing), startOffsetPx: round(Math.hypot(came.x, came.y)), limit: 0.2 } });
  }
  if (came && exit && moved(exit.last, exit.first)) {
    const went = { x: exit.last.x - exit.first.x, y: exit.last.y - exit.first.y };
    const centred = Math.hypot(came.x, came.y) > 0.5 && Math.hypot(went.x, went.y) <= 0.5;
    const facing = cosine(went, came);
    if (centred || (Math.hypot(went.x, went.y) > 0.5 && facing <= 0.2)) {
      findings.push({ measure: "exitMismatch", overlay, measurements: { cosineToEntrance: round(facing), exitOffsetPx: round(Math.hypot(went.x, went.y)), limit: 0.2 } });
    }
  }
  return findings;
}

/** The overlay's component and part markers and the start of its tag. */
export function describeOverlay(element: Element): string {
  const marked = element.closest("[data-ouro]");
  return `${marked?.getAttribute("data-ouro") ?? "unmarked"} ${element.outerHTML.slice(0, 100)}`;
}

/** Whether a popup is anchored to its trigger: Base UI positions it beside the trigger and marks the side. */
export const anchored = (popup: Element) => popup.closest("[data-side][data-align]") !== null;

export { frameOf };
