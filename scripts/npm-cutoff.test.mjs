import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { MAX_STEPS, startingCutoff, stepBack, tooNew, withCutoff } from "./npm-cutoff.mjs";
import { scratchDir } from "./scratch.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// The registry as it was published, recorded from npm (#5129): typescript-eslint published its 8.75.0 family over four
// minutes, each package naming the others' exact version, after 8.74.0 the week before.
const published = {
  "@typescript-eslint/parser": { "8.74.0": "2026-11-30T17:05:00.000Z", "8.75.0": "2026-12-07T17:06:15.850Z" },
  "@typescript-eslint/types": { "8.74.0": "2026-11-30T17:04:00.000Z", "8.75.0": "2026-12-07T17:08:19.874Z" },
};
const failingCutoff = "2026-12-07T17:07:52Z";

/** npm's resolution of the parser at a cutoff, from the recorded times: the newest parser out by then, and the exact types it names. */
function resolve(before) {
  const out = (name) => Object.entries(published[name]).filter(([, time]) => new Date(time) <= new Date(before)).map(([version]) => version);
  const parser = out("@typescript-eslint/parser").at(-1);
  if (!out("@typescript-eslint/types").includes(parser)) {
    return { status: 1, output: `npm error code ETARGET\nnpm error notarget No matching version found for @typescript-eslint/types@${parser} with a date before ${new Date(before).toLocaleString("en-US")}.\n` };
  }
  return { status: 0, output: `added @typescript-eslint/parser@${parser}\n` };
}

test("a cutoff inside a family's publish window fails as npm does, and stepping back an hour resolves the family before it", async () => {
  assert.equal(resolve(failingCutoff).status, 1);
  assert.equal(tooNew(resolve(failingCutoff).output), "@typescript-eslint/types@8.75.0");
  const logged = [];
  const ran = [];
  const result = await withCutoff(failingCutoff, async (before) => (ran.push(before), resolve(before)), (line) => logged.push(line));
  assert.deepEqual(ran, [failingCutoff, "2026-12-07T16:07:52Z"]);
  assert.deepEqual(result, { status: 0, before: "2026-12-07T16:07:52Z" });
  assert.deepEqual(logged, ["::notice title=npm cutoff::@typescript-eslint/types@8.75.0 was published after the cutoff 2026-12-07T17:07:52Z, while a package that names it was out before it: npm resolves again as of 2026-12-07T16:07:52Z (#5129)."]);
});

test("a version missing only from the cached version lists is found by asking the registry, at the same cutoff", async () => {
  const missing = { status: 1, output: "npm error notarget No matching version found for a@1.0.1 with a date before x.\n" };
  const ran = [];
  const run = async (before, online) => (ran.push([before, online]), online ? { status: 0, output: "added\n" } : missing);
  assert.deepEqual(await withCutoff(failingCutoff, run, () => {}, true), { status: 0, before: failingCutoff });
  assert.deepEqual(ran, [[failingCutoff, false], [failingCutoff, true]]);

  // Missing from the registry at that cutoff too: the cutoff steps back, still asking the registry.
  ran.length = 0;
  const tooYoung = async (before, online) => (ran.push([before, online]), ran.length < 3 ? missing : { status: 0, output: "added\n" });
  assert.deepEqual(await withCutoff(failingCutoff, tooYoung, () => {}, true), { status: 0, before: "2026-12-07T16:07:52Z" });
  assert.deepEqual(ran, [[failingCutoff, false], [failingCutoff, true], ["2026-12-07T16:07:52Z", true]]);
});

test("any other failure is the command's own: no step back, its status kept", async () => {
  for (const output of ["npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/nope\n", "npm error code ECONNRESET\n"]) {
    const ran = [];
    assert.deepEqual(await withCutoff(failingCutoff, async (before) => (ran.push(before), { status: 1, output }), () => {}), { status: 1, before: failingCutoff });
    assert.deepEqual(ran, [failingCutoff]);
  }
});

test("the cutoff steps back at most six hours, then fails naming the package still too new", async () => {
  const logged = [];
  const ran = [];
  const result = await withCutoff(failingCutoff, async (before) => (ran.push(before), { status: 1, output: "npm error notarget No matching version found for a@1.0.0 with a date before x.\n" }), (line) => logged.push(line));
  assert.equal(MAX_STEPS, 6);
  assert.equal(ran.length, MAX_STEPS + 1);
  assert.deepEqual(result, { status: 1, before: "2026-12-07T11:07:52Z" });
  assert.match(logged.at(-1), /^::error title=npm cutoff::a@1\.0\.0 was published after 2026-12-07T11:07:52Z, still, after 6 steps back/);
});

test("a run starts from the cutoff it stepped back to, when that is earlier than its own", () => {
  const dir = scratchDir("ouro-npm-cutoff-");
  const file = join(dir, "before");
  assert.equal(startingCutoff({ npm_config_before: failingCutoff }, file), failingCutoff);
  writeFileSync(file, "2026-12-07T16:07:52Z\n");
  assert.equal(startingCutoff({ npm_config_before: failingCutoff }, file), "2026-12-07T16:07:52Z");
  assert.equal(startingCutoff({ npm_config_before: "2026-12-07T15:00:00Z" }, file), "2026-12-07T15:00:00Z");
  assert.equal(stepBack("2026-12-07T00:30:00Z"), "2026-12-06T23:30:00Z");
});

test("the npm shim runs the real npm at a stepped cutoff, passes its output and status through, and keeps the cutoff for the run", async () => {
  const dir = scratchDir("ouro-npm-cutoff-shim-");
  // A real npm stand-in: it resolves from the recorded times at whatever cutoff it is handed.
  const fake = join(dir, "bin");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(fake);
  writeFileSync(
    join(fake, "npm"),
    `#!/usr/bin/env node
const resolve = ${resolve.toString().replace(/^function resolve/, "function")};
const published = ${JSON.stringify(published)};
const { status, output } = resolve(process.env.npm_config_before);
(status ? process.stderr : process.stdout).write(output);
process.exit(status);
`,
  );
  chmodSync(join(fake, "npm"), 0o755);
  const file = join(dir, "before");
  const child = spawn(join(root, "scripts/npm-cutoff/npm"), ["install", "@typescript-eslint/parser"], {
    env: { ...process.env, PATH: [join(root, "scripts/npm-cutoff"), fake, dirname(process.execPath)].join(delimiter), npm_config_before: failingCutoff, OURO_NPM_BEFORE_FILE: file },
  });
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  child.stderr.on("data", (chunk) => (out += chunk));
  const status = await new Promise((done) => child.on("close", done));
  assert.equal(status, 0, out);
  assert.match(out, /No matching version found for @typescript-eslint\/types@8\.75\.0/);
  assert.match(out, /::notice title=npm cutoff::@typescript-eslint\/types@8\.75\.0 was published after the cutoff 2026-12-07T17:07:52Z/);
  assert.match(out, /added @typescript-eslint\/parser@8\.74\.0\n$/);
  assert.equal(readFileSync(file, "utf8"), "2026-12-07T16:07:52Z\n");
});

test("a stand-in npm ahead of the shim on the PATH that runs the shim (install-test.sh's serial npm) gets the real npm, not itself again", async () => {
  const dir = scratchDir("ouro-npm-cutoff-chain-");
  const { mkdirSync } = await import("node:fs");
  const real = join(dir, "real");
  const serial = join(dir, "serial");
  mkdirSync(real);
  mkdirSync(serial);
  writeFileSync(join(real, "npm"), "#!/bin/sh\necho real npm ran\n");
  // As install-test.sh's serial npm: first on the PATH, it runs the npm it found there before it, the shim, by its path.
  writeFileSync(join(serial, "npm"), `#!/bin/sh\n[ -n "$OURO_TEST_HELD" ] && exec ${join(root, "scripts/npm-cutoff/npm")} "$@"\nOURO_TEST_HELD=1 exec ${join(root, "scripts/npm-cutoff/npm")} "$@"\n`);
  chmodSync(join(real, "npm"), 0o755);
  chmodSync(join(serial, "npm"), 0o755);
  const child = spawn(join(serial, "npm"), ["install"], {
    env: { ...process.env, PATH: [serial, join(root, "scripts/npm-cutoff"), real, dirname(process.execPath), "/bin", "/usr/bin"].join(delimiter), npm_config_before: failingCutoff },
  });
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  child.stderr.on("data", (chunk) => (out += chunk));
  const ended = await Promise.race([new Promise((done) => child.on("close", (status) => done({ status }))), wait(10_000, null, { ref: false })]);
  if (!ended) child.kill("SIGKILL");
  assert.deepEqual(ended, { status: 0 }, out.slice(0, 400));
  assert.equal(out, "real npm ran\n");
});

test("ERESOLVE with Found: <pkg>@undefined for a split-published peer steps the cutoff back, while a real peer mismatch does not (#5220)", async () => {
  const splitPeer = [
    "npm error code ERESOLVE",
    "npm error While resolving: ouro-install-fixture@0.0.0",
    "npm error Found: storybook@undefined",
    "npm error node_modules/storybook",
    'npm error   dev storybook@"*" from the root project',
    "npm error Could not resolve dependency:",
    'npm error peer storybook@"^11.0.4" from @storybook/react-vite@11.0.4',
  ].join("\n");
  assert.equal(tooNew(splitPeer), "storybook@^11.0.4");
  const ran = [];
  const result = await withCutoff(failingCutoff, async (before) => {
    ran.push(before);
    return ran.length === 1 ? { status: 1, output: splitPeer } : { status: 0, output: "added\n" };
  }, () => {});
  assert.deepEqual(ran, [failingCutoff, "2026-12-07T16:07:52Z"]);
  assert.deepEqual(result, { status: 0, before: "2026-12-07T16:07:52Z" });

  const realMismatch = splitPeer.replace("storybook@undefined", "storybook@10.6.1");
  assert.equal(tooNew(realMismatch), undefined);
  const mismatched = [];
  assert.deepEqual(
    await withCutoff(failingCutoff, async (before) => (mismatched.push(before), { status: 1, output: realMismatch }), () => {}),
    { status: 1, before: failingCutoff },
  );
  assert.deepEqual(mismatched, [failingCutoff]);
});

test("install-test.sh pins the test tooling from package.json in current before adding -tests items (#5220)", () => {
  const script = readFileSync(join(root, "scripts/install-test.sh"), "utf8");
  assert.match(script, /^pin_test_tools\(\) \{/m);
  const current = script.slice(script.indexOf('if [ "$variant" = current ]; then'), script.indexOf('if [ -n "${OURO_REUSE_APP:-}" ]'));
  const pinAt = current.indexOf("pin_test_tools");
  const addAt = current.indexOf('shadcn_add "${test_items[@]}"');
  const cmpAt = current.indexOf('cmp package.json "$registry/package.before.json"');
  assert.ok(pinAt > 0 && addAt > pinAt && cmpAt > addAt, "current pins the test tools before adding -tests items and checks package.json stays unchanged");
});

