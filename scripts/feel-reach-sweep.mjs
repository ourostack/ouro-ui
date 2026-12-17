// The motion sweep over Feel's reach fixtures (feel/fixture/motion-fixtures.tsx), for the reach tests that share it:
// scripts/feel-motion-reach.test.mjs, scripts/feel-motion-reach-waits.test.mjs and scripts/feel-motion-reach-lists.test.mjs,
// which run as separate files so no one of them sets a browser shard's time. Each file builds the fixtures once, in its
// own work folder, and every sweep after the first in that file reuses the build.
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
    return { run, report, attempt: (story, interaction, motion) => report.attempts.find((a) => a.story === `feel-reach-fixture/${story}` && a.interaction === interaction && a.motion === motion) };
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
