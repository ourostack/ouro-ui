import assert from "node:assert/strict";
import { test } from "node:test";
import { checkReserve, parseRemaining, RELEASE_RESERVE } from "./api-reserve.mjs";

test("checkReserve yields below RELEASE_RESERVE, passes at or above it, and fails open when unreadable (#5189)", async () => {
  const reply = (remaining, limit = 1000, reset = 1_700_003_600) => async () => ({
    ok: true,
    json: async () => ({ resources: { core: { remaining, limit, reset } } }),
  });

  const low = await checkReserve({ fetch: reply(RELEASE_RESERVE - 1), token: "t" });
  assert.deepEqual(low, { ok: false, remaining: RELEASE_RESERVE - 1, limit: 1000, reset: 1_700_003_600, unreadable: false });

  const exact = await checkReserve({ fetch: reply(RELEASE_RESERVE), token: "t" });
  assert.equal(exact.ok, true);
  assert.equal(exact.remaining, RELEASE_RESERVE);

  const custom = await checkReserve({ fetch: reply(90), token: "t", reserve: 100 });
  assert.equal(custom.ok, false);

  const down = await checkReserve({ fetch: async () => ({ ok: false, status: 502 }), token: "t" });
  assert.deepEqual(down, { ok: true, remaining: null, limit: null, reset: null, unreadable: true });

  const threw = await checkReserve({
    fetch: async () => {
      throw new Error("network");
    },
    token: "t",
  });
  assert.equal(threw.ok, true);
  assert.equal(threw.unreadable, true);
});

test("parseRemaining reads numeric x-ratelimit-remaining from Headers or plain objects", () => {
  assert.equal(parseRemaining(new Map([["x-ratelimit-remaining", "249"]])), 249);
  assert.equal(parseRemaining({ "x-ratelimit-remaining": "0" }), 0);
  assert.equal(parseRemaining({}), null);
  assert.equal(parseRemaining({ "x-ratelimit-remaining": "" }), null);
});
