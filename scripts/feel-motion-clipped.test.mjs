import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { test } from "node:test";
// The sweep starts Playwright in a child process; route this test to scripts-browser.
import {} from "playwright";
import { scratchDir } from "./scratch.mjs";

async function sweep(stories) {
  const out = scratchDir("feel-motion-clipped-");
  const work = scratchDir("feel-motion-clipped-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const args = ["feel/motion.mts", "--engine", "chromium", "--fixtures", ...stories.flatMap((story) => ["--story", `feel-reach-fixture/${story}`]), "--out", out];
      const child = spawn(process.execPath, args, { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    assert.equal(report.selected.length, stories.length, run.output);
    return {
      run,
      attempt: (story, interaction, motion) => report.attempts.find((a) => a.story === `feel-reach-fixture/${story}` && a.interaction === interaction && a.motion === motion),
    };
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
}

test("the motion sweep scrolls a clipped row back into its scroll box instead of aiming at the wrapper behind the clip (#6276)", { timeout: 300_000 }, async () => {
  const { run, attempt } = await sweep(["ScrolledOutWhileSettling", "YankedClippedRow", "ClippedOnHover", "PointerlessClose"]);
  for (const motion of ["normal", "reduced"]) {
    // A smooth scroll started by the previous row's Space key carries Row 2 above the scroller while locate waits for it
    // to rest: the sweep must not aim at the padded wrapper behind the clip, and must scroll Row 2 back into view once at rest.
    const scrolled = attempt("ScrolledOutWhileSettling", "exercise", motion);
    assert.deepEqual(scrolled.incomplete, [], run.output);
    const row2 = scrolled.controls["div:0>div:0>div:0>button:1"];
    assert.equal(row2?.hover, 2, JSON.stringify(scrolled.controls));
    assert.equal(row2?.click, 3, JSON.stringify(scrolled.controls));
    assert.equal(row2?.reversal, 1, JSON.stringify(scrolled.controls));
    assert.equal((scrolled.skipped ?? []).filter((entry) => entry.includes("clips it there")).length, 0, JSON.stringify(scrolled.skipped));

    // A scroll box that yanks back the first scrollIntoView leaves Item 1 clipped over the wrapper: reachablePoint must
    // reject that clipped point so locate retries bringIntoView instead of hovering and pressing the wrapper.
    const yanked = attempt("YankedClippedRow", "exercise", motion);
    assert.deepEqual(yanked.incomplete, [], run.output);
    const item1 = yanked.controls["div:0>div:0>div:0>button:0"];
    assert.equal(item1?.hover, 2, JSON.stringify(yanked.controls));
    assert.equal(item1?.click, 3, JSON.stringify(yanked.controls));
    assert.equal(item1?.reversal, 1, JSON.stringify(yanked.controls));
    assert.equal((yanked.skipped ?? []).filter((entry) => entry.includes("clips it there")).length, 0, JSON.stringify(yanked.skipped));

    // Existing clip and pointer-events-none behaviours stay intact.
    const clipped = attempt("ClippedOnHover", "exercise", motion);
    assert.deepEqual(clipped.incomplete, [], run.output);
    assert.equal(Object.entries(clipped.controls).find(([name]) => name.endsWith(">div:0>button:0"))?.[1].hover, 1, JSON.stringify(clipped.controls));
    assert.equal((clipped.skipped ?? []).filter((entry) => /: its (hover|press) \d went to .* \(div around the control clips it there\), not to it, so it is not counted$/.test(entry)).length, 4, JSON.stringify(clipped.skipped));

    const pointerless = attempt("PointerlessClose", "exercise", motion);
    assert.deepEqual(pointerless.incomplete, [], run.output);
    assert.equal((pointerless.skipped ?? []).filter((entry) => />div:0>button:1: its hover \d went to .* \(the control takes no pointer events\), not to it, so it is not counted$/.test(entry)).length, 2, JSON.stringify(pointerless.skipped));
  }
});
