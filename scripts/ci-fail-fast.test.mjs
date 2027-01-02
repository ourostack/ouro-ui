import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { blobId, cancelNote, checksOf, decide, FAILED, GATES, hasLiveQuarantine, idOf, isRunnerLost, isRunnerShutdown, LAST, MUTATION, QUARANTINE, QUERY, rateLimited, requestsLeft, RERUN_ALONE, RESERVE, RUNNER_SHUTDOWN, SELF, SELF_EVERY_MS, SWEEP_DEADLINE_MS, SWEEP_MS, sweep, TOLERATED, WATCHED_EVENTS } from "./ci-fail-fast.mjs";
import { jobGraph } from "./ci-budget.mjs";

// Fail fast for a pull request's CI (scripts/ci-fail-fast.mjs): when it cancels a run, that it
// waits for the failed job to finish, that it never fails a run itself, and that one watcher
// workflow serves every pull request's run, with no job in ci.yml waiting on it.

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const yml = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
const watcher = readFileSync(join(root, ".github/workflows/ci-fail-fast.yml"), "utf8");
const jobs = Object.fromEntries(
  yml
    .split("\njobs:\n")[1]
    .split(/\n(?= {2}[\w-]+:\n)/)
    .map((block) => [block.match(/^ {2}([\w-]+):/)[1], block]),
);
const needsOf = (id) => jobs[id].match(/^ {4}needs: \[([^\]]*)\]$/m)?.[1].split(",").map((need) => need.trim()) ?? [];
const job = (name, status = "in_progress", conclusion = null, attempt = 1) => ({ name, status, conclusion, run_attempt: attempt });

test("a job that failed and finished cancels the run; a job still running its failed steps is waited for", () => {
  assert.deepEqual(decide([job("checks", "completed", "success"), job("browser (2/6)")], 1), { kind: "wait" });
  assert.deepEqual(decide([job("checks", "completed", "success"), job("browser (2/6)", "completed", "failure"), job("e2e (1/4)")], 1), { kind: "cancel", failed: ["browser (2/6)"] });
  for (const conclusion of ["timed_out", "cancelled"]) assert.equal(decide([job("visual", "completed", conclusion), job("e2e (1/4)")], 1).kind, "cancel", conclusion);
  for (const conclusion of ["success", "skipped", "neutral"]) assert.equal(decide([job("install-github", "completed", conclusion), job("e2e (1/4)")], 1).kind, "wait", conclusion);
  assert.deepEqual(FAILED, ["failure", "timed_out", "cancelled"]);
});

test("a failed latency job cancels nothing: a slow runner can fail it, and a re-run of it alone is cheaper", () => {
  assert.deepEqual(RERUN_ALONE, ["latency"]);
  assert.deepEqual(decide([job("latency", "completed", "failure"), job("e2e (1/4)")], 1), { kind: "wait" });
  assert.deepEqual(decide([job("latency (2/3)", "completed", "failure"), job("e2e (1/4)")], 1), { kind: "wait" });
  // Any other failure still cancels the run, and names only what it counted.
  assert.deepEqual(decide([job("latency", "completed", "failure"), job("browser (2/6)", "completed", "failure")], 1), { kind: "cancel", failed: ["browser (2/6)"] });
  // The job is still a real job of the workflow, so the name cannot drift away from it.
  assert.ok(Object.keys(jobs).includes("latency"));
});

test("a failed mutation shard cancels a pull request's run only once the mutation job has kept every shard's results", () => {
  const shard = job("mutation (2/6)", "completed", "failure");
  const running = job("e2e (1/4)");
  assert.deepEqual(decide([shard, job("mutation (3/6)"), running], 1), { kind: "wait" });
  assert.deepEqual(decide([shard, job("mutation (3/6)", "completed", "timed_out"), job(MUTATION), running], 1), { kind: "wait" });
  assert.deepEqual(decide([shard, job(MUTATION, "completed", "failure"), running], 1), { kind: "cancel", failed: ["mutation", "mutation (2/6)"] });
  // Any other failure cancels the run at once, and so does a shard's in the merge queue.
  assert.deepEqual(decide([shard, job("checks", "completed", "failure"), running], 1), { kind: "cancel", failed: ["checks"] });
  assert.deepEqual(decide([shard, running], 1, { event: "merge_group" }), { kind: "cancel", failed: ["mutation (2/6)"] });
  // The job it waits for reads every shard and runs after a failed one.
  assert.ok(needsOf(MUTATION).includes("mutation-shard"));
  assert.match(jobs[MUTATION], /^ {4}if: \$\{\{ !cancelled\(\) && /m);
});

test("a job aborted only by GitHub's runner shutdown signal cancels nothing, while any real failure still cancels", () => {
  const shutdownAnnotations = [
    { annotationLevel: "FAILURE", message: "The operation was canceled." },
    { annotationLevel: "NOTICE", message: "a layout of 60 mosaics (756 KB), built in 180 ms" },
  ];
  const evicted = { ...job("browser fallback (4/28)", "completed", "failure"), annotations: shutdownAnnotations };
  assert.equal(RUNNER_SHUTDOWN.test("The operation was canceled."), true);
  assert.equal(RUNNER_SHUTDOWN.test("The runner has received a shutdown signal. This can happen when the runner service is stopped."), true);
  assert.equal(RUNNER_SHUTDOWN.test("The runner has lost communication with the server."), true);
  assert.equal(isRunnerShutdown(evicted), true);
  assert.equal(isRunnerShutdown({ ...evicted, annotations: [{ annotationLevel: "FAILURE", message: "The runner has received a shutdown signal." }] }), true);
  assert.equal(isRunnerShutdown({ ...evicted, annotations: [{ annotationLevel: "FAILURE", message: "The runner has lost communication with the server." }] }), true);
  // Fail-closed: missing annotations, any non-shutdown failure annotation, or a timeout/cancel conclusion still cancels.
  assert.equal(isRunnerShutdown(job("browser fallback (4/28)", "completed", "failure")), false);
  assert.equal(isRunnerShutdown({ ...evicted, annotations: [{ annotationLevel: "NOTICE", message: "ok" }] }), false);
  assert.equal(isRunnerShutdown({ ...evicted, annotations: [...shutdownAnnotations, { annotationLevel: "FAILURE", message: "Process completed with exit code 1." }] }), false);
  assert.equal(isRunnerShutdown({ ...evicted, conclusion: "cancelled", annotations: [{ annotationLevel: "FAILURE", message: "The job has exceeded the maximum execution time of 30m0s" }] }), false);
  assert.equal(isRunnerShutdown({ ...evicted, conclusion: "timed_out" }), false);
  assert.deepEqual(decide([evicted, job("browser fallback (5/28)")], 1), { kind: "wait" });
  // A real failure beside the evicted shard still cancels the run, naming only the real failure.
  assert.deepEqual(decide([evicted, job("checks", "completed", "failure")], 1), { kind: "cancel", failed: ["checks"] });
  // checksOf carries GraphQL annotations through and QUERY asks for them.
  const node = {
    checkSuite: {
      failed: { nodes: [{ name: "browser fallback (4/28)", conclusion: "FAILURE", completedAt: AFTER, annotations: { nodes: shutdownAnnotations } }] },
      last: { nodes: [] },
    },
  };
  assert.deepEqual(checksOf(node, STARTED), [{ name: "browser fallback (4/28)", status: "completed", conclusion: "failure", annotations: shutdownAnnotations }]);
  assert.deepEqual(decide(checksOf(node, STARTED), 1), { kind: "wait" });
  assert.match(QUERY, /annotations\(first: 10\) \{ nodes \{ annotationLevel message \} \}/);
});

test("a job whose runner GitHub lost cancels no pull request's run, nor do the gates that repeat it, while any other failure still does", () => {
  const says = (name, conclusion, messages, steps) => ({ ...job(name, "completed", conclusion), steps, annotations: messages.map((message) => ({ annotationLevel: "FAILURE", message })) });
  const limit = "The job has exceeded the maximum execution time of 30m0s";
  const exit = "Process completed with exit code 1.";
  const running = job("e2e (1/4)");
  // As GitHub reported run 49861835471 and run 49514602425 (#4293).
  const design = says("design (5/28)", "cancelled", [limit], 0);
  const ci = says("ci", "failure", [exit, exit, exit, "The design jobs did not pass (cancelled): see them above this run's ci check."], 40);
  const shard = says("install (shadcn, nova, 6/10)", "cancelled", [limit], 0);
  const shards = "an install shard of this attempt did not pass (cancelled): see the install (…, n/N) jobs.";
  const partial = "a retry of only some jobs leaves a cancelled or skipped shard in place: re-run all jobs of the workflow run, or push for a fresh attempt.";
  const own = says("install (shadcn, nova)", "failure", [exit, exit, "install (shadcn, nova, 6/10) did not pass: see that job.", partial, shards], 11);
  const other = says("install (ouro, nova)", "failure", [exit, exit, partial, shards], 11);
  assert.equal(isRunnerLost(design), true);
  assert.deepEqual(decide([design, ci, running], 1), { kind: "wait" });
  assert.deepEqual(decide([shard, own, other, running], 1), { kind: "wait" });
  // One that ran too long lists its steps; a queued or replaced one says nothing of a time limit.
  assert.equal(isRunnerLost({ ...design, steps: 12 }), false);
  assert.equal(isRunnerLost({ ...design, steps: undefined }), false);
  assert.equal(isRunnerLost({ ...design, annotations: [] }), false);
  assert.equal(isRunnerLost(says("design (5/28)", "cancelled", [limit, "The operation was canceled."], 0)), false);
  // A gate that fails for anything else, or with no lost job behind it, still cancels the run.
  assert.deepEqual(decide([design, says("ci", "failure", [...ci.annotations.map((one) => one.message), "Coverage is 99%"], 40), running], 1), { kind: "cancel", failed: ["ci"] });
  assert.deepEqual(decide([design, other, running], 1), { kind: "cancel", failed: ["install (ouro, nova)"] });
  assert.deepEqual(decide([shard, says("install (shadcn, nova)", "failure", [shards, "install (shadcn, nova, 7/10) did not pass: see that job."], 11), running], 1), { kind: "cancel", failed: ["install (shadcn, nova)"] });
  assert.deepEqual(decide([design, job("checks", "completed", "failure"), running], 1), { kind: "cancel", failed: ["checks"] });
  // The merge queue drops its entry at the first failure, so nothing is saved by letting it end.
  assert.deepEqual(decide([design, running], 1, { event: "merge_group" }), { kind: "cancel", failed: ["design (5/28)"] });
  const node = { checkSuite: { failed: { nodes: [{ name: design.name, conclusion: "CANCELLED", completedAt: AFTER, steps: { totalCount: 0 }, annotations: { nodes: design.annotations } }] }, last: { nodes: [] } } };
  assert.deepEqual(decide(checksOf(node, STARTED), 1), { kind: "wait" });
  assert.match(QUERY, /steps\(first: 1\) \{ totalCount \}/);
});

test("a lost shard of any gate leaves a pull request's run to end, whatever its shards are called, and a gate's own finding cancels it", () => {
  const exit = "Process completed with exit code 1.";
  const says = (name, conclusion, messages, steps) => ({ ...job(name, "completed", conclusion), steps, annotations: messages.map((message) => ({ annotationLevel: "FAILURE", message })) });
  const lost = (name) => says(name, "cancelled", ["The job has exceeded the maximum execution time of 30m0s"], 0);
  const ci = (...parts) => says("ci", "failure", [exit, ...parts.map((part) => `The ${part} jobs did not pass (${part === "coverage" ? "failure" : "cancelled"}): see them above this run's ci check.`)], 40);
  const running = job("visual");
  const cases = [
    [lost("feel gate (webkit 9/12)"), ci("feel-gate")],
    [lost("scripts (1/3)"), ci("scripts")],
    [lost("scripts (browser 4/4)"), ci("scripts-browser")],
    [lost("subsets (2/5)"), ci("subsets")],
    [lost("browser fallback (4/28)"), ci("browser-fallback")],
    // ci is listed before the coverage gate it reads.
    [ci("browser", "coverage"), lost("browser (2/18)"), says("coverage", "failure", ["The browser jobs did not pass (cancelled): see the browser (n/18) jobs.", exit], 30)],
    [lost("themes (2/6)"), says("themes", "failure", [exit], 3)],
    [lost("conformance (2/6)"), says("conformance", "failure", [exit], 3)],
    [lost("mutation (2/6)"), says("mutation", "failure", [exit], 3)],
    [lost("e2e (1/4)"), says("e2e", "failure", ["An e2e shard did not pass (cancelled): see the e2e (n/N) jobs.", exit], 12)],
    [lost("sweeps (1/4)"), says("e2e", "failure", ["A sweeps shard did not pass (cancelled): see the sweeps (n/N) jobs.", "The sweeps comparison did not pass (skipped): a component looks different on two pages, see its log.", exit], 12)],
    [lost("install checks (shadcn, nova, 1)"), says("install (ouro, nova)", "failure", ["Prepared app checks did not pass (shadcn/nova: cancelled, shadcn/vega: success, ouro/nova: success). See the install checks jobs.", exit], 11)],
  ];
  for (const failed of cases) {
    assert.deepEqual(decide([...failed, running], 1), { kind: "wait" }, failed.map((one) => one.name).join(", "));
    // The same gate with no lost job behind it, or with one more thing to say, cancels the run.
    const gates = failed.filter((one) => one.conclusion === "failure");
    assert.equal(decide([...gates, running], 1).kind, "cancel", `${gates[0].name} alone`);
    const more = failed.map((one) => (one === gates[0] ? { ...one, annotations: [...one.annotations, { annotationLevel: "FAILURE", message: "Coverage is 99%" }] } : one));
    assert.deepEqual(decide([...more, running], 1), { kind: "cancel", failed: [gates[0].name] });
  }
  // A comparison that ran and failed is a finding, and so is a part that is not the lost one's.
  assert.equal(decide([lost("e2e (1/4)"), says("e2e", "failure", ["The sweeps comparison did not pass (failure): a component looks different on two pages, see its log.", exit], 12), running], 1).kind, "cancel");
  assert.equal(decide([lost("scripts (1/3)"), ci("scripts", "scripts-browser"), running], 1).kind, "cancel");
});

test("fail-fast's gates read what ci.yml's do, and it knows each job they read by the name ci.yml gives it", () => {
  const graph = jobGraph(yml);
  for (const [id, { reads }] of Object.entries(GATES)) {
    const read = needsOf(id).filter((need) => jobs[id].includes(`needs.${need}.result`));
    assert.deepEqual([...reads].sort(), read.sort(), id);
    for (const need of [id, ...reads]) {
      const node = graph.find((one) => one.id === need);
      const name = node.template.replace(/\$\{\{([^}]*)\}\}/g, (_, expression) => {
        const key = /^ *matrix\.(\w+) *$/.exec(expression)?.[1];
        const first = key && new RegExp(`^ {8}${key}: \\[([^\\],]*)`, "m").exec(jobs[need])?.[1];
        return first ?? (key === "variant" ? "shadcn" : key === "preset" ? "nova" : key === "engine" ? "webkit" : "3");
      });
      // A called workflow, or a job no message can name, keeps its own name and is never taken for a shard.
      if (["screen-reader", "check-node", "check-node-merge"].includes(need)) continue;
      assert.equal(idOf(name), need, name);
    }
  }
});

test("it never counts a failed plan (everything then runs), or what an earlier attempt failed or had cancelled", () => {
  assert.deepEqual(TOLERATED, ["plan", "fresh-main"]);
  assert.deepEqual(decide([job("plan", "completed", "failure"), job("checks")], 1), { kind: "wait" });
  // "Re-run failed jobs": the jobs it did not run keep their first attempt, and so may the ones it has not started yet.
  assert.deepEqual(decide([job("browser (2/6)", "completed", "failure", 1), job(LAST, "completed", "cancelled", 1), job("browser (2/6)", "in_progress", null, 2)], 2), { kind: "wait" });
  assert.deepEqual(decide([job("checks", "completed", "success", 1), job("browser (2/6)", "completed", "failure", 2)], 2), { kind: "cancel", failed: ["browser (2/6)"] });
});

test("it stops once the job that waits on every other job has finished, and not when only the jobs listed so far have", () => {
  assert.deepEqual(decide([job("checks", "completed", "success"), job(LAST, "completed", "success")], 1), { kind: "done" });
  // A failure with nothing left to run frees nothing: ci-budget's own failure cancels nothing.
  assert.deepEqual(decide([job("checks", "completed", "success"), job(LAST, "completed", "failure")], 1), { kind: "done" });
  // The API lists a job once its needs have finished: with only the plan listed, the rest are still to come.
  assert.deepEqual(decide([job("plan", "completed", "success")], 1), { kind: "wait" });
  assert.deepEqual(decide([], 1), { kind: "wait" });
});

/** What `gh api --include` prints: the status, the headers, a blank line and the body. */
const answer = (body, left = 900) => `HTTP/2.0 200 OK\nContent-Type: application/json\nX-Ratelimit-Remaining: ${left}\n\n${JSON.stringify(body)}`;
/** A failed gh call as execFileSync throws it, with what gh printed. */
const failed = (stderr, stdout = "") => Object.assign(new Error(`Command failed: gh api\n${stderr}`), { stderr, stdout });

/** When a fake run's latest attempt started, and a time before and after it. */
const STARTED = "2026-11-29T20:00:00Z";
const BEFORE = "2026-11-29T19:50:00Z";
const AFTER = "2026-11-29T20:10:00Z";

/**
 * A run's GraphQL node as the watcher's query returns it, from its jobs: the failed, finished
 * ones, and LAST once finished, each finished before the attempt started when an earlier attempt ran it.
 */
const nodeOf = ({ id, attempt, jobs: jobsOf }, failedFirst = 100) => {
  const checks = jobsOf.filter((one) => one.status === "completed").map((one) => ({ name: one.name, conclusion: one.conclusion.toUpperCase(), completedAt: one.run_attempt === attempt ? AFTER : BEFORE }));
  return {
    databaseId: id,
    checkSuite: {
      failed: { nodes: checks.filter((check) => FAILED.includes(check.conclusion.toLowerCase())).slice(0, failedFirst) },
      last: { nodes: checks.filter((check) => check.name === LAST).slice(-1) },
    },
  };
};

/**
 * A fake gh for the shared watcher. `rounds` is, per read of the open runs, the runs then open
 * (`{ id, attempt, jobs }`, or an Error to throw); the GraphQL read is answered from those runs,
 * and throws a run's `jobs` when that is an Error.
 */
const fakeGh = (rounds, cancel = null, queuedNow = () => 0, points = 900, mainSelf = "own", quarantine = "[]", shown = 900) => {
  const calls = [];
  let round = -1;
  const gh = (args) => {
    if (args[1] === "rate_limit") return `${shown}\n`;
    calls.push(args);
    const url = args.at(-1);
    if (args.includes("POST")) {
      if (cancel) throw cancel;
      return "";
    }
    if (args[1] === "graphql") {
      const ids = args.filter((arg) => arg.startsWith("ids[]=")).map((arg) => arg.slice(6));
      const asked = rounds[round].filter((run) => ids.includes(`node-${run.id}`));
      const broken = asked.find((run) => run.jobs instanceof Error);
      if (broken) throw broken.jobs;
      return JSON.stringify({ data: { rateLimit: { remaining: points }, nodes: asked.map((run) => nodeOf(run)) } });
    }
    if (args.includes(`repos/o/r/contents/${SELF}?ref=main`)) return `${mainSelf}\n`;
    if (args.includes(`repos/o/r/contents/${QUARANTINE}?ref=main`)) {
      if (quarantine instanceof Error) throw quarantine;
      return quarantine;
    }
    if (url.includes("status=queued")) {
      const q = queuedNow(round);
      if (Array.isArray(q)) return answer({ total_count: q.length, workflow_runs: q });
      return answer({ total_count: q, workflow_runs: Array.from({ length: q }, (_, i) => ({ id: 900 + i, event: "pull_request" })) });
    }
    if (url.includes("/workflows/ci.yml/runs?")) {
      round = Math.min(round + 1, rounds.length - 1);
      const open = rounds[round];
      if (open instanceof Error) throw open;
      if (typeof open === "string") return open;
      return answer({
        workflow_runs: open.map(({ id, attempt, event = "pull_request" }) => ({
          id,
          run_attempt: attempt,
          node_id: `node-${id}`,
          run_started_at: STARTED,
          event,
        })),
      });
    }
    throw new Error(`unexpected call ${args.join(" ")}`);
  };
  return { gh, calls };
};
const swept = (gh, self = null, startClock = 0) => {
  const lines = [];
  const summaries = [];
  const waits = [];
  let clock = startClock;
  const done = sweep({
    gh,
    repo: "o/r",
    self,
    wait: async (ms) => {
      waits.push(ms);
      clock += ms;
    },
    now: () => clock,
    log: (line) => lines.push(line),
    summary: (text) => summaries.push(text),
  });
  return { done, lines, summaries, waits };
};
const open = (id, jobsOf, attempt = 1, event = "pull_request") => ({ id, attempt, jobs: jobsOf, event });

test("it reads every open pull request run's latest attempt, cancels the runs with a failed job once each, and leaves the others", async () => {
  const red = [job("checks", "completed", "failure", 1), job("checks", "completed", "success", 2), job("browser (1/6)", "in_progress", null, 2), job("e2e (1/4)", "completed", "failure", 2)];
  const green = [job("checks", "completed", "success"), job("browser (1/6)")];
  const { gh, calls } = fakeGh([[open(7, green), open(8, red, 2)], [open(7, green)], []]);
  const run = swept(gh);
  assert.equal(await run.done, "idle");
  assert.deepEqual(calls[0], ["api", "--include", "repos/o/r/actions/workflows/ci.yml/runs?status=in_progress&per_page=100"]);
  // Every open run's checks in one GraphQL request, not a request per page of each run's jobs.
  assert.deepEqual(calls[1], ["api", "graphql", "-f", `query=${QUERY}`, "-f", "ids[]=node-7", "-f", "ids[]=node-8"]);
  assert.equal(calls.filter((call) => call[1] === "graphql").length, 2, "one read a sweep, and none once no run is open");
  assert.ok(calls.every((call) => !call.at(-1).includes("/jobs")), "no run's jobs are read page by page");
  assert.deepEqual(calls.filter((call) => call.includes("POST")), [["api", "-X", "POST", "repos/o/r/actions/runs/8/cancel"]]);
  assert.deepEqual(run.waits, [SWEEP_MS, SWEEP_MS]);
  assert.ok(run.lines.includes(`::notice::Run 8: ${cancelNote(["e2e (1/4)"])}`), "the earlier attempt's failure is not counted");
  assert.deepEqual(run.summaries, [`Run 8: ${cancelNote(["e2e (1/4)"])}\n`]);
  assert.match(cancelNote(["checks"]), /^checks failed, so fail-fast cancelled the rest of this pull request's run/);
});

test("it cancels a failed merge_group run when quarantine has no live entry, leaves it when quarantine is live or unreadable, and ignores push runs", async () => {
  assert.deepEqual(WATCHED_EVENTS, ["pull_request", "merge_group"]);
  const nowMs = Date.parse("2026-12-16T12:00:00Z");
  assert.equal(hasLiveQuarantine([], nowMs), false);
  assert.equal(hasLiveQuarantine([{ expiry: "2026-12-15T00:00:00Z" }], nowMs), false);
  assert.equal(hasLiveQuarantine([{ expiry: "2026-12-17T00:00:00Z" }], nowMs), true);
  assert.equal(hasLiveQuarantine([{ expiry: "not-a-date" }], nowMs), true);
  assert.equal(hasLiveQuarantine(null, nowMs), true);
  // On merge_group, a failed latency job evicts the queue entry anyway, so it cancels too.
  assert.deepEqual(decide([job("latency (2/6)", "completed", "failure")], 1, { event: "merge_group" }), { kind: "cancel", failed: ["latency (2/6)"] });

  // Empty quarantine: failed merge_group cancels immediately; a failing push run is ignored.
  const redMq = open(11, [job("browser (4/18)", "completed", "failure"), job("e2e (1/10)")], 1, "merge_group");
  const redPush = open(12, [job("browser (4/18)", "completed", "failure")], 1, "push");
  const emptyQ = fakeGh([[redMq, redPush], []], null, () => [{ id: 99, event: "push" }], 900, "own", "[]");
  const r1 = swept(emptyQ.gh, null, nowMs);
  assert.equal(await r1.done, "idle");
  assert.deepEqual(emptyQ.calls.filter((call) => call.includes("POST")), [["api", "-X", "POST", "repos/o/r/actions/runs/11/cancel"]]);
  assert.ok(r1.lines.includes(`::notice::Run 11: ${cancelNote(["browser (4/18)"], "merge_group")}`));
  assert.match(cancelNote(["browser (4/18)"], "merge_group"), /this merge group's run/);

  // Expired-only quarantine also allows cancelling merge_group.
  const expiredQ = fakeGh([[redMq], []], null, () => 0, 900, "own", JSON.stringify([{ expiry: "2026-12-15T00:00:00Z" }]));
  assert.equal(await swept(expiredQ.gh, null, nowMs).done, "idle");
  assert.deepEqual(expiredQ.calls.filter((call) => call.includes("POST")), [["api", "-X", "POST", "repos/o/r/actions/runs/11/cancel"]]);

  // Live quarantine entry: merge_group is left for ci's own quarantine judge, while a pull_request still cancels.
  const redPr = open(13, [job("checks", "completed", "failure")], 1, "pull_request");
  const liveQ = fakeGh([[redMq, redPr], []], null, () => 0, 900, "own", JSON.stringify([{ expiry: "2026-12-17T00:00:00Z" }]));
  const rLive = swept(liveQ.gh, null, nowMs);
  assert.equal(await rLive.done, "idle");
  assert.deepEqual(liveQ.calls.filter((call) => call.includes("POST")), [["api", "-X", "POST", "repos/o/r/actions/runs/13/cancel"]]);
  assert.ok(rLive.lines.some((line) => /Run 11: browser \(4\/18\) failed in merge_group.*leaves it for ci's quarantine judge/.test(line)));

  // Unreadable quarantine fails safe: merge_group is not cancelled.
  const brokenQ = fakeGh([[redMq], []], null, () => 0, 900, "own", new Error("HTTP 502"));
  const rBroken = swept(brokenQ.gh, null, nowMs);
  assert.equal(await rBroken.done, "idle");
  assert.deepEqual(brokenQ.calls.filter((call) => call.includes("POST")), []);
  assert.ok(rBroken.lines.some((line) => /Could not read \.github\/quarantine\.json on main/.test(line)));
});

test("it keeps watching while a pull request run waits for a runner, which has no jobs to read yet, and stops when none does", async () => {
  const { gh, calls } = fakeGh([[], [], [open(7, [job("checks", "completed", "failure")])], []], null, (round) => (round < 2 ? 1 : 0));
  const run = swept(gh);
  assert.equal(await run.done, "idle");
  assert.deepEqual(run.waits, [SWEEP_MS, SWEEP_MS, SWEEP_MS]);
  assert.equal(calls.filter((call) => call.includes("POST")).length, 1, "the run that began meanwhile is cancelled when it fails");
});

test("it never fails: a failed read is a warning and the next read tries again; a failed cancel is a warning", async () => {
  const read = fakeGh([new Error("HTTP 502\nmore"), [open(7, [job("checks", "completed", "success"), job(LAST, "completed", "success")])], []]);
  const first = swept(read.gh);
  assert.equal(await first.done, "idle");
  assert.ok(first.lines.includes("::warning::Could not read the open runs (HTTP 502); trying again."));
  assert.equal(read.calls.filter((call) => call.includes("POST")).length, 0, "nothing failed, nothing cancelled");
  const jobsFail = fakeGh([[open(7, new Error("HTTP 502\nmore"))], []]);
  const second = swept(jobsFail.gh);
  assert.equal(await second.done, "idle");
  assert.ok(second.lines.includes("::warning::Could not read the open runs' checks (HTTP 502); trying again."));
  const cancel = fakeGh([[open(7, [job("checks", "completed", "failure")])], []], new Error("HTTP 403: Resource not accessible by integration"));
  const third = swept(cancel.gh);
  assert.equal(await third.done, "idle");
  assert.ok(third.lines.some((line) => /^::warning::checks failed in run 7, but cancelling it did not work \(HTTP 403/.test(line)));
});

test("it asks only for runs it has not cancelled or seen finish, and reads none when every open run is settled", async () => {
  const red = open(7, [job("checks", "completed", "failure"), job("e2e (1/4)")]);
  const finished = open(8, [job("checks", "completed", "success"), job(LAST, "completed", "success")]);
  // The API can list a run as in progress for a while after its cancel or its last job.
  const { gh, calls } = fakeGh([[red, finished], [red, finished], [red, finished, open(9, [job("browser (1/6)")])], []]);
  assert.equal(await swept(gh).done, "idle");
  const reads = calls.filter((call) => call[1] === "graphql").map((call) => call.filter((arg) => arg.startsWith("ids[]=")));
  assert.deepEqual(reads, [["ids[]=node-7", "ids[]=node-8"], ["ids[]=node-9"]]);
  assert.equal(calls.filter((call) => call.includes("POST")).length, 1, "a run is cancelled once");
});

test("a run's checks count only when they finished after its latest attempt started", () => {
  const node = { checkSuite: { failed: { nodes: [{ name: "checks", conclusion: "FAILURE", completedAt: BEFORE }, { name: "e2e (1/4)", conclusion: "TIMED_OUT", completedAt: AFTER }] }, last: { nodes: [{ name: LAST, conclusion: "CANCELLED", completedAt: BEFORE }] } } };
  assert.deepEqual(checksOf(node, STARTED), [{ name: "e2e (1/4)", status: "completed", conclusion: "timed_out" }]);
  // "Re-run all jobs": the attempt before it failed and ended, and nothing of this attempt has finished yet.
  assert.deepEqual(decide(checksOf({ checkSuite: { failed: { nodes: [{ name: "browser (2/6)", conclusion: "FAILURE", completedAt: BEFORE }] }, last: { nodes: [{ name: LAST, conclusion: "CANCELLED", completedAt: BEFORE }] } } }, STARTED), 2), { kind: "wait" });
  assert.deepEqual(decide(checksOf({ checkSuite: { failed: { nodes: [] }, last: { nodes: [{ name: LAST, conclusion: "SUCCESS", completedAt: AFTER }] } } }, STARTED), 1), { kind: "done" });
  assert.deepEqual(checksOf(null, STARTED), []);
  // The query asks for exactly the conclusions decide() counts, and for LAST by its name.
  assert.match(QUERY, new RegExp(`conclusions: \\[${FAILED.map((one) => one.toUpperCase()).join(", ")}\\]`));
  assert.match(QUERY, new RegExp(`checkName: "${LAST}"`));
  assert.equal((QUERY.match(/checkType: LATEST/g) ?? []).length, 2, "a job re-run within an attempt counts once, as its newest check run");
});

test("it stops watching, with a warning and nothing cancelled, once the API rate limits this repository's runs or has few requests left", async () => {
  const stops = [
    failed("gh: API rate limit exceeded for installation ID 1. (HTTP 403)"),
    failed("gh: You have exceeded a secondary rate limit. (HTTP 429)"),
    failed("gh: Forbidden (HTTP 403)", "HTTP/2.0 403 Forbidden\nX-Ratelimit-Remaining: 0\n\n{}"),
    answer({ workflow_runs: [{ id: 7, run_attempt: 1 }] }, RESERVE - 1),
  ];
  for (const stop of stops) {
    const { gh, calls } = fakeGh([stop, [open(7, [job("checks", "completed", "failure")])]]);
    const run = swept(gh);
    assert.equal(await run.done, "rate-limited");
    assert.equal(calls.length, 1, "no other read, and no cancel");
    assert.deepEqual(run.waits, []);
    assert.ok(run.lines.some((line) => /^::warning::Stopped watching: the API is rate limiting this repository's runs/.test(line)), run.lines.join("\n"));
  }
  // A limit hit while reading the runs' checks stops it too, and so do few GraphQL points left.
  const midway = fakeGh([[open(7, failed("gh: Forbidden (HTTP 403)"))]]);
  assert.equal(await swept(midway.gh).done, "rate-limited");
  const graphql = fakeGh([[open(7, failed('gh: API rate limit exceeded', '{"errors":[{"type":"RATE_LIMITED"}]}'))]]);
  assert.equal(await swept(graphql.gh).done, "rate-limited");
  const points = fakeGh([[open(7, [job("checks", "completed", "failure")])]], null, () => 0, RESERVE - 1);
  const low = swept(points.gh);
  assert.equal(await low.done, "rate-limited");
  assert.equal(points.calls.filter((call) => call.includes("POST")).length, 0);
  // So does the count /rate_limit shows, when it is the lower of GitHub's two; one it cannot read stops nothing.
  const red = [[open(7, [job("checks", "completed", "failure")])], []];
  assert.equal(await swept(fakeGh(red, null, () => 0, 900, "own", "[]", RESERVE - 1).gh).done, "rate-limited");
  assert.equal(await swept(fakeGh(red, null, () => 0, 900, "own", "[]", "").gh).done, "idle");
  // Another failure is tried again, and requests to spare go on.
  assert.equal(rateLimited("gh: Server Error (HTTP 502)"), false);
  assert.equal(rateLimited("Retry-After: 60"), true);
  assert.equal(requestsLeft("HTTP/2.0 200 OK\nX-Ratelimit-Remaining: 731"), 731);
  assert.equal(requestsLeft("HTTP/2.0 200 OK"), null);
});

test("it gives up before its job's time limit, so a long stretch of runs never turns the watcher red, and reads within the token's hourly requests", async () => {
  const { gh } = fakeGh([[open(7, [job("e2e (1/4)")])]]);
  const run = swept(gh);
  assert.equal(await run.done, "deadline");
  assert.equal(run.waits.length, SWEEP_DEADLINE_MS / SWEEP_MS);
  const minutes = Number(watcher.match(/^ {4}timeout-minutes: (\d+)$/m)[1]);
  assert.ok(SWEEP_DEADLINE_MS < minutes * 60_000, "the deadline is under timeout-minutes");
  // Each sweep is one REST request and one GraphQL point, however many runs are open: 120 an hour of each, of the 1,000 a repository's GITHUB_TOKEN gets on the Team plan.
  assert.equal(3_600_000 / SWEEP_MS, 120);
});

test("once main carries another copy of the script, the watcher dispatches one from main and stops; while main's is the same, it keeps watching", async () => {
  const busy = () => [open(7, [job("e2e (1/4)")])];
  const rounds = Array.from({ length: 30 }, busy);
  const same = fakeGh(rounds, null, () => 0, 900, "own");
  const kept = swept(same.gh, "own");
  assert.equal(await kept.done, "deadline");
  const reads = same.calls.filter((call) => call.at(-3)?.includes("/contents/"));
  assert.equal(reads.length, Math.floor(SWEEP_DEADLINE_MS / SELF_EVERY_MS) - 1, "one read every SELF_EVERY_MS, none at the start");
  assert.equal(same.calls.filter((call) => call.includes("POST")).length, 0);
  const moved = fakeGh(rounds, null, () => 0, 900, "newer");
  const run = swept(moved.gh, "own");
  assert.equal(await run.done, "superseded");
  assert.deepEqual(moved.calls.filter((call) => call.includes("POST")), [["api", "-X", "POST", "repos/o/r/actions/workflows/ci-fail-fast.yml/dispatches", "-f", "ref=main"]]);
  assert.equal(run.waits.length, SELF_EVERY_MS / SWEEP_MS, "it hands over at the first read after SELF_EVERY_MS");
  assert.ok(run.lines.some((line) => line.startsWith("::notice::Main has another copy")));
  // A failed read or dispatch is a warning like any other, and the watcher keeps going.
  const broken = fakeGh(rounds, new Error("HTTP 502"), () => 0, 900, "newer");
  const kept2 = swept(broken.gh, "own");
  assert.equal(await kept2.done, "deadline");
  assert.ok(kept2.lines.some((line) => /^::warning::Main has another copy of .*, but starting a watcher from main did not work \(HTTP 502\)/.test(line)));
  // The blob ID is git's, as the contents API gives it.
  assert.equal(blobId("hello\n"), "ce013625030ba8dba906f756967f9e9ca394464a");
});

test("ci-fail-fast.yml runs one watcher for pull request and merge group CI runs, with the least it needs, and nothing else cancels or writes to Actions", () => {
  assert.match(watcher, /^on:\n {2}workflow_run:\n {4}workflows: \[CI\]\n {4}types: \[requested\]\n {2}workflow_dispatch:\n/m);
  assert.match(watcher, /^ {4}if: \$\{\{ github\.event_name == 'workflow_dispatch' \|\| github\.event\.workflow_run\.event == 'pull_request' \|\| github\.event\.workflow_run\.event == 'merge_group' \}\}$/m, "for pull requests and merge groups, never for main pushes or dispatched runs");
  // The group is the job's, so a skipped job holds no place in it; a waiting watcher is replaced, never a running one.
  assert.match(watcher, /^ {4}concurrency:\n {6}group: ci-fail-fast\n {6}cancel-in-progress: false$/m);
  assert.doesNotMatch(watcher.split("\njobs:\n")[0], /concurrency:/, "not the workflow's");
  assert.match(watcher, /\n {4}permissions:\n {6}actions: write\n {6}checks: read\n {6}contents: read\n {4}steps:/, "actions: write to read the runs and cancel, and checks: read for their check runs; nothing more");
  assert.match(watcher, /^permissions:\n {2}contents: read\n/m, "the workflow's default stays read-only");
  assert.match(watcher, /- run: node scripts\/ci-fail-fast\.mjs\n {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}$/m);
  assert.match(watcher, /sparse-checkout: \|\n\s+scripts\/ci-fail-fast\.mjs\n\s+sparse-checkout-cone-mode: false\n/);
  // Read scopes only: contents, and packages for the Playwright image's ghcr.io mirror (#3923).
  assert.match(yml, /^permissions:\n {2}contents: read\n {2}packages: read # [^\n]+\n#/m, "ci.yml's default stays read-only");
  assert.ok(!Object.keys(jobs).includes("fail-fast"), "ci.yml holds no watcher job of its own");
  for (const id of Object.keys(jobs)) {
    assert.doesNotMatch(jobs[id], /actions: write/, `${id} has no actions: write`);
    // A cancel that reaches a job before it finishes would turn its failure into cancelled.
    assert.doesNotMatch(jobs[id], /gh run cancel|\/cancel\b/, `${id} does not cancel the run`);
  }
});

test("a failed plan is tolerated, no job's own failure is allowed by the run, and every matrix keeps its own fail-fast off", () => {
  // LAST waits on every other job, at any depth, and does not run in a cancelled run.
  const waited = new Set();
  const walk = (id) => {
    for (const need of needsOf(id)) {
      if (waited.has(need)) continue;
      waited.add(need);
      walk(need);
    }
  };
  walk(LAST);
  // But tree-proof, which runs beside it on what it waits on, and only echoes the tree a full run passed.
  assert.deepEqual([...waited].sort(), Object.keys(jobs).filter((id) => id !== LAST && id !== "tree-proof").sort());
  assert.doesNotMatch(jobs["tree-proof"], /^ {6}- (?:uses|name):/m);
  assert.match(jobs[LAST], /^ {4}if: \$\{\{ !cancelled\(\) && /m);
  // A job whose own failure the run allows (continue-on-error on the job) would be a false cancel.
  assert.deepEqual(Object.keys(jobs).filter((id) => /^ {4}continue-on-error:/m.test(jobs[id])), []);
  // Each matrix keeps fail-fast off, so a cancelled shard means the run was cancelled or it timed out.
  for (const [id, block] of Object.entries(jobs)) if (/^ {4}strategy:/m.test(block)) assert.match(block, /^ {6}fail-fast: false$/m, id);
  // A failed plan is tolerated: no rule requires it, and every job that waits on it runs whatever happened to it.
  const required = JSON.parse(readFileSync(join(root, ".github/required-checks.json"), "utf8"));
  for (const id of TOLERATED) {
    assert.ok(!required.includes(id), id);
    for (const [other, block] of Object.entries(jobs)) if (needsOf(other).includes(id)) assert.match(block, /^ {4}if: \$\{\{ !cancelled\(\)/m, `${other} runs after a failed ${id}`);
  }
});
