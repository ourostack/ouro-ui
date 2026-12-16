#!/usr/bin/env node
// How long the oldest pending change has waited (release-auto.yml, on each wait). A change is pending from the first
// first-parent commit of main after the newest release's tag (and after any commit an in-progress Release run is
// already releasing) that brings a change line not yet covered: a pin-only or CI-only commit holds none, so it does
// not start the clock. The clock runs from when that commit landed on main: its own push run's creation time, else its
// merged pull request's merged_at, else the earliest descendant push run in the batch that landed it, else its
// committer time (a merge queue builds commits before landing and only emits a push event for a batch's tip).
// Prints "<sha> <minutes> over|under" for it, or nothing when no commit brings a pending change.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { releasedAt } from "./changes.mjs";

/** A wait over this many minutes opens or comments on "Release waiting" and fails Release auto. */
export const LIMIT_MINUTES = 60;

/**
 * The first of `commits` (first-parent commits after the tag, oldest first, each `{ sha, time }` with its committer
 * time in Unix seconds) whose change lines hold one `tagLines` lacks, or null. `linesOf(commit)` gives the change
 * lines that commit's changes/ held, and is only called until a commit is found.
 */
export function pendingCommit(commits, tagLines, linesOf) {
  const released = new Set(tagLines);
  return commits.find((commit) => linesOf(commit).some((line) => !released.has(line))) ?? null;
}

/** How many whole minutes `commit` has waited at `now` (milliseconds), and whether that is over `limit`. */
export function waited(commit, now, limit = LIMIT_MINUTES) {
  const minutes = Math.floor((now / 1000 - commit.time) / 60);
  return { sha: commit.sha, minutes, over: minutes > limit };
}

/**
 * Target SHAs currently being released by in-progress `release.yml` runs (excluding `afterId`, the ending run that
 * dispatched Release auto). Reads the explicit `(sha)` from `run-name` (`Release v1.2.3 (<sha>)`), or falls back to
 * `headSha` for a manual dispatch (`Release v1.2.3`) which releases main's head; unlabelled legacy runs are ignored.
 */
export function inProgressReleaseShas(runs, afterId = 0) {
  const shas = [];
  for (const run of runs ?? []) {
    const id = Number(run.databaseId ?? run.id ?? 0);
    if (afterId && id === afterId) continue;
    const title = run.displayTitle ?? run.display_title ?? "";
    const headSha = run.headSha ?? run.head_sha ?? "";
    const explicit = /\(([0-9a-f]{40})\)/.exec(title);
    if (explicit) shas.push(explicit[1]);
    else if (/^Release v\d+\.\d+\.\d+$/.test(title) && /^[0-9a-f]{40}$/.test(headSha)) shas.push(headSha);
  }
  return shas;
}

/**
 * The earliest `merged_at` timestamp (Unix seconds) among pull requests in `pulls` merged into `main` for `sha`,
 * preferring PRs whose `merge_commit_sha === sha`, or null when none match.
 */
export function pullMergedAt(pulls, sha) {
  const merged = (pulls ?? []).filter(
    (pr) => pr?.merged_at && (!pr.base?.ref || pr.base.ref === "main") && Number.isFinite(Date.parse(pr.merged_at)),
  );
  if (merged.length === 0) return null;
  const exact = merged.filter((pr) => pr.merge_commit_sha === sha);
  const candidates = exact.length > 0 ? exact : merged;
  return Math.min(...candidates.map((pr) => Date.parse(pr.merged_at) / 1000));
}

function earliestRunTime(runs, sha) {
  let best = null;
  for (const run of runs ?? []) {
    if (run.sha !== sha) continue;
    const parsed = Date.parse(run.createdAt);
    if (!Number.isFinite(parsed)) continue;
    const seconds = parsed / 1000;
    if (best === null || seconds < best) best = seconds;
  }
  return best;
}

/**
 * `commit` with its time moved to when it landed on main: its own push run in `runs`, else `mergedAt` (PR `merged_at`
 * as Unix seconds or ISO string), else the earliest descendant push run in `commits` (the batch tip that landed it),
 * else its committer time.
 */
export function landed(commit, runs, commits = [], mergedAt = null) {
  const exact = earliestRunTime(runs, commit.sha);
  if (exact !== null) return { ...commit, time: exact };
  const merged =
    typeof mergedAt === "number" && Number.isFinite(mergedAt)
      ? mergedAt
      : typeof mergedAt === "string" && Number.isFinite(Date.parse(mergedAt))
        ? Date.parse(mergedAt) / 1000
        : null;
  if (merged !== null) return { ...commit, time: merged };
  const index = commits.findIndex((c) => c.sha === commit.sha);
  if (index !== -1) {
    for (let i = index + 1; i < commits.length; i++) {
      const batchTime = earliestRunTime(runs, commits[i].sha);
      if (batchTime !== null) return { ...commit, time: batchTime };
    }
  }
  return commit;
}

/**
 * The wait of the oldest pending change among `commits`, or null when none is pending. Any commit at or before a SHA
 * in `options.releasing` (currently being released by an in-progress `release.yml` run) is already covered.
 */
export function pendingWait(commits, tagLines, linesOf, now, limit = LIMIT_MINUTES, runs = [], options = {}) {
  const releasing = new Set(options.releasing ?? []);
  let start = 0;
  let baseLines = tagLines;
  if (releasing.size > 0) {
    let covered = -1;
    for (let i = commits.length - 1; i >= 0; i--) {
      if (releasing.has(commits[i].sha)) {
        covered = i;
        break;
      }
    }
    if (covered !== -1) {
      baseLines = [...new Set([...tagLines, ...linesOf(commits[covered])])];
      start = covered + 1;
    }
  }
  const remaining = start > 0 ? commits.slice(start) : commits;
  const commit = pendingCommit(remaining, baseLines, linesOf);
  if (!commit) return null;
  const mergedAt = typeof options.mergedAtOf === "function" ? options.mergedAtOf(commit) : (options.mergedAt ?? null);
  return waited(landed(commit, runs, commits, mergedAt), now, limit);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [tag] = process.argv.slice(2);
  if (!tag) {
    console.error("usage: release-wait.mjs <newest release tag>");
    process.exit(2);
  }
  const log = execFileSync("git", ["log", "--first-parent", "--reverse", "--format=%H %ct", `${tag}..origin/main`], { encoding: "utf8" });
  const commits = log.split("\n").filter(Boolean).map((line) => {
    const [sha, time] = line.split(" ");
    return { sha, time: Number(time) };
  });
  const tagLines = releasedAt(tag);
  const linesOf = (commit) => releasedAt(commit.sha);
  let found = pendingWait(commits, tagLines, linesOf, Date.now());
  let releasing = [];
  // Only a wait that already looks over asks GitHub whether an in-progress Release covers it or when it landed on main.
  if (found?.over) try {
    const out = execFileSync("gh", ["run", "list", "--workflow", "release.yml", "--status", "in_progress", "--json", "databaseId,displayTitle,headSha"], { encoding: "utf8" });
    if (out.trim()) releasing = inProgressReleaseShas(JSON.parse(out), Number(process.env.AFTER || 0));
  } catch {
    // Without the release runs we judge every commit since the last tag.
  }
  if (found?.over && releasing.length > 0) {
    found = pendingWait(commits, tagLines, linesOf, Date.now(), LIMIT_MINUTES, [], { releasing });
  }
  let mergedAt = null;
  if (found?.over) try {
    const out = execFileSync("gh", ["api", `repos/${process.env.GITHUB_REPOSITORY}/commits/${found.sha}/pulls`], { encoding: "utf8" });
    if (out.trim()) mergedAt = pullMergedAt(JSON.parse(out), found.sha);
  } catch {
    // Without the PR record we fall back to push runs and then committer time.
  }
  if (found?.over && mergedAt !== null) {
    found = pendingWait(commits, tagLines, linesOf, Date.now(), LIMIT_MINUTES, [], { releasing, mergedAt });
  }
  let runs = [];
  if (found?.over && mergedAt === null) try {
    const out = execFileSync("gh", ["api", `repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs?event=push&branch=main&per_page=100`, "--jq", ".workflow_runs[] | [.head_sha, .created_at] | @tsv"], { encoding: "utf8" });
    runs = out.split("\n").filter(Boolean).map((line) => {
      const [sha, createdAt] = line.split("\t");
      return { sha, createdAt };
    });
  } catch {
    // Without the runs the clock falls back to the committer time.
  }
  if (found?.over && runs.length > 0) {
    found = pendingWait(commits, tagLines, linesOf, Date.now(), LIMIT_MINUTES, runs, { releasing, mergedAt });
  }
  if (found) console.log(`${found.sha} ${found.minutes} ${found.over ? "over" : "under"}`);
}
