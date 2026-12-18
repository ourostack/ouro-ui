import { strict as assert } from "node:assert";
import { test } from "node:test";
import { addMeasureCounts, measureCounts, observedProblems } from "./layout-sweep-record.ts";

test("the layout sweep counts findings even when their measure is unmeasured", () => {
  assert.equal(observedProblems({ measures: {}, details: [{ measure: "invisibleSeparators" }] }), 1);
  assert.equal(observedProblems({ measures: { clippedTextLines: 2 }, details: [{ measure: "clippedTextLines" }, { measure: "clippedTextLines" }] }), 2);
  assert.equal(observedProblems({ measures: { clippedTextLines: 1 }, details: [] }), 1);
  assert.equal(observedProblems({ measures: { clippedTextLines: 0 }, details: [] }), 0);
  assert.equal(observedProblems({ measures: { clippedTextLines: 3 }, details: [{ measure: "clippedTextLines" }] }), 3);
});

test("the sweep retains counts for measured and unmeasured findings independently", () => {
  const total = {};
  addMeasureCounts(total, measureCounts({
    measures: { clippedTextLines: 2 },
    unmeasured: { invisibleSeparators: "paint unknown" },
    details: [{ measure: "invisibleSeparators" }, { measure: "clippedTextLines" }],
  }));
  addMeasureCounts(total, measureCounts({ measures: { invisibleSeparators: 0 }, details: [] }));
  assert.deepEqual(total, {
    clippedTextLines: { measured: 1, unmeasured: 0, notApplicable: 0, findings: 2 },
    invisibleSeparators: { measured: 1, unmeasured: 1, notApplicable: 0, findings: 1 },
  });
});

test("a measure not attempted in this phase is not mistaken for missing evidence", () => {
  assert.deepEqual(measureCounts({
    measures: {},
    unmeasured: { stuckSeparatorHover: "no completed separator drag", invisibleSeparators: "paint unknown" },
    details: [{ measure: "invisibleSeparators" }],
  }, { stuckSeparatorHover: "this is not a drag phase" }), {
    stuckSeparatorHover: { measured: 0, unmeasured: 0, notApplicable: 1, findings: 0 },
    invisibleSeparators: { measured: 0, unmeasured: 1, notApplicable: 0, findings: 1 },
  });
});
