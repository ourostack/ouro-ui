import assert from "node:assert/strict";
import { test } from "node:test";
import { sweep, sweptAlone } from "./feel-reach-sweep.mjs";

test("the motion sweep visits every control of a story's first look after its presses have revealed 100 controls", { timeout: 300_000 }, async () => {
  const { attempt, output } = await sweptAlone("feel-reach-fixture/RevealsPastCap", "revealspastcap");
  // The rows' presses drew rows up to 120, each pressed in turn, before the sweep came to Latest, which its first look
  // found after them: the discovery cap stops only what presses revealed, so Latest is still hovered and pressed.
  const rows = Object.entries(attempt.controls).filter(([name, counts]) => name.includes("[fixture:item]") && counts.click >= 1);
  assert.ok(rows.length >= 100, JSON.stringify(attempt.controls));
  const latest = Object.entries(attempt.controls).find(([name]) => name.includes("[fixture:latest]"));
  assert.ok(latest && latest[1].hover >= 1 && latest[1].click >= 1, `${JSON.stringify(attempt.incomplete)}\n${output}`);
});

test("the motion sweep's first look waits for a list that holds its rows hidden, then owes its opening scroll, so the rows it visits are the same every run", { timeout: 300_000 }, async () => {
  // The same list under the name of a real story shows the sweep adds nothing to a report by a story's name: the exercise's reset and play errors stay empty.
  const { run, attempt } = await sweep(["HeldList", "LongConversationFindOnly"]);
  for (const story of ["HeldList", "LongConversationFindOnly"]) for (const motion of ["normal", "reduced"]) {
    const held = attempt(story, "exercise", motion);
    assert.deepEqual(held.incomplete, [], run.output);
    assert.equal(held.error, undefined, run.output);
    const rows = Object.entries(held.controls).filter(([name]) => name.includes("held-row") || /button:\d$/.test(name));
    assert.equal(rows.length, 6, JSON.stringify(held.controls));
    assert.ok(rows.every(([, counts]) => counts.click >= 1), JSON.stringify(held.controls));
  }
});

for (const name of ["HeldListHiddenOnly", "HeldListOwedOnly"]) {
  test(`the first look waits for ${name}'s one wait alone`, { timeout: 300_000 }, async () => {
    const { run, attempt } = await sweep([name]);
    const held = attempt(name, "exercise", "normal");
    const rows = Object.entries(held.controls).filter(([key]) => key.includes("held-row") || /button:\d$/.test(key));
    assert.equal(rows.length, 6, JSON.stringify(held.controls) + run.output);
  });
}

test("a list that never finishes booting is reported as incomplete, not certified as a first look", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["HeldListNeverBoots"]);
  const held = attempt("HeldListNeverBoots", "exercise", "normal");
  assert.ok(held.incomplete.some((line) => /holding its rows or owing its opening scroll/.test(line)), run.output);
});
