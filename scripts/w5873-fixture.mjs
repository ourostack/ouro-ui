import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
let bad = 0;
for (const f of readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith("motion-report.json"))) {
  const d = JSON.parse(readFileSync(join(dir, String(f)), "utf8"));
  for (const a of d.attempts) {
    if (a.interaction !== "exercise") continue;
    let ok;
    if (a.story.endsWith("TipTakesPlace")) ok = Object.entries(a.controls ?? {}).some(([name, counts]) => /(^div\{\}:\d+|⇢div)>div:0>div:0$/.test(name) && counts.hover === 2);
    else if (a.story.endsWith("MovesBeforePress")) ok = a.incomplete.length === 0 && JSON.stringify(Object.values(a.controls ?? {}).map((c) => c.click)) === "[3]";
    else continue;
    if (!ok) bad++;
    console.log(`FIXTURE ${ok ? "ok" : "MISS"} ${a.story} ${a.engine} ${a.motion}: controls ${JSON.stringify(a.controls)} skipped ${JSON.stringify(a.skipped ?? [])} incomplete ${JSON.stringify(a.incomplete)} error ${a.error ?? "-"}`);
  }
}
process.exitCode = bad ? 1 : 0;
