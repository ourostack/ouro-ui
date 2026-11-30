import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { scratchDir } from "./scratch.mjs";

const lane = join(import.meta.dirname, "lane.sh");

function browser(lanes) {
  return spawnSync("bash", [lane, "browser", "echo", "ran"], {
    env: { ...process.env, OURO_LANES: lanes },
    encoding: "utf8",
    timeout: 20_000,
  });
}

test("lane.sh browser makes the lanes folder when it is missing and runs the command", () => {
  const lanes = join(scratchDir("ouro-lane-"), "missing", "_lane");
  const result = browser(lanes);
  assert.equal(result.error, undefined, "the lock wait never ended");
  assert.equal(result.status, 0);
  assert.match(result.stdout, /ran/);
});

test("lane.sh browser stops with the folder it could not make, instead of waiting for a holder that does not exist", () => {
  const dir = scratchDir("ouro-lane-");
  writeFileSync(join(dir, "blocked"), "a file, so no folder can be made under it");
  const result = browser(join(dir, "blocked", "_lane"));
  assert.equal(result.error, undefined, "the lock wait never ended");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /cannot make the lanes folder .*blocked/);
  assert.doesNotMatch(result.stderr, /waiting for pid/);
});

test("lane.sh identity gives one worktree the maintainer's noreply identity and leaves the main checkout's alone", () => {
  const repo = scratchDir("lane-identity");
  const git = (...args) => spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("-c", "user.name=x", "-c", "user.email=x@x", "commit", "-q", "--allow-empty", "-m", "a");
  const wt = join(repo, "..", `${repo.split("/").pop()}-wt`);
  git("worktree", "add", "-q", "--detach", wt);
  const run = spawnSync("bash", [lane, "identity", wt], { cwd: repo, encoding: "utf8", timeout: 20_000 });
  assert.equal(run.status, 0, run.stderr);
  const read = (dir, key) => spawnSync("git", ["-C", dir, "config", key], { encoding: "utf8" }).stdout.trim();
  assert.equal(read(wt, "user.name"), "Ari Mendelow");
  assert.equal(read(wt, "user.email"), "16390116+arimendelow@users.noreply.github.com");
  assert.notEqual(read(repo, "user.email"), "16390116+arimendelow@users.noreply.github.com");
});
