// Yield to the merge queue (.github/workflows/ci.yml, the plan job's "Yield to the merge queue"
// step, on a pull request only). The organisation's GitHub-hosted Linux and Windows runners are one
// pool of about 500 jobs at once (467 concurrent ci.yml non-macOS jobs measured at 2026-12-16T18:39Z
// across 40 runs, p90 460 active during >=60 s waits while non-CI workflows take the rest). GitHub
// also hands out each label's machines separately (#7468), so the plan's own wait stands for the
// run's other jobs only while they name the plan's label, ubuntu-latest. A run's jobs take runners
// in the order they were queued. Before a pull request's run queues its
// jobs, this script waits while a merge group's CI run of this repository has a job waiting for a
// Linux or Windows runner, so the queue's jobs go first.
//
// It holds the plan's runner while it waits, so it waits only when that can help. A plan that itself
// waited SATURATED_MS (2 minutes) or more for a runner says the pool is already full and every job
// is served in the order it queued (across 71 PR plans on 2026-12-16, the old 5-minute bar fired on
// 1 run while 12/12 plans that waited 2–4.8 minutes sat idle another 3–10 minutes, 7 hitting the
// deadline), so the run starts at once.
//
// It fails open: it starts the run once nothing waits, after DEADLINE_MS (5 minutes — 100% of 1,765
// merge-group jobs in peak hour 2026-12-16T17:58Z..18:57Z started within 291 s, p90 184 s, p95
// 210 s; waiting longer only watches newer merge groups arrive), when the API rate limits this
// repository's token or says fewer than RESERVE requests are left, and after ERRORS failed reads in
// a row. It never fails the step. macOS jobs draw on another pool, so they do not count, nor does a
// job queued for less than GRACE_MS, which is a runner being found, not a full pool.
//
// Its request budget: one read of ci.yml's merge-group runs (skipping non-CI workflows that would
// otherwise fill per_page=30 with only 3 merge groups) and jobs pages only until a waiting job past
// GRACE_MS is found, every POLL_MS, from a token that shares 1,000 requests an hour with every other
// run of the repository. It calls gh with fixed arguments, never through a shell.
//
//   node scripts/ci-yield.mjs   in GitHub Actions: GITHUB_REPOSITORY, and GH_TOKEN with actions: read
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { rateLimited, requestsLeft, shownLeft } from "./ci-fail-fast.mjs";
import { JOBS_PER_PAGE } from "./run-jobs.mjs";

export { JOBS_PER_PAGE };
/** The workflow whose merge-group jobs queue on the shared Linux/Windows runner pool. */
export const workflow = "ci.yml";
/** How often it reads the queue: once a minute. */
export const POLL_MS = 60_000;
/** The longest it holds a pull request's run back; then the run starts anyway. */
export const DEADLINE_MS = 5 * 60_000;
/** A plan that waited this long for its own runner finds the pool full, and does not yield. */
export const SATURATED_MS = 2 * 60_000;
/** A job queued for less than this is being given a runner, not waiting for one. */
export const GRACE_MS = 20_000;
/** It starts the run when the API says fewer requests than this are left this hour, for the required checks. */
export const RESERVE = 300;
/** It starts the run after this many failed reads in a row. */
export const ERRORS = 3;
/** Run and job statuses that mean waiting for a runner. */
export const WAITING = ["queued", "waiting", "pending", "requested"];

/** Whether a job runs on macOS, whose runners are a pool of their own. */
const onMac = (job) => (job.labels ?? []).some((label) => /^macos/i.test(label));

/**
 * What waits for a runner in the merge queue's open runs (`{ run, jobs }` each, from the runs and
 * jobs APIs): the jobs past GRACE_MS that wait for a Linux or Windows runner, and a run that has
 * waited past it with no job listed yet. Returns their count and the runs they belong to.
 */
export function waiting(open, now) {
  const runs = [];
  let count = 0;
  for (const { run, jobs } of open) {
    const old = (at) => now - Date.parse(at) >= GRACE_MS;
    const queued = jobs.filter((job) => WAITING.includes(job.status) && !onMac(job) && old(job.created_at)).length;
    const pending = jobs.length === 0 && WAITING.includes(run.status) && old(run.created_at) ? 1 : 0;
    if (queued + pending > 0) runs.push(run.id);
    count += queued + pending;
  }
  return { count, runs };
}

export class RateLimit extends Error {}

/** One page through `gh api --include`: its body, after checking the requests left. */
export function read(gh, url) {
  const output = gh(["api", "--include", url]);
  const at = output.search(/\r?\n\r?\n/);
  const left = requestsLeft(output.slice(0, at));
  if (left !== null && left < RESERVE) throw new RateLimit(`${left} requests are left this hour`);
  return JSON.parse(output.slice(at).trim());
}

/** The merge queue's open CI runs of this repository, each with its latest attempt's jobs. */
export function openRuns(gh, repo) {
  const { workflow_runs: runs } = read(gh, `repos/${repo}/actions/workflows/${workflow}/runs?event=merge_group&per_page=30`);
  return runs
    .filter((run) => run.status !== "completed")
    .map((run) => {
      const jobs = [];
      for (let page = 1; ; page += 1) {
        const body = read(gh, `repos/${repo}/actions/runs/${run.id}/jobs?per_page=${JOBS_PER_PAGE}&page=${page}`);
        jobs.push(...body.jobs);
        if (jobs.length >= body.total_count || body.jobs.length === 0) return { run, jobs };
      }
    });
}

/**
 * Checks the merge queue's open CI runs page by page, stopping as soon as it finds a Linux or Windows
 * job (or an unlisted queued run) waiting past GRACE_MS so a busy poll makes two API calls instead of
 * reading every open run's pages. `more` is true when unread pages or open runs remain.
 */
export function findWaiting(gh, repo, now) {
  const { workflow_runs: runs } = read(gh, `repos/${repo}/actions/workflows/${workflow}/runs?event=merge_group&per_page=30`);
  const open = runs.filter((run) => run.status !== "completed");
  const old = (at) => now - Date.parse(at) >= GRACE_MS;
  for (let index = 0; index < open.length; index += 1) {
    const run = open[index];
    let seen = 0;
    for (let page = 1; ; page += 1) {
      const body = read(gh, `repos/${repo}/actions/runs/${run.id}/jobs?per_page=${JOBS_PER_PAGE}&page=${page}`);
      const jobs = body.jobs ?? [];
      seen += jobs.length;
      const morePages = seen < body.total_count && jobs.length > 0;
      const more = morePages || index + 1 < open.length;
      if (page === 1 && jobs.length === 0) {
        if (WAITING.includes(run.status) && old(run.created_at)) return { count: 1, runs: [run.id], more: index + 1 < open.length };
        break;
      }
      const queued = jobs.filter((job) => WAITING.includes(job.status) && !onMac(job) && old(job.created_at)).length;
      if (queued > 0) return { count: queued, runs: [run.id], more };
      if (!morePages) break;
    }
  }
  return { count: 0, runs: [], more: false };
}

/**
 * How long this job waited for its runner, from the run's jobs (the one the runner `runner` took),
 * or null when it cannot be told.
 */
export function ownQueueWait(gh, repo, runId, runner) {
  if (!runId || !runner) return null;
  for (let page = 1; ; page += 1) {
    const { jobs, total_count: total } = read(gh, `repos/${repo}/actions/runs/${runId}/jobs?per_page=${JOBS_PER_PAGE}&page=${page}`);
    const own = jobs.find((job) => job.runner_name === runner && job.status === "in_progress");
    if (own) {
      if (!own.created_at || !own.started_at) return null;
      const wait = Date.parse(own.started_at) - Date.parse(own.created_at);
      return wait >= 0 ? wait : null;
    }
    if (page * JOBS_PER_PAGE >= total || jobs.length === 0) return null;
  }
}

/** The first line of an error's message, for a warning. */
const firstLine = (error) => String(error?.message ?? error).split("\n")[0];

/** Everything a failed gh call said, as ci-fail-fast.mjs reads it. */
const said = (error) => [error?.stdout, error?.stderr, error?.message].filter(Boolean).join("\n");

/**
 * Waits while the merge queue has a job waiting for a runner, reading every POLL_MS, and returns
 * why it let the run start: "saturated" (`queuedMs`, how long this plan waited for its runner, is
 * SATURATED_MS or more), "clear", "deadline", "rate-limited" or "errors". Never throws. `gh` runs
 * the GitHub CLI with an argument list and returns its output, or throws an error carrying it.
 */
export async function yieldToQueue({ gh, repo, queuedMs = null, wait = sleep, now = Date.now, log = console.log }) {
  if (queuedMs !== null && queuedMs >= SATURATED_MS) {
    log(`The plan waited ${Math.round(queuedMs / 60_000)} minutes for its own runner, so the pool is full and its jobs are served in the order they queue: this run starts without yielding.`);
    return "saturated";
  }
  const start = now();
  let failures = 0;
  for (;;) {
    let found = null;
    try {
      const left = shownLeft(gh);
      if (left !== null && left < RESERVE) throw new RateLimit(`${left} requests are left this hour`);
      found = findWaiting(gh, repo, now());
      failures = 0;
    } catch (error) {
      if (error instanceof RateLimit || rateLimited(said(error))) {
        log(`::warning::Not yielding to the merge queue: the API is rate limiting this repository's runs (${firstLine(error)}), and the required checks need what is left.`);
        return "rate-limited";
      }
      failures += 1;
      if (failures >= ERRORS) {
        log(`::warning::Not yielding to the merge queue: ${ERRORS} reads of its runs failed in a row (${firstLine(error)}).`);
        return "errors";
      }
      log(`::warning::Could not read the merge queue's runs (${firstLine(error)}); trying again.`);
    }
    const minutes = Math.round((now() - start) / 60_000);
    if (found && found.count === 0) {
      log(minutes > 0 ? `The merge queue's jobs have runners, so this run starts after ${minutes} minutes.` : "No merge-queue job is waiting for a runner, so this run starts.");
      return "clear";
    }
    if (now() - start + POLL_MS > DEADLINE_MS) {
      log(`::notice::The merge queue still had jobs waiting for a runner after ${DEADLINE_MS / 60_000} minutes, so this run starts anyway.`);
      return "deadline";
    }
    if (found) log(`${found.more ? "At least " : ""}${found.count} merge-queue job(s) are waiting for a runner (runs ${found.runs.join(", ")}), so this pull request's run waits for them; reading again in a minute.`);
    await wait(POLL_MS);
  }
}

async function main() {
  const { GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: runId, RUNNER_NAME: runner } = process.env;
  if (!repo) {
    console.error("Run in GitHub Actions: GITHUB_REPOSITORY is missing.");
    return 0;
  }
  const gh = (args) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  let queuedMs = null;
  try {
    queuedMs = ownQueueWait(gh, repo, runId, runner);
  } catch (error) {
    console.log(`::warning::Could not tell how long this plan waited for its runner (${firstLine(error)}); yielding as usual.`);
  }
  await yieldToQueue({ gh, repo, queuedMs });
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main();
