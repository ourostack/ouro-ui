// A failed browser test leaves its screenshot, its trace and its performance timeline, where CI's
// failure upload reads them.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
// The empty import binds nothing: it spawns Vitest's own Chromium, but it routes the file to CI's
// scripts-browser job (scripts/shard.mjs's drivesBrowser), where that browser is installed.
import {} from "playwright";
import { treeFiles } from "./tree.mjs";

const root = join(import.meta.dirname, "..");
const slug = "fails-on-purpose-to-leave-its-evidence";
const outputs = [".vitest/timelines", ".vitest/attachments", ".vitest/traces"].map((dir) => join(root, dir));

const names = (dir) => (existsSync(dir) ? treeFiles(dir) : []);

test("a failing browser test keeps its screenshot, trace and performance timeline", () => {
  const before = outputs.map(names);
  try {
    const run = spawnSync("pnpm", ["exec", "vitest", "run", "--project", "ouro-chromium", "test/failure-evidence.test.ts"], {
      cwd: root,
      env: { ...process.env, VITE_FAIL_ON_PURPOSE: "1" },
      encoding: "utf8",
    });
    assert.notEqual(run.status, 0, "the test fails on purpose");
    const [timelines, attachments, traces] = outputs.map(names);
    assert.ok(timelines.some((file) => file.includes(slug)), `no timeline in ${timelines}`);
    const timeline = JSON.parse(readFileSync(join(outputs[0], timelines.find((file) => file.includes(slug))), "utf8"));
    assert.ok(Array.isArray(timeline.entries) && typeof timeline.testStartedAt === "number", "the timeline has its entries");
    const sidecars = traces.filter((file) => file.endsWith(".json")).map((file) => ({ file, title: JSON.parse(readFileSync(join(outputs[2], file), "utf8")).title }));
    for (const part of ["fails on purpose to leave", "very long title"]) {
      const found = sidecars.find((sidecar) => sidecar.title.includes(part));
      assert.ok(found && traces.includes(found.file.replace(/\.json$/, ".zip")), `no trace for "${part}" in ${traces}`);
      assert.ok(found.file.length < 60, "the trace is named by a short id");
    }
    assert.ok(attachments.some((file) => file.includes(slug) && file.endsWith(".png")), `no screenshot in ${attachments}`);
  } finally {
    outputs.forEach((dir, index) => {
      for (const file of names(dir)) if (!before[index].includes(file) && (file.includes(slug) || index === 2)) rmSync(join(dir, file), { force: true });
    });
  }
});
