import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { test } from "node:test";
// The sweep starts Playwright in a child process; route this test to scripts-browser.
import {} from "playwright";
import { scratchDir } from "./scratch.mjs";

/** Sweeps one reach fixture in Chromium, in normal and reduced motion, and returns its exercise attempts with the sweep's output. */
async function swept(story) {
  const out = scratchDir("feel-motion-focus-rests-");
  const work = scratchDir("feel-motion-focus-rests-work-");
  try {
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--story", `feel-reach-fixture/${story}`, "--modes", "normal,reduced", "--out", out], { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    return { output: run.output, attempt: (motion) => report.attempts.find((a) => a.story === `feel-reach-fixture/${story}` && a.interaction === "exercise" && a.motion === motion) };
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
}

test("the motion sweep focuses a control in a menu it opened again only once the menu has placed its own focus, so a list that hands focus to its search takes no key (#6616)", { timeout: 300_000 }, async () => {
  const { output, attempt } = await swept("SearchFocusesLate");
  for (const motion of ["normal", "reduced"]) {
    // The list's press closes its menu, so each of its keys opens the menu again first. Focused before the menu puts focus
    // in its search, the list would keep it and take the key; once the search holds focus, the list hands it back, so the
    // list takes no focus, and no key, however quickly the menu opens.
    const exercise = attempt(motion);
    const list = Object.entries(exercise?.controls ?? {}).find(([name]) => name.includes("[fixture:list]"));
    const found = {
      keys: list ? ["Tab", "Enter", "Space"].map((key) => list[1][key] ?? 0) : null,
      noFocus: !!list && (exercise.skipped ?? []).includes(`${list[0]}: takes no focus, so no key reaches it`),
      incomplete: exercise?.incomplete ?? null,
    };
    assert.deepEqual(found, { keys: [0, 0, 0], noFocus: true, incomplete: [] }, `${motion}: ${JSON.stringify(exercise?.controls)}\n${JSON.stringify(exercise?.skipped)}\n${output}`);
  }
});

test("the motion sweep focuses a control only once a popup its last key closed has ended its exit and given focus back, so the control keeps focus for its keys (#6642)", { timeout: 300_000 }, async () => {
  const { output, attempt } = await swept("ViewerReturnsFocus");
  for (const motion of ["normal", "reduced"]) {
    // The list's press opens the viewer, whose Close the sweep exercises before the list's keys; Close's last key starts the
    // viewer's exit, which gives focus to the thumbnail as it ends. Focused once that has happened, the list keeps focus
    // and takes each of its keys.
    const exercise = attempt(motion);
    const list = Object.entries(exercise?.controls ?? {}).find(([name]) => name.includes("[fixture:list]"));
    const found = {
      keys: list ? ["Tab", "Enter", "Space"].map((key) => list[1][key] ?? 0) : null,
      noFocus: !!list && (exercise.skipped ?? []).includes(`${list[0]}: takes no focus, so no key reaches it`),
      closeKeys: Object.entries(exercise?.controls ?? {}).find(([name]) => name.includes("[fixture:close]"))?.[1].Space ?? 0,
    };
    assert.deepEqual(found, { keys: [1, 1, 1], noFocus: false, closeKeys: 1 }, `${motion}: ${JSON.stringify(exercise?.controls)}\n${JSON.stringify(exercise?.skipped)}\n${JSON.stringify(exercise?.incomplete)}\n${output}`);
  }
});
