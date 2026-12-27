import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { coreNote } from "./core-note.mjs";
import { scratchDir } from "./scratch.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// Titles core has used, the kinds the claims lint refuses when nothing sources them, and one of each release commit.
const titles = [
  "A2UI counts a tree's depth as it resolves, and core's validators refuse a value nested past 256 levels (#211)",
  "Accessible names are well formed, and core refuses a control without one (#201)",
  "A consequential App Intent asks with requestConfirmation(dialog:) from iOS 18 and macOS 15 (#215)",
  "Actions: one declared confirm question, the same words on every surface (#116)",
  "Fix [brackets] with no pull request",
  "Release v1.15.2: Fluid's runs pass only on their own keys, and no list reads a state (#220)",
  "Prepare core v1.14.6 release (#189)",
  "1.4.1: check names where a projection really drifted (#124)",
];
const commit = (message, i) => ({ sha: `sha${i}`, commit: { message: `${message}\n\nMore.`, committer: { date: `2026-12-${20 - i}` } } });
const github = { get: async (address) => (address.includes("sha=v2.0.0") ? [...titles.map(commit), commit("Older (#1)", 9)] : [commit("Older (#1)", 9)]) };
const note = await coreNote({ github, name: "`a2ui-core`", path: "registry/ouro/lib/ouro/a2ui-core.ts", test: "scripts/core-note.test.mjs::a note from core's titles passes the claims lint", sources: ["src/a2ui.mts", "src/fluid.mts"], before: "v1.0.0", after: "v2.0.0" });

test("a core release note names each change once, newest first, and leaves out older ones and core's release commits", () => {
  assert.deepEqual([...note.matchAll(/github\.com\/ourostack\/ouro-ui-core\/(\S+)/g)].map((match) => match[1]), ["pull/211", "pull/201", "pull/215", "pull/116", "commit/sha4"]);
  assert.match(note, /Fix \\\[brackets\\\] with no pull request/);
  assert.equal(note.trimEnd().split("\n").length, 1, "one line, or it would not reach the release notes");
});

test("a note from core's titles passes the claims lint", () => {
  const lint = (text) => {
    const file = join(scratchDir("ouro-core-note-"), "note.md");
    writeFileSync(file, text);
    return spawnSync(process.execPath, ["scripts/claims.mjs", "lint", "--pr", "--title", "Take a core release", "--body-file", file], { cwd: root, encoding: "utf8" });
  };
  const passed = lint(note);
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  assert.notEqual(lint(`- Changed: ${titles[0]}\n`).status, 0, "and the lint does refuse a bare title");
});
