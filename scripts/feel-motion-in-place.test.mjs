import assert from "node:assert/strict";
import { test } from "node:test";
import { sweep } from "./feel-reach-sweep.mjs";

test("the motion sweep returns to the recorded control in place, including one whose own press changes its state", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceStandIn", "InPlaceOwnState", "StandInBeforeVisit"]);
  for (const motion of ["normal", "reduced"]) {
    const standIn = attempt("InPlaceStandIn", "exercise", motion);
    assert.deepEqual(standIn.incomplete, [], run.output);
    assert.equal(standIn.result.measures.motionKeyboard, 0, JSON.stringify(standIn, null, 2));
    const extra = Object.entries(standIn.controls).find(([name]) => name.includes("[fixture-sibling:extra]"));
    assert.ok(extra && extra[1].click && extra[1].Tab && extra[1].Enter && extra[1].Space, JSON.stringify(standIn.controls));
    const own = attempt("InPlaceOwnState", "exercise", motion);
    assert.deepEqual(own.incomplete, [], run.output);
    assert.equal(own.actions.reset, undefined, JSON.stringify(own.actions));
    const control = Object.entries(own.controls).find(([name]) => name.includes("[fixture-sibling:extra]"));
    assert.ok(control && control[1].Tab && control[1].Enter && control[1].Space, JSON.stringify(own.controls));
    const before = attempt("StandInBeforeVisit", "exercise", motion);
    assert.deepEqual(before.incomplete, [], run.output);
    assert.equal(before.result.measures.motionKeyboard, 0, JSON.stringify(before, null, 2));
    assert.ok(before.actions.reset >= 1, JSON.stringify(before.actions));
    assert.deepEqual(Object.values(before.controls).map((counts) => [counts.Tab, counts.Enter, counts.Space]), [[1, 1, 1], [1, 1, 1]], JSON.stringify(before.controls));
  }
});

test("the motion sweep keeps a parent control's identity when a hover adds its child control", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["HoverBar"]);
  for (const motion of ["normal", "reduced"]) {
    const bar = attempt("HoverBar", "exercise", motion);
    assert.deepEqual(bar.incomplete, [], run.output);
    assert.equal(bar.actions.reset, undefined, JSON.stringify(bar.actions));
    const children = Object.entries(bar.controls).filter(([name]) => name.endsWith(">button:0"));
    assert.ok(children.length > 0 && children.every(([, counts]) => counts.Tab && counts.Enter && counts.Space), JSON.stringify(bar.controls));
  }
});
