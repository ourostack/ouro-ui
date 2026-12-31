import assert from "node:assert/strict";
import { test } from "node:test";
import { sweep } from "./feel-reach-sweep.mjs";

test("the motion sweep exercises or names every control a late hover may show, and hovers only what may show it", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["HoverBarActions", "HoverBarActionsLate", "HoverBarActionsShared", "HoverBarGap", "HoverBarFive", "HoverPane", "Notices", "NoticesFocusable"]);
  const full = (counts) => counts?.hover === 2 && counts.click >= 1 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1;
  for (const motion of ["normal", "reduced"]) {
    // A late bar of three alike buttons: each of the nine is exercised, none excused as a row a key scrolled to.
    for (const story of ["HoverBarActions", "HoverBarActionsLate"]) {
      const bar = attempt(story, "exercise", motion);
      assert.deepEqual(bar.incomplete, [], `${story} ${motion}: ${run.output}`);
      const actions = Object.entries(bar.controls).filter(([name]) => name.includes("[fixture-bar:action]"));
      assert.ok(actions.length === 9 && actions.every(([, counts]) => full(counts)), `${story} ${motion}: ${JSON.stringify(bar)}`);
      assert.ok(!(bar.skipped ?? []).some((entry) => /a row a key scrolled to/.test(entry)), `${story} ${motion}: ${JSON.stringify(bar.skipped)}`);
    }
    // When the whole list is one component, the first bar's three are its sample, as they are for bars that show in time:
    // each of the rest says so.
    const shared = attempt("HoverBarActionsShared", "exercise", motion);
    assert.deepEqual(shared.incomplete, [], run.output);
    const inShared = Object.entries(shared.controls).filter(([name, counts]) => name.includes("[fixture-bar:action]") && full(counts)).map(([name]) => name);
    const sampled = (shared.skipped ?? []).filter((entry) => /\[fixture-bar:action\]:\d: alike to the 3 of its kind/.test(entry)).map((entry) => entry.split(": ")[0]);
    assert.equal(new Set([...inShared, ...sampled]).size, 9, `${motion}: ${JSON.stringify(shared)}`);
    // An item with no bar does not end the wait for the next item's, and the button it lacks is named.
    const gap = attempt("HoverBarGap", "exercise", motion);
    assert.deepEqual(gap.incomplete, [], run.output);
    assert.deepEqual(Object.entries(gap.controls).filter(([name]) => name.endsWith(">button:0")).map(([name, counts]) => [/li:\d/.exec(name)[0], full(counts)]).sort(), [["li:0", true], ["li:2", true]], `${motion}: ${JSON.stringify(gap)}`);
    assert.ok(gap.skipped.some((entry) => /li:1>button:0: not there within 1\.5 s of a hover on /.test(entry)), JSON.stringify(gap.skipped));
    // Of five late bars, each is exercised or named by its own button's name.
    const five = attempt("HoverBarFive", "exercise", motion);
    assert.deepEqual(five.incomplete, [], run.output);
    for (const item of [0, 1, 2, 3, 4]) {
      const [, counts] = Object.entries(five.controls).find(([name]) => name.endsWith(`li:${item}>button:0`)) ?? [];
      assert.ok(full(counts) || five.skipped.some((entry) => entry.includes(`li:${item}>button:0: alike to 3 a hover showed`)), `item ${item} ${motion}: ${JSON.stringify(five)}`);
    }
    // What an item's hover shows inside an earlier control is brought back by hovering the item.
    const pane = attempt("HoverPane", "exercise", motion);
    assert.deepEqual(pane.incomplete, [], run.output);
    const [, open] = Object.entries(pane.controls).find(([name]) => name.endsWith(">button:0")) ?? [];
    assert.ok(full(open), `${motion}: ${JSON.stringify(pane)}`);
    // Eight notices that leave on their press, in a region the pointer hovered: at most three waits for one to come back, not eight.
    const [notices, focusable] = ["Notices", "NoticesFocusable"].map((story) => attempt(story, "exercise", motion));
    for (const { controls, incomplete } of [notices, focusable]) {
      assert.deepEqual(incomplete, [], run.output);
      const dismiss = Object.entries(controls).filter(([name]) => />button:0$/.test(name));
      assert.ok(dismiss.length === 8 && dismiss.every(([, counts]) => full(counts)), `${motion}: ${JSON.stringify(controls)}`);
    }
    assert.equal(notices.hoverWaits, undefined, JSON.stringify(notices));
    assert.ok((focusable.hoverWaits ?? 0) <= 3, `${motion}: ${focusable.hoverWaits} waits`);
  }
});

test("the motion sweep never lets one row, or one kind of control, settle whether a late hover shows another", { timeout: 300_000 }, async () => {
  const barless = ["LateBarBarless600", "LateBarBarless1000", "LateBarBarless1400"];
  const notices = ["NoticesThenBar300", "NoticesThenBar700", "NoticesThenBar1100", "NoticesThenBar1400"];
  const { run, attempt } = await sweep(["ChipsBesideHover", "RowsAddedAbove", "PressShowsKinds", ...barless, ...notices, "PressShowsInCards", "PressShowsInCrowd"]);
  const full = (counts) => counts?.hover === 2 && counts.click >= 1 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1;
  const named = ({ incomplete, skipped }) => [...incomplete, ...(skipped ?? [])].map((entry) => entry.split(": ")[0]);
  for (const motion of ["normal", "reduced"]) {
    // A chip that lands elsewhere on a fresh render is found there, though a hover on its panel shows a button alike to it.
    const chips = attempt("ChipsBesideHover", "exercise", motion);
    assert.deepEqual(chips.incomplete, [], run.output);
    const panel = Object.entries(chips.controls).filter(([name]) => /^div:0>div:0>div:0>div:[01]>button:\d$/.test(name));
    assert.ok(panel.length === 4 && panel.every(([, counts]) => full(counts)), `${motion}: ${JSON.stringify(chips)}`);
    // So is one whose whole row lands elsewhere, though the row named as its own once is there and was hovered.
    const rows = attempt("RowsAddedAbove", "exercise", motion);
    assert.deepEqual(rows.incomplete, [], run.output);
    const marks = Object.entries(rows.controls).filter(([name]) => /li:[^>]+>button:[^>]+$/.test(name));
    assert.ok(marks.length === 2 && marks.every(([, counts]) => full(counts)), `${motion}: ${JSON.stringify(rows)}`);
    // Three kinds of button one press shows cost three waits in other cards, not three each.
    const kinds = attempt("PressShowsKinds", "exercise", motion);
    assert.deepEqual(kinds.incomplete, [], run.output);
    const shown = Object.entries(kinds.controls).filter(([name]) => name.includes("li:0>"));
    assert.ok(shown.length === 3 && shown.every(([, counts]) => full(counts)), `${motion}: ${JSON.stringify(kinds)}`);
    assert.ok((kinds.hoverWaits ?? 0) <= 3, `${motion}: ${kinds.hoverWaits} waits`);
    // The first row has no bar: the other two are still exercised or named once either is seen.
    for (const story of barless) {
      const list = attempt(story, "exercise", motion);
      const done = Object.entries(list.controls).filter(([name]) => name.endsWith(">span:0>button:0"));
      for (const item of done.length > 0 ? [1, 2] : []) {
        assert.ok(done.some(([name, counts]) => name.includes(`li:${item}>`) && full(counts)) || named(list).some((name) => name.includes(`li:${item}>`) && name.endsWith(">button:0")), `${story} item ${item} ${motion}: ${JSON.stringify(list)}`);
      }
    }
    // Three buttons that leave for good never stop Reply being hovered for.
    for (const story of notices) {
      const list = attempt(story, "exercise", motion);
      const reply = Object.entries(list.controls).filter(([name]) => name.endsWith("li:3>button:0"));
      if (reply.length > 0) assert.ok(full(reply[0][1]) && list.incomplete.length === 0, `${story} ${motion}: ${JSON.stringify(list)}`);
    }
    // No card is said to lack an Undo, however many cards a press showed one in, nor past the limit of controls.
    for (const [story, count] of [["PressShowsInCards", 3], ["PressShowsInCrowd", 1]]) {
      const cards = attempt(story, "exercise", motion);
      const undo = Object.keys(cards.controls).filter((name) => /li:\d>button:0$/.test(name));
      assert.equal(undo.length, count, `${story} ${motion}: ${JSON.stringify(cards)}`);
      assert.ok(!named(cards).some((name) => /li:\d>button:0$/.test(name) && !name.startsWith("a press")), `${story} ${motion}: ${JSON.stringify(cards.skipped)}`);
      assert.ok((cards.hoverWaits ?? 0) <= 3, `${story} ${motion}: ${cards.hoverWaits} waits`);
    }
  }
});
