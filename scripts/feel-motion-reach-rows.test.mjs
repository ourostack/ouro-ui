import assert from "node:assert/strict";
import { test } from "node:test";
import { sweep, sweptAlone } from "./feel-reach-sweep.mjs";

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

test("the motion sweep leaves a chart tooltip's noninteractive wrapper alone without hiding real or blocked controls", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["ChartTooltipWrapper"]);
  for (const motion of ["normal", "reduced"]) {
    const page = attempt("ChartTooltipWrapper", "exercise", motion);
    const names = Object.keys(page.controls);
    assert.ok(names.some((name) => name.includes("[fixture:marked]")), JSON.stringify(page.controls));
    assert.ok(names.some((name) => !name.includes("[fixture:") && name.endsWith("div:1")), JSON.stringify(page.controls));
    assert.ok(names.some((name) => name.includes("[fixture:blocked]")), JSON.stringify(page.controls));
    assert.ok((page.skipped ?? []).some((entry) => entry.includes("[fixture:blocked]") && entry.includes("takes no pointer events")), run.output);
    assert.equal(names.length, 3, JSON.stringify(page.controls));
    assert.deepEqual(page.incomplete, [], run.output);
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
