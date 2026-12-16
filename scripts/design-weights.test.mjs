import assert from "node:assert/strict";
import { test } from "node:test";
import { weightsFromLogs, withWeights } from "./design-weights.mjs";

test("weightsFromLogs prefers timestamped visit spans across sizes, themes and findings, and falls back to paint scan lines", () => {
  const visitsA = [
    "2026-12-14T12:26:00.000Z → 1440×900  light dist /docs/a/",
    "2026-12-14T12:26:12.400Z ✓ 1440×900  light dist /docs/a/",
    "2026-12-14T12:26:13.000Z → 390×844   dark  dist /docs/b/ (open)",
    "2026-12-14T12:26:13.200Z ✗ 390×844   dark  dist /docs/b/ (open): 2",
  ].join("\n");
  const visitsB = [
    "2026-12-14T12:27:00.000Z → 1440×900  dark  dist /docs/a/",
    "2026-12-14T12:27:03.600Z ✓ 1440×900  dark  dist /docs/a/",
  ].join("\n");
  assert.deepEqual(weightsFromLogs([visitsA, visitsB]), { "/docs/a/": 16, "/docs/b/ (open)": 1 });
});

test("weightsFromLogs sums a page's paint scan seconds over its sizes, themes and slices, across logs", () => {
  const a = "x paint scan dist /docs/a/ 390×844 light: 9 surfaces, slice 1 of 2, 10 s\nnoise\npaint scan dist /docs/a/ 390×844 light: 9 surfaces, slice 2 of 2, 5 s";
  const b = "paint scan dist /docs/a/ 1440×900 dark: 9 surfaces, slice 1 of 1, 7 s\npaint scan dist /docs/b/ 1440×900 dark: 1 surfaces, slice 1 of 1, 0 s";
  assert.deepEqual(weightsFromLogs([a, b]), { "/docs/a/": 22 });
  assert.deepEqual(weightsFromLogs([]), {});
});

test("withWeights replaces pageWeights and keeps every other key", () => {
  const out = JSON.parse(withWeights('{"waive":{"**":{}},"pageWeights":{"/old/":1}}', { "/new/": 3 }));
  assert.deepEqual(out, { waive: { "**": {} }, pageWeights: { "/new/": 3 } });
});
