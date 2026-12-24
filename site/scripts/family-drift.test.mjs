import assert from "node:assert/strict";
import { test } from "node:test";
import { familyDriftAction, fetchFamily } from "./family-drift.mjs";

test("upstream drift warns on a pull request that does not change the family copy or sync", () => {
  assert.equal(familyDriftAction({ event: "pull_request", changedFiles: ["README.md"] }), "warn");
});

test("upstream drift fails on a pull request that changes the family copy or sync", () => {
  for (const file of [
    ".github/workflows/sync-brand.yml",
    ".github/workflows/sync-brand-on-drift.yml",
    "site/scripts/brand.test.mjs",
    "site/scripts/family-drift.mjs",
    "site/scripts/family-drift.test.mjs",
    "site/scripts/sync-family.mjs",
    "site/src/family.json",
  ]) {
    assert.equal(familyDriftAction({ event: "pull_request", changedFiles: [file] }), "fail", file);
  }
});

test("upstream drift fails on main and in Release", () => {
  assert.equal(familyDriftAction({ event: "push", changedFiles: [] }), "fail");
  assert.equal(familyDriftAction({ event: "workflow_dispatch", changedFiles: [], strict: true }), "fail");
});

test("upstream drift fails closed when the pull request diff cannot be read", () => {
  assert.equal(familyDriftAction({ event: "pull_request", changedFiles: null }), "fail");
});

test("strict family verification waits out a 429 and reads the new bytes from the same URL", async () => {
  const requests = [];
  const waits = [];
  const response = await fetchFamily({
    strict: true,
    fetch: async (url, { signal }) => {
      requests.push({ url, signal });
      return requests.length === 1
        ? new globalThis.Response("slow down", { status: 429, headers: { "retry-after": "12" } })
        : new globalThis.Response("changed\n");
    },
    sleep: async (ms) => waits.push(ms),
  });
  assert.equal(await response.text(), "changed\n");
  assert.deepEqual(waits, [12_000]);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, requests[1].url);
  assert.notEqual(requests[0].signal, requests[1].signal);
});

test("family verification returns persistent throttling, missing files and non-strict refusals to the caller", async () => {
  for (const [strict, status, headers, expected] of [
    [true, 429, {}, [5000, 10_000]],
    [true, 429, { "retry-after": "900" }, []],
    [true, 404, {}, []],
    [false, 429, {}, []],
  ]) {
    const waits = [];
    const response = await fetchFamily({
      strict,
      fetch: async () => new globalThis.Response("", { status, headers }),
      sleep: async (ms) => waits.push(ms),
    });
    assert.equal(response.status, status);
    assert.deepEqual(waits, expected);
  }
});
