import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { URL } from "node:url";
import { commentEnv, conflictComment, conflictedPaths, logLine, mergeVerdict, outcome, pickUnmergeable, settledUnmergeable } from "./queue-unmergeable.mjs";
import { scratchDir } from "./scratch.mjs";

test("pickUnmergeable takes the first UNMERGEABLE entry in queue order, and nothing when none is", () => {
  const entries = [{ state: "AWAITING_CHECKS", n: 1 }, { state: "UNMERGEABLE", n: 2 }, { state: "UNMERGEABLE", n: 3 }];
  assert.equal(pickUnmergeable(entries).n, 2);
  assert.equal(pickUnmergeable(entries.slice(0, 1)), undefined);
});

test("mergeVerdict reads git merge-tree's exit code: 0 clean, 1 conflict, else unknown", () => {
  assert.deepEqual([0, 1, 2, 128].map(mergeVerdict), ["clean", "conflict", "unknown", "unknown"]);
});

test("a real conflict is a conflict with its file named, and a disjoint change merges clean", () => {
  const dir = scratchDir("queue-unmergeable");
  const git = (...args) => execFileSync("git", ["-C", dir, "-c", "user.email=a@b.c", "-c", "user.name=t", ...args], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  writeFileSync(join(dir, "a.txt"), "one\n");
  writeFileSync(join(dir, "b.txt"), "one\n");
  git("add", ".");
  git("commit", "-qm", "base");
  git("checkout", "-qb", "pr");
  writeFileSync(join(dir, "a.txt"), "pr\n");
  git("commit", "-qam", "pr");
  git("checkout", "-q", "main");
  writeFileSync(join(dir, "b.txt"), "main\n");
  git("commit", "-qam", "main b");
  assert.doesNotThrow(() => git("merge-tree", "--write-tree", "main", "pr"));
  writeFileSync(join(dir, "a.txt"), "main\n");
  git("commit", "-qam", "main a");
  let out = "";
  let code = 0;
  try {
    git("merge-tree", "--write-tree", "--name-only", "main", "pr");
  } catch (error) {
    code = error.status;
    out = String(error.stdout);
  }
  assert.equal(mergeVerdict(code), "conflict");
  assert.deepEqual(conflictedPaths(out), ["a.txt"]);
  assert.equal(readFileSync(join(dir, "b.txt"), "utf8"), "main\n");
});

test("auto-merge is re-armed only when the branch update succeeded and GitHub reports MERGEABLE", () => {
  assert.equal(outcome({ verdict: "clean", updated: true, mergeable: "MERGEABLE" }), "rearmed");
  assert.equal(outcome({ verdict: "clean", updated: true, mergeable: "CONFLICTING" }), "not-mergeable");
  assert.equal(outcome({ verdict: "clean", updated: true, mergeable: "UNKNOWN" }), "not-mergeable");
  assert.equal(outcome({ verdict: "clean", updated: false }), "update-failed");
  assert.equal(outcome({ verdict: "conflict", updated: false }), "conflict");
  assert.equal(outcome({ verdict: "unknown", updated: false }), "unchecked");
});

test("the log line and the ping say what was done and name the conflicting files", () => {
  assert.match(logLine({ number: 7, position: 2, result: "rearmed" }), /updated from main.*MERGEABLE/);
  const conflict = logLine({ number: 7, position: 2, result: "conflict", paths: ["a.txt"] });
  assert.match(conflict, /left disarmed.*`a\.txt`/);
  assert.match(logLine({ number: 7, position: 2, result: "update-failed" }), /left disarmed/);
  assert.match(conflictComment({ author: "x", paths: ["a.txt"] }), /@x .*`a\.txt`/s);
});

test("the workflow runs every 10 minutes by hand or schedule, one run at a time, through the script", () => {
  const text = readFileSync(new URL("../.github/workflows/queue-unmergeable.yml", import.meta.url), "utf8");
  assert.match(text, /cron: "\*\/10 \* \* \* \*"/);
  assert.match(text, /workflow_dispatch:/);
  assert.match(text, /cancel-in-progress: false/);
  assert.match(text, /node scripts\/queue-unmergeable\.mjs run/);
  assert.doesNotMatch(text, /pull_request(_target)?:/);
  assert.doesNotMatch(text, /github\.token/);
  assert.match(text, /test -n "\$GH_TOKEN"/);
  assert.match(text, /COMMENT_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/);
});

test("comments are posted with COMMENT_TOKEN when it is set, since the pushing app token cannot comment", () => {
  assert.equal(commentEnv({ GH_TOKEN: "app", COMMENT_TOKEN: "actions" }).GH_TOKEN, "actions");
  assert.equal(commentEnv({ GH_TOKEN: "app" }).GH_TOKEN, "app");
});

test("the fix updates the branch before it re-arms, and re-arms only on a MERGEABLE read", () => {
  const source = readFileSync(new URL("./queue-unmergeable.mjs", import.meta.url), "utf8");
  assert.match(source, /update-branch/);
  assert.ok(source.indexOf("update-branch") < source.indexOf("enablePullRequestAutoMerge"));
  assert.match(source, /result === "rearmed"/);
});

test("an entry that reads UNMERGEABLE only for a moment, or changes head, is left in the queue", () => {
  const entry = (state, headRefOid = "a") => ({ state, position: 2, pullRequest: { id: "PR_1", number: 4573, headRefOid } });
  assert.equal(settledUnmergeable(entry("UNMERGEABLE"), entry("UNMERGEABLE")).pullRequest.number, 4573);
  assert.equal(settledUnmergeable(entry("UNMERGEABLE"), entry("AWAITING_CHECKS")), undefined);
  assert.equal(settledUnmergeable(entry("UNMERGEABLE"), entry("UNMERGEABLE", "b")), undefined);
  assert.equal(settledUnmergeable(entry("UNMERGEABLE"), undefined), undefined);
});
