// Probe only (#5801): sweeps the HoverBar fixture in Chromium once and prints its attempt.
import { spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const out = mkdtempSync(join(tmpdir(), "probe-hoverbar-"));
spawnSync(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/HoverBar", "--out", out], { stdio: "ignore" });
const report = JSON.parse(readFileSync(join(out, "motion-report.json"), "utf8"));
for (const a of report.attempts.filter((a) => a.interaction === "exercise")) console.log(JSON.stringify({ motion: a.motion, actions: a.actions, controls: a.controls, skipped: a.skipped, incomplete: a.incomplete }));
process.exit(1);
