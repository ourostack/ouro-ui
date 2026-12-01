// A failed browser test leaves its trace, its screenshot and its performance timeline, where CI's
// failure upload reads them. Imports Playwright's runtime so it runs in scripts-browser, in a browser's image.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import "playwright";

const root = join(import.meta.dirname, "..");
const slug = "fails-on-purpose-to-leave-its-evidence";
const outputs = [".vitest/timelines", ".vitest/traces", ".vitest/attachments"].map((dir) => join(root, dir));

const names = (dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String) : []);

test("a failing browser test keeps its trace, screenshot and performance timeline", () => {
  const before = outputs.map(names);
  try {
    const run = spawnSync("pnpm", ["exec", "vitest", "run", "--project", "ouro-chromium", "test/failure-evidence.test.ts"], {
      cwd: root,
      env: { ...process.env, VITE_FAIL_ON_PURPOSE: "1" },
      encoding: "utf8",
    });
    assert.notEqual(run.status, 0, "the test fails on purpose");
    const [timelines, traces, attachments] = outputs.map(names);
    assert.ok(timelines.some((file) => file.includes(slug)), `no timeline in ${timelines}`);
    const timeline = JSON.parse(readFileSync(join(outputs[0], timelines.find((file) => file.includes(slug))), "utf8"));
    assert.ok(Array.isArray(timeline.entries) && typeof timeline.testStartedAt === "number", "the timeline has its entries");
    assert.ok(traces.some((file) => file.includes(slug) && file.endsWith(".zip")), `no trace in ${traces}`);
    assert.ok(attachments.some((file) => file.includes(slug) && file.endsWith(".png")), `no screenshot in ${attachments}`);
  } finally {
    outputs.forEach((dir, index) => {
      for (const file of names(dir)) if (!before[index].includes(file) && file.includes(slug)) rmSync(join(dir, file), { force: true });
    });
  }
});
