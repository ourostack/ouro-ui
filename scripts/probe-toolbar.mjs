// Probe only (#5809): sweeps toolbar/Playground in WebKit once and prints each control's hovers in both motions.
import { spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const out = mkdtempSync(join(tmpdir(), "probe-toolbar-"));
spawnSync(process.execPath, ["feel/motion.mts", "--engine", "webkit", "--story", "toolbar/Playground", "--story-timeout", "120", "--out", out], { stdio: "ignore" });
const report = JSON.parse(readFileSync(join(out, "motion-report.json"), "utf8"));
const lines = report.attempts.filter((a) => a.interaction === "exercise").map((a) =>
  `${a.motion}: ${Object.entries(a.controls).filter(([name]) => /button\[toolbar:/.test(name)).map(([name, counts]) => `${name.split(">").at(-1)}=${counts.hover}`).join(" ")}`);
for (const line of lines) console.log(line);
// Passes only when both motions were swept and every toolbar control made 3 hovers.
process.exit(lines.length === 2 && lines.every((line) => /=\d/.test(line) && !/=(?!3\b)\d+/.test(line)) ? 0 : 1);
