import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
let bad = 0;
for (const f of readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith("motion-report.json"))) {
  const d = JSON.parse(readFileSync(join(dir, String(f)), "utf8"));
  for (const a of d.attempts) {
    if (a.interaction !== "exercise") continue;
    const controls = Object.entries(a.controls ?? {});
    let ok, what;
    if (a.story === "composer/WithContext") {
      const tip = controls.find(([n]) => /^div\{\}:\d+>div:0>div:0$|⇢div>div:0>div:0$/.test(n));
      const named = [...(a.skipped ?? []), ...a.incomplete].filter((e) => /div\{\}:\d+>div:0>div:0|⇢div>div:0>div:0/.test(e));
      ok = !!tip;
      what = `tooltip ${tip ? `${tip[0]} ${JSON.stringify(tip[1])}` : "absent"}; entries ${JSON.stringify(named)}`;
    } else if (a.story === "lightbox/Fit") {
      const zoom = controls.find(([n]) => n.endsWith("button[lightbox:zoom]"));
      const named = [...(a.skipped ?? []), ...a.incomplete].filter((e) => e.startsWith(zoom?.[0] ?? "button[lightbox:zoom]") || /button\[lightbox:zoom\]: /.test(e));
      ok = (zoom?.[1].click ?? 0) >= 3;
      what = `zoom ${zoom ? JSON.stringify(zoom[1]) : "absent"}; entries ${JSON.stringify(named)}`;
    } else continue;
    if (!ok) bad++;
    console.log(`W5873 ${ok ? "ok" : "MISS"} ${a.story} ${a.engine} ${a.motion} ms=${a.ms}: ${what}; incomplete ${JSON.stringify(a.incomplete)} error ${a.error ?? "-"}`);
    if (!ok || a.story === "composer/WithContext") for (const line of a.diag ?? []) console.log(`  D ${line.slice(0, 900)}`);
  }
}
process.exit(bad ? 1 : 0);
