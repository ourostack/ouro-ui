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

/** The exercised controls of a story whose names match, each checked to have been pressed and had its keys. */
const full = (page, pattern, say) => {
  const found = Object.entries(page.controls).filter(([name]) => pattern.test(name));
  for (const [name, counts] of found) assert.ok(counts.click >= 1 && counts.Tab >= 1 && counts.Enter >= 1 && counts.Space >= 1, `${name}: ${say}`);
  return found.map(([name]) => name);
};

test("the motion sweep visits every row a choice brings to its menu and what each opens, but not a list it opens again", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["ChoiceChangesMenu"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("ChoiceChangesMenu", "exercise", motion);
    const say = `${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    const rows = full(page, /\[changes:row\](:\d+)?$/, say);
    assert.equal(rows.length, 2, say);
    assert.equal(full(page, /\[changes:model\](:\d+)?$/, say).length, 1, say);
    // Effort's three levels and Speed's, though the rows are alike and their levels say the same.
    const levels = full(page, /\[changes:level\](:\d+)?$/, say);
    assert.deepEqual(rows.map((row) => levels.filter((name) => name.startsWith(`${row}⇢`)).length), [3, 3], say);
    // Model's list is the trigger's own again, and said so.
    assert.equal(full(page, /\[changes:choice\](:\d+)?$/, say).length, 2, say);
    assert.equal(page.skipped.filter((line) => line.includes("[changes:choice]") && line.includes("its popup holds the list of")).length, 2, say);
    assert.deepEqual(page.incomplete, [], say);
  }
});

test("the motion sweep visits a menu a choice brings, though its items are the same part as the first menu's", { timeout: 300_000 }, async () => {
  // In the second, a choice's menu closes only on its second press.
  const stories = ["ChoiceOpensOtherMenu", "ChoiceTakesTwo"];
  const { run, attempt } = await sweep(stories);
  for (const [story, motion] of stories.flatMap((story) => ["normal", "reduced"].map((motion) => [story, motion]))) {
    const page = attempt(story, "exercise", motion);
    const say = `${story} ${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    const items = full(page, /\[menu:item\](:\d+)?$/, say);
    // A and B, in the picker's own menu, and Up and Down, in Move's.
    assert.equal(items.filter((name) => !name.includes("[menu:submenu-trigger]")).length, 2, say);
    assert.equal(items.filter((name) => name.includes("[menu:submenu-trigger]")).length, 2, say);
    assert.deepEqual(page.incomplete, [], say);
  }
});

test("the motion sweep says so when the menu a choice closed does not open again", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["ChoiceShutsMenu"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("ChoiceShutsMenu", "exercise", motion);
    const listed = page.incomplete.filter((entry) => /^A press on \S*\[changes:choice\]:2 closed the menu of \S*\[changes:trigger\], which two presses after it did not open, /.test(entry));
    assert.equal(listed.length, 1, `${motion}: ${JSON.stringify(page.incomplete)}\n${run.output}`);
  }
});

test("the motion sweep visits a choice that joins a menu it visited once a press chooses it", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["ChoiceJoinsList"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("ChoiceJoinsList", "exercise", motion);
    const say = `${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    const choices = full(page, /\[joins:choice\](:\d+)?$/, say);
    // C and D in More's menu, the one left there alone once the other is chosen (a name of its own), and A, B and the one
    // chosen from More in the picker's own list.
    assert.equal(choices.filter((name) => name.includes("[joins:more]")).length, 3, say);
    assert.equal(choices.filter((name) => !name.includes("[joins:more]")).length, 3, say);
    // D takes the place C took, under the same name, and is said rather than visited or lost.
    assert.ok(page.skipped.some((line) => /^A press on \S*\[joins:more\]\S* left the menu of .* under names already met, which say something else now /.test(line)), say);
    assert.deepEqual(page.incomplete, [], say);
  }
});

test("the motion sweep visits what a choice leaves behind in its menu, though nothing joins the menu around it", { timeout: 300_000 }, async () => {
  const stories = ["ChoiceLeavesOne", "ChoiceLeavesTwo", "ChoiceLeavesTwoForOne", "ChoiceLeavesOneMore"];
  const { run, attempt } = await sweep(stories);
  for (const [story, motion] of stories.flatMap((story) => ["normal", "reduced"].map((motion) => [story, motion]))) {
    const page = attempt(story, "exercise", motion);
    const say = `${story} ${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    const choices = full(page, /\[rest:choice\](:\d+)?$/, say);
    // C and D, then the one left alone under a name of its own; C, D and E, whose names the two left take; C alone, then D
    // and E under two names of their own; or C and D, then a third beside them.
    assert.equal(choices.filter((name) => name.includes("[rest:more]")).length, 3, say);
    assert.equal(choices.filter((name) => !name.includes("[rest:more]")).length, 2, say);
    assert.deepEqual(page.incomplete, [], say);
  }
});

test("the motion sweep visits an option a choice adds to a short list, though it is alike to those it visited", { timeout: 300_000 }, async () => {
  const stories = { ChoiceJoinsOptions: 3, ChoiceJoinsFourOptions: 5 };
  const { run, attempt } = await sweep(Object.keys(stories));
  for (const [story, count, motion] of Object.entries(stories).flatMap(([story, count]) => ["normal", "reduced"].map((motion) => [story, count, motion]))) {
    const page = attempt(story, "exercise", motion);
    const say = `${story} ${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    assert.equal(full(page, /\[options:option\](:\d+)?$/, say).length, count, say);
    assert.deepEqual(page.incomplete, [], say);
  }
});

test("the motion sweep visits only the first six a menu every choice adds to gains, and says what it left", { timeout: 300_000 }, async () => {
  // The items of the last two say no part they are. Each story is done within the gate's own 90 seconds.
  const stories = ["ChoiceGrowsMenu", "ChoiceGrowsMenuByThree", "ChoiceGrowsPlainMenu", "ChoiceGrowsPlainMenuByThree"];
  const { run, attempt } = await sweep(stories, ["--story-timeout", "90"]);
  for (const [story, motion] of stories.flatMap((story) => ["normal", "reduced"].map((motion) => [story, motion]))) {
    const page = attempt(story, "exercise", motion);
    const say = `${story} ${motion}, ${page.ms} ms: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    // The two it starts with, and six that choices brought.
    assert.equal(full(page, story.includes("Plain") ? /⇢.*button(:\d+)?$/ : /\[grows:item\](:\d+)?$/, say).length, 8, say);
    // One more at a time makes six in all, so only more at a time goes past them. What a choice made again adds is said.
    if (story.endsWith("ByThree")) assert.ok(page.skipped.some((line) => line.includes("past the first 6 of their kind that choices brought")), say);
    assert.ok(page.skipped.some((line) => /^The menu of \S+, chosen again or from behind another choice, held \d+ more of a kind choices brought there /.test(line)), say);
    assert.ok(page.skipped.some((line) => line.includes("which another choice is on the way to, closed the menu of")), say);
    assert.deepEqual(page.incomplete, [], say);
  }
});

test("the motion sweep visits all that choices bring to two menus side by side whose items say no part, neither at the other's cost", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["ChoiceGrowsTwoPlainMenus"], ["--story-timeout", "90"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("ChoiceGrowsTwoPlainMenus", "exercise", motion);
    const say = `${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    assert.equal(full(page, /⇢.*button(:\d+)?$/, say).length, 12, say);
    assert.ok(!page.skipped.some((line) => line.includes("past the first")), say);
    assert.deepEqual(page.incomplete, [], say);
  }
});

test("the motion sweep visits what a choice brings to a menu whose rows come late, and to one a late row opens, as when they are there at once", { timeout: 300_000 }, async () => {
  const stories = ["LateRowsChoiceAfter0", "LateRowsChoiceAfter700", "LateRowsInnerAfter0", "LateRowsInnerAfter700"];
  const { run, attempt } = await sweep(stories, ["--story-timeout", "90"]);
  for (const [story, motion] of stories.flatMap((story) => ["normal", "reduced"].map((motion) => [story, motion]))) {
    const page = attempt(story, "exercise", motion);
    const say = `${story} ${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    const choices = full(page, /\[laterows:choice\](:\d+)?$/, say);
    // One, Two, Three and the Four a choice adds; or One and Two, then Five and Six in More, and the one a choice of the other leaves.
    if (story.includes("Inner")) assert.equal(choices.filter((name) => name.includes("[laterows:more]")).length, 3, say);
    assert.equal(choices.filter((name) => !name.includes("[laterows:more]")).length, story.includes("Inner") ? 2 : 4, say);
    assert.deepEqual(page.incomplete, [], say);
  }
});

test("the motion sweep visits what a choice adds late to a popup with a text field whose first rows were there at once", { timeout: 300_000 }, async () => {
  const stories = ["LateAddedAfter0", "LateAddedAfter700", "LateAddedInnerAfter0", "LateAddedInnerAfter700"];
  const { run, attempt } = await sweep(stories, ["--story-timeout", "90"]);
  for (const [story, motion] of stories.flatMap((story) => ["normal", "reduced"].map((motion) => [story, motion]))) {
    const page = attempt(story, "exercise", motion);
    const say = `${story} ${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    const choices = full(page, /\[laterows:choice\](:\d+)?$/, say);
    // One, Two, Three and Four; or One and Two, then Five, Six and Seven in More.
    if (story.includes("Inner")) assert.equal(choices.filter((name) => name.includes("[laterows:more]")).length, 3, say);
    assert.equal(choices.filter((name) => !name.includes("[laterows:more]")).length, story.includes("Inner") ? 2 : 4, say);
    assert.deepEqual(page.incomplete, [], say);
  }
});

test("the motion sweep puts down to a choice made again only what it brought, not a row that comes on its own or from another key", { timeout: 400_000 }, async () => {
  const openings = [4, 5, 6, 7, 8].map((opening) => `ManageComesOnOpening${opening}`);
  const stories = ["ManageComesAfter300", "ManageComesAfter1000", ...openings, "ArrowAddsRow"];
  const { run, attempt } = await sweep(stories, ["--story-timeout", "90"]);
  for (const [story, motion] of stories.flatMap((story) => ["normal", "reduced"].map((motion) => [story, motion]))) {
    const page = attempt(story, "exercise", motion);
    const say = `${story} ${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    assert.ok(!page.skipped.some((line) => line.includes("chosen again")), say);
    // A row that comes a second after its menu opens, to one with no text field, may be missed.
    if (story === "ManageComesAfter1000") continue;
    assert.equal(full(page, story === "ArrowAddsRow" ? /⇢\S*button:2$/ : /\[alone:manage\]$/, say).length, 1, say);
  }
});

test("the motion sweep visits a new kind of row a choice adds only when made again or behind another, or says which choice left it", { timeout: 400_000 }, async () => {
  const stories = ["ChoiceAgainAdds", "ChoiceAgainAddsPlain", "ChoiceAgainAddsThenLost", "ChoiceAgainAddsThenLostPlain", "ChoiceBehindAdds", "ChoiceBehindAddsPlain", "ChoiceAgainOrOtherAdds", "ChoiceAgainOrOtherAddsPlain", "ChoiceAgainOrArrowAdds", "ChoiceAgainOrArrowAddsPlain"];
  const undone = ["ChoiceAgainAddsUndo", "ChoiceAgainAddsUndoAlone"].flatMap((story) => [story, `${story}Plain`]);
  const { run, attempt } = await sweep([...stories, ...undone, "ManageComesThenFreshPage"], ["--story-timeout", "90"]);
  for (const [story, motion] of [...stories, ...undone, "ManageComesThenFreshPage"].flatMap((story) => ["normal", "reduced"].map((motion) => [story, motion]))) {
    const page = attempt(story, "exercise", motion);
    const say = `${story} ${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    assert.ok(!page.skipped.some((line) => line.includes("chosen again")), say);
    const row = story.endsWith("Plain") ? /⇢(\S*>)?a(:\d+)?$/ : /\[(again:(undo|speed)|alone:manage)\]$/;
    const said = page.skipped.filter((line) => /^\S+: new in its menu after \S+ was made again or from behind another choice, and not there /.test(line));
    // It came on its own, on an opening a fresh page has not had, so it is visited, or said whichever way it was met.
    if (story === "ManageComesThenFreshPage") {
      const absent = page.incomplete.filter((line) => /\[alone:manage\]: not reachable by pointer: absent from the page$/.test(line));
      assert.equal(page.incomplete.length, absent.length, say);
      assert.ok(said.length + absent.length === 1 || full(page, row, say).length === 1, say);
      continue;
    }
    if (undone.includes(story)) assert.equal(page.skipped.filter((line) => /, and not there on a fresh page once it was used, so 7 of its keys were not tried$/.test(line)).length, 1, say);
    else if (story.includes("ThenLost")) assert.equal(said.length, 1, say);
    else assert.equal(full(page, row, say).length, 1, say);
    assert.deepEqual(page.incomplete, [], say);
  }
});

test("the motion sweep says so when a choice puts something else under a name another choice made again brought, in either order", { timeout: 300_000 }, async () => {
  // Undo then Help from another choice, from another choice first, from a key, or from the one choice made once and then again.
  const stories = ["ChoiceAgainThenHelp", "ChoiceAgainThenHelpPlain", "ChoiceHelpThenAgain", "ChoiceHelpThenAgainPlain", "ChoiceAgainArrowHelps", "ChoiceHelpsThenUndoes"];
  const { run, attempt } = await sweep(stories, ["--story-timeout", "90"]);
  for (const [story, motion] of stories.flatMap((story) => ["normal", "reduced"].map((motion) => [story, motion]))) {
    const page = attempt(story, "exercise", motion);
    const say = `${story} ${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    // One of the two is visited in full under the name, and the other is said, by that name.
    const [name, ...others] = full(page, story.endsWith("Plain") ? /⇢(\S*>)?a(:\d+)?$/ : /\[again:undo\]$/, say);
    assert.ok(name !== undefined && others.length === 0, say);
    assert.ok(page.skipped.some((line) => line.includes(name) && line.includes("with more than one text")), say);
    assert.deepEqual(page.incomplete, [], say);
  }
});

test("the motion sweep says a one-time row's keys, and those of the dialog it opens, were not tried once the row is gone for good", { timeout: 300_000 }, async () => {
  const stories = ["ChoiceAgainAddsConfirm", "ChoiceAgainAddsConfirmPlain"];
  const { run, attempt } = await sweep(stories, ["--story-timeout", "90"]);
  for (const [story, motion] of stories.flatMap((story) => ["normal", "reduced"].map((motion) => [story, motion]))) {
    const page = attempt(story, "exercise", motion);
    const say = `${story} ${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    assert.ok(page.skipped.some((line) => /^\S+: new in its menu after \S+ was made again .* of its keys were not tried$/.test(line)), say);
    assert.ok(page.skipped.some((line) => /^\S+: reached through \S+, which was not there on a fresh page once it was used, so \d+ of its keys were not tried$/.test(line)), say);
    assert.deepEqual(page.incomplete, [], say);
  }
});

test("the motion sweep keeps a one-time row's untried keys as incomplete when its menu stays shut on a fresh page", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["ChoiceAgainAddsUndoSticks"], ["--story-timeout", "90"]);
  const page = attempt("ChoiceAgainAddsUndoSticks", "exercise", "normal");
  const say = `${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
  assert.ok(page.incomplete.some((line) => /\[again:undo\]: gone before Tab/.test(line)), say);
  assert.ok(!page.skipped.some((line) => /\[again:undo\]: .*of its keys were not tried$/.test(line)), say);
});

test("the motion sweep visits a row that came on its own on a fresh page when a later choice put another under its name", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["ManageComesThenHelp"], ["--story-timeout", "90"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("ManageComesThenHelp", "exercise", motion);
    const say = `${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    assert.equal(full(page, /\[alone:manage\]$/, say).length, 1, say);
    assert.ok(page.skipped.some((line) => /with more than one text \(.*\[alone:manage\][,)]/.test(line)), say);
    assert.deepEqual(page.incomplete, [], say);
  }
});

test("the motion sweep presses a palette itself clear of the results that came to it, so none is picked and the press is reversed", { timeout: 300_000 }, async () => {
  // In the second, choosing a result leaves the palette open, and a Done button below the results closes it.
  const stories = ["PopupRowsPickAfter400", "PopupRowsPickDone"];
  const { run, attempt } = await sweep(stories, ["--story-timeout", "90"]);
  for (const [story, motion] of stories.flatMap((story) => ["normal", "reduced"].map((motion) => [story, motion]))) {
    const page = attempt(story, "exercise", motion);
    const say = `${story} ${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    const panel = Object.entries(page.controls).find(([name]) => /\[arrives:trigger\]⇢[^[]*$/.test(name))?.[1];
    assert.equal(panel?.click, 3, say);
    assert.equal(panel?.reversal, 1, say);
    assert.equal(full(page, /\[arrives:row\](:\d+)?$/, say).length, 3, say);
    assert.deepEqual(page.incomplete, [], say);
  }
});

test("the motion sweep visits the rows that come to a popup with a text field on their own, within a second and a half of its opening", { timeout: 300_000 }, async () => {
  const stories = [100, 400, 700, 900, 1200].map((after) => `PopupRowsAfter${after}`);
  const { run, attempt } = await sweep(stories, ["--story-timeout", "90"]);
  for (const [story, motion] of stories.flatMap((story) => ["normal", "reduced"].map((motion) => [story, motion]))) {
    const page = attempt(story, "exercise", motion);
    const say = `${story} ${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    assert.equal(full(page, /\[arrives:row\](:\d+)?$/, say).length, 3, say);
    assert.deepEqual(page.incomplete, [], say);
  }
});

test("the motion sweep exercises what a row that came late opens as fully as what a row there from the start opens", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep([0, 100, 700].map((after) => `PopupRowsOpenAfter${after}`), ["--story-timeout", "90"]);
  for (const motion of ["normal", "reduced"]) {
    const atOnce = attempt("PopupRowsOpenAfter0", "exercise", motion);
    for (const after of [0, 100, 700]) {
      const page = attempt(`PopupRowsOpenAfter${after}`, "exercise", motion);
      const say = `${after} ms ${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
      assert.equal(full(page, /\[arrives:close\](:\d+)?$/, say).length, 3, say);
      assert.deepEqual(page.controls, atOnce.controls, say);
      assert.deepEqual(page.incomplete, [], say);
    }
  }
});

test("the motion sweep looks in a menu inside another that ignores a press after a choice, and says so when it stays shut", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["ChoiceLeavesOneStiff", "ChoiceLeavesOneStuck"], ["--story-timeout", "90"]);
  for (const motion of ["normal", "reduced"]) {
    const stiff = attempt("ChoiceLeavesOneStiff", "exercise", motion);
    const say = `${motion}: ${JSON.stringify([stiff.controls, stiff.incomplete, stiff.skipped], null, 1)}\n${run.output}`;
    assert.equal(full(stiff, /\[rest:more\].*\[rest:choice\](:\d+)?$/, say).length, 3, say);
    assert.deepEqual(stiff.incomplete, [], say);
    const stuck = attempt("ChoiceLeavesOneStuck", "exercise", motion);
    assert.ok(stuck.incomplete.some((entry) => /^A press on \S*\[rest:choice\]\S* closed the menu of \S*\[rest:more\], which two presses after it did not open, /.test(entry)), `${motion}: ${JSON.stringify(stuck.incomplete)}\n${run.output}`);
  }
});

test("the motion sweep waits for what a field's text brings while the page says it is busy", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["TypedRowsLate"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("TypedRowsLate", "exercise", motion);
    const say = `${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    assert.equal(full(page, /\[late:row\](:\d+)?$/, say).length, 3, say);
    assert.deepEqual(page.incomplete, [], say);
  }
});

test("the motion sweep reaches every choice of a list each choice leaves, though visiting one opens the list anew", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["ChoiceLeavesList"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("ChoiceLeavesList", "exercise", motion);
    const say = `${motion}: ${JSON.stringify([page.controls, page.incomplete, page.skipped], null, 1)}\n${run.output}`;
    assert.equal(full(page, /\[leaves:option\](:\d+)?$/, say).length, 3, say);
    assert.deepEqual(page.incomplete, [], say);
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
