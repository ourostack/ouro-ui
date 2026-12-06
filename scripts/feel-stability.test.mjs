import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { engineNames } from "../feel/engines.mts";

const browserEngines = engineNames.filter((engine) => engine !== "wkwebview");

async function sweep(args, work) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["feel/stability.mts", ...args], { env: { ...process.env, OURO_FEEL_WORK: work } });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", (error) => resolve({ status: -1, output: String(error) }));
    child.on("close", (status) => resolve({ status, output }));
  });
}

test("layout stability sweeps the first painted boot and panel inputs in both browser engines", async () => {
  const out = `feel-stability-test-output-${process.pid}`;
  const work = `feel-stability-test-work-${process.pid}`;
  try {
    const run = await sweep(["--all", "--fixtures", "--out", out], work);
    assert.equal(run.status, 1, run.output);
    const report = JSON.parse(readFileSync(join(out, "stability-report.json"), "utf8"));
    assert.equal(report.selected, 14);
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.unsettled, []);
    assert.equal(report.unmeasuredRequired.length, browserEngines.length * 3);
    for (const engine of browserEngines) {
      const delayed = report.runs.filter((r) => r.engine === engine && r.story === "feel-fixture/DelayedFinite");
      assert.deepEqual(delayed.map((r) => r.phase), ["boot", "panel-toggle"]);
      for (const run of delayed) {
        for (const measure of [run.phase === "boot" ? "bootGeometryJumps" : "panelToggleGeometryJumps", "restingOffPixelElements", "subpixelShifts"]) {
          assert.equal(run.result.measures[measure], 0, `${engine} delayed ${run.phase} ${measure}`);
          assert.equal(run.result.unmeasured?.[measure], undefined);
        }
      }
      const unavailable = report.unmeasuredRequired.filter((r) => r.engine === engine);
      assert.equal(unavailable.length, 3);
      assert.ok(unavailable.every((r) => r.story === "feel-fixture/LongFinite" && r.phase === "panel-toggle"));
      assert.match(unavailable.find((r) => r.measure === "panelToggleGeometryJumps").reason, /finite geometry animation/);
      for (const [story, phase, measure] of [
        ["feel-fixture/BootShift", "boot", "bootGeometryJumps"],
        ["feel-fixture/PanelShift", "panel-toggle", "panelToggleGeometryJumps"],
        ["feel-fixture/Split", "split", "splitContentMotion"],
      ]) {
        const found = report.findings.filter((f) => f.engine === engine && f.story === story && f.phase === phase && f.measure === measure);
        assert.ok(found.length, `${engine} ${story} ${measure}`);
        assert.ok(found.every((f) => f.element && f.measurement && f.valuePx > 0 && f.frame > 0 && f.before && f.after));
      }
      assert.deepEqual(report.findings.filter((f) => f.engine === engine && /Stable$/.test(f.story)), []);
      assert.ok(report.runs.some((r) => r.engine === engine && r.story === "feel-fixture/PanelShift" && r.target));
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("layout stability shards the selected stories and rejects malformed shard specifications", async () => {
  const out = `feel-stability-shard-output-${process.pid}`;
  const work = `feel-stability-shard-work-${process.pid}`;
  try {
    const invalid = await sweep(["--shard", "1/2junk"], work);
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.output, /--shard takes/);
    const run = await sweep(["--all", "--fixtures", "--engine", "chromium", "--shard", "2/2", "--out", out], work);
    assert.equal(run.status, 0, run.output);
    const report = JSON.parse(readFileSync(join(out, "stability-report.json"), "utf8"));
    assert.equal(report.selected, 3);
    assert.deepEqual([...new Set(report.runs.map((r) => r.story))], ["feel-fixture/BootStable", "feel-fixture/PanelStable", "feel-fixture/DelayedFinite"]);
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("layout stability measures Composer's horizontal resize edge in both engines", async () => {
  const out = `feel-stability-composer-output-${process.pid}`;
  const work = `feel-stability-composer-work-${process.pid}`;
  try {
    const run = await sweep(["--story", "composer/Resizable", "--story", "composer/WithContext", "--out", out], work);
    assert.equal(run.status, 1, run.output);
    const report = JSON.parse(readFileSync(join(out, "stability-report.json"), "utf8"));
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.unsettled, []);
    for (const engine of browserEngines) {
      for (const story of ["composer/Resizable", "composer/WithContext"]) {
        const split = report.runs.find((r) => r.engine === engine && r.story === story && r.phase === "split");
        assert.ok(split, `${engine} ${story} has a split interaction`);
        for (const measure of ["splitContainerMotion", "splitContentMotion"]) {
          assert.ok(split.result.measures[measure] > 0, `${engine} ${story} ${measure}`);
          assert.ok(split.result.details.some((f) => f.measure === measure && f.after.height !== f.before.height));
        }
      }
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});
