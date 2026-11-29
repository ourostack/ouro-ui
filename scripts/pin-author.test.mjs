import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { URL, fileURLToPath } from "node:url";
import { scratchDir } from "./scratch.mjs";

const script = fileURLToPath(new URL("./pin-author.sh", import.meta.url));

// A repository and a fake gh that answers /user for the token "person" and /users/<slug>[bot] for the app.
function run(env) {
  const dir = scratchDir("pin-author-");
  execFileSync("git", ["init", "-q", dir]);
  writeFileSync(join(dir, "gh"), `#!/bin/sh
case "$1 $2" in
  "api /user") [ "$GH_TOKEN" = person ] && printf 'ari\\t16390116\\n' || exit 1 ;;
  "api /users/ouro-current%5Bbot%5D") echo 357084126 ;;
  *) exit 1 ;;
esac
`);
  chmodSync(join(dir, "gh"), 0o755);
  const result = spawnSync("bash", [script], { cwd: dir, encoding: "utf8", env: { PATH: `${dir}:${process.env.PATH}`, HOME: dir, ...env } });
  assert.equal(result.status, 0, result.stderr);
  const git = (key) => execFileSync("git", ["config", key], { cwd: dir, encoding: "utf8" }).trim();
  return { name: git("user.name"), email: git("user.email") };
}

test("with the pin token, the commit is authored by the token's account, even when the app is installed", () => {
  assert.deepEqual(run({ PIN_TOKEN: "person", APP_SLUG: "ouro-current", APP_TOKEN: "app" }), { name: "ari", email: "16390116+ari@users.noreply.github.com" });
});

test("without the pin token, the commit is the app's, else github-actions[bot], and never a human's", () => {
  assert.deepEqual(run({ APP_SLUG: "ouro-current", APP_TOKEN: "app" }), { name: "ouro-current[bot]", email: "357084126+ouro-current[bot]@users.noreply.github.com" });
  assert.deepEqual(run({}), { name: "github-actions[bot]", email: "41898282+github-actions[bot]@users.noreply.github.com" });
});

test("a pin token GitHub does not accept falls back to the app's identity instead of failing the run", () => {
  assert.equal(run({ PIN_TOKEN: "revoked", APP_SLUG: "ouro-current", APP_TOKEN: "app" }).name, "ouro-current[bot]");
});
