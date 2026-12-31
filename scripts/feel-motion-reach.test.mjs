import assert from "node:assert/strict";
import { test } from "node:test";
import { sweep } from "./feel-reach-sweep.mjs";

test("the motion sweep exercises three of a catalogue, keeps a control's name through moves and fresh renders, presses again only what stays under the pointer, uncovers and waits for what it can reach, and reports a fresh render's failed play", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep([
    "Catalogue", "ShortList", "PortalBesideLiveRegion", "Exiting", "SlideIn", "ReopenSlide", "TooltipGroup", "TooltipLate",
    "PanelSwitch", "OwnedPanels", "UntilFound", "UntilFoundPress", "CoveredOnHover", "ClippedOnHover", "HiddenInRow",
    "ClosedUntilFound", "MountsClosed", "SlidingCatalogue", "PointerlessClose", "GoneUnderCover", "NoFocus", "HoverCovers",
    "HoverReveals", "Chips", "FanOut", "CoveredClear", "PlayFailsAfterward",
  ]);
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
      // Each chip needs a fresh page for its first key and for the one after Enter. The next chip keeps its name when a key
      // removes this one, so its presses need no fresh page of their own.
      assert.equal(chips.actions.reset, 8, JSON.stringify(chips.actions));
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

test("the motion sweep visits the bar each item's hover shows, whichever of its looks the bar first shows in", { timeout: 300_000 }, async () => {
  // On any runner some of these delays end in a look after the hovers, some in a key's, some between two items' visits and
  // some after the last item's: each item's bar is visited all the same, through its hover and never a fresh render.
  const stories = ["HoverBar", "HoverBar100", "HoverBar200", "HoverBar300", "HoverBar1200", "HoverBarLate"];
  const { run, attempt } = await sweep(stories);
  for (const story of stories) {
    for (const motion of ["normal", "reduced"]) {
      const bar = attempt(story, "exercise", motion);
      assert.deepEqual(bar.incomplete, [], `${story} ${motion}: ${run.output}`);
      const dones = Object.entries(bar.controls).filter(([name]) => name.endsWith(">button:0"));
      assert.equal(dones.length, 3, `${story} ${motion}: ${JSON.stringify(bar)}`);
      assert.ok(dones.every(([, counts]) => counts.hover === 2 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1), `${story} ${motion}: ${JSON.stringify(bar.controls)}`);
      assert.equal(bar.actions.reset, undefined, `${story} ${motion}: ${JSON.stringify(bar.actions)}`);
    }
  }
});

test("the motion sweep goes back to rows whose bars all come after its last look, a list of one included, and gives up on rows that show nothing", { timeout: 300_000 }, async () => {
  const rows = { HoverBarLate1400: 3, HoverBarOne1400: 1, LateByEffect: 3, LateByEffectOne: 1, LateByCss: 3 };
  const { run, attempt } = await sweep([...Object.keys(rows), "LateNothing"]);
  for (const motion of ["normal", "reduced"]) {
    for (const [story, count] of Object.entries(rows)) {
      const list = attempt(story, "exercise", motion);
      assert.deepEqual(list.incomplete, [], `${story} ${motion}: ${run.output}`);
      const dones = Object.entries(list.controls).filter(([name]) => name.endsWith(">button:0"));
      assert.equal(dones.length, count, `${story} ${motion}: ${JSON.stringify(list)}`);
      assert.ok(dones.every(([, counts]) => counts.hover === 2 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1), `${story} ${motion}: ${JSON.stringify(list)}`);
    }
    const nothing = attempt("LateNothing", "exercise", motion);
    assert.deepEqual(nothing.incomplete, [], run.output);
    // A runner slow enough to stay on a row until its timer ran has its answer, and goes back to fewer.
    const named = nothing.skipped.filter((entry) => entry.includes(": left before what the hover set to happen did"));
    assert.ok((nothing.hoverWaits ?? 0) <= 3, `${motion}: ${JSON.stringify(nothing)}`);
    assert.ok(named.length === 0 || (named.length === 1 && nothing.hoverWaits === 3), `${motion}: ${JSON.stringify(nothing)}`);
  }
});

test("the motion sweep exercises or names what a hover shows late, whatever else it shows, however it is timed and wherever it comes", { timeout: 300_000 }, async () => {
  const rows = { LateQuick: 3, LateQuickOne: 1, LateStaged: 3, LateStagedStrict: 1, LateFade: 3 };
  const { run, attempt } = await sweep([...Object.keys(rows), "LateCard", "LateCardOne", "LateToolbar", "LateInside"]);
  const full = (counts) => counts?.hover === 2 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1;
  for (const motion of ["normal", "reduced"]) {
    const check = (story) => {
      const list = attempt(story, "exercise", motion);
      const said = `${story} ${motion}: ${JSON.stringify(list)}`;
      assert.deepEqual(list.incomplete, [], `${said}\n${run.output}`);
      return { list, said, left: (list.skipped ?? []).filter((entry) => entry.includes(": left before what the hover set to happen did")) };
    };
    for (const [story, count] of Object.entries(rows)) {
      const { list, said, left } = check(story);
      const buttons = Object.entries(list.controls).filter(([name]) => />button:\d+$/.test(name));
      assert.equal(buttons.length, story.startsWith("LateQuick") ? count * 2 : count, said);
      assert.ok(buttons.every(([, counts]) => full(counts)), said);
      assert.deepEqual(left, [], said);
    }
    const cards = check("LateCard");
    const links = Object.entries(cards.list.controls).filter(([name]) => name.includes(">a:"));
    assert.ok(links.length === 1 && full(links[0][1]), cards.said);
    // Each row's card takes the same place in the body, so its link has the first one's name: the others are named, not exercised.
    const unlike = cards.list.skipped.filter((entry) => entry.endsWith("late: under the name of one visited, but what holds it says or links to something else, so it was not exercised"));
    assert.deepEqual(unlike.map((entry) => entry.match(/, as (.*) shows late/)[1]), ["div:0>ul:0>li:2", "div:0>ul:0>li:3", "div:0>ul:0>li:4"], cards.said);
    assert.ok(cards.left.length === 1 && cards.left[0].startsWith("div:0>ul:0>li:5: ") && cards.left[0].endsWith("3 alike to it showed no control under a new name when hovered again"), cards.said);
    const card = check("LateCardOne");
    assert.ok(Object.entries(card.list.controls).some(([name, counts]) => name.includes(">a:") && full(counts)), card.said);
    const toolbar = check("LateToolbar");
    assert.equal(Object.entries(toolbar.list.controls).filter(([name, counts]) => name.includes(">button:") && full(counts)).length, 1, toolbar.said);
    assert.ok(toolbar.left.every((entry) => entry.endsWith("showed no control under a new name when hovered again")), toolbar.said);
    assert.ok(!toolbar.list.skipped?.some((entry) => entry.includes("under the name of one visited")), toolbar.said);
    const inside = check("LateInside");
    assert.ok(inside.left.every((entry) => !/button:\d+(, |: left)/.test(entry)), inside.said);
    assert.ok(Object.entries(inside.list.controls).filter(([name, counts]) => name.endsWith(">button:1") && full(counts)).length >= 3, inside.said);
  }
});

test("the motion sweep exercises or names each row's own late card, whatever else the row shows and whatever the card says", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["LateBoth", "LateEither", "LateCardMore", "LateCardSame", "LateFollow", "LatePressed", "LateCssRows"]);
  const full = (counts) => counts?.hover === 2 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1;
  for (const motion of ["normal", "reduced"]) {
    const check = (story) => {
      const list = attempt(story, "exercise", motion);
      const said = `${story} ${motion}: ${JSON.stringify(list)}`;
      assert.deepEqual(list.incomplete, [], `${said}\n${run.output}`);
      const skipped = list.skipped ?? [];
      return {
        said, skipped,
        buttons: Object.entries(list.controls).filter(([name]) => />button:\d+$/.test(name)),
        links: Object.entries(list.controls).filter(([name]) => name.includes(">a:")),
        // The rows whose card is named as another's, by the late rest or, on a slow runner, by the row's own visit. The list's style comes first, so its rows start at li:1.
        unlike: [1, 2, 3].filter((row) => skipped.some((entry) => entry.includes(`li:${row} shows late: under the name of one visited`) || new RegExp(`li:${row} showed \\S*>a:\\d+ again`).test(entry))),
      };
    };
    for (const [story, buttons] of Object.entries({ LateBoth: 3, LateEither: 1, LateCardMore: 0, LateCardSame: 0 })) {
      const list = check(story);
      assert.ok(list.buttons.length === buttons && list.buttons.every(([, counts]) => full(counts)), list.said);
      assert.ok(list.links.length === (story === "LateCardMore" ? 2 : 1) && list.links.every(([, counts]) => full(counts)), list.said);
      assert.deepEqual(list.unlike, story === "LateEither" ? [3] : [2, 3], list.said);
    }
    const follow = check("LateFollow");
    assert.ok(follow.buttons.length === 1 && full(follow.buttons[0][1]), follow.said);
    assert.ok(!follow.skipped.some((entry) => entry.includes("under the name of one visited")), follow.said);
    const pressed = check("LatePressed");
    assert.ok(pressed.skipped.every((entry) => !/button:\d+(, |: left)/.test(entry)), pressed.said);
    const css = check("LateCssRows");
    assert.ok(css.buttons.length === 6 && css.buttons.every(([, counts]) => full(counts)), css.said);
  }
});

test("the motion sweep exercises or names every control a late hover may show, and hovers only what may show it", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["HoverBarActions", "HoverBarActionsLate", "HoverBarActionsShared", "HoverBarGap", "HoverBarFive", "HoverPane", "Notices", "NoticesFocusable"]);
  const full = (counts) => counts?.hover === 2 && counts.click >= 1 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1;
  for (const motion of ["normal", "reduced"]) {
    // A late bar of three alike buttons: each of the nine is exercised, none excused as a row a key scrolled to.
    for (const story of ["HoverBarActions", "HoverBarActionsLate"]) {
      const bar = attempt(story, "exercise", motion);
      assert.deepEqual(bar.incomplete, [], `${story} ${motion}: ${run.output}`);
      const actions = Object.entries(bar.controls).filter(([name]) => name.includes("[fixture-bar:action]"));
      assert.ok(actions.length === 9 && actions.every(([, counts]) => full(counts)), `${story} ${motion}: ${JSON.stringify(bar)}`);
      assert.ok(!(bar.skipped ?? []).some((entry) => /a row a key scrolled to/.test(entry)), `${story} ${motion}: ${JSON.stringify(bar.skipped)}`);
    }
    // When the whole list is one component, the first bar's three are its sample, as they are for bars that show in time:
    // each of the rest says so.
    const shared = attempt("HoverBarActionsShared", "exercise", motion);
    assert.deepEqual(shared.incomplete, [], run.output);
    const inShared = Object.entries(shared.controls).filter(([name, counts]) => name.includes("[fixture-bar:action]") && full(counts)).map(([name]) => name);
    const sampled = (shared.skipped ?? []).filter((entry) => /\[fixture-bar:action\]:\d: alike to the 3 of its kind/.test(entry)).map((entry) => entry.split(": ")[0]);
    assert.equal(new Set([...inShared, ...sampled]).size, 9, `${motion}: ${JSON.stringify(shared)}`);
    // An item with no bar does not end the wait for the next item's, and the button it lacks is named.
    const gap = attempt("HoverBarGap", "exercise", motion);
    assert.deepEqual(gap.incomplete, [], run.output);
    assert.deepEqual(Object.entries(gap.controls).filter(([name]) => name.endsWith(">button:0")).map(([name, counts]) => [/li:\d/.exec(name)[0], full(counts)]).sort(), [["li:0", true], ["li:2", true]], `${motion}: ${JSON.stringify(gap)}`);
    assert.ok(gap.skipped.some((entry) => /li:1>button:0: not there within 1\.5 s of a hover on /.test(entry)), JSON.stringify(gap.skipped));
    // Of five late bars, each is exercised or named by its own button's name.
    const five = attempt("HoverBarFive", "exercise", motion);
    assert.deepEqual(five.incomplete, [], run.output);
    for (const item of [0, 1, 2, 3, 4]) {
      const [, counts] = Object.entries(five.controls).find(([name]) => name.endsWith(`li:${item}>button:0`)) ?? [];
      assert.ok(full(counts) || five.skipped.some((entry) => entry.includes(`li:${item}>button:0: alike to 3 a hover showed`)), `item ${item} ${motion}: ${JSON.stringify(five)}`);
    }
    // What an item's hover shows inside an earlier control is brought back by hovering the item.
    const pane = attempt("HoverPane", "exercise", motion);
    assert.deepEqual(pane.incomplete, [], run.output);
    const [, open] = Object.entries(pane.controls).find(([name]) => name.endsWith(">button:0")) ?? [];
    assert.ok(full(open), `${motion}: ${JSON.stringify(pane)}`);
    // Eight notices that leave on their press, in a region the pointer hovered: at most three waits for one to come back, not eight.
    const [notices, focusable] = ["Notices", "NoticesFocusable"].map((story) => attempt(story, "exercise", motion));
    for (const { controls, incomplete } of [notices, focusable]) {
      assert.deepEqual(incomplete, [], run.output);
      const dismiss = Object.entries(controls).filter(([name]) => />button:0$/.test(name));
      assert.ok(dismiss.length === 8 && dismiss.every(([, counts]) => full(counts)), `${motion}: ${JSON.stringify(controls)}`);
    }
    assert.equal(notices.hoverWaits, undefined, JSON.stringify(notices));
    assert.ok((focusable.hoverWaits ?? 0) <= 3, `${motion}: ${focusable.hoverWaits} waits`);
  }
});

test("the motion sweep bounds its waits for late hover controls, and names the ones past its limit", { timeout: 300_000 }, async () => {
  const more = ["LateBarMore600", "LateBarMore1000", "LateBarMore1400"];
  const leaves = ["LateBarLeaves200", "LateBarLeaves275", "LateBarLeaves300", "LateBarLeaves350", "LateBarLeaves500", "LateBarLeavesPressed"];
  const { run, attempt } = await sweep([...more, ...leaves, "LateBarCrowd", "HoverPaneFull", "NoticeRows4", "NoticeRows8", "PressShowsInCard"]);
  const full = (counts) => counts?.hover === 2 && counts.click >= 1 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1;
  const inBars = ({ controls }, end) => Object.entries(controls).filter(([name]) => name.endsWith(end));
  for (const motion of ["normal", "reduced"]) {
    // The last item's bar may first show while Load more is hovered or pressed: once one bar is seen, each is exercised or named.
    for (const story of more) {
      const list = attempt(story, "exercise", motion);
      const done = inBars(list, ">span:0>button:0");
      for (const item of done.length > 0 ? [0, 1, 2] : []) {
        const [, counts] = done.find(([name]) => name.includes(`li:${item}>`)) ?? [];
        assert.ok(full(counts) || [...list.incomplete, ...(list.skipped ?? [])].some((entry) => entry.split(": ")[0].includes(`li:${item}>`) && entry.split(": ")[0].endsWith(">button:0")), `${story} item ${item} ${motion}: ${JSON.stringify(list)}`);
      }
    }
    // Mark read leaving for good never stops Reply being hovered for: only Mark read's keys need a fresh render.
    // A bar that comes while its row's keys are tried is brought back by hovering the row, not by the key alone.
    // In Pressed, the first row's shows at once and the others' may first be seen after their own press.
    // A runner quick enough to leave every row before its bar shows sees none at the longer delays: at 200 ms it sees them all.
    for (const story of leaves) {
      const list = attempt(story, "exercise", motion);
      assert.deepEqual(list.incomplete, [], `${story} ${motion}: ${run.output}`);
      assert.ok(!(list.skipped ?? []).some((entry) => entry.includes("may show another control like")), `${story} ${motion}: ${JSON.stringify(list)}`);
      if (!["LateBarLeaves200", "LateBarLeavesPressed"].includes(story) && inBars(list, ">button:0").length === 0) continue;
      for (const end of [">span:0>button:0", ">span:1>button:0"]) {
        const buttons = inBars(list, end);
        assert.ok(buttons.length === 3 && buttons.every(([, counts]) => full(counts)), `${story} ${end} ${motion}: ${JSON.stringify(list)}`);
      }
      assert.ok((list.actions.reset ?? 0) <= 9, `${story} ${motion}: ${JSON.stringify(list.actions)}`);
    }
    // Past the limit of controls no row is waited for, and each bar's Done is exercised or named.
    const crowd = attempt("LateBarCrowd", "exercise", motion);
    assert.equal(crowd.hoverWaits, undefined, `${motion}: ${JSON.stringify(crowd)}`);
    assert.ok(crowd.incomplete.filter((entry) => entry === "control discovery limit reached").length <= 1, JSON.stringify(crowd.incomplete));
    const crowdDone = inBars(crowd, ">span:0>button:0");
    const said = [...crowd.incomplete, ...(crowd.skipped ?? [])].map((entry) => entry.split(": ")[0]);
    // One that a press may have shown is said once, for the whole list.
    const guessed = (crowd.skipped ?? []).some((entry) => entry.startsWith("a press or a key showed") && entry.includes("limit reached"));
    for (const item of crowdDone.length > 0 || said.some((name) => />li:\d>.*button:0$/.test(name)) ? [0, 1, 2] : []) {
      assert.ok(crowdDone.some(([name, counts]) => name.includes(`li:${item}>`) && full(counts)) || said.some((name) => name.includes(`li:${item}>`) && name.endsWith(">button:0")) || guessed, `item ${item} ${motion}: ${JSON.stringify(crowd)}`);
    }
    // Eight buttons a hover shows in another control, each gone for good on its press: hovering that other control as well is
    // given up after three, so the waits stay under two for each button.
    const pane = attempt("HoverPaneFull", "exercise", motion);
    assert.deepEqual(pane.incomplete, [], run.output);
    const dismiss = inBars(pane, ">button:0");
    assert.ok(dismiss.length === 8 && dismiss.every(([, counts]) => full(counts)), `${motion}: ${JSON.stringify(pane)}`);
    assert.ok((pane.hoverWaits ?? 0) <= 11, `${motion}: ${pane.hoverWaits} waits`);
    // Twice the rows, each with a button that leaves for good on its press, cost no more waits.
    const rows = [4, 8].map((count) => {
      const notices = attempt(`NoticeRows${count}`, "exercise", motion);
      assert.deepEqual(notices.incomplete, [], run.output);
      const marks = inBars(notices, ">button:0");
      assert.ok(marks.length === count && marks.every(([, counts]) => full(counts)), `${count} rows ${motion}: ${JSON.stringify(notices)}`);
      return notices.hoverWaits ?? 0;
    });
    assert.ok(rows[1] <= 3 && rows[0] === rows[1], `${motion}: ${rows} waits`);
    // What only a press shows in one card costs at most three waits in others, and no card is said to lack one.
    const cards = attempt("PressShowsInCard", "exercise", motion);
    assert.deepEqual(cards.incomplete, [], run.output);
    const undo = inBars(cards, ">button:0").filter(([name]) => name.includes("li:"));
    assert.ok(undo.length === 1 && full(undo[0][1]), `${motion}: ${JSON.stringify(cards)}`);
    assert.ok((cards.hoverWaits ?? 0) <= 3, `${motion}: ${cards.hoverWaits} waits`);
    assert.ok(!(cards.skipped ?? []).some((entry) => /li:[1-5]>button:0: /.test(entry)), `${motion}: ${JSON.stringify(cards.skipped)}`);
  }
});

test("the motion sweep never lets one row, or one kind of control, settle whether a late hover shows another", { timeout: 300_000 }, async () => {
  const barless = ["LateBarBarless600", "LateBarBarless1000", "LateBarBarless1400"];
  const notices = ["NoticesThenBar300", "NoticesThenBar700", "NoticesThenBar1100", "NoticesThenBar1400"];
  const { run, attempt } = await sweep(["ChipsBesideHover", "RowsAddedAbove", "PressShowsKinds", ...barless, ...notices, "PressShowsInCards", "PressShowsInCrowd"]);
  const full = (counts) => counts?.hover === 2 && counts.click >= 1 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1;
  const named = ({ incomplete, skipped }) => [...incomplete, ...(skipped ?? [])].map((entry) => entry.split(": ")[0]);
  for (const motion of ["normal", "reduced"]) {
    // A chip that lands elsewhere on a fresh render is found there, though a hover on its panel shows a button alike to it.
    const chips = attempt("ChipsBesideHover", "exercise", motion);
    assert.deepEqual(chips.incomplete, [], run.output);
    const panel = Object.entries(chips.controls).filter(([name]) => /^div:0>div:0>div:0>div:[01]>button:\d$/.test(name));
    assert.ok(panel.length === 4 && panel.every(([, counts]) => full(counts)), `${motion}: ${JSON.stringify(chips)}`);
    // So is one whose whole row lands elsewhere, though the row named as its own once is there and was hovered.
    const rows = attempt("RowsAddedAbove", "exercise", motion);
    assert.deepEqual(rows.incomplete, [], run.output);
    const marks = Object.entries(rows.controls).filter(([name]) => /li:[^>]+>button:[^>]+$/.test(name));
    assert.ok(marks.length === 2 && marks.every(([, counts]) => full(counts)), `${motion}: ${JSON.stringify(rows)}`);
    // Three kinds of button one press shows cost three waits in other cards, not three each.
    const kinds = attempt("PressShowsKinds", "exercise", motion);
    assert.deepEqual(kinds.incomplete, [], run.output);
    const shown = Object.entries(kinds.controls).filter(([name]) => name.includes("li:0>"));
    assert.ok(shown.length === 3 && shown.every(([, counts]) => full(counts)), `${motion}: ${JSON.stringify(kinds)}`);
    assert.ok((kinds.hoverWaits ?? 0) <= 3, `${motion}: ${kinds.hoverWaits} waits`);
    // The first row has no bar: the other two are still exercised or named once either is seen.
    for (const story of barless) {
      const list = attempt(story, "exercise", motion);
      const done = Object.entries(list.controls).filter(([name]) => name.endsWith(">span:0>button:0"));
      for (const item of done.length > 0 ? [1, 2] : []) {
        assert.ok(done.some(([name, counts]) => name.includes(`li:${item}>`) && full(counts)) || named(list).some((name) => name.includes(`li:${item}>`) && name.endsWith(">button:0")), `${story} item ${item} ${motion}: ${JSON.stringify(list)}`);
      }
    }
    // Three buttons that leave for good never stop Reply being hovered for.
    for (const story of notices) {
      const list = attempt(story, "exercise", motion);
      const reply = Object.entries(list.controls).filter(([name]) => name.endsWith("li:3>button:0"));
      if (reply.length > 0) assert.ok(full(reply[0][1]) && list.incomplete.length === 0, `${story} ${motion}: ${JSON.stringify(list)}`);
    }
    // No card is said to lack an Undo, however many cards a press showed one in, nor past the limit of controls.
    for (const [story, count] of [["PressShowsInCards", 3], ["PressShowsInCrowd", 1]]) {
      const cards = attempt(story, "exercise", motion);
      const undo = Object.keys(cards.controls).filter((name) => /li:\d>button:0$/.test(name));
      assert.equal(undo.length, count, `${story} ${motion}: ${JSON.stringify(cards)}`);
      assert.ok(!named(cards).some((name) => /li:\d>button:0$/.test(name) && !name.startsWith("a press")), `${story} ${motion}: ${JSON.stringify(cards.skipped)}`);
      assert.ok((cards.hoverWaits ?? 0) <= 3, `${story} ${motion}: ${cards.hoverWaits} waits`);
    }
  }
});

test("the motion sweep exercises or names each row's late hover control once, beside one a press put in the row", { timeout: 480_000 }, async () => {
  // Undo comes before Pin and moves it (in the first card, then in the last), or each has a place of its own in the card.
  const beside = ["PressAndHoverShow", "PressInLastCard"].map((name) => ({ name, pin: /li:(\d)>span:\d>button:0$/ }));
  const fixed = ["PressFixedFirst", "PressFixedLast"].map((name) => ({ name, pin: /li:(\d)>span:0>button:0$/ }));
  const cases = [...beside, ...fixed].flatMap(({ name, pin }) => [600, 1000, 1400].map((delay) => ({ story: `${name}${delay}`, pin })));
  // The hover that goes to Undo, in the last card, is what shows that card's Pin.
  cases.push({ story: "PressInLastCardSoon", pin: beside[0].pin });
  // Pin slow only where Undo is, and quick or shown by the card's own press elsewhere: no card is left out, or in doubt, though one says Unpin.
  const slow = ["PressSlowLast1", "PressSlowLast2", "PressSlowNone", "PressSlowUnpin0", "PressSlowUnpin1"];
  cases.push(...slow.map((story) => ({ story, pin: fixed[0].pin })));
  // A card's own press puts Undo in it for good: in a place of its own, or in Pin's, moving Pin.
  cases.push({ story: "OwnPressFixed", pin: fixed[0].pin });
  const { run, attempt } = await sweep([...cases.map(({ story }) => story), "OwnPressFirst"]);
  const full = (counts) => counts?.hover === 2 && counts.click >= 1 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1;
  for (const motion of ["normal", "reduced"]) {
    for (const { story, pin } of cases) {
      const cards = attempt(story, "exercise", motion);
      const said = `${story} ${motion}: ${JSON.stringify(cards)}`;
      assert.deepEqual(cards.incomplete, [], `${said}\n${run.output}`);
      const pins = Object.entries(cards.controls).filter(([name]) => pin.test(name));
      // One a press moved after it was exercised is said to have moved, which leaves none out.
      const left = (cards.skipped ?? []).filter((entry) => !/: moved to .*, the same control, so not visited again$/.test(entry)).map((entry) => entry.split(": ")[0]).filter((name) => pin.test(name));
      for (const card of pins.length > 0 ? ["0", "1", "2", "3", "4", "5"] : []) {
        const exercised = pins.filter(([name]) => pin.exec(name)[1] === card);
        const named = left.filter((name) => pin.exec(name)[1] === card);
        assert.ok(exercised.length > 0 ? exercised.every(([, counts]) => full(counts)) && named.length === 0 : named.length === 1, `card ${card} of ${said}`);
      }
      // Every card's hover shows Pin, so none is said to show none.
      assert.ok(!(cards.skipped ?? []).some((entry) => entry.includes("not there within 1.5 s") || (entry.startsWith("a press or a key showed") && pin.test(entry.slice(24).split(",")[0]))), said);
      // Three to find out that no hover shows Undo, and one for each slow Pin not seen before the pointer comes to Add.
      assert.ok((cards.hoverWaits ?? 0) <= (story === "PressSlowLast2" ? 5 : 4), said);
      if (story === "PressInLastCardSoon") assert.ok(pins.some(([name]) => name.endsWith("li:5>span:1>button:0")), said);
      if (story === "OwnPressFixed") {
        assert.ok(pins.length >= 4, said);
        assert.equal(Object.entries(cards.controls).filter(([name, counts]) => /li:\d>span:1>button:0$/.test(name) && full(counts)).length, 5, said);
      }
      if (!slow.includes(story)) continue;
      assert.equal(pins.length, 6, said);
      assert.equal(Object.entries(cards.controls).filter(([name, counts]) => /li:\d>span:1>button:0$/.test(name) && full(counts)).length, story.startsWith("PressSlowLast") ? Number(story.at(-1)) : 0, said);
      assert.ok(!(cards.skipped ?? []).some((entry) => entry.includes("may show another control like")), said);
      if (!story.startsWith("PressSlowLast")) assert.equal(cards.hoverWaits, undefined, said);
    }
    const moved = attempt("OwnPressFirst", "exercise", motion);
    const said = `OwnPressFirst ${motion}: ${JSON.stringify(moved)}`;
    assert.deepEqual(moved.incomplete, [], `${said}\n${run.output}`);
    const inCard = (card, place) => Object.entries(moved.controls).find(([name]) => name.endsWith(`li:${card}>span:${place}>button:0`))?.[1];
    for (const card of [0, 1, 2, 3, 4, 5]) assert.ok(full(inCard(card, 0)), `card ${card} of ${said}`);
    // Pin comes after Undo in all but the first card. A card left out is named once: by Pin's place, or with the Undo that holds it.
    const pinned = [1, 2, 3, 4, 5].map((card) => {
      const named = (moved.skipped ?? []).filter((entry) => new RegExp(`li:${card}(>span:\\d>button:0)?: `).test(entry.slice(0, entry.indexOf(": ") + 2)));
      assert.ok(inCard(card, 1) ? full(inCard(card, 1)) && named.length === 0 : named.length === 1, `card ${card} of ${said}`);
      return inCard(card, 1) !== undefined;
    });
    assert.ok(pinned.filter(Boolean).length >= 3, said);
    assert.ok((moved.hoverWaits ?? 0) <= 3, said);
  }
});

test("the motion sweep waits for at most three rows that show fewer late hover controls than the fullest row", { timeout: 300_000 }, async () => {
  // The first row shows Reply and Edit at once. The others show Reply alone, at once or only when the pointer rests there
  // (Rested), or Reply at once and Edit when the pointer rests there (Edit), so what each look sees hardly turns on
  // the runner's speed. In Held, a press leaves Reply coming, so a row's Reply may first be seen after that row's own press.
  const edits = [600, 1000, 1400].map((delay) => `UnevenBarsEdit${delay}`);
  const held = [300, 500].flatMap((reply) => [`UnevenBarsHeld${reply}`, `UnevenBarsHeld${reply}Edit1000`]);
  const { run, attempt } = await sweep(["UnevenBars8", "UnevenBars16", "UnevenBarsRested8", "UnevenBarsRested16", ...edits, ...held]);
  const full = (counts) => counts?.hover === 2 && counts.click >= 1 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1;
  // Each row's button at a place: exercised in full (true), or what `skipped` says of it, which is said once.
  const read = (story, motion, rows, place) => {
    const list = attempt(story, "exercise", motion);
    const said = `${story} ${motion}: ${JSON.stringify(list)}`;
    assert.deepEqual(list.incomplete, [], `${said}\n${run.output}`);
    return Array.from({ length: rows }, (_, row) => {
      const end = `li:${row}>div:0>span:${place}>button:0`;
      const counts = Object.entries(list.controls).find(([name]) => name.endsWith(end))?.[1];
      const reasons = (list.skipped ?? []).filter((entry) => entry.split(": ")[0].endsWith(end)).map((entry) => entry.slice(entry.indexOf(": ") + 2));
      assert.ok(counts ? full(counts) && reasons.length === 0 : reasons.length === 1, `${end} of ${said}`);
      return counts ? true : reasons[0];
    });
  };
  const waitedOn = /^not there within 1\.5 s of a hover on /;
  const fewer = /^3 controls alike to .* showed fewer than another did when hovered again/;
  for (const motion of ["normal", "reduced"]) {
    // Three rows are waited on for the Edit they lack, however many rows there are, and only those are said to have been.
    for (const [kind, replies] of [["UnevenBars", Infinity], ["UnevenBarsRested", 4]]) {
      for (const rows of [8, 16]) {
        const story = `${kind}${rows}`;
        const [reply, edit] = [0, 1].map((place) => read(story, motion, rows, place));
        const said = `${story} ${motion}: ${JSON.stringify({ reply, edit })}`;
        assert.ok(reply.every((state, row) => (row < replies ? state === true : fewer.test(state))), said);
        assert.ok(edit.every((state, row) => (row === 0 ? state === true : (row < 4 ? waitedOn : fewer).test(state))), said);
        assert.equal(attempt(story, "exercise", motion).hoverWaits, 3, said);
      }
    }
    // A Reply that is back at once never ends the wait for the Edit its row lacks, so no Edit is said to be missing from a wait
    // it would have shown in. A runner slow enough may see one during a key on Reply, and visit that one too.
    for (const story of edits) {
      const [reply, edit] = [0, 1].map((place) => read(story, motion, 5, place));
      const said = `${story} ${motion}: ${JSON.stringify({ reply, edit })}`;
      assert.ok(reply.every((state) => state === true), said);
      assert.ok(edit.filter((state) => state === true).length >= 3 && edit.every((state) => state === true || !waitedOn.test(state) && !fewer.test(state)), said);
      assert.ok((attempt(story, "exercise", motion).hoverWaits ?? 0) <= 3, said);
    }
    // Nor does one first seen after its row's own press, and it is never counted as the one the row lacks.
    for (const story of held) {
      const [, edit] = [0, 1].map((place) => read(story, motion, 5, place));
      const list = attempt(story, "exercise", motion);
      const said = `${story} ${motion}: ${JSON.stringify(list)}`;
      assert.ok(!(list.skipped ?? []).some((entry) => /showed as many more as it lacked|may show another control like/.test(entry)), said);
      assert.ok(!story.includes("Edit") || !edit.some((state) => waitedOn.test(state)), said);
      assert.ok((list.hoverWaits ?? 0) <= 3, said);
    }
  }
});

test("the motion sweep exercises a bar a hover shows, alike choices that close their popup, a menu's commands and a button each press pushes or carries down", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["HoverBar", "ClosingChoices", "ClosingMenu", "ClosesItself", "GrowsAbove", "GrowsIn", "PlayNeverEnds", "CatalogueOpens"]);
  for (const motion of ["normal", "reduced"]) {
    // A bar a hover showed, which a press sent on to the next item, is shown again by the pointer going back to its own
    // item before its next key, with no fresh render of the story.
    const bar = attempt("HoverBar", "exercise", motion);
    assert.deepEqual(bar.incomplete, [], run.output);
    const dones = Object.entries(bar.controls).filter(([name]) => name.endsWith(">button:0"));
    assert.ok(dones.length === 3 && dones.every(([, counts]) => counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1), JSON.stringify(bar.controls));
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
