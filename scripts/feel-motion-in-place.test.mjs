import assert from "node:assert/strict";
import { test } from "node:test";
import { sweep } from "./feel-reach-sweep.mjs";

const extra = (row) => Object.entries(row.controls).find(([name]) => name.includes("[fixture-in-place:extra]"))?.[1];

test("the motion sweep never keys another control that a reopened popup shows under a visited control's name (#6820)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceStandIn"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceStandIn", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    // Plain's key moves it and Extra's does not, so any keyboard motion here is Plain's, credited to Extra.
    assert.equal(row.result.measures.motionKeyboard ?? 0, 0, `${motion}: ${JSON.stringify(row.result.motionDetails)}`);
  }
});

test("the motion sweep returns in place, with no fresh render, to a control whose own press changed its state (#6820)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceOwnState"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceOwnState", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    assert.equal(row.actions.reset, undefined, `${motion}: ${JSON.stringify(row.actions)}`);
  }
});
