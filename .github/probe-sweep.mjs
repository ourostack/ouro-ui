import { appendFileSync, existsSync, readFileSync } from "node:fs";
const [, , shard, code] = process.argv;
const file = ".tmp/sweep/out/report.json";
const scans = (readFileSync(".tmp/sweep/log.txt", "utf8").match(/^[✓✗]/gm) ?? []).length;
const lines = [`shard ${shard}, exit ${code}, ${scans} scans`];
if (!existsSync(file)) lines.push("NO REPORT: the sweep did not finish");
else {
  const { findings } = JSON.parse(readFileSync(file, "utf8"));
  const by = {};
  for (const f of findings) by[f.rule] = (by[f.rule] ?? 0) + 1;
  lines.push(`all rules: ${JSON.stringify(by)}`);
  const ours = findings.filter((f) => ["early-break", "narrow-text", "one-word-line", "tall-heading", "narrow-heading", "hard-break", "clipped-text", "overlap", "overflow"].includes(f.rule));
  for (const f of ours) lines.push([f.rule, f.page, f.width, f.gated === false ? "report-only" : "gated", f.element, f.detail].join(" | ").slice(0, 330));
}
const body = lines.join("\n").slice(0, 3900);
console.log(`::notice title=sweep ${shard}::${body.replace(/%/g, "%25").replace(/\n/g, "%0A")}`);
appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### sweep ${shard}\n\n\`\`\`\n${lines.join("\n")}\n\`\`\`\n`);
