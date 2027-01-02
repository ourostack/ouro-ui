import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import { setTimeout, clearTimeout } from "node:timers";
import { deflateRawSync } from "node:zlib";
import { parse } from "yaml";
import { scratchDir } from "./scratch.mjs";
import { ApiUnavailable, ceilingSeconds, mergeQueueRunsFrom, mergeQueueRunsUrl, main, reportUnavailable, backoffSeconds, baseline, budget, get, retry, criticalPath, earlierWork, freshAttempt, heldSeconds, jobGraph, judge, judgeLane, laneBarSeconds, laneCriticalPath, laneLine, mainLaneReads, mainLaneRunsUrl, mainLaneWorkFrom, passedAttempt, percentile, previousFull, previousRuns, previousRunWorkFrom, recordPassed, runnerTime, runWalls, unzipOne, waitSteps, wallTime, workSeconds } from "./ci-budget.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const workflow = `name: CI
jobs:
  plan:
    runs-on: ubuntu-latest
  browser:
    needs: [plan]
    strategy:
      matrix:
        shard: [1, 2]
    name: browser (\${{ matrix.shard }}/2)
  ci:
    needs: [plan, browser]
  lint:
    runs-on: ubuntu-latest
  install:
    strategy:
      matrix:
        variant: [namespace, next]
    name: install (\${{ matrix.variant }})
  install-gate:
    needs: [install-shard]
    strategy:
      matrix:
        variant: [shadcn]
    name: install (\${{ matrix.variant }})
  ci-budget:
    needs: [ci, lint]
`;

/** A job of the API: created at `created`, started at `start` and done at `end`, in minutes after 12:00. */
const job = (name, created, start, end, conclusion = "success") => {
  const at = (minutes) => new Date(Date.UTC(2026, 9, 20, 12, 0, minutes * 60)).toISOString();
  return { name, created_at: at(created), started_at: start === null ? null : at(start), completed_at: end === null ? null : at(end), conclusion };
};

test("a job's checks are matched by its name, with each matrix value it lists", () => {
  const graph = jobGraph(workflow);
  const owner = (name) => graph.filter((node) => node.pattern.test(name)).map((node) => node.id);
  assert.deepEqual(owner("browser (2/2)"), ["browser"]);
  assert.deepEqual(owner("install (next)"), ["install"]);
  assert.deepEqual(owner("install (shadcn)"), ["install-gate"]);
  assert.deepEqual(owner("ci"), ["ci"]);
  assert.deepEqual(owner("ci-budget"), ["ci-budget"]);
  assert.deepEqual(graph.find((node) => node.id === "ci").needs, ["plan", "browser"]);
});

test("a check whose name holds an expression other than a matrix value (a shard count its needs compute) is matched too", () => {
  const graph = jobGraph(`name: CI
jobs:
  mutation-shard:
    strategy:
      matrix:
        shard: \${{ fromJSON(needs.mutation-plan.outputs.shards) }}
    name: mutation (\${{ matrix.shard }}/\${{ needs.mutation-plan.outputs.count }})
  mutation:
    needs: [mutation-shard]
`);
  const owner = (name) => graph.filter((node) => node.pattern.test(name)).map((node) => node.id);
  assert.deepEqual(owner("mutation (2/5)"), ["mutation-shard"]);
  assert.deepEqual(owner("mutation"), ["mutation"]);
});

test("the critical path follows needs through the slowest job of each matrix, and leaves queues out", () => {
  const jobs = [
    job("plan", 0, 0, 1),
    // Queued for 5 minutes: only its 3 running minutes count.
    job("browser (1/2)", 1, 6, 9),
    job("browser (2/2)", 1, 1, 5),
    job("ci", 9, 9, 10),
    job("lint", 0, 0, 6),
    job("install (next)", 0, 0, 2),
    job("ci-budget", 10, 10, null),
  ];
  const path = criticalPath(jobs, jobGraph(workflow));
  assert.deepEqual(path.jobs.map((entry) => [entry.name, entry.seconds / 60]), [["plan", 1], ["browser (2/2)", 4], ["ci", 1]]);
  assert.equal(path.seconds, 6 * 60);
  assert.deepEqual(path.unmatched, []);
  // The wall time counts the queue: 12:00 to 12:10, the budget job left out.
  assert.equal(wallTime(jobs, jobGraph(workflow)), 10 * 60);
});

test("the critical path leaves out fail-fast, which waits for the whole run, queues included, and is no unmatched job", () => {
  const graph = jobGraph(`${workflow}  fail-fast:
    runs-on: ubuntu-latest
`);
  // The browser shards queued for 40 minutes; fail-fast ran for all of it.
  const jobs = [job("plan", 0, 0, 1), job("fail-fast", 0, 0, 50), job("browser (1/2)", 1, 41, 48), job("browser (2/2)", 1, 40, 46), job("ci", 48, 48, 49), job("lint", 0, 0, 6)];
  for (const work of [false, true]) {
    const path = criticalPath(jobs, graph, { work });
    assert.deepEqual(path.jobs.map((entry) => entry.name), ["plan", "browser (1/2)", "ci"]);
    assert.equal(path.seconds, 9 * 60);
    assert.deepEqual(path.unmatched, []);
  }
});

test("the critical path and the wall time leave out tree-proof, which runs beside ci-budget once the work is done, and is no unmatched job", () => {
  const graph = jobGraph(`${workflow}  tree-proof:
    name: Full suite passed on tree \${{ needs.plan.outputs.tree }}
    needs: [plan, ci]
    runs-on: ubuntu-latest
  ci-budget:
    needs: [plan, ci]
    runs-on: ubuntu-latest
`);
  // tree-proof waited 20 minutes for a runner after ci finished.
  const jobs = [job("plan", 0, 0, 1), job("browser (1/2)", 1, 1, 8), job("browser (2/2)", 1, 1, 6), job("ci", 8, 8, 9), job("lint", 0, 0, 6), job("Full suite passed on tree abc", 9, 29, 30)];
  const path = criticalPath(jobs, graph);
  assert.deepEqual(path.jobs.map((entry) => entry.name), ["plan", "browser (1/2)", "ci"]);
  assert.deepEqual(path.unmatched, []);
  assert.equal(wallTime(jobs, graph), 9 * 60);
});

test("the critical path leaves out the screen-reader lane and its yield, which are no unmatched job, while the wall time and runner time count the lane", () => {
  const graph = jobGraph(`name: CI
jobs:
  plan:
    runs-on: ubuntu-latest
  sr-yield:
    name: Screen-reader yield
    needs: [plan]
    runs-on: ubuntu-latest
  screen-reader:
    needs: [plan, sr-yield]
    uses: ./.github/workflows/screen-reader-lane.yml
  browser:
    needs: [plan]
    name: browser (\${{ matrix.shard }}/2)
    strategy:
      matrix:
        shard: [1, 2]
  ci:
    needs: [plan, browser, screen-reader]
  ci-budget:
    needs: [ci]
`);
  // The lane's macOS job ran 21 minutes after the yield: ci waits for it, but the path does not count it.
  const jobs = [
    job("plan", 0, 0, 1),
    job("Screen-reader yield", 1, 1, 9),
    job("screen-reader / voiceover (macos-26)", 1, 9, 30),
    job("screen-reader / nvda (windows-2025)", 1, 9, 22),
    job("browser (1/2)", 1, 1, 6),
    job("browser (2/2)", 1, 1, 5),
    job("ci", 30, 30, 31),
    job("ci-budget", 31, 31, null),
  ];
  for (const work of [false, true]) {
    const path = criticalPath(jobs, graph, { work });
    assert.deepEqual(path.jobs.map((entry) => entry.name), ["plan", "browser (1/2)", "ci"]);
    assert.equal(path.seconds, 7 * 60);
    assert.deepEqual(path.unmatched, []);
  }
  assert.equal(wallTime(jobs, graph), 31 * 60);
});

test("the screen-reader lane's own critical path is its slowest job, leaves the yield's wait out, and is reported as not run without its jobs", () => {
  const at = (minutes) => new Date(Date.UTC(2026, 9, 20, 12, minutes)).toISOString();
  const yieldJob = { ...job("Screen-reader yield", 1, 1, 9), steps: [{ name: "Set up job", started_at: at(1), completed_at: at(1) }, { name: "Yield to main's screen-reader lane", started_at: at(1), completed_at: at(9) }] };
  const jobs = [job("plan", 0, 0, 1), yieldJob, job("screen-reader / voiceover (macos-26)", 9, 9, 30), job("screen-reader / nvda (windows-2025)", 9, 9, 22), job("ci", 30, 30, 31)];
  const lane = laneCriticalPath(jobs);
  assert.deepEqual([lane.ran, lane.seconds, lane.job, lane.yieldSeconds], [true, 21 * 60, "screen-reader / voiceover (macos-26)", 8 * 60]);
  assert.equal(laneCriticalPath(jobs, { work: true }).seconds, 21 * 60);
  // A run that never reached the lane has no lane jobs: the line still says so, and nothing is judged.
  const none = laneCriticalPath([job("plan", 0, 0, 1), job("ci", 1, 1, 2)]);
  assert.deepEqual([none.ran, none.seconds, none.yieldSeconds], [false, 0, 0]);
  // ci.yml names the yield's step as the lane's wait, which laneCriticalPath leaves out.
  assert.match(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8"), /^ {6}- name: Yield to main's screen-reader lane$/m);
  assert.match(laneLine({ ran: none.ran }), /^Screen-reader lane: not run in this run/);
  assert.match(laneLine({ ran: true, seconds: 0, workSeconds: 0, yieldSeconds: 0, budgetMinutes: null, verdict: { report: "no-budget" } }), /no budget set\.$/);
});

test("a null lane budget is report-only: the lane's line prints and nothing is judged", () => {
  const verdict = judgeLane({ event: "pull_request", ran: true, criticalSeconds: 90 * 60, workSeconds: 90 * 60, budgetMinutes: null });
  assert.deepEqual(verdict, { report: "no-budget", fail: false, reason: null, warning: null });
  assert.equal(judgeLane({ event: "pull_request", ran: false, criticalSeconds: 0, workSeconds: 0, budgetMinutes: 20 }).report, "not-run");
});

test("a set lane budget judges like the main one: within it passes, work past it warns or fails on confirmation, and earlier evidence past it confirms", () => {
  const judgeAt = (over) => judgeLane({ event: "pull_request", ran: true, budgetMinutes: 20, criticalSeconds: 25 * 60, workSeconds: 25 * 60, ...over });
  // The limit is the budget and its margin: 24 minutes.
  assert.equal(judgeAt({ criticalSeconds: 20 * 60, workSeconds: 20 * 60 }).report, "within");
  // The critical path past the limit, with work time within it: a warning, as the main path's is.
  assert.deepEqual(judgeAt({ criticalSeconds: 30 * 60, workSeconds: 20 * 60 }), { report: "over", fail: false, reason: null, warning: "over" });
  // Work past the limit with no earlier evidence: fail, asking for a re-run to confirm.
  assert.deepEqual(judgeAt({}), { report: "over", fail: true, reason: "confirm", warning: null });
  // Earlier evidence past the limit confirms the regression; earlier evidence within it does not.
  assert.deepEqual(judgeAt({ earlierWorkSeconds: 30 * 60 }), { report: "over", fail: true, reason: "budget", warning: null });
  assert.deepEqual(judgeAt({ earlierWorkSeconds: 10 * 60 }), { report: "over", fail: false, reason: null, warning: "unconfirmed" });
  // Only a pull request is judged, and never a fallback run.
  assert.equal(judgeAt({ event: "push" }).report, "not-judged");
  assert.equal(judgeAt({ fallback: true }).report, "not-judged");
  // The line names the budget and its judged limit once one is set.
  assert.match(laneLine({ ran: true, seconds: 25 * 60, workSeconds: 25 * 60, yieldSeconds: 0, budgetMinutes: 20, verdict: judgeAt({}) }), /budget 20 min, judged past 24\.0 min \(its 20% margin\): past it\.$/);
});

/** A VoiceOver lane job whose steps are the setup and tests of a real run, in seconds: `setup` before the tests, which are the job's work with the `rest` around them. */
const voiceOver = (caller, { setup, tests, rest = 0 }) => {
  const at = (second) => new Date(Date.UTC(2026, 11, 30, 22, 54, second)).toISOString();
  const end = setup + tests + rest;
  return { name: `${caller} / voiceover (macos-26)`, conclusion: "success", created_at: at(0), started_at: at(0), completed_at: at(end), steps: [{ name: "Run pnpm i --frozen-lockfile", started_at: at(0), completed_at: at(setup) }, { name: "Screen-reader tests", started_at: at(setup), completed_at: at(setup + tests) }] };
};

test("a lane as slow as main's own only warns, and one slower than main's still fails (#7816)", () => {
  // #7719: 25.3 min of lane work, 1,508 s of it the VoiceOver tests, while main's median test step took 1,408 s.
  const lane = { event: "pull_request", ran: true, criticalSeconds: 27.4 * 60, workSeconds: 25.3 * 60, budgetMinutes: 20 };
  const mainWorkSeconds = 1408;
  assert.deepEqual(judgeLane({ ...lane, mainWorkSeconds }), { report: "over", fail: false, reason: null, warning: "main" });
  assert.deepEqual(judgeLane({ ...lane, mainWorkSeconds, earlierWorkSeconds: 26 * 60 }), { report: "over", fail: false, reason: null, warning: "main" });
  // The same lane fails without main's time, and against main's of the day before (1,161 s), which it is well past.
  assert.equal(judgeLane(lane).reason, "confirm");
  assert.equal(judgeLane({ ...lane, mainWorkSeconds: 1161, earlierWorkSeconds: 26 * 60 }).reason, "budget");
  // Slower than main's by more than the allowance: a slow main does not excuse it, and earlier evidence is held to the same bar.
  const slower = { ...lane, criticalSeconds: 32 * 60, workSeconds: 30 * 60, mainWorkSeconds };
  assert.equal(judgeLane(slower).reason, "confirm");
  assert.equal(judgeLane({ ...slower, earlierWorkSeconds: 29 * 60 }).reason, "budget");
  assert.equal(judgeLane({ ...slower, earlierWorkSeconds: 25.3 * 60 }).warning, "unconfirmed");
  // A fast main never lowers the bar under the budget and its margin.
  assert.equal(laneBarSeconds(604), 24 * 60);
});

/** Main's lane, one job per screen reader, whose test steps took these minutes. */
const mainLane = (voiceOverMinutes, nvdaMinutes) => [job("lane / voiceover (macos-26)", 0, 0, voiceOverMinutes), job("lane / nvda (windows-2025)", 0, 0, nvdaMinutes)];

test("main's lane time is each job's median work time over its latest passing first-attempt runs that ran the lane", async () => {
  const lanes = { 1: 1502, 2: 1171, 3: 1408, 5: 1390, 6: 1441, 7: 9999 };
  const read = [];
  const run = (id, over = {}) => ({ id, head_sha: `sha${id}`, run_attempt: 1, conclusion: "success", ...over });
  const found = await mainLaneWorkFrom({
    commits: async () => ["sha8", "sha0"],
    runs: async () => [run(8, { conclusion: null }), run(0, { run_attempt: 2 }), run(9, { conclusion: "failure" }), ...[1, 2, 3, 4, 5, 6, 7].map((id) => run(id))],
    jobsOf: async (id) => {
      read.push(id);
      // Run 4 ran no lane. The report job, and the nightly jobs a push skips, are not the lane.
      const report = job("report", 0, 0, 90);
      return lanes[id] ? [voiceOver("lane", { setup: 107, tests: lanes[id] }), job("lane / nvda (windows-2025)", 0, 0, 5), job("strict / voiceover (macos-26)", 0, 0, 90, "skipped"), report] : [report];
    },
  });
  assert.deepEqual(found, { current: true, jobs: { "voiceover (macos-26)": { seconds: 1408, values: [1502, 1171, 1408, 1390, 1441] }, "nvda (windows-2025)": { seconds: 300, values: [300, 300, 300, 300, 300] } } });
  assert.deepEqual(read, [1, 2, 3, 4, 5, 6]);
  assert.match(mainLaneRunsUrl("o/r"), /workflows\/screen-reader\.yml\/runs\?branch=main&event=push&/);
  // Every push to main starts the lane, with every spec, so main's latest commits show whether a list is current.
  const workflowText = readFileSync(join(root, ".github/workflows/screen-reader.yml"), "utf8");
  assert.match(workflowText, /^on:\n {2}push:\n {4}branches: \[main\]\n {2}\w/m);
  assert.match(workflowText, /^ {2}lane:\n(?: {4}.*\n)*? {4}uses: \.\/\.github\/workflows\/screen-reader-lane\.yml\n(?: {4}.*\n)*? {6}specs: all$/m);
});

test("a list of main's lane runs without one of main's latest commits is asked for again, then main's time is unknown", async () => {
  const waits = [];
  const old = [{ id: 1, head_sha: "old", run_attempt: 1, conclusion: "success" }];
  const read = (lists) => mainLaneWorkFrom({ commits: async () => ["new"], runs: async () => (lists.length > 1 ? lists.shift() : lists[0]), jobsOf: async (id) => mainLane(id, 5), sleep: async (seconds) => waits.push(seconds) });
  const current = [{ id: 24, head_sha: "new", run_attempt: 1, conclusion: "success" }];
  assert.equal((await read([old, [], current])).jobs["voiceover (macos-26)"].seconds, 24 * 60);
  assert.equal(waits.length, 2);
  assert.deepEqual(await read([old]), { current: false, jobs: {} });
  assert.equal(waits.length, 2 + mainLaneReads - 1);
});

test("the previous full run's lane work time is read with its own key, beside the main path's", () => {
  const records = [{ full: true, fallback: false, jobs: [{ job: "plan", conclusion: "success" }], workPathSeconds: 900, laneWorkPathSeconds: 600 }];
  assert.equal(previousFull(records), 900);
  assert.equal(previousFull(records, (record) => record.laneWorkPathSeconds), 600);
  assert.equal(previousFull([{ ...records[0], laneWorkPathSeconds: null }], (record) => record.laneWorkPathSeconds), null, "a run without a lane leaves no lane evidence");
});

test("a skipped job adds nothing, and a job no name matches is reported", () => {
  const path = criticalPath([job("plan", 0, 0, 1), job("browser (1/2)", 1, 1, 9, "skipped"), job("lint", 0, 0, 3), job("mystery", 0, 0, 30)], jobGraph(workflow));
  assert.equal(path.seconds, 3 * 60);
  assert.deepEqual(path.unmatched, ["mystery"]);
});

test("a matrix job its if skipped, reported once under its unexpanded name, is matched and adds nothing", () => {
  const path = criticalPath([job("plan", 0, 0, 1), job("browser (${{ matrix.shard }}/2)", 1, 1, 1, "skipped"), job("lint", 0, 0, 3)], jobGraph(workflow));
  assert.equal(path.seconds, 3 * 60);
  assert.deepEqual(path.unmatched, []);
});

test("skipped matrix jobs, including an event-dependent expression GitHub normalises, are matched in the real ci.yml", () => {
  const graph = jobGraph(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8"));
  const skipped = ["design (${{ matrix.shard }}/${{ needs.plan.outputs.design_shards }})", "install (${{ matrix.variant }}, ${{ matrix.preset }}, ${{ matrix.shard }}/${{ needs.plan.outputs.full != 'false' && 10 || needs.plan.outputs.install_shard_count || 10 }})"];
  const path = criticalPath([job("plan", 0, 0, 1), ...skipped.map((name) => job(name, 1, 1, 1, "skipped"))], graph);
  assert.deepEqual(path.unmatched, []);
});

test("the install budget overlaps checks-only Vega with Nova shards but still counts a late Vega check", () => {
  const graph = jobGraph(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8"));
  for (const [full, checkMinutes, total] of [[false, 2, 18], [false, 7, 19], [true, 2, 20]]) {
    const start = full ? 11 : 9;
    const jobs = [
      job("install prep (shadcn, nova)", 0, 0, 9),
      job("install prep (ouro, nova)", 0, 0, 8),
      job(full ? "install prep for shards (shadcn, vega)" : "install prep (shadcn, vega)", 0, 0, 11),
      job(full ? "install prep (${{ matrix.variant }}, vega)" : "install prep for shards (${{ matrix.variant }}, vega)", 0, 0, 0, "skipped"),
      job("install checks (shadcn, vega, 1)", 11, 11, 11 + checkMinutes),
      job("install (shadcn, nova, 6/10)", start, start, start + 8),
      job("install (shadcn, nova)", total - 1, total - 1, total),
    ];
    const result = criticalPath(jobs, graph);
    assert.equal(result.seconds, total * 60);
    assert.deepEqual(result.unmatched, []);
  }
});

test("a pull request with a job that no ci.yml job matches fails, so the critical path never leaves a job out, and a merge group or a push only warns, so the required check never bounces a queue entry", () => {
  const unmatched = ["install (shadcn, nova, 3/3)"];
  assert.deepEqual(judge({ event: "pull_request", criticalSeconds: 60, workSeconds: 60, baselineWorkSeconds: 60, unmatched }), { fail: true, reason: "unmatched", warning: null });
  for (const event of ["merge_group", "push", "workflow_dispatch"]) {
    assert.deepEqual(judge({ event, criticalSeconds: 60, workSeconds: 60, baselineWorkSeconds: 60, unmatched }), { fail: false, warning: "unmatched" });
  }
  assert.deepEqual(judge({ event: "pull_request", criticalSeconds: 60, workSeconds: 60, baselineWorkSeconds: 60, unmatched: [] }), { fail: false, warning: null });
});

test("main's baseline is the median of the critical paths its latest passing merge queue runs recorded in their own ci-timings, ci-budget's own result aside", () => {
  // A merge queue run's ci-timings record: its critical path as that run's ci.yml measured it, and its jobs but ci-budget, still running then.
  const run = (minutes, { attempt = 1, conclusion = "success" } = {}) => ({
    attempt,
    record: { criticalPathSeconds: minutes * 60, jobs: [{ job: "plan", conclusion: "success" }, { job: "browser (1/2)", conclusion }, { job: "install (next)", conclusion: "skipped" }] },
  });
  assert.equal(recordPassed(run(5).record), true);
  assert.equal(recordPassed(run(5, { conclusion: "failure" }).record), false);
  assert.equal(recordPassed(run(5, { conclusion: "cancelled" }).record), false);
  // ci-budget's own result, had it been recorded, does not count.
  assert.equal(recordPassed({ criticalPathSeconds: 60, jobs: [{ job: "plan", conclusion: "success" }, { job: "ci-budget", conclusion: "failure" }] }), true);
  assert.equal(recordPassed({ criticalPathSeconds: 60, jobs: [] }), false);
  const runs = [run(20, { conclusion: "failure" }), run(10), run(30, { attempt: 2 }), run(11), run(8), run(9), run(12), run(40)];
  // The failed run and the re-run are left out; the first five that passed count, newest first.
  const main = baseline(runs);
  assert.deepEqual(main.values.map((value) => value / 60), [10, 11, 8, 9, 12]);
  assert.equal(main.seconds, 10 * 60);
  // A run with no ci-timings record is left out.
  assert.deepEqual(baseline([{ attempt: 1, record: null }, run(5, { conclusion: "failure" })]), { seconds: null, values: [], workSeconds: null, workValues: [] });
  assert.equal(budget.baselineRuns, 5);
});

/** A zip archive of one file, stored (method 0) or deflated (8), as the API gives an artifact. */
const zip = (name, content, method) => {
  const data = method === 8 ? deflateRawSync(content) : content;
  const nameBytes = Buffer.from(name);
  // A streamed local header: sizes 0, given after the data and in the central directory.
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 6);
  local.writeUInt16LE(method, 8);
  local.writeUInt16LE(nameBytes.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(method, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(content.length, 24);
  central.writeUInt16LE(nameBytes.length, 28);
  central.writeUInt32LE(0, 42);
  const descriptor = Buffer.alloc(16);
  const centralAt = local.length + nameBytes.length + data.length + descriptor.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + nameBytes.length, 12);
  end.writeUInt32LE(centralAt, 16);
  return Buffer.concat([local, nameBytes, data, descriptor, central, nameBytes, end]);
};

test("an artifact's one file comes out of its zip, stored or deflated, sizes read from the central directory", () => {
  const record = Buffer.from(JSON.stringify({ full: true, criticalPathSeconds: 600 }));
  assert.deepEqual(JSON.parse(unzipOne(zip("ci-timings.json", record, 8)).toString()), { full: true, criticalPathSeconds: 600 });
  assert.equal(unzipOne(zip("ci-timings.json", record, 0)).toString(), record.toString());
  assert.throws(() => unzipOne(Buffer.from("not a zip")), /not a zip archive/);
});


test("the runner time adds every job's run time but this one's and a skipped job's", () => {
  const jobs = [job("plan", 0, 0, 1), job("browser (1/2)", 1, 6, 9), job("browser (2/2)", 1, 1, 5), job("lint", 0, 0, 6, "skipped"), job("ci-budget", 10, 10, 11)];
  assert.equal(runnerTime(jobs, jobGraph(workflow)), (1 + 3 + 4) * 60);
});

test("the wall times of the latest runs count their queues, and leave out unfinished and cancelled runs", () => {
  const at = (minutes) => new Date(Date.UTC(2026, 9, 20, 12, minutes)).toISOString();
  const run = (start, end, conclusion = "success", status = "completed") => ({ status, conclusion, created_at: at(0), run_started_at: at(start), updated_at: at(end) });
  const walls = runWalls([run(0, 30), run(5, 25, "failure"), run(0, 40, "cancelled"), run(0, 50, null, "in_progress"), { ...run(0, 12), run_started_at: undefined }]);
  assert.deepEqual(walls, [30 * 60, 20 * 60, 12 * 60]);
  assert.equal(percentile(walls, 0.5), 20 * 60);
  assert.equal(percentile(walls, 0.9), 30 * 60);
  assert.equal(percentile([], 0.5), null);
  assert.equal(percentile([7], 0.9), 7);
});

/** A job of the API with steps: `steps` as [name, minutes], run back to back from 12:00. */
const stepped = (name, steps, conclusion = "success") => {
  const at = (minutes) => new Date(Date.UTC(2026, 9, 20, 12, 0, minutes * 60)).toISOString();
  let now = 0;
  const list = steps.map(([step, minutes]) => {
    const entry = { name: step, started_at: at(now), completed_at: at(now + minutes) };
    now += minutes;
    return entry;
  });
  return { name, created_at: at(0), started_at: at(0), completed_at: at(now), conclusion, steps: list };
};

test("a job's work time leaves out its setup steps: the runner, checkout, pnpm and Node, the install and the browsers", () => {
  const setup = [["Set up job", 0.5], ["Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1", 0.5], ["Run pnpm/action-setup@ea17c68df8912ef543352723c149a84f56e3d413", 0.25], ["Run actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1", 0.25], ["Run pnpm i --frozen-lockfile", 1], ["Run ./.github/actions/playwright-browsers", 1], ["Browser system packages, in the background", 0.5]];
  const browser = stepped("browser (1/2)", [...setup, ["Browser tests", 6], ["Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9", 0.5], ["Complete job", 0]]);
  assert.equal(workSeconds(browser), 6.5 * 60);
  // A job the API reports without steps counts whole.
  assert.equal(workSeconds(job("plan", 0, 0, 1)), 60);
  const graph = jobGraph(workflow);
  const path = criticalPath([job("plan", 0, 0, 1), browser, job("ci", 0, 0, 1)], graph, { work: true });
  assert.equal(path.seconds, (1 + 6.5 + 1) * 60);
  assert.equal(criticalPath([job("plan", 0, 0, 1), browser, job("ci", 0, 0, 1)], graph).seconds, (1 + 10.5 + 1) * 60);
});

test("a stalled checkout's tries, their clearings and their retries are setup, so the work time leaves them out (#1765)", () => {
  const checkout = "Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1";
  const stalled = stepped("browser (1/2)", [["Set up job", 0.5], [checkout, 1], ["actions/checkout stalled; clear it for one more try (#1765)", 0.25], [checkout, 1], ["actions/checkout stalled again; clear it for a last try (#1765)", 0.25], [checkout, 0.5], ["Browser tests", 6]]);
  assert.equal(workSeconds(stalled), 6 * 60);
  // ci.yml names the clearing steps as setupSteps reads them.
  const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  assert.match(ci, /^ {8}name: actions\/checkout stalled; clear it for one more try \(#1765\)$/m);
  assert.match(ci, /^ {8}name: actions\/checkout stalled again; clear it for a last try \(#1765\)$/m);
});

test("a stalled artifact download, its retry and the app build they cause are setup, so the work time leaves them out, and the tests still count (#7592, #8056)", () => {
  // install (ouro, nova, 4/10) of run 53247441010: the prepared app's download timed out twice, so the shard built the app itself.
  const download = "Run actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333";
  const stalled = (tests) => stepped("install (ouro, nova, 4/10)", [["Set up job", 0.5], [download, 1], [download, 3], ["The prepared app did not download", 0], ["Build the app here", 6], ["Install test", tests], ["Run ./.github/actions/upload-artifact", 0.5]]);
  assert.equal(workSeconds(stalled(8)), 8.5 * 60);
  assert.equal(workSeconds(stalled(14)), 14.5 * 60);
  // ci.yml names the step as setupSteps reads it.
  assert.match(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8"), /^ {8}name: Build the app here$/m);
});

/** What fetches an artifact in a step's `run`: the scripts that read one, or the wait for a download another step started. */
const fetches = /download-newest-artifacts\.mjs|size-gate\.mjs base\b|-download\.status\b/;
/** A `run` that fetches and does nothing else: one of those scripts, alone or read from the contents API first, or the wait's loop. */
const onlyFetches = (run) =>
  /^(?:gh api [^\n&;|]+ > "\$RUNNER_TEMP\/download-newest\.mjs" && )?node [^\s&;|]*(?:download-newest(?:-artifacts)?\.mjs|size-gate\.mjs base)\b[^\n&;|]*$/.test(run.trim()) ||
  run.trim().split("\n").every((line) => /^\s*(?:for kind in|until \[ -f|echo "::|cat "\$RUNNER_TEMP|if \[ "\$\(cat|exit 1$|fi$|done$)/.test(line) && !/&&|\|/.test(line));
/** Each step of a workflow that downloads the run's artifacts, by the name the API reports for it, whichever tool downloads. */
const downloadSteps = (yaml) =>
  Object.entries(parse(yaml, { maxAliasCount: -1 }).jobs).flatMap(([name, { steps = [] }]) =>
    steps
      .filter((step) => /^actions\/download-artifact@/.test(step.uses ?? "") || fetches.test(step.run ?? ""))
      .map((step) => ({ job: name, step: step.name ?? `Run ${step.uses ?? step.run.trim().split("\n")[0]}`, only: step.run === undefined || onlyFetches(step.run) })),
  );
/** The download steps still counted as work, and why. */
const countedDownloads = {
  "coverage: Start the shard artifact downloads": "starts the downloads in the background, and Shard artifacts downloaded waits for them",
  "ci: Motion coverage": "downloads only on a fallback run, which is not judged",
};
const leftOut = ({ step }) => workSeconds(stepped("a", [[step, 3], ["Tests", 6]])) === 6 * 60;
const named = ({ job: name, step }) => `${name}: ${step}`;
const countedAsWork = (yaml) => downloadSteps(yaml).filter((step) => !leftOut(step)).map(named);
/** The steps left out of the work time that do more than download. */
const hiddenWork = (yaml) => downloadSteps(yaml).filter((step) => leftOut(step) && !step.only).map(named);

test("every step of ci.yml that downloads the run's artifacts is setup, whichever tool downloads and wherever its name is, except the ones listed with a reason (#7592)", () => {
  const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  assert.deepEqual(countedAsWork(ci).sort(), Object.keys(countedDownloads).sort(), "Add the step's name to setupSteps in scripts/ci-budget.mjs, or list it in countedDownloads with why its time is the change's.");
  assert.ok(downloadSteps(ci).some(({ job: name, step }) => name === "install-gate" && step.startsWith("Run gh api ")), "the install gate's downloads are read");
  const one = (step) => `jobs:\n  a:\n    steps:\n${step}`;
  const artifact = "        with:\n          name: app\n";
  assert.deepEqual(countedAsWork(one(`      - uses: actions/download-artifact@abc\n${artifact}`)), []);
  assert.deepEqual(countedAsWork(one(`      - name: Get the app\n        uses: actions/download-artifact@abc\n${artifact}`)), ["a: Get the app"]);
  assert.deepEqual(countedAsWork(one(`      - uses: actions/download-artifact@abc\n        name: Get the app\n${artifact}`)), ["a: Get the app"]);
  assert.deepEqual(countedAsWork(one(`      - uses: actions/download-artifact@abc\n${artifact}        name: Get the app\n`)), ["a: Get the app"]);
  // Renaming the wait for the background downloads, or a step that reads the base's size report, is caught.
  for (const name of ["Shard artifacts downloaded", "The base commit's pattern sizes"]) assert.ok(countedAsWork(ci.replace(`name: ${name}\n`, "name: Something else\n")).some((step) => step.endsWith(": Something else")), name);
});

test("a step the budget leaves out for its download does nothing else, so work that shares a step with one still counts (#7592)", () => {
  const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  assert.deepEqual(hiddenWork(ci), [], "Move the work to a step of its own, after the download.");
  const get = "node scripts/download-newest-artifacts.mjs check-coverage- .tmp/all";
  const run = (name, ...lines) => `jobs:\n  a:\n    steps:\n      - ${name === null ? "" : `name: ${name}\n        `}run: |\n${lines.map((line) => `          ${line}\n`).join("")}`;
  for (const name of [null, "Download the pieces' coverage"]) {
    assert.deepEqual(hiddenWork(run(name, get)), []);
    for (const lines of [[`${get} && node merge.mjs`], [`${get}; node merge.mjs`], [get, "node merge.mjs"]]) assert.equal(hiddenWork(run(name, ...lines)).length, 1, lines.join(" / "));
  }
  const wait = ci.replace('          for kind in coverage motion; do\n            until', "          node merge.mjs\n          for kind in coverage motion; do\n            until");
  assert.notEqual(wait, ci);
  assert.deepEqual(hiddenWork(wait), ["coverage: Shard artifacts downloaded"]);
});

test("a pnpm setup that fails is tried once more: its warning and its retry are setup too (#1911)", () => {
  const pnpm = "Run pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115";
  const retried = stepped("ci", [["Set up job", 0.5], [pnpm, 2], ["pnpm setup failed; trying it once more (#1911)", 0], [pnpm, 0.25], ["Run pnpm i --frozen-lockfile", 1], ["Tests", 6]]);
  assert.equal(workSeconds(retried), 6 * 60);
  // ci.yml names the warning step as setupSteps reads it.
  assert.match(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8"), /^ {8}name: pnpm setup failed; trying it once more \(#1911\)$/m);
});

test("a pnpm i that fails is run once more: its warning and its retry are setup too (#1914)", () => {
  const install = "Run pnpm i --frozen-lockfile";
  const retried = stepped("ci", [["Set up job", 0.5], [install, 3], ["pnpm install failed; trying it once more (#1914)", 0], [install, 1], ["Tests", 6]]);
  assert.equal(workSeconds(retried), 6 * 60);
  // ci.yml names the warning step as setupSteps reads it.
  assert.match(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8"), /^ {8}name: pnpm install failed; trying it once more \(#1914\)$/m);
});

test("every step the screen-reader lane runs before its tests is setup, so a slow download there cannot fail its budget (#2017)", () => {
  const steps = readFileSync(join(root, ".github/workflows/screen-reader-lane.yml"), "utf8").split("\n    steps:\n")[1].split(/^(?= {6}- )/m);
  // A step's name as GitHub reports it: its own, or "Run" and its action or command.
  const named = steps.map((step) => step.match(/^ {6}(?:- | {2})name: (.+)$/m)?.[1] ?? `Run ${step.match(/^ {6}(?:- | {2})(?:uses|run): (.+?)(?: # .*)?$/m)[1]}`);
  const guard = steps.findIndex((step) => step.includes("- id: guard"));
  const tests = named.indexOf("Screen-reader tests");
  assert.ok(guard >= 0 && tests > guard);
  const before = named.slice(0, tests).filter((_, index) => index !== guard);
  assert.ok(before.includes("Run pnpm exec playwright install --with-deps webkit chromium"));
  for (const name of before) assert.equal(workSeconds(stepped("screen-reader / nvda", [[name, 30], ["Screen-reader tests", 6]])), 6 * 60, name);
});

test("install prep's bringing the cached test app up to the tree is setup, and the install shards' tests are work (#3927)", () => {
  const prep = stepped("install prep (shadcn, nova)", [["Set up job", 0.5], ["Run pnpm i --frozen-lockfile", 0.5], ["Add the shipped tests", 8], ["Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9", 0.25]]);
  assert.equal(workSeconds(prep), 0.25 * 60);
  const shard = stepped("install (shadcn, nova, 1/10)", [["Set up job", 0.5], ["Install test", 5.5]]);
  assert.equal(workSeconds(shard), 5.5 * 60);
  // ci.yml names the step as setupSteps reads it.
  assert.match(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8"), /^ {6}- name: Add the shipped tests$/m);
});

test("a container job's Initialize containers step is setup, so a slow image pull stays in the critical path and wall time but leaves the work time alone (#6040)", () => {
  const slowPull = stepped("browser (1/2)", [
    ["Set up job", 0.25],
    ["Initialize containers", 6.5],
    ["Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1", 0.5],
    ["Run pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115", 0.25],
    ["Run actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1", 0.25],
    ["Run pnpm i --frozen-lockfile", 0.25],
    ["End-to-end specs", 7],
    ["Stop containers", 0],
    ["Complete job", 0],
  ]);
  const graph = jobGraph(workflow);
  const jobs = [job("plan", 0, 0, 1), slowPull, job("ci", 15, 15, 16)];
  // Work time leaves Initialize containers out; critical path, wall time and runner time still report it.
  assert.equal(workSeconds(slowPull), 7 * 60);
  assert.equal(heldSeconds(slowPull), 15 * 60);
  const critical = criticalPath(jobs, graph).seconds;
  const work = criticalPath(jobs, graph, { work: true }).seconds;
  assert.equal(critical, 17 * 60);
  assert.equal(work, 9 * 60);
  assert.equal(wallTime(jobs, graph), 16 * 60);
  assert.equal(runnerTime(jobs, graph), 17 * 60);
  // A slow pull over the 12 min budget warns instead of failing against main's 10.4 min work baseline,
  // while a real regression in the test step still fails.
  assert.deepEqual(judge({ event: "pull_request", criticalSeconds: critical, workSeconds: work, baselineWorkSeconds: 10.4 * 60 }), { fail: false, warning: "over" });
  const slowTests = stepped("browser (1/2)", [["Set up job", 0.25], ["Initialize containers", 0.5], ["End-to-end specs", 13.5]]);
  const regressed = criticalPath([job("plan", 0, 0, 1), slowTests, job("ci", 14.25, 14.25, 15.25)], graph, { work: true }).seconds;
  assert.deepEqual(judge({ event: "pull_request", criticalSeconds: 16.25 * 60, workSeconds: regressed, baselineWorkSeconds: 10.4 * 60 }), { fail: true, reason: "confirm", warning: null });
  // ci.yml runs container jobs, whose built-in GitHub Actions setup step is "Initialize containers".
  assert.match(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8"), /^ {4}container:$/m);
});

test("the plan's yield to the merge queue is a wait for runners: the critical path and the work time leave it out, the runner time keeps it", () => {
  const plan = stepped("plan", [["Set up job", 0.5], ["Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1", 0.5], ["Yield to the merge queue", 12], ["Run pnpm i --frozen-lockfile", 0.5], ["Plan the tests", 0.5]]);
  assert.deepEqual(waitSteps.map(String), [String(/^Yield to the merge queue$/), String(/^Yield to main's screen-reader lane$/), String(/^Yield to the default branch$/)]);
  assert.equal(heldSeconds(plan), 2 * 60);
  assert.equal(workSeconds(plan), 0.5 * 60);
  const graph = jobGraph(workflow);
  const jobs = [plan, job("browser (1/2)", 14, 14, 20), job("ci", 20, 20, 21)];
  assert.equal(criticalPath(jobs, graph).seconds, (2 + 6 + 1) * 60);
  assert.equal(criticalPath(jobs, graph, { work: true }).seconds, (0.5 + 6 + 1) * 60);
  assert.equal(runnerTime(jobs, graph), (14 + 6 + 1) * 60);
  // ci.yml names the step as waitSteps reads it.
  assert.match(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8"), /^ {6}- name: Yield to the merge queue$/m);
});

test("the yield job's wait for main's CI in the org's busy repositories is a wait for runners too: the critical path and the work time leave it out (#3272)", () => {
  const graph = jobGraph(`name: CI
jobs:
  yield:
    runs-on: ubuntu-latest
  plan:
    runs-on: ubuntu-latest
  browser:
    needs: [plan, yield]
    strategy:
      matrix:
        shard: [1, 2]
    name: browser (\${{ matrix.shard }}/2)
  ci:
    needs: [plan, browser]
`);
  // job 138063554227 on #3272 ran a single step, "Yield to the default branch", for 16 minutes; everything else was fast.
  const yieldJob = stepped("yield", [["Set up job", 0], ["Yield to the default branch", 16], ["Complete job", 0]]);
  assert.equal(heldSeconds(yieldJob), 0);
  assert.equal(workSeconds(yieldJob), 0);
  const jobs = [yieldJob, job("plan", 0, 0, 1), job("browser (1/2)", 16, 16, 20), job("browser (2/2)", 16, 16, 19), job("ci", 20, 20, 21)];
  assert.deepEqual(criticalPath(jobs, graph).jobs.map((entry) => entry.name), ["plan", "browser (1/2)", "ci"]);
  assert.equal(criticalPath(jobs, graph).seconds, (1 + 4 + 1) * 60);
  assert.equal(criticalPath(jobs, graph, { work: true }).seconds, (1 + 4 + 1) * 60);
  // ci.yml names the step as waitSteps reads it.
  assert.match(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8"), /^ {6}- name: Yield to the default branch$/m);
});

test("main's baseline carries the median work time of the same runs, once all of them recorded one, and the previous full run is the newest full, non-fallback record of the pull request's earlier runs", () => {
  const run = (minutes, work) => ({ attempt: 1, record: { criticalPathSeconds: minutes * 60, workPathSeconds: work === undefined ? undefined : work * 60, jobs: [{ job: "plan", conclusion: "success" }] } });
  // Work times from fewer than baselineRuns runs make no work baseline yet.
  const partial = baseline([run(10, 6), run(11, 7), run(9), run(12, 8), run(13)]);
  assert.deepEqual(partial.workValues.map((value) => value / 60), [6, 7, 8]);
  assert.equal(partial.workSeconds, null);
  const main = baseline([run(10, 6), run(11, 7), run(9, 5), run(12, 8), run(13, 9)]);
  assert.equal(main.workSeconds, 7 * 60);
  const record = (full, fallback, work, conclusion = "success") => ({ full, fallback, workPathSeconds: work * 60, jobs: [{ job: "plan", conclusion: "success" }, { job: "browser (1/2)", conclusion }, { job: "ci-budget", conclusion: "failure" }] });
  assert.equal(previousFull([null, record(false, false, 3), record(true, true, 20), record(true, false, 9), record(true, false, 5)]), 9 * 60);
  assert.equal(previousFull([record(false, false, 3)]), null);
  // A record from before work times were kept does not count.
  assert.equal(previousFull([{ full: true, fallback: false, criticalPathSeconds: 600 }]), null);
  // Nor does a run that did not pass: a flaky push fail-fast did not cancel (a fork's pull request, a
  // rate-limit stop, its deadline) ended its chain early. ci-budget's own verdict and fail-fast do not count.
  assert.equal(previousFull([record(true, false, 4, "failure"), record(true, false, 9)]), 9 * 60);
  assert.equal(previousFull([record(true, false, 4, "cancelled")]), null);
  assert.equal(previousFull([{ ...record(true, false, 9), jobs: [...record(true, false, 9).jobs, { job: "fail-fast", conclusion: "failure" }] }]), 9 * 60);
  assert.equal(previousFull([{ full: true, fallback: false, workPathSeconds: 600 }]), null, "a record without its jobs shows no pass");
});

/**
 * The previous full run's work time from a pull request's earlier runs (newest first, as `[id, record]`
 * with a null record for a run that kept none), and the pages and records it read.
 */
async function previousWork(runs, runId = "this") {
  const pages = [];
  const read = [];
  const seconds = await previousRunWorkFrom({
    runId,
    runsPage: async (page) => {
      pages.push(page);
      return runs.slice((page - 1) * previousRuns.perPage, page * previousRuns.perPage).map(([id]) => ({ id }));
    },
    recordOf: async (id) => {
      read.push(id);
      return runs.find(([candidate]) => candidate === id)[1];
    },
  });
  return { minutes: seconds === null ? null : seconds / 60, pages, read };
}

test("the previous full run is read past the runs that kept no timings, as fail-fast's cancelled ones, up to five that did, within three pages", async () => {
  assert.deepEqual(previousRuns, { records: 5, pages: 3, perPage: 20 });
  const record = (full, fallback, work, conclusion = "success") => ({ full, fallback, workPathSeconds: work * 60, jobs: [{ job: "plan", conclusion: "success" }, { job: "browser (1/2)", conclusion }, { job: "ci-budget", conclusion: "failure" }] });
  // As before when every run kept its timings: this run left out, newest first, the first full one, read no further.
  const kept = [["this", null], ["a", record(false, false, 3)], ["b", record(true, true, 20)], ["c", record(true, false, 9)], ["d", record(true, false, 5)]];
  assert.deepEqual(await previousWork(kept), { minutes: 9, pages: [1], read: ["a", "b", "c"] });
  // Nor further than five that kept timings, none of them full.
  const reduced = Array.from({ length: 7 }, (_, index) => [`r${index}`, record(false, false, 3)]);
  assert.deepEqual(await previousWork([...reduced, ["full", record(true, false, 9)]]), { minutes: null, pages: [1], read: ["r0", "r1", "r2", "r3", "r4"] });
  // A flaky push that fail-fast did not cancel kept timings but did not pass: it counts toward the five, and is passed over.
  assert.deepEqual(await previousWork([["flaky", record(true, false, 4, "failure")], ["full", record(true, false, 9)]]), { minutes: 9, pages: [1], read: ["flaky", "full"] });
  // Six cancelled pushes no longer hide the full run before them, so its verdict stays a warning.
  const cancelled = Array.from({ length: 6 }, (_, index) => [`x${index}`, null]);
  const found = await previousWork([...cancelled, ["full", record(true, false, 9)]]);
  assert.deepEqual(found, { minutes: 9, pages: [1], read: [...cancelled.map(([id]) => id), "full"] });
  assert.deepEqual(verdict({ work: 12, earlier: null }), { fail: true, reason: "confirm", warning: null });
  assert.deepEqual(verdict({ work: 12, earlier: found.minutes }), { fail: false, warning: "unconfirmed" });
  // On the second page, and never past the third.
  const many = Array.from({ length: 25 }, (_, index) => [`y${index}`, null]);
  assert.deepEqual((await previousWork([...many, ["full", record(true, false, 9)]])).minutes, 9);
  const none = await previousWork(Array.from({ length: 100 }, (_, index) => [`z${index}`, null]));
  assert.deepEqual({ minutes: none.minutes, pages: none.pages, read: none.read.length }, { minutes: null, pages: [1, 2, 3], read: 60 });
});

const min = 60;
/** A pull request run's verdict: `work` minutes of work (setup left out), `critical` minutes of critical path, against main's `main` minutes of work, with `earlier` minutes from its earlier attempt or previous full run. */
const verdict = ({ critical = 13, work, main = 7, earlier = null, fallback = false, event = "pull_request" }) =>
  judge({ event, fallback, criticalSeconds: critical * min, workSeconds: work * min, baselineWorkSeconds: main === null ? null : main * min, earlierWorkSeconds: earlier === null ? null : earlier * min });

test("only a pull request over the budget is judged, and not a full-suite fallback run", () => {
  const limit = (budget.targetMinutes * (1 + budget.margin));
  assert.deepEqual(verdict({ critical: limit, work: 30 }), { fail: false, warning: null });
  for (const event of ["push", "merge_group", "workflow_dispatch"]) assert.deepEqual(verdict({ event, critical: 40, work: 35 }), { fail: false, warning: null });
  assert.deepEqual(verdict({ fallback: true, critical: 40, work: 35, earlier: 35 }), { fail: false, warning: "fallback" });
  // Over the budget, its work within 3 minutes of main's: a slow runner, more likely than this change.
  assert.deepEqual(verdict({ work: 10 }), { fail: false, warning: "over" });
  assert.equal(budget.regressionMinutes, 3);
});

test("work more than 3 minutes over main's fails when the earlier attempt or the previous full run was over too, warns when it was not, and asks for a re-run when there is neither", () => {
  assert.deepEqual(verdict({ work: 10.5, earlier: 10.2 }), { fail: true, reason: "regression", warning: null });
  assert.deepEqual(verdict({ work: 10.5, earlier: 8 }), { fail: false, warning: "unconfirmed" });
  // A pull request pushed once is not let through: it fails until a second run of all its jobs says the same.
  assert.deepEqual(verdict({ work: 10.5 }), { fail: true, reason: "confirm", warning: null });
  // Without main's work baseline there is no comparison.
  assert.deepEqual(verdict({ work: 9, main: null }), { fail: false, warning: "no-baseline" });
});

test("the ceiling is on work time too, 10 minutes or half again main's work, whichever is more, and a single slow run past it only asks for a re-run", () => {
  assert.equal(budget.ceilingMinutes, 10);
  assert.equal(budget.ceilingFactor, 1.5);
  // Run 39713764485: 38.8 minutes on a slow network; most of it setup, so its work is near main's.
  assert.deepEqual(verdict({ critical: 38.8, work: 9 }), { fail: false, warning: "over" });
  // Without main's work baseline, even a repeated slow run cannot be compared safely.
  assert.deepEqual(verdict({ critical: 20, work: 15.5, main: null, earlier: 16 }), { fail: false, warning: "no-baseline" });
  assert.deepEqual(verdict({ critical: 20, work: 15.5, main: null }), { fail: false, warning: "no-baseline" });
  assert.deepEqual(verdict({ critical: 20, work: 15.5, main: null, earlier: 9 }), { fail: false, warning: "no-baseline" });
  // Main at 12 minutes of work: the ceiling is 18, past main's and 3 minutes it is a regression first.
  assert.deepEqual(verdict({ critical: 25, work: 18.5, main: 12, earlier: 19 }), { fail: true, reason: "ceiling", warning: null });
  assert.deepEqual(verdict({ critical: 25, work: 16, main: 12, earlier: 16 }), { fail: true, reason: "regression", warning: null });
});

test("an earlier attempt confirms only when every job of it passed: after a cancel, a failure or a skip a failure caused, the previous full run decides", async () => {
  const graph = jobGraph(workflow);
  const at = (attempt, list) => list.map((entry) => ({ ...entry, run_attempt: attempt }));
  const fresh = at(2, [job("plan", 0, 0, 1), job("browser (1/2)", 1, 1, 13), job("ci", 13, 13, 14), job("ci-budget", 14, 14, 15)]);
  // As probe run 41331160904 left its first attempt: checks failed, fail-fast cancelled the rest,
  // and ci-budget ended cancelled with its end before its start.
  const cancelled = at(1, [job("plan", 0, 0, 1), job("checks", 1, 1, 2, "failure"), job("browser (1/2)", 1, 1, 3, "cancelled"), job("ci", 3, 3, 3, "cancelled"), job("ci-budget", 4, 4, 3.99, "cancelled")]);
  const whole = at(1, [job("plan", 0, 0, 1), job("browser (1/2)", 1, 1, 12), job("ci", 12, 12, 13), job("ci-budget", 13, 13, 14)]);
  assert.equal(passedAttempt(cancelled), false);
  assert.equal(passedAttempt(whole), true);
  // ci-budget's own verdict and the watcher do not count, and a skip a green run makes too (install-github on a pull request) is a pass.
  assert.equal(passedAttempt([...whole.slice(0, -1), { ...whole.at(-1), conclusion: "failure" }, { ...job("fail-fast", 0, 0, 14, "cancelled"), run_attempt: 1 }, { ...job("install-github", 0, null, null, "skipped"), run_attempt: 1 }]), true);
  // A flake that failed fast, with nothing cancelled (fail-fast had stopped watching), and ci-budget still ran.
  const flaky = at(1, [job("plan", 0, 0, 1), job("browser (1/2)", 1, 1, 2, "failure"), job("ci", 2, 2, 3, "failure"), job("ci-budget", 3, 3, 4)]);
  assert.equal(passedAttempt(flaky), false);
  // A dependent skipped because of a failure: motion-coverage after ci failed on coverage.
  const skippedAfter = at(1, [job("plan", 0, 0, 1), job("browser (1/2)", 1, 1, 12), job("ci", 12, 12, 13, "failure"), job("motion-coverage", 13, null, null, "skipped"), job("ci-budget", 13, 13, 14)]);
  assert.equal(passedAttempt(skippedAfter), false);
  assert.equal(passedAttempt(skippedAfter.filter((entry) => entry.name !== "ci")), true, "the skip alone, as a green run's, would pass");
  assert.equal(passedAttempt(at(1, [job("ci-budget", 0, 0, 1)])), false, "no job but ci-budget is no evidence");
  const evidence = (before, previousMinutes) => {
    const calls = [];
    const result = earlierWork({
      attempt: "2",
      jobs: fresh,
      graph,
      attemptJobs: async (number) => (calls.push(`attempt ${number}`), before),
      previous: async () => (calls.push("previous"), previousMinutes === null ? null : previousMinutes * 60),
    });
    return result.then((value) => ({ ...value, minutes: value.seconds === null ? null : value.seconds / 60, calls }));
  };
  // A whole attempt 1 still confirms, as before: its own work path, and nothing else read.
  const confirmed = await evidence(whole, 9);
  assert.deepEqual({ from: confirmed.from, calls: confirmed.calls }, { from: "attempt 1 of this run", calls: ["attempt 1"] });
  assert.equal(confirmed.seconds, criticalPath(whole, graph, { work: true }).seconds);
  // A cancelled one falls back to the previous full run, or to none, so a regression still needs two runs past it.
  const fallback = await evidence(cancelled, 16);
  assert.deepEqual({ from: fallback.from, minutes: fallback.minutes, calls: fallback.calls }, { from: "the pull request's previous full run", minutes: 16, calls: ["attempt 1", "previous"] });
  const none = await evidence(cancelled, null);
  assert.deepEqual({ seconds: none.seconds, from: none.from }, { seconds: null, from: null });
  assert.deepEqual(verdict({ critical: 25, work: 16, main: 12, earlier: none.minutes }), { fail: true, reason: "confirm", warning: null });
  assert.deepEqual(verdict({ critical: 25, work: 16, main: 12, earlier: fallback.minutes }), { fail: true, reason: "regression", warning: null });
  for (const before of [flaky, skippedAfter]) assert.deepEqual((await evidence(before, 16)).from, "the pull request's previous full run");
  // Without it, the cut-short attempt's work time would have excused the regression.
  assert.deepEqual(verdict({ critical: 25, work: 16, main: 12, earlier: criticalPath(cancelled, graph, { work: true }).seconds / 60 }), { fail: false, warning: "unconfirmed" });
  // Re-run failed jobs (not afresh) never reads the earlier attempt.
  const kept = await earlierWork({ attempt: "2", jobs: [...fresh, { ...job("plan", 0, 0, 1), run_attempt: 1 }], graph, attemptJobs: async () => assert.fail("read"), previous: async () => null });
  assert.deepEqual(kept, { seconds: null, from: null });
});

test("an earlier attempt confirms only when this attempt ran its jobs afresh, as after Re-run all jobs", () => {
  const ran = (attempt) => ({ name: "plan", conclusion: "success", run_attempt: attempt });
  assert.equal(freshAttempt([ran(2), ran(2), { ...ran(1), conclusion: "skipped" }], 2), true);
  // Re-run failed jobs keeps the jobs that passed, with their times, so the attempt repeats the last.
  assert.equal(freshAttempt([ran(2), ran(1)], 2), false);
  assert.equal(freshAttempt([ran(1)], 1), true);
});

const answer = (status, body = "{}", headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: new globalThis.Headers(headers), text: async () => body, json: async () => JSON.parse(body), arrayBuffer: async () => Buffer.from(body) });

/** A fake fetch that answers from `answers` in turn (an Error is thrown), and the waits asked of `sleep`. */
function fake(answers) {
  const calls = [];
  const waits = [];
  return { calls, waits, fetch: async (url) => { calls.push(url); const next = answers[Math.min(calls.length - 1, answers.length - 1)]; if (next instanceof Error) throw next; return next; }, sleep: async (seconds) => { waits.push(seconds); } };
}

test("a 5xx or 429 is retried with a wait that grows to about a minute", async () => {
  const api = fake([answer(503), answer(502), answer(429), answer(500), answer(504), answer(200, '{"ok":1}')]);
  assert.deepEqual(await get("https://api.example/x", "t", api), { ok: 1 });
  assert.equal(api.calls.length, retry.tries);
  assert.deepEqual(api.waits, [10, 20, 40, 60, 60]);
});

test("Retry-After sets the wait, within two minutes", async () => {
  const api = fake([answer(429, "{}", { "retry-after": "7" }), answer(503, "{}", { "retry-after": "900" }), answer(200, "{}")]);
  await get("https://api.example/x", "t", api);
  assert.deepEqual(api.waits, [7, 120]);
  assert.equal(backoffSeconds(1, "soon"), 10);
  assert.equal(backoffSeconds(1, ""), 10);
  assert.equal(backoffSeconds(1, undefined), 10);
});

test("a GitHub that never answers throws ApiUnavailable, for a 5xx and for a failed connection", async () => {
  const down = fake([answer(503, "busy")]);
  await assert.rejects(get("https://api.example/x", "t", down), (error) => error instanceof ApiUnavailable && /503 on 6 tries: busy/.test(error.message));
  assert.equal(down.calls.length, retry.tries);
  const gone = fake([new Error("socket hang up")]);
  await assert.rejects(get("https://api.example/x", "t", gone), (error) => error instanceof ApiUnavailable && /did not answer: socket hang up/.test(error.message));
  assert.equal(gone.calls.length, retry.tries);
});

test("a connection GitHub closes while it sends the body is retried, as a failed connection is", async () => {
  const cut = { ...answer(200), json: async () => { throw new TypeError("terminated", { cause: new Error("other side closed") }); } };
  const api = fake([cut, answer(200, '{"ok":1}')]);
  assert.deepEqual(await get("https://api.example/x", "t", api), { ok: 1 });
  assert.equal(api.calls.length, 2);
  assert.deepEqual(api.waits, [10]);
  const never = fake([cut]);
  await assert.rejects(get("https://api.example/x", "t", never), (error) => error instanceof ApiUnavailable && /did not answer: terminated/.test(error.message));
  assert.equal(never.calls.length, retry.tries);
});

test("a request that stalls is given up after its own timeout and retried, as a failed connection is (#5156)", { timeout: 4000 }, async () => {
  const calls = [];
  const waits = [];
  // Answers only when its signal aborts, as a connection GitHub stops answering does. The timer holds the event
  // loop open for a while, as a real socket does (AbortSignal.timeout's own timer does not), and lets go after
  // 5 s, so a get() with no timeout fails this test instead of hanging the suite.
  const stalled = async (url, { signal } = {}) => {
    calls.push(url);
    const socket = setTimeout(() => {}, 5000);
    return new Promise((_, reject) => signal?.addEventListener("abort", () => { clearTimeout(socket); reject(signal.reason); }));
  };
  const api = { fetch: async (url, init) => (calls.length === 0 ? stalled(url, init) : (calls.push(url), answer(200, '{"ok":1}'))), sleep: async (seconds) => { waits.push(seconds); }, timeoutSeconds: 0.01 };
  assert.deepEqual(await get("https://api.example/x", "t", api), { ok: 1 });
  assert.equal(calls.length, 2);
  assert.deepEqual(waits, [10]);
  const never = { fetch: stalled, sleep: async () => {}, timeoutSeconds: 0.01 };
  calls.length = 0;
  await assert.rejects(get("https://api.example/x", "t", never), (error) => error instanceof ApiUnavailable && /did not answer/.test(error.message));
  assert.equal(calls.length, retry.tries);
});

test("every try's worst case, 6 timeouts and their waits, ends within ci-budget's 15-minute job", () => {
  let seconds = 0;
  for (let tries = 1; tries <= retry.tries; tries += 1) seconds += retry.requestSeconds + (tries < retry.tries ? backoffSeconds(tries, null) : 0);
  assert.ok(seconds < 10 * 60, `${seconds} s`);
});

test("a 4xx other than 429 throws at once, as an ordinary error", async () => {
  for (const status of [401, 403, 404, 422]) {
    const api = fake([answer(status, "no")]);
    await assert.rejects(get("https://api.example/x", "t", api), (error) => !(error instanceof ApiUnavailable) && error.message.includes(`answered ${status}: no`));
    assert.equal(api.calls.length, 1);
    assert.deepEqual(api.waits, []);
  }
});

test("a download follows its redirect to storage and returns the bytes", async () => {
  const api = fake([answer(302, "", { location: "https://storage.example/z" }), answer(200, "zip")]);
  const bytes = await get("https://api.example/x", "t", { ...api, raw: true });
  assert.equal(bytes.toString(), "zip");
  assert.equal(api.calls[1], "https://storage.example/z");
});

test("a run GitHub will not answer for reports budget unavailable, failing a pull request and passing elsewhere; any other error still fails it", () => {
  const logged = [];
  const summary = join(scratchDir("budget-"), "summary.md");
  assert.equal(reportUnavailable(new ApiUnavailable("x answered 503"), summary, (line) => logged.push(line)), 0);
  assert.match(logged[0], /^::warning::Budget unavailable: .*x answered 503/);
  assert.match(readFileSync(summary, "utf8"), /Budget unavailable/);
  assert.equal(reportUnavailable(new ApiUnavailable("y"), undefined, () => {}), 0);
  const failed = [];
  assert.equal(reportUnavailable(new ApiUnavailable("z"), undefined, (line) => failed.push(line), "pull_request"), 1);
  assert.match(failed[0], /^::error::Budget unavailable/);
  assert.throws(() => reportUnavailable(new Error("x answered 404"), summary), /404/);
});

/**
 * Runs ci-budget on a pull request run whose jobs are `jobs`. Main's lane runs are `lists`, one per answer (the last
 * repeats), each run `{ id, sha, jobs }`; `commits` are main's latest. `earlier` is the previous full run's record.
 */
async function budgetRun(jobs, { status = 0, specs = "all", lists = [[]], commits = ["tip"], earlier = null } = {}) {
  const saved = { fetch: globalThis.fetch, log: console.log, base: retry.baseSeconds, env: { ...process.env } };
  const logged = [];
  const asked = [];
  const out = join(scratchDir("budget-"), "record.json");
  Object.assign(process.env, { GH_TOKEN: "t", GITHUB_REPOSITORY: "o/r", RUN_ID: "1", RUN_ATTEMPT: "1", EVENT: "pull_request", FALLBACK: "false", HEAD_REF: earlier ? "b" : "", SCREEN_READER_SPECS: specs });
  delete process.env["GITHUB_STEP_SUMMARY"];
  retry.baseSeconds = 0;
  console.log = (line) => logged.push(line);
  const answers = [...lists];
  globalThis.fetch = async (url) => {
    const text = String(url);
    asked.push(text);
    const answer = (body) => new globalThis.Response(JSON.stringify(body), { status: 200 });
    if (text.includes("/commits?")) return answer(commits.map((sha) => ({ sha })));
    if (text.includes("/screen-reader.yml/")) return answer({ workflow_runs: (answers.length > 1 ? answers.shift() : answers[0]).map((run) => ({ id: run.id, head_sha: run.sha, run_attempt: 1, conclusion: "success" })) });
    if (text.includes("/jobs?")) {
      const list = lists.flat().find((run) => text.includes(`/runs/${run.id}/`))?.jobs ?? jobs;
      return answer({ total_count: list.length, jobs: list });
    }
    if (text.includes("branch=b")) return answer({ workflow_runs: [{ id: 900 }] });
    if (text.includes("/runs/900/artifacts")) return answer({ artifacts: [{ expired: false, archive_download_url: "https://x/zip" }] });
    if (text === "https://x/zip") return new globalThis.Response(zip("ci-timings.json", Buffer.from(JSON.stringify(earlier)), 0), { status: 200 });
    return answer(text.includes("/artifacts") ? { artifacts: [] } : { workflow_runs: [] });
  };
  try {
    assert.equal(await main(["--out", out]), status, logged.join("\n"));
  } finally {
    globalThis.fetch = saved.fetch;
    console.log = saved.log;
    retry.baseSeconds = saved.base;
    for (const key of Object.keys(process.env)) if (!(key in saved.env)) delete process.env[key];
    Object.assign(process.env, saved.env);
  }
  return { logged, asked, said: logged.filter((line) => /^::(?:warning|error)::The screen-reader lane/.test(line)), record: JSON.parse(readFileSync(out, "utf8")) };
}

/** A pull request's lane, one job per screen reader, in minutes of work time. */
const lane = (voiceOverMinutes, nvdaMinutes) => [job("plan", 0, 0, 1), job("screen-reader / voiceover (macos-26)", 1, 1, 1 + voiceOverMinutes), job("screen-reader / nvda (windows-2025)", 1, 1, 1 + nvdaMinutes), job("ci", 30, 30, 31)];
const mainRun = (id, sha, voiceOverMinutes, nvdaMinutes = 5) => ({ id, sha, jobs: mainLane(voiceOverMinutes, nvdaMinutes) });

test("an old list of main's lane runs neither fails a pull request nor excuses one, and a quiet main's latest run counts", async () => {
  const slowNow = [mainRun(20, "tip", 24.2)];
  const fastNow = [mainRun(21, "tip", 17.3)];
  const oldFast = [mainRun(22, "old", 17.3)];
  const oldSlow = [mainRun(23, "old", 24.2)];
  // Main takes 24.2 min now, and the first answer says 17.3: the pull request only warns, against the current time.
  for (const lists of [[slowNow], [oldFast, slowNow]]) {
    const { said } = await budgetRun(lane(25.3, 5), { lists });
    assert.equal(said.length, 1);
    assert.match(said[0], /^::warning::.*voiceover \(macos-26\) took 25\.3 min.*within 3 min of main's own \(24\.2 min/);
  }
  // The other way round, the old list does not excuse a lane main has since made faster.
  const { said: slower } = await budgetRun(lane(25.3, 5), { lists: [oldSlow, fastNow], status: 1 });
  assert.match(slower[0], /^::error::.*more than 3 min over main's own \(17\.3 min\)/);
  // Nothing but old lists, or none at all: main's time is unknown, and the message claims nothing about it.
  for (const lists of [[oldFast], [oldSlow], [[]]]) {
    const { said, record } = await budgetRun(lane(25.3, 5), { lists, status: 1 });
    assert.match(said[0], /^::error::.*Main's own time could not be established/);
    assert.doesNotMatch(said[0], /17\.3|24\.2/);
    assert.deepEqual(record.laneBaseline, {});
  }
  // Main has not moved for days: its newest commit's run is as old, and is what main takes now.
  assert.match((await budgetRun(lane(25.3, 5), { commits: ["daysOld"], lists: [[mainRun(24, "daysOld", 24.2)]] })).said[0], /^::warning::.*main's own \(24\.2 min/);
});

test("each screen reader is held to main's own time for it, and only when the run had every spec", async () => {
  const lists = [[mainRun(20, "tip", 24.2)]];
  // VoiceOver's time on main excuses no slow NVDA, whether NVDA is the slowest job or not.
  const nvda = await budgetRun(lane(20, 26), { lists, status: 1 });
  assert.equal(nvda.said.length, 1);
  assert.match(nvda.said[0], /^::error::.*nvda \(windows-2025\) took 26\.0 min.*main's own \(5\.0 min\)/);
  const both = await budgetRun(lane(26.5, 26), { lists, status: 1 });
  assert.match(both.said.find((line) => line.includes("voiceover")), /^::warning::/);
  assert.match(both.said.find((line) => line.includes("nvda")), /^::error::/);
  // One spec that takes as long as main's every spec is not main's slowness.
  const partial = await budgetRun(lane(26, 5), { lists, specs: "registry/ouro/e2e/screen-reader/menu.sr.spec.ts", status: 1 });
  assert.match(partial.said[0], /^::error::.*Main's lane runs every spec and this run did not/);
  assert.ok(!partial.asked.some((url) => url.includes("/screen-reader.yml/")));
  // More than the allowance over main's fails, and a lane within its budget is never compared.
  assert.match((await budgetRun(lane(27.3, 5), { lists, status: 1 })).said[0], /^::error::.*more than 3 min over main's own \(24\.2 min\)/);
  assert.deepEqual((await budgetRun(lane(24, 24), { lists })).said, []);
});

test("the previous full run confirms a slow lane only by the same screen reader's time on the same specs", async () => {
  const lists = [[mainRun(20, "tip", 5)]];
  const earlier = (laneWork, laneSpecs = "all") => ({ full: true, fallback: false, jobs: [{ job: "plan", conclusion: "success" }], workPathSeconds: 300, laneSpecs, laneWork });
  const slow = { "voiceover (macos-26)": 26 * 60, "nvda (windows-2025)": 5 * 60 };
  assert.match((await budgetRun(lane(26, 5), { lists, earlier: earlier(slow), status: 1 })).said[0], /as the pull request's previous full run's was \(26\.0 min\)/);
  assert.match((await budgetRun(lane(5, 26), { lists, earlier: earlier(slow) })).said[0], /^::warning::.*previous full run's \(5\.0 min\) was not/);
  // One spec's quick run says nothing about every spec's.
  assert.match((await budgetRun(lane(26, 5), { lists, earlier: earlier({ "voiceover (macos-26)": 240 }, "one.sr.spec.ts"), status: 1 })).said[0], /with no earlier attempt or full run/);
});

test("the run prints the screen-reader lane's line and records it, both when the lane ran and when it did not", async () => {
  const at = (minutes) => new Date(Date.UTC(2026, 9, 20, 12, minutes)).toISOString();
  const laneJobs = [
    { ...job("plan", 0, 0, 1) },
    { ...job("Screen-reader yield", 1, 1, 9), steps: [{ name: "Yield to main's screen-reader lane", started_at: at(1), completed_at: at(9) }] },
    { ...job("screen-reader / voiceover (macos-26)", 9, 9, 30) },
    { ...job("ci", 30, 30, 31) },
  ];
  const ran = await budgetRun(laneJobs);
  assert.ok(ran.logged.includes("Screen-reader lane: critical path **21.0 min** (its jobs; the yield's wait of 8.0 min left out), work time **21.0 min**; budget 20 min, judged past 24.0 min (its 20% margin): within it."), ran.logged.join("\n"));
  assert.deepEqual([ran.record.laneRan, ran.record.laneCriticalPathSeconds, ran.record.laneYieldSeconds, ran.record.laneBudgetMinutes], [true, 21 * 60, 8 * 60, 20]);
  // A lane past the budget and its margin, with nothing earlier to confirm it, fails the pull request's run.
  const slow = await budgetRun([{ ...job("plan", 0, 0, 1) }, { ...job("screen-reader / voiceover (macos-26)", 1, 1, 26) }, { ...job("ci", 26, 26, 27) }], { status: 1 });
  assert.match(slow.said[0], /^::error::The screen-reader lane's voiceover \(macos-26\) took 25\.0 min of work time, past the lane's budget of 20 min,/);
  // #7719's own lane passes beside main's of half an hour later (run 52853343978), which took as long.
  const asMain = await budgetRun([job("plan", 0, 0, 1), voiceOver("screen-reader", { setup: 126, tests: 1508, rest: 10 }), job("ci", 28, 28, 29)], { lists: [[{ id: 2, sha: "tip", jobs: [voiceOver("lane", { setup: 105, tests: 1502, rest: 7 })] }]] });
  assert.match(asMain.said[0], /^::warning::.*took 25\.3 min of work time, past the lane's budget of 20 min, but within 3 min of main's own \(25\.1 min/);
  assert.ok(asMain.logged.some((line) => line.endsWith("past it; main's own voiceover (macos-26) takes 25.1 min, so this one fails past 28.1 min.")), asMain.logged.join("\n"));
  assert.deepEqual(asMain.record.laneBaseline, { "voiceover (macos-26)": { workSeconds: 1509, workRuns: [1509] } });
  assert.deepEqual([asMain.record.laneSpecs, asMain.record.laneWork], ["all", { "voiceover (macos-26)": 1518 }]);
  const none = await budgetRun([{ ...job("plan", 0, 0, 1) }, { ...job("ci", 1, 1, 2) }]);
  assert.ok(none.logged.some((line) => line.startsWith("Screen-reader lane: not run in this run")), none.logged.join("\n"));
  assert.deepEqual([none.record.laneRan, none.record.laneCriticalPathSeconds, none.record.laneWorkPathSeconds], [false, null, null]);
});

test("jobs answer, then the recent runs read gets 502s: the pull request run reports budget unavailable and exits 1", async () => {
  const saved = { fetch: globalThis.fetch, log: console.log, base: retry.baseSeconds, env: { ...process.env } };
  const logged = [];
  Object.assign(process.env, { GH_TOKEN: "t", GITHUB_REPOSITORY: "o/r", RUN_ID: "1", RUN_ATTEMPT: "1", EVENT: "pull_request", FALLBACK: "false" });
  delete process.env["GITHUB_STEP_SUMMARY"];
  retry.baseSeconds = 0;
  console.log = (line) => logged.push(line);
  globalThis.fetch = async (url) => String(url).includes("/jobs?")
    ? new globalThis.Response(JSON.stringify({ total_count: 0, jobs: [] }), { status: 200 })
    : new globalThis.Response("bad gateway", { status: 502 });
  try {
    assert.equal(await main(["--out", join(scratchDir("budget-"), "unused.json")]), 1);
  } finally {
    globalThis.fetch = saved.fetch;
    console.log = saved.log;
    retry.baseSeconds = saved.base;
    process.env = saved.env;
  }
  assert.ok(logged.some((line) => line.startsWith("::error::Budget unavailable")));
});

test("an empty merge queue answer is retried and a recorded run list restores the baseline", async () => {
  // The IDs, attempts and conclusions are from GitHub's merge_group runs answer on 2026-12-31.
  const recorded = { workflow_runs: [
    { id: 52867169661, run_attempt: 1, conclusion: "success" },
    { id: 52866965846, run_attempt: 1, conclusion: "success" },
    { id: 52864510919, run_attempt: 1, conclusion: "success" },
    { id: 52862712899, run_attempt: 1, conclusion: "success" },
    { id: 52850254296, run_attempt: 1, conclusion: "success" },
  ] };
  const api = fake([answer(200, '{"total_count":0,"workflow_runs":[]}'), answer(200, JSON.stringify(recorded))]);
  const logged = [];
  const record = { criticalPathSeconds: 12.7 * 60, workPathSeconds: 11 * 60, jobs: [{ job: "ci", conclusion: "success" }] };
  const runs = () => get(mergeQueueRunsUrl("o/r"), "t", api).then((response) => response.workflow_runs);
  const main = baseline(await mergeQueueRunsFrom({ runs, recordOf: async () => record, sleep: api.sleep, log: (line) => logged.push(line) }, budget.baselineRuns));
  assert.deepEqual(api.waits, [backoffSeconds(1, null)]);
  assert.equal(main.workSeconds, 11 * 60);
  assert.deepEqual(judge({ event: "pull_request", criticalSeconds: 13.7 * 60, workSeconds: 11.7 * 60, baselineWorkSeconds: main.workSeconds }), { fail: false, warning: "over" });
  assert.equal(judge({ event: "pull_request", criticalSeconds: 20 * 60, workSeconds: 16 * 60, baselineWorkSeconds: main.workSeconds, earlierWorkSeconds: 16 * 60 }).fail, true);
  assert.ok(logged.some((line) => /returned 0 runs/.test(line)));
  assert.ok(logged.some((line) => /returned 5 runs/.test(line)));
  assert.ok(logged.some((line) => /5 .*records/.test(line)));
});

test("empty or unreadable merge queue records cannot fail a pull request against a missing baseline", async () => {
  const api = fake([answer(200, '{"total_count":0,"workflow_runs":[]}')]);
  const logged = [];
  const runs = () => get(mergeQueueRunsUrl("o/r"), "t", api).then((response) => response.workflow_runs);
  const main = baseline(await mergeQueueRunsFrom({ runs, recordOf: async () => assert.fail("no runs"), sleep: api.sleep, log: (line) => logged.push(line) }, budget.baselineRuns));
  assert.equal(api.calls.length, 3);
  assert.deepEqual(api.waits, [backoffSeconds(1, null), backoffSeconds(2, null)]);
  assert.equal(main.workSeconds, null);
  assert.deepEqual(verdict({ critical: 20, work: 15.5, main: null, earlier: 16 }), { fail: false, warning: "no-baseline" });
  assert.ok(logged.some((line) => /0 .*records/.test(line)));

  const noRecords = [];
  await mergeQueueRunsFrom({ runs: async () => [{ id: 52867169661, run_attempt: 1 }], recordOf: async () => null, log: (line) => noRecords.push(line) }, budget.baselineRuns);
  assert.ok(noRecords.some((line) => /returned 1 runs/.test(line)));
  assert.ok(noRecords.some((line) => /0 .*records/.test(line)));
});

test("a baseline API outage warns without failing an otherwise passing pull request", async () => {
  const saved = { fetch: globalThis.fetch, log: console.log, base: retry.baseSeconds, env: { ...process.env } };
  const logged = [];
  const out = join(scratchDir("budget-"), "record.json");
  Object.assign(process.env, { GH_TOKEN: "t", GITHUB_REPOSITORY: "o/r", RUN_ID: "1", RUN_ATTEMPT: "1", EVENT: "pull_request", FALLBACK: "false", HEAD_REF: "branch" });
  delete process.env["GITHUB_STEP_SUMMARY"];
  retry.baseSeconds = 0;
  console.log = (line) => logged.push(line);
  globalThis.fetch = async (url) => {
    const text = String(url);
    if (text.includes("/jobs?")) return answer(200, JSON.stringify({ total_count: 2, jobs: [job("plan", 0, 0, 1), job("ci", 1, 1, 17)] }));
    if (text.includes("event=merge_group")) return answer(502, "bad gateway");
    if (text.includes("branch=")) return answer(502, "earlier work should not be read");
    return answer(200, '{"workflow_runs":[]}');
  };
  try {
    assert.equal(await main(["--out", out]), 0);
  } finally {
    globalThis.fetch = saved.fetch;
    console.log = saved.log;
    retry.baseSeconds = saved.base;
    process.env = saved.env;
  }
  assert.ok(logged.some((line) => line.startsWith("::warning::Main's baseline")));
  assert.ok(logged.some((line) => line.includes("with no work time from a passing merge queue run")));
  assert.equal(JSON.parse(readFileSync(out, "utf8")).ceilingSeconds, null);
});

test("main's baseline reads the merge queue's passed runs, so a queue that cancels most of its groups still gives a work time and a ceiling above 10 minutes", async () => {
  const record = { criticalPathSeconds: 1464, workPathSeconds: 1373, jobs: [{ job: "plan", conclusion: "success" }] };
  // Of the latest 30 completed runs only two passed, as in ourostack/ouro-ui on 2026-11-26.
  const completed = [...Array.from({ length: 28 }, (_, index) => ({ id: index, run_attempt: 1, conclusion: "cancelled" })), { id: 100, run_attempt: 1, conclusion: "success" }, { id: 101, run_attempt: 1, conclusion: "success" }];
  const passed = Array.from({ length: 30 }, (_, index) => ({ id: 200 + index, run_attempt: 1, conclusion: "success" }));
  const github = (url) => (new URL(url).searchParams.get("status") === "success" ? passed : completed);
  const runs = async () => github(mergeQueueRunsUrl("o/r"));
  const recordOf = async (id) => (id === 100 || id === 101 || id >= 200 ? record : { jobs: [{ job: "x", conclusion: "cancelled" }] });
  const main = baseline(await mergeQueueRunsFrom({ runs, recordOf }, budget.baselineRuns));
  assert.equal(main.workSeconds, 1373);
  assert.equal(ceilingSeconds(main.workSeconds), 1.5 * 1373);
  // The pull request of 2026-11-26: work time 16.5 minutes, with the install path on its critical path.
  assert.deepEqual(judge({ event: "pull_request", criticalSeconds: 18.2 * 60, workSeconds: 16.5 * 60, baselineWorkSeconds: main.workSeconds, earlierWorkSeconds: 16.5 * 60 }), { fail: false, warning: "over" });
  assert.equal(judge({ event: "pull_request", criticalSeconds: 18.2 * 60, workSeconds: 16.5 * 60, baselineWorkSeconds: null, earlierWorkSeconds: 16.5 * 60 }).fail, false);
});

test("main's baseline skips scoped merge_group runs (full: false) and keeps reading until five full-suite runs are found", async () => {
  const fullRecord = (work) => ({ full: true, criticalPathSeconds: (work + 2) * 60, workPathSeconds: work * 60, jobs: [{ job: "plan", conclusion: "success" }] });
  const scopedRecord = { full: false, criticalPathSeconds: 120, workPathSeconds: 60, jobs: [{ job: "plan", conclusion: "success" }] };
  const runs = async () => [
    ...Array.from({ length: 8 }, (_, index) => ({ id: index + 1, run_attempt: 1 })),
    { id: 101, run_attempt: 1 },
    { id: 102, run_attempt: 1 },
    { id: 103, run_attempt: 1 },
    { id: 104, run_attempt: 1 },
    { id: 105, run_attempt: 1 },
    { id: 106, run_attempt: 1 },
  ];
  const seen = [];
  const recordOf = async (id) => {
    seen.push(id);
    return id < 100 ? scopedRecord : fullRecord(id - 90);
  };
  const main = baseline(await mergeQueueRunsFrom({ runs, recordOf }, budget.baselineRuns));
  assert.deepEqual(main.workValues.map((value) => value / 60), [11, 12, 13, 14, 15]);
  assert.equal(main.workSeconds, 13 * 60);
  assert.ok(!seen.includes(106), "stopped once five full-suite runs were found");
  assert.match(mergeQueueRunsUrl("o/r"), /per_page=100/);
});
