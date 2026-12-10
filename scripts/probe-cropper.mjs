// Probe only (#5712): sweeps image-cropper's stories in Chromium once and fails when a dialog's close was taken for a
// visually hidden control.
import { spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const out = mkdtempSync(join(tmpdir(), "probe-cropper-"));
spawnSync(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--story", "image-cropper", "--story-timeout", "120", "--out", out], { stdio: "ignore" });
const report = JSON.parse(readFileSync(join(out, "motion-report.json"), "utf8"));
let bad = 0;
for (const attempt of report.attempts.filter((a) => a.interaction === "exercise")) {
  const hidden = (attempt.skipped ?? []).filter((entry) => entry.includes("dialog:close") && entry.includes("visually hidden"));
  const close = Object.entries(attempt.controls).find(([name]) => name.endsWith("button[dialog:close]"))?.[1];
  console.log(`${attempt.story} ${attempt.motion}: close ${JSON.stringify(close)}${hidden.length ? " VISUALLY HIDDEN" : ""}`);
  if (hidden.length) bad++;
}
process.exit(bad === 0 ? 0 : 1);
