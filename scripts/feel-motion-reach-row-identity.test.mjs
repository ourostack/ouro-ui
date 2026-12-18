import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { test } from "node:test";
// The sweep starts Playwright in a child process; route this test to scripts-browser.
import {} from "playwright";
import { scratchDir } from "./scratch.mjs";

/** Sweeps reach fixtures in Chromium, in normal motion, and returns each story's exercise attempt with the sweep's output. */
async function swept(stories) {
  const out = scratchDir("feel-motion-row-identity-");
  const work = scratchDir("feel-motion-row-identity-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", ...stories.flatMap((story) => ["--story", `feel-reach-fixture/${story}`]), "--modes", "normal", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    return { output: run.output, attempt: (story) => report.attempts.find((a) => a.story === `feel-reach-fixture/${story}` && a.interaction === "exercise" && a.motion === "normal") };
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
}

test("the motion sweep brings a row back into view when its list takes back the scroll that showed it, and presses it there", { timeout: 300_000 }, async () => {
  const { output, attempt } = await swept(["HoldsItsPlace"]);
  // The scroll that brings each row into view is taken back while the sweep waits for the row to rest, which leaves the row
  // clipped below the scroller: the sweep brings it into view again and presses it there, so every row gets its hovers and
  // three presses with no fresh render, and no press goes to the padding the scroller clips the row over.
  const exercise = attempt("HoldsItsPlace");
  const rows = Object.entries(exercise?.controls ?? {}).filter(([name]) => name.includes("[fixture:item]"));
  const found = {
    rows: rows.length,
    pressedThrice: rows.filter(([, counts]) => counts.click === 3 && counts.hover === 2).length,
    resets: exercise?.actions.reset ?? 0,
    missed: (exercise?.skipped ?? []).filter((entry) => / went to /.test(entry)).length,
  };
  assert.deepEqual(found, { rows: 10, pressedThrice: 10, resets: 0, missed: 0 }, `${JSON.stringify(exercise?.skipped)}\n${JSON.stringify(exercise?.incomplete)}\n${output}`);
});

test("the motion sweep names a long list's rows by which row each is, so a row a jump draws in another's place is a control of its own", { timeout: 300_000 }, async () => {
  const out = scratchDir("feel-motion-row-identity-");
  const work = scratchDir("feel-motion-row-identity-work-");
  try {
    const stories = ["SlotsTakenOver", "ChatRowsTakenOver"];
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", ...stories.flatMap((story) => ["--story", `feel-reach-fixture/${story}`]), "--modes", "normal", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    // Jump draws rows 21 to 30 where rows 1 to 10 were: the sweep visits them as what Jump revealed, and reaches rows 1 to
    // 10 again on a fresh render, so it presses all 20, not rows 21 to 30 under the names rows 1 to 10 had.
    const found = Object.fromEntries(stories.map((story) => {
      const attempt = report.attempts.find((a) => a.story === `feel-reach-fixture/${story}` && a.interaction === "exercise" && a.motion === "normal");
      const pressed = Object.entries(attempt?.controls ?? {}).filter(([name, counts]) => name.includes("[fixture:item]") && counts.click >= 1).length;
      return [story, { pressed, absent: (attempt?.incomplete ?? []).filter((entry) => entry.includes("absent from the page")).length }];
    }));
    assert.deepEqual(found, { SlotsTakenOver: { pressed: 20, absent: 0 }, ChatRowsTakenOver: { pressed: 20, absent: 0 } }, run.output);
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});
