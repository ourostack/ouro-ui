// Probe only (#5838): sweeps reaction-bar/ImageCatalogue in WebKit once, with no story timeout to speak of, and prints
// where its time went: each control's own visit (hovers, presses, rests, waits) and its keys, its children left out.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const out = mkdtempSync(join(tmpdir(), "probe-timing-"));
spawnSync(process.execPath, ["feel/motion.mts", "--engine", process.env.PROBE_ENGINE ?? "webkit", "--story", "reaction-bar/ImageCatalogue", "--story-timeout", "400", "--out", out], { stdio: "ignore", env: { ...process.env, FEEL_TIMING_FILE: join(out, "timing.jsonl") } });
const report = JSON.parse(readFileSync(join(out, "motion-report.json"), "utf8"));
for (const a of report.attempts) console.log(`attempt ${a.motion} ${a.interaction}: ${a.ms} ms ${a.error ?? ""} ${JSON.stringify(a.actions)}`);
const lines = existsSync(join(out, "timing.jsonl")) ? readFileSync(join(out, "timing.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
for (const motion of ["normal", "reduced"]) {
  const events = lines.filter((e) => e.motion === motion);
  const by = new Map();
  for (const e of events) {
    if (e.ev === "reset") continue;
    const r = by.get(e.target) ?? {};
    r[e.ev] = e.t;
    by.set(e.target, r);
  }
  const kind = (name) => (name.split(">").at(-1).match(/\[([^\]]+)\]/)?.[1] ?? name.split(">").at(-1).replace(/:\d+$/, "")) + (name.includes("⇢") && !name.split("⇢").at(-1).includes("[") ? " (popup)" : "");
  const totals = new Map();
  const rows = [];
  for (const [target, r] of by) {
    if (r.start === undefined || r.end === undefined) continue;
    const children = r.children !== undefined && r.childrenEnd !== undefined ? r.childrenEnd - r.children : 0;
    const keys = r.keys !== undefined ? r.end - r.keys : 0;
    const self = r.end - r.start - children - keys;
    rows.push({ target, self, keys });
    const k = kind(target);
    const t = totals.get(k) ?? { n: 0, self: 0, keys: 0 };
    t.n++; t.self += self; t.keys += keys;
    totals.set(k, t);
  }
  const quick = new Map();
  for (const e of events) {
    if (e.ev === "quick") quick.set(e.target, { start: e.t });
    if (e.ev === "quickEnd" && quick.has(e.target)) quick.get(e.target).end = e.t;
  }
  const quickTotals = new Map();
  for (const [target, q] of quick) {
    if (q.end === undefined) continue;
    const k = kind(target);
    const t = quickTotals.get(k) ?? { n: 0, ms: 0 };
    t.n++; t.ms += q.end - q.start;
    quickTotals.set(k, t);
  }
  for (const [k, t] of quickTotals) console.log(`quick ${k}: ${t.n} controls, ${t.ms} ms with what they opened`);
  const resets = events.filter((e) => e.ev === "reset");
  console.log(`== ${motion}: ${rows.length} controls, ${resets.length} resets (${resets.map((e) => e.target.split(">").at(-1)).join(", ")})`);
  for (const [k, t] of [...totals].sort((a, b) => (b[1].self + b[1].keys) - (a[1].self + a[1].keys))) console.log(`kind ${k}: ${t.n} controls, visit ${t.self} ms, keys ${t.keys} ms`);
  for (const r of rows.sort((a, b) => (b.self + b.keys) - (a.self + a.keys)).slice(0, 12)) console.log(`top ${r.target.slice(-80)}: visit ${r.self} ms, keys ${r.keys} ms`);
}
process.exit(1);
