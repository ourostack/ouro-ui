import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { judgeOwnRun, readJobLog, retryPlan, RUNNER_SHUTDOWN_LOG, runnerLost, runnerShutdown } from "./quarantine.mjs";
import { scratchDir } from "./scratch.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ciYml = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
const job = (id, name, conclusion, extra = {}) => ({ id, name, conclusion, url: `https://github.com/o/r/actions/runs/5/job/${id}`, failedSteps: [], log: "", ...extra });

const shutdownLog = [
  "2026-12-13T18:33:54.906Z      ✓ SnapPip/ControlledCorner follows the finger 3280ms",
  "2026-12-13T18:34:05.157Z context canceled",
  "2026-12-13T18:34:05.162Z ##[error]The runner has received a shutdown signal. This can happen when the runner service is stopped, or a manually started runner is canceled.",
  "2026-12-13T18:34:05.257Z ##[error]The operation was canceled.",
  "2026-12-13T18:34:05.302Z Cleaning up orphan processes",
].join("\n");

const lostCommsLog = "2026-12-13T18:34:05.162Z ##[error]The runner has lost communication with the server. Verify the machine is running and has a healthy network connection.";

test("runnerShutdown recognizes GitHub hosted runner evictions and rejects any failed step or test failure", () => {
  const evicted = job(4, "browser fallback (4/28)", "failure", { failedSteps: [], log: shutdownLog });
  assert.equal(RUNNER_SHUTDOWN_LOG.test(shutdownLog), true);
  assert.equal(runnerShutdown(evicted), true);
  assert.equal(runnerShutdown({ ...evicted, log: lostCommsLog }), true);
  // Fail-closed: any failed step, failed test, unexplained error, hung test, non-failure conclusion, or plain log is rejected.
  assert.equal(runnerShutdown({ ...evicted, failedSteps: ["Browser tests"] }), false);
  assert.equal(runnerShutdown({ ...evicted, conclusion: "cancelled" }), false);
  assert.equal(runnerShutdown({ ...evicted, log: "2026-12-13T18:34:05.162Z ##[error]Process completed with exit code 1." }), false);
  assert.equal(runnerShutdown({ ...evicted, log: `${shutdownLog}\n2026-12-13T18:33:50.000Z  FAIL  |ouro-chromium| registry/ouro/components/ouro/button/button.test.tsx > Button > renders\n2026-12-13T18:33:50.100Z       Tests  1 failed (1)` }), false);
  assert.equal(runnerShutdown({ ...evicted, log: `${shutdownLog}\n2026-12-13T18:33:50.000Z       Tests  1 failed (1)` }), false);
  assert.equal(runnerShutdown({ ...evicted, log: `${shutdownLog}\n2026-12-13T18:33:50.000Z a page did not answer at the warn check, so failing now` }), false);
});

test("readJobLog keeps a browser shard log that ended on a runner shutdown signal without retrying for test failures", async () => {
  let reads = 0;
  const text = await readJobLog(
    job(4, "browser (4/18)", "failure"),
    () => {
      reads += 1;
      return shutdownLog;
    },
    { tries: 3, delayMs: 1, log: () => {}, sleep: async () => {} },
  );
  assert.equal(reads, 1);
  assert.equal(text, shutdownLog);
});

test("retryPlan retries a runner-evicted shard once through ci's live continue-on-error gate step, while judgeOwnRun never forgives it", () => {
  const evicted = job(4, "browser fallback (4/28)", "failure", { failedSteps: [], log: shutdownLog });
  const ciGateLive = job(1, "ci", "failure", {
    failedSteps: ["Every part passed, or was forgiven as quarantined"],
    log: "##[error]The browser-fallback jobs did not pass (failure): see them above this run's ci check.",
  });
  const budget = job(5, "ci-budget", "skipped");
  const runs = (jobs, attempt = 1) => [{ id: "5", attempt, workflow: ciYml, jobs }];
  const contexts = ["ci", "ci-budget"];

  const plan = retryPlan({ runs: runs([evicted, ciGateLive, budget]), contexts, entries: [] });
  assert.equal(plan.retry, true, plan.problems.join("; "));
  assert.deepEqual(plan.shutdowns.map((entry) => entry.job), ["browser fallback (4/28)"]);

  // Once only: a second attempt that is evicted again is not retried a third time.
  const second = retryPlan({ runs: runs([evicted, ciGateLive, budget], 2), contexts, entries: [] });
  assert.equal(second.retry, false);
  assert.match(second.problems.join("\n"), /already on attempt 2/);

  // A non-gate step failing inside ci itself (coverage merge) is still never retried.
  const ownFail = job(1, "ci", "failure", { failedSteps: ["Full suite coverage"], log: "coverage short" });
  assert.equal(retryPlan({ runs: runs([evicted, ownFail, budget]), contexts, entries: [] }).retry, false);

  // Another real failure beside the evicted shard stops the retry.
  const realFail = job(6, "checks", "failure", { failedSteps: ["Typecheck"], log: "TS2322" });
  assert.equal(retryPlan({ runs: runs([evicted, realFail, ciGateLive, budget]), contexts, entries: [] }).retry, false);

  // judgeOwnRun never forgives an evicted shard: its tests did not finish, so ci stays red until rerun.
  assert.equal(judgeOwnRun({ run: runs([evicted])[0], ids: ["browser-fallback"], entries: [] }).explained, false);
});

// As GitHub reported job 152439486307 (#4293): 35 minutes of a 30 minute limit, and no steps.
const lostJob = (extra = {}) =>
  job(4, "install (shadcn, nova, 6/10)", "cancelled", { runner: "GitHub Actions 1000123", steps: 0, startedAt: "2026-12-15T10:09:22Z", completedAt: "2026-12-15T10:44:22Z", ...extra });

test("runnerLost recognizes a job GitHub cancelled at its time limit with no steps, and rejects one that timed out or was replaced", () => {
  assert.equal(runnerLost(lostJob(), 30), true);
  // A job that ran too long lists its steps; one a newer push replaced ends early.
  assert.equal(runnerLost(lostJob({ steps: 12 }), 30), false);
  assert.equal(runnerLost(lostJob({ completedAt: "2026-12-15T10:20:00Z" }), 30), false);
  assert.equal(runnerLost(lostJob({ conclusion: "failure" }), 30), false);
  // A job that never left the queue has no steps either, and GitHub gives it a start: no runner ever took it.
  assert.equal(runnerLost(lostJob({ runner: "" }), 30), false);
  // Without a limit or times to compare, the job stays unexplained.
  assert.equal(runnerLost(lostJob(), undefined), false);
  assert.equal(runnerLost(lostJob({ startedAt: undefined }), 30), false);
});

test("retryPlan retries a lost runner's job once through the install gates that read it, and judgeOwnRun never forgives it", () => {
  const gate = (id, name) => job(id, name, "failure", { failedSteps: ["Every shard passed, or was forgiven as quarantined"], log: "" });
  const gates = [gate(1, "install (shadcn, nova)"), gate(2, "install (ouro, nova)"), gate(3, "install (shadcn, vega)")];
  const contexts = gates.map((one) => one.name);
  const plan = (jobs, attempt = 1) => retryPlan({ runs: [{ id: "5", attempt, workflow: ciYml, jobs }], contexts, entries: [] });

  const first = plan([lostJob(), ...gates]);
  assert.equal(first.retry, true, first.problems.join("; "));
  assert.deepEqual(first.lost.map((one) => one.job), ["install (shadcn, nova, 6/10)"]);

  assert.match(plan([lostJob(), ...gates], 2).problems.join("\n"), /already on attempt 2/);
  assert.equal(plan([lostJob({ steps: 12 }), ...gates]).retry, false);

  // A run a newer push replaced leaves other jobs cancelled early, which nothing explains.
  const replaced = job(6, "install (shadcn, nova, 7/10)", "cancelled", { steps: 3, startedAt: "2026-12-15T10:40:00Z", completedAt: "2026-12-15T10:44:22Z" });
  assert.equal(plan([lostJob(), replaced, ...gates]).retry, false);

  assert.equal(judgeOwnRun({ run: { id: "5", attempt: 1, workflow: ciYml, jobs: [lostJob()] }, ids: ["install-shard"], entries: [] }).explained, false);
});

// Run 49861835471's first attempt, had fail-fast let it end: the design shard was lost, and only ci's gate repeats it.
test("retryPlan retries a lost design shard through ci's gate, and past a CI budget that asks for its path to be measured again", () => {
  const design = lostJob({ name: "design (5/28)" });
  const gate = job(1, "ci", "failure", { failedSteps: ["Every part passed, or was forgiven as quarantined"], log: "##[error]The design jobs did not pass (cancelled): see them above this run's ci check." });
  const budget = (shard) => job(5, "ci-budget", "failure", { failedSteps: ["Critical path"], log: `##[error]The critical path took 41.0 min, past its bar, with no earlier attempt or full run of this pull request to confirm it: plan 1.0 min → ${shard} 35.0 min → ci 1.0 min. Re-run all jobs to confirm it.` });
  const plan = (jobs, contexts = ["ci-budget", "ci"]) => retryPlan({ runs: [{ id: "5", attempt: 1, workflow: ciYml, jobs }], contexts, entries: [] });
  for (const last of [job(5, "ci-budget", "success"), budget("design (5/28)")]) {
    const { retry, problems, lost } = plan([design, gate, last]);
    assert.equal(retry, true, problems.join("; "));
    assert.deepEqual(lost.map((one) => one.job), ["design (5/28)"]);
  }
  assert.equal(plan([design, gate, budget("browser (2/14)")]).retry, false);
});

test("quarantine.mjs retry leaves a cancelled run that lost no runner after one request", () => {
  const dir = scratchDir("ouro-quarantine-cancelled-");
  try {
    const bin = join(dir, "bin");
    const calls = join(dir, "calls");
    mkdirSync(bin);
    writeFileSync(join(bin, "gh"), `#!/usr/bin/env bash\necho "$1 $2" >> "${calls}"\n[ "$2" = graphql ] || exit 1\n`);
    chmodSync(join(bin, "gh"), 0o755);
    const result = spawnSync(process.execPath, [join(root, "scripts/quarantine.mjs"), "retry", "5"], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}:${process.env["PATH"]}`, GITHUB_REPOSITORY: "o/r", CANCELLED_SUITE: "CS_1" },
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /GitHub lost none of its runners/);
    assert.equal(readFileSync(calls, "utf8"), "api graphql\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("quarantine.mjs retry reruns a run whose only failure was a runner shutdown once and records it in the step summary", () => {
  const dir = scratchDir("ouro-quarantine-shutdown-");
  try {
    const bin = join(dir, "bin");
    const logFile = join(dir, "gh.calls");
    const summary = join(dir, "summary.md");
    const state = join(dir, "attempt");
    mkdirSync(bin, { recursive: true });
    writeFileSync(state, "1");
    writeFileSync(summary, "");
    const jobsPayload = {
      jobs: [
        {
          id: 1,
          name: "ci",
          conclusion: "failure",
          html_url: "https://github.com/o/r/actions/runs/5/job/1",
          steps: [
            { name: "Every part passed", conclusion: "success" },
            { name: "Every part passed, or was forgiven as quarantined", conclusion: "failure" },
          ],
        },
        {
          id: 4,
          name: "browser fallback (4/28)",
          conclusion: "failure",
          html_url: "https://github.com/o/r/actions/runs/5/job/4",
          steps: [
            { name: "Browser tests", conclusion: "cancelled" },
          ],
        },
        {
          id: 5,
          name: "ci-budget",
          conclusion: "skipped",
          html_url: "https://github.com/o/r/actions/runs/5/job/5",
          steps: [],
        },
      ],
    };
    writeFileSync(join(dir, "jobs.json"), JSON.stringify(jobsPayload));
    writeFileSync(join(dir, "job4.log"), shutdownLog);
    writeFileSync(join(dir, "job1.log"), "##[error]The browser-fallback jobs did not pass (failure)");
    const fakeGh = join(bin, "gh");
    writeFileSync(
      fakeGh,
      `#!${process.execPath}
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(args) + "\\n");
if (args[0] === "run" && args[1] === "rerun") {
  writeFileSync(${JSON.stringify(state)}, "2");
  process.exit(0);
}
if (args[0] === "api") {
  const endpoint = args[1];
  if (endpoint === "repos/o/r/rules/branches/main") {
    process.stdout.write("ci\\nci-budget\\n");
    process.exit(0);
  }
  if (endpoint === "repos/o/r/actions/runs/5") {
    const attempt = readFileSync(${JSON.stringify(state)}, "utf8").trim();
    if (args.includes(".run_attempt")) process.stdout.write(attempt + "\\n");
    else process.stdout.write(attempt + "\\t.github/workflows/ci.yml\\n");
    process.exit(0);
  }
  if (endpoint.startsWith("repos/o/r/actions/runs/5/jobs")) {
    const { jobs } = JSON.parse(readFileSync(${JSON.stringify(join(dir, "jobs.json"))}, "utf8"));
    for (const j of jobs) {
      const failedSteps = j.steps.filter((s) => s.conclusion === "failure").map((s) => s.name);
      process.stdout.write(JSON.stringify({ id: j.id, name: j.name, conclusion: j.conclusion, url: j.html_url, failedSteps }) + "\\n");
    }
    process.exit(0);
  }
  if (endpoint === "repos/o/r/actions/jobs/4/logs") {
    process.stdout.write(readFileSync(${JSON.stringify(join(dir, "job4.log"))}, "utf8"));
    process.exit(0);
  }
  if (endpoint === "repos/o/r/actions/jobs/1/logs") {
    process.stdout.write(readFileSync(${JSON.stringify(join(dir, "job1.log"))}, "utf8"));
    process.exit(0);
  }
}
process.stderr.write("unexpected gh call: " + JSON.stringify(args) + "\\n");
process.exit(1);
`,
    );
    chmodSync(fakeGh, 0o755);
    const result = spawnSync(process.execPath, [join(root, "scripts/quarantine.mjs"), "retry", "5"], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}:${process.env["PATH"]}`,
        GITHUB_REPOSITORY: "o/r",
        GITHUB_SERVER_URL: "https://github.com",
        GITHUB_RUN_ID: "9",
        GITHUB_STEP_SUMMARY: summary,
        POLL_SECONDS: "0",
      },
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const calls = readFileSync(logFile, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    assert.ok(calls.some((call) => call[0] === "run" && call[1] === "rerun" && call[2] === "5" && call.includes("--failed")), JSON.stringify(calls));
    const summaryText = readFileSync(summary, "utf8");
    assert.match(summaryText, /Retried once, as GitHub's runner received a shutdown signal: browser fallback \(4\/28\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
