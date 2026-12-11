import assert from "node:assert/strict";
import { test } from "node:test";
import { weightsFromLogs, withWeights } from "./design-weights.mjs";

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
