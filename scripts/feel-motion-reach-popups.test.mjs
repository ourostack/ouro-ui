import assert from "node:assert/strict";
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

test("the motion sweep goes back to what its own scroll to a control showed, and names what a second scroll doesn't show", { timeout: 600_000 }, async () => {
  const stories = ["ScrollShown", "ScrollShownHidden", "ScrollShownEnds", "ScrollShownMany", "ScrollShownAlike"];
  const { run, attempt } = await sweep([...stories, "ScrollShownOnce"]);
  for (const story of stories) {
    for (const motion of ["normal", "reduced"]) {
      const page = attempt(story, "exercise", motion);
      const shown = Object.entries(page.controls).filter(([name]) => /\[scrollshown:(jump|retry)\]/.test(name));
      assert.equal(shown.length, story === "ScrollShownAlike" ? 2 : 1, `${story} ${motion}: ${JSON.stringify(page)}\n${run.output}`);
      for (const [name, counts] of shown) {
        for (const action of ["hover", "click", "Tab", "Enter", "Space"]) assert.ok(counts[action] >= 1, `${story} ${motion}: ${name} got no ${action}: ${JSON.stringify(counts)}`);
      }
      assert.deepEqual(page.incomplete, [], `${story} ${motion}`);
    }
  }
  const once = attempt("ScrollShownOnce", "exercise", "normal");
  assert.ok(once.incomplete.some((entry) => entry.includes("[scrollshown:jump]: scrolling to ") && entry.includes("did not show it again")), JSON.stringify(once.incomplete));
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

test("the motion sweep reaches what was on the page only between a control's presses with as many presses as showed it", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["PassedPages"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("PassedPages", "exercise", motion);
    // The first press on Previous shows one button, the second another, and the third takes both away.
    for (const part of ["second", "third"]) {
      const found = Object.entries(page.controls).filter(([name]) => name.includes(`:${part}]`)).map(([, counts]) => counts);
      assert.equal(found.length, 1, `${motion} ${part}: ${JSON.stringify(page.controls)}`);
      for (const action of ["hover", "click", "Tab", "Enter", "Space"]) assert.ok(found[0][action] >= 1, `${motion} ${part} ${action}: ${JSON.stringify(found[0])}`);
    }
    assert.deepEqual(page.incomplete, [], run.output);
  }
});

test("the motion sweep says a control is missed when a press puts it where the press before showed another, and not when one only says something else", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["PassedInOnePlace", "PassedAndRenamed"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("PassedInOnePlace", "exercise", motion);
    assert.equal(page.error, undefined, run.output);
    assert.match(page.incomplete.join("\n"), /is another control than its first press showed there, and it was not visited/, JSON.stringify(page));
    const renamed = attempt("PassedAndRenamed", "exercise", motion);
    assert.equal(renamed.error, undefined, run.output);
    assert.doesNotMatch(renamed.incomplete.join("\n"), /is another control than/, JSON.stringify(renamed));
  }
});

// A tooltip's own hovers: two when it is visited, and as many again for another under the same name.
/** The tooltips an exercise should have visited, by the control each is of, that it did not, or whose control or tooltip no pointer rested on. */
const tipsMissed = (exercise, expected) => Object.entries(expected).flatMap(([trigger, tips]) => {
  const rested = (name) => (exercise.controls[name]?.hover ?? 0) > 0;
  const hovered = rested(trigger) && Object.keys(exercise.controls).some((name) => name.startsWith(`${trigger}⇢`) && rested(name));
  return tips.filter((words) => !hovered || !(exercise.tips?.[trigger] ?? []).includes(words)).map((words) => `${trigger}: ${words}`);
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

test("the motion sweep credits no tooltip that changed before it was tried, nor one for another that says the same when it cannot tell whose they are", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["TickingTip", "TipsOfUnknownControls"]);
  for (const motion of ["normal", "reduced"]) {
    const ticking = attempt("TickingTip", "exercise", motion);
    assert.equal(ticking.error, undefined, run.output);
    assert.match(ticking.incomplete.join("\n"), /by the time the sweep acted on it, so it was not visited/, JSON.stringify(ticking));
    assert.deepEqual(ticking.tips ?? {}, {}, JSON.stringify(ticking));
    // Edit's tooltip, then Save's, which only a key's press or a resting pointer after it shows.
    const unknown = attempt("TipsOfUnknownControls", "exercise", motion);
    assert.equal(unknown.error, undefined, run.output);
    assert.deepEqual(unknown.incomplete, [], run.output);
    const visited = Object.values(unknown.tips ?? {}).flat().filter((words) => words === "Edit the title");
    assert.ok(visited.length >= 2, JSON.stringify(unknown));
  }
});

test("the motion sweep takes the Dismiss button beside a popup for a control only while the popup is open", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["GlimpsedPopup", "OpenedCombobox", "ReopenedAtExit", "PanelReopened", "OnlyClosingPopup"]);
  for (const motion of ["normal", "reduced"]) {
    // First seen as its popup leaves, it is no control, and nor is what the popup holds; the Undo beside them, which works, is pressed.
    const glimpsed = attempt("GlimpsedPopup", "exercise", motion);
    assert.equal(glimpsed.error, undefined, run.output);
    assert.deepEqual(glimpsed.incomplete, [], run.output);
    assert.ok(Object.entries(glimpsed.controls).some(([name, actions]) => name.endsWith("[feel:undo]") && actions.click >= 1), JSON.stringify(glimpsed.controls));
    assert.ok(!Object.keys(glimpsed.controls).some((name) => /\[feel:(popup-dismiss|choice)\](:\d+)?$/.test(name)), JSON.stringify(glimpsed.controls));
    assert.ok(!(glimpsed.skipped ?? []).some((entry) => entry.includes("[feel:popup-dismiss]")), JSON.stringify(glimpsed.skipped));
    // While the popup is open it is found, named from the input that owns the popup, and passed over as visually hidden.
    const opened = attempt("OpenedCombobox", "exercise", motion);
    assert.equal(opened.error, undefined, run.output);
    assert.deepEqual(opened.incomplete, [], run.output);
    assert.ok(opened.skipped.some((entry) => entry.includes("[combobox:input]⇢") && entry.includes("[combobox:popup-dismiss]: visually hidden")), JSON.stringify(opened.skipped));
    // Opened again during its exit, a popup keeps the exit's mark for a frame. What it holds and its Dismiss button are found
    // then too, while those of another popup on its way out are not, wherever that one sits.
    const reopened = attempt("ReopenedAtExit", "exercise", motion);
    assert.equal(reopened.error, undefined, run.output);
    assert.deepEqual(reopened.incomplete, [], run.output);
    assert.deepEqual(
      reopened.skipped.flatMap((entry) => /^(\S*\[feel[\w-]*:popup-dismiss\]:\d+): visually hidden/.exec(entry)?.[1] ?? []).sort(),
      [1, 3, 4].map((parent) => `div:0>div:0>div:${parent}>span[feel:popup-dismiss]:1`),
      JSON.stringify(reopened.skipped),
    );
    assert.equal(Object.entries(reopened.controls).filter(([name, actions]) => /\[feel:choice\](:\d+)?$/.test(name) && actions.click >= 1).length, 3, JSON.stringify(reopened.controls));
    assert.ok(!Object.keys(reopened.controls).some((name) => name.includes("[feel:leaving-choice]")), JSON.stringify(reopened.controls));
    // A panel opened again during its exit, beside the one it replaces, has a link of its own, told from the leaving panel's
    // in the same place, so both links are pressed and keyed.
    const panels = attempt("PanelReopened", "exercise", motion);
    assert.equal(panels.error, undefined, run.output);
    assert.deepEqual(panels.incomplete, [], run.output);
    const links = Object.entries(panels.controls).filter(([name]) => /^div:0>div:0>div:2>div:\d+>button:0(~\d+)?$/.test(name));
    assert.equal(links.length, 2, JSON.stringify(panels.controls));
    assert.ok(links.every(([, counts]) => counts.click >= 1 && counts.Tab >= 1 && counts.Enter >= 1 && counts.Space >= 1), JSON.stringify(panels.controls));
    // The reopened panel counts as open beside the leaving one: a control after both is second, as it is once the other
    // has gone, and the part that panel holds is a second of its kind. So a fresh page, where the panel opens alone with no
    // mark, answers to the same names, and their keys are pressed there.
    const closes = Object.entries(panels.controls).filter(([name]) => name.includes("[feel:close]"));
    assert.deepEqual(closes.map(([name]) => name).sort(), ["div:0>div:0>div:2>button[feel:close]:1", "div:0>div:0>div:2>div:0>button[feel:close]:1"], JSON.stringify(panels.controls));
    assert.ok(closes.every(([, counts]) => counts.click >= 1 && counts.Tab >= 1 && counts.Enter >= 1 && counts.Space >= 1), JSON.stringify(panels.controls));
    // A page with nothing else to operate was not measured, and the report says the popup was closing.
    const closing = attempt("OnlyClosingPopup", "exercise", motion);
    assert.match(closing.incomplete.join("\n"), /no control the sweep can operate, though the page has 1: \S*\[feel:popup-dismiss\](:\d+)? \(in a closing popup\)$/);
  }
});

test("the motion sweep names what is beside a leaving popup as if the popup had gone, and gives a leaving Dismiss button's name to no other", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["SwappedPopup", "LeavingNearby", "NoneLeaving"]);
  const dismissed = (report) => (report.skipped ?? []).filter((entry) => /\[feel:popup-dismiss\](:\d+)?(~\d+)?: visually hidden/.test(entry));
  for (const motion of ["normal", "reduced"]) {
    // The popup that takes another's place holds a choice and a Dismiss button of its own, though the first one's are still
    // in the page as they are found.
    const swapped = attempt("SwappedPopup", "exercise", motion);
    assert.equal(swapped.error, undefined, run.output);
    assert.deepEqual(swapped.incomplete, [], run.output);
    assert.equal(new Set(dismissed(swapped)).size, 2, JSON.stringify(swapped.skipped));
    const choices = Object.entries(swapped.controls).filter(([name]) => name.includes("[feel:choice]"));
    assert.equal(choices.length, 2, JSON.stringify(swapped.controls));
    assert.ok(choices.every(([, counts]) => counts.click >= 1 && counts.Tab >= 1 && counts.Enter >= 1 && counts.Space >= 1), JSON.stringify(swapped.controls));
    // Every control has the name it has on the page where nothing is leaving, and is pressed and keyed under it.
    const nearby = attempt("LeavingNearby", "exercise", motion);
    const none = attempt("NoneLeaving", "exercise", motion);
    for (const report of [nearby, none]) {
      assert.equal(report.error, undefined, run.output);
      assert.deepEqual(report.incomplete, [], run.output);
      assert.ok(Object.values(report.controls).every((counts) => counts.click >= 1 && counts.Tab >= 1 && counts.Enter >= 1 && counts.Space >= 1), JSON.stringify(report.controls));
    }
    assert.equal(Object.keys(none.controls).length, 8, JSON.stringify(none.controls));
    assert.deepEqual(Object.keys(nearby.controls).sort(), Object.keys(none.controls).sort());
    assert.equal(dismissed(none).length, 4, JSON.stringify(none.skipped));
    assert.deepEqual(dismissed(nearby).sort(), dismissed(none).sort());
  }
});
