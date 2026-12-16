import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { availableParallelism } from "node:os";
import { after } from "node:test";
// The sweep starts Playwright in a child process; route tests using this harness to scripts-browser.
import {} from "playwright";
import { scratchDir } from "./scratch.mjs";

/**
 * Shared fixture build and parallel worker runner for the Feel motion reach tests (#6511).
 * Each test file gets one shared build directory (reused via `--reuse-build` and cleaned in `after()`)
 * and can batch its independent stories into one multi-worker `feel/motion.mts` sweep when unfiltered.
 */
export function createMotionHarness(batchedStories = []) {
  let sharedWork;
  const motionWork = () => (sharedWork ??= scratchDir("feel-motion-reach-work-"));
  after(() => {
    if (sharedWork) rmSync(sharedWork, { recursive: true, force: true });
  });

  function spawnMotion(args) {
    const storyCount = args.filter((arg) => arg === "--story").length;
    const workers = Math.min(Math.max(1, storyCount), 4, Math.max(1, availableParallelism()));
    return new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        ["feel/motion.mts", "--engine", "chromium", "--fixtures", "--reuse-build", "--workers", String(workers), ...args],
        { env: { ...process.env, OURO_FEEL_WORK: motionWork() } },
      );
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
  }

  const filtered = process.execArgv.some((arg) => arg.includes("test-name-pattern"));
  let sharedBatch;
  function batchedReport() {
    return (sharedBatch ??= (async () => {
      const out = scratchDir("feel-motion-reach-batch-");
      try {
        const run = await spawnMotion([...batchedStories.flatMap((story) => ["--story", `feel-reach-fixture/${story}`]), "--out", out]);
        return { run, report: JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8")) };
      } finally {
        rmSync(out, { recursive: true, force: true });
      }
    })());
  }

  async function sweepStories(stories) {
    if (!filtered && batchedStories.length > 0 && stories.every((story) => batchedStories.includes(story))) {
      return batchedReport();
    }
    const out = scratchDir("feel-motion-reach-");
    try {
      const run = await spawnMotion([...stories.flatMap((story) => ["--story", `feel-reach-fixture/${story}`]), "--out", out]);
      return { run, report: JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8")) };
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }

  async function sweep(stories) {
    const { run, report } = await sweepStories(stories);
    for (const story of stories) {
      assert.ok(report.selected.some((entry) => entry.story === `feel-reach-fixture/${story}`), run.output);
    }
    return {
      run,
      attempt: (story, interaction, motion) =>
        report.attempts.find((a) => a.story === `feel-reach-fixture/${story}` && a.interaction === interaction && a.motion === motion),
    };
  }

  async function sweptAlone(story, name) {
    const short = story.startsWith("feel-reach-fixture/") ? story.slice("feel-reach-fixture/".length) : null;
    if (short && batchedStories.includes(short)) {
      const { run, report } = await sweepStories([short]);
      return {
        attempt: report.attempts.find((a) => a.story === story && a.interaction === "exercise" && a.motion === "normal"),
        output: run.output,
      };
    }
    const out = scratchDir(`feel-motion-${name}-`);
    try {
      const run = await spawnMotion(["--story", story, "--out", out]);
      const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
      return {
        attempt: report.attempts.find((a) => a.story === story && a.interaction === "exercise" && a.motion === "normal"),
        output: run.output,
      };
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }

  return { spawnMotion, sweepStories, sweep, sweptAlone };
}
