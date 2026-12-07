// A browser test whose page freezes fails by name and lets the run go on, instead of holding the shard until its step limit.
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
const traces = join(root, ".vitest/traces");
const names = () => (existsSync(traces) ? treeFiles(traces) : []);

test("a test whose page freezes fails by name, keeps its trace, and the run goes on to the next file", () => {
  const before = names();
  try {
    // Without the watchdog the frozen page never answers and this run waits out the limit below.
    const run = spawnSync("pnpm", ["exec", "vitest", "run", "--project", "ouro-chromium", "--no-file-parallelism", "test/page-watchdog.test.ts", "test/page-watchdog-after.test.ts"], {
      cwd: root,
      env: { ...process.env, VITE_FREEZE_PAGE: "1", OURO_PAGE_WATCHDOG_MARGIN_MS: "1000" },
      encoding: "utf8",
      timeout: 120_000,
    });
    const output = `${run.stdout}\n${run.stderr}`;
    assert.equal(run.error, undefined, `the run ended by itself: ${run.error}`);
    assert.notEqual(run.status, 0, "the run fails");
    assert.match(output, /runs after the frozen page was closed/, "the next file ran");
    assert.match(output, /page stopped answering during "freezes the page on purpose"/);
    const kept = names().filter((file) => !before.includes(file) && file.endsWith(".json"));
    const sidecar = kept.find((file) => readFileSync(join(traces, file), "utf8").includes("freezes the page on purpose"));
    assert.ok(sidecar, `no trace for the frozen test in ${kept}`);
    assert.ok(names().includes(sidecar.replace(/\.json$/, ".zip")), "the trace zip is kept");
  } finally {
    for (const file of names()) if (!before.includes(file)) rmSync(join(traces, file), { force: true });
  }
});
