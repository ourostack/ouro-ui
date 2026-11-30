import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import { downloadNewest, listArtifacts, newestPerName } from "./download-newest-artifacts.mjs";

// A rerun of a run uploads each shard's artifact again under the same name, so the run lists
// `coverage-browser-14` twice (#3933).

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const yml = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
const artifact = (id, name, created_at, expired = false) => ({ id, name, created_at, expired });
const rerun = [
  artifact(1, "coverage-browser-14", "2026-11-26T10:00:00Z"),
  artifact(2, "coverage-browser-13", "2026-11-26T10:00:00Z"),
  artifact(3, "coverage-browser-14", "2026-11-26T11:00:00Z"),
  artifact(4, "motion-browser-14", "2026-11-26T11:00:00Z"),
  artifact(5, "coverage-browser-12", "2026-11-26T09:00:00Z", true),
];

test("a name listed twice by a rerun is downloaded once, from its latest copy", async () => {
  const fetched = [];
  const unzipped = [];
  const names = await downloadNewest(
    { list: async () => rerun, fetchZip: async (id) => (fetched.push(id), Buffer.from(String(id))), unzip: (zip, to) => unzipped.push([String(zip), to]) },
    "coverage-browser-",
    "/c",
  );
  assert.deepEqual(names, ["coverage-browser-13", "coverage-browser-14"]);
  assert.deepEqual(fetched, [2, 3]);
  assert.deepEqual(unzipped, [["2", "/c/coverage-browser-13"], ["3", "/c/coverage-browser-14"]]);
});

test("a copy that cannot be read falls back to the one before it, and a name with none fails", async () => {
  const unzipped = [];
  const io = (readable) => ({ list: async () => rerun, wait: async () => {}, fetchZip: async (id) => (readable.includes(id) ? Buffer.from(String(id)) : null), unzip: (zip, to) => unzipped.push([String(zip), to]) });
  await downloadNewest(io([1, 2]), "coverage-browser-", "/c");
  assert.deepEqual(unzipped, [["2", "/c/coverage-browser-13"], ["1", "/c/coverage-browser-14"]]);
  await assert.rejects(downloadNewest(io([2]), "coverage-browser-", "/c"), /no copy of coverage-browser-14 can be downloaded/);
});

test("downloads different artifact names concurrently with a bounded number in flight", async () => {
  const artifacts = Array.from({ length: 20 }, (_, index) => artifact(index + 1, `report-${index + 1}`, "2026-11-26T10:00:00Z"));
  let active = 0;
  let peak = 0;
  const unzipped = [];
  const names = await downloadNewest({
    list: async () => artifacts,
    fetchZip: async (id) => {
      active++;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active--;
      return Buffer.from(String(id));
    },
    unzip: (zip, to) => unzipped.push([String(zip), to]),
  }, "report-", "/c");
  assert.ok(peak > 1 && peak <= 8, `in-flight downloads: ${peak}`);
  assert.equal(names.length, 20);
  assert.equal(unzipped.length, 20);
  assert.deepEqual(new Set(unzipped.map(([, to]) => to)), new Set(names.map((name) => `/c/${name}`)));
});

test("a copy whose read fails once is read again before the copy is given up on", async () => {
  const reads = [];
  const waits = [];
  const unzipped = [];
  const flaky = async (id) => {
    reads.push(id);
    if (reads.length === 1) throw new Error("storage read error");
    if (reads.length === 2) return null;
    return Buffer.from(String(id));
  };
  await downloadNewest({ list: async () => [artifact(7, "motion-browser-11", "2026-11-30T10:00:00Z"), artifact(6, "motion-browser-11", "2026-11-30T09:00:00Z")], fetchZip: flaky, wait: async (ms) => void waits.push(ms), unzip: (zip, to) => unzipped.push([String(zip), to]) }, "motion-browser-", "/m");
  assert.deepEqual(reads, [7, 7, 7]);
  assert.deepEqual(waits, [2000, 4000]);
  assert.deepEqual(unzipped, [["7", "/m/motion-browser-11"]]);
});

test("newestPerName keeps the prefix's names only, newest first, and drops expired copies", () => {
  const found = newestPerName(rerun, "coverage-browser-");
  assert.deepEqual([...found.keys()], ["coverage-browser-14", "coverage-browser-13"]);
  assert.deepEqual(found.get("coverage-browser-14").map((copy) => copy.id), [3, 1]);
});

test("the coverage job reads the browser shards' coverage and motion through it, not through download-artifact", () => {
  const job = yml.split("\njobs:\n")[1].split(/\n(?= {2}[\w-]+:\n)/).find((block) => block.startsWith("  coverage:"));
  assert.match(job, /^ {4}permissions:\n {6}contents: read\n {6}actions: read\n/m);
  for (const prefix of ["coverage-browser-", "motion-browser-"]) {
    assert.match(job, new RegExp(`node scripts/download-newest-artifacts\\.mjs ${prefix} "\\$RUNNER_TEMP/`));
  }
  assert.doesNotMatch(job, /pattern: (coverage|motion)-browser-/);
});

test("a listing whose pages skip a row or repeat one is read again until it holds every distinct artifact", async () => {
  const listed = (ids) => ids.map((id) => artifact(id, `motion-browser-${id}`, "2026-11-29T15:24:19Z"));
  const pages = [
    [listed([1, 2]), listed([2, 3])],
    [listed([1, 2]), listed([3, 4])],
  ];
  const asked = [];
  const waits = [];
  const get = async (path) => {
    asked.push(path);
    const page = Number(new URL(path, "https://x/").searchParams.get("page"));
    const listing = pages[Math.min(waits.length, pages.length - 1)];
    return { ok: true, json: async () => ({ total_count: 4, artifacts: listing[page - 1] ?? [] }) };
  };
  const found = await listArtifacts("o/r", 7, "t", { get, wait: async (ms) => waits.push(ms) });
  assert.deepEqual(found.map((a) => a.id), [1, 2, 3, 4]);
  assert.deepEqual(waits, [5000]);
  assert.equal(asked.length, 5);
});
