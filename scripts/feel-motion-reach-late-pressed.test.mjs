import assert from "node:assert/strict";
import { test } from "node:test";
import { sweep } from "./feel-reach-sweep.mjs";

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
      // An already-seen Pin does not answer for another pending hover stage; those rests keep the same three-row cap.
      if (!story.startsWith("PressSlowLast")) assert.ok((cards.hoverWaits ?? 0) <= 3, said);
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
