import assert from "node:assert/strict";
import { test } from "node:test";
import { attemptFinder } from "./feel-reach-sweep.mjs";

test("a reach fixture whose worker failed fails its test with the worker's reason, not with a missing count", () => {
  const row = (story, rest) => ({ story: `feel-reach-fixture/${story}`, interaction: "exercise", motion: "normal", actions: {}, incomplete: [], ...rest });
  const swept = row("FanOut", { actions: { click: 6 } });
  const attempt = attemptFinder([row("Chips", { error: "worker exited 1: page crashed" }), swept]);
  assert.throws(() => attempt("Chips", "exercise", "normal"), /Chips's normal exercise was not measured: .*worker exited 1: page crashed$/);
  assert.throws(() => attempt("Chips", "exercise", "reduced"), /its normal exercise failed: worker exited 1: page crashed$/);
  assert.equal(attempt("FanOut", "exercise", "normal"), swept);
  assert.equal(attempt("FanOut", "gesture", "normal"), undefined);
});
