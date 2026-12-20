import assert from "node:assert/strict";
import { test } from "node:test";
import { componentModesUnproven, modesUnproven } from "../feel/motion-modes.mts";

const measured = (motion) => ({ motion, result: { measures: {} } });
const cut = (motion) => ({ motion, error: `story timed out after 90 seconds; all its ${motion} motion measures are unmeasured` });

test("a story is unproven in a motion preference its gated attempts ran in and none measured, whichever preference that is", () => {
  assert.deepEqual(modesUnproven([measured("normal"), measured("normal"), cut("reduced")]), ["reduced"]);
  assert.deepEqual(modesUnproven([cut("normal"), measured("reduced")]), ["normal"]);
  assert.deepEqual(modesUnproven([measured("normal"), measured("reduced")]), []);
  // One error for the whole story, as a single worker records it, leaves it unproven in normal motion, and with reduced
  // motion it never ran.
  assert.deepEqual(modesUnproven([{ motion: "normal", error: "story timed out after 90 seconds; all its measures are unmeasured" }]), ["normal"]);
});

test("a component's normal results never prove it for reduced motion, or the other way round", () => {
  // Its only story measured normal motion and its reduced pass timed out: unproven with reduced motion.
  assert.deepEqual(componentModesUnproven([[measured("normal"), cut("reduced")]]), ["reduced"]);
  assert.deepEqual(componentModesUnproven([[cut("normal"), measured("reduced")]]), ["normal"]);
  // Another story measured reduced motion: the component is proven in both.
  assert.deepEqual(componentModesUnproven([[measured("normal"), cut("reduced")], [measured("normal"), measured("reduced")]]), []);
  // A gate that ran normal motion alone owes nothing with reduced motion.
  assert.deepEqual(componentModesUnproven([[measured("normal")]]), []);
});
