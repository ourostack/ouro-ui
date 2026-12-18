import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { scratchDir } from "./scratch.mjs";

const report = (engine, findings = 0) => ({
  available: [{ engine, stories: 3 }],
  components: { [engine]: { Button: { hover: { findings, unmeasuredStories: 0 } } } },
  pass: findings === 0,
});

function run(shards, args) {
  const dir = scratchDir("feel-findings-");
  for (const [name, reports] of Object.entries(shards)) {
    reports.forEach((r, i) => {
      const sub = join(dir, name, ...(i ? [`again-${i}`] : []));
      mkdirSync(sub, { recursive: true });
      writeFileSync(join(sub, "motion-report.json"), JSON.stringify(r));
    });
  }
  const out = join(dir, "out.json");
  const result = spawnSync(process.execPath, ["feel/motion-findings.mts", dir, out, ...args], { encoding: "utf8" });
  return { ...result, merged: JSON.parse(readFileSync(out, "utf8")) };
}
const complete = () => ({ "feel-motion-chromium-1": [report("chromium", 2)], "feel-motion-chromium-2": [report("chromium")], "feel-motion-webkit-1": [report("webkit")], "feel-motion-webkit-2": [report("webkit")] });
const expect = ["--engines", "chromium,webkit", "--shards", "2"];

test("a complete sweep passes even with findings, and an empty shard's report counts as present", () => {
  const empty = { available: [{ engine: "webkit", stories: 0 }], components: {}, pass: true };
  const r = run({ ...complete(), "feel-motion-webkit-2": [empty] }, expect);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /4 shard reports of 4 expected/);
  assert.equal(r.merged.Button.hover.chromium.findings, 2);
});

test("a shard whose report never uploaded fails the sweep and still writes what the others found", () => {
  const shards = complete();
  delete shards["feel-motion-webkit-2"];
  const r = run(shards, expect);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /feel-motion-webkit-2: no motion-report\.json/);
  assert.equal(r.merged.Button.hover.chromium.findings, 2);
});

test("a duplicate report and a report from the wrong engine fail the sweep", () => {
  const shards = complete();
  shards["feel-motion-chromium-2"] = [report("chromium"), report("chromium")];
  shards["feel-motion-webkit-1"] = [report("chromium")];
  const r = run(shards, expect);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /feel-motion-chromium-2: 2 reports/);
  assert.match(r.stdout, /feel-motion-webkit-1: report covers chromium, expected only webkit/);
});

test("without an expected set the merge keeps its old behaviour", () => {
  const r = run({ "feel-motion-chromium-1": [report("chromium")] }, []);
  assert.equal(r.status, 0);
});
