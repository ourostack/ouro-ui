import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import { deflateRawSync } from "node:zlib";
import { scratchDir } from "./scratch.mjs";
import { bridgeQuery, downloadNewest, listArtifacts, newestPerName, unzipTo, zipFiles } from "./download-newest-artifacts.mjs";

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
  assert.match(job, /^ {10}for kind in coverage motion; do\n {12}nohup sh -c 'node scripts\/download-newest-artifacts\.mjs "\$1-browser-" "\$RUNNER_TEMP\/\$1"/m);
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

// A zip written by hand: one local header, data and central entry per file.
function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content, method = 8] of files) {
    const data = method === 8 ? deflateRawSync(Buffer.from(content)) : Buffer.from(content);
    const path = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(path.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt16LE(path.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, path, data);
    centrals.push(central, path);
    offset += local.length + path.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

test("zipFiles reads stored and deflated files and skips directories; unzipTo writes them and refuses a path that climbs out", () => {
  const archive = zip([["d/", "", 0], ["d/a.txt", "stored", 0], ["b.json", '{"deflated":true}']]);
  assert.deepEqual(zipFiles(archive).map(({ path, data }) => [path, String(data)]), [["d/a.txt", "stored"], ["b.json", '{"deflated":true}']]);
  const dir = scratchDir("unzip-");
  unzipTo(archive, dir);
  assert.equal(readFileSync(join(dir, "d/a.txt"), "utf8"), "stored");
  assert.equal(readFileSync(join(dir, "b.json"), "utf8"), '{"deflated":true}');
  assert.throws(() => unzipTo(zip([["../out.txt", "x", 0]]), dir), /would leave/);
  assert.throws(() => zipFiles(Buffer.from("nothing")), /not a zip/);
  assert.throws(() => zipFiles(zip([["x", "y", 9]])), /method 9/);
});

test("with flat, every artifact lands in the one directory, as merge-multiple does", async () => {
  const unzipped = [];
  await downloadNewest({ list: async () => rerun, fetchZip: async (id) => Buffer.from(String(id)), unzip: (_zip, to) => unzipped.push(to) }, "coverage-browser-", "/c", { flat: true });
  assert.deepEqual(unzipped, ["/c", "/c"]);
});

test("bridgeQuery centers every 100-item page boundary inside a single valid GitHub API window with >= 33 rows of margin on both sides", () => {
  for (let k = 1; k <= 12; k += 1) {
    const boundary = 100 * k;
    const { perPage, page } = bridgeQuery(boundary);
    assert.ok(perPage >= 60 && perPage <= 100, `perPage ${perPage} out of API range`);
    const start = (page - 1) * perPage;
    const end = page * perPage;
    assert.ok(boundary - start >= 33, `boundary ${boundary} has only ${boundary - start} rows above`);
    assert.ok(end - boundary >= 33, `boundary ${boundary} has only ${end - boundary} rows below`);
  }
});

test("listArtifacts recovers an artifact pushed across the page 1/2 boundary by read-replica lag, both when total_count drops and when two replicas share total_count", async () => {
  // Replica B (older, 253 rows): motion-browser-2 sits at index 99 (last row of page 1).
  const base = Array.from({ length: 253 }, (_, index) =>
    artifact(2000 - index, index === 99 ? "motion-browser-2" : `other-${index}`, "2026-12-14T18:44:24Z"),
  );
  // Replica A (1 s fresher, 256 rows): two new uploads above index 99 push motion-browser-2 to index 101 (page 2), plus one below.
  const replicaA = [
    artifact(3001, "feel-gate-chromium-6", "2026-12-14T18:45:18Z"),
    artifact(3000, "design-check-56-of-58", "2026-12-14T18:45:18Z"),
    ...base.slice(0, 150),
    artifact(1800, "timings-e2e-9", "2026-12-14T18:45:18Z"),
    ...base.slice(150),
  ];
  const sliceOf = (list, path) => {
    const params = new URL(path, "https://x/").searchParams;
    const perPage = Number(params.get("per_page"));
    const page = Number(params.get("page"));
    return { total_count: list.length, artifacts: list.slice((page - 1) * perPage, page * perPage) };
  };
  // Case 1 (exact run 49362111865 race): page 1 hits Replica A (256), pages 2+ and bridges hit Replica B (253).
  const waits1 = [];
  const get1 = async (path) => {
    const params = new URL(path, "https://x/").searchParams;
    const list = waits1.length === 0 && Number(params.get("per_page")) === 100 && Number(params.get("page")) === 1 ? replicaA : base;
    return { ok: true, json: async () => sliceOf(list, path) };
  };
  const found1 = await listArtifacts("o/r", 49362111865, "t", { get: get1, wait: async (ms) => waits1.push(ms), attempts: 2 });
  assert.ok(found1.some((item) => item.name === "motion-browser-2"), "bridge window recovers motion-browser-2 on replica lag");
  // The max total_count (256 from page 1) is never overwritten by Replica B's 253, so the short attempt also retries
  // and keeps the 3001/3000 artifacts seen on attempt 1 in the union.
  assert.deepEqual(waits1, [5000]);
  assert.ok(found1.some((item) => item.id === 3001), "union retains artifacts observed on an earlier attempt");

  // Case 2 (stealth equal-total_count split): Replica A has +1 upload above 100 (total 254, m2 at 100);
  // Replica B has +1 different upload below 100 (total 254, m2 at 99). Without bridge queries, byId.size === 254 === total
  // silently skips motion-browser-2 with zero retries.
  const splitA = [artifact(4001, "upload-above", "2026-12-14T18:45:18Z"), ...base];
  const splitB = [...base, artifact(100, "upload-below", "2026-12-14T18:45:18Z")];
  const waits2 = [];
  const get2 = async (path) => {
    const params = new URL(path, "https://x/").searchParams;
    const list = Number(params.get("per_page")) === 100 && Number(params.get("page")) === 1 ? splitA : splitB;
    return { ok: true, json: async () => sliceOf(list, path) };
  };
  const found2 = await listArtifacts("o/r", 49362111865, "t", { get: get2, wait: async (ms) => waits2.push(ms) });
  assert.ok(found2.some((item) => item.name === "motion-browser-2"), "bridge window recovers motion-browser-2 even when total_count matches across replicas");
  assert.deepEqual(waits2, [], "recovered in a single attempt with no sleep");
});
