import assert from "node:assert/strict";
import { test } from "node:test";
import { sweep } from "./feel-reach-sweep.mjs";

test("the motion sweep counts only two presses on a button its second press removes, and names the missing third", { timeout: 300_000 }, async () => {
  const { attempt, run } = await sweep(["RemovesOnSecondPress"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("RemovesOnSecondPress", "exercise", motion);
    const controls = Object.entries(page.controls);
    assert.equal(controls.length, 1, run.output);
    const [target, counts] = controls[0];
    assert.equal(counts.click, 2, JSON.stringify(page));
    assert.equal(page.actions.click, 2, JSON.stringify(page));
    assert.ok(page.skipped?.includes(`${target}: gone after its second press, so it was not pressed again`), JSON.stringify(page));
    assert.ok(!page.skipped?.some((entry) => entry.includes("its press 3")), JSON.stringify(page));
  }
});

test("the motion sweep counts a press on a control absent after aiming that returns before pointerdown", { timeout: 300_000 }, async () => {
  const { attempt, run } = await sweep(["ReturnsBeforePress"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("ReturnsBeforePress", "exercise", motion);
    const controls = Object.values(page.controls);
    assert.equal(controls.length, 1, run.output);
    assert.equal(controls[0].click, 3, JSON.stringify(page));
    assert.equal(controls[0].reversal, 1, JSON.stringify(page));
    assert.equal(page.actions.click, 3, JSON.stringify(page));
    assert.ok(!page.skipped?.some((entry) => entry.includes("its press")), JSON.stringify(page));
    assert.deepEqual(page.incomplete, [], run.output);
  }
});
