import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { test } from "node:test";
import { sweep } from "./feel-reach-sweep.mjs";
import { scratchDir } from "./scratch.mjs";

test("the motion sweep waits for a tooltip a press puts under the pointer, follows a button that moves before its press, and reaches a menu a quick press left shut, and says when a button refuses focus", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["TipTakesPlace", "MovesBeforePress", "ShutWhileClosing", "StealsFocus"]);
  for (const motion of ["normal", "reduced"]) {
    // A press that puts a new button under the pointer, whose tooltip opens only once the page hears the pointer is on it
    // and after its whole delay, has that tooltip waited for and visited, whether or not the browser said so on its own.
    const takes = attempt("TipTakesPlace", "exercise", motion);
    assert.ok(Object.entries(takes.controls).some(([name, counts]) => /(^div\{\}:\d+|⇢div)>div:0>div:0$/.test(name) && counts.hover === 2), JSON.stringify(takes.controls));
    // A button that moves after the sweep found it at rest is pressed where it went, three times, never on the backdrop
    // where it was, which would close its viewer.
    const moves = attempt("MovesBeforePress", "exercise", motion);
    assert.deepEqual(moves.incomplete, [], run.output);
    assert.deepEqual(Object.values(moves.controls).map((counts) => counts.click), [3], JSON.stringify(moves.controls));
    // Its first hover moves it, and the second is made where it went, so both reach it.
    assert.deepEqual(Object.values(moves.controls).map((counts) => counts.hover), [2], JSON.stringify(moves.controls));
    // A menu item that takes its row away is reached again on a fresh render, through a trigger whose three quick presses
    // left the menu shut: a fourth press opens it, and both items get every key.
    const shut = attempt("ShutWhileClosing", "exercise", motion);
    assert.deepEqual(shut.incomplete, [], run.output);
    const items = Object.entries(shut.controls).filter(([name]) => /⇢div>button:\d$/.test(name));
    assert.equal(items.length, 2, JSON.stringify(shut.controls));
    assert.ok(items.every(([, counts]) => counts.click >= 1 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1), JSON.stringify(shut.controls));
    // A native button that will not keep focus is incomplete, never skipped.
    assert.ok(attempt("StealsFocus", "exercise", motion).incomplete.some((reason) => reason.endsWith("button:0: takes focus but did not for Tab")), run.output);
  }
});

test("the motion sweep still presses the later keys of a control whose focus missed once for Tab", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["FocusMissOnce"]);
  const exercises = ["normal", "reduced"].map((motion) => attempt("FocusMissOnce", "exercise", motion));
  // The miss is said for Tab, in the first exercise, and only for Tab.
  assert.ok(exercises.some((exercise) => exercise.incomplete.some((entry) => /\[fixture:miss\](?::\d+)?: takes focus but did not for Tab$/.test(entry))), run.output);
  for (const exercise of exercises) {
    assert.ok(!exercise.incomplete.some((entry) => /did not for (Enter|Space)|no later key/.test(entry)), run.output);
    const [counts] = Object.entries(exercise.controls).filter(([name]) => /\[fixture:miss\]/.test(name)).map(([, value]) => value);
    assert.ok(counts?.Enter >= 1 && counts?.Space >= 1, JSON.stringify(exercise.controls));
  }
});

test("the motion sweep waits out a modal's slow close before pressing keys, and calls a control a modal never uncovers unjudged, never gone", { timeout: 300_000 }, async () => {
  const { run, attempt: findAttempt } = await sweep(["SlowModalEscape", "StuckModal"]);
  const attempt = (story) => findAttempt(story, "exercise", "normal");
  // A close longer than the old fixed cap is waited out: the trigger gets all three keys.
  const slow = attempt("SlowModalEscape");
  assert.deepEqual(slow.incomplete, [], run.output);
  assert.deepEqual(Object.values(slow.controls).map((counts) => [counts.Tab, counts.Enter, counts.Space]), [[1, 1, 1]], JSON.stringify(slow.controls));
  // A modal that stays up is unjudged for the trigger, not a control that was gone.
  const stuck = attempt("StuckModal");
  assert.ok(stuck.incomplete.some((reason) => /: unjudged for .*still hidden by a modal/.test(reason)), JSON.stringify(stuck.incomplete));
  assert.ok(!stuck.incomplete.some((reason) => reason.includes("gone before")), JSON.stringify(stuck.incomplete));
});

test("the motion sweep waits for a data-ouro-moving collapse and follows controls that move off empty html", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["CollapsesWhileMoving"]);
  for (const motion of ["normal", "reduced"]) {
    const moving = attempt("CollapsesWhileMoving", "exercise", motion);
    assert.deepEqual(moving.incomplete, [], run.output);
    assert.ok(!(moving.skipped ?? []).some((entry) => entry.includes("went to")), JSON.stringify(moving.skipped));
    const buttons = Object.entries(moving.controls).filter(([name]) => /button:\d+$/.test(name));
    assert.deepEqual(buttons.map(([, counts]) => [counts.click, counts.reversal]), [[3, 1], [3, 1]], JSON.stringify(moving.controls));
  }
});

test("the motion sweep holds a control that says it has a popup only once open to showing a control", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["LateEmptyPopup"]);
  for (const motion of ["normal", "reduced"]) {
    // A control that says it has a popup only once open, whose popup shows no control, is incomplete.
    assert.ok(attempt("LateEmptyPopup", "exercise", motion).incomplete.some((reason) => reason.endsWith("button:0: opened its popup, which showed no control")), run.output);
  }
});

test("the motion sweep waits for a resting tooltip when a capped alike press puts a tooltipped control under the pointer, at once or once its glide there ends", { timeout: 300_000 }, async () => {
  const stories = ["CappedTipTakesPlace", "CappedTipGlidesToPlace"];
  const { run, attempt } = await sweep(stories);
  for (const story of stories) {
    const capped = attempt(story, "exercise", "normal");
    assert.ok(capped, run.output);
    assert.deepEqual(capped.incomplete, [], JSON.stringify(capped.incomplete));
    // The fourth alike button is pressed once under the cap; the already-visited Quick button slides into its place, past
    // `GROUP_TIMEOUT`, and its resting tooltip, named by the name Quick keeps (`button:0⇢div>div:0>div:0`), is waited for and
    // hovered and pressed in full; as Ouro's tooltip content wrapper it takes no key, and says so.
    assert.ok((capped.skipped ?? []).some((entry) => entry.includes("alike to the 3 of its kind already exercised in full")), JSON.stringify(capped));
    const tip = Object.entries(capped.controls).find(([name]) => /button:0⇢div>div:0>div:0$/.test(name));
    assert.ok(tip && tip[1].hover === 2 && tip[1].click === 3 && tip[1].reversal === 1 && !tip[1].Tab && !tip[1].Enter && !tip[1].Space, JSON.stringify(capped.controls));
    assert.ok((capped.skipped ?? []).includes(`${tip[0]}: takes no key: a tooltip's content, which no key reaches`), JSON.stringify(capped.skipped));
    // Its trigger, Quick, keeps every key, counted under that name too, though Add shifted it from `:0` to `:1`.
    const trigger = capped.controls[tip[0].split("⇢")[0]];
    assert.ok(trigger?.Tab === 1 && trigger?.Enter === 1 && trigger?.Space === 1, JSON.stringify(capped.controls));
  }
});

test("the motion sweep hovers a control in a stack that folds when the pointer leaves by coming back in through the stack", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["FoldsWhenLeft"]);
  for (const motion of ["normal", "reduced"]) {
    const folds = attempt("FoldsWhenLeft", "exercise", motion);
    assert.ok(folds, run.output);
    // The older card's Dismiss, which the stack shows only while a pointer is over it, gets both hovers.
    const older = Object.entries(folds.controls).filter(([name]) => /div:0>button:0$/.test(name));
    assert.deepEqual(older.map(([, counts]) => counts.hover), [2], JSON.stringify(folds));
  }
});

test("the motion sweep hovers a card of a stack again where it rests when the stack's fan slides another card over it, and presses it once it rests (#6267)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["FanSlidesOver"]);
  for (const motion of ["normal", "reduced"]) {
    const fan = attempt("FanSlidesOver", "exercise", motion);
    assert.ok(fan, run.output);
    // The back card, which the middle card slides over as the stack fans out, gets both hovers, and in normal motion each of
    // its three presses, made once it rests rather than where the middle card is sliding over it.
    const back = Object.entries(fan.controls).filter(([name]) => />button:0$/.test(name));
    assert.deepEqual(back.map(([, counts]) => counts.hover), [2], JSON.stringify(fan));
    if (motion === "normal") assert.deepEqual(back.map(([, counts]) => counts.click), [3], JSON.stringify(fan));
  }
});

test("the motion sweep hovers and presses a card that moves itself only once its own slide has ended, not once its easing's tail holds still (#6267)", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-lands-");
  const work = scratchDir("feel-motion-lands-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/LandsLate", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    for (const motion of ["normal", "reduced"]) {
      const lands = report.attempts.find((a) => a.story === "feel-reach-fixture/LandsLate" && a.interaction === "exercise" && a.motion === motion);
      assert.ok(lands, run.output);
      // The card lets presses through until its slide ends, long after its box stops moving a pixel a frame: both hovers and,
      // in normal motion, all three presses reach it only when they wait for the slide's end.
      const card = Object.entries(lands.controls).filter(([name]) => />button:0$/.test(name));
      assert.deepEqual(card.map(([, counts]) => counts.hover), [2], JSON.stringify(lands));
      if (motion === "normal") assert.deepEqual(card.map(([, counts]) => counts.click), [3], JSON.stringify(lands));
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("the motion sweep hovers and presses every link in a hover-opened panel without leaving the menu to close it", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["HoverPanel"]);
  for (const motion of ["normal", "reduced"]) {
    const panel = attempt("HoverPanel", "exercise", motion);
    assert.ok(panel, run.output);
    const links = Object.entries(panel.controls).filter(([name]) => /⇢div>button\[fixture-nav:panel-link\]:[01]$/.test(name));
    assert.equal(links.length, 2, JSON.stringify(panel));
    assert.deepEqual(links.map(([, counts]) => [counts.hover ?? 0, counts.click ?? 0]), [[2, 1], [2, 1]], JSON.stringify(panel));
  }
});

test("the motion sweep follows a shifting listbox, keeps outer clear controls, and recovers shifted or parity-flipped chips on reset", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["ShiftingChips"]);
  for (const motion of ["normal", "reduced"]) {
    const chips = attempt("ShiftingChips", "exercise", motion);
    assert.deepEqual(chips.incomplete, [], run.output);
    assert.ok(!(chips.skipped ?? []).some((entry) => entry.includes("went to")), JSON.stringify(chips.skipped));
    const clear = Object.entries(chips.controls).find(([name]) => name.includes("button[fixture-chips:clear]"));
    assert.ok(clear && clear[1].click === 1 && clear[1].Tab === 1 && clear[1].Enter === 1 && clear[1].Space === 1, JSON.stringify(chips.controls));
    const removes = Object.entries(chips.controls).filter(([name]) => name.includes("button[fixture-chips:chip-remove]"));
    const fullRemoves = removes.filter(([, counts]) => counts.click === 1 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1);
    assert.ok(fullRemoves.length >= 2, JSON.stringify(chips.controls));
  }
});

test("the motion sweep follows a shifted popup opener but never credits a different opener's identical choices", { timeout: 300_000 }, async () => {
  const { attempt } = await sweep(["ShiftedOpener", "LateOpener", "OtherOpener"]);
  // The popup is named by the name its trigger keeps, the one a fresh page gives it with the notice back: `button:1`. The
  // trigger itself moved to `button:0` as the notice went.
  const moved = (row) => (row.skipped ?? []).some((entry) => /button:1: moved to [^ ]*button:0, the same control/.test(entry));
  for (const motion of ["normal", "reduced"]) {
    const choices = (row) => Object.entries(row.controls).filter(([name]) => name.includes("button:1⇢div>button:"));
    for (const story of ["ShiftedOpener", "LateOpener"]) {
      const shifted = attempt(story, "exercise", motion);
      assert.ok(shifted.actions.reset > 0, JSON.stringify(shifted.actions));
      assert.ok(moved(shifted), JSON.stringify(shifted.skipped));
      assert.deepEqual(shifted.incomplete, [], `${story} ${motion}: ${JSON.stringify(shifted.incomplete)}`);
      assert.ok(!Object.keys(shifted.controls).some((name) => name.includes("button:0⇢div>button:")), JSON.stringify(shifted.controls));
      assert.equal(choices(shifted).length, 2, JSON.stringify(shifted.controls));
      for (const [, counts] of choices(shifted)) {
        assert.deepEqual(counts, { hover: 2, click: 1, Tab: 1, ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, Enter: 1, Space: 1 });
      }
    }
    const wrong = attempt("OtherOpener", "exercise", motion);
    assert.ok(wrong.incomplete.some((line) => line.includes("button:1⇢div>button:1")), JSON.stringify(wrong.incomplete));
    assert.ok(!choices(wrong).some(([name]) => name.endsWith("button:1")), JSON.stringify(wrong.controls));
  }
});

test("the motion sweep follows a popup opener that moved between its hovers and its press, and never credits a different opener's identical choices", { timeout: 300_000 }, async () => {
  const { attempt } = await sweep(["PressShiftedOpener", "PressOtherOpener"]);
  // The popup is named by the name its trigger keeps, the one a fresh page gives it with the notice back: `button:1`. The
  // trigger itself moved to `button:0` as the notice went.
  const moved = (row) => (row.skipped ?? []).some((entry) => /button:1: moved to [^ ]*button:0, the same control/.test(entry));
  for (const motion of ["normal", "reduced"]) {
    const choices = (row) => Object.entries(row.controls).filter(([name]) => name.includes("button:1⇢div>button:"));
    const shifted = attempt("PressShiftedOpener", "exercise", motion);
    assert.ok(shifted.actions.reset > 0, JSON.stringify(shifted.actions));
    assert.ok(moved(shifted), JSON.stringify(shifted.skipped));
    assert.deepEqual(shifted.incomplete, [], `${motion}: ${JSON.stringify(shifted.incomplete)}`);
    assert.ok(!Object.keys(shifted.controls).some((name) => name.includes("button:0⇢div>button:")), JSON.stringify(shifted.controls));
    assert.equal(choices(shifted).length, 2, JSON.stringify(shifted.controls));
    for (const [, counts] of choices(shifted)) {
      assert.deepEqual(counts, { hover: 2, click: 1, Tab: 1, ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, Enter: 1, Space: 1 });
    }
    const wrong = attempt("PressOtherOpener", "exercise", motion);
    assert.ok(wrong.incomplete.some((line) => line.includes("button:1⇢div>button:1")), JSON.stringify(wrong.incomplete));
    assert.ok(!choices(wrong).some(([name]) => name.endsWith("button:1")), JSON.stringify(wrong.controls));
  }
});

test("the motion sweep closes a trigger's own open popup before resting for its tooltip, visiting both the tooltip and the menu items in full", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["TooltipOnMenuTrigger"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("TooltipOnMenuTrigger", "exercise", motion);
    assert.ok(row, run.output);
    assert.deepEqual(row.incomplete, [], JSON.stringify(row.incomplete));
    // The second button's tooltip is hovered and pressed in full, not lost when a menu item's close briefly focuses the
    // trigger; as Ouro's tooltip content wrapper it takes no key, and says so.
    const moreTip = Object.entries(row.controls).find(([name]) => name.endsWith("button:1⇢div>div:0>div:0"));
    assert.ok(moreTip && moreTip[1].hover === 2 && moreTip[1].click === 3 && moreTip[1].reversal === 1 && !moreTip[1].Tab && !moreTip[1].Enter && !moreTip[1].Space, JSON.stringify(row.controls));
    assert.ok((row.skipped ?? []).includes(`${moreTip[0]}: takes no key: a tooltip's content, which no key reaches`), JSON.stringify(row.skipped));
    // Its trigger keeps every key.
    const trigger = row.controls[moreTip[0].split("⇢")[0]];
    assert.ok(trigger?.Tab === 1 && trigger?.Enter === 1 && trigger?.Space === 1, JSON.stringify(row.controls));
    // Both menu items are still reached after the tooltip visit closed the menu.
    const menuItems = Object.entries(row.controls).filter(([name]) => /button:1⇢div>div:\d+$/.test(name));
    assert.equal(menuItems.length, 2, JSON.stringify(row.controls));
    assert.ok(menuItems.every(([, counts]) => counts.click === 1 && counts.Enter === 1 && counts.Space === 1), JSON.stringify(menuItems));
  }
});
