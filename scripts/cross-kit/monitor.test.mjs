import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { URL } from "node:url";
import { scratchDir } from "../scratch.mjs";
import { behaviourJobs, behaviourSpecs, componentSpecs, kits, parseBehaviour, source } from "./table.mjs";
import { collectResults, decide, gridGroups, monitorIssues, publish, readCurrent, readHistory, reconcile, render, reportFailure, writeIssue } from "./monitor.mjs";

const pass = "behaviour button/press: pass\nbehaviour switch/toggle: pass";
const failure = "behaviour button/press: FAIL: focus differs\nbehaviour switch/toggle: pass";
const column = (log) => ({ read: true, results: parseBehaviour(log), sha: "abc1234", commit: "abc123456789", url: "https://github.com/ourostack/ouro-ui/actions/runs/1" });
const grid = (columns) => [{ kind: "behaviour", names: ["button/press", "switch/toggle"], columns }];
const key = (name) => JSON.stringify(["behaviour", "web", name]);

test("the newest readable grid publishes passes and creates one fault per failed case", () => {
  const tables = grid({ web: column(failure), apple: column("") });
  const result = decide(tables, {});
  assert.deepEqual(result.faults, [{ key: key("button/press"), kind: "behaviour", kit: "web", name: "button/press", result: "FAIL" }]);
  assert.match(render(tables), /\| button\/press \| FAIL \| - \|/);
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
  assert.match(render(tables), /\| button\/press \| unread \|/);
  assert.match(render(tables), /HTTP 403/);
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

test("a readable failure is reported even when another shard's log is unread", () => {
  const run = { headSha: "bbbbbbbb", url: "run/2" };
  const jobs = [{ name: "browser 1", conclusion: "failure", databaseId: 1 }, { name: "browser 2", conclusion: "success", databaseId: 2 }];
  const from = { runs: () => [run], jobs: () => jobs, log: (_kit, job) => job.databaseId === 1 ? failure : null };
  const tables = grid({ web: readCurrent(from, {}, /^browser/, parseBehaviour) });
  const result = decide(tables, {});
  assert.equal(result.faults.length, 1);
  assert.equal(result.faults[0].result, "FAIL");
  assert.match(render(tables), /\| button\/press \| FAIL \|/);
  assert.match(render(tables), /\| switch\/toggle \| unread \|/);
});

test("a timed-out shard retains explicit failures but not passes", () => {
  const run = { headSha: "bbbbbbbb", url: "run/2" };
  const from = {
    runs: () => [run],
    jobs: () => [{ name: "browser 1", conclusion: "timed_out" }],
    log: () => failure,
  };
  const tables = grid({ web: readCurrent(from, {}, /^browser/, parseBehaviour) });
  assert.equal(tables[0].columns.web.read, false);
  assert.equal(tables[0].columns.web.results.get("button/press"), false);
  assert.equal(tables[0].columns.web.results.has("switch/toggle"), false);
  assert.equal(decide(tables, {}).faults[0].result, "FAIL");
});

test("retired core cases leave saved history and cannot produce faults or grid rows", () => {
  const tables = [{ kind: "behaviour", names: ["switch/toggle"], columns: { web: column("behaviour button/press: FAIL: old") } }];
  const result = decide(tables, { behaviour: { web: ["button/press", "switch/toggle"] } });
  assert.deepEqual(result.seen, { behaviour: { web: ["switch/toggle"] } });
  assert.deepEqual(result.faults.map((fault) => fault.name), ["switch/toggle"]);
  assert.doesNotMatch(render(tables), /button\/press/);
});

test("the first run learns earlier printed cases without treating a never printed kind as a failure", () => {
  const runs = [{ headSha: "bbbbbbbb", url: "run/2", id: 2 }, { headSha: "aaaaaaaa", url: "run/1", id: 1 }];
  const from = {
    runs: () => runs,
    jobs: (_kit, run) => [{ name: "windows", conclusion: "success", databaseId: run.id }],
    log: (_kit, job) => job.databaseId === 2 ? "behaviour switch/toggle: pass" : pass,
  };
  const prior = readHistory(from, {}, /^windows$/, parseBehaviour, ["button/press", "switch/toggle"]);
  const tables = grid({ web: readCurrent(from, {}, /^windows$/, parseBehaviour), apple: column("") });
  const result = decide(tables, { behaviour: { web: prior, apple: [] } });
  assert.equal(result.faults.length, 1);
  assert.equal(result.faults[0].result, "missing");
  assert.equal(result.faults[0].name, "button/press");
});

test("the first run finds results older than five matching runs", () => {
  const runs = Array.from({ length: 7 }, (_, index) => ({ id: index + 1 }));
  const from = {
    runs: () => runs,
    jobs: (_kit, run) => [{ name: "windows", conclusion: "success", databaseId: run.id }],
    log: (_kit, job) => job.databaseId === 7 ? pass : "",
  };
  assert.deepEqual(readHistory(from, {}, /^windows$/, parseBehaviour, ["button/press"]), ["button/press"]);
});

test("an expired historical log does not make current columns unread", () => {
  const kit = { kit: "web" };
  const warnings = { web: [] };
  const source = {
    runs: () => [{ id: 2, headSha: "bbbbbbbb", url: "run/2" }, { id: 1, headSha: "aaaaaaaa", url: "run/1" }],
    jobs: (_kit, run) => [{ name: "browser", conclusion: "success", databaseId: run.id }],
    log: (_kit, job) => {
      if (job.databaseId === 2) return "behaviour switch/toggle: pass";
      warnings.web.push("Expired historical log");
      return null;
    },
  };
  const groups = [{ kind: "behaviour", names: ["button/press", "switch/toggle"], shown: [kit], pattern: () => /^browser$/, parse: (_kit, log) => parseBehaviour(log) }];
  const result = collectResults(groups, { web: source }, warnings, true);
  assert.equal(result.tables[0].columns.web.read, true);
  assert.deepEqual(result.warnings.web, []);
  assert.deepEqual(warnings.web, ["Expired historical log"]);
});

test("publishing twice keeps the grid and fault in the same issues", () => {
  const store = [];
  const save = (number, title, body, state) => {
    const issue = store.find((item) => item.number === number);
    if (issue) {
      issue.body = body;
      if (state) issue.state = state;
      return issue;
    }
    const created = { number: store.length + 1, title, body, state: state ?? "open" };
    store.push(created);
    return created;
  };
  const collect = (bootstrap) => {
    assert.equal(bootstrap, store.length === 0);
    return { summary: "grid", tables: grid({ web: column(failure) }), history: {} };
  };
  publish(store, collect, save);
  assert.equal(store.length, 2);
  assert.match(store[1].body, /issues\/1\)/);
  store[1].state = "closed";
  publish(store, collect, save);
  assert.equal(store.length, 2);
  assert.equal(store[1].state, "open");
});

test("the grid's report stays closed, so nobody is offered it as work, and a failing case's issue stays open", () => {
  const store = [];
  const call = (...args) => {
    const fields = Object.fromEntries(args.filter((arg) => /^(title|body|state)=/.test(arg)).map((arg) => [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)]));
    if (args[1] === "POST") {
      store.push({ number: store.length + 1, ...fields, state: "open" });
      return store.at(-1);
    }
    return Object.assign(store.find((issue) => args[2].endsWith(`/issues/${issue.number}`)), fields);
  };
  const run = () => publish(store, () => ({ summary: "", tables: grid({ web: column(failure) }), history: {} }), (number, title, body, state) => writeIssue(number, title, body, state, call));
  run();
  assert.deepEqual(store.map((issue) => issue.state), ["closed", "open"]);
  store[0].state = "open";
  run();
  assert.deepEqual(store.map((issue) => issue.state), ["closed", "open"]);
});

test("a fault from a partially unread run names its kit repository, run and commit", () => {
  const run = { headSha: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", url: "https://github.com/ourostack/ouro-ui-apple/actions/runs/2" };
  const jobs = [{ name: "browser 1", conclusion: "failure", databaseId: 1 }, { name: "browser 2", conclusion: "success", databaseId: 2 }];
  const from = { runs: () => [run], jobs: () => jobs, log: (_kit, job) => job.databaseId === 1 ? failure : null };
  const saved = [];
  publish([], () => ({ summary: "", tables: grid({ apple: readCurrent(from, {}, /^browser/, parseBehaviour) }), history: {} }),
    (_number, title, body) => { saved.push({ title, body }); return { number: saved.length }; });
  assert.equal(saved.length, 2);
  assert.match(saved[1].body, /https:\/\/github\.com\/ourostack\/ouro-ui-apple\b/);
  assert.ok(saved[1].body.includes(run.url));
  assert.ok(saved[1].body.includes(run.headSha));
  assert.match(saved[1].title, /apple/);
});

test("the monitor publishes Apple failures from either job with the failing job's run", () => {
  const kit = kits.find((entry) => entry.kit === "apple");
  const phone = "Gallery UI shard 4 of 4 on iPhone (free macos-26, Xcode 26)";
  const mac = "Build, test, DocC and gallery";
  const names = ["sheet/escape-closes-it", "sheet/drag-scrollable-body-closes-it"];
  const groups = [{ kind: "Behaviour", names, shown: [kit], pattern: () => behaviourJobs.apple, parse: (_kit, log) => parseBehaviour(log) }];
  for (const failing of ["mac", "phone"]) {
    const runs = [{ headSha: "bbbbbbbb", url: "run/2", conclusion: "success" }, { headSha: "aaaaaaaa", url: "run/1", conclusion: "failure" }];
    const source = {
      runs: () => runs,
      jobs: (_kit, run) => run === runs[0] ? [
        { name: mac, conclusion: failing === "mac" ? "failure" : "success", log: `behaviour sheet/escape-closes-it: ${failing === "mac" ? "FAIL" : "pass"}` },
        { name: phone, conclusion: "skipped" },
        ...[1, 2, 3].map((shard) => ({ name: `Gallery UI shard ${shard} of 4 on iPhone`, conclusion: "success", log: "" })),
      ] : [{ name: phone, conclusion: failing === "phone" ? "failure" : "success", log: `behaviour sheet/drag-scrollable-body-closes-it: ${failing === "phone" ? "FAIL" : "pass"}` }],
      log: (_kit, job) => job.log,
    };
    const { tables } = collectResults(groups, { apple: source }, { apple: [] }, false);
    const saved = [];
    publish([], () => ({ summary: "", tables, history: {} }), (_number, title, body) => { saved.push({ title, body }); return { number: saved.length }; });
    assert.equal(saved.length, 2);
    assert.match(render(tables), failing === "mac" ? /\| sheet\/escape-closes-it \| FAIL \|/ : /\| sheet\/drag-scrollable-body-closes-it \| FAIL \|/);
    assert.match(saved[1].body, failing === "mac" ? /Run: run\/2\nCommit: `bbbbbbbb`/ : /Run: run\/1\nCommit: `aaaaaaaa`/);
  }
});

test("the monitor displays an unread or unfinished iPhone job as unread, not pass or missing", () => {
  const kit = kits.find((entry) => entry.kit === "apple");
  const names = ["sheet/drag-scrollable-body-closes-it"];
  const groups = [{ kind: "Behaviour", names, shown: [kit], pattern: () => behaviourJobs.apple, parse: (_kit, log) => parseBehaviour(log) }];
  for (const conclusion of ["success", "cancelled", "in_progress", "timed_out"]) {
    const source = {
      runs: () => [{ headSha: "bbbbbbbb", url: "run/2", conclusion: "failure" }],
      jobs: () => [{ name: "Build, test, DocC and gallery", conclusion: "success" }, { name: "Gallery UI shard 1 of 1 on iPhone", conclusion }],
      log: (_kit, job) => job.name.startsWith("Gallery") ? null : "behaviour sheet/drag-scrollable-body-closes-it: pass",
    };
    const { tables } = collectResults(groups, { apple: source }, { apple: [] }, false);
    assert.match(render(tables), /\| sheet\/drag-scrollable-body-closes-it \| unread \|/);
    assert.deepEqual(decide(tables, { Behaviour: { apple: names } }).faults, []);
  }
});

test("the Apple monitor keeps older passes when the newest Mac job failed before tests", () => {
  const kit = kits.find((entry) => entry.kit === "apple");
  const runs = [
    { databaseId: 2, headSha: "bbbbbbbb", conclusion: "failure", url: "run/2", jobs: [
      { name: "Build, test, DocC and gallery", conclusion: "failure", log: "Not run: this main run had already failed" },
    ] },
    { databaseId: 1, headSha: "aaaaaaaa", conclusion: "success", url: "run/1", jobs: [
      { name: "Build, test, DocC and gallery", conclusion: "success", log: "behaviour button/press: pass" },
      { name: "Gallery UI shard 1 of 1 on iPhone", conclusion: "success", log: "" },
    ] },
  ];
  const from = source((_run, verb, ...args) => verb === "list" ? runs : {
    jobs: runs.find((run) => String(run.databaseId) === args[0]).jobs.map((job, i) => ({ ...job, databaseId: `${args[0]}/${i}` })),
  }, (_repo, id) => {
    const [run, index] = id.split("/");
    return runs.find((entry) => String(entry.databaseId) === run).jobs[Number(index)].log;
  });
  const groups = [{ kind: "Behaviour", names: ["button/press"], shown: [kit], pattern: () => behaviourJobs.apple, parse: (_kit, log) => parseBehaviour(log) }];
  const { tables } = collectResults(groups, { apple: from }, { apple: [] }, false);
  assert.equal(tables[0].columns.apple.read, true);
  assert.equal(tables[0].columns.apple.commit, "aaaaaaaa");
  assert.match(render(tables), /\| Commit \| aaaaaaa \|[\s\S]*\| button\/press \| pass \|/);
  assert.deepEqual(decide(tables, { Behaviour: { apple: ["button/press"] } }).faults, []);
});

for (const [description, conclusion, jobs] of [
  ["waiting", "", []],
  ["in-progress", "", [{ name: "Build, test, DocC and gallery", conclusion: "success", log: "behaviour sheet/escape-closes-it: FAIL" }]],
  ["cancelled without jobs", "cancelled", []],
]) test(`the Apple monitor passes over a ${description} run and shows the last finished results`, () => {
  const kit = kits.find((entry) => entry.kit === "apple");
  const names = ["sheet/escape-closes-it", "sheet/drag-scrollable-body-closes-it"];
  const runs = [
    { databaseId: 2, headSha: "bbbbbbbb", conclusion, url: "run/2", jobs },
    { databaseId: 1, headSha: "aaaaaaaa", conclusion: "success", url: "run/1", jobs: [
      { name: "Build, test, DocC and gallery", conclusion: "success", log: "behaviour sheet/escape-closes-it: pass" },
      { name: "Gallery UI shard 1 of 1 on iPhone", conclusion: "success", log: "behaviour sheet/drag-scrollable-body-closes-it: pass" },
    ] },
  ];
  const from = source((_run, verb, ...args) => verb === "list" ? runs : {
    jobs: runs.find((run) => String(run.databaseId) === args[0]).jobs.map((job, i) => ({ ...job, databaseId: `${args[0]}/${i}` })),
  }, (_repo, id) => {
    const [run, index] = id.split("/");
    return runs.find((entry) => String(entry.databaseId) === run).jobs[Number(index)].log;
  });
  const groups = [{ kind: "Behaviour", names, shown: [kit], pattern: () => behaviourJobs.apple, parse: (_kit, log) => parseBehaviour(log) }];
  const { tables } = collectResults(groups, { apple: from }, { apple: [] }, false);
  assert.equal(tables[0].columns.apple.commit, "aaaaaaaa");
  assert.equal(tables[0].columns.apple.url, "run/1");
  assert.match(render(tables), /\| Commit \| aaaaaaa \|[\s\S]*\| sheet\/drag-scrollable-body-closes-it \| pass \|[\s\S]*\| sheet\/escape-closes-it \| pass \|/);
  assert.deepEqual(decide(tables, {}).faults, []);
});

test("an unread first run retries history before deciding whether a case disappeared", () => {
  const store = [];
  const save = (number, title, body) => {
    const issue = store.find((item) => item.number === number);
    if (issue) { issue.body = body; return issue; }
    const created = { number: store.length + 1, title, body, state: "open" };
    store.push(created);
    return created;
  };
  publish(store, () => ({ summary: "", tables: grid({ web: { read: false, reason: "HTTP 403" } }), history: {} }), save);
  assert.equal(store.length, 1);
  publish(store, (bootstrap) => {
    assert.equal(bootstrap, true);
    return { summary: "", tables: grid({ web: column("behaviour switch/toggle: pass") }), history: { behaviour: { web: ["button/press", "switch/toggle"] } } };
  }, save);
  assert.equal(store.length, 2);
  assert.match(store[1].body, /button\/press.*missing/);
});

test("the grid workflow runs on a hosted Linux schedule with serialized issue writes", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/cross-kit.yml", import.meta.url), "utf8");
  assert.match(workflow, /schedule:\s+- cron:/);
  assert.match(workflow, /runs-on: ubuntu-latest/);
  assert.match(workflow, /group: cross-kit-grid/);
  assert.match(workflow, /issues: write/);
  assert.match(workflow, /node scripts\/cross-kit\/monitor\.mjs/);
  assert.match(workflow, /report:\s*\n\s*needs: grid\s*\n\s*if: .*needs\.grid\.result == 'failure'/);
  const report = workflow.slice(workflow.indexOf("\n  report:"));
  assert.match(report, /timeout-minutes:/);
  assert.doesNotMatch(report, /actions\/checkout|monitor\.mjs/);
  assert.match(report, /cross-kit-fault/);
});

test("a broken grid opens or reopens one monitoring issue", () => {
  const store = [];
  const save = (number, title, body, state) => {
    const issue = store.find((item) => item.number === number);
    if (issue) { issue.body = body; if (state) issue.state = state; return issue; }
    const created = { number: 1, title, body, state: "open" };
    store.push(created);
    return created;
  };
  reportFailure(store, save, "https://github.com/ourostack/ouro-ui/actions/runs/1");
  store[0].state = "closed";
  reportFailure(store, save, "https://github.com/ourostack/ouro-ui/actions/runs/2");
  assert.equal(store.length, 1);
  assert.equal(store[0].state, "open");
  assert.match(store[0].body, /runs\/2/);
});

test("only workflow-created issues can supply the grid history and fault markers", () => {
  const bot = { number: 1, user: { login: "github-actions[bot]" } };
  const person = { number: 2, user: { login: "someone" } };
  const pull = { number: 3, user: { login: "github-actions[bot]" }, pull_request: {} };
  assert.deepEqual(monitorIssues([[bot, person], [pull]]), [bot]);
});

test("the scheduled grid lists a case of every spec the table lists, Sheet's included, and opens an issue for one that fails", () => {
  const core = scratchDir("cross-kit-monitor");
  const cards = join(core, "standard/hx/a2ui/conformance/cases");
  const specs = join(core, "standard/hx/components");
  for (const dir of [cards, specs]) mkdirSync(dir, { recursive: true });
  for (const spec of new Set([...componentSpecs, ...behaviourSpecs])) {
    writeFileSync(join(specs, `${spec}.spec.json`), JSON.stringify({ cases: [{ id: "drawn" }], behaviour: [{ id: "used" }] }));
  }
  const logs = { android: "| sheet/drawn | pass |\nbehaviour sheet/used: FAIL: did not close" };
  const sources = Object.fromEntries(kits.map(({ kit }) => [kit, {
    runs: () => [{ headSha: "abc123456789", url: "run/1", conclusion: "success" }],
    jobs: () => [
      { name: { web: "browser (1/18)", apple: "Build, test, DocC and gallery", windows: "windows", android: "build" }[kit], conclusion: "success" },
      ...(kit === "apple" ? [{ name: "Gallery UI shard 1 of 1 on iPhone", conclusion: "success" }] : []),
    ],
    log: () => logs[kit] ?? "",
  }]));
  const saved = [];
  publish([], (bootstrap) => ({ summary: "", ...collectResults(gridGroups(core), sources, Object.fromEntries(kits.map(({ kit }) => [kit, []])), bootstrap) }), (number, title, body) => {
    saved.push({ title, body });
    return { number: 1 };
  });
  for (const spec of componentSpecs) assert.match(saved[0].body, new RegExp(`^\\| ${spec}/drawn \\|`, "m"));
  for (const spec of behaviourSpecs) assert.match(saved[0].body, new RegExp(`^\\| ${spec}/used \\|`, "m"));
  assert.match(saved[0].body, /^\| sheet\/used \| - \| - \| - \| FAIL \|$/m);
  assert.deepEqual(saved.slice(1).map(({ title }) => title), ["Cross-kit: android Behaviour sheet/used"]);
});
