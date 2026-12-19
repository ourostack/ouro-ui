import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { candidateRegistry, checkBranch, registryProblems } from "./release-candidate.mjs";
import { sandboxEnv } from "./sandbox.mjs";
import { scratchDir } from "./scratch.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "release-candidate.mjs");
const BRANCH = "release-candidate-v9.9.9";

/** A release registry.json as release.yml writes it: same-repo dependencies at #v9.9.9, others left alone. */
const released = (extra = {}) =>
  `${JSON.stringify(
    {
      name: "ouro",
      version: "9.9.9",
      items: [
        { name: "button", type: "registry:ui", registryDependencies: ["ourostack/ouro-ui/lib-cn#v9.9.9", "ourostack/ouro-ui/touch-target#v9.9.9"], docs: "Ouro UI v9.9.9." },
        { name: "lib-cn", type: "registry:lib" },
        { name: "touch-target", type: "registry:lib", registryDependencies: ["ourostack/ouro-ui/lib-cn#v9.9.9", "https://example.com/other.json"] },
        ...(extra.items ?? []),
      ],
    },
    null,
    2,
  )}\n`;

test("a candidate moves every same-repo dependency to its branch, and nothing else, so it maps back byte for byte", () => {
  const release = released();
  const candidate = candidateRegistry(release, "9.9.9", BRANCH);
  assert.equal((candidate.match(new RegExp(`#${BRANCH}"`, "g")) ?? []).length, 3);
  assert.ok(!candidate.includes('#v9.9.9"'), candidate);
  assert.ok(candidate.includes('"https://example.com/other.json"') && candidate.includes("Ouro UI v9.9.9."), candidate);
  assert.deepEqual(registryProblems(release, candidate, "9.9.9", BRANCH), []);
});

test("a candidate refuses a registry with no same-repo dependency, one not released at the version, or one that names the branch", () => {
  const none = `${JSON.stringify({ name: "ouro", items: [{ name: "lib-cn", type: "registry:lib" }] }, null, 2)}\n`;
  assert.throws(() => candidateRegistry(none, "9.9.9", BRANCH), /no same-repo registryDependency/);
  const partial = released({ items: [{ name: "late", type: "registry:ui", registryDependencies: ["ourostack/ouro-ui/lib-cn"] }] });
  assert.throws(() => candidateRegistry(partial, "9.9.9", BRANCH), /not released at v9\.9\.9: late -> ourostack\/ouro-ui\/lib-cn/);
  assert.throws(() => candidateRegistry(released(), "9.9.8", BRANCH), /not released at v9\.9\.8/);
  assert.throws(() => candidateRegistry(released({ items: [{ name: BRANCH, type: "registry:lib" }] }), "9.9.9", BRANCH), /already names/);
});

test("a candidate branch is one plain segment and never a release tag's name", () => {
  for (const good of [BRANCH, "probe-6855-candidate"]) assert.doesNotThrow(() => checkBranch(good));
  for (const bad of ["v9.9.9", "release/v9.9.9", "a b", "x#y", "", '"x"']) assert.throws(() => checkBranch(bad), /no candidate branch name/, bad);
});

test("a candidate registry that differs anywhere but its same-repo dependencies, or misses one, fails with each difference", () => {
  const release = released();
  const good = candidateRegistry(release, "9.9.9", BRANCH);
  const edit = (from, to) => good.replace(from, to);
  const cases = [
    [edit('"Ouro UI v9.9.9."', '"Ouro UI v9.9.8."'), /button differs beyond its registryDependencies/],
    [edit(`"ourostack/ouro-ui/lib-cn#${BRANCH}",\n        "ourostack/ouro-ui/touch-target`, `"ourostack/ouro-ui/lib-cn#v9.9.9",\n        "ourostack/ouro-ui/touch-target`), /lib-cn#v9\.9\.9 became ourostack\/ouro-ui\/lib-cn#v9\.9\.9/],
    [edit(`"ourostack/ouro-ui/touch-target#${BRANCH}"`, `"ourostack/ouro-ui/lib-cn#${BRANCH}"`), /touch-target#v9\.9\.9 became ourostack\/ouro-ui\/lib-cn#/],
    [edit('"https://example.com/other.json"', '"https://example.com/else.json"'), /other\.json became https:\/\/example\.com\/else\.json/],
    [edit('"version": "9.9.9"', '"version": "9.9.8"'), /a top-level field differs/],
    [edit("\n}\n", "}\n"), /does not map back/],
  ];
  for (const [candidate, problem] of cases) {
    assert.notEqual(candidate, good, String(problem));
    assert.match(registryProblems(release, candidate, "9.9.9", BRANCH).join("\n"), problem);
  }
});

/** A repository with a release commit and a candidate on it, made by the script's `make`, plus anything `change` adds. */
function repo(change, extraItems) {
  const dir = scratchDir("ouro-release-candidate-");
  const env = sandboxEnv({ GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" });
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", env }).trim();
  git("init", "-q");
  writeFileSync(join(dir, "registry.json"), released(extraItems ? { items: extraItems } : {}));
  writeFileSync(join(dir, "app.txt"), "app\n");
  git("add", "-A");
  git("commit", "-q", "-m", "Release v9.9.9");
  const release = git("rev-parse", "HEAD");
  const made = spawnSync(process.execPath, [script, "make", "9.9.9", BRANCH], { cwd: dir, encoding: "utf8", env });
  assert.equal(made.status, 0, made.stderr);
  change?.(dir, git);
  git("add", "-A");
  git("commit", "-q", "-m", "candidate");
  const verify = (from = release) => spawnSync(process.execPath, [script, "verify", from, git("rev-parse", "HEAD"), "9.9.9", BRANCH], { cwd: dir, encoding: "utf8", env });
  return { dir, git, release, verify };
}

test("verify passes one commit on the release commit that changes registry.json alone, and fails another path, another base or a skipped commit", () => {
  const good = repo();
  assert.equal(good.verify().status, 0, good.verify().stderr);
  const extra = repo((dir) => writeFileSync(join(dir, "app.txt"), "changed\n"));
  assert.match(extra.verify().stderr, /changes app\.txt, registry\.json, not registry\.json alone/);
  const base = repo();
  assert.match(base.verify(base.git("rev-parse", "HEAD")).stderr, /is not one commit on/);
  const skipped = repo();
  skipped.git("commit", "-q", "--allow-empty", "-m", "one more");
  assert.match(skipped.verify().stderr, /is not one commit on/);
});

test("verify reads a registry.json over a megabyte, as a release's is", () => {
  const big = Array.from({ length: 2500 }, (_, index) => ({ name: `big-${index}`, type: "registry:lib", description: "x".repeat(400) }));
  const large = repo(undefined, big);
  assert.ok(statSync(join(large.dir, "registry.json")).size > 1024 * 1024);
  const result = large.verify();
  assert.equal(result.status, 0, result.stderr);
});
