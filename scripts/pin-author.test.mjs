import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { test } from "node:test";
import { URL, fileURLToPath } from "node:url";
import { scratchDir } from "./scratch.mjs";

const script = fileURLToPath(new URL("./pin-author.sh", import.meta.url));

// A repository, and the identity the script sets in it, given an environment.
function run(env) {
  const dir = scratchDir("pin-author-");
  execFileSync("git", ["init", "-q", dir]);
  const result = spawnSync("bash", [script], { cwd: dir, encoding: "utf8", env: { PATH: process.env.PATH, HOME: dir, ...env } });
  assert.equal(result.status, 0, result.stderr);
  const git = (key) => execFileSync("git", ["config", key], { cwd: dir, encoding: "utf8" }).trim();
  return { name: git("user.name"), email: git("user.email") };
}

test("a pin is authored by the maintainer, never a bot, whichever tokens and app the workflow has", () => {
  const person = { name: "arimendelow", email: "16390116+arimendelow@users.noreply.github.com" };
  assert.deepEqual(run({ PIN_TOKEN: "person", APP_SLUG: "ouro-current", APP_TOKEN: "app" }), person);
  assert.deepEqual(run({ APP_SLUG: "ouro-current", APP_TOKEN: "app" }), person);
  assert.deepEqual(run({}), person);
});
