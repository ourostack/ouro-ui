// An Ouro check whose runner was too slow to judge (#7199): the action says so apart from a finding,
// fail-fast leaves the run to end, and quarantine.mjs runs the job once more. The shard is #7197's
// `design (13/28)`: one page out of time, and a page the runner was too slow to judge.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { findingsLine, unjudgedLine } from "../.github/actions/check/unjudged.mjs";
import { decide, isUnjudged, UNJUDGED } from "./ci-fail-fast.mjs";
import { judgeOwnRun, retryPlan, unjudgedCheck } from "./quarantine.mjs";
import { scratchDir } from "./scratch.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ciYml = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");

const slow = "runner slow (calibration 96 ms vs baseline 15 ms)";
const waived = { page: "/apple/ax/", width: 1440, height: 900, theme: "dark", rule: "type-scale", gated: false };
const late = { page: "/docs/guardrails/", width: 390, height: 844, theme: "dark", rule: "not-ready", detail: "did not finish its checks in 175 s, in findOverlaps", gated: true, timedOut: true };
const overlap = { page: "/docs/menu/", width: 390, height: 844, theme: "dark", rule: "overlap", detail: "12px", gated: true };
const report = (findings, unjudged = slow) => ({ findings: [waived, ...findings], ...(unjudged ? { unjudged } : {}) });

/** The log GitHub keeps of a job whose last step said `line` and failed, after a script echoed in colour. */
const logOf = (line) => ["\x1b[36;1m  echo \"::error::Ouro check could not judge every page: \"\x1b[0m", `##[error]${line}`, "##[error]Process completed with exit code 1."].map((one) => `2026-12-26T01:16:17.487Z ${one}`).join("\n");
const job = (id, name, conclusion, extra = {}) => ({ id, name, conclusion, url: `https://github.com/o/r/actions/runs/5/job/${id}`, failedSteps: [], log: "", ...extra });
const design = (line, name = "design (13/28)", id = 4) => job(id, name, "failure", { failedSteps: ["Run ./.github/actions/check"], log: logOf(line) });
const gateLine = (part, result = "failure") => `The ${part} jobs did not pass (${result}): see them above this run's ci check.`;
const gate = (...lines) => job(1, "ci", "failure", { failedSteps: ["Every part passed, or was forgiven as quarantined"], log: lines.map(logOf).join("\n") });
// What the plan skips on nearly every pull request, which the gate reads and forgives.
const skippedByPlan = [job(7, "screen-reader", "skipped"), job(8, "browser fallback (${{ matrix.shard }}/28)", "skipped")];
const runs = (jobs, attempt = 1) => [{ id: "5", attempt, workflow: ciYml, jobs: [...jobs, ...skippedByPlan, job(5, "ci-budget", "success")] }];
const plan = (jobs, attempt) => retryPlan({ runs: runs(jobs, attempt), contexts: ["ci", "ci-budget"], entries: [] });

test("the action says a slow runner could not judge, names a page out of time beside it, and calls any other finding a finding", () => {
  assert.equal(unjudgedLine(report([])), `Ouro check could not judge every page: ${slow}. Run this job again on another runner.`);
  assert.equal(unjudgedLine(report([late])), `Ouro check could not judge every page: ${slow}. Out of time: /docs/guardrails/ at 390×844 dark ${late.detail}. Run this job again on another runner.`);
  for (const findings of [[overlap], [late, overlap]]) {
    assert.match(unjudgedLine(report(findings)), /^Ouro check found what the job's summary lists: .* It also could not judge every page: runner slow/);
    assert.doesNotMatch(unjudgedLine(report(findings)), UNJUDGED);
  }
  // No report, or one of a run that judged everything: the check stopped for some other reason.
  assert.match(unjudgedLine(undefined), /^Ouro check could not run: /);
  assert.match(unjudgedLine(report([late], null)), /^Ouro check could not run: /);
});

test("#7197's shard, whose slow runner also ran a page out of time, is run again once through the ci gate, past what the plan skipped", () => {
  const shard = design(unjudgedLine(report([late])));
  const again = plan([shard, gate(gateLine("design"))]);
  assert.equal(again.retry, true, again.problems.join("; "));
  assert.deepEqual(again.unjudged.map((one) => one.job), ["design (13/28)"]);
  assert.match(again.unjudged[0].why, /Out of time: \/docs\/guardrails\//);
  // Unjudged a second time, it stays red.
  const second = plan([shard, gate(gateLine("design"))], 2);
  assert.equal(second.retry, false);
  assert.match(second.problems.join("\n"), /already on attempt 2/);
  // And the run never passes itself for it.
  assert.equal(judgeOwnRun({ run: runs([shard])[0], ids: ["design"], entries: [] }).explained, false);
});

test("a shard whose only findings are pages out of time is run again once, with each page named, and not beside any other finding", () => {
  // #7882's `design (3/28)`, whose runner took three times as long as the others and was quick again when it was measured.
  const docs = { page: "/docs/", width: 1440, height: 900, theme: "light", rule: "not-ready", detail: "did not finish its checks in 175 s, in findSquirclePaint (slice 1: surface 455 of 899 (div.w-[50%]))", gated: true, timedOut: true };
  const action = join(root, ".github/actions/check");
  // The action's own last step, so the line is the one a job gets.
  const step = readFileSync(join(action, "action.yml"), "utf8").split("run: |\n").at(-1);
  const dir = scratchDir("ouro-check-out-of-time-");
  const said = (findings) => {
    writeFileSync(join(dir, "report.json"), JSON.stringify(report(findings, null)));
    const { stdout, status } = spawnSync("bash", ["-eo", "pipefail", "-c", step], { encoding: "utf8", env: { ...process.env, CODE: "3", ISSUE: "", REPORT: join(dir, "report.json"), GITHUB_ACTION_PATH: action } });
    assert.equal(status, 3);
    return stdout.trimEnd().replace(/^::error::/, "").replaceAll("%25", "%");
  };
  try {
    const line = said([docs, late]);
    assert.ok(line.includes(`/docs/ at 1440×900 light ${docs.detail}; /docs/guardrails/ at 390×844 dark did not finish`), line);
    const shard = design(line, "design (3/28)");
    const again = plan([shard, gate(gateLine("design"))]);
    assert.equal(again.retry, true, again.problems.join("; "));
    assert.equal(plan([shard, gate(gateLine("design"))], 2).retry, false);
    for (const findings of [[docs, overlap], [overlap], []]) {
      assert.match(said(findings), /^Ouro check found what the job's summary lists: /);
      assert.equal(plan([design(said(findings)), gate(gateLine("design"))]).retry, false);
    }
    assert.match(findingsLine(undefined), /^Ouro check found what/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a budget the slow shard's own time broke, and checks the plan skipped, do not stop the rerun, and any other failure still does", () => {
  const shard = design(unjudgedLine(report([late])));
  const path = (chain, end = "with no earlier attempt or full run of this pull request to confirm it") => `The critical path took 27.8 min, over the 5-minute budget and its 20% margin, and its work time (21.9 min) is past 15.0 min (main's work time and 3 min, or the ceiling of 15 min or 1.5× main's), ${end}: ${chain}. Re-run all jobs to confirm (not only the failed ones): one slow runner does not fail a pull request, two runs past it do.`;
  const budgetJob = (log, failedSteps = ["Critical path"]) => job(5, "ci-budget", "failure", { failedSteps, log });
  const judged = (budget, others = [], contexts = []) =>
    retryPlan({ runs: [{ id: "5", attempt: 1, workflow: ciYml, jobs: [job(2, "plan", "success"), shard, gate(gateLine("design")), ...skippedByPlan, budget, ...others] }], contexts: ["ci", "ci-budget", ...contexts], entries: [] });
  const slowPath = "plan 0.6 min → design (13/28) 25.1 min → ci 0.3 min";
  const again = judged(budgetJob(logOf(path(slowPath))));
  assert.equal(again.retry, true, again.problems.join("; "));
  // The words are the ones ci-budget.mjs prints.
  const source = readFileSync(join(root, "scripts/ci-budget.mjs"), "utf8");
  assert.ok(source.includes("with no earlier attempt or full run of this pull request to confirm it: ${chain}. Re-run all jobs to confirm (not only"));
  assert.ok(source.includes('`${job.name} ${minutes(job.seconds)}`).join(" → ")'));
  // A path the unjudged shard is not on, a confirmed regression, a second error or another step stays red.
  assert.equal(judged(budgetJob(logOf(path("plan 0.6 min → design (1/28) 25.1 min → ci 0.3 min")))).retry, false);
  assert.equal(judged(budgetJob(logOf(path(slowPath, "as the pull request's previous full run's was (20.0 min)")))).retry, false);
  assert.equal(judged(budgetJob([path(slowPath), "The screen-reader lane is past its budget."].map(logOf).join("\n"))).retry, false);
  assert.equal(judged(budgetJob(logOf(path(slowPath)), ["No sweep waiver is stale"])).retry, false);

  const passed = job(5, "ci-budget", "success");
  const scoped = ["install-current", "install-upgrade", "latency", "lighthouse", "theme-install", "visual"];
  const skipped = scoped.map((name, index) => job(20 + index, name, "skipped"));
  const shards = job(30, "latency (${{ matrix.shard }}/6)", "skipped");
  const past = judged(passed, [...skipped, shards], scoped);
  assert.equal(past.retry, true, past.problems.join("; "));
  // One that failed, or any other required check that was skipped, still stops it.
  assert.equal(judged(passed, [job(20, "visual", "failure", { failedSteps: ["Compare"], log: "" })], ["visual"]).retry, false);
  assert.equal(judged(passed, [job(20, "registry", "skipped")], ["registry"]).retry, false);
});

test("a real Ouro check finding is not run again, in the unjudged shard or in another", () => {
  assert.equal(plan([design(unjudgedLine(report([late, overlap]))), gate(gateLine("design"))]).retry, false);
  const unjudged = design(unjudgedLine(report([])));
  const found = design("Ouro check found what the job's summary lists: fix it, or waive it with a reason in ouro-check.json.", "design (2/28)", 6);
  assert.equal(plan([found, gate(gateLine("design"))]).retry, false);
  assert.equal(plan([unjudged, found, gate(gateLine("design"))]).retry, false);
  // Nor beside another part's failure, or one that was skipped because something else failed.
  assert.equal(plan([unjudged, job(6, "checks", "failure", { failedSteps: ["Typecheck"], log: "TS2322" }), gate(gateLine("design"), gateLine("checks"))]).retry, false);
  assert.equal(plan([unjudged, job(6, "coverage", "skipped"), gate(gateLine("design"), gateLine("coverage", "skipped"))]).retry, false);
  // Or one the gate's log leaves out.
  assert.equal(plan([unjudged, job(6, "checks", "failure", { failedSteps: ["Typecheck"], log: "TS2322" }), gate(gateLine("design"))]).retry, false);
  // Another step failed the job too.
  assert.equal(unjudgedCheck({ ...unjudged, failedSteps: [...unjudged.failedSteps, "Upload"] }), undefined);
  assert.equal(unjudgedCheck({ ...unjudged, conclusion: "cancelled" }), undefined);
});

const latencyStep = "Run node scripts/latency-retry.mjs pnpm test:latency $(node scripts/latency-shards.mjs 4)";
const tooLoaded = "Latency could not judge every control: depth: runner too loaded to judge: probe 104 ms, then 80 ms, then 80 ms. Run this job again on another runner.";
const latencyShard = (line, name = "latency (4/6)", id = 14) => job(id, name, "failure", { failedSteps: [latencyStep], log: line ? logOf(line) : "2026-12-26T01:16:17.487Z   1 failed\n2026-12-26T01:16:17.487Z     [site-latency] › site/e2e/stage.latency.spec.ts:87:5 › interaction latency › depth answers" });
const latencyGate = job(15, "latency", "failure", { failedSteps: ["Every shard passed"], log: "2026-12-26T01:16:17.487Z The latency shards: failure.\n2026-12-26T01:16:17.487Z ##[error]Process completed with exit code 1." });

test("a latency shard whose runner was too slow or loaded to judge is rerun once, through the gate that reads its result, and never forgiven (#6980)", () => {
  const latencyPlan = (jobs, attempt) => retryPlan({ runs: runs([job(1, "ci", "success"), ...jobs], attempt), contexts: ["ci", "ci-budget", "latency"], entries: [] });
  const { retry, problems, unjudged } = latencyPlan([latencyShard(tooLoaded), latencyGate]);
  assert.deepEqual(problems, []);
  assert.equal(retry, true);
  assert.deepEqual(unjudged.map((one) => one.job), ["latency (4/6)"]);
  assert.match(unjudged[0].why, /^depth: runner too loaded to judge: /);

  assert.equal(latencyPlan([latencyShard(tooLoaded), latencyGate], 2).retry, false);
  // A real miss, alone or in another shard.
  assert.equal(latencyPlan([latencyShard(), latencyGate]).retry, false);
  assert.equal(latencyPlan([latencyShard(tooLoaded), latencyShard(undefined, "latency (2/6)", 16), latencyGate]).retry, false);
  // From inside the run, nothing passes it.
  const [run] = runs([latencyShard(tooLoaded), latencyGate]);
  for (const id of ["latency-shard", "latency"]) assert.equal(judgeOwnRun({ run, ids: [id], entries: [] }).explained, false, id);
});

test("a job that only prints a runner's verdict, as a script test does, is not rerun for its own failure", () => {
  for (const line of [tooLoaded, unjudgedLine(report([]))]) {
    const scripts = job(16, "scripts (1/2)", "failure", { failedSteps: ["Script tests"], log: logOf(line) });
    assert.equal(unjudgedCheck(scripts), undefined);
    assert.equal(plan([scripts, gate(gateLine("scripts"))]).retry, false);
  }
  // Nor does one step's line count from the other's.
  assert.equal(unjudgedCheck(latencyShard(unjudgedLine(report([])))), undefined);
  assert.equal(unjudgedCheck(design(tooLoaded)), undefined);
});

test("a gate that reads its shards through its job's env is rerun with a shard whose image could not be pulled, and not with a real failure", () => {
  const says = "2026-12-26T01:16:17.487Z ##[error]Process completed with exit code 1.";
  for (const [id, shard] of [["themes", "themes (1/6)"], ["conformance", "conformance (1/4)"], ["mutation", "mutation (1/4)"]]) {
    const failed = (extra) => retryPlan({ runs: runs([job(1, "ci", "success"), job(17, shard, "failure", extra), job(18, id, "failure", { failedSteps: ["Every shard passed"], log: says })]), contexts: [id], entries: [] });
    assert.equal(failed({ failedSteps: ["Initialize containers"], log: "##[error]Docker pull failed with exit code 1" }).retry, true, id);
    assert.equal(failed({ failedSteps: ["Run pnpm exec vitest run"], log: says }).retry, false, id);
  }
});

test("fail-fast lets a pull request's run end when only an unjudged shard and the gate that repeats it failed, and cancels it for a finding", () => {
  const said = (name, ...lines) => ({ name, status: "completed", conclusion: "failure", annotations: [...lines, "Process completed with exit code 1."].map((message) => ({ annotationLevel: "FAILURE", message })) });
  const shard = said("design (13/28)", unjudgedLine(report([late])));
  const found = said("design (2/28)", unjudgedLine(report([overlap])));
  const running = { name: "e2e (1/4)", status: "in_progress", conclusion: null };
  assert.equal(isUnjudged(shard), true);
  assert.equal(isUnjudged(found), false);
  assert.deepEqual(decide([shard, running], 1), { kind: "wait" });
  assert.deepEqual(decide([shard, said("ci", gateLine("design")), running], 1), { kind: "wait" });
  assert.deepEqual(decide([shard, found, said("ci", gateLine("design")), running], 1), { kind: "cancel", failed: ["design (2/28)"] });
  assert.deepEqual(decide([shard, said("ci", gateLine("design"), gateLine("checks")), running], 1), { kind: "cancel", failed: ["ci"] });
  assert.deepEqual(decide([shard, said("ci", gateLine("design"), "Coverage is 99%"), running], 1), { kind: "cancel", failed: ["ci"] });
  assert.deepEqual(decide([said("ci", gateLine("design")), running], 1), { kind: "cancel", failed: ["ci"] });
  assert.deepEqual(decide([said("ci"), shard, running], 1), { kind: "cancel", failed: ["ci"] });
  // A merge group's entry is dropped the moment the check fails, so nothing is saved by letting it end.
  assert.deepEqual(decide([shard, running], 1, { event: "merge_group" }), { kind: "cancel", failed: ["design (13/28)"] });
});

test("quarantine.mjs retry reads a coloured log as gh serves it, and reruns the unjudged shard's run once", () => {
  const dir = scratchDir("ouro-quarantine-unjudged-");
  try {
    const bin = join(dir, "bin");
    mkdirSync(bin);
    const [summary, calls, attempt] = ["summary.md", "calls", "attempt"].map((name) => join(dir, name));
    const jobs = [design(unjudgedLine(report([late]))), gate(gateLine("design")), ...skippedByPlan, job(5, "ci-budget", "success")];
    writeFileSync(join(dir, "jobs"), jobs.map((one) => JSON.stringify({ ...one, log: undefined })).join("\n"));
    for (const { id, log } of jobs) writeFileSync(join(dir, `${id}.log`), log);
    // gh, which refuses a log with colours in it unless it is told to print it.
    writeFileSync(
      join(bin, "gh"),
      `#!/usr/bin/env bash
echo "$*" >> "${calls}"
case "$*" in
  *"/rules/branches/main "*) printf 'ci\\nci-budget\\n' ;;
  *"/actions/runs/5 --jq [.run_attempt, .path] | @tsv") printf '%s\\t.github/workflows/ci.yml\\n' "$(cat "${attempt}")" ;;
  *"/actions/runs/5 --jq .run_attempt") cat "${attempt}" ;;
  *"/actions/runs/5/jobs"*) cat "${join(dir, "jobs")}" ;;
  "api repos/o/r/actions/jobs/4/logs --allow-escape-sequences") cat "${join(dir, "4.log")}" ;;
  "api repos/o/r/actions/jobs/1/logs --allow-escape-sequences") cat "${join(dir, "1.log")}" ;;
  "run rerun 5 --repo o/r --failed") [ -z "$REFUSE" ] || exit 1; echo 2 > "${attempt}" ;;
  *) echo "the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway" >&2; exit 1 ;;
esac
`,
    );
    chmodSync(join(bin, "gh"), 0o755);
    const retry = (command = "retry", refuse = "") => {
      for (const file of [summary, calls]) writeFileSync(file, "");
      writeFileSync(attempt, "1");
      return spawnSync(process.execPath, [join(root, "scripts/quarantine.mjs"), command, "5"], {
        encoding: "utf8",
        env: { ...process.env, PATH: `${bin}:${process.env["PATH"]}`, GITHUB_REPOSITORY: "o/r", GITHUB_SERVER_URL: "https://github.com", GITHUB_RUN_ID: "9", GITHUB_STEP_SUMMARY: summary, POLL_SECONDS: "0", REFUSE: refuse },
      });
    };
    const result = retry();
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(readFileSync(calls, "utf8").match(/^run rerun 5 --repo o\/r --failed$/gm)?.length, 1);
    assert.match(readFileSync(summary, "utf8"), /^- Retried once, as it could not judge everything: design \(13\/28\) .*Out of time: \/docs\/guardrails\/ at 390×844 dark did not finish .* By https:\/\/github\.com\/o\/r\/actions\/runs\/9\.\n$/);
    const planned = retry("plan");
    assert.match(planned.stdout, /^Would retry unjudged job: design \(13\/28\)/m);
    assert.doesNotMatch(readFileSync(calls, "utf8"), /run rerun/);
    const refused = retry("retry", "yes");
    assert.equal(refused.status, 1);
    assert.match(refused.stdout, /::error title=Unjudged job not retried::/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
