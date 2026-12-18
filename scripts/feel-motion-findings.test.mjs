import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyEngines } from "../feel/motion-findings.mts";

test("a selection that matched no story in an engine is named, and an empty shard of a valid selection is not", () => {
  const shard = (a, b) => ({ available: [{ engine: "chromium", stories: a }, { engine: "webkit", stories: b }] });
  assert.deepEqual(emptyEngines([shard(0, 0), shard(0, 0)]), ["chromium", "webkit"]);
  assert.deepEqual(emptyEngines([shard(3, 3), shard(3, 3)]), []);
  assert.deepEqual(emptyEngines([shard(3, 0)]), ["webkit"]);
});
