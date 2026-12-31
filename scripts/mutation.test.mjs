/* global performance, setImmediate, setTimeout */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, matchesGlob } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { scratchDir } from "./scratch.mjs";
import { copyTree } from "./tree.mjs";
import { changedLines, conclude, keptReport, strykerOptions, dryRunMinutes, runtimeIdentity, inScope, mutationRunners, HANG_UNIT_MUTANTS, HEAVY_TEST_SECONDS, SHARD_TARGET_SECONDS, nodeUnits, shardUnits, spanningMutants, splitRange, unitChanges, unitExclusions, unitMutateRanges, unitNodeExclusions, unitOwnedNodes, countDisables, describeSurvivor, disableProblems, estimateMutants, mutateRanges, mutates, parseShard, pinKill, pinMutationLine, runtimeSource, survivors, testFilesFor, verdict } from "./mutation.mjs";
import { parse } from "@babel/parser";
import traverse from "@babel/traverse";
import { DryRunStatus, MutantRunStatus, TestStatus } from "@stryker-mutator/api/test-runner";
import { GRACE_MS, ignoreReason, inOtherShard, isConnectionFailure, isClassList, keepDryRun, storedDryRun, SurvivorReporter, testPhases, VitestBrowserRunner } from "./mutation/plugins.mjs";
import { claimViteCache } from "./mutation/vite-cache.mjs";
import { dependencyFiles, dependencyHash, dropUnjudged, dryRunKey, harnessFiles, mergeReports, parseTestSeconds, planShards, pruneChangedFiles, recordSources, recordTests, scopeReport, shardCost, shardCount, strykerTimeout, hangRates, testSeconds, testsOf, timeoutRate, unmeasuredSeconds } from "./mutation/cache.mjs";

test("only a synchronized install-command pin and its exact test qualify for the short mutation pass", () => {
  const change = (path, text) => ({ path, before: text, after: text.replaceAll("v1.2.3", "v1.2.4") });
  const command = "npx shadcn@latest add ourostack/ouro-ui/ouro-base#v1.2.3";
  const pkg = change("package.json", JSON.stringify({ description: "Install #v1.2.3", ouro: { latestRelease: "v1.2.3" } }));
  const source = change("registry/ouro/lib/ouro/dev.ts", `devWarn(\n  "${command}",\n);`);
  const testFile = change("registry/ouro/lib/ouro/dev.test.ts", `const message = "Fix: ${command}.";`);
  const pin = [pkg, source, testFile];
  assert.equal(pinMutationLine([...pin, change("README.md", "Install #v1.2.3")]), 2);
  assert.equal(pinMutationLine([pkg, source]), undefined);
  assert.equal(pinMutationLine([source, testFile]), undefined);
  assert.equal(pinMutationLine([...pin, change("app.ts", "#v1.2.3")]), undefined);
  assert.equal(pinMutationLine([{ ...pkg, after: pkg.after.replace("Install", "Something else") }, source, testFile]), undefined);
  assert.equal(pinMutationLine([{ ...pkg, after: pkg.after.replace("#v1.2.4", "#v1.2.3") }, source, testFile]), undefined);
  assert.equal(pinMutationLine([pkg, source, { ...testFile, after: testFile.before }]), undefined);
  assert.equal(pinMutationLine([pkg, { ...source, after: `${source.after}\ncheckTheme();` }, testFile]), undefined);
  assert.equal(pinMutationLine([pkg, change(source.path, `devWarn("${command}", other);`), testFile]), undefined);
});

test("a pin needs its single string mutant killed by a passing baseline test, not missing or partial evidence", () => {
  const fileName = "registry/ouro/lib/ouro/dev.ts";
  const baseline = [{ id: "command", status: TestStatus.Success, fileName: "registry/ouro/lib/ouro/dev.test.ts" }];
  const killed = { fileName, status: "Killed", mutatorName: "StringLiteral", location: { start: { line: 7 }, end: { line: 7 } }, killedBy: ["command"], testsCompleted: 1 };
  assert.equal(pinKill([killed], baseline, 7), true);
  for (const status of ["Survived", "NoCoverage", "Ignored", "RuntimeError", "Timeout"]) {
    assert.equal(pinKill([{ ...killed, status }], baseline, 7), false);
  }
  for (const results of [[], [killed, killed], [{ ...killed, killedBy: [] }], [{ ...killed, testsCompleted: 0 }], [{ ...killed, fileName: "wrong.ts" }]]) {
    assert.equal(pinKill(results, baseline, 7), false);
  }
  assert.equal(pinKill([killed], baseline, 8), false);
  for (const tests of [null, [], [{ ...baseline[0], status: TestStatus.Failed }], [{ ...baseline[0], status: TestStatus.Skipped }]]) {
    assert.equal(pinKill([killed], tests, 7), false);
  }
});

test("runtimeSource takes component and lib code, and leaves tests, stories, types and the test kit", () => {
  for (const path of ["registry/ouro/components/ouro/button/button.tsx", "registry/ouro/components/ouro/dialog/dialog-styles.ts", "registry/ouro/lib/ouro/cn.ts"]) assert.ok(runtimeSource(path), path);
  for (const path of [
    "registry/ouro/components/ouro/button/button.test.tsx",
    "registry/ouro/components/ouro/button/button.touch.test.tsx",
    "registry/ouro/components/ouro/button/button.test-d.ts",
    "registry/ouro/components/ouro/button/button.stories.tsx",
    "registry/ouro/components/ouro/button/component.json",
    "registry/ouro/lib/ouro/env.d.ts",
    "registry/ouro/lib/ouro/testing/act.ts",
    "registry/ouro/e2e/ouro/button.spec.ts",
    "test/stories.tsx",
    "registry/ouro/lib/ouro/ouro-build-source.ts",
  ]) {
    assert.ok(!runtimeSource(path), path);
  }
});

test("every file the mutation shards can mutate is one the coverage gate measures, so a change it leaves out has nothing to mutate", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const config = readFileSync(join(root, "vitest.config.ts"), "utf8").split(/^ {4}coverage: \{$/m)[1];
  const globs = (key) => JSON.parse(config.match(new RegExp(`^ {6}${key}: (\\[.*\\]),$`, "m"))[1]);
  const [include, exclude] = [globs("include"), globs("exclude")];
  const measured = (path) => include.some((glob) => matchesGlob(path, glob)) && !exclude.some((glob) => matchesGlob(path, glob));
  const tracked = spawnSync("git", ["ls-files", "registry"], { cwd: root, encoding: "utf8" }).stdout.split("\n").filter(Boolean);
  const runtime = tracked.filter(runtimeSource);
  assert.ok(runtime.length > 100);
  assert.deepEqual(runtime.filter((path) => !measured(path)), []);
});

test("mutates is true for a change to any runtime source, and false for tests, stories, the test kit and everything else, over real pull requests' diffs", () => {
  // Pull requests' changed files, as GitHub listed them, with what CI's mutation plan should decide.
  const diffs = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures/mutation-pr-diffs.json"), "utf8"));
  assert.ok(diffs.some((diff) => diff.mutates) && diffs.some((diff) => !diff.mutates));
  for (const { pr, files, mutates: expected } of diffs) assert.equal(mutates(files), expected, `#${pr}`);
  // A change only to a component's tests used to start the shards, which then mutated nothing.
  assert.equal(mutates(["registry/ouro/components/ouro/chart/chart.test.tsx", "registry/ouro/components/ouro/chart/chart.stories.tsx", "registry/ouro/lib/ouro/testing/motion.ts"]), false);
  assert.equal(mutates(["registry/ouro/components/ouro/chart/chart.tsx"]), true);
  assert.equal(mutates(["registry/ouro/lib/ouro/cn.ts"]), true);
  assert.equal(mutates([]), false);
});

test("changedLines reads each hunk's new lines, and a hunk that only removed lines changes none", () => {
  const diff = [
    "diff --git a/registry/a.ts b/registry/a.ts",
    "--- a/registry/a.ts",
    "+++ b/registry/a.ts",
    "@@ -3,0 +4,2 @@ context",
    "+x",
    "+y",
    "@@ -10 +12 @@",
    "-old",
    "+new",
    "@@ -20,3 +22,0 @@",
    "-gone",
    "diff --git a/registry/b.ts b/registry/b.ts",
    "--- a/registry/b.ts",
    "+++ /dev/null",
    "@@ -1,2 +0,0 @@",
    "diff --git a/registry/c.tsx b/registry/c.tsx",
    "--- /dev/null",
    "+++ b/registry/c.tsx",
    "@@ -0,0 +1,5 @@",
  ].join("\n");
  assert.deepEqual(changedLines(diff), { "registry/a.ts": [[4, 5], [12, 12]], "registry/c.tsx": [[1, 5]] });
});

test("mutateRanges names each changed range of runtime source as Stryker's path:start-end", () => {
  assert.deepEqual(
    mutateRanges({
      "registry/ouro/components/ouro/button/button.tsx": [[4, 5], [12, 12]],
      "registry/ouro/components/ouro/button/button.test.tsx": [[1, 9]],
      "scripts/x.mjs": [[1, 1]],
    }),
    ["registry/ouro/components/ouro/button/button.tsx:4-5", "registry/ouro/components/ouro/button/button.tsx:12-12"],
  );
});

test("testFilesFor runs a component file's folder's tests, and a lib file's own tests, then its importers'", () => {
  const button = testFilesFor(["registry/ouro/components/ouro/button/button.tsx"]);
  assert.ok(button.own.includes("registry/ouro/components/ouro/button/button.test.tsx"));
  assert.ok(button.own.every((file) => file.startsWith("registry/ouro/components/ouro/button/")));
  assert.deepEqual(button.wider, []);
  const handoff = testFilesFor(["registry/ouro/lib/ouro/focus-handoff.ts"]);
  assert.deepEqual(handoff.own, ["registry/ouro/lib/ouro/focus-handoff.test.tsx"]);
  for (const folder of ["alert", "message", "toast"]) assert.ok(handoff.wider.some((file) => file.startsWith(`registry/ouro/components/ouro/${folder}/`)), folder);
  assert.ok(!handoff.wider.some((file) => file.startsWith("registry/ouro/components/ouro/button/")));
});

test("testFilesFor counts the lib tests that import a lib file as its own, as ouro-provider's tests do use-ouro's hook", () => {
  const useOuro = testFilesFor(["registry/ouro/lib/ouro/use-ouro.ts"]);
  assert.ok(useOuro.own.includes("registry/ouro/lib/ouro/ouro-provider.test.tsx"));
  assert.ok(useOuro.own.every((file) => file.startsWith("registry/ouro/lib/ouro/") && /\.test\.tsx?$/.test(file)));
});

test("survivors are the mutants that survived or that no test reached, described by place, mutator and replacement", () => {
  const results = [
    { status: "Killed", fileName: "a.ts", mutatorName: "BooleanLiteral", replacement: "false", location: { start: { line: 1, column: 0 } } },
    { status: "Survived", fileName: "a.ts", mutatorName: "ConditionalExpression", replacement: "true", location: { start: { line: 3, column: 4 } } },
    { status: "NoCoverage", fileName: "b.ts", mutatorName: "BlockStatement", replacement: "{}", location: { start: { line: 9, column: 0 } } },
    { status: "Ignored", fileName: "b.ts", mutatorName: "StringLiteral", replacement: '""', location: { start: { line: 2, column: 0 } } },
    { status: "Timeout", fileName: "b.ts", mutatorName: "UpdateOperator", replacement: "i--", location: { start: { line: 5, column: 0 } } },
  ];
  assert.deepEqual(survivors(results).map(describeSurvivor), ["a.ts:3:5 ConditionalExpression: true", "b.ts:9:1 BlockStatement: {}"]);
});

test("isClassList takes a string of Tailwind classes, and leaves words, sentences and markers", () => {
  for (const text of ["m-0 box-border flex", "forced-colors:border forced-colors:border-solid", "data-[orientation=vertical]:end-0 sm:pointer-fine:text-sm", "-translate-1/2", "[--ouro-x:calc(var(--spacing)*9)]", "!px-0"]) assert.ok(isClassList(text), text);
  for (const text of ["", "Close", "Remove menu.pdf", "is not a prop", "[ouro-ui] Button: x. Fix: y.", "menu", "sheet", "Character 1 of 6"]) assert.ok(!isClassList(text), text);
});

/** A stand-in for Babel's NodePath, enough for ignoreReason. */
function path(node, { binary, parent } = {}) {
  return {
    node,
    parentPath: parent ?? null,
    isStringLiteral: () => node.type === "StringLiteral",
    isTemplateLiteral: () => node.type === "TemplateLiteral",
    isBinaryExpression: () => node.type === "BinaryExpression",
    isStatement: () => node.type === "ExpressionStatement",
    toString: () => binary ?? "",
  };
}

test("the ouro-classes ignorer leaves out the development check, and mutates the rest", () => {
  assert.equal(ignoreReason(path({ type: "StringLiteral", value: "m-0 flex gap-2" })), undefined);
  assert.equal(ignoreReason(path({ type: "TemplateLiteral", quasis: [{ value: { cooked: "" } }, { value: { cooked: "" } }] })), undefined);
  assert.equal(ignoreReason(path({ type: "StringLiteral", value: "Close" })), undefined);
  const check = path({ type: "BinaryExpression" }, { binary: 'process.env.NODE_ENV !== "production"' });
  assert.match(ignoreReason(path({ type: "StringLiteral", value: "production" }, { parent: check })), /development check/);
  const statement = path({ type: "ExpressionStatement" });
  assert.equal(ignoreReason(path({ type: "Identifier" }, { parent: statement })), undefined);
  assert.equal(ignoreReason(path({ type: "BinaryExpression" }, { binary: "a !== b" })), undefined);
});

test("testPhases runs a mutant against its own file's tests, then its importers', and an unannounced file against every file's once", () => {
  const spec = (moduleId) => ({ moduleId });
  const byFile = new Map([
    ["registry/ouro/lib/ouro/focus-handoff.ts", { own: [spec("focus-handoff.test.tsx")], wider: [spec("alert.test.tsx"), spec("toaster.test.tsx")] }],
    ["registry/ouro/components/ouro/alert/alert.tsx", { own: [spec("alert.test.tsx")], wider: [] }],
  ]);
  assert.deepEqual(testPhases(byFile, "registry/ouro/components/ouro/alert/alert.tsx"), [[spec("alert.test.tsx")], []]);
  assert.deepEqual(testPhases(byFile, "registry/ouro/lib/ouro/focus-handoff.ts"), [[spec("focus-handoff.test.tsx")], [spec("alert.test.tsx"), spec("toaster.test.tsx")]]);
  assert.deepEqual(testPhases(byFile, ""), [[spec("focus-handoff.test.tsx"), spec("alert.test.tsx")], [spec("toaster.test.tsx")]]);
});

function mutationTestModule(specification, state = "passed") {
  return {
    project: specification.project,
    moduleId: specification.moduleId,
    children: {
      allTests: () => [{
        fullName: specification.moduleId,
        result: () => ({ state, errors: state === "failed" ? [{ message: "failed" }] : [] }),
        diagnostic: () => ({ duration: 1 }),
      }],
    },
    errors: () => [],
  };
}

test("VitestBrowserRunner runs browser projects in turn and returns only this run's tests", async () => {
  const specification = (project, moduleId) => ({ project: { name: project }, moduleId });
  const chromium = specification("ouro-chromium", "one.test.tsx");
  const touch = specification("ouro-touch", "two.touch.test.tsx");
  const moreChromium = specification("ouro-chromium", "three.test.tsx");
  const modules = [
    mutationTestModule(specification("ouro-chromium", "old.test.tsx"), "failed"),
    mutationTestModule(specification("ouro-chromium", "two.touch.test.tsx"), "failed"),
  ];
  const calls = [];
  let release;
  const hold = new Promise((resolve) => (release = resolve));
  const runner = new VitestBrowserRunner({});
  runner.vitest = {
    async runTestSpecifications(specifications, allTestsRun) {
      assert.equal(allTestsRun, false);
      calls.push(specifications);
      if (calls.length === 1) await hold;
      modules.push(...specifications.map((spec) => mutationTestModule(spec)));
      return { testModules: [...modules], unhandledErrors: [] };
    },
  };
  const run = runner.run(10_000, [chromium, touch, moreChromium]);
  try {
    assert.deepEqual(calls, [[chromium, moreChromium]]);
  } finally {
    release();
  }
  const result = await run;
  assert.deepEqual(calls, [[chromium, moreChromium], [touch]]);
  assert.deepEqual(result.tests.map(({ name, status }) => [name, status]), [
    ["one.test.tsx", TestStatus.Success],
    ["three.test.tsx", TestStatus.Success],
    ["two.touch.test.tsx", TestStatus.Success],
  ]);
  assert.deepEqual(result.errors, []);
});

test("mutants try edited tests before the rest of their phase, while the dry run still runs every file on one page", async (t) => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const edited = "message-list.arrival.test.tsx";
  const before = process.env.OURO_MUTATION_CHANGED_TESTS;
  t.after(() => {
    if (before === undefined) delete process.env.OURO_MUTATION_CHANGED_TESTS;
    else process.env.OURO_MUTATION_CHANGED_TESTS = before;
  });
  process.env.OURO_MUTATION_CHANGED_TESTS = JSON.stringify([edited, "importer.test.tsx", "unrelated.test.tsx"]);
  const project = { name: "ouro-chromium", config: { maxWorkers: 2 } };
  const spec = (file) => ({ project, moduleId: join(root, file) });
  const slow = spec("message-list.windowing.test.tsx");
  const arrival = spec(edited);
  const importer = spec("importer.test.tsx");
  const runner = new VitestBrowserRunner({});
  runner.byFile = new Map([["message-list.tsx", { own: [slow, arrival], wider: [importer] }]]);
  const calls = [];
  let fail;
  runner.vitest = {
    config: { root },
    async runTestSpecifications(batch) {
      calls.push([project.config.maxWorkers, ...batch]);
      for (const { moduleId } of batch) globalThis.__ouroMutant?.(moduleId);
      return { testModules: batch.map((s) => mutationTestModule(s, s === fail ? "failed" : "passed")), unhandledErrors: [] };
    },
  };
  const dry = await runner.dryRun({ timeout: 10_000 });
  assert.equal(dry.status, DryRunStatus.Complete);
  assert.deepEqual(calls.splice(0), [[1, slow, arrival, importer]]);
  const mutate = () => runner.mutantRun({ activeMutant: { id: "1", fileName: join(root, "message-list.tsx") }, timeout: 10_000 });
  fail = arrival;
  const killed = await mutate();
  assert.equal(killed.status, MutantRunStatus.Killed);
  assert.equal(killed.nrOfTests, 1);
  assert.deepEqual(calls.splice(0), [[2, arrival]]);
  fail = undefined;
  const survived = await mutate();
  assert.equal(survived.status, MutantRunStatus.Survived);
  assert.equal(survived.nrOfTests, 3);
  assert.deepEqual(calls, [[2, arrival], [2, slow], [2, importer]]);
});

const lost = Object.assign(new Error("[vitest] Browser connection was closed while running tests. Was the page closed unexpectedly?"), { code: "VITEST_BROWSER_CONNECTION_CLOSED" });
const crash = Object.assign(new Error("The chromium page crashed while running tests. This can happen if the browser ran out of memory."), { code: "VITEST_BROWSER_CONNECTION_CLOSED" });
const wrapped = (cause) => new Error("Failed to run the test /repo/one.test.tsx.", { cause });
const neverOpened = new Error('Failed to connect to the browser session "1" [ouro-chromium] within the timeout.');
const neverReady = new Error('The iframe "/repo/one.test.tsx" did not become ready within 60000ms. The tester likely failed to initialize.');
const thrownByMutant = new Error("Cannot read properties of undefined (reading 'focus')");

const testFile = (moduleId = "/repo/one.test.tsx", project = "ouro-chromium") => ({ project: { name: project }, moduleId });

/**
 * A runner over the test files in `own`, whose `answer(call, batch)` stands for each Vitest run and
 * gives how it ended. `give(file)` is a page asking which mutant to turn on, `end(file)` the file
 * ending. Its browser may take 100 ms beyond the tests' own time.
 */
function stubbedRunner(answer, { own = [testFile()], limits } = {}) {
  const warnings = [];
  const runner = new VitestBrowserRunner({ warn: (message) => warnings.push(message) }, { grace: 100, margin: 20, cold: 0, ...limits });
  runner.byFile = new Map([["one.tsx", { own, wider: [] }]]);
  let calls = 0;
  runner.vitest = {
    config: { root: "/repo" },
    async runTestSpecifications(batch) {
      const { state = "passed", testErrors, moduleErrors = [], unhandledErrors = [] } = (await answer(++calls, batch)) ?? {};
      const testModules = batch.map((specification) => {
        const module = mutationTestModule(specification, testErrors ? "failed" : state);
        const [only] = module.children.allTests();
        if (testErrors) module.children.allTests = () => [{ ...only, result: () => ({ state: "failed", errors: testErrors }) }];
        return { ...module, errors: () => moduleErrors };
      });
      return { testModules, unhandledErrors };
    },
  };
  return {
    warnings,
    calls: () => calls,
    dryRun: () => runner.dryRun({ timeout: 10_000 }),
    end: (moduleId) => runner.reporter.onTestModuleEnd({ moduleId }),
    mutantRun: (timeout = 10_000, id = "7") => runner.mutantRun({ activeMutant: { id, fileName: "/repo/one.tsx" }, timeout }),
  };
}

const give = (moduleId = "/repo/one.test.tsx") => assert.equal(globalThis.__ouroMutant(moduleId), "7");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** What the runner says of a mutant whose one test file was given it, unless `given` is false, and ended as `outcome` says. */
const mutantOutcome = ({ given = true, ...outcome }) =>
  stubbedRunner(() => {
    if (given) give();
    return outcome;
  }).mutantRun();

test("a mutant whose browser was lost or never opened is an error that says so, never a kill", async () => {
  const unfetched = new Error("Failed to import test file /repo/one.test.tsx", { cause: new TypeError("Failed to fetch dynamically imported module: http://localhost:63315/one.test.tsx?import") });
  for (const [name, outcome, reason] of [
    ["lost", { unhandledErrors: [lost] }, /connection was closed/],
    ["lost during a file", { unhandledErrors: [wrapped(lost)] }, /Failed to run the test .+connection was closed/],
    ["never opened", { unhandledErrors: [neverOpened] }, /Failed to connect to the browser session/],
    ["never launched", { unhandledErrors: [new Error("browserType.launch: Failed to launch: Error: spawn ENOMEM")] }, /spawn ENOMEM/],
    ["no page in the browser", { unhandledErrors: [new Error("browserContext.newPage: Protocol error (Target.createTarget): Failed to open a new tab")] }, /Failed to open a new tab/],
    ["page never ready", { unhandledErrors: [wrapped(neverReady)] }, /did not become ready/],
    ["several", { unhandledErrors: [new AggregateError([wrapped(lost), neverOpened], "Errors occurred while running tests.")] }, /connection was closed.+Failed to connect/],
    ["a test cut off", { testErrors: [{ message: "locator.click: Target page, context or browser has been closed" }] }, /has been closed/],
    ["test file not fetched", { moduleErrors: [unfetched] }, /Failed to fetch dynamically imported module/],
  ]) {
    await assert.rejects(mutantOutcome(outcome), reason, name);
  }
});

test("a run that failed before any page was given the mutant is never a kill, whatever it failed on", async () => {
  for (const [name, outcome] of [
    ["the setup file did not load", { moduleErrors: [new Error("Failed to import test file /repo/scripts/mutation/setup.ts", { cause: thrownByMutant })] }],
    ["the page did not load", { unhandledErrors: [wrapped(new Error("page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:63315/"))] }],
    ["the port was in use", { unhandledErrors: [new Error("Port 63315 is already in use")] }],
    ["the test frame was removed", { unhandledErrors: [wrapped(new Error("frame was detached"))] }],
    ["a test failed with the mutant off", { state: "failed" }],
  ]) {
    await assert.rejects(mutantOutcome({ given: false, ...outcome }), /ended without a verdict/, name);
  }
});

test("only the file that was given the mutant is evidence, beside one that was not", async () => {
  const own = [testFile(), testFile("/repo/two.test.tsx")];
  const beside = (unhandledErrors) =>
    stubbedRunner(() => {
      give();
      return { unhandledErrors };
    }, { own }).mutantRun();
  const failedIn = (file, extra) => Object.assign(new Error(`Failed to run the test ${file}.`, { cause: thrownByMutant }), extra);
  assert.equal((await beside([failedIn("/repo/one.test.tsx")])).status, MutantRunStatus.Killed);
  assert.equal((await beside([Object.assign(new Error("boom"), { VITEST_TEST_PATH: "/repo/one.test.tsx" })])).status, MutantRunStatus.Killed);
  await assert.rejects(beside([failedIn("/repo/two.test.tsx")]), /without a verdict/);
  await assert.rejects(beside([new AggregateError([failedIn("/repo/two.test.tsx"), lost], "Errors occurred while running tests.")]), /without a verdict/);
  await assert.rejects(beside([new Error("an error that names no file")]), /without a verdict/);
});

test("a mutant that some test file was never given has not survived it", async () => {
  await assert.rejects(stubbedRunner(() => {}).mutantRun(), /never turned on in \/repo\/one\.test\.tsx/);
  const half = stubbedRunner(() => give(), { own: [testFile(), testFile("/repo/two.test.tsx")] });
  await assert.rejects(half.mutantRun(), /never turned on in \/repo\/two\.test\.tsx/);
});

test("a mutant's own error is still a kill, beside a lost browser too", async () => {
  const loading = new Error("Failed to import test file /repo/one.test.tsx", { cause: thrownByMutant });
  const importing = new Error("Failed to import test file /repo/one.test.tsx", { cause: new TypeError("Failed to fetch dynamically imported module: http://localhost:63315/mutated.ts") });
  const frozen = new Error('The page stopped answering during "opens (twice)" (one.test.tsx). Its 15000ms timeout runs inside the page, which did not end the test within 30000ms, so the page was closed.');
  for (const [name, outcome] of [
    ["unhandled", { unhandledErrors: [thrownByMutant] }],
    ["unhandled during a file", { unhandledErrors: [wrapped(thrownByMutant)] }],
    ["while a module loads", { moduleErrors: [loading] }],
    ["an import the mutant broke", { moduleErrors: [importing] }],
    ["failed test, then a lost browser", { testErrors: [{ message: "expected true to be false" }], unhandledErrors: [lost] }],
    ["unhandled, then a lost browser", { unhandledErrors: [lost, thrownByMutant] }],
    ["one of several", { unhandledErrors: [new AggregateError([wrapped(lost), thrownByMutant], "Errors occurred while running tests.")] }],
    ["a page the mutant froze, which the watchdog then closed", { unhandledErrors: [frozen, wrapped(lost)] }],
  ]) {
    assert.equal((await mutantOutcome(outcome)).status, MutantRunStatus.Killed, name);
  }
  const besideAnother = stubbedRunner(() => {
    give();
    return { unhandledErrors: [frozen, wrapped(lost)] };
  }, { own: [testFile(), testFile("/repo/two.test.tsx")] });
  assert.equal((await besideAnother.mutantRun()).status, MutantRunStatus.Killed, "the watchdog names its file");
  assert.equal(isConnectionFailure(undefined), false);
});

test("a mutant no page asked for in time is an error before Stryker's own limit, and one that hung after that is caught", async () => {
  // The connection error comes after the limit, as Vitest's 60 s does.
  let connect;
  const late = new Promise((resolve) => (connect = () => resolve({ unhandledErrors: [neverOpened] })));
  const unopened = stubbedRunner(() => late, { limits: { grace: 10_000, margin: 9_900 } });
  const started = performance.now();
  await assert.rejects(unopened.mutantRun(10_000), /No page asked for it before its time ran out/);
  assert.ok(performance.now() - started < 10_000, "answers before the limit Stryker also times");
  assert.match(unopened.warnings.join(), /No page asked/);
  // The unfinished run must not hold up the next mutant: a runner that throws is restarted.
  await assert.rejects(unopened.mutantRun(10_000), /has not ended/);
  assert.equal(unopened.calls(), 1);
  connect();

  const hung = stubbedRunner(() => {
    give();
    return new Promise(() => {});
  });
  const { status, reason } = await hung.mutantRun(150);
  assert.equal(status, MutantRunStatus.Timeout);
  assert.match(reason, /full time/);
});

test("only the time a page has the mutant on counts against it, across projects and files", async () => {
  const own = [testFile(), testFile("/repo/two.touch.test.tsx", "ouro-touch")];
  // 100 ms with the mutant on is a hang. Each project's page opens after 150 ms, and the second one asks last of all.
  const slow = stubbedRunner(async (call, [{ moduleId }]) => {
    await wait(150);
    give(moduleId);
    slow.end(moduleId);
    await wait(150);
  }, { own, limits: { grace: 5_000 } });
  assert.equal((await slow.mutantRun(5_100)).status, MutantRunStatus.Survived);
  // Time with it on adds up over the files that had it.
  const adds = stubbedRunner(async (call, [{ moduleId }]) => {
    give(moduleId);
    if (call === 2) return await new Promise(() => {});
    await wait(60);
    adds.end(moduleId);
  }, { own, limits: { grace: 5_000 } });
  const started = performance.now();
  assert.equal((await adds.mutantRun(5_100)).status, MutantRunStatus.Timeout);
  assert.ok(performance.now() - started < 2_000);
});

test("a page lost with the mutant on stops the clock, however long the others stay busy, and the mutant is never called hung", async () => {
  const own = [testFile(), testFile("/repo/two.test.tsx")];
  for (const event of ["crash", "close"]) {
    const page = new EventEmitter();
    // 100 ms with the mutant on is a hang. The second page is busy for longer, and Vitest waits for it.
    const beside = stubbedRunner(async () => {
      globalThis.__ouroMutant("/repo/one.test.tsx", page);
      globalThis.__ouroMutant("/repo/two.test.tsx", new EventEmitter());
      page.emit(event);
      await wait(200);
      beside.end("/repo/two.test.tsx");
      return { unhandledErrors: [wrapped(lost)] };
    }, { own, limits: { grace: 5_000 } });
    await assert.rejects(beside.mutantRun(5_100), /without a verdict.+connection was closed/, event);
    assert.equal(page.listenerCount("crash") + page.listenerCount("close"), 0, "stops listening");
  }
  // A file that starts after the loss does not start the clock again.
  const later = stubbedRunner(async () => {
    const page = new EventEmitter();
    globalThis.__ouroMutant("/repo/one.test.tsx", page);
    page.emit("close");
    later.end("/repo/one.test.tsx");
    give("/repo/two.test.tsx");
    await wait(200);
    return { unhandledErrors: [wrapped(lost)] };
  }, { own, limits: { grace: 5_000 } });
  await assert.rejects(later.mutantRun(5_100), /without a verdict/);
});

test("a page that stays open with the mutant on is still called hung, and one that closed after its file ended is not lost", async () => {
  const page = new EventEmitter();
  const own = [testFile(), testFile("/repo/two.test.tsx")];
  const runner = stubbedRunner(() => {
    globalThis.__ouroMutant("/repo/one.test.tsx", page);
    runner.end("/repo/one.test.tsx");
    page.emit("close");
    globalThis.__ouroMutant("/repo/two.test.tsx", new EventEmitter());
    return new Promise(() => {});
  }, { own, limits: { grace: 5_000 } });
  assert.equal((await runner.mutantRun(5_100)).status, MutantRunStatus.Timeout);
});

test("a new runner's first mutant has longer, since its pages wait for modules built for the first time", async () => {
  const runner = stubbedRunner(async () => {
    give();
    await wait(100);
  }, { limits: { grace: 5_000, cold: 4_000 } });
  assert.equal((await runner.mutantRun(5_020)).status, MutantRunStatus.Survived);
  assert.equal((await runner.mutantRun(5_020)).status, MutantRunStatus.Timeout);
});

test("a mutant whose page crashed runs once more, and only a second crash counts as caught", async () => {
  const outcomes = {
    crash: { unhandledErrors: [wrapped(crash)] },
    pass: {},
    fail: { state: "failed" },
    lost: { unhandledErrors: [lost] },
  };
  for (const [runs, status] of [
    [["crash", "crash"], MutantRunStatus.Killed],
    [["crash", "pass"], MutantRunStatus.Survived],
    [["crash", "fail"], MutantRunStatus.Killed],
    [["crash", "lost"], undefined],
    [["lost"], undefined],
  ]) {
    const name = runs.join(", then ");
    const runner = stubbedRunner((call) => {
      give();
      return outcomes[runs[call - 1]];
    });
    if (status) assert.equal((await runner.mutantRun()).status, status, name);
    else await assert.rejects(runner.mutantRun(), /connection was closed/, name);
    assert.equal(runner.calls(), runs.length, name);
  }
  // With the mutant off, before a page asked for it or after its file ended, it cannot be why the page crashed.
  const early = stubbedRunner(() => outcomes.crash);
  await assert.rejects(early.mutantRun(), /page crashed/);
  assert.equal(early.calls(), 1);
  const after = stubbedRunner(() => {
    give();
    after.end("/repo/one.test.tsx");
    return outcomes.crash;
  });
  await assert.rejects(after.mutantRun(), /page crashed/);
  assert.equal(after.calls(), 1);
});

test("the run after a crash opens one page at a time, so the page that crashes then is the one with the mutant", async () => {
  const opened = [];
  const file = { project: { name: "ouro-chromium", config: { maxWorkers: 4 } }, moduleId: "/repo/one.test.tsx" };
  const runner = stubbedRunner((call, [{ project }]) => {
    opened.push(project.config.maxWorkers);
    give();
    return { unhandledErrors: [wrapped(crash)] };
  }, { own: [file] });
  assert.equal((await runner.mutantRun()).status, MutantRunStatus.Killed);
  assert.deepEqual(opened, [4, 1]);
});

test("a second run cut short after a crash is no hang: it had less than its full time", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const runner = stubbedRunner(async (call) => {
    give();
    if (call === 2) return await new Promise(() => {});
    await wait(300);
    return { unhandledErrors: [crash] };
  });
  // 400 ms with the mutant on is a hang, and the second run starts with 180 ms left.
  const cut = assert.rejects(runner.mutantRun(500), /ran out before its pages had their full time/);
  await settle();
  t.mock.timers.tick(300);
  await settle();
  assert.equal(runner.calls(), 2);
  t.mock.timers.tick(180);
  await cut;
});

/** Runs `body` with a notes file of its own, as each Stryker run has. */
async function withAttempts(body) {
  const before = process.env["OURO_MUTATION_ATTEMPTS"];
  process.env["OURO_MUTATION_ATTEMPTS"] = join(scratchDir("attempts-"), "notes/attempts.txt");
  try {
    await body();
  } finally {
    if (before === undefined) delete process.env["OURO_MUTATION_ATTEMPTS"];
    else process.env["OURO_MUTATION_ATTEMPTS"] = before;
  }
}
const hangs = () => {
  give();
  return new Promise(() => {});
};

test("a hung mutant pays for its own restart: the new runner answers for it, and the next mutant keeps both its attempts", async () => {
  await withAttempts(async () => {
    await assert.rejects(stubbedRunner(hangs).mutantRun(150), /hung its page/);
    const restarted = stubbedRunner(() => void globalThis.__ouroMutant("/repo/one.test.tsx"));
    const answer = await restarted.mutantRun();
    assert.equal(answer.status, MutantRunStatus.Timeout);
    assert.match(answer.reason, /full time/);
    assert.equal(restarted.calls(), 0);
    assert.equal((await restarted.mutantRun(10_000, "17")).status, MutantRunStatus.Survived);
    assert.equal(restarted.calls(), 1);
  });
});

test("a mutant that lost its browser and then hung is caught, with no attempt left to spend on a restart", async () => {
  await withAttempts(async () => {
    await assert.rejects(stubbedRunner(() => ({ unhandledErrors: [lost] })).mutantRun(), /without a verdict|never turned on/);
    const answer = await stubbedRunner(hangs).mutantRun(150);
    assert.equal(answer.status, MutantRunStatus.Timeout);
    assert.match(answer.reason, /full time/);
  });
});

test("an unmutated run whose browser never opened is asked for again, and a failing test is not", async () => {
  await assert.rejects(stubbedRunner(() => ({ unhandledErrors: [neverOpened] })).dryRun(), /The unmutated tests ended without a verdict.+Failed to connect/);
  const failed = await stubbedRunner(() => ({ state: "failed", unhandledErrors: [lost] })).dryRun();
  assert.equal(failed.status, DryRunStatus.Error);
});

test("the command fails on a mutant with no verdict or a survivor, keeps the results either way, and judges only its own", async (t) => {
  t.mock.method(console, "log", () => {});
  const said = t.mock.method(console, "error", () => {});
  const at = { fileName: "a.ts", mutatorName: "BooleanLiteral", replacement: "false", location: { start: { line: 1, column: 0 } } };
  let kept = 0;
  const exit = (statuses, extra) => conclude({ run: async () => statuses.map((status) => ({ ...at, status })), keep: () => (kept += 1), mine: () => true, ...extra });
  assert.equal(await exit(["Killed"], { run: async () => [{ ...at, status: "Killed" }, { ...at, status: "Timeout", statusReason: "hung" }] }), 0);
  assert.equal(await exit(["Killed", "Timeout"]), 1);
  assert.equal(await exit(["Killed", "RuntimeError"]), 1);
  assert.match(said.mock.calls.at(-1).arguments[0], /were not judged.+Run the job again/);
  assert.equal(await exit(["Killed", "Survived"]), 1);
  assert.equal(await exit(["Killed", "RuntimeError"], { mine: ({ status }) => status === "Killed" }), 0);
  assert.equal(await exit(["Killed"], { proven: () => false }), 1);
  assert.equal(kept, 6);
  await assert.rejects(exit([], { run: async () => { throw new Error("the unmutated tests failed"); } }), /unmutated/);
  assert.equal(kept, 7);
});

test("the mutation command exits with what its mutants' verdicts say", () => {
  // A small repository with one changed line, whose Stryker only says how the line's mutant ended.
  const repo = scratchDir("mutation-command-");
  const here = dirname(fileURLToPath(import.meta.url));
  mkdirSync(join(repo, "scripts"));
  for (const file of readdirSync(here)) if (/\.(mjs|json)$/.test(file) && !file.includes(".test.")) copyFileSync(join(here, file), join(repo, "scripts", file));
  copyTree(join(here, "mutation"), join(repo, "scripts/mutation"));
  for (const file of ["package.json", ".gitignore"]) copyFileSync(join(here, "..", file), join(repo, file));
  mkdirSync(join(repo, ".github"));
  writeFileSync(join(repo, ".github/quarantine.json"), "[]");
  symlinkSync(join(here, "../node_modules"), join(repo, "node_modules"));
  const lib = join(repo, "registry/ouro/lib/ouro");
  mkdirSync(lib, { recursive: true });
  for (const dir of ["components/ouro", "theme"]) mkdirSync(join(repo, "registry/ouro", dir), { recursive: true });
  writeFileSync(join(lib, "one.ts"), "export const one = () => false;\n");
  writeFileSync(join(lib, "one.test.ts"), 'import { one } from "@/registry/ouro/lib/ouro/one";\none();\n');
  const git = (...args) => assert.equal(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: repo }).status, 0);
  git("init", "-q");
  git("add", "registry");
  git("commit", "-q", "-m", "base");
  writeFileSync(join(lib, "one.ts"), "export const one = () => true;\n");
  const stryker = `export class Stryker {
    async runMutationTest() {
      return [{ fileName: "registry/ouro/lib/ouro/one.ts", mutatorName: "BooleanLiteral", replacement: "false", location: { start: { line: 1, column: 25 }, end: { line: 1, column: 29 } }, ...JSON.parse(process.env.ENDED) }];
    }
  }`;
  const hook = `import { registerHooks } from "node:module";
  registerHooks({ resolve: (name, context, next) => (name === "@stryker-mutator/core" ? { url: ${JSON.stringify(`data:text/javascript,${encodeURIComponent(stryker)}`)}, shortCircuit: true } : next(name, context)) });`;
  const exit = (ended) => spawnSync(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(hook)}`, "scripts/mutation.mjs", "HEAD"], { cwd: repo, encoding: "utf8", env: { ...process.env, ENDED: JSON.stringify(ended) } });
  for (const [ended, status, says] of [
    [{ status: "Killed" }, 0, /Every one of 1 mutants/],
    [{ status: "RuntimeError", statusReason: "the browser was lost" }, 1, /were not judged[^]+the browser was lost/],
    [{ status: "Timeout" }, 1, /were not judged/],
    [{ status: "Survived" }, 1, /failed no test/],
  ]) {
    const run = exit(ended);
    assert.match(run.stdout + run.stderr, says);
    assert.equal(run.status, status, ended.status);
  }
});

test("a mutant with no verdict fails the run with its reason, and is neither a survivor nor counted as caught", () => {
  const at = { fileName: "a.ts", mutatorName: "BooleanLiteral", replacement: "false", location: { start: { line: 1, column: 0 } } };
  const killed = { ...at, status: "Killed" };
  const unjudged = { ...at, status: "RuntimeError", statusReason: lost.message };
  const survived = { ...at, status: "Survived", location: { start: { line: 3, column: 4 } } };
  assert.deepEqual(verdict([killed, { ...at, status: "Timeout", statusReason: "hung" }, { ...at, status: "Ignored" }]), { passed: true, message: "Every one of 2 mutants in the changed lines failed a test." });
  // Stryker's own limit gives no reason, and passes whether or not a page had the mutant.
  const expired = verdict([killed, { ...at, status: "Timeout" }]);
  assert.equal(expired.passed, false);
  assert.match(expired.message, /^1 mutant\(s\) .+ were not judged[^]+Timeout: no reason given/);
  const alone = verdict([killed, unjudged]);
  assert.equal(alone.passed, false);
  assert.match(alone.message, /^1 mutant\(s\) .+ were not judged/);
  assert.match(alone.message, /a\.ts:1:1 BooleanLiteral: false\n {2}RuntimeError: \[vitest\] Browser connection was closed/);
  assert.doesNotMatch(alone.message, /failed no test|Every one of/);
  const both = verdict([unjudged, survived]);
  assert.equal(both.passed, false);
  assert.match(both.message, /1 mutant\(s\) .+ were not judged[^]+1 mutant\(s\) in the changed lines failed no test[^]+a\.ts:3:5/);
});

test("dropUnjudged leaves a mutant with no verdict out of the kept results, so the next run tests it", () => {
  const mutants = ["Killed", "Timeout", "Survived", "NoCoverage", "Ignored", "RuntimeError", "Pending"].map((status) => ({ id: status, status, ...(status === "Timeout" ? { statusReason: "hung" } : {}) }));
  mutants.push({ id: "expired", status: "Timeout" });
  const report = { schemaVersion: "1", files: { "a.ts": { source: "a", mutants }, "b.ts": { source: "b", mutants: [{ id: "1", status: "RuntimeError" }] } } };
  assert.deepEqual(dropUnjudged(report), { schemaVersion: "1", files: { "a.ts": { source: "a", mutants: mutants.slice(0, 5) } } });
});

test("a run keeps only its judged mutants, with what says when they still hold", () => {
  const location = { start: { line: 1, column: 1 }, end: { line: 1, column: 5 } };
  const file = "registry/ouro/lib/ouro/a.ts";
  const mutants = ["Killed", "Timeout", "RuntimeError"].map((status) => ({ id: status, status, mutatorName: "BooleanLiteral", location }));
  const report = { schemaVersion: "1", files: { [file]: { language: "typescript", source: "true;", mutants } } };
  const kept = keptReport(report, { changes: { [file]: [[1, 1]] }, excluded: {}, excludedNodes: {}, owned: undefined, changedFiles: [], mutatedFiles: [] });
  assert.deepEqual(kept.files[file].mutants.map(({ id }) => id), ["Killed"]);
});

test("Stryker's limit for a mutant leaves the runner its whole grace, so the runner answers first", () => {
  const options = strykerOptions({ mutate: ["a.ts:1-2"], sources: ["a.ts"], dryRunTimeoutMinutes: 7 });
  assert.ok(options.timeoutMS > GRACE_MS, "the time a page may have the mutant on comes on top of the grace");
  assert.deepEqual(options.ignorePatterns, ["**", "!a.ts"]);
  assert.equal(options.dryRunTimeoutMinutes, 7);
});

test("runners that start together each claim a Vite cache of their own", async () => {
  const parent = join(scratchDir("vite-cache-"), "mutation");
  mkdirSync(parent);
  // Every folder starts with an owner that is gone, so the runners race to take them over too.
  const gone = spawnSync(process.execPath, ["-e", ""]).pid;
  for (const slot of [1, 2, 3]) writeFileSync(join(parent, `${slot}.pid`), String(gone));
  const module = JSON.stringify(import.meta.resolve("./mutation/vite-cache.mjs"));
  const script = `const { claimViteCache } = await import(${module}); process.stdout.write(claimViteCache(process.argv[1]) + "\\n"); process.stdin.resume();`;
  const runners = Array.from({ length: 6 }, () => spawn(process.execPath, ["--input-type=module", "-e", script, parent], { stdio: ["pipe", "pipe", "inherit"] }));
  try {
    const folders = await Promise.all(runners.map((runner) => new Promise((resolve, reject) => {
      runner.stdout.once("data", (text) => resolve(String(text).trim()));
      runner.once("exit", (code) => reject(new Error(`the runner exited with ${code}`)));
    })));
    assert.equal(new Set(folders).size, runners.length, folders.join("\n"));
  } finally {
    for (const runner of runners) runner.kill();
  }
});

test("a restarted runner takes over the cache its stopped predecessor built, and no running one's", () => {
  const parent = join(scratchDir("vite-cache-"), "mutation");
  const alive = new Set([1, 2]);
  const claim = (pid) => claimViteCache(parent, pid, (other) => alive.has(other));
  assert.equal(claim(1), join(parent, "1"));
  assert.equal(claim(2), join(parent, "2"));
  assert.equal(claim(1), join(parent, "1"));
  alive.delete(1);
  alive.add(3);
  assert.equal(claim(3), join(parent, "1"));
  alive.add(4);
  assert.equal(claim(4), join(parent, "3"));
  // An owner still being written is an owner.
  writeFileSync(join(parent, "4.pid"), "");
  alive.add(5);
  assert.equal(claim(5), join(parent, "5"));
  assert.deepEqual(readdirSync(parent).sort(), ["1.pid", "2.pid", "3.pid", "4.pid", "5.pid"]);
});

test("a runner gives Vitest the cache it claimed", async (t) => {
  const names = ["OURO_MUTATION", "OURO_MUTATION_VITE_CACHE", "OURO_MUTATION_TESTS"];
  const before = names.map((name) => process.env[name]);
  t.after(() => names.forEach((name, index) => (before[index] === undefined ? delete process.env[name] : (process.env[name] = before[index]))));
  process.env.OURO_MUTATION_TESTS = JSON.stringify({ "one.tsx": { own: ["one.test.tsx"], wider: [] } });
  let cacheDir;
  await new VitestBrowserRunner({}).init(async () => {
    const { loadConfigFromFile } = await import("vite");
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    ({ config: { cacheDir } } = await loadConfigFromFile({ command: "serve", mode: "test" }, join(root, "vitest.config.ts"), root));
    return { globTestSpecifications: async () => [{ moduleId: "one.test.tsx" }] };
  });
  assert.equal(cacheDir, claimViteCache());
});

test("VitestBrowserRunner narrows a run to the width it is given and restores the project's own", async () => {
  const config = { maxWorkers: 2 };
  const specification = { project: { name: "ouro-chromium", config }, moduleId: "one.test.tsx" };
  const widths = [];
  const runner = new VitestBrowserRunner({});
  runner.vitest = {
    async runTestSpecifications(batch) {
      widths.push(config.maxWorkers);
      return { testModules: batch.map((spec) => mutationTestModule(spec)), unhandledErrors: [] };
    },
  };
  await runner.run(10_000, [specification], { workers: 1 });
  await runner.run(10_000, [specification]);
  assert.deepEqual(widths, [1, 2]);
  assert.equal(config.maxWorkers, 2);
});

test("VitestBrowserRunner stops after a failing project or its shared deadline", async () => {
  const specifications = [
    { project: { name: "ouro-chromium" }, moduleId: "one.test.tsx" },
    { project: { name: "ouro-touch" }, moduleId: "two.touch.test.tsx" },
  ];
  for (const kind of ["test", "unhandled", "timeout"]) {
    const calls = [];
    const runner = new VitestBrowserRunner({});
    runner.vitest = {
      runTestSpecifications(batch) {
        calls.push(batch);
        if (kind === "timeout") return new Promise(() => {});
        return Promise.resolve({
          testModules: batch.map((spec) => mutationTestModule(spec, kind === "test" ? "failed" : "passed")),
          unhandledErrors: kind === "unhandled" ? [new Error("unhandled")] : [],
        });
      },
    };
    const result = await runner.run(kind === "timeout" ? 0 : 10_000, specifications);
    assert.deepEqual(calls, [[specifications[0]]], kind);
    if (kind === "timeout") assert.deepEqual(result, { timeout: true });
    else if (kind === "test") assert.equal(result.tests[0].status, TestStatus.Failed);
    else assert.match(String(result.errors[0]), /unhandled/);
  }
});

/** Each string in `source` (TSX) with whether the ouro-classes ignorer leaves it out. */
function strings(source) {
  const found = [];
  const ast = parse(source, { sourceType: "module", plugins: ["typescript", "jsx"] });
  (traverse.default ?? traverse)(ast, {
    "StringLiteral|TemplateLiteral"(path) {
      const text = path.isStringLiteral() ? path.node.value : path.node.quasis.map((quasi) => quasi.value.cooked).join("${}");
      found.push([text, ignoreReason(path) !== undefined]);
    },
  });
  return Object.fromEntries(found);
}

test("the ouro-classes ignorer leaves out only strings in class positions: className, cn() and cva() arguments, and *Class constants", () => {
  const found = strings(`
    const rootClass = "m-0 flex gap-2 " + "rounded-md";
    const sizes = { sm: "h-9 px-3" };
    const variants = cva("inline-flex items-center", { variants: { size: { sm: "h-8 px-2" } } });
    function Part({ open }) {
      const input = document.querySelector("a[href]");
      input.setAttribute("aria-invalid", "true");
      input.removeAttribute("aria-busy");
      input.closest("[inert]");
      return (
        <div className={cn("grid gap-1", open && "data-open:block")} data-ouro-part="thumb-label" iconClassName="size-4 shrink-0" aria-describedby="field-description">
          <span className={\`flex \${open ? "ring-2" : ""}\`} />
        </div>
      );
    }
  `);
  for (const text of ["m-0 flex gap-2 ", "rounded-md", "inline-flex items-center", "grid gap-1", "data-open:block", "size-4 shrink-0", "ring-2", "h-8 px-2"]) assert.equal(found[text], true, text);
  for (const text of ["a[href]", "aria-invalid", "aria-busy", "[inert]", "thumb-label", "field-description", "h-9 px-3"]) assert.equal(found[text], false, text);
});

test("disableProblems fails every Stryker comment a change adds to runtime source that is not next-line <Mutator>: <reason>", () => {
  const diff = [
    "+++ b/registry/ouro/components/ouro/button/button.tsx",
    "@@ -10,0 +11,6 @@",
    "+// Stryker disable all",
    "+// Stryker disable next-line ConditionalExpression: the server snapshot never changes",
    "+// Stryker disable next-line StringLiteral,ConditionalExpression: the label is decorative",
    "+// Stryker disable next-line ConditionalExpression",
    "+  // Stryker restore all",
    "+const plain = 1;",
    "+++ b/registry/ouro/components/ouro/button/button.test.tsx",
    "@@ -1,0 +1,1 @@",
    "+// Stryker disable all",
  ].join("\n");
  assert.deepEqual(disableProblems(diff), [
    "registry/ouro/components/ouro/button/button.tsx:11: // Stryker disable all",
    "registry/ouro/components/ouro/button/button.tsx:14: // Stryker disable next-line ConditionalExpression",
    "registry/ouro/components/ouro/button/button.tsx:15: // Stryker restore all",
  ]);
  assert.equal(countDisables("a // Stryker disable next-line X: y\nb /* Stryker disable all */\n"), 2);
});

test("estimateMutants counts what Stryker can change on the changed lines, leaving class strings out", () => {
  const text = [
    "export function f(a, b) {",
    '  const rootClass = "m-0 flex gap-2";',
    '  if (a > 1 && b) return "on";',
    "  return a ? b : !b;",
    "}",
  ].join("\n");
  assert.equal(estimateMutants(text, "f.tsx", [[2, 2]]), 0);
  assert.ok(estimateMutants(text, "f.tsx", [[3, 3]]) >= 4);
  assert.ok(estimateMutants(text, "f.tsx", [[1, 5]]) > estimateMutants(text, "f.tsx", [[3, 4]]));
});

test("parseShard reads --shard as a 1-based index and a count", () => {
  assert.deepEqual(parseShard("2/3"), { index: 2, count: 3 });
  assert.deepEqual(parseShard("5/5"), { index: 5, count: 5 });
  assert.equal(parseShard(undefined), null);
  assert.throws(() => parseShard("4/3"), /--shard/);
});

test("parseTestSeconds reads a touch test file's time from its ouro-touch line, which the mutation runner runs", () => {
  const log = [
    "2026-11-21T08:18:26.8450286Z  ✓  ouro-touch (chromium)  registry/ouro/components/ouro/item/item.touch.test.tsx (9 tests) 4210ms",
    "2026-11-21T08:18:27.0000000Z  ✓  ouro-touch (chromium)  registry/ouro/components/ouro/item/item.test.tsx (3 tests) 900ms",
  ].join("\n");
  assert.deepEqual(parseTestSeconds(log), { "registry/ouro/components/ouro/item/item.touch.test.tsx": 4.21 });
});

test("parseTestSeconds reads each ouro-chromium test file's time from a CI log, colour codes and timestamps dropped", () => {
  const log = [
    "2026-10-21T08:18:26.8450286Z  \x1b[32m✓\x1b[39m \x1b[30m\x1b[45m ouro-chromium (chromium) \x1b[49m\x1b[39m registry/ouro/components/ouro/select/select.test.tsx \x1b[2m(\x1b[22m\x1b[2m32 tests\x1b[22m\x1b[2m)\x1b[22m\x1b[33m 6886\x1b[2mms\x1b[22m\x1b[39m",
    "2026-10-21T08:18:35.0441612Z  ✓  ouro-webkit (webkit)  registry/ouro/components/ouro/select/select.test.tsx (32 tests) 8642ms",
    "2026-10-21T08:19:49.3768162Z  ✓  ouro-chromium (chromium)  registry/ouro/lib/ouro/focus-handoff.test.tsx (12 tests | 1 skipped) 30ms",
  ].join("\n");
  assert.deepEqual(parseTestSeconds(log), { "registry/ouro/components/ouro/select/select.test.tsx": 6.886, "registry/ouro/lib/ouro/focus-handoff.test.tsx": 0.03 });
});

test("planShards weighs each mutant by its own tests' measured time and each shard by its first run over every test file it needs", () => {
  const seconds = { "slow.test.tsx": 60, "fast.test.tsx": 1, "importer.test.tsx": 30 };
  const files = {
    "dialog.tsx": { mutants: 16, own: ["slow.test.tsx"], wider: [] },
    "sheet.tsx": { mutants: 16, own: ["slow.test.tsx"], wider: [] },
    "styles.ts": { mutants: 6, own: ["fast.test.tsx"], wider: [] },
    "handoff.ts": { mutants: 55, own: ["fast.test.tsx"], wider: ["importer.test.tsx"] },
  };
  // Each mutant may hang until Stryker's timeout, reckoned from every test file the shard needs.
  const hang = (mutants, testSeconds) => mutants * timeoutRate * strykerTimeout(testSeconds);
  // 16 mutants x (8 + 0.12 x 60) + 0.5 x 60: a mutant's share of the tests is the fitted one, the first run's the larger.
  assert.equal(shardCost(["dialog.tsx"], files, seconds), 16 * (8 + 0.12 * 60) + 30 + hang(16, 60));
  // A mutant its own tests miss runs the importers' tests too, so each mutant's share counts them.
  assert.equal(shardCost(["handoff.ts"], files, seconds), 55 * (8 + 0.12 * 31) + 0.5 + 15 + hang(55, 31));
  assert.deepEqual(planShards(files, 3, seconds), [["handoff.ts"], ["dialog.tsx", "styles.ts"], ["sheet.tsx"]]);
  // A file whose tests were never timed counts as a few seconds of tests, not none.
  const list = "registry/ouro/components/ouro/message/message-list.tsx";
  assert.equal(shardCost([list], { [list]: { mutants: 10, own: ["a.test.tsx"], wider: [] } }, { "a.test.tsx": 60 }), 10 * (8 + 0.12 * 60) + 30 + 10 * hangRates[list] * strykerTimeout(60));
  // A unit of a changed range is keyed by its range, and its hang rate is its file's.
  assert.equal(shardCost([`${list}:10-90`], { [`${list}:10-90`]: { path: list, mutants: 10, own: ["a.test.tsx"], wider: [] } }, { "a.test.tsx": 60 }), 10 * (8 + 0.12 * 60) + 30 + 10 * hangRates[list] * strykerTimeout(60));
  assert.equal(shardCost(["new.tsx"], { "new.tsx": { mutants: 2, own: ["new.test.tsx"], wider: [] } }, {}), 2 * (8 + 0.12 * unmeasuredSeconds) + 0.5 * unmeasuredSeconds + hang(2, unmeasuredSeconds));
});

test("shardCount takes the fewest shards from the minimum that plan each at the target or under, at most the maximum", () => {
  const seconds = { "a.test.tsx": 10, "b.test.tsx": 10, "c.test.tsx": 10, "d.test.tsx": 10 };
  const files = Object.fromEntries(["a", "b", "c", "d"].map((name) => [`${name}.tsx`, { mutants: 50, own: [`${name}.test.tsx`], wider: [] }]));
  const one = shardCost(["a.tsx"], files, seconds);
  // Each file alone is one shard's worth: four shards at that target, two at what two files cost together, and the minimum when that is more.
  assert.equal(shardCount(files, seconds, { min: 1, max: 16, target: one }), 4);
  assert.equal(shardCount(files, seconds, { min: 1, max: 16, target: shardCost(["a.tsx", "b.tsx"], files, seconds) }), 2);
  assert.equal(shardCount(files, seconds, { min: 6, max: 16, target: one }), 4);
  assert.equal(shardCount(files, seconds, { min: 1, max: 16, target: 0 }), 4);
  // A target no plan reaches stops at the maximum; a change with nothing to mutate takes the minimum.
  assert.equal(shardCount(files, seconds, { min: 1, max: 3, target: one }), 3);
  assert.equal(shardCount({}, seconds, { min: 3, max: 16, target: one }), 3);
  // No shard starts for a unit that is not there: every one of the four units is in a shard of its own, none empty.
  assert.ok(planShards(files, shardCount(files, seconds, { min: 6, max: 16, target: 0 }), seconds).every((shard) => shard.length > 0));
});

test("the shard target is 400 s, so a shard planned at it runs inside the 10-minute critical path even at the fitted model's 1.6 times", () => {
  assert.equal(SHARD_TARGET_SECONDS, 400);
  assert.ok(SHARD_TARGET_SECONDS * 1.6 <= 11 * 60);
  assert.match(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../.github/workflows/ci.yml"), "utf8"), /node scripts\/mutation\.mjs HEAD\^1 --count "\$min\/24"/);
});

test("the committed test times cover the mutation runner's test files", () => {
  const seconds = testSeconds();
  assert.ok(Object.keys(seconds).length > 100);
  assert.ok(seconds["registry/ouro/components/ouro/dialog/dialog.test.tsx"] > seconds["registry/ouro/lib/ouro/focus-handoff.test.tsx"]);
});

test("dependencyFiles takes every lib file and what the changed files import, through each other; dependencyHash changes with any of them", () => {
  const sources = {
    "registry/ouro/components/ouro/a/a.tsx": 'import { b } from "./b-styles";\nimport { cn } from "@/registry/ouro/lib/ouro/cn";\nimport { C } from "@/registry/ouro/components/ouro/c/c";',
    "registry/ouro/components/ouro/a/b-styles.ts": 'import { d } from "../d/d";',
    "registry/ouro/components/ouro/c/c.tsx": "export const C = 1;",
    "registry/ouro/components/ouro/d/d.ts": "export const d = 1;",
    "registry/ouro/components/ouro/e/e.tsx": "export const e = 1;",
    "registry/ouro/lib/ouro/cn.ts": "export const cn = 1;",
    "registry/ouro/lib/ouro/spring.ts": "export const spring = 1;",
  };
  const options = { read: (path) => sources[path], exists: (path) => path in sources, list: () => ["registry/ouro/lib/ouro/cn.ts", "registry/ouro/lib/ouro/spring.ts"] };
  const files = dependencyFiles(["registry/ouro/components/ouro/a/a.tsx"], options);
  assert.deepEqual(files, [
    "registry/ouro/components/ouro/a/b-styles.ts",
    "registry/ouro/components/ouro/c/c.tsx",
    "registry/ouro/components/ouro/d/d.ts",
    "registry/ouro/lib/ouro/cn.ts",
    "registry/ouro/lib/ouro/spring.ts",
  ]);
  const hash = (changes) => dependencyHash(files, (path) => changes[path] ?? sources[path]);
  assert.equal(hash({}), hash({}));
  assert.notEqual(hash({ "registry/ouro/components/ouro/d/d.ts": "export const d = 2;" }), hash({}));
  assert.notEqual(hash({ "registry/ouro/lib/ouro/spring.ts": "export const spring = 2;" }), hash({}));
  // Not a dependency: the hash is the same.
  assert.equal(dependencyHash(files, (path) => ({ ...sources, "registry/ouro/components/ouro/e/e.tsx": "changed" })[path]), hash({}));
});

test("dependencyFiles also takes what decides an outcome beyond the source: the lockfile, the theme and app.css, the Vitest config and setup and what they import, the tests and what they import, but not the changed files themselves", () => {
  const sources = {
    "registry/ouro/components/ouro/a/a.tsx": "export const a = 1;",
    "registry/ouro/components/ouro/a/a.test.tsx": 'import { a } from "./a";\nimport { render } from "@/test/render";',
    "test/render.tsx": 'import { x } from "./x.mts";',
    "test/x.mts": "export const x = 1;",
    "vitest.config.ts": 'import { commands } from "./test/commands.ts";',
    "test/commands.ts": "export const commands = {};",
    "app.css": '@import "tailwindcss";\n@import "./registry/ouro/theme/ouro.css";',
    "registry/ouro/theme/ouro.css": ":root {}",
    "pnpm-lock.yaml": "lockfileVersion: 9",
  };
  const options = { read: (path) => sources[path], exists: (path) => path in sources, list: () => ["registry/ouro/theme/ouro.css"], harness: ["pnpm-lock.yaml", "app.css", "vitest.config.ts"], tests: ["registry/ouro/components/ouro/a/a.test.tsx"] };
  const files = dependencyFiles(["registry/ouro/components/ouro/a/a.tsx"], options);
  assert.deepEqual(files, ["app.css", "pnpm-lock.yaml", "registry/ouro/components/ouro/a/a.test.tsx", "registry/ouro/theme/ouro.css", "test/commands.ts", "test/render.tsx", "test/x.mts", "vitest.config.ts"]);
  for (const path of ["pnpm-lock.yaml", "app.css", "vitest.config.ts", "scripts/mutation/setup.ts", "scripts/mutation/plugins.mjs"]) assert.ok(harnessFiles.includes(path), path);
});

test("dependencyFiles and dryRunKey include Vite raw imports and JSON fixtures", () => {
  const mutated = ["registry/ouro/lib/ouro/model.ts"];
  const tests = ["registry/ouro/lib/ouro/model.test.ts"];
  const sources = {
    [mutated[0]]: "export const model = {};",
    [tests[0]]: [
      'import cases from "@/test/fixtures/model.cases.json?raw";',
      'import fixture from "@/test/fixtures/model.mts?raw";',
      'import model from "@/test/fixtures/model.json";',
    ].join("\n"),
    "test/fixtures/model.cases.json": '{"cases":[]}',
    "test/fixtures/model.mts": "export const fixture = {};",
    "test/fixtures/model.json": '{"model":true}',
  };
  const options = {
    read: (path) => sources[path],
    exists: (path) => path in sources,
    list: () => [],
    harness: [],
  };
  const dependencies = dependencyFiles(mutated, { ...options, tests });
  for (const fixture of ["test/fixtures/model.cases.json", "test/fixtures/model.mts", "test/fixtures/model.json"]) {
    assert.ok(dependencies.includes(fixture), fixture);
  }
  const key = (changes = {}) => dryRunKey(mutated, tests, ["model.ts:1-1"], "settings", {
    ...options,
    read: (path) => changes[path] ?? sources[path],
  });
  const base = key();
  for (const fixture of ["test/fixtures/model.cases.json", "test/fixtures/model.mts", "test/fixtures/model.json"]) {
    assert.notEqual(key({ [fixture]: `${sources[fixture]} changed` }), base, `${fixture} changes the key`);
  }
});

test("mergeReports makes one incremental report of the shards', renaming each test by its file and name so killedBy still names it", () => {
  const shard = (path, tests, killedBy) => ({
    schemaVersion: "2",
    files: { [path]: { language: "typescript", source: "", mutants: [{ id: "0", status: "Killed", killedBy, coveredBy: killedBy }] } },
    testFiles: { "dialog.test.tsx": { tests: tests.map((name, id) => ({ id: String(id), name })) } },
  });
  const merged = mergeReports([shard("dialog.tsx", ["opens", "closes"], ["1"]), shard("dialog-parts.tsx", ["closes", "traps focus"], ["1"])]);
  assert.deepEqual(Object.keys(merged.files), ["dialog.tsx", "dialog-parts.tsx"]);
  const names = Object.fromEntries(merged.testFiles["dialog.test.tsx"].tests.map(({ id, name }) => [id, name]));
  assert.deepEqual(Object.values(names), ["opens", "closes", "traps focus"]);
  assert.equal(names[merged.files["dialog.tsx"].mutants[0].killedBy[0]], "closes");
  assert.equal(names[merged.files["dialog-parts.tsx"].mutants[0].killedBy[0]], "traps focus");
  assert.equal(names[merged.files["dialog-parts.tsx"].mutants[0].coveredBy[0]], "traps focus");
});

test("mergeReports keeps every shard's mutants of a file whose changed ranges were split across shards", () => {
  const at = (line) => ({ start: { line, column: 1 }, end: { line, column: 9 } });
  const shard = (line, killedBy) => ({
    schemaVersion: "2",
    files: { "sheet-parts.tsx": { language: "typescript", source: "same", mutants: [{ id: "0", mutatorName: "StringLiteral", replacement: '""', location: at(line), status: "Killed", killedBy, coveredBy: killedBy }] } },
    testFiles: { "sheet.test.tsx": { tests: [{ id: "0", name: `line ${line}` }] } },
  });
  const merged = mergeReports([shard(216, ["0"]), shard(438, ["0"])]);
  const mutants = merged.files["sheet-parts.tsx"].mutants;
  assert.deepEqual(mutants.map((mutant) => mutant.location.start.line), [216, 438]);
  assert.equal(new Set(mutants.map((mutant) => mutant.id)).size, 2, "each mutant keeps an id of its own");
  const names = Object.fromEntries(merged.testFiles["sheet.test.tsx"].tests.map(({ id, name }) => [id, name]));
  assert.deepEqual(mutants.map((mutant) => names[mutant.killedBy[0]]), ["line 216", "line 438"]);
});

test("a shard's fresh Survived outlives another shard's carried-over Killed: each report is cut to its own ranges, and a merge keeps the undetected status", () => {
  const at = (line) => ({ start: { line, column: 4 }, end: { line, column: 30 } });
  const mutant = (line, status) => ({ id: "0", mutatorName: "StringLiteral", replacement: '""', location: at(line), status, killedBy: status === "Killed" ? ["0"] : [], coveredBy: ["0"] });
  const report = (mutants) => ({ schemaVersion: "2", files: { "pagination.tsx": { language: "typescript", source: "same", mutants } }, testFiles: { "pagination.test.tsx": { tests: [{ id: "0", name: "keeps each page's edge" }] } } });
  // Shard 1 owns line 135 and finds M survives; shard 2 owns line 290 and carries M as it was last time.
  const one = report([mutant(135, "Survived")]);
  const two = report([mutant(135, "Killed"), mutant(290, "Killed")]);
  const status = (merged) => merged.files["pagination.tsx"].mutants.find((m) => m.location.start.line === 135).status;
  assert.equal(status(mergeReports([one, two])), "Survived", "unscoped, the undetected status still wins");
  assert.equal(status(mergeReports([two, one])), "Survived");
  const scoped = scopeReport(two, { "pagination.tsx": [[290, 290]] });
  assert.deepEqual(scoped.files["pagination.tsx"].mutants.map((m) => m.location.start.line), [290]);
  assert.equal(status(mergeReports([scopeReport(one, { "pagination.tsx": [[135, 135]] }), scoped])), "Survived");
  // A mutant must lie wholly inside a range, as Stryker's own \`path:start-end\` reads it; a file outside the shard is dropped.
  assert.deepEqual(scopeReport(report([{ ...mutant(135, "Killed"), location: { start: { line: 134, column: 1 }, end: { line: 136, column: 2 } } }]), { "pagination.tsx": [[135, 136]] }).files, {});
  assert.deepEqual(scopeReport(two, { "other.tsx": [[1, 400]] }).files, {});
});

test("inScope keeps Stryker's results inside the run's own ranges, by a relative or an absolute file name", () => {
  const path = "registry/ouro/components/ouro/pagination/pagination.tsx";
  const at = (line) => ({ start: { line, column: 4 }, end: { line, column: 30 } });
  const changes = { [path]: [[135, 135]] };
  assert.ok(inScope({ fileName: path, location: at(135) }, changes));
  assert.ok(inScope({ fileName: join(dirname(fileURLToPath(import.meta.url)), "..", path), location: at(135) }, changes));
  assert.ok(!inScope({ fileName: path, location: at(290) }, changes));
});

test("pruneChangedFiles drops the kept mutants of a file whose source changed, since Stryker would reuse a Killed on a line the change left alone", () => {
  const report = { files: { "a.tsx": { source: "old", mutants: [{ id: "0" }] }, "b.tsx": { source: "same", mutants: [{ id: "1" }] }, "gone.tsx": { source: "x", mutants: [] } } };
  const sources = { "a.tsx": "new", "b.tsx": "same" };
  const pruned = pruneChangedFiles(report, {
    read: (path) => {
      if (!(path in sources)) throw new Error("ENOENT");
      return sources[path];
    },
    exists: (path) => path in sources,
  });
  assert.deepEqual(Object.keys(pruned.files), ["b.tsx"]);
});

test("pruneChangedFiles also drops a changed file's kept results when a changed file it imports, directly or through others, changed since: Stryker does not see an import change", () => {
  const dialog = "registry/ouro/components/ouro/dialog/dialog.tsx";
  const parts = "registry/ouro/components/ouro/dialog/dialog-parts.tsx";
  const styles = "registry/ouro/components/ouro/dialog/dialog-styles.ts";
  const sources = {
    [dialog]: 'import { Popup } from "@/registry/ouro/components/ouro/dialog/dialog-parts";\nexport const on = "on";',
    [parts]: 'import { popup } from "./dialog-styles";\nexport const Popup = 1;',
    [styles]: 'export const popup = "a";',
    "registry/ouro/components/ouro/other/other.tsx": 'export const other = "x";',
  };
  const options = (changes) => ({ changed: [dialog, parts, styles], read: (path) => changes[path] ?? sources[path], exists: (path) => path in sources });
  const found = recordSources(
    {
      files: {
        [dialog]: { source: sources[dialog], mutants: [{ id: "0", status: "Killed" }] },
        [parts]: { source: sources[parts], mutants: [{ id: "1", status: "Killed" }] },
        "registry/ouro/components/ouro/other/other.tsx": { source: sources["registry/ouro/components/ouro/other/other.tsx"], mutants: [{ id: "2", status: "Killed" }] },
      },
    },
    [dialog, parts, styles],
    (path) => sources[path],
  );
  const kept = (changes) => Object.keys(pruneChangedFiles(found, options(changes)).files).sort();
  assert.deepEqual(kept({}), [parts, dialog, "registry/ouro/components/ouro/other/other.tsx"].sort(), "nothing changed: everything kept");
  // dialog-parts edited: dialog imports it, so dialog's Killed may be stale too.
  assert.deepEqual(kept({ [parts]: sources[parts].replace("= 1", "= 2") }), ["registry/ouro/components/ouro/other/other.tsx"]);
  // dialog-styles has no mutants, so no source of its own in the report: its digest decides, and it reaches dialog through dialog-parts.
  assert.deepEqual(kept({ [styles]: 'export const popup = "b";' }), ["registry/ouro/components/ouro/other/other.tsx"]);
  // A changed file with no digest kept (a report from before) counts as changed.
  assert.deepEqual(Object.keys(pruneChangedFiles({ files: found.files }, options({})).files), ["registry/ouro/components/ouro/other/other.tsx"]);
  // dialog-styles reverted to main: no longer a changed file, but its recorded digest still differs, so dialog's results go.
  const reverted = { changed: [dialog, parts], read: (path) => ({ [styles]: 'export const popup = "main";' })[path] ?? sources[path], exists: (path) => path in sources };
  assert.deepEqual(Object.keys(pruneChangedFiles(found, reverted).files), ["registry/ouro/components/ouro/other/other.tsx"]);
  // The digests survive a merge.
  assert.deepEqual(mergeReports([found, { files: {}, testFiles: {}, ouroSources: { "x.tsx": "1" } }]).ouroSources, { ...found.ouroSources, "x.tsx": "1" });
});

// A small fake repository for the test-file cases below: a component with its own test file, and another component.
const dialog = "registry/ouro/components/ouro/dialog/dialog.tsx";
const dialogTests = "registry/ouro/components/ouro/dialog/dialog.test.tsx";
const dialogMore = "registry/ouro/components/ouro/dialog/dialog-more.test.tsx";
const other = "registry/ouro/components/ouro/other/other.tsx";
const otherTests = "registry/ouro/components/ouro/other/other.test.tsx";
const repo = { [dialog]: "dialog", [dialogTests]: "it('opens')", [dialogMore]: "it('closes')", [other]: "other", [otherTests]: "it('other')" };
const testsOfRepo = (path) => (path === dialog ? [dialogTests] : [otherTests]);

test("pruneChangedFiles drops a mutated file's kept results when one of its test files changed, or was added or removed, and keeps them when nothing did", () => {
  const found = recordTests(
    { files: Object.fromEntries([dialog, other].map((path) => [path, { source: repo[path], mutants: [{ id: "0", status: "Killed" }] }])) },
    [dialog, other],
    testsOfRepo,
    (path) => repo[path],
  );
  const kept = (current, testsFor = testsOfRepo) =>
    Object.keys(pruneChangedFiles(found, { testsFor, read: (path) => ({ ...repo, ...current })[path], exists: (path) => path in repo }).files).sort();
  assert.deepEqual(kept({}), [dialog, other], "nothing changed: everything kept");
  assert.deepEqual(kept({ [dialogTests]: "it('opens', () => {})" }), [other], "a changed test file of the dialog drops the dialog's results");
  assert.deepEqual(kept({ [otherTests]: "it('other', () => {})" }), [dialog], "a changed test file of another component drops only its results");
  assert.deepEqual(kept({}, (path) => (path === dialog ? [dialogTests, dialogMore] : [otherTests])), [other], "a test file added drops the dialog's results");
  assert.deepEqual(kept({}, (path) => (path === dialog ? [] : [otherTests])), [other], "a test file removed drops the dialog's results");
});

test("results found while a whole test file was quarantined are found again once its quarantine ends, and kept while it lasts", () => {
  const list = "registry/ouro/components/ouro/message/message-list.tsx";
  const windowing = "registry/ouro/components/ouro/message/message-list.windowing.test.tsx";
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  assert.ok(testsOf(list, []).includes(windowing), "the list's tests include the windowing file");
  assert.ok(!testsOf(list, [windowing]).includes(windowing), "a quarantined file is not one of the tests its mutants ran against");
  const files = { [list]: { source: readFileSync(join(root, list), "utf8"), mutants: [{ id: "0", status: "Survived" }] } };
  const found = recordTests({ files }, [list], (path) => testsOf(path, [windowing]));
  assert.deepEqual(Object.keys(pruneChangedFiles(found, { testsFor: (path) => testsOf(path, [windowing]) }).files), [list], "still quarantined: kept");
  assert.deepEqual(Object.keys(pruneChangedFiles(found, { testsFor: (path) => testsOf(path, []) }).files), [], "quarantine over: dropped, so the windowing tests judge its mutants");
});

test("pruneChangedFiles keeps the results of a report with no test digests, as before, and drops a mutated file it records no test digests for", () => {
  const sources = Object.fromEntries([dialog, other].map((path) => [path, { source: repo[path], mutants: [{ id: "0", status: "Killed" }] }]));
  const changed = { ...repo, [dialogTests]: "it('opens', () => {})" };
  const read = (path) => changed[path];
  const exists = (path) => path in repo;
  assert.deepEqual(Object.keys(pruneChangedFiles({ files: sources }, { read, exists, testsFor: testsOfRepo }).files).sort(), [dialog, other], "no ouroTests: nothing to compare, so nothing is dropped");
  const partial = { files: sources, ouroTests: recordTests({ files: {} }, [other], testsOfRepo, (path) => repo[path]).ouroTests };
  assert.deepEqual(Object.keys(pruneChangedFiles(partial, { read, exists, testsFor: testsOfRepo }).files), [other], "a mutated file with no test digests recorded counts as changed");
  assert.equal(mergeReports([{ files: {}, testFiles: {} }]).ouroTests, undefined, "a merge of reports with no test digests has none");
});


test("splitRange cuts a long range into parts of about the given mutants, only where no node runs past the cut", () => {
  const text = [
    "export function one(a) {", // 1
    "  return a > 1 && a < 9;", // 2
    "}", // 3
    "export function two(b) {", // 4
    "  if (b) {", // 5
    '    return b === "x" || !b;', // 6
    "  }", // 7
    "  return [b, { b }];", // 8
    "}", // 9
    'const rootClass = "m-0 flex gap-2 p-4 text-sm";', // 10
  ].join("\n");
  // Each function's body is a block that spans it, so no cut falls inside a function.
  assert.deepEqual(splitRange(text, "f.tsx", [1, 10], 1), [[1, 3], [4, 9], [10, 10]]);
  // Nothing is cut before a part holds that many mutants.
  assert.deepEqual(splitRange(text, "f.tsx", [1, 10], 100), [[1, 10]]);
  assert.deepEqual(splitRange(text, "f.tsx", [1, 10], 5), [[1, 9], [10, 10]]);
  // A node that runs past the range's own end is not mutated, so it does not hold a cut back; its bare condition on line 5 is.
  assert.deepEqual(splitRange(text, "f.tsx", [1, 6], 1), [[1, 3], [4, 5], [6, 6]]);
  // Stryker deletes a whole call, and a call over several lines holds no mutable node of its own.
  const call = ["function f(a) {", "  warn(", '    "first",', '    "second",', "  );", '  return a && "x";', "}"].join("\n");
  assert.deepEqual(splitRange(call, "f.tsx", [2, 6], 1), [[2, 5], [6, 6]]);
});

test("shardUnits drops static-import-only ranges but keeps runtime code on the same line and dynamic imports", () => {
  const file = "registry/ouro/components/ouro/button/button.tsx";
  const text = [
    'import {',
    '  x,',
    '} from "./x";',
    'import "./theme";',
    'import "./other"; export const enabled = true;',
    'export const load = () => import("./next");',
  ].join("\n");
  const units = shardUnits({ [file]: [[1, 4], [5, 5], [6, 6]] }, {
    read: () => text,
    testsFor: () => ({ own: ["button.test.tsx"], wider: [] }),
  });
  assert.deepEqual(
    Object.values(units).map(({ range }) => range.join("-")).sort(),
    // Only the enabled declaration on line 5 and the arrow function on line 6: Stryker mutates no import's path.
    ["5-5", "6-6"],
  );
});

test("shardUnits skips comment-only changes without mistaking multiline strings for comments", () => {
  const file = "registry/ouro/lib/ouro/cn.ts";
  const text = [
    "// An example-only change",
    "/* Another example",
    "   continued */",
    "const enabled = true; // also changed",
    "const example = `first",
    "// this is text, not a comment",
    "last`;",
    "function f() {",
    "  // A comment inside a function",
    "  return false;",
    "}",
  ].join("\n");
  const units = shardUnits({ [file]: [[1, 1], [2, 3], [4, 4], [5, 7], [9, 9], [10, 10]] }, {
    read: () => text,
    testsFor: () => ({ own: ["cn.test.ts"], wider: ["button.test.tsx"] }),
  });
  assert.deepEqual(Object.keys(units), [`${file}:4-4`, `${file}:5-7`, `${file}:10-10`]);
});

test("shardUnits gives a range Stryker mutates nothing in no shard, as a JSX attribute's string, and still counts the string beside it", () => {
  const file = "registry/ouro/lib/ouro/touch-target.tsx";
  const text = ["export const Target = () => (", "  <span", '    data-slot="touch-target"', '    title={"Save"}', "  />", ");"].join("\n");
  const units = shardUnits({ [file]: [[3, 3], [4, 4]] }, { read: () => text, testsFor: () => ({ own: ["touch-target.test.tsx"], wider: [] }) });
  assert.deepEqual(Object.entries(units).map(([id, { mutants }]) => [id, mutants]), [[`${file}:4-4`, 1]]);
  assert.equal(estimateMutants(text, file, [[1, 6]]), 2);
});

test("every line range the real Stryker instrumenter mutates in the runtime source keeps a shard", async () => {
  const { Instrumenter } = await import("@stryker-mutator/instrumenter");
  const instrumenter = new Instrumenter({ debug() {}, info() {}, isDebugEnabled: () => false, trace() {}, warn() {}, error() {} });
  const root = join(import.meta.dirname, "..");
  const files = spawnSync("git", ["ls-files", "registry/ouro/components/ouro", "registry/ouro/lib/ouro"], { cwd: root, encoding: "utf8" }).stdout.split("\n").filter(runtimeSource);
  const lost = [];
  let seen = 0;
  for (const path of files) {
    const content = readFileSync(join(root, path), "utf8");
    // Every node shardUnits counts; it keeps a range that holds one whole.
    const nodes = nodeUnits(content, path, [1, content.split("\n").length]).flatMap((unit) => unit.nodes);
    const { mutants } = await instrumenter.instrument([{ name: path, mutate: true, content }], { plugins: ["typescript", "jsx"], excludedMutations: [], ignorers: [{ shouldIgnore: ignoreReason }] });
    for (const { location, status, mutatorName } of mutants) {
      if (status === "Ignored") continue;
      seen += 1;
      const [first, last] = [location.start.line + 1, location.end.line + 1];
      if (!nodes.some(({ start, end }) => start.line >= first && end.line <= last)) lost.push(`${path}:${first}-${last} ${mutatorName}`);
    }
  }
  assert.ok(seen > 1000, `the instrumenter made ${seen} mutants`);
  assert.deepEqual(lost, []);
});

test("shardUnits makes each changed range of runtime source a unit of its own, with its file's tests, so one large file's mutants can spread across shards", () => {
  const changed = { "registry/ouro/components/ouro/sheet/sheet-parts.tsx": [[216, 216], [438, 439]], "registry/ouro/components/ouro/sheet/sheet.stories.tsx": [[1, 3]] };
  const text = ["const a = 1;", ...Array.from({ length: 440 }, (_, index) => (index === 214 ? "const b = x > 1 && y;" : index === 436 ? 'const c = { on: true, label: "x" };' : ""))].join("\n");
  const units = shardUnits(changed, { read: () => text, testsFor: () => ({ own: ["sheet.test.tsx"], wider: [] }) });
  assert.deepEqual(
    Object.values(units).map(({ range }) => range.join("-")).sort(),
    // Line 216's "x > 1" comparison is nested inside the "&& y" logical expression: an
    // ancestor/descendant chain, so chunkNodes (flat preorder) splits it into its own node unit
    // alongside the outer expression's, each scoped to its own node's exact location.
    ["216-216", "216-216", "438-439"],
  );
  for (const unit of Object.values(units)) assert.deepEqual(unit.own, ["sheet.test.tsx"]);
  assert.ok(Object.values(units).some((unit) => unit.range.join("-") === "216-216" && unit.mutants > 0));
  // Back to the changed lines Stryker mutates, by file.
  assert.deepEqual(unitChanges(["registry/ouro/components/ouro/sheet/sheet-parts.tsx:438-439"], units), { "registry/ouro/components/ouro/sheet/sheet-parts.tsx": [[438, 439]] });
});

test("shardUnits can split a same-line expression into AST-node units and scopes each mutant to exactly one shard", () => {
  const file = "registry/ouro/components/ouro/big/big.tsx";
  // 20 independent (sibling) statements on one line, not one nested chain: each is its own node
  // (chunkNodes's flat preorder chunking), so they can safely split across units, each unit's own
  // Stryker run scoped to just its own node's exact location (unitMutateRanges).
  const text = Array.from({ length: 20 }, (_, index) => `const v${index} = left > ${index};`).join(" ");
  const units = shardUnits({ [file]: [[1, 1]] }, { read: () => text, testsFor: () => ({ own: ["big.test.tsx"], wider: [] }) });
  const ids = Object.keys(units);
  assert.ok(ids.length > 1);
  assert.ok(ids.every((id) => units[id].range.join("-") === "1-1"));

  const measuredSeconds = { "big.test.tsx": 100 };
  const shards = planShards(units, 3, measuredSeconds);
  assert.ok(shards.every((shard) => shard.length > 0));
  assert.ok(Math.max(...shards.map((shard) => shardCost(shard, units, measuredSeconds))) < SHARD_TARGET_SECONDS);

  // Each unit's own Stryker run only ever makes mutants for the nodes its own mutate range names
  // (unitMutateRanges), never another unit's -- so, unlike a shared whole-range run, no exclusion is
  // needed here for these disjoint siblings to land in exactly one unit each.
  const allMutants = ids.flatMap((id, index) =>
    units[id].nodes.map((location) => ({ id: `${index}-${location.start.column}`, location })),
  );
  const seen = new Map(allMutants.map(({ id }) => [id, 0]));
  for (const [index, id] of ids.entries()) {
    const ownMutants = units[id].nodes.map((location) => ({ id: `${index}-${location.start.column}`, location: schema(location) }));
    const report = { files: { [file]: { mutants: ownMutants } } };
    const scoped = scopeReport(report, unitChanges([id], units), unitExclusions([id], units), unitNodeExclusions([id], units));
    for (const mutant of scoped.files[file]?.mutants ?? []) seen.set(mutant.id, seen.get(mutant.id) + 1);
  }
  assert.ok([...seen.values()].every((count) => count === 1), "each same-line mutant is assigned to one node unit");
});

test("splitRange cuts inside one long node once a part has gathered the long limit with no clean cut, and the nodes it crosses make a spanning unit", () => {
  const text = ["function big(a) {", "  const b = a > 1 && a < 9;", "  const c = a > 2 || a < 8;", "  const d = a >= 3 && !a;", "  return [b, c, d];", "}"].join("\n");
  // The function's body spans the range, so below the long limit nothing is cut.
  assert.deepEqual(splitRange(text, "f.tsx", [1, 6], 2), [[1, 6]]);
  // Past it, the body is cut at its statements; once the cut is made, the body no longer holds the next part back.
  const parts = splitRange(text, "f.tsx", [1, 6], 2, 4);
  assert.deepEqual(parts, [[1, 2], [3, 3], [4, 4], [5, 6]]);
  // Only the body's own mutant crosses a cut.
  assert.equal(spanningMutants(text, "f.tsx", [1, 6], parts), 1);
  assert.equal(spanningMutants(text, "f.tsx", [1, 6], [[1, 6]]), null);
});

test("shardUnits adds a spanning unit for a range cut across a node, and unitExclusions leaves its parts to the shards that hold them", () => {
  const file = "registry/ouro/components/ouro/big/big.tsx";
  const body = Array.from({ length: 40 }, (_, index) => `  const v${index} = a > ${index} && a < ${index + 9};`);
  const text = ["export function big(a) {", ...body, "  return a;", "}"].join("\n");
  const units = shardUnits({ [file]: [[1, 43]] }, { read: () => text, testsFor: () => ({ own: ["big.test.tsx"], wider: [] }) });
  const spanning = units[`${file}:1-43`];
  assert.ok(spanning, "a spanning unit keyed by the whole range");
  assert.ok(spanning.parts.length > 1);
  assert.deepEqual(spanning.own, ["big.test.tsx"]);
  const partIds = spanning.parts.map(([start, end]) => `${file}:${start}-${end}`);
  for (const id of partIds) assert.ok(units[id], id);
  // Alone, the spanning unit leaves every part out; with one part beside it, that part stays in.
  assert.deepEqual(unitExclusions([`${file}:1-43`], units), { [file]: spanning.parts });
  assert.deepEqual(unitExclusions([`${file}:1-43`, partIds[0]], units), { [file]: spanning.parts.slice(1) });
  assert.deepEqual(unitExclusions(partIds, units), {});
  assert.deepEqual(unitChanges([`${file}:1-43`], units), { [file]: [[1, 43]] });
});

test("shardUnits cuts a file in hangRates into parts of a few mutants, inside a node too, so slow mutants spread across shards", () => {
  const file = "registry/ouro/components/ouro/message/message-list.tsx";
  const body = Array.from({ length: 13 }, (_, index) => `  const v${index} = a > ${index};`);
  const text = ["export function list(a) {", ...body, "  return a;", "}"].join("\n");
  const units = shardUnits({ [file]: [[1, 16]] }, { read: () => text, testsFor: () => ({ own: ["list.test.tsx"], wider: [] }) });
  const parts = Object.values(units).filter((unit) => !unit.parts);
  assert.ok(parts.length >= 4, "thirteen mutants spread over four or more parts");
  assert.ok(Math.max(...parts.map((unit) => unit.mutants)) <= 4);
  const plain = shardUnits({ "registry/ouro/components/ouro/big/big.tsx": [[1, 16]] }, { read: () => text, testsFor: () => ({ own: ["big.test.tsx"], wider: [] }) });
  assert.equal(Object.keys(plain).length, 1);
});

test("shardUnits cuts a file whose own tests are slow into parts of a few mutants, so one short range of them cannot outrun the job limit", () => {
  const file = "registry/ouro/components/ouro/heavy/heavy-parts.tsx";
  const text = ["export function heavy(a) {", ...Array.from({ length: 7 }, (_, index) => `  const v${index} = a > ${index} && a < ${index + 9};`), "}"].join("\n");
  const own = { read: () => text, testsFor: () => ({ own: ["heavy.test.tsx"], wider: [] }) };
  const slow = shardUnits({ [file]: [[2, 8]] }, { ...own, seconds: { "heavy.test.tsx": HEAVY_TEST_SECONDS } });
  const quick = shardUnits({ [file]: [[2, 8]] }, { ...own, seconds: { "heavy.test.tsx": HEAVY_TEST_SECONDS - 1 } });
  assert.ok(Math.max(...Object.values(slow).filter((unit) => !unit.parts).map((unit) => unit.mutants)) <= 4);
  assert.ok(Math.max(...Object.values(quick).filter((unit) => !unit.parts).map((unit) => unit.mutants)) > 4);
});

test("shardUnits cuts a file whose importers' tests are slow as finely as one whose own are, since a mutant its own tests miss reruns them (CI run 46520677700)", () => {
  const file = "registry/ouro/lib/ouro/heavy-hook.ts";
  const text = ["export function heavy(a) {", ...Array.from({ length: 7 }, (_, index) => `  const v${index} = a > ${index} && a < ${index + 9};`), "}"].join("\n");
  const read = () => text;
  const testsFor = () => ({ own: ["hook.test.tsx"], wider: ["importer.test.tsx"] });
  const slow = shardUnits({ [file]: [[2, 8]] }, { read, testsFor, seconds: { "hook.test.tsx": 5, "importer.test.tsx": HEAVY_TEST_SECONDS - 5 } });
  const quick = shardUnits({ [file]: [[2, 8]] }, { read, testsFor, seconds: { "hook.test.tsx": 5, "importer.test.tsx": HEAVY_TEST_SECONDS - 6 } });
  assert.ok(Math.max(...Object.values(slow).filter((unit) => !unit.parts).map((unit) => unit.mutants)) <= 4);
  assert.ok(Math.max(...Object.values(quick).filter((unit) => !unit.parts).map((unit) => unit.mutants)) > 4);
});

test("shardUnits avoids collecting many slow mutants in one spanning unit when finer cuts cross their nodes", () => {
  const file = "registry/ouro/components/ouro/heavy/heavy.tsx";
  const lines = [
    "export function heavy(x) {",
    ...Array.from({ length: 20 }, (_, index) => [
      `  if (x > ${index} && x < ${index + 1}) {`,
      `    x = x + ${index};`,
      `    x = x + ${index + 1};`,
      "  }",
    ]).flat(),
    "  return x;",
    "}",
  ];
  const text = lines.join("\n");
  const range = [1, lines.length];
  const finest = splitRange(text, file, range, 3, 3);
  const finestSpanning = spanningMutants(text, file, range, finest);
  const units = shardUnits({ [file]: [range] }, {
    read: () => text,
    testsFor: () => ({ own: ["heavy.test.tsx"], wider: [] }),
    seconds: { "heavy.test.tsx": HEAVY_TEST_SECONDS },
  });
  assert.ok(finestSpanning > 30, "the finest cuts collect many spanning mutants");
  assert.ok(Math.max(...Object.values(units).map((unit) => unit.mutants)) < finestSpanning);

  const mutants = lines.flatMap((line, index) => {
    const start = index + 1;
    if (!line.includes("if (") && !line.includes("x =")) return [];
    const end = line.includes("if (") ? start + 3 : start;
    return [{ id: String(start), location: { start: { line: start }, end: { line: end } } }];
  });
  const report = { files: { [file]: { mutants } } };
  const seen = new Map(mutants.map(({ id }) => [id, 0]));
  for (const id of Object.keys(units)) {
    const scoped = scopeReport(report, unitChanges([id], units), unitExclusions([id], units));
    for (const mutant of scoped.files[file]?.mutants ?? []) seen.set(mutant.id, seen.get(mutant.id) + 1);
  }
  assert.ok([...seen.values()].every((count) => count === 1), "every mutant belongs to exactly one unit");
});

test("shardUnits splits one ancestor/descendant chain of nested nodes (message-list.tsx's hold()) across several spanning units at HANG_UNIT_MUTANTS, with each unit's own Stryker scope its own nodes' exact locations, never an ancestor's", () => {
  // A straight chain of nested ifs is one ancestor/descendant chain end to end: the outermost if
  // wholly contains every inner one. chunkNodes's flat preorder chunking can still safely cut this
  // chain into several node-sub-units, because each unit's own Stryker run is scoped to its own
  // nodes' exact locations (unitMutateRanges) rather than a shared outer range or an exclusion of
  // everything else: an ancestor outside a unit's own mutate ranges simply never runs for that unit,
  // so excluding it is unnecessary, and the one thing that does need excluding -- another unit's node
  // nested inside one of this unit's own (unitNodeExclusions) -- is always a descendant, never an
  // ancestor, so it is safe to exclude (see chunkNodes's comment, and the real-instrumenter test next).
  const file = "registry/ouro/components/ouro/heavy/heavy-nested.tsx";
  const depth = 12;
  const lines = ["export function heavy(x) {"];
  for (let index = 0; index < depth; index += 1) lines.push("  ".repeat(index + 1) + `if (x > ${index}) {`);
  lines.push("  ".repeat(depth + 1) + "x = x + 1;");
  for (let index = depth - 1; index >= 0; index -= 1) lines.push("  ".repeat(index + 1) + "}");
  lines.push("  return x;", "}");
  const text = lines.join("\n");
  const range = [1, lines.length];
  const units = shardUnits({ [file]: [range] }, {
    read: () => text,
    testsFor: () => ({ own: ["heavy.test.tsx"], wider: [] }),
    seconds: { "heavy.test.tsx": HEAVY_TEST_SECONDS },
  });
  const spanning = Object.entries(units).filter(([id]) => id.startsWith(`${file}:${range[0]}-${range[1]}@`));
  assert.ok(spanning.length > 1, "the chain splits into more than one spanning unit");
  for (const [id, unit] of spanning) {
    assert.ok(unit.mutants <= HANG_UNIT_MUTANTS, `${id} should hold at most HANG_UNIT_MUTANTS (${unit.mutants} mutants)`);

    // Each unit still owns every one of its own nodes: unitNodeExclusions must never exclude a node
    // this unit itself holds (that would wrongly blank the unit's own mutants, since excluding a node
    // excludes its whole subtree).
    const excludedNodes = unitNodeExclusions([id], units);
    const ownNodes = new Set((unit.nodes ?? []).map((location) => JSON.stringify(location)));
    for (const node of excludedNodes[file] ?? []) assert.ok(!ownNodes.has(JSON.stringify(node)), `${id} excludes its own node`);
  }

  // No node is owned by more than one spanning unit.
  const ownedKeys = spanning.flatMap(([, unit]) => (unit.nodes ?? []).map((location) => JSON.stringify(location)));
  assert.equal(new Set(ownedKeys).size, ownedKeys.length, "no node is owned by more than one unit");
});

test("spanningNodeUnits and nodeUnits' own unitMutateRanges and unitNodeExclusions, together, leave every mutant of a split ancestor/descendant chain running in exactly one unit in the real Stryker instrumenter", async () => {
  // shardUnits/chunkNodes only ever decide which node *locations* belong to which unit. Whether that
  // split actually works in a real Stryker run is a property of two separate real mechanisms:
  // unitMutateRanges, read through Stryker core's own CLI-string `mutate` option parsing and
  // `locationIncluded`'s containment check (so a unit instruments only its own nodes' exact
  // locations, never an ancestor it doesn't own), and unitNodeExclusions, read through the real
  // ignorer (IgnorerBookkeeper, via OURO_MUTATION_EXCLUDED_NODES), which still needs to drop another
  // unit's node nested inside this unit's own mutate range. Testing exclusions alone would pass even
  // if `mutate` scoping were wired up wrong (every unit would just instrument the whole file and rely
  // on exclusions alone to separate them); testing mutate ranges alone would miss a same-line node
  // nested inside another unit's own range. This instruments a fixture with the real
  // @stryker-mutator/instrumenter and ouro's own ignoreReason, combining both mechanisms exactly as
  // scripts/mutation.mjs's main() does, so it would have caught the bug chunkNodes once had: before
  // grouping nodes into components, splitting a straight chain of 12 nested ifs by raw mutant count
  // split an ancestor if into one unit and its descendants into others; the ignorer then blanked out
  // every mutant nested inside the excluded ancestor, including the "owning" unit's own, dropping 56
  // of 62 mutants (90%) with none ever running in any unit.
  const { Instrumenter } = await import("@stryker-mutator/instrumenter");
  const instrumenter = new Instrumenter({
    debug() {}, info() {}, isDebugEnabled: () => false, trace() {}, warn() {}, error() {},
  });

  /** Parses one of unitMutateRanges's CLI-form `path:startLine:startCol-endLine:endCol` patterns back
   * into the `{start:{line,column}, end:{line,column}}` shape Instrumenter.instrument's own `mutate`
   * option takes, converting line numbers to 0-indexed: `toBabelLineNumber` (in the real instrumenter,
   * `util/syntax-helpers.js`) adds 1 to every `mutate` range's line before comparing it against
   * babel's 1-indexed `node.loc`, which is exactly what Stryker core's own CLI-string parsing
   * (`project-reader.ts`) does on the way in -- so a direct `instrument()` call, bypassing that core
   * parsing layer, must redo the same -1 by hand to land on the identical node set. */
  function parseMutateRange(pattern, path) {
    const match = /^(.*):(\d+):(\d+)-(\d+):(\d+)$/.exec(pattern);
    assert.ok(match, `unparseable mutate range: ${pattern}`);
    const [, file, startLine, startColumn, endLine, endColumn] = match;
    assert.equal(file, path, `mutate range for the wrong file: ${pattern}`);
    return {
      start: { line: Number(startLine) - 1, column: Number(startColumn) },
      end: { line: Number(endLine) - 1, column: Number(endColumn) },
    };
  }

  async function instrumentWith(file, text, mutate, excludedNodes) {
    const previous = process.env["OURO_MUTATION_EXCLUDED_NODES"];
    process.env["OURO_MUTATION_EXCLUDED_NODES"] = JSON.stringify(excludedNodes);
    try {
      // ignoreReason's inAnotherNodeUnit resolves `filename` against the real repo root
      // (scripts/mutation/plugins.mjs's `root`) to match OURO_MUTATION_EXCLUDED_NODES's keys, so
      // `file`'s own repo-relative path is passed as-is: the fixture need not exist on disk since
      // its `content` is given directly.
      const { mutants } = await instrumenter.instrument(
        [{ name: file, mutate, content: text }],
        { plugins: ["typescript", "jsx"], excludedMutations: [], ignorers: [{ shouldIgnore: ignoreReason }] },
      );
      return mutants;
    } finally {
      if (previous === undefined) delete process.env["OURO_MUTATION_EXCLUDED_NODES"];
      else process.env["OURO_MUTATION_EXCLUDED_NODES"] = previous;
    }
  }

  /** A mutant's identity across differently-scoped instrumentation runs: Stryker's own object
   * identity (`mutant.id`) restarts from 0 within every separate `instrument()` call, so matching by
   * index only works when every run instruments the very same mutant set (true when the scope differs
   * only by exclusion-tagging, false here: a restricted `mutate` option drops out-of-range mutants
   * from the array entirely instead of tagging them Ignored, `shouldMutate`/`locationIncluded` in
   * `babel-transformer.js`). Location plus what Stryker would change the code to is stable and unique
   * per mutant regardless of which run's `mutate`/exclusion scope produced it. */
  function mutantKey(mutant) {
    const { start, end } = mutant.location;
    return `${start.line}:${start.column}-${end.line}:${end.column}:${mutant.mutatorName}:${mutant.replacement}`;
  }

  /** Asserts that instrumenting `file` once per unit in `units`, scoped to that unit's own
   * `unitMutateRanges` (as the real `mutate` option) and excluding every other unit's nodes
   * (`unitNodeExclusions`, as `OURO_MUTATION_EXCLUDED_NODES`) each time, leaves each of the baseline
   * instrumentation's mutants non-ignored in exactly one unit (never zero — dropped; never more than
   * one — double-counted). A unit's own `mutate` range can still admit a mutant it doesn't own (a
   * node wholly inside one of its own owned nodes' ranges, such as a nested descendant another unit
   * owns): `unitNodeExclusions` is what then drops that one, so both mechanisms are required together
   * for a unit to run only its own mutants, matching scripts/mutation.mjs's main(). */
  async function assertNoneDroppedOrDoubled(file, text, units) {
    const baseline = await instrumentWith(file, text, true, {});
    assert.ok(baseline.length > 0, "the fixture produces at least one mutant");
    const baselineKeys = baseline.map(mutantKey);
    assert.equal(new Set(baselineKeys).size, baselineKeys.length, "the fixture's own mutants collide by location and replacement");
    const seen = new Map();
    for (const id of Object.keys(units)) {
      const excludedNodes = unitNodeExclusions([id], units);
      const mutate = unitMutateRanges([id], units)
        .filter((pattern) => pattern.startsWith(`${file}:`))
        .map((pattern) => parseMutateRange(pattern, file));
      assert.ok(mutate.length > 0, `${id} has no mutate ranges`);
      const mutants = await instrumentWith(file, text, mutate, excludedNodes);
      // The shard's report and survivors see these mutants as Stryker core writes them: 1-based lines and columns.
      const reported = (mutant, status) => ({
        id: mutantKey(mutant), mutatorName: mutant.mutatorName, replacement: mutant.replacement, status,
        location: { start: { line: mutant.location.start.line + 1, column: mutant.location.start.column + 1 }, end: { line: mutant.location.end.line + 1, column: mutant.location.end.column + 1 } },
      });
      // Plain line exclusions are scoped separately from node units (see the spanning comment below), so none apply here.
      const args = [unitChanges([id], units), {}, excludedNodes, unitOwnedNodes([id], units)];
      const everyOne = baseline.map((mutant) => reported(mutant, "Survived"));
      const keptHere = new Set(scopeReport({ files: { [file]: { mutants: everyOne } } }, ...args).files[file]?.mutants.map(({ id: key }) => key));
      for (const mutant of mutants.filter(({ status }) => status !== "Ignored")) {
        assert.ok(keptHere.has(mutantKey(mutant)), `${id} dropped a fresh mutant it ran: ${mutantKey(mutant)}`);
        assert.equal(inScope({ ...reported(mutant, "Survived"), fileName: file }, ...args), true);
      }
      for (const mutant of mutants) {
        if (mutant.status === "Ignored") continue;
        const key = mutantKey(mutant);
        assert.ok(baselineKeys.includes(key), `${id} ran a mutant outside the fixture's baseline: ${key}`);
        seen.set(key, (seen.get(key) ?? 0) + 1);
      }
    }
    const never = baselineKeys.filter((key) => !seen.has(key));
    const twice = [...seen.entries()].filter(([, count]) => count > 1).map(([key]) => key);
    assert.deepEqual(never, [], `mutants never run in any unit: ${never.join(", ")}`);
    assert.deepEqual(twice, [], `mutants run in more than one unit: ${twice.join(", ")}`);
  }

  // The spanning-unit path (shardUnits splitting a heavy file's leftover unsplit nodes).
  {
    const file = "registry/ouro/components/ouro/heavy/heavy-nested.tsx";
    const depth = 12;
    const lines = ["export function heavy(x) {"];
    for (let index = 0; index < depth; index += 1) lines.push("  ".repeat(index + 1) + `if (x > ${index}) {`);
    lines.push("  ".repeat(depth + 1) + "x = x + 1;");
    for (let index = depth - 1; index >= 0; index -= 1) lines.push("  ".repeat(index + 1) + "}");
    lines.push("  return x;", "}");
    const text = lines.join("\n");
    const range = [1, lines.length];
    const units = shardUnits({ [file]: [range] }, {
      read: () => text,
      testsFor: () => ({ own: ["heavy.test.tsx"], wider: [] }),
      seconds: { "heavy.test.tsx": HEAVY_TEST_SECONDS },
    });
    // Node exclusions (OURO_MUTATION_EXCLUDED_NODES) only separate spanning sub-units of the same
    // range from each other; a plain line-range part of the file (unitExclusions/OURO_MUTATION_EXCLUDED)
    // is scoped separately, so comparing it here would spuriously look like every spanning mutant
    // "double-runs" once more per unrelated part.
    const spanning = Object.fromEntries(Object.entries(units).filter(([id]) => id.startsWith(`${file}:${range[0]}-${range[1]}@`)));
    await assertNoneDroppedOrDoubled(file, text, spanning);
  }

  // The pre-existing same-line path (nodeUnits, used when a part's own cut lands mid-line): a line
  // with several nested mutable nodes (nested ternaries/logical expressions) has the identical
  // ancestor/descendant structure, so it needs the same component-aware grouping.
  {
    const file = "registry/ouro/components/ouro/heavy/same-line.tsx";
    const text = "export function pick(a, b, c, d, e) {\n  return a ? (b ? (c ? d : e) : a && b) : (c || d) && (a ? b : c);\n}\n";
    const range = [1, text.split("\n").length];
    const parts = nodeUnits(text, file, range, 1);
    const units = {};
    for (const [index, part] of parts.entries()) {
      units[`${file}:${range[0]}-${range[1]}@${index}`] = { path: file, range, nodes: part.nodes, nodeParts: parts, mutants: part.mutants };
    }
    await assertNoneDroppedOrDoubled(file, text, units);
  }

  // Non-contiguous node units in the same shard (e.g. @0 and @2 together, @1 in another shard) must
  // never exclude an ancestor between two owned units, or Stryker's ignorer blanks the deeper one.
  {
    const file = "registry/ouro/components/ouro/heavy/same-line.tsx";
    const text = "export function pick(a, b, c, d, e) {\n  return a ? (b ? (c ? d : e) : a && b) : (c || d) && (a ? b : c);\n}\n";
    const range = [1, text.split("\n").length];
    const parts = nodeUnits(text, file, range, 1);
    const units = Object.fromEntries(parts.map((part, index) => [`${file}:${range[0]}-${range[1]}@${index}`, { path: file, range, nodes: part.nodes, nodeParts: parts, mutants: part.mutants }]));
    const ids = Object.keys(units);
    const baseline = (await instrumentWith(file, text, true, {})).map(mutantKey);
    const seen = new Set();
    for (const group of [ids.filter((_, index) => index % 2 === 0), ids.filter((_, index) => index % 2 === 1)]) {
      const mutate = unitMutateRanges(group, units).map((pattern) => parseMutateRange(pattern, file));
      const mutants = await instrumentWith(file, text, mutate, unitNodeExclusions(group, units));
      for (const mutant of mutants) if (mutant.status !== "Ignored") seen.add(mutantKey(mutant));
    }
    assert.deepEqual(baseline.filter((key) => !seen.has(key)), [], "even/odd shard grouping dropped mutants");
  }

  // Result ownership for those same non-contiguous groups: the shard holding @0 and @2 cannot exclude @1
  // (it contains @2), so its own instrumentation runs @1's mutants, and its results and report must still
  // drop them, whatever status a cache gave a sibling's mutant, while the true owner's fresh result wins in either merge order.
  {
    const file = "registry/ouro/components/ouro/heavy/same-line.tsx";
    const text = "export function pick(a, b, c, d, e) {\n  return a ? (b ? (c ? d : e) : a && b) : (c || d) && (a ? b : c);\n}\n";
    const range = [1, text.split("\n").length];
    const parts = nodeUnits(text, file, range, 1);
    const units = Object.fromEntries(parts.map((part, index) => [`${file}:${range[0]}-${range[1]}@${index}`, { path: file, range, nodes: part.nodes, nodeParts: parts, mutants: part.mutants }]));
    const ids = Object.keys(units);
    assert.ok(ids.length >= 3, "the fixture splits into at least three node units");
    const baseline = await instrumentWith(file, text, true, {});
    const asReported = (mutant, status) => ({
      id: mutantKey(mutant), mutatorName: mutant.mutatorName, replacement: mutant.replacement, status,
      location: { start: { line: mutant.location.start.line + 1, column: mutant.location.start.column + 1 }, end: { line: mutant.location.end.line + 1, column: mutant.location.end.column + 1 } },
    });
    const groups = [ids.filter((_, index) => index % 2 === 0), ids.filter((_, index) => index % 2 === 1)];
    const scoped = (group, status) => {
      const args = [unitChanges(group, units), {}, unitNodeExclusions(group, units), unitOwnedNodes(group, units)];
      return { args, report: scopeReport({ files: { [file]: { mutants: baseline.map((mutant) => asReported(mutant, status)) } } }, ...args) };
    };
    const kept = groups.map((group) => new Set(scoped(group, "Survived").report.files[file]?.mutants.map(({ id }) => id)));
    const every = baseline.map(mutantKey);
    assert.deepEqual(every.filter((key) => kept.filter((set) => set.has(key)).length !== 1), [], "every mutant belongs to exactly one group's report");
    for (const [index, group] of groups.entries()) {
      const mutate = unitMutateRanges(group, units).map((pattern) => parseMutateRange(pattern, file));
      const ran = new Set((await instrumentWith(file, text, mutate, unitNodeExclusions(group, units))).filter(({ status }) => status !== "Ignored").map(mutantKey));
      assert.deepEqual([...kept[index]].filter((key) => !ran.has(key)), [], `group ${index} keeps a mutant its run did not run`);
      for (const mutant of baseline.filter((one) => kept[index].has(mutantKey(one)))) {
        assert.equal(inScope({ ...asReported(mutant, "Survived"), fileName: file }, ...scoped(group, "Survived").args), true);
      }
      for (const mutant of baseline.filter((one) => !kept[index].has(mutantKey(one)))) {
        for (const status of ["Survived", "NoCoverage", "Killed"]) assert.equal(inScope({ ...asReported(mutant, status), fileName: file }, ...scoped(group, status).args), false, `group ${index} takes a sibling's ${status} ${mutantKey(mutant)}`);
      }
    }
    // The mutants of the whole condition lie in the first group's outer node and hold the second group's inner one.
    const foreign = baseline.filter((mutant) => kept[1].has(mutantKey(mutant)) && !kept[0].has(mutantKey(mutant)));
    assert.ok(foreign.length > 0, "the second group owns mutants");
    for (const [owner, other] of [[1, 0], [0, 1]]) {
      const own = baseline.filter((mutant) => kept[owner].has(mutantKey(mutant)));
      const fresh = own.map((mutant) => asReported(mutant, "Survived"));
      const stale = own.map((mutant) => asReported(mutant, "Killed"));
      const ownerReport = scoped(groups[owner], "Survived").report;
      const siblingReport = scopeReport({ files: { [file]: { mutants: [...stale, ...baseline.map((mutant) => asReported(mutant, "Survived"))] } } }, ...scoped(groups[other], "Survived").args);
      for (const order of [[ownerReport, siblingReport], [siblingReport, ownerReport]]) {
        const merged = mergeReports(order).files[file].mutants;
        for (const mutant of fresh) assert.equal(merged.find(({ id }) => id === mutant.id).status, "Survived", `a fresh survivor ${mutant.id} survives the merge`);
        assert.equal(merged.length, every.length, "the merge keeps every mutant once");
      }
    }
  }

  // Multi-line heavy range with a dense line (message-list-styles.ts's rawKey in #6241): line-based
  // splitting cannot cut inside line 4, so shardUnits falls back to AST-node units capped at
  // HANG_UNIT_MUTANTS and leaves every real Stryker mutant covered across single and merged shards.
  {
    const file = "registry/ouro/components/ouro/message/message-list-styles.ts";
    const text = [
      "/** Strips React's prefix. */",
      "export function rawKey(childKey: string): string {",
      '  const at = childKey.indexOf("$");',
      '  return at !== -1 ? childKey.slice(at + 1).replace(/=([02])/g, (_, code) => (code === "0" ? "=" : ":")) : childKey;',
      "}",
    ].join("\n");
    const seconds = { "message-list.test.tsx": 566 };
    const units = shardUnits({ [file]: [[1, 5]] }, { read: () => text, testsFor: () => ({ own: ["message-list.test.tsx"], wider: [] }), seconds });
    const ids = Object.keys(units);
    assert.ok(ids.length >= 4, `expected dense heavy range to split into >=4 units, got ${ids.length}`);
    for (const [id, unit] of Object.entries(units)) {
      assert.ok(unit.mutants <= HANG_UNIT_MUTANTS, `${id} holds ${unit.mutants} mutants, over HANG_UNIT_MUTANTS`);
    }
    await assertNoneDroppedOrDoubled(file, text, units);
    const baseline = (await instrumentWith(file, text, true, {})).map(mutantKey);
    const seen = new Set();
    for (const group of [ids.filter((_, index) => index % 2 === 0), ids.filter((_, index) => index % 2 === 1)]) {
      const mutate = unitMutateRanges(group, units).map((pattern) => parseMutateRange(pattern, file));
      const mutants = await instrumentWith(file, text, mutate, unitNodeExclusions(group, units));
      for (const mutant of mutants) {
        if (mutant.status === "Ignored") continue;
        const key = mutantKey(mutant);
        assert.ok(baseline.includes(key), `spurious mutant in merged shard: ${key}`);
        seen.add(key);
      }
    }
    assert.deepEqual(baseline.filter((key) => !seen.has(key)), [], "merged shards dropped rawKey mutants");
  }

  // Regex, method, array, loop, switch and leaf call/throw statements all land in exactly one unit,
  // and a call statement whose inner arguments move to another unit never emits a spurious empty-call mutant.
  {
    const file = "registry/ouro/components/ouro/message/all-mutators.ts";
    const text = [
      "export const RE = /=([02])/g;",
      'export const topTrim = "abc".trim();',
      "export const arr = Array(1, 2);",
      "export const arrNew = new Array(1, 2);",
      "export function run(flag: boolean, x: number, a: number, b: number, fn: (v?: boolean) => void) {",
      "  const y = a > 1 && b > 2;",
      "  fn(a > 3 && b > 4);",
      "  while (flag) { fn(); break; }",
      "  do { fn(); } while (flag);",
      "  for (;;) { break; }",
      "  switch (x) { case 1: fn(); break; default: throw new Error(); }",
      '  if (y) throw new Error("bad");',
      "}",
    ].join("\n");
    const units = shardUnits({ [file]: [[1, 13]] }, { read: () => text, testsFor: () => ({ own: ["big.test.tsx"], wider: [] }), seconds: { "big.test.tsx": 500 } });
    assert.ok(Object.keys(units).length >= 6);
    await assertNoneDroppedOrDoubled(file, text, units);
  }
});

test("scopeReport and inScope drop the mutants of lines another shard owns, so a spanning unit reports only its own", () => {
  const file = "registry/ouro/components/ouro/big/big.tsx";
  const at = (start, end) => ({ start: { line: start, column: 1 }, end: { line: end, column: 2 } });
  const report = { files: { [file]: { mutants: [{ id: "0", location: at(1, 43), status: "Killed" }, { id: "1", location: at(5, 5), status: "Ignored" }] } } };
  const scoped = scopeReport(report, { [file]: [[1, 43]] }, { [file]: [[2, 10]] });
  assert.deepEqual(scoped.files[file].mutants.map((mutant) => mutant.id), ["0"]);
  assert.ok(inScope({ fileName: file, location: at(1, 43) }, { [file]: [[1, 43]] }, { [file]: [[2, 10]] }));
  assert.ok(!inScope({ fileName: file, location: at(5, 5) }, { [file]: [[1, 43]] }, { [file]: [[2, 10]] }));
});

test("the parts ignorer leaves out a node wholly in another shard's lines of the same file, by Stryker's absolute file name", () => {
  const file = "registry/ouro/components/ouro/big/big.tsx";
  const node = (filename, start, end) => ({ hub: { file: { opts: { filename } } }, node: { loc: { start: { line: start }, end: { line: end } } } });
  const excluded = { [file]: [[2, 10]] };
  assert.ok(inOtherShard(node(`/work/ouro-ui/${file}`, 3, 4), excluded));
  assert.ok(inOtherShard(node(file, 2, 10), excluded));
  assert.ok(!inOtherShard(node(`/work/ouro-ui/${file}`, 1, 43), excluded), "a node that crosses the part is the spanning unit's");
  assert.ok(!inOtherShard(node("/work/ouro-ui/registry/ouro/components/ouro/other/big.tsx", 3, 4), excluded), "another file");
  assert.ok(!inOtherShard({ node: { loc: { start: { line: 3 }, end: { line: 4 } } } }, excluded), "no file name");
  assert.ok(!inOtherShard(node(file, 3, 4), {}));
  const before = process.env["OURO_MUTATION_EXCLUDED"];
  try {
    process.env["OURO_MUTATION_EXCLUDED"] = JSON.stringify(excluded);
    assert.match(ignoreReason({ ...node(file, 3, 4), isStringLiteral: () => false, isTemplateLiteral: () => false, parentPath: null }), /another shard/);
  } finally {
    if (before === undefined) delete process.env["OURO_MUTATION_EXCLUDED"];
    else process.env["OURO_MUTATION_EXCLUDED"] = before;
  }
});

// Stryker's results and incremental reports number columns from 1 (`toSchemaLocation`); Babel's `loc`, which the units carry, from 0.
const schema = ({ start, end }) => ({ start: { line: start.line, column: start.column + 1 }, end: { line: end.line, column: end.column + 1 } });

test("a shard on a line split into node units keeps only the mutants of its own nodes: a sibling's ancestor, stale Survived or Killed, neither fails nor fills its report, and no fresh mutant is lost", () => {
  const file = "registry/ouro/components/ouro/message/message-list.tsx";
  const text = "if (inline || hasOlder || !room) return;";
  const nodeParts = nodeUnits(text, file, [1, 1], 1);
  assert.equal(nodeParts.length, 4);
  const units = Object.fromEntries(nodeParts.map((part, index) => [`${file}:1-1@${index}`, { path: file, range: [1, 1], nodes: part.nodes, nodeParts, mutants: part.mutants }]));
  const ids = Object.keys(units);
  // Every owned node's own mutant is fresh; every unit's ancestors (a node holding another unit's) are stale, as a restored merged report carries them.
  const mutant = (location, status, name) => ({ id: name, location, status, mutatorName: name, replacement: name });
  const fresh = ids.flatMap((id) => units[id].nodes.map((location, index) => mutant(schema(location), "Survived", `own-${id}-${index}`)));
  const whole = { start: { line: 1, column: 4 }, end: { line: 1, column: 31 } };
  const stale = ["Survived", "NoCoverage", "Killed"].map((status) => mutant(schema(whole), status, `stale-${status}`));
  const seen = new Map();
  for (const id of ids) {
    const mine = unitChanges([id], units);
    const args = [mine, unitExclusions([id], units), unitNodeExclusions([id], units), unitOwnedNodes([id], units)];
    const scoped = scopeReport({ files: { [file]: { mutants: [...stale, ...fresh] } } }, ...args);
    const kept = scoped.files[file].mutants;
    // The condition's mutants are the one shard's whose node it is; the shard of its child and the shard of the statement around it drop them.
    assert.deepEqual(
      kept.filter(({ id: key }) => key.startsWith("stale-")).map(({ id: key }) => key),
      units[id].nodes.some((node) => JSON.stringify(node) === JSON.stringify(whole)) ? ["stale-Survived", "stale-NoCoverage", "stale-Killed"] : [],
    );
    for (const { id: key, location } of kept.filter(({ id: key }) => key.startsWith("own-"))) {
      seen.set(key, (seen.get(key) ?? 0) + 1);
      assert.ok(units[id].nodes.some((node) => JSON.stringify(schema(node)) === JSON.stringify(location)), "only its own nodes' mutants");
    }
    for (const result of [...stale, ...fresh]) {
      const inKept = kept.some(({ id: key }) => key === result.id);
      assert.equal(inScope({ ...result, fileName: file }, ...args), inKept, "the survivors read the same ownership as the report");
    }
  }
  assert.deepEqual([...seen.keys()].sort(), fresh.map(({ id }) => id).sort());
  assert.ok([...seen.values()].every((count) => count === 1));
  // The owner of the whole-condition node keeps it, and a stale Killed beside its fresh Survived cannot hide it, whichever report merges first.
  const owner = ids.find((id) => units[id].nodes.some((node) => JSON.stringify(node) === JSON.stringify(whole)));
  assert.ok(owner);
  const key = { location: schema(whole), mutatorName: "ConditionalExpression", replacement: "false" };
  const ownerArgs = [unitChanges([owner], units), unitExclusions([owner], units), unitNodeExclusions([owner], units), unitOwnedNodes([owner], units)];
  const reportOf = (status) => scopeReport({ files: { [file]: { mutants: [{ id: "0", status, ...key }] } } }, ...ownerArgs);
  for (const order of [["Survived", "Killed"], ["Killed", "Survived"]]) {
    const merged = mergeReports(order.map(reportOf));
    assert.deepEqual(merged.files[file].mutants.map(({ status }) => status), ["Survived"]);
  }
  // Ranges not split into node units are untouched.
  assert.deepEqual(unitOwnedNodes([`${file}:1-1`], { [`${file}:1-1`]: { path: file, range: [1, 1], mutants: 3 } }), {});
  const plain = { files: { [file]: { mutants: [mutant(schema(whole), "Killed", "x")] } } };
  assert.equal(scopeReport(plain, { [file]: [[1, 1]] }).files[file].mutants.length, 1);
});

test("the retained shard 24 reports of run 50352171413: the shard keeps its two fresh 3897:9-27 mutants whatever the report's stale ancestors say, and its mutate pattern names the same node one column lower", () => {
  const file = "registry/ouro/components/ouro/message/message-list.tsx";
  const text = `${"\n".repeat(3896)}    if (inline || hasOlder || !room) return;`;
  const nodeParts = nodeUnits(text, file, [3897, 3897], 1);
  const units = Object.fromEntries(nodeParts.map((part, index) => [`${file}:3897-3897@${index}`, { path: file, range: [3897, 3897], nodes: part.nodes, nodeParts, mutants: part.mutants }]));
  const owner = Object.keys(units).find((id) => units[id].nodes.some(({ start, end }) => start.column === 8 && end.column === 26));
  assert.ok(owner, "the node Stryker was asked to mutate, 3897:8-26");
  assert.ok(unitMutateRanges([owner], units).includes(`${file}:3897:8-3897:26`));
  const at = (startColumn, endColumn) => ({ start: { line: 3897, column: startColumn }, end: { line: 3897, column: endColumn } });
  const mutants = [
    { id: "a", mutatorName: "ConditionalExpression", replacement: "false", status: "Killed", location: at(9, 27) },
    { id: "b", mutatorName: "LogicalOperator", replacement: "&&", status: "Killed", location: at(9, 27) },
    { id: "c", mutatorName: "BooleanLiteral", replacement: "!room", status: "Ignored", location: at(31, 36) },
    { id: "d", mutatorName: "ConditionalExpression", replacement: "true", status: "Killed", location: at(9, 36) },
    { id: "e", mutatorName: "LogicalOperator", replacement: "&&", status: "Killed", location: at(9, 36) },
  ];
  const args = [unitChanges([owner], units), unitExclusions([owner], units), unitNodeExclusions([owner], units), unitOwnedNodes([owner], units)];
  const kept = scopeReport({ files: { [file]: { mutants } } }, ...args).files[file].mutants.map(({ id }) => id);
  assert.deepEqual(kept, ["a", "b"]);
  for (const mutant of mutants) assert.equal(inScope({ ...mutant, fileName: file }, ...args), kept.includes(mutant.id));
  // A stale Survived or NoCoverage beside it, from either arm's report, is no result of this shard.
  for (const status of ["Survived", "NoCoverage"]) {
    assert.deepEqual(scopeReport({ files: { [file]: { mutants: [{ ...mutants[3], status }] } } }, ...args).files, {});
  }
});

test("mutationRunners starts two test runners on four cores or more, one below, and takes an override", () => {
  assert.equal(mutationRunners(4, undefined), 2);
  assert.equal(mutationRunners(12, ""), 2);
  assert.equal(mutationRunners(2, undefined), 1);
  assert.equal(mutationRunners(4, "3"), 3);
  assert.equal(mutationRunners(4, "0"), 1);
});

test("the first run gets the minutes its test files take one after another, and at least Stryker's 5", () => {
  const seconds = { "a.test.tsx": 200, "b.test.tsx": 400, "c.test.tsx": 30 };
  assert.equal(dryRunMinutes({ "x.ts": { own: ["c.test.tsx"], wider: [] } }, seconds), 5);
  // Each file once, the importers' too: 200 + 400 + 30 seconds is 10.5 minutes, so 11.
  assert.equal(dryRunMinutes({ "x.ts": { own: ["c.test.tsx"], wider: ["a.test.tsx", "b.test.tsx"] }, "y.ts": { own: ["a.test.tsx"], wider: [] } }, seconds), 11);
  assert.equal(dryRunMinutes({ "x.ts": { own: ["unmeasured.test.tsx"], wider: [] } }, {}), 5);
  // cn.ts, which every component imports, names more than five minutes of tests.
  assert.ok(dryRunMinutes({ "registry/ouro/lib/ouro/cn.ts": testFilesFor(["registry/ouro/lib/ouro/cn.ts"]) }) > 5);
});

test("dryRunKey changes with a mutated file, a test file, the harness, a lib file, the ranges or the settings, so a push that changes any reruns the dry run", () => {
  const sources = {
    "registry/ouro/components/ouro/a/a.tsx": 'import { x } from "@/registry/ouro/lib/ouro/x";',
    "registry/ouro/components/ouro/a/a.test.tsx": "test",
    "registry/ouro/lib/ouro/x.ts": "x",
    "pnpm-lock.yaml": "lock",
    "app.css": "css",
    "vitest.config.ts": "cfg",
    "scripts/mutation/setup.ts": "setup",
    "scripts/mutation/plugins.mjs": "plugin",
  };
  const mutated = ["registry/ouro/components/ouro/a/a.tsx"];
  const tests = ["registry/ouro/components/ouro/a/a.test.tsx"];
  const key = (changes = {}, ranges = ["a.tsx:1-2"], settings = "s") =>
    dryRunKey(mutated, tests, ranges, settings, {
      read: (path) => changes[path] ?? sources[path],
      exists: (path) => path in sources,
      list: () => ["registry/ouro/lib/ouro/x.ts"],
    });
  const base = key();
  assert.equal(key(), base);
  for (const path of Object.keys(sources)) assert.notEqual(key({ [path]: "changed" }), base, `${path} changes the key`);
  assert.notEqual(key({}, ["a.tsx:1-3"]), base);
  assert.notEqual(key({}, ["a.tsx:1-2"], "t"), base);
});

test("a stored dry run is used only under the key it was kept with, and a missing, other or unreadable file is a miss", () => {
  const dir = scratchDir("dry-run-");
  {
    const file = join(dir, "sub", "dry.json");
    assert.equal(storedDryRun("k", file), null);
    assert.equal(storedDryRun(undefined, file), null);
    keepDryRun([{ id: "t" }], "k", file);
    keepDryRun([{ id: "ignored" }], undefined, file);
    assert.deepEqual(storedDryRun("k", file), [{ id: "t" }]);
    assert.equal(storedDryRun("other", file), null);
    keepDryRun([{ id: "t" }], "k", file);
    assert.equal(storedDryRun("k", join(dir, "sub")), null);
  }
});

test("the node ignorer leaves out only the exact same-line AST node another shard owns", () => {
  const file = "registry/ouro/components/ouro/big/big.tsx";
  const before = process.env["OURO_MUTATION_EXCLUDED_NODES"];
  const excluded = { [file]: [{ start: { line: 1, column: 17 }, end: { line: 1, column: 30 } }] };
  const node = (start, end) => ({
    hub: { file: { opts: { filename: join(dirname(fileURLToPath(import.meta.url)), `../${file}`) } } },
    node: { loc: { start: { line: 1, column: start }, end: { line: 1, column: end } } },
    isStringLiteral: () => false,
    isTemplateLiteral: () => false,
    parentPath: null,
  });
  try {
    process.env["OURO_MUTATION_EXCLUDED_NODES"] = JSON.stringify(excluded);
    assert.match(ignoreReason(node(17, 30)), /another shard's node/);
    assert.equal(ignoreReason(node(31, 40)), undefined);
  } finally {
    if (before === undefined) delete process.env["OURO_MUTATION_EXCLUDED_NODES"];
    else process.env["OURO_MUTATION_EXCLUDED_NODES"] = before;
  }
});

test("the survivor reporter flushes each surviving mutant as portable JSONL and omits killed mutants", () => {
  const dir = scratchDir("mutation-survivors-");
  const file = join(dir, "survivors.jsonl");
  const reporter = new SurvivorReporter(file);
  const mutant = {
    id: "m1",
    fileName: join(dirname(fileURLToPath(import.meta.url)), "../registry/ouro/components/ouro/button/button.tsx"),
    location: { start: { line: 12, column: 3 }, end: { line: 12, column: 9 } },
    mutatorName: "BooleanLiteral",
    replacement: "false",
    status: "Survived",
  };
  reporter.onMutantTested({ ...mutant, status: "Killed" });
  assert.equal(existsSync(file), false);
  reporter.onMutantTested(mutant);
  const [record] = readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(record, { ...mutant, fileName: "registry/ouro/components/ouro/button/button.tsx" });
});

test("runtimeIdentity changes with the Node version, the runner image or a browser build, so the dry run's key does", () => {
  const base = runtimeIdentity({ ImageVersion: "1" }, "v24.1.0", [["chromium", "1", "100"]]);
  assert.notEqual(runtimeIdentity({ ImageVersion: "2" }, "v24.1.0", [["chromium", "1", "100"]]), base);
  assert.notEqual(runtimeIdentity({ ImageVersion: "1" }, "v24.2.0", [["chromium", "1", "100"]]), base);
  assert.notEqual(runtimeIdentity({ ImageVersion: "1" }, "v24.1.0", [["chromium", "1", "101"]]), base);
  assert.notEqual(runtimeIdentity({}, "v24.1.0", null), base);
  assert.match(runtimeIdentity(), /chromium/);
});
