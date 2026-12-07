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

/** Runs the test that fails on purpose, as CI's given attempt at its job, and returns what it left. */
function failOnPurpose(attempt, env = {}) {
  const run = spawnSync("pnpm", ["exec", "vitest", "run", "--project", "ouro-chromium", "test/failure-evidence.test.ts"], {
    cwd: root,
    env: { ...process.env, VITE_FAIL_ON_PURPOSE: "1", GITHUB_RUN_ATTEMPT: String(attempt), OURO_TRACE_SNAPSHOTS: "", ...env },
    encoding: "utf8",
  });
  assert.notEqual(run.status, 0, "the test fails on purpose");
  return outputs.map(names);
}

/** Whether a kept trace holds DOM snapshots: Playwright's `frame-snapshot` events in its trace.trace. */
const hasSnapshots = (zip) => spawnSync("unzip", ["-p", zip, "trace.trace"], { encoding: "utf8", maxBuffer: 1 << 28 }).stdout.includes('"type":"frame-snapshot"');

/** Removes what a run left that was not there before it. */
function clean(before) {
  outputs.forEach((dir, index) => {
    for (const file of names(dir)) if (!before[index].includes(file) && (file.includes(slug) || index === 2)) rmSync(join(dir, file), { force: true });
  });
}

test("a failing browser test keeps its screenshot, trace and performance timeline", () => {
  const before = outputs.map(names);
  try {
    const [timelines, attachments, traces] = failOnPurpose(1);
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
    // A first attempt's trace leaves out DOM snapshots, which cost every test a fifth to a quarter of its time.
    assert.ok(traces.filter((file) => file.endsWith(".zip")).every((file) => !hasSnapshots(join(outputs[2], file))), "a first attempt's trace has no DOM snapshots");
  } finally {
    clean(before);
  }
});

/** Runs the failing test as the given attempt, with `env`, and expects its kept traces to hold DOM snapshots. */
function expectSnapshots(attempt, env) {
  const before = outputs.map(names);
  try {
    const traces = failOnPurpose(attempt, env)[2].filter((file) => file.endsWith(".zip") && !before[2].includes(file));
    assert.ok(traces.length > 0, "the failing tests kept their traces");
    assert.ok(traces.every((file) => hasSnapshots(join(outputs[2], file))), "the trace has its DOM snapshots");
  } finally {
    clean(before);
  }
}

test("a failing browser test's trace keeps DOM snapshots when CI runs its job again", () => expectSnapshots(2, {}));

test("a failing browser test's trace keeps DOM snapshots when the run sets OURO_TRACE_SNAPSHOTS=1", () => expectSnapshots(1, { OURO_TRACE_SNAPSHOTS: "1" }));
