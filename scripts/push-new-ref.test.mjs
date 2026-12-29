import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sandboxEnv } from "./sandbox.mjs";
import { scratchDir } from "./scratch.mjs";

// scripts/push-new-ref.sh, against a local bare repository as origin: a ref is this run's only when git reports it created.

const script = join(dirname(fileURLToPath(import.meta.url)), "push-new-ref.sh");
const identity = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
const git = (cwd, ...args) => execFileSync("git", ["-c", "safe.bareRepository=all", ...args], { cwd, encoding: "utf8", env: sandboxEnv(identity) }).trim();

function repos() {
  const dir = scratchDir("ouro-push-new-ref-");
  const origin = join(dir, "origin.git");
  const work = join(dir, "work");
  git(dir, "init", "-q", "--bare", "-b", "main", origin);
  git(dir, "init", "-q", "-b", "main", work);
  git(work, "remote", "add", "origin", pathToFileURL(origin).href);
  git(work, "commit", "-q", "--allow-empty", "-m", "one");
  const one = git(work, "rev-parse", "HEAD");
  git(work, "commit", "-q", "--allow-empty", "-m", "two");
  return { origin, work, one, two: git(work, "rev-parse", "HEAD") };
}
const push = (f, commit, ref) => spawnSync("bash", [script, commit, ref], { cwd: f.work, encoding: "utf8", env: sandboxEnv({ ...identity, PUSH_NEW_REF_PAUSE: "0" }) });
const named = (f, ref) => spawnSync("git", ["-c", "safe.bareRepository=all", "-C", f.origin, "rev-parse", "--verify", "-q", ref], { encoding: "utf8" }).stdout.trim();

test("push-new-ref creates a branch or tag that origin lacks, at the commit given, and says nothing", () => {
  const f = repos();
  for (const ref of ["refs/heads/release/v9.9.9", "refs/tags/v9.9.9"]) {
    const made = push(f, "HEAD", ref);
    assert.equal(made.status, 0, made.stdout + made.stderr);
    assert.equal(made.stdout, "");
    assert.equal(named(f, ref), f.two);
  }
});

test("push-new-ref fails, leaving the ref, when origin already has it: on another commit, or on this very one, which git calls up to date", () => {
  const f = repos();
  git(f.work, "push", "-q", "origin", `${f.two}:refs/tags/v9.9.9`, `${f.one}:refs/heads/release/v9.9.9`);
  const same = push(f, f.two, "refs/tags/v9.9.9");
  assert.equal(same.status, 1);
  assert.match(same.stdout, /^=\t\w{40}:refs\/tags\/v9\.9\.9\t\[up to date\]$/m, "git reports the same commit as up to date, and exits 0");
  assert.match(same.stdout, /refs\/tags\/v9\.9\.9 already names \w{40} on origin, so this run did not create it/);
  const other = push(f, f.two, "refs/heads/release/v9.9.9");
  assert.equal(other.status, 1);
  assert.match(other.stdout, /refs\/heads\/release\/v9\.9\.9 was not created at \w{40}: origin already has it/);
  assert.equal(named(f, "refs/heads/release/v9.9.9"), f.one);
  assert.equal(named(f, "refs/tags/v9.9.9"), f.two);
});

test("push-new-ref refuses a ref that is no branch or tag, and a commit it cannot read, pushing nothing", () => {
  const f = repos();
  for (const [commit, ref, problem] of [
    ["HEAD", "refs/notes/x", /'refs\/notes\/x' is no branch or tag ref/],
    ["HEAD", "", /'' is no branch or tag ref/],
    ["f".repeat(40), "refs/heads/x", /'f{40}' is no commit/],
  ]) {
    const refused = push(f, commit, ref);
    assert.equal(refused.status, 1, ref);
    assert.match(refused.stdout, problem);
  }
  assert.equal(named(f, "refs/heads/x"), "");
});

/** Origin refuses its first `times` pushes, saying `words`, and counts every push it gets. */
function refusing(f, times, words) {
  const log = join(f.origin, "pushes");
  writeFileSync(join(f.origin, "hooks/pre-receive"), `#!/bin/sh\necho push >> "${log}"\n[ "$(wc -l < "${log}")" -gt ${times} ] || { echo "${words}" >&2; exit 1; }\n`, { mode: 0o755 });
  return () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").length : 0);
}

test("push-new-ref tries again when GitHub fails while checking its rules, and then creates the ref", () => {
  const f = repos();
  const pushes = refusing(f, 2, "fatal error in commit_refs_rules");
  const made = push(f, "HEAD", "refs/tags/v9.9.9");
  assert.equal(made.status, 0, made.stdout + made.stderr);
  assert.equal(pushes(), 3);
  assert.equal(named(f, "refs/tags/v9.9.9"), f.two);
});

test("push-new-ref gives up after three tries at GitHub's rules, and tries any other refusal only once", () => {
  for (const [words, tries] of [["fatal error in commit_refs_rules", 3], ["repository rule violations found", 1]]) {
    const f = repos();
    const pushes = refusing(f, 9, words);
    const refused = push(f, "HEAD", "refs/tags/v9.9.9");
    assert.equal(refused.status, 1, words);
    assert.match(refused.stdout, /refs\/tags\/v9\.9\.9 was not created/);
    assert.equal(pushes(), tries, words);
    assert.equal(named(f, "refs/tags/v9.9.9"), "");
  }
});
