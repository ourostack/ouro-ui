import assert from "node:assert/strict";
import { test } from "node:test";
import { unusedLines } from "./unused-controls-reporter.mts";

test("the unused controls list names each story run and what it left, counting those alike", () => {
  assert.deepEqual(unusedLines([{ name: "a", controls: [] }]), []);
  assert.deepEqual(unusedLines([{ name: "a", controls: [] }, { name: "b", controls: ["button/? Save", "button/? Open", "button/? Save"] }]).slice(1), ["  b: button/? Save (2 times), button/? Open"]);
});
