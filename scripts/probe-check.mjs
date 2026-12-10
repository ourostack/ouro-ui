// Probe only (#5712): sweeps the stories named in PROBE_STORIES in PROBE_ENGINE once, prints each toolbar control's hovers,
// and passes only when the guard finds no drop against feel/motion-actions.json.
import { spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const out = mkdtempSync(join(tmpdir(), "probe-check-"));
const stories = process.env.PROBE_STORIES.split(" ").flatMap((story) => ["--story", story]);
spawnSync(process.execPath, ["feel/motion.mts", "--engine", process.env.PROBE_ENGINE, ...stories, "--story-timeout", "120", "--out", out], { stdio: "ignore" });
const report = JSON.parse(readFileSync(join(out, "motion-report.json"), "utf8"));
for (const a of report.attempts.filter((a) => a.interaction === "exercise")) {
  const hovers = Object.entries(a.controls).filter(([name]) => /button\[toolbar:/.test(name)).map(([name, counts]) => `${name.split(">").at(-1)}=${counts.hover}`);
  if (hovers.length) console.log(`${a.story} ${a.motion}: ${hovers.join(" ")}`);
}
const check = spawnSync(process.execPath, ["scripts/motion-actions.mjs", "check", join(out, "motion-report.json")], { encoding: "utf8" });
console.log(check.stdout.trim());
process.exit(check.status ?? 1);
