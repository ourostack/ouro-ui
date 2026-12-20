import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import { expectedReads } from "./release-proof.mjs";
import { sandboxEnv } from "./sandbox.mjs";
import { scratchDir } from "./scratch.mjs";

// release.yml after main's install-github failed on an incompatibility .github/release-pin-incompatibility.json records
// (#6855): the release job pushes a candidate and tags nothing, the prove job installs from GitHub with no credentials
// that can write, and the proven job publishes once its own code has checked the evidence. Each step runs here as
// written, against a local bare repository as origin, with no network.

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const release = readFileSync(join(root, ".github/workflows/release.yml"), "utf8");

/** A step's run block, as GitHub reads it, found by name within the job. */
function stepRun(job, name) {
  const block = release.split(new RegExp(`^ {2}${job}:\\n`, "m"))[1].split(/^ {2}[\w-]+:\n/m)[0];
  const start = block.indexOf(`name: ${name}\n`);
  assert.notEqual(start, -1, `${job} has no ${name} step`);
  const step = block.slice(start).split("\n      - ")[0];
  const alias = step.match(/^ {8}run: \*([\w-]+)$/m)?.[1];
  const text = alias ? release.slice(release.indexOf(`run: &${alias} |\n`) - 8) : step;
  const lines = text.split(/^ {8}run: (?:&[\w-]+ )?\|\n/m)[1].split("\n");
  const end = lines.findIndex((line) => line !== "" && !line.startsWith(" ".repeat(10)));
  return lines.slice(0, end === -1 ? undefined : end).map((line) => line.slice(10)).join("\n");
}

const identity = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
const git = (cwd, ...args) => execFileSync("git", ["-c", "safe.bareRepository=all", ...args], { cwd, encoding: "utf8", env: sandboxEnv(identity) }).trim();
const write = (dir, path, text) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};
const named = (f, ref) => spawnSync("git", ["-c", "safe.bareRepository=all", "-C", f.origin, "rev-parse", "--verify", "-q", ref], { encoding: "utf8" }).stdout.trim();
const run = (f, script, env, bins = []) => {
  const output = join(f.dir, "output.txt");
  const genv = join(f.dir, "env.txt");
  writeFileSync(output, "");
  writeFileSync(genv, "");
  // As GitHub runs a step with no shell named: bash -e, without pipefail.
  const result = spawnSync("bash", ["--noprofile", "--norc", "-e", "-c", script], {
    cwd: f.work,
    encoding: "utf8",
    env: sandboxEnv({ ...identity, RUNNER_TEMP: scratchDir("ouro-release-proof-temp-"), GITHUB_OUTPUT: output, GITHUB_ENV: genv, GITHUB_STEP_SUMMARY: join(f.dir, "summary.md"), ...env }, bins),
  });
  return { ...result, output: readFileSync(output, "utf8"), env: readFileSync(genv, "utf8") };
};
/** A folder holding a `gh` that prints `out` and exits with `status`, whatever it is asked. */
const fakeGh = (out, status = 0) => {
  const bin = scratchDir("ouro-release-proof-gh-");
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env bash\nprintf '%s' ${JSON.stringify(out)} >&2\nexit ${status}\n`);
  chmodSync(join(bin, "gh"), 0o755);
  return bin;
};

const ERROR = "src/components/ouro/button/button.tsx(1,1): error TS2322: Type 'string | null' is not assignable to type 'string | undefined'.";
const registryAt = (version) => ({
  name: "ouro",
  ...(version ? { version } : {}),
  items: [
    { name: "ouro-base", type: "registry:item", css: {} },
    { name: "button", type: "registry:ui", files: [{ path: "registry/ouro/components/ouro/button/button.tsx", target: "@components/ouro/button/button.tsx" }], registryDependencies: [`ourostack/ouro-ui/lib-cn${version ? `#v${version}` : ""}`] },
    { name: "lib-cn", type: "registry:lib", files: [{ path: "registry/ouro/lib/ouro/cn.ts", target: "@lib/ouro/cn.ts" }] },
  ],
});

/**
 * origin's main is M, with this checkout's scripts and an incident record for v1.0.0 (the pin, an earlier commit);
 * release/v9.9.9 is the release commit R on M, its registry.json released at 9.9.9. The work folder is on R.
 */
function fixture() {
  const dir = scratchDir("ouro-release-proof-");
  const origin = join(dir, "origin.git");
  const work = join(dir, "work");
  git(dir, "init", "-q", "--bare", "-b", "main", origin);
  git(dir, "init", "-q", "-b", "main", work);
  git(work, "remote", "add", "origin", pathToFileURL(origin).href);
  write(work, ".github/workflows/ci.yml", "ci: main\n");
  write(work, "registry.json", `${JSON.stringify(registryAt("1.0.0"), null, 2)}\n`);
  write(work, "package.json", `${JSON.stringify({ name: "ouro-ui", ouro: { latestRelease: "v1.0.0" } }, null, 2)}\n`);
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "v1.0.0");
  git(work, "tag", "v1.0.0");
  const pin = git(work, "rev-parse", "HEAD");
  mkdirSync(join(work, "scripts"), { recursive: true });
  for (const script of ["release-candidate.mjs", "release-proof.mjs", "push-new-ref.sh"]) copyFileSync(join(root, "scripts", script), join(work, "scripts", script));
  chmodSync(join(work, "scripts/push-new-ref.sh"), 0o755);
  write(work, ".github/release-pin-incompatibility.json", `${JSON.stringify({ issue: 6855, pin: "v1.0.0", sha: pin, baseUi: "1.10.0", errors: [ERROR] }, null, 2)}\n`);
  git(work, "rm", "-q", "--cached", "registry.json");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "main");
  const main = git(work, "rev-parse", "HEAD");
  write(work, "registry.json", `${JSON.stringify(registryAt("9.9.9"), null, 2)}\n`);
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "Release v9.9.9");
  const releaseSha = git(work, "rev-parse", "HEAD");
  git(work, "push", "-q", "origin", `${main}:refs/heads/main`, "refs/tags/v1.0.0", `${releaseSha}:refs/heads/release/v9.9.9`);
  return { dir, origin, work, pin, main, release: releaseSha };
}

/** Runs "Push the release candidate" in run 42, attempt 1. */
const pushCandidate = (f, env = {}) => run(f, stepRun("release", "Push the release candidate"), { VERSION: "9.9.9", TAG: "v9.9.9", GITHUB_RUN_ID: "42", GITHUB_RUN_ATTEMPT: "1", ...env });
const CANDIDATE = "release-candidate-v9.9.9-42-1";

test("the release job pushes the candidate as a new branch named for its run, one commit on the release commit, and tags nothing", () => {
  const f = fixture();
  const pushed = pushCandidate(f);
  assert.equal(pushed.status, 0, pushed.stdout + pushed.stderr);
  const candidate = named(f, `refs/heads/${CANDIDATE}`);
  assert.match(pushed.output, new RegExp(`^release_sha=${f.release}\ncandidate=${CANDIDATE}\ncandidate_sha=${candidate}\n$`));
  assert.equal(git(f.work, "rev-parse", `${candidate}^`), f.release);
  assert.ok(git(f.work, "show", `${candidate}:registry.json`).includes(`"ourostack/ouro-ui/lib-cn#${CANDIDATE}"`));
  assert.equal(named(f, "refs/tags/v9.9.9"), "");
  assert.equal(release.match(/^ {2}release:\n[\s\S]*?^ {2}prove:\n/m)[0].includes('scripts/push-new-ref.sh "$candidate_sha" "refs/heads/$candidate"'), true, "the push is creation only, with git's word for it");
});

test("the release job never moves a candidate branch someone else already holds, nor claims one already on its own commit", () => {
  const f = fixture();
  git(f.work, "push", "-q", "origin", `${f.main}:refs/heads/${CANDIDATE}`);
  const pushed = pushCandidate(f);
  assert.notEqual(pushed.status, 0, pushed.stdout);
  assert.equal(named(f, `refs/heads/${CANDIDATE}`), f.main);
  assert.equal(pushed.output, "");
  // The same name already on the very commit this run makes: git calls that up to date, and it is still not this run's.
  const g = fixture();
  const at = { GIT_AUTHOR_DATE: "2026-12-19T12:00:00Z", GIT_COMMITTER_DATE: "2026-12-19T12:00:00Z" };
  assert.equal(pushCandidate(g, at).status, 0);
  const again = pushCandidate(g, at);
  assert.notEqual(again.status, 0, again.stdout);
  assert.match(again.stdout, /already names \w{40} on origin, so this run did not create it/);
  assert.equal(again.output, "");
});

/** Evidence as install-test.sh leaves it for an arm at `sha`, read from that commit's registry.json, with `change`. */
function evidence(dir, f, sha, outcome, change = {}) {
  const registry = JSON.parse(git(f.work, "show", `${sha}:registry.json`));
  const items = ["ouro-base", ...registry.items.filter((item) => item.type === "registry:ui").map((item) => item.name)];
  const files = {
    refs: `before ${sha}\nafter ${sha}\n`,
    items: `${items.join("\n")}\n`,
    fetches: `${[...expectedReads(registry, items, sha)].map((url) => `200 ${url}`).join("\n")}\n`,
    "base-ui": "1.10.0\n",
    installed: "1200 src/components/ouro/button/button.tsx\n300 src/lib/ouro/cn.ts\n",
    "components.json": JSON.stringify({ aliases: { components: "~/components", lib: "~/lib" } }),
    paths: JSON.stringify({ "~/*": ["./src/*"] }),
    ...outcome,
    ...change,
  };
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) if (text !== undefined) writeFileSync(join(dir, name), text);
}

/** Pushes a commit to origin's main that `change` makes in a fresh clone. */
function onMain(f, change) {
  const mover = join(f.dir, "mover");
  git(f.dir, "clone", "-q", pathToFileURL(f.origin).href, mover);
  change(mover);
  git(mover, "add", "-A");
  git(mover, "commit", "-qm", "main moves on");
  git(mover, "push", "-q", "origin", "main");
}

/** A pushed candidate, its evidence and the proven job's environment; `change` edits the evidence or the environment. */
function proven({ pin = {}, candidate = {}, env = {}, after } = {}) {
  const f = fixture();
  assert.equal(pushCandidate(f).status, 0);
  const candidateSha = named(f, `refs/heads/${CANDIDATE}`);
  const temp = scratchDir("ouro-release-proven-temp-");
  writeFileSync(join(temp, "proof.md"), "proof\n");
  evidence(join(temp, "evidence/pin"), f, f.pin, { exit: "2\n", outer: "2\n", stage: "tsc\n", add: "added\n", tsc: `${ERROR}\n` }, pin);
  evidence(join(temp, "evidence/candidate"), f, candidateSha, { exit: "0\n", outer: "0\n", stage: "passed\n", add: "added\n", tsc: "", build: "built\n", runtime: "install check: shadcn app passes (runtime)\nNo test files found\n" }, candidate);
  after?.(f, candidateSha);
  const result = run(f, stepRun("proven", "Check the proof"), {
    RUNNER_TEMP: temp,
    VERSION: "9.9.9",
    TAG: "v9.9.9",
    BRANCH: "release/v9.9.9",
    MAIN_SHA: f.main,
    PINNED_RED: "v1.0.0",
    PIN_SHA: f.pin,
    RELEASE_SHA: f.release,
    CANDIDATE,
    CANDIDATE_SHA: candidateSha,
    PROVE_RESULT: "success",
    ...env,
  });
  return { ...result, f, candidateSha, temp };
}

test("the proven job clears its own release commit for the tag once the evidence, both commits and what GitHub holds all agree", () => {
  const ok = proven();
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  // Another edit to main's package.json, its pin unchanged, is no newer main.
  const edited = proven({ after: (f) => onMain(f, (mover) => write(mover, "package.json", `${JSON.stringify({ name: "ouro-ui", description: "moved", ouro: { latestRelease: "v1.0.0" } }, null, 2)}\n`)) });
  assert.equal(edited.status, 0, edited.stdout + edited.stderr);
  assert.equal(ok.env, `CANDIDATE_PASSED=${ok.f.release}\nPROVEN=true\n`);
  assert.match(readFileSync(join(ok.temp, "proof.md"), "utf8"), /`v1\.0\.0` showed the recorded incompatibility again, and `v9\.9\.9` \(`\w{40}`\) passed the whole install from GitHub as candidate/);
});

test("the proven job clears nothing when the proof did not finish, its evidence is short of the record, or GitHub moved: the branches, the pin, main's workflows, pin or record", () => {
  const cases = [
    [{ env: { PROVE_RESULT: "failure" } }, /did not run to the end \(failure\)/],
    [{ env: { PROVE_RESULT: "cancelled" } }, /did not run to the end \(cancelled\)/],
    [{ pin: { exit: "0\n", outer: "0\n" } }, /its install passed/],
    [{ candidate: { outer: "124\n" } }, /the candidate: the install was stopped from outside/],
    [{ pin: { tsc: `${ERROR}\nsrc/x.tsx(2,2): error TS2304: Cannot find name 'y'.\n` } }, /its type errors were/],
    [{ candidate: { runtime: "" } }, /runtime checks never said/],
    [{ candidate: { "base-ui": "1.9.0\n" } }, /@base-ui\/react 1\.9\.0, not 1\.10\.0/],
    [{ after: (f) => git(f.work, "push", "-q", "--force", "origin", `${f.main}:refs/heads/release/v9.9.9`) }, /release\/v9\.9\.9 no longer names/],
    [{ after: (f) => git(f.work, "push", "-q", "--force", "origin", `${f.release}:refs/heads/${CANDIDATE}`) }, new RegExp(`${CANDIDATE} no longer names`)],
    [
      {
        after: (f) => {
          const mover = join(f.dir, "mover");
          git(f.dir, "clone", "-q", pathToFileURL(f.origin).href, mover);
          write(mover, ".github/workflows/ci.yml", "ci: moved\n");
          git(mover, "commit", "-qam", "main moves its workflows");
          git(mover, "push", "-q", "origin", "main");
        },
      },
      /main's workflows moved past/,
    ],
    [{ after: (f) => git(f.work, "push", "-q", "--force", "origin", `${f.main}:refs/tags/v1.0.0`) }, /v1\.0\.0 names \w{40} now, not \w{40}, the commit whose install failed/],
    [{ after: (f) => git(f.work, "push", "-q", "origin", ":refs/tags/v1.0.0") }, /v1\.0\.0 names nothing now/],
    [{ after: (f) => onMain(f, (mover) => write(mover, "package.json", `${JSON.stringify({ ouro: { latestRelease: "v1.0.1" } })}\n`)) }, /main pins v1\.0\.1 now, not v1\.0\.0/],
    [{ after: (f) => onMain(f, (mover) => write(mover, ".github/release-pin-incompatibility.json", `${JSON.stringify({ issue: 6855, pin: "v1.0.0", sha: f.pin, baseUi: "1.10.0", errors: [ERROR, ERROR] })}\n`)) }, /main's \.github\/release-pin-incompatibility\.json is not the record/],
    [{ after: (f) => onMain(f, (mover) => git(mover, "rm", "-q", ".github/release-pin-incompatibility.json")) }, /main's \.github\/release-pin-incompatibility\.json is not the record/],
  ];
  for (const [change, problem] of cases) {
    const refused = proven(change);
    assert.notEqual(refused.status, 0, String(problem));
    assert.match(refused.stdout + refused.stderr, problem);
    assert.doesNotMatch(refused.env, /PROVEN=true|CANDIDATE_PASSED/);
    // Only a newer main hands the release on (the handoff job): its workflows, its pin or its record moved. Every other
    // refusal does not.
    assert.equal(refused.output, /main's workflows moved past|main pins|not the record/.test(String(problem)) ? "superseded=true\n" : "", String(problem));
  }
});

test("the proven job deletes the candidate only while it still names the candidate, and fails rather than delete a replacement", () => {
  const f = fixture();
  assert.equal(pushCandidate(f).status, 0);
  const candidateSha = named(f, `refs/heads/${CANDIDATE}`);
  const remove = (sha) => run(f, stepRun("proven", "Delete the release candidate"), { CANDIDATE, CANDIDATE_SHA: sha });
  assert.notEqual(remove(f.main).status, 0, "a lease on another commit deletes nothing");
  assert.equal(named(f, `refs/heads/${CANDIDATE}`), candidateSha);
  assert.equal(remove(candidateSha).status, 0);
  assert.equal(named(f, `refs/heads/${CANDIDATE}`), "");
  git(f.work, "push", "-q", "origin", `${f.main}:refs/heads/${CANDIDATE}`);
  assert.notEqual(remove(candidateSha).status, 0, "a branch someone made again under the name is left, and the job fails");
  assert.equal(named(f, `refs/heads/${CANDIDATE}`), f.main);
});

/** main's install-github log as GitHub serves it, for the pin v1.0.0: its type check failed with `errors`, or it stopped earlier. */
const mainLog = ({ errors = [ERROR], setup = false } = {}) =>
  [
    '##[group]Run scripts/install-test.sh github "$RUNNER_TEMP/app"',
    "##[endgroup]",
    ...(setup ? [] : ["##[group]Every component in v1.0.0 from GitHub at that tag", "##[endgroup]", "##[group]Type check, build and v1.0.0's runtime checks", ...errors.map((line) => `##[error]${line}`)]),
    "##[error]Process completed with exit code 1.",
    "Post job cleanup.",
  ]
    .map((line) => `2026-12-19T17:54:29.8293955Z ${line}`)
    .join("\n");

/** A gh that answers the check step's reads of main's run 7 from `answers`, as GitHub would after its --jq. */
function mainRunGh(f, answers = {}) {
  const bin = scratchDir("ouro-release-main-gh-");
  const a = { own: "7", conclusion: "failure", run: `${f.main}\tmain\tpush\t1`, install: '99\tfailure\tRun scripts/install-test.sh github "$RUNNER_TEMP/app"', log: mainLog(), ...answers };
  for (const [name, text] of Object.entries(a)) writeFileSync(join(bin, name), text);
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "${join(bin, "calls")}"
case "$*" in
  "run list --workflow ci.yml"*) cat "${join(bin, "own")}" ;;
  "run list"*) ;;
  *"/actions/runs/7/jobs?"*) printf 'install-github\\t%s\\n' "$(cat "${join(bin, "conclusion")}")" ;;
  *"/actions/runs/7/attempts/"*) cat "${join(bin, "install")}" ;;
  *"/actions/runs/7 "*) [ "${a.run}" != fail ] && printf '%s\\n' "$(cat "${join(bin, "run")}")" ;;
  # As gh does, a job log, which holds terminal escape sequences, is written to a file only when asked to.
  *"/actions/jobs/99/logs --allow-escape-sequences"*) cat "${join(bin, "log")}" ;;
  *"/actions/jobs/99/logs"*) echo "the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway" >&2; exit 1 ;;
  *) exit 64 ;;
esac
`,
  );
  chmodSync(join(bin, "gh"), 0o755);
  return bin;
}

/** The check step's lines that judge main's own run and its install-github, from `answers`, in a checkout of `f`'s main. */
function judge(f, conclusion, answers = {}) {
  const runText = stepRun("release", "Check the version, the tag and main's CI");
  const start = runText.indexOf("own=$(gh run list");
  const end = runText.indexOf("\nfi\n", start);
  assert.ok(start !== -1 && end > start, "the check step judges install-github");
  write(f.work, "scripts/latest-release.mjs", 'console.log("v1.0.0");\n');
  const body = runText.slice(start, end + "\nfi".length);
  return run(f, `git checkout -q ${f.main} -- .github scripts/release-proof.mjs\n${body}\necho judged`, { TAG: "v9.9.9", sha: f.main, GITHUB_REPOSITORY: "ourostack/ouro-ui" }, [mainRunGh(f, { conclusion, ...answers })]);
}

test("a failed install-github sends the release on to prove itself only for the recorded pin and commit, and anything but success otherwise stops it", () => {
  const f = fixture();
  const passed = judge(f, "success");
  assert.match(passed.stdout, /judged/);
  assert.equal(passed.env + passed.output, "");
  const failed = judge(f, "failure");
  assert.match(failed.stdout, /judged/, failed.stderr);
  assert.equal(failed.env, "PINNED_RED=v1.0.0\nPINNED_RUN=7\n");
  assert.equal(failed.output, `pin=v1.0.0\npin_sha=${f.pin}\n`);
  for (const conclusion of ["cancelled", "skipped", "timed_out", ""]) {
    const stopped = judge(f, conclusion);
    assert.notEqual(stopped.status, 0, conclusion);
    assert.match(stopped.stdout, /not success: the install a user runs today must pass before a release/, conclusion);
    assert.equal(stopped.env, "", conclusion);
  }
  // Without the record, or with one for another commit, a failure stops the release as it always did.
  for (const record of [null, JSON.stringify({ issue: 6855, pin: "v1.0.0", sha: f.main, baseUi: "1.10.0", errors: [ERROR] })]) {
    const g = fixture();
    if (record === null) git(g.work, "rm", "-q", ".github/release-pin-incompatibility.json");
    else write(g.work, ".github/release-pin-incompatibility.json", record);
    git(g.work, "commit", "-qam", "record");
    g.main = git(g.work, "rev-parse", "HEAD");
    const stopped = judge(g, "failure");
    assert.notEqual(stopped.status, 0, String(record));
    assert.match(stopped.stdout, /install-github is 'failure'/);
    assert.equal(stopped.env, "");
  }
});

test("main's own run on this commit must exist, and its failure must be the recorded one: in its install, at the pin's type check, with exactly those errors", () => {
  const f = fixture();
  const none = judge(f, "success", { own: "" });
  assert.notEqual(none.status, 0);
  assert.match(none.stdout, /main has no CI run of its own on \w{40}/);
  const cases = [
    [{ run: "fail" }, /the run could not be read/],
    [{ run: `${"a".repeat(40)}\tmain\tpush\t1` }, /the run is not main's own on this commit/],
    [{ run: `${f.main}\tfeature\tpush\t1` }, /the run is not main's own on this commit/],
    [{ run: `${f.main}\tmain\tpull_request\t1` }, /the run is not main's own on this commit/],
    [{ install: "" }, /attempt 1 does not have exactly one install-github job/],
    [{ install: '99\tfailure\tRun scripts/install-test.sh github "$RUNNER_TEMP/app"\n98\tfailure\tRun scripts/install-test.sh github "$RUNNER_TEMP/app"' }, /does not have exactly one install-github job/],
    [{ install: "99\tfailure\tRun actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1" }, /with the failed steps 'Run actions\/checkout[^']*', not in its install alone/],
    [{ install: '99\tfailure\tRun pnpm/action-setup@73e4|Run scripts/install-test.sh github "$RUNNER_TEMP/app"' }, /not in its install alone/],
    [{ log: mainLog({ setup: true }) }, /its log does not show it: release-proof: main's install-github never added v1\.0\.0's components/],
    [{ log: mainLog({ errors: ["src/x.tsx(1,1): error TS2304: Cannot find name 'y'."] }) }, /its log does not show it: [^\n]*showed the type errors/],
  ];
  for (const [answers, problem] of cases) {
    const stopped = judge(f, "failure", answers);
    assert.notEqual(stopped.status, 0, JSON.stringify(answers));
    assert.match(stopped.stdout, problem, JSON.stringify(answers));
    assert.match(stopped.stdout, /so it is not the incompatibility \.github\/release-pin-incompatibility\.json records/);
    assert.equal(stopped.env + stopped.output, "", JSON.stringify(answers));
  }
  // The attempt it reads is the run's own, not the first.
  const second = judge(f, "failure", { run: `${f.main}\tmain\tworkflow_dispatch\t2` });
  assert.match(second.stdout, /judged/, second.stdout + second.stderr);
});

test("the tag step tags after a recorded incompatibility only the release commit the proven job cleared", () => {
  const block = release.split(/^ {2}release:\n/m)[1];
  const guard = block.split("\n").find((line) => line.includes("CANDIDATE_PASSED"));
  assert.ok(guard, "the tag step checks CANDIDATE_PASSED");
  const f = fixture();
  const tags = (env) => run(f, `${guard.trim()}\necho tags`, { TAG: "v9.9.9", ...env });
  assert.match(tags({}).stdout, /tags/);
  assert.match(tags({ PINNED_RED: "v1.0.0", CANDIDATE_PASSED: f.release }).stdout, /tags/);
  for (const passed of ["", f.main]) {
    const refused = tags({ PINNED_RED: "v1.0.0", CANDIDATE_PASSED: passed });
    assert.notEqual(refused.status, 0);
    assert.match(refused.stdout, /install-github failed on v1\.0\.0 and v9\.9\.9 did not pass the install from GitHub/);
  }
});

/** Each job's `if:` and needs, and whether GitHub would start it given each need's result and outputs. */
const jobs = Object.fromEntries(
  [...release.matchAll(/^ {2}([\w-]+):\n([\s\S]*?)(?=^ {2}[\w-]+:\n|(?![\s\S]))/gm)]
    .filter(([, , block]) => /^ {4}runs-on:/m.test(block))
    .map(([, id, block]) => [id, { condition: block.match(/^ {4}if: \$\{\{ (.+) \}\}$/m)?.[1], needs: (block.match(/^ {4}needs: (.+)$/m)?.[1] ?? "").replace(/[[\]]/g, "").split(",").map((need) => need.trim()).filter(Boolean) }]),
);
function starts(id, needs, cancelled = false) {
  const { condition, needs: names } = jobs[id];
  const status = condition && /\b(always|cancelled|success|failure)\(\)/.test(condition);
  if (!status && (cancelled || names.some((name) => needs[name].result !== "success"))) return false;
  if (!condition) return true;
  const context = { needs: Object.fromEntries(Object.entries(needs).map(([name, need]) => [name, { result: need.result, outputs: new Proxy(need.outputs ?? {}, { get: (o, k) => o[k] ?? "" }) }])), always: () => true, cancelled: () => cancelled };
  return Boolean(runInNewContext(condition.replace(/([!=])=/g, "$1=="), context));
}

test("pages, docs-pin, attest and finish wait for the release to be published by whichever job publishes it, and stay out of the way otherwise", () => {
  const out = (result, outputs) => ({ result, outputs });
  const normal = { release: out("success", { new: "true", published: "true", proving: "false" }), prove: out("skipped"), proven: out("skipped") };
  const scenarios = {
    "normal success, proof skipped": [normal, { prove: false, proven: false, pages: true, "docs-pin": true, attest: true }],
    "recovery published": [{ release: out("success", { new: "true", published: "false", proving: "true" }), prove: out("success"), proven: out("success", { published: "true" }) }, { prove: true, proven: true, pages: true, "docs-pin": true, attest: true }],
    "proof failed": [{ release: out("success", { new: "true", published: "false", proving: "true" }), prove: out("failure"), proven: out("failure", { published: "false" }) }, { prove: true, proven: true, pages: false, "docs-pin": false, attest: false }],
    superseded: [{ release: out("success", { new: "false", published: "false", proving: "false" }), prove: out("skipped"), proven: out("skipped") }, { prove: false, proven: false, pages: false, "docs-pin": false, attest: false }],
    "already released": [{ release: out("success", { new: "false", published: "false", proving: "false" }), prove: out("skipped"), proven: out("skipped") }, { prove: false, proven: false, pages: false, "docs-pin": false, attest: false }],
    "release failed before its tag": [{ release: out("failure", { new: "true", published: "false", proving: "false" }), prove: out("skipped"), proven: out("skipped") }, { prove: false, proven: false, pages: false, "docs-pin": false, attest: false }],
  };
  for (const [name, [needs, expected]] of Object.entries(scenarios)) {
    for (const [id, want] of Object.entries(expected)) assert.equal(starts(id, needs), want, `${name}: ${id}`);
  }
  // A cancelled run still cleans up the candidate, and publishes nothing more.
  const proving = { release: out("success", { new: "true", published: "false", proving: "true" }), prove: out("cancelled"), proven: out("cancelled", { published: "false" }) };
  assert.equal(starts("proven", proving, true), true);
  for (const id of ["pages", "docs-pin", "attest"]) assert.equal(starts(id, proving, true), false, id);
  // finish reports a tag whose Pages did not follow, on either path, and a proof that failed after the release job.
  const finish = (needs) => starts("finish", { ...needs, pages: needs.pages ?? out("skipped") });
  assert.equal(finish({ ...normal, pages: out("success") }), false);
  assert.equal(finish({ ...normal, pages: out("failure") }), true);
  assert.equal(finish({ release: out("success", { new: "true", proving: "true" }), prove: out("success"), proven: out("success", { published: "true" }), pages: out("success") }), false);
  assert.equal(finish({ release: out("success", { new: "true", proving: "true" }), prove: out("failure"), proven: out("failure") }), true);
  assert.equal(finish({ release: out("success", { new: "false", proving: "false" }), prove: out("skipped"), proven: out("skipped") }), false);
});

test("the prove job installs with no token that can write and no saved credentials, and the proven job alone may push", () => {
  const block = (id) => release.split(new RegExp(`^ {2}${id}:\\n`, "m"))[1].split(/^ {2}[\w-]+:\n/m)[0];
  const prove = block("prove");
  assert.match(prove, /^ {4}permissions:\n {6}contents: read # [^\n]+\n {4}#/m);
  assert.doesNotMatch(prove, /GH_TOKEN|secrets\.|github\.token|: write/);
  assert.match(prove, /persist-credentials: false/);
  assert.match(prove, /^ {4}timeout-minutes: 25$/m);
  assert.equal((prove.match(/timeout 600 scripts\/install-test\.sh github/g) ?? []).length, 1);
  assert.match(prove, /arm pin "\$PIN" "\$PIN_SHA"\n\s+arm candidate "\$CANDIDATE" "\$CANDIDATE_SHA"/);
  assert.match(block("proven"), /^ {4}permissions:\n {6}contents: write # [^\n]+\n {4}timeout/m);
  assert.match(block("release"), /^ {4}timeout-minutes: 30$/m);
  assert.ok(existsSync(join(root, ".github/release-pin-incompatibility.json")));
});

test("after a failed or cancelled proof, the proven job deletes the release branch and an unreleased tag only while they name the release commit, and fails leaving anything else", () => {
  const cleanUp = stepRun("proven", "Clean up after a failed proof");
  const at = (f, refs, gh = fakeGh("release not found", 1)) => {
    git(f.work, "push", "-q", "--force", "origin", ":refs/heads/release/v9.9.9");
    if (refs.branch) git(f.work, "push", "-q", "--force", "origin", `${refs.branch}:refs/heads/release/v9.9.9`);
    if (refs.tag) git(f.work, "push", "-q", "--force", "origin", `${refs.tag}:refs/tags/v9.9.9`);
    return run(f, cleanUp, { TAG: "v9.9.9", BRANCH: "release/v9.9.9", RELEASE_SHA: f.release, BRANCH_OWNED: refs.owned ?? "true", TAG_PUSHED: refs.pushed ?? "true" }, [gh]);
  };
  const f = fixture();
  const own = at(f, { branch: f.release, tag: f.release });
  assert.equal(own.status, 0, own.stdout + own.stderr);
  assert.equal(named(f, "refs/heads/release/v9.9.9"), "");
  assert.equal(named(f, "refs/tags/v9.9.9"), "");
  assert.match(own.stdout, /Tag v9\.9\.9 was pushed but the release was not created, so the tag is deleted/);

  const g = fixture();
  const moved = at(g, { branch: g.main, tag: g.main });
  assert.notEqual(moved.status, 0);
  assert.match(moved.stdout, new RegExp(`release/v9\\.9\\.9 names ${g.main}, not the release commit ${g.release}, so it is left`));
  assert.match(moved.stdout, new RegExp(`v9\\.9\\.9 names ${g.main}, not the release commit`));
  assert.equal(named(g, "refs/heads/release/v9.9.9"), g.main);
  assert.equal(named(g, "refs/tags/v9.9.9"), g.main);

  const h = fixture();
  const released = at(h, { tag: h.release }, fakeGh('{"tagName":"v9.9.9"}'));
  assert.equal(released.status, 0, released.stdout + released.stderr);
  assert.equal(named(h, "refs/tags/v9.9.9"), h.release, "a published release keeps its tag");

  const unknown = at(h, { tag: h.release }, fakeGh("HTTP 502", 1));
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.stdout, /Could not check the release for v9\.9\.9: HTTP 502/);
  assert.equal(named(h, "refs/tags/v9.9.9"), h.release);

  // Neither ref there, read for certain: nothing to do, and the cleanup passes.
  const m = fixture();
  git(m.work, "push", "-q", "origin", ":refs/heads/release/v9.9.9");
  const gone = run(m, cleanUp, { TAG: "v9.9.9", BRANCH: "release/v9.9.9", RELEASE_SHA: m.release, BRANCH_OWNED: "true", TAG_PUSHED: "true" }, [fakeGh("release not found", 1)]);
  assert.equal(gone.status, 0, gone.stdout + gone.stderr);
  // origin cannot be read: under the workflow's shell that is never taken for no ref. The cleanup fails, deleting nothing,
  // so the handoff (which waits for a cleanup that finished) does not start.
  const n = fixture();
  git(n.work, "push", "-q", "--force", "origin", `${n.release}:refs/tags/v9.9.9`);
  git(n.work, "remote", "set-url", "origin", pathToFileURL(join(n.dir, "missing.git")).href);
  const unread = run(n, cleanUp, { TAG: "v9.9.9", BRANCH: "release/v9.9.9", RELEASE_SHA: n.release, BRANCH_OWNED: "true", TAG_PUSHED: "true" }, [fakeGh("release not found", 1)]);
  assert.notEqual(unread.status, 0);
  assert.match(unread.stdout, /Could not read release\/v9\.9\.9, so it is left/);
  assert.match(unread.stdout, /Could not read v9\.9\.9, so it is left/);
  assert.equal(named(n, "refs/heads/release/v9.9.9"), n.release);
  assert.equal(named(n, "refs/tags/v9.9.9"), n.release);
  assert.match(release, /^ {6}cleaned: \$\{\{ steps\.drop-candidate\.outcome == 'success' && steps\.cleanup\.outcome == 'success' \}\}$/m);

  // A failure before this run made them: a branch and a tag on the release commit that this run did not create stay.
  const k = fixture();
  const before = at(k, { branch: k.release, tag: k.release, owned: "", pushed: "" });
  assert.equal(before.status, 0, before.stdout + before.stderr);
  assert.equal(named(k, "refs/heads/release/v9.9.9"), k.release);
  assert.equal(named(k, "refs/tags/v9.9.9"), k.release);
  assert.doesNotMatch(before.stdout, /deleted/);
});

test("both jobs clean up with the same script, each with its own record of what it made", () => {
  for (const [job, name, owned, pushed] of [
    ["release", "Clean up after a failure", "${{ steps.push.outputs.owned }}", "${{ steps.tag.outputs.pushed }}"],
    ["proven", "Clean up after a failed proof", "${{ needs.release.outputs.branch_owned }}", "${{ steps.tag.outputs.pushed }}"],
  ]) {
    const block = release.split(new RegExp(`^ {2}${job}:\\n`, "m"))[1].split(/^ {2}[\w-]+:\n/m)[0];
    const step = block.slice(block.indexOf(`name: ${name}\n`)).split("\n      - ")[0];
    assert.ok(step.includes(`BRANCH_OWNED: ${owned}\n`) && step.includes(`TAG_PUSHED: ${pushed}\n`), job);
  }
  assert.equal(stepRun("release", "Clean up after a failure").trimEnd(), stepRun("proven", "Clean up after a failed proof").trimEnd());
});

test("publication ends with the release: the branch goes in a step of its own, only while it names the release commit", () => {
  const tag = stepRun("release", "Tag and publish the release");
  assert.match(tag, /gh release create "\$TAG" --verify-tag --title "\$TAG" --notes-file "\$RUNNER_TEMP\/notes\.md"$/, "the tag step's last command creates the release");
  assert.doesNotMatch(tag, /refs\/heads\/\$BRANCH|--delete/);
  const remove = stepRun("release", "Delete the release branch");
  assert.equal(stepRun("proven", "Delete the release branch"), remove);
  const f = fixture();
  git(f.work, "push", "-q", "--force", "origin", `${f.main}:refs/heads/release/v9.9.9`);
  assert.notEqual(run(f, remove, { BRANCH: "release/v9.9.9", RELEASE_SHA: f.release }).status, 0);
  assert.equal(named(f, "refs/heads/release/v9.9.9"), f.main, "a branch that moved is left");
  git(f.work, "push", "-q", "--force", "origin", `${f.release}:refs/heads/release/v9.9.9`);
  assert.equal(run(f, remove, { BRANCH: "release/v9.9.9", RELEASE_SHA: f.release }).status, 0);
  assert.equal(named(f, "refs/heads/release/v9.9.9"), "");
  // A failed delete fails the job, but publication stands: the jobs that follow read the tag step, and finish reports it.
  assert.match(release, /^ {6}published: \$\{\{ steps\.tag\.outcome == 'success' \}\}$/m);
  const out = (result, outputs) => ({ result, outputs });
  const failedAfter = { release: out("failure", { new: "true", published: "true", proving: "false" }), prove: out("skipped"), proven: out("skipped") };
  for (const id of ["pages", "docs-pin", "attest"]) assert.equal(starts(id, failedAfter), true, id);
});

test("finish reports only what this run did, and gives a command only for a state it read for certain", () => {
  const f = fixture();
  const report = stepRun("finish", "Report a release main and Pages did not follow");
  const R = "c".repeat(40);
  /** `tag` answers the tag's lookup (its commit, or a failure), `release` the release's (found, or a failure). */
  const finish = (env, { tag = { out: R, status: 0 }, release = { out: "release not found", status: 1 } } = {}) => {
    const bin = scratchDir("ouro-release-finish-gh-");
    writeFileSync(
      join(bin, "gh"),
      `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${join(bin, "calls.log")}"\ncase "$*" in\n  "api repos/"*"/git/ref/tags/"*) printf '%s' '${tag.out}'; exit ${tag.status} ;;\n  "release view"*) printf '%s' '${release.out}'; exit ${release.status} ;;\nesac\n`,
    );
    chmodSync(join(bin, "gh"), 0o755);
    writeFileSync(join(bin, "calls.log"), "");
    const result = run(f, report, { TAG: "v9.9.9", GITHUB_SERVER_URL: "https://github.com", GITHUB_REPOSITORY: "ourostack/ouro-ui", GITHUB_RUN_ID: "7", RESULTS: "r", PUBLISHED: "false", TAG_PUSHED: "false", PAGES: "skipped", RELEASE_SHA: R, ...env }, [bin]);
    return { ...result, calls: readFileSync(join(bin, "calls.log"), "utf8") };
  };
  const issue = (result, title, { command } = {}) => {
    assert.notEqual(result.status, 0, title);
    const created = result.calls.split("\n").find((line) => line.startsWith("issue create"));
    assert.ok(created?.includes(`--title Release v9.9.9: ${title}`), `${title}: ${result.calls}`);
    if (command !== undefined) assert.equal(/git push origin :refs\/tags|create the release|deploy Pages/.test(created), command, title);
  };
  issue(finish({ PUBLISHED: "true", PAGES: "success" }), "published, but its cleanup did not finish");
  issue(finish({ PUBLISHED: "true", PAGES: "failure" }), "main or Pages did not follow", { command: true });
  // This run created the tag and did not see its release created: what GitHub holds now decides.
  const pushed = { TAG_PUSHED: "true" };
  issue(finish(pushed), "tagged by this run, but not released", { command: true });
  issue(finish(pushed, { release: { out: '{"tagName":"v9.9.9"}', status: 0 } }), "released, but this run did not see it, so Pages did not follow", { command: true });
  const deleted = finish(pushed, { tag: { out: "gh: Not Found (HTTP 404)", status: 1 } });
  assert.equal(deleted.status, 0, deleted.stdout);
  assert.doesNotMatch(deleted.calls, /issue create/);
  for (const [answers, why] of [
    [{ tag: { out: "d".repeat(40), status: 0 } }, "the tag moved"],
    [{ tag: { out: "d".repeat(40), status: 0 }, release: { out: '{"tagName":"v9.9.9"}', status: 0 } }, "a release on a moved tag"],
    [{ tag: { out: "HTTP 502: Bad Gateway", status: 1 } }, "the tag cannot be read"],
    [{ release: { out: "HTTP 502", status: 1 } }, "the release cannot be read"],
    [{ tag: { out: "gh: Not Found (HTTP 404)", status: 1 }, release: { out: '{"tagName":"v9.9.9"}', status: 0 } }, "a release with no tag"],
  ]) issue(finish(pushed, answers), "check its tag and release by hand", { command: false, why });
  // A tag already there before this run (an orphan the check refused, or one its own creation collided with) is not this
  // run's: finish reads nothing, says nothing about Pages and opens no issue.
  for (const answers of [{}, { tag: { out: "HTTP 502", status: 1 } }]) {
    const theirs = finish({}, answers);
    assert.equal(theirs.status, 0, theirs.stdout);
    assert.equal(theirs.calls, "", "it does not even read the tag");
    assert.match(theirs.stdout, /This run published nothing and created no tag/);
  }
  // Both paths reach finish: the orphan stops the check before `new` is set, and the collision fails the tag step.
  const out = (result, outputs) => ({ result, outputs });
  assert.equal(starts("finish", { release: out("failure", { new: "" }), prove: out("skipped"), proven: out("skipped"), pages: out("skipped") }), true, "an orphan tag");
  assert.equal(starts("finish", { release: out("failure", { new: "true", published: "false", tag_pushed: "" }), prove: out("skipped"), proven: out("skipped"), pages: out("skipped") }), true, "a colliding tag");
  assert.match(release, /^ {6}TAG_PUSHED: \$\{\{ needs\.release\.outputs\.tag_pushed == 'true' \|\| needs\.proven\.outputs\.tag_pushed == 'true' \}\}$/m);
});

test("the handoff starts Release auto only after a verified newer commit superseded this one and cleanup finished", () => {
  const out = (result, outputs) => ({ result, outputs });
  const proving = (proven) => ({ release: out("success", { new: "true", proving: "true", main_sha: "m" }), prove: out("success"), proven });
  assert.equal(starts("handoff", { release: out("success", { new: "false", superseded: "true" }), prove: out("skipped"), proven: out("skipped") }), true, "superseded before the push");
  assert.equal(starts("handoff", proving(out("failure", { superseded: "true", cleaned: "true" }))), true, "superseded while the proof ran");
  assert.equal(starts("handoff", proving(out("failure", { superseded: "true", cleaned: "false" }))), false, "a cleanup that failed");
  assert.equal(starts("handoff", proving(out("failure", { superseded: "", cleaned: "true" }))), false, "an ordinary failure");
  assert.equal(starts("handoff", proving(out("success", { published: "true", cleaned: "false" }))), false, "a release");
  assert.equal(starts("handoff", proving(out("cancelled", { superseded: "true", cleaned: "true" })), true), false, "a cancellation");
  assert.equal(starts("handoff", { release: out("failure", { new: "true", superseded: "true" }), prove: out("skipped"), proven: out("skipped") }), false, "a release job that failed");
  const block = release.split(/^ {2}handoff:\n/m)[1].split(/^ {2}[\w-]+:\n/m)[0];
  assert.match(block, /^ {4}permissions:\n {6}actions: write # [^\n]+\n {6}contents: read # [^\n]+\n {4}timeout/m);
  assert.doesNotMatch(release.split(/^ {2}prove:\n/m)[1].split(/^ {2}pages:\n/m)[0], /actions: write|workflow run/, "prove and proven start no workflow");
  // The step checks main's workflows itself before it starts anything.
  const start = stepRun("handoff", "Start Release auto, once main has moved past the commit");
  const bin = scratchDir("ouro-release-handoff-gh-");
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${join(bin, "calls.log")}"\n`);
  chmodSync(join(bin, "gh"), 0o755);
  const f = fixture();
  const handoff = (g, env = {}) => {
    writeFileSync(join(bin, "calls.log"), "");
    const result = run(g, start, { MAIN_SHA: g.main, GITHUB_RUN_ID: "7", PIN: "v1.0.0", ...env }, [bin]);
    return { ...result, calls: readFileSync(join(bin, "calls.log"), "utf8") };
  };
  const stays = (g, env, why) => {
    const result = handoff(g, env);
    assert.notEqual(result.status, 0, why);
    assert.match(result.stdout, /main has not moved past/, why);
    assert.equal(result.calls, "", why);
  };
  const starts_ = (g, env, moved) => {
    const result = handoff(g, env);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(result.calls, "workflow run release-auto.yml --ref main -f after=7\n");
    assert.match(readFileSync(join(g.dir, "summary.md"), "utf8"), new RegExp(moved));
  };
  stays(f, {}, "main as it was");
  // Another edit to package.json, its pin unchanged, is not a newer main.
  onMain(f, (mover) => write(mover, "package.json", `${JSON.stringify({ name: "ouro-ui", description: "moved", ouro: { latestRelease: "v1.0.0" } }, null, 2)}\n`));
  stays(f, {}, "a package.json edit");
  const pin = fixture();
  onMain(pin, (mover) => write(mover, "package.json", `${JSON.stringify({ ouro: { latestRelease: "v1.0.1" } })}\n`));
  starts_(pin, {}, "its pin \\(v1\\.0\\.0 to v1\\.0\\.1\\)");
  // Without a recorded incompatibility, only main's workflows count.
  const pinOnly = fixture();
  onMain(pinOnly, (mover) => write(mover, "package.json", `${JSON.stringify({ ouro: { latestRelease: "v1.0.1" } })}\n`));
  stays(pinOnly, { PIN: "" }, "a pin move with no recorded incompatibility");
  const record = fixture();
  onMain(record, (mover) => write(mover, ".github/release-pin-incompatibility.json", "{}\n"));
  starts_(record, {}, "its incompatibility record");
  const removed = fixture();
  onMain(removed, (mover) => git(mover, "rm", "-q", ".github/release-pin-incompatibility.json"));
  starts_(removed, {}, "its incompatibility record");
  const workflows = fixture();
  onMain(workflows, (mover) => write(mover, ".github/workflows/ci.yml", "ci: moved\n"));
  starts_(workflows, { PIN: "" }, "its workflows");
  // A read that fails starts nothing.
  const unread = fixture();
  onMain(unread, (mover) => write(mover, ".github/workflows/ci.yml", "ci: moved\n"));
  git(unread.work, "remote", "set-url", "origin", pathToFileURL(join(unread.dir, "missing.git")).href);
  const failed = handoff(unread);
  assert.notEqual(failed.status, 0);
  assert.equal(failed.calls, "");
});

/** The proven job's steps in order, each with its `if:` (an alias's from its anchor) and name. */
const provenSteps = release
  .split(/^ {2}proven:\n/m)[1]
  .split(/^ {2}[\w-]+:\n/m)[0]
  .split("\n    steps:\n")[1]
  .split(/^ {6}- /m)
  .filter(Boolean)
  .map((text) => ({
    id: text.match(/^(?: {8})?id: (\S+)$/m)?.[1],
    name: text.match(/^(?: {8})?name: (.+)$/m)?.[1] ?? text.match(/^(?: {8})?uses: (\S+)/m)?.[1],
    condition: text.match(/^(?: {8})?if: (.+)$/m)?.[1]?.replace(/^\$\{\{ (.*) \}\}$/, "$1"),
  }));

/** Which proven steps GitHub runs when the prove job ended `prove` and the steps named in `fails` fail; `env` forges state. */
function provenRuns(prove, { cancelled = false, fails = [], env: forged = {} } = {}) {
  const env = { PROVEN: "pending", PROVE_RESULT: prove, PINNED_RED: "v1.0.0", CANDIDATE, ...forged };
  let failed = false;
  const ran = [];
  const outcomes = {};
  for (const { id, name, condition } of provenSteps) {
    const status = condition && /\b(always|cancelled|success|failure)\(\)/.test(condition);
    const context = {
      env: new Proxy(env, { get: (o, k) => o[k] ?? "" }),
      needs: { prove: { result: prove }, release: { outputs: { branch_owned: "true" } } },
      steps: new Proxy({}, { get: (o, k) => ({ outcome: outcomes[k] ?? "", outputs: new Proxy({}, { get: () => "" }) }) }),
      always: () => true,
      cancelled: () => cancelled,
      failure: () => failed,
      success: () => !failed && !cancelled,
    };
    const runs = (status || (!failed && !cancelled)) && (!condition || Boolean(runInNewContext(condition.replace(/([!=])=/g, "$1=="), context)));
    if (!runs) {
      if (id) outcomes[id] = "skipped";
      continue;
    }
    ran.push(name);
    if (id) outcomes[id] = fails.includes(name) ? "failure" : "success";
    if (fails.includes(name)) failed = true;
    else if (name === "Check the proof") env.PROVEN = "true";
  }
  return ran;
}

test("the proven job tags only after a finished proof its own check passed, and cleans up after anything else, a cancellation included", () => {
  const ok = provenRuns("success");
  assert.ok(ok.includes("Check the proof") && ok.includes("Tag and publish the release") && ok.includes("Delete the release candidate"), ok.join(", "));
  assert.ok(!ok.includes("Clean up after a failed proof"));
  const refused = provenRuns("success", { fails: ["Check the proof"] });
  assert.ok(!refused.includes("Tag and publish the release"));
  assert.ok(refused.includes("Clean up after a failed proof") && refused.includes("Delete the release candidate"));
  const failed = provenRuns("failure", { fails: ["Check the proof"] });
  assert.ok(failed.includes("Check the proof"), "a failed proof still fails the job");
  assert.ok(!failed.some((name) => /download-artifact/.test(name)), "no evidence of a failed proof is read");
  assert.ok(!failed.includes("Tag and publish the release"));
  assert.ok(failed.includes("Clean up after a failed proof"));
  const cancelled = provenRuns("cancelled", { cancelled: true });
  assert.deepEqual(cancelled, ["Delete the release candidate", "Clean up after a failed proof"]);
  // Forged state is not enough: the tag still needs the producer's success, this job's accepted proof, and no cancellation.
  assert.ok(!provenRuns("failure", { env: { PROVEN: "true" } }).includes("Tag and publish the release"));
  assert.ok(!provenRuns("success", { env: { PROVEN: "true" }, fails: ["Check the proof"] }).includes("Tag and publish the release"));
  const tag = provenSteps.find((step) => step.id === "tag").condition;
  for (const part of ["success()", "!cancelled()", "needs.prove.result == 'success'", "steps.proof.outcome == 'success'", "env.PROVEN == 'true'"]) assert.ok(tag.includes(part), `the proven job's tag condition requires ${part}`);
  assert.doesNotMatch(tag, /\|\|/, "no alternative path to the tag");
});

test("each release job's step conditions name only that job's own steps", () => {
  for (const id of ["release", "prove", "proven", "pages", "finish", "handoff", "docs-pin", "attest"]) {
    const block = release.split(new RegExp(`^ {2}${id}:\\n`, "m"))[1].split(/^ {2}[\w-]+:\n/m)[0];
    const ids = new Set([...block.matchAll(/^ {8}id: (\S+)$|^ {6}- id: (\S+)$/gm)].map((match) => match[1] ?? match[2]));
    const named = [...block.matchAll(/^ {6,8}(?:- )?if: (.+)$|\$\{\{(.+?)\}\}/gm)].flatMap((match) => [...(match[1] ?? match[2]).matchAll(/\bsteps\.([\w-]+)\./g)].map((step) => step[1]));
    for (const step of named) assert.ok(ids.has(step), `${id} refers to steps.${step}, which it does not have`);
  }
});

test("the release job's proof says install-github failed on the recorded pin, not that main's runs passed it", () => {
  const f = fixture();
  const runText = stepRun("release", "Check the version, the tag and main's CI");
  const start = runText.indexOf("own=$(gh run list");
  const end = runText.indexOf('} > "$RUNNER_TEMP/proof.md"', start);
  assert.ok(start !== -1 && end > start, "the check step judges install-github and writes the proof");
  write(f.work, "scripts/latest-release.mjs", 'console.log("v1.0.0");\n');
  const temp = scratchDir("ouro-release-proof-md-");
  const script = `git checkout -q ${f.main} -- .github scripts/release-proof.mjs\nruns=" 11 12"\n${runText.slice(start, end)}} > "$RUNNER_TEMP/proof.md"`;
  const result = run(f, script, { TAG: "v9.9.9", sha: f.main, RUNNER_TEMP: temp, GITHUB_SERVER_URL: "https://github.com", GITHUB_REPOSITORY: "ourostack/ouro-ui" }, [mainRunGh(f)]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const proof = readFileSync(join(temp, "proof.md"), "utf8");
  assert.match(proof, /install-github failed on `v1\.0\.0` in main's own run https:\/\/github\.com\/ourostack\/ouro-ui\/actions\/runs\/7, an incompatibility/);
  assert.doesNotMatch(proof, /nothing ran twice/);
  assert.match(proof, /- CI run: https:\/\/github\.com\/ourostack\/ouro-ui\/actions\/runs\/11\n- CI run: [^\n]+\/12\n$/);
});
