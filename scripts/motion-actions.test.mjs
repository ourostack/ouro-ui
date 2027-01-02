import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { gatedMotion } from "./feel-gate.mjs";
import { actions, actionsFor, baselineAndEngines, baselineFrom, baselinePath, compareBaselines, controlKey, describeDrops, describeTotals, dropsAgainst, overridesFrom, foldersOf, format, guard, secondsFrom, sources, stale, totalsChanged, updated } from "./motion-actions.mjs";
import { scratchDir } from "./scratch.mjs";

const counts = (values) => Object.fromEntries(Object.entries(values));
const attempt = (engine, controls, extra = {}) => ({ engine, story: "menu/Items", motion: "normal", interaction: "exercise", actions: {}, incomplete: [], controls, ...extra });
const report = (attempts) => ({ selected: [...new Set(attempts.map((a) => a.engine))].map((engine) => ({ engine, story: "menu/Items" })), attempts });
const at = (name) => actions.indexOf(name);
const unpacked = (text) => actions.map((_, index) => Number(text.split(".")[index] ?? 0) || 0);

test("the motion actions baseline keeps the least any engine made, control by control, and leaves out what one engine never visited", () => {
  const stories = baselineFrom([report([
    attempt("chromium", { trigger: counts({ hover: 2, click: 3, Tab: 1 }), item: counts({ hover: 2, click: 1 }) }),
    attempt("webkit", { trigger: counts({ hover: 2, click: 1, Tab: 1 }) }),
  ])], ["menu"]);
  const trigger = unpacked(stories["menu/Items normal exercise"][controlKey("trigger")]);
  assert.equal(trigger[at("hover")], 2);
  assert.equal(trigger[at("click")], 1);
  assert.equal(trigger[at("Tab")], 1);
  assert.equal(stories["menu/Items normal exercise"][controlKey("item")], undefined);
  // A control is stored by the last step of its name and a hash of the whole, so neighbours alike stay apart.
  assert.match(controlKey("div:0>ul:0>li:3>button[menu:item]:0"), /^button\[menu:item\]:0#[0-9a-z]+$/);
  assert.notEqual(controlKey("li:3>button:0"), controlKey("li:4>button:0"));
  assert.deepEqual(baselineFrom([report([attempt("chromium", { trigger: counts({ hover: 2 }) })])], ["button"]), {});
});

test("a run that marks a control incomplete cannot lower its count in a new baseline when its engine counted it fully in another run; with every run marking it, the committed count stays", () => {
  const full = counts({ hover: 2, click: 3, Tab: 1, Enter: 1 });
  const gone = counts({ hover: 2, click: 3 });
  const goneBefore = ["bar: gone before Tab", "bar: gone before Enter"];
  const both = report([attempt("chromium", { bar: full }), attempt("webkit", { bar: full })]);
  // One WebKit run's bar was gone before its keys, and another WebKit run counted it fully: the full count is the least.
  const one = baselineFrom([report([
    attempt("chromium", { bar: full }),
    attempt("webkit", { bar: gone }, { incomplete: goneBefore }),
  ]), both], ["menu"]);
  assert.equal(unpacked(one["menu/Items normal exercise"][controlKey("bar")])[at("Tab")], 1);
  // A run that left it out altogether while marking it does not leave it out of the baseline.
  const missing = baselineFrom([report([
    attempt("chromium", { bar: full }),
    attempt("webkit", {}, { incomplete: ["bar: gone before Tab"] }),
  ]), both], ["menu"]);
  assert.equal(unpacked(missing["menu/Items normal exercise"][controlKey("bar")])[at("Enter")], 1);
  // An engine that marks it in every run does so steadily: its count is that engine's, so the other engine's full count
  // does not raise the baseline past what it ever does.
  const steady = baselineFrom([report([attempt("chromium", { bar: full }), attempt("webkit", { bar: gone }, { incomplete: goneBefore })]),
    report([attempt("chromium", { bar: full }), attempt("webkit", { bar: gone }, { incomplete: goneBefore })])], ["menu"]);
  assert.equal(steady["menu/Items normal exercise"][controlKey("bar")], "2.3");
  // Every run marks it: the committed count stays, and with none committed, the least of the runs is all there is.
  const committed = { "menu/Items normal exercise": { [controlKey("bar")]: "2.3.0.1.0.0.0.0.1" } };
  const every = [report([attempt("chromium", { bar: gone }, { incomplete: goneBefore }), attempt("webkit", { bar: gone }, { incomplete: goneBefore })])];
  assert.equal(baselineFrom(every, ["menu"], committed)["menu/Items normal exercise"][controlKey("bar")], "2.3.0.1.0.0.0.0.1");
  assert.equal(unpacked(baselineFrom(every, ["menu"])["menu/Items normal exercise"][controlKey("bar")])[at("Tab")], 0);
});

test("a run in which a story timed out lowers none of its counts; when every run of an engine timed out, the committed counts stay", () => {
  const full = counts({ hover: 2, click: 3, Tab: 1, Enter: 1 });
  const timedOut = (engine) => attempt(engine, {}, { error: "story timed out after 120 seconds" });
  // One WebKit run timed out: the story is measured from the runs that recorded it, not dropped.
  const one = baselineFrom([report([attempt("chromium", { bar: full }), timedOut("webkit")]), report([attempt("chromium", { bar: full }), attempt("webkit", { bar: full })])], ["menu"]);
  assert.equal(unpacked(one["menu/Items normal exercise"][controlKey("bar")])[at("Tab")], 1);
  // Every WebKit run timed out: the committed counts stay, rather than Chromium's alone, and with none committed, so do
  // the runs that recorded it.
  const committed = { "menu/Items normal exercise": { [controlKey("bar")]: "2.3" } };
  const webkitNever = [report([attempt("chromium", { bar: full }), timedOut("webkit")]), report([attempt("chromium", { bar: full }), timedOut("webkit")])];
  assert.deepEqual(baselineFrom(webkitNever, ["menu"], committed), committed);
  assert.equal(unpacked(baselineFrom(webkitNever, ["menu"])["menu/Items normal exercise"][controlKey("bar")])[at("Tab")], 1);
  // Every run timed out: the committed counts stay.
  const never = [report([timedOut("chromium"), timedOut("webkit")])];
  assert.deepEqual(baselineFrom(never, ["menu"], committed), committed);
});

test("a motion pass a deadline cut off excuses only its own drops: the other pass's drops still fail, and a story never measured excuses all", () => {
  const full = counts({ hover: 2, click: 3, reversal: 1, Enter: 1 });
  const both = (normal, reduced) => report([
    attempt("chromium", { trigger: normal }, { motion: "normal" }),
    attempt("chromium", { trigger: reduced }, { motion: "reduced" }),
  ]);
  const stories = baselineFrom([both(full, full)], ["menu"]);
  const cut = (motion) => attempt("chromium", {}, { motion, error: `story timed out after 90 seconds; all its ${motion} motion measures are unmeasured` });
  const fewer = counts({ hover: 2, click: 1, Enter: 1 });
  // The normal pass came back below its baseline while the reduced pass timed out: the normal drop still fails.
  const normalDrops = dropsAgainst(stories, report([attempt("chromium", { trigger: fewer }, { motion: "normal" }), cut("reduced")]));
  assert.ok(normalDrops.length > 0 && normalDrops.every((drop) => drop.motion === "normal"), JSON.stringify(normalDrops));
  // And the other way round.
  const reducedDrops = dropsAgainst(stories, report([cut("normal"), attempt("chromium", { trigger: fewer }, { motion: "reduced" })]));
  assert.ok(reducedDrops.length > 0 && reducedDrops.every((drop) => drop.motion === "reduced"), JSON.stringify(reducedDrops));
  // A story never measured, one error for the whole story as a single worker records it, excuses every pass.
  assert.deepEqual(dropsAgainst(stories, report([attempt("chromium", {}, { error: "story timed out after 90 seconds; all its measures are unmeasured" })])), []);
});

test("a sweep that makes fewer hovers, presses, reversals or keys on a gated control fails, unless an entry names the control or the attempt errored", () => {
  const stories = baselineFrom([report([attempt("chromium", { trigger: counts({ hover: 2, click: 3, reversal: 1, Enter: 1 }), item: counts({ hover: 2, click: 1 }) })])], ["menu"]);
  // Clean: the same work, or more.
  assert.deepEqual(dropsAgainst(stories, report([attempt("chromium", { trigger: counts({ hover: 2, click: 3, reversal: 1, Enter: 2 }), item: counts({ hover: 2, click: 1 }) })])), []);
  // Failing: a reversal and an item's visit dropped silently.
  const drops = dropsAgainst(stories, report([attempt("chromium", { trigger: counts({ hover: 2, click: 1, Enter: 1 }) })]));
  assert.deepEqual(drops.map(({ control, action, was, now }) => [control, action, was, now]),
    [[controlKey("item"), "hover", 2, 0], [controlKey("item"), "click", 1, 0], ["trigger", "click", 3, 1], ["trigger", "reversal", 1, 0]]);
  assert.match(describeDrops(drops)[2], /^- chromium menu\/Items normal exercise: `trigger` had 3 click, now 1, with no skipped or incomplete entry naming it$/);
  // Clean: a toast that came a moment later took the other's name, and the story made the same work in all.
  assert.deepEqual(dropsAgainst(stories, report([attempt("chromium", { trigger: counts({ hover: 2, click: 3, reversal: 1, Enter: 1 }), "item~2": counts({ hover: 2, click: 1 }) })])), []);
  // Failing: the same, with one press fewer in all.
  assert.deepEqual(dropsAgainst(stories, report([attempt("chromium", { trigger: counts({ hover: 2, click: 3, reversal: 1, Enter: 1 }), "item~2": counts({ hover: 2 }) })])).map(({ control, action }) => [control, action]),
    [[controlKey("item"), "click"]]);
  // Excused: an entry names the control and another attempt of the run counted it fully, or the story's attempt errored.
  const named = attempt("chromium", { trigger: counts({ hover: 2, click: 1, Enter: 1 }) }, {
    skipped: ["trigger: gone after its first press, so it was not pressed again"], incomplete: ["item: not reachable by pointer: absent from the page"],
  });
  const full = attempt("chromium", { trigger: counts({ hover: 2, click: 3, reversal: 1, Enter: 1 }), item: counts({ hover: 2, click: 1 }) }, { motion: "reduced" });
  assert.deepEqual(dropsAgainst(stories, report([named, full])), []);
  assert.deepEqual(dropsAgainst(stories, report([attempt("chromium", {}, { error: "story timed out after 120 seconds" })])), []);
  // A control merely named in another control's entry does not excuse it.
  const elsewhere = attempt("chromium", { trigger: counts({ hover: 2, click: 3, reversal: 1, Enter: 1 }) }, { skipped: ["menu>item: one of a catalogue"] });
  assert.equal(dropsAgainst(stories, report([elsewhere])).length, 2);
  // An item that never showed, because its trigger's press went elsewhere, still fails, and its line says what the attempt
  // left incomplete.
  const unopened = attempt("chromium", { trigger: counts({ hover: 2, Enter: 1 }) }, { incomplete: ["trigger: its press went elsewhere and took it away, so the popup it opens was not visited"] });
  assert.match(describeDrops(dropsAgainst(stories, report([unopened])))[0], /^- chromium menu\/Items normal exercise: `item#\w+` had 2 hover, now 0, with no skipped or incomplete entry naming it; the attempt left incomplete: trigger: its press went elsewhere and took it away, so the popup it opens was not visited$/);
});

test("a sweep that ran only some motion preferences owes nothing in the others, and an update from it keeps their counts", () => {
  const both = report([attempt("chromium", { bar: counts({ hover: 2, click: 1 }) }), attempt("chromium", { bar: counts({ hover: 2, click: 1 }) }, { motion: "reduced" })]);
  const stories = baselineFrom([both], ["menu"]);
  assert.deepEqual(Object.keys(stories).sort(), ["menu/Items normal exercise", "menu/Items reduced exercise"]);
  const normalOnly = { ...report([attempt("chromium", { bar: counts({ hover: 2, click: 1 }) })]), modes: ["normal"] };
  assert.deepEqual(dropsAgainst(stories, normalOnly), []);
  // A report that says nothing of its preferences swept both, so a missing reduced attempt is a drop, as before.
  assert.deepEqual(dropsAgainst(stories, { ...normalOnly, modes: undefined }).map(({ motion, action }) => [motion, action]), [["reduced", "hover"], ["reduced", "click"]]);
  // A normal attempt that fell short still fails under the narrower sweep.
  const short = { ...report([attempt("chromium", { bar: counts({ hover: 2 }) })]), modes: ["normal"] };
  assert.deepEqual(dropsAgainst(stories, short).map(({ motion, action }) => [motion, action]), [["normal", "click"]]);
  // An update from the narrower sweep keeps the reduced counts it never measured.
  const { stories: next } = baselineAndEngines([normalOnly], ["menu"], { stories });
  assert.deepEqual(next["menu/Items reduced exercise"], stories["menu/Items reduced exercise"]);
});

test("a skipped or incomplete entry excuses a control's drop only when another attempt of the run counted it fully; one incomplete or gone in every attempt, or gone from the run, fails", () => {
  const bar = counts({ hover: 2, click: 3, Tab: 1, Enter: 1 });
  const stories = baselineFrom([report([attempt("chromium", { bar }), attempt("chromium", { bar }, { motion: "reduced" })])], ["menu"]);
  const short = counts({ hover: 2, click: 3 });
  const gone = ["bar: gone before Tab", "bar: gone before Enter"];
  const dropped = (attempts) => dropsAgainst(stories, report(attempts)).map(({ motion, action }) => `${motion} ${action}`);
  // (a) Every attempt marks it incomplete: a control that stops taking keys every time fails.
  assert.deepEqual(dropped([attempt("chromium", { bar: short }, { incomplete: gone }), attempt("chromium", { bar: short }, { motion: "reduced", incomplete: gone })]),
    ["normal Tab", "normal Enter", "reduced Tab", "reduced Enter"]);
  // A skipped entry in every attempt (a control that stopped taking focus) fails the same way.
  const noFocus = ["bar: takes no focus, so no key reaches it"];
  assert.deepEqual(dropped([attempt("chromium", { bar: short }, { skipped: noFocus }), attempt("chromium", { bar: short }, { motion: "reduced", skipped: noFocus })]),
    ["normal Tab", "normal Enter", "reduced Tab", "reduced Enter"]);
  assert.match(describeDrops(dropsAgainst(stories, report([attempt("chromium", { bar: short }, { skipped: noFocus })])))[0], /no other attempt of the story in this run counted it fully/);
  // (b) One attempt marks it, and the other counted it fully: forgiven.
  assert.deepEqual(dropped([attempt("chromium", { bar: short }, { incomplete: gone }), attempt("chromium", { bar }, { motion: "reduced" })]), []);
  // An attempt that counted it short with no entry is no full count, so it forgives nothing, and its own drop fails.
  assert.deepEqual(dropped([attempt("chromium", { bar: short }, { incomplete: gone }), attempt("chromium", { bar: short }, { motion: "reduced" })]),
    ["normal Tab", "normal Enter", "reduced Tab", "reduced Enter"]);
  // (c) Gone from the run altogether, marked or not: fails.
  assert.deepEqual(dropped([attempt("chromium", {}), attempt("chromium", {}, { motion: "reduced" })]).length, 8);
  assert.deepEqual(dropped([attempt("chromium", {}, { incomplete: ["bar: gone before Tab"] }), attempt("chromium", {}, { motion: "reduced", incomplete: ["bar: gone before Tab"] })]).length, 8);
});

test("lowering the motion actions baseline needs a reason, which its log keeps", () => {
  const before = updated(undefined, { "menu/Items normal exercise": { trigger: "2.3" } }, undefined, "2026-12-08");
  assert.deepEqual(before.lowered, []);
  // Raising or keeping counts needs no reason.
  assert.deepEqual(updated(before, { "menu/Items normal exercise": { trigger: "2.3.1" } }, undefined, "2026-12-09").lowered, []);
  assert.throws(() => updated(before, { "menu/Items normal exercise": { trigger: "2.1" } }, undefined, "2026-12-09"), /lowers 1 counts:\nmenu\/Items normal exercise: trigger goes from 2\.3 to 2\.1\nSay why with --reason/);
  assert.throws(() => updated(before, {}, "short", "2026-12-09"), /trigger is no longer counted/);
  const after = updated(before, {}, "#5712 presses a removed control once; run 48179105221", "2026-12-09");
  assert.deepEqual(after.lowered, [{ date: "2026-12-09", reason: "#5712 presses a removed control once; run 48179105221", changes: 1 }]);
  assert.deepEqual(JSON.parse(format(after)), after);
});

test("the committed motion actions baseline counts only gated components, in its own format", () => {
  const text = readFileSync(baselinePath, "utf8");
  const baseline = JSON.parse(text);
  assert.equal(format(baseline), text);
  assert.deepEqual(baseline.actions, actions);
  const components = new Set(Object.keys(baseline.stories).map((key) => key.split("/")[0]));
  assert.ok(components.size > 0);
  assert.deepEqual([...components].filter((component) => !gatedMotion.motionSettleJumps.includes(component)), []);
  // It says what it was measured on, for every component it counts.
  const folders = foldersOf();
  assert.deepEqual([...components].filter((component) => !baseline.sources?.[folders[component]]), []);
  for (const entry of baseline.lowered) assert.ok(entry.reason.length >= 10 && /^\d{4}-\d{2}-\d{2}$/.test(entry.date), JSON.stringify(entry));
});

test("a story whose component, or anything it imports, changed since the baseline was measured is still compared, and named as measured on other sources", () => {
  const root = scratchDir("motion-actions-sources-");
  const write = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  write("package.json", JSON.stringify({ dependencies: { "@base-ui/react": "1.0.0" } }));
  write("registry/ouro/lib/ouro/cn.ts", "export const cn = 1;");
  write("registry/ouro/components/ouro/menu/menu.tsx", 'import { Menu } from "@base-ui/react/menu";\nimport { cn } from "@/registry/ouro/lib/ouro/cn";');
  write("registry/ouro/components/ouro/menu/menu.stories.tsx", 'import "./menu";');
  write("registry/ouro/components/ouro/menu/menu.test.tsx", "test");
  write("registry/ouro/components/ouro/button/button.tsx", "export const Button = 1;");
  write("registry/ouro/components/ouro/button/button.stories.tsx", 'import "./button";');
  const baseline = { sources: sources(root), stories: { "menu/Items normal exercise": { trigger: "2" }, "button/Tones normal exercise": { root: "2" } } };
  const changed = () => stale(baseline, sources(root), foldersOf(root));
  // Clean: nothing changed, or only a test.
  write("registry/ouro/components/ouro/menu/menu.test.tsx", "test again");
  assert.deepEqual(changed(), []);
  // Named: a helper the menu imports changed, then the version of a package it imports.
  write("registry/ouro/lib/ouro/cn.ts", "export const cn = 2;");
  assert.deepEqual(changed(), ["menu"]);
  // Still compared: the changed menu's sweep that made fewer hovers fails, and one that made as many passes.
  const sweep = (hovers) => report([attempt("chromium", { trigger: counts({ hover: hovers }) })]);
  assert.deepEqual(guard(baseline, [sweep(0)], sources(root), foldersOf(root)).drops.map(({ story, control, action, was, now }) => [story, control, action, was, now]),
    [["menu/Items", "trigger", "hover", 2, 0]]);
  assert.deepEqual(guard(baseline, [sweep(2)], sources(root), foldersOf(root)), { drops: [], stale: ["menu"] });
  write("registry/ouro/lib/ouro/cn.ts", "export const cn = 1;");
  write("package.json", JSON.stringify({ dependencies: { "@base-ui/react": "1.1.0" } }));
  assert.deepEqual(changed(), ["menu"]);
  // A baseline measured on no recorded sources names every component it counts, and still compares them.
  assert.deepEqual(stale({ stories: baseline.stories }, sources(root), foldersOf(root)), ["button", "menu"]);
  assert.equal(guard({ stories: baseline.stories }, [sweep(0)], sources(root), foldersOf(root)).drops.length, 1);
});

test("the baseline times each gated component's motion sweep in its slower engine, averaged over the runs", () => {
  const timed = (engine, story, ms) => ({ ...attempt(engine, {}), story, ms });
  const run = (chromium, webkit) => [{ attempts: [timed("chromium", "menu/Items", chromium), timed("chromium", "menu/Sub", 1000)] }, { attempts: [timed("webkit", "menu/Items", webkit), timed("webkit", "button/Tones", 9000)] }];
  // Two runs, each a Chromium and a WebKit report: WebKit is the slower engine for the menu, at 4 s and 6 s.
  assert.deepEqual(secondsFrom([...run(2000, 4000), ...run(3000, 6000)], ["menu"], 2), { menu: 5 });
  const withSeconds = updated(undefined, {}, undefined, "2026-12-09", undefined, { menu: 5 });
  assert.deepEqual(JSON.parse(format(withSeconds)).seconds, { menu: 5 });
});

test("a branch that adds a component merges cleanly with one that times every other component again", () => {
  const baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
  const sorted = (values) => Object.fromEntries(Object.entries(values).sort(([a], [b]) => (a < b ? -1 : 1)));
  const adds = (name) => ({ seconds, sources: measuredOn, ...rest }) => ({ ...rest, seconds: sorted({ ...seconds, [name]: 11 }), sources: sorted({ ...measuredOn, [name]: "0123456789abcdef" }) });
  const sweepsAgain = ({ seconds, sources: measuredOn, ...rest }) => ({
    ...rest,
    seconds: Object.fromEntries(Object.entries(seconds).map(([name, value]) => [name, value + 1])),
    sources: Object.fromEntries(Object.entries(measuredOn).map(([name, value]) => [name, [...value].reverse().join("")])),
  });
  const dir = scratchDir("ouro-motion-merge-");
  const file = (name, value) => {
    writeFileSync(join(dir, name), format(value));
    return join(dir, name);
  };
  for (const name of ["a-new-part", "menu-new-part", "zz-new-part"]) {
    const merged = spawnSync("git", ["merge-file", "-p", file("ours", adds(name)(baseline)), file("base", baseline), file("theirs", sweepsAgain(baseline))], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    assert.equal(merged.status, 0, `adding ${name} conflicts`);
    assert.equal(merged.stdout, format(adds(name)(sweepsAgain(baseline))));
  }
});

test("comparing two baselines sums each action over a story attempt's controls, so a rename is equal, new reach rises and lost work falls", () => {
  const before = { "menu/Items normal exercise": { "item#a": "2.3.1", "item#b": "2.1" }, "time-grid/Locales normal exercise": { "event#a": "2.3" }, "tabs/Basic normal exercise": { "tab#a": "2" } };
  const after = { "menu/Items normal exercise": { "item#c": "2.3.1", "item#d": "2.1", "item#e": "0.1" }, "time-grid/Locales normal exercise": { "event#a": "2.1" }, "tabs/Basic normal exercise": { "tab#a": "1" } };
  assert.deepEqual(totalsChanged(before, after), [
    { key: "menu/Items normal exercise", action: "click", before: 4, after: 5 },
    { key: "tabs/Basic normal exercise", action: "hover", before: 2, after: 1 },
    { key: "time-grid/Locales normal exercise", action: "click", before: 3, after: 1 },
  ]);
  const { falls, text } = describeTotals(before, after, ["time-grid/Locales"]);
  assert.deepEqual(falls.map(({ key }) => key), ["tabs/Basic normal exercise"]);
  assert.match(text, /\| menu\/Items normal exercise \| click \| 4 \| 5 \|/);
  assert.match(text, /All other 0 story attempts have the same total of every action\./);
  assert.deepEqual(describeTotals(before, before).text, "All other 3 story attempts have the same total of every action.");
});

test("each engine keeps its own counts where they exceed the shared baseline, so one engine's gap does not set the other's bar", () => {
  const swept = [report([
    attempt("chromium", { trigger: counts({ click: 3 }) }),
    attempt("webkit", { trigger: counts({ click: 1 }) }),
  ])];
  const stories = baselineFrom(swept, ["menu"]);
  const engines = overridesFrom(stories, swept, ["menu"]);
  const key = "menu/Items normal exercise";
  assert.deepEqual(Object.keys(engines), ["chromium"]);
  assert.equal(unpacked(engines.chromium[key][controlKey("trigger")])[at("click")], 3);
  assert.equal(unpacked(stories[key][controlKey("trigger")])[at("click")], 1);
  const baseline = { stories, engines };
  const drops = (engine, click) => guard(baseline, [report([attempt(engine, { trigger: counts({ click }) })])], {}, []).drops;
  assert.equal(drops("webkit", 1).length, 0);
  assert.equal(drops("chromium", 1).length, 1);
  assert.equal(drops("chromium", 3).length, 0);
  // One engine's reports cannot tell the engines apart: the committed overrides stay.
  assert.deepEqual(overridesFrom(stories, [report([attempt("webkit", { trigger: counts({ click: 1 }) })])], ["menu"], engines), engines);
  // Lowering an engine's own count needs a reason.
  const lower = { ...engines, chromium: { [key]: { [controlKey("trigger")]: "0.1" } } };
  assert.throws(() => updated({ stories, engines }, stories, undefined, "2026-01-01", undefined, undefined, lower), /lowers 1 counts/);
  assert.match(format(updated({ stories }, stories, undefined, "2026-01-01", undefined, undefined, engines)), /"engines": \{\n {4}"chromium": \{\n {6}"menu\/Items normal exercise"/);
});

test("an engine's own counts never fall below the shared ones, on any action or control, so the shared count stays the floor of every engine's bar", () => {
  const key = "menu/Items normal exercise";
  const trigger = controlKey("trigger");
  // WebKit's press goes elsewhere in every run, so its own count of clicks keeps its committed 3, while both engines pressed
  // at least 5 times and the shared count rises to 5.
  const pressed = [report([
    attempt("chromium", { trigger: counts({ click: 5 }) }),
    attempt("webkit", { trigger: counts({ click: 6 }) }, { incomplete: ["trigger: its press 2 went elsewhere"] }),
  ])];
  const stories = baselineFrom(pressed, ["menu"], { [key]: { [trigger]: "0.2" } });
  assert.equal(stories[key][trigger], "0.5");
  assert.deepEqual(overridesFrom(stories, pressed, ["menu"], { webkit: { [key]: { [trigger]: "0.3" } } }), {});
  // WebKit timed out, so the story keeps its committed shared counts; Chromium never reached the item this time, and keeps
  // it at the shared count, not dropping it from its own bar.
  const item = controlKey("item");
  const timedOut = [{ selected: [{ engine: "chromium", story: "menu/Items" }, { engine: "webkit", story: "menu/Items" }], attempts: [attempt("chromium", { trigger: counts({ click: 4 }) })] }];
  const kept = baselineFrom(timedOut, ["menu"], { [key]: { [item]: "1", [trigger]: "0.2" } });
  assert.deepEqual(kept[key], { [item]: "1", [trigger]: "0.2" });
  assert.deepEqual(overridesFrom(kept, timedOut, ["menu"]), { chromium: { [key]: { [item]: "1", [trigger]: "0.4" } } });
  // Both engines made the same counts: no engine has counts of its own, whatever order its controls' keys sort in.
  const same = [report([attempt("chromium", { "x>b": counts({ click: 1 }), "y>a": counts({ click: 1 }) }), attempt("webkit", { "x>b": counts({ click: 1 }), "y>a": counts({ click: 1 }) })])];
  assert.deepEqual(overridesFrom(baselineFrom(same, ["menu"]), same, ["menu"]), {});
});

test("a new baseline passes the check of every sweep it was built from, so a control one engine reaches in only some runs keeps the lower count", () => {
  const absent = { incomplete: ["item: not reachable by pointer: absent from the page"] };
  const both = (webkit) => report([attempt("chromium", { trigger: counts({ click: 1 }) }), webkit]);
  // WebKit reaches the item in one run of two; Chromium never shows it.
  const flaps = [both(attempt("webkit", { trigger: counts({ click: 1 }), item: counts({ click: 1 }) })), both(attempt("webkit", { trigger: counts({ click: 1 }) }, absent))];
  const flapping = baselineAndEngines(flaps, ["menu"]);
  assert.deepEqual(flapping.engines, {});
  assert.deepEqual(flaps.flatMap((swept) => dropsAgainst(flapping.stories, swept, flapping.engines)), []);
  // Both engines reach it in one run of two: the shared count is the lower one too.
  const shared = [report([attempt("chromium", { item: counts({ click: 1 }) }), attempt("webkit", { item: counts({ click: 1 }) })]),
    report([attempt("chromium", { item: counts({}) }, absent), attempt("webkit", { item: counts({}) }, absent)])];
  const both2 = baselineAndEngines(shared, ["menu"]);
  assert.deepEqual(both2, { stories: {}, engines: {} });
  // Where the other attempt of the run counted it fully, the incomplete run is excused, and the higher count stays.
  const excused = [report([attempt("webkit", { item: counts({ click: 1 }) }), attempt("webkit", { item: counts({ click: 1 }) }, { motion: "reduced" })]),
    report([attempt("webkit", { item: counts({}) }, absent), attempt("webkit", { item: counts({ click: 1 }) }, { motion: "reduced" })])];
  assert.equal(baselineAndEngines(excused, ["menu"]).stories["menu/Items normal exercise"][controlKey("item")], "0.1");
});

test("a skipped or incomplete entry is excused only by another attempt of its own engine that met that engine's own count", () => {
  const key = "menu/Items normal exercise";
  const bar = controlKey("bar");
  const stories = { [key]: { [bar]: "0.0.0.1" }, "menu/Items reduced exercise": { [bar]: "0.0.0.1" } };
  const gone = { incomplete: ["bar: gone before Tab"] };
  // WebKit's full count in the same report excuses nothing of Chromium's.
  const mixed = { selected: [{ engine: "chromium", story: "menu/Items" }, { engine: "webkit", story: "menu/Items" }], attempts: [attempt("chromium", { bar: counts({}) }, gone), attempt("webkit", { bar: counts({ Tab: 1 }) })] };
  assert.deepEqual(dropsAgainst({ [key]: stories[key] }, mixed).map(({ engine, motion, action }) => `${engine} ${motion} ${action}`), ["chromium normal Tab"]);
  // Chromium's other attempt met the shared count but not Chromium's own.
  const own = { chromium: { "menu/Items reduced exercise": { [bar]: "0.0.0.3" } } };
  const short = report([attempt("chromium", { bar: counts({}) }, gone), attempt("chromium", { bar: counts({ Tab: 1 }), other: counts({ Tab: 2 }) }, { motion: "reduced" })]);
  assert.deepEqual(dropsAgainst(stories, short, own).map(({ motion, action }) => `${motion} ${action}`), ["normal Tab"]);
  assert.deepEqual(dropsAgainst(stories, short).map(({ motion, action }) => `${motion} ${action}`), []);
});

test("comparing two baselines compares the shared counts and each engine's own, so an engine's own count that falls fails", () => {
  const key = "menu/Items normal exercise";
  const previous = { stories: { [key]: { "trigger#a": "0.2" } }, engines: { chromium: { [key]: { "trigger#a": "0.4" } } } };
  // The shared count rose and Chromium's own fell back to it: Chromium's total fell.
  const next = { stories: { [key]: { "trigger#a": "0.3" } } };
  const { falls, text } = compareBaselines(previous, next);
  assert.deepEqual(falls.map(({ engine, key: at, action, before, after }) => [engine, at, action, before, after]), [["chromium", key, "click", 4, 3]]);
  assert.match(text, /^#### Shared\n\n\| Story attempt \| Action \| Before \| After \|\n[^]*\| menu\/Items normal exercise \| click \| 2 \| 3 \|/);
  assert.match(text, /#### chromium\n\n\| Story attempt \| Action \| Before \| After \|\n[^]*\| menu\/Items normal exercise \| click \| 4 \| 3 \|/);
  assert.deepEqual(compareBaselines(previous, next, ["menu/Items"]).falls, []);
  // Chromium keeps its own 4 and WebKit gains its own 5: nothing falls.
  assert.deepEqual(compareBaselines(previous, { ...next, engines: { chromium: { [key]: { "trigger#a": "0.4" } }, webkit: { [key]: { "trigger#a": "0.5" } } } }).falls, []);
  assert.equal(compareBaselines(previous, previous).text, "#### Shared\n\nAll other 1 story attempts have the same total of every action.\n\n#### chromium\n\nAll other 1 story attempts have the same total of every action.");
});

test("an incomplete entry protects only the actions it covers in baselineFrom and updated, while one naming no action protects them all", () => {
  const key = "menu/Items normal exercise";
  const id = controlKey("tip");
  // Acceptance case (#5986): every run marks the control "gone before Tab" and counts 0 hovers against a committed 2 hovers, 1 click, 1 Tab.
  const committed = { [key]: { [id]: "2.1.0.1" } };
  const runs = [
    report([
      attempt("chromium", { tip: counts({ click: 1 }) }, { incomplete: ["tip: gone before Tab"] }),
      attempt("webkit", { tip: counts({ click: 1 }) }, { incomplete: ["tip: gone before Tab"] }),
    ]),
  ];
  const next = baselineFrom(runs, ["menu"], committed);
  assert.equal(next[key][id], "0.1.0.1");
  assert.equal(unpacked(next[key][id])[at("hover")], 0);
  assert.equal(unpacked(next[key][id])[at("Tab")], 1);
  // Updating the committed baseline with a reason records 0 hovers and keeps Tab.
  const written = updated({ stories: committed }, next, "#5986 tooltip hovers now dropped cleanly", "2026-12-12");
  assert.equal(written.stories[key][id], "0.1.0.1");
  // Even when a control made 0 actions in every run (omitted from counts), "gone before Tab" keeps Tab and lets hover fall to 0.
  const zeroRuns = [
    report([
      attempt("chromium", {}, { incomplete: ["tip: gone before Tab"] }),
      attempt("webkit", {}, { incomplete: ["tip: gone before Tab"] }),
    ]),
  ];
  assert.equal(baselineFrom(zeroRuns, ["menu"], { [key]: { [id]: "2.0.0.1" } })[key][id], "0.0.0.1");
  // "not reachable for repeated hover" protects hover only, so a drop in click falls while hover stays at its committed 2.
  const hoverOnly = [
    report([
      attempt("chromium", { tip: counts({ Tab: 1 }) }, { incomplete: ["tip: not reachable for repeated hover: absent"] }),
      attempt("webkit", { tip: counts({ Tab: 1 }) }, { incomplete: ["tip: not reachable for repeated hover: absent"] }),
    ]),
  ];
  assert.equal(baselineFrom(hoverOnly, ["menu"], committed)[key][id], "2.0.0.1");
  // An entry naming no specific action still protects every action of the control.
  const generic = [
    report([
      attempt("chromium", { tip: counts({}) }, { incomplete: ["tip: unexpected failure"] }),
      attempt("webkit", { tip: counts({}) }, { incomplete: ["tip: unexpected failure"] }),
    ]),
  ];
  assert.equal(baselineFrom(generic, ["menu"], committed)[key][id], "2.1.0.1");
});

test("a control the sweep never visited because it appeared after its last step excuses its drop only when another attempt counted it fully", () => {
  const stories = baselineFrom([report([attempt("chromium", { row: counts({ click: 1 }) }), attempt("chromium", { row: counts({ click: 1 }) }, { motion: "reduced" })])], ["menu"]);
  const late = { incomplete: ["row: appeared after the sweep's last step and was never visited"] };
  assert.deepEqual(dropsAgainst(stories, report([attempt("chromium", {}, late), attempt("chromium", {}, { ...late, motion: "reduced" })])).map(({ motion, action }) => `${motion} ${action}`), ["normal click", "reduced click"]);
  assert.deepEqual(dropsAgainst(stories, report([attempt("chromium", {}, late), attempt("chromium", { row: counts({ click: 1 }) }, { motion: "reduced" })])), []);
});

test("a skipped or incomplete entry in dropsAgainst excuses only the actions it covers, while one naming no action excuses them all", () => {
  const full = counts({ hover: 2, click: 3, reversal: 1, Tab: 1, Enter: 1, Space: 1 });
  const stories = baselineFrom([report([attempt("chromium", { bar: full }), attempt("chromium", { bar: full }, { motion: "reduced" })])], ["menu"]);
  const otherFull = attempt("chromium", { bar: full }, { motion: "reduced" });
  const dropped = (normalAttempt) => dropsAgainst(stories, report([normalAttempt, otherFull])).map(({ action, named }) => [action, !!named]);
  // A Tab focus miss in one motion mode excuses Tab there, while Enter and Space, counted fully in the other mode, stay
  // drops of their own: one mode's success never hides keys the other did not press.
  assert.deepEqual(dropped(attempt("chromium", { bar: counts({ hover: 2, click: 3, reversal: 1 }) }, { incomplete: ["bar: takes focus but did not for Tab"] })).map(([action]) => action),
    ["Enter", "Space"]);
  // "gone before Tab" excuses Tab (counted fully in reduced), but does NOT excuse a silent hover drop.
  assert.deepEqual(dropped(attempt("chromium", { bar: counts({ click: 3, reversal: 1, Enter: 1, Space: 1 }) }, { incomplete: ["bar: gone before Tab"] })),
    [["hover", false]]);
  // "its hover 1 went to ..." excuses hover, but does NOT excuse a click drop.
  assert.deepEqual(dropped(attempt("chromium", { bar: counts({ click: 1, reversal: 1, Tab: 1, Enter: 1, Space: 1 }) }, { skipped: ["bar: its hover 1 went to div, not to it, so it is not counted"] })),
    [["click", false]]);
  // "gone after its first press, so it was not pressed again" excuses click and reversal, but does NOT excuse Tab.
  assert.deepEqual(dropped(attempt("chromium", { bar: counts({ hover: 2, click: 1, Enter: 1, Space: 1 }) }, { skipped: ["bar: gone after its first press, so it was not pressed again"] })),
    [["Tab", false]]);
  // "unjudged for Enter" breaks out of the key loop, excusing Enter and Space, but does NOT excuse Tab or hover.
  assert.deepEqual(dropped(attempt("chromium", { bar: counts({ click: 3, reversal: 1 }) }, { incomplete: ["bar: unjudged for Enter, still hidden by a modal"] })),
    [["hover", false], ["Tab", false]]);
  // An entry naming no specific action still excuses all actions when another attempt counted the control fully.
  assert.deepEqual(dropped(attempt("chromium", { bar: counts({}) }, { incomplete: ["bar: unexpected failure"] })), []);
  // Action mapping covers typing, no-focus keys, menu triggers, visually hidden pointer-only skips, and generic entries.
  assert.deepEqual(actionsFor("takes focus but did not for typing"), ["typing"]);
  // A key the sweep could not focus the control for excuses that key alone, never the keys after it, which it still tries.
  assert.deepEqual(actionsFor("takes focus but did not for Tab"), ["Tab"]);
  assert.deepEqual(actionsFor("gone before Enter"), ["Enter"]);
  assert.deepEqual(actionsFor("what held its name before Tab said something else, so the sweep started over on that, and the first one's keys are not all tried"), []);
  assert.deepEqual(actionsFor("what a fresh page shows under its name says something other than what it said when it was found, so what was tried may be another control"), []);
  assert.deepEqual(actionsFor("took focus when it was found, and what holds its name before Space takes none, so Space and the keys after it were not tried"), []);
  assert.deepEqual(actionsFor("takes focus but did not for Tab, so no later key was pressed"), ["Tab"]);
  assert.deepEqual(actionsFor("takes no focus, so no key reaches it"), ["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Space"]);
  assert.deepEqual(actionsFor("takes no key: a tooltip's content, which no key reaches"), ["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Space"]);
  assert.deepEqual(actionsFor("menu trigger not reachable for repeated open and close: absent"), ["menu"]);
  assert.deepEqual(actionsFor("its menu press 2 went to div, not to it, so it is not counted"), ["menu"]);
  assert.deepEqual(actionsFor("visually hidden, so only the keyboard reaches it"), ["hover", "click", "reversal"]);
  assert.deepEqual(actionsFor("not reachable by pointer: absent from the page"), actions);
});
