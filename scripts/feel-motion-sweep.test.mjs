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
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--out", out]);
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
    assert.equal(report.selected.length, 7);
    assert.equal(report.attempts.filter((a) => a.interaction === "exercise").length, 14);
    assert.ok(report.attempts.every((a) => !a.error), run.output);
    assert.ok(report.attempts.filter((a) => a.story === "feel-fixture/Static").every((a) => a.result && a.actions.click === undefined));
    assert.ok(report.attempts.some((a) => a.story === "feel-fixture/Width" && a.result?.measures.motionProperties > 0), run.output);
    const properties = report.components.chromium["feel-fixture"].motionProperties;
    assert.ok(properties.findings > 0);
    assert.ok(properties.unmeasuredStories > 0);
    assert.ok(properties.example.story.startsWith("feel-fixture/"));
    assert.ok(properties.example.element);
    assert.ok(report.components.chromium["feel-fixture"].motionScripted.unmeasuredStories > 0);
    assert.equal(report.unmeasuredStories.motionScripted, 7);
    for (const [measure, total] of Object.entries(report.totals)) {
      assert.equal(report.components.chromium["feel-fixture"][measure].findings, total.findings);
      assert.equal(report.components.chromium["feel-fixture"][measure].unmeasuredStories, report.unmeasuredStories[measure]);
    }
    assert.match(readFileSync(`${out}/motion-report.md`, "utf8"), /Stories not proven/);
    assert.ok(report.totals.motionGesture.unmeasured > 0);
    assert.ok(report.totals.motionInterruption.unmeasured > 0);
    const drag = report.attempts.find((a) => a.story === "feel-fixture/Drag" && a.interaction === "gesture" && a.motion === "normal");
    assert.equal(drag.result.unmeasured?.motionGesture, undefined, run.output);
    assert.equal(drag.result.unmeasured?.motionInterruption, undefined, run.output);
    for (const motion of ["normal", "reduced"]) {
      const menu = report.attempts.find((a) => a.story === "feel-fixture/Menu" && a.interaction === "exercise" && a.motion === motion);
      assert.ok(menu.actions.hover >= 4, run.output);
      assert.ok(menu.actions.click >= 6, run.output);
      assert.ok(menu.actions.reversal >= 2, run.output);
      assert.ok(menu.actions.Tab && menu.actions.Enter && menu.actions.Space, run.output);
      assert.ok(menu.actions.ArrowDown && menu.actions.typing, run.output);
      assert.equal(menu.result.unmeasured?.motionKeyboard, undefined, run.output);
      assert.ok(report.attempts.some((a) => a.story === "feel-fixture/Menu" && a.interaction === "gesture" && a.motion === motion), run.output);
      const range = report.attempts.find((a) => a.story === "feel-fixture/Menu" && a.interaction === "gesture" && a.motion === motion);
      assert.equal(range.result, undefined);
      assert.ok(range.incomplete.some((reason) => reason.includes("native range thumb")), run.output);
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
