import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { treeFiles } from "./tree.mjs";

// Averages the per-test times the browser shards record (stories-<n>of<m>.json) into the cost of each
// story or site page, for test/slice-core.ts: node scripts/story-costs.mjs <dir of downloaded timings-browser-*>,
// or `node scripts/shard.mjs refresh <dir>`, which writes it with scripts/shard-timings.json.
// State scan costs use Vitest JSON reports instead: node scripts/story-costs.mjs --states <dir> [<dir> ...]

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

/** Slowest measured time of each state partition, treating a timeout as a lower bound. */
export function stateCostsOf(reports) {
  const scenarios = new Map();
  for (const report of reports) {
    for (const file of report.testResults ?? []) {
      for (const result of file.assertionResults ?? []) {
        const match = result.title.match(/^(\S+\/\S+) passes Ouro check in hover and focus(?: \(part (\d+)\/(\d+)\))?$/);
        if (!match || result.duration == null) continue;
        const [, story, index = "1", count = "1"] = match;
        const part = Number(index);
        const total = Number(count);
        if (!Number.isInteger(part) || !Number.isInteger(total) || part < 1 || part > total || !Number.isFinite(result.duration) || result.duration < 0) {
          throw new Error(`Invalid state timing for ${result.title}`);
        }
        const path = file.name.replace(/^.*\/test\//, "test/");
        const key = JSON.stringify([path, result.ancestorTitles, story, total]);
        const scenario = scenarios.get(key) ?? { story, total, parts: new Map() };
        const duration = result.duration * ((result.failureMessages ?? []).some((message) => /Test timed out/i.test(message)) ? 2 : 1);
        scenario.parts.set(part, Math.max(scenario.parts.get(part) ?? 0, duration));
        scenarios.set(key, scenario);
      }
    }
  }
  const candidates = new Map();
  for (const { story, total, parts } of scenarios.values()) {
    for (let part = 1; part <= total; part++) {
      if (!parts.has(part)) throw new Error(`${story}: missing part ${part}/${total} in state timings`);
    }
    const times = Array.from({ length: total }, (_, index) => parts.get(index + 1));
    const previous = candidates.get(story) ?? [];
    previous.push({ total, times });
    candidates.set(story, previous);
  }
  const costs = [];
  for (const [story, measured] of candidates) {
    const partitioned = measured.filter(({ total }) => total > 1);
    // Every share repeats setup and discovery, so its time cannot be divided to estimate more shares.
    if (partitioned.length) {
      const count = partitioned[0].total;
      if (partitioned.some(({ total }) => total !== count)) throw new Error(`${story}: state timings have different partition counts`);
      const times = Array.from({ length: count }, (_, index) => Math.round(Math.max(...partitioned.map(({ times }) => times[index]))));
      costs.push([story, times]);
    } else {
      const duration = Math.max(...measured.map(({ times }) => times[0]));
      costs.push([story, [Math.round(duration)]]);
    }
  }
  return Object.fromEntries(costs.sort(([a], [b]) => (a < b ? -1 : 1)));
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--states") {
    const dirs = process.argv.slice(3);
    if (!dirs.length) throw new Error("Pass the directory of downloaded state timing reports");
    const reports = dirs.flatMap((dir) => treeFiles(dir)
      .filter((path) => /(^|\/)(?:sweep|nova|story|fixture)-result\.json$/.test(path))
      .map((path) => JSON.parse(readFileSync(join(dir, path), "utf8"))));
    if (!reports.length) throw new Error(`No state timing reports found in ${dirs.join(", ")}`);
    const contents = `{\n${Object.entries(stateCostsOf(reports)).map(([story, times]) => `  ${JSON.stringify(story)}: ${JSON.stringify(times)}`).join(",\n")}\n}\n`;
    writeFileSync(new URL("../test/state-costs.json", import.meta.url), contents);
  } else {
    writeStoryCosts(process.argv[2]);
  }
}
