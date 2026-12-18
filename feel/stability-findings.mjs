import { readFileSync, writeFileSync } from "node:fs";

// Folds Feel stability shard reports into component -> measure -> { count, example }.
const [out, ...reports] = process.argv.slice(2);
if (!out || !reports.length) {
  console.error("Usage: node feel/stability-findings.mjs <out.json> <stability-report.json>...");
  process.exit(2);
}
const findings = {};
for (const file of reports) {
  for (const run of JSON.parse(readFileSync(file, "utf8")).runs) {
    const component = run.story.split("/")[0];
    for (const [measure, count] of Object.entries(run.result.measures)) {
      if (!count) continue;
      const entry = ((findings[component] ??= {})[measure] ??= { count: 0, example: null });
      entry.count += count;
      const detail = run.result.details.find((d) => d.measure === measure);
      entry.example ??= `${run.engine} ${run.story} ${run.phase}: ${detail?.element ?? ""} ${detail?.measurement ?? ""}`.trim();
    }
  }
}
const sorted = Object.fromEntries(
  Object.entries(findings).sort(([a], [b]) => a.localeCompare(b)),
);
writeFileSync(out, `${JSON.stringify(sorted, null, 2)}\n`);
