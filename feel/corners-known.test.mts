import { strict as assert } from "node:assert";
import { test } from "node:test";
import { judge, type Known } from "./corners-known.mts";

const known: Known = { reason: "", issue: 1, budgets: { webkit: { "3": { "time-grid/BackgroundEvents": 36586 } } } };
const run = (story: string, gaps: number) => judge(known, "webkit", new Map([[3, new Set([story])]]), new Map([[3, { [story]: gaps }]]));

test("a known gap passes within the run-to-run jitter and fails once it grows, and a story with no budget fails on one pixel", () => {
  assert.equal(run("time-grid/BackgroundEvents", 36592).over.length, 0);
  assert.equal(run("time-grid/BackgroundEvents", 36586 + 400).over.length, 1);
  assert.equal(run("button/Rest", 1).over.length, 1);
});
