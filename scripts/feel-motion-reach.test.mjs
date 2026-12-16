import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { test } from "node:test";
// The sweep starts Playwright in a child process; route this test to scripts-browser.
import {} from "playwright";
import { createMotionHarness } from "./feel-motion-reach-harness.mjs";
import { scratchDir } from "./scratch.mjs";

const { spawnMotion, sweepStories } = createMotionHarness(["SlowModalEscape", "StuckModal"]);

test("the motion sweep exercises three of a catalogue, keeps a control's name through moves and fresh renders, presses again only what stays under the pointer, uncovers and waits for what it can reach, and reports a fresh render's failed play", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-alike-");
  try {
    const run = await spawnMotion(["--story", "feel-reach-fixture/Catalogue", "--story", "feel-reach-fixture/ShortList", "--story", "feel-reach-fixture/PortalBesideLiveRegion", "--story", "feel-reach-fixture/Exiting", "--story", "feel-reach-fixture/SlideIn", "--story", "feel-reach-fixture/ReopenSlide", "--story", "feel-reach-fixture/TooltipGroup", "--story", "feel-reach-fixture/TooltipLate", "--story", "feel-reach-fixture/PanelSwitch", "--story", "feel-reach-fixture/OwnedPanels", "--story", "feel-reach-fixture/UntilFound", "--story", "feel-reach-fixture/UntilFoundPress", "--story", "feel-reach-fixture/CoveredOnHover", "--story", "feel-reach-fixture/ClippedOnHover", "--story", "feel-reach-fixture/HiddenInRow", "--story", "feel-reach-fixture/ClosedUntilFound", "--story", "feel-reach-fixture/MountsClosed", "--story", "feel-reach-fixture/SlidingCatalogue", "--story", "feel-reach-fixture/PointerlessClose", "--story", "feel-reach-fixture/GoneUnderCover", "--story", "feel-reach-fixture/NoFocus", "--story", "feel-reach-fixture/HoverCovers", "--story", "feel-reach-fixture/HoverReveals", "--story", "feel-reach-fixture/Chips", "--story", "feel-reach-fixture/FanOut", "--story", "feel-reach-fixture/CoveredClear", "--story", "feel-reach-fixture/PlayFailsAfterward", "--out", out]);
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    assert.equal(report.selected.length, 27, run.output);
    const attempt = (story, interaction, motion) => report.attempts.find((a) => a.story === `feel-reach-fixture/${story}` && a.interaction === interaction && a.motion === motion);
    for (const motion of ["normal", "reduced"]) {
      // Fourteen alike controls are a catalogue: three are clicked three times each, and the other eleven, listed, once each in
      // normal motion and not at all under reduced motion, where no settle is judged.
      const catalogue = attempt("Catalogue", "exercise", motion);
      assert.deepEqual(catalogue.incomplete, [], run.output);
      assert.equal(catalogue.actions.click, motion === "normal" ? 20 : 9, JSON.stringify(catalogue.actions));
      assert.equal(catalogue.skipped.filter((reason) => reason.includes("one of a catalogue of more than 12 alike controls, after the first 3: ")).length, 11, JSON.stringify(catalogue.skipped));
      assert.equal(attempt("Catalogue", "frequent", motion).actions.hover, 6, JSON.stringify(attempt("Catalogue", "frequent", motion).actions));
      // Twelve are a list, and every one of them is exercised.
      const list = attempt("ShortList", "exercise", motion);
      assert.equal(list.actions.click, 36, JSON.stringify(list.actions));
      assert.ok(!(list.skipped ?? []).some((reason) => reason.includes("catalogue")), JSON.stringify(list.skipped));
      // The page's live region, gone after the fresh render, does not move the popup's controls to another name.
      const portal = attempt("PortalBesideLiveRegion", "exercise", motion);
      assert.deepEqual(portal.incomplete, [], run.output);
      assert.ok(portal.actions.reset >= 1 && portal.actions.click === 5, JSON.stringify(portal.actions));
      // What a popup playing its exit holds is no control: only Staying is pressed.
      const exiting = attempt("Exiting", "exercise", motion);
      assert.deepEqual(exiting.incomplete, [], run.output);
      assert.equal(exiting.actions.click, 3, JSON.stringify(exiting.actions));
      // A panel still sliding in from below the window is waited for, and its button reached.
      const slide = attempt("SlideIn", "exercise", motion);
      assert.deepEqual(slide.incomplete, [], run.output);
      assert.equal(slide.actions.click, 4, JSON.stringify(slide.actions));
      // A choice in a panel still sliding up after the sweep opened it again is pressed where it comes to rest: once, which
      // closes the panel, as a person's press would.
      const reopen = attempt("ReopenSlide", "exercise", motion);
      assert.deepEqual(reopen.incomplete, [], run.output);
      const choices = Object.entries(reopen.controls).filter(([name]) => />div:1>button:\d+$/.test(name));
      assert.equal(choices.length, 4, JSON.stringify(reopen.controls));
      assert.deepEqual(choices.map(([, counts]) => counts.click), [1, 1, 1, 1], JSON.stringify(reopen.controls));
      // A tooltip that opened at once beside one that had just shown, and that the trigger's press closed, is shown again by
      // a resting pointer, past the group's window and the open delay, and visited.
      const tips = attempt("TooltipGroup", "exercise", motion);
      assert.deepEqual(tips.incomplete, [], run.output);
      // Each trigger's tooltip is named by its trigger, so the two, drawn in the same spot, are two controls.
      const popups = Object.keys(tips.controls).filter((name) => /⇢div>div:0>div:0$/.test(name));
      assert.ok(popups.length === 2 && popups.every((name) => tips.controls[name].hover >= 2), JSON.stringify(tips.controls));
      // A tooltip its trigger's quick hovers never showed in time is shown by a resting pointer all the same, and visited.
      const late = attempt("TooltipLate", "exercise", motion);
      assert.deepEqual(late.incomplete, [], run.output);
      assert.equal(Object.keys(late.controls).filter((name) => /⇢div>div:0>div:0$/.test(name)).length, 1, JSON.stringify(late.controls));
      assert.equal(Object.entries(late.controls).find(([name]) => name.endsWith("button:0"))?.[1].hover, 3, JSON.stringify(late.controls));
      // The link of a panel switched to beside the leaving one keeps its name when the sweep opens that panel again, fresh,
      // and its keys are pressed.
      const panels = attempt("PanelSwitch", "exercise", motion);
      assert.deepEqual(panels.incomplete, [], run.output);
      const links = Object.entries(panels.controls).filter(([name]) => /^div:0>div:0>div:2>div:\d+>button:0(~\d+)?$/.test(name));
      assert.equal(links.length, 2, JSON.stringify(panels.controls));
      assert.ok(links.every(([, counts]) => counts.Tab >= 1 && counts.Enter >= 1 && counts.Space >= 1), JSON.stringify(panels.controls));
      // Two panels drawn in one spot are named by the triggers that own them, so each one's link, opened alone, is a visit
      // of its own.
      const owned = attempt("OwnedPanels", "exercise", motion);
      assert.deepEqual(owned.incomplete, [], run.output);
      const goes = Object.entries(owned.controls).filter(([name]) => name.includes("⇢") || name.includes(">div:2>"));
      assert.equal(goes.length, 2, JSON.stringify(owned.controls));
      assert.ok(goes.every(([, counts]) => counts.click >= 1 && counts.Tab >= 1 && counts.Enter >= 1 && counts.Space >= 1), JSON.stringify(owned.controls));
      // A button in a panel its toggle left hidden until found cannot take focus there: for its keys, the sweep renders the
      // story again, with the panel open, and presses them there.
      const found = attempt("UntilFound", "exercise", motion);
      assert.deepEqual(found.incomplete, [], run.output);
      assert.equal(Object.keys(found.controls).length, 2, JSON.stringify(found.controls));
      assert.ok(Object.values(found.controls).every((counts) => counts.click === 3 && counts.Tab >= 1 && counts.Enter >= 1 && counts.Space >= 1), JSON.stringify(found.controls));
      assert.ok(found.actions.reset >= 1, JSON.stringify(found.actions));
      // A button in a panel that starts hidden until found is visited in full once its toggle has opened the panel; one in a
      // panel nothing opens is not hovered, pressed or keyed, and skipped says why.
      const closed = attempt("ClosedUntilFound", "exercise", motion);
      assert.deepEqual(closed.incomplete, [], run.output);
      assert.deepEqual(Object.values(closed.controls).map((counts) => [counts.hover, counts.click, counts.Tab]), [[2, 3, 1], [2, 3, 1]], JSON.stringify(closed.controls));
      assert.ok((closed.skipped ?? []).some((entry) => /^div:0>div:0>div:2>button:0: in a panel hidden until found, which the page does not draw, so not hovered, pressed or keyed there$/.test(entry)), JSON.stringify(closed.skipped));
      assert.ok((attempt("ClosedUntilFound", "frequent", motion).skipped ?? []).some((entry) => entry.endsWith(">button:0: in a panel hidden until found, which the page does not draw, so not hovered, pressed or keyed there")), run.output);
      // A code block that mounts in a closed panel after the step before its toggle's is visited in full once the toggle's
      // press shows it.
      const mounts = attempt("MountsClosed", "exercise", motion);
      assert.deepEqual(mounts.incomplete, [], run.output);
      const block = Object.entries(mounts.controls).find(([name]) => name.endsWith(">pre:0"));
      assert.ok(block && block[1].hover === 2 && block[1].click === 3, JSON.stringify(mounts.controls));
      // A catalogue's choice in a panel still sliding up after the sweep opened it again is pressed once it rests, so each
      // quick press lands on its choice: the first three, and the three more the sweep presses of choices that close it.
      const sliding = attempt("SlidingCatalogue", "exercise", motion);
      assert.deepEqual(sliding.incomplete, [], run.output);
      assert.ok(!(sliding.skipped ?? []).some((entry) => entry.includes("[fixture-sheet:choice]") && entry.includes(" went to ")), JSON.stringify(sliding.skipped));
      if (motion === "normal") {
        const picked = Object.entries(sliding.controls).filter(([name]) => name.includes("[fixture-sheet:choice]"));
        assert.deepEqual(picked.map(([, counts]) => counts.click), Array(6).fill(1), JSON.stringify(sliding.controls));
      }
      // A hover counts only if the pointer's hit is the control, its label or what holds only it: a close button no pointer
      // can hit, in a row with other buttons, is not hovered, and skipped says where each hover went; one in a box that
      // holds only it is.
      for (const interaction of ["exercise", "frequent"]) {
        const pointerless = attempt("PointerlessClose", interaction, motion);
        assert.deepEqual(pointerless.incomplete, [], run.output);
        const close = Object.keys(pointerless.controls).find((name) => name.endsWith(">div:0>button:1"));
        assert.ok(!close || !pointerless.controls[close].hover, JSON.stringify(pointerless.controls));
        assert.equal((pointerless.skipped ?? []).filter((entry) => />div:0>button:1: its hover \d went to .* \(the control takes no pointer events\), not to it, so it is not counted$/.test(entry)).length, 2, JSON.stringify(pointerless.skipped));
        assert.equal(Object.entries(pointerless.controls).find(([name]) => name.endsWith(">div:1>button:0"))?.[1].hover, 2, JSON.stringify(pointerless.controls));
      }
      // A popup's trigger whose only press went to what covered it, which took it away, never opened its popup: the attempt
      // says so, so the popup's lost controls are not lost silently.
      const unopened = attempt("GoneUnderCover", "exercise", motion);
      assert.ok(unopened.incomplete.some((entry) => /^div:0>div:0>button:0: its press went elsewhere and took it away, so the popup it opens was not visited$/.test(entry)), JSON.stringify(unopened.incomplete));
      // Nor is a button in a panel hidden until found hovered or pressed through the page around it: the sweep renders the
      // story again, with the panel open, so its presses reach it and show the button beside it, which is visited too.
      const foundPress = attempt("UntilFoundPress", "exercise", motion);
      assert.deepEqual(foundPress.incomplete, [], run.output);
      const shownBeside = Object.entries(foundPress.controls).filter(([name]) => name.endsWith(">button:1"));
      assert.ok(shownBeside.length === 1 && shownBeside[0][1].hover === 2 && shownBeside[0][1].click === 3, JSON.stringify(foundPress.controls));
      // A press or a hover that goes to what covers its control, and not to the control or what its own press brought, is not
      // counted, and skipped names where each went: the first hover reaches the button and draws the card over it, which the
      // second hover and the presses go to.
      const covered = attempt("CoveredOnHover", "exercise", motion);
      assert.deepEqual(covered.incomplete, [], run.output);
      assert.deepEqual(Object.values(covered.controls).map((counts) => [counts.hover, counts.click, counts.reversal]), [[1, undefined, undefined]], JSON.stringify(covered.controls));
      // Each says why: what it went to was drawn over the control.
      assert.equal((covered.skipped ?? []).filter((entry) => / went to .* \(it was drawn over the control\), not to it, so it is not counted$/.test(entry)).length, 4, JSON.stringify(covered.skipped));
      // One whose box still holds the pointer but that what holds it clips, as a list clips a row out of its view, says so.
      const clipped = attempt("ClippedOnHover", "exercise", motion);
      assert.deepEqual(clipped.incomplete, [], run.output);
      assert.equal(Object.entries(clipped.controls).find(([name]) => name.endsWith(">div:0>button:0"))?.[1].hover, 1, JSON.stringify(clipped.controls));
      assert.equal((clipped.skipped ?? []).filter((entry) => /: its (hover|press) \d went to .* \(div around the control clips it there\), not to it, so it is not counted$/.test(entry)).length, 4, JSON.stringify(clipped.skipped));
      // A visually hidden control is the keyboard's, even where a hit on what holds it and other controls too lies under its
      // 1 px box; one inside its label is hovered and pressed on the label, as a person presses a card, which checks it.
      const row = attempt("HiddenInRow", "exercise", motion);
      assert.deepEqual(row.incomplete, [], run.output);
      assert.ok((row.skipped ?? []).some((entry) => /^div:0>div:0>button:1: visually hidden, so only the keyboard reaches it$/.test(entry)), JSON.stringify(row.skipped));
      assert.deepEqual(row.controls["div:0>div:0>button:1"], { Tab: 1, Enter: 1, Space: 1 }, JSON.stringify(row.controls));
      assert.ok(Object.entries(row.controls).some(([name, counts]) => name.endsWith(">input:0") && counts.hover === 2 && counts.click === 3), JSON.stringify(row.controls));
      assert.equal(row.controls["div:0>div:0>button:3"]?.click, 3, JSON.stringify(row.controls));
      // A control that takes no focus is tried with one key, not each.
      const noFocus = attempt("NoFocus", "exercise", motion);
      assert.deepEqual(noFocus.skipped.filter((reason) => reason.includes("no focus")).map((reason) => reason.replace(/^.*: takes/, "takes")), ["takes no focus, so no key reaches it"]);
      // A remove button is pressed once, and the chip that slides under the pointer is left for its own turn, under its own name.
      const chips = attempt("Chips", "exercise", motion);
      assert.deepEqual(chips.incomplete, [], run.output);
      assert.equal(chips.actions.click, 4, JSON.stringify(chips.actions));
      // A card behind another is reached once the pointer rests on the stack and it fans out.
      const fan = attempt("FanOut", "exercise", motion);
      assert.deepEqual(fan.incomplete, [], run.output);
      assert.equal(fan.actions.click, 6, JSON.stringify(fan.actions));
      // A part its component holds once is named by the component, not its place among the chips; covered, it stays incomplete.
      assert.ok(attempt("CoveredClear", "exercise", motion).incomplete.some((reason) => reason.includes(">…>button[fixture:clear]: not reachable by pointer: ")), run.output);
      // A fresh render opens with the pointer out of the way, so hovering Dismiss does not cover Keep.
      const hover = attempt("HoverCovers", "exercise", motion);
      assert.deepEqual(hover.incomplete, [], run.output);
      assert.ok(hover.actions.reset >= 1, JSON.stringify(hover.actions));
      // A control a hover shows (a message's action bar) is revealed by the hover, and visited in full.
      const reveals = attempt("HoverReveals", "exercise", motion);
      assert.deepEqual(reveals.incomplete, [], run.output);
      assert.equal(Object.keys(reveals.controls).length, 2, JSON.stringify(reveals.controls));
      assert.equal(reveals.actions.click, 6, JSON.stringify(reveals.actions));
    }
    // A play function that fails on the sweep's fresh render is reported.
    assert.ok(attempt("PlayFailsAfterward", "exercise", "normal").incomplete.includes("Storybook play function failed on a fresh render: Error: the story was dismissed before"), run.output);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the motion sweep waits out a modal's slow close before pressing keys, and calls a control a modal never uncovers unjudged, never gone", { timeout: 300_000 }, async () => {
  const { run, report } = await sweepStories(["SlowModalEscape","StuckModal"]);
  const attempt = (story) => report.attempts.find((a) => a.story === `feel-reach-fixture/${story}` && a.interaction === "exercise" && a.motion === "normal");
  // A close longer than the old fixed cap is waited out: the trigger gets all three keys.
  const slow = attempt("SlowModalEscape");
  assert.deepEqual(slow.incomplete, [], run.output);
  assert.deepEqual(Object.values(slow.controls).map((counts) => [counts.Tab, counts.Enter, counts.Space]), [[1, 1, 1]], JSON.stringify(slow.controls));
  // A modal that stays up is unjudged for the trigger, not a control that was gone.
  const stuck = attempt("StuckModal");
  assert.ok(stuck.incomplete.some((reason) => /: unjudged for .*still hidden by a modal/.test(reason)), JSON.stringify(stuck.incomplete));
  assert.ok(!stuck.incomplete.some((reason) => reason.includes("gone before")), JSON.stringify(stuck.incomplete));
});

test("the motion sweep keeps the page when a form stops its submit at the form, and ends a story that leaves the page at once, saying where it went", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-alike-");
  try {
    const run = await spawnMotion(["--story", "feel-reach-fixture/SubmitStopped", "--story", "feel-reach-fixture/LeavesPage", "--story-timeout", "60", "--out", out]);
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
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
    const left = of("LeavesPage");
    assert.equal(left.length, 1, JSON.stringify(left));
    assert.match(left[0].error, /^the page left for GET http:\/\/[^ ]+\/motion\.html\?left during the normal exercise/, JSON.stringify(left));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
