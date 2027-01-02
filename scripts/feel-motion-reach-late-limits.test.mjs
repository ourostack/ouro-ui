import assert from "node:assert/strict";
import { test } from "node:test";
import { sweep } from "./feel-reach-sweep.mjs";

test("the motion sweep bounds its waits for late hover controls, and names the ones past its limit", { timeout: 300_000 }, async () => {
  const more = ["LateBarMore600", "LateBarMore1000", "LateBarMore1400"];
  const leaves = ["LateBarLeaves200", "LateBarLeaves275", "LateBarLeaves300", "LateBarLeaves350", "LateBarLeaves500", "LateBarLeavesPressed"];
  const { run, attempt } = await sweep([...more, ...leaves, "LateBarCrowd", "HoverPaneFull", "NoticeRows4", "NoticeRows8", "PressShowsInCard"]);
  const full = (counts) => counts?.hover === 2 && counts.click >= 1 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1;
  const inBars = ({ controls }, end) => Object.entries(controls).filter(([name]) => name.endsWith(end));
  for (const motion of ["normal", "reduced"]) {
    // The last item's bar may first show while Load more is hovered or pressed: once one bar is seen, each is exercised or named.
    for (const story of more) {
      const list = attempt(story, "exercise", motion);
      const done = inBars(list, ">span:0>button:0");
      for (const item of done.length > 0 ? [0, 1, 2] : []) {
        const [, counts] = done.find(([name]) => name.includes(`li:${item}>`)) ?? [];
        assert.ok(full(counts) || [...list.incomplete, ...(list.skipped ?? [])].some((entry) => entry.split(": ")[0].includes(`li:${item}>`) && entry.split(": ")[0].endsWith(">button:0")), `${story} item ${item} ${motion}: ${JSON.stringify(list)}`);
      }
    }
    // Mark read leaving for good never stops Reply being hovered for: only Mark read's keys need a fresh render.
    // A bar that comes while its row's keys are tried is brought back by hovering the row, not by the key alone.
    // In Pressed, the first row's shows at once and the others' may first be seen after their own press.
    // A runner quick enough to leave every row before its bar shows sees none at the longer delays: at 200 ms it sees them all.
    for (const story of leaves) {
      const list = attempt(story, "exercise", motion);
      assert.deepEqual(list.incomplete, [], `${story} ${motion}: ${run.output}`);
      assert.ok(!(list.skipped ?? []).some((entry) => entry.includes("may show another control like")), `${story} ${motion}: ${JSON.stringify(list)}`);
      if (!["LateBarLeaves200", "LateBarLeavesPressed"].includes(story) && inBars(list, ">button:0").length === 0) continue;
      for (const end of [">span:0>button:0", ">span:1>button:0"]) {
        const buttons = inBars(list, end);
        assert.ok(buttons.length === 3 && buttons.every(([, counts]) => full(counts)), `${story} ${end} ${motion}: ${JSON.stringify(list)}`);
      }
      assert.ok((list.actions.reset ?? 0) <= 9, `${story} ${motion}: ${JSON.stringify(list.actions)}`);
    }
    // Past the limit of controls no row is waited for, and each bar's Done is exercised or named.
    const crowd = attempt("LateBarCrowd", "exercise", motion);
    assert.equal(crowd.hoverWaits, undefined, `${motion}: ${JSON.stringify(crowd)}`);
    assert.ok(crowd.incomplete.filter((entry) => entry === "control discovery limit reached").length <= 1, JSON.stringify(crowd.incomplete));
    const crowdDone = inBars(crowd, ">span:0>button:0");
    const said = [...crowd.incomplete, ...(crowd.skipped ?? [])].map((entry) => entry.split(": ")[0]);
    // One that a press may have shown is said once, for the whole list.
    const guessed = (crowd.skipped ?? []).some((entry) => entry.startsWith("a press or a key showed") && entry.includes("limit reached"));
    for (const item of crowdDone.length > 0 || said.some((name) => />li:\d>.*button:0$/.test(name)) ? [0, 1, 2] : []) {
      assert.ok(crowdDone.some(([name, counts]) => name.includes(`li:${item}>`) && full(counts)) || said.some((name) => name.includes(`li:${item}>`) && name.endsWith(">button:0")) || guessed, `item ${item} ${motion}: ${JSON.stringify(crowd)}`);
    }
    // Eight buttons a hover shows in another control, each gone for good on its press: hovering that other control as well is
    // given up after three, so the waits stay under two for each button.
    const pane = attempt("HoverPaneFull", "exercise", motion);
    assert.deepEqual(pane.incomplete, [], run.output);
    const dismiss = inBars(pane, ">button:0");
    assert.ok(dismiss.length === 8 && dismiss.every(([, counts]) => full(counts)), `${motion}: ${JSON.stringify(pane)}`);
    assert.ok((pane.hoverWaits ?? 0) <= 11, `${motion}: ${pane.hoverWaits} waits`);
    // Twice the rows, each with a button that leaves for good on its press, cost no more waits.
    const rows = [4, 8].map((count) => {
      const notices = attempt(`NoticeRows${count}`, "exercise", motion);
      assert.deepEqual(notices.incomplete, [], run.output);
      const marks = inBars(notices, ">button:0");
      assert.ok(marks.length === count && marks.every(([, counts]) => full(counts)), `${count} rows ${motion}: ${JSON.stringify(notices)}`);
      return notices.hoverWaits ?? 0;
    });
    assert.ok(rows[1] <= 3 && rows[0] === rows[1], `${motion}: ${rows} waits`);
    // What only a press shows in one card costs at most three waits in others, and no card is said to lack one.
    const cards = attempt("PressShowsInCard", "exercise", motion);
    assert.deepEqual(cards.incomplete, [], run.output);
    const undo = inBars(cards, ">button:0").filter(([name]) => name.includes("li:"));
    assert.ok(undo.length === 1 && full(undo[0][1]), `${motion}: ${JSON.stringify(cards)}`);
    assert.ok((cards.hoverWaits ?? 0) <= 3, `${motion}: ${cards.hoverWaits} waits`);
    assert.ok(!(cards.skipped ?? []).some((entry) => /li:[1-5]>button:0: /.test(entry)), `${motion}: ${JSON.stringify(cards.skipped)}`);
  }
});

test("the motion sweep waits for at most three rows that show fewer late hover controls than the fullest row", { timeout: 300_000 }, async () => {
  // The first row shows Reply and Edit at once. The others show Reply alone, at once or only when the pointer rests there
  // (Rested), or Reply at once and Edit when the pointer rests there (Edit), so what each look sees hardly turns on
  // the runner's speed. In Held, a press leaves Reply coming, so a row's Reply may first be seen after that row's own press.
  const edits = [600, 1000, 1400].map((delay) => `UnevenBarsEdit${delay}`);
  const held = [300, 500].flatMap((reply) => [`UnevenBarsHeld${reply}`, `UnevenBarsHeld${reply}Edit1000`]);
  const { run, attempt } = await sweep(["UnevenBars8", "UnevenBars16", "UnevenBarsRested8", "UnevenBarsRested16", ...edits, ...held]);
  const full = (counts) => counts?.hover === 2 && counts.click >= 1 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1;
  // Each row's button at a place: exercised in full (true), or what `skipped` says of it, which is said once.
  const read = (story, motion, rows, place) => {
    const list = attempt(story, "exercise", motion);
    const said = `${story} ${motion}: ${JSON.stringify(list)}`;
    assert.deepEqual(list.incomplete, [], `${said}\n${run.output}`);
    return Array.from({ length: rows }, (_, row) => {
      const end = `li:${row}>div:0>span:${place}>button:0`;
      const counts = Object.entries(list.controls).find(([name]) => name.endsWith(end))?.[1];
      const reasons = (list.skipped ?? []).filter((entry) => entry.split(": ")[0].endsWith(end)).map((entry) => entry.slice(entry.indexOf(": ") + 2));
      assert.ok(counts ? full(counts) && reasons.length === 0 : reasons.length === 1, `${end} of ${said}`);
      return counts ? true : reasons[0];
    });
  };
  const waitedOn = /^not there within 1\.5 s of a hover on /;
  const fewer = /^3 controls alike to .* showed fewer than another did when hovered again/;
  for (const motion of ["normal", "reduced"]) {
    // Three rows are waited on for the Edit they lack, however many rows there are, and only those are said to have been.
    for (const [kind, replies] of [["UnevenBars", Infinity], ["UnevenBarsRested", 4]]) {
      for (const rows of [8, 16]) {
        const story = `${kind}${rows}`;
        const [reply, edit] = [0, 1].map((place) => read(story, motion, rows, place));
        const said = `${story} ${motion}: ${JSON.stringify({ reply, edit })}`;
        assert.ok(reply.every((state, row) => (row < replies ? state === true : fewer.test(state))), said);
        assert.ok(edit.every((state, row) => (row === 0 ? state === true : (row < 4 ? waitedOn : fewer).test(state))), said);
        assert.equal(attempt(story, "exercise", motion).hoverWaits, 3, said);
      }
    }
    // A Reply that is back at once never ends the wait for the Edit its row lacks, so no Edit is said to be missing from a wait
    // it would have shown in. A runner slow enough may see one during a key on Reply, and visit that one too.
    for (const story of edits) {
      const [reply, edit] = [0, 1].map((place) => read(story, motion, 5, place));
      const said = `${story} ${motion}: ${JSON.stringify({ reply, edit })}`;
      assert.ok(reply.every((state) => state === true), said);
      assert.ok(edit.filter((state) => state === true).length >= 3 && edit.every((state) => state === true || !waitedOn.test(state) && !fewer.test(state)), said);
      assert.ok((attempt(story, "exercise", motion).hoverWaits ?? 0) <= 3, said);
    }
    // Nor does one first seen after its row's own press, and it is never counted as the one the row lacks.
    for (const story of held) {
      const [, edit] = [0, 1].map((place) => read(story, motion, 5, place));
      const list = attempt(story, "exercise", motion);
      const said = `${story} ${motion}: ${JSON.stringify(list)}`;
      assert.ok(!(list.skipped ?? []).some((entry) => /showed as many more as it lacked|may show another control like/.test(entry)), said);
      assert.ok(!story.includes("Edit") || !edit.some((state) => waitedOn.test(state)), said);
      assert.ok((list.hoverWaits ?? 0) <= 3, said);
    }
  }
});
