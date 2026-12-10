// Probe only (#5712): sweeps lightbox/Fit in WebKit once and fails when a thumbnail lost a key or is incomplete.
import { spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const out = mkdtempSync(join(tmpdir(), "probe-lightbox-"));
const run = spawnSync(process.execPath, ["feel/motion.mts", "--engine", "webkit", "--story", "lightbox/Fit", "--story-timeout", "120", "--out", out], { stdio: "inherit" });
const report = JSON.parse(readFileSync(join(out, "motion-report.json"), "utf8"));
let bad = 0;
for (const attempt of report.attempts.filter((a) => a.story === "lightbox/Fit" && a.interaction === "exercise")) {
  const thumbs = Object.entries(attempt.controls).filter(([name]) => name.includes("button[lightbox:thumbnail]"));
  const short = thumbs.filter(([, counts]) => !counts.Tab || !counts.Enter || !counts.Space).map(([name, counts]) => `${name.slice(-45)} ${JSON.stringify(counts)}`);
  const incomplete = attempt.incomplete.filter((entry) => entry.includes("lightbox:thumbnail"));
  console.log(`${attempt.motion}: ${thumbs.length} thumbnails, short ${JSON.stringify(short)}, incomplete ${JSON.stringify(incomplete)}, resets ${attempt.actions.reset ?? 0}`);
  if (thumbs.length < 4 || short.length || incomplete.length) bad++;
}
process.exit(run.status === 0 && bad === 0 ? 0 : 1);
