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
export interface Found { shard: string; engines: string[]; versions?: string[] | undefined; selected?: { engine: string; story: string }[] | undefined; attempts?: { engine: string; story: string }[] | undefined }

/**
 * What is wrong with the set of reports against the shards the run expects: a shard with no report, a shard
 * with more than one, a report from another engine than its artifact names, and an artifact nobody expected.
 * A report also has to show its work: a discovery that failed leaves no browser version, and a story assigned
 * to the shard with no attempt (not even a recorded timeout) was never run. Findings and reported story
 * timeouts are not problems; a shard assigned nothing after a successful discovery still reports.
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
    if (engine && !(f.versions ?? []).some((v) => v.startsWith(`${engine} `))) problems.push(`${f.shard}: no browser version, so story discovery failed and nothing was run.`);
    if (!f.selected || !f.attempts) problems.push(`${f.shard}: the report has no selected stories or attempts list, so its work cannot be checked.`);
    for (const { engine: e, story } of f.selected ?? []) {
      if (!(f.attempts ?? []).some((a) => a.engine === e && a.story === story)) problems.push(`${f.shard}: ${story} (${e}) was assigned but has no attempt recorded.`);
    }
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

// Every shard reports how many stories matched before sharding, so a selection that matched none shows in each report,
// while a shard that was handed no story of a valid selection still reports the full count.
export function emptyEngines(parts: { available?: { engine: string; stories: number }[] }[]) {
  const seen: Record<string, number> = {};
  for (const part of parts) for (const { engine, stories } of part.available ?? []) seen[engine] = Math.max(seen[engine] ?? 0, stories);
  return Object.keys(seen).filter((engine) => seen[engine] === 0);
}

if (process.argv[1]?.endsWith("motion-findings.mts")) {
  const [dir, out, ...rest] = process.argv.slice(2);
  if (!dir || !out) throw new Error("Usage: node feel/motion-findings.mts <shards dir> <output.json> [--engines chromium,webkit --shards 6]");
  const flags = new Map<string, string>();
  for (let i = 0; i < rest.length; i += 2) {
    const name = rest[i]!, value = rest[i + 1];
    if ((name !== "--engines" && name !== "--shards") || value === undefined || value.startsWith("--") || flags.has(name)) throw new Error(`Unexpected argument "${name}"${value === undefined ? " with no value" : ""}. Usage: --engines chromium,webkit --shards <count>, both or neither.`);
    flags.set(name, value);
  }
  if (flags.has("--engines") !== flags.has("--shards")) throw new Error("--engines and --shards go together.");
  const engines = flags.get("--engines")?.split(",") ?? [];
  const count = Number(flags.get("--shards"));
  if (engines.some((e) => e !== "chromium" && e !== "webkit")) throw new Error("--engines takes chromium and webkit, separated by commas.");
  if (engines.length > 0 && !(Number.isInteger(count) && count > 0)) throw new Error("--shards takes a positive whole number.");
  const files = reports(dir);
  const parts = files.map((file) => JSON.parse(readFileSync(file, "utf8")) as { components: Components; available?: { engine: string; stories: number }[]; versions?: string[]; selected?: { engine: string; story: string }[]; attempts?: { engine: string; story: string }[]; pass: boolean });
  const expected = engines.flatMap((engine) => Array.from({ length: count }, (_, i) => `feel-motion-${engine}-${i + 1}`));
  const found = files.map((file, i) => ({ shard: relative(dir, file).split(sep)[0]!, engines: [...new Set((parts[i]!.available ?? []).map((a) => a.engine))], versions: parts[i]!.versions, selected: parts[i]!.selected, attempts: parts[i]!.attempts }));
  const problems = engines.length > 0 ? completeness(found, expected) : [];
  const merged = merge(parts);
  // An incomplete sweep's findings go to a file of their own, so the artifact to commit is only ever a whole sweep.
  writeFileSync(problems.length > 0 ? out.replace(/(\.json)?$/, ".incomplete.json") : out, `${JSON.stringify(merged, null, 2)}\n`);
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
  const empty = emptyEngines(parts);
  if (files.length === 0 || empty.length > 0) {
    console.log(`\nNo story was selected${empty.length ? ` in ${empty.join(" and ")}` : ""}: the selection matched nothing, so this run proves nothing. Name a component folder or a full story id.`);
    process.exitCode = 1;
  }
  if (problems.length > 0) {
    console.log(`\n### Incomplete sweep\n\n${problems.map((p) => `- ${p}`).join("\n")}`);
    process.exitCode = 1;
  }
}
