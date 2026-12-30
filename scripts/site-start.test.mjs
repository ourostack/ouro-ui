import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { scratchDir } from "./scratch.mjs";
import { copyTree } from "./tree.mjs";

// The two commands a site with no Node project runs, https://ui.ouroboros.bot/start.sh and /check.sh, against a small
// repository of their own in place of GitHub's.
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TAG = "v9.9.9";

/** A repository with the files the scripts read, tagged as a release. */
function release(files) {
  const repo = scratchDir("site-start-repo-");
  for (const file of files) copyTree(join(root, file), join(repo, file));
  return repo;
}
function tagIt(repo) {
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { stdio: "pipe" });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "release");
  git("tag", TAG);
  git("config", "uploadpack.allowFilter", "true");
}

test("start.sh reports clean usage when the folder is missing or empty", () => {
  for (const args of [[], [""]]) {
    const result = spawnSync("bash", [join(root, "site/public/start.sh"), ...args], { encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, "usage: start.sh <new folder>\n");
  }
  const piped = spawnSync("bash", ["-s", "--"], { input: readFileSync(join(root, "site/public/start.sh"), "utf8"), encoding: "utf8" });
  assert.equal(piped.status, 1);
  assert.equal(piped.stdout, "");
  assert.equal(piped.stderr, "usage: start.sh <new folder>\n");
});

test("start.sh writes the starting pages, the stylesheets, the check's workflow and a record Ouro Current reads", () => {
  const repo = release(["site/start", "site/public/css"]);
  tagIt(repo);
  const to = join(scratchDir("site-start-"), "my-site");
  const run = () => spawnSync("bash", [join(root, "site/public/start.sh"), to], { encoding: "utf8", env: { ...process.env, OURO_TAG: TAG, OURO_REPO: `file://${repo}` } });
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const record = JSON.parse(readFileSync(join(to, ".github/ouro-hx-installed.json"), "utf8"));
  assert.equal(record.tag, TAG);
  assert.match(record.tagCommit, /^[0-9a-f]{40}$/);
  assert.deepEqual(Object.keys(record.files), readdirSync(join(to, "public/ouro")).sort().map((name) => `public/ouro/${name}`));
  for (const [file, hash] of Object.entries(record.files)) assert.equal(createHash("sha256").update(readFileSync(join(to, file))).digest("hex"), hash);
  // Each file the pages ask for is there.
  for (const page of ["index.html", "about/index.html", "404.html"]) {
    for (const [, path] of readFileSync(join(to, "public", page), "utf8").matchAll(/(?:href|src)="(\/[^"]*\.\w+)"/g)) assert.ok(existsSync(join(to, "public", path)), `${page} asks for ${path}`);
  }
  const workflow = readFileSync(join(to, ".github/workflows/ouro-check.yml"), "utf8");
  assert.match(workflow, new RegExp(`uses: ourostack/ouro-ui/\\.github/actions/check@${TAG}$`, "m"));
  assert.doesNotMatch(workflow, /\{\{tag\}\}/);
  const again = run();
  assert.equal(again.status, 1);
  assert.match(again.stderr, /already exists/);
});

test("the starting pages write no layout of their own", () => {
  const css = readFileSync(join(root, "site/start/public/brand.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, name] of css.matchAll(/^\s*([\w-]+)\s*:/gm)) assert.match(name, /^--/, "brand.css sets tokens only");
  for (const page of ["index.html", "about/index.html", "404.html"]) assert.doesNotMatch(readFileSync(join(root, "site/start/public", page), "utf8"), /<style|\sstyle=/);
});

test("check.sh fetches the release the site's record names, once, and runs it on what it is given", () => {
  const repo = scratchDir("site-start-repo-");
  const put = (file, text) => {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    writeFileSync(join(repo, file), text);
  };
  put("package.json", JSON.stringify({ devDependencies: { playwright: "1.0.0", "axe-core": "4.0.0" } }));
  put("registry/ouro/check/check.ts", "console.log(`checked ${process.argv.slice(2).join(\" \")}`);\n");
  put("registry/ouro/ax/ax.ts", "export {};\n");
  tagIt(repo);
  // npm, for the two packages: it notes what it was asked for and puts a Playwright there that installs nothing.
  const bin = scratchDir("site-start-bin-");
  writeFileSync(join(bin, "npm"), `#!/usr/bin/env bash\necho "$@" >> "${bin}/asked"\nmkdir -p "$3/node_modules/playwright"\necho "" > "$3/node_modules/playwright/cli.js"\n`);
  chmodSync(join(bin, "npm"), 0o755);
  const site = scratchDir("site-start-site-");
  mkdirSync(join(site, ".github"));
  writeFileSync(join(site, ".github/ouro-hx-installed.json"), JSON.stringify({ tag: TAG }));
  const cache = scratchDir("site-start-cache-");
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, OURO_REPO: `file://${repo}`, XDG_CACHE_HOME: cache };
  delete env.OURO_TAG;
  const run = (...args) => spawnSync("bash", [join(root, "site/public/check.sh"), ...args], { cwd: site, encoding: "utf8", env });
  const first = run("public", "--pages", "/a/");
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout, "checked public --pages /a/\n");
  assert.match(first.stderr, /fetching Ouro check v9\.9\.9/);
  const path = run("--path");
  assert.equal(path.stdout, `${cache}/ouro-check/${TAG}/ouro-ui/registry/ouro/check/check.ts\n`);
  const asked = readFileSync(join(bin, "asked"), "utf8").trim().split("\n");
  assert.equal(asked.length, 1, "the second run uses the copy the first kept");
  assert.match(asked[0], /playwright@1\.0\.0 axe-core@4\.0\.0$/);
  const wrong = spawnSync("bash", [join(root, "site/public/check.sh"), "public"], { cwd: site, encoding: "utf8", env: { ...env, OURO_TAG: "main" } });
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /"main" is not an Ouro UI release tag/);
});
