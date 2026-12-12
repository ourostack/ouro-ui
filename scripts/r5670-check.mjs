import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
let bad = 0;
for (const f of readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith("motion-report.json"))) {
  const d = JSON.parse(readFileSync(join(dir, String(f)), "utf8"));
  for (const engine of ["chromium", "webkit"]) {
    const attempts = d.attempts.filter((a) => a.engine === engine && a.story === "form/WithErrors");
    const errors = attempts.filter((a) => a.error).map((a) => a.error);
    const exercises = attempts.filter((a) => a.interaction === "exercise" && !a.error);
    const ms = attempts.reduce((sum, a) => sum + (a.ms ?? 0), 0);
    const ok = errors.length === 0 && exercises.length === 2 && exercises.every((a) => a.incomplete.length === 0);
    if (!ok) bad++;
    console.log(`R5670 ${ok ? "ok" : "MISS"} ${engine}: attempts ${attempts.length}, ${(ms / 1000).toFixed(1)} s of attempts; ${attempts.map((a) => `${a.motion} ${a.interaction} ${a.ms ?? "-"} ms ${JSON.stringify(a.actions)}${a.incomplete?.length ? ` incomplete ${JSON.stringify(a.incomplete)}` : ""}`).join("; ")}${errors.length ? ` errors ${JSON.stringify(errors)}` : ""}`);
  }
}
process.exitCode = bad ? 1 : 0;
