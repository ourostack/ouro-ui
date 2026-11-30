import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { treeFiles } from "./tree.mjs";

// Averages the per-test times the browser shards record (stories-<n>of<m>.json) into the cost of each
// story or site page, for test/slice-core.ts: node scripts/story-costs.mjs <dir of downloaded timings-browser-*>,
// or `node scripts/shard.mjs refresh <dir>`, which writes it with scripts/shard-timings.json.

const storyId = /\b([A-Z][A-Za-z0-9]*\/[A-Z][A-Za-z0-9]*)\b/;
const routePath = /> (\/[a-z0-9\-/]*\/) /;
const docsItem = /\b(docs\/[a-z0-9-]+) shows a live demo/;

/** The story id, page path or docs item a test name is about, or null. */
export function itemOf(name) {
  return (name.match(docsItem) ?? name.match(routePath) ?? name.match(storyId))?.[1] ?? null;
}

/**
 * Milliseconds per item, rounded and sorted by name: each run's total for the item (every check and
 * project, across its shards), averaged over the runs that ran it. `files` are one or more runs' timing
 * files, each `{ run, times }`; a bare times object is a file of run 0.
 */
export function costsOf(files) {
  const perRun = {};
  for (const file of files) {
    const { run, times } = "times" in file && typeof file.times === "object" ? file : { run: 0, times: file };
    for (const [name, ms] of Object.entries(times)) {
      const item = itemOf(name);
      if (!item) continue;
      perRun[item] ??= {};
      perRun[item][run] = (perRun[item][run] ?? 0) + ms;
    }
  }
  return Object.fromEntries(
    Object.entries(perRun)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([item, runs]) => {
        const totals = Object.values(runs);
        return [item, Math.round(totals.reduce((sum, ms) => sum + ms, 0) / totals.length)];
      }),
  );
}

/**
 * The stories-<n>of<m>.json files under `dir` (any depth), each with its run: a run holds one file of
 * each name, so the k-th file found with a name is run k's. Sorted by path, so a run's files share a folder prefix.
 */
export function storyTimings(dir) {
  const seen = {};
  return treeFiles(dir)
    .map(String)
    .filter((path) => /(^|\/)stories-\d+of\d+\.json$/.test(path))
    .sort()
    .map((path) => {
      const name = path.split("/").at(-1);
      seen[name] = (seen[name] ?? 0) + 1;
      return { run: seen[name] - 1, times: JSON.parse(readFileSync(join(dir, path), "utf8")) };
    });
}

export const storyCostsFile = fileURLToPath(new URL("../test/story-costs.json", import.meta.url));

/** Rewrites test/story-costs.json from the timing reports under `dir`; the number of items, or 0 when there are none. */
export function writeStoryCosts(dir) {
  const costs = costsOf(storyTimings(dir));
  const count = Object.keys(costs).length;
  if (count > 0) writeFileSync(storyCostsFile, `${JSON.stringify(costs, null, 2)}\n`);
  return count;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeStoryCosts(process.argv[2]);
