// Ouro Feel's gesture check (MC-06 in ouro-ui-core's standard/hx/motion-craft.md): a surface a finger drags moves with the finger,
// 1:1 and with no chase, and its release keeps going from where it is, at the speed it had. It finds every element whose
// `touch-action` takes a drag (`none`, `pan-y` for a sideways drag, `pan-x` for an upright one), and for each axis and
// direction it drags drives real pointer events, the touch kind, one move a frame, as a finger does:
//
// - chase: a slow 24px drag, then the finger holds still. The part that moved with it (its carrier) must stop within two frames:
//   one that keeps moving is easing or chasing the finger (a CSS transition left on while it drags).
// - not 1:1: in no direction it drags does the carrier move at least 0.9 of the finger's travel. A rubber band past an edge is
//   fine; a surface that only ever moves part of the way is not. A control that moves in whole steps longer than one of the
//   drag's 4px moves (a slider's notches, a text box a line at a time) follows the finger when it is within one step of it. The
//   mapping is read once the surface moves, so one that starts a few px behind and then follows every move exactly (a swipe that
//   takes its origin from the first move) follows the finger, so long as the gap stays within a touch's 12px slop.
// - catch jump: let go, and grab it again two frames into its settle. It must hold where it shows, not jump to where it was
//   going or where it started.
// - drops velocity: a quick 24px flick, let go mid-move. Its first frame must go on the finger's way at least half as far as
//   the stiffest settle Ouro ships (`springAt`, critically damped at `STIFFEST_RESPONSE`, Sheet's carried settle) would, had it kept the finger's speed: a
//   settle that starts from rest, or a frame late, throws that speed away. The page's frame clock is held for that frame, so it is one 60 Hz
//   frame of the page's own time however slow the machine is, and is read once, with no second try.
//
// Catching and the flick are judged only in a direction the surface follows 1:1 (not against a rubber band), and not where motion
// is reduced, where a settle is immediate (MC-03). Boxes are read at their centres, so a press that scales a control is no move; one
// surface of each kind is dragged (one row's grip stands for every row's), and a grip that moves what an earlier surface moved (a
// sheet's handle) is left to it.
//
// The events are dispatched in the page, so it runs the same in Chromium and WebKit; test/feel-gesture.test.tsx runs it over
// every story, closed and with each overlay open.

import { springAt, STIFFEST_RESPONSE } from "../../registry/ouro/lib/ouro/spring.ts";

/** What the check counts. */
export type GestureMeasure = "chase" | "notOneToOne" | "catchJump" | "dropsVelocity";

/** One fault, on one surface, in one direction. */
export interface GestureFinding {
  measure: GestureMeasure;
  /** The surface's component and part markers and the start of its tag. */
  surface: string;
  /** The drag: `+x`, `-x`, `+y` or `-y`. */
  direction: string;
  measurements: Record<string, number>;
}

/** What the check read of one surface. */
export interface GestureReport {
  surface: string;
  /** Whether a drag moved anything under the finger, so the surface was judged at all. */
  measured: boolean;
  findings: GestureFinding[];
}

/** A surface's drag axes, from its `touch-action`: the axis the browser does not keep for scrolling. */
function axesOf(touchAction: string): ("x" | "y")[] {
  const values = touchAction.split(/\s+/);
  if (values.includes("none")) return ["x", "y"];
  const panX = values.includes("pan-x");
  const panY = values.includes("pan-y");
  if (panY && !panX) return ["x"];
  if (panX && !panY) return ["y"];
  return [];
}

function describe(element: Element): string {
  const marked = element.closest("[data-ouro]");
  const name = marked ? `${marked.getAttribute("data-ouro")}${element.getAttribute("data-ouro-part") ? `/${element.getAttribute("data-ouro-part")}` : ""}` : "unmarked";
  return `${name} ${element.outerHTML.slice(0, 100)}`;
}

/** The nearest element at or around `element` whose `touch-action` takes a drag. */
function surfaceAround(element: Element | null): HTMLElement | null {
  for (let node = element; node && node !== document.body; node = node.parentElement) {
    if (node instanceof HTMLElement && axesOf(getComputedStyle(node).touchAction).length > 0) return node;
  }
  return null;
}

/** Whether an element draws nothing of its own: no background, no border, no text directly in it. */
function clear(element: HTMLElement): boolean {
  const style = getComputedStyle(element);
  const transparent = (color: string) => color === "transparent" || /rgba\([^)]*,\s*0\)$/.test(color);
  const bordered = ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0);
  const text = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "");
  return transparent(style.backgroundColor) && style.backgroundImage === "none" && !bordered && !text;
}

const centre = (element: Element) => {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};

/**
 * The drag surfaces in `scope` a finger can reach: drawn, at least 8px square, enabled, inside an Ouro component, and the first
 * surface under their own centre (so a sheet's full-screen viewport, whose centre is its popup, is left to the popup).
 */
export function gestureSurfaces(scope: ParentNode = document.body): { surface: HTMLElement; axes: ("x" | "y")[] }[] {
  const found: { surface: HTMLElement; axes: ("x" | "y")[] }[] = [];
  for (const element of scope.querySelectorAll<HTMLElement>("[data-ouro] *, [data-ouro]")) {
    // A swipe that names its direction (Base UI's drawers and toasts) drags along that axis only, and so does what is in it.
    const declared = element.closest("[data-swipe-direction]")?.getAttribute("data-swipe-direction") ?? null;
    const named: ("x" | "y")[] | null = declared === "up" || declared === "down" ? ["y"] : declared === "left" || declared === "right" ? ["x"] : null;
    const axes = named ?? axesOf(getComputedStyle(element).touchAction);
    if (axes.length === 0) continue;
    const box = element.getBoundingClientRect();
    if (box.width < 8 || box.height < 8 || !element.checkVisibility({ visibilityProperty: true })) continue;
    if (element.closest(':disabled, [aria-disabled="true"], [data-disabled]')) continue;
    const { x, y } = centre(element);
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
    const hit = document.elementFromPoint(x, y);
    if (surfaceAround(hit) !== element) continue;
    // A finger meets what is drawn: a clear layer (a sheet's full-screen viewport beside the sheet) holds nothing to drag.
    if (hit === element && clear(element)) continue;
    found.push({ surface: element, axes });
  }
  return found;
}

/** Which run of the check is live: `stopGestures` moves it on, and a frame of an older run throws. */
let run = 0;

/**
 * Stops a measure still running, at its next frame: a test that timed out must not go on pressing the next test's page. Call it
 * after each test.
 */
export function stopGestures(): void {
  run++;
  held?.release();
}

/** The page's clock while a flick's first frame is read: `requestAnimationFrame` and `performance.now`, which the check moves. */
let held: ReturnType<typeof holdClock> | null = null;

/**
 * Moves the page's held clock `ms` on and runs no frame, as a page sees its main thread busy that long: for the check's own
 * tests, which stand in for a busy runner. Only while the check holds the clock.
 * @internal
 */
export function pauseClock(ms: number): void {
  held!.pause(ms);
}

/**
 * Holds the page's frame clock, so the first frame after a lift is one 60 Hz frame of the page's own time however long the
 * machine takes: a busy runner's slow frame is no fault of the page, and the page's settle is read where it is one frame in.
 * Frames the page asks for wait until `advance`, which runs them at the clock's new time, each followed by the work it
 * queued, as a browser does; `release` hands the ones left to the browser and puts the clock back.
 */
function holdClock(): { advance(ms: number): Promise<void>; pause(ms: number): void; waiting(): boolean; release(): void } {
  held?.release();
  const real = { request: window.requestAnimationFrame, cancel: window.cancelAnimationFrame };
  let now = performance.now();
  let next = 0;
  const waiting = new Map<number, FrameRequestCallback>();
  window.requestAnimationFrame = (callback) => {
    waiting.set(++next, callback);
    return -next;
  };
  window.cancelAnimationFrame = (handle) => (handle < 0 ? void waiting.delete(-handle) : real.cancel.call(window, handle));
  Object.defineProperty(performance, "now", { configurable: true, value: () => now });
  const clock = {
    async advance(ms: number) {
      now += ms;
      const due = [...waiting.values()];
      waiting.clear();
      // As a browser runs a frame: each callback, then what it queued (a promise, a mutation observer), before the next.
      for (const callback of due) {
        callback(now);
        await Promise.resolve();
      }
    },
    pause(ms: number) {
      now += ms;
    },
    waiting: () => waiting.size > 0,
    release() {
      if (held !== clock) return;
      held = null;
      Object.assign(window, { requestAnimationFrame: real.request, cancelAnimationFrame: real.cancel });
      delete (performance as { now?: unknown }).now;
      for (const callback of waiting.values()) real.request.call(window, callback);
    },
  };
  held = clock;
  return clock;
}

async function yieldTask(): Promise<void> {
  await Promise.resolve();
  await new Promise<void>((done) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      channel.port2.close();
      done();
    };
    channel.port2.postMessage(null);
  });
}

/**
 * Holds the page's frame clock and steps it a 60 Hz frame at a time, with the page's running animations (CSS transitions and the
 * Web Animations API) stepped the same frame: each is held at a playback rate of 0 and moved on by hand, so a busy runner's slow
 * frames neither speed nor slow a stroke (#5664). An animation the page pauses (a settle caught under the finger) stays where it
 * is; one it starts joins at its next step. `release` puts back each rate and hands the frames left to the browser.
 */
function driveClock(): { clock: ReturnType<typeof holdClock>; step(): Promise<void>; drain(maxSteps?: number): Promise<void>; release(): void } {
  const clock = holdClock();
  const rates = new Map<Animation, number>();
  const finish = () => {
    for (const animation of document.getAnimations()) {
      const rate = rates.get(animation) ?? animation.playbackRate;
      if (rates.has(animation)) {
        if (animation.playState !== "finished" && animation.playState !== "idle") animation.playbackRate = rate;
        rates.delete(animation);
      }
      if (animation.playState === "running" && rate > 0 && animation.effect?.getComputedTiming().iterations !== Infinity) animation.finish();
    }
  };
  return {
    clock,
    async step() {
      // Between frames a browser runs the page's queued tasks (React renders a move's update in one it posts): after what is
      // queued now, as a message is.
      await yieldTask();
      for (const animation of document.getAnimations()) {
        if (animation.playState !== "running" || animation.effect?.getComputedTiming().iterations === Infinity) continue;
        if (!rates.has(animation)) {
          rates.set(animation, animation.playbackRate);
          animation.playbackRate = 0;
        }
        animation.currentTime = Number(animation.currentTime ?? 0) + FRAME_MS * rates.get(animation)!;
      }
      await clock.advance(FRAME_MS);
    },
    async drain(maxSteps = 600) {
      await yieldTask();
      finish();
      for (let step = 0; step < maxSteps && clock.waiting(); step++) {
        await clock.advance(FRAME_MS);
        finish();
      }
    },
    release() {
      for (const [animation, rate] of rates) if (animation.playState !== "finished" && animation.playState !== "idle") animation.playbackRate = rate;
      rates.clear();
      clock.release();
    },
  };
}

const frame = (id = run) => new Promise<number>((done, fail) => requestAnimationFrame((time) => (id === run ? done(time) : fail(new Error("the gesture check was stopped")))));

const POINTER_ID = 4127;

/** The element that captured the check's pointer, as `setPointerCapture` asked, while a drag runs. */
let captured: Element | null = null;

/**
 * Lets a component capture the check's own pointer as it would a real one: the browser has no such pointer, so its own
 * `setPointerCapture` would throw. Every other pointer goes to the browser. Returns the undo.
 */
function emulateCapture(): () => void {
  const real = {
    set: Element.prototype.setPointerCapture,
    release: Element.prototype.releasePointerCapture,
    has: Element.prototype.hasPointerCapture,
  };
  Element.prototype.setPointerCapture = function (this: Element, id: number) {
    if (id !== POINTER_ID) return real.set.call(this, id);
    captured = this as Element | null;
  };
  Element.prototype.releasePointerCapture = function (id: number) {
    if (id !== POINTER_ID) return real.release.call(this, id);
    if (captured === this) captured = null;
  };
  Element.prototype.hasPointerCapture = function (id: number) {
    return id === POINTER_ID ? captured === this : real.has.call(this, id);
  };
  return () => {
    Object.assign(Element.prototype, { setPointerCapture: real.set, releasePointerCapture: real.release, hasPointerCapture: real.has });
    captured = null;
  };
}

/** How a drag presses: a finger (touch pointers, and touch events where the browser can make them) or a mouse. */
type Input = "touch" | "mouse";

/** Whether this browser can make a `Touch`, so a finger's touch events go with its pointer events as a real finger's do. */
const touchEvents = (() => {
  try {
    new Touch({ identifier: 0, target: document.documentElement });
    return true;
  } catch {
    return false;
  }
})();

/**
 * A press: down on the element under a point, then every move and the lift on that element, as a touch is captured, or on the
 * element that captured it. A finger sends touch pointer events and, where the browser can make them, touch events (Base UI's
 * swipes listen for those); a mouse sends mouse pointer events and mouse events.
 */
function finger(x: number, y: number, input: Input = "touch") {
  const target = document.elementFromPoint(x, y) ?? document.body;
  // Returns the pointer event's own time, which is what a component samples.
  const fire = (type: "down" | "move" | "up", at: { x: number; y: number }, buttons: number): number => {
    const to = type === "down" ? target : (captured ?? target);
    const point = { bubbles: true, cancelable: true, composed: true, clientX: at.x, clientY: at.y };
    const event = new PointerEvent(`pointer${type}`, { ...point, pointerId: POINTER_ID, pointerType: input, isPrimary: true, button: type === "move" ? -1 : 0, buttons, width: input === "touch" ? 12 : 1, height: input === "touch" ? 12 : 1, pressure: buttons ? 0.5 : 0 });
    // Stamped on the page's clock, held or not, so a component's speed and the frames it is drawn in keep one time.
    const stamp = <T extends Event>(each: T): T => Object.defineProperty(each, "timeStamp", { value: performance.now() });
    stamp(event);
    to.dispatchEvent(event);
    if (input === "mouse") {
      to.dispatchEvent(stamp(new MouseEvent(`mouse${type}`, { ...point, button: 0, buttons })));
    } else if (touchEvents) {
      const touch = new Touch({ identifier: POINTER_ID, target, clientX: at.x, clientY: at.y });
      const held = type === "up" ? [] : [touch];
      target.dispatchEvent(stamp(new TouchEvent(type === "down" ? "touchstart" : type === "move" ? "touchmove" : "touchend", { ...point, touches: held, targetTouches: held, changedTouches: [touch] })));
    }
    return event.timeStamp;
  };
  let at = { x, y };
  const pressedAt = fire("down", at, 1);
  return {
    target,
    pressedAt,
    move(to: { x: number; y: number }): number {
      at = to;
      return fire("move", at, 1);
    },
    up(): number {
      const liftedAt = fire("up", at, 0);
      captured = null;
      return liftedAt;
    },
  };
}

const along = (axis: "x" | "y", box: DOMRect) => (axis === "x" ? box.left + box.width / 2 : box.top + box.height / 2);

/**
 * How far a box travelled along the axis, toward `sign`, from `from` to `to`: the furthest of its two edges and its centre, so a
 * box that grows from its far side (a resize edge, a range's fill) counts its edge that follows the finger.
 */
function travel(axis: "x" | "y", sign: 1 | -1, from: DOMRect, to: DOMRect): number {
  const points = (box: DOMRect) => (axis === "x" ? [box.left, box.left + box.width / 2, box.right] : [box.top, box.top + box.height / 2, box.bottom]);
  const [a, b] = [points(from), points(to)];
  return Math.max(...a.map((value, index) => (b[index]! - value) * sign));
}

/**
 * Whether motion is reduced where `element` is: an OuroProvider's `motion` around it, or else the system setting. A settle there is
 * immediate (MC-03), so there is no flight to catch and no speed to keep; the finger is still followed 1:1, with no chase.
 */
function reducedAt(element: Element): boolean {
  const marked = element.closest("[data-motion]");
  if (marked) return marked.getAttribute("data-motion") === "reduced";
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Whether anything still runs: a finite animation or transition, or a spring Ouro marks while it runs. */
const running = () =>
  document.getAnimations().some((animation) => animation.effect?.getComputedTiming().iterations !== Infinity && (animation.playState === "running" || animation.pending)) ||
  document.querySelector("[data-ouro-settling]") !== null;

/** Whether a read is of a box the page draws: one it does not (left the page, or `display: none`) reads as all zeros. */
const drawn = (box: DOMRect) => box.width !== 0 || box.height !== 0 || box.x !== 0 || box.y !== 0;

/** Whether two boxes overlap. */
const overlaps = (a: DOMRect, b: DOMRect) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;

/**
 * The view the box at `index` of `chain` shows in, in the read `boxes`: its nearest scroller's box, or the window's.
 */
function viewOf(chain: Element[], index: number, boxes: DOMRect[]): DOMRect {
  for (let outer = index + 1; outer < chain.length; outer++) {
    const style = getComputedStyle(chain[outer]!);
    if (/auto|scroll|hidden|clip/.test(`${style.overflowX} ${style.overflowY}`)) return boxes[outer]!;
  }
  return new DOMRect(0, 0, innerWidth, innerHeight);
}

/** Whether two reads of the same boxes are where each other are. */
const same = (a: DOMRect[], b: DOMRect[]) => a.every((box, index) => box.x === b[index]!.x && box.y === b[index]!.y && box.width === b[index]!.width && box.height === b[index]!.height);

/** Waits until `element` has held still for three frames and nothing runs, or two seconds. */
async function rest(element: Element): Promise<void> {
  for (const animation of document.getAnimations())
    if (animation.playState === "running" && animation.playbackRate > 0 && animation.effect?.getComputedTiming().iterations !== Infinity) animation.finish();
  const begin = performance.now();
  let quiet = 0;
  let last = "";
  while (quiet < 3 && performance.now() - begin < 2000) {
    await frame();
    const box = element.getBoundingClientRect();
    const now = `${box.left},${box.top},${box.width},${box.height}`;
    quiet = now === last && !running() ? quiet + 1 : 0;
    last = now;
  }
}

/** The step a drag takes each frame and how many: a slow drag and a flick both travel 24px. */
const SLOW = { step: 4, frames: 6 };
const FLICK = { step: 8, frames: 3 };
const TRAVEL = 24;
/** The most a surface may trail the finger once it moves: a touch's slop, the distance a pan waits before it begins. */
const SLOP = 12;
/** The first frame after a flick's lift, on the page's held clock: one frame at 60 Hz. */
const FRAME_MS = 1000 / 60;
/**
 * How far back a settle that kept the finger's speed `v` (px/ms) can have turned in a first frame `dt` ms long: the stiffest
 * settle Ouro ships, let go `distance` px from rest, read from the one constant Sheet's carried settle uses too, so the limit
 * moves with it. Below zero, it must have gone on the finger's way by at least that much.
 */
export function turnBack(v: number, dt: number, distance = TRAVEL): number {
  return distance - springAt(distance, 0, v, dt, { response: STIFFEST_RESPONSE }).value;
}

/** Drags one surface one way and reads the four measures. Returns null when nothing moved under the finger. */
async function strokeOnce(surface: HTMLElement, axis: "x" | "y", sign: 1 | -1, input: Input): Promise<{ ratio: number; carrier: Element; home: number; findings: GestureFinding[]; settled: boolean } | null> {
  const direction = `${sign > 0 ? "+" : "-"}${axis}`;
  const name = describe(surface);
  const findings: GestureFinding[] = [];
  const offset = (step: number) => (axis === "x" ? { x: step * sign, y: 0 } : { x: 0, y: step * sign });

  // The slow drag, then the finger holds still.
  const start = centre(surface);
  // The stroke's frames on the page's own clock, stepped a 60 Hz frame at a time, from the press to the end of the catch.
  const drive = driveClock();
  const press = finger(start.x, start.y, input);
  const chain: Element[] = [];
  for (let node: Element | null = press.target; node && node !== document.documentElement; node = node.parentElement) chain.push(node);
  let carrier: Element | null = null;
  let untouched = false;
  try {
    // Read a frame after the press: a slider's thumb comes to the finger as it lands, which is a tap's result, not the drag.
    await drive.step();
    const before = chain.map((element) => element.getBoundingClientRect());
    const moving: DOMRect[][] = [];
    for (let step = 1; step <= SLOW.frames; step++) {
      const { x, y } = offset(step * SLOW.step);
      press.move({ x: start.x + x, y: start.y + y });
      await drive.step();
      moving.push(chain.map((element) => element.getBoundingClientRect()));
    }
    const held: DOMRect[][] = [];
    for (let index = 0; index < 10; index++) {
      await drive.step();
      held.push(chain.map((element) => element.getBoundingClientRect()));
      // Nothing under the finger has moved two frames after its last move: there is nothing here to follow it.
      if (index === 1 && chain.every((element, at) => Math.max(travel(axis, 1, before[at]!, held[1]![at]!), travel(axis, -1, before[at]!, held[1]![at]!)) < 2)) {
        untouched = true;
        break;
      }
      // Still for three frames from the second on, with nothing running: whatever follows the finger has stopped, so it did not chase.
      if (index >= 3 && same(held[index]!, held[index - 1]!) && same(held[index - 1]!, held[index - 2]!) && !running()) break;
    }
    // A box the page stopped drawing (left the page, or `display: none`) reads as all zeros at its corner: it moved nowhere.
    // Scrolled out of its scroller's view first, a windowed list may drop it; gone while still in view, it vanished from under
    // the finger, which is a jump.
    const reads = [before, ...moving, ...held];
    const undrawn = chain.map((_, index) => reads.findIndex((boxes) => !drawn(boxes[index]!)));
    if (undrawn.some((gone, index) => gone > 0 && overlaps(reads[gone - 1]![index]!, viewOf(chain, index, reads[gone - 1]!))))
      findings.push({ measure: "chase", surface: name, direction, measurements: { vanishedInView: 1, limit: 0 } });
    // The carrier is whatever around the finger moved furthest along the axis, of the boxes drawn throughout; the outermost of equals.
    let furthest = 0;
    let at = -1;
    for (const [index] of chain.entries()) {
      if (undrawn[index] !== -1) continue;
      const moved = Math.max(travel(axis, 1, before[index]!, held.at(-1)![index]!), travel(axis, -1, before[index]!, held.at(-1)![index]!));
      if (moved >= furthest && moved >= 2) {
        furthest = moved;
        at = index;
      }
    }
    if (at < 0) return null;
    carrier = chain[at]!;
    const travelled = travel(axis, sign, before[at]!, held.at(-1)![at]!);
    // A control that moves in whole steps (a slider's notches, a text box a line at a time) stands still between its jumps,
    // each longer than a move: it follows the finger when it is within one step of it.
    const path = [0, ...moving.map((boxes) => travel(axis, sign, before[at]!, boxes[at]!)), travelled];
    const jumps = path.slice(1).map((value, index) => Math.abs(value - path[index]!)).filter((jump) => jump > 0.5);
    const stepped = jumps.length > 0 && Math.min(...jumps) > SLOW.step;
    // 1:1 is the mapping once the surface moves: one that starts a few px behind, where the drag began (a swipe that takes its
    // origin from the first move, as UIKit's pans do), then follows every move exactly, follows the finger, so long as the
    // gap stays within a touch's slop.
    const begun = path.findIndex((value) => value > 0.5);
    const fingerAt = (index: number) => Math.min(index, SLOW.frames) * SLOW.step;
    const after = begun > 0 && TRAVEL - fingerAt(begun) >= 8 ? (travelled - path[begun]!) / (TRAVEL - fingerAt(begun)) : travelled / TRAVEL;
    const gain = TRAVEL - travelled <= SLOP ? after : travelled / TRAVEL;
    const ratio = stepped && TRAVEL - travelled < Math.min(...jumps) + 0.5 ? 1 : gain;
    // Two frames for the last move to land; after that the carrier stands still.
    const settled = along(axis, held[1]![at]!);
    const chased = Math.max(...held.slice(2).map((boxes) => Math.abs(along(axis, boxes[at]!) - settled)));
    if (chased > 1) findings.push({ measure: "chase", surface: name, direction, measurements: { movedAfterFingerStoppedPx: Math.round(chased * 10) / 10, limitPx: 1 } });
    // Let go; grab it again two frames into its settle, where it follows the finger (not against a rubber band). Two frames of the
    // page's own time, on the held clock: on the runner's, where in its frame the lift fell decided whether a settle a frame
    // callback runs had moved a pixel yet, and so whether the catch was tried at all (#5618).
    const carried = carrier;
    const letGo = carried.getBoundingClientRect();
    press.up();
    // What the page does as the drag ends (a mutation observer, a promise) runs before its first frame.
    await Promise.resolve();
    await drive.step();
    await drive.step();
    const now = carried.getBoundingClientRect();
    if (ratio >= 0.9 && !reducedAt(surface) && Math.abs(along(axis, now) - along(axis, letGo)) > 1) {
      const grab = { x: start.x + (now.left + now.width / 2 - (before[at]!.left + before[at]!.width / 2)), y: start.y + (now.top + now.height / 2 - (before[at]!.top + before[at]!.height / 2)) };
      if (carried.contains(document.elementFromPoint(grab.x, grab.y))) {
        // Where it shows the moment the finger lands: from then on it holds there.
        const caught = along(axis, carried.getBoundingClientRect());
        const catcher = finger(grab.x, grab.y, input);
        let jump = Math.abs(along(axis, carried.getBoundingClientRect()) - caught);
        for (let index = 0; index < 8; index++) {
          await drive.step();
          // The frame already on its way when the finger landed may still show the settle's next step.
          if (index >= 1) jump = Math.max(jump, Math.abs(along(axis, carried.getBoundingClientRect()) - caught));
        }
        catcher.up();
        // A finger lifts and lands in separate tasks: drain its settle on the same held clock before releasing so no spring
        // escapes into real frames or runs past rest() into the flick (#6620).
        await drive.drain();
        drive.release();
        if (jump > 2) findings.push({ measure: "catchJump", surface: name, direction, measurements: { movedWhileHeldPx: Math.round(jump * 10) / 10, limitPx: 2 } });
        // Caught cleanly, it settles on from where it is.
        else return { ratio, carrier: carried, home: along(axis, before[at]!), findings, settled: false };
      }
    }
    await drive.drain();
    drive.release();
    await rest(carried);
    return { ratio, carrier: carried, home: along(axis, before[at]!), findings, settled: true };
  } finally {
    try {
      // A drag that threw stops here, with the finger lifted.
      if (carrier === null) {
        press.up();
        if (!untouched) await drive.drain();
      }
    } finally {
      drive.release();
    }
    if (carrier === null) {
      // Nothing moved under the finger: one frame shows whether the lift started anything to wait for.
      if (untouched) await frame();
      if (!untouched || running()) await rest(surface);
    }
  }
}

/**
 * A quick flick one way from rest, let go mid-move: its first frame must go on the finger's way at least half as far as the
 * stiffest settle Ouro ships that kept the finger's speed would, or turn back no further than that one would.
 */
async function flickOnce(surface: HTMLElement, axis: "x" | "y", sign: 1 | -1, input: Input, atRest: { carrier: Element; home: number }): Promise<GestureFinding | null> {
  if (!surface.isConnected) return null;
  const start = centre(surface);
  // The flick on the page's own clock, as the stroke: its speed is its moves a 60 Hz frame apart, however slow the runner (#5618).
  const drive = driveClock();
  let result: { carrier: Element; released: number; distance: number; path: { t: number; at: number }[]; back: number; liftAt: number } | null = null;
  try {
    const press = finger(start.x, start.y, input);
    // When the finger was where, as a component samples it, by each event's own time: the press, then each move.
    const path = [{ t: press.pressedAt, at: 0 }];
    const chain: Element[] = [];
    for (let node: Element | null = press.target; node && node !== document.documentElement; node = node.parentElement) chain.push(node);
    await drive.step();
    const before = chain.map((element) => along(axis, element.getBoundingClientRect()));
    // A finger lifts as it moves, not a frame after its last move: one that stood still first would slow the release itself.
    for (let step = 1; step <= FLICK.frames; step++) {
      if (step > 1) await drive.step();
      const t = press.move({ x: start.x + (axis === "x" ? step * FLICK.step * sign : 0), y: start.y + (axis === "y" ? step * FLICK.step * sign : 0) });
      path.push({ t, at: step * FLICK.step });
    }
    const moved = chain.map((element, index) => (along(axis, element.getBoundingClientRect()) - before[index]!) * sign);
    const furthest = Math.max(...moved);
    const carrier = furthest >= FLICK.step ? chain[moved.lastIndexOf(furthest)]! : null;
    const released = carrier ? along(axis, carrier.getBoundingClientRect()) : 0;
    // How far from rest it lets go: where the slow drag found it at rest. A flick that caught the slow drag's settle lets go
    // further out than its own travel, and a settle from further out turns back sooner.
    const fromRest = carrier === atRest.carrier ? (released - atRest.home) * sign : TRAVEL;
    const distance = fromRest > 0 ? fromRest : TRAVEL;
    if (carrier === null) {
      press.up();
      await drive.drain();
    } else {
      const earlier = new Set(document.getAnimations());
      const clock = drive.clock;
      const liftAt = press.up();
      // What the page does as the drag ends (a mutation observer, a promise) runs before its first frame.
      await Promise.resolve();
      // A settle the release started in CSS or the Web Animations API runs one frame; one a frame callback starts, from there.
      const atLift = document.getAnimations().filter((animation) => !earlier.has(animation));
      await clock.advance(FRAME_MS);
      const fresh = document.getAnimations().filter((animation) => !earlier.has(animation));
      for (const animation of fresh) {
        animation.pause();
        animation.currentTime = atLift.includes(animation) ? FRAME_MS : 0;
      }
      const back = (released - along(axis, carrier.getBoundingClientRect())) * sign;
      // Then on to rest on the same clock, so the next drag need not wait out the settle frame by frame.
      for (const animation of fresh) animation.finish();
      await drive.drain();
      result = { carrier, released, distance, path, back, liftAt };
    }
  } finally {
    drive.release();
  }
  if (result === null) {
    await rest(surface);
    return null;
  }
  const { carrier, released, distance, path, back, liftAt } = result;
  await rest(carrier);
  // A control that stays where the finger left it (a splitter handle, a slider's thumb) has no settle to carry speed into.
  const landed = carrier.isConnected ? carrier.getBoundingClientRect() : null;
  if (landed && drawn(landed) && Math.abs(along(axis, landed) - released) <= 1 && Math.abs(back) <= 1) return null;
  // Half as far on as the stiffest settle Ouro ships, had it kept the speed, so a softer spring or a stepwise one passes and a settle that
  // stood still for its first frame does not; where that settle would turn back, no further back than it.
  // The speed a component reads at the lift (useDrag's), by the events' own times: from where the finger was over the last 100ms
  // up to the lift itself, so a slow runner's frames between the moves, and its time between the last move and the lift, slow the
  // finger it saw and the settle it owes. A finger that rested 100ms reads 0.
  const last = path.at(-1)!;
  const first = path.find((point) => liftAt - point.t <= 100);
  const speed = first && liftAt > first.t ? (last.at - first.at) / (liftAt - first.t) : 0;
  const kept = turnBack(speed, FRAME_MS, distance);
  const limit = (kept < 0 ? kept / 2 : kept) + 0.5;
  if (back <= limit) return null;
  return { measure: "dropsVelocity", surface: describe(surface), direction: `${sign > 0 ? "+" : "-"}${axis}`, measurements: { turnedBackPx: Math.round(back * 10) / 10, limitPx: Math.round(limit * 10) / 10 } };
}

/** Drags one surface every way its axes allow, and reads the measures. */
async function measureGesture(surface: HTMLElement, axes: ("x" | "y")[], carriers: Set<Element>): Promise<GestureReport> {
  const name = describe(surface);
  const findings: GestureFinding[] = [];
  let measured = false;
  // A finger first; a surface no finger moves (a swipe that listens for touch events, where the browser makes none) by mouse.
  let inputs: Input[] = ["touch", "mouse"];
  for (const axis of axes) {
    let best = -Infinity;
    for (const sign of [1, -1] as const) {
      if (!surface.isConnected) break;
      let stroke: Awaited<ReturnType<typeof strokeOnce>> = null;
      let input: Input = inputs[0]!;
      for (const each of inputs) {
        input = each;
        stroke = await strokeOnce(surface, axis, sign, input);
        if (stroke !== null || !surface.isConnected) break;
      }
      if (stroke === null) continue;
      inputs = [input];
      // A grip that moves what another surface moved (a sheet's handle moves the sheet) was measured with it.
      if (!measured && carriers.has(stroke.carrier)) {
        if (!stroke.settled) await rest(stroke.carrier);
        return { surface: name, measured: false, findings: [] };
      }
      carriers.add(stroke.carrier);
      measured = true;
      best = Math.max(best, stroke.ratio);
      findings.push(...stroke.findings);
      if (stroke.ratio < 0.9 || reducedAt(surface)) {
        if (!stroke.settled) await rest(stroke.carrier);
        continue;
      }
      // The flick lets go from its own travel out of rest, however slow the runner's finger: from further out, a spring that kept
      // a slow finger's speed turns back at once, and a settle that stood still for a frame could not be told from it.
      if (!stroke.settled) await rest(stroke.carrier);
      const flick = await flickOnce(surface, axis, sign, inputs[0]!, { carrier: stroke.carrier, home: stroke.home });
      if (flick) findings.push(flick);
    }
    if (best > -Infinity && best < 0.9) findings.push({ measure: "notOneToOne", surface: name, direction: axis, measurements: { bestRatio: Math.round(best * 100) / 100, limit: 0.9 } });
  }
  return { surface: name, measured, findings };
}

/**
 * Drags every surface in `scope` and reads the measures, each surface as the page shows it once the last has settled. Pass the
 * same `seen` for each scope of one page (its overlays, one after another) to drag one surface of each kind across them all.
 */
export async function measureGestures(scope: ParentNode = document.body, seen: Set<string> = new Set()): Promise<GestureReport[]> {
  const undo = emulateCapture();
  try {
    return await measureAll(scope, seen);
  } finally {
    undo();
  }
}

/** A surface's kind: one row's grip stands for every row's, and one sheet for its sheets on other sides. */
const kind = (element: HTMLElement) =>
  [element.closest("[data-ouro]")?.getAttribute("data-ouro"), element.getAttribute("data-ouro-part"), element.getAttribute("data-slot"), element.tagName].join("|");

async function measureAll(scope: ParentNode, seen: Set<string>): Promise<GestureReport[]> {
  const reports: GestureReport[] = [];
  const carriers = new Set<Element>();
  for (let index = 0; ; index++) {
    // Found afresh each time: a drag may have moved, closed or replaced what it dragged.
    const next = gestureSurfaces(scope).find(({ surface }) => !seen.has(kind(surface)));
    if (!next || index > 40) break;
    seen.add(kind(next.surface));
    reports.push(await measureGesture(next.surface, next.axes, carriers));
  }
  return reports;
}
