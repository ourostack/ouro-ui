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

/** `git fetch`, with whatever options come between, and the word before `git`. */
const gitFetch = /(?:(\S+)\s+)?\bgit(?:\s+-[cC]\s+(?:"[^"]*"|'[^']*'|\S+)|\s+--?[\w-]+(?:=(?:"[^"]*"|\S+))?)*\s+fetch\b/g;

/** Each git fetch in a shell script's text that does not go through scripts/retry.sh. */
const bareFetches = (text) =>
  text
    .replace(/\\\n/g, " ")
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .flatMap((line) => [...line.matchAll(gitFetch)].filter((match) => !/retry\.sh"?$/.test(match[1] ?? "")).map(() => line.trim()));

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
  ])
    assert.equal(bareFetches(line).length, 1, line);
  for (const line of ['"$root/scripts/retry.sh" git -C "$root" fetch origin', "bash scripts/retry.sh git fetch origin", "scripts/retry.sh \\\n  git fetch origin", "# git fetch origin", "git log --grep fetch"]) assert.deepEqual(bareFetches(line), [], line);
});
