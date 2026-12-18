import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { URL } from "node:url";
import { authorIdentity, BUILD_WINDOW, commentEnv, mergeMainAsAuthor, conflictComment, conflictedPaths, logLine, mergeVerdict, outcome, pickUnmergeable, prRunsUrl, settledUnmergeable, shouldDequeue } from "./queue-unmergeable.mjs";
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

test("the fix merges main as the pull request's author before it re-arms, and re-arms only on a MERGEABLE read", () => {
  const source = readFileSync(new URL("./queue-unmergeable.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /update-branch/);
  assert.ok(source.indexOf("mergeMainAsAuthor({") < source.indexOf("enablePullRequestAutoMerge"));
  assert.match(source, /result === "rearmed"/);
  assert.match(source, /QUEUE_UNMERGEABLE_SETTLE_SECONDS \?\? "180"/);
});

test("the update merge commit is authored and committed as the pull request's author, never a bot", () => {
  assert.deepEqual(authorIdentity({ login: "arimendelow", id: 16390116 }), { name: "arimendelow", email: "16390116+arimendelow@users.noreply.github.com" });
  const root = scratchDir("queue-merge-");
  const run = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x" } }).trim();
  const origin = join(root, "origin.git");
  const work = join(root, "work");
  run(root, "init", "--quiet", "--bare", "-b", "main", origin);
  run(root, "clone", "--quiet", origin, work);
  writeFileSync(join(work, "a"), "1\n");
  run(work, "add", "."); run(work, "commit", "--quiet", "-m", "base"); run(work, "push", "--quiet", "origin", "HEAD:main");
  run(work, "checkout", "--quiet", "-b", "feature");
  writeFileSync(join(work, "b"), "1\n");
  run(work, "add", "."); run(work, "commit", "--quiet", "-m", "feature"); run(work, "push", "--quiet", "origin", "feature");
  const sha = run(work, "rev-parse", "HEAD");
  run(work, "checkout", "--quiet", "main");
  writeFileSync(join(work, "c"), "1\n");
  run(work, "add", "."); run(work, "commit", "--quiet", "-m", "main moves"); run(work, "push", "--quiet", "origin", "main");
  run(work, "fetch", "--quiet", "origin");
  run(work, "update-ref", "refs/pr/1", sha);
  const env = { ...process.env, GIT_AUTHOR_NAME: "ouro-current[bot]", GIT_AUTHOR_EMAIL: "1+ouro-current[bot]@users.noreply.github.com", GIT_COMMITTER_NAME: "ouro-current[bot]", GIT_COMMITTER_EMAIL: "1+ouro-current[bot]@users.noreply.github.com" };
  mergeMainAsAuthor({ ref: "feature", sha, local: "refs/pr/1", identity: authorIdentity({ login: "arimendelow", id: 16390116 }), cwd: work, env });
  const pushed = run(work, "--git-dir", origin, "log", "-1", "--format=%an <%ae>|%cn <%ce>|%p", "feature");
  const [author, committer, parents] = pushed.split("|");
  assert.equal(author, "arimendelow <16390116+arimendelow@users.noreply.github.com>");
  assert.equal(committer, author);
  assert.equal(parents.split(" ").length, 2);
  assert.doesNotMatch(pushed, /\[bot\]|copilot/i);
});

test("an entry that reads UNMERGEABLE only for a moment, or changes head, is left in the queue", () => {
  const entry = (state, headRefOid = "a") => ({ state, position: 2, pullRequest: { id: "PR_1", number: 4573, headRefOid } });
  assert.equal(settledUnmergeable(entry("UNMERGEABLE"), entry("UNMERGEABLE")).pullRequest.number, 4573);
  assert.equal(settledUnmergeable(entry("UNMERGEABLE"), entry("AWAITING_CHECKS")), undefined);
  assert.equal(settledUnmergeable(entry("UNMERGEABLE"), entry("UNMERGEABLE", "b")), undefined);
  assert.equal(settledUnmergeable(entry("UNMERGEABLE"), undefined), undefined);
});

test("an updated branch that gets no checks is closed and reopened so its checks start, and one that does is left alone", async () => {
  const { ensureChecks } = await import("./queue-unmergeable.mjs");
  const calls = [];
  const deps = (starts) => ({ started: () => (calls.push("look"), starts.shift() ?? false), restart: () => calls.push("restart"), wait: () => calls.push("wait"), attempts: 2 });
  assert.equal(ensureChecks(deps([false, true])), "started");
  assert.ok(!calls.includes("restart"));
  calls.length = 0;
  assert.equal(ensureChecks(deps([false, false, false, true])), "restarted");
  assert.equal(calls.filter((call) => call === "restart").length, 1);
  calls.length = 0;
  assert.equal(ensureChecks(deps([])), "none");
});

test("prRunsUrl scopes check detection to pull_request workflows, and outcome refuses to re-arm when no PR checks started (#5599)", () => {
  assert.equal(prRunsUrl("ourostack/ouro-ui", "2362085"), "repos/ourostack/ouro-ui/actions/runs?head_sha=2362085&event=pull_request");
  assert.equal(outcome({ verdict: "clean", updated: true, mergeable: "MERGEABLE", checks: "started" }), "rearmed");
  assert.equal(outcome({ verdict: "clean", updated: true, mergeable: "MERGEABLE", checks: "restarted" }), "rearmed");
  assert.equal(outcome({ verdict: "clean", updated: true, mergeable: "MERGEABLE", checks: "none" }), "no-checks");
  assert.match(logLine({ number: 5436, position: 1, result: "no-checks" }), /pull_request.*left disarmed/i);
  const source = readFileSync(new URL("./queue-unmergeable.mjs", import.meta.url), "utf8");
  assert.match(source, /prRunsUrl\(repo, head\)/);
  assert.match(source, /outcome\(\{ verdict, updated, mergeable, checks \}\)/);
});

test("shouldDequeue leaves clean building-window entries alone and still dequeues real main conflicts", () => {
  assert.equal(BUILD_WINDOW, 3);
  assert.equal(shouldDequeue({ position: 1, verdict: "clean" }), false);
  assert.equal(shouldDequeue({ position: 3, verdict: "clean" }), false);
  assert.equal(shouldDequeue({ position: 3, verdict: "unknown" }), false);
  assert.equal(shouldDequeue({ position: 2, verdict: "conflict" }), true);
  assert.equal(shouldDequeue({ position: 3, verdict: "conflict" }), true);
  assert.equal(shouldDequeue({ position: 4, verdict: "clean" }), true);
  assert.equal(shouldDequeue({ position: 4, verdict: "conflict" }), true);
  const source = readFileSync(new URL("./queue-unmergeable.mjs", import.meta.url), "utf8");
  assert.ok(source.indexOf("shouldDequeue(") < source.indexOf("dequeuePullRequest"), "merge-tree and shouldDequeue run before dequeuing");
  assert.match(source, /shouldDequeue\(\{ position: second\.position, verdict \}\)/, "position is re-checked after the settle pause");
});
