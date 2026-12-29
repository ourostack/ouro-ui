import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { scratchDir } from "./scratch.mjs";
import { scriptTestFiles } from "./script-tests.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");

/** Runs the note where `sysctl` answers with the shell command `answer`. */
function noteWhen(answer) {
  const bin = scratchDir("ouro-memory-note-");
  writeFileSync(join(bin, "sysctl"), `#!/bin/sh\n${answer}\n`, { mode: 0o755 });
  return spawnSync(process.execPath, [join(root, "scripts/memory-note.mjs"), "the type check", "2"], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` },
  });
}

test("the note prints at memory pressure 2 and 4, and not at 1 or where macOS does not answer", () => {
  const said = /^This Mac is short of memory, and the type check takes about 2 GB\. .*checks job.*a draft's too.*contributing\/testing\.md/;
  for (const level of [2, 4]) assert.match(noteWhen(`echo ${level}`).stderr, said, `at ${level}`);
  for (const answer of ["echo 1", "echo unknown oid >&2; exit 1", "echo nonsense"]) assert.equal(noteWhen(answer).stderr, "", answer);
});

test("the note never fails the command it comes before", () => {
  for (const answer of ["echo 1", "echo 4", "exit 1"]) {
    const run = noteWhen(answer);
    assert.equal(run.status, 0, answer);
    assert.equal(run.stdout, "", answer);
  }
});

test("the type check gives the note, and so does the docs command when it only checks", () => {
  assert.match(JSON.parse(read("package.json")).scripts.typecheck, /^node scripts\/memory-note\.mjs "the type check" 2 && /);
  assert.match(read("scripts/gen-docs.mts"), /^if \(check\) process\.stderr\.write\(memoryNote\("the docs check", 1\)\);$/m);
});

test("ci.yml runs the type check, the docs check and the source rules for a pull request, a draft included, and for a dispatch", () => {
  const { on, jobs } = parse(read(".github/workflows/ci.yml"), { maxAliasCount: -1 });
  // No `types` list and no branches, so a draft starts it as any pull request does.
  assert.equal(on.pull_request, null);
  assert.ok("workflow_dispatch" in on);
  // Neither job asks anything about the event or the draft: only that this tree was not tested already.
  for (const job of ["checks", "scripts"]) assert.equal(jobs[job].if, "${{ !cancelled() && needs.plan.outputs.tested != 'true' }}", job);
  assert.equal(jobs.plan.if, undefined);
  const step = (job, found) => jobs[job].steps.filter(found);
  for (const command of ["pnpm run docs --check", "pnpm typecheck"]) {
    const found = step("checks", ({ run }) => run === command);
    assert.equal(found.length, 1, command);
    assert.equal(found[0].if, undefined, command);
  }
  const shards = step("scripts", ({ run }) => run?.includes('$(node scripts/shard.mjs scripts "$SHARD")'));
  assert.equal(shards.length, 1);
  assert.equal(shards[0].if, undefined);
  // The shards share these files out among them (scripts/shard.test.mjs).
  assert.ok(scriptTestFiles().includes("scripts/source-rules.test.mjs"));
});
