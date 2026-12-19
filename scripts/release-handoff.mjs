#!/usr/bin/env node
// Whether main's tip, a docs pin with a change no release has, carries the release a newer main superseded (#6855).
// release-auto.yml asks this only for such a tip. A docs pin starts nothing by itself; but when a Release run stopped
// because main moved past its commit (its handoff job, release.yml), the change it was releasing waited behind that
// run, and its own CI's end, if it had a push run at all (a merge queue emits one only for a batch's tip), already
// came and went. Then the tip carries it, checked as any other commit.
//
// The run that carries it is the newest Release run, and nothing newer: on the dispatch its handoff made (AFTER), that
// run itself, with its handoff job running or done; on a later push's CI end, that run with its handoff job passed,
// though the run itself may still be finishing its other jobs. A handoff job still running there is read again, a set
// number of times (HANDOFF_POLLS, every HANDOFF_INTERVAL seconds), until it ends; one that never ends is no verdict. The
// run's title names the version and commit it released, that version is not published, and the tip is strictly ahead
// of that commit on main. Release auto then counts that run, and only it, as no release in progress.
//
//   node scripts/release-handoff.mjs <tip>     prints the run id and exits 0 when the tip carries it; prints why not
//                                              and exits 1; exits 2 when GitHub cannot be read or the handoff never ends
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { listJobs } from "./run-jobs.mjs";

const TITLE = /^Release v(\d+\.\d+\.\d+) \(([0-9a-f]{40})\)$/;

/**
 * The superseded run the tip carries, or why not, or `pending` while its handoff job is still running on a push's CI
 * end. `runs` are release.yml's runs, newest first, as the API lists them; `after` the dispatching run's id, if any;
 * `jobs(id)` that run's jobs; `published(tag)` whether a release has the tag; `compare(base, head)` GitHub's compare
 * status ("ahead" when head is strictly after base).
 */
export function carried({ runs, after, jobs, published, compare, tip }) {
  const run = runs[0];
  if (!run) return { why: "no Release run exists" };
  if (after && String(run.id) !== String(after)) return { why: `Release run ${run.id} is newer than run ${after}, which started this` };
  const title = TITLE.exec(run.display_title ?? "");
  if (!title) return { why: `Release run ${run.id}'s title, ${JSON.stringify(run.display_title)}, names no version and commit` };
  const [, version, sha] = title;
  const handoff = jobs(run.id).filter((job) => job.name === "handoff");
  if (handoff.length !== 1) return { why: `Release run ${run.id} has no handoff job` };
  const [job] = handoff;
  if (job.status === "completed") {
    if (job.conclusion !== "success") return { why: `Release run ${run.id} handed nothing off: main did not move past ${sha} during it` };
  } else if (job.status === "in_progress") {
    // On its own dispatch the handoff is running: it is the one starting this. Read on a push's CI end, it has not
    // passed yet, and may already have dispatched, so it is read again until it ends.
    if (!after) return { pending: true, why: `Release run ${run.id}'s handoff job has not ended` };
  } else {
    return { why: `Release run ${run.id}'s handoff job has not started (${job.status}); if it hands off, its own dispatch starts this again` };
  }
  if (published(`v${version}`)) return { why: `v${version}, which Release run ${run.id} was releasing, is published` };
  const status = compare(sha, tip);
  if (status !== "ahead") return { why: `${tip} is ${status} of ${sha}, not after it on main` };
  return { run: run.id, version, sha };
}

class Unreadable extends Error {}

async function main([tip]) {
  if (!/^[0-9a-f]{40}$/.test(tip ?? "")) throw new Unreadable("usage: release-handoff.mjs <tip sha>");
  const repo = process.env.GITHUB_REPOSITORY;
  const api = (path) => {
    try {
      return JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 16 << 20 }));
    } catch (error) {
      if (/HTTP 404/.test(String(error.stderr ?? ""))) return null;
      throw new Unreadable(`could not read ${path}: ${String(error.stderr ?? error.message).trim()}`);
    }
  };
  const read = (path) => api(path) ?? (() => { throw new Unreadable(`${path} was not found`); })();
  const polls = Number(process.env.HANDOFF_POLLS ?? 24);
  const interval = Number(process.env.HANDOFF_INTERVAL ?? 15);
  let result;
  for (let poll = 0; ; poll += 1) {
    result = carried({
      runs: read(`repos/${repo}/actions/workflows/release.yml/runs?per_page=5`).workflow_runs ?? [],
      after: process.env.AFTER || undefined,
      jobs: (id) => listJobs(read, `repos/${repo}/actions/runs/${id}`),
      published: (tag) => api(`repos/${repo}/releases/tags/${tag}`) !== null,
      compare: (base, head) => read(`repos/${repo}/compare/${base}...${head}`).status,
      tip,
    });
    if (!result.pending) break;
    if (poll + 1 >= polls) throw new Unreadable(`${result.why} after ${polls} reads ${interval}s apart, so it cannot be told whether it handed off`);
    await sleep(interval * 1000);
  }
  if (result.run === undefined) {
    process.stdout.write(`${result.why}\n`);
    return 1;
  }
  process.stdout.write(`${result.run}\n`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      process.stdout.write(`${error.message}\n`);
      process.exitCode = 2;
    },
  );
}
