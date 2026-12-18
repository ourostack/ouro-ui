import assert from "node:assert/strict";
import { test } from "node:test";
import { judge } from "../feel/corners-known.mts";

const known = { reason: "", issue: 1, budgets: { webkit: { "3": { "time-grid/BackgroundEvents": 36592 } } } };
const run = (story, gaps) => judge(known, "webkit", new Map([[3, new Set([story])]]), new Map([[3, { [story]: gaps }]]));

test("a known gap over its budget by one pixel fails, and a story with no budget fails on one pixel", () => {
  assert.equal(run("time-grid/BackgroundEvents", 36592).over.length, 0);
  assert.equal(run("time-grid/BackgroundEvents", 36593).over.length, 1);
  assert.equal(run("time-grid/BackgroundEvents", 36602).over.length, 1);
  assert.equal(run("button/Rest", 1).over.length, 1);
});
