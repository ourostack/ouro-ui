import assert from "node:assert/strict";
import { test } from "node:test";
import { checkReserve, RELEASE_RESERVE } from "./api-reserve.mjs";

const unreadable = { ok: true, remaining: null, limit: null, reset: null, unreadable: true };
const down = { ok: false, status: 502, headers: new Map(), json: async () => ({ message: "Bad Gateway" }) };

/** checkReserve against a GitHub whose `/rate_limit` says `shown` and whose runs request's headers say `spent`; null is a 502. */
const check = (shown, spent, options) =>
  checkReserve({
    token: "t",
    repo: "o/r",
    fetch: async (url) => {
      if (url === "https://api.github.com/rate_limit") return shown === null ? down : { ok: true, json: async () => ({ resources: { core: { remaining: shown, limit: 1000, reset: 111 } } }) };
      assert.equal(url, "https://api.github.com/repos/o/r/actions/runs?per_page=1");
      return spent === null ? down : { ok: spent > 0, headers: new Map([["x-ratelimit-remaining", String(spent)], ["x-ratelimit-limit", "1000"], ["x-ratelimit-reset", "222"]]) };
    },
    ...options,
  });

test("checkReserve yields below the reserve and passes at or above it (#5189)", async () => {
  assert.equal((await check(RELEASE_RESERVE - 1, RELEASE_RESERVE - 1)).ok, false);
  assert.equal((await check(RELEASE_RESERVE, RELEASE_RESERVE)).ok, true);
  assert.equal((await check(90, 90, { reserve: 100 })).ok, false);
});

test("checkReserve goes by the lower of GitHub's two counts, with that count's reset, whichever it is", async () => {
  assert.deepEqual(await check(978, 200), { ok: false, remaining: 200, limit: 1000, reset: 222, unreadable: false });
  assert.deepEqual(await check(200, 978), { ok: false, remaining: 200, limit: 1000, reset: 111, unreadable: false });
  assert.equal((await check(978, 0)).ok, false, "a refused request's headers still count");
});

test("checkReserve goes by the one count it can read, and fails open when it can read neither", async () => {
  assert.equal((await check(200, null)).remaining, 200);
  assert.equal((await check(null, 200)).remaining, 200);
  assert.deepEqual(await check(null, null), unreadable);
  const offline = async () => {
    throw new Error("network");
  };
  assert.deepEqual(await check(0, 0, { fetch: offline }), unreadable);
});
