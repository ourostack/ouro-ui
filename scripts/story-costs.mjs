import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { treeFiles } from "./tree.mjs";

// Sums the per-test times the browser shards record (stories-<n>of<m>.json) into the cost of each story
// or site page, for test/slice-core.ts: node scripts/story-costs.mjs <dir of downloaded timings-browser-*>
// State scan costs use Vitest JSON reports instead: node scripts/story-costs.mjs --states <dir> [<dir> ...]

const storyId = /\b([A-Z][A-Za-z0-9]*\/[A-Z][A-Za-z0-9]*)\b/;
const routePath = /> (\/[a-z0-9\-/]*\/) /;
const docsItem = /\b(docs\/[a-z0-9-]+) shows a live demo/;

/** The story id, page path or docs item a test name is about, or null. */
export function itemOf(name) {
  return (name.match(docsItem) ?? name.match(routePath) ?? name.match(storyId))?.[1] ?? null;
}

/** Total milliseconds per item across timing files, rounded and sorted by name. */
export function costsOf(files) {
  const totals = {};
  for (const file of files) {
    for (const [name, ms] of Object.entries(file)) {
      const item = itemOf(name);
      if (item) totals[item] = (totals[item] ?? 0) + ms;
    }
  }
  return Object.fromEntries(Object.entries(totals).sort(([a], [b]) => (a < b ? -1 : 1)).map(([item, ms]) => [item, Math.round(ms)]));
}

/** Slowest time of each state partition, treating a timeout as a lower bound. */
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
    if (partitioned.length) {
      const count = partitioned[0].total;
      if (partitioned.some(({ total }) => total !== count)) throw new Error(`${story}: state timings have different partition counts`);
      const times = Array.from({ length: count }, (_, index) => Math.round(Math.max(...partitioned.map(({ times }) => times[index]))));
      const slowest = Math.max(...times);
      const split = Math.max(1, Math.ceil(slowest / 12000));
      costs.push([story, split === 1 ? times : Array(count * split).fill(Math.round(slowest / split))]);
    } else {
      const duration = Math.max(...measured.map(({ times }) => times[0]));
      const count = Math.max(1, Math.ceil(duration / 7000));
      costs.push([story, Array(count).fill(Math.round(duration / count))]);
    }
  }
  return Object.fromEntries(costs.sort(([a], [b]) => (a < b ? -1 : 1)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const states = process.argv[2] === "--states";
  const dirs = states ? process.argv.slice(3) : process.argv.slice(2, 3);
  if (!dirs.length) throw new Error("Pass the directory of downloaded timing reports");
  const files = dirs.flatMap((dir) => treeFiles(dir)
    .filter((path) => states ? /(^|\/)(?:sweep|nova|story|fixture)-result\.json$/.test(path) : /(^|\/)stories-\d+of\d+\.json$/.test(path))
    .map((path) => JSON.parse(readFileSync(join(dir, path), "utf8"))));
  if (!files.length) throw new Error(`No ${states ? "state " : ""}timing reports found in ${dirs.join(", ")}`);
  const output = states ? "state-costs.json" : "story-costs.json";
  const contents = states
    ? `{\n${Object.entries(stateCostsOf(files)).map(([story, times]) => `  ${JSON.stringify(story)}: ${JSON.stringify(times)}`).join(",\n")}\n}\n`
    : `${JSON.stringify(costsOf(files), null, 2)}\n`;
  writeFileSync(pathToFileURL(join(fileURLToPath(import.meta.url), `../../test/${output}`)), contents);
}
