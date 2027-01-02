// The claims lint that claims.yml runs on a pull request, run before a push instead, so a title,
// body or change fragment it would fail never costs a CI run. The pre-push hook
// (scripts/git-hooks/pre-push, which scripts/install-hooks.mjs installs on `pnpm i`) runs it.
// It reads the open pull request of the branch being pushed with `gh`, when gh can, and lints its
// title and body with the change fragments the branch adds; without one it lints the fragments
// alone, and only reminds you of what the description will have to name, such as a claims exemption.
// Before that it refuses a push to a branch whose open pull request is in the merge queue, because a push removes that pull request from the queue and cancels every group behind it
// (ourostack/ouro-ui#3849); it allows the push when gh can't answer. It also says how to time a new shared browser test or
// end-to-end spec with no recorded time, which CI would fail, and lets the push go on. CI skips it.
//
//   node scripts/pre-push.mjs
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readStdin } from "./read-stdin.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const queueQuery = "query($branch: String!) { repository(owner: \"ourostack\", name: \"ouro-ui\") { pullRequests(headRefName: $branch, states: OPEN, first: 1) { nodes { number isInMergeQueue } } } }";

/**
 * The open pull request of `branch` that is in the merge queue: `{ number }`, `null` when there is
 * none, or `{ unknown: <why> }` when gh can't say.
 */
export function queuedPullRequest(branch, run = spawnSync, cwd = root, env = process.env) {
  if (!branch) return null;
  const result = run("gh", ["api", "graphql", "-f", `query=${queueQuery}`, "-F", `branch=${branch}`], { cwd, env, encoding: "utf8" });
  if (result.status !== 0 || !result.stdout) return { unknown: "gh could not answer" };
  try {
    const nodes = JSON.parse(result.stdout).data?.repository?.pullRequests?.nodes;
    if (!Array.isArray(nodes)) return { unknown: "gh gave no pull request data" };
    const queued = nodes.find((node) => node.isInMergeQueue);
    return queued ? { number: queued.number } : null;
  } catch {
    return { unknown: "gh gave an answer that was not JSON" };
  }
}

/** The open pull request's title and body for `branch`, or an empty text with `missing: true` when it has none or gh can't say. */
export function pullRequestText(branch, run = spawnSync, cwd = root, env = process.env) {
  if (!branch) return { title: "", body: "", missing: true };
  const result = run("gh", ["pr", "view", branch, "--repo", "ourostack/ouro-ui", "--json", "title,body,state"], { cwd, env, encoding: "utf8" });
  if (result.status !== 0 || !result.stdout) return { title: "", body: "", missing: true };
  try {
    const pr = JSON.parse(result.stdout);
    return pr.state === "OPEN" ? { title: pr.title ?? "", body: pr.body ?? "" } : { title: "", body: "", missing: true };
  } catch {
    return { title: "", body: "", missing: true };
  }
}

/**
 * The branch being pushed, from the lines git gives a pre-push hook on its standard input
 * (`<local ref> <local sha> <remote ref> <remote sha>`), or else the checked-out branch.
 */
export function pushedBranch(input, cwd = root) {
  for (const line of input.split("\n")) {
    const remote = line.trim().split(/\s+/)[2] ?? "";
    if (remote.startsWith("refs/heads/")) return remote.slice("refs/heads/".length);
  }
  return spawnSync("git", ["symbolic-ref", "--quiet", "--short", "HEAD"], { cwd, encoding: "utf8" }).stdout?.trim() ?? "";
}

/** The first non-zero local commit SHA from git's pre-push standard input, or "" when deleting or absent. */
export function pushedSha(input) {
  return input.split("\n").map((line) => line.trim().split(/\s+/)[1] ?? "").find((value) => /^[0-9a-f]{40}$/.test(value) && !/^0+$/.test(value)) ?? "";
}

/**
 * Deletes one of the hook's own temporary folders. When it can't, it says what it left and returns, so the push still
 * goes ahead or stops on the lint's answer (#7427). On a busy machine a folder can refill while it is being emptied, so it retries.
 */
function removeTemporary(path) {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch (error) {
    process.stderr.write(`The pre-push hook could not delete its temporary folder ${path} (${error.message}). This does not affect the push. Delete the folder yourself.\n`);
  }
}

/**
 * Returns the directory to lint for a push: `cwd` when the pushed commit is already checked out (or no
 * pushed commit exists in `cwd`), or a temporary detached worktree at the pushed commit so pushing
 * `<sha>:refs/heads/<branch>` from a detached or different checkout lints `<sha>` instead of `HEAD`.
 */
export function lintWorktree(input, cwd = root) {
  const sha = pushedSha(input);
  if (!sha) return { dir: cwd, cleanup: () => {} };
  const rev = (ref) => spawnSync("git", ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], { cwd, encoding: "utf8" });
  const target = rev(sha);
  if (target.status !== 0) return { dir: cwd, cleanup: () => {} };
  const resolved = target.stdout.trim();
  const head = rev("HEAD");
  if (head.status === 0 && head.stdout.trim() === resolved) return { dir: cwd, cleanup: () => {} };
  const parent = realpathSync(mkdtempSync(join(tmpdir(), "ouro-pre-push-tree-")));
  const dir = join(parent, "tree");
  const added = spawnSync("git", ["worktree", "add", "--detach", "--quiet", dir, resolved], { cwd, encoding: "utf8" });
  if (added.status !== 0) {
    removeTemporary(parent);
    return { dir: cwd, cleanup: () => {} };
  }
  const modules = existsSync(join(cwd, "node_modules")) ? join(cwd, "node_modules") : existsSync(join(root, "node_modules")) ? join(root, "node_modules") : "";
  const link = join(dir, "node_modules");
  let linked = false;
  if (modules && !existsSync(link)) {
    symlinkSync(modules, link, process.platform === "win32" ? "junction" : "dir");
    linked = true;
  }
  return {
    dir,
    cleanup: () => {
      try {
        if (linked) unlinkSync(link);
      } catch (error) {
        // Going on could delete the packages the link points to.
        process.stderr.write(`The pre-push hook left its temporary checkout ${dir}, because it could not remove the link ${link} (${error.message}). This does not affect the push. Remove the link, then run git worktree remove --force ${dir}\n`);
        return;
      }
      const git = (...args) => spawnSync("git", ["worktree", ...args], { cwd, encoding: "utf8" });
      const removed = git("remove", "--force", dir).status === 0;
      removeTemporary(parent);
      if (removed) return;
      // Git also unregisters a worktree whose folder is already gone.
      if (!existsSync(dir)) git("remove", "--force", dir);
      if (git("list", "--porcelain").stdout?.split("\n").includes(`worktree ${dir}`)) process.stderr.write(`Git still lists the pre-push hook's temporary checkout. Remove it with git worktree remove --force ${dir}\n`);
    },
  };
}

/**
 * What the attribution check would say about the commits being pushed (`origin/main..<sha>`), or "" when they pass
 * or git can't read the range, so a hook never blocks a push it can't judge. A worktree whose git identity is not the
 * maintainer's noreply address (a merge commit takes it) fails the attribution check in CI; this finds it first.
 */
export function attributionProblems(input, cwd = root) {
  const sha = pushedSha(input);
  if (!sha) return "";
  for (const ref of [sha, "origin/main"]) if (spawnSync("git", ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], { cwd, encoding: "utf8" }).status !== 0) return "";
  const result = spawnSync(process.execPath, [join(root, "scripts/attribution.mjs"), "origin/main", sha], { cwd, encoding: "utf8" });
  return result.status === 1 ? result.stdout.trim() : "";
}

/**
 * The first pushed commit (`origin/main..<sha>`) that deletes over 200 files and whose subject doesn't start with
 * "Remove" or "Delete", as `{ sha, count }`, or `null` when none does or git can't read the range.
 */
export function massDeletion(input, cwd = root) {
  const sha = pushedSha(input);
  if (!sha) return null;
  const git = (args) => spawnSync("git", args, { cwd, encoding: "utf8" });
  if (git(["rev-parse", "--verify", "--quiet", "origin/main^{commit}"]).status !== 0) return null;
  for (const commit of git(["rev-list", "--no-merges", `origin/main..${sha}`]).stdout?.split("\n").filter(Boolean) ?? []) {
    if (/^(Remove|Delete)/.test(git(["show", "-s", "--format=%s", commit]).stdout)) continue;
    const count = git(["diff-tree", "-r", "--no-commit-id", "--name-only", "--diff-filter=D", commit]).stdout.split("\n").filter(Boolean).length;
    if (count > 200) return { sha: commit, count };
  }
  return null;
}

/** The branches a push updates, each with its own commit. Leaves out deletions and tags. */
export function pushedBranches(input) {
  return input.split("\n").map((line) => line.trim().split(/\s+/))
    .filter(([, sha = "", remote = ""]) => /^[0-9a-f]{40}$/.test(sha) && !/^0+$/.test(sha) && remote.startsWith("refs/heads/"))
    .map(([, sha, remote]) => ({ sha, branch: remote.slice("refs/heads/".length) }));
}

/**
 * What to run when the commit `sha` has a shared browser test or end-to-end spec with no recorded time, or "". CI fails
 * on one about 15 minutes in and cancels the rest of its run (#7995). Timing it needs the branch on GitHub, so this never
 * stops a push. It reads the commit and not the checkout, whose uncommitted tests and times CI never sees. The commit's own
 * shard.mjs decides, in a folder that holds its scripts and an empty file for each test, which takes less time than a worktree.
 */
export function untimedTests(sha, branch, cwd = root) {
  const unknown = "Could not check whether every shared test has a recorded time, so the push goes ahead. To see why: node scripts/shard.mjs untimed";
  const git = (...args) => spawnSync("git", args, { cwd, maxBuffer: 1 << 28 });
  const tree = git("ls-tree", "-r", "-z", "--name-only", "--full-tree", sha);
  if (tree.status !== 0) return unknown;
  const paths = tree.stdout.toString().split("\0");
  if (!paths.includes("scripts/shard.mjs")) return "";
  let dir = "";
  try {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "ouro-pre-push-times-")));
    const needed = paths.filter((path) => path === ".gitignore" || path === "scripts/shard-timings.json" || /^scripts\/[^/]+\.mjs$/.test(path));
    const archive = git("archive", "--format=tar", sha, "--", ...needed);
    if (archive.status !== 0 || spawnSync("tar", ["-xf", "-"], { cwd: dir, input: archive.stdout }).status !== 0) return unknown;
    for (const path of paths.filter((name) => /\.(test\.tsx?|spec\.ts)$/.test(name))) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), "");
    }
    const result = spawnSync(process.execPath, [join(dir, "scripts/shard.mjs"), "untimed", branch], { cwd: dir, encoding: "utf8" });
    if (result.status === 0) return result.stdout.trim();
    // 2 is its usage message: a commit from before it had this command.
    return result.status === 2 ? "" : unknown;
  } catch {
    // A full disk, for one.
    return unknown;
  } finally {
    if (dir) removeTemporary(dir);
  }
}

export function main(env = process.env, input = "", cwd = root) {
  if (env.CI) return 0;
  const branch = pushedBranch(input, cwd);
  const unattributed = attributionProblems(input, cwd);
  if (unattributed) {
    process.stderr.write(`${unattributed}\nThe attribution check would fail this push in CI. git push --no-verify skips this check once.\n`);
    return 1;
  }
  const wiped = massDeletion(input, cwd);
  if (wiped) {
    process.stderr.write(`Commit ${wiped.sha.slice(0, 9)} deletes ${wiped.count} files, which is how a stale or sparse checkout wipes a branch. If the deletion is meant, start the commit subject with "Remove" or "Delete"; otherwise restore the files (git checkout origin/main -- .) and recommit. git push --no-verify skips this check once.\n`);
    return 1;
  }
  const queued = queuedPullRequest(branch, spawnSync, cwd, env);
  if (queued?.number) {
    process.stderr.write(`Pull request #${queued.number} is in the merge queue, and a push removes it and cancels every group behind it. Take it out first: gh pr merge ${queued.number} --disable-auto --repo ourostack/ouro-ui. Then push, and let auto-merge queue it again once its own checks pass. git push --no-verify skips this check once.\n`);
    return 1;
  }
  if (queued?.unknown) process.stderr.write(`Merge queue check skipped: ${queued.unknown}, so the push goes ahead.\n`);
  const { title, body, missing } = pullRequestText(branch, spawnSync, cwd, env);
  const dir = mkdtempSync(join(tmpdir(), "ouro-pre-push-"));
  const target = lintWorktree(input, cwd);
  try {
    for (const pushed of pushedBranches(input)) {
      const untimed = untimedTests(pushed.sha, pushed.branch, cwd);
      if (untimed) process.stderr.write(`${untimed}\n`);
    }
    const file = join(dir, "body.md");
    writeFileSync(file, body);
    const claims = join(target.dir, "scripts/claims.mjs");
    const lint = spawnSync(process.execPath, [existsSync(claims) ? claims : join(root, "scripts/claims.mjs"), "lint", "--pr", "--title", title, "--body-file", file, ...(missing ? ["--no-description"] : [])], {
      cwd: target.dir, env, stdio: ["inherit", "inherit", "pipe"], encoding: "utf8", maxBuffer: 1 << 28,
    });
    if (lint.stderr) process.stderr.write(lint.stderr);
    // Node and a rejected claim both exit 1. Match the loader diagnostic, not a sentence the lint quoted.
    if (lint.error) process.stderr.write(`Could not run the claims lint: ${lint.error.message}\n`);
    else if (lint.signal) process.stderr.write(`The claims lint stopped on ${lint.signal}.\n`);
    else if (lint.status !== 0 && /^Error \[ERR_MODULE_NOT_FOUND\]: Cannot find package /m.test(lint.stderr)) {
      process.stderr.write("[ouro-ui] pre-push: the claims lint could not load a dependency. Fix: run pnpm install --frozen-lockfile in this worktree, then push again.\n");
    } else if (lint.status !== 0 && !lint.stderr) process.stderr.write(`The claims lint exited with status ${lint.status} without a diagnostic.\n`);
    return lint.status ?? 1;
  } finally {
    target.cleanup();
    removeTemporary(dir);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = main(process.env, process.stdin.isTTY ? "" : await readStdin());
