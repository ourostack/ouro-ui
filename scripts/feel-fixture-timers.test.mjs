import assert from "node:assert/strict";
import { test } from "node:test";
import { holdableSetInterval } from "../feel/fixture/timers.ts";

test("the motion sweep's held setInterval keeps a strict callback's receiver and arguments, runs a string handler, and skips its turns while held", () => {
  const receiver = { name: "the window" };
  const turns = [];
  const native = (callback, timeout, ...args) => turns.push(() => callback.apply(receiver, args));
  let held = false;
  const setInterval = holdableSetInterval(native, () => held);
  const seen = [];
  setInterval(function (first, second) {
    "use strict";
    seen.push({ receiver: this, args: [first, second] });
  }, 10, 1, "two");
  setInterval("globalThis.fromString = (globalThis.fromString ?? 0) + 1", 10);
  for (const turn of turns) turn();
  held = true;
  for (const turn of turns) turn();
  assert.deepEqual(seen, [{ receiver, args: [1, "two"] }]);
  assert.equal(globalThis.fromString, 1);
});
