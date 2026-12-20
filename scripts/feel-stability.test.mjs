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
    const run = await sweep(["--all", "--fixtures", "--workers", "2", "--out", out], work);
    assert.equal(run.status, 1, run.output);
    const report = JSON.parse(readFileSync(join(out, "stability-report.json"), "utf8"));
    assert.equal(report.selected, 34);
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
        // Words arriving move what is already drawn: a line after them pushed down, text before them rewrapped, a column lifted.
        ["feel-fixture/StreamPush", "boot", "bootGeometryJumps"],
        ["feel-fixture/StreamRewrap", "boot", "bootGeometryJumps"],
        ["feel-fixture/StreamRise", "boot", "bootGeometryJumps"],
        // A box that moves into the viewport is seen arriving.
        ["feel-fixture/OffscreenShown", "boot", "bootGeometryJumps"],
        // A box on the screen whose end comes into view is seen ending.
        ["feel-fixture/TallEndShown", "boot", "bootGeometryJumps"],
        ["feel-fixture/PanelShift", "panel-toggle", "panelToggleGeometryJumps"],
        ["feel-fixture/Split", "split", "splitContentMotion"],
      ]) {
        const found = report.findings.filter((f) => f.engine === engine && f.story === story && f.phase === phase && f.measure === measure);
        assert.ok(found.length, `${engine} ${story} ${measure}`);
        assert.ok(found.every((f) => f.element && f.measurement && f.valuePx > 0 && f.frame > 0 && f.before && f.after));
      }
      // A boot records when it mounted, when the observer first reported and which frame judged each finding, to read a flake against.
      const shifted = report.runs.find((r) => r.engine === engine && r.story === "feel-fixture/BootShift" && r.phase === "boot");
      assert.ok(shifted.trace.mountMs > 0, `${engine} mount time`);
      assert.equal(typeof shifted.trace.sampledBeforeObserver, "boolean");
      assert.ok(shifted.trace.frames.length > 0 && shifted.trace.frames.every((f) => f.sampleMs >= f.rafMs), `${engine} frames`);
      assert.equal(shifted.trace.findings.length, shifted.result.details.filter((d) => d.phase === "boot").length);
      assert.ok(shifted.trace.findings.every((f) => f.rafMs !== undefined && f.sampleMs >= f.rafMs), `${engine} finding frames`);
      // Boot jumps carry a bounded context from their own comparison; other phases carry none, and the counts are the findings'.
      const withContext = shifted.result.details.filter((d) => d.context);
      assert.ok(withContext.length > 0 && withContext.length <= 8, `${engine} boot context kept`);
      assert.ok(withContext.every((d) => d.phase === "boot" && d.measure === "bootGeometryJumps" && d.context.relation === "current-dom"), `${engine} boot context only`);
      assert.equal(shifted.result.measures.bootGeometryJumps, new Set(shifted.result.details.filter((d) => d.measure === "bootGeometryJumps").map((d) => d.element)).size, `${engine} counts unchanged`);
      assert.ok(report.runs.filter((r) => r.phase !== "boot").every((r) => r.result.details.every((d) => d.context === undefined)), `${engine} no context outside boot`);
      assert.ok(report.runs.filter((r) => r.engine === engine && r.phase !== "boot").every((r) => r.trace === undefined));
      // StreamStable's words arrive at its end and grow the page downward only: the page filling in, not a jump.
      assert.deepEqual(report.findings.filter((f) => f.engine === engine && /Stable$/.test(f.story)), []);
      assert.ok(report.runs.some((r) => r.engine === engine && r.story === "feel-fixture/StreamStable" && r.phase === "boot" && r.result.measures.bootGeometryJumps === 0));
      // A box that changes outside the viewport, before and after, moves where no one sees it.
      assert.deepEqual(report.findings.filter((f) => f.engine === engine && f.story === "feel-fixture/OffscreenHidden"), []);
      assert.ok(report.runs.some((r) => r.engine === engine && r.story === "feel-fixture/OffscreenHidden" && r.phase === "boot" && r.result.measures.bootGeometryJumps === 0));
      // A box on the screen whose end moves only below the viewport, before and after, changes where no one sees it.
      assert.deepEqual(report.findings.filter((f) => f.engine === engine && f.story === "feel-fixture/TallEndHidden"), []);
      assert.ok(report.runs.some((r) => r.engine === engine && r.story === "feel-fixture/TallEndHidden" && r.phase === "boot" && r.result.measures.bootGeometryJumps === 0));
      assert.ok(report.runs.some((r) => r.engine === engine && r.story === "feel-fixture/PanelShift" && r.target));
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("layout stability shards the selected stories and rejects malformed shard specifications", async () => {
  const out = `feel-stability-shard-output-${process.pid}`;
  const out2 = `feel-stability-shard-w2-output-${process.pid}`;
  const work = `feel-stability-shard-work-${process.pid}`;
  try {
    const invalid = await sweep(["--shard", "1/2junk"], work);
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.output, /--shard takes/);
    const badWorkers = await sweep(["--workers", "0"], work);
    assert.notEqual(badWorkers.status, 0);
    assert.match(badWorkers.output, /--workers must be an integer from 1 to 8/);
    const run = await sweep(["--all", "--fixtures", "--engine", "chromium", "--shard", "2/2", "--out", out], work);
    // RingCut, the cut focus ring's fixture, falls in this shard, and an ungated sweep fails on its findings.
    assert.equal(run.status, 1, run.output);
    const report = JSON.parse(readFileSync(join(out, "stability-report.json"), "utf8"));
    assert.deepEqual(report.errors, []);
    assert.equal(report.selected, 8);
    assert.deepEqual([...new Set(report.runs.map((r) => r.story))], ["feel-fixture/BootStable", "feel-fixture/PanelStable", "feel-fixture/DelayedFinite", "feel-fixture/RingCut", "feel-fixture/StreamStable", "feel-fixture/StreamRewrap", "feel-fixture/OffscreenShown", "feel-fixture/TallEndHidden"]);
    // Parallel workers report the exact same stories, phases and findings in deterministic order.
    const parallel = await sweep(["--all", "--fixtures", "--engine", "chromium", "--shard", "2/2", "--workers", "2", "--reuse-build", "--out", out2], work);
    assert.equal(parallel.status, 1, parallel.output);
    const report2 = JSON.parse(readFileSync(join(out2, "stability-report.json"), "utf8"));
    assert.deepEqual(report2.errors, []);
    assert.equal(report2.selected, report.selected);
    assert.deepEqual(report2.runs.map((r) => [r.story, r.phase, r.target]), report.runs.map((r) => [r.story, r.phase, r.target]));
    assert.deepEqual(report2.findings.map((f) => [f.story, f.phase, f.measure, f.element]), report.findings.map((f) => [f.story, f.phase, f.measure, f.element]));
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(out2, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("--gate fails only on findings for the measures it names: a cut focus ring fails it, other findings do not, in both engines", async () => {
  const out = `feel-stability-gate-output-${process.pid}`;
  const work = `feel-stability-gate-work-${process.pid}`;
  // The first sweep builds the pages; the others reuse that build.
  const gate = (stories, reuse = []) => sweep(["--fixtures", ...reuse, ...stories.flatMap((story) => ["--story", `feel-fixture/${story}`]), "--gate", "focusRingDrops", "--out", out], work);
  const read = () => JSON.parse(readFileSync(join(out, "stability-report.json"), "utf8"));
  try {
    // BootShift and the Split resizes have findings of other measures, which an ungated sweep fails on.
    const clean = await gate(["BootShift", "RingWhole"]);
    assert.equal(clean.status, 0, clean.output);
    const passed = read();
    assert.equal(passed.pass, true);
    assert.deepEqual(passed.gated, []);
    assert.ok(passed.findings.some((f) => f.measure === "bootGeometryJumps"), "a finding the gate leaves alone");
    for (const engine of browserEngines) {
      const split = passed.runs.find((r) => r.engine === engine && r.story === "feel-fixture/RingWhole" && r.phase === "split");
      assert.equal(split?.result.measures.focusRingDrops, 0, `${engine} measures the whole ring`);
    }
    assert.match(clean.output, /Ouro Feel gate \(focusRingDrops\): pass/);
    const failing = await gate(["BootShift", "RingCut", "RingWhole"], ["--reuse-build"]);
    assert.equal(failing.status, 1, failing.output);
    const failed = read();
    assert.equal(failed.pass, false);
    assert.ok(failed.gated.length > 0);
    assert.ok(failed.gated.every((f) => f.measure === "focusRingDrops" && f.story === "feel-fixture/RingCut"));
    assert.deepEqual([...new Set(failed.gated.map((f) => f.engine))].sort(), [...browserEngines].sort());
    assert.match(failing.output, /Ouro Feel gate \(focusRingDrops\): fail/);
    // A measure the probe does not know fails the gate: it can never be held to 0.
    const unknown = await sweep(["--fixtures", "--reuse-build", "--story", "feel-fixture/RingWhole", "--engine", "chromium", "--gate", "focusRingDrop", "--out", out], work);
    assert.equal(unknown.status, 1, unknown.output);
    assert.match(unknown.output, /No run reported focusRingDrop, measured or unmeasured/);
    // A measure gated for some story files fails only on those: BootShift's boot jumps fail it when its file is listed.
    const elsewhere = await sweep(["--fixtures", "--reuse-build", "--story", "feel-fixture/BootShift", "--engine", "chromium", "--gate-for", "bootGeometryJumps=composer", "--out", out], work);
    assert.equal(elsewhere.status, 0, elsewhere.output);
    assert.ok(read().findings.some((f) => f.measure === "bootGeometryJumps"), "BootShift's jumps, which the gate leaves alone");
    const listed = await sweep(["--fixtures", "--reuse-build", "--story", "feel-fixture/BootShift", "--engine", "chromium", "--gate-for", "bootGeometryJumps=composer,feel-fixture", "--out", out], work);
    assert.equal(listed.status, 1, listed.output);
    assert.ok(read().gated.length > 0 && read().gated.every((f) => f.measure === "bootGeometryJumps"));
    assert.match(listed.output, /Ouro Feel gate \(bootGeometryJumps\): fail/);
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
    assert.equal(run.status, 0, run.output);
    const report = JSON.parse(readFileSync(join(out, "stability-report.json"), "utf8"));
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.unsettled, []);
    for (const engine of browserEngines) {
      for (const story of ["composer/Resizable", "composer/WithContext"]) {
        const split = report.runs.find((r) => r.engine === engine && r.story === story && r.phase === "split");
        assert.ok(split, `${engine} ${story} has a split interaction`);
        for (const measure of ["splitContainerMotion", "splitContentMotion"]) {
          assert.equal(split.result.measures[measure], 0, `${engine} ${story} ${measure}: the composer's own resize edge is its intended height change`);
          assert.deepEqual(split.result.details.filter((f) => f.measure === measure), []);
        }
      }
      for (const measure of ["transientDisappearances", "textControlCollisions", "postSettleSnaps", "unframedScrollClips"]) {
        assert.deepEqual(
          report.findings.filter((f) => f.engine === engine && f.measure === measure),
          [],
          `${engine} Composer reference stories must have 0 ${measure} findings`,
        );
      }
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});
