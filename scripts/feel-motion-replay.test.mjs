import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { test } from "node:test";
// The sweep starts Playwright in a child process; route this test to scripts-browser.
import {} from "playwright";
import { scratchDir } from "./scratch.mjs";

test("the motion report distinguishes a covered replay opener from a missing target before a fresh render (#6844)", { timeout: 300_000 }, async (t) => {
  // WebKit is where #6844 was seen.
  for (const engine of ["chromium", "webkit"]) await t.test(engine, () => replays(engine));
});

async function replays(engine) {
  const out = scratchDir("feel-motion-replay-");
  const work = scratchDir("feel-motion-replay-work-");
  try {
    const stories = ["ReplayCoveredOpener", "ReplayMissingTarget"];
    const args = ["feel/motion.mts", "--engine", engine, "--fixtures", "--modes", "normal", ...stories.flatMap((story) => ["--story", `feel-reach-fixture/${story}`]), "--out", out];
    const run = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, args, { env: { ...process.env, OURO_FEEL_WORK: work } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
    const report = JSON.parse(readFileSync(`${out}/motion-report.json`, "utf8"));
    assert.equal(report.selected.length, 2, run.output);
    for (const [story, stage, reason] of [
      ["ReplayCoveredOpener", "opener", /its middle hits .*div/],
      ["ReplayMissingTarget", "target", /absent from the page/],
    ]) {
      const attempt = report.attempts.find((a) => a.story === `feel-reach-fixture/${story}` && a.interaction === "exercise");
      const failure = attempt?.replayFailures?.find((entry) => entry.target.includes("[replay:choice]") && entry.steps.some((step) => step.stage === stage && reason.test(step.reason)));
      assert.ok(failure, `${story}: ${JSON.stringify(attempt)}\n${run.output}`);
      assert.ok(failure.steps.some((step) => step.opener.includes("[replay:trigger]") && step.stage === stage));
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
}
