import { commonTokens, declareClassPlugin, declareValuePlugin, PluginKind } from "@stryker-mutator/api/plugin";
import { DryRunStatus, MutantRunStatus, TestStatus } from "@stryker-mutator/api/test-runner";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative as pathRelative, resolve } from "node:path";
import { clearTimeout, setTimeout } from "node:timers";
import { createVitest } from "vitest/node";
import { fileURLToPath } from "node:url";
import { writeAtomic } from "../write-atomic.mjs";
import { claimViteCache } from "./vite-cache.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

/** Stryker survivor diagnostics are appended synchronously so cancellation preserves completed mutants. */
export class SurvivorReporter {
  constructor(file = process.env["OURO_MUTATION_SURVIVORS"] ?? join(root, ".tmp/stryker-survivors.jsonl")) {
    this.file = file;
  }

  onMutantTested(mutant) {
    if (mutant.status !== "Survived" && mutant.status !== "NoCoverage") return;
    mkdirSync(dirname(this.file), { recursive: true });
    const fileName = pathRelative(root, resolve(root, mutant.fileName)).split("\\").join("/");
    const record = {
      id: mutant.id,
      fileName,
      location: mutant.location,
      mutatorName: mutant.mutatorName,
      replacement: mutant.replacement,
      status: mutant.status,
    };
    appendFileSync(this.file, `${JSON.stringify(record)}\n`);
  }
}

// The Stryker plugins `pnpm mutation` (scripts/mutation.mjs) runs with. Stryker's own Vitest runner
// does not support browser mode, and every test here runs in a browser, so:
//
// - `vitest-browser`, a test runner: one Vitest instance in this process (the `ouro-chromium`
//   project, and `ouro-touch` for the `*.touch.test.tsx` files, so a `pointer-coarse:` class is tested
//   under a coarse pointer), over the test files scripts/mutation.mjs names for each mutated file), rerun once per
//   mutant, stopping at its first failing test (`bail`): the mutated file's own tests first, then,
//   only for a mutant they let survive, the tests of what imports it. Stryker
//   writes every mutant into the source at once (mutant schemata), each behind a check of
//   `globalThis.__stryker__.activeMutant`; scripts/mutation/setup.ts sets that in the browser from
//   the `ouroMutant` command (vitest.config.ts), which calls `globalThis.__ouroMutant` here.
// - `ouro-classes`, an ignorer: a string of Tailwind classes where only classes go (a `className`,
//   a `cn()` or `cva()` argument, a `*Class` constant) changes how a part looks, which the
//   screenshot tests (CI's `visual` job) hold, not what it does, so its mutants are left out; an
//   attribute name, a selector or a marker that looks like classes is still mutated. So is the
//   `process.env.NODE_ENV` check that strips development messages, which no test
//   (they all run in development) can tell apart from its mutant.

/**
 * The test files to run for each mutated file, from scripts/mutation.mjs (`testsByFile`): `own`,
 * the file's own tests, which run first and kill most mutants at once, and `wider`, the tests of
 * what imports it, which run only for a mutant the own tests let survive. A mutant runs only its
 * own file's tests, so a large change costs each mutant no more than a small one.
 */
const testFiles = () => JSON.parse(process.env["OURO_MUTATION_TESTS"] ?? "{}");

/** Test specifications, each module once. */
const unique = (specifications) => [...new Map(specifications.map((specification) => [specification.moduleId, specification])).values()];

/**
 * The test specifications a mutant in `file` (repository-relative) runs, in two phases: that
 * file's own, then its importers'. For a file `byFile` does not name, every file's, each once.
 * @param {Map<string, { own: { moduleId: string }[], wider: { moduleId: string }[] }>} byFile
 * @param {string} file
 */
export function testPhases(byFile, file) {
  const tests = byFile.get(file);
  if (tests) return [tests.own, tests.wider];
  const all = [...byFile.values()];
  const own = unique(all.flatMap((entry) => entry.own));
  const owned = new Set(own.map((specification) => specification.moduleId));
  return [own, unique(all.flatMap((entry) => entry.wider)).filter((specification) => !owned.has(specification.moduleId))];
}

/** The repository-relative path of a file Stryker names absolutely. */
const relative = (file, root) => (file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file);

/** What Vitest, its transport and Playwright say when a page never opened, or was lost. */
const connectionMessages = [
  /^Failed to connect to the browser session "/,
  /^\[vitest\] Browser connection was closed/,
  /^\[vitest\] The browser .+ did not respond to a heartbeat ping/,
  /^\[vitest\] The provider was closed/,
  /^\[birpc\] rpc is closed/,
  /^\[birpc\]:? rejected pending call/,
  /^Orchestrator not found for session /,
  // The page of a test file, before it imports the file.
  /^The iframe ".+" did not become ready within /,
  /Target page, context or browser has been closed/,
  // Playwright could not start the browser or open a page in it.
  /^browserType\.(?:launch|launchPersistentContext|connect): /,
  /^browser\.newContext: /,
  /^browserContext\.newPage: /,
];

/** What Vitest says when an open page went away. A page that ran out of memory says it too: its connection closes before Playwright reports the crash. */
const pageLoss = /^\[vitest\] Browser connection was closed|^\[vitest\] The browser .+ did not respond to a heartbeat ping|^The \w+ page crashed while running tests/;

/**
 * How long before a mutant's limit the runner says that no page asked for the mutant. Stryker times
 * the same limit from slightly earlier and calls its own expiry a caught mutant, so the runner
 * must answer first.
 */
const unreachedMarginMs = 2_000;

/**
 * Whether an error only says that the browser could not be reached, which is no verdict on a mutant.
 * Vitest wraps such an error in `cause`, and joins several in an AggregateError, which is one only
 * when every error in it is.
 */
export function isConnectionFailure(error) {
  if (!error) return false;
  if (error.code === "VITEST_BROWSER_CONNECTION_CLOSED") return true;
  if (connectionMessages.some((message) => message.test(error.message ?? ""))) return true;
  if (error.errors?.length > 0) return error.errors.every(isConnectionFailure);
  return isConnectionFailure(error.cause);
}

/** Whether an error, or one it wraps, says that an open page went away. */
const isPageLoss = (error) => Boolean(error) && (pageLoss.test(error.message ?? "") || (error.errors ?? []).some(isPageLoss) || isPageLoss(error.cause));

/**
 * Whether the page could not fetch the test file itself. Every mutant has the same source text, so
 * none can cause that. What a file throws while it loads is another error, and can be the mutant's.
 */
const isUnfetched = (error, file) => {
  const message = error.cause?.message ?? "";
  return message.startsWith("Failed to fetch dynamically imported module: ") && message.includes(`/${basename(file)}`);
};

/** An error and its causes, on one line. */
const describe = (error) => [error.message ?? String(error), ...(error.errors ?? []).map(describe), ...(error.cause ? [describe(error.cause)] : [])].join(" ");

/** Every test a run reported, as Stryker's results. A failure that only says the browser was lost is `disconnected`. */
export function results(modules) {
  const tests = [];
  for (const module of modules) {
    for (const test of module.children.allTests()) {
      const result = test.result();
      const base = { id: test.fullName, name: test.fullName, timeSpentMs: Math.round(test.diagnostic()?.duration ?? 0), fileName: module.moduleId };
      if (result.state === "failed") tests.push({ ...base, status: TestStatus.Failed, failureMessage: (result.errors ?? []).map((error) => error.message).join("\n") || "failed", disconnected: result.errors?.length > 0 && result.errors.every(isConnectionFailure) });
      else if (result.state === "passed") tests.push({ ...base, status: TestStatus.Success });
      else tests.push({ ...base, status: TestStatus.Skipped });
    }
    // A file that failed to load has no tests; it still kills the mutant that broke it.
    for (const error of module.errors()) {
      const disconnected = isConnectionFailure(error) || isUnfetched(error, module.moduleId);
      tests.push({ id: module.moduleId, name: module.moduleId, timeSpentMs: 0, status: TestStatus.Failed, failureMessage: disconnected ? describe(error) : error.message, disconnected });
    }
  }
  return tests;
}

/**
 * The tests of a dry run kept under the key scripts/mutation.mjs set (`OURO_MUTATION_DRYRUN_KEY`,
 * `OURO_MUTATION_DRYRUN_FILE`), or null. The unmutated run passed for that exact key, which
 * `dryRunKey` (scripts/mutation/cache.mjs) takes from everything the run reads, so a run that
 * finds it need not repeat it.
 */
export function storedDryRun(key = process.env["OURO_MUTATION_DRYRUN_KEY"], file = process.env["OURO_MUTATION_DRYRUN_FILE"]) {
  if (!key || !file || !existsSync(file)) return null;
  try {
    const kept = JSON.parse(readFileSync(file, "utf8"));
    return kept.key === key && Array.isArray(kept.tests) ? kept.tests : null;
  } catch {
    return null;
  }
}

/** Keeps a passing dry run's tests under the key, for the next run with the same one. */
export function keepDryRun(tests, key = process.env["OURO_MUTATION_DRYRUN_KEY"], file = process.env["OURO_MUTATION_DRYRUN_FILE"]) {
  if (!key || !file) return;
  mkdirSync(dirname(file), { recursive: true });
  writeAtomic(file, JSON.stringify({ key, tests }));
}

export class VitestBrowserRunner {
  static inject = [commonTokens.logger];

  constructor(logger) {
    this.logger = logger;
    this.changedTests = new Set(JSON.parse(process.env["OURO_MUTATION_CHANGED_TESTS"] ?? "[]").map((path) => join(root, path)));
  }

  capabilities() {
    // Every test file runs in a fresh browser frame, which loads the source again.
    return { reloadEnvironment: true };
  }

  async init(create = createVitest) {
    this.create = create;
    process.env["OURO_MUTATION"] = "1";
    // vitest.config.ts reads it: runners that start together must not build into one cache.
    process.env["OURO_MUTATION_VITE_CACHE"] = claimViteCache();
    this.vitest = await create("test", { watch: false, project: ["ouro-chromium", "ouro-touch"], coverage: { enabled: false }, reporters: [], bail: 1 });
    const glob = async (files) => (files.length > 0 ? await this.vitest.globTestSpecifications(files) : []);
    this.byFile = new Map();
    for (const [file, { own, wider }] of Object.entries(testFiles())) {
      const tests = { own: await glob(own), wider: await glob(wider) };
      if (tests.own.length + tests.wider.length === 0) throw new Error(`no test file matches ${[...own, ...wider].join(", ")}, the tests of ${file}`);
      this.byFile.set(file, tests);
    }
    if (this.byFile.size === 0) throw new Error("OURO_MUTATION_TESTS names no mutated file");
  }

  phases(file) {
    return testPhases(this.byFile, relative(file, this.vitest.config.root));
  }

  /** With `reached` (the projects in which a page asked for the mutant), a run that ends before any page of its project asked is `unreached`. */
  async run(timeout, specifications, { workers, changedTests, reached } = {}) {
    const deadline = Date.now() + timeout;
    let timer;
    const timedOut = new Promise((resolve) => {
      timer = setTimeout(() => resolve("timeout"), timeout);
    });
    try {
      // Vitest sorts each batch longest first. Give the regression tests their own batch so
      // they can kill a mutant before the slow files start, under the same phase deadline.
      const edited = new Map();
      const remaining = new Map();
      for (const specification of specifications) {
        const projects = changedTests?.has(specification.moduleId) ? edited : remaining;
        const name = specification.project.name;
        if (!projects.has(name)) projects.set(name, []);
        projects.get(name).push(specification);
      }
      const tests = [];
      const errors = [];
      // Separate browser pools share the runner; keep their frames from competing (#3914).
      for (const [name, batch] of [...edited, ...remaining]) {
        // The project reads its width when the run starts: a run narrowed to `workers` pages gives each frame a whole core.
        const config = batch[0].project.config;
        const wide = config?.maxWorkers;
        if (workers && config) config.maxWorkers = workers;
        this.project = name;
        let outcome;
        let unreachedTimer;
        const unreached = new Promise((resolve) => {
          if (reached) unreachedTimer = setTimeout(() => !reached.has(name) && resolve("unreached"), Math.max(0, deadline - unreachedMarginMs - Date.now()));
        });
        try {
          outcome = await Promise.race([this.vitest.runTestSpecifications(batch, false), unreached, timedOut]);
        } finally {
          clearTimeout(unreachedTimer);
          if (workers && config) config.maxWorkers = wide;
        }
        if (outcome === "unreached") return { unreached: name };
        if (outcome === "timeout") return { timeout: true };
        // Vitest retains modules from earlier runs; only this project's current files count.
        const paths = new Set(batch.map((specification) => specification.moduleId));
        const current = results(outcome.testModules.filter((module) => module.project.name === name && paths.has(module.moduleId)));
        tests.push(...current);
        errors.push(...outcome.unhandledErrors);
        if (errors.length > 0 || current.some((test) => test.status === TestStatus.Failed)) break;
      }
      return { tests, errors };
    } finally {
      clearTimeout(timer);
    }
  }

  async dryRun({ timeout }) {
    globalThis.__ouroMutant = undefined;
    const stored = storedDryRun();
    if (stored) return { status: DryRunStatus.Complete, tests: stored };
    // One page at a time: the dry run's budget (dryRunMinutes) already counts the files in series, and a wedged renderer fails it whole (#3914).
    const run = await this.run(timeout, unique(this.phases("").flat()), { workers: 1 });
    if (run.timeout) return { status: DryRunStatus.Timeout };
    const failed = run.tests.filter((test) => test.status === TestStatus.Failed);
    if (failed.length > 0 || run.errors.length > 0) {
      return { status: DryRunStatus.Error, errorMessage: [...failed.map((test) => `${test.name}: ${test.failureMessage}`), ...run.errors.map(String)].join("\n") };
    }
    keepDryRun(run.tests);
    return { status: DryRunStatus.Complete, tests: run.tests };
  }

  async mutantRun({ activeMutant, timeout }) {
    // Vitest would queue this mutant behind an unfinished run, does not open a lost browser again, and
    // blames a later mutant when a lost page's watchdog fires. Stryker restarts a runner that throws,
    // and runs the mutant there.
    if (this.spent) throw new Error("This runner's last test run lost its page or has not ended.");
    const deadline = Date.now() + timeout;
    try {
      const first = await this.judge(activeMutant, deadline);
      if (!first.lost) return first;
      // One lost page can be the machine's doing (short of memory, a killed browser). The same mutant
      // losing its page again, in a new browser, is the mutant's.
      if (!(await this.reopen(deadline))) return { status: MutantRunStatus.Error, errorMessage: first.errorMessage };
      const second = await this.judge(activeMutant, deadline);
      if (!second.lost) return second;
      return { status: MutantRunStatus.Killed, killedBy: [], failureMessage: `The page was lost twice with this mutant on. ${second.errorMessage}`, nrOfTests: second.ran };
    } finally {
      globalThis.__ouroMutant = undefined;
    }
  }

  /** Replaces the Vitest instance and its browser, and says whether that was done before the mutant's time ran out. */
  async reopen(deadline) {
    let timer;
    const late = new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), Math.max(0, deadline - unreachedMarginMs - Date.now()));
    });
    // Not awaited: closing what is left of a lost browser must not use up the mutant's time.
    void this.dispose().catch(() => {});
    const opened = this.init(this.create).then(() => true);
    try {
      this.spent = !(await Promise.race([opened, late]));
      return !this.spent;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Runs a mutant's phases once. A page lost with the mutant in it is an error with `lost`. */
  async judge(activeMutant, deadline) {
    const reached = new Set();
    globalThis.__ouroMutant = () => {
      reached.add(this.project);
      return activeMutant.id;
    };
    let ran = 0;
    for (const specifications of this.phases(activeMutant.fileName)) {
      if (specifications.length === 0) continue;
      const run = await this.run(Math.max(0, deadline - Date.now()), specifications, { changedTests: this.changedTests, reached });
      if (run.timeout || run.unreached) this.spent = true;
      if (run.unreached) return { status: MutantRunStatus.Error, errorMessage: `No ${run.unreached} page asked for the mutant before its time ran out, so no test ran with it.` };
      if (run.timeout) return { status: MutantRunStatus.Timeout };
      ran += run.tests.length;
      const failed = run.tests.filter((test) => test.status === TestStatus.Failed);
      if (failed.length === 0 && run.errors.length === 0) continue;
      const proof = failed.filter((test) => !test.disconnected);
      const thrown = run.errors.filter((error) => !isConnectionFailure(error));
      if (proof.length < failed.length || thrown.length < run.errors.length) this.spent = true;
      if (proof.length === 0 && thrown.length === 0) {
        // Returned, not thrown: Stryker's own retry would run the mutant again and hide the failure.
        const errorMessage = [...failed.map((test) => `${test.name}: ${test.failureMessage}`), ...run.errors.map(describe)].join("\n");
        return { status: MutantRunStatus.Error, errorMessage, ...(reached.has(this.project) && run.errors.some(isPageLoss) && { lost: true, ran }) };
      }
      return { status: MutantRunStatus.Killed, killedBy: proof.map((test) => test.id), failureMessage: proof[0]?.failureMessage ?? String(thrown[0]), nrOfTests: ran };
    }
    return { status: MutantRunStatus.Survived, nrOfTests: ran };
  }

  async dispose() {
    await this.vitest?.close();
  }
}

/**
 * Whether a string is only Tailwind classes: one or more tokens, each a utility with its variants
 * (letters, digits, `-`, `:`, `/`, `.`, `!` and bracketed values), at least one with a dash, a
 * colon or a bracket, so plain words ("Close", "menu") are not taken for classes.
 */
export function isClassList(text) {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return false;
  return tokens.every((token) => /^!?-?[a-z@*[][\w@*:./%&=>[\]()',#+!-]*$/.test(token)) && tokens.some((token) => /[-:[]/.test(token));
}

/** Whether a node is, or is inside, the development check `process.env.NODE_ENV !== "production"`. */
export function inDevelopmentCheck(path) {
  for (let node = path; node; node = node.parentPath) {
    if (node.isBinaryExpression?.() && /process\.env\.NODE_ENV/.test(node.toString())) return true;
    if (node.isStatement?.()) return false;
  }
  return false;
}

/** Functions whose arguments are class lists: Ouro's `cn`, and the class helpers apps use. */
const classFunctions = new Set(["cn", "cva", "clsx", "twMerge", "tv"]);

/** A name that holds classes: `className`, `iconClassName`, `rootClass`, `itemClasses`. */
const className = /^(?:class(?:Name)?|\w+(?:Class|Classes|ClassName))$/;

/** The name a node's key or identifier gives, if any. */
const nameOf = (node) => (node?.type === "Identifier" || node?.type === "JSXIdentifier" ? node.name : node?.type === "StringLiteral" ? node.value : undefined);

/**
 * Whether a string sits where only classes go: a `className` (or `*ClassName`) attribute or
 * property, an argument of `cn()` or `cva()`, or the value of a `*Class` constant, at any depth
 * of the expression there (a condition, a concatenation, a variants object). A string anywhere
 * else (an attribute name, a selector, a marker) is behaviour, so it is mutated even when it looks
 * like a class list.
 */
export function inClassPosition(path) {
  for (let node = path.parentPath; node; node = node.parentPath) {
    if (node.isJSXAttribute?.() && className.test(nameOf(node.node.name) ?? "")) return true;
    if (node.isObjectProperty?.() && className.test(nameOf(node.node.key) ?? "")) return true;
    if (node.isVariableDeclarator?.() && className.test(nameOf(node.node.id) ?? "")) return true;
    if (node.isCallExpression?.() && classFunctions.has(nameOf(node.node.callee) ?? "")) return true;
    if (node.isStatement?.() || node.isFunction?.() || node.isJSXElement?.()) return false;
  }
  return false;
}

/**
 * Whether a node lies wholly in lines another shard owns: `excluded` (repository-relative path to
 * 1-based line ranges, `unitExclusions` in scripts/mutation.mjs, by default from
 * `OURO_MUTATION_EXCLUDED`), the parts of a long range this run's spanning unit leaves to the
 * units that own them. Stryker names the file absolutely (its Babel file's `filename`).
 */
export function inOtherShard(path, excluded = excludedLines()) {
  const filename = path.hub?.file?.opts?.filename;
  const loc = path.node?.loc;
  if (!filename || !loc) return false;
  for (const [file, ranges] of Object.entries(excluded)) {
    if (filename !== file && !filename.endsWith(`/${file}`)) continue;
    if (ranges.some(([start, end]) => loc.start.line >= start && loc.end.line <= end)) return true;
  }
  return false;
}

const parsedExclusions = new Map();
/** `OURO_MUTATION_EXCLUDED` as it is now (scripts/mutation.mjs sets it only after it plans the shards), parsed once. */
function excludedLines() {
  const value = process.env["OURO_MUTATION_EXCLUDED"] ?? "{}";
  if (!parsedExclusions.has(value)) parsedExclusions.set(value, JSON.parse(value));
  return parsedExclusions.get(value);
}

const parsedNodeExclusions = new Map();
function excludedNodes() {
  const value = process.env["OURO_MUTATION_EXCLUDED_NODES"] ?? "{}";
  if (!parsedNodeExclusions.has(value)) parsedNodeExclusions.set(value, JSON.parse(value));
  return parsedNodeExclusions.get(value);
}

function inAnotherNodeUnit(path) {
  const filename = path.hub?.file?.opts?.filename;
  const loc = path.node?.loc;
  if (!filename || !loc) return false;
  const file = pathRelative(root, resolve(root, filename)).split("\\").join("/");
  return (excludedNodes()[file] ?? []).some(
    (excluded) =>
      loc.start.line === excluded.start.line &&
      loc.start.column === excluded.start.column &&
      loc.end.line === excluded.end.line &&
      loc.end.column === excluded.end.column,
  );
}

/** Why Stryker leaves a node's mutants out, or undefined to mutate it. */
export function ignoreReason(path) {
  if (inAnotherNodeUnit(path)) return "another shard's node";
  if (inOtherShard(path)) return "another shard's part of this range";
  const literal = path.isStringLiteral() && isClassList(path.node.value);
  const quasis = path.isTemplateLiteral() ? path.node.quasis.map((quasi) => quasi.value.cooked ?? "").filter((text) => text.trim() !== "") : [];
  if ((literal || (quasis.length > 0 && isClassList(quasis.join(" ")))) && inClassPosition(path)) return "Tailwind classes: how a part looks, which the screenshot tests hold";
  if (inDevelopmentCheck(path)) return "the development check: every test runs in development";
  return undefined;
}

export const strykerPlugins = [
  declareClassPlugin(PluginKind.TestRunner, "vitest-browser", VitestBrowserRunner),
  declareClassPlugin(PluginKind.Reporter, "ouro-survivors", SurvivorReporter),
  declareValuePlugin(PluginKind.Ignore, "ouro-classes", { shouldIgnore: ignoreReason }),
];
