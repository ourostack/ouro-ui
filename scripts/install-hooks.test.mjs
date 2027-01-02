import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { installHooks } from "./install-hooks.mjs";
import { attributionProblems, lintWorktree, main, massDeletion, pullRequestText, pushedBranch, pushedSha, queuedPullRequest } from "./pre-push.mjs";
import { scratchDir } from "./scratch.mjs";
import { sandboxEnv } from "./sandbox.mjs";

const repo = () => {
  const dir = scratchDir("ouro-hooks-");
  spawnSync("git", ["init", "-q", dir]);
  return dir;
};

test("install-hooks puts the pre-push hook in the checkout's hooks folder, runnable, and updates its own", () => {
  const dir = repo();
  assert.deepEqual(installHooks(dir, {}), [{ name: "pre-push", done: "installed" }]);
  const hook = join(dir, ".git/hooks/pre-push");
  assert.match(readFileSync(hook, "utf8"), /exec node "\$root\/scripts\/pre-push\.mjs"/);
  assert.equal(statSync(hook).mode & 0o111, 0o111);
  writeFileSync(hook, "#!/bin/sh\n# ouro-ui pre-push hook, an older one\n");
  assert.deepEqual(installHooks(dir, {}), [{ name: "pre-push", done: "installed" }]);
  assert.match(readFileSync(hook, "utf8"), /scripts\/pre-push\.mjs/);
});

test("install-hooks leaves a pre-push hook it did not write alone, and installs nothing in CI", () => {
  const dir = repo();
  const hook = join(dir, ".git/hooks/pre-push");
  mkdirSync(join(dir, ".git/hooks"), { recursive: true });
  writeFileSync(hook, "#!/bin/sh\necho mine\n");
  chmodSync(hook, 0o755);
  assert.deepEqual(installHooks(dir, {}), [{ name: "pre-push", done: "kept" }]);
  assert.equal(readFileSync(hook, "utf8"), "#!/bin/sh\necho mine\n");
  assert.deepEqual(installHooks(repo(), { CI: "true" }), []);
});

test("pre-push takes the branch being pushed from git's lines, so a detached checkout still finds its pull request", () => {
  assert.equal(pushedBranch(`refs/heads/local ${"1".repeat(40)} refs/heads/fix-typo ${"0".repeat(40)}\n`), "fix-typo");
  assert.equal(pushedBranch(`refs/tags/v1 ${"1".repeat(40)} refs/tags/v1 ${"0".repeat(40)}\nrefs/heads/a ${"1".repeat(40)} refs/heads/b ${"0".repeat(40)}\n`), "b");
});

test("pre-push lints the open pull request's title and body, and nothing when gh can't say", () => {
  const gh = (stdout, status = 0) => () => ({ status, stdout });
  assert.deepEqual(pullRequestText("b", gh('{"title":"T","body":"B","state":"OPEN"}')), { title: "T", body: "B" });
  assert.deepEqual(pullRequestText("b", gh('{"title":"T","body":"B","state":"MERGED"}')), { title: "", body: "", missing: true });
  assert.deepEqual(pullRequestText("b", gh("", 1)), { title: "", body: "", missing: true });
  assert.deepEqual(pullRequestText("b", gh("not json")), { title: "", body: "", missing: true });
  assert.deepEqual(pullRequestText("", gh('{"title":"T","body":"B","state":"OPEN"}')), { title: "", body: "", missing: true });
  assert.equal(main({ CI: "true" }), 0);
});

test("the pre-push hook stops a push whose pull request the claims lint would fail, and lets a clean one through", () => {
  const bin = scratchDir("ouro-gh-");
  const fake = (body) => {
    writeFileSync(join(bin, "gh"), `#!/bin/sh\nprintf '%s' '${JSON.stringify({ title: "Docs: fix a typo", body, state: "OPEN" })}'\n`);
    chmodSync(join(bin, "gh"), 0o755);
    const input = `refs/heads/docs-typo ${"1".repeat(40)} refs/heads/docs-typo ${"0".repeat(40)}\n`;
    return spawnSync(process.execPath, ["scripts/pre-push.mjs"], { input, encoding: "utf8", env: sandboxEnv({ CI: "" }, [bin]) });
  };
  const failing = fake("This pull request fixes 40 ERR_MODULE_NOT_FOUND errors.");
  assert.equal(failing.status, 1, failing.stdout + failing.stderr);
  assert.match(failing.stderr, /pull request body:1: .*states a number/);
  assert.doesNotMatch(failing.stderr, /pnpm install|--no-verify/);
  const clean = fake("Fixes a typo in the guide.");
  assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  assert.match(clean.stdout, /no unsourced claims/);
});

test("the pre-push hook reports a missing lint dependency without blaming the pull request", () => {
  const dir = repo();
  mkdirSync(join(dir, "scripts"));
  for (const file of ["pre-push.mjs", "read-stdin.mjs"]) copyFileSync(join("scripts", file), join(dir, "scripts", file));
  const hook = join(dir, ".git/hooks/pre-push");
  installHooks(dir, {});
  const push = (source) => {
    writeFileSync(join(dir, "scripts/claims.mjs"), source);
    return spawnSync(hook, [], { cwd: dir, input: "", encoding: "utf8", env: sandboxEnv({ CI: "", FORCE_COLOR: "1" }) });
  };
  const missing = push('import "typescript";');
  assert.equal(missing.status, 1, missing.stderr);
  assert.match(missing.stderr, /ERR_MODULE_NOT_FOUND.*typescript/);
  assert.match(missing.stderr, /pnpm install --frozen-lockfile.*push again/);
  assert.doesNotMatch(missing.stderr, /title or body|change fragment|--no-verify/);
  assert.equal(existsSync(join(dir, "node_modules")), false);

  const local = push('import "./missing.mjs";');
  assert.equal(local.status, 1, local.stderr);
  assert.match(local.stderr, /ERR_MODULE_NOT_FOUND.*missing\.mjs/);
  assert.doesNotMatch(local.stderr, /title or body|pnpm install|--no-verify/);

  const broken = push('console.error("could not read config"); process.exitCode = 23;');
  assert.equal(broken.status, 23, broken.stderr);
  assert.match(broken.stderr, /could not read config/);
  assert.doesNotMatch(broken.stderr, /title or body|change fragment|pnpm install|--no-verify/);
});

test("the pre-push hook refuses a push to a pull request in the merge queue, names the fix, and fails open", () => {
  const gh = (stdout, status = 0) => () => ({ status, stdout });
  const answer = (isInMergeQueue) => JSON.stringify({ data: { repository: { pullRequests: { nodes: [{ number: 7, isInMergeQueue }] } } } });
  assert.deepEqual(queuedPullRequest("b", gh(answer(true))), { number: 7 });
  assert.equal(queuedPullRequest("b", gh(answer(false))), null);
  assert.equal(queuedPullRequest("b", gh(JSON.stringify({ data: { repository: { pullRequests: { nodes: [] } } } }))), null);
  assert.ok(queuedPullRequest("b", gh("", 1)).unknown);
  assert.ok(queuedPullRequest("b", gh("not json")).unknown);
  assert.ok(queuedPullRequest("b", gh("{}")).unknown);

  const bin = scratchDir("ouro-gh-queue-");
  const push = (script) => {
    writeFileSync(join(bin, "gh"), `#!/bin/sh\n${script}\n`);
    chmodSync(join(bin, "gh"), 0o755);
    const input = `refs/heads/docs-typo ${"1".repeat(40)} refs/heads/docs-typo ${"0".repeat(40)}\n`;
    return spawnSync(process.execPath, ["scripts/pre-push.mjs"], { input, encoding: "utf8", env: sandboxEnv({ CI: "" }, [bin]) });
  };
  const view = JSON.stringify({ title: "Docs: fix a typo", body: "Fixes a typo in the guide.", state: "OPEN" });
  const fake = (queued) => `if [ "$1" = api ]; then printf '%s' '${answer(queued)}'; else printf '%s' '${view}'; fi`;
  const queued = push(fake(true));
  assert.notEqual(queued.status, 0, queued.stdout + queued.stderr);
  assert.match(queued.stderr, /#7 is in the merge queue/);
  assert.match(queued.stderr, /gh pr merge 7 --disable-auto/);
  assert.match(queued.stderr, /git push --no-verify skips this check once/);
  const out = push(fake(false));
  assert.equal(out.status, 0, out.stdout + out.stderr);
  const broken = push(`if [ "$1" = api ]; then exit 1; else printf '%s' '${view}'; fi`);
  assert.equal(broken.status, 0, broken.stdout + broken.stderr);
  assert.match(broken.stderr, /Merge queue check skipped: gh could not answer/);
});

test("the pre-push hook refuses commits written under another git identity, naming the maintainer's address, and passes the maintainer's", () => {
  const repo = scratchDir("ouro-attr-");
  const git = (args, identity = "16390116+arimendelow@users.noreply.github.com") => spawnSync("git", ["-c", "user.name=Ari Mendelow", "-c", `user.email=${identity}`, ...args], { cwd: repo, encoding: "utf8" });
  git(["init", "-q", "-b", "main"]);
  git(["commit", "-q", "--allow-empty", "-m", "base"]);
  git(["update-ref", "refs/remotes/origin/main", "HEAD"]);
  git(["commit", "-q", "--allow-empty", "-m", "Docs: fix a typo"]);
  const good = git(["rev-parse", "HEAD"]).stdout.trim();
  assert.equal(attributionProblems(`refs/heads/x ${good} refs/heads/x ${"0".repeat(40)}\n`, repo), "");
  git(["commit", "-q", "--allow-empty", "-m", "Merge main"], "arimendelow@users.noreply.github.com");
  const bad = git(["rev-parse", "HEAD"]).stdout.trim();
  assert.match(attributionProblems(`refs/heads/x ${bad} refs/heads/x ${"0".repeat(40)}\n`, repo), /16390116\+arimendelow@users\.noreply\.github\.com/);
  assert.equal(attributionProblems(`refs/heads/x ${"1".repeat(40)} refs/heads/x ${"0".repeat(40)}\n`, repo), "");
  assert.equal(attributionProblems("", repo), "");
});

test("the pre-push hook refuses a commit that deletes over 200 files unless its subject starts with Remove or Delete", () => {
  const repo = scratchDir("ouro-wipe-");
  const git = (args) => spawnSync("git", ["-c", "user.name=Ari Mendelow", "-c", "user.email=16390116+arimendelow@users.noreply.github.com", ...args], { cwd: repo, encoding: "utf8" });
  git(["init", "-q", "-b", "main"]);
  mkdirSync(join(repo, "d"));
  for (let i = 0; i < 201; i++) writeFileSync(join(repo, "d", `f${i}`), String(i));
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "base"]);
  git(["update-ref", "refs/remotes/origin/main", "HEAD"]);
  git(["rm", "-rq", "d"]);
  git(["commit", "-q", "-m", "Tidy the note"]);
  const sha = git(["rev-parse", "HEAD"]).stdout.trim();
  const input = `refs/heads/x ${sha} refs/heads/x ${"0".repeat(40)}\n`;
  assert.deepEqual(massDeletion(input, repo), { sha, count: 201 });
  git(["reset", "-q", "--hard", "origin/main"]);
  git(["rm", "-rq", "d"]);
  git(["commit", "-q", "-m", "Remove the folder d"]);
  const meant = git(["rev-parse", "HEAD"]).stdout.trim();
  assert.equal(massDeletion(`refs/heads/x ${meant} refs/heads/x ${"0".repeat(40)}\n`, repo), null);
  assert.equal(massDeletion("", repo), null);
});

test("the pre-push hook lints the commit being pushed rather than the checked-out HEAD", () => {
  assert.equal(pushedSha(`refs/heads/a ${"a".repeat(40)} refs/heads/b ${"0".repeat(40)}\n`), "a".repeat(40));
  assert.equal(pushedSha(`(delete) ${"0".repeat(40)} refs/heads/b ${"a".repeat(40)}\n`), "");

  const dir = scratchDir("ouro-pre-push-sha-");
  const git = (args) => spawnSync("git", ["-c", "user.name=Ari Mendelow", "-c", "user.email=16390116+arimendelow@users.noreply.github.com", ...args], { cwd: dir, encoding: "utf8" });
  const copy = (rel) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    copyFileSync(rel, join(dir, rel));
  };
  git(["init", "-q", "-b", "main"]);
  for (const rel of [
    "package.json",
    ".github/required-checks.json",
    "scripts/claims.mjs",
    "scripts/latest-release.mjs",
    "scripts/real-clock-ratchet.mjs",
    "scripts/source-rules.mjs",
    "scripts/physical-allowed.json",
    "scripts/layout-animation-allowed.json",
    "scripts/gradient-known.json",
    "scripts/ts71.mts",
    "registry/ouro/lib/ouro/claims-check.mjs",
    "registry/ouro/lib/ouro/claims.ts",
  ]) copy(rel);
  writeFileSync(join(dir, "claims.config.json"), JSON.stringify({
    surfaces: [{ match: "\\.md$", mode: "markdown" }],
    requiredChecks: ".github/required-checks.json",
    exemptions: [],
  }));
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "base"]);
  git(["update-ref", "refs/remotes/origin/main", "HEAD"]);
  const baseSha = git(["rev-parse", "HEAD"]).stdout.trim();

  // Branch commit 1: adds a verified file cited by the PR body and a clean change fragment.
  mkdirSync(join(dir, "changes"), { recursive: true });
  writeFileSync(join(dir, "feature.txt"), "export const ready = true;\n");
  writeFileSync(join(dir, "changes", "feature.md"), "- Fix: keeps the pushed commit clean.\n");
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "Add feature"]);
  const cleanSha = git(["rev-parse", "HEAD"]).stdout.trim();

  // Branch commit 2: adds a change fragment with an unsourced claim.
  git(["checkout", "-q", "--detach", baseSha]);
  mkdirSync(join(dir, "changes"), { recursive: true });
  writeFileSync(join(dir, "changes", "bad.md"), "- Fix: makes the site 40 percent faster.\n");
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "Add bad fragment"]);
  const badSha = git(["rev-parse", "HEAD"]).stdout.trim();

  // Detach back to origin/main (reproducing #4129: HEAD is origin/main, pushing a different commit).
  git(["checkout", "-q", "--detach", baseSha]);

  // lintWorktree reuses cwd when pushing HEAD, and uses a clean detached worktree when pushing another commit.
  const same = lintWorktree(`refs/heads/main ${baseSha} refs/heads/main ${"0".repeat(40)}\n`, dir);
  assert.equal(same.dir, dir);
  same.cleanup();
  const other = lintWorktree(`refs/heads/feat ${cleanSha} refs/heads/feat ${"0".repeat(40)}\n`, dir);
  assert.notEqual(other.dir, dir);
  assert.equal(existsSync(join(other.dir, "feature.txt")), true);
  other.cleanup();
  assert.equal(existsSync(other.dir), false);

  const bin = scratchDir("ouro-gh-sha-");
  const runPush = (sha, body) => {
    const view = JSON.stringify({ title: "Add feature", body, state: "OPEN" });
    const queue = JSON.stringify({ data: { repository: { pullRequests: { nodes: [] } } } });
    writeFileSync(join(bin, "gh"), `#!/bin/sh\nif [ "$1" = api ]; then printf '%s' '${queue}'; else printf '%s' '${view}'; fi\n`);
    chmodSync(join(bin, "gh"), 0o755);
    const input = `${sha} ${sha} refs/heads/feat ${"0".repeat(40)}\n`;
    return main(sandboxEnv({ CI: "" }, [bin]), input, dir);
  };

  // Pushing cleanSha while HEAD is detached on origin/main verifies the PR body claim against cleanSha's files.
  assert.equal(runPush(cleanSha, 'Adds [the feature](feature.txt "verify:fileLine(feature.txt, /ready = true/)").'), 0);
  // Pushing badSha while HEAD is detached on origin/main catches badSha's unsourced change fragment.
  assert.notEqual(runPush(badSha, "Adds a fix."), 0);
  // Pushing cleanSha while HEAD sits on badSha does not falsely fail on HEAD's bad change fragment.
  git(["checkout", "-q", "--detach", badSha]);
  assert.equal(runPush(cleanSha, 'Adds [the feature](feature.txt "verify:fileLine(feature.txt, /ready = true/)").'), 0);
});

test("the pre-push hook keeps the lint's answer when it can't delete its temporary checkout, and names what it left (#7427)", () => {
  const dir = realpathSync(repo());
  const git = (...args) => {
    const result = spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd: dir, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  mkdirSync(join(dir, "scripts"));
  for (const file of ["pre-push.mjs", "read-stdin.mjs"]) copyFileSync(join("scripts", file), join(dir, "scripts", file));
  // A lint that leaves a folder nothing can be deleted from, then gives its answer.
  writeFileSync(join(dir, "scripts/claims.mjs"), `import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
mkdirSync("locked");
writeFileSync("locked/file", "");
chmodSync("locked", 0o500);
process.exitCode = Number(process.env.LINT_ANSWER);
`);
  git("add", "-A");
  git("commit", "-q", "-m", "pushed");
  const sha = git("rev-parse", "HEAD");
  git("commit", "-q", "--allow-empty", "-m", "checked out");
  const bin = scratchDir("ouro-gh-cleanup-");
  writeFileSync(join(bin, "gh"), "#!/bin/sh\nexit 1\n");
  chmodSync(join(bin, "gh"), 0o755);
  for (const answer of [0, 23]) {
    const temporary = scratchDir("ouro-pre-push-cleanup-");
    const push = spawnSync(process.execPath, [join(dir, "scripts/pre-push.mjs")], {
      cwd: dir, input: `refs/heads/feat ${sha} refs/heads/feat ${"0".repeat(40)}\n`, encoding: "utf8",
      env: { ...sandboxEnv({ CI: "", LINT_ANSWER: String(answer) }, [bin]), TMPDIR: temporary },
    });
    const left = readdirSync(temporary);
    // Unlocked first, so the scratch folder can go whatever the test finds.
    for (const locked of left.map((name) => join(temporary, name, "tree/locked"))) if (existsSync(locked)) chmodSync(locked, 0o700);
    assert.equal(push.status, answer, push.stderr);
    assert.equal(left.length, 1, `only the checkout stays: ${left}`);
    assert.ok(push.stderr.includes(`could not delete its temporary folder ${join(realpathSync(temporary), left[0])} (`), push.stderr);
    assert.match(push.stderr, /does not affect the push/);
  }
});

test("the pre-push hook lets a first push through with an exemption no description names yet, and stops it once an open pull request leaves it out", () => {
  // The real path, because claims.mjs runs only when its own path is the one node was given, and macOS links its temporary folder.
  const dir = realpathSync(scratchDir("ouro-pre-push-exemption-"));
  const git = (...args) => spawnSync("git", ["-c", "user.name=Ari Mendelow", "-c", "user.email=16390116+arimendelow@users.noreply.github.com", ...args], { cwd: dir, encoding: "utf8" });
  // The files this checkout has, not a commit's, so the test reads the scripts as they are here.
  for (const rel of ["package.json", ".github/required-checks.json", "scripts/claims.mjs", "scripts/latest-release.mjs", "scripts/real-clock-ratchet.mjs", "scripts/source-rules.mjs", "scripts/physical-allowed.json", "scripts/layout-animation-allowed.json", "scripts/gradient-known.json", "scripts/ts71.mts", "registry/ouro/lib/ouro/claims-check.mjs", "registry/ouro/lib/ouro/claims.ts"]) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    copyFileSync(rel, join(dir, rel));
  }
  const config = (notLinted) => writeFileSync(join(dir, "claims.config.json"), JSON.stringify({ surfaces: [{ match: "\\.md$", mode: "markdown" }], requiredChecks: ".github/required-checks.json", notLinted }));
  const commit = (message) => {
    git("add", "-A");
    git("commit", "-q", "-m", message);
    return git("rev-parse", "HEAD").stdout.trim();
  };
  symlinkSync(resolve("node_modules"), join(dir, "node_modules"), process.platform === "win32" ? "junction" : "dir");
  writeFileSync(join(dir, ".gitignore"), "node_modules\n");
  git("init", "-q", "-b", "main");
  config([]);
  commit("base");
  git("update-ref", "refs/remotes/origin/main", "HEAD");

  const bin = scratchDir("ouro-gh-exemption-");
  /** Runs the hook as git does, with a `gh` that finds the branch's open pull request with `body`, or none. */
  const push = (sha, body) => {
    const view = body === undefined ? "echo 'no pull requests found' >&2; exit 1" : `printf '%s' '${JSON.stringify({ title: "Skip a page", body, state: "OPEN" })}'`;
    const queue = JSON.stringify({ data: { repository: { pullRequests: { nodes: [] } } } });
    writeFileSync(join(bin, "gh"), `#!/bin/sh\nif [ "$1" = api ]; then printf '%s' '${queue}'; else ${view}; fi\n`);
    chmodSync(join(bin, "gh"), 0o755);
    const script = `import { main } from ${JSON.stringify(pathToFileURL(resolve("scripts/pre-push.mjs")).href)}; process.exitCode = main(process.env, ${JSON.stringify(`${sha} ${sha} refs/heads/feat ${"0".repeat(40)}\n`)}, ${JSON.stringify(dir)});`;
    return spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8", env: sandboxEnv({ CI: "" }, [bin]) });
  };

  config([{ match: "^notes/", mode: "input", reason: "Copied from elsewhere." }]);
  mkdirSync(join(dir, "registry/a"), { recursive: true });
  writeFileSync(join(dir, "registry/a/wait.test.tsx"), 'test("a", async () => {\n  // real clock: the wait is what this proves\n  await wait(5);\n});\n');
  const exempt = commit("Skip the notes");
  const first = push(exempt);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.match(first.stderr, /Not a failure yet: claims\.config\.json: notLinted adds "\^notes\/"; name it in the pull request's description/);
  assert.match(first.stderr, /Not a failure yet: registry\/a\/wait\.test\.tsx has a "\/\/ real clock:" escape/);
  const unnamed = push(exempt, "Skips a folder.");
  assert.equal(unnamed.status, 1, unnamed.stdout + unnamed.stderr);
  assert.match(unnamed.stderr, /^claims\.config\.json: notLinted adds "\^notes\/"; name it/m);
  assert.match(unnamed.stderr, /^registry\/a\/wait\.test\.tsx has a "\/\/ real clock:" escape/m);
  assert.doesNotMatch(unnamed.stderr, /Not a failure yet/);
  const named = push(exempt, "Skips `^notes/`, and registry/a/wait.test.tsx waits on the real clock.");
  assert.equal(named.status, 0, named.stdout + named.stderr);

  // What no description could fix still stops a first push: an exemption with no reason, and a claim in a fragment.
  config([{ match: "^notes/", mode: "input" }]);
  const unreasoned = push(commit("Drop the reason"));
  assert.equal(unreasoned.status, 1, unreasoned.stdout + unreasoned.stderr);
  assert.match(unreasoned.stderr, /with no reason\. Give it one/);
  config([]);
  mkdirSync(join(dir, "changes"), { recursive: true });
  writeFileSync(join(dir, "changes/fast.md"), "- Fix: makes the site 40 percent faster.\n");
  const claimed = push(commit("Add a fragment"));
  assert.equal(claimed.status, 1, claimed.stdout + claimed.stderr);
  assert.match(claimed.stderr, /changes\/fast\.md:1: .*states a number/);
});

test("the pre-push hook prints how to time new tests for the pushed branch, names every file, and lets the push go ahead", () => {
  const dir = realpathSync(repo());
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  for (const file of readdirSync("scripts").filter((name) => /\.mjs$/.test(name) && !/\.test\.mjs$/.test(name))) {
    mkdirSync(join(dir, "scripts"), { recursive: true });
    copyFileSync(join("scripts", file), join(dir, "scripts", file));
  }
  write(".gitignore", "");
  write("scripts/claims.mjs", "");
  const times = (vitest, e2e) => write("scripts/shard-timings.json", JSON.stringify({ vitest, e2e }));
  const git = (...args) => spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd: dir, encoding: "utf8" }).stdout.trim();
  const commit = () => {
    git("add", "-A");
    git("commit", "-q", "-m", "change");
    return git("rev-parse", "HEAD");
  };
  write("test/old.test.tsx", "");
  // A component's own test, a conformance test and a sliced suite need no time.
  for (const file of ["registry/ouro/components/ouro/a/a.test.tsx", "test/conformance/a.test.tsx", "test/controls.test.tsx"]) write(file, "");
  times({ "ouro-chromium (chromium) test/old.test.tsx": 1 }, {});
  const timed = commit();
  write("test/new.test.tsx", "");
  write("site/test/new.test.ts", "");
  write("site/e2e/new.spec.ts", "");
  const untimed = commit();
  const bin = scratchDir("ouro-gh-untimed-");
  writeFileSync(join(bin, "gh"), "#!/bin/sh\nexit 1\n");
  chmodSync(join(bin, "gh"), 0o755);
  const zero = "0".repeat(40);
  const push = (sha, before = "") => spawnSync(process.execPath, [join(dir, "scripts/pre-push.mjs")], {
    cwd: dir, input: `${before}refs/heads/local ${sha} refs/heads/fade ${zero}\n`, encoding: "utf8", env: sandboxEnv({ CI: "" }, [bin]),
  });

  const files = "test/new.test.tsx site/test/new.test.ts site/e2e/new.spec.ts";
  const first = push(untimed);
  assert.equal(first.status, 0, first.stderr);
  assert.ok(first.stderr.includes(`gh workflow run time-tests.yml --ref fade -f files="${files}"`), first.stderr);
  assert.ok(first.stderr.includes(`--only ${files}\n`), first.stderr);

  // A branch deleted and a tag pushed in the same push have no tests to time.
  const several = push(untimed, `(delete) ${zero} refs/heads/old ${timed}\nrefs/tags/v1 ${untimed} refs/tags/v1 ${zero}\n`);
  assert.equal(several.status, 0, several.stderr);
  assert.deepEqual(several.stderr.match(/--ref \S+/g), ["--ref fade"]);

  // It reads the pushed commit, not the one checked out.
  const earlier = push(timed);
  assert.equal(earlier.status, 0, earlier.stderr);
  assert.doesNotMatch(earlier.stderr, /time-tests/);

  times({ "ouro-chromium (chromium) test/old.test.tsx": 1, "ouro-chromium (chromium) test/new.test.tsx": 1, "site (chromium) site/test/new.test.ts": 1 }, { "site/e2e/new.spec.ts": 1 });
  // Times and tests that aren't committed are not in the push.
  assert.ok(push(untimed).stderr.includes(`-f files="${files}"`));
  const whole = commit();
  write("test/draft.test.tsx", "");
  const all = push(whole);
  assert.equal(all.status, 0, all.stderr);
  assert.doesNotMatch(all.stderr, /time-tests|recorded time/);

  // A check that could not run says so, or it would read as every test having a time.
  write("scripts/shard.mjs", "process.exit(1);");
  const broken = push(commit());
  assert.equal(broken.status, 0, broken.stderr);
  assert.match(broken.stderr, /Could not check whether every shared test has a recorded time/);

  const unwritable = spawnSync(process.execPath, ["--input-type=module", "-e", `import { untimedTests } from ${JSON.stringify(pathToFileURL(join(process.cwd(), "scripts/pre-push.mjs")).href)}; console.log(untimedTests(${JSON.stringify(untimed)}, "fade", ${JSON.stringify(dir)}));`], {
    encoding: "utf8", env: { ...process.env, TMPDIR: join(dir, "missing"), TEMP: join(dir, "missing"), TMP: join(dir, "missing") },
  });
  assert.equal(unwritable.status, 0, unwritable.stderr);
  assert.match(unwritable.stdout, /^Could not check/);
});
