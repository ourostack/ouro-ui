// The lists of what `pnpm install` writes, which Housesitter reads to clear finished worktrees (scripts/install-outputs.mjs).
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { URL } from "node:url";
import { build, checksums, gather, installAndList, listPath, proofPath, publish, unlisted } from "./install-outputs.mjs";
import { scratchDir } from "./scratch.mjs";

const hash = (text) => createHash("sha256").update(text).digest("hex");
const bundleFor = (...subject) => JSON.stringify({ dsseEnvelope: { payload: Buffer.from(JSON.stringify({ subject })).toString("base64") } });
const window = { days: 14, limit: 40 };

function repository() {
  const root = scratchDir("install-outputs-");
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const write = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const commit = (message) => {
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", message);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  write(".gitignore", "node_modules/\n/docs/*.md\n/generated/\n");
  return { root, git, write, commit };
}

test("a list names every ignored file outside node_modules, in byte order, in the form shasum reads", () => {
  const { root, write, commit } = repository();
  write("docs/index.txt", "tracked\n");
  commit("one");
  write("docs/quick start é.md", "b\n");
  write("docs/Button.md", "a\n");
  write("generated/deep/x.json", "{}\n");
  write("node_modules/pkg/index.js", "no\n");
  write("site/node_modules/pkg/index.js", "no\n");
  write("notes.txt", "untracked, and not ignored\n");
  assert.equal(checksums(root), `${hash("a\n")}  docs/Button.md\n${hash("b\n")}  docs/quick start é.md\n${hash("{}\n")}  generated/deep/x.json\n`);
});

test("a list refuses a link, whose target it can't vouch for", () => {
  const { root, write, commit } = repository();
  commit("one");
  write("generated/a.json", "{}\n");
  symlinkSync("a.json", join(root, "generated/link.json"));
  assert.throws(() => checksums(root), /generated\/link\.json can't be listed/);
});

test("the commits to list are main's own first-parent commits with no proven list on the branch, newest first", () => {
  const { root, git, write, commit } = repository();
  const first = commit("first");
  git("switch", "-q", "-c", "topic");
  const side = commit("side");
  git("switch", "-q", "main");
  const second = commit("second");
  git("merge", "-q", "--no-ff", "-m", "merge", "topic");
  const merge = git("rev-parse", "HEAD");
  git("update-ref", "refs/remotes/origin/main", merge);
  assert.deepEqual(unlisted(root, window), [merge, second, first], `${side} came from a pull request`);
  assert.deepEqual(unlisted(root, { ...window, limit: 1 }), [merge]);

  // Second's proof names its list. First's names other bytes, as when somebody replaced the list, so it is made again.
  git("switch", "-q", "--orphan", "lists");
  for (const [sha, signed] of [[second, "list\n"], [first, "the list before\n"]]) {
    write(listPath(sha), "list\n");
    write(proofPath(sha), bundleFor({ name: `${sha}.sha256`, digest: { sha256: hash(signed) } }));
  }
  write(listPath(merge), "a list with no proof\n");
  git("update-ref", "refs/remotes/origin/install-outputs", commit("lists"));
  assert.deepEqual(unlisted(root, window), [merge, first]);
  assert.deepEqual(unlisted(root, { ...window, commit: second }), [second], "a named commit is listed again");
  assert.throws(() => unlisted(root, { ...window, commit: side }), /is not a commit on main's first-parent history/);
});

test("an install that fails is tried again in a fresh checkout, so what it left behind is never listed", () => {
  const { root, commit } = repository();
  const sha = commit("one");
  let tries = 0;
  const run = (dir) => {
    tries++;
    mkdirSync(join(dir, "generated"));
    writeFileSync(join(dir, "generated", tries === 1 ? "left behind.json" : "whole.json"), "{}\n");
    return tries === 2;
  };
  assert.equal(installAndList(root, sha, run), `${hash("{}\n")}  generated/whole.json\n`);
  tries = 2;
  assert.equal(installAndList(root, sha, run), null);
  assert.equal(tries, 4);
});

test("a build writes one commit's list, skips a commit it can't list, and fails only for main's newest", (t) => {
  const { root, commit } = repository();
  const old = commit("old");
  const tip = commit("tip");
  const log = t.mock.method(console, "log", () => {});
  const before = process.exitCode;
  const out = join(root, "out");
  try {
    build(root, out, tip, tip, () => "tip's\n");
    assert.equal(readFileSync(join(out, `${tip}.sha256`), "utf8"), "tip's\n");
    build(root, out, old, tip, () => { throw new Error("generated/link can't be listed: it isn't a regular file."); });
    assert.match(log.mock.calls[0].arguments[0], new RegExp(`${old} has no list.*generated/link can't be listed`));
    assert.deepEqual(readdirSync(out), [`${tip}.sha256`]);
    assert.equal(process.exitCode, before);
    build(root, out, tip, tip, () => null);
    assert.equal(process.exitCode, 1);
  } finally {
    process.exitCode = before;
  }
});

test("only a planned commit's list from its own job is kept, so one commit's install can't write another's", () => {
  const dir = scratchDir("install-artifacts-");
  const [a, b, unplanned] = ["a", "b", "c"].map((letter) => letter.repeat(40));
  const put = (job, sha, text) => {
    mkdirSync(join(dir, `install-list-${job}`), { recursive: true });
    writeFileSync(join(dir, `install-list-${job}`, `${sha}.sha256`), text);
  };
  const line = (text) => `${hash(text)}  docs/Button.md\n`;
  put(a, a, line("a"));
  put(a, b, line("written by a's install"));
  put(unplanned, unplanned, line("c"));
  const out = join(dir, "out");
  assert.equal(gather(dir, out, [a, b]), 1);
  assert.deepEqual(readdirSync(out), [`${a}.sha256`]);
  assert.equal(readFileSync(join(out, `${a}.sha256`), "utf8"), line("a"));
  put(b, b, "not a list\n");
  assert.throws(() => gather(dir, out, [a, b]), /isn't in the form/);
});

test("a run that made one list keeps it, though download-artifact then leaves out its folder", () => {
  const dir = scratchDir("install-artifacts-");
  const [a, b] = ["a", "b"].map((letter) => letter.repeat(40));
  const line = `${hash("a")}  docs/Button.md\n`;
  const downloaded = join(dir, "artifacts");
  assert.equal(gather(downloaded, join(dir, "none"), [a, b]), 0);
  mkdirSync(downloaded);
  writeFileSync(join(downloaded, `${a}.sha256`), line);
  assert.equal(gather(downloaded, join(dir, "unplanned"), [b]), 0);
  assert.equal(gather(downloaded, join(dir, "one"), [a, b]), 1);
  assert.equal(readFileSync(join(dir, "one", `${a}.sha256`), "utf8"), line);
  writeFileSync(join(downloaded, `${b}.sha256`), line);
  assert.equal(gather(downloaded, join(dir, "two"), [a, b]), 0);
});

test("publishing adds one commit on top of the branch, starts the branch when there is none, and never forces it", (t) => {
  t.mock.method(console, "log", () => {});
  const out = scratchDir("install-lists-");
  const sha = "ab".repeat(20);
  writeFileSync(join(out, `${sha}.sha256`), "list\n");
  writeFileSync(join(out, "notes.txt"), "not a list");
  const bundle = join(scratchDir("install-proof-"), "bundle.json");
  const prove = (...subject) => writeFileSync(bundle, bundleFor(...subject));
  prove({ name: `${sha}.sha256`, digest: { sha256: hash("list\n") } });
  const proof = readFileSync(bundle, "utf8");
  const run = (refs) => {
    const calls = [];
    publish(out, bundle, "o/r", (path, body, method = "POST") => {
      calls.push([path, body, method]);
      if (path.includes("matching-refs")) return refs;
      return path.endsWith("/commits/parent") ? { tree: { sha: "base" } } : { sha: path.endsWith("/trees") ? "tree" : path.endsWith("/blobs") ? "proof" : "new" };
    });
    return calls.filter(([, body]) => body);
  };
  const tree = [
    { path: `ab/${sha}.sha256`, mode: "100644", type: "blob", content: "list\n" },
    { path: `ab/${sha}.sigstore.json`, mode: "100644", type: "blob", sha: "proof" },
  ];
  const blob = ["repos/o/r/git/blobs", { content: proof, encoding: "utf-8" }, "POST"];
  const message = "List what pnpm install writes at ababababa";
  assert.deepEqual(run([{ ref: "refs/heads/install-outputs-old", object: { sha: "x" } }]), [
    blob,
    ["repos/o/r/git/trees", { tree }, "POST"],
    ["repos/o/r/git/commits", { message, tree: "tree", parents: [] }, "POST"],
    ["repos/o/r/git/refs", { ref: "refs/heads/install-outputs", sha: "new" }, "POST"],
  ]);
  assert.deepEqual(run([{ ref: "refs/heads/install-outputs", object: { sha: "parent" } }]), [
    blob,
    ["repos/o/r/git/trees", { tree, base_tree: "base" }, "POST"],
    ["repos/o/r/git/commits", { message, tree: "tree", parents: ["parent"] }, "POST"],
    ["repos/o/r/git/refs/heads/install-outputs", { sha: "new", force: false }, "PATCH"],
  ]);

  // A list the proof names with other bytes, or doesn't name, is not published.
  prove({ name: `${sha}.sha256`, digest: { sha256: hash("other\n") } });
  assert.throws(() => run([]), /does not cover/);
  prove({ name: `${"cd".repeat(20)}.sha256`, digest: { sha256: hash("list\n") } });
  assert.throws(() => run([]), /does not cover/);
});

test("each job's checkout has a 2-minute limit and one more try from a clean folder, so a hung fetch can't cost a commit its list (#1765)", () => {
  const text = readFileSync(new URL("../.github/workflows/install-outputs.yml", import.meta.url), "utf8");
  const jobs = text.slice(text.indexOf("\njobs:\n")).split(/\n(?= {2}[\w-]+:\n)/).slice(1);
  assert.equal(jobs.length, 3);
  for (const job of jobs) {
    const steps = job.slice(job.indexOf("\n    steps:\n")).split(/\n(?= {6}- )/).slice(1).map((step) => step.replace(/\n {6}#.*/g, ""));
    const [first, clear, again, ...rest] = steps;
    assert.match(first, /^ {6}- id: checkout\n {8}timeout-minutes: 2\n {8}continue-on-error: true\n {8}uses: actions\/checkout@.*\n {8}with:/);
    assert.match(clear, /^ {6}- [&*]checkout-stalled(\n|$)/);
    assert.match(again, /^ {6}- if: steps\.checkout\.outcome == 'failure'\n {8}timeout-minutes: 2\n {8}uses: actions\/checkout@.*\n {8}with:/);
    // Both tries fetch the same thing, and a second failure stops the job.
    const uses = (step) => step.match(/uses: .*/)[0] + step.slice(step.indexOf("\n        with:"));
    assert.equal(uses(again), uses(first));
    assert.doesNotMatch(rest.join("\n"), /actions\/checkout@/);
  }
  assert.match(text, /- &checkout-stalled\n.*\n {8}if: steps\.checkout\.outcome == 'failure'\n {8}run: \|\n.*\n {10}rm -rf "\$GITHUB_WORKSPACE\/\.git"\n/);
});

test("a run that waited its turn plans from main's tip, not from the commit that started it, and says when that tip fails (#7356)", () => {
  const text = readFileSync(new URL("../.github/workflows/install-outputs.yml", import.meta.url), "utf8");
  const plan = text.slice(text.indexOf("\n  plan:\n"), text.indexOf("\n  install:\n"));
  // Given a branch, or nothing, actions/checkout moves origin/main to the run's own commit. Given a commit, it leaves it alone.
  const checkouts = plan.split("uses: actions/checkout@").slice(1);
  assert.equal(checkouts.length, 2);
  for (const checkout of checkouts) assert.match(checkout.split(/\n {6}- /)[0], /\n {10}ref: \$\{\{ github\.sha \}\}\n/);
  assert.match(plan, /\n {6}newest: \$\{\{ steps\.plan\.outputs\.newest \}\}\n/);
  assert.match(plan, /echo "newest=\$\(git rev-parse refs\/remotes\/origin\/main\)"/);
  assert.match(text, /NEWEST: \$\{\{ needs\.plan\.outputs\.newest \}\}\n {8}run: .* build "\$RUNNER_TEMP\/lists" "\$COMMIT" "\$NEWEST"\n/);
});
