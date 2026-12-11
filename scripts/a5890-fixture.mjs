import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
let bad = 0;
for (const f of readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith("motion-report.json"))) {
  const d = JSON.parse(readFileSync(join(dir, String(f)), "utf8"));
  for (const a of d.attempts) {
    if (!a.story.endsWith("GrowsIn") || a.interaction !== "exercise") continue;
    const added = (a.skipped ?? []).filter((e) => e.includes("[fixture-list:box]") && e.includes("alike to the 3"));
    const pressed = Object.values(a.controls ?? {}).filter((c) => c.click === 1 && !c.hover).length;
    const ok = added.length === 3 && (a.motion === "reduced" || pressed === 3) && a.incomplete.length === 0 && !a.error;
    if (!ok) bad++;
    console.log(`FIXTURE ${ok ? "ok" : "MISSING"} ${a.engine} ${a.motion}: rows named ${added.length}/3, pressed once ${pressed}, incomplete ${JSON.stringify(a.incomplete)} error ${a.error ?? "-"}`);
    if (!ok) console.log(`  controls ${JSON.stringify(a.controls)}`);
  }
}
process.exit(bad ? 1 : 0);
