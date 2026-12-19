import assert from "node:assert/strict";
import { test } from "node:test";
import { sweep, sweptAlone } from "./feel-reach-sweep.mjs";

test("the motion sweep keeps the page when a form stops its submit at the form, and ends a story that leaves the page at once, saying where it went", { timeout: 300_000 }, async () => {
  const { run, report } = await sweep(["SubmitStopped", "LeavesPage"], ["--story-timeout", "60"]);
  const of = (story) => report.attempts.filter((a) => a.story === `feel-reach-fixture/${story}`);
  // The submit the form stops is still cancelled, so every press and key lands on a page that stays: none errs.
  const stopped = of("SubmitStopped");
  assert.deepEqual(stopped.filter((a) => a.error).map((a) => a.error), [], run.output);
  for (const motion of ["normal", "reduced"]) {
    const exercise = stopped.find((a) => a.interaction === "exercise" && a.motion === motion);
    assert.deepEqual(exercise?.incomplete, [], JSON.stringify(exercise));
    const controls = Object.values(exercise.controls);
    assert.equal(controls.length, 2, JSON.stringify(exercise.controls));
    assert.ok(controls.every((counts) => counts.click === 3 && counts.Enter === 1), JSON.stringify(exercise.controls));
  }
  // A page left by script ends the story at its first press, naming the address, rather than at the story's time limit.
  // With two workers each motion pass runs in its own worker, so each pass says where its page went, and is unmeasured.
  const left = of("LeavesPage");
  assert.deepEqual(left.map((a) => a.motion).sort(), ["normal", "reduced"], JSON.stringify(left));
  for (const attempt of left) {
    assert.match(attempt.error, new RegExp(`^the page left for GET http://[^ ]+/motion\\.html\\?left during the ${attempt.motion} exercise, a navigation nothing cancelled; all its measures are unmeasured$`), JSON.stringify(left));
    assert.equal(attempt.interaction, "exercise");
    assert.equal(attempt.result, undefined);
  }
  // In one worker the story is whole: the first pass leaves, and the story ends there.
  const whole = await sweep(["LeavesPage"]);
  const alone = whole.report.attempts.filter((a) => a.story === "feel-reach-fixture/LeavesPage");
  assert.equal(alone.length, 1, JSON.stringify(alone));
  assert.match(alone[0].error, /^the page left for GET http:\/\/[^ ]+\/motion\.html\?left during the normal exercise/, JSON.stringify(alone));
});

test("the motion sweep presses three more of a catalogue whose choices each close their popup once, the next, the middle and the last", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["ClosingCatalogue"]);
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
  const { run, attempt } = await sweep(["RowMenus"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("RowMenus", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    // Every row's button is exercised in full, opening and closing its menu.
    const triggers = Object.entries(row.controls).filter(([name]) => /ul:0>li:\d+>button\[fixture-rows:trigger\]:0$/.test(name));
    assert.equal(triggers.filter(([, counts]) => counts.click === 3 && counts.Tab === 1).length, 5, JSON.stringify(row.controls));
    // The commands of the first three rows' menus are exercised in full; those of the last two, the same commands, are listed.
    const commands = Object.entries(row.controls).filter(([name]) => /ul:0>li:\d+>div:1>button:\d+$/.test(name));
    assert.deepEqual(commands.filter(([, counts]) => counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1).map(([name]) => Number(/li:(\d+)/.exec(name)[1])).sort(), [0, 0, 1, 1, 2, 2], JSON.stringify(row.controls));
    assert.equal((row.skipped ?? []).filter((entry) => entry.includes("menus of its kind already had their commands exercised in full")).length, 4, JSON.stringify(row.skipped));
  }
});

test("the motion sweep goes back to a menu in a bar a hover shows by hovering what showed it, not by pressing the way there", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["BarMenu"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("BarMenu", "exercise", motion);
    // Pressing an item hides its bar, so a way back that presses the item first never reaches the menu: the sweep hovers
    // the item, as a person brings the bar back, and presses More from there, and each choice gets every key.
    assert.deepEqual(row.incomplete, [], run.output);
    const choices = Object.entries(row.controls).filter(([name]) => />span:1>button:\d+$/.test(name));
    assert.ok(choices.length >= 2 && choices.every(([, counts]) => counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1), JSON.stringify(row.controls));
  }
});

test("the motion sweep visits the rows a control's keys drew into a list they moved, three in full and the rest once", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["KeyDraws"]);
  const row = attempt("KeyDraws", "exercise", "normal");
  // The field's Enter drew 14 more buttons after its presses, under the list's new place: the sweep visits them as the
  // field's keys revealed them, as one catalogue beside the first 14, the first three of each in full and the rest once.
  assert.deepEqual(row.incomplete, [], run.output);
  const items = Object.entries(row.controls).filter(([name]) => name.includes("[fixture:item]"));
  assert.equal(items.filter(([, counts]) => counts.click === 3 && counts.Tab === 1).length, 6, JSON.stringify(row.controls));
  assert.equal(items.filter(([, counts]) => counts.click === 1 && !counts.Tab).length, 22, JSON.stringify(row.controls));
});

test("the motion sweep leaves more of a sampled catalogue that a key drew to its sample, and says so", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["KeyMore"]);
  const row = attempt("KeyMore", "exercise", "normal");
  // Each of the first three's Tab drew one more button of their kind: none of the three is pressed, and each is named.
  assert.deepEqual(row.incomplete, [], run.output);
  const items = Object.entries(row.controls).filter(([name]) => name.includes("[fixture:item]"));
  assert.equal(items.filter(([, counts]) => counts.click === 3 && counts.Tab === 1).length, 3, JSON.stringify(row.controls));
  assert.equal(items.filter(([, counts]) => counts.click === 1 && !counts.Tab).length, 11, JSON.stringify(row.controls));
  assert.equal(items.length, 14, JSON.stringify(row.controls));
  const left = (row.skipped ?? []).filter((entry) => entry.includes("alike to the controls of its kind the sweep visited, drawn after their look"));
  assert.equal(left.length, 3, JSON.stringify(row.skipped));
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
  const { run, attempt } = await sweep(["ScrollerWithViewer"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("ScrollerWithViewer", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    const scroller = Object.entries(row.controls).find(([name]) => name.endsWith("[fixture-scroller:scroller]:0"));
    assert.ok(scroller, JSON.stringify(row.controls));
    // Pressed at its middle, the scroller would press the thumbnail, whose viewer the thumbnail's own turn then shows a second time.
    assert.ok(!(row.skipped ?? []).some((reason) => reason.includes("again, the control already visited")), JSON.stringify(row.skipped));
    assert.ok(scroller[1].Tab >= 1 && scroller[1].Enter >= 1 && scroller[1].Space >= 1, JSON.stringify(row.controls));
  }
});

test("the motion sweep visits a control only a key reveals, instead of leaving it for the last look", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["KeyOpensViewer"]);
  for (const motion of ["normal", "reduced"]) {
    const row = attempt("KeyOpensViewer", "exercise", motion);
    assert.deepEqual(row.incomplete, [], run.output);
    assert.ok(Object.values(row.controls).some((counts) => counts.click >= 1 && counts.Tab >= 1), JSON.stringify(row.controls));
  }
});

test("the motion sweep visits a component's part only a key shows, though the part has a catalogue, as a list's Jump to latest does", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["KeyShownPart"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("KeyShownPart", "exercise", motion);
    // Jump, which only Space on Scroll shows, is visited through that key, by pointer and by every key that reaches it.
    const [jump] = Object.entries(page.controls).filter(([name]) => name.includes("[keyshown:jump]")).map(([, counts]) => counts);
    assert.ok(jump?.click >= 1 && jump?.Tab >= 1 && jump?.Enter >= 1 && jump?.Space >= 1, JSON.stringify(page.controls));
    assert.ok(!page.incomplete.some((entry) => entry.includes("[keyshown:jump]")), run.output);
  }
});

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

test("the motion sweep visits one popup opener a key showed through that key, and what it opens, and credits none of its alike rows", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["KeyShownOpener", "KeyShownOpenerTwo"]);
  for (const motion of ["normal", "reduced"]) {
    for (const story of ["KeyShownOpener", "KeyShownOpenerTwo"]) {
      const page = attempt(story, "exercise", motion);
      const rows = Object.entries(page.controls).filter(([name]) => name.endsWith("[keyopener:row]") || /\[keyopener:row\]:\d+$/.test(name));
      // Space on B showed Effort (and Speed): the first row is visited through that key, by pointer and by every key.
      assert.equal(rows.length, 1, `${story} ${motion}: ${JSON.stringify(page.controls)}`);
      const [row, counts] = rows[0];
      assert.ok(counts.click >= 1 && counts.Tab >= 1 && counts.Enter >= 1 && counts.Space >= 1, `${story} ${motion}: ${JSON.stringify(counts)}`);
      // What the row opens is visited as the row's, and nothing under another row is credited.
      const levels = Object.entries(page.controls).filter(([name]) => name.includes("[keyopener:level]"));
      assert.ok(levels.length >= 1 && levels.every(([name]) => name.startsWith(`${row}⇢`)), `${story} ${motion}: ${JSON.stringify(Object.keys(page.controls))}`);
      assert.ok(levels.every(([, level]) => level.click >= 1 && level.Enter >= 1 && level.Space >= 1), `${story} ${motion}: ${JSON.stringify(levels)}`);
      assert.ok(!page.incomplete.some((entry) => entry.includes("[keyopener:")), `${story} ${motion}: ${JSON.stringify(page.incomplete)}\n${run.output}`);
      if (story === "KeyShownOpenerTwo") {
        // Speed, alike to Effort, is left to it and said so, and nothing it opens is visited.
        const alike = (page.skipped ?? []).filter((line) => line.includes(`: alike to ${row}, its catalogue's sample, which the sweep visited through Space on `));
        assert.equal(alike.length, 1, `${motion}: ${JSON.stringify(page.skipped)}`);
      }
    }
  }
});

test("the motion sweep never takes a row that opens nothing for an alike of a popup row a key showed in its catalogue, in either order", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["KeyShownMixed", "KeyShownMixedPlainFirst"]);
  const plainRow = /\[keymixed:row\]:[23]/;
  for (const motion of ["normal", "reduced"]) {
    for (const story of ["KeyShownMixed", "KeyShownMixedPlainFirst"]) {
      const page = attempt(story, "exercise", motion);
      const rows = Object.keys(page.controls).filter((name) => name.includes("[keymixed:row]"));
      const said = `${story} ${motion}: ${JSON.stringify(page.controls)}\n${JSON.stringify(page.incomplete)}\n${JSON.stringify(page.skipped)}`;
      // No row that opens nothing is visited, said alike to anything, or left unsaid.
      assert.ok(!rows.some((name) => plainRow.test(name)), said);
      assert.ok(!(page.skipped ?? []).some((line) => plainRow.test(line.split(": ")[0])), said);
      assert.ok(page.incomplete.some((entry) => plainRow.test(entry) && /Space on \S*\[keymixed:plain\]|never visited|gone by its last/.test(entry)), `${said}\n${run.output}`);
      if (story === "KeyShownMixed") {
        // Menus first: one popup row is the sample, visited with what it opens; the other popup row is alike to it.
        assert.equal(rows.length, 1, said);
        assert.ok(Object.keys(page.controls).some((name) => name.startsWith(`${rows[0]}⇢`)), said);
        assert.equal((page.skipped ?? []).filter((line) => line.includes(`: alike to ${rows[0]}, its catalogue's sample`)).length, 1, said);
      } else {
        // Plain first: the catalogue holds rows that open nothing, so no popup row is sampled, and none is said visited.
        assert.deepEqual(rows, [], said);
        assert.ok(!(page.skipped ?? []).some((line) => line.includes("its catalogue's sample")), said);
        assert.ok(page.incomplete.some((entry) => /\[keymixed:row\]:[01]|Space on \S*\[keymixed:menus\]/.test(entry)), said);
      }
    }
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

test("the motion sweep shows a row's bar again by hovering that row, the one its name says, and never earns it through another row", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["SharedBarRows", "SharedBarAmbiguous"]);
  const inRow = (exercise, row, part) => Object.entries(exercise.controls).filter(([name]) => name.includes(`@${row}>`) && name.includes(`[fixture:${part}]`)).map(([, counts]) => counts);
  for (const motion of ["normal", "reduced"]) {
    // Row a's hover first showed row b's bar; each key on its Pin item goes back through row b, hovered by its own name.
    const rows = attempt("SharedBarRows", "exercise", motion);
    assert.ok(!rows.incomplete.some((entry) => /@b>/.test(entry)), run.output);
    const [pin] = inRow(rows, "b", "pin");
    assert.ok(pin?.Tab >= 1 && pin?.Enter >= 1 && pin?.Space >= 1, JSON.stringify(rows.controls));
  }
  // Once Act is first pressed, a row c also says it is row b: neither stands in for the row b the bar was found in, and the
  // sweep says what it missed.
  const ambiguous = attempt("SharedBarAmbiguous", "exercise", "normal");
  assert.ok(ambiguous.incomplete.some((entry) => /@b>.*\[fixture:(act|pin)\]/.test(entry)), run.output);
});

test("the motion sweep looks for a row again after scrolling it into view, so a windowed list's recycled node never stands in for it", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["RecycledRows"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("RecycledRows", "exercise", motion);
    // Scrolling row b into view to show its bar again recycles its node as row c once the list redraws: the sweep looks for
    // row b again, finds none and hovers nothing, so it never moves onto row c, which would have put Wrong on the page.
    const named = [...Object.keys(page.controls), ...page.incomplete, ...(page.skipped ?? [])];
    assert.deepEqual(named.filter((entry) => entry.includes("[fixture:wrong]") || entry.includes("@c>")), [], run.output);
    // A fresh render brings row b back, where its own hover shows its Act again for every key.
    const [act] = Object.entries(page.controls).filter(([name]) => name.includes("@b>") && name.includes("[fixture:act]")).map(([, counts]) => counts);
    assert.ok(act?.Tab >= 1 && act?.Enter >= 1 && act?.Space >= 1, JSON.stringify(page.controls));
  }
});

test("the motion sweep hovers no row that is still moving when it would show that row's bar again", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["ShiftingRow"]);
  // The page's first exercise finds row b's Act shown by row a; the page keeps that Act was pressed, so later exercises
  // never find row b's Act at all.
  const page = attempt("ShiftingRow", "exercise", "normal");
  // Once pressed, only a hover of row b shows its Act again, and row b never stops changing size, so the sweep hovers
  // nothing there and gives its name to no other row's Act: it takes no key, and the sweep says what it missed.
  const [act] = Object.entries(page.controls).filter(([name]) => name.includes("@b>") && name.includes("[fixture:act]")).map(([, counts]) => counts);
  assert.ok(act?.click >= 1, JSON.stringify(page.controls));
  assert.deepEqual(["Tab", "Enter", "Space"].filter((key) => act[key]), [], JSON.stringify(page.controls));
  assert.ok(page.incomplete.some((entry) => /@b>.*\[fixture:act\].*gone before Tab$/.test(entry)), run.output);
});

test("the motion sweep points at and presses Ouro's tooltip content wrapper but sends it no key, and still keys a control at tabindex -1", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["TooltipContentKeys"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("TooltipContentKeys", "exercise", motion);
    assert.deepEqual(page.incomplete, [], run.output);
    const entries = Object.entries(page.controls);
    // The wrapper, found by its own markup: hovered and pressed as any pointer target, with no key, and said why.
    const wrapper = entries.filter(([name]) => !name.includes("[fixture:") && /div:0$/.test(name));
    assert.equal(wrapper.length, 1, JSON.stringify(page.controls));
    const [[wrapperName, wrapperCounts]] = wrapper;
    assert.ok(wrapperCounts.hover >= 1 && wrapperCounts.click >= 1, JSON.stringify(page.controls));
    assert.deepEqual(["Tab", "Enter", "Space"].filter((key) => wrapperCounts[key]), [], JSON.stringify(page.controls));
    assert.ok((page.skipped ?? []).some((entry) => entry.startsWith(`${wrapperName}: `) && entry.includes("tooltip")), JSON.stringify(page.skipped));
    // The same markup with a role of its own, or marked as an Ouro control without a role, and a plain button role, each at
    // tabindex -1, take every key.
    for (const part of ["roled", "marked", "plain"]) {
      const [counts] = entries.filter(([name]) => name.includes(`[fixture:${part}]`)).map(([, value]) => value);
      assert.ok(counts?.Tab >= 1 && counts?.Enter >= 1 && counts?.Space >= 1, JSON.stringify(page.controls));
    }
  }
});

test("the motion sweep closes the story's own menu that covers a row with Escape before it hovers that row to show its bar again", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["SharedBarUnderMenu"]);
  for (const motion of ["normal", "reduced"]) {
    // Each key on row b's Dismiss comes after a fresh render, which opens the story's menu over the rows again: the sweep
    // closes it, as a person would, and hovers row b, so Dismiss is reached by Enter and Space rather than lost under it.
    const page = attempt("SharedBarUnderMenu", "exercise", motion);
    const [dismiss] = Object.entries(page.controls).filter(([name]) => name.includes("@b>") && name.includes("[fixture:dismiss]")).map(([, counts]) => counts);
    assert.ok(dismiss?.Enter >= 1 && dismiss?.Space >= 1, JSON.stringify(page.controls));
    assert.ok(!page.incomplete.some((entry) => /@b>.*\[fixture:dismiss\].*(Enter|Space)$/.test(entry)), run.output);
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

test("the motion sweep stops pressing when a control's second press removes it, leaving what lies underneath alone (#6449)", { timeout: 300_000 }, async () => {
  const { attempt, output } = await sweptAlone("feel-reach-fixture/ClosesOnSecondPress", "secondpress");
  assert.deepEqual(attempt.incomplete, [], output);
  const keys = Object.keys(attempt.controls);
  const firstList = Object.entries(attempt.controls).find(([name]) => /button\[fixture-second:trigger\]:0⇢div$/.test(name));
  const secondTrigger = keys.findIndex((name) => /button\[fixture-second:trigger\]:1$/.test(name));
  const secondList = keys.findIndex((name) => /button\[fixture-second:trigger\]:1⇢div$/.test(name));
  assert.ok(firstList && firstList[1].click === 2 && firstList[1].reversal === 1, JSON.stringify(attempt.controls));
  assert.ok(secondTrigger >= 0 && secondList > secondTrigger, JSON.stringify(keys));
  assert.ok((attempt.skipped ?? []).some((entry) => /button\[fixture-second:trigger\]:0⇢div: gone after its second press, so it was not pressed again$/.test(entry)), JSON.stringify(attempt.skipped));
  assert.ok(!(attempt.skipped ?? []).some((entry) => entry.includes("again, the control already visited")), JSON.stringify(attempt.skipped));
  const options = Object.entries(attempt.controls).filter(([name]) => name.includes("[fixture-second:option]"));
  assert.equal(options.length, 2, JSON.stringify(attempt.controls));
  assert.ok(options.every(([, counts]) => counts.click === 1 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1), JSON.stringify(options));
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
