import assert from "node:assert/strict";
import { test } from "node:test";
import { FAMILY_CANONICAL, FAMILY_SECOND_ROUTE, familyDriftAction, fetchFamily } from "./family-drift.mjs";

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

test("strict family verification shares one retry limit between server errors and throttling", async (t) => {
  for (const last of [200, 503]) {
    const statuses = [503, 429, last];
    const waits = [];
    const messages = [];
    const log = t.mock.method(console, "log", (message) => messages.push(message));
    const response = await fetchFamily({
      strict: true,
      fetch: async () => {
        assert.ok(statuses.length, "unexpected extra request");
        const status = statuses.shift();
        const headers = status === 503 ? { "retry-after": "12" } : {};
        return new globalThis.Response(status === 200 ? "recovered\n" : "busy", { status, headers });
      },
      sleep: async (ms) => waits.push(ms),
    });
    log.mock.restore();
    assert.deepEqual(statuses, []);
    assert.deepEqual(waits, [12_000, 10_000]);
    assert.match(messages[0], /HTTP 503/);
    assert.match(messages[1], /HTTP 429/);
    assert.equal(response.status, last);
    assert.equal(await response.text(), last === 200 ? "recovered\n" : "busy");
  }
});

test("family verification returns persistent throttling, missing files and non-strict refusals to the caller", async () => {
  for (const [strict, status, headers, expected] of [
    [true, 429, {}, [5000, 10_000]],
    [true, 429, { "retry-after": "900" }, []],
    [true, 503, { "retry-after": "900" }, []],
    [true, 500, {}, [5000, 10_000]],
    [true, 404, {}, []],
    [false, 429, {}, []],
    [false, 503, {}, []],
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

/** Reads the family strictly from a scripted GitHub, and says what was asked for and how long it waited. */
async function readFrom(answers, options = {}) {
  const requests = [];
  const waits = [];
  const left = [...answers];
  const response = await fetchFamily({
    strict: true,
    token: "",
    ...options,
    fetch: async (url, { headers, signal }) => {
      assert.ok(left.length, "unexpected extra request");
      assert.ok(signal instanceof globalThis.AbortSignal, "no time limit");
      requests.push({ url, headers });
      const [status, body = "", answered = {}] = left.shift();
      return new globalThis.Response(body, { status, headers: answered });
    },
    sleep: async (ms) => waits.push(ms),
  });
  return { response, requests, waits, urls: requests.map(({ url }) => url) };
}

test("strict family verification reads the same file through GitHub's API after two server errors from the raw host (#7156)", async () => {
  assert.equal(FAMILY_SECOND_ROUTE, "https://api.github.com/repos/ourostack/.github/contents/brand/family.json?ref=main");
  // The matching bytes, changed bytes, a missing file, a used-up rate limit, throttling and an outage all reach the caller.
  for (const [status, body] of [[200, "family\n"], [200, "changed\n"], [404, "gone"], [403, "rate limit"], [429, "busy"], [503, "down"]]) {
    const { response, requests, waits, urls } = await readFrom([[503], [502, "", { "retry-after": "12" }], [status, body]]);
    assert.deepEqual(urls, [FAMILY_CANONICAL, FAMILY_CANONICAL, FAMILY_SECOND_ROUTE]);
    assert.deepEqual(requests[2].headers, { accept: "application/vnd.github.raw+json" });
    assert.deepEqual(waits, [5000, 12_000]);
    assert.equal(response.status, status);
    assert.equal(await response.text(), body);
  }
});

test("family verification stays on the raw host while it throttles, recovers, or isn't strict", async () => {
  for (const [strict, statuses] of [
    [true, [429, 429, 429]],
    [true, [503, 429, 503]],
    [true, [429, 503, 200]],
    [true, [503, 200]],
    [true, [404]],
    [false, [503]],
  ]) {
    const { urls } = await readFrom(statuses.map((status) => [status]), { strict });
    assert.deepEqual(urls, statuses.map(() => FAMILY_CANONICAL), statuses.join(", "));
  }
});

test("family verification signs in to GitHub's API with the job's GH_TOKEN, and never sends it to the raw host", async (t) => {
  const before = process.env.GH_TOKEN;
  t.after(() => (before === undefined ? delete process.env.GH_TOKEN : (process.env.GH_TOKEN = before)));
  process.env.GH_TOKEN = "test-token";
  const { requests } = await readFrom([[500], [500], [200, "family\n"]], { token: undefined });
  assert.deepEqual(requests.map(({ headers }) => headers?.authorization), [undefined, undefined, "Bearer test-token"]);
});
