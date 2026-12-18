// Merge the shards' motion-report.json files into component → measure → count → example.
// Example: node feel/motion-findings.mts .tmp/feel/shards feel-motion-findings.json
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

interface Example { story: string; element: string; detail: string }
interface Entry { findings: number; unmeasuredStories: number; example?: Example }
type Components = Record<string, Record<string, Record<string, Entry>>>;

function reports(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? reports(path) : name === "motion-report.json" ? [path] : [];
  });
}

/** A report found in a shard's artifact, with the artifact folder (`feel-motion-<engine>-<n>`) it came from. */
export interface Found { shard: string; engines: string[] }

/**
 * What is wrong with the set of reports against the shards the run expects: a shard with no report, a shard
 * with more than one, a report from another engine than its artifact names, and an artifact nobody expected.
 * Findings and reported story timeouts are not problems; a shard that measured nothing still reports.
 */
export function completeness(found: Found[], expected: string[]): string[] {
  const problems: string[] = [];
  for (const shard of expected) {
    const mine = found.filter((f) => f.shard === shard);
    if (mine.length === 0) problems.push(`${shard}: no motion-report.json, so its stories were never judged.`);
    if (mine.length > 1) problems.push(`${shard}: ${mine.length} reports, expected one.`);
  }
  for (const f of found) {
    if (!expected.includes(f.shard)) problems.push(`${f.shard}: an unexpected shard report.`);
    const engine = /^feel-motion-([a-z]+)-\d+$/.exec(f.shard)?.[1];
    if (engine && (f.engines.length !== 1 || f.engines[0] !== engine)) problems.push(`${f.shard}: report covers ${f.engines.join(", ") || "no engine"}, expected only ${engine}.`);
  }
  return problems;
}

export function merge(parts: { components: Components }[]) {
  const merged: Record<string, Record<string, Record<string, Entry>>> = {};
  for (const { components } of parts) {
    for (const [engine, groups] of Object.entries(components)) {
      for (const [component, measures] of Object.entries(groups)) {
        for (const [measure, entry] of Object.entries(measures)) {
          if (entry.findings === 0 && entry.unmeasuredStories === 0) continue;
          const slot = ((merged[component] ??= {})[measure] ??= {}) as Record<string, Entry>;
          const into = (slot[engine] ??= { findings: 0, unmeasuredStories: 0 });
          into.findings += entry.findings;
          into.unmeasuredStories += entry.unmeasuredStories;
          if (entry.example && !into.example) into.example = entry.example;
        }
      }
    }
  }
  return merged;
}

if (process.argv[1]?.endsWith("motion-findings.mts")) {
  const [dir, out, ...rest] = process.argv.slice(2);
  if (!dir || !out) throw new Error("Usage: node feel/motion-findings.mts <shards dir> <output.json> [--engines chromium,webkit --shards 6]");
  const option = (name: string) => rest[rest.indexOf(name) + 1];
  const engines = option("--engines")?.split(",") ?? [];
  const count = Number(option("--shards"));
  if (engines.length > 0 && !(Number.isInteger(count) && count > 0)) throw new Error("--engines needs --shards <count>.");
  const files = reports(dir);
  const parts = files.map((file) => JSON.parse(readFileSync(file, "utf8")) as { components: Components; available?: { engine: string }[]; pass: boolean });
  const expected = engines.flatMap((engine) => Array.from({ length: count }, (_, i) => `feel-motion-${engine}-${i + 1}`));
  const found = files.map((file, i) => ({ shard: relative(dir, file).split(sep)[0]!, engines: [...new Set((parts[i]!.available ?? []).map((a) => a.engine))] }));
  const problems = engines.length > 0 ? completeness(found, expected) : [];
  const merged = merge(parts);
  writeFileSync(out, `${JSON.stringify(merged, null, 2)}\n`);
  const totals: Record<string, { findings: number; unmeasuredStories: number }> = {};
  for (const measures of Object.values(merged)) {
    for (const [measure, engines] of Object.entries(measures)) {
      for (const entry of Object.values(engines)) {
        const total = (totals[measure] ??= { findings: 0, unmeasuredStories: 0 });
        total.findings += entry.findings;
        total.unmeasuredStories += entry.unmeasuredStories;
      }
    }
  }
  console.log(`## Feel motion findings\n\n${files.length} shard reports${expected.length ? ` of ${expected.length} expected` : ""}.\n\n| Measure | Findings | Stories not proven |\n| --- | ---: | ---: |`);
  for (const [measure, total] of Object.entries(totals)) console.log(`| ${measure} | ${total.findings} | ${total.unmeasuredStories} |`);
  if (problems.length > 0) {
    console.log(`\n### Incomplete sweep\n\n${problems.map((p) => `- ${p}`).join("\n")}`);
    process.exitCode = 1;
  }
}
