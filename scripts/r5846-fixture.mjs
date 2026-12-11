import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
let bad = 0;
for (const f of readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith("motion-report.json"))) {
  const d = JSON.parse(readFileSync(join(dir, String(f)), "utf8"));
  for (const a of d.attempts) {
    if (a.interaction !== "exercise") continue;
    let ok;
    if (a.story.endsWith("UntilFoundPress")) ok = !a.error && a.incomplete.length === 0 && Object.entries(a.controls ?? {}).some(([name, counts]) => name.endsWith(">button:1") && counts.hover === 2 && counts.click === 3);
    else if (a.story.endsWith("CoveredOnHover")) ok = !a.error && a.incomplete.length === 0 && Object.values(a.controls ?? {}).length === 1 && Object.values(a.controls)[0].click === undefined && (a.skipped ?? []).filter((s) => / went to .*, not to it, so it is not counted$/.test(s)).length === 3;
    else if (a.story.endsWith("HiddenInRow")) ok = !a.error && a.incomplete.length === 0 && (a.skipped ?? []).includes("div:0>div:0>button:1: visually hidden, so only the keyboard reaches it") && !a.controls?.["div:0>div:0>button:1"]?.hover && Object.entries(a.controls ?? {}).some(([name, counts]) => name.endsWith(">input:0") && counts.click === 3) && a.controls?.["div:0>div:0>button:3"]?.click === 3;
    else if (a.story.endsWith("ClosedUntilFound")) ok = !a.error && a.incomplete.length === 0 && Object.keys(a.controls ?? {}).length === 2 && !a.controls?.["div:0>div:0>div:2>button:0"] && (a.skipped ?? []).includes("div:0>div:0>div:2>button:0: in a panel hidden until found, which the page does not draw, so not hovered, pressed or keyed there");
    else continue;
    if (!ok) bad++;
    console.log(`FIXTURE ${ok ? "ok" : "MISS"} ${a.story} ${a.engine} ${a.motion}: controls ${JSON.stringify(a.controls)} skipped ${JSON.stringify(a.skipped ?? [])} incomplete ${JSON.stringify(a.incomplete)} actions ${JSON.stringify(a.actions)} error ${a.error ?? "-"}`);
  }
}
process.exitCode = bad ? 1 : 0;
