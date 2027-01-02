// Fail fast for pull request and merge group CI runs (.github/workflows/ci-fail-fast.yml). GitHub has
// no switch that stops a run's other jobs when one fails, and each matrix keeps its own off so every
// shard reports, so one watcher job reads every open pull_request and merge_group CI run every
// SWEEP_MS and, once a run has a job that failed and finished, cancels that run, so a red job frees
// the runners of the rest rather than when the slowest of them ends. For a merge_group run, it first
// checks main's .github/quarantine.json and cancels only when no live unexpired entry is active, so
// ci's own quarantine judge still runs whenever a quarantine entry could forgive the failure. One
// watcher serves every run: a watcher job per run held a runner for as long as that run lasted,
// queueing included.
//
// It waits for the failed job to finish, so that job keeps its failure conclusion, its log and its
// artifacts: a cancel that reaches a job before its last step ends marks it cancelled (the runner's
// StepsRunner), which is also why no job cancels its own run. The jobs the run had not finished
// report cancelled, and ci-budget, a required check, does not run in a cancelled run, so the pull
// request or merge group stays blocked until a push, re-run or eviction clears it.
//
// Only a run's latest attempt's jobs count (a check run that finished after the attempt started),
// so a re-run is not cancelled by the jobs its earlier attempt failed or had cancelled. Nor do the
// jobs whose failure the run tolerates (TOLERATED), or on pull requests latency's (RERUN_ALONE):
// its gate reads runner speed, so a slow runner can fail it with the change sound, and a re-run of
// it alone is cheaper than a pull request run cancelled for it. Nor, on pull requests, does a job
// whose runner was too slow for Ouro check to judge its pages (isUnjudged), or whose runner GitHub lost
// (isRunnerLost). A failed mutation shard on a pull request counts only once the MUTATION job has
// finished too: each shard names other mutants no test fails on, and that job keeps what every shard
// found for the next push, so a run cancelled at the first one showed one shard's gaps, kept nothing
// and took another run for the next shard's. A run whose LAST job has finished
// is left alone: nothing is left to free. It never fails: a failed call is a warning and the next
// read tries again, and it gives up at SWEEP_DEADLINE_MS, under its job's time limit. It calls gh
// with fixed arguments, never through a shell.
//
// Its request budget: the repository's GITHUB_TOKEN requests share 1,000 an hour (the Team plan)
// with every other run, ci-budget's required check among them. Each sweep is one REST request for
// the open runs and one GraphQL request (1 point of its own 1,000 an hour, however many runs are
// open) for every open run's failed, finished check runs, plus a cancel (and one contents read of
// .github/quarantine.json only when a merge_group run has a failing job). Reading each run's jobs
// a page of 30 at a time took over 100 requests a sweep, one after another, so a sweep took
// minutes and a cancel came minutes after the failure (ourostack/ouro-ui#4646). When the API
// answers 403 or 429, or says fewer than RESERVE requests or points are left, it stops watching.
// Every SELF_EVERY_MS it also reads main's copy of this file (one more request): once main's differs,
// it dispatches a fresh watcher from main and stops, and that one takes its place in the
// concurrency group. A watcher runs for hours while CI runs keep coming, and each
// watcher waiting behind it is replaced by the next, so without this a fix to the watcher waited
// hours to run: #4646's fix merged at 22:24 and the watcher started at 20:48 swept the old way until
// it was cancelled at 23:14 (ourostack/ouro-ui#4668).
//
//   node scripts/ci-fail-fast.mjs   in GitHub Actions: GITHUB_REPOSITORY, and GH_TOKEN with
//                                   actions: write; watches every open pull request and merge group CI run
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

/** The CI trigger events fail-fast watches; pushes to main and dispatched runs always finish whole. */
export const WATCHED_EVENTS = ["pull_request", "merge_group"];
/** The quarantine list read on main before cancelling a merge_group run. */
export const QUARANTINE = ".github/quarantine.json";
/** The job that waits on every other job: once it has finished, nothing is left to free. */
export const LAST = "ci-budget";
/** Jobs whose failure the run tolerates: when the plan fails, every job that reads it runs everything. */
export const TOLERATED = ["plan", "fresh-main"];
/** Jobs that a slow runner can fail with the change sound on a pull request: their failure is left to a re-run of that job, not a cancelled run. */
export const RERUN_ALONE = ["latency"];
/** The job that runs once every mutation shard has finished, and keeps their results for the pull request's next push. */
export const MUTATION = "mutation";
/** Failure-level annotation messages GitHub emits only when an external runner shutdown or lost connection aborts a job (#6131). */
export const RUNNER_SHUTDOWN = /^(?:The operation was canceled\.|The runner has received a shutdown signal\.|The runner has lost communication with the server\.)/;
/**
 * Whether a failed job's only failure-level annotations are GitHub's runner-shutdown or
 * lost-communication notices (with no test or step failure annotation beside them): the hosted
 * runner was evicted externally (#6131), so fail-fast leaves sibling shards running and lets a
 * single rerun of that shard recover the run instead of aborting the whole matrix.
 */
export function isRunnerShutdown(job) {
  if (job.conclusion !== "failure") return false;
  const failures = (job.annotations ?? []).filter((a) => String(a.annotationLevel ?? a.annotation_level ?? "").toUpperCase() === "FAILURE");
  return failures.length > 0 && failures.every((a) => RUNNER_SHUTDOWN.test(String(a.message ?? "").trim()));
}
/** What Ouro check's action says of a job whose runner was too slow to judge its pages, with no finding beside it (.github/actions/check/unjudged.mjs). */
export const UNJUDGED = /^Ouro check could not judge every page: /;
/** The line every failed `run:` step adds beside what it said itself. */
const EXIT_LINE = /^Process completed with exit code \d+\.$/;
/** The messages of a job's failure-level annotations. */
const failuresOf = (job) => (job.annotations ?? []).filter((a) => String(a.annotationLevel ?? a.annotation_level ?? "").toUpperCase() === "FAILURE").map((a) => String(a.message ?? "").trim());
/**
 * Whether a job failed only because Ouro check's runner was too slow to judge (#7199). Once the run
 * ends, quarantine-retry.yml runs the job once more, which a run that fail-fast cancelled would never get.
 */
export function isUnjudged(job) {
  return job.conclusion === "failure" && failuresOf(job).some((message) => UNJUDGED.test(message));
}
/** What GitHub says of a job it cancelled at its time limit. */
const TIME_LIMIT = /^The job has exceeded the maximum execution time of /;
/**
 * Whether GitHub lost the job's runner (#4293): it cancelled the job at its time limit with none of
 * its steps reported. A job that only ran too long lists its steps, and one that was replaced or
 * never left the queue says nothing of a time limit. quarantine-retry.yml runs it once more, as above.
 */
export function isRunnerLost(job) {
  const failures = failuresOf(job);
  return job.conclusion === "cancelled" && job.steps === 0 && failures.length > 0 && failures.every((message) => TIME_LIMIT.test(message));
}
/** ci.yml's id for each sharded job that a gate reads, by the name its shards report. The rest report their id. */
const SHARDS = [
  ["design", /^design \(\d+\/\d+\)$/],
  ["feel-gate", /^feel gate \([^()]+\)$/],
  ["browser", /^browser \(\d+\/\d+\)$/],
  ["browser-fallback", /^browser fallback \(\d+\/\d+\)$/],
  ["subsets", /^subsets \(\d+\/\d+\)$/],
  ["scripts", /^scripts \(\d+\/\d+\)$/],
  ["scripts-browser", /^scripts \(browser \d+\/\d+\)$/],
  ["themes-shard", /^themes \(\d+\/\d+\)$/],
  ["conformance-shard", /^conformance \(\d+\/\d+\)$/],
  ["mutation-shard", /^mutation \(\d+\/\d+\)$/],
  ["e2e-shard", /^e2e \(\d+\/\d+\)$/],
  ["sweep-shard", /^sweeps \(\d+\/\d+\)$/],
  ["install-shard", /^install \(\w+, \w+, \d+\/\d+\)$/],
  ["install-checks", /^install checks \(shadcn, nova, \d+\)$/],
  ["install-checks-vega", /^install checks \(shadcn, vega, \d+\)$/],
  ["install-checks-ouro", /^install checks \(ouro, nova, \d+\)$/],
  ["install-gate", /^install \((?:shadcn|ouro), (?:nova|vega)\)$/],
];
/** A job's id in ci.yml, from the name it reports. */
export const idOf = (name) => SHARDS.find(([, pattern]) => pattern.test(name))?.[0] ?? name;
/**
 * The jobs that only report others' results: which they read, and the lines each may fail with when
 * those are what failed. A line that captures a part must name one that is left for a rerun.
 */
export const GATES = {
  ci: { reads: ["checks", "release-rehearsal", "attribution", "design", "feel-gate", "browser", "subsets", "scripts", "scripts-browser", "check-node", "check-node-merge", "coverage", "browser-fallback", "screen-reader"], says: [/^The ([\w-]+) jobs did not pass \((?:failure|cancelled)\): /] },
  coverage: { reads: ["browser"], says: [/^The browser jobs did not pass \((?:failure|cancelled)\): /] },
  themes: { reads: ["themes-shard"], says: [] },
  conformance: { reads: ["conformance-shard"], says: [] },
  mutation: { reads: ["mutation-shard"], says: [] },
  // The comparison is skipped when a sweeps shard did not pass; one that ran and failed is a finding.
  e2e: { reads: ["e2e-shard", "sweep-shard"], says: [/^An e2e shard did not pass \((?:failure|cancelled)\): /, /^A sweeps shard did not pass \((?:failure|cancelled)\): /, /^The sweeps comparison did not pass \(skipped\): /] },
  "install-gate": {
    reads: ["install-shard", "install-checks", "install-checks-vega", "install-checks-ouro"],
    says: [
      /^an install shard of this attempt did not pass \((?:failure|cancelled)\): /,
      /^a retry of only some jobs leaves a cancelled or skipped shard in place: /,
      /^(install \(\w+, \w+, \d+\/\d+\)) did not pass: see that job\.$/,
      /^Prepared app checks did not pass \((?:[\w/]+: (?:success|failure|cancelled)(?:, )?)+\)\. /,
    ],
  },
};
/**
 * Whether a gate failed only on jobs that are left for a rerun: its failure is theirs, said again.
 * `left` holds those jobs' names and ids. Another job that failed beside them cancels the run itself.
 */
function repeatsLeft(job, left) {
  const gate = GATES[idOf(job.name)];
  if (!gate || job.conclusion !== "failure") return false;
  const failures = failuresOf(job);
  const named = failures.filter((message) => !EXIT_LINE.test(message));
  // A gate that says what did not pass must say it: an exit code alone is then a failure of its own.
  if (failures.length === 0 || (gate.says.length > 0 && named.length === 0) || !gate.reads.some((id) => left.has(id))) return false;
  return named.every((message) => {
    const match = gate.says.map((line) => line.exec(message)).find(Boolean);
    return match != null && (match[1] === undefined || left.has(match[1]));
  });
}
/** A finished job with one of these conclusions means the run cannot pass. */
export const FAILED = ["failure", "timed_out", "cancelled"];
/** It stops watching when the API says fewer requests than this are left this hour, for the required checks. */
export const RESERVE = 200;
/**
 * Whether a parsed `.github/quarantine.json` holds any live (unexpired) entry at `nowMs`.
 * Fails safe (true) on non-array input or an unparseable expiry, so a malformed list never
 * causes a premature merge_group cancel.
 */
export function hasLiveQuarantine(entries, nowMs = Date.now()) {
  if (!Array.isArray(entries)) return true;
  return entries.some((entry) => {
    const expiry = Date.parse(entry?.expiry);
    return !Number.isFinite(expiry) || expiry > nowMs;
  });
}
/**
 * What to do about this attempt's jobs as they stand (`{ name, status, conclusion, run_attempt, annotations }`
 * from the jobs API): leave the run ("done", LAST has finished, so a failure would free nothing),
 * cancel the run (a counted job failed and finished), or wait. On `pull_request`, RERUN_ALONE jobs
 * (`latency`) and jobs whose runner was too slow for Ouro check to judge (isUnjudged) or was lost
 * (isRunnerLost), with the gates that repeat them, are left for a rerun, and a mutation shard waits
 * for MUTATION; on `merge_group`, a failed check evicts the queue entry anyway, so they cancel too.
 * @returns {{ kind: "done" } | { kind: "cancel", failed: string[] } | { kind: "wait" }}
 */
export function decide(jobs, attempt, { event = "pull_request" } = {}) {
  const current = jobs.filter((job) => (job.run_attempt === undefined || Number(job.run_attempt) === Number(attempt)));
  if (current.some((job) => job.name === LAST && job.status === "completed")) return { kind: "done" };
  const rerunAlone = event === "pull_request" ? RERUN_ALONE : [];
  const left = event === "pull_request" ? current.filter((job) => isUnjudged(job) || isRunnerLost(job)) : [];
  const names = new Set(left.flatMap((job) => [job.name, idOf(job.name)]));
  // A gate may read another gate (ci reads coverage), so look until no more are found.
  for (let gates = current; gates.length > 0; ) {
    gates = current.filter((job) => !left.includes(job) && repeatsLeft(job, names));
    left.push(...gates);
    for (const gate of gates) names.add(gate.name).add(idOf(gate.name));
  }
  const shardsReport = event === "pull_request" && !current.some((job) => job.name === MUTATION && job.status === "completed");
  const failed = current.filter(
    (job) =>
      !left.includes(job) &&
      !(shardsReport && idOf(job.name) === "mutation-shard") &&
      !TOLERATED.includes(job.name) &&
      !rerunAlone.includes(job.name.replace(/ \(\d+\/\d+\)$/, "")) &&
      !isRunnerShutdown(job) &&
      job.status === "completed" &&
      FAILED.includes(job.conclusion ?? ""),
  );
  if (failed.length > 0) return { kind: "cancel", failed: failed.map((job) => job.name).sort() };
  return { kind: "wait" };
}

/** How often the shared watcher reads the open runs: every 30 seconds. */
export const SWEEP_MS = 30_000;
/** The shared watcher's own limit: it gives up (and the next watched CI run starts another) under its job's time limit. */
export const SWEEP_DEADLINE_MS = 320 * 60_000;

/** This file, as main's copy of it is read. */
export const SELF = "scripts/ci-fail-fast.mjs";
/** How often the watcher reads main's copy of itself: every 5 minutes, 12 requests an hour. */
export const SELF_EVERY_MS = 5 * 60_000;
/** Git's blob ID for a file's text, which the contents API gives as main's copy's `sha`. */
export const blobId = (text) => createHash("sha1").update(`blob ${Buffer.byteLength(text)}\0`).update(text).digest("hex");

/** The notice and step summary line: which job failed, so the cancelled ones read as what followed. */
export const cancelNote = (failed, event = "pull_request") =>
  `${failed.join(", ")} failed, so fail-fast cancelled the rest of ${event === "merge_group" ? "this merge group's run" : "this pull request's run"} to free its runners. The failed job's own log says why.`;

/** The first line of an error's message, for a warning. */
const firstLine = (error) => String(error?.message ?? error).split("\n")[0];

/** Everything a failed gh call said: its output (headers, with --include), its error output and its message. */
const said = (error) => [error?.stdout, error?.stderr, error?.message].filter(Boolean).join("\n");

/** Whether what the API said means this token is rate limited: a 403 or a 429, or a header that says so. */
export const rateLimited = (text) => /\bHTTP (?:403|429)\b|^HTTP\/[\d.]+ (?:403|429)\b|^x-ratelimit-remaining:\s*0\s*$|^retry-after:|"type":\s*"RATE_LIMITED"/im.test(text);

/** The requests left this hour, from `gh api --include` headers, or null. */
export const requestsLeft = (headers) => {
  const match = /^x-ratelimit-remaining:\s*(\d+)/im.exec(headers);
  return match ? Number(match[1]) : null;
};

/** The core requests left that `/rate_limit` shows (a free read), or null. A runs response's headers can carry GitHub's other core count (scripts/api-reserve.mjs), so a watcher minds both. */
export const shownLeft = (gh) => {
  try {
    const left = Number.parseInt(gh(["api", "rate_limit", "--jq", ".resources.core.remaining"]), 10);
    return Number.isNaN(left) ? null : left;
  } catch {
    return null;
  }
};

class RateLimit extends Error {}

/**
 * Every open run's failed, finished check runs and whether LAST has finished, in one GraphQL
 * request: `checkType: LATEST` keeps each job's newest check run, and the filters leave only the
 * finished ones that failed, so a page of 100 holds what a run can be cancelled for.
 */
export const QUERY = `query($ids: [ID!]!) {
  rateLimit { remaining }
  nodes(ids: $ids) {
    ... on WorkflowRun {
      databaseId
      checkSuite {
        failed: checkRuns(first: 100, filterBy: { checkType: LATEST, status: COMPLETED, conclusions: [FAILURE, TIMED_OUT, CANCELLED] }) { nodes { name conclusion completedAt steps(first: 1) { totalCount } annotations(first: 10) { nodes { annotationLevel message } } } }
        last: checkRuns(first: 1, filterBy: { checkType: LATEST, checkName: "${LAST}", status: COMPLETED }) { nodes { name conclusion completedAt } }
      }
    }
  }
}`;

/**
 * A run's jobs as decide() reads them, from its GraphQL node: the failed and finished check runs,
 * and LAST once it has finished, each counted only when it finished after `started`, when the
 * run's latest attempt began, so an earlier attempt's checks never count.
 */
export function checksOf(node, started) {
  const since = Date.parse(started);
  const suite = node?.checkSuite;
  const checks = [...(suite?.failed?.nodes ?? []), ...(suite?.last?.nodes ?? [])];
  return checks
    .filter((check) => check && Date.parse(check.completedAt) >= since)
    .map((check) => ({
      name: check.name,
      status: "completed",
      conclusion: String(check.conclusion).toLowerCase(),
      ...(check.steps ? { steps: check.steps.totalCount } : {}),
      ...(check.annotations?.nodes?.length ? { annotations: check.annotations.nodes } : {}),
    }));
}

/** Every open run's GraphQL node, by run id, in one request. */
function readChecks(gh, runs) {
  const output = gh(["api", "graphql", "-f", `query=${QUERY}`, ...runs.flatMap((run) => ["-f", `ids[]=${run.node}`])]);
  const { data } = JSON.parse(output);
  const left = data?.rateLimit?.remaining;
  if (typeof left === "number" && left < RESERVE) throw new RateLimit(`${left} GraphQL points are left this hour`);
  return new Map((data?.nodes ?? []).filter(Boolean).map((node) => [node.databaseId, node]));
}

/** The open watched CI runs (`pull_request` and `merge_group`), `{ id, attempt, node, started, event }` each, through `gh api --include`. */
function openRuns(gh, repo) {
  const output = gh(["api", "--include", `repos/${repo}/actions/workflows/ci.yml/runs?status=in_progress&per_page=100`]);
  const at = output.search(/\r?\n\r?\n/);
  const left = Math.min(requestsLeft(output.slice(0, at)) ?? Infinity, shownLeft(gh) ?? Infinity);
  if (left < RESERVE) throw new RateLimit(`${left} requests are left this hour`);
  return JSON.parse(output.slice(at).trim())
    .workflow_runs.filter((run) => WATCHED_EVENTS.includes(run.event ?? "pull_request"))
    .map((run) => ({ id: run.id, attempt: run.run_attempt, node: run.node_id, started: run.run_started_at, event: run.event ?? "pull_request" }));
}

/** How many watched CI runs wait for a runner: they have nothing to read yet, but they will. */
function queuedRuns(gh, repo) {
  const output = gh(["api", "--include", `repos/${repo}/actions/workflows/ci.yml/runs?status=queued&per_page=100`]);
  const at = output.search(/\r?\n\r?\n/);
  const body = JSON.parse(output.slice(at).trim());
  if (Array.isArray(body.workflow_runs)) return body.workflow_runs.filter((run) => WATCHED_EVENTS.includes(run.event ?? "pull_request")).length;
  return body.total_count ?? 0;
}

/** Whether main's `.github/quarantine.json` currently has any live unexpired entry (fails safe: true on error). */
function readLiveQuarantine(gh, repo, nowMs, log) {
  try {
    const raw = gh(["api", "-H", "Accept: application/vnd.github.raw", `repos/${repo}/contents/${QUARANTINE}?ref=main`]);
    return hasLiveQuarantine(JSON.parse(raw), nowMs);
  } catch (error) {
    if (error instanceof RateLimit || rateLimited(said(error))) throw error;
    log(`::warning::Could not read ${QUARANTINE} on main (${firstLine(error)}); leaving failed merge_group runs for ci's quarantine judge.`);
    return true;
  }
}

/**
 * Watches every open pull request and merge group CI run until none is in progress or waiting for a runner,
 * the API rate limits it, main carries another copy of this file than `self` (its blob ID; none, never), or
 * the deadline passes: once a run has a counted job that failed and finished, cancels that run (for a
 * merge_group run, only when main's `.github/quarantine.json` has no live unexpired entry). Never throws.
 * @returns {Promise<"idle" | "rate-limited" | "superseded" | "deadline">}
 */
export async function sweep({ gh, repo, self = null, wait = sleep, now = Date.now, log = console.log, summary = () => {} }) {
  const end = now() + SWEEP_DEADLINE_MS;
  let selfAt = now() + SELF_EVERY_MS;
  // Run attempts already cancelled, finished, or left for ci's quarantine judge: until the API stops listing them as in progress, they are not asked for again.
  const settled = new Set();
  while (now() < end) {
    try {
      const runs = openRuns(gh, repo);
      if (runs.length === 0 && queuedRuns(gh, repo) === 0) {
        log("No pull request or merge group CI run is in progress or waiting for a runner, so there is nothing to watch.");
        return "idle";
      }
      const watched = runs.filter((run) => !settled.has(`${run.id}/${run.attempt}`));
      let checks = new Map();
      if (watched.length > 0) {
        try {
          checks = readChecks(gh, watched);
        } catch (error) {
          if (error instanceof RateLimit || rateLimited(said(error))) throw error;
          log(`::warning::Could not read the open runs' checks (${firstLine(error)}); trying again.`);
        }
      }
      let liveQuarantine = null;
      for (const { id, attempt, started, event } of watched) {
        if (!checks.has(id)) continue;
        const verdict = decide(checksOf(checks.get(id), started), attempt, { event });
        if (verdict.kind === "done") settled.add(`${id}/${attempt}`);
        if (verdict.kind !== "cancel") continue;
        if (event === "merge_group") {
          liveQuarantine ??= readLiveQuarantine(gh, repo, now(), log);
          if (liveQuarantine) {
            settled.add(`${id}/${attempt}`);
            log(`::notice::Run ${id}: ${verdict.failed.join(", ")} failed in merge_group, but ${QUARANTINE} has a live entry (or could not be read), so fail-fast leaves it for ci's quarantine judge.`);
            continue;
          }
        }
        const run = `repos/${repo}/actions/runs/${id}`;
        const note = cancelNote(verdict.failed, event);
        try {
          gh(["api", "-X", "POST", `${run}/cancel`]);
          settled.add(`${id}/${attempt}`);
          log(`::notice::Run ${id}: ${note}`);
          summary(`Run ${id}: ${note}\n`);
        } catch (error) {
          log(`::warning::${verdict.failed.join(", ")} failed in run ${id}, but cancelling it did not work (${firstLine(error)}).`);
        }
      }
      if (self && now() >= selfAt) {
        selfAt = now() + SELF_EVERY_MS;
        const main = gh(["api", `repos/${repo}/contents/${SELF}?ref=main`, "--jq", ".sha"]).trim();
        if (main !== self) {
          try {
            gh(["api", "-X", "POST", `repos/${repo}/actions/workflows/ci-fail-fast.yml/dispatches`, "-f", "ref=main"]);
            log(`::notice::Main has another copy of ${SELF}, so this watcher started one from main to take its place, and stopped.`);
            return "superseded";
          } catch (error) {
            if (rateLimited(said(error))) throw error;
            log(`::warning::Main has another copy of ${SELF}, but starting a watcher from main did not work (${firstLine(error)}); this one keeps watching.`);
          }
        }
      }
    } catch (error) {
      if (error instanceof RateLimit || rateLimited(said(error))) {
        log(`::warning::Stopped watching: the API is rate limiting this repository's runs (${firstLine(error)}), and the required checks need what is left.`);
        return "rate-limited";
      }
      log(`::warning::Could not read the open runs (${firstLine(error)}); trying again.`);
    }
    await wait(SWEEP_MS);
  }
  log(`::warning::Stopped watching: watched CI runs are still going after ${SWEEP_DEADLINE_MS / 60_000} minutes.`);
  return "deadline";
}

async function main() {
  const { GITHUB_REPOSITORY: repo, GITHUB_STEP_SUMMARY: out } = process.env;
  if (!repo) {
    console.error("Run in GitHub Actions: GITHUB_REPOSITORY is missing.");
    return 2;
  }
  const gh = (args) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const self = blobId(readFileSync(fileURLToPath(import.meta.url), "utf8"));
  await sweep({ gh, repo, self, summary: (text) => out && appendFileSync(out, text) });
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main();
