import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { measureGestures, pauseClock, stopGestures, turnBack, type GestureMeasure, type GestureReport } from "../feel/checks/gesture.ts";
import { sliced } from "./slice.ts";
import { cleanupStories, closeOverlay, openOverlay, openPopup, overlayOpeners, renderStory, selectedStories, settle } from "./stories.tsx";
import type { StoryEntry } from "./stories.tsx";
import { spring, springAt, STIFFEST_RESPONSE, type SpringHandle } from "../registry/ouro/lib/ouro/spring.ts";

// Ouro Feel's gesture check (MC-06): every surface a finger drags follows it 1:1 with no chase, holds where it shows when caught
// mid-settle, and keeps the finger's speed when let go (feel/checks/gesture.ts). It reads 0 in every story, with no list of
// known findings.

const lines = (reports: GestureReport[], state: string) =>
  reports.flatMap((report) => report.findings.map((finding) => `${state}: ${finding.measure} ${finding.direction} ${JSON.stringify(finding.measurements)} on ${finding.surface}`));

async function gesturesOf({ id, Story, parameters }: StoryEntry): Promise<string[]> {
  const host = await renderStory(Story);
  await settle();
  // One surface of each kind in the story: a story of four sheets drags one, and each side has a story of its own
  // (Sheet/FromTop, Sheet/FromLeft, Sheet/NonModal's right and every other bottom sheet).
  const seen = new Set<string>();
  // Triggers of one kind whose overlay was dragged: the next such trigger opens the same kind of overlay.
  const covered = new Set<string>();
  const problems = lines(await measureGestures(document.body, seen), "closed");
  await settle();
  for (const opener of overlayOpeners(id, host, parameters)) {
    if (!opener.trigger?.isConnected && opener.trigger !== undefined) continue;
    const trigger = opener.trigger ? `${opener.trigger.closest("[data-ouro]")?.getAttribute("data-ouro")}|${opener.trigger.getAttribute("aria-haspopup")}` : opener.name;
    // A trigger a component repeats, one per row or photo (its own part, not a Button the app passed), opens the same overlay
    // as the first of its kind.
    const part = opener.trigger?.hasAttribute("data-ouro") === false && opener.trigger.getAttribute("data-ouro-part");
    const repeated = part ? `${trigger}|${opener.trigger!.getAttribute("data-ouro-control")}|${part}` : null;
    if (covered.has(trigger) || (repeated !== null && covered.has(repeated))) continue;
    if (repeated !== null) covered.add(repeated);
    const popup = await openOverlay(opener);
    const scope = popup.closest<HTMLElement>('[data-ouro$="-portal"]') ?? popup;
    const reports = await measureGestures(scope, seen);
    if (reports.some((report) => report.measured)) covered.add(trigger);
    problems.push(...lines(reports, `"${opener.name}" open`));
    // A drag may have closed the overlay already (a sheet flicked down).
    if (openPopup()) await closeOverlay();
    else await settle();
  }
  return problems;
}

beforeAll(async () => {
  await page.viewport(1280, 800);
});

describe("gestures in every story", () => {
  afterEach(async () => {
    stopGestures();
    await cleanupStories();
  });

  it.each(sliced(selectedStories, "feel: gestures"))("$id follows the finger and keeps its speed when let go", async (entry) => {
    expect((await gesturesOf(entry)).join("\n")).toBe("");
  });
});

/** How a made-up drag surface goes wrong, or `clean` when it does not. */
type Fault = "clean" | "stayPut" | "chase" | "half" | "jumpOnCatch" | "jumpOnCatchLate" | "settleFromRest" | "lateStart" | "lines" | "notches" | "behind" | "farBehind" | "redrawn" | "scrolledAway" | "liftSpeed" | "posted";

/**
 * A card a finger drags sideways (`touch-action: pan-y`), springing back when let go, written the way a component should be,
 * except for its one fault.
 */
const activeSprings = new Set<SpringHandle>();

function mountSurface(fault: Fault): HTMLElement {
  const surface = document.createElement("div");
  surface.dataset["ouro"] = "feel-fixture";
  surface.style.cssText = "position:fixed;left:200px;top:200px;width:240px;height:120px;touch-action:pan-y";
  const card = document.createElement("div");
  card.textContent = "Card";
  card.style.cssText = `width:240px;height:120px;background:#ddd;${fault === "chase" ? "transition:transform 120ms ease-out;" : ""}`;
  surface.append(card);
  document.body.append(surface);
  // What the finger presses inside the card: drawn again while it is in view, or, in a list the card holds, scrolled out of
  // the list's view and then dropped, as a windowed list drops a row.
  let inner: HTMLElement | null = null;
  const list = document.createElement("div");
  if (fault === "redrawn" || fault === "scrolledAway") {
    inner = document.createElement("div");
    inner.style.cssText = "width:240px;height:120px";
    card.replaceChildren(inner);
  }
  if (fault === "scrolledAway") {
    const below = document.createElement("div");
    below.style.cssText = "width:240px;height:400px";
    list.style.cssText = "width:240px;height:120px;overflow:auto";
    list.append(inner!, below);
    card.replaceChildren(list);
  }
  const later = (count: number, then: () => void) => requestAnimationFrame(() => (count > 1 ? later(count - 1, then) : then()));
  let moves = 0;

  let offset = 0;
  let settling: SpringHandle | undefined;
  let grab: { x: number; from: number } | null = null;
  let samples: { t: number; x: number }[] = [];
  let moving = false;
  // A drag the page starts in a task it posts, as React renders a move's update: until that task runs, a lift finds no drag to end.
  let started: "no" | "posted" | "yes" = "no";
  const draw = () => (card.style.transform = `translateX(${offset}px)`);
  surface.addEventListener("pointerdown", (event) => {
    if (settling) offset = settling.stop().value;
    settling = undefined;
    if (fault === "jumpOnCatch" || fault === "jumpOnCatchLate") offset = 0;
    draw();
    grab = { x: event.clientX, from: offset };
    moving = false;
    started = "no";
    samples = [{ t: event.timeStamp, x: event.clientX }];
  });
  surface.addEventListener("pointermove", (event) => {
    if (!grab) return;
    // From 10px, where useDrag starts.
    if (fault === "posted" && started === "no" && Math.abs(event.clientX - grab.x) >= 10) {
      started = "posted";
      // As React schedules: in a microtask, which posts the task that renders.
      queueMicrotask(() => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => (started = "yes");
        channel.port2.postMessage(null);
      });
    }
    // A swipe that takes its origin from where the finger has got to after its first moves.
    const lag = fault === "behind" ? 4 : fault === "farBehind" ? 16 : 0;
    if (lag && !moving && Math.abs(event.clientX - grab.x) < lag) return;
    if (lag && !moving) {
      moving = true;
      grab = { x: grab.x + Math.sign(event.clientX - grab.x) * lag, from: grab.from };
    }
    const moved = (event.clientX - grab.x) * (fault === "half" ? 0.5 : 1);
    // A box that moves a line at a time, toward zero: whole 20px steps. A slider's thumb, at the notch nearest the finger: 4.4px, a little longer than a move.
    offset = grab.from + (fault === "lines" ? Math.trunc(moved / 20) * 20 : fault === "notches" ? Math.round(moved / 4.4) * 4.4 : moved);
    samples.push({ t: event.timeStamp, x: event.clientX });
    draw();
    // A few frames after the slow drag's last move, while the finger holds still.
    if (inner && ++moves === 6) {
      if (fault === "redrawn") later(4, () => inner!.replaceWith((inner = inner!.cloneNode() as HTMLElement)));
      else
        later(3, () => {
          list.scrollTop = 300;
          later(2, () => (inner!.style.display = "none"));
        });
    }
  });
  surface.addEventListener("pointerup", (event) => {
    if (!grab) return;
    grab = null;
    if (fault === "stayPut") return;
    if (fault === "posted" && started !== "yes") return;
    const recent = samples.filter((sample) => event.timeStamp - sample.t <= 100);
    const first = recent[0];
    const last = recent.at(-1);
    // useDrag's speed: up to the lift itself, from where the finger is as it lifts (its last move).
    const atLift = fault === "liftSpeed" && first ? (samples.at(-1)!.x - first.x) / (event.timeStamp - first.t) : 0;
    const velocity = fault === "liftSpeed" ? atLift : fault !== "settleFromRest" && first && last && last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0;
    const go = () => {
      settling = spring({ from: offset, to: 0, velocity, response: fault === "liftSpeed" ? STIFFEST_RESPONSE : 0.4, reduced: false, onUpdate: (value) => {
        offset = value;
        draw();
      } });
      activeSprings.add(settling);
    };
    // Kept speed, but a frame late: it waits for the next frame to start, so it stands still for its first.
    if (fault === "lateStart") requestAnimationFrame(go);
    else {
      // A lift whose handler is busy, as on a loaded runner: the settle starts late in its frame (on the wall clock, which the
      // check does not hold).
      const until = Date.now() + (fault === "jumpOnCatchLate" ? 14 : 0);
      while (Date.now() < until);
      go();
    }
  });
  return surface;
}

/** What each finding measured, for an assertion's message. */
const found = (reports: GestureReport[]) => JSON.stringify(reports.flatMap((report) => report.findings.map((finding) => [finding.measure, finding.direction, finding.measurements])));

const measures = (reports: GestureReport[]) => {
  const counts: Record<GestureMeasure, number> = { chase: 0, notOneToOne: 0, catchJump: 0, dropsVelocity: 0 };
  for (const finding of reports.flatMap((report) => report.findings)) counts[finding.measure]++;
  return counts;
};

describe("gestures prove they can fail", () => {
  let reports: GestureReport[] = [];
  afterEach(() => {
    stopGestures();
    for (const handle of activeSprings) handle.stop();
    activeSprings.clear();
    document.body.replaceChildren();
  });

  it("reads every measure as 0 on a card that follows the finger and springs back from where it is, at its speed", async () => {
    mountSurface("clean");
    const reports = await measureGestures();
    expect(reports.map((report) => report.measured)).toEqual([true]);
    expect(measures(reports)).toEqual({ chase: 0, notOneToOne: 0, catchJump: 0, dropsVelocity: 0 });
  });

  it("finds a card that eases after the finger, a transition left on while it drags", async () => {
    mountSurface("chase");
    expect(measures((reports = await measureGestures())).chase, found(reports)).toBeGreaterThan(0);
  });

  it("finds a card that moves half as far as the finger", async () => {
    mountSurface("half");
    expect(measures((reports = await measureGestures())), found(reports)).toEqual({ chase: 0, notOneToOne: 1, catchJump: 0, dropsVelocity: 0 });
  });

  it("finds a card that jumps back to rest when caught mid-settle", async () => {
    mountSurface("jumpOnCatch");
    expect(measures((reports = await measureGestures())), found(reports)).toEqual({ chase: 0, notOneToOne: 0, catchJump: 2, dropsVelocity: 0 });
  });

  it("finds a card that jumps when caught, though its settle starts late in its frame", async () => {
    mountSurface("jumpOnCatchLate");
    expect(measures((reports = await measureGestures())), found(reports)).toEqual({ chase: 0, notOneToOne: 0, catchJump: 2, dropsVelocity: 0 });
  });

  it("finds a card that settles from rest, throwing the finger's speed away", async () => {
    mountSurface("settleFromRest");
    expect(measures((reports = await measureGestures())), found(reports)).toEqual({ chase: 0, notOneToOne: 0, catchJump: 0, dropsVelocity: 2 });
  });

  it("finds a card that keeps the finger's speed but starts its settle a frame late, standing still for its first frame", async () => {
    mountSurface("lateStart");
    expect(measures((reports = await measureGestures())), found(reports)).toEqual({ chase: 0, notOneToOne: 0, catchJump: 0, dropsVelocity: 2 });
  });

  it("reads the first frame on the page's own clock: a lift the machine takes 200ms to get through neither fails a card that keeps its speed nor passes one that drops it", async () => {
    // The machine stalls as the finger lifts, as a busy runner's does: the frame after is 200ms late in wall time.
    const stall = () => {
      const until = Date.now() + 200;
      while (Date.now() < until);
    };
    addEventListener("pointerup", stall, true);
    try {
      mountSurface("clean");
      expect(measures((reports = await measureGestures())).dropsVelocity, found(reports)).toBe(0);
      document.body.replaceChildren();
      mountSurface("lateStart");
      expect(measures((reports = await measureGestures())).dropsVelocity, found(reports)).toBe(2);
    } finally {
      removeEventListener("pointerup", stall, true);
    }
  });

  it("reads a flick's speed up to the lift, as useDrag does: an 80ms pause between the last move and the lift slows the finger a component saw, and the settle it owes", async () => {
    // The page's clock goes 80ms on after the flick's last move, before the lift, as a busy runner's would: in the check's own first
    // read after it.
    const getAnimations = document.getAnimations;
    let down = 0;
    let was = 0;
    let armed = false;
    const pressed = (event: PointerEvent) => void ((down = event.clientX), (was = 0));
    const moved = (event: PointerEvent) => {
      const now = Math.abs(event.clientX - down);
      // A flick's third 8px move; the slow drag reaches 24px from 20.
      armed = now === 24 && was === 16;
      was = now;
    };
    addEventListener("pointerdown", pressed, true);
    addEventListener("pointermove", moved, true);
    document.getAnimations = () => {
      if (armed) {
        armed = false;
        pauseClock(80);
      }
      return getAnimations.call(document);
    };
    try {
      mountSurface("liftSpeed");
      expect(measures((reports = await measureGestures())), found(reports)).toEqual({ chase: 0, notOneToOne: 0, catchJump: 0, dropsVelocity: 0 });
    } finally {
      document.getAnimations = getAnimations;
      removeEventListener("pointerdown", pressed, true);
      removeEventListener("pointermove", moved, true);
    }
  });

  it("lets the page's own tasks run between the frames it steps, as a browser does, so a drag the page starts in a posted task ends", async () => {
    mountSurface("posted");
    expect(measures((reports = await measureGestures())), found(reports)).toEqual({ chase: 0, notOneToOne: 0, catchJump: 0, dropsVelocity: 0 });
  });

  it("judges a flick against the stiffest settle Ouro ships, Sheet's, so the limit moves with it", () => {
    // A slow, a usual and a quick flick, each against where that spring, critically damped at Ouro's stiffest response, is a 60 Hz frame on.
    for (const speed of [0.25, 0.5, 1]) expect(turnBack(speed, 1000 / 60)).toBe(24 - springAt(24, 0, speed, 1000 / 60, { response: STIFFEST_RESPONSE }).value);
  });

  it("finds what the finger pressed vanishing from under it while in view, and reads the drag from the boxes still drawn", async () => {
    mountSurface("redrawn");
    expect(measures((reports = await measureGestures())), found(reports)).toEqual({ chase: 1, notOneToOne: 0, catchJump: 0, dropsVelocity: 0 });
    expect(reports[0]!.findings[0]!.measurements).toEqual({ vanishedInView: 1, limit: 0 });
  });

  it("lets a list drop what the finger pressed once it has scrolled out of the list's view: a box no longer drawn moved nowhere", async () => {
    mountSurface("scrolledAway");
    expect(measures((reports = await measureGestures())), found(reports)).toEqual({ chase: 0, notOneToOne: 0, catchJump: 0, dropsVelocity: 0 });
    expect(reports.map((report) => report.measured)).toEqual([true]);
  });

  it("lets a control that moves in whole steps follow the finger to within one step, a slider's notches as well as a text box's lines", async () => {
    mountSurface("lines");
    expect(measures((reports = await measureGestures())).notOneToOne, found(reports)).toBe(0);
    document.body.replaceChildren();
    mountSurface("notches");
    expect(measures((reports = await measureGestures())).notOneToOne, found(reports)).toBe(0);
  });

  it("lets a surface that starts a few px behind the finger and then follows every move exactly pass, but not one a slop away", async () => {
    mountSurface("behind");
    expect(measures((reports = await measureGestures())).notOneToOne, found(reports)).toBe(0);
    document.body.replaceChildren();
    mountSurface("farBehind");
    expect(measures((reports = await measureGestures())).notOneToOne, found(reports)).toBe(1);
  });

  it("judges no catch and no speed where motion is reduced, whose settle is immediate, but still the 1:1", async () => {
    const reduced = document.createElement("div");
    reduced.dataset["motion"] = "reduced";
    reduced.style.display = "contents";
    document.body.append(reduced);
    reduced.append(mountSurface("settleFromRest"));
    expect(measures((reports = await measureGestures())), found(reports)).toEqual({ chase: 0, notOneToOne: 0, catchJump: 0, dropsVelocity: 0 });
    reduced.replaceChildren(mountSurface("half"));
    expect(measures((reports = await measureGestures())).notOneToOne, found(reports)).toBe(1);
  });

  it("reads every measure as 0 on a control that follows the finger and stays where the finger left it", async () => {
    mountSurface("stayPut");
    const reports = await measureGestures();
    expect(reports.map((report) => report.measured)).toEqual([true]);
    expect(measures(reports), found(reports)).toEqual({ chase: 0, notOneToOne: 0, catchJump: 0, dropsVelocity: 0 });
  });

  it("drains a catch's spring on the held clock before the flick starts, so the flick begins from rest with no running settle", async () => {
    const surface = mountSurface("clean");
    const offsets: number[] = [];
    surface.addEventListener(
      "pointerdown",
      () => {
        const match = /translateX\(([-.\d]+)px\)/.exec(surface.firstElementChild!.getAttribute("style") ?? "");
        offsets.push(match ? Number(match[1]) : 0);
      },
      true,
    );
    expect(measures((reports = await measureGestures())), found(reports)).toEqual({ chase: 0, notOneToOne: 0, catchJump: 0, dropsVelocity: 0 });
    // Order per direction: stroke press (from 0), catch grab (mid-settle), flick press (must be back at 0).
    expect(offsets).toHaveLength(6);
    expect(offsets[0]).toBe(0);
    expect(Math.abs(offsets[1]!)).toBeGreaterThan(1);
    expect(offsets[2]).toBe(0);
    expect(offsets[3]).toBe(0);
    expect(Math.abs(offsets[4]!)).toBeGreaterThan(1);
    expect(offsets[5]).toBe(0);
  });

  it("leaves out a surface that nothing under the finger follows, a clear layer, and a scroller that takes both pans", async () => {
    const still = document.createElement("div");
    still.dataset["ouro"] = "feel-fixture";
    still.style.cssText = "position:fixed;left:20px;top:20px;width:100px;height:40px;touch-action:pan-y;background:#eee";
    const layer = document.createElement("div");
    layer.dataset["ouro"] = "feel-fixture";
    layer.style.cssText = "position:fixed;left:20px;top:180px;width:100px;height:40px;touch-action:none";
    document.body.append(layer);
    const pans = document.createElement("div");
    pans.dataset["ouro"] = "feel-fixture";
    pans.style.cssText = "position:fixed;left:20px;top:100px;width:100px;height:40px;touch-action:pan-x pan-y";
    document.body.append(still, pans);
    expect((await measureGestures()).map((report) => report.measured)).toEqual([false]);
  });
});
