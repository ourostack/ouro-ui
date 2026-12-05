// Ouro Feel's gesture check (MC-06 in ouro-ui-core's standard/hx/motion-craft.md): a surface a finger drags moves with the finger,
// 1:1 and with no chase, and its release keeps going from where it is, at the speed it had. It finds every element whose
// `touch-action` takes a drag (`none`, `pan-y` for a sideways drag, `pan-x` for an upright one), and for each axis and
// direction it drags drives real pointer events, the touch kind, one move a frame, as a finger does:
//
// - chase: a slow 24px drag, then the finger holds still. The part that moved with it (its carrier) must stop within two frames:
//   one that keeps moving is easing or chasing the finger (a CSS transition left on while it drags).
// - not 1:1: in no direction it drags does the carrier move at least 0.9 of the finger's travel. A rubber band past an edge is
//   fine; a surface that only ever moves part of the way is not. A control that moves in whole steps of 8px or more (a text box a
//   line at a time) follows the finger when it is within one step of it.
// - catch jump: let go, and grab it again two frames into its settle. It must hold where it shows, not jump to where it was
//   going or where it started.
// - drops velocity: a quick 24px flick, let go mid-move. Its first frame must not turn back against the finger: a settle that
//   starts from rest throws the finger's speed away. A first frame slower than 25ms is allowed the most a stiff spring that kept
//   the speed could turn back in it.
//
// Catching and the flick are judged only in a direction the surface follows 1:1 (not against a rubber band), and not where motion
// is reduced, where a settle is immediate (MC-03). Boxes are read at their centres, so a press that scales a control is no move, and
// one surface of each kind is dragged (one row's grip stands for every row's).
//
// The events are dispatched in the page, so it runs the same in Chromium and WebKit; test/feel-gesture.test.tsx runs it over
// every story, closed and with each overlay open.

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
    const axes = axesOf(getComputedStyle(element).touchAction);
    if (axes.length === 0) continue;
    const box = element.getBoundingClientRect();
    if (box.width < 8 || box.height < 8 || !element.checkVisibility({ visibilityProperty: true })) continue;
    if (element.closest(':disabled, [aria-disabled="true"], [data-disabled]')) continue;
    const { x, y } = centre(element);
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
    if (surfaceAround(document.elementFromPoint(x, y)) !== element) continue;
    // A grip inside a surface that drags the same ways (a sheet's handle) moves what the surface moves: the surface is measured.
    const outer = surfaceAround(element.parentElement);
    if (outer && axes.every((axis) => axesOf(getComputedStyle(outer).touchAction).includes(axis))) continue;
    found.push({ surface: element, axes });
  }
  return found;
}

const frame = () => new Promise<number>((done) => requestAnimationFrame(done));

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
  Element.prototype.setPointerCapture = function (id: number) {
    if (id !== POINTER_ID) return real.set.call(this, id);
    captured = this;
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

/**
 * A finger: down on the element under a point, then every move and the lift on that element, as touch pointers are captured,
 * or on the element that captured it.
 */
function finger(x: number, y: number) {
  const target = document.elementFromPoint(x, y) ?? document.body;
  const fire = (type: string, at: { x: number; y: number }, buttons: number) =>
    (type === "pointerdown" ? target : (captured ?? target)).dispatchEvent(
      new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: POINTER_ID, pointerType: "touch", isPrimary: true, button: type === "pointermove" ? -1 : 0, buttons, clientX: at.x, clientY: at.y, width: 12, height: 12, pressure: buttons ? 0.5 : 0 }),
    );
  let at = { x, y };
  fire("pointerdown", at, 1);
  return {
    target,
    move(to: { x: number; y: number }) {
      at = to;
      fire("pointermove", at, 1);
    },
    up() {
      fire("pointerup", at, 0);
      captured = null;
    },
  };
}

/** A box's centre on the axis: a press that scales a control about its centre (Ouro's `press`) moves its edges, not its centre. */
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

/** Waits until `element` has held still for three frames and nothing runs, or two seconds. */
async function rest(element: Element): Promise<void> {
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
/** The longest wait for the first frame after a flick's lift that reads which way the settle set off with no allowance. */
const LATE_MS = 25;
/**
 * The pull, in px/ms², of the stiffest settle Ouro uses (a spring with a 0.25 s response) on a surface 24px from rest. In a first
 * frame `dt` ms long, a settle that kept the finger's speed `v` can turn back by at most `PULL * dt² / 2 - v * dt`.
 */
const PULL = ((2 * Math.PI) / 250) ** 2 * TRAVEL;

/** Drags one surface one way and reads the four measures. Returns null when nothing moved under the finger. */
async function strokeOnce(surface: HTMLElement, axis: "x" | "y", sign: 1 | -1): Promise<{ ratio: number; findings: GestureFinding[] } | null> {
  const direction = `${sign > 0 ? "+" : "-"}${axis}`;
  const name = describe(surface);
  const findings: GestureFinding[] = [];
  const offset = (step: number) => (axis === "x" ? { x: step * sign, y: 0 } : { x: 0, y: step * sign });

  // The slow drag, then the finger holds still.
  const start = centre(surface);
  const press = finger(start.x, start.y);
  const chain: Element[] = [];
  for (let node: Element | null = press.target; node && node !== document.documentElement; node = node.parentElement) chain.push(node);
  let carrier: Element | null = null;
  try {
    // Read a frame after the press: a slider's thumb comes to the finger as it lands, which is a tap's result, not the drag.
    await frame();
    const before = chain.map((element) => element.getBoundingClientRect());
    const moving: DOMRect[][] = [];
    for (let step = 1; step <= SLOW.frames; step++) {
      const { x, y } = offset(step * SLOW.step);
      press.move({ x: start.x + x, y: start.y + y });
      await frame();
      moving.push(chain.map((element) => element.getBoundingClientRect()));
    }
    const held: DOMRect[][] = [];
    for (let index = 0; index < 10; index++) {
      await frame();
      held.push(chain.map((element) => element.getBoundingClientRect()));
    }
    // The carrier is whatever around the finger moved furthest along the axis; the outermost of equals.
    let furthest = 0;
    let at = -1;
    for (const [index] of chain.entries()) {
      const moved = Math.max(travel(axis, 1, before[index]!, held.at(-1)![index]!), travel(axis, -1, before[index]!, held.at(-1)![index]!));
      if (moved >= furthest && moved >= 2) {
        furthest = moved;
        at = index;
      }
    }
    if (at < 0) return null;
    carrier = chain[at]!;
    const travelled = travel(axis, sign, before[at]!, held.at(-1)![at]!);
    // A control that moves in whole steps (a text box a line at a time) stands still between its jumps: it follows the finger
    // when it is within one step of it.
    const path = [0, ...moving.map((boxes) => travel(axis, sign, before[at]!, boxes[at]!)), travelled];
    const jumps = path.slice(1).map((value, index) => Math.abs(value - path[index]!)).filter((jump) => jump > 0.5);
    const stepped = jumps.length > 0 && jumps.length < SLOW.frames - 1 && Math.min(...jumps) >= 8;
    const ratio = stepped && TRAVEL - travelled < Math.min(...jumps) + 0.5 ? 1 : travelled / TRAVEL;
    // Two frames for the last move to land; after that the carrier stands still.
    const settled = along(axis, held[1]![at]!);
    const chased = Math.max(...held.slice(2).map((boxes) => Math.abs(along(axis, boxes[at]!) - settled)));
    if (chased > 1) findings.push({ measure: "chase", surface: name, direction, measurements: { movedAfterFingerStoppedPx: Math.round(chased * 10) / 10, limitPx: 1 } });
    press.up();

    // Let go; grab it again two frames into its settle, where it follows the finger (not against a rubber band).
    const carried = carrier;
    const letGo = carried.getBoundingClientRect();
    await frame();
    await frame();
    const now = carried.getBoundingClientRect();
    if (ratio >= 0.9 && !reducedAt(surface) && Math.abs(along(axis, now) - along(axis, letGo)) > 1) {
      const grab = { x: start.x + (now.left + now.width / 2 - (before[at]!.left + before[at]!.width / 2)), y: start.y + (now.top + now.height / 2 - (before[at]!.top + before[at]!.height / 2)) };
      if (carried.contains(document.elementFromPoint(grab.x, grab.y))) {
        // Where it shows the moment the finger lands: from then on it holds there.
        const caught = along(axis, carried.getBoundingClientRect());
        const catcher = finger(grab.x, grab.y);
        let jump = Math.abs(along(axis, carried.getBoundingClientRect()) - caught);
        for (let index = 0; index < 8; index++) {
          await frame();
          // The frame already on its way when the finger landed may still show the settle's next step.
          if (index >= 1) jump = Math.max(jump, Math.abs(along(axis, carried.getBoundingClientRect()) - caught));
        }
        catcher.up();
        if (jump > 2) findings.push({ measure: "catchJump", surface: name, direction, measurements: { movedWhileHeldPx: Math.round(jump * 10) / 10, limitPx: 2 } });
      }
    }
    await rest(carried);
    return { ratio, findings };
  } finally {
    // A drag that threw stops here, with the finger lifted.
    if (carrier === null) {
      press.up();
      await rest(surface);
    }
  }
}

/** A quick flick one way from rest, let go mid-move: its first frames must not turn back against the finger. */
async function flickOnce(surface: HTMLElement, axis: "x" | "y", sign: 1 | -1, last: boolean): Promise<GestureFinding | null | "late"> {
  if (!surface.isConnected) return null;
  const start = centre(surface);
  const press = finger(start.x, start.y);
  const chain: Element[] = [];
  for (let node: Element | null = press.target; node && node !== document.documentElement; node = node.parentElement) chain.push(node);
  await frame();
  const before = chain.map((element) => along(axis, element.getBoundingClientRect()));
  const began = performance.now();
  for (let step = 1; step <= FLICK.frames; step++) {
    press.move({ x: start.x + (axis === "x" ? step * FLICK.step * sign : 0), y: start.y + (axis === "y" ? step * FLICK.step * sign : 0) });
    await frame();
  }
  const moved = chain.map((element, index) => (along(axis, element.getBoundingClientRect()) - before[index]!) * sign);
  const furthest = Math.max(...moved);
  const carrier = furthest >= FLICK.step ? chain[moved.lastIndexOf(furthest)]! : null;
  const released = carrier ? along(axis, carrier.getBoundingClientRect()) : 0;
  const lifted = performance.now();
  const speed = (FLICK.step * FLICK.frames) / Math.max(1, lifted - began);
  press.up();
  if (carrier === null) {
    await rest(surface);
    return null;
  }
  // The first frame after the lift: a settle that kept the finger's speed still goes its way; one from rest has turned back.
  await frame();
  const dt = performance.now() - lifted;
  const back = (released - along(axis, carrier.getBoundingClientRect())) * sign;
  await rest(carrier);
  const limit = Math.max(0.5, 0.5 + (PULL * dt * dt) / 2 - speed * dt);
  if (back <= 0.5) return null;
  if (dt > LATE_MS && !last) return "late";
  if (back <= limit) return null;
  return { measure: "dropsVelocity", surface: describe(surface), direction: `${sign > 0 ? "+" : "-"}${axis}`, measurements: { turnedBackPx: Math.round(back * 10) / 10, limitPx: Math.round(limit * 10) / 10, firstFrameMs: Math.round(dt) } };
}

/** Drags one surface every way its axes allow, and reads the measures. */
async function measureGesture(surface: HTMLElement, axes: ("x" | "y")[]): Promise<GestureReport> {
  const name = describe(surface);
  const findings: GestureFinding[] = [];
  let measured = false;
  for (const axis of axes) {
    let best = -Infinity;
    for (const sign of [1, -1] as const) {
      if (!surface.isConnected) break;
      const stroke = await strokeOnce(surface, axis, sign);
      if (stroke === null) continue;
      measured = true;
      best = Math.max(best, stroke.ratio);
      findings.push(...stroke.findings);
      if (stroke.ratio < 0.9 || reducedAt(surface)) continue;
      // The first frame after the lift must come soon for its step to say which way the settle set off: a slow frame lets a
      // stiff spring that kept the finger's speed turn back within it. A late one that turned back is tried again, and the third
      // is judged with the most a settle that kept the speed could turn back in that frame.
      for (let attempt = 0; attempt < 3; attempt++) {
        const flick = await flickOnce(surface, axis, sign, attempt === 2);
        if (flick === "late") continue;
        if (flick) findings.push(flick);
        break;
      }
    }
    if (best > -Infinity && best < 0.9) findings.push({ measure: "notOneToOne", surface: name, direction: axis, measurements: { bestRatio: Math.round(best * 100) / 100, limit: 0.9 } });
  }
  return { surface: name, measured, findings };
}

/** Drags every surface in `scope` and reads the measures, each surface as the page shows it once the last has settled. */
export async function measureGestures(scope: ParentNode = document.body): Promise<GestureReport[]> {
  const undo = emulateCapture();
  try {
    return await measureAll(scope);
  } finally {
    undo();
  }
}

async function measureAll(scope: ParentNode): Promise<GestureReport[]> {
  const reports: GestureReport[] = [];
  // One surface of each kind: every row's grip in a list is the same gesture.
  const kind = (element: HTMLElement) =>
    [element.closest("[data-ouro]")?.getAttribute("data-ouro"), element.getAttribute("data-ouro-part"), element.getAttribute("data-slot"), element.tagName].join("|");
  const seen = new Set<string>();
  for (let index = 0; ; index++) {
    // Found afresh each time: a drag may have moved, closed or replaced what it dragged.
    const next = gestureSurfaces(scope).find(({ surface }) => !seen.has(kind(surface)));
    if (!next || index > 40) break;
    seen.add(kind(next.surface));
    reports.push(await measureGesture(next.surface, next.axes));
  }
  return reports;
}
