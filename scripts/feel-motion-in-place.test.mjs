import assert from "node:assert/strict";
import { test } from "node:test";
import { sweep } from "./feel-reach-sweep.mjs";

const extra = (row) => Object.entries(row.controls).find(([name]) => name.includes("[fixture-in-place:extra]"))?.[1];

test("the motion sweep finishes the way before it keys a control that a reopened popup shows under a visited control's name (#6820)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceStandIn"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceStandIn", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    // Plain's key moves it and Extra's does not, so any keyboard motion here is Plain's, credited to Extra.
    assert.equal(row.result.measures.motionKeyboard, 0, `${motion}: ${JSON.stringify(row.result.motionDetails)}`);
  }
});

test("the motion sweep returns in place, with no fresh render, to a control whose own press changed its words (#6820)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceOwnState"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceOwnState", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    assert.equal(row.actions.reset, undefined, `${motion}: ${JSON.stringify(row.actions)}`);
  }
});

test("the motion sweep does not key the control a sibling's press put in place of one whose own press changed its words (#6820)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceSwap"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceSwap", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    // Only Plain moves on a key, and the control visited here is Pin.
    assert.equal(row.result.measures.motionKeyboard, 0, `${motion}: ${JSON.stringify(row.result.motionDetails)}`);
    // The popup reopened on this same button saying Unpin, so the record must not say that another control was there.
    const steps = (row.replayFailures ?? []).filter(({ target }) => target.includes("[fixture-in-place:extra]")).flatMap((failure) => failure.steps);
    assert.ok(steps.length > 0, JSON.stringify(row.replayFailures));
    for (const step of steps) assert.equal(step.reason, "what holds its name says something other than what the sweep last recorded for it", JSON.stringify(steps));
  }
});

test("the motion sweep returns in place, part of the way there, to a toggle that keeps its words after its own press (#6820)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceSteady"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceSteady", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    assert.equal(row.actions.reset, undefined, `${motion}: ${JSON.stringify(row.actions)}`);
  }
});

test("the motion sweep keys the control its pointer reached, when another held that name as it was found (#6820)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlacePassing"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlacePassing", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    // The popup reopens on the day the pointer chose, so its keys need no fresh render.
    assert.equal(row.actions.reset, undefined, `${motion}: ${JSON.stringify(row.actions)}`);
  }
});

// Plain shrinks on its own key and Extra does not, so any keyboard motion credited here is Plain's.
for (const [story, how] of [
  ["InPlaceOneStep", "one press away"],
  ["InPlaceIcons", "one press away, both drawn as icons without a label"],
  ["InPlaceInline", "in a block that nothing marks as a popup"],
]) {
  test(`the motion sweep keys no other control under a pressed control's name, ${how} (#7577)`, { timeout: 300_000 }, async () => {
    const { run, attempt } = await sweep([story]);
    for (const motion of ["normal", "reduced"]) {
      const row = attempt(story, "exercise", motion);
      assert.ok(extra(row)?.click, `${motion}: ${JSON.stringify(row.controls)}`);
      assert.equal(row.result.measures.motionKeyboard, 0, `${motion}: ${JSON.stringify(row.result.motionDetails)}`);
      // Extra shows only after Restore, which is not on its way, so its keys go untried, and the attempt says so.
      for (const key of ["Tab", "Enter", "Space"]) {
        assert.ok(extra(row)[key] || row.incomplete.some((entry) => entry.includes(`[fixture-in-place:extra]:`) && entry.includes(`gone before ${key}, as what holds its name says something other`)), `${motion} ${key}: ${JSON.stringify(row.incomplete)}\n${run.output}`);
      }
    }
  });
}

test("the motion sweep keys the same control when the last press of its way brings up another (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceLate"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceLate", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    assert.equal(row.result.measures.motionKeyboard, 0, `${motion}: ${JSON.stringify(row.result.motionDetails)}`);
  }
});

test("the motion sweep knows a control by the words its own press gave it as its popup faded, where a fresh page cannot show it (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceOnce"], ["--modes", "normal"]);
  const row = attempt("InPlaceOnce", "exercise", "normal");
  assert.deepEqual(row.incomplete, [], run.output);
  const counts = extra(row);
  assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, JSON.stringify(row.controls));
  assert.equal(row.actions.reset, undefined, JSON.stringify(row.actions));
});

test("the motion sweep keys a control whose press gives it back the words it was found with (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceTurning"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceTurning", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
  }
});

test("the Feel gate's summary names each control the sweep listed but could not try (#7577)", { timeout: 300_000 }, async () => {
  const { run } = await sweep(["InPlaceOneStep", "PlayFails"], ["--gate", "motionReduced"]);
  const listed = run.output.split("### Controls the sweep listed but could not fully try")[1] ?? "";
  assert.match(listed, /^- chromium feel-reach-fixture\/InPlaceOneStep normal exercise: `[^`]*\[fixture-in-place:extra\][^`]*`: gone before Tab/m, run.output);
  // A story whose play function failed is no control.
  assert.doesNotMatch(listed, /play function/, run.output);
});
