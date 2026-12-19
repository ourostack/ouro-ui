#!/usr/bin/env node
// Whether main's tip, a docs pin with a change no release has, carries the release a newer main superseded (#6855).
// release-auto.yml asks this only for such a tip. A docs pin starts nothing by itself; but when a Release run stopped
// because main moved past its commit (its handoff job, release.yml), the change it was releasing waited behind that
// run, and its own CI's end, if it had a push run at all (a merge queue emits one only for a batch's tip), already
// came and went. Then the tip carries it, checked as any other commit.
//
// The run that carries it is the newest Release run, and nothing newer: on the dispatch its handoff made (AFTER), that
// run itself, with its handoff job running or done; on a later push's CI end, that run completed with its handoff job
// passed. Its title names the version and commit it released, that version is not published, and the tip is strictly
// ahead of that commit on main.
//
//   node scripts/release-handoff.mjs <tip>     prints the run id and exits 0 when the tip carries it; prints why not
//                                              and exits 1; exits 2 when GitHub cannot be read
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { listJobs } from "./run-jobs.mjs";

const TITLE = /^Release v(\d+\.\d+\.\d+) \(([0-9a-f]{40})\)$/;

/**
 * The superseded run the tip carries, or why not. `runs` are release.yml's runs, newest first, as the API lists them;
 * `after` the dispatching run's id, if any; `jobs(id)` that run's jobs; `published(tag)` whether a release has the tag;
 * `compare(base, head)` GitHub's compare status ("ahead" when head is strictly after base).
 */
export function carried({ runs, after, jobs, published, compare, tip }) {
  const run = runs[0];
  if (!run) return { why: "no Release run exists" };
  if (after ? String(run.id) !== String(after) : run.status !== "completed") {
    return { why: after ? `Release run ${run.id} is newer than run ${after}, which started this` : `the newest Release run, ${run.id}, has not finished` };
  }
  const title = TITLE.exec(run.display_title ?? "");
  if (!title) return { why: `Release run ${run.id}'s title, ${JSON.stringify(run.display_title)}, names no version and commit` };
  const [, version, sha] = title;
  const handoff = jobs(run.id).filter((job) => job.name === "handoff");
  const handed = handoff.length === 1 && (handoff[0].conclusion === "success" || (after && handoff[0].status === "in_progress"));
  if (!handed) return { why: `Release run ${run.id} handed nothing off: main did not move past ${sha} during it` };
  if (published(`v${version}`)) return { why: `v${version}, which Release run ${run.id} was releasing, is published` };
  const status = compare(sha, tip);
  if (status !== "ahead") return { why: `${tip} is ${status} of ${sha}, not after it on main` };
  return { run: run.id, version, sha };
}

class Unreadable extends Error {}

function main([tip]) {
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
  const result = carried({
    runs: read(`repos/${repo}/actions/workflows/release.yml/runs?per_page=5`).workflow_runs ?? [],
    after: process.env.AFTER || undefined,
    jobs: (id) => listJobs(read, `repos/${repo}/actions/runs/${id}`),
    published: (tag) => api(`repos/${repo}/releases/tags/${tag}`) !== null,
    compare: (base, head) => read(`repos/${repo}/compare/${base}...${head}`).status,
    tip,
  });
  if (result.run === undefined) {
    process.stdout.write(`${result.why}\n`);
    return 1;
  }
  process.stdout.write(`${result.run}\n`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stdout.write(`${error.message}\n`);
    process.exitCode = 2;
  }
}
