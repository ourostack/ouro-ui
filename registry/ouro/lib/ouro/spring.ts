export { nearest, project, rubberband, spring, springAt, springEasing, STIFFEST_RESPONSE };
export type { SpringHandle, SpringOptions, SpringState };

// A spring and the gesture math that goes with it, for anything a finger moves. No
// animation library: the spring is a formula, solved exactly for each frame, so it does
// not depend on the frame rate. Positions are in px, velocities in px per millisecond
// (what `useDrag` reports), `response` in seconds.
//
// A gesture uses the pieces in this order:
//   1. while the finger moves, `rubberband` for how far the element follows past an end;
//   2. on release, `project` and `nearest` to choose among several places to rest, or the
//      sign of the release velocity to choose between two;
//   3. `spring` from the element's live position to that place, with that velocity.
//      A new drag calls `stop()` and carries on from the value it returns.

/** What `spring` takes. */
interface SpringOptions {
  /**
   * The live value to start from: read it from the element, never from the logical target.
   *
   * @claim "The live value to start from" registry/ouro/lib/ouro/spring.test.ts verify:testExists(registry/ouro/lib/ouro/spring.test.ts::spring > starts at the live value with the velocity it was handed, in px per millisecond)
   * @claim "The live value to start from" registry/ouro/lib/ouro/spring.test.ts verify:testExists(registry/ouro/lib/ouro/spring.test.ts::spring > on animation frames > moves from the live value to the target, ends exactly on it and says when it rests)
   */
  from: number;
  /** The value to settle on. */
  to: number;
  /**
   * Release velocity in px/ms, as `useDrag` reports it, so the motion continues without a seam.
   * @default 0
   */
  velocity?: number | undefined;
  /**
   * 1 is critically damped (no overshoot). Pass 0.8 only after a flick. More than 1 is treated as 1.
   * @default 1
   * @claim "1 is critically damped (no overshoot)" registry/ouro/lib/ouro/spring.test.ts verify:testExists(registry/ouro/lib/ouro/spring.test.ts::spring > settles on its target without passing it when critically damped, the default)
   * @claim "1 is critically damped (no overshoot)" registry/ouro/lib/ouro/spring.test.ts verify:testExists(registry/ouro/lib/ouro/spring.test.ts::spring > keeps a damping or response of zero or less from breaking it: it still comes to rest, on a number)
   * @claim "More than 1 is treated as" registry/ouro/lib/ouro/spring.ts verify:fileLine(registry/ouro/lib/ouro/spring.ts, /if\s\(damping\s>=\s1\)\s\{/)
   */
  damping?: number | undefined;
  /**
   * Seconds to approach the target (Apple's "response"). Not a duration: a spring has none.
   * @default 0.3
   * @claim "Not a duration: a spring has" registry/ouro/lib/ouro/spring.test.ts verify:testExists(registry/ouro/lib/ouro/spring.test.ts::spring > starts at the live value with the velocity it was handed, in px per millisecond)
   * @claim "Not a duration: a spring has" registry/ouro/lib/ouro/spring.test.ts verify:testExists(registry/ouro/lib/ouro/spring.test.ts::spring > reaches its target sooner with a shorter response)
   */
  response?: number | undefined;
  /**
   * Called every frame with the value and its velocity in px/ms, and last with exactly `to` and 0. Write `transform` here.
   *
   * @claim "Called every frame with the value" registry/ouro/lib/ouro/spring.test.ts verify:testExists(registry/ouro/lib/ouro/spring.test.ts::spring > starts at the live value with the velocity it was handed, in px per millisecond)
   * @claim "Called every frame with the value" registry/ouro/lib/ouro/spring.test.ts verify:testExists(registry/ouro/lib/ouro/spring.test.ts::spring > on animation frames > moves from the live value to the target, ends exactly on it and says when it rests)
   */
  onUpdate: (value: number, velocity: number) => void;
  /** Called when the spring comes to rest on its target. Not called after `stop()`. */
  onRest?: (() => void) | undefined;
  /**
   * The element being moved. It carries `data-ouro-settling` while the spring runs, from the
   * call to the rest or the stop, so styles can follow it and tests can wait for rest. With
   * reduced motion the spring never runs, and the attribute is never set.
   * @claim "With reduced motion the spring never" registry/ouro/lib/ouro/spring.test.ts verify:testExists(registry/ouro/lib/ouro/spring.test.ts::spring > on animation frames > jumps to the target and rests, before it returns, with reduced motion)
   */
  element?: Element | null | undefined;
  /**
   * Whether to reduce motion, from `useReducedMotion()`, so the app's `OuroProvider motion`
   * decides. Unset, the device's `prefers-reduced-motion` does.
   * @claim "Whether to reduce motion, from `useReducedMotion()`" registry/ouro/lib/ouro/spring.test.ts verify:testExists(registry/ouro/lib/ouro/spring.test.ts::spring > on animation frames > follows reduced over the device: true jumps to the target, false runs)
   */
  reduced?: boolean | undefined;
}

/** Where a spring is and how fast it is moving, in px and px/ms. */
interface SpringState {
  value: number;
  velocity: number;
}

/** A spring started by `spring`. */
interface SpringHandle {
  /** Stops at once and returns the value last written and its velocity: what is on screen, for a new drag or a new spring to start from. */
  stop(): SpringState;
  /** Moves the target and keeps the current value and velocity. */
  retarget(to: number): void;
  /** Whether it is still moving. Pass `element` and it carries `data-ouro-settling` for as long. */
  readonly running: boolean;
}

// A spring this close to its target, in px, and this slow, in px/ms, is at rest.
/**
 * The response, in seconds, of the stiffest settle Ouro ships: a release that keeps its speed (Sheet's) settles on a critically
 * damped spring this quick, and Ouro Feel's gesture check judges a flick's first frame against it.
 * @internal
 */
const STIFFEST_RESPONSE = 0.25;
const REST_DISTANCE = 0.5;
const REST_VELOCITY = 0.01;
// A spring with no damping never rests, and one with no response time divides by zero.
const MIN_DAMPING = 0.1;
const MIN_RESPONSE = 0.01;

/**
 * Where a spring that left `from` toward `to` at `velocity` (px/ms) is after `elapsed`
 * milliseconds. It is the exact solution, so any moment can be asked for in any order.
 * `damping` is kept between 0.1 and 1, and `response` at 0.01s or more.
 * @claim "`damping` is kept between 0.1 and" registry/ouro/lib/ouro/spring.test.ts verify:testExists(registry/ouro/lib/ouro/spring.test.ts::spring > keeps a damping or response of zero or less from breaking it: it still comes to rest, on a number)
 * @claim "`damping` is kept between 0.1 and" registry/ouro/lib/ouro/spring.ts verify:fileLine(registry/ouro/lib/ouro/spring.ts, /const\sMIN_DAMPING\s=\s0\.1;/)
 * @claim "`damping` is kept between 0.1 and" registry/ouro/lib/ouro/spring.ts verify:fileLine(registry/ouro/lib/ouro/spring.ts, /const\sMIN_RESPONSE\s=\s0\.01;/)
 */
function springAt(
  from: number,
  to: number,
  velocity: number,
  elapsed: number,
  options: Pick<SpringOptions, "damping" | "response"> = {},
): SpringState {
  const damping = Math.max(options.damping ?? 1, MIN_DAMPING);
  const response = Math.max(options.response ?? 0.3, MIN_RESPONSE);
  const seconds = elapsed / 1000;
  const speed = velocity * 1000;
  const omega = (2 * Math.PI) / response;
  const offset = from - to;
  if (damping >= 1) {
    const rate = speed + omega * offset;
    const decay = Math.exp(-omega * seconds);
    return { value: to + (offset + rate * seconds) * decay, velocity: ((rate - omega * (offset + rate * seconds)) * decay) / 1000 };
  }
  const damped = omega * Math.sqrt(1 - damping * damping);
  const sine = (speed + damping * omega * offset) / damped;
  const decay = Math.exp(-damping * omega * seconds);
  const cos = Math.cos(damped * seconds);
  const sin = Math.sin(damped * seconds);
  return {
    value: to + decay * (offset * cos + sine * sin),
    velocity: (decay * ((sine * damped - damping * omega * offset) * cos - (offset * damped + damping * omega * sine) * sin)) / 1000,
  };
}

/**
 * A settle as a CSS `linear()` easing and its duration in ms, for a Web Animation or a transition to run on the compositor: a
 * critically damped spring at `response` (Ouro's stiffest by default) that leaves `distance` px from rest at `speed` px/ms,
 * signed like it, and rests within the duration. Every stop names its time, so the browser draws the spring where it is, and
 * there are as many as keep each straight piece within `tolerance` px of the curve (0.1 by default): a long settle gets more.
 * @example
 * const { easing, duration } = springEasing(1.2, -300);
 * element.animate(frames, { easing, duration });
 * @claim "Every stop names its time, so the browser draws the spring where it is" registry/ouro/lib/ouro/spring.test.ts verify:testExists(registry/ouro/lib/ouro/spring.test.ts::springEasing > is drawn within a tenth of a pixel of Ouro's stiffest spring, from 90 to 800 px out and at a finger's speeds) verify:testExists(registry/ouro/lib/ouro/spring.test.ts::springEasing > names each stop's time, ends at rest, and uses more stops for a longer way) verify:fileLine(registry/ouro/lib/ouro/spring.ts, /response = STIFFEST_RESPONSE, tolerance = 0\.1/)
 * @internal
 */
function springEasing(speed: number, distance: number, { response = STIFFEST_RESPONSE, tolerance = 0.1 }: { response?: number; tolerance?: number } = {}): { easing: string; duration: number } {
  const size = Math.abs(distance);
  // Progress from 0 to 1, `ms` into the settle.
  const at = (ms: number) => 1 - springAt(-distance, 0, speed, ms, { response }).value / -distance;
  // It rests within a thousandth of the way, and within half the tolerance of rest: the last stop is rest itself, so what is
  // left of the way when it ends is a step, which on a long settle a thousandth would make a visible one.
  let duration = 100;
  // Stryker disable next-line EqualityOperator: landing exactly on either bound is no length a settle takes.
  while (Math.abs(at(duration) - 1) > Math.min(0.001, tolerance / 2 / size)) duration *= 1.1;
  // The furthest a straight piece from `from` to `to` (fractions of the duration) strays from the curve, in px.
  const strays = (from: number, to: number) => {
    const [a, b] = [at(from * duration), at(to * duration)];
    let worst = 0;
    // Stryker disable next-line EqualityOperator: step 32 is the piece's own end, which lies on the curve, so it never raises the worst.
    for (let step = 1; step < 32; step++) {
      const x = from + ((to - from) * step) / 32;
      worst = Math.max(worst, Math.abs(a + ((b - a) * step) / 32 - at(x * duration)));
    }
    return worst * size;
  };
  // The search never reaches the end, so the last piece, at most a thousandth of the duration, runs to rest itself, which is
  // within half the tolerance of the curve by the duration above.
  const stops = ["0 0%"];
  for (let from = 0; from < 1; ) {
    // The longest piece that stays within the tolerance, to a thousandth of the duration.
    // Stryker disable next-line ArithmeticOperator: a search past the end ends its piece at rest, where the curve is already within half the tolerance, so the stops are the same.
    let [short, long] = [0, 1 - from];
    while (long - short > 0.001) {
      const mid = (short + long) / 2;
      // A hair under the tolerance, for the five places each stop's value is written to.
      if (strays(from, from + mid) <= tolerance - 0.00001 * size) short = mid;
      else long = mid;
    }
    // Each stop on the times the easing can write (a thousandth of a percent), so its value is the curve's at the time it names.
    from = Math.min(1, Math.floor((from + Math.max(short, 0.001)) * 1e5) / 1e5);
    stops.push(from < 1 ? `${at(from * duration).toFixed(5)} ${(from * 100).toFixed(3)}%` : "1 100%");
  }
  return { easing: `linear(${stops.join()})`, duration };
}

/**
 * Runs a spring on `requestAnimationFrame`, from the live value to the target, starting
 * with the velocity it is handed. With `prefers-reduced-motion: reduce` it jumps to `to`
 * and rests before it returns, so `onRest` can run before the caller has the handle.
 *
 * A critically damped spring handed a velocity toward its target passes the target once,
 * by less than a pixel below the flick speed.
 */
function spring({ from, to, velocity = 0, damping, response, onUpdate, onRest, element, reduced }: SpringOptions): SpringHandle {
  let start = performance.now();
  let frame = 0;
  let running = false;
  // The value last written and its velocity: what is on screen.
  let last: SpringState = { value: from, velocity };
  const mark = (on: boolean) => element?.toggleAttribute("data-ouro-settling", on);
  const rest = () => {
    running = false;
    last = { value: to, velocity: 0 };
    mark(false);
    onUpdate(to, 0);
    onRest?.();
  };
  const tick = (now: number) => {
    // A frame that outlived `stop()` does nothing.
    if (!running) return;
    // A frame's time can be a little before the call that asked for it.
    last = springAt(from, to, velocity, Math.max(now - start, 0), { damping, response });
    if (Math.abs(last.value - to) < REST_DISTANCE && Math.abs(last.velocity) < REST_VELOCITY) return rest();
    onUpdate(last.value, last.velocity);
    frame = requestAnimationFrame(tick);
  };
  const run = () => {
    if (reduced ?? matchMedia("(prefers-reduced-motion: reduce)").matches) return rest();
    running = true;
    mark(true);
    frame = requestAnimationFrame(tick);
  };
  const stop = () => {
    if (running) {
      running = false;
      mark(false);
      cancelAnimationFrame(frame);
    }
    return last;
  };
  run();
  return {
    stop,
    retarget(next) {
      ({ value: from, velocity } = stop());
      to = next;
      start = performance.now();
      run();
    },
    get running() {
      return running;
    },
  };
}

/**
 * Where a flick released at `position` with `velocity` (px/ms) would come to rest, as
 * scrolling does: `position + velocity * d / (1 - d)`. Snap to the place `nearest` it.
 */
function project(position: number, velocity: number, deceleration = 0.998): number {
  return position + (velocity * deceleration) / (1 - deceleration);
}

/**
 * Resistance past a boundary: how far an element follows a finger that has dragged it
 * `over` px beyond an end, less and less the further it goes, never a hard stop.
 * `(over * dimension * c) / (dimension + c * |over|)`, where `dimension` is the size of
 * what is dragged along that axis. The sign of `over` is kept.
 * @claim "Resistance past a boundary: how far" registry/ouro/lib/ouro/spring.test.ts verify:testExists(registry/ouro/lib/ouro/spring.test.ts::spring > resists more the further past a boundary, and never stops dead)
 */
function rubberband(over: number, dimension: number, constant = 0.55): number {
  return (over * dimension * constant) / (dimension + constant * Math.abs(over));
}

/**
 * The snap point nearest `value`; the first of two equally near. `value` itself when there are no points.
 *
 * @claim "The snap point nearest `value`; the" registry/ouro/lib/ouro/spring.test.ts verify:testExists(registry/ouro/lib/ouro/spring.test.ts::spring > finds the snap point nearest a value)
 * @claim "`value` itself when there are no" registry/ouro/lib/ouro/spring.test.ts verify:testExists(registry/ouro/lib/ouro/spring.test.ts::spring > finds the snap point nearest a value)
 */
function nearest(points: readonly number[], value: number): number {
  return points.reduce((best, point) => (Math.abs(point - value) < Math.abs(best - value) ? point : best), points[0] ?? value);
}
