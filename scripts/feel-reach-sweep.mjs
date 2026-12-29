// Each test file that imports this helper builds the reach fixtures (feel/fixture/motion-fixtures.tsx)
// once in its own work folder and reuses them for later sweeps.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { after } from "node:test";
// The sweep starts Playwright in a child process; route the tests that import this to scripts-browser.
import {} from "playwright";
import { scratchDir } from "./scratch.mjs";

let sharedWork;
const workDir = () => (sharedWork ??= scratchDir("feel-motion-reach-work-"));
after(() => {
  if (sharedWork) rmSync(sharedWork, { recursive: true, force: true });
});

/**
 * Finds one attempt of a reach fixture. A story whose worker failed has one attempt with no actions and nothing incomplete,
 * its reason in `error` alone, so an attempt that failed, or that a failure of its story left out, throws with that reason.
 */
export const attemptFinder = (attempts) => (story, interaction, motion) => {
  const of = attempts.filter((a) => a.story === `feel-reach-fixture/${story}`);
  const found = of.find((a) => a.interaction === interaction && a.motion === motion);
  const failed = found ? found.error && found : of.find((a) => a.error);
  if (failed) assert.fail(`${story}'s ${motion} ${interaction} was not measured: its ${failed.motion} ${failed.interaction} failed: ${failed.error}`);
  return found;
};

/** Sweeps the reach fixtures `stories` in Chromium, and returns the run, its report and a finder for one attempt. */
export async function sweep(stories, extraArgs = []) {
  const out = scratchDir("feel-motion-alike-");
  const workers = String(Math.min(3, stories.length));
  const run = await new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--reuse-build", "--workers", workers, ...stories.flatMap((story) => ["--story", `feel-reach-fixture/${story}`]), ...extraArgs, "--out", out],
      { env: { ...process.env, OURO_FEEL_WORK: workDir() } },
    );
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, output }));
  });
  try {
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    assert.equal(report.selected.length, stories.length, run.output);
    return { run, report, attempt: attemptFinder(report.attempts) };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

/** Sweeps one reach fixture in Chromium and returns its normal exercise attempt, with the sweep's output for failures. */
export async function sweptAlone(story) {
  const short = story.replace(/^feel-reach-fixture\//, "");
  const { run, attempt } = await sweep([short]);
  return { attempt: attempt(short, "exercise", "normal"), output: run.output };
}
