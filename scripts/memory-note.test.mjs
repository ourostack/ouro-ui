import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { memoryNote } from "./memory-note.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");

test("memoryNote names the size and where GitHub runs the command, and says nothing on a machine with room", () => {
  assert.equal(memoryNote("the type check", 2, false), "");
  const note = memoryNote("the type check", 2, true);
  assert.match(note, /the type check takes about 2 GB/);
  assert.match(note, /checks job on your pull request, a draft included/);
  assert.match(note, /gh workflow run ci\.yml --ref <branch>/);
});

test("the note never fails the command it comes before", () => {
  const run = spawnSync(process.execPath, [join(root, "scripts/memory-note.mjs"), "the type check", "2"], { encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "");
});

test("the type check and the docs command give the note, and ci.yml's checks job runs both for a draft and for a dispatch", () => {
  assert.match(JSON.parse(read("package.json")).scripts.typecheck, /^node scripts\/memory-note\.mjs "the type check" 2 && /);
  assert.match(read("scripts/gen-docs.mts"), /memoryNote\("the docs command", 1\)/);
  const ci = parse(read(".github/workflows/ci.yml"), { maxAliasCount: -1 });
  // No `types` list: GitHub starts it for a draft as for any pull request.
  assert.equal(ci.on.pull_request, null);
  assert.ok("workflow_dispatch" in ci.on);
  assert.doesNotMatch(JSON.stringify([ci.jobs.checks.if ?? "", ci.jobs.plan.if ?? "", ci.jobs.scripts.if ?? ""]), /draft/);
  const commands = ci.jobs.checks.steps.map((step) => step.run);
  assert.ok(commands.includes("pnpm typecheck"));
  assert.ok(commands.includes("pnpm run docs --check"));
});
