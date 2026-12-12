import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
let bad = 0;
for (const f of readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith("motion-report.json"))) {
  const d = JSON.parse(readFileSync(join(dir, String(f)), "utf8"));
  for (const a of d.attempts) {
    if (a.story !== "edit-sheet/Playground" || a.interaction !== "exercise") continue;
    const options = Object.entries(a.controls ?? {}).filter(([name]) => name.includes("[select:option]"));
    const trigger = Object.entries(a.controls ?? {}).find(([name]) => name.endsWith("div[select:trigger]"));
    const ok = !a.error && options.length === 3 && options.every(([, c]) => (c.click ?? 0) >= 1 && (c.hover ?? 0) >= 1);
    if (!ok) bad++;
    console.log(`ES ${ok ? "ok" : "MISS"} ${a.engine} ${a.motion}: options ${options.length} ${JSON.stringify(options.map(([, c]) => c))} trigger ${JSON.stringify(trigger?.[1])} actions ${JSON.stringify(a.actions)} incomplete ${JSON.stringify(a.incomplete)} error ${a.error ?? "-"}`);
  }
}
process.exitCode = bad ? 1 : 0;
