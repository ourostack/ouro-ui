import assert from "node:assert/strict";
import { test } from "node:test";
// The sweep starts Playwright in a child process; route this test to scripts-browser.
import {} from "playwright";
import { createMotionHarness } from "./feel-motion-reach-harness.mjs";

const { sweep } = createMotionHarness(["SvgControl","OnlyClosing","BaseMenu","EmptyMenu","TwoInstances","ModalSmooth","ModalHides","ModalEscape","CatalogueJump","ModalJump","HoverBar","ClosingChoices","ClosingMenu","ClosesItself","GrowsAbove","GrowsIn","PlayNeverEnds","CatalogueOpens","TwoSheetsLeaving","TwoSheetsGone","ReusedOwnedPopup","CatalogueScrolls","SlidesUnderPointer","CoveredOnce","SameDoorTwice","TipTakesPlace","MovesBeforePress","ShutWhileClosing","StealsFocus"]);

test("the motion sweep exercises an SVG control, a reopened Base UI menu's items, each alike control in its own instance, and a modal through its backdrop, and says when it could not", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["SvgControl", "OnlyClosing", "BaseMenu", "EmptyMenu", "TwoInstances", "ModalSmooth", "ModalHides", "ModalEscape", "CatalogueJump", "ModalJump"]);
  const visited = (a) => Object.keys(a.controls ?? {}).length;
  for (const motion of ["normal", "reduced"]) {
    // An SVG plot that takes focus is a control; a page whose only control the sweep cannot operate is incomplete.
    const svg = attempt("SvgControl", "exercise", motion);
    assert.deepEqual(svg.incomplete, [], run.output);
    assert.equal(svg.actions.click, 3, JSON.stringify(svg.actions));
    assert.ok(svg.actions.Tab && svg.actions.Enter && svg.actions.Space, JSON.stringify(svg.actions));
    assert.ok(attempt("OnlyClosing", "exercise", motion).incomplete.some((reason) => /^no control the sweep can operate, though the page has 1: .*button:0 \(in a closing popup\)$/.test(reason)), run.output);
    // A Base UI menu pressed open, shut and open again shows its items, and each is visited; a trigger that opens nothing is incomplete.
    const menu = attempt("BaseMenu", "exercise", motion);
    assert.deepEqual(menu.incomplete, [], run.output);
    // The trigger and its four items, at least (Base UI's popup can take focus itself).
    assert.ok(visited(menu) >= 5, JSON.stringify(menu.controls));
    assert.ok(attempt("EmptyMenu", "exercise", motion).incomplete.some((reason) => reason.endsWith("button:0: opened its popup, which showed no control")), run.output);
    // Two instances of eight alike controls are no catalogue: all sixteen are exercised in full.
    const two = attempt("TwoInstances", "exercise", motion);
    assert.equal(two.actions.click, 48, JSON.stringify(two.actions));
    assert.equal(visited(two), 16, JSON.stringify(two.controls));
    // A modal's own backdrop covers its trigger: the second and third presses land on it, as a person's would.
    const smooth = attempt("ModalSmooth", "exercise", motion);
    assert.deepEqual(smooth.incomplete, [], run.output);
    assert.equal(smooth.actions.reversal, 1, JSON.stringify(smooth.actions));
    // A modal that hides the page behind it leaves its trigger to no one: it is not pressed again, and `skipped` names the cover.
    const hides = attempt("ModalHides", "exercise", motion);
    assert.deepEqual(hides.incomplete, [], run.output);
    assert.ok((hides.skipped ?? []).some((entry) => /button:0: hidden from the rest of the page under div[^ ]* after its first press, so it was not pressed again$/.test(entry)), run.output);
    assert.equal(hides.actions.reversal, undefined, JSON.stringify(hides.actions));
    // A key that opens a modal hiding its trigger: Escape closes it and the next key reaches the trigger again, with no
    // fresh render of the story.
    const escape = attempt("ModalEscape", "exercise", motion);
    assert.deepEqual(escape.incomplete, [], run.output);
    assert.deepEqual(Object.values(escape.controls).map((counts) => [counts.Tab, counts.Enter, counts.Space]), [[1, 1, 1]], JSON.stringify(escape.controls));
    assert.equal(escape.actions.reset, undefined, JSON.stringify(escape.actions));
  }
  // The fifth of fourteen alike controls jumps when pressed, and the press each one gets finds it; so does a modal's
  // close that jumps, which only the press on its backdrop makes.
  assert.ok(attempt("CatalogueJump", "exercise", "normal").result.measures.motionSettleJumps > 0, run.output);
  assert.ok(attempt("ModalJump", "exercise", "normal").result.measures.motionSettleJumps > 0, JSON.stringify(attempt("ModalJump", "exercise", "normal")));
  assert.equal(attempt("ModalSmooth", "exercise", "normal").result.measures.motionSettleJumps, 0, run.output);
});

test("the motion sweep exercises a bar a hover shows, alike choices that close their popup, a menu's commands and a button each press pushes or carries down", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["HoverBar", "ClosingChoices", "ClosingMenu", "ClosesItself", "GrowsAbove", "GrowsIn", "PlayNeverEnds", "CatalogueOpens"]);
  for (const motion of ["normal", "reduced"]) {
    // A bar a hover showed, which a press sent on to the next item, is shown again by the pointer going back to its own
    // item before its next key, with no fresh render of the story.
    const bar = attempt("HoverBar", "exercise", motion);
    assert.deepEqual(bar.incomplete, [], run.output);
    const dones = Object.entries(bar.controls).filter(([name]) => name.endsWith(">button:0"));
    assert.ok(dones.length >= 1 && dones.every(([, counts]) => counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1), JSON.stringify(bar.controls));
    assert.equal(bar.actions.reset, undefined, JSON.stringify(bar.actions));
    // Alike choices that close their popup on their press: the first three are exercised in full, and the rest, each of
    // which would cost reopening the popup for every key, are pressed once, with skipped saying so.
    const choices = attempt("ClosingChoices", "exercise", motion);
    const choiceCounts = Object.entries(choices.controls).filter(([name]) => name.includes("[fixture-picker:choice]")).map(([, counts]) => counts);
    assert.equal(choiceCounts.filter((counts) => counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1).length, 3, JSON.stringify(choices.controls));
    if (motion === "normal") assert.equal(choiceCounts.filter((counts) => counts.click === 1 && !counts.hover && !counts.Tab).length, 3, JSON.stringify(choices.controls));
    assert.equal((choices.skipped ?? []).filter((entry) => entry.includes("alike to the 3 of its kind already exercised in full")).length, 3, JSON.stringify(choices.skipped));
    // A menu's items are each a command of their own, so all six are exercised in full, however each closes the menu.
    const commands = attempt("ClosingMenu", "exercise", motion);
    const commandCounts = Object.entries(commands.controls).filter(([name]) => name.includes("[fixture-picker:choice]")).map(([, counts]) => counts);
    assert.equal(commandCounts.filter((counts) => counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1).length, 6, JSON.stringify(commands.controls));
    assert.ok(!(commands.skipped ?? []).some((entry) => entry.includes("alike to the")), JSON.stringify(commands.skipped));
    // A control whose popup left the page while the sweep judged it is not taken for a visually hidden one.
    const closes = attempt("ClosesItself", "exercise", motion);
    assert.ok(!(closes.skipped ?? []).some((entry) => entry.includes("visually hidden")), JSON.stringify(closes.skipped));
    // A button each press pushes down is pressed where it went, so its three presses add three rows, each visited.
    const grows = attempt("GrowsAbove", "exercise", motion);
    assert.equal(Object.keys(grows.controls).filter((name) => /^div:0>div:0>div:\d+>button:0$/.test(name)).length, 3, JSON.stringify(grows.controls));
    // A button each press carries down a little each frame, as a checklist's growing row does, is pressed where it comes
    // to rest, so its three presses add three rows; each new row, alike to the four exercised in full, is pressed once
    // (listed, under reduced motion) and named in skipped.
    const growsIn = attempt("GrowsIn", "exercise", motion);
    assert.deepEqual(growsIn.incomplete, [], run.output);
    const added = (growsIn.skipped ?? []).filter((entry) => entry.includes("[fixture-list:box]") && entry.includes("alike to the 3 of its kind already exercised in full"));
    assert.equal(added.length, 3, JSON.stringify(growsIn.skipped));
    if (motion === "normal") assert.equal(Object.values(growsIn.controls).filter((counts) => counts.click === 1 && !counts.hover).length, 3, JSON.stringify(growsIn.controls));
  }
  // A play function that never finishes is reported, and the story is still exercised.
  const never = attempt("PlayNeverEnds", "exercise", "normal");
  assert.ok(never.incomplete.includes("Storybook play function failed: the play function did not finish in 1 s"), run.output);
  assert.ok(never.actions.click > 0, JSON.stringify(never.actions));
  // What one of a catalogue past its first ones opens when pressed is visited too (under reduced motion those are not pressed).
  const opens = attempt("CatalogueOpens", "exercise", "normal");
  assert.ok(Object.entries(opens.controls).some(([name, counts]) => !name.includes("fixture:item") && counts.hover === 2), JSON.stringify(opens.controls));
});

test("the motion sweep names each sheet and reused dialog under its own opener, and aims again at a catalogue that scrolls or a list that slides under the pointer", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["TwoSheetsLeaving", "TwoSheetsGone", "ReusedOwnedPopup", "CatalogueScrolls", "SlidesUnderPointer", "CoveredOnce", "SameDoorTwice"]);
  for (const motion of ["normal", "reduced"]) {
    // A panel the second button opens anew holds the Close button already visited, and `skipped` says so.
    // Each sheet's controls are named by the button that opened it, the same whether the other sheet is still leaving or
    // has gone, and both sheets' Close buttons are visited.
    const leavingNames = Object.keys(attempt("TwoSheetsLeaving", "exercise", motion).controls).sort();
    const goneNames = Object.keys(attempt("TwoSheetsGone", "exercise", motion).controls).sort();
    assert.deepEqual(leavingNames, goneNames, run.output);
    assert.equal(leavingNames.filter((name) => name.endsWith("⇢div>div:0>button:0")).length, 2, JSON.stringify(leavingNames));
    // A shared dialog portal reused for another trigger before its exit unmounts is named under its new owner, so both
    // triggers' dialogs are visited.
    const reused = attempt("ReusedOwnedPopup", "exercise", motion);
    assert.deepEqual(reused.incomplete, [], run.output);
    assert.equal(Object.keys(reused.controls).filter((name) => name.endsWith("⇢div>div:0>button:0")).length, 2, JSON.stringify(reused.controls));
    // A catalogue item whose box is still moving from the previous item's Space scroll waits for rest and aims again
    // before its quick press, so every item past the first three lands on itself instead of the scroller gap.
    const scrolls = attempt("CatalogueScrolls", "exercise", motion);
    assert.deepEqual(scrolls.incomplete, [], run.output);
    assert.equal(scrolls.actions.click, motion === "normal" ? 20 : 9, JSON.stringify(scrolls.actions));
    assert.ok(!(scrolls.skipped ?? []).some((entry) => entry.includes("not to it, so it is not counted")), JSON.stringify(scrolls.skipped));
    // A press that went to the row above because the list slid under the pointer after it was aimed is aimed again once, so
    // every row past the first three is pressed on itself and none is left skipped as missed.
    const slides = attempt("SlidesUnderPointer", "exercise", motion);
    assert.ok(!(slides.skipped ?? []).some((entry) => entry.includes("not to it, so it is not counted")), JSON.stringify(slides.skipped));
    if (motion === "normal") assert.ok(Object.values(slides.controls).every((counts) => counts.click >= 1), JSON.stringify(slides.controls));
    // A press that went to a cover that its own press removed is pressed again at the same point, so the row is not left skipped.
    const covered = attempt("CoveredOnce", "exercise", motion);
    assert.ok(!(covered.skipped ?? []).some((entry) => entry.includes("not to it, so it is not counted")), JSON.stringify(covered.skipped));
    if (motion === "normal") assert.ok(Object.values(covered.controls).every((counts) => counts.click >= 1), JSON.stringify(covered.controls));
    const twice = attempt("SameDoorTwice", "exercise", motion);
    assert.deepEqual(Object.values(twice.controls).map((control) => control.hover), [2, 2, 2], JSON.stringify(twice.controls));
    assert.ok((twice.skipped ?? []).some((entry) => / showed .*button:0 again, the control already visited, so it was not visited again$/.test(entry)), run.output);
  }
});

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
