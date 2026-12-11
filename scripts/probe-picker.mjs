// Probe only (#5838): sweeps model-picker/Playground and model-picker/InComposer in WebKit once, and passes only when no
// attempt left a model picker option incomplete.
import { spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const out = mkdtempSync(join(tmpdir(), "probe-picker-"));
spawnSync(process.execPath, ["feel/motion.mts", "--engine", "webkit", "--story", "model-picker/Playground", "--story", "model-picker/InComposer", "--story-timeout", "120", "--out", out], { stdio: "ignore" });
const report = JSON.parse(readFileSync(join(out, "motion-report.json"), "utf8"));
let bad = 0;
for (const a of report.attempts) {
  const missed = (a.incomplete ?? []).filter((entry) => entry.includes("model-picker:option"));
  const pressed = Object.entries(a.controls ?? {}).filter(([name]) => name.includes("model-picker:option")).length;
  console.log(`${a.story} ${a.motion} ${a.interaction}: ${pressed} options counted${a.error ? ` error ${a.error}` : ""}${missed.length ? ` INCOMPLETE ${missed.join(" | ")}` : ""}`);
  bad += missed.length + (a.error ? 1 : 0);
}
process.exit(bad === 0 ? 0 : 1);
