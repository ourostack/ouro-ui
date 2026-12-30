import assert from "node:assert/strict";
import { test } from "node:test";
import { resetPointer } from "../registry/ouro/lib/ouro/testing/commands.ts";

// Playwright waits for a drag its move started to be handed over. When two moves overlap, the first to end switches the
// handover off, and the other waits for good (ouro-ui#6620). Which one is a race in a real browser, so this page never answers a move.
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
