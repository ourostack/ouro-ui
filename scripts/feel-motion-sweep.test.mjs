import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { after, test } from "node:test";
// The sweep starts Playwright in a child process; route this test to scripts-browser.
import {} from "playwright";
import { scratchDir } from "./scratch.mjs";

let sharedWork;
const workDir = () => (sharedWork ??= scratchDir("feel-motion-sweep-work-"));
after(() => {
  if (sharedWork) rmSync(sharedWork, { recursive: true, force: true });
});

function runMotion(args, out) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--reuse-build", "--workers", "2", ...args, "--out", out], { env: { ...process.env, OURO_FEEL_WORK: workDir() } });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, output }));
  });
}

test("motion sweep accounts for each story and never treats unobserved measures as a pass", async () => {
  const out = scratchDir("feel-motion-test-");
  try {
    writeFileSync(`${out}/keep.txt`, "keep");
    const run = await runMotion([], out);
    assert.equal(run.status, 1, run.output);
    assert.equal(readFileSync(`${out}/keep.txt`, "utf8"), "keep");
    assert.ok(existsSync(`${out}/motion-report.json`), `The sweep did not write its report:\n${run.output}`);
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    assert.equal(report.pass, false);
    assert.equal(report.selected.length, 10);
    assert.equal(report.attempts.filter((a) => a.interaction === "exercise").length, 20);
    assert.ok(report.attempts.every((a) => !a.error), run.output);
    assert.ok(report.attempts.filter((a) => a.story === "feel-fixture/Static").every((a) => a.result && a.actions.click === undefined));
    assert.ok(report.attempts.some((a) => a.story === "feel-fixture/Width" && a.result?.measures.motionProperties > 0), run.output);
    const properties = report.components.chromium["feel-fixture"].motionProperties;
    assert.ok(properties.findings > 0);
    assert.ok(properties.example.story.startsWith("feel-fixture/"));
    assert.ok(properties.example.element);
    for (const [measure, total] of Object.entries(report.totals)) {
      assert.equal(report.components.chromium["feel-fixture"][measure].findings, total.findings);
      assert.equal(report.components.chromium["feel-fixture"][measure].unmeasuredStories, report.unmeasuredStories[measure]);
    }
    assert.match(readFileSync(`${out}/motion-report.md`, "utf8"), /Stories not proven/);
    const drag = report.attempts.find((a) => a.story === "feel-fixture/Drag" && a.interaction === "gesture" && a.motion === "normal");
    assert.equal(drag.result.unmeasured?.motionGesture, undefined, run.output);
    assert.equal(drag.result.unmeasured?.motionInterruption, undefined, run.output);
    assert.equal(drag.actions.drag, 2, run.output);
    assert.equal(drag.result.measures.motionSettleJumps, 0, run.output);
    // A drag let go that springs back is clean; one that jumps back is a finding, and with reduced motion neither is judged.
    const settle = (story, motion) => report.attempts.find((a) => a.story === story && a.interaction === "gesture" && a.motion === motion);
    const sprung = settle("feel-fixture/SettleSpring", "normal");
    assert.equal(sprung.result.measures.motionSettleJumps, 0, run.output);
    assert.equal(sprung.result.unmeasured?.motionSettleJumps, undefined, run.output);
    assert.ok(settle("feel-fixture/SettleJump", "normal").result.measures.motionSettleJumps > 0, run.output);
    for (const story of ["feel-fixture/SettleSpring", "feel-fixture/SettleJump"]) {
      assert.equal(settle(story, "reduced").result.measures.motionSettleJumps, undefined, run.output);
      assert.equal(settle(story, "reduced").result.unmeasured?.motionSettleJumps, undefined, run.output);
    }
    assert.ok(report.components.chromium["feel-fixture"].motionSettleJumps.findings > 0, run.output);
    assert.ok(report.totals.motionSettleJumps.notApplicable > 0, run.output);
    for (const motion of ["normal", "reduced"]) {
      const menu = report.attempts.find((a) => a.story === "feel-fixture/Menu" && a.interaction === "exercise" && a.motion === motion);
      assert.ok(menu.actions.hover >= 4, run.output);
      assert.ok(menu.actions.click >= 6, run.output);
      assert.ok(menu.actions.reversal >= 2, run.output);
      assert.ok(menu.actions.Tab && menu.actions.Enter && menu.actions.Space, run.output);
      assert.ok(menu.actions.ArrowDown && menu.actions.typing, run.output);
      assert.equal(menu.result.unmeasured?.motionKeyboard, undefined, run.output);
      assert.ok(!report.attempts.some((a) => a.story === "feel-fixture/Menu" && a.interaction === "gesture" && a.motion === motion), run.output);
      assert.equal(menu.result.measures.motionGesture, 0, run.output);
      assert.equal(menu.result.measures.motionInterruption, 0, run.output);
      const frequent = report.attempts.find((a) => a.story === "feel-fixture/Menu" && a.interaction === "frequent" && a.motion === motion);
      assert.ok(frequent.actions.hover >= 2 && frequent.actions.menu >= 2, run.output);
    }
    assert.ok(report.attempts.some((a) => a.story === "feel-fixture/ReducedTransform" && a.motion === "reduced" && a.result?.measures.motionReduced > 0), run.output);
    assert.ok(report.incomplete > 0);
    assert.ok(report.totals.motionKeyboard.notApplicable > 0);
    assert.ok(report.totals.motionReduced.notApplicable > 0);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("--gate fails the motion sweep only on findings for the measures it names, or on one it left unmeasured: a settle that jumps fails it, other findings do not", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-gate-");
  const sweep = (args) => runMotion(args, out);
  const read = () => JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
  try {
    // Width animates a property a motion must not, which an ungated sweep fails on; the gate leaves it alone.
    const clean = await sweep(["--story", "feel-fixture/SettleSpring", "--story", "feel-fixture/Width", "--gate", "motionSettleJumps"]);
    assert.equal(clean.status, 0, clean.output);
    const passed = read();
    assert.equal(passed.pass, true);
    assert.equal(passed.gated, 0);
    assert.ok(passed.totals.motionProperties.findings > 0, "a finding the gate leaves alone");
    assert.match(clean.output, /Ouro Feel motion gate \(motionSettleJumps\): pass/);
    assert.match(clean.output, /\| motionSettleJumps \| [1-9]\d* \| 0 \| \d+ \| 0 \| 0 \|/, "observed, unmeasured, not applicable, findings and stories not proven, each counted");
    const failing = await sweep(["--story", "feel-fixture/SettleJump", "--gate", "motionSettleJumps"]);
    assert.equal(failing.status, 1, failing.output);
    assert.equal(read().pass, false);
    assert.ok(read().gated > 0);
    assert.match(failing.output, /Ouro Feel motion gate \(motionSettleJumps\): fail/);
    assert.match(failing.output, /feel-fixture\/SettleJump normal gesture.*motionSettleJumps = [1-9]/);
    // A gated measure the probe could not see fails the gate, though it found nothing: unmeasured is never a pass.
    const blind = await sweep(["--story", "feel-fixture/CustomProperty", "--gate", "motionProperties", "--gate", "motionKeyboard"]);
    assert.equal(blind.status, 1, blind.output);
    assert.equal(read().pass, false);
    assert.equal(read().totals.motionProperties.findings, 0, blind.output);
    assert.match(blind.output, /Ouro Feel motion gate \(motionProperties, motionKeyboard\): fail/);
    assert.match(blind.output, /feel-fixture\/CustomProperty normal exercise.*: motionProperties unmeasured: animated custom properties \(--feel-tint\)/);
    // Unmeasured is its own count, apart from attempts no measure judges: motionKeyboard leaves out the frequent hovers.
    assert.match(blind.output, /\| motionProperties \| \d+ \| [1-9]\d* \| 0 \| 0 \| [1-9]\d* \|/);
    const keyboard = read().totals.motionKeyboard;
    assert.ok(keyboard.notApplicable > 0 && keyboard.unmeasured === 0, JSON.stringify(keyboard));
    assert.match(blind.output, new RegExp(`\\| motionKeyboard \\| ${keyboard.observed} \\| 0 \\| ${keyboard.notApplicable} \\| ${keyboard.findings} \\| \\d+ \\|`));
    // A name that is no motion measure fails the gate: it can never be held to 0.
    const unknown = await sweep(["--story", "feel-fixture/Static", "--gate", "motionSettleJump"]);
    assert.equal(unknown.status, 1, unknown.output);
    assert.match(unknown.output, /- motionSettleJump is not a motion measure\./);
    // A component none of whose stories is proven fails it: here a story that stalls until the sweep abandons it.
    // The healthy story beside it needs up to 6 of these seconds on a busy runner (#7648).
    const stalled = await sweep(["--story", "feel-timeout-fixture/StalledFrame", "--story", "feel-fixture/Static", "--story-timeout", "20", "--gate", "motionSettleJumps"]);
    assert.equal(stalled.status, 1, stalled.output);
    assert.deepEqual(read().unproven.map(({ component, stories, unproven }) => [component, stories, unproven]), [["feel-timeout-fixture", 1, 1]]);
    assert.match(stalled.output, /- chromium feel-timeout-fixture: none of its 1 stories is proven/);
    assert.match(stalled.output, /\| chromium \| feel-timeout-fixture \| 1 \| 1 \|/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the joint gate proves a component only in each motion preference one of its stories measured, and names a story's unmeasured pass", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-proof-");
  try {
    // The deadline includes launching two browsers, and the pass that isn't stalled has to finish inside it (#7306).
    const gate = (stories) => runMotion([...stories.flatMap((story) => ["--story", `feel-timeout-fixture/${story}`]), "--story-timeout", "20", "--gate", "motionSettleJumps", "--gate", "motionReduced"], out);
    const rows = () => JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8")).unproven;
    // Its only story measured normal motion, and its reduced pass timed out: nothing proves the component with reduced motion.
    const sole = await gate(["StalledReduced"]);
    assert.equal(sole.status, 1, sole.output);
    assert.match(sole.output, /- chromium feel-timeout-fixture: none of its 1 stories is proven with reduced motion, so the gate proves nothing for it there\./);
    assert.match(sole.output, /- chromium feel-timeout-fixture\/StalledReduced: not proven with reduced motion, its pass there unmeasured\./);
    assert.deepEqual(rows(), [{ engine: "chromium", component: "feel-timeout-fixture", stories: 1, unproven: 0, partial: [{ story: "feel-timeout-fixture/StalledReduced", missing: ["reduced"] }], missing: ["reduced"] }]);
    // Two stories that each measured the preference the other missed: each preference is measured, and each story is named.
    const opposite = await gate(["StalledReduced", "StalledNormal"]);
    assert.equal(opposite.status, 0, opposite.output);
    assert.match(opposite.output, /- chromium feel-timeout-fixture\/StalledReduced: not proven with reduced motion/);
    assert.match(opposite.output, /- chromium feel-timeout-fixture\/StalledNormal: not proven with normal motion/);
    assert.deepEqual(rows()[0].missing, []);
    // A sibling measured in both preferences proves the component; the partial story is still named.
    const sibling = await gate(["StalledReduced", "Calm"]);
    assert.equal(sibling.status, 0, sibling.output);
    assert.match(sibling.output, /- chromium feel-timeout-fixture\/StalledReduced: not proven with reduced motion/);
    // A story with no measured pass is unproven as before.
    const none = await gate(["StalledFrame"]);
    assert.equal(none.status, 1, none.output);
    assert.match(none.output, /- chromium feel-timeout-fixture: none of its 1 stories is proven, so the gate proves nothing for it\./);
    assert.deepEqual(rows().map(({ stories, unproven, partial }) => [stories, unproven, partial.length]), [[1, 1, 0]]);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the motion sweep reaches what is hidden until focus, moved by an earlier control, shown after a delay or set up by a play function, and still reports what is covered or never rests", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-reach-");
  try {
    const run = await runMotion(["--story", "feel-reach-fixture/HiddenUntilFocus", "--story", "feel-reach-fixture/Covered", "--story", "feel-reach-fixture/Dismissed", "--story", "feel-reach-fixture/Guarded", "--story", "feel-reach-fixture/GuardedCovered", "--story", "feel-reach-fixture/DelayedOpen", "--story", "feel-reach-fixture/Trickle", "--story", "feel-reach-fixture/TrickleHeld", "--story", "feel-reach-fixture/Played", "--story", "feel-reach-fixture/PlayFails"], out);
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    assert.equal(report.selected.length, 10, run.output);
    assert.ok(report.attempts.every((a) => !a.error), run.output);
    const attempt = (story, interaction, motion = "normal") => report.attempts.find((a) => a.story === `feel-reach-fixture/${story}` && a.interaction === interaction && a.motion === motion);
    const clean = (a) => a.incomplete.length === 0 && a.result?.settled === true;
    for (const motion of ["normal", "reduced"]) {
      // A skip link hidden until focus is the keyboard's: skipped by the pointer, pressed from the keyboard, never incomplete.
      const skip = attempt("HiddenUntilFocus", "exercise", motion);
      assert.ok(clean(skip), JSON.stringify(skip));
      assert.ok(skip.skipped.some((reason) => /^a:0: visually hidden, so only the keyboard reaches it$/.test(reason.replace(/^.*>/, ""))), JSON.stringify(skip.skipped));
      assert.ok(skip.actions.Tab >= 2 && skip.actions.Enter >= 2, JSON.stringify(skip.actions));
      assert.ok(clean(attempt("HiddenUntilFocus", "frequent", motion)), JSON.stringify(attempt("HiddenUntilFocus", "frequent", motion)));
      // A control in plain sight under a layer stays incomplete, after the sweep renders the story afresh to look again.
      const covered = attempt("Covered", "exercise", motion);
      assert.ok(covered.incomplete.some((reason) => /button:0: not reachable by pointer: 120x40 at \d+,\d+; its middle hits .*div:1$/.test(reason)), JSON.stringify(covered.incomplete));
      assert.ok(covered.actions.reset >= 1, JSON.stringify(covered.actions));
      assert.ok(attempt("Covered", "frequent", motion).incomplete.some((reason) => /not reachable for repeated hover: 120x40/.test(reason)), run.output);
      // A control an earlier one took away is reached on a fresh render.
      const dismissed = attempt("Dismissed", "exercise", motion);
      assert.ok(clean(dismissed), JSON.stringify(dismissed));
      // Dismiss is pressed once, since the press took it away, and Keep three times.
      assert.ok(dismissed.actions.reset >= 1 && dismissed.actions.click === 4, JSON.stringify(dismissed.actions));
      // A focus guard beside an open menu's trigger does not rename it; a menu that covers its trigger still stops the loop.
      const guarded = attempt("Guarded", "frequent", motion);
      assert.ok(clean(guarded), JSON.stringify(guarded));
      assert.equal(guarded.actions.menu, 4, JSON.stringify(guarded.actions));
      // A menu that covers its own trigger is pressed through, as a person presses its backdrop to close it.
      assert.equal(attempt("GuardedCovered", "frequent", motion).actions.menu, 4, run.output);
      // A label that opens 600ms after the pointer rests comes to rest; a bar that steps forward forever does not, unless the story holds its intervals.
      assert.ok(clean(attempt("DelayedOpen", "exercise", motion)), JSON.stringify(attempt("DelayedOpen", "exercise", motion)));
      assert.ok(clean(attempt("DelayedOpen", "frequent", motion)), JSON.stringify(attempt("DelayedOpen", "frequent", motion)));
      const trickle = attempt("Trickle", "exercise", motion);
      assert.equal(trickle.result.settled, false, JSON.stringify(trickle.result));
      assert.ok(trickle.result.stillMoving.some((item) => /^transition transform on div:0>div:0, running at \d+ms of 300ms$/.test(item.replace(/^(transition \w+ on ).*>(div:0>div:0, )/, "$1$2"))), JSON.stringify(trickle.result.stillMoving));
      assert.equal(attempt("TrickleHeld", "exercise", motion).result.settled, true, JSON.stringify(attempt("TrickleHeld", "exercise", motion).result));
      // A play function runs before the watch, and one that fails is reported.
      const played = attempt("Played", "exercise", motion);
      assert.ok(clean(played), JSON.stringify(played));
      assert.ok(played.actions.click >= 3, JSON.stringify(played.actions));
      assert.ok(attempt("PlayFails", "exercise", motion).incomplete.includes("Storybook play function failed: Error: the story never reached the state it shows"), run.output);
    }
    assert.match(readFileSync(`${out}/motion-report.md`, "utf8"), /feel-reach-fixture\/Trickle normal exercise: still animating at the end of observation: transition transform on /);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
