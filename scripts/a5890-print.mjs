import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
const files = readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith("motion-report.json"));
for (const f of files) {
  const d = JSON.parse(readFileSync(join(dir, String(f)), "utf8"));
  for (const a of d.attempts ?? d) {
    if (a.interaction !== "exercise") continue;
    console.log(`SWEEP ${a.story} ${a.engine} ${a.motion}: error ${a.error ?? "-"} incomplete ${JSON.stringify(a.incomplete)}`);
    for (const [n, c] of Object.entries(a.controls ?? {})) console.log(`  C ${n.split(">").slice(-4).join(">")} ${JSON.stringify(c)}`);
    for (const s of a.skipped ?? []) console.log(`  S ${s.slice(-140)}`);
    for (const s of a.diag ?? []) console.log(`  D ${s}`);
  }
}
