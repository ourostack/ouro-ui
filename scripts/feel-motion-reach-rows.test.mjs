import assert from "node:assert/strict";
import { test } from "node:test";
// The sweep starts Playwright in a child process; route this test to scripts-browser.
import {} from "playwright";
import { createMotionHarness } from "./feel-motion-reach-harness.mjs";

const { sweep, sweepStories, sweptAlone } = createMotionHarness(["CollapsesWhileMoving","LateEmptyPopup","CappedTipTakesPlace","FoldsWhenLeft","FanSlidesOver","LandsLate","HoverPanel","ShiftingChips","TooltipOnMenuTrigger","ClosingCatalogue","RowMenus","BarMenu","KeyDraws","KeyMore","FillsAfterReset","FillsAfterPress","ScrollerWithViewer","DrawsLate","DrawnBetweenLooks","RevealsPastCap"]);

test("the motion sweep waits for a data-ouro-moving collapse and follows controls that move off empty html", { timeout: 300_000 }, async () => {
  const { run, report } = await sweepStories(["CollapsesWhileMoving"]);
  for (const motion of ["normal", "reduced"]) {
    const moving = report.attempts.find((a) => a.story === "feel-reach-fixture/CollapsesWhileMoving" && a.interaction === "exercise" && a.motion === motion);
    assert.deepEqual(moving.incomplete, [], run.output);
    assert.ok(!(moving.skipped ?? []).some((entry) => entry.includes("went to")), JSON.stringify(moving.skipped));
    const buttons = Object.entries(moving.controls).filter(([name]) => /button:\d+$/.test(name));
    assert.deepEqual(buttons.map(([, counts]) => [counts.click, counts.reversal]), [[3, 1], [3, 1]], JSON.stringify(moving.controls));
  }
});

test("the motion sweep holds a control that says it has a popup only once open to showing a control", { timeout: 300_000 }, async () => {
  const { run, report } = await sweepStories(["LateEmptyPopup"]);
  const attempt = (story, interaction, motion) => report.attempts.find((a) => a.story === `feel-reach-fixture/${story}` && a.interaction === interaction && a.motion === motion);
  for (const motion of ["normal", "reduced"]) {
    // A control that says it has a popup only once open, whose popup shows no control, is incomplete.
    assert.ok(attempt("LateEmptyPopup", "exercise", motion).incomplete.some((reason) => reason.endsWith("button:0: opened its popup, which showed no control")), run.output);
  }
});

test("the motion sweep waits for a resting tooltip when a capped alike press puts a tooltipped control under the pointer", { timeout: 300_000 }, async () => {
  const { run, report } = await sweepStories(["CappedTipTakesPlace"]);
  const capped = report.attempts.find((a) => a.story === "feel-reach-fixture/CappedTipTakesPlace" && a.interaction === "exercise" && a.motion === "normal");
  assert.ok(capped, run.output);
  assert.deepEqual(capped.incomplete, [], JSON.stringify(capped.incomplete));
  // The fourth alike button is pressed once under the cap; the already-visited Quick button slides into its place at a
  // shifted sibling index (`:1`, past `GROUP_TIMEOUT`), and its resting tooltip (`button:1⇢div>div:0>div:0`) is waited for and visited in full.
  assert.ok((capped.skipped ?? []).some((entry) => entry.includes("alike to the 3 of its kind already exercised in full")), JSON.stringify(capped));
  assert.ok(Object.entries(capped.controls).some(([name, counts]) => /button:1⇢div>div:0>div:0$/.test(name) && counts.hover === 2 && counts.click === 3 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1), JSON.stringify(capped.controls));
});

test("the motion sweep hovers a control in a stack that folds when the pointer leaves by coming back in through the stack", { timeout: 300_000 }, async () => {
  const { run, report } = await sweepStories(["FoldsWhenLeft"]);
  for (const motion of ["normal", "reduced"]) {
    const folds = report.attempts.find((a) => a.story === "feel-reach-fixture/FoldsWhenLeft" && a.interaction === "exercise" && a.motion === motion);
    assert.ok(folds, run.output);
    // The older card's Dismiss, which the stack shows only while a pointer is over it, gets both hovers.
    const older = Object.entries(folds.controls).filter(([name]) => /div:0>button:0$/.test(name));
    assert.deepEqual(older.map(([, counts]) => counts.hover), [2], JSON.stringify(folds));
  }
});

test("the motion sweep hovers a card of a stack again where it rests when the stack's fan slides another card over it, and presses it once it rests (#6267)", { timeout: 300_000 }, async () => {
  const { run, report } = await sweepStories(["FanSlidesOver"]);
  for (const motion of ["normal", "reduced"]) {
    const fan = report.attempts.find((a) => a.story === "feel-reach-fixture/FanSlidesOver" && a.interaction === "exercise" && a.motion === motion);
    assert.ok(fan, run.output);
    // The back card, which the middle card slides over as the stack fans out, gets both hovers, and in normal motion each of
    // its three presses, made once it rests rather than where the middle card is sliding over it.
    const back = Object.entries(fan.controls).filter(([name]) => />button:0$/.test(name));
    assert.deepEqual(back.map(([, counts]) => counts.hover), [2], JSON.stringify(fan));
    if (motion === "normal") assert.deepEqual(back.map(([, counts]) => counts.click), [3], JSON.stringify(fan));
  }
});

test("the motion sweep hovers and presses a card that moves itself only once its own slide has ended, not once its easing's tail holds still (#6267)", { timeout: 300_000 }, async () => {
  const { run, report } = await sweepStories(["LandsLate"]);
  for (const motion of ["normal", "reduced"]) {
    const lands = report.attempts.find((a) => a.story === "feel-reach-fixture/LandsLate" && a.interaction === "exercise" && a.motion === motion);
    assert.ok(lands, run.output);
    // The card lets presses through until its slide ends, long after its box stops moving a pixel a frame: both hovers and,
    // in normal motion, all three presses reach it only when they wait for the slide's end.
    const card = Object.entries(lands.controls).filter(([name]) => />button:0$/.test(name));
    assert.deepEqual(card.map(([, counts]) => counts.hover), [2], JSON.stringify(lands));
    if (motion === "normal") assert.deepEqual(card.map(([, counts]) => counts.click), [3], JSON.stringify(lands));
  }
});

test("the motion sweep hovers and presses every link in a hover-opened panel without leaving the menu to close it", { timeout: 300_000 }, async () => {
  const { run, report } = await sweepStories(["HoverPanel"]);
  for (const motion of ["normal", "reduced"]) {
    const panel = report.attempts.find((a) => a.story === "feel-reach-fixture/HoverPanel" && a.interaction === "exercise" && a.motion === motion);
    assert.ok(panel, run.output);
    const links = Object.entries(panel.controls).filter(([name]) => /⇢div>button\[fixture-nav:panel-link\]:[01]$/.test(name));
    assert.equal(links.length, 2, JSON.stringify(panel));
    assert.deepEqual(links.map(([, counts]) => [counts.hover ?? 0, counts.click ?? 0]), [[2, 1], [2, 1]], JSON.stringify(panel));
  }
});

test("the motion sweep follows a shifting listbox, keeps outer clear controls, and recovers shifted or parity-flipped chips on reset", { timeout: 300_000 }, async () => {
  const { run, report } = await sweepStories(["ShiftingChips"]);
  for (const motion of ["normal", "reduced"]) {
    const chips = report.attempts.find((a) => a.story === "feel-reach-fixture/ShiftingChips" && a.interaction === "exercise" && a.motion === motion);
    assert.deepEqual(chips.incomplete, [], run.output);
    assert.ok(!(chips.skipped ?? []).some((entry) => entry.includes("went to")), JSON.stringify(chips.skipped));
    const clear = Object.entries(chips.controls).find(([name]) => name.includes("button[fixture-chips:clear]"));
    assert.ok(clear && clear[1].click === 1 && clear[1].Tab === 1 && clear[1].Enter === 1 && clear[1].Space === 1, JSON.stringify(chips.controls));
    const removes = Object.entries(chips.controls).filter(([name]) => name.includes("button[fixture-chips:chip-remove]"));
    const fullRemoves = removes.filter(([, counts]) => counts.click === 1 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1);
    assert.ok(fullRemoves.length >= 2, JSON.stringify(chips.controls));
  }
});

test("the motion sweep closes a trigger's own open popup before resting for its tooltip, visiting both the tooltip and the menu items in full", { timeout: 300_000 }, async () => {
  const { run, report } = await sweepStories(["TooltipOnMenuTrigger"]);
  for (const motion of ["normal", "reduced"]) {
    const attempt = report.attempts.find((a) => a.story === "feel-reach-fixture/TooltipOnMenuTrigger" && a.interaction === "exercise" && a.motion === motion);
    assert.ok(attempt, run.output);
    assert.deepEqual(attempt.incomplete, [], JSON.stringify(attempt.incomplete));
    // The second button's tooltip is visited in full (3 clicks and keys), not lost when a menu item's close briefly focuses the trigger.
    const moreTip = Object.entries(attempt.controls).find(([name]) => name.endsWith("button:1⇢div>div:0>div:0"));
    assert.ok(moreTip && moreTip[1].hover === 2 && moreTip[1].click === 3 && moreTip[1].Tab === 1 && moreTip[1].Enter === 1 && moreTip[1].Space === 1, JSON.stringify(attempt.controls));
    // Both menu items are still reached after the tooltip visit closed the menu.
    const menuItems = Object.entries(attempt.controls).filter(([name]) => /button:1⇢div>div:\d+$/.test(name));
    assert.equal(menuItems.length, 2, JSON.stringify(attempt.controls));
    assert.ok(menuItems.every(([, counts]) => counts.click === 1 && counts.Enter === 1 && counts.Space === 1), JSON.stringify(menuItems));
  }
});

test("the motion sweep presses three more of a catalogue whose choices each close their popup once, the next, the middle and the last", { timeout: 300_000 }, async () => {
  const { run, report } = await sweepStories(["ClosingCatalogue"]);
  const attempt = (story, interaction, motion) => report.attempts.find((a) => a.story === `feel-reach-fixture/${story}` && a.interaction === interaction && a.motion === motion);
  for (const motion of ["normal", "reduced"]) {
    // A catalogue whose choices each close their popup: past the first three, exercised in full, each press costs opening
    // the popup again, so three more are pressed once, the next, the middle and the last, and skipped names the rest.
    const catalogue = attempt("ClosingCatalogue", "exercise", motion);
    assert.deepEqual(catalogue.incomplete, [], run.output);
    const catalogueChoices = Object.entries(catalogue.controls).filter(([name]) => name.includes("[fixture-picker:choice]"));
    assert.equal(catalogueChoices.filter(([, counts]) => counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1).length, 3, JSON.stringify(catalogue.controls));
    const once = catalogueChoices.filter(([, counts]) => counts.click === 1 && !counts.hover && !counts.Tab).map(([name]) => Number(/>span:(\d+)>/.exec(name)?.[1]));
    assert.deepEqual(once, motion === "normal" ? [3, 8, 13] : [], JSON.stringify(catalogue.controls));
    assert.equal((catalogue.skipped ?? []).filter((entry) => entry.includes("that were gone after their first press")).length, motion === "normal" ? 8 : 0, JSON.stringify(catalogue.skipped));
  }
});

test("the motion sweep presses the commands of the first three menus that alike buttons open, and lists the rest", { timeout: 300_000 }, async () => {
  const { run, report } = await sweepStories(["RowMenus"]);
  for (const motion of ["normal", "reduced"]) {
    const attempt = report.attempts.find((a) => a.story === "feel-reach-fixture/RowMenus" && a.interaction === "exercise" && a.motion === motion);
    assert.deepEqual(attempt.incomplete, [], run.output);
    // Every row's button is exercised in full, opening and closing its menu.
    const triggers = Object.entries(attempt.controls).filter(([name]) => /ul:0>li:\d+>button\[fixture-rows:trigger\]:0$/.test(name));
    assert.equal(triggers.filter(([, counts]) => counts.click === 3 && counts.Tab === 1).length, 5, JSON.stringify(attempt.controls));
    // The commands of the first three rows' menus are exercised in full; those of the last two, the same commands, are listed.
    const commands = Object.entries(attempt.controls).filter(([name]) => /ul:0>li:\d+>div:1>button:\d+$/.test(name));
    assert.deepEqual(commands.filter(([, counts]) => counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1).map(([name]) => Number(/li:(\d+)/.exec(name)[1])).sort(), [0, 0, 1, 1, 2, 2], JSON.stringify(attempt.controls));
    assert.equal((attempt.skipped ?? []).filter((entry) => entry.includes("menus of its kind already had their commands exercised in full")).length, 4, JSON.stringify(attempt.skipped));
  }
});

test("the motion sweep goes back to a menu in a bar a hover shows by hovering what showed it, not by pressing the way there", { timeout: 300_000 }, async () => {
  const { run, report } = await sweepStories(["BarMenu"]);
  for (const motion of ["normal", "reduced"]) {
    const attempt = report.attempts.find((a) => a.story === "feel-reach-fixture/BarMenu" && a.interaction === "exercise" && a.motion === motion);
    // Pressing an item hides its bar, so a way back that presses the item first never reaches the menu: the sweep hovers
    // the item, as a person brings the bar back, and presses More from there, and each choice gets every key.
    assert.deepEqual(attempt.incomplete, [], run.output);
    const choices = Object.entries(attempt.controls).filter(([name]) => />span:1>button:\d+$/.test(name));
    assert.ok(choices.length >= 2 && choices.every(([, counts]) => counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1), JSON.stringify(attempt.controls));
  }
});

test("the motion sweep visits the rows a control's keys drew into a list they moved, three in full and the rest once", { timeout: 300_000 }, async () => {
  const { run, report } = await sweepStories(["KeyDraws"]);
  const attempt = report.attempts.find((a) => a.story === "feel-reach-fixture/KeyDraws" && a.interaction === "exercise" && a.motion === "normal");
  // The field's Enter drew 14 more buttons after its presses, under the list's new place: the sweep visits them as the
  // field's keys revealed them, as one catalogue beside the first 14, the first three of each in full and the rest once.
  assert.deepEqual(attempt.incomplete, [], run.output);
  const items = Object.entries(attempt.controls).filter(([name]) => name.includes("[fixture:item]"));
  assert.equal(items.filter(([, counts]) => counts.click === 3 && counts.Tab === 1).length, 6, JSON.stringify(attempt.controls));
  assert.equal(items.filter(([, counts]) => counts.click === 1 && !counts.Tab).length, 22, JSON.stringify(attempt.controls));
});

test("the motion sweep leaves more of a sampled catalogue that a key drew to its sample, and says so", { timeout: 300_000 }, async () => {
  const { run, report } = await sweepStories(["KeyMore"]);
  const attempt = report.attempts.find((a) => a.story === "feel-reach-fixture/KeyMore" && a.interaction === "exercise" && a.motion === "normal");
  // Each of the first three's Tab drew one more button of their kind: none of the three is pressed, and each is named.
  assert.deepEqual(attempt.incomplete, [], run.output);
  const items = Object.entries(attempt.controls).filter(([name]) => name.includes("[fixture:item]"));
  assert.equal(items.filter(([, counts]) => counts.click === 3 && counts.Tab === 1).length, 3, JSON.stringify(attempt.controls));
  assert.equal(items.filter(([, counts]) => counts.click === 1 && !counts.Tab).length, 11, JSON.stringify(attempt.controls));
  assert.equal(items.length, 14, JSON.stringify(attempt.controls));
  const left = (attempt.skipped ?? []).filter((entry) => entry.includes("alike to the controls of its kind the sweep visited, drawn after their look"));
  assert.equal(left.length, 3, JSON.stringify(attempt.skipped));
});

test("the motion sweep names a list's rows once it has drawn them, after a fresh render and after each press, so it finds each row it queued", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["FillsAfterReset", "FillsAfterPress"]);
  // Clear takes the 18 rows away and Hide closes the 16 rows' panel, so the sweep reaches each row again through a fresh
  // render or through Show, and the rows fill in upward a frame at a time each time: each is still found and pressed.
  const found = Object.fromEntries([["FillsAfterReset", 18], ["FillsAfterPress", 16]].map(([story, rows]) => {
    const exercise = attempt(story, "exercise", "normal");
    const pressed = Object.entries(exercise.controls ?? {}).filter(([name, counts]) => name.includes("[fixture:item]") && counts.click >= 1).length;
    const absent = (exercise.incomplete ?? []).filter((entry) => entry.includes("absent from the page")).length;
    // A row the list redrew is pressed again under a name of its own (`~2`), so a list counts at least its rows.
    return [story, { pressed: pressed >= rows ? `all ${rows}` : `${pressed} of ${rows}`, absent }];
  }));
  assert.deepEqual(found, { FillsAfterReset: { pressed: "all 18", absent: 0 }, FillsAfterPress: { pressed: "all 16", absent: 0 } }, run.output);
});

test("the motion sweep presses a scroller in the gap around the control it holds, so the viewer that control opens stays shut", { timeout: 300_000 }, async () => {
  const { run, report } = await sweepStories(["ScrollerWithViewer"]);
  for (const motion of ["normal", "reduced"]) {
    const attempt = report.attempts.find((a) => a.story === "feel-reach-fixture/ScrollerWithViewer" && a.interaction === "exercise" && a.motion === motion);
    assert.deepEqual(attempt.incomplete, [], run.output);
    const scroller = Object.entries(attempt.controls).find(([name]) => name.endsWith("[fixture-scroller:scroller]:0"));
    assert.ok(scroller, JSON.stringify(attempt.controls));
    // Pressed at its middle, the scroller would press the thumbnail, whose viewer the thumbnail's own turn then shows a second time.
    assert.ok(!(attempt.skipped ?? []).some((reason) => reason.includes("again, the control already visited")), JSON.stringify(attempt.skipped));
    assert.ok(scroller[1].Tab >= 1 && scroller[1].Enter >= 1 && scroller[1].Space >= 1, JSON.stringify(attempt.controls));
  }
});

test("the motion sweep's first look waits for the rows a page draws of its own accord after it mounts, and visits them all", { timeout: 300_000 }, async () => {
  const { attempt, output } = await sweptAlone("feel-reach-fixture/DrawsLate", "drawslate");
  // The list drew its 14 rows a frame at a time after it mounted: the first look holds all of them, so the sweep visits them
  // as one catalogue, the first three in full and the rest once.
  assert.deepEqual(attempt.incomplete, [], output);
  const items = Object.entries(attempt.controls).filter(([name]) => name.includes("[fixture:item]"));
  assert.equal(items.filter(([, counts]) => counts.click === 3 && counts.Tab === 1).length, 3, JSON.stringify(attempt.controls));
  assert.equal(items.filter(([, counts]) => counts.click === 1 && !counts.Tab).length, 11, JSON.stringify(attempt.controls));
});

test("the motion sweep says which alike rows it found between two of its looks and never visited, once they are gone", { timeout: 300_000 }, async () => {
  const { attempt, output } = await sweptAlone("feel-reach-fixture/DrawnBetweenLooks", "betweenlooks");
  // The rows the pointer's first move drew, which the button's press took away, were never queued: each is named.
  assert.deepEqual(Object.keys(attempt.controls).filter((name) => name.includes("[fixture:item]")), [], output);
  const named = attempt.incomplete.filter((entry) => entry.includes("[fixture:item]") && entry.endsWith(": drawn between two of the sweep's looks and gone by its last, so never visited"));
  assert.equal(named.length, 14, JSON.stringify(attempt.incomplete));
});

test("the motion sweep visits every control of a story's first look after its presses have revealed 100 controls", { timeout: 300_000 }, async () => {
  const { attempt, output } = await sweptAlone("feel-reach-fixture/RevealsPastCap", "revealspastcap");
  // The rows' presses drew rows up to 120, each pressed in turn, before the sweep came to Latest, which its first look
  // found after them: the discovery cap stops only what presses revealed, so Latest is still hovered and pressed.
  const rows = Object.entries(attempt.controls).filter(([name, counts]) => name.includes("[fixture:item]") && counts.click >= 1);
  assert.ok(rows.length >= 100, JSON.stringify(attempt.controls));
  const latest = Object.entries(attempt.controls).find(([name]) => name.includes("[fixture:latest]"));
  assert.ok(latest && latest[1].hover >= 1 && latest[1].click >= 1, `${JSON.stringify(attempt.incomplete)}\n${output}`);
});
