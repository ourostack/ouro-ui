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
  });
  return merged;
}

if (process.argv[1]?.endsWith("motion-findings.mts")) {
  const [dir, out] = process.argv.slice(2);
  if (!dir || !out) throw new Error("Usage: node feel/motion-findings.mts <shards dir> <output.json>");
  const files = reports(dir);
  const parts = files.map((file) => JSON.parse(readFileSync(file, "utf8")) as { components: Components; pass: boolean });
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
}
