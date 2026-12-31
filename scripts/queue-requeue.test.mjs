// The merge queue's own case of #7199: an entry dropped only because its runner failed goes back in the queue, and
// one with a real failure stays out. The run is #7344's (CI run 52346893763): one design shard on a slow runner,
// the ci gate that repeats it, and an install shard that fail-fast cancelled.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { jobGraph } from "./ci-budget.mjs";
import { readJobLog, runnerFailure } from "./quarantine.mjs";
import { comment, entryState, marker, otherFailures, pullOf } from "./queue-requeue.mjs";
import { scratchDir } from "./scratch.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ciYml = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
const group = "5c5b545b2368f552fcf1fa44b5a1609b5674c37d";
const head = "f070dd172ab86aba48636ae748dda7672080c463";
const parents = ["2b4430a91d280fe5fbf3235fb9c5b3ce2b1a9810", head];

const lines = (...said) => said.map((one) => `2026-12-28T18:17:07.541Z ${one}`).join("\n");
const errors = (...said) => lines(...said.map((one) => `##[error]${one}`), "##[error]Process completed with exit code 1.");
const slow = "Ouro check could not judge every page: runner slow (calibration 93 ms vs baseline 15 ms). Out of time: /docs/ at 390×844 dark. Run this job again on another runner.";
const finding = "Ouro check found what the job's summary lists: fix it, or waive it with a reason in ouro-check.json. It also could not judge every page: runner slow (calibration 93 ms vs baseline 15 ms).";
const failedTest = lines(" FAIL  ouro-chromium (chromium) registry/ouro/components/ouro/tabs/tabs.test.tsx > Tabs > moves", "      Tests  1 failed | 20 passed (21)");
const job = (id, name, conclusion, extra = {}) => ({ id, name, conclusion, steps: 3, url: `https://github.com/o/r/actions/runs/5/job/${id}`, failedSteps: [], log: lines("Set up job"), ...extra });
const design = (said) => job(4, "design (4/28)", "failure", { failedSteps: ["Run ./.github/actions/check"], log: errors(said) });
const gate = (part = "design") => job(1, "ci", "failure", { failedSteps: ["Every part passed, or was forgiven as quarantined"], log: errors(`The ${part} jobs did not pass (failure): see them above this run's ci check.`) });
const install = (extra) => job(6, "install (shadcn, nova, 3/10)", "cancelled", extra);
const rest = [job(2, "plan", "success"), job(7, "ci-budget", "cancelled", { steps: 0 }), job(8, "screen-reader", "skipped")];
const run = (...jobs) => ({ id: "5", attempt: 1, workflow: ciYml, jobs: [...jobs, ...rest] });

test("a merge group's run failed for its runner when the slow shard and its gate are all that failed", () => {
  const verdict = runnerFailure(run(design(slow), gate(), install()));
  assert.equal(verdict.runner, true, verdict.problems.join("; "));
  assert.deepEqual(verdict.jobs.map((one) => one.job), ["design (4/28)"]);
  assert.match(verdict.jobs[0].why, /^runner slow \(calibration 93 ms/);
  const shutdown = job(9, "browser (3/12)", "failure", { log: lines("##[error]The runner has received a shutdown signal. This can happen when the runner service is stopped.") });
  const pull = job(10, "design (5/28)", "failure", { failedSteps: ["Initialize containers"], log: lines("##[error]Docker pull failed with exit code 1") });
  // A second slow shard, and a failed pull, that were cancelled before their last steps ended.
  const late = runnerFailure(run(design(slow), { ...design(slow), id: 5, name: "design (5/28)", conclusion: "cancelled" }, gate(), { ...pull, id: 11, name: "design (6/28)", conclusion: "cancelled" }));
  assert.deepEqual(late.problems, []);
  assert.deepEqual(late.jobs.map((one) => one.job), ["design (4/28)", "design (5/28)", "design (6/28)"]);
  // A script shard prints other runners' failures as its fixtures, and a job that never started has no log.
  const fixtures = job(9, "scripts (2/3)", "cancelled", { log: lines("  ✘  1 [site-latency] › a.spec.ts:1:3 › depth (1.2s)", "✔ a failing spec is reported (3.1ms)") });
  assert.deepEqual(runnerFailure(run(design(slow), gate(), fixtures, install({ steps: 0, log: "" }))).problems, []);
  const uploads = { ...pull, failedSteps: [...pull.failedSteps, "Run ./.github/actions/upload-artifact"] };
  assert.deepEqual(runnerFailure(run(uploads)).jobs.map((one) => one.why), ["its container image could not be pulled"]);
  assert.deepEqual(runnerFailure(run(shutdown, pull)).jobs.map((one) => one.why), ["its container image could not be pulled", "GitHub shut its runner down"]);
});

test("a browser shard whose container image could not be downloaded failed for its runner, though its log names no test", async () => {
  // As GitHub reported it in #7774: the uploads run whatever happened, and fail without the checkout.
  const upload = "Run ./.github/actions/upload-artifact";
  const shard = { ...job(10, "browser (10/12)", "failure", { failedSteps: ["Initialize containers", upload, upload, upload] }), log: undefined };
  const cut = lines("##[warning]Docker pull failed with exit code 1, back off 2.137 seconds before retry.");
  const whole = lines("##[warning]Docker pull failed with exit code 1, back off 9.597 seconds before retry.", "##[error]Docker pull failed with exit code 1", "##[error]Can't find 'action.yml', 'action.yaml' or 'Dockerfile' under '/home/runner/work/ouro-ui/ouro-ui/.github/actions/upload-artifact'.");
  const opts = { tries: 3, delayMs: 0, log: () => {}, sleep: async () => {} };
  for (const name of ["design (5/28)", "browser (10/12)"]) {
    const reads = [cut, whole];
    shard.log = await readJobLog({ ...shard, name }, () => reads.shift(), opts);
    assert.equal(shard.log, whole, name);
    assert.equal(runnerFailure(run({ ...shard, name }, gate(name.split(" ")[0]))).runner, true, name);
  }
  const verdict = runnerFailure(run(shard, gate("browser")));
  assert.deepEqual(verdict.problems, []);
  assert.equal(verdict.runner, true);
  assert.deepEqual(verdict.jobs.map((one) => [one.job, one.why]), [["browser (10/12)", "its container image could not be pulled"]]);
  // A download that recovered, before the container could not be created, is no failed download.
  const create = `${cut}\n${lines("##[error]Exit code 125 returned from process: file name '/usr/bin/docker', arguments 'create'.")}`;
  for (const name of ["browser (10/12)", "design (5/28)"]) assert.equal(runnerFailure(run({ ...shard, name, log: create }, gate(name.split(" ")[0]))).runner, false);
  // Any other job's whole log is read once, whatever it failed at.
  assert.equal(await readJobLog({ ...shard, name: "design (5/28)" }, () => create, { ...opts, tries: 1 }), create);
  // The same words in a shard that failed at another step are no failed download.
  const tests = { ...shard, failedSteps: ["Run tests"] };
  assert.equal(await readJobLog(tests, () => whole, { tries: 1, log: () => {} }), "");
});

test("a merge group's run failed for its runner when GitHub lost a job's machine, unless something else failed too", () => {
  // As GitHub reported a lost job in #4293: no log, no steps, and past its time limit.
  const lost = (extra = {}) => job(5, "design (5/28)", "cancelled", { steps: 0, log: "", runner: "GitHub Actions 1000123", startedAt: "2026-12-15T10:09:22Z", completedAt: "2026-12-15T10:44:22Z", ...extra });
  const verdict = runnerFailure(run(lost(), gate()));
  assert.deepEqual(verdict.problems, []);
  assert.deepEqual(verdict.jobs.map((one) => [one.job, one.why]), [["design (5/28)", "GitHub lost its runner"]]);
  assert.equal(verdict.runner, true);
  // The gate may be cancelled before it can fail.
  assert.equal(runnerFailure(run(lost(), { ...gate(), conclusion: "cancelled", failedSteps: [], log: lines("Set up job") })).runner, true);
  assert.equal(runnerFailure(run(lost(), design(finding), gate())).runner, false);
  assert.equal(runnerFailure(run(lost({ completedAt: "2026-12-15T10:20:00Z" }))).runner, false);
});

test("a job that ran out of its own time keeps the entry out, whichever runner failed beside it", () => {
  const from = (minutes) => ({ startedAt: "2026-12-15T10:00:00Z", completedAt: new Date(Date.parse("2026-12-15T10:00:00Z") + minutes * 60_000).toISOString() });
  const runners = [
    design(slow),
    job(10, "design (5/28)", "failure", { failedSteps: ["Initialize containers"], log: lines("##[error]Docker pull failed with exit code 1") }),
    job(11, "design (6/28)", "failure", { log: lines("##[error]The runner has received a shutdown signal. This can happen when the runner service is stopped.") }),
    job(12, "design (7/28)", "cancelled", { steps: 0, log: "", runner: "GitHub Actions 1", ...from(60) }),
  ];
  const limit = "##[error]The job has exceeded the maximum execution time of 30m0s";
  for (const beside of runners) {
    for (const ci of [gate(), { ...gate(), conclusion: "cancelled", failedSteps: [], log: lines("Set up job") }]) {
      for (const over of [from(30.2), { ...from(5), log: lines(limit) }]) {
        const verdict = runnerFailure(run(beside, ci, job(9, "scripts (2/3)", "cancelled", over)));
        assert.equal(verdict.runner, false, beside.name);
        assert.match(verdict.problems.join("; "), /scripts \(2\/3\) ran past its own time limit/);
      }
      assert.deepEqual(runnerFailure(run(beside, ci, job(9, "scripts (2/3)", "cancelled", from(5)))).problems, [], beside.name);
      // One that had already said it could not judge, then hung.
      const late = (minutes) => ({ ...design(slow), id: 9, name: "design (8/28)", conclusion: "cancelled", ...from(minutes) });
      assert.match(runnerFailure(run(beside, ci, late(45))).problems.join("; "), /design \(8\/28\) ran past its own time limit/);
      assert.deepEqual(runnerFailure(run(beside, ci, late(5))).problems, [], beside.name);
    }
  }
});

test("GitHub losing the machine of any job a merge group runs puts the entry back", () => {
  const cancelled = { ...gate(), conclusion: "cancelled", failedSteps: [], log: lines("Set up job") };
  const out = jobGraph(ciYml).filter((node) => {
    const lost = job(20, node.template, "cancelled", { steps: 0, log: "", runner: "GitHub Actions 1", startedAt: "2026-12-15T10:00:00Z", completedAt: "2026-12-15T13:00:00Z" });
    return !runnerFailure({ id: "5", attempt: 1, workflow: ciYml, jobs: node.id === "ci" ? [lost] : [lost, cancelled] }).runner;
  });
  // Its limit is in screen-reader-lane.yml, and no merge group runs it.
  assert.deepEqual(out.map((node) => node.id), ["screen-reader"]);
  assert.match(/^ {2}screen-reader:\n(?: {4}.*\n|\n)+/m.exec(ciYml)[0], /^ {4}if: .*github\.event_name == 'pull_request'/m);
  // The plan's limit differs by event: 15 minutes in a merge group.
  const plan = (minutes) => job(20, "plan", "cancelled", { steps: 0, log: "", runner: "GitHub Actions 1", startedAt: "2026-12-15T10:00:00Z", completedAt: `2026-12-15T10:${minutes}:00Z` });
  assert.equal(runnerFailure({ id: "5", attempt: 1, workflow: ciYml, jobs: [plan(16), cancelled] }).runner, true);
  assert.equal(runnerFailure({ id: "5", attempt: 1, workflow: ciYml, jobs: [plan(14), cancelled] }).runner, false);
});

test("a lost job that makes another fail keeps the entry out", () => {
  const build = job(20, "site-build", "cancelled", { steps: 0, log: "", runner: "GitHub Actions 1", startedAt: "2026-12-15T10:00:00Z", completedAt: "2026-12-15T13:00:00Z" });
  const shard = job(5, "design (5/28)", "failure", { failedSteps: ["Download the built site"], log: lines("##[error]Unable to download artifact(s): Artifact not found for name: site") });
  const verdict = runnerFailure(run(build, shard, gate()));
  assert.equal(verdict.runner, false);
  assert.match(verdict.problems.join("; "), /^design \(5\/28\)/);
});

test("a finding, a failed test or another workflow's failed check keeps the entry out", () => {
  const stays = (...jobs) => {
    const verdict = runnerFailure(run(...jobs));
    assert.equal(verdict.runner, false);
    return verdict.problems.join("; ");
  };
  stays(design(finding), gate(), install());
  const browser = job(9, "browser (3/12)", "failure", { failedSteps: ["Browser tests"], log: failedTest });
  assert.match(stays(design(slow), browser, gate()), /tabs\.test\.tsx > Tabs > moves failed in browser \(3\/12\)/);
  // Fail-fast cancelled these, after they had already failed a test or a step.
  assert.match(stays(design(slow), gate(), install({ log: failedTest })), /install \(shadcn, nova, 3\/10\) had a failed test before it was cancelled/);
  assert.match(stays(design(slow), gate(), install({ failedSteps: ["Lint"] })), /install \(shadcn, nova, 3\/10\) \(run 5\) failed without a test failure in its log/);
  // The cancel came before the runner's summary, so only the lines printed as each test ended say it.
  assert.match(stays(design(slow), gate(), install({ log: lines(" ❯  ouro-webkit (webkit)  test/a.bench.test.tsx (3 tests | 1 failed | 1 skipped) 2390ms") })), /failed test before it was cancelled/);
  assert.match(stays(design(slow), gate(), install({ log: lines("     × lands a page of 200 older rows 1739ms") })), /failed test before it was cancelled/);
  assert.match(stays(design(slow), gate(), job(9, "scripts (2/3)", "cancelled", { log: lines("✖ AGENTS.md stays within its byte budget (2.02202ms)") })), /failed test before it was cancelled/);
  const check = (...said) => job(9, "check (node 1/2)", "cancelled", { log: lines("TAP version 13", "# Subtest: a rule holds", ...said) });
  assert.match(stays(design(slow), gate(), check("ok 3 - another", "not ok 4 - a rule holds")), /check \(node 1\/2\) had a failed test before it was cancelled/);
  assert.deepEqual(runnerFailure(run(design(slow), gate(), check("ok 3 - another", "not ok 4 - later # TODO"))).problems, []);
  const spec = (mark, retry = "", took = "1.2s") => `  ${mark}  7 [chromium] › registry/ouro/e2e/ouro/tabs.spec.ts:12:3 › Tabs › moves${retry} (${took})`;
  const e2e = (...said) => job(9, "e2e (3/8)", "cancelled", { log: lines(...said) });
  assert.match(stays(design(slow), gate(), e2e(spec("✘"))), /e2e \(3\/8\) had a failed test/);
  assert.match(stays(design(slow), gate(), e2e(spec("✘"), spec("✘", " (retry #1)"))), /e2e \(3\/8\) had a failed test/);
  // It passed on its retry, so it has not failed.
  assert.deepEqual(runnerFailure(run(design(slow), gate(), e2e(spec("✘"), spec("✓", " (retry #1)")))).problems, []);
  assert.deepEqual(runnerFailure(run(design(slow), gate(), e2e(spec("✘", "", "1.0m"), spec("✓", " (retry #1)")))).problems, []);
  assert.match(stays(design(slow), gate(), install({ log: "" })), /the log of install \(shadcn, nova, 3\/10\), which was cancelled, could not be read/);
  // A second design shard that found something, cancelled in its later steps.
  stays(design(slow), gate(), { ...design(finding), id: 5, name: "design (5/28)", conclusion: "cancelled" });
  // A job that timed out, a gate with nothing behind it, and a run that was only cancelled.
  assert.match(stays(design(slow), job(9, "lint", "timed_out")), /lint .* is timed_out/);
  stays(gate(), install());
  assert.equal(stays(install()), "no job failed");
  const checks = [{ name: "ci", conclusion: "failure" }, { name: "Release note", conclusion: "failure" }, { name: "LCD text", conclusion: "failure" }, { name: "Conformance exemptions", conclusion: "success" }];
  assert.deepEqual(otherFailures(checks, ["ci", "Release note", "Conformance exemptions"], ["ci"]), ["Release note"]);
});

const removed = { type: "RemovedFromMergeQueueEvent", reason: "failed_checks", actor: "github-merge-queue", group };
const added = { type: "AddedToMergeQueueEvent" };
const pull = (extra = {}) => ({ state: "OPEN", isDraft: false, isInMergeQueue: false, headRefOid: head, comments: [], events: [added, removed], ...extra });

test("only an entry the queue itself dropped, unchanged since, goes back", () => {
  const state = (extra) => entryState(pull(extra), { sha: group, parents });
  assert.deepEqual(state(), { dropped: true });
  // Still being recorded: worth another look.
  assert.equal(state({ isInMergeQueue: true, events: [added] }).wait, true);
  assert.equal(state({ events: [added] }).wait, true);
  for (const [extra, why] of [
    [{ state: "MERGED" }, /merged/],
    [{ isDraft: true }, /draft/],
    [{ events: [added, { ...removed, group: "0".repeat(40) }] }, /another group/],
    [{ events: [added, { ...removed, actor: "arimendelow", reason: "manual" }] }, /arimendelow took it out \(manual\)/],
    [{ headRefOid: "1".repeat(40) }, /newer commit/],
    [{ comments: [{ author: "github-actions", body: `${marker(head)}\nx` }] }, /already queued again once/],
  ]) {
    const answer = state(extra);
    assert.equal(answer.dropped, false);
    assert.ok(!answer.wait);
    assert.match(answer.why, why);
  }
  // Another commit's comment, or somebody quoting one, does not count.
  assert.equal(state({ comments: [{ author: "github-actions", body: marker("2".repeat(40)) }, { author: "someone", body: marker(head) }] }).dropped, true);
  assert.equal(pullOf(`gh-readonly-queue/main/pr-7344-${parents[0]}`), "7344");
  assert.equal(pullOf("main"), undefined);
});

/** Runs the script on #7344's run with a gh that answers from files, and returns what it said and did. */
function play({ command = "run", jobs = [design(slow), gate(), install()], request = {}, refuse = "", token = "app", later = {}, core = { remaining: 900, reset: 0 } } = {}) {
  const dir = scratchDir("ouro-queue-requeue-");
  try {
    mkdirSync(join(dir, "bin"));
    const file = (name, content) => {
      writeFileSync(join(dir, name), content);
      return join(dir, name);
    };
    const all = [...jobs, ...rest];
    const node = { id: "PR_1", ...pull(), comments: { nodes: [] }, timelineItems: { nodes: [added, { type: removed.type, reason: removed.reason, actor: { login: removed.actor }, beforeCommit: { oid: group } }] }, ...request };
    const answers = file("answers.json", JSON.stringify({
      run: JSON.stringify({ event: "merge_group", path: ".github/workflows/ci.yml", head_branch: `gh-readonly-queue/main/pr-7344-${parents[0]}`, head_sha: group, html_url: "https://github.com/o/r/actions/runs/5" }),
      commit: JSON.stringify({ sha: group, parents }),
      pulls: [node, { ...node, ...later }].map((one) => JSON.stringify({ data: { repository: { pullRequest: one } } })),
      core: JSON.stringify(core),
      jobs: all.map((one) => JSON.stringify({ ...one, log: undefined })).join("\n"),
      checks: all.map((one) => JSON.stringify({ name: one.name, conclusion: one.conclusion })).join("\n"),
      logs: Object.fromEntries(all.map((one) => [one.id, one.log])),
    }));
    const calls = file("calls", "");
    const reads = file("reads", "");
    const output = file("output", "");
    file("bin/gh", `#!${process.execPath}
const { appendFileSync, readFileSync } = require("node:fs");
const args = process.argv.slice(2).join(" ");
const a = JSON.parse(readFileSync(${JSON.stringify(answers)}, "utf8"));
const did = (what) => appendFileSync(${JSON.stringify(calls)}, what + " as " + process.env.GH_TOKEN + "\\n");
const answer = () => {
  if (args.includes("enablePullRequestAutoMerge")) { did("enable " + /head=(\\S+)/.exec(args)[1]); if (process.env.REFUSE) { console.error(process.env.REFUSE); process.exit(1); } return ""; }
  if (args.startsWith("api graphql")) { const reads = readFileSync(${JSON.stringify(reads)}, "utf8").length; appendFileSync(${JSON.stringify(reads)}, "."); return a.pulls[Math.min(reads, 1)]; }
  if (args.startsWith("api rate_limit")) return a.core;
  if (args.includes("-X POST")) { did(args.includes("goes back") || args.includes("going back") ? "comment" : "comment refused"); return ""; }
  if (args.includes("/rules/branches/main")) return "ci\\nci-budget\\n";
  if (args.includes("/check-runs")) return a.checks;
  if (args.includes("/commits/")) return a.commit;
  if (args.includes("[.run_attempt, .path]")) return "2\\t.github/workflows/ci.yml\\n";
  // A rerun has started: the latest attempt's jobs are not the ones that dropped the entry.
  if (args.includes("/runs/5/attempts/1/jobs")) return a.jobs;
  const log = /\\/jobs\\/(\\d+)\\/logs --allow-escape-sequences/.exec(args);
  if (log) return a.logs[log[1]];
  if (args.endsWith("/actions/runs/5")) return a.run;
  console.error("unexpected: " + args); process.exit(1);
};
process.stdout.write(answer());
`);
    chmodSync(join(dir, "bin/gh"), 0o755);
    const result = spawnSync(process.execPath, [join(root, "scripts/queue-requeue.mjs"), command, "5"], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env["PATH"]}`, GITHUB_REPOSITORY: "o/r", GH_TOKEN: "actions", QUEUE_TOKEN: token, REFUSE: refuse, GITHUB_OUTPUT: output },
    });
    return { ...result, output: readFileSync(output, "utf8"), calls: readFileSync(calls, "utf8").split("\n").filter(Boolean) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("#7344's group, dropped for one slow runner, goes back in the queue once, with a comment first", () => {
  const result = play();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /::notice::Queued #7344 again, because only its runner failed: design \(4\/28\): runner slow/);
  assert.deepEqual(result.calls, ["comment as actions", `enable ${head} as app`]);
  const said = comment({ head, run: "https://r", jobs: [{ job: "design (4/28)", url: "https://j", why: "runner slow" }] });
  assert.ok(said.startsWith(marker(head)));
  assert.match(said, /- \[design \(4\/28\)\]\(https:\/\/j\): runner slow/);
  const again = play({ request: { comments: { nodes: [{ body: said, author: { login: "github-actions" } }] } } });
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(again.calls, []);
});

test("the requeue does nothing for a finding or in a plan, and says so when GitHub refuses", () => {
  const real = play({ jobs: [design(finding), gate()] });
  assert.equal(real.status, 0, real.stderr);
  assert.match(real.stdout, /#7344 stays out of the queue: /);
  assert.deepEqual(real.calls, []);
  const planned = play({ command: "plan" });
  assert.match(planned.stdout, /^Would queue #7344 again/);
  assert.equal(planned.output, "requeue=true\n");
  assert.equal(play({ command: "plan", jobs: [design(finding), gate()] }).output, "");
  assert.deepEqual(planned.calls, []);
  const refused = play({ refuse: "refusing to allow a GitHub App to update workflow without `workflows` permission" });
  assert.equal(refused.status, 1);
  assert.deepEqual(refused.calls, ["comment as actions", `enable ${head} as app`, "comment refused as actions"]);
  // A person queued it while the logs were read.
  const beaten = play({ later: { isInMergeQueue: true } });
  assert.match(beaten.stdout, /#7344 is left as it is: it is in the queue/);
  assert.deepEqual(beaten.calls, []);
  // With GitHub's allowance down to Release's share it waits for the reset, which here has just passed.
  // Only the plan waits, before the workflow makes the queue's token, which lasts an hour.
  const short = play({ command: "plan", core: { remaining: 100, reset: 1 } });
  assert.match(short.stdout, /Waiting for GitHub's API allowance: 100 calls are left[^]*Would queue #7344 again/);
  assert.doesNotMatch(play({ core: { remaining: 100, reset: 1 } }).stdout, /Waiting/);
  const tokenless = play({ token: "" });
  assert.equal(tokenless.status, 1);
  assert.deepEqual(tokenless.calls, []);
});

test("the workflow reads every merge group run that did not pass, from main, and queues with the Merge Keeper app", () => {
  const text = readFileSync(join(root, ".github/workflows/queue-requeue.yml"), "utf8");
  assert.match(text, /workflow_run:\n {4}workflows: \[CI\]\n {4}types: \[completed\]/);
  assert.match(text, /workflow_run\.event == 'merge_group' && github\.event\.workflow_run\.conclusion != 'success'/);
  assert.doesNotMatch(text, /^\s*ref:/m);
  assert.doesNotMatch(text, /workflow_run\.head_sha/);
  assert.match(text, /client-id: Iv23lieT9cDMxqkJuA11 /);
  assert.match(text, /QUEUE_TOKEN: \$\{\{ steps\.app\.outputs\.token \}\}/);
  // The token is made after the plan, which may wait for GitHub's allowance, and only when there is something to queue.
  assert.match(text, /mjs plan "\$RUN_ID"\n {6}- id: app\n {8}if: steps\.plan\.outputs\.requeue == 'true'\n[^]*- name: Queue it again\n {8}if: steps\.plan\.outputs\.requeue == 'true'\n[^]*node scripts\/queue-requeue\.mjs run "\$RUN_ID"/);
  // Every module the script imports is in the sparse checkout.
  for (const name of ["queue-requeue", "quarantine", "api-reserve", "ci-budget", "run-jobs"]) assert.ok(text.includes(`            scripts/${name}.mjs\n`), name);
});
