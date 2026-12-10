// Probe only (#5820): sweeps sheet/Sides in WebKit once, prints the names its sheets' controls got, and checks the baseline.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const out = mkdtempSync(join(tmpdir(), "probe-sides-"));
spawnSync(process.execPath, ["feel/motion.mts", "--engine", "webkit", "--story", "sheet/Sides", "--story-timeout", "120", "--out", out], { stdio: "ignore" });
const report = JSON.parse(readFileSync(join(out, "motion-report.json"), "utf8"));
for (const a of report.attempts.filter((a) => a.interaction === "exercise")) {
  const names = Object.keys(a.controls).sort();
  console.log(`names ${a.motion}: ${names.length} controls, ${names.filter((n) => /~\d/.test(n)).length} with ~N, set ${createHash("sha1").update(names.join("\n")).digest("hex").slice(0, 10)}`);
}
const check = spawnSync(process.execPath, ["scripts/motion-actions.mjs", "check", join(out, "motion-report.json")], { encoding: "utf8" });
console.log(check.stdout.trim());
process.exit(check.status ?? 1);
