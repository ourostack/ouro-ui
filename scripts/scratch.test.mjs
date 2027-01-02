import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { longestFirst, runScriptTests } from "./run-script-tests.mjs";
import { scratchDir } from "./scratch.mjs";
import { treeFiles } from "./tree.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("a test file's scratch folders are gone after its tests, whether they passed or failed", () => {
  const dir = scratchDir("ouro-scratch-fixture-");
  const made = join(dir, "made.txt");
  const file = join(dir, "fixture.test.mjs");
  writeFileSync(
    file,
    `import { appendFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { scratchDir } from ${JSON.stringify(join(root, "scripts/scratch.mjs"))};
test("passes", () => {
  const folder = scratchDir("ouro-scratch-test-");
  writeFileSync(folder + "/copy.txt", "x");
  appendFileSync(${JSON.stringify(made)}, folder + "\\n");
});
test("fails", () => {
  appendFileSync(${JSON.stringify(made)}, scratchDir("ouro-scratch-test-") + "\\n");
  throw new Error("on purpose");
});
`,
  );
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ["--test", "--test-reporter=tap", file], { encoding: "utf8", env });
  assert.match(result.stdout, /^not ok \d+ - fails$/m);
  const folders = readFileSync(made, "utf8").trim().split("\n");
  assert.equal(folders.length, 2);
  for (const folder of folders) assert.equal(existsSync(folder), false, `${folder} is still there`);
});

test("every script test makes its temp folders through scratchDir, so none is left in $TMPDIR", () => {
  const tests = ["scripts", "site/scripts"].flatMap((dir) =>
    treeFiles(join(root, dir))
      .filter((file) => file.endsWith(".test.mjs"))
      .map((file) => join(dir, file)),
  );
  const direct = tests.filter((file) => /\btmpdir\(\)/.test(readFileSync(join(root, file), "utf8")));
  assert.deepEqual(direct, [], "make temp folders with scratchDir (scripts/scratch.mjs), which removes them");
});

test("pnpm test:scripts and the script test shards warn about anything a run leaves in its temp folder, and remove it", () => {
  const dir = scratchDir("ouro-run-script-tests-");
  const file = (name, body) => {
    writeFileSync(join(dir, name), `import { mkdirSync } from "node:fs";\nimport { join } from "node:path";\nimport { test } from "node:test";\n${body}\n`);
    return join(dir, name);
  };
  // A leak through any path, here an import's own folder under TMPDIR, not only a test's.
  const leaky = file("leaky.test.mjs", 'test("leaks", () => { mkdirSync(join(process.env.TMPDIR, "copy-of-the-repository")); });');
  const failing = file("failing.test.mjs", 'test("fails", () => { throw new Error("on purpose"); });');
  // What Node and Chromium leave there of their own accord is not reported.
  const tidy = file("tidy.test.mjs", 'test("tidy", () => { mkdirSync(join(process.env.TMPDIR, "node-compile-cache"), { recursive: true }); mkdirSync(join(process.env.TMPDIR, ".org.chromium.Chromium.a1B2c3")); });');
  const temps = () => readdirSync(dirname(dir)).filter((name) => name.startsWith("ouro-script-tests-"));
  const before = temps();
  const run = (file, options = {}) => {
    const logged = [];
    const report = join(dir, `${Math.random()}.txt`);
    const status = runScriptTests(["--test-reporter=spec", `--test-reporter-destination=${report}`, file], { log: (line) => logged.push(line), strict: false, ...options });
    return { status, logged: logged.join("\n"), report: readFileSync(report, "utf8") };
  };
  const warning = /^::warning::The script tests left 1 item\(s\) in their temp folder, removed with it: copy-of-the-repository\. Make each in its test with scratchDir \(scripts\/scratch\.mjs\), which removes it\.$/;
  // The run's result is the tests' own; a leftover is a warning.
  const leaked = run(leaky);
  assert.equal(leaked.status, 0, leaked.report);
  assert.match(leaked.logged, warning);
  assert.equal(run(failing).status, 1);
  // Strict, to hunt a leak locally (OURO_STRICT_TMPDIR=1): the leftover fails the run.
  const strict = run(leaky, { strict: true });
  assert.equal(strict.status, 1, strict.report);
  assert.match(strict.logged, warning);
  // A tidy run, in CI's default mode, passes with no warning.
  const clean = run(tidy);
  assert.equal(clean.status, 0, `${clean.logged}\n${clean.report}`);
  assert.doesNotMatch(clean.logged, /::warning::/);
  assert.equal(clean.logged, "");
  assert.deepEqual(temps(), before, "each run removes its temp folder");
  assert.equal(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts["test:scripts"], "node scripts/run-script-tests.mjs");
});

test("the runner starts the longest files first, and one with no recorded time before them", () => {
  assert.deepEqual(longestFirst(["a", "b", "new", "c"], { a: 1, b: 3, c: 2 }), ["new", "b", "c", "a"]);
  const dir = scratchDir("ouro-order-");
  const started = join(dir, "started.txt");
  const [short, long, failing] = ["a-short", "b-long", "c-failing"].map((name) => {
    const file = join(dir, `${name}.test.mjs`);
    writeFileSync(file, `import { appendFileSync } from "node:fs";\nimport { test } from "node:test";\nappendFileSync(${JSON.stringify(started)}, "${name} ");\ntest("${name}", () => { if (${name === "c-failing"}) throw new Error("on purpose"); });\n`);
    return file;
  });
  const run = (...files) => {
    writeFileSync(started, "");
    const reports = ["spec", "./scripts/timings-node-reporter.mjs"].flatMap((reporter, i) => [`--test-reporter=${reporter}`, `--test-reporter-destination=${join(dir, `report-${i}`)}`]);
    const status = runScriptTests(["--test-concurrency=1", ...reports, ...files], { timings: { [short]: 1, [long]: 3, [failing]: 2 } });
    return { status, started: readFileSync(started, "utf8"), times: Object.keys(JSON.parse(readFileSync(join(dir, "report-1"), "utf8"))).length };
  };
  assert.deepEqual(run(short, long), { status: 0, started: "b-long a-short ", times: 2 });
  assert.deepEqual(run(short, long, failing), { status: 1, started: "b-long c-failing a-short ", times: 3 });
});

test("a failing file is named while a longer one before it still runs, and an interrupted run names that one and stops it", { skip: process.platform === "win32" }, async () => {
  const dir = scratchDir("ouro-interrupt-");
  const [hanging, failing] = [join(dir, "a-hanging.test.mjs"), join(dir, "b-failing.test.mjs")];
  const pidFile = join(dir, "pid");
  writeFileSync(hanging, `import { writeFileSync } from "node:fs";\nimport { test } from "node:test";\nwriteFileSync(${JSON.stringify(pidFile)}, String(process.pid));\ntest("hangs", () => new Promise(() => setInterval(() => {}, 1000)));\n`);
  // It fails once the other file is running, so the interruption always finds that one started.
  writeFileSync(failing, `import { existsSync } from "node:fs";\nimport { test } from "node:test";\ntest("fails", async () => {\n  while (!existsSync(${JSON.stringify(pidFile)})) await new Promise((done) => setTimeout(done, 20));\n  throw new Error("on purpose");\n});\n`);
  const env = { ...process.env };
  delete env["NODE_TEST_CONTEXT"];
  const child = spawn(process.execPath, ["scripts/run-tests-in-order.mjs", "--test-concurrency=2", hanging, failing], { cwd: root, stdio: ["ignore", "ignore", "pipe"], env });
  let said = "";
  child.stderr.setEncoding("utf8").on("data", (text) => {
    said += text;
    if (/Failed: .*b-failing/.test(text)) child.kill("SIGTERM");
  });
  const [status] = await once(child, "close");
  assert.equal(status, 1);
  assert.match(said, /Interrupted before these files ended: [^,]*a-hanging\.test\.mjs\n/);
  const pid = Number(readFileSync(pidFile, "utf8"));
  const alive = () => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  for (let i = 0; i < 100 && alive(); i++) await delay(50);
  assert.equal(alive(), false);
});
