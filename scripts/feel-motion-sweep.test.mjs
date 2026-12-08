import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { test } from "node:test";
// The sweep starts Playwright in a child process; route this test to scripts-browser.
import {} from "playwright";
import { scratchDir } from "./scratch.mjs";

test("motion sweep accounts for each story and never treats unobserved measures as a pass", async () => {
  const out = scratchDir("feel-motion-test-");
  try {
    writeFileSync(`${out}/keep.txt`, "keep");
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: scratchDir("feel-motion-work-") } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    assert.equal(run.status, 1, run.output);
    assert.equal(readFileSync(`${out}/keep.txt`, "utf8"), "keep");
    assert.ok(existsSync(`${out}/motion-report.json`), `The sweep did not write its report:\n${run.output}`);
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    assert.equal(report.pass, false);
    assert.equal(report.selected.length, 9);
    assert.equal(report.attempts.filter((a) => a.interaction === "exercise").length, 18);
    assert.ok(report.attempts.every((a) => !a.error), run.output);
    assert.ok(report.attempts.filter((a) => a.story === "feel-fixture/Static").every((a) => a.result && a.actions.click === undefined));
    assert.ok(report.attempts.some((a) => a.story === "feel-fixture/Width" && a.result?.measures.motionProperties > 0), run.output);
    const properties = report.components.chromium["feel-fixture"].motionProperties;
    assert.ok(properties.findings > 0);
    assert.ok(properties.example.story.startsWith("feel-fixture/"));
    assert.ok(properties.example.element);
    for (const [measure, total] of Object.entries(report.totals)) {
      assert.equal(report.components.chromium["feel-fixture"][measure].findings, total.findings);
      assert.equal(report.components.chromium["feel-fixture"][measure].unmeasuredStories, report.unmeasuredStories[measure]);
    }
    assert.match(readFileSync(`${out}/motion-report.md`, "utf8"), /Stories not proven/);
    const drag = report.attempts.find((a) => a.story === "feel-fixture/Drag" && a.interaction === "gesture" && a.motion === "normal");
    assert.equal(drag.result.unmeasured?.motionGesture, undefined, run.output);
    assert.equal(drag.result.unmeasured?.motionInterruption, undefined, run.output);
    assert.equal(drag.actions.drag, 2, run.output);
    assert.equal(drag.result.measures.motionSettleJumps, 0, run.output);
    // A drag let go that springs back is clean; one that jumps back is a finding, and with reduced motion neither is judged.
    const settle = (story, motion) => report.attempts.find((a) => a.story === story && a.interaction === "gesture" && a.motion === motion);
    const sprung = settle("feel-fixture/SettleSpring", "normal");
    assert.equal(sprung.result.measures.motionSettleJumps, 0, run.output);
    assert.equal(sprung.result.unmeasured?.motionSettleJumps, undefined, run.output);
    assert.ok(settle("feel-fixture/SettleJump", "normal").result.measures.motionSettleJumps > 0, run.output);
    for (const story of ["feel-fixture/SettleSpring", "feel-fixture/SettleJump"]) {
      assert.equal(settle(story, "reduced").result.measures.motionSettleJumps, undefined, run.output);
      assert.equal(settle(story, "reduced").result.unmeasured?.motionSettleJumps, undefined, run.output);
    }
    assert.ok(report.components.chromium["feel-fixture"].motionSettleJumps.findings > 0, run.output);
    assert.ok(report.totals.motionSettleJumps.notApplicable > 0, run.output);
    for (const motion of ["normal", "reduced"]) {
      const menu = report.attempts.find((a) => a.story === "feel-fixture/Menu" && a.interaction === "exercise" && a.motion === motion);
      assert.ok(menu.actions.hover >= 4, run.output);
      assert.ok(menu.actions.click >= 6, run.output);
      assert.ok(menu.actions.reversal >= 2, run.output);
      assert.ok(menu.actions.Tab && menu.actions.Enter && menu.actions.Space, run.output);
      assert.ok(menu.actions.ArrowDown && menu.actions.typing, run.output);
      assert.equal(menu.result.unmeasured?.motionKeyboard, undefined, run.output);
      assert.ok(!report.attempts.some((a) => a.story === "feel-fixture/Menu" && a.interaction === "gesture" && a.motion === motion), run.output);
      assert.equal(menu.result.measures.motionGesture, 0, run.output);
      assert.equal(menu.result.measures.motionInterruption, 0, run.output);
      const frequent = report.attempts.find((a) => a.story === "feel-fixture/Menu" && a.interaction === "frequent" && a.motion === motion);
      assert.ok(frequent.actions.hover >= 2 && frequent.actions.menu >= 2, run.output);
    }
    assert.ok(report.attempts.some((a) => a.story === "feel-fixture/ReducedTransform" && a.motion === "reduced" && a.result?.measures.motionReduced > 0), run.output);
    assert.ok(report.incomplete > 0);
    assert.ok(report.totals.motionKeyboard.notApplicable > 0);
    assert.ok(report.totals.motionReduced.notApplicable > 0);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("--gate fails the motion sweep only on findings for the measures it names: a settle that jumps fails it, other findings do not", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-gate-");
  const work = scratchDir("feel-motion-gate-work-");
  const sweep = (args) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", ...args, "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, output }));
  });
  const read = () => JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
  try {
    // Width animates a property a motion must not, which an ungated sweep fails on; the gate leaves it alone.
    const clean = await sweep(["--story", "feel-fixture/SettleSpring", "--story", "feel-fixture/Width", "--gate", "motionSettleJumps"]);
    assert.equal(clean.status, 0, clean.output);
    const passed = read();
    assert.equal(passed.pass, true);
    assert.equal(passed.gated, 0);
    assert.ok(passed.totals.motionProperties.findings > 0, "a finding the gate leaves alone");
    assert.match(clean.output, /Ouro Feel motion gate \(motionSettleJumps\): pass/);
    const failing = await sweep(["--story", "feel-fixture/SettleJump", "--gate", "motionSettleJumps"]);
    assert.equal(failing.status, 1, failing.output);
    assert.equal(read().pass, false);
    assert.ok(read().gated > 0);
    assert.match(failing.output, /Ouro Feel motion gate \(motionSettleJumps\): fail/);
    assert.match(failing.output, /feel-fixture\/SettleJump normal gesture.*motionSettleJumps = [1-9]/);
    // A name that is no motion measure fails the gate: it can never be held to 0.
    const unknown = await sweep(["--story", "feel-fixture/Static", "--gate", "motionSettleJump"]);
    assert.equal(unknown.status, 1, unknown.output);
    assert.match(unknown.output, /- motionSettleJump is not a motion measure\./);
    // A component none of whose stories is proven fails it: here a story that stalls until the sweep abandons it.
    const stalled = await sweep(["--story", "feel-timeout-fixture/StalledFrame", "--story", "feel-fixture/Static", "--story-timeout", "8", "--gate", "motionSettleJumps"]);
    assert.equal(stalled.status, 1, stalled.output);
    assert.deepEqual(read().unproven.map(({ component, stories, unproven }) => [component, stories, unproven]), [["feel-timeout-fixture", 1, 1]]);
    assert.match(stalled.output, /- chromium feel-timeout-fixture: none of its 1 stories is proven/);
    assert.match(stalled.output, /\| chromium \| feel-timeout-fixture \| 1 \| 1 \|/);
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});
