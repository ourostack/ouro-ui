import assert from "node:assert/strict";
import { test } from "node:test";
import { onlyStarvedRunner, run } from "./latency-retry.mjs";

const slow = "  ✘ a.spec.ts:1 › dive\nError: infrastructure: runner too slow to judge: probe 104 ms\n";
const real = "  ✘ a.spec.ts:1 › dive\nError: expected 120 to be less than 100\n";

test("only a log whose every failure is the runner-too-slow verdict counts as starved", () => {
  assert.equal(onlyStarvedRunner(slow), true);
  assert.equal(onlyStarvedRunner(real), false);
  assert.equal(onlyStarvedRunner(slow + real), false);
  assert.equal(onlyStarvedRunner(""), false);
});

const fake = (...outputs) => {
  const calls = [];
  const spawn = () => {
    calls.push(1);
    return outputs[calls.length - 1];
  };
  return { spawn, calls };
};

test("a starved verdict is measured once more, and a pass on the rerun passes", () => {
  const { spawn, calls } = fake({ status: 1, stdout: slow, stderr: "" }, { status: 0, stdout: "", stderr: "" });
  assert.equal(run("x", [], spawn), 0);
  assert.equal(calls.length, 2);
});

test("a real miss fails at once, and a starved verdict that repeats still fails", () => {
  const a = fake({ status: 1, stdout: real, stderr: "" });
  assert.equal(run("x", [], a.spawn), 1);
  assert.equal(a.calls.length, 1);
  const b = fake({ status: 1, stdout: slow, stderr: "" }, { status: 1, stdout: slow, stderr: "" });
  assert.equal(run("x", [], b.spawn), 1);
  assert.equal(b.calls.length, 2);
});
