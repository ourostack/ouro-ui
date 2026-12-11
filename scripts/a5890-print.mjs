import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
for (const f of readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith("motion-report.json"))) {
  const d = JSON.parse(readFileSync(join(dir, String(f)), "utf8"));
  for (const a of d.attempts) {
    if (a.interaction !== "exercise") continue;
    const capped = Object.entries(a.controls ?? {}).filter(([n]) => /div:1[2-9]>/.test(n)).map(([n, c]) => `${n.split(">")[5]}=${JSON.stringify(c)}`);
    const named = (a.skipped ?? []).filter((e) => e.includes("alike to the 3")).map((e) => e.split(">")[5]);
    console.log(`LONGLIST ${a.engine} ${a.motion}: capped pressed [${capped.join(" ")}] named [${named.join(" ")}] incomplete ${a.incomplete.length} error ${a.error ?? "-"} ms ${a.ms}`);
  }
}
