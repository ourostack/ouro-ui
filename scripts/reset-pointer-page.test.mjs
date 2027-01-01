import assert from "node:assert/strict";
import { test } from "node:test";
import timers from "node:timers";
import { resetPointer } from "../registry/ouro/lib/ouro/testing/commands.ts";

const release = ["move", "left", "right", "middle"];

/** Runs resetPointer on a stand-in Chromium page with a held clock, and returns what it was sent, with the time of each. */
async function sentTo(t, { moves, draws, answers = true }) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  const sent = [];
  const record = (what) => void sent.push({ what, now });
  const session = {
    send: async (_method, { type }) => {
      record(type);
      if (type !== "dragOver") return;
      if (!answers) await new Promise(() => {});
      await new Promise((resolve) => timers.setTimeout(resolve, 100));
      record("answered");
    },
  };
  const requestAnimationFrame = (callback) => {
    // Off the module, because the held clock does not reach a setTimeout imported by name.
    if (draws) timers.setTimeout(() => (record("frame"), callback()), 100);
  };
  const page = {
    context: () => ({ browser: () => ({ browserType: () => ({ name: () => "chromium" }) }), newCDPSession: async () => session }),
    evaluate: (code) => new Function("requestAnimationFrame", `return ${code}`)(requestAnimationFrame),
    mouse: {
      move: () => {
        record("move");
        return moves ? Promise.resolve() : new Promise(() => {});
      },
      up: async ({ button }) => record(button),
    },
  };
  let done = false;
  const reset = resetPointer({ page, provider: { name: "playwright" } }).finally(() => (done = true));
  while (!done && now < 30_000) {
    await new Promise((resolve) => timers.setImmediate(resolve));
    if (done) break;
    t.mock.timers.tick(100);
    now += 100;
  }
  assert.ok(done, "resetPointer never returned");
  await reset;
  return sent;
}

const answered = ["dragOver", "answered", "dragOver", "answered"];

// Chromium 158 can crash on a cancel sent before this.
test("resetPointer sends Chromium no cancel until the buttons are up, the page has drawn two frames and it has answered two drag-overs", async (t) => {
  const sent = await sentTo(t, { moves: true, draws: true });
  assert.deepEqual(sent.map(({ what }) => what), [...release, "frame", "frame", ...answered, "dragCancel", ...release, ...answered, "dragCancel"]);
});

// By its code, Playwright's move waits for good when the page reports a drag that the browser never hands over, which two
// moves at once could cause. No recorded run shows it (moves that overlapped returned), so this page never answers a move.
test("resetPointer still releases every button and cancels the drag when Playwright's moves never return and no frame or answer comes", async (t) => {
  const sent = await sentTo(t, { moves: false, draws: false, answers: false });
  assert.deepEqual(sent.map(({ what }) => what), [...release, "dragOver", "dragCancel", ...release, "dragOver", "dragCancel"]);
  const [released, cancelled] = ["middle", "dragCancel"].map((first) => sent.find(({ what }) => what === first).now);
  assert.ok(cancelled - released >= 10_000, `the cancel waited ${cancelled - released} ms for a frame and an answer`);
});
