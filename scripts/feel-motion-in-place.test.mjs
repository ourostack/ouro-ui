import assert from "node:assert/strict";
import { test } from "node:test";
import { sweep } from "./feel-reach-sweep.mjs";

const extra = (row) => Object.entries(row.controls).find(([name]) => name.includes("[fixture-in-place:extra]"))?.[1];

test("the motion sweep finishes the way before it keys a control that a reopened popup shows under a visited control's name (#6820)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceStandIn"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceStandIn", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    // Plain's key moves it and Extra's does not, so any keyboard motion here is Plain's, credited to Extra.
    assert.equal(row.result.measures.motionKeyboard, 0, `${motion}: ${JSON.stringify(row.result.motionDetails)}`);
  }
});

test("the motion sweep returns in place, with no fresh render, to a control whose own press changed its words (#6820)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceOwnState"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceOwnState", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    assert.equal(row.actions.reset, undefined, `${motion}: ${JSON.stringify(row.actions)}`);
  }
});

test("the motion sweep does not key the control a sibling's press put in place of one whose own press changed its words (#6820)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceSwap"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceSwap", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    // Only Plain moves on a key, and the control visited here is Pin.
    assert.equal(row.result.measures.motionKeyboard, 0, `${motion}: ${JSON.stringify(row.result.motionDetails)}`);
    // The popup reopened on this same button saying Unpin, so the record must not say that another control was there.
    const steps = (row.replayFailures ?? []).filter(({ target }) => target.includes("[fixture-in-place:extra]")).flatMap((failure) => failure.steps);
    assert.ok(steps.length > 0, JSON.stringify(row.replayFailures));
    for (const step of steps) assert.equal(step.reason, "what holds its name says something other than what the sweep last recorded for it", JSON.stringify(steps));
  }
});

test("the motion sweep returns in place, part of the way there, to a toggle that keeps its words after its own press (#6820)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceSteady"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceSteady", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    assert.equal(row.actions.reset, undefined, `${motion}: ${JSON.stringify(row.actions)}`);
  }
});

test("the motion sweep keys the control its pointer reached, when another held that name as it was found (#6820)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlacePassing"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlacePassing", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    // The popup reopens on the day the pointer chose, so its keys need no fresh render.
    assert.equal(row.actions.reset, undefined, `${motion}: ${JSON.stringify(row.actions)}`);
  }
});

// Extra's press leaves Plain under its name. What the pointer did to Extra never stands beside what the keys do to Plain.
for (const [story, how, clicks] of [
  ["InPlaceOneStep", "one press away", 3],
  ["InPlaceIcons", "one press away, both drawn as icons without a label", 3],
  ["InPlaceSvgButtons", "one press away, both SVGs that are buttons themselves", 3],
  ["InPlaceInline", "in a block that nothing marks as a popup", 3],
  ["InPlacePanels", "both panels of text that take focus", 3],
  ["InPlaceSibling", "with words a sibling's press gave it", 1],
]) {
  test(`the motion sweep starts over on what says something else under a pressed control's name, ${how} (#7577)`, { timeout: 300_000 }, async () => {
    const { run, attempt } = await sweep([story]);
    for (const motion of ["normal", "reduced"]) {
      const row = attempt(story, "exercise", motion);
      assert.ok(row.incomplete.some((entry) => /\[fixture-in-place:extra\](?::\d+)?: what held its name before Tab said something else, so the sweep started over on that/.test(entry)), `${motion}: ${JSON.stringify(row.incomplete)}\n${run.output}`);
      // The first one's hovers and presses are dropped, so these are a whole exercise of the second.
      const counts = extra(row);
      assert.deepEqual([counts?.hover, counts?.click, counts?.Tab, counts?.Enter, counts?.Space], [2, clicks, 1, 1, 1], `${motion}: ${JSON.stringify(row.controls)}`);
      for (const name of ["hover", "click", "Tab", "Enter", "Space"]) assert.equal(row.actions[name], Object.values(row.controls).reduce((sum, on) => sum + (on[name] ?? 0), 0), `${motion} ${name}: ${JSON.stringify(row.actions)}`);
    }
  });
}

test("the motion sweep keys a control on the page from the start, and not what its press put in its place (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceAtOnce"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceAtOnce", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    // Only Plain moves on a key.
    assert.equal(row.result.measures.motionKeyboard, 0, `${motion}: ${JSON.stringify(row.result.motionDetails)}`);
  }
});

test("the motion sweep keys a trigger whose own popup gave it new words, with no fresh render (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceChooser"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceChooser", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = Object.entries(row.controls).find(([name]) => name.includes("[fixture-in-place:trigger]") && !name.includes("⇢"))?.[1];
    assert.deepEqual([counts?.click, counts?.Tab, counts?.Enter, counts?.Space], [3, 1, 1, 1], `${motion}: ${JSON.stringify(row.controls)}`);
    assert.equal(row.actions.reset, undefined, `${motion}: ${JSON.stringify(row.actions)}`);
  }
});

for (const [story, what] of [["InPlaceList", "a list by its label, whatever rows it holds"], ["InPlaceLoading", "a labelled panel by its label, whether it holds words or buttons"]]) {
  test(`the motion sweep knows ${what} when its popup opens again (#7577)`, { timeout: 300_000 }, async () => {
    const { run, attempt } = await sweep([story]);
    for (const motion of ["normal", "reduced"]) {
      const row = attempt(story, "exercise", motion);
      const counts = extra(row);
      assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
      assert.ok(!row.incomplete.some((entry) => entry.includes("what held its name before")), `${motion}: ${JSON.stringify(row.incomplete)}\n${run.output}`);
      assert.equal(row.actions.reset, undefined, `${motion}: ${JSON.stringify(row.actions)}`);
    }
  });
}

for (const [story, how] of [["InPlaceHandover", "a key on"], ["InPlaceHandoverField", "typing in"]]) {
  test(`the motion sweep reaches what a key showed through ${how} the control it started over on, not the one before it (#7577)`, { timeout: 300_000 }, async () => {
    const { run, attempt } = await sweep([story], ["--modes", "normal"]);
    const row = attempt(story, "exercise", "normal");
    assert.ok(row.incomplete.some((entry) => entry.includes("what held its name before")), run.output);
    const found = Object.entries(row.controls).filter(([name]) => name.includes("[fixture-in-place:found]"));
    // Found's press hides it, so its keys need the way back to it.
    assert.ok(found.some(([, counts]) => counts.click && counts.Tab && counts.Enter && counts.Space), `${JSON.stringify(row.controls)}\n${run.output}`);
    assert.ok(!row.incomplete.some((entry) => entry.split(": ")[0].includes("[fixture-in-place:found]")), JSON.stringify(row.incomplete));
  });
}

test("the motion sweep keys the same control when the last press of its way brings up another (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceLate"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceLate", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    assert.equal(row.result.measures.motionKeyboard, 0, `${motion}: ${JSON.stringify(row.result.motionDetails)}`);
  }
});

test("the motion sweep knows a control by the words its own press gave it as its popup faded, where a fresh page cannot show it (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceOnce"], ["--modes", "normal"]);
  const row = attempt("InPlaceOnce", "exercise", "normal");
  assert.deepEqual(row.incomplete, [], run.output);
  const counts = extra(row);
  assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, JSON.stringify(row.controls));
  assert.equal(row.actions.reset, undefined, JSON.stringify(row.actions));
});

for (const [story, what] of [
  ["InPlaceDrawnIn", "a line without words on a fresh page while it is still drawing itself in"],
  ["InPlaceBar", "a chart's bar without words on a fresh page while it is still drawing itself in"],
  ["InPlaceFilled", "an icon without words on a fresh page that gives its gradient another id"],
]) {
  test(`the motion sweep knows ${what} (#7577)`, { timeout: 300_000 }, async () => {
    const { run, attempt } = await sweep([story]);
    for (const motion of ["normal", "reduced"]) {
      const row = attempt(story, "exercise", motion);
      assert.deepEqual(row.incomplete, [], run.output);
      const counts = extra(row);
      // Its press takes it away, so every key needs a fresh page, where its length, height or id is another.
      assert.ok(counts?.click === 1 && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
      assert.ok(row.actions.reset > 0, `${motion}: ${JSON.stringify(row.actions)}`);
    }
  });
}

test("the Feel gate's summary names each control the sweep listed but could not try (#7577)", { timeout: 300_000 }, async () => {
  const { run } = await sweep(["InPlaceOneStep", "PlayFails"], ["--gate", "motionReduced"]);
  const listed = run.output.split("### Controls the sweep listed but could not fully try")[1] ?? "";
  assert.match(listed, /^- chromium feel-reach-fixture\/InPlaceOneStep reduced exercise: `[^`]*\[fixture-in-place:extra\][^`]*`: what held its name before Tab said something else/m, run.output);
  // A story whose play function failed is no control.
  assert.doesNotMatch(listed, /play function/, run.output);
});

test("the motion sweep presses and keys the control its first look found, when another control has taken its place (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceSwapped"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceSwapped", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.hover && counts.click === 3 && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    // Only Plain moves on a key.
    assert.equal(row.result.measures.motionKeyboard, 0, `${motion}: ${JSON.stringify(row.result.motionDetails)}`);
  }
});

test("the motion sweep tries a control where it stands when another's press gave it new words (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceRelabelled"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceRelabelled", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const counts = extra(row);
    assert.ok(counts?.click === 3 && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    assert.equal(row.actions.reset, undefined, `${motion}: ${JSON.stringify(row.actions)}`);
  }
});

test("the motion sweep keeps the page for the controls after one that takes no focus, when another has taken its place (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceKeyless"], ["--modes", "normal"]);
  const row = attempt("InPlaceKeyless", "exercise", "normal");
  const last = Object.entries(row.controls).find(([name]) => name.includes("[fixture-in-place:found]"))?.[1];
  assert.equal(last?.click, 3, `${JSON.stringify(row.controls)}\n${run.output}`);
  assert.ok(extra(row)?.click, JSON.stringify(row.controls));
  assert.ok((row.skipped ?? []).some((entry) => entry.includes("[fixture-in-place:extra]") && entry.includes("takes no focus")), JSON.stringify(row.skipped));
  assert.deepEqual(row.incomplete, [], run.output);
});

for (const [story, when] of [["InPlaceForGood", "it went to"], ["InPlaceForGoodBetween", "an earlier control's keys needed"]]) {
  test(`the motion sweep says so when a fresh page ${when} shows other words in place of the control it found (#7577)`, { timeout: 300_000 }, async () => {
    const { run, attempt } = await sweep([story], ["--modes", "normal"]);
    const row = attempt(story, "exercise", "normal");
    assert.ok(row.incomplete.some((entry) => /\[fixture-in-place:extra\](?::\d+)?: what a fresh page shows under its name says something other\b/.test(entry)), run.output);
  });
}

test("the motion sweep's pointer goes to a fresh page for a replaced control that takes no focus (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceSwappedOptions"], ["--modes", "normal"]);
  const row = attempt("InPlaceSwappedOptions", "exercise", "normal");
  assert.deepEqual(row.incomplete, [], run.output);
  assert.equal(extra(row)?.click, 3, JSON.stringify(row.controls));
  assert.equal(row.actions.reset, 1, JSON.stringify(row.actions));
});

test("the motion sweep does not excuse a popup control's keys by what took its place taking no focus (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceUnreachedPanel"], ["--modes", "normal"]);
  const row = attempt("InPlaceUnreachedPanel", "exercise", "normal");
  assert.ok(row.incomplete.some((entry) => /\[fixture-in-place:extra\](?::\d+)?: took focus when it was found, /.test(entry)), run.output);
});

test("the motion sweep names the keys it could not try once a control it found stopped taking focus (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceUnreached"], ["--modes", "normal"]);
  const row = attempt("InPlaceUnreached", "exercise", "normal");
  assert.ok(row.incomplete.some((entry) => /\[fixture-in-place:extra\](?::\d+)?: took focus when it was found, .* so Space and the keys after it were not tried$/.test(entry)), run.output);
  const counts = extra(row);
  assert.ok(counts?.Tab && counts.Enter && !counts.Space, JSON.stringify(row.controls));
});

test("the motion sweep keys a control that focus reaches though Tab does not (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceRoving"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceRoving", "exercise", motion);
    const counts = extra(row);
    assert.ok(counts?.click && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}\n${run.output}`);
    assert.ok(!(row.skipped ?? []).some((entry) => entry.includes("takes no focus")), JSON.stringify(row.skipped));
  }
});

test("the motion sweep exercises a control that was drawn disabled at first under the name a fresh page gives it (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceEnabled"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceEnabled", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    // Once Clear is gone, Send stands where Clear stood, and is still told from it.
    const send = Object.entries(row.controls).find(([name]) => name.endsWith(">button:1"))?.[1];
    assert.ok(send?.click === 3 && send.Tab && send.Enter && send.Space, `${motion}: ${JSON.stringify(row.controls)}`);
  }
});

for (const [story, how] of [["InPlaceHeldOff", "aria-disabled"], ["InPlaceMarkedOff", "data-disabled"]]) {
  test(`the motion sweep exercises a part held off by ${how} at first under the name a fresh page gives it (#7577)`, { timeout: 300_000 }, async () => {
    const { run, attempt } = await sweep([story]);
    for (const motion of ["normal", "reduced"]) {
      const row = attempt(story, "exercise", motion);
      assert.deepEqual(row.incomplete, [], run.output);
      const send = Object.entries(row.controls).filter(([name]) => name.includes("[fixture-in-place:extra]"));
      assert.ok(send.length === 1 && send[0][0].endsWith(">div:1>…>button[fixture-in-place:extra]"), `${motion}: ${JSON.stringify(row.controls)}`);
      assert.ok(send[0][1].click === 3 && send[0][1].Tab && send[0][1].Enter && send[0][1].Space, `${motion}: ${JSON.stringify(row.controls)}`);
    }
  });
}

for (const [story, where] of [["InPlaceConfirm", "before it"], ["InPlaceConfirmAfter", "after it"]]) {
  test(`the motion sweep tells a disabled control from one drawn ${where} in the place it was named by (#7577)`, { timeout: 300_000 }, async () => {
    const { run, attempt } = await sweep([story]);
    for (const motion of ["normal", "reduced"]) {
      const row = attempt(story, "exercise", motion);
      assert.deepEqual(row.incomplete, [], run.output);
      // Confirm and Send: one name each, and a whole exercise each.
      const both = Object.entries(row.controls).filter(([name]) => name.includes("[fixture-in-place:confirm]"));
      assert.equal(both.length, 2, `${motion}: ${JSON.stringify(row.controls)}`);
      for (const [, counts] of both) assert.ok(counts.click === 3 && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    }
  });
}

test("the motion sweep tells the popups of two triggers apart when one took the other's place (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceTwoOwners"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceTwoOwners", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const choices = Object.entries(row.controls).filter(([name]) => /⇢div>button:[01]$/.test(name));
    assert.equal(choices.length, 4, `${motion}: ${JSON.stringify(row.controls)}`);
    for (const [, counts] of choices) assert.ok(counts.click === 3 && counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
  }
});

for (const [story, trigger] of [["InPlaceOwnerStays", "a trigger still there"], ["InPlaceOwnerGoes", "a trigger now gone"]]) {
  test(`the motion sweep never takes a choice in another trigger's popup for one in the popup of ${trigger} (#7577)`, { timeout: 300_000 }, async () => {
    const { run, attempt } = await sweep([story]);
    for (const motion of ["normal", "reduced"]) {
      const row = attempt(story, "exercise", motion);
      assert.deepEqual(row.incomplete, [], run.output);
      // A choice of Filter's shuts its list, so it is pressed once; one of Sort's stays, so it is pressed three times.
      const clicks = (name) => Object.entries(row.controls).filter(([key]) => name.test(key)).map(([, counts]) => counts.click);
      assert.deepEqual(clicks(/button:1~2⇢div>button:[01]$/), [1, 1], `${motion}: ${JSON.stringify(row.controls)}`);
      assert.deepEqual(clicks(/button:1⇢div>button:[01]$/), [3, 3], `${motion}: ${JSON.stringify(row.controls)}`);
      for (const [name, counts] of Object.entries(row.controls)) if (name.includes("⇢")) assert.ok(counts.Tab && counts.Enter && counts.Space, `${motion}: ${JSON.stringify(row.controls)}`);
    }
  });
}

test("the motion sweep says so when it cannot try a choice whose trigger a fresh page gives another name (#7577)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["InPlaceOwnerHidden", "InPlaceOwnerDrawn"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("InPlaceOwnerHidden", "exercise", motion);
    const said = `${motion}: ${JSON.stringify(row.controls)} ${JSON.stringify(row.incomplete)} ${run.output}`;
    // Filter is `button:0~2` as it is found, beside Close under its plain name, and `button:0` on a fresh page, where Close is hidden.
    const choice = (index) => `div:2>button:0~2⇢div>button:${index}`;
    // Its first choice takes Filter away, so the first one's keys and all of the second need that fresh page. The first has
    // the pointer's counts alone, and nothing in a popup is counted under any other name.
    const inPopups = Object.entries(row.controls).filter(([name, counts]) => name.includes("⇢") && Object.keys(counts).length > 0);
    assert.equal(inPopups.length, 1, said);
    assert.ok(inPopups[0][0].endsWith(choice(0)), said);
    assert.deepEqual(inPopups[0][1], { hover: 2, click: 1 }, said);
    for (const key of ["Tab", "Enter", "Space"]) assert.ok(row.incomplete.some((entry) => entry.includes(`${choice(0)}: gone before ${key}`)), said);
    assert.ok(row.incomplete.some((entry) => entry.includes(`${choice(1)}: not reachable by pointer`)), said);

    // Filter itself is found on that fresh page, by its plain name, and takes every key there, so its list was opened.
    const filter = Object.entries(row.controls).find(([name]) => name.endsWith("div:2>button:0~2"))?.[1];
    assert.ok(filter?.Tab && filter.Enter && filter.Space, said);
    assert.ok(!row.incomplete.some((entry) => entry.includes("div:2>button:0~2: ")), said);

    // With Close drawn from the start, Filter keeps its name on a fresh page. The same way there then reaches both choices,
    // so it is the name, and not a list that never opened, that the entries above come from.
    const drawn = attempt("InPlaceOwnerDrawn", "exercise", motion);
    const drew = `${motion}: ${JSON.stringify(drawn.controls)} ${JSON.stringify(drawn.incomplete)} ${run.output}`;
    assert.deepEqual(drawn.incomplete, [], drew);
    const both = Object.entries(drawn.controls).filter(([name]) => /⇢div>button:[01]$/.test(name));
    assert.equal(both.length, 2, drew);
    for (const [, counts] of both) assert.ok(counts.click === 1 && counts.Tab && counts.Enter && counts.Space, drew);
  }
});
