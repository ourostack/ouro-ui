// Probe only (#5801): sweeps message/Posts in WebKit once; passes only when every message:action and message:menu made
// every key in both motions, and the guard finds no drop.
import { spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const out = mkdtempSync(join(tmpdir(), "probe-posts-"));
spawnSync(process.execPath, ["feel/motion.mts", "--engine", "webkit", "--story", "message/Posts", "--story-timeout", "120", "--out", out], { stdio: "ignore" });
const report = JSON.parse(readFileSync(join(out, "motion-report.json"), "utf8"));
let bad = 0;
for (const a of report.attempts.filter((a) => a.interaction === "exercise")) {
  const bar = Object.entries(a.controls).filter(([name]) => /button\[message:(action|menu)\]/.test(name));
  const short = bar.filter(([, c]) => !c.Tab || !c.Enter || !c.Space).map(([name]) => name.split(">").slice(-3).join(">"));
  const gone = a.incomplete.filter((entry) => /message:(action|menu)/.test(entry));
  console.log(`${a.motion}: ${bar.length} bar controls, ${short.length} short ${JSON.stringify(short)}, ${a.ms} ms${a.error ? ` error ${a.error}` : ""} incomplete ${JSON.stringify(gone.map((e) => e.split(">").slice(-2).join(">")))}`);
  if (a.error || short.length || gone.length || bar.length === 0) bad++;
}
const check = spawnSync(process.execPath, ["scripts/motion-actions.mjs", "check", join(out, "motion-report.json")], { encoding: "utf8" });
console.log(check.stdout.trim());
process.exit(bad === 0 && check.status === 0 ? 0 : 1);
