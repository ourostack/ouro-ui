// Puts the sweeps' ModelPicker counts into the committed record and leaves every other component's as it is.
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { baselineAndEngines, compareBaselines, format, guard, foldersOf, sources, updated } from "../scripts/motion-actions.mjs";
const path = "feel/motion-actions.json";
const find = (dir) => readdirSync(dir).flatMap((name) => { const p = join(dir, name); return statSync(p).isDirectory() ? find(p) : name === "motion-report.json" ? [JSON.parse(readFileSync(p, "utf8"))] : []; });
const swept = find(process.argv[2]);
const previous = JSON.parse(readFileSync(path, "utf8"));
const mine = (key) => key.startsWith("model-picker/");
const split = (stories, keep) => Object.fromEntries(Object.entries(stories ?? {}).filter(([key]) => mine(key) === keep));
const measured = baselineAndEngines(swept, ["model-picker"], previous);
const byKey = (stories) => Object.fromEntries(Object.keys(stories).sort().map((key) => [key, stories[key]]));
const stories = byKey({ ...split(previous.stories, false), ...split(measured.stories, true) });
const engines = Object.fromEntries([...new Set([...Object.keys(previous.engines ?? {}), ...Object.keys(measured.engines ?? {})])].map((engine) => [engine,
  Object.fromEntries(Object.entries({ ...split(previous.engines?.[engine], false), ...split(measured.engines?.[engine], true) }).sort(([a], [b]) => a.localeCompare(b)))]));
const now = sources();
const reason = `#7549, from probe run ${process.env.GITHUB_RUN_ID} (three sweeps each in chromium and webkit): letting go of a Space that chose a model no longer opens ModelPicker's menu again, so what only that second opening reached is no longer visited, and MoreModels now starts on a model with efforts; only model-picker stories change.`;
const next = updated(previous, stories, reason, new Date().toISOString().slice(0, 10), { ...previous.sources, "model-picker": now["model-picker"] }, previous.seconds, engines);
writeFileSync(path, format(next));
console.log(`reports ${swept.length}; errored attempts ${swept.flatMap((r) => r.attempts ?? []).filter((a) => a.error).length}`);
const left = guard(next, swept, now, foldersOf()).drops;
console.log(`drops left against the new record: ${left.length}`);
console.log(compareBaselines(previous, next, ["model-picker/MoreModels"]).falls.map((f) => `${f.engine} ${f.key}: ${f.action} ${f.before} -> ${f.after}`).join("\n"));
const labels = (record, story) => Object.keys(record.stories[story] ?? {}).filter((c) => /effort|context/.test(c)).length;
for (const key of Object.keys(stories).filter(mine)) console.log(`${key}: effort/context controls ${labels(previous, key)} -> ${labels(next, key)}`);
