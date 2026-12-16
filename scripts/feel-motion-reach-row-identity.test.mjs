import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { test } from "node:test";
// The sweep starts Playwright in a child process; route this test to scripts-browser.
import {} from "playwright";
import { scratchDir } from "./scratch.mjs";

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
