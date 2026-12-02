import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JOBS_PER_PAGE, jobsPage, listJobs, listJobsAsync } from "./run-jobs.mjs";

const reply = (all) => (url) => {
  const page = Number(url.match(/&page=(\d+)/)[1]);
  return { total_count: all.length, jobs: all.slice((page - 1) * JOBS_PER_PAGE, page * JOBS_PER_PAGE) };
};

test("a run's jobs come in pages of 30, with the page and any extra query in the URL", () => {
  assert.equal(JOBS_PER_PAGE, 30);
  assert.equal(jobsPage("repos/o/r/actions/runs/7", 2), "repos/o/r/actions/runs/7/jobs?per_page=30&page=2");
  assert.equal(jobsPage("repos/o/r/actions/runs/7", 1, "filter=latest&"), "repos/o/r/actions/runs/7/jobs?filter=latest&per_page=30&page=1");
});

test("listJobs follows the pages until it has every job, and stops on an empty page", async () => {
  const all = Array.from({ length: 151 }, (_, id) => ({ id }));
  assert.equal(listJobs(reply(all), "r").length, 151);
  assert.equal((await listJobsAsync(async (url) => reply(all)(url), "r")).length, 151);
  assert.deepEqual(listJobs(() => ({ total_count: 5, jobs: [] }), "r"), []);
});

test("a page GitHub will not answer is read in smaller slices, and the jobs still come back whole and in order", async () => {
  const all = Array.from({ length: 151 }, (_, id) => ({ id }));
  const slice = (url) => {
    const perPage = Number(url.match(/per_page=(\d+)/)[1]);
    const page = Number(url.match(/&page=(\d+)/)[1]);
    return { total_count: all.length, jobs: all.slice((page - 1) * perPage, page * perPage) };
  };
  const asked = [];
  const get = async (url) => {
    asked.push(url);
    if (/per_page=30&page=5$/.test(url) || /per_page=10&page=14$/.test(url) || /per_page=5&page=28$/.test(url)) throw new Error("502");
    return slice(url);
  };
  const jobs = await listJobsAsync(get, "r");
  assert.deepEqual(jobs.map((job) => job.id), all.map((job) => job.id));
  assert.ok(asked.some((url) => /per_page=10&page=13$/.test(url)), "the failing page was asked again in slices of 10");
});

test("a single job that GitHub will not answer for still throws", async () => {
  const get = async (url) => {
    if (/per_page=(1|5|10|30)&/.test(url)) throw new Error("502");
    return { total_count: 3, jobs: [] };
  };
  await assert.rejects(listJobsAsync(get, "r"), /502/);
});

test("no script or workflow reads a run's jobs in a page other than 30, or without the shared reader", () => {
  const files = execFileSync("git", ["ls-files", "scripts", ".github/workflows"], { encoding: "utf8" })
    .split("\n")
    .filter((file) => /\.(mjs|mts|sh|yml)$/.test(file) && !/\.test\.mjs$/.test(file) && file !== "scripts/run-jobs.mjs");
  const problems = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const [url] of text.matchAll(/\/jobs\?[^\s"'`)]*/g)) {
      const size = url.match(/per_page=([^&\s]*)/)?.[1];
      if (size !== "30" && size !== "${JOBS_PER_PAGE}" && size !== "${jobsPerPage}") problems.push(`${file}: ${url} reads a page of ${size ?? "the default size"}; list a run's jobs through scripts/run-jobs.mjs`);
    }
    if (/\.mjs$/.test(file) && /actions\/runs\/[^\s`"']*\/jobs\?/.test(text) && !/\b(listJobs|listJobsAsync|jobsPage)\(/.test(text) && !/JOBS_PER_PAGE/.test(text)) problems.push(`${file}: reads a run's jobs without importing scripts/run-jobs.mjs`);
  }
  assert.deepEqual(problems, []);
});

test("a sparse checkout that lists a script reading a run's jobs lists the shared reader too", () => {
  const readers = execFileSync("git", ["ls-files", "scripts"], { encoding: "utf8" })
    .split("\n")
    .filter((file) => /^scripts\/(?:.*\/)?[^/]+\.mjs$/.test(file) && !/\.test\.mjs$/.test(file) && file !== "scripts/run-jobs.mjs")
    .filter((file) => /from "\.{1,2}\/(?:\.\.\/)?run-jobs\.mjs"|from "\.\/run-jobs\.mjs"/.test(readFileSync(file, "utf8")));
  const workflows = execFileSync("git", ["ls-files", ".github/workflows"], { encoding: "utf8" }).split("\n").filter((file) => file.endsWith(".yml"));
  const problems = [];
  for (const workflow of workflows) {
    const lines = readFileSync(workflow, "utf8").split("\n");
    lines.forEach((line, index) => {
      if (!/^\s*sparse-checkout: /.test(line)) return;
      const block = [line];
      for (const next of lines.slice(index + 1)) {
        if (!/^\s{10,}\S/.test(next) || /sparse-checkout-cone-mode/.test(next)) break;
        block.push(next);
      }
      const text = block.join("\n");
      const hit = readers.filter((reader) => text.includes(reader));
      if (hit.length > 0 && !text.includes("scripts/run-jobs.mjs")) problems.push(`${workflow}:${index + 1} lists ${hit.join(", ")} without scripts/run-jobs.mjs`);
    });
  }
  assert.deepEqual(problems, []);
});
