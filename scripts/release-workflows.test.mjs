import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sandboxEnv } from "./sandbox.mjs";
import { scratchDir } from "./scratch.mjs";

// The workflow files a release pushes must already be main's tip's (ourostack/ouro-ui#1951): release.yml's guard
// before its push, and release-auto.yml's choice of the commit to release and its waits. Both run here as written,
// against a local bare repository as origin, with no network and a stand-in gh.

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dedent = (block) => block.split("\n").map((line) => line.slice(10)).join("\n");

/** A run block of a step in a workflow, as GitHub reads it (the step's ten-space indent removed). */
const stepRun = (file, name) => {
  const text = readFileSync(join(root, ".github/workflows", file), "utf8");
  const start = text.indexOf(`name: ${name}\n`);
  assert.notEqual(start, -1, `${file} has no ${name} step`);
  const step = text.slice(start).split("\n      - ")[0];
  const lines = step.split("        run: |\n")[1].split("\n");
  const end = lines.findIndex((line) => line !== "" && !line.startsWith(" ".repeat(10)));
  return lines.slice(0, end === -1 ? undefined : end).map((line) => line.slice(10)).join("\n");
};

/** Release auto's retry_fetch and wait_for functions, then its check of the workflow files, as the step runs them. */
const autoCheck = () => {
  const text = readFileSync(join(root, ".github/workflows/release-auto.yml"), "utf8");
  const retryStart = text.indexOf("          retry_fetch() {\n");
  const retryEnd = text.indexOf("\n          }\n", retryStart);
  const fnStart = text.indexOf("          wait_for() {\n");
  const fnEnd = text.indexOf("\n          }\n", fnStart);
  const start = text.indexOf("          # The workflow files Release pushes");
  const end = text.indexOf("          for status in queued in_progress; do");
  assert.ok(retryStart !== -1 && retryEnd > retryStart && fnStart > retryEnd && fnEnd > fnStart && start > fnEnd && end > start, "release-auto.yml has no retry_fetch, wait_for and workflow-file check before the release loop");
  return [
    dedent(text.slice(retryStart, retryEnd + "\n          }".length)),
    dedent(text.slice(fnStart, fnEnd + "\n          }".length)),
    dedent(text.slice(start, end)),
  ].join("\n");
};

/** Git with a fixed identity; `at` (Unix seconds) dates the commits the fixture makes. */
const git = (cwd, ...args) => execFileSync("git", ["-c", "safe.bareRepository=all", ...args], {
  cwd,
  encoding: "utf8",
  env: sandboxEnv({ GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" }),
}).trim();
const gitAt = (cwd, at, ...args) => execFileSync("git", ["-c", "safe.bareRepository=all", ...args], {
  cwd,
  encoding: "utf8",
  env: sandboxEnv({ GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com", GIT_AUTHOR_DATE: `@${at} +0000`, GIT_COMMITTER_DATE: `@${at} +0000` }),
}).trim();
const write = (dir, path, text) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};

/** A bare origin and a work folder with its remote; the work folder is not yet on any commit. */
function repos() {
  const dir = scratchDir("ouro-release-workflows-");
  const origin = join(dir, "origin.git");
  const work = join(dir, "work");
  git(dir, "init", "-q", "--bare", "-b", "main", origin);
  git(dir, "init", "-q", "-b", "main", work);
  git(work, "remote", "add", "origin", pathToFileURL(origin).href);
  return { dir, origin, work };
}

/**
 * origin's main holds the released commit R and, after it, M, which changes app.txt and, when `mainWorkflowsMoved`,
 * the workflows too (ci.yml changed, lane.yml went, new.yml came). The work folder is the release checkout, detached
 * at R. Its release-commit.sh stand-in writes CHANGES.md; TOUCH_WORKFLOW makes it change ci.yml too, and MOVER makes
 * it push that clone's main first.
 */
function fixture({ mainWorkflowsMoved = false } = {}) {
  const { dir, origin, work } = repos();
  const mover = join(dir, "mover");
  write(work, ".github/workflows/ci.yml", "ci: released\n");
  write(work, ".github/workflows/lane.yml", "lane: released\n");
  write(work, "app.txt", "released content\n");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "released");
  const released = git(work, "rev-parse", "HEAD");
  write(work, "app.txt", "main content\n");
  if (mainWorkflowsMoved) {
    write(work, ".github/workflows/ci.yml", "ci: main\n");
    rmSync(join(work, ".github/workflows/lane.yml"));
    write(work, ".github/workflows/new.yml", "new: main\n");
  }
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "main moves on");
  git(work, "push", "-q", "origin", "main");
  git(work, "checkout", "-q", "--detach", released);
  write(work, "scripts/release-commit.sh", '#!/usr/bin/env bash\nprintf "released %s\\n" "$1" > CHANGES.md\nif [ -n "${TOUCH_WORKFLOW:-}" ]; then printf "touched\\n" > .github/workflows/ci.yml; fi\nif [ -n "${MOVER:-}" ]; then git -C "$MOVER" push -q origin main; fi\n');
  chmodSync(join(work, "scripts/release-commit.sh"), 0o755);
  git(dir, "clone", "-q", pathToFileURL(origin).href, mover);
  return { dir, origin, work, mover, released };
}

/**
 * A release v1.0.0 whose release commit sits on R0, and main past R0: optionally a pin-only commit `pinAgeMinutes` ago,
 * then a commit `ageMinutes` ago that changes the workflows and brings a change fragment. Release auto's wait for R0 is
 * then a wait for main's workflows, and the pending change has waited `ageMinutes`.
 */
function ageFixture({ ageMinutes, pinAgeMinutes }) {
  const { dir, origin, work } = repos();
  const now = Math.floor(Date.now() / 1000);
  write(work, ".github/workflows/ci.yml", "ci: released\n");
  write(work, "app.txt", "released content\n");
  git(work, "add", "-A");
  gitAt(work, now - 3 * 3600, "commit", "-q", "-m", "released");
  const released = git(work, "rev-parse", "HEAD");
  git(work, "checkout", "-q", "-b", "release");
  write(work, "CHANGES.md", "released 1.0.0\n");
  git(work, "add", "-A");
  gitAt(work, now - 3 * 3600, "commit", "-q", "-m", "Release v1.0.0");
  git(work, "tag", "v1.0.0");
  git(work, "checkout", "-q", "main");
  if (pinAgeMinutes !== undefined) {
    write(work, "README.md", "Install #v1.0.0.\n");
    git(work, "add", "-A");
    gitAt(work, now - pinAgeMinutes * 60, "commit", "-q", "-m", "Point the docs at a release");
  }
  write(work, ".github/workflows/ci.yml", "ci: main\n");
  write(work, "changes/fresh.md", "- New: a change\n");
  git(work, "add", "-A");
  gitAt(work, now - ageMinutes * 60, "commit", "-q", "-m", "main changes its workflows");
  git(work, "push", "-q", "origin", "main", "refs/tags/v1.0.0");
  git(work, "checkout", "-q", "--detach", released);
  return { dir, origin, work, released };
}

/** Runs release.yml's push step in the work folder, as the release job does, with MAIN_SHA set as the check step sets it. */
function runPush(f, extra = {}) {
  const summary = join(f.dir, "summary.md");
  const output = join(f.dir, "output.txt");
  writeFileSync(output, "");
  const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", stepRun("release.yml", "Push the release branch")], {
    cwd: f.work,
    encoding: "utf8",
    env: sandboxEnv({ BRANCH: "release/v9.9.9", VERSION: "9.9.9", TAG: "v9.9.9", MAIN_SHA: f.released, GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output, ...extra }),
  });
  return { ...result, summary: () => readFileSync(summary, "utf8"), output: () => readFileSync(output, "utf8") };
}

/**
 * Runs Release auto's wait_for and workflow-file check for `sha` in the work folder, with `last` as the newest release's
 * tag. It prints "proceeds" when it lets the release on. The release's scripts are copied in, and `bin` holds a stand-in
 * gh that logs its calls to bin/calls.log.
 */
function runAutoCheck(f, sha, { last = "", bin, extra = {} } = {}) {
  for (const script of ["scheduled-failure.sh", "release-wait.mjs", "changes.mjs"]) {
    mkdirSync(join(f.work, "scripts"), { recursive: true });
    copyFileSync(join(root, "scripts", script), join(f.work, "scripts", script));
    chmodSync(join(f.work, "scripts", script), 0o755);
  }
  const summary = join(f.dir, "summary.md");
  rmSync(summary, { force: true });
  const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", `sha=${sha}\nlast='${last}'\n${autoCheck()}\necho proceeds`], {
    cwd: f.work,
    encoding: "utf8",
    env: sandboxEnv({
      GITHUB_STEP_SUMMARY: summary,
      GITHUB_SERVER_URL: "https://github.com",
      GITHUB_REPOSITORY: "ourostack/ouro-ui",
      GITHUB_RUN_ID: "42",
      GH_REPO: "ourostack/ouro-ui",
      ...extra,
    }, bin ? [bin] : []),
  });
  return { ...result, summary: () => (existsSync(summary) ? readFileSync(summary, "utf8") : "") };
}

/** A stand-in gh: logs each call, and answers `issue list` with nothing, so the issue is opened. */
function stubGh() {
  const bin = scratchDir("ouro-release-wait-bin-");
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env bash\necho "$*" >> "${join(bin, "calls.log")}"\n`);
  chmodSync(join(bin, "gh"), 0o755);
  return bin;
}

/** Whether origin has the release branch. */
const branchPushed = (f) => spawnSync("git", ["-c", "safe.bareRepository=all", "-C", f.origin, "rev-parse", "--verify", "-q", "refs/heads/release/v9.9.9"], { encoding: "utf8" }).status === 0;

test("a release branch pushes the released commit with workflows that equal main's, and its own content", () => {
  const f = fixture();
  const result = runPush(f);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const branch = "refs/heads/release/v9.9.9";
  assert.equal(git(f.origin, "rev-parse", `${branch}^`), f.released);
  assert.equal(git(f.origin, "rev-parse", `${branch}:.github/workflows`), git(f.origin, "rev-parse", "main:.github/workflows"));
  assert.equal(git(f.origin, "show", `${branch}:app.txt`), "released content");
  assert.equal(git(f.origin, "show", `${branch}:CHANGES.md`), "released 9.9.9");
});

test("a release commit that changes a workflow file pushes nothing", () => {
  const f = fixture();
  const result = runPush(f, { TOUCH_WORKFLOW: "1" });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^::error::The workflow files of \S+ and the release commit do not match main's: \.github\/workflows\/ci\.yml\. GitHub/m);
  assert.match(result.summary(), /^The release commit changes these workflow files, which release-commit\.sh must never do:\n- \.github\/workflows\/ci\.yml$/m);
  assert.equal(branchPushed(f), false);
});

test("a release of a commit whose workflows main has moved past pushes nothing", () => {
  const f = fixture({ mainWorkflowsMoved: true });
  const result = runPush(f);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /^::notice title=Release superseded::main moved its workflows past \S+ to \S+; nothing was pushed/m);
  assert.match(result.summary(), /^- \.github\/workflows\/new\.yml$/m);
  assert.match(result.summary(), /ourostack\/ouro-ui#1951/);
  assert.equal(result.output(), "superseded=true\n");
  assert.equal(branchPushed(f), false);
});

test("a superseded release leaves its output new false, and pages, attest and the jobs that follow the tag skip", () => {
  const text = readFileSync(join(root, ".github/workflows/release.yml"), "utf8");
  assert.match(text, /new: \$\{\{ steps\.push\.outputs\.superseded == 'true' && 'false' \|\| steps\.check\.outputs\.new \}\}/);
  const job = (name) => text.split(new RegExp(`^ {2}${name}:$`, "m"))[1]?.split(/^ {2}[a-z-]+:$/m)[0] ?? "";
  for (const name of ["pages", "attest"]) assert.match(job(name), /needs\.release\.outputs\.new != 'false'/, `${name} runs for a release that pushed no tag`);
  const followers = text.split(/^ {2}(?=[a-z-]+:$)/m).filter((block) => /needs\.release\.result == 'success'/.test(block));
  assert.deepEqual(followers.map((block) => block.split(":")[0]), ["docs-pin", "attest"]);
  for (const block of followers) assert.match(block, /needs\.release\.outputs\.new != 'false'/, `${block.split("\n")[0]} runs for a release that pushed no tag`);
  assert.match(job("finish"), /needs: \[release, pages\]/, "finish reports a release whose pages did not follow");
});

test("a workflow change main makes while the release commit is made ends superseded, with nothing pushed", () => {
  const f = fixture();
  write(f.mover, ".github/workflows/ci.yml", "ci: moved\n");
  git(f.mover, "commit", "-q", "-am", "main moves its workflows again");
  const result = runPush(f, { MOVER: f.mover });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(result.output(), "superseded=true\n");
  assert.equal(branchPushed(f), false);
});

test("a release commit that changes a workflow file fails even when main has also moved its workflows", () => {
  const f = fixture({ mainWorkflowsMoved: true });
  const result = runPush(f, { TOUCH_WORKFLOW: "1" });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^::error::.* main's: /m);
  assert.equal(result.output(), "");
  assert.equal(branchPushed(f), false);
});

test("release auto waits for a commit whose workflows main has moved past", () => {
  const f = fixture({ mainWorkflowsMoved: true });
  const result = runAutoCheck(f, f.released);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes(`::notice::main's .github/workflows changed after ${f.released}, so the release waits`), result.stdout);
  assert.match(result.summary(), /^- main's \.github\/workflows changed after \S+, so the release waits/m);
  assert.doesNotMatch(result.stdout, /proceeds/);
});

test("release auto goes on with a commit whose workflows equal main's tip", () => {
  const f = fixture();
  const result = runAutoCheck(f, f.released);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "proceeds\n");
});

test("a wait under an hour says why in the step summary, and opens no issue", () => {
  const f = ageFixture({ ageMinutes: 30 });
  const bin = stubGh();
  const result = runAutoCheck(f, f.released, { last: "v1.0.0", bin });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.summary(), /^- main's \.github\/workflows changed after \S+, so the release waits/m);
  assert.equal(existsSync(join(bin, "calls.log")), false);
});

test("a wait runs from the pending change, not from a pin-only commit that came before it", () => {
  const f = ageFixture({ ageMinutes: 10, pinAgeMinutes: 120 });
  const bin = stubGh();
  const result = runAutoCheck(f, f.released, { last: "v1.0.0", bin });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.summary(), /^- main's \.github\/workflows changed after \S+, so the release waits/m);
  assert.equal(existsSync(join(bin, "calls.log")), false);
});

test("a release that has waited over an hour opens the Release waiting issue and fails release auto", () => {
  const f = ageFixture({ ageMinutes: 120 });
  const bin = stubGh();
  const result = runAutoCheck(f, f.released, { last: "v1.0.0", bin });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /^::error::main's \.github\/workflows changed after \S+, so the release waits .* has waited 120 minutes, over an hour\. Release waiting: https:\/\/github\.com\/ourostack\/ouro-ui\/actions\/runs\/42$/m);
  assert.match(result.summary(), /has waited 120 minutes, over an hour/);
  const calls = readFileSync(join(bin, "calls.log"), "utf8");
  assert.match(calls, /^issue create --title Release waiting --body .*has waited 120 minutes, over an hour/m);
  assert.doesNotMatch(calls, /proceeds/);
});

test("a batched commit whose CommitDate predates the last release uses its PR merged_at instead of alerting", () => {
  // CommitDate is 6 hours ago (even older than v1.0.0^ at 3 hours ago), while PR merged_at is 10 minutes ago.
  const f = ageFixture({ ageMinutes: 360 });
  const tip = git(f.origin, "rev-parse", "main");
  const mergedAt = new Date(Date.now() - 10 * 60_000).toISOString();
  const bin = scratchDir("ouro-release-wait-bin-");
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env bash
echo "$*" >> "${join(bin, "calls.log")}"
case "$*" in
  "api repos/ourostack/ouro-ui/commits/${tip}/pulls")
    printf '[{"base":{"ref":"main"},"merged_at":"%s","merge_commit_sha":"%s"}]\n' "${mergedAt}" "${tip}" ;;
esac
`,
  );
  chmodSync(join(bin, "gh"), 0o755);
  const result = runAutoCheck(f, f.released, { last: "v1.0.0", bin });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const calls = readFileSync(join(bin, "calls.log"), "utf8");
  assert.doesNotMatch(calls, /^issue create/m);
});

test("release auto does not alert when an in-progress Release run is already releasing the pending commit", () => {
  const f = ageFixture({ ageMinutes: 120 });
  const tip = git(f.origin, "rev-parse", "main");
  const bin = scratchDir("ouro-release-wait-bin-");
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env bash
echo "$*" >> "${join(bin, "calls.log")}"
case "$*" in
  "run list --workflow release.yml --status in_progress"*)
    printf '[{"databaseId":999,"displayTitle":"Release v1.0.1 (%s)","headSha":"%s"}]\n' "${tip}" "${tip}" ;;
esac
`,
  );
  chmodSync(join(bin, "gh"), 0o755);
  const result = runAutoCheck(f, f.released, { last: "v1.0.0", bin });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const calls = readFileSync(join(bin, "calls.log"), "utf8");
  assert.doesNotMatch(calls, /^issue create/m);
});

test("every shallow fetch in release-auto.yml goes through retry_fetch", () => {
  const step = stepRun("release-auto.yml", "Release the newest commit whose runs passed");
  const rawFetches = step.match(/\bgit fetch\b/g) ?? [];
  assert.equal(rawFetches.length, 1, "only retry_fetch itself may call git fetch directly");
  const retryCalls = step.match(/\bretry_fetch\s+-q\b/g) ?? [];
  assert.equal(retryCalls.length, 6, "every shallow fetch in release-auto.yml uses retry_fetch");
});

test("release auto retries a shallow fetch that fails twice with a transient git error, and stops after three", () => {
  const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  const makeFailingGit = (failCount) => {
    const bin = scratchDir("ouro-release-fetch-git-");
    const countFile = join(bin, "fetch-count");
    writeFileSync(
      join(bin, "git"),
      `#!/usr/bin/env bash
if [ "\${1:-}" = fetch ]; then
  n=$(cat "${countFile}" 2>/dev/null || echo 0)
  n=$((n + 1))
  echo "$n" > "${countFile}"
  if [ "$n" -le ${failCount} ]; then
    echo "fatal: error processing shallow info: 4" >&2
    exit 128
  fi
fi
exec "${realGit}" "$@"
`,
    );
    chmodSync(join(bin, "git"), 0o755);
    return { bin, countFile };
  };

  const f1 = fixture();
  const g1 = makeFailingGit(2);
  const ok = runAutoCheck(f1, f1.released, { bin: g1.bin, extra: { RETRY_FETCH_SLEEP: "0" } });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.equal(ok.stdout, "proceeds\n");
  assert.equal(readFileSync(g1.countFile, "utf8").trim(), "3");

  const f2 = fixture();
  const g2 = makeFailingGit(3);
  const fail = runAutoCheck(f2, f2.released, { bin: g2.bin, extra: { RETRY_FETCH_SLEEP: "0" } });
  assert.equal(fail.status, 1, fail.stdout + fail.stderr);
  assert.equal(readFileSync(g2.countFile, "utf8").trim(), "3");
});

/**
 * A release checkout for "Prove this release installs from GitHub" (#6855): origin has the pinned release's tag v1.0.0,
 * and the work folder is on the release commit of v9.9.9, whose registry.json pins its same-repo dependencies to
 * #v9.9.9. A stand-in install-test.sh reads what origin's ref names, fails unless that is OURO_GITHUB_SHA, logs each
 * install, and passes or fails each ref at the stage PINNED or CANDIDATE gives ("passed", or the stage it fails at).
 */
function candidateFixture() {
  const { dir, origin, work } = repos();
  write(work, "app.txt", "v1.0.0\n");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "v1.0.0");
  git(work, "tag", "v1.0.0");
  const registry = { name: "ouro", version: "9.9.9", items: [{ name: "button", type: "registry:ui", registryDependencies: ["ourostack/ouro-ui/lib-cn#v9.9.9"] }, { name: "lib-cn", type: "registry:lib" }] };
  write(work, "registry.json", `${JSON.stringify(registry, null, 2)}\n`);
  mkdirSync(join(work, "scripts"), { recursive: true });
  copyFileSync(join(root, "scripts/release-candidate.mjs"), join(work, "scripts/release-candidate.mjs"));
  write(work, "scripts/install-test.sh", `#!/usr/bin/env bash
set -euo pipefail
echo fetch > "$OURO_INSTALL_STAGE"
named=$(git ls-remote origin "refs/tags/$OURO_GITHUB_REF" "refs/heads/$OURO_GITHUB_REF" | awk '{ print $1 }' | head -n 1)
echo "$OURO_GITHUB_REF $OURO_GITHUB_SHA $named" >> "${join(dir, "installs.log")}"
[ "$named" = "$OURO_GITHUB_SHA" ] || exit 1
case $OURO_GITHUB_REF in v1.0.0) result=$PINNED ;; *) result=$CANDIDATE; git show "$OURO_GITHUB_SHA:registry.json" > "${join(dir, "candidate.json")}" ;; esac
echo "$result" > "$OURO_INSTALL_STAGE"
[ "$result" = passed ]
`);
  chmodSync(join(work, "scripts/install-test.sh"), 0o755);
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "Release v9.9.9");
  git(work, "push", "-q", "origin", "HEAD:refs/heads/release/v9.9.9", "refs/tags/v1.0.0");
  return { dir, origin, work, release: git(work, "rev-parse", "HEAD") };
}

/** Runs release.yml's proof step in the release checkout, after a failed install-github on v1.0.0 in main's run 7. */
function runProof(f, extra = {}) {
  const summary = join(f.dir, "summary.md");
  const env = join(f.dir, "env.txt");
  writeFileSync(env, "");
  const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", stepRun("release.yml", "Prove this release installs from GitHub")], {
    cwd: f.work,
    encoding: "utf8",
    env: sandboxEnv({ VERSION: "9.9.9", TAG: "v9.9.9", PINNED_RED: "v1.0.0", PINNED_RUN: "7", RUNNER_TEMP: scratchDir("ouro-release-proof-"), GITHUB_ENV: env, GITHUB_STEP_SUMMARY: summary, GITHUB_SERVER_URL: "https://github.com", GITHUB_REPOSITORY: "ourostack/ouro-ui", GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com", ...extra }),
  });
  const installs = existsSync(join(f.dir, "installs.log")) ? readFileSync(join(f.dir, "installs.log"), "utf8").trim().split("\n") : [];
  const candidateLeft = spawnSync("git", ["-c", "safe.bareRepository=all", "-C", f.origin, "rev-parse", "--verify", "-q", "refs/heads/release-candidate-v9.9.9"], { encoding: "utf8" }).status === 0;
  return { ...result, installs, candidateLeft, env: () => readFileSync(env, "utf8"), summary: () => (existsSync(summary) ? readFileSync(summary, "utf8") : "") };
}

test("after a failed install-github, a release is cleared for its tag only once the pinned release fails again at its code and the release passes the install from GitHub as its candidate", () => {
  const f = candidateFixture();
  const proof = runProof(f, { PINNED: "tsc", CANDIDATE: "passed" });
  assert.equal(proof.status, 0, proof.stdout + proof.stderr);
  // The pinned tag, then the candidate, each read at the commit origin's ref names.
  assert.equal(proof.installs.length, 2, proof.installs.join("\n"));
  assert.match(proof.installs[0], new RegExp(`^v1\\.0\\.0 (\\w{40}) \\1$`));
  const [, candidateRef, candidateSha, named] = /^(\S+) (\w{40}) (\w{40})$/.exec(proof.installs[1]);
  assert.equal(candidateRef, "release-candidate-v9.9.9");
  assert.equal(named, candidateSha);
  assert.equal(git(f.work, "rev-parse", `${candidateSha}^`), f.release);
  assert.equal(readFileSync(join(f.dir, "candidate.json"), "utf8").includes('"ourostack/ouro-ui/lib-cn#release-candidate-v9.9.9"'), true);
  assert.equal(proof.candidateLeft, false, "the candidate branch is deleted");
  assert.match(proof.env(), new RegExp(`^CANDIDATE_PASSED=${f.release}$`, "m"));
  assert.match(proof.summary(), /failed again here at its tsc stage/);
});

test("the proof step refuses when the pinned release now passes, fails before its code is checked, or the candidate fails, and clears no tag", () => {
  for (const [pinned, candidate, message, tried] of [
    ["passed", "passed", /v1\.0\.0 installs from GitHub now, though main's run 7 failed it/, 1],
    ["add", "passed", /v1\.0\.0 failed the install at 'add', not at its type check, build or runtime checks/, 1],
    ["fetch", "passed", /failed the install at 'fetch'/, 1],
    ["runtime", "tsc", /v9\.9\.9 failed the install from GitHub at its candidate \w{40}, at its 'tsc' stage/, 2],
    ["build", "add", /at its 'add' stage/, 2],
  ]) {
    const f = candidateFixture();
    const proof = runProof(f, { PINNED: pinned, CANDIDATE: candidate });
    assert.notEqual(proof.status, 0, `${pinned}/${candidate}: ${proof.stdout}`);
    assert.match(proof.stdout + proof.stderr, message);
    assert.equal(proof.installs.length, tried, proof.installs.join("\n"));
    assert.doesNotMatch(proof.env(), /CANDIDATE_PASSED/);
    // A candidate branch that was pushed is named for the cleanup step, which deletes it.
    if (tried === 2) assert.match(proof.env(), /^CANDIDATE_BRANCH=release-candidate-v9\.9\.9$/m);
  }
});

/** The check step's lines that judge main's install-github, run with that job's conclusion. */
function judgeInstallGithub(conclusion) {
  const run = stepRun("release.yml", "Check the version, the tag and main's CI");
  const start = run.indexOf("  github=$(awk");
  const end = run.indexOf("\n  fi\n", start);
  assert.ok(start !== -1 && end > start, "the check step judges install-github");
  const dir = scratchDir("ouro-release-judge-");
  const env = join(dir, "env.txt");
  writeFileSync(env, "");
  write(dir, "scripts/latest-release.mjs", 'console.log("v1.0.0");\n');
  const body = run.slice(start, end + "\n  fi".length).split("\n").map((line) => line.slice(2)).join("\n");
  const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", `jobs=$(printf 'install-github\\t%s\\n' "$CONCLUSION")\n${body}\necho judged`], { cwd: dir, encoding: "utf8", env: sandboxEnv({ CONCLUSION: conclusion, GITHUB_ENV: env, TAG: "v9.9.9", own: "7", sha: "abc" }) });
  return { ...result, env: readFileSync(env, "utf8") };
}

test("a failed install-github sends the release on to the proof step, and any other conclusion but success stops it", () => {
  const passed = judgeInstallGithub("success");
  assert.match(passed.stdout, /judged/);
  assert.equal(passed.env, "");
  const failed = judgeInstallGithub("failure");
  assert.match(failed.stdout, /judged/);
  assert.match(failed.env, /^PINNED_RED=v1\.0\.0$/m);
  assert.match(failed.env, /^PINNED_RUN=7$/m);
  for (const conclusion of ["cancelled", "skipped", "timed_out", ""]) {
    const stopped = judgeInstallGithub(conclusion);
    assert.notEqual(stopped.status, 0, conclusion);
    assert.match(stopped.stdout, /not success: the install a user runs today must pass before a release/, conclusion);
    assert.doesNotMatch(stopped.env, /PINNED_RED/, conclusion);
  }
});

test("the tag step tags after a failed install-github only the commit the proof step cleared", () => {
  const run = stepRun("release.yml", "Tag and publish the release");
  const guard = run.split("\n").find((line) => line.includes("CANDIDATE_PASSED"));
  assert.ok(guard, "the tag step checks CANDIDATE_PASSED");
  const f = candidateFixture();
  const tags = (extra) => spawnSync("bash", ["-e", "-c", `${guard}\necho tags`], { cwd: f.work, encoding: "utf8", env: sandboxEnv({ TAG: "v9.9.9", ...extra }) });
  assert.match(tags({}).stdout, /tags/);
  assert.match(tags({ PINNED_RED: "v1.0.0", CANDIDATE_PASSED: f.release }).stdout, /tags/);
  for (const passed of ["", "0".repeat(40)]) {
    const refused = tags({ PINNED_RED: "v1.0.0", CANDIDATE_PASSED: passed });
    assert.notEqual(refused.status, 0);
    assert.match(refused.stdout, /install-github failed on v1\.0\.0 and v9\.9\.9 did not pass the install from GitHub/);
  }
});
