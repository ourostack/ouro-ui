import assert from "node:assert/strict";
import { test } from "node:test";
import { carryCensus } from "./census.mjs";

const censusOf = (controls, project = "mobile-chrome") => ({ [project]: { recipes: { filters: controls } } });
const censusText = (controls, project = "mobile-chrome") => `${JSON.stringify(censusOf(controls, project), null, 2)}\n`;
const runOf = (controls, project = "mobile-chrome") => ({
  census: { $expected: { $projects: [project], recipes: ["filters"] }, ...censusOf(controls, project) },
  run: { id: 42, url: "https://github.com/o/r/actions/runs/42" },
});

const BASE_CONTROLS = [
  { identity: 'button "Categories" [combobox/trigger] in main', count: 1 },
  { identity: 'button "Clear" [combobox/clear] in main', count: 1 },
  { identity: 'button "Save" [-/-] in main', count: 1 },
];

test("carryCensus auto-carries a same-role accessible-name change on an Ouro control", () => {
  const renamed = [
    { identity: 'button "Categories" [combobox/trigger] in main', count: 1 },
    { identity: 'button "Clear all selections" [combobox/clear] in main', count: 1 },
    { identity: 'button "Save" [-/-] in main', count: 1 },
  ];
  const carried = carryCensus({ base: censusText(BASE_CONTROLS), actual: runOf(renamed), branch: null });
  assert.deepEqual(JSON.parse(carried.file), censusOf(renamed));
  assert.match(carried.note, /records the Ouro controls this release changed.*`mobile-chrome \/ recipes \/ filters`/);
  // Preserves that same-role baseline while the next commit's census is still pending.
  const kept = carryCensus({ base: censusText(BASE_CONTROLS), actual: null, branch: carried.file });
  assert.equal(kept.file, carried.file);
  assert.equal(kept.note, null);
});

test("carryCensus refuses an ARIA role change on an Ouro control in the actual path, naming the state", () => {
  const reRoled = [
    { identity: 'combobox "Categories" [combobox/trigger] in main', count: 1 },
    { identity: 'button "Clear" [combobox/clear] in main', count: 1 },
    { identity: 'button "Save" [-/-] in main', count: 1 },
  ];
  const result = carryCensus({ base: censusText(BASE_CONTROLS), actual: runOf(reRoled), branch: null });
  assert.equal(result.file, null);
  assert.match(result.note, /ARIA role/i);
  assert.match(result.note, /`mobile-chrome \/ recipes \/ filters`/);
  assert.match(result.note, /\[combobox\/trigger\]: button → combobox/);
  assert.match(result.note, /census:update/);
});

test("carryCensus refuses a mixed same-role rename and ARIA role change (spoonjoy-v2#1074)", () => {
  const mixed = [
    { identity: 'combobox "Categories" [combobox/trigger] in main', count: 1 },
    { identity: 'button "Clear all selections" [combobox/clear] in main', count: 1 },
    { identity: 'button "Save" [-/-] in main', count: 1 },
  ];
  const result = carryCensus({ base: censusText(BASE_CONTROLS), actual: runOf(mixed), branch: null });
  assert.equal(result.file, null);
  assert.match(result.note, /ARIA role/i);
  assert.match(result.note, /`mobile-chrome \/ recipes \/ filters`/);
  assert.match(result.note, /\[combobox\/trigger\]: button → combobox/);
});

test("carryCensus drops an existing branch baseline carrying an ARIA role change when actual is absent", () => {
  const branchWithRoleShift = censusText([
    { identity: 'combobox "Categories" [combobox/trigger] in main', count: 1 },
    { identity: 'button "Clear all selections" [combobox/clear] in main', count: 1 },
    { identity: 'button "Save" [-/-] in main', count: 1 },
  ]);
  const result = carryCensus({ base: censusText(BASE_CONTROLS), actual: null, branch: branchWithRoleShift });
  assert.deepEqual(result, { file: null, note: null });
});

test("carryCensus catches recounted, expanded-role-set, and cross-part ARIA role shifts", () => {
  // Recounted: 2 buttons + 1 combobox -> 1 button + 2 combobox (same role set, counts shifted across roles).
  const beforeRecount = [
    { identity: 'button "Filter" [combobox/trigger] in main', count: 2 },
    { identity: 'combobox "Filter" [combobox/trigger] in main', count: 1 },
  ];
  const afterRecount = [
    { identity: 'button "Filter" [combobox/trigger] in main', count: 1 },
    { identity: 'combobox "Filter" [combobox/trigger] in main', count: 2 },
  ];
  const recounted = carryCensus({ base: censusText(beforeRecount), actual: runOf(afterRecount), branch: null });
  assert.equal(recounted.file, null);
  assert.match(recounted.note, /\[combobox\/trigger\]: button → combobox/);
  assert.deepEqual(carryCensus({ base: censusText(beforeRecount), actual: null, branch: censusText(afterRecount) }), { file: null, note: null });

  // Expanded role set on an existing [control/part] without removing the prior identity.
  const expanded = carryCensus({
    base: censusText(BASE_CONTROLS),
    actual: runOf([...BASE_CONTROLS, { identity: 'combobox "Tags" [combobox/trigger] in main', count: 1 }]),
    branch: null,
  });
  assert.equal(expanded.file, null);
  assert.match(expanded.note, /\[combobox\/trigger\]: button → button\/combobox/);

  // Cross-part role shift within the same state.
  const crossPart = carryCensus({
    base: censusText(BASE_CONTROLS),
    actual: runOf([
      { identity: 'combobox "Categories" [combobox/input] in main', count: 1 },
      { identity: 'button "Clear" [combobox/clear] in main', count: 1 },
      { identity: 'button "Save" [-/-] in main', count: 1 },
    ]),
    branch: null,
  });
  assert.equal(crossPart.file, null);
  assert.match(crossPart.note, /button → combobox/);
});
