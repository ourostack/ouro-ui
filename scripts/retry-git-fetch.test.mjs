// One dropped connection to GitHub ended an install shard, because its git fetch had no second try (#7533).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
/** Run by a person on their own machine, who sees the failure and runs it again. */
const local = ["scripts/lane.sh"];

/** The end of a stretch whose git scripts/retry.sh runs, with no other command begun since. */
const retried = /retry\.sh"?\s+git\s[^;|&]*$/;

/**
 * Each command line in a shell script's text with a git fetch that does not go through scripts/retry.sh. It reads no
 * option between `git` and `fetch`, however quoted: a line it can't be sure of is reported, never passed. Not seen: a
 * git and its fetch on different lines, a git named by a variable, arguments passed through an array or a function, and
 * what fetches under another name (`git pull`, `git remote update`).
 */
const bareFetches = (text) =>
  text
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .join("\n")
    .replace(/\\\n/g, " ")
    .split("\n")
    .filter((line) => line.split(/(?<=\s)fetch(?![\w-])/).slice(0, -1).some((before) => /\bgit\s/.test(before) && !retried.test(before)))
    .map((line) => line.trim());

/** The shell scripts git tracks, in any folder. A workflow's own `run:` lines are not read here. */
const shellScripts = () => spawnSync("git", ["ls-files", "*.sh"], { cwd: root, encoding: "utf8" }).stdout.split("\n").filter(Boolean);

test("every git fetch in a shell script goes through scripts/retry.sh, so one dropped connection fails no job", () => {
  const scripts = shellScripts();
  for (const file of ["scripts/namespace.sh", "scripts/adoption/publish-file.sh", "site/scripts/theme-install-test.sh"]) assert.ok(scripts.includes(file), `${file} is read`);
  const found = scripts.filter((file) => !local.includes(file)).flatMap((file) => bareFetches(readFileSync(join(root, file), "utf8")).map((line) => `${file}: ${line}`));
  assert.deepEqual(found, [], "put scripts/retry.sh before the git fetch");
});

test("bareFetches finds a git fetch with no retry, whatever options it has, and passes a retried or commented one", () => {
  for (const line of [
    "git fetch origin",
    "git  fetch origin",
    'check || git -C "$root" fetch origin',
    'git -C "my dir" fetch origin',
    "git -c http.version=HTTP/1.1 fetch origin",
    'git -C "$root" -c x=y fetch origin',
    "git --git-dir=x fetch",
    "git \\\n  fetch origin",
    "tag=$(git fetch origin)",
    'git -C "$(dirname "$0")/.." fetch origin',
    'git -C "$(cd "$(dirname "$0")/.." && pwd)" fetch origin',
    'git -c http.extraHeader="A: b" fetch origin',
    'git -C $root/"my dir" fetch',
    "git --git-dir x fetch origin",
    'git --git-dir "$d" --work-tree "$w" fetch origin',
    "git --git-dir='my dir' fetch origin",
    "# note \\\ngit fetch origin",
    "scripts/retry.sh git fetch a; git fetch b",
    "scripts/retry.sh git ls-remote a && git fetch b",
    "git status; git fetch b",
  ])
    assert.equal(bareFetches(line).length, 1, line);
  for (const line of ['"$root/scripts/retry.sh" git -C "$root" fetch origin', "bash scripts/retry.sh git fetch origin", "scripts/retry.sh \\\n  git fetch origin", "# git fetch origin", "git status; scripts/retry.sh git fetch origin", "git fetch-pack origin", "node fetch.mjs"]) assert.deepEqual(bareFetches(line), [], line);
});
