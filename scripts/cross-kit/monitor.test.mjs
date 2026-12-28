import assert from "node:assert/strict";
import test from "node:test";
import { parseBehaviour } from "./table.mjs";
import { decide, readCurrent, reconcile, render } from "./monitor.mjs";

const pass = "behaviour button/press: pass\nbehaviour switch/toggle: pass";
const failure = "behaviour button/press: FAIL: focus differs\nbehaviour switch/toggle: pass";
const column = (log) => ({ read: true, results: parseBehaviour(log), sha: "abc1234" });
const grid = (columns) => [{ kind: "behaviour", names: ["button/press", "switch/toggle"], columns }];
const key = (name) => JSON.stringify(["behaviour", "web", name]);

test("the newest readable grid publishes passes and creates one fault per failed case", () => {
  const tables = grid({ web: column(failure), apple: column("") });
  const result = decide(tables, {});
  assert.deepEqual(result.faults, [{ key: key("button/press"), kind: "behaviour", kit: "web", name: "button/press", result: "FAIL" }]);
  assert.match(render(tables, result.seen), /\| button\/press \| FAIL \| - \|/);
});

test("a missing previously printed case is a fault, but a never printed kind is not", () => {
  const seen = decide(grid({ web: column(pass), apple: column("") }), {}).seen;
  const result = decide(grid({ web: column("behaviour switch/toggle: pass"), apple: column("") }), seen);
  assert.deepEqual(result.faults, [{ key: key("button/press"), kind: "behaviour", kit: "web", name: "button/press", result: "missing" }]);
  assert.deepEqual(result.seen, seen);
});

test("unread logs are displayed as unread and cannot turn a previous result into a fault", () => {
  const seen = decide(grid({ web: column(pass) }), {}).seen;
  const tables = grid({ web: { read: false, reason: "HTTP 403" } });
  const result = decide(tables, seen);
  assert.deepEqual(result.faults, []);
  assert.deepEqual(result.seen, seen);
  assert.match(render(tables, seen), /unread/);
  assert.match(render(tables, seen), /HTTP 403/);
});

test("a repeated fault updates its existing issue, including a closed issue", () => {
  const faults = decide(grid({ web: column(failure) }), {}).faults;
  const existing = [{ number: 42, state: "closed", body: `<!-- cross-kit-fault ${Buffer.from(key("button/press")).toString("base64url")} -->` }];
  const operations = reconcile(faults, existing);
  assert.equal(operations.length, 1);
  assert.equal(operations[0].number, 42);
  assert.equal(operations[0].reopen, true);
  assert.equal(reconcile(faults, []).length, 1);
  assert.equal(reconcile(faults, [existing[0], existing[0]]).length, 1);
});

test("an empty newest log stays empty instead of falling back to an older passing run", () => {
  const jobs = [{ name: "windows", conclusion: "success", databaseId: 2 }];
  const from = {
    runs: () => [{ headSha: "bbbbbbbb", url: "run/2" }, { headSha: "aaaaaaaa", url: "run/1" }],
    jobs: () => jobs,
    log: () => "",
  };
  const result = readCurrent(from, {}, /^windows$/, parseBehaviour);
  assert.equal(result.read, true);
  assert.equal(result.results.size, 0);
  assert.equal(result.sha, "bbbbbbb");
});

test("an unavailable log or jobs list is unread rather than a dash or an older pass", () => {
  const run = { headSha: "bbbbbbbb", url: "run/2" };
  const jobs = [{ name: "windows", conclusion: "success", databaseId: 2 }];
  assert.equal(readCurrent({ runs: () => [run], jobs: () => jobs, log: () => null }, {}, /^windows$/, parseBehaviour).read, false);
  assert.equal(readCurrent({ runs: () => [run], jobs: () => null }, {}, /^windows$/, parseBehaviour).read, false);
});
