// Merge the shards' motion-report.json files into component → measure → count → example.
// Example: node feel/motion-findings.mts .tmp/feel/shards feel-motion-findings.json
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

interface Example { story: string; element: string; detail: string }
interface Entry { findings: number; unmeasuredStories: number; example?: Example }
type Components = Record<string, Record<string, Record<string, Entry>>>;

function reports(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? reports(path) : name === "motion-report.json" ? [path] : [];
  });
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

// Every shard reports how many stories matched before sharding, so a selection that matched none shows in each report,
// while a shard that was handed no story of a valid selection still reports the full count.
export function emptyEngines(parts: { available?: { engine: string; stories: number }[] }[]) {
  const seen: Record<string, number> = {};
  for (const part of parts) for (const { engine, stories } of part.available ?? []) seen[engine] = Math.max(seen[engine] ?? 0, stories);
  return Object.keys(seen).filter((engine) => seen[engine] === 0);
}

if (process.argv[1]?.endsWith("motion-findings.mts")) {
  const [dir, out] = process.argv.slice(2);
  if (!dir || !out) throw new Error("Usage: node feel/motion-findings.mts <shards dir> <output.json>");
  const files = reports(dir);
  const parts = files.map((file) => JSON.parse(readFileSync(file, "utf8")) as { components: Components; pass: boolean; available?: { engine: string; stories: number }[] });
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
  console.log(`## Feel motion findings\n\n${files.length} shard reports.\n\n| Measure | Findings | Stories not proven |\n| --- | ---: | ---: |`);
  for (const [measure, total] of Object.entries(totals)) console.log(`| ${measure} | ${total.findings} | ${total.unmeasuredStories} |`);
  const empty = emptyEngines(parts);
  if (files.length === 0 || empty.length > 0) {
    console.log(`\nNo story was selected${empty.length ? ` in ${empty.join(" and ")}` : ""}: the selection matched nothing, so this run proves nothing. Name a component folder or a full story id.`);
    process.exitCode = 1;
  }
}
