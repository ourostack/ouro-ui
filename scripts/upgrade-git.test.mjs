import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, URL } from "node:url";
import { sandboxEnv } from "./sandbox.mjs";
import { scratchDir } from "./scratch.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const shim = `${root}scripts/upgrade-git/git`;
const lookup = ["ls-remote", "--symref", "--", "https://github.com/ourostack/ouro-ui.git", "refs/heads/v0.1.0", "refs/tags/v0.1.0^{}", "refs/tags/v0.1.0", "v0.1.0"];

function fixture(body) {
  const dir = scratchDir("upgrade-git-");
  writeFileSync(`${dir}/git`, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return sandboxEnv({ root, registry: dir, OURO_UPGRADE_GIT: `${dir}/git`, GITHUB_STEP_SUMMARY: `${dir}/summary` }, [dir]);
}

test("only the upgrade's exact live lookup is timed, without changing Git's output or exit status", () => {
  const env = fixture(`printf '%s\\n' "$@"; echo diagnostic >&2; exit "$STATUS"`);
  const run = (args, status) => {
    const result = spawnSync(shim, args, { env: { ...env, STATUS: String(status) }, encoding: "utf8" });
    assert.equal(result.status, status, String(result.error ?? result.stderr));
    assert.equal(result.stdout, `${args.join("\n")}\n`);
    assert.equal(result.stderr, "diagnostic\n");
  };
  writeFileSync(env.GITHUB_STEP_SUMMARY, "");
  for (const args of [lookup.with(3, "https://example.com/private.git"), lookup.with(4, "refs/heads/main"), lookup.slice(0, -1), ["status"]]) run(args, 7);
  assert.equal(readFileSync(env.GITHUB_STEP_SUMMARY, "utf8"), "");
  run(lookup, 0);
  run(lookup, 128);
  const timings = readFileSync(env.GITHUB_STEP_SUMMARY, "utf8");
  assert.match(timings, /exit 0 in \d+ ms/);
  assert.match(timings, /exit 128 in \d+ ms/);
  assert.doesNotMatch(timings, /https:|diagnostic|refs\/|private/);
});

test("both upgrade layouts bound the public add but leave the rest of the install alone", () => {
  const env = fixture(`[ "$(command -v git)" = "$registry/git" ] || exit 125
printf 'live lookup\\n'`);
  const dir = env.registry;
  delete env.OURO_UPGRADE_GIT;
  writeFileSync(`${dir}/npx`, `#!/bin/bash
set -eu
if [ "\${3:-}" = add ]; then
  [ "$5" = ourostack/ouro-ui/dialog#v0.1.0 ]
  git ${lookup.map((arg) => `'${arg}'`).join(" ")}
else
  [ "$(command -v git)" = "$registry/git" ]
fi\n`, { mode: 0o755 });
  const script = readFileSync(`${root}scripts/install-test.sh`, "utf8");
  writeFileSync(env.GITHUB_STEP_SUMMARY, "");
  const retry = script.slice(script.indexOf("raw_fetch_dropped() {"), script.indexOf('\nif [ "$variant" = github ]; then'));
  const upgrade = script.slice(script.indexOf("  v010_app() {"), script.indexOf("  # After an upgrade:"));
  const result = spawnSync("bash", ["-c", `set -euo pipefail
shadcn=(npx --yes shadcn@fixture)
cp() { :; }
to_app_layout() { :; }
ls() { printf 'button\\ndialog\\nsheet\\n'; }
${retry}
${upgrade}
v010_app app
v010_app src`], { env, cwd: dir, encoding: "utf8" });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(result.stdout.match(/live lookup/g)?.length, 2);
  assert.equal(readFileSync(env.GITHUB_STEP_SUMMARY, "utf8").match(/exit 0 in \d+ ms/g)?.length, 2);
});

test("the v0.1.0 add is retried only when the last read of the file it lost was a 5xx, in that attempt", () => {
  const path = "registry/ouro/components/ouro/dialog/dialog.stories.tsx";
  const url = `https://raw.githubusercontent.com/ourostack/ouro-ui/6a5b2b8e6799774683ce90d854e9fc7b9e008b3d/${path}`;
  const script = readFileSync(`${root}scripts/install-test.sh`, "utf8");
  const retry = script.slice(script.indexOf("raw_fetch_dropped() {"), script.indexOf('\nif [ "$variant" = github ]; then'));
  const upgrade = script.slice(script.indexOf("  v010_app() {"), script.indexOf("  # After an upgrade:"));
  // One entry per add, in order over both layouts: "ok", or the raw reads a failed add logged.
  const run = (...adds) => {
    const env = fixture("exit 0");
    const dir = env.registry;
    delete env.OURO_UPGRADE_GIT;
    adds.forEach((reads, i) => writeFileSync(`${dir}/add.${i + 1}`, reads === "ok" ? "ok\n" : reads.map((read) => `${read}\n`).join("")));
    writeFileSync(`${dir}/npx`, `#!/bin/bash
set -eu
[ "\${3:-}" = add ] || exit 0
echo add >> "$registry/calls"
reads="$registry/add.$(($(wc -l < "$registry/calls")))"
if [ "$(cat "$reads")" = ok ]; then exit 0; fi
cat "$reads" >> "$OURO_FETCH_LOG"
echo 'raw-fetch-retry: ${new URL(url).pathname} failed (HTTP 503); try 4 of 4 in 4s'
echo 'RegistrySourceFileError: Failed to read GitHub source file "${path}" from ourostack/ouro-ui#v0.1.0.'
exit 1\n`, { mode: 0o755 });
    const result = spawnSync("bash", ["-c", `set -euo pipefail
shadcn=(npx --yes shadcn@fixture)
sleep() { :; }
cp() { :; }
to_app_layout() { :; }
ls() { printf 'button\\ndialog\\nsheet\\n'; }
${retry}
${upgrade}
v010_app app
v010_app src`], { env, cwd: dir, encoding: "utf8" });
    return { status: result.status, out: result.stdout + result.stderr, adds: readFileSync(`${dir}/calls`, "utf8").trim().split("\n").length };
  };

  const recovered = run([`503 ${url}`], "ok", [`503 ${url}`], "ok");
  assert.equal(recovered.status, 0, recovered.out);
  assert.equal(recovered.adds, 4);
  assert.ok(recovered.out.includes(`Final raw read of ${path}: 503`), recovered.out);
  for (const [name, adds] of [
    ["no evidence", [[]]],
    ["a 503 and then a 404", [[`503 ${url}`, `404 ${url}`]]],
    ["another path", [[`503 ${url}.other`]]],
    ["another commit", [[`503 ${url.replace("6a5b2b8e", "00000000")}`]]],
    ["evidence only from the attempt before", [[`503 ${url}`], []]],
    ["evidence only from the other layout", [[`503 ${url}`], "ok", []]],
    ["a 503 on every attempt", [[`503 ${url}`], [`503 ${url}`], [`503 ${url}`]]],
  ]) {
    const result = run(...adds);
    assert.equal(result.status, 1, `${name}: ${result.out}`);
    assert.equal(result.adds, adds.length, name);
  }
});

for (const stop of ["deadline", "caller", "owner exit", "Git exit"]) {
  test(`upgrade Git releases a helper holding both pipes on ${stop}`, { timeout: 25_000 }, async () => {
    const env = fixture(`trap '' TERM INT HUP
sleep ${stop === "deadline" ? 19 : 7} &
echo "$$ $!"
${stop === "Git exit" ? "exit 19" : "wait"}`);
    const other = spawn("sleep", ["30"], { stdio: "ignore" });
    const owner = `require("node:child_process").spawn(process.argv[1], process.argv.slice(2), { stdio: "inherit" })`;
    const options = { env, detached: true, timeout: 15_000 };
    const child = stop === "owner exit" ? spawn(process.execPath, ["-e", owner, shim, ...lookup], options) : spawn(shim, lookup, options);
    const closed = once(child, "close");
    const start = Date.now();
    try {
      const [line] = await once(child.stdout, "data");
      const pids = String(line).trim().split(" ").map(Number);
      assert.equal(pids.length, 2);
      if (stop === "caller") child.kill("SIGTERM");
      if (stop === "owner exit") child.kill("SIGKILL");
      const [code, signal] = await closed;
      assert.equal(signal, stop === "owner exit" ? "SIGKILL" : null);
      assert.equal(code, { deadline: 124, caller: 143, "owner exit": null, "Git exit": 19 }[stop]);
      assert.ok(Date.now() - start < (stop === "deadline" ? 15_000 : 5000));
      const reason = { deadline: "timeout", caller: "cancelled", "owner exit": "cancelled", "Git exit": "exit 19" }[stop];
      assert.match(readFileSync(env.GITHUB_STEP_SUMMARY, "utf8"), new RegExp(`${reason} in \\d+ ms`));
      const until = Date.now() + 2000;
      while (true) {
        const ps = spawnSync("ps", ["-o", "stat=", "-p", pids.join(",")], { encoding: "utf8" });
        assert.ok(ps.status === 0 || ps.status === 1, ps.stderr);
        if (!ps.stdout.trim().split(/\s+/).some((state) => state && !state.startsWith("Z"))) break;
        assert.ok(Date.now() < until, `still running: ${pids}`);
        await sleep(20);
      }
      assert.equal(other.exitCode, null);
      assert.equal(other.signalCode, null);
    } finally {
      other.kill();
      child.kill("SIGKILL");
    }
  });
}
