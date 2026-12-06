import assert from "node:assert/strict";
import { test } from "node:test";
import { isRateLimitError, runReleaseApi } from "./release-api.mjs";

test("only explicit rate limits retry; a missing release and an unrelated forbidden response do not", () => {
  assert.equal(isRateLimitError(new Error("HTTP 403: API rate limit exceeded")), true);
  assert.equal(isRateLimitError(new Error("HTTP 429: Too many requests")), true);
  assert.equal(isRateLimitError(new Error("HTTP 403: Resource not accessible by integration")), false);
  assert.equal(isRateLimitError(new Error("HTTP 404: release not found")), false);
});

test("a rate-limited Release call waits through the core reset, then returns the successful output", async () => {
  const calls = [];
  const waits = [];
  const logs = [];
  let requests = 0;
  let now = 1_000_000;
  let tries = 0;
  const output = await runReleaseApi(["release", "view", "v1.2.3"], {
    run: async (args, token) => {
      calls.push({ args, token });
      if (tries++ === 0) throw new Error("HTTP 403: API rate limit exceeded");
      return "published\n";
    },
    reset: async (token) => {
      calls.push({ args: ["rate_limit"], token });
      return 1002;
    },
    wait: async (ms) => {
      waits.push(ms);
      now += ms;
    },
    now: () => now,
    log: (line) => logs.push(line),
    onRequest: () => { requests += 1; },
  });
  assert.equal(output, "published\n");
  assert.deepEqual(waits, [3000]);
  assert.equal(calls.length, 3);
  assert.equal(requests, 3);
  assert.deepEqual(calls[0].args, ["release", "view", "v1.2.3"]);
  assert.deepEqual(calls[1].args, ["rate_limit"]);
  assert.match(logs[0], /waiting 3s for the core reset/);
});

test("a 403 that is not a rate limit is returned immediately without reading or waiting for a reset", async () => {
  let resetCalls = 0;
  let waitCalls = 0;
  await assert.rejects(
    runReleaseApi(["release", "view", "v1.2.3"], {
      run: async () => { throw new Error("HTTP 403: Resource not accessible by integration"); },
      reset: async () => { resetCalls += 1; return 1002; },
      wait: async () => { waitCalls += 1; },
      now: () => 1_000_000,
    }),
    /Resource not accessible by integration/,
  );
  assert.equal(resetCalls, 0);
  assert.equal(waitCalls, 0);
});
