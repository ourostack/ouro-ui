// Downloads the artifacts of the current workflow run whose names start with a prefix, one per name:
// the newest that exists. actions/download-artifact lists every artifact of the run, and a rerun of
// the run uploads each shard's artifact again under the same name, so it fetched `coverage-browser-14`
// twice and failed on the stale copy's 404 (#3933). Here a name's newest copy wins and an older one is
// the fallback only when the newer cannot be read after a few tries of its own.
//
//   node scripts/download-newest-artifacts.mjs [--flat] <prefix> <dir>
//
// Reads GH_TOKEN, GITHUB_REPOSITORY and GITHUB_RUN_ID. Each artifact is unzipped into <dir>/<name>/,
// as actions/download-artifact does with merge-multiple off, or with --flat straight into <dir>, as it
// does with merge-multiple on. Needs `actions: read`. It unzips in Node, so a job in a container with no
// unzip program can use it.
import { Buffer } from "node:buffer";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { inflateRawSync } from "node:zlib";

/**
 * The files of a zip, read from its central directory: path and contents, directories left out.
 * @param {Buffer} zip
 * @returns {{ path: string, data: Buffer }[]}
 */
export function zipFiles(zip) {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("not a zip: no end of central directory");
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const files = [];
  for (let i = 0; i < count; i += 1) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error("not a zip: bad central directory entry");
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const extraLength = zip.readUInt16LE(at + 30);
    const commentLength = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const path = zip.toString("utf8", at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extraLength + commentLength;
    if (path.endsWith("/")) continue;
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const raw = zip.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Error(`${path}: zip method ${method} is not supported`);
    files.push({ path, data: method === 0 ? raw : inflateRawSync(raw) });
  }
  return files;
}

/** Writes a zip's files under `to`, refusing a path that climbs out of it. */
export function unzipTo(zip, to) {
  const base = resolve(to);
  for (const { path, data } of zipFiles(zip)) {
    const file = resolve(base, path);
    if (!file.startsWith(base + sep)) throw new Error(`${path} would leave ${to}`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
}

/**
 * The artifacts to try for each name that starts with `prefix`, newest first. Expired ones are left out.
 * @param {{ id: number, name: string, expired?: boolean, created_at?: string }[]} artifacts
 * @param {string} prefix
 * @returns {Map<string, { id: number, name: string }[]>}
 */
export function newestPerName(artifacts, prefix) {
  const byName = new Map();
  for (const artifact of artifacts) {
    if (!artifact.name.startsWith(prefix) || artifact.expired) continue;
    byName.set(artifact.name, [...(byName.get(artifact.name) ?? []), artifact]);
  }
  for (const [name, copies] of byName) {
    byName.set(name, copies.sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")) || b.id - a.id));
  }
  return byName;
}

const api = (path, token) =>
  globalThis.fetch(`https://api.github.com/${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } });

const PAGE_SIZE = 100;

/**
 * A `(perPage, page)` window whose offset range straddles `boundary` (`100 * k`) with maximum
 * margin on both sides (`perPage` in `[60..90]`, at least 33 rows above and below). Fetching this
 * window catches any artifact that slipped across a `per_page=100` boundary under concurrent
 * uploads or read-replica lag between consecutive pages.
 */
export function bridgeQuery(boundary) {
  let best = { perPage: 67, page: 2, margin: 0 };
  for (let perPage = 60; perPage <= 90; perPage += 1) {
    const rem = boundary % perPage;
    const margin = Math.min(rem, perPage - rem);
    if (margin > best.margin) best = { perPage, page: Math.floor(boundary / perPage) + 1, margin };
  }
  return { perPage: best.perPage, page: best.page };
}

/**
 * Every artifact of a run, following the pages. The pages are offsets into a list that grows while other
 * jobs upload, and consecutive requests can hit replicas a second apart so a row right on a 100-item
 * boundary lands past page 1 on the fresher replica and before page 2 on the older one (run 49362111865).
 * Each attempt keeps the largest `total_count` seen across its pages, bridges every full `per_page=100`
 * boundary with an offset-shifted window (`bridgeQuery`), and unions every observed id across retries so
 * a listing never drops an artifact it already saw (#4810).
 * @param {{ get?: (path: string) => Promise<Response>, wait?: (ms: number) => Promise<unknown>, attempts?: number }} [io]
 */
export async function listArtifacts(repo, run, token, { get = (path) => api(path, token), wait = delay, attempts = 4 } = {}) {
  const allById = new Map();
  for (let attempt = 1; ; attempt += 1) {
    const byId = new Map();
    const fullPages = [];
    let maxTotal = 0;
    for (let page = 1; ; page += 1) {
      const response = await get(`repos/${repo}/actions/runs/${run}/artifacts?per_page=${PAGE_SIZE}&page=${page}`);
      if (!response.ok) throw new Error(`listing the artifacts of run ${run} failed: ${response.status}`);
      const body = await response.json();
      for (const artifact of body.artifacts) byId.set(artifact.id, artifact);
      if (body.artifacts.length === PAGE_SIZE) fullPages.push(page);
      maxTotal = Math.max(maxTotal, body.total_count);
      if (byId.size >= maxTotal || body.artifacts.length === 0) break;
    }
    const boundaries = fullPages.map((page) => page * PAGE_SIZE).filter((boundary) => boundary < maxTotal);
    if (boundaries.length > 0) {
      const bridged = await Promise.all(
        boundaries.map(async (boundary) => {
          const { perPage, page } = bridgeQuery(boundary);
          const response = await get(`repos/${repo}/actions/runs/${run}/artifacts?per_page=${perPage}&page=${page}`);
          if (!response.ok) throw new Error(`listing the artifacts of run ${run} failed: ${response.status}`);
          return response.json();
        }),
      );
      for (const body of bridged) for (const artifact of body.artifacts) byId.set(artifact.id, artifact);
    }
    for (const [id, artifact] of byId) allById.set(id, artifact);
    if (byId.size >= maxTotal || attempt === attempts) {
      if (byId.size < maxTotal) console.warn(`run ${run} lists ${maxTotal} artifacts, but its pages held ${byId.size}`);
      return [...allById.values()];
    }
    await wait(5000 * attempt);
  }
}

const attempts = 3;

/** One copy's zip, read again after a pause when storage fails once (#4803), before it counts as unreadable. */
async function readWithRetry(io, id) {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const zip = await io.fetchZip(id).catch(() => null);
    if (zip) return zip;
    if (attempt < attempts) await (io.wait ?? delay)(attempt * 2000);
  }
  return null;
}

/**
 * Downloads and unzips the newest readable copy of each name into `dir`.
 * @param {{ list: () => Promise<any[]>, fetchZip: (id: number) => Promise<Buffer | null>, wait?: (ms: number) => Promise<void>, unzip: (zip: Buffer, to: string) => void }} io
 * @returns {Promise<string[]>} the names downloaded, sorted
 */
export async function downloadNewest(io, prefix, dir, { flat = false } = {}) {
  const names = newestPerName(await io.list(), prefix);
  for (const [name, copies] of [...names].sort(([a], [b]) => a.localeCompare(b))) {
    let done = false;
    for (const copy of copies) {
      const zip = await readWithRetry(io, copy.id);
      if (!zip) {
        console.warn(`${name} (artifact ${copy.id}) cannot be read; trying the copy before it`);
        continue;
      }
      io.unzip(zip, flat ? dir : join(dir, name));
      done = true;
      break;
    }
    if (!done) throw new Error(`no copy of ${name} can be downloaded`);
  }
  return [...names.keys()].sort();
}

/* istanbul ignore next @preserve -- runs only on CI, with the network */
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const flat = args[0] === "--flat";
  const [prefix, dir] = flat ? args.slice(1) : args;
  const { GH_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env;
  if (!prefix || !dir || !GH_TOKEN || !GITHUB_REPOSITORY || !GITHUB_RUN_ID) {
    console.error("usage: GH_TOKEN=… GITHUB_REPOSITORY=… GITHUB_RUN_ID=… node scripts/download-newest-artifacts.mjs [--flat] <prefix> <dir>");
    process.exit(2);
  }
  const names = await downloadNewest(
    {
      list: () => listArtifacts(GITHUB_REPOSITORY, GITHUB_RUN_ID, GH_TOKEN),
      fetchZip: async (id) => {
        const response = await api(`repos/${GITHUB_REPOSITORY}/actions/artifacts/${id}/zip`, GH_TOKEN);
        return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
      },
      unzip: (zip, to) => {
        if (!flat) rmSync(to, { recursive: true, force: true });
        mkdirSync(to, { recursive: true });
        unzipTo(zip, to);
      },
    },
    prefix,
    dir,
    { flat },
  );
  console.log(`Downloaded ${names.length} artifacts: ${names.join(", ")}`);
}
