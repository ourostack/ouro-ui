// Probe only (#5838): sweeps tool-call-group/InAConversation in both engines and passes only when no attempt left its code block incomplete.
import { spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const out = mkdtempSync(join(tmpdir(), "probe-codeblock-"));
spawnSync(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--engine", "webkit", "--story", "tool-call-group/InAConversation", "--story-timeout", "120", "--out", out], { stdio: "ignore" });
const report = JSON.parse(readFileSync(join(out, "motion-report.json"), "utf8"));
let bad = 0;
for (const a of report.attempts) {
  const missed = (a.incomplete ?? []).filter((entry) => entry.includes("code-block:code"));
  console.log(`${a.engine} ${a.story} ${a.motion} ${a.interaction}: ${Object.keys(a.controls ?? {}).filter((n) => n.includes("code-block:code")).length} code blocks${missed.length ? ` INCOMPLETE ${missed.join(" | ").slice(0, 400)}` : ""}`);
  bad += missed.length;
}
process.exit(bad === 0 ? 0 : 1);
