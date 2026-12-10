import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
const files = readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith("motion-report.json"));
for (const f of files) {
  const d = JSON.parse(readFileSync(join(dir, String(f)), "utf8"));
  for (const a of d.attempts ?? d) {
    if (!String(a.story).includes("MoveRowsIntoSections") || a.interaction !== "exercise") continue;
    const short = (s) => s.replaceAll("div:0>div:0>div:0>ul:0>", "").replaceAll("button[conversation-list:section]:0", "H").replaceAll("button[conversation-list:row]:0", "R");
    const counts = Object.entries(a.controls ?? {}).map(([n, c]) => `${short(n)}=${["hover","click","reversal","Tab","Enter","Space"].map((k) => c[k] ?? 0).join(".")}`).join(" ");
    console.log(`SWEEP ${a.engine} ${a.motion}: incomplete ${a.incomplete.length} ${a.incomplete.map(short).join(" | ")} :: ${counts}`);
  }
}
process.exit(1);
