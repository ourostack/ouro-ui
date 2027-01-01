import assert from "node:assert/strict";
import { test } from "node:test";
import { sweep } from "./feel-reach-sweep.mjs";

test("the motion sweep goes back to rows whose bars all come after its last look, a list of one included, and gives up on rows that show nothing", { timeout: 300_000 }, async () => {
  const rows = { HoverBarLate1400: 3, HoverBarOne1400: 1, LateByEffect: 3, LateByEffectOne: 1, LateByCss: 3, LateTicking: 3, LateStaged: 3, LateStagedStrict: 1, LateFade: 3, LateAnimated: 1, LateAlikeStages: 1 };
  const { run, attempt } = await sweep([...Object.keys(rows), "LateInside", "LateCssRows", "LateCardOne", "LateNested", "LatePastLimit", "LateNever", "TickingKinds", "LateNothing"]);
  const full = (counts) => counts?.hover === 2 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1;
  for (const motion of ["normal", "reduced"]) {
    const check = (story) => {
      const list = attempt(story, "exercise", motion);
      const said = `${story} ${motion}: ${JSON.stringify(list)}`;
      assert.deepEqual(list.incomplete, [], `${said}\n${run.output}`);
      return { list, said, shown: (end) => Object.entries(list.controls).filter(([name, counts]) => end.test(name) && full(counts)).length };
    };
    for (const [story, count] of Object.entries(rows)) {
      const { said, shown } = check(story);
      assert.equal(shown(/>button:0$/), count, said);
    }
    const inside = check("LateInside");
    assert.ok(inside.shown(/>button:1$/) >= 3, inside.said);
    const css = check("LateCssRows");
    assert.equal(css.shown(/button:\d+$/), 6, css.said);
    const card = check("LateCardOne");
    assert.equal(card.shown(/>a:\d+$/), 1, card.said);
    const nested = check("LateNested");
    assert.equal(nested.shown(/>button:\d+$/), 2, nested.said);
    // Its button comes past 1.5 s: only a rest that goes on while something is still to come finds it. A later hover waits
    // 1.5 s at most, so each hover, press and key that can't reach it again is named, and none is counted.
    const past = attempt("LatePastLimit", "exercise", motion);
    const pastSaid = `LatePastLimit ${motion}: ${JSON.stringify(past)}`;
    const button = [...Object.keys(past.controls), ...past.incomplete.map((entry) => entry.split(": ")[0])].find((name) => name.endsWith(">button:0"));
    assert.ok(button, pastSaid);
    const counts = past.controls[button] ?? {};
    const missed = (what) => (past.skipped ?? []).filter((entry) => entry.startsWith(`${button}: ${what}`)).length;
    assert.ok((counts.hover ?? 0) + missed("its hover 1 went to ") + missed("its hover 2 went to ") >= 2, pastSaid);
    assert.ok(counts.click >= 1 || missed("its press 1 went to ") === 1, pastSaid);
    // No press takes this button away, so one said to be gone after a press was never there for it.
    assert.equal(missed("gone after "), 0, pastSaid);
    for (const key of ["Tab", "Enter", "Space"]) assert.ok(counts[key] === 1 || past.incomplete.includes(`${button}: gone before ${key}`), pastSaid);
    // Gone when it was pressed, so no press is blamed for taking it away, and its menu is said to be unvisited.
    const unopened = `${button}: gone by its first press, so the popup it opens was not visited`;
    assert.equal(past.incomplete.includes(unopened), !counts.click, pastSaid);
    assert.ok(past.incomplete.every((entry) => entry === unopened || entry.startsWith(`${button}: gone before `)), pastSaid);
    const never = check("LateNever");
    const said = (part) => (never.list.skipped ?? []).filter((entry) => entry.includes(part));
    assert.equal(never.list.hoverWaits, 3, never.said);
    assert.equal(said(": hovered again for 3 s, and something the page had set to happen was still to come").length, 3, never.said);
    const others = said(": left before something the page had set to happen did, and not hovered again to see it: 3 alike were hovered again, or could not be");
    assert.equal(others.length === 1 && others[0].split(": left")[0].split(", ").length, 2, never.said);
    const ticking = check("TickingKinds");
    assert.equal(ticking.shown(/button:\d+$/), 10, ticking.said);
    assert.ok((ticking.list.hoverWaits ?? 0) <= 6, ticking.said);
    const nothing = check("LateNothing");
    // A runner slow enough to stay on a row until its timer ran has its answer, and goes back to fewer.
    const named = (nothing.list.skipped ?? []).filter((entry) => entry.includes(": left before something the page had set to happen did"));
    assert.ok((nothing.list.hoverWaits ?? 0) <= 3, nothing.said);
    assert.ok(named.length === 0 || (named.length === 1 && nothing.list.hoverWaits === 3), nothing.said);
  }
});

test("the motion sweep still follows a pending hover when that row or an alike row already showed a quick bar", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["LateMixed"]);
  for (const motion of ["normal", "reduced"]) {
    const mixed = attempt("LateMixed", "exercise", motion);
    assert.deepEqual(mixed.incomplete, [], run.output);
    const late = Object.entries(mixed.controls).filter(([name, counts]) => /li:\d+>button:1$/.test(name) &&
      counts.hover === 2 && counts.Tab === 1 && counts.Enter === 1 && counts.Space === 1);
    assert.equal(late.length, 3, JSON.stringify(mixed));
  }
});
