import assert from "node:assert/strict";
import { test } from "node:test";
import { resetPointer } from "../registry/ouro/lib/ouro/testing/commands.ts";

// By its code, Playwright's move waits for good when the page reports a drag that the browser never hands over, which two
// moves at once could cause. No recorded run shows it (moves that overlapped returned), so this page never answers a move.
test("resetPointer still releases every button and cancels the drag when Playwright's moves never return", async () => {
  const sent = [];
  const session = { send: async (_method, { type }) => void sent.push(type) };
  const page = {
    context: () => ({ browser: () => ({ browserType: () => ({ name: () => "chromium" }) }), newCDPSession: async () => session }),
    mouse: {
      move: () => {
        sent.push("move");
        return new Promise(() => {});
      },
      up: async ({ button }) => void sent.push(button),
    },
  };
  await resetPointer({ page, provider: { name: "playwright" } });
  const pass = ["dragCancel", "move", "left", "right", "middle"];
  assert.deepEqual(sent, [...pass, ...pass, "dragCancel"]);
});
