import assert from "node:assert/strict";
import { test } from "node:test";
import timers from "node:timers";
import { drag, resetPointer } from "../registry/ouro/lib/ouro/testing/commands.ts";

const release = ["move", "left", "right", "middle"];

const turn = () => new Promise((resolve) => timers.setImmediate(resolve));

/**
 * Runs resetPointer on a stand-in Chromium page with a held clock, and returns what it was sent, with the time of each.
 * With `leave`, a drag runs first, and resetPointer starts while the drag waits for that input: the page answers
 * it `answers` ms later, or never. The drag's own outcome comes back on the array as `dragged`.
 */
async function sentTo(t, { moves, draws, leave, answers }) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  const sent = [];
  const record = (what) => void sent.push({ what, now });
  const session = { send: async (_method, { type }) => record(type) };
  const requestAnimationFrame = (callback) => {
    // Off the module, because the held clock does not reach a setTimeout imported by name.
    if (draws) timers.setTimeout(() => (record("frame"), callback()), 100);
  };
  const left = () => new Promise((resolve) => answers !== undefined && setTimeout(() => (record("answered"), resolve()), answers));
  const page = {
    context: () => ({ browser: () => ({ browserType: () => ({ name: () => "chromium" }) }), newCDPSession: async () => session }),
    evaluate: (code) => new Function("requestAnimationFrame", `return ${code}`)(requestAnimationFrame),
    mouse: {
      move: () => {
        record("move");
        if (leave === "move" && sent.length === 1) return left();
        return moves ? Promise.resolve() : new Promise(() => {});
      },
      down: () => (record("down"), left()),
      up: async ({ button } = { button: "left" }) => record(button),
    },
  };
  if (leave) {
    sent.dragged = drag({ page }, { from: [0, 0], to: [9, 0], steps: 3, durationMs: 0 }).then(
      () => "finished",
      (error) => error.message,
    );
    while (sent.at(-1)?.what !== leave) await turn();
  }
  let done = false;
  const reset = resetPointer({ page, provider: { name: "playwright" } }).finally(() => (done = true));
  while (!done && now < 20_000) {
    await turn();
    if (done) break;
    t.mock.timers.tick(100);
    now += 100;
  }
  assert.ok(done, "resetPointer never returned");
  await reset;
  return sent;
}

// Chromium can crash on a cancel sent before this.
test("resetPointer sends Chromium no cancel until the buttons are up and the page has drawn two frames", async (t) => {
  const sent = await sentTo(t, { moves: true, draws: true });
  assert.deepEqual(sent.map(({ what }) => what), [...release, "frame", "frame", "dragCancel", ...release, "dragCancel"]);
});

// By its code, Playwright's move waits for good when the page reports a drag that the browser never hands over, which two
// moves at once could cause. No recorded run shows it (moves that overlapped returned), so this page never answers a move.
test("resetPointer still releases every button and cancels the drag when Playwright's moves never return and no frame is drawn", async (t) => {
  const sent = await sentTo(t, { moves: false, draws: false });
  assert.deepEqual(sent.map(({ what }) => what), [...release, "dragCancel", ...release, "dragCancel"]);
  const [released, cancelled] = ["middle", "dragCancel"].map((first) => sent.find(({ what }) => what === first).now);
  assert.ok(cancelled - released >= 5000, `the cancel waited ${cancelled - released} ms for a frame`);
});

const STOPPED = "drag: the test that ran this ended before it finished, so the rest of its input was not sent.";

test("resetPointer releases the button only once a press still on its way has arrived, and the drag sends nothing more", async (t) => {
  const sent = await sentTo(t, { moves: true, draws: true, leave: "down", answers: 1000 });
  assert.deepEqual(sent.map(({ what }) => what), ["move", "down", "answered", ...release, "frame", "frame", "dragCancel", ...release, "dragCancel"]);
  assert.equal(await sent.dragged, STOPPED);
});

test("resetPointer goes on after 5 seconds when the browser never answers a drag's move", async (t) => {
  const sent = await sentTo(t, { moves: true, draws: true, leave: "move" });
  assert.deepEqual(sent.map(({ what }) => what), ["move", ...release, "frame", "frame", "dragCancel", ...release, "dragCancel"]);
  assert.ok(sent[1].now >= 5000 && sent[1].now < 6000, `the clean-up waited ${sent[1].now} ms`);
});
