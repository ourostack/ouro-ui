// Each script an app runs, started through a linked folder. Node follows links for import.meta.url but leaves
// process.argv[1] as it was typed, so a script that compares the two as they are prints nothing and exits 0 there,
// and a gate built on it passes without a check (#7752).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { scratchDir } from "./scratch.mjs";
import { treeFiles } from "./tree.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Each script, with arguments it refuses, or a report it reads, so it prints without needing an app around it. */
const scripts = {
  ".github/actions/check/unjudged.mjs": ["no-such-report.json"],
  "registry/ouro/ax/flows.ts": ["no-such-command"],
  "registry/ouro/ax/surfaces.ts": ["no-such-command"],
  "registry/ouro/ax/xray.ts": ["--no-such-flag"],
  "registry/ouro/census/census-compare.mjs": [],
  "registry/ouro/census/census-merge.mjs": [],
  "registry/ouro/census/census-update.mjs": [],
  "registry/ouro/check/base-check.ts": ["no-such-app"],
  "registry/ouro/check/check.ts": ["--no-such-flag"],
  "registry/ouro/check/fades.ts": ["--no-such-flag"],
  "registry/ouro/images/images.ts": ["--no-such-flag"],
  "registry/ouro/lib/ouro/claims-check.mjs": ["no-such-command"],
  "registry/ouro/source-rules/source-rules.mjs": ["--no-such-flag"],
  "scripts/live-sites.mjs": ["no-such-command"],
  "scripts/ouro-census/base.mts": [],
  "scripts/ouro-census/census.mts": ["--no-such-flag"],
  "scripts/ouro-census/child.mts": ["no-such-config.json"],
  "scripts/ouro-census/manifest.mts": ["--no-such-flag"],
};

const scratch = scratchDir("ouro-linked-folder-");
const link = join(scratch, "linked");
// Windows lets anyone make a junction; every other system ignores the type.
symlinkSync(root, link, "junction");

const run = (args) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, args, { cwd: scratch, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
  return { status, stdout, stderr };
};

for (const [file, args] of Object.entries(scripts)) {
  test(`${file} says and exits the same through a linked folder`, () => {
    const direct = run([join(root, file), ...args]);
    assert.notEqual(direct.stdout + direct.stderr, "", "run directly, it prints something");
    assert.doesNotMatch(direct.stderr, /ERR_MODULE_NOT_FOUND|SyntaxError/, "run directly, it loads");
    assert.deepEqual(run([join(link, file), ...args]), direct);
  });

  test(`${file} runs nothing when it is imported`, () => {
    const url = pathToFileURL(join(link, file)).href;
    assert.deepEqual(run(["--input-type=module", "--eval", `await import(${JSON.stringify(url)})`, "not-a-file"]), { status: 0, stdout: "", stderr: "" });
  });
}

test("every shipped script that runs itself is started through a linked folder here", () => {
  const read = (file) => readFileSync(join(root, file), "utf8");
  const shipped = ["registry", ".github/actions", "scripts/ouro-census"].flatMap((folder) => treeFiles(join(root, folder)).map((file) => `${folder}/${file}`));
  // An action also runs scripts from outside its folder, in the job of whoever uses it.
  const called = shipped.filter((file) => /\/action\.ya?ml$/.test(file)).flatMap((file) => [...read(file).matchAll(/\$GITHUB_ACTION_PATH\/(?:\.\.\/)+([\w./-]+)/g)].map(([, script]) => script));
  const found = [...new Set([...shipped, ...called])]
    .filter((file) => /\.[mc]?[jt]s$/.test(file) && !/(^|\/)fixtures\/|\.(?:node-)?test\./.test(file))
    .filter((file) => read(file).includes("process.argv[1]"));
  assert.deepEqual(found.sort(), Object.keys(scripts).sort());
});
