import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { StallReporter, browserPageSources, browserStateText, effectiveStallOptions, holdText, pageLossText, pageStateText, readPageStates, readStack, slowTestText, stackText, stallReport } from "./stall-reporter.mts";

const options = { warnAfter: 120_000, failAfter: 300_000 };
const now = 1_000_000_000;

test("stallReport says ok, with no text, while tests keep finishing", () => {
  const report = stallReport([{ project: "ouro-chromium (chromium)", file: "a.test.tsx", name: "A > b", startedAt: now - 60_000 }], now - 5_000, now, options);
  assert.deepEqual(report, { level: "ok", text: "" });
});

test("stallReport says ok just under the warning threshold", () => {
  assert.equal(stallReport([], now - 119_999, now, options).level, "ok");
});

test("stallReport names each test in flight, with its project, file, name and running time", () => {
  const inFlight = [
    { project: "ouro-chromium (chromium)", file: "registry/ouro/components/ouro/dialog/dialog.test.tsx", name: "Dialog > closes on Escape", startedAt: now - 130_000 },
    { project: "ouro-webkit (webkit)", file: "test/stories.test.tsx", name: "stories > Button > default", startedAt: now - 45_000 },
  ];
  const report = stallReport(inFlight, now - 125_000, now, options);
  assert.equal(report.level, "warn");
  assert.equal(
    report.text,
    "[ouro-ui] Vitest has had no test finish for 2 min. In flight: ouro-chromium (chromium) registry/ouro/components/ouro/dialog/dialog.test.tsx > Dialog > closes on Escape (running 2m 10s); ouro-webkit (webkit) test/stories.test.tsx > stories > Button > default (running 45s).",
  );
});

test("stallReport says a file with no test running is in its setup, hooks or teardown", () => {
  const inFlight = [{ project: "ouro-touch (chromium)", file: "test/x.test.tsx", name: null, startedAt: now - 130_000 }];
  assert.match(stallReport(inFlight, now - 125_000, now, options).text, /In flight: ouro-touch \(chromium\) test\/x\.test\.tsx > \(no test running: its setup, hooks or teardown\) \(running 2m 10s\)\.$/);
});

test("stallReport says the run is between files or in teardown when nothing is in flight", () => {
  assert.equal(stallReport([], now - 125_000, now, options).text, "[ouro-ui] Vitest has had no test finish for 2 min. No test in flight: the run is between files or in teardown.");
});

test("stallReport stalls at the failure threshold, heading the list it names", () => {
  const inFlight = [{ project: "ouro-chromium (chromium)", file: "test/a.test.tsx", name: "A > hangs", startedAt: now - 300_000 }];
  const report = stallReport(inFlight, now - 300_000, now, options);
  assert.equal(report.level, "fail");
  assert.equal(
    report.text,
    "[ouro-ui] Vitest stalled for 5 min; failing the run so the shard names what hung. In flight: ouro-chromium (chromium) test/a.test.tsx > A > hangs (running 5m 0s).",
  );
});

test("stallReport takes both thresholds in milliseconds, shown in seconds when they are not whole minutes", () => {
  const short = { warnAfter: 10_000, failAfter: 20_000 };
  assert.equal(stallReport([], now - 10_000, now, short).text, "[ouro-ui] Vitest has had no test finish for 10 s. No test in flight: the run is between files or in teardown.");
  assert.match(stallReport([], now - 20_000, now, short).text, /^\[ouro-ui\] Vitest stalled for 20 s; /);
});

test("stallReport names a file still loading, one loaded and waiting to start, and one in a module hook", () => {
  const inFlight = [
    { project: "ouro-webkit (webkit)", file: "test/b.test.tsx", name: null, startedAt: now - 300_000, phase: "collecting" },
    { project: "ouro-webkit (webkit)", file: "test/c.test.tsx", name: null, startedAt: now - 20_000, phase: "waiting" },
    { project: "ouro-webkit (webkit)", file: "test/d.test.tsx", name: null, startedAt: now - 90_000, phase: "running", hook: "afterAll of \"Dialog\"" },
    { project: "ouro-webkit (webkit)", file: "test/e.test.tsx", name: null, startedAt: now - 30_000, phase: "running", hook: "beforeAll" },
  ];
  assert.equal(
    stallReport(inFlight, now - 300_000, now, options).text,
    '[ouro-ui] Vitest stalled for 5 min; failing the run so the shard names what hung. In flight: ouro-webkit (webkit) test/b.test.tsx (loading its module for 5m 0s); ouro-webkit (webkit) test/c.test.tsx (loaded, not started for 20s); ouro-webkit (webkit) test/d.test.tsx (in afterAll of "Dialog": its teardown, for 1m 30s); ouro-webkit (webkit) test/e.test.tsx (in beforeAll: its setup, for 30s).',
  );
});

test("stallReport names the files no worker has started, and how many files have finished", () => {
  const pending = { notStarted: [{ project: "ouro-chromium (chromium)", file: "test/x.test.tsx" }, { project: "ouro-webkit (webkit)", file: "test/x.test.tsx" }], finished: 40, total: 43 };
  const inFlight = [{ project: "ouro-chromium (chromium)", file: "test/a.test.tsx", name: "A > hangs", startedAt: now - 300_000 }];
  assert.equal(
    stallReport(inFlight, now - 300_000, now, options, pending).text,
    "[ouro-ui] Vitest stalled for 5 min; failing the run so the shard names what hung. In flight: ouro-chromium (chromium) test/a.test.tsx > A > hangs (running 5m 0s). Not started: ouro-chromium (chromium) test/x.test.tsx; ouro-webkit (webkit) test/x.test.tsx. Finished 40 of 43 files.",
  );
});

test("stallReport lists at most twelve files not started, and says how many more there are", () => {
  const notStarted = Array.from({ length: 14 }, (_, index) => ({ project: "ouro-chromium (chromium)", file: `test/f${index}.test.tsx` }));
  const text = stallReport([], now - 125_000, now, options, { notStarted, finished: 0, total: 14 }).text;
  assert.match(text, /Not started: ouro-chromium \(chromium\) test\/f0\.test\.tsx; .* ouro-chromium \(chromium\) test\/f11\.test\.tsx; and 2 more\. Finished 0 of 14 files\.$/);
  assert.doesNotMatch(text, /f12\.test\.tsx/);
});

test("stallReport names a file with no project without a stray space", () => {
  const inFlight = [{ project: "", file: "test/b.test.tsx", name: null, startedAt: now - 130_000, phase: "collecting" }];
  assert.equal(
    stallReport(inFlight, now - 125_000, now, options).text,
    "[ouro-ui] Vitest has had no test finish for 2 min. In flight: test/b.test.tsx (loading its module for 2m 10s).",
  );
});

test("effectiveStallOptions leaves both thresholds alone when the budget is unlimited, as local runs leave it", () => {
  assert.deepEqual(effectiveStallOptions(options, 10 * 60_000, Infinity, 8_000), options);
});

test("effectiveStallOptions leaves both thresholds alone while the budget still has more than the configured fail threshold left", () => {
  // Ten minutes elapsed of a thirty-minute budget: twenty minutes remain, well over the five-minute failAfter.
  assert.deepEqual(effectiveStallOptions(options, 10 * 60_000, 30 * 60_000, 8_000), options);
});

test("effectiveStallOptions tightens failAfter so the fail path still finishes before a late stall meets the step's own deadline", () => {
  // The incident this guards: a fifteen-minute step (run 45029884851's Browser tests), ten minutes seven seconds in
  // when the stall begins, leaves under five minutes before the step's own hard timeout fires with no test named.
  const elapsedMs = 10 * 60_000 + 7_000;
  const budgetMs = 15 * 60_000;
  const diagnosticMs = 8_000;
  const { failAfter, warnAfter } = effectiveStallOptions(options, elapsedMs, budgetMs, diagnosticMs);
  assert.ok(failAfter < options.failAfter, "failAfter should tighten below the configured five minutes");
  // The remaining budget, minus the diagnostic and the fail exit's own margin, is what failAfter may use.
  const remaining = budgetMs - elapsedMs;
  assert.ok(failAfter <= remaining - diagnosticMs, "failAfter must still leave room for the page diagnostic");
  assert.ok(elapsedMs + failAfter + diagnosticMs < budgetMs, "the fail path should finish before the step's own deadline, with margin to spare");
  assert.ok(warnAfter < failAfter, "warnAfter should still head failAfter so the warn line appears first");
});

test("effectiveStallOptions never tightens failAfter to zero or less, even with no budget left", () => {
  const { failAfter } = effectiveStallOptions(options, 20 * 60_000, 15 * 60_000, 8_000);
  assert.ok(failAfter > 0, "a stall this late should still get a real, if short, fail threshold");
});

/** The stall text the reporter writes once a fake run has stalled, from the events `feed` sends it. */
async function stallTextFor(feed) {
  const writes = [];
  const write = process.stderr.write;
  process.stderr.write = (chunk) => {
    writes.push(String(chunk));
    return true;
  };
  const reporter = new StallReporter({ warnAfter: 1, failAfter: 1e9, intervalMs: 5 });
  try {
    reporter.onInit({ config: { root: "/repo" } });
    feed(reporter);
    await sleep(40);
  } finally {
    reporter.onTestRunEnd();
    process.stderr.write = write;
  }
  return writes.join("");
}

const project = { name: "ouro-chromium (chromium)" };
const moduleOf = (file) => ({ type: "module", project, moduleId: `/repo/${file}` });
const specOf = (file) => ({ project, moduleId: `/repo/${file}` });

test("StallReporter names a file that is still loading, and the files no worker has started", async () => {
  const text = await stallTextFor((reporter) => {
    reporter.onTestRunStart([specOf("a.test.tsx"), specOf("b.test.tsx"), specOf("c.test.tsx")]);
    reporter.onTestModuleQueued(moduleOf("a.test.tsx"));
  });
  assert.match(text, /^\[ouro-ui\] Vitest has had no test finish for .*In flight: ouro-chromium \(chromium\) a\.test\.tsx \(loading its module for \d+s\)\. Not started: ouro-chromium \(chromium\) b\.test\.tsx; ouro-chromium \(chromium\) c\.test\.tsx\. Finished 0 of 3 files\.\n$/);
});

test("StallReporter follows a file through its phases, its suite's hook, its module's teardown, and finishes it", async () => {
  const suite = { type: "suite", name: "Dialog", module: moduleOf("a.test.tsx") };
  const text = await stallTextFor((reporter) => {
    reporter.onTestRunStart([specOf("a.test.tsx"), specOf("b.test.tsx")]);
    reporter.onTestModuleQueued(moduleOf("a.test.tsx"));
    reporter.onTestModuleCollected(moduleOf("a.test.tsx"));
    reporter.onTestModuleStart(moduleOf("a.test.tsx"));
    reporter.onHookStart({ name: "beforeAll", entity: suite });
    reporter.onHookEnd({ name: "beforeAll", entity: suite });
    reporter.onHookStart({ name: "afterAll", entity: moduleOf("a.test.tsx") });
    reporter.onTestModuleEnd(moduleOf("a.test.tsx"));
    reporter.onTestModuleQueued(moduleOf("b.test.tsx"));
  });
  assert.match(text, /In flight: ouro-chromium \(chromium\) b\.test\.tsx \(loading its module for \d+s\)\. Finished 1 of 2 files\.\n$/);
});

test("StallReporter names a module's afterAll as its teardown while its tests have finished", async () => {
  const text = await stallTextFor((reporter) => {
    reporter.onTestRunStart([specOf("a.test.tsx")]);
    reporter.onTestModuleQueued(moduleOf("a.test.tsx"));
    reporter.onTestModuleCollected(moduleOf("a.test.tsx"));
    reporter.onTestModuleStart(moduleOf("a.test.tsx"));
    reporter.onHookStart({ name: "afterAll", entity: moduleOf("a.test.tsx") });
  });
  assert.match(text, /In flight: ouro-chromium \(chromium\) a\.test\.tsx \(in afterAll: its teardown, for \d+s\)\. Finished 0 of 1 files\.\n$/);
});

test("StallReporter says the run is in teardown when every file has started and none is in flight", async () => {
  const text = await stallTextFor((reporter) => {
    reporter.onTestRunStart([specOf("a.test.tsx")]);
    reporter.onTestModuleQueued(moduleOf("a.test.tsx"));
    reporter.onTestModuleStart(moduleOf("a.test.tsx"));
    reporter.onTestModuleEnd(moduleOf("a.test.tsx"));
  });
  assert.match(text, /^\[ouro-ui\] Vitest has had no test finish for .*No test in flight: the run is between files or in teardown\. Finished 1 of 1 files\.\n$/);
});

test("slowTestText names a test that has run for half its timeout, with the longest hold on Node's event loop", () => {
  const entry = { project: "ouro-chromium (chromium)", file: "registry/ouro/components/ouro/composer/composer.test.tsx", name: "Composer > grows" };
  assert.equal(
    slowTestText(entry, 7_600, 15_000, 9_100),
    "[ouro-ui] Vitest: ouro-chromium (chromium) registry/ouro/components/ouro/composer/composer.test.tsx > Composer > grows has run for 7s of its 15 s timeout. Node's event loop was held up for 9s while it ran, so an answer from Node may have waited behind it. The reporter cannot see the browser command a test awaits; a timeout names it.",
  );
});

test("slowTestText says Node was not held up when no hold reached 50 ms, and shows short spans in milliseconds", () => {
  assert.equal(
    slowTestText({ project: "", file: "test/a.test.tsx", name: "A > b" }, 480, 1_000, 0),
    "[ouro-ui] Vitest: test/a.test.tsx > A > b has run for 480 ms of its 1 s timeout. Node's event loop was not held up for 50 ms or more while it ran, so the wait is not in Node. The reporter cannot see the browser command a test awaits; a timeout names it.",
  );
});

test("slowTestText names a heavy neighbour sharing the event loop when Node was held up", () => {
  const entry = { project: "ouro-webkit (webkit)", file: "registry/ouro/components/ouro/command/command.test.tsx", name: "Command > forgives one slip" };
  const inFlight = [
    { project: "ouro-webkit (webkit)", file: "registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx", name: "lays out a conversation of many mosaics quickly in WebKit", startedAt: now - 10_000 },
  ];
  assert.equal(
    slowTestText(entry, 9_000, 15_000, 337, inFlight, now),
    "[ouro-ui] Vitest: ouro-webkit (webkit) registry/ouro/components/ouro/command/command.test.tsx > Command > forgives one slip has run for 9s of its 15 s timeout. Node's event loop was held up for 337 ms while it ran, so an answer from Node may have waited behind it. Sharing the event loop: ouro-webkit (webkit) registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx > lays out a conversation of many mosaics quickly in WebKit (running 10s). The reporter cannot see the browser command a test awaits; a timeout names it.",
  );
});

test("slowTestText names no neighbour when none was in flight, or when Node was not held up", () => {
  const entry = { project: "", file: "test/a.test.tsx", name: "A > b" };
  const inFlight = [{ project: "", file: "test/c.test.tsx", name: "C > d", startedAt: now - 1_000 }];
  assert.equal(slowTestText(entry, 7_600, 15_000, 100, [], now), slowTestText(entry, 7_600, 15_000, 100));
  assert.doesNotMatch(slowTestText(entry, 480, 1_000, 0, inFlight, now), /Sharing the event loop/);
});

/** Holds Node's event loop for `ms`, as work in the same process does, so no timer or answer runs meanwhile. */
function holdNode(ms) {
  const end = Date.now() + ms;
  let spins = 0;
  while (Date.now() < end) spins++;
  return spins;
}

/** A test case as Vitest hands it to the reporter: its id, full name, timeout (or the project's), and file. */
const caseOf = (file, name, timeout, projectTimeout = 15_000) => ({
  id: `${file} ${name}`,
  fullName: name,
  module: { moduleId: `/repo/${file}`, project: { name: "ouro-chromium (chromium)", config: { testTimeout: projectTimeout } } },
  options: { timeout },
  result: () => ({ state: "passed" }),
});

test("StallReporter leaves bounded subset evidence before an interruption while short cases keep finishing", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval"] });
  const lines = [];
  t.mock.method(process.stderr, "write", (line) => { lines.push(line); return true; });
  const reporter = new StallReporter({
    pages: () => assert.fail("progress must not inspect pages"),
    exit: () => assert.fail("progress must not decide the run"),
  });
  reporter.onInit({ config: { root: "/repo" } });
  const previous = process.env.GITHUB_JOB;
  t.after(() => {
    if (previous === undefined) delete process.env.GITHUB_JOB;
    else process.env.GITHUB_JOB = previous;
  });
  for (const job of ["browser", "subsets"]) {
    process.env.GITHUB_JOB = job;
    reporter.onTestRunStart([specOf("slow.test.ts"), specOf("busy.test.ts"), specOf("pending.test.ts")]);
    reporter.onTestModuleQueued(moduleOf("slow.test.ts"));
    for (let i = 0; i < 30; i++) t.mock.timers.tick(1_000);
    assert.deepEqual(lines, [], "no progress snapshot before a case finishes");
    reporter.onTestModuleStart(moduleOf("busy.test.ts"));
    const finish = caseOf("busy.test.ts", "quick", 15_000);
    for (let i = 0; i < 10; i++) reporter.onTestCaseReady(caseOf("busy.test.ts", `case ${i}\n::error::##[error]${"x".repeat(500)}`, 300_000));
    for (let i = 0; i < 60; i++) {
      reporter.onTestCaseReady(finish);
      reporter.onTestCaseResult(finish);
      t.mock.timers.tick(1_000);
    }
    if (job === "browser") {
      assert.deepEqual(lines, []);
      reporter.onTestRunEnd();
    }
  }
  // The interrupted subset never sends onTestRunEnd.
  assert.equal(lines.length, 2);
  for (const line of lines) {
    assert.match(line, /slow\.test\.ts.*loading its module/);
    assert.match(line, /busy\.test\.ts > case 0/);
    assert.match(line, /8 more/);
    assert.match(line, /1 not started/);
    assert.doesNotMatch(line.slice(0, -1), /quick|::|##\[|\p{Cc}/u);
    assert.ok(line.length <= 1024);
  }
});

test("StallReporter records the reported failure before the run ends, without guessing from duration", (t) => {
  const reporter = new StallReporter();
  reporter.onInit({ config: { root: "/repo" } });
  const lines = [];
  t.mock.method(process.stderr, "write", (line) => { lines.push(line); return true; });
  const finish = (state, errors) => {
    const item = {
      ...caseOf("axe.test.ts", "audit > restores scroll"),
      result: () => ({ state, errors }),
      diagnostic: () => ({ duration: 16_727 }),
    };
    reporter.onTestCaseReady(item);
    reporter.onTestCaseResult(item);
  };
  const timeout = { name: "Error", message: "Test timed out in 15000ms while waiting for type \"private input\".\nMore details" };
  finish("passed", [timeout]);
  finish("skipped");
  assert.deepEqual(lines, []);
  finish("failed", [timeout]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /ouro-chromium \(chromium\) axe\.test\.ts > audit > restores scroll/);
  assert.match(lines[0], /16727 ms/);
  assert.match(lines[0], /Test timed out in 15000ms/);
  assert.doesNotMatch(lines[0], /private input|More details/);
  finish("failed", [{ name: "AssertionError", message: "expected private value to be 300", stack: "private stack", diff: "private diff" }]);
  assert.equal(lines.length, 2);
  assert.match(lines[1], /AssertionError/);
  assert.doesNotMatch(lines[1], /timed out|private/);
});

test("StallReporter bounds failure evidence to one safe line even without a usable error", (t) => {
  const reporter = new StallReporter();
  reporter.onInit({ config: { root: "/repo" } });
  const lines = [];
  t.mock.method(process.stderr, "write", (line) => { lines.push(line); return true; });
  for (const errors of [[], [{ name: "private name", message: "private message" }]]) {
    reporter.onTestCaseResult({
      ...caseOf("case.test.ts", `case\r\n::error::\x1b[31m##[error]${"x".repeat(2000)}`),
      result: () => ({ state: "failed", errors }),
      diagnostic: () => undefined,
    });
  }
  assert.equal(lines.length, 2);
  assert.match(lines[0], /no error reported/);
  assert.match(lines[1], /other error/);
  for (const line of lines) {
    assert.ok(line.length <= 512);
    assert.match(line, /^\[ouro-ui\] Vitest: .*case\.test\.ts.*\n$/);
    assert.doesNotMatch(line.slice(0, -1), /private|::error::|##\[|\p{Cc}/u);
  }
});

test("StallReporter names a test that has run for half its timeout once, and the hold on Node's event loop while it ran", async () => {
  const text = await stallTextFor((reporter) => {
    reporter.onTestRunStart([specOf("a.test.tsx")]);
    reporter.onTestCaseReady(caseOf("a.test.tsx", "A > slow", 100));
    holdNode(120);
  });
  const named = text.split("\n").filter((line) => line.includes("has run for"));
  assert.equal(named.length, 1);
  assert.match(named[0], /^\[ouro-ui\] Vitest: ouro-chromium \(chromium\) a\.test\.tsx > A > slow has run for \d+ ms of its 100 ms timeout\. Node's event loop was held up for \d+ ms while it ran/);
});

test("StallReporter takes a test's timeout from its project when the test sets none", async () => {
  const text = await stallTextFor((reporter) => {
    reporter.onTestRunStart([specOf("a.test.tsx")]);
    reporter.onTestCaseReady(caseOf("a.test.tsx", "A > default", undefined, 100));
    holdNode(80);
  });
  assert.match(text, /has run for \d+ ms of its 100 ms timeout/);
});

test("StallReporter does not name a test that finishes before half its timeout", async () => {
  const text = await stallTextFor((reporter) => {
    reporter.onTestRunStart([specOf("a.test.tsx")]);
    const testCase = caseOf("a.test.tsx", "A > quick", 60_000);
    reporter.onTestCaseReady(testCase);
    reporter.onTestCaseResult(testCase);
  });
  assert.doesNotMatch(text, /has run for/);
});

test("holdText names a hold and each test in flight with its running time, or says none is", () => {
  const inFlight = [{ project: "ouro-chromium (chromium)", file: "registry/ouro/components/ouro/composer/composer.test.tsx", name: "Composer > grows", startedAt: now - 20_000 }];
  assert.equal(
    holdText(20_100, inFlight, now),
    "[ouro-ui] Vitest: Node's event loop was held up for 20s, and a browser command answered in that time waited behind it. In flight: ouro-chromium (chromium) registry/ouro/components/ouro/composer/composer.test.tsx > Composer > grows (running 20s).",
  );
  assert.equal(
    holdText(1_200, [], now),
    "[ouro-ui] Vitest: Node's event loop was held up for 1s, and a browser command answered in that time waited behind it. No test in flight.",
  );
});

const crash = { code: "VITEST_BROWSER_CONNECTION_CLOSED", message: "The webkit page crashed while running tests. This can happen if the browser ran out of memory." };
const at = Date.parse("2026-12-28T02:54:50Z");
const memory = { leastFree: 0.5 * 1024 ** 3, leastAt: at + 8_000, total: 16 * 1024 ** 3 };

test("pageLossText names what the crashed page's browser last reported running, what never started there, and when memory was lowest (#865)", () => {
  const inFlight = [
    { project: "ouro-webkit (webkit)", file: "test/a.test.tsx", name: "A > scrolls", startedAt: at },
    { project: "ouro-chromium (chromium)", file: "test/b.test.tsx", name: "B > opens", startedAt: at },
    { project: "ouro-webkit (webkit)", file: "test/c.test.tsx", name: null, startedAt: at, phase: "collecting" },
    { project: "ouro-webkit (webkit)", file: "test/d.test.tsx", name: null, startedAt: at, phase: "running", lastFinished: "D > closes" },
  ];
  const notStarted = [{ project: "ouro-webkit (webkit)", file: "test/e.test.tsx" }, { project: "ouro-chromium (chromium)", file: "test/e.test.tsx" }];
  assert.equal(
    pageLossText(crash, inFlight, notStarted, memory),
    "[ouro-ui] Vitest: the webkit page crashed. Last reported running there: ouro-webkit (webkit) test/a.test.tsx > A > scrolls (started 02:54:50Z); ouro-webkit (webkit) test/c.test.tsx (loading its module since 02:54:50Z); ouro-webkit (webkit) test/d.test.tsx (no test reported running; last finished: D > closes; the next may have started unreported). Files that never started there: 1. Least memory free during the run: 0.5 of 16.0 GB, at 02:54:58Z.",
  );
});

test("pageLossText for a page lost before its first file says so and counts the files that never started", () => {
  assert.match(pageLossText(crash, [], [{ project: "ouro-webkit (webkit)", file: "test/a.test.tsx" }], memory), /crashed\. It had reported no test or file running\. Files that never started there: 1\. Least/);
});

test("pageLossText finds a closed connection in an error's cause and lists every browser's tests, since it names none", () => {
  const inFlight = [
    { project: "ouro-webkit (webkit)", file: "test/a.test.tsx", name: null, startedAt: at, phase: "running", hook: "beforeAll" },
    { project: "ouro-chromium (chromium)", file: "test/b.test.tsx", name: "B > opens", startedAt: at },
    { project: "ouro-chromium (chromium)", file: "test/c.test.tsx", name: null, startedAt: at, phase: "waiting" },
  ];
  const closed = { message: "Failed to run the test a.", cause: { code: crash.code, message: "[vitest] Browser connection was closed while running tests." } };
  assert.match(
    pageLossText(closed, inFlight, [], memory),
    /a browser page closed while its tests ran\. Last .*a\.test\.tsx \(in beforeAll since 02:54:50Z\); .*B > opens \(started 02:54:50Z\); .*c\.test\.tsx \(loaded, not started\)\. Least/,
  );
});

test("pageLossText says nothing of an error that is not a lost page", () => {
  for (const error of [undefined, null, "crashed", { message: crash.message }, { message: "x", cause: { message: "y" } }]) {
    assert.equal(pageLossText(error, [], [], memory), undefined);
  }
});

test("StallReporter names the test on a crashed page at the run's end, and when memory was lowest (#865)", async (t) => {
  let free = 8 * 1024 ** 3;
  const reporter = new StallReporter({ intervalMs: 5, freeMemory: () => free });
  const lines = [];
  t.mock.method(process.stderr, "write", (line) => { lines.push(String(line)); return true; });
  reporter.onInit({ config: { root: "/repo" } });
  reporter.onTestRunStart([specOf("a.test.tsx")]);
  const item = caseOf("a.test.tsx", "A > scrolls");
  const webkit = { ...item, module: { ...item.module, project: { ...item.module.project, name: "ouro-webkit (webkit)" } } };
  reporter.onTestCaseReady(webkit);
  free = 0.25 * 1024 ** 3;
  await sleep(40);
  free = 8 * 1024 ** 3;
  lines.length = 0;
  reporter.onTestRunEnd([], [{ message: "another error" }, crash]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /the webkit page crashed\. Last reported running there: ouro-webkit \(webkit\) a\.test\.tsx > A > scrolls \(started [\d:]+Z\)\. Least memory free during the run: 0\.3 of [\d.]+ GB, at [\d:]+Z\.\n$/);
});

test("StallReporter names the last finished test of a file whose page crashed between tests (#865)", (t) => {
  const reporter = new StallReporter();
  const lines = [];
  t.mock.method(process.stderr, "write", (line) => { lines.push(String(line)); return true; });
  reporter.onInit({ config: { root: "/repo" } });
  reporter.onTestRunStart([specOf("a.test.tsx")]);
  const item = caseOf("a.test.tsx", "A > scrolls");
  reporter.onTestModuleStart(item.module);
  reporter.onTestCaseReady(item);
  reporter.onTestCaseResult(item);
  reporter.onTestRunEnd([], [{ message: "Failed", cause: { ...crash, message: "closed" } }]);
  assert.match(lines.join(""), /a\.test\.tsx \(no test reported running; last finished: A > scrolls; the next may have started unreported\)/);
});

test("StallReporter names a hold of a second or more as it ends, with the test in flight", async () => {
  const text = await stallTextFor((reporter) => {
    reporter.onTestRunStart([specOf("a.test.tsx")]);
    reporter.onTestCaseReady(caseOf("a.test.tsx", "A > held", 60_000));
    holdNode(1100);
  });
  assert.match(
    text,
    /\[ouro-ui\] Vitest: Node's event loop was held up for 1s, and a browser command answered in that time waited behind it\. In flight: ouro-chromium \(chromium\) a\.test\.tsx > A > held \(running 1s\)\./,
  );
});

const healthy = { fonts: "loaded", loading: [], visible: true, focused: true, frames: true };
const pageLine = (state) => pageStateText({ kind: "read", label: "ouro-chromium (chromium)", path: "/dialog", ...state });

test("pageStateText says a healthy page has its fonts loaded, is visible and focused, and its frames arrive", () => {
  assert.equal(pageLine(healthy), "[ouro-ui] Vitest page ouro-chromium (chromium): fonts loaded, visible, focused, frames arrive, /dialog");
});

test("pageStateText appends the page's scene: its open dialogs, focus holder and running animations", () => {
  assert.equal(
    pageLine({ ...healthy, scene: "test frame: 1 dialog(s) [dialog/dialog/open 512x300], focus on input, 0 running animation(s), 1280px wide" }),
    "[ouro-ui] Vitest page ouro-chromium (chromium): fonts loaded, visible, focused, frames arrive, /dialog; test frame: 1 dialog(s) [dialog/dialog/open 512x300], focus on input, 0 running animation(s), 1280px wide",
  );
});

test("pageStateText names the families of the fonts still loading", () => {
  assert.equal(
    pageLine({ ...healthy, fonts: "loading", loading: ["Geist", "Geist Mono"] }),
    "[ouro-ui] Vitest page ouro-chromium (chromium): fonts loading (Geist, Geist Mono), visible, focused, frames arrive, /dialog",
  );
});

test("pageStateText says a hidden page is hidden and not focused", () => {
  assert.equal(pageLine({ ...healthy, visible: false, focused: false }), "[ouro-ui] Vitest page ouro-chromium (chromium): fonts loaded, hidden, not focused, frames arrive, /dialog");
});

test("pageStateText says a page where no frame arrives in a second has no frame", () => {
  assert.equal(pageLine({ ...healthy, frames: false }), "[ouro-ui] Vitest page ouro-chromium (chromium): fonts loaded, visible, focused, no frame in 1 s, /dialog");
});

test("pageStateText says a page that did not answer in 2 s, and gives its path", () => {
  assert.equal(
    pageStateText({ kind: "unanswered", label: "ouro-chromium (chromium)", path: "/dialog" }),
    "[ouro-ui] Vitest page ouro-chromium (chromium): did not answer in 2 s, /dialog",
  );
});

test("pageStateText says why a project has no page to read, or a page could not be read", () => {
  assert.equal(
    pageStateText({ kind: "note", label: "unit", note: "has no browser, so it has no page to read." }),
    "[ouro-ui] Vitest page unit: has no browser, so it has no page to read.",
  );
});

const fakePage = (path, reading) => ({ url: () => `http://localhost:63315${path}`, evaluate: async () => reading });

test("readPageStates reads a page's own state, with the path of its URL", async () => {
  assert.deepEqual(await readPageStates([{ label: "a", page: fakePage("/dialog?x=1", healthy) }]), [
    { kind: "read", label: "a", path: "/dialog", ...healthy },
  ]);
});

test("readPageStates says a page did not answer when it outlives its deadline, and why no stack or CPU was read", async () => {
  const page = { url: () => "http://localhost:63315/slow", evaluate: () => new Promise(() => {}) };
  assert.deepEqual(await readPageStates([{ label: "b", page }], { deadlineMs: 20 }), [
    { kind: "unanswered", label: "b", path: "/slow", stackNote: "no stack read: the page has no Chrome DevTools session." },
    { kind: "cpuNote", name: "b", note: "the page has no browser to read its renderer CPU from." },
  ]);
});

test("readPageStates says why a page could not be read when reading it fails", async () => {
  const page = { url: () => "http://localhost:63315/", evaluate: () => Promise.reject(new Error("Target closed")) };
  assert.deepEqual(await readPageStates([{ label: "c", page }]), [{ kind: "note", label: "c", note: "could not be read: Target closed" }]);
});

/**
 * A fake page whose DevTools session reports `scripts` when Debugger.enable is sent, and pauses with `callFrames` when
 * Debugger.pause is, unless `pauses` is false. The methods in `fails` throw. Every call the session gets is in `calls`.
 */
function stuckPage({ callFrames = [], scripts = [], pauses = true, fails = [] } = {}) {
  const calls = [];
  const listeners = {};
  const emit = (event, params) => (listeners[event] ?? []).forEach((listener) => listener(params));
  const session = {
    on(event, listener) {
      (listeners[event] ??= []).push(listener);
      return session;
    },
    async send(method) {
      calls.push(method);
      if (fails.includes(method)) throw new Error(`${method} failed`);
      if (method === "Debugger.enable") scripts.forEach((script) => emit("Debugger.scriptParsed", script));
      if (method === "Debugger.pause" && pauses) emit("Debugger.paused", { callFrames });
      return {};
    },
    async detach() {
      calls.push("detach");
    },
  };
  const page = {
    url: () => "http://localhost:63315/dialog",
    evaluate: () => new Promise(() => {}),
    context: () => ({ newCDPSession: async () => session }),
  };
  return { page, calls };
}

test("readPageStates reads the stack of a page that did not answer, after its deadline", async () => {
  const { page } = stuckPage({
    callFrames: [{ functionName: "spin", url: "http://localhost:63315/src/spin.tsx", location: { scriptId: "7", lineNumber: 0, columnNumber: 0 } }],
  });
  assert.deepEqual(await readPageStates([{ label: "d", page }], { deadlineMs: 20, stackDeadlineMs: 20 }), [
    { kind: "unanswered", label: "d", path: "/dialog", stack: ["spin (/src/spin.tsx:1:1)"] },
    { kind: "cpuNote", name: "d", note: "the page has no browser to read its renderer CPU from." },
  ]);
});

test("readStack names the top frames a stuck page is in, first frame first, each with its script's path", async () => {
  const { page } = stuckPage({
    scripts: [{ scriptId: "7", url: "http://localhost:63315/src/spin.tsx?t=1" }],
    callFrames: [
      { functionName: "spin", url: "", location: { scriptId: "7", lineNumber: 11, columnNumber: 4 } },
      { functionName: "", url: "http://localhost:63315/src/run.tsx", location: { scriptId: "8", lineNumber: 2, columnNumber: 8 } },
    ],
  });
  assert.deepEqual(await readStack(page, 20), { stack: ["spin (/src/spin.tsx:12:5)", "(anonymous) (/src/run.tsx:3:9)"] });
});

test("readStack names at most eight frames of a deeper stack, and marks the rest with an ellipsis", async () => {
  const callFrames = Array.from({ length: 10 }, (_, index) => ({
    functionName: `f${index}`,
    url: "http://localhost:63315/a.ts",
    location: { scriptId: "1", lineNumber: index, columnNumber: 0 },
  }));
  const { stack } = await readStack(stuckPage({ callFrames }).page, 20);
  assert.equal(stack.length, 9);
  assert.equal(stack[0], "f0 (/a.ts:1:1)");
  assert.equal(stack.at(-1), "…");
});

test("readStack says the page did not pause either when no pause arrives in time, and does not call it hung or looping", async () => {
  const { page, calls } = stuckPage({ pauses: false });
  assert.deepEqual(await readStack(page, 20), {
    stackNote:
      "the page did not pause in 20 ms either, so it is hung, or looping since before the debugger was on (Chromium pauses a loop only for a debugger enabled before it began).",
  });
  assert.deepEqual(calls, ["Debugger.enable", "Debugger.pause", "Debugger.resume", "Debugger.disable", "detach"]);
});

test("readStack resumes, disables and detaches the page when pausing fails, and when resuming fails too", async () => {
  const { page, calls } = stuckPage({ fails: ["Debugger.pause", "Debugger.resume"] });
  assert.deepEqual(await readStack(page, 20), { stackNote: "no stack read: Debugger.pause failed." });
  assert.deepEqual(calls, ["Debugger.enable", "Debugger.pause", "Debugger.resume", "Debugger.disable", "detach"]);
});

test("readStack says no stack was read when the page has no DevTools session to read it through", async () => {
  const page = { url: () => "http://localhost:63315/", evaluate: () => new Promise(() => {}) };
  assert.deepEqual(await readStack(page, 20), { stackNote: "no stack read: the page has no Chrome DevTools session." });
});

test("readStack says no stack was read when opening a DevTools session throws, as it does in WebKit", async () => {
  const page = {
    url: () => "http://localhost:63315/",
    evaluate: () => new Promise(() => {}),
    context: () => ({ newCDPSession: () => Promise.reject(new Error("Protocol error: not supported by WebKit")) }),
  };
  assert.deepEqual(await readStack(page, 20), { stackNote: "no stack read: no Chrome DevTools session (Protocol error: not supported by WebKit)." });
});

test("stackText names the stack an unanswered page is stuck in, or why none was read", () => {
  assert.equal(
    stackText({ kind: "unanswered", label: "ouro-chromium (chromium)", path: "/dialog", stack: ["spin (/src/spin.tsx:12:5)", "run (/src/run.tsx:3:9)", "…"] }),
    "[ouro-ui] Vitest page ouro-chromium (chromium): stuck in: spin (/src/spin.tsx:12:5) < run (/src/run.tsx:3:9) < …",
  );
  assert.equal(
    stackText({ kind: "unanswered", label: "ouro-webkit (webkit)", path: "/dialog", stackNote: "no stack read: the page has no Chrome DevTools session." }),
    "[ouro-ui] Vitest page ouro-webkit (webkit): no stack read: the page has no Chrome DevTools session.",
  );
});

/**
 * A fake browser whose browser-level session answers each `SystemInfo.getProcessInfo` with the next of `samples`.
 * `opensFail` makes opening the session throw, and `sampleFails` makes each sample throw. `opens` records each open.
 */
function fakeBrowser({ samples = [], opensFail, sampleFails = false, name = "chromium" } = {}) {
  const calls = [];
  const opens = [];
  const session = {
    async send(method) {
      calls.push(method);
      if (sampleFails) throw new Error("SystemInfo.getProcessInfo failed");
      return { processInfo: samples.shift() };
    },
    async detach() {
      calls.push("detach");
    },
  };
  return {
    calls,
    opens,
    browserType: () => ({ name: () => name }),
    newBrowserCDPSession: async () => {
      opens.push(true);
      if (opensFail) throw new Error(opensFail);
      return session;
    },
  };
}

/** A page that never answers, in `browser`. Its own DevTools session cannot open, so only the browser's renderer CPU is read. */
const silentPage = (browser, path) => ({
  url: () => `http://localhost:63315${path}`,
  evaluate: () => new Promise(() => {}),
  context: () => ({ newCDPSession: () => Promise.reject(new Error("no page session")), browser: () => browser }),
});

test("browserStateText names each renderer's CPU over the second, as the stall line does", () => {
  assert.equal(
    browserStateText({ kind: "cpu", name: "chromium", windowMs: 1000, renderers: [{ pid: 123, seconds: 0.98 }, { pid: 456, seconds: 0.01 }] }),
    "[ouro-ui] Vitest browser chromium: renderer CPU in 1 s: pid 123 0.98 s, pid 456 0.01 s",
  );
});

test("browserStateText says a browser with no renderer process has none to read, and says why none was read", () => {
  assert.equal(
    browserStateText({ kind: "cpu", name: "chromium", windowMs: 1000, renderers: [] }),
    "[ouro-ui] Vitest browser chromium: renderer CPU in 1 s: no renderer process.",
  );
  assert.equal(
    browserStateText({ kind: "cpuNote", name: "webkit", note: "no Chrome DevTools session (Protocol error: not supported by WebKit)." }),
    "[ouro-ui] Vitest browser webkit: renderer CPU not read: no Chrome DevTools session (Protocol error: not supported by WebKit).",
  );
});

test("readPageStates reads a busy renderer as using a whole second of CPU in the window", async () => {
  const browser = fakeBrowser({
    samples: [
      [{ type: "renderer", id: 123, cpuTime: 10 }],
      [{ type: "renderer", id: 123, cpuTime: 11 }],
    ],
  });
  const states = await readPageStates([{ label: "busy", page: silentPage(browser, "/busy") }], { deadlineMs: 20, stackDeadlineMs: 20, cpuSampleMs: 20 });
  const cpu = states.find((state) => state.kind === "cpu");
  assert.deepEqual(cpu.renderers, [{ pid: 123, seconds: 1 }]);
  assert.match(browserStateText(cpu), /renderer CPU in \d+ s: pid 123 1\.00 s$/);
  assert.equal(states[0].kind, "unanswered");
});

test("readPageStates reads an idle renderer as using no CPU in the window, and ignores other processes", async () => {
  const browser = fakeBrowser({
    samples: [
      [{ type: "renderer", id: 123, cpuTime: 10 }, { type: "gpu", id: 9, cpuTime: 1 }],
      [{ type: "renderer", id: 123, cpuTime: 10 }, { type: "gpu", id: 9, cpuTime: 4 }],
    ],
  });
  const states = await readPageStates([{ label: "idle", page: silentPage(browser, "/idle") }], { deadlineMs: 20, stackDeadlineMs: 20, cpuSampleMs: 20 });
  assert.deepEqual(
    states.find((state) => state.kind === "cpu").renderers,
    [{ pid: 123, seconds: 0 }],
  );
});

test("readPageStates reads a renderer that started in the window from its whole CPU time", async () => {
  const browser = fakeBrowser({
    samples: [
      [{ type: "renderer", id: 123, cpuTime: 10 }],
      [{ type: "renderer", id: 123, cpuTime: 10 }, { type: "renderer", id: 456, cpuTime: 0.5 }],
    ],
  });
  const states = await readPageStates([{ label: "new", page: silentPage(browser, "/new") }], { deadlineMs: 20, stackDeadlineMs: 20, cpuSampleMs: 20 });
  assert.deepEqual(
    states.find((state) => state.kind === "cpu").renderers,
    [{ pid: 123, seconds: 0 }, { pid: 456, seconds: 0.5 }],
  );
});

test("readPageStates reads each browser's renderer CPU once, however many of its pages did not answer", async () => {
  const browser = fakeBrowser({
    samples: [
      [{ type: "renderer", id: 123, cpuTime: 10 }],
      [{ type: "renderer", id: 123, cpuTime: 10.5 }],
    ],
  });
  const states = await readPageStates(
    [
      { label: "one", page: silentPage(browser, "/one") },
      { label: "two", page: silentPage(browser, "/two") },
    ],
    { deadlineMs: 20, stackDeadlineMs: 20, cpuSampleMs: 20 },
  );
  assert.equal(states.filter((state) => state.kind === "unanswered").length, 2);
  assert.equal(states.filter((state) => state.kind === "cpu").length, 1);
  assert.equal(browser.opens.length, 1);
  assert.deepEqual(browser.calls, ["SystemInfo.getProcessInfo", "SystemInfo.getProcessInfo", "detach"]);
});

test("readPageStates says renderer CPU is not read on a browser without a DevTools session, as in WebKit", async () => {
  const browser = fakeBrowser({ opensFail: "Protocol error: not supported by WebKit", name: "webkit" });
  const states = await readPageStates([{ label: "w", page: silentPage(browser, "/") }], { deadlineMs: 20, stackDeadlineMs: 20, cpuSampleMs: 20 });
  const note = states.find((state) => state.kind === "cpuNote");
  assert.equal(
    browserStateText(note),
    "[ouro-ui] Vitest browser webkit: renderer CPU not read: no Chrome DevTools session (Protocol error: not supported by WebKit).",
  );
});

test("readPageStates detaches the browser's session, and says why no CPU was read, when sampling fails", async () => {
  const browser = fakeBrowser({ sampleFails: true });
  const states = await readPageStates([{ label: "s", page: silentPage(browser, "/") }], { deadlineMs: 20, stackDeadlineMs: 20, cpuSampleMs: 20 });
  assert.deepEqual(states.find((state) => state.kind === "cpuNote"), {
    kind: "cpuNote",
    name: "chromium",
    note: "SystemInfo.getProcessInfo failed.",
  });
  assert.deepEqual(browser.calls, ["SystemInfo.getProcessInfo", "detach"]);
});

test("browserPageSources names a project with no browser, no pages or no page open, and reads each page of the rest", () => {
  const pageA = fakePage("/a", healthy);
  const pageB = fakePage("/b", healthy);
  const vitest = {
    projects: [
      { name: "ouro-chromium (chromium)", browser: { provider: { pages: new Map([["s1", pageA]]) } } },
      { name: "unit", browser: undefined },
      { name: "ouro-webkit (webkit)", browser: { provider: {} } },
      { name: "ouro-touch (chromium)", browser: { provider: { pages: new Map() } } },
      { name: "two", browser: { provider: { pages: new Map([["s1", pageA], ["s2", pageB]]) } } },
    ],
  };
  assert.deepEqual(
    browserPageSources(vitest).map((source) => ("page" in source ? [source.label, source.page] : [source.label, source.note])),
    [
      ["ouro-chromium (chromium)", pageA],
      ["unit", "has no browser, so it has no page to read."],
      ["ouro-webkit (webkit)", "its browser provider keeps no pages, so there is no page to read."],
      ["ouro-touch (chromium)", "has no page open yet, so there is no page to read."],
      ["two s1", pageA],
      ["two s2", pageB],
    ],
  );
  assert.deepEqual(browserPageSources(undefined), []);
});

/** Polls until `condition` holds, failing after `timeoutMs` (five seconds by default). */
async function until(condition, timeoutMs = 5_000) {
  const end = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > end) assert.fail("the reporter did not exit");
    await sleep(5);
  }
}

/** Runs a reporter through a stall with injected pages and exit, until it exits; returns what it wrote, its lookups and its exit codes. */
async function stallRun({ pages, warnAfter = 1, failAfter = 1e9, budgetMs = Infinity, diagnosticMs = 1_000, untilMs = 5_000 }) {
  const writes = [];
  const exits = [];
  let lookups = 0;
  const write = process.stderr.write;
  process.stderr.write = (chunk) => {
    writes.push(String(chunk));
    return true;
  };
  const reporter = new StallReporter({
    warnAfter,
    failAfter,
    budgetMs,
    intervalMs: 5,
    pages: (vitest) => {
      lookups++;
      return pages(vitest);
    },
    exit: (code) => exits.push(code),
    diagnosticMs,
  });
  try {
    reporter.onInit({ config: { root: "/repo" } });
    reporter.onTestRunStart([specOf("a.test.tsx")]);
    await until(() => exits.length > 0, untilMs);
  } finally {
    reporter.onTestRunEnd();
    process.stderr.write = write;
  }
  return { text: writes.join(""), lookups, exits };
}

test("StallReporter reads each page once at warn and once at fail, then exits 1 at fail", async () => {
  const { text, lookups, exits } = await stallRun({
    failAfter: 60,
    pages: () => [{ label: "ouro-chromium (chromium)", page: fakePage("/dialog", healthy) }],
  });
  assert.equal(lookups, 2);
  assert.deepEqual(exits, [1]);
  assert.equal(text.split("\n").filter((line) => line === "[ouro-ui] Vitest page ouro-chromium (chromium): fonts loaded, visible, focused, frames arrive, /dialog").length, 2);
});

test("StallReporter fails at the warn check, not failAfter, once a page's own read confirms it did not answer", async () => {
  const page = { url: () => "http://localhost:63315/slow", evaluate: () => new Promise(() => {}) };
  const { text, lookups, exits } = await stallRun({
    // failAfter never arrives in the test's 5 s budget: a fail here can only come from the warn check's own evidence.
    failAfter: 1e9,
    diagnosticMs: 3_000,
    pages: () => [{ label: "ouro-touch (chromium)", page }],
  });
  assert.equal(lookups, 1);
  assert.deepEqual(exits, [1]);
  assert.match(text, /\[ouro-ui\] Vitest page ouro-touch \(chromium\): did not answer in 2 s, \/slow/);
  assert.match(text, /a page did not answer at the warn check, so failing now instead of waiting the rest of/);
});

test("StallReporter still exits 1 at fail when the page lookup hangs, and says the lookup did not finish", async () => {
  const { text, exits } = await stallRun({ failAfter: 30, diagnosticMs: 20, pages: () => new Promise(() => {}) });
  assert.deepEqual(exits, [1]);
  assert.match(text, /\[ouro-ui\] Vitest page state: the page lookup or a page read did not finish in 20 ms\./);
});

test("StallReporter still exits 1 at fail when the page lookup throws, and says why", async () => {
  const { text, exits } = await stallRun({
    failAfter: 30,
    pages: () => {
      throw new Error("no vitest");
    },
  });
  assert.deepEqual(exits, [1]);
  assert.match(text, /\[ouro-ui\] Vitest page lookup failed: no vitest\./);
});

test("StallReporter honours a tight budget over a far larger configured failAfter, naming the floored threshold", async () => {
  // The bug this guards (run 45029884851): a fixed five-minute failAfter, blind to a fifteen-minute step's own
  // elapsed time, can lose the race to the step's hard timeout. Here failAfter (1e9 ms) would never fire on its
  // own; a near-exhausted budgetMs makes the reporter fail at the ten-second floor instead.
  const { exits } = await stallRun({
    failAfter: 1e9,
    budgetMs: 1_000,
    diagnosticMs: 5,
    untilMs: 13_000,
    pages: () => [{ label: "ouro-touch (chromium)", page: fakePage("/demo/switch", healthy) }],
  });
  assert.deepEqual(exits, [1]);
});

test("the page probe never searches through the document itself, so a test that counts the document's searches cannot see it (#4805)", () => {
  const source = readFileSync(new URL("./stall-reporter.mts", import.meta.url), "utf8");
  const probe = source.slice(source.indexOf("async function probePage"), source.indexOf("const messageOf"));
  assert.ok(probe.includes("querySelectorAll"));
  assert.doesNotMatch(probe, /\bdocument\.querySelectorAll|\bdoc\.querySelectorAll/);
});

test("the page probe reads geometry through the host window's Element.prototype so test-frame watchLayoutReads() cannot see it (#4999)", () => {
  const source = readFileSync(new URL("./stall-reporter.mts", import.meta.url), "utf8");
  const probe = source.slice(source.indexOf("async function probePage"), source.indexOf("const messageOf"));
  assert.match(probe, /Element\.prototype\.getBoundingClientRect/);
  assert.match(probe, /getOwnPropertyDescriptor\(Element\.prototype,\s*"clientWidth"\)/);
  assert.doesNotMatch(probe, /\belement\.getBoundingClientRect\(/);
  assert.doesNotMatch(probe, /\bdoc\.documentElement\.clientWidth\b/);
});

test("browserPageSources limits the lookup to one project when asked, and keeps every project otherwise (#4999)", () => {
  const chromePage = fakePage("/a", healthy);
  const webkitPage = fakePage("/b", healthy);
  const vitest = {
    projects: [
      { name: "ouro-chromium (chromium)", browser: { provider: { pages: new Map([["s1", chromePage]]) } } },
      { name: "ouro-webkit (webkit)", browser: { provider: { pages: new Map([["s2", webkitPage]]) } } },
    ],
  };
  assert.deepEqual(
    browserPageSources(vitest, "ouro-webkit (webkit)").map((source) => [source.label, source.page]),
    [["ouro-webkit (webkit)", webkitPage]],
  );
  assert.equal(browserPageSources(vitest).length, 2);
});

test("StallReporter scopes a slow-test page probe to that test's own project so sibling projects are not touched (#4999)", async () => {
  const probedProjects = [];
  const writes = [];
  const write = process.stderr.write;
  process.stderr.write = (chunk) => {
    writes.push(String(chunk));
    return true;
  };
  const reporter = new StallReporter({
    warnAfter: 1e9,
    failAfter: 1e9,
    intervalMs: 5,
    pages: (_vitest, project) => {
      probedProjects.push(project);
      return [{ label: project ?? "all", page: fakePage("/slow", healthy) }];
    },
    exit: () => {},
  });
  try {
    reporter.onInit({ config: { root: "/repo" } });
    reporter.onTestRunStart([specOf("a.test.tsx")]);
    const webkitCase = {
      id: "webkit-slow",
      fullName: "A > slow",
      module: { moduleId: "/repo/a.test.tsx", project: { name: "ouro-webkit (webkit)", config: { testTimeout: 100 } } },
      options: { timeout: 100 },
    };
    reporter.onTestCaseReady(webkitCase);
    await until(() => probedProjects.length > 0, 2_000);
  } finally {
    reporter.onTestRunEnd();
    process.stderr.write = write;
  }
  assert.deepEqual(probedProjects, ["ouro-webkit (webkit)"]);
});

test("readPageStates probes Chromium through CDP Runtime.evaluate without calling page.evaluate, and falls back when CDP is unavailable (#4999)", async () => {
  let evaluateCalls = 0;
  let detached = 0;
  const sent = [];
  const cdpPage = {
    url: () => "http://localhost:63315/cdp",
    evaluate: async () => {
      evaluateCalls++;
      return healthy;
    },
    context: () => ({
      newCDPSession: async () => ({
        send: async (method, params) => {
          sent.push({ method, params });
          return { result: { value: { ...healthy, scene: "host: 0 dialog(s) [], focus on body, 0 running animation(s), 1280px wide" } } };
        },
        on: () => {},
        detach: async () => {
          detached++;
        },
      }),
    }),
  };
  const webkitPage = {
    url: () => "http://localhost:63315/webkit",
    evaluate: async () => healthy,
    context: () => ({
      newCDPSession: async () => {
        throw new Error("CDP only on Chromium");
      },
    }),
  };
  const states = await readPageStates([
    { label: "ouro-chromium", page: cdpPage },
    { label: "ouro-webkit", page: webkitPage },
  ]);
  assert.equal(evaluateCalls, 0);
  assert.equal(detached, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].method, "Runtime.evaluate");
  assert.equal(sent[0].params.awaitPromise, true);
  assert.equal(sent[0].params.returnByValue, true);
  assert.equal(states[0].kind, "read");
  assert.equal(states[0].path, "/cdp");
  assert.equal(states[1].kind, "read");
  assert.equal(states[1].path, "/webkit");
});
