import assert from "node:assert/strict";
import { test } from "node:test";
import { holdableSetInterval } from "../feel/fixture/timers.ts";

test("the motion sweep's held setInterval keeps a strict callback's receiver and arguments, skips its turns while held, and leaves a string handler to the native function", () => {
  const receiver = { name: "the window" };
  const turns = [];
  const given = [];
  const native = (handler, timeout, ...args) => {
    given.push(handler);
    if (typeof handler === "function") turns.push(() => handler.apply(receiver, args));
    return given.length;
  };
  let held = false;
  const setInterval = holdableSetInterval(native, () => held);
  const seen = [];
  setInterval(function (first, second) {
    "use strict";
    seen.push({ receiver: this, args: [first, second] });
  }, 10, 1, "two");
  setInterval("tick()", 10);
  for (const turn of turns) turn();
  held = true;
  for (const turn of turns) turn();
  assert.deepEqual(seen, [{ receiver, args: [1, "two"] }]);
  assert.deepEqual(given.map((handler) => typeof handler === "string" ? handler : typeof handler), ["function", "tick()"]);
});
