// The lists of what `pnpm install` writes, which Housesitter reads to clear finished worktrees (scripts/install-outputs.mjs).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { build, checksums, listPath, publish, unlisted } from "./install-outputs.mjs";
import { scratchDir } from "./scratch.mjs";

const hash = (text) => createHash("sha256").update(text).digest("hex");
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

test("the commits to list are main's own first-parent commits with no list on the branch, newest first", () => {
  const { root, git, commit } = repository();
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

  git("switch", "-q", "--orphan", "lists");
  mkdirSync(dirname(join(root, listPath(second))), { recursive: true });
  writeFileSync(join(root, listPath(second)), "list\n");
  git("update-ref", "refs/remotes/origin/install-outputs", commit("lists"));
  assert.deepEqual(unlisted(root, window), [merge, first]);
});

test("a build skips a commit whose install fails, and fails only when main's newest commit has no list", (t) => {
  const { root, git, commit } = repository();
  const old = commit("old");
  const tip = commit("tip");
  git("update-ref", "refs/remotes/origin/main", tip);
  t.mock.method(console, "log", () => {});
  const before = process.exitCode;
  try {
    const out = join(root, "out");
    build(root, out, window, (_, sha) => (sha === old ? null : "tip's\n"));
    assert.deepEqual(readdirSync(out), [`${tip}.sha256`]);
    assert.equal(readFileSync(join(out, `${tip}.sha256`), "utf8"), "tip's\n");
    assert.equal(process.exitCode, before);
    build(root, out, window, () => null);
    assert.equal(process.exitCode, 1);
  } finally {
    process.exitCode = before;
  }
});

test("a build carries on past a commit that can't be listed, and stops at its time limit with the lists it has", (t) => {
  const { root, git, commit } = repository();
  const [oldest, middle, tip] = ["oldest", "middle", "tip"].map(commit);
  git("update-ref", "refs/remotes/origin/main", tip);
  const log = t.mock.method(console, "log", () => {});
  const before = process.exitCode;
  const list = (_, sha) => {
    if (sha === middle) throw new Error("generated/link can't be listed: it isn't a regular file.");
    return "list\n";
  };
  build(root, join(root, "all"), window, list);
  assert.deepEqual(readdirSync(join(root, "all")).sort(), [`${oldest}.sha256`, `${tip}.sha256`].sort());
  assert.match(log.mock.calls[0].arguments[0], new RegExp(`${middle} has no list.*generated/link can't be listed`));

  let clock = 0;
  build(root, join(root, "some"), { ...window, minutes: 1 }, () => { clock += 60_000; return "list\n"; }, () => clock);
  assert.deepEqual(readdirSync(join(root, "some")), [`${tip}.sha256`]);
  assert.equal(process.exitCode, before);
});

test("publishing adds one commit on top of the branch, starts the branch when there is none, and never forces it", (t) => {
  t.mock.method(console, "log", () => {});
  const out = scratchDir("install-lists-");
  const sha = "ab".repeat(20);
  writeFileSync(join(out, `${sha}.sha256`), "list\n");
  writeFileSync(join(out, "notes.txt"), "not a list");
  const bundle = join(scratchDir("install-proof-"), "bundle.json");
  const prove = (...subject) => writeFileSync(bundle, JSON.stringify({ dsseEnvelope: { payload: Buffer.from(JSON.stringify({ subject })).toString("base64") } }));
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
