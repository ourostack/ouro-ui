import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
let bad = 0;
const ending = (controls, suffix) => Object.entries(controls ?? {}).find(([name]) => name.endsWith(suffix));
for (const f of readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith("motion-report.json"))) {
  const d = JSON.parse(readFileSync(join(dir, String(f)), "utf8"));
  for (const a of d.attempts) {
    const skipped = a.skipped ?? [];
    let ok;
    if (a.story.endsWith("SlidingCatalogue") && a.interaction === "exercise") {
      const choices = Object.entries(a.controls ?? {}).filter(([name]) => name.includes("[fixture-sheet:choice]"));
      const missed = skipped.filter((s) => s.includes("[fixture-sheet:choice]") && / went to /.test(s));
      ok = !a.error && a.incomplete.length === 0 && missed.length === 0 && (a.motion === "reduced" || (choices.length === 14 && choices.every(([, c]) => c.click === 1)));
    } else if (a.story.endsWith("PointerlessClose")) {
      const close = Object.keys(a.controls ?? {}).find((name) => name.endsWith(">div:0>button:1")) ?? "div:0>div:0>div:0>button:1";
      const held = ending(a.controls, ">div:1>button:0");
      const hovers = skipped.filter((s) => s.startsWith(`${close}: its hover `) && s.endsWith(", not to it, so it is not counted"));
      ok = !a.error && a.incomplete.length === 0 && !a.controls?.[close]?.hover && hovers.length === 2 && held?.[1].hover === 2 && (a.interaction === "frequent" || (!a.controls?.[close]?.click && held?.[1].click === 3));
    } else if (a.story.endsWith("MountsClosed") && a.interaction === "exercise") {
      const pre = ending(a.controls, ">pre:0");
      ok = !a.error && a.incomplete.length === 0 && pre?.[1].hover === 2 && pre?.[1].click === 3 && !skipped.some((s) => /pre:0: in a panel hidden until found/.test(s));
    } else if (a.story.endsWith("MovesBeforePress") && a.interaction === "exercise") {
      const zoom = Object.values(a.controls ?? {});
      ok = !a.error && a.incomplete.length === 0 && zoom.length === 1 && zoom[0].hover === 2 && zoom[0].click === 3;
    } else continue;
    if (!ok) bad++;
    console.log(`FIXTURE ${ok ? "ok" : "MISS"} ${a.story} ${a.interaction} ${a.engine} ${a.motion}: controls ${JSON.stringify(a.controls)} skipped ${JSON.stringify(skipped)} incomplete ${JSON.stringify(a.incomplete)} actions ${JSON.stringify(a.actions)} error ${a.error ?? "-"}`);
  }
}
process.exitCode = bad ? 1 : 0;
