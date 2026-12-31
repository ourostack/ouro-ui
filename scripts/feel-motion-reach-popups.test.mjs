import assert from "node:assert/strict";
import { sameTip } from "../feel/motion-tips.mts";
import { test } from "node:test";
import { sweep } from "./feel-reach-sweep.mjs";

test("the motion sweep lists as incomplete a catalogue only a key shows, which it does not visit, and credits none of it", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["KeyShownCatalogue"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("KeyShownCatalogue", "exercise", motion);
    // Space on Scroll shows 14 options, gone again once focus leaves Scroll: none is counted, and one entry says why.
    assert.deepEqual(Object.keys(page.controls).filter((name) => name.includes("[keycat:option]")), [], JSON.stringify(page.controls));
    const listed = page.incomplete.filter((entry) => entry.includes("[keycat:option]"));
    assert.equal(listed.length, 1, `${JSON.stringify(page.incomplete)}\n${run.output}`);
    assert.match(listed[0], /: Space on \S*\[keycat:scroll\]\S* showed it and 13 more of its catalogue, which the sweep leaves to that catalogue's sample, and none was visited$/);
  }
});

test("the motion sweep lists a catalogue two controls' keys show in parts once, naming how many each key showed, and credits none of it", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["KeyShownShared"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("KeyShownShared", "exercise", motion);
    assert.deepEqual(Object.keys(page.controls).filter((name) => name.includes("[keyshared:option]")), [], JSON.stringify(page.controls));
    const listed = page.incomplete.filter((entry) => entry.includes("[keyshared:option]"));
    assert.equal(listed.length, 1, `${JSON.stringify(page.incomplete)}\n${run.output}`);
    // Enter on First showed slots 5 to 12, the first met; Space on First 1 to 8; Space on Second 9 to 14.
    assert.match(listed[0], /^\S*\[keyshared:option\]\S*: Enter on \S*\[keyshared:first\]\S* showed it and 7 more of its catalogue, Space on \S*\[keyshared:first\]\S* showed 8 of its catalogue and Space on \S*\[keyshared:second\]\S* showed 6 of its catalogue, 14 in all, which the sweep leaves to that catalogue's sample, and none was visited$/);
  }
});

test("the motion sweep goes back to what a key showed through a key that opens nothing, not one whose popup covers it", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["KeyShownUnderMenu"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("KeyShownUnderMenu", "exercise", motion);
    const [jump] = Object.entries(page.controls).filter(([name]) => name.includes("[keyshown:jump]")).map(([, counts]) => counts);
    assert.ok(jump?.click >= 1 && jump?.Tab >= 1 && jump?.Enter >= 1 && jump?.Space >= 1, JSON.stringify(page.controls));
    assert.ok(!page.incomplete.some((entry) => entry.includes("[keyshown:jump]")), run.output);
  }
});

test("the motion sweep waits for the tooltip a Tab's keyboard focus shows on its trigger, and visits it through that trigger, not the key", { timeout: 300_000 }, async () => {
  const stories = ["FocusTipLate", "FocusTipDisabled", "FocusTipSuppressed", "FocusTipHop", "FocusTipLeaves", "FocusTipSlow", "FocusTipStray", "FocusTipTwo", "FocusTipChanged"];
  const { run, attempt } = await sweep(stories);
  // A tooltip is named for its trigger (`<trigger>⇢div…`), held off with a reason as each trigger here is.
  const tips = (row) => Object.entries(row.controls).filter(([name]) => /⇢div(>div:0)+$/.test(name));
  for (const motion of ["normal", "reduced"]) {
    const row = (story) => attempt(story, "exercise", motion);
    for (const story of stories.filter((name) => !["FocusTipChanged", "FocusTipSlow", "FocusTipStray"].includes(name))) assert.deepEqual(row(story).incomplete, [], `${story} ${motion}: ${run.output}`);
    // The tooltip shows six frames after focus lands, and once Send's popup code has loaded: each is visited, and takes no key.
    for (const story of ["FocusTipLate", "FocusTipDisabled"]) {
      const shown = tips(row(story));
      assert.equal(shown.length, 1, `${story} ${motion}: ${JSON.stringify(row(story).controls)}`);
      assert.ok(shown[0][1].hover >= 1 && shown[0][1].click >= 1 && !shown[0][1].Tab, `${story} ${motion}: ${JSON.stringify(shown)}`);
    }
    // Two held-off triggers whose tooltips take the same spot in turn: each tooltip is its own trigger's, and both are visited.
    const two = tips(row("FocusTipTwo"));
    assert.equal(two.length, 2, `${motion}: ${JSON.stringify(row("FocusTipTwo").controls)}`);
    assert.notEqual(two[0][0].split("⇢")[0], two[1][0].split("⇢")[0], JSON.stringify(two));
    assert.ok(two.every(([, counts]) => counts.hover >= 1 && counts.click >= 1), JSON.stringify(two));
    // An open menu keeps its trigger's tooltip shut, and a trigger that hands focus on has none: nothing is waited for.
    for (const story of ["FocusTipSuppressed", "FocusTipHop"]) {
      assert.deepEqual(tips(row(story)), [], `${story} ${motion}: ${JSON.stringify(row(story).controls)}`);
      assert.ok(!(row(story).skipped ?? []).some((entry) => entry.includes("took keyboard focus")), `${story} ${motion}: ${JSON.stringify(row(story).skipped)}`);
    }
    // Focus that leaves as the tooltip arrives leaves no tooltip to visit, and says so.
    assert.deepEqual(tips(row("FocusTipLeaves")), [], JSON.stringify(row("FocusTipLeaves").controls));
    assert.ok((row("FocusTipLeaves").skipped ?? []).some((entry) => entry.endsWith("and focus left it before its tooltip settled")), JSON.stringify(row("FocusTipLeaves").skipped));
    // An arrival still running at the deadline is not taken: a miss the exercise lists as incomplete, credited to no key.
    assert.deepEqual(tips(row("FocusTipSlow")), [], JSON.stringify(row("FocusTipSlow").controls));
    assert.ok(row("FocusTipSlow").incomplete.some((entry) => /and its tooltip \S+ was still arriving after [\d.]+ s$/.test(entry)), JSON.stringify(row("FocusTipSlow").incomplete));
    // A tooltip with no one owner is not named for the trigger focus is on: a miss, incomplete under its own name, and
    // neither credited to the key nor pressed.
    const stray = row("FocusTipStray");
    assert.deepEqual(Object.keys(stray.controls).filter((name) => name.startsWith("div{}")), [], JSON.stringify(stray.controls));
    assert.ok(!stray.incomplete.some((entry) => /^div\{\}\S*: (not reachable|gone before|unjudged)/.test(entry)), JSON.stringify(stray.incomplete));
    assert.ok(stray.incomplete.some((entry) => /and its tooltip div\{\}:\d+\S* is not named for it$/.test(entry)), JSON.stringify(stray.incomplete));
    // On a fresh render the trigger is another: the exercise says so, and that trigger's tooltip is not visited in its place.
    const changed = row("FocusTipChanged");
    assert.ok(changed.incomplete.some((entry) => entry.endsWith("says something else now")), `${motion}: ${JSON.stringify(changed.incomplete)}`);
    assert.ok(tips(changed).every(([, counts]) => !counts.hover && !counts.click), JSON.stringify(changed.controls));
  }
});

test("the motion sweep visits a control only typing reveals, by typing on its field again", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["TypedReveal"]);
  for (const motion of ["normal", "reduced"]) {
    const field = attempt("TypedReveal", "exercise", motion);
    assert.deepEqual(field.incomplete, [], run.output);
    const controls = Object.entries(field.controls);
    // The field, Reset, and Clear, which Reset emptied away before the sweep reached it, so a fresh render and typing brought it back.
    assert.equal(controls.length, 3, JSON.stringify(field.controls));
    assert.ok(controls.some(([, counts]) => counts.typing >= 1), JSON.stringify(field.controls));
    assert.equal(controls.filter(([name, counts]) => /button/.test(name) && counts.click >= 1).length, 2, JSON.stringify(field.controls));
    assert.ok(field.actions.reset >= 1, JSON.stringify(field.actions));
  }
});

test("the motion sweep does not credit a field's typing with what its replay typed into another field", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["TypedElsewhere"]);
  for (const motion of ["normal", "reduced"]) {
    const fields = attempt("TypedElsewhere", "exercise", motion);
    assert.ok(fields.incomplete.some((entry) => / typing on the way reached .+, not .+ as when it revealed .*button/.test(entry)), run.output);
    // Reset only: Clear, which Reset emptied away, comes back only by typing into the other field, which earns it nothing.
    assert.equal(Object.keys(fields.controls).filter((name) => /button/.test(name)).length, 1, JSON.stringify(fields.controls));
  }
});

test("the motion sweep closes an open popup that covers a control with Escape, as a person does, and reaches the control", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["OpenMenuCovers"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("OpenMenuCovers", "exercise", motion);
    assert.ok(!page.incomplete.some((entry) => /not reachable by pointer/.test(entry)), run.output);
    assert.ok(page.actions.Escape >= 1, JSON.stringify(page.actions));
    const beside = Object.entries(page.controls).filter(([name]) => /\[fixture:beside\]/.test(name));
    assert.ok(beside.length === 1 && beside[0][1].click >= 1, JSON.stringify(page.controls));
    // The repeated hovers too: their fresh render opens the story's menu again, and it gives way to Escape there as well.
    const frequent = attempt("OpenMenuCovers", "frequent", motion);
    assert.ok(!frequent.incomplete.some((entry) => /\[fixture:beside\]: not reachable for repeated hover/.test(entry)), JSON.stringify(frequent.incomplete));
    assert.ok(frequent.actions.Escape >= 1, JSON.stringify(frequent.actions));
    const hovered = Object.entries(frequent.controls ?? {}).filter(([name]) => /\[fixture:beside\]/.test(name));
    assert.ok(hovered.length === 1 && hovered[0][1].hover >= 1, JSON.stringify(frequent.controls));
  }
});

test("the motion sweep presses no Escape for a plain layer, closes stacked popups one by one, and tries a popup that ignores Escape once", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["UnrelatedPopupCover", "StackedPopups", "IgnoredPopup"]);
  for (const motion of ["normal", "reduced"]) {
    // A plain layer covers the button while an unrelated menu stands open: no Escape, and the button stays covered.
    const unrelated = attempt("UnrelatedPopupCover", "exercise", motion);
    assert.equal(unrelated.actions.Escape, undefined, JSON.stringify(unrelated.actions));
    assert.ok(unrelated.incomplete.some((entry) => /not reachable by pointer: .*its middle hits div/.test(entry)), run.output);
    // Two popups, one over the other: closing the top one uncovers the next, which is closed in its own right.
    const stacked = attempt("StackedPopups", "exercise", motion);
    assert.ok(!stacked.incomplete.some((entry) => /not reachable by pointer/.test(entry)), run.output);
    assert.ok(stacked.actions.Escape >= 2, JSON.stringify(stacked.actions));
    assert.equal(Object.keys(stacked.controls).filter((name) => /button/.test(name)).length, 2, JSON.stringify(stacked.controls));
    // A popup that ignores Escape is tried once in the exercise, however many controls it covers or fresh renders bring it back.
    const ignored = attempt("IgnoredPopup", "exercise", motion);
    assert.equal(ignored.actions.Escape, 1, JSON.stringify(ignored.actions));
    assert.ok(ignored.incomplete.filter((entry) => /not reachable by pointer/.test(entry)).length >= 2, run.output);
  }
});

test("the motion sweep presses no Escape on a story's popup its own press closed and opened again on the same node", { timeout: 300_000 }, async () => {
  const { run, report } = await sweep(["ReopenedPopup"]);
  const attempts = report.attempts.filter((a) => a.story === "feel-reach-fixture/ReopenedPopup");
  assert.ok(attempts.length > 0 && attempts.every((a) => !a.error), run.output);
  // An Escape the reopened popup took would show Wrong: no attempt may name it anywhere.
  for (const a of attempts) {
    const named = [...Object.keys(a.controls ?? {}), ...a.incomplete, ...(a.skipped ?? [])].filter((entry) => entry.includes("[fixture:wrong]"));
    assert.deepEqual(named, [], JSON.stringify(a));
  }
  // The story's own popup, as a fresh render draws it, still gives way to Escape so Beside is reached.
  for (const motion of ["normal", "reduced"]) {
    const exercise = attempts.find((a) => a.interaction === "exercise" && a.motion === motion);
    assert.ok(exercise.actions.Escape >= 1, JSON.stringify(exercise));
    assert.ok(!exercise.incomplete.some((entry) => /not reachable by pointer/.test(entry)), run.output);
    const beside = Object.entries(exercise.controls).filter(([name]) => /\[fixture:beside\]/.test(name));
    assert.ok(beside.length === 1 && beside[0][1].click >= 1, JSON.stringify(exercise));
  }
});

test("the motion sweep opens and closes again only what opens a menu, and only hovers again a menu's items, which act and close it", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["MenuOpeners"]);
  for (const motion of ["normal", "reduced"]) {
    const frequent = attempt("MenuOpeners", "frequent", motion);
    const named = (part) => Object.entries(frequent.controls ?? {}).filter(([name]) => name.includes(`[menu:${part}]`));
    // The bar trigger opens and closes its real menu with every repeated press: each press lands and flips the state it
    // says, so no press is said to have opened or closed nothing.
    const [[triggerName, trigger]] = named("bar-trigger");
    assert.equal(trigger.menu, 4, JSON.stringify(frequent.controls));
    const nothing = (name) => (frequent.skipped ?? []).filter((entry) => entry.startsWith(`${name}: its menu press `) && entry.endsWith("so it opened or closed nothing"));
    assert.deepEqual(nothing(triggerName), [], JSON.stringify(frequent.skipped));
    // A button that says it opens a menu and never does: its presses land, and each is said to have opened or closed nothing.
    const [[stuckName, stuck]] = Object.entries(frequent.controls ?? {}).filter(([name]) => name.includes("[fixture:stuck]"));
    assert.equal(stuck.menu, 4, JSON.stringify(frequent.controls));
    assert.equal(nothing(stuckName).length, 4, JSON.stringify(frequent.skipped));
    // The items and the checkbox item are hovered again, twice, and never pressed as openers, so none goes missing.
    for (const part of ["item", "checkbox-item"]) {
      const items = named(part);
      assert.ok(items.length >= 1 && items.every(([, counts]) => counts.hover === 2 && !counts.menu), JSON.stringify(frequent.controls));
    }
    assert.ok(!frequent.incomplete.some((entry) => entry.includes("menu trigger not reachable")), run.output);
    assert.equal(frequent.actions.reset, undefined, JSON.stringify(frequent.actions));
    // The submenu trigger, which says it opens a menu, keeps its repeated presses.
    const [[, submenu]] = named("submenu-trigger");
    assert.ok(submenu.menu >= 1, JSON.stringify(frequent.controls));
  }
});

/** The tooltips an exercise should have visited, by the control each is of, that it did not, or whose control or tooltip no pointer rested on. */
const tipsMissed = (exercise, expected) => Object.entries(expected).flatMap(([trigger, tips]) => {
  const rested = (exercise.controls[trigger]?.hover ?? 0) > 0;
  return tips.filter((words) => !rested || !(exercise.tips?.[trigger] ?? []).some((tip) => tip.words === words && tip.hovers > 0))
    .map((words) => `${trigger}: ${words}`);
});

test("a tooltip the pointer never rested on is missed, though another of the same control's was hovered", () => {
  const tip = (words, hovers) => ({ words, tooltip: "button⇢div", hovers });
  const exercise = { controls: { button: { hover: 2 }, "button⇢div": { hover: 2 } }, tips: { button: [tip("Mute", 2), tip("Unmute", 0)] } };
  assert.deepEqual(tipsMissed(exercise, { button: ["Mute", "Unmute"] }), ["button: Unmute"]);
});

test("the motion sweep visits the tooltip a key shows on the control it moves focus to by resting the pointer on that control", { timeout: 300_000 }, async () => {
  // The controls each story's keys move focus onto, with their tooltips: Close, each reaction and each reaction left.
  const expected = {
    KeyOpensOntoTip: { "div:0>div:0>aside:1>…>button[thread-rail:close]": ["Close threadEsc"] },
    KeyReactsOntoTip: { "div:0>div:0>div:0>…>button[reaction-bar:reaction]": ["You and Jo Rivera"], "div:0>div:0>div:0>button[reaction-bar:quick]:1": ["Heart"], "div:0>div:0>div:0>button[reaction-bar:quick]:2": ["Laugh"] },
    KeyRemovesOntoTip: { "div:0>div:0>button:0": ["You chose Like"], "div:0>div:0>button:1": ["You chose Love"], "div:0>div:0>button:2": ["You chose Laugh"] },
  };
  const { run, attempt } = await sweep(Object.keys(expected));
  const missed = [];
  for (const motion of ["normal", "reduced"]) {
    for (const [story, tips] of Object.entries(expected)) {
      const exercise = attempt(story, "exercise", motion);
      assert.equal(exercise.error, undefined, run.output);
      const unseen = tipsMissed(exercise, tips);
      if (exercise.incomplete.length > 0 || unseen.length > 0) missed.push({ story, motion, unseen, incomplete: exercise.incomplete, tips: exercise.tips });
    }
  }
  assert.equal(missed.length, 0, JSON.stringify(missed, null, 1));
});

test("the motion sweep visits the tooltip a key shows and no other in its place, by whichever way shows it again, and says so when none does", { timeout: 300_000 }, async () => {
  // A key changes what a control's tooltip says, or puts another control in its place, and the tooltip it then shows is visited.
  const expected = {
    KeySwapsOntoTip: { "div:0>div:0>button:0": ["Save your changes"] },
    KeyTurnsTip: { "div:0>div:0>button:1": ["Unmute"] },
    KeySwapsUnderMenu: { "div:0>div:0>button:2": ["Edit the title", "Save your changes"] },
    KeysShareTip: { "div:0>div:0>div:0>button:0": ["View the title", "Save your changes"] },
  };
  const { run, attempt } = await sweep([...Object.keys(expected), "KeyTipNeverAgain"]);
  const missed = [];
  for (const motion of ["normal", "reduced"]) {
    for (const [story, tips] of Object.entries(expected)) {
      const exercise = attempt(story, "exercise", motion);
      assert.equal(exercise.error, undefined, run.output);
      const unseen = tipsMissed(exercise, tips);
      if (exercise.incomplete.length > 0 || unseen.length > 0) missed.push({ story, motion, unseen, incomplete: exercise.incomplete, tips: exercise.tips, skipped: exercise.skipped });
    }
    const never = attempt("KeyTipNeverAgain", "exercise", motion);
    assert.equal(never.error, undefined, run.output);
    if (!never.incomplete.some((line) => /showed this tooltip of .*nothing showed it again, so it was not visited/.test(line))) missed.push({ story: "KeyTipNeverAgain", motion, incomplete: never.incomplete, tips: never.tips, skipped: never.skipped });
  }
  assert.equal(missed.length, 0, JSON.stringify(missed, null, 1));
});

test("a tooltip with no control to tell it by is never taken for a control's tooltip that says the same", () => {
  const trigger = { name: "button", look: "a", off: false, own: true };
  const owned = { says: "1", words: "Saved", trigger };
  const ownerless = { says: "1", words: "Saved" };
  assert.equal(sameTip(owned, ownerless), false);
  assert.equal(sameTip(ownerless, owned), false);
  assert.equal(sameTip(ownerless, { ...ownerless }), true);
  assert.equal(sameTip(owned, { ...owned, trigger: { ...trigger, look: "b" } }), true);
});

test("the motion sweep presses each control of a bar the story showed before it rests on their tooltips", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["TipsBesideShownBar"], ["--story-timeout", "90"]);
  for (const motion of ["normal", "reduced"]) {
    const bar = attempt("TipsBesideShownBar", "exercise", motion);
    assert.equal(bar.error, undefined, run.output);
    assert.deepEqual(bar.incomplete, [], JSON.stringify(bar));
    const pressed = Object.entries(bar.controls).filter(([name]) => !name.includes("⇢")).map(([, counts]) => counts.click);
    assert.ok(pressed.length === 2 && pressed.every((clicks) => clicks > 0), JSON.stringify(bar.controls));
  }
});

test("the motion sweep visits tooltips before and after a pointer press changes or replaces their trigger", { timeout: 300_000 }, async () => {
  const expected = {
    KeySwapsOntoTip: { "div:0>div:0>button:0": ["Edit the title", "Save your changes"] },
    KeyTurnsTip: { "div:0>div:0>button:1": ["Mute", "Unmute"] },
  };
  const { run, attempt } = await sweep(Object.keys(expected), ["--story-timeout", "90"]);
  for (const motion of ["normal", "reduced"]) {
    for (const [story, tips] of Object.entries(expected)) {
      const exercise = attempt(story, "exercise", motion);
      assert.equal(exercise.error, undefined, run.output);
      assert.deepEqual(tipsMissed(exercise, tips), [], JSON.stringify({ story, motion, tips: exercise.tips, incomplete: exercise.incomplete }));
      assert.deepEqual(exercise.incomplete, [], JSON.stringify({ story, motion, incomplete: exercise.incomplete }));
    }
  }
});
