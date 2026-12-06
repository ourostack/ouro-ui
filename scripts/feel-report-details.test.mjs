import assert from "node:assert/strict";
import { test } from "node:test";
import { judge } from "../feel/report.ts";

test("Ouro Feel's JSON report keeps each run's finding details in order", () => {
  const run = { settled: true, measures: { offscreenOverlays: 1, paneEdgeMismatch: 1 }, userAgent: "test", engineVersion: "1", os: "test", shot: "/out/one.png" };
  const details = [{ measure: "offscreenOverlays", index: 0, rect: { x: -10, y: 0, width: 100, height: 50 } }];
  const evidence = { paneEdgeMismatch: [{ element: "div", bounds: { x: 0, y: 0, width: 100, height: 50 }, measurements: { delta: 2 } }] };
  const motionDetails = [{ measure: "motionProperties", element: "div", detail: "animated properties: width" }];
  const entry = judge({ name: "overlay", component: "menu", does: "", limits: { offscreenOverlays: 0 } }, "webkit", [
    { ...run, details, evidence, evidenceOmitted: { paneEdgeMismatch: 1 }, motionDetails },
    run,
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(entry)).details, [details, null]);
  assert.deepEqual(entry.motionDetails, [motionDetails, []]);
  assert.deepEqual(entry.evidence, [evidence, {}]);
  assert.deepEqual(entry.evidenceOmitted, [{ paneEdgeMismatch: 1 }, {}]);
  assert.equal(entry.measures.offscreenOverlays.runs[0], 1);
  assert.equal(entry.measures.paneEdgeMismatch.runs[0], 1);
});
