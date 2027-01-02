import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const workflowsDir = join(root, ".github/workflows");

const runsUnpinnedNpm = (text) =>
  text
    .split("\n")
    .some(
      (line) =>
        !/^\s*#/.test(line) &&
        !/\becho\b/.test(line) &&
        !/(?:^|[\s;&|(])npm ci(?:\s|$)/.test(line) &&
        /(?:^|[\s;&|(])(?:npx|npm)\s/.test(line),
    );

test("every workflow outside ci.yml that runs unpinned npm or npx resolves through the day-old cutoff, shim and fetch retries", () => {
  const files = readdirSync(workflowsDir)
    .filter((name) => name.endsWith(".yml") && name !== "ci.yml")
    .sort();
  const callers = files.filter((name) => runsUnpinnedNpm(readFileSync(join(workflowsDir, name), "utf8")));
  assert.deepEqual(callers, ["agent-benchmark-apple.yml", "agent-benchmark.yml", "ax-feel.yml", "feel-critic.yml", "feel-pages.yml", "feel-truth.yml", "incumbent.yml", "sync-brand.yml"]);

  for (const name of callers) {
    const text = readFileSync(join(workflowsDir, name), "utf8");
    assert.match(text, /npm_config_fetch_retries=5\b/, `${name} sets npm_config_fetch_retries=5`);
    assert.match(text, /npm_config_before=.*date -u -d '1 day ago' \+%Y-%m-%dT%H:%M:%SZ/, `${name} sets a day-old npm_config_before`);
    assert.match(text, /OURO_NPM_BEFORE_FILE=.*\$RUNNER_TEMP\/npm-before/, `${name} sets OURO_NPM_BEFORE_FILE`);
    assert.match(text, /\$GITHUB_WORKSPACE\/(?:tools\/)?scripts\/npm-cutoff/, `${name} puts scripts/npm-cutoff on PATH`);
    if (/runs-on:\s*macos/.test(text)) {
      assert.match(text, /date -u -v-1d \+%Y-%m-%dT%H:%M:%SZ/, `${name} carries macOS date fallback`);
    }
  }
});

test("agent-usability create.sh resolves npm and npx through the day-old cutoff, shim and fetch retries", () => {
  const path = join(root, "scripts/agent-usability/arms/create.sh");
  const script = readFileSync(path, "utf8");
  assert.match(script, /^export npm_config_fetch_retries=5\b/m);
  assert.match(script, /^export npm_config_before="\$\{npm_config_before:-\$\(date -u -d '1 day ago' \+%Y-%m-%dT%H:%M:%SZ 2>\/dev\/null \|\| date -u -v-1d \+%Y-%m-%dT%H:%M:%SZ\)\}"$/m);
  assert.match(script, /^export PATH="\$root\/scripts\/npm-cutoff:\$PATH" OURO_NPM_BEFORE_FILE="\$\{OURO_NPM_BEFORE_FILE:-\$\(mktemp\)\}"$/m);
  const syntax = spawnSync("bash", ["-n", path], { encoding: "utf8" });
  assert.equal(syntax.status, 0, syntax.stderr);
});
