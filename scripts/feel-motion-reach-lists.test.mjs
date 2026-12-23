import assert from "node:assert/strict";
import { test } from "node:test";
import { sweep } from "./feel-reach-sweep.mjs";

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
