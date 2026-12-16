// Rebuilds `pageWeights` in .github/ouro-check.json: the seconds each page took in a measured design run, which a
// sharded Ouro check uses to deal pages to shards (heaviest first, each to the lightest). A committed file may go
// stale: a stale weight costs only balance, never which pages are checked.
//
//   node scripts/design-weights.mjs <run-id>     reads the log of every `design (k/n)` job of a CI run through gh
//   node scripts/design-weights.mjs <folder>     reads every *.log file in <folder> (one design job's log each)
//
// A page's weight is the sum of its paint scan times (the lines `paint scan <site> <page> <w>×<h> <theme>: N surfaces,
// slice i of j, T s`) over every size, theme and slice, in whole seconds.
import { execFileSync } from "node:child_process";
import { listJobs } from "./run-jobs.mjs";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const configFile = join(dirname(fileURLToPath(import.meta.url)), "..", ".github", "ouro-check.json");
const VISIT = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z) ([→✓✗]) (\d+×\d+)\s+(light|dark)\s+(\S+)\s+(.+)$/;
const SCAN = /paint scan \S+ (\/\S*) \d+×\d+ \w+: \d+ surfaces, slice \d+ of \d+, (\d+) s/g;

/**
 * The weights, by page, from the text of design job logs. Prefers timestamped `→` / `✓` (`✗`) visit spans so every
 * page is measured even when its paint scan finishes under the 20 s log threshold; falls back to `paint scan ... s`
 * lines for logs without visit timestamps.
 */
export function weightsFromLogs(logs) {
  const visits = {};
  for (const log of logs) {
    const started = new Map();
    for (const line of log.split(/\r?\n/)) {
      const match = VISIT.exec(line);
      if (!match) continue;
      const [, ts, sym, size, theme, site, rawPage] = match;
      const page = sym === "→" ? rawPage : rawPage.replace(/: \d+$/, "");
      const key = `${size}\0${theme}\0${site}\0${page}`;
      const at = Date.parse(ts);
      if (sym === "→") started.set(key, at);
      else if (started.has(key)) {
        visits[page] = (visits[page] ?? 0) + Math.max(0, (at - started.get(key)) / 1000);
        started.delete(key);
      }
    }
  }
  if (Object.keys(visits).length > 0) {
    return Object.fromEntries(
      Object.entries(visits)
        .map(([page, s]) => [page, Math.max(1, Math.round(s))])
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    );
  }
  const seconds = {};
  for (const log of logs) for (const [, page, took] of log.matchAll(SCAN)) seconds[page] = (seconds[page] ?? 0) + Number(took);
  return Object.fromEntries(Object.entries(seconds).filter(([, s]) => s > 0).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Writes the weights into the config text's `pageWeights`, leaving every other key as it was. */
export function withWeights(configText, weights) {
  return `${JSON.stringify({ ...JSON.parse(configText), pageWeights: weights }, null, 2)}\n`;
}

function logsOf(source) {
  if (existsSync(source) && statSync(source).isDirectory())
    return readdirSync(source).filter((f) => f.endsWith(".log")).map((f) => readFileSync(join(source, f), "utf8"));
  const gh = (...args) => execFileSync("gh-personal", args, { encoding: "utf8", maxBuffer: 1 << 28 });
  const jobs = listJobs((url) => JSON.parse(gh("api", url)), `repos/ourostack/ouro-ui/actions/runs/${source}`);
  return jobs.filter((job) => /^design \(/.test(job.name)).map((job) => gh("api", "--allow-escape-sequences", `repos/ourostack/ouro-ui/actions/jobs/${job.id}/logs`));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error("Pass a CI run id or a folder of design job logs: node scripts/design-weights.mjs <run-id|folder>");
  const weights = weightsFromLogs(logsOf(process.argv[2]));
  if (!Object.keys(weights).length) throw new Error("No paint scan lines in those logs, so the weights are unchanged.");
  writeFileSync(configFile, withWeights(readFileSync(configFile, "utf8"), weights));
  console.log(`pageWeights: ${Object.keys(weights).length} pages`);
}
