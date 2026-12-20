import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { emptyEngines } from "../feel/motion-findings.mts";
import { scratchDir } from "./scratch.mjs";

const report = (engine, findings = 0) => ({
  versions: [`${engine} 1.0`],
  available: [{ engine, stories: 3 }],
  selected: [{ engine, story: "Button/Default" }],
  attempts: [{ engine, story: "Button/Default" }, { engine, story: "Button/Default" }],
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
  const whole = existsSync(out), partial = existsSync(join(dir, "out.incomplete.json"));
  return { ...result, whole, partial, merged: whole || partial ? JSON.parse(readFileSync(whole ? out : join(dir, "out.incomplete.json"), "utf8")) : undefined };
}
const complete = () => ({ "feel-motion-chromium-1": [report("chromium", 2)], "feel-motion-chromium-2": [report("chromium")], "feel-motion-webkit-1": [report("webkit")], "feel-motion-webkit-2": [report("webkit")] });
const expect = ["--engines", "chromium,webkit", "--shards", "2"];

test("a complete sweep passes even with findings, and an empty shard's report counts as present", () => {
  const empty = { versions: ["webkit 1.0"], available: [{ engine: "webkit", stories: 0 }], selected: [], attempts: [], components: {}, pass: true };
  const r = run({ ...complete(), "feel-motion-webkit-2": [empty] }, expect);
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual([r.whole, r.partial], [true, false]);
  assert.match(r.stdout, /4 shard reports of 4 expected/);
  assert.equal(r.merged.Button.hover.chromium.findings, 2);
});

test("a shard whose report never uploaded fails the sweep and still writes what the others found", () => {
  const shards = complete();
  delete shards["feel-motion-webkit-2"];
  const r = run(shards, expect);
  assert.equal(r.status, 1);
  assert.deepEqual([r.whole, r.partial], [false, true]);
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

test("a flag with no value, an unknown flag, a repeated flag or one of the pair alone is refused", () => {
  const dir = scratchDir("feel-findings-args-");
  for (const args of [["--engines"], ["--shards", "2"], ["--engines", "chromium"], ["--bogus", "1"], ["--engines", "chromium", "--engines", "webkit", "--shards", "2"], ["--engines", "firefox", "--shards", "2"], ["--engines", "chromium", "--shards", "0"]]) {
    const r = spawnSync(process.execPath, ["feel/motion-findings.mts", dir, join(dir, "o.json"), ...args], { encoding: "utf8" });
    assert.notEqual(r.status, 0, args.join(" "));
  }
});

test("a report from a failed discovery, or with an assigned story never attempted, fails; a recorded timeout does not", () => {
  const failed = { available: [{ engine: "webkit", stories: 0 }], components: {}, pass: true };
  let r = run({ ...complete(), "feel-motion-webkit-2": [failed] }, expect);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /webkit-2: no browser version/);
  const bare = { versions: ["webkit 1.0"], available: [{ engine: "webkit", stories: 0 }], components: {}, pass: true };
  r = run({ ...complete(), "feel-motion-webkit-2": [bare] }, expect);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /no selected stories or attempts list/);
  const snapshot = { ...report("webkit"), attempts: [] };
  r = run({ ...complete(), "feel-motion-webkit-2": [snapshot] }, expect);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Button\/Default \(webkit\) was assigned but has no attempt/);
  const timedOut = { ...report("webkit"), attempts: [{ engine: "webkit", story: "Button/Default", error: "story timed out after 60 seconds" }] };
  r = run({ ...complete(), "feel-motion-webkit-2": [timedOut] }, expect);
  assert.equal(r.status, 0, r.stdout);
});

test("a selection that matched no story in an engine is named, and an empty shard of a valid selection is not", () => {
  const shard = (a, b) => ({ available: [{ engine: "chromium", stories: a }, { engine: "webkit", stories: b }] });
  assert.deepEqual(emptyEngines([shard(0, 0), shard(0, 0)]), ["chromium", "webkit"]);
  assert.deepEqual(emptyEngines([shard(3, 3), shard(3, 3)]), []);
  assert.deepEqual(emptyEngines([shard(3, 0)]), ["webkit"]);
});
