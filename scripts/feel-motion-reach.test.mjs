import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { test } from "node:test";
// The sweep starts Playwright in a child process; route this test to scripts-browser.
import {} from "playwright";
import { scratchDir } from "./scratch.mjs";

async function sweep(stories) {
  const out = scratchDir("feel-motion-alike-");
  const work = scratchDir("feel-motion-alike-work-");
  const run = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", ...stories.flatMap((story) => ["--story", `feel-reach-fixture/${story}`]), "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, output }));
  });
  try {
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    assert.equal(report.selected.length, stories.length, run.output);
    return { run, attempt: (story, interaction, motion) => report.attempts.find((a) => a.story === `feel-reach-fixture/${story}` && a.interaction === interaction && a.motion === motion) };
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
}

test("the motion sweep exercises three of a catalogue, keeps a control's name through moves and fresh renders, presses again only what stays under the pointer, uncovers and waits for what it can reach, and reports a fresh render's failed play", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-alike-");
  const work = scratchDir("feel-motion-alike-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/Catalogue", "--story", "feel-reach-fixture/ShortList", "--story", "feel-reach-fixture/PortalBesideLiveRegion", "--story", "feel-reach-fixture/Exiting", "--story", "feel-reach-fixture/SlideIn", "--story", "feel-reach-fixture/ReopenSlide", "--story", "feel-reach-fixture/TooltipGroup", "--story", "feel-reach-fixture/TooltipLate", "--story", "feel-reach-fixture/PanelSwitch", "--story", "feel-reach-fixture/OwnedPanels", "--story", "feel-reach-fixture/UntilFound", "--story", "feel-reach-fixture/UntilFoundPress", "--story", "feel-reach-fixture/CoveredOnHover", "--story", "feel-reach-fixture/ClippedOnHover", "--story", "feel-reach-fixture/HiddenInRow", "--story", "feel-reach-fixture/ClosedUntilFound", "--story", "feel-reach-fixture/MountsClosed", "--story", "feel-reach-fixture/SlidingCatalogue", "--story", "feel-reach-fixture/PointerlessClose", "--story", "feel-reach-fixture/GoneUnderCover", "--story", "feel-reach-fixture/NoFocus", "--story", "feel-reach-fixture/HoverCovers", "--story", "feel-reach-fixture/HoverReveals", "--story", "feel-reach-fixture/Chips", "--story", "feel-reach-fixture/FanOut", "--story", "feel-reach-fixture/CoveredClear", "--story", "feel-reach-fixture/PlayFailsAfterward", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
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
    rmSync(work, { recursive: true, force: true });
  }
});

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

test("the motion sweep waits out a modal's slow close before pressing keys, and calls a control a modal never uncovers unjudged, never gone", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-unjudged-");
  const work = scratchDir("feel-motion-unjudged-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/SlowModalEscape", "--story", "feel-reach-fixture/StuckModal", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    const attempt = (story) => report.attempts.find((a) => a.story === `feel-reach-fixture/${story}` && a.interaction === "exercise" && a.motion === "normal");
    // A close longer than the old fixed cap is waited out: the trigger gets all three keys.
    const slow = attempt("SlowModalEscape");
    assert.deepEqual(slow.incomplete, [], run.output);
    assert.deepEqual(Object.values(slow.controls).map((counts) => [counts.Tab, counts.Enter, counts.Space]), [[1, 1, 1]], JSON.stringify(slow.controls));
    // A modal that stays up is unjudged for the trigger, not a control that was gone.
    const stuck = attempt("StuckModal");
    assert.ok(stuck.incomplete.some((reason) => /: unjudged for .*still hidden by a modal/.test(reason)), JSON.stringify(stuck.incomplete));
    assert.ok(!stuck.incomplete.some((reason) => reason.includes("gone before")), JSON.stringify(stuck.incomplete));
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("the motion sweep waits for a data-ouro-moving collapse and follows controls that move off empty html", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-moving-");
  const work = scratchDir("feel-motion-moving-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/CollapsesWhileMoving", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    for (const motion of ["normal", "reduced"]) {
      const moving = report.attempts.find((a) => a.story === "feel-reach-fixture/CollapsesWhileMoving" && a.interaction === "exercise" && a.motion === motion);
      assert.deepEqual(moving.incomplete, [], run.output);
      assert.ok(!(moving.skipped ?? []).some((entry) => entry.includes("went to")), JSON.stringify(moving.skipped));
      const buttons = Object.entries(moving.controls).filter(([name]) => /button:\d+$/.test(name));
      assert.deepEqual(buttons.map(([, counts]) => [counts.click, counts.reversal]), [[3, 1], [3, 1]], JSON.stringify(moving.controls));
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("the motion sweep holds a control that says it has a popup only once open to showing a control", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-late-popup-");
  const work = scratchDir("feel-motion-late-popup-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/LateEmptyPopup", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    const attempt = (story, interaction, motion) => report.attempts.find((a) => a.story === `feel-reach-fixture/${story}` && a.interaction === interaction && a.motion === motion);
    for (const motion of ["normal", "reduced"]) {
      // A control that says it has a popup only once open, whose popup shows no control, is incomplete.
      assert.ok(attempt("LateEmptyPopup", "exercise", motion).incomplete.some((reason) => reason.endsWith("button:0: opened its popup, which showed no control")), run.output);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("the motion sweep waits for a resting tooltip when a capped alike press puts a tooltipped control under the pointer", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-capped-tip-");
  const work = scratchDir("feel-motion-capped-tip-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/CappedTipTakesPlace", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    const capped = report.attempts.find((a) => a.story === "feel-reach-fixture/CappedTipTakesPlace" && a.interaction === "exercise" && a.motion === "normal");
    assert.ok(capped, run.output);
    assert.deepEqual(capped.incomplete, [], JSON.stringify(capped.incomplete));
    // The fourth alike button is pressed once under the cap; the already-visited Quick button slides into its place at a
    // shifted sibling index (`:1`, past `GROUP_TIMEOUT`), and its resting tooltip (`button:1⇢div>div:0>div:0`) is waited for and visited in full.
    assert.ok((capped.skipped ?? []).some((entry) => entry.includes("alike to the 3 of its kind already exercised in full")), JSON.stringify(capped));
    assert.ok(Object.entries(capped.controls).some(([name, counts]) => /button:1⇢div>div:0>div:0$/.test(name) && counts.hover === 2 && counts.click === 3 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1), JSON.stringify(capped.controls));
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("the motion sweep hovers a control in a stack that folds when the pointer leaves by coming back in through the stack", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-folds-");
  const work = scratchDir("feel-motion-folds-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/FoldsWhenLeft", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    for (const motion of ["normal", "reduced"]) {
      const folds = report.attempts.find((a) => a.story === "feel-reach-fixture/FoldsWhenLeft" && a.interaction === "exercise" && a.motion === motion);
      assert.ok(folds, run.output);
      // The older card's Dismiss, which the stack shows only while a pointer is over it, gets both hovers.
      const older = Object.entries(folds.controls).filter(([name]) => /div:0>button:0$/.test(name));
      assert.deepEqual(older.map(([, counts]) => counts.hover), [2], JSON.stringify(folds));
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("the motion sweep hovers a card of a stack again where it rests when the stack's fan slides another card over it, and presses it once it rests (#6267)", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-slides-");
  const work = scratchDir("feel-motion-slides-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/FanSlidesOver", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    for (const motion of ["normal", "reduced"]) {
      const fan = report.attempts.find((a) => a.story === "feel-reach-fixture/FanSlidesOver" && a.interaction === "exercise" && a.motion === motion);
      assert.ok(fan, run.output);
      // The back card, which the middle card slides over as the stack fans out, gets both hovers, and in normal motion each of
      // its three presses, made once it rests rather than where the middle card is sliding over it.
      const back = Object.entries(fan.controls).filter(([name]) => />button:0$/.test(name));
      assert.deepEqual(back.map(([, counts]) => counts.hover), [2], JSON.stringify(fan));
      if (motion === "normal") assert.deepEqual(back.map(([, counts]) => counts.click), [3], JSON.stringify(fan));
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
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
  const out = scratchDir("feel-motion-hover-panel-");
  const work = scratchDir("feel-motion-hover-panel-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/HoverPanel", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    for (const motion of ["normal", "reduced"]) {
      const panel = report.attempts.find((a) => a.story === "feel-reach-fixture/HoverPanel" && a.interaction === "exercise" && a.motion === motion);
      assert.ok(panel, run.output);
      const links = Object.entries(panel.controls).filter(([name]) => /⇢div>button\[fixture-nav:panel-link\]:[01]$/.test(name));
      assert.equal(links.length, 2, JSON.stringify(panel));
      assert.deepEqual(links.map(([, counts]) => [counts.hover ?? 0, counts.click ?? 0]), [[2, 1], [2, 1]], JSON.stringify(panel));
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("the motion sweep follows a shifting listbox, keeps outer clear controls, and recovers shifted or parity-flipped chips on reset", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-chips-");
  const work = scratchDir("feel-motion-chips-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/ShiftingChips", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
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
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("the motion sweep closes a trigger's own open popup before resting for its tooltip, visiting both the tooltip and the menu items in full", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-tooltip-menu-");
  const work = scratchDir("feel-motion-tooltip-menu-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/TooltipOnMenuTrigger", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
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
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("the motion sweep keeps the page when a form stops its submit at the form, and ends a story that leaves the page at once, saying where it went", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-leave-");
  const work = scratchDir("feel-motion-leave-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/SubmitStopped", "--story", "feel-reach-fixture/LeavesPage", "--story-timeout", "60", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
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
    rmSync(work, { recursive: true, force: true });
  }
});

test("the motion sweep presses three more of a catalogue whose choices each close their popup once, the next, the middle and the last", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-gone-");
  const work = scratchDir("feel-motion-gone-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/ClosingCatalogue", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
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
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("the motion sweep presses the commands of the first three menus that alike buttons open, and lists the rest", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-menus-");
  const work = scratchDir("feel-motion-menus-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/RowMenus", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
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
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("the motion sweep goes back to a menu in a bar a hover shows by hovering what showed it, not by pressing the way there", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-bar-");
  const work = scratchDir("feel-motion-bar-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/BarMenu", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    for (const motion of ["normal", "reduced"]) {
      const attempt = report.attempts.find((a) => a.story === "feel-reach-fixture/BarMenu" && a.interaction === "exercise" && a.motion === motion);
      // Pressing an item hides its bar, so a way back that presses the item first never reaches the menu: the sweep hovers
      // the item, as a person brings the bar back, and presses More from there, and each choice gets every key.
      assert.deepEqual(attempt.incomplete, [], run.output);
      const choices = Object.entries(attempt.controls).filter(([name]) => />span:1>button:\d+$/.test(name));
      assert.ok(choices.length >= 2 && choices.every(([, counts]) => counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1), JSON.stringify(attempt.controls));
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("the motion sweep visits the rows a control's keys drew into a list they moved, three in full and the rest once", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-keydraws-");
  const work = scratchDir("feel-motion-keydraws-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/KeyDraws", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    const attempt = report.attempts.find((a) => a.story === "feel-reach-fixture/KeyDraws" && a.interaction === "exercise" && a.motion === "normal");
    // The field's Enter drew 14 more buttons after its presses, under the list's new place: the sweep visits them as the
    // field's keys revealed them, as one catalogue beside the first 14, the first three of each in full and the rest once.
    assert.deepEqual(attempt.incomplete, [], run.output);
    const items = Object.entries(attempt.controls).filter(([name]) => name.includes("[fixture:item]"));
    assert.equal(items.filter(([, counts]) => counts.click === 3 && counts.Tab === 1).length, 6, JSON.stringify(attempt.controls));
    assert.equal(items.filter(([, counts]) => counts.click === 1 && !counts.Tab).length, 22, JSON.stringify(attempt.controls));
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

test("the motion sweep leaves more of a sampled catalogue that a key drew to its sample, and says so", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-keymore-");
  const work = scratchDir("feel-motion-keymore-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/KeyMore", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    const attempt = report.attempts.find((a) => a.story === "feel-reach-fixture/KeyMore" && a.interaction === "exercise" && a.motion === "normal");
    // Each of the first three's Tab drew one more button of their kind: none of the three is pressed, and each is named.
    assert.deepEqual(attempt.incomplete, [], run.output);
    const items = Object.entries(attempt.controls).filter(([name]) => name.includes("[fixture:item]"));
    assert.equal(items.filter(([, counts]) => counts.click === 3 && counts.Tab === 1).length, 3, JSON.stringify(attempt.controls));
    assert.equal(items.filter(([, counts]) => counts.click === 1 && !counts.Tab).length, 11, JSON.stringify(attempt.controls));
    assert.equal(items.length, 14, JSON.stringify(attempt.controls));
    const left = (attempt.skipped ?? []).filter((entry) => entry.includes("alike to the controls of its kind the sweep visited, drawn after their look"));
    assert.equal(left.length, 3, JSON.stringify(attempt.skipped));
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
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
  const out = scratchDir("feel-motion-scroller-");
  const work = scratchDir("feel-motion-scroller-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", "feel-reach-fixture/ScrollerWithViewer", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    for (const motion of ["normal", "reduced"]) {
      const attempt = report.attempts.find((a) => a.story === "feel-reach-fixture/ScrollerWithViewer" && a.interaction === "exercise" && a.motion === motion);
      assert.deepEqual(attempt.incomplete, [], run.output);
      const scroller = Object.entries(attempt.controls).find(([name]) => name.endsWith("[fixture-scroller:scroller]:0"));
      assert.ok(scroller, JSON.stringify(attempt.controls));
      // Pressed at its middle, the scroller would press the thumbnail, whose viewer the thumbnail's own turn then shows a second time.
      assert.ok(!(attempt.skipped ?? []).some((reason) => reason.includes("again, the control already visited")), JSON.stringify(attempt.skipped));
      assert.ok(scroller[1].Tab >= 1 && scroller[1].Enter >= 1 && scroller[1].Space >= 1, JSON.stringify(attempt.controls));
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});

/** Sweeps one reach fixture in Chromium and returns its normal exercise attempt, with the sweep's output for failures. */
async function sweptAlone(story, name) {
  const out = scratchDir(`feel-motion-${name}-`);
  const work = scratchDir(`feel-motion-${name}-work-`);
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", story, "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    return { attempt: report.attempts.find((a) => a.story === story && a.interaction === "exercise" && a.motion === "normal"), output: run.output };
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
}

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
