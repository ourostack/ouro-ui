// What CI's mutation jobs plan with before they install anything, so only Node's own modules:
// how long each test file takes (for splitting the changed files across shards), which files a
// change's mutants depend on (for the key of the results kept between runs), and how the shards'
// results become one file again.
//
//   node scripts/mutation/cache.mjs seconds <vitest log>        rewrites test-seconds.json from a CI `ci` job's log
//   node scripts/mutation/cache.mjs key <base>                  the dependency hash of the change against <base>
//   node scripts/mutation/cache.mjs merge <out> <report>...     one incremental report from the shards'
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { vendored } from "../vendored.mjs";
import { quarantinedFilesNow } from "../quarantined-files.mjs";
import { fileURLToPath } from "node:url";
import { treeFiles } from "../tree.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
export const componentsDir = "registry/ouro/components/ouro/";
export const libDir = "registry/ouro/lib/ouro/";
const secondsFile = "scripts/mutation/test-seconds.json";

/** Whether a path is runtime source the mutation run mutates: component and lib code, not tests, stories, types or the test kit. */
export function runtimeSource(path) {
  if (!/\.(ts|tsx)$/.test(path) || /\.(test|test-d|stories)\.tsx?$|\.d\.ts$|\.touch\.test\./.test(path)) return false;
  // A file vendored from core can't take a Stryker comment without breaking its pin (scripts/vendored.mjs).
  if (vendored.includes(path)) return false;
  // The build-time plugin runs in Node, so its tests are node:test (scripts/squircle-corners.test.mjs).
  if (path === `${libDir}squircle-corners.ts`) return false;
  // ouro-build-source.ts runs only under Node (it shells to real git), so, like squircle, it is
  // tested outside Stryker's Vitest-only runner, which cannot load node:child_process: its own
  // node --test file (ouro-build-source.test.mts) requires full line, branch and function
  // coverage instead (scripts/ouro-build-source.test.mjs's gate).
  if (path === `${libDir}ouro-build-source.ts`) return false;
  if (path.startsWith(componentsDir)) return true;
  return path.startsWith(libDir) && !path.startsWith(`${libDir}testing/`);
}

/**
 * Each test file's time in the `ouro-chromium` project, and each touch test file's in `ouro-touch`, in seconds, from a
 * Vitest run's output (a CI job's log: colour codes and timestamps are dropped). The mutation runner runs those projects.
 */
export function parseTestSeconds(log) {
  const seconds = {};
  const plain = log.replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g"), "");
  for (const [, file, ms] of plain.matchAll(/ ouro-chromium \(chromium\) +(\S+\.test\.tsx?) \([^)]*\) +(\d+)ms/g)) seconds[file] = Math.round(Number(ms)) / 1000;
  // A component's touch tests run under `ouro-touch` in the mutation runner too (plugins.mjs).
  for (const [, file, ms] of plain.matchAll(/ ouro-touch \(chromium\) +(\S+\.touch\.test\.tsx?) \([^)]*\) +(\d+)ms/g)) seconds[file] = Math.round(Number(ms)) / 1000;
  return Object.fromEntries(Object.entries(seconds).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The committed test times, `{}` when there are none. */
export function testSeconds(rootDir = root) {
  const path = join(rootDir, secondsFile);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
}

/** A test file with no measured time (new since the last measurement) counts as this many seconds. */
export const unmeasuredSeconds = 5;
/** What re-running the tests for one mutant costs before any test runs, in seconds. */
export const mutantOverhead = 8;
/**
 * The share of a test set's time a mutant runs, on average: a killed mutant stops at its first
 * failing test. Fitted to the 22 longest mutation shards of 11 first-attempt pull request runs:
 * a mutant took about 63 s on message's 461 s of tests, 24 s on combobox's 80 s and 12 s on
 * inspector's 97 s, where the earlier 1 s and 0.5 overstated the large sets 1.2 to 4.6 times.
 */
export const mutantShare = 0.12;
/**
 * The share of the shard's test files' time its first, unmutated run takes, with the shard's
 * setup: 849 message tests took 177 s of dry run and about 40 s of setup on 461 s of test time.
 */
export const testShare = 0.5;

/**
 * What a shard of files costs, in seconds: each mutant's overhead and its share of its file's tests,
 * its importers' (`wider`) included, plus the first run over every test file the shard needs. A
 * mutant its own tests miss runs the importers' tests too, and a lib/ file's change is often tested
 * only there: each of the 20 mutants of use-find-highlights.ts in CI run 46520677700 (job
 * `mutation (1/7)`) took about 72 s, 8 + 0.12 x its 5 s of own and 526 s of importers' tests, where
 * counting the importers' only in the first run planned 536 s and the shard hit the 30-minute limit. `files` maps each path, or a unit's `path:start-end` id, to `{ mutants, own, wider }`,
 * with the unit's `path` when the key is an id.
 */
export function shardCost(paths, files, seconds) {
  const time = (file) => seconds[file] ?? unmeasuredSeconds;
  let total = 0;
  let hangs = 0;
  const tests = new Set();
  for (const path of paths) {
    const { mutants, own, wider, path: source = path } = files[path];
    total += mutants * (mutantOverhead + mutantShare * [...own, ...wider].reduce((sum, file) => sum + time(file), 0));
    hangs += mutants * (hangRates[source] ?? timeoutRate);
    for (const file of [...own, ...wider]) tests.add(file);
  }
  let testSeconds = 0;
  for (const file of tests) testSeconds += time(file);
  total += testShare * testSeconds;
  // A mutant that hangs its tests waits out Stryker's timeout, which with coverage analysis off is
  // reckoned from the whole first run's time: every test file the shard needs.
  total += hangs * strykerTimeout(testSeconds);
  return total;
}

/**
 * The share of mutants that hang their tests until Stryker's timeout: 7 of the 1004 the cold
 * shards of CI run 41159468260 finished or reached.
 */
export const timeoutRate = 0.007;

/**
 * Files whose mutants hang far more often than `timeoutRate`: MessageList's scroll loops and effects
 * never settle when mutated. Its shard of CI run 44964844098 (job 137031857587) had 4 of 5 finished
 * mutants time out, so the shard planned to fit the job limit and ran past it.
 */
export const hangRates = Object.freeze({ "registry/ouro/components/ouro/message/message-list.tsx": 0.3 });

/** How long a mutant that hangs takes, in seconds, from the net time of the tests it runs: Stryker's default timeoutFactor (1.5) and `HANG_MS` (scripts/mutation.mjs), without the grace the runner keeps for its browser. */
export const strykerTimeout = (netSeconds) => 1.5 * netSeconds + 10;

/**
 * How many shards a pull request's mutation run takes: the fewest from `min` that plan every shard
 * (`planShards`) at `target` estimated seconds or under, at most `max`. More changed lines, or slower
 * tests behind them, take more shards, so each finishes well inside the job's time limit. Never more
 * shards than there are units to plan: the rest would start, find nothing to mutate and end.
 */
export function shardCount(files, seconds, { min, max, target }) {
  const units = Object.keys(files).length;
  if (units > 0) {
    min = Math.min(min, units);
    max = Math.min(max, units);
  }
  for (let count = min; count < max; count += 1) {
    const shards = planShards(files, count, seconds);
    if (Math.max(0, ...shards.map((shard) => shardCost(shard, files, seconds))) <= target) return count;
  }
  return max;
}

/**
 * The files split across `count` shards, the costliest alone first, each into the shard it
 * raises least (`shardCost`), so the shards finish close together.
 */
export function planShards(files, count, seconds) {
  const shards = Array.from({ length: count }, () => []);
  const alone = (path) => shardCost([path], files, seconds);
  for (const path of Object.keys(files).sort((a, b) => alone(b) - alone(a) || (a < b ? -1 : 1))) {
    let best = 0;
    let bestCost = Infinity;
    for (const [index, shard] of shards.entries()) {
      const cost = shardCost([...shard, path], files, seconds);
      if (cost < bestCost) [best, bestCost] = [index, cost];
    }
    shards[best].push(path);
  }
  return shards.map((shard) => shard.sort());
}

/** The local modules a source file imports: `@/…` and relative specifiers, as repository paths without an extension. */
export function importsOf(path, text) {
  const specifiers = [...text.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((match) => match[1]);
  return specifiers.flatMap((specifier) => {
    if (specifier.startsWith("@/")) return [specifier.slice(2)];
    if (specifier.startsWith(".")) return [normalize(join(dirname(path), specifier)).split("\\").join("/")];
    return [];
  });
}

/** A module path without an extension, as the file that holds it, or null. */
function resolve(stem, exists) {
  stem = stem.split("?")[0];
  for (const candidate of [stem, `${stem}.ts`, `${stem}.tsx`, `${stem}/index.ts`, `${stem}/index.tsx`]) if (/\.(ts|tsx|mts|mjs|css|json)$/.test(candidate) && exists(candidate)) return candidate;
  return null;
}

/** What decides a mutant's outcome beyond the code and its tests: the packages, the styles every test loads, the runner and its setup. */
export const harnessFiles = ["pnpm-lock.yaml", "app.css", "vitest.config.ts", "scripts/mutation/setup.ts", "scripts/mutation/plugins.mjs"];
const themeDir = "registry/ouro/theme/";

/**
 * What a change's mutants depend on beyond their own files: every lib/ and theme file, the harness
 * (`harnessFiles`), the tests that run on the mutants, and every module any of these or the changed
 * files import, directly or through each other. Stryker's incremental mode compares only a mutated
 * file (the mutation run gives it no test file to compare), so a result kept from a run before one
 * of these changed could be stale. The changed files themselves are left out, so a push that
 * changes them keeps its key: `pruneChangedFiles` drops their kept results instead.
 */
export function dependencyFiles(
  changed,
  { read = (path) => readFileSync(join(root, path), "utf8"), exists = (path) => existsSync(join(root, path)), list = listKept, harness = harnessFiles, tests = [] } = {},
) {
  const roots = [...harness, ...tests].filter((path) => exists(path) && !changed.includes(path));
  const found = new Set([...list(), ...roots]);
  const queue = [...changed, ...roots];
  const seen = new Set([...changed, ...roots]);
  while (queue.length > 0) {
    const path = queue.shift();
    for (const stem of importsOf(path, read(path))) {
      const file = resolve(stem, exists);
      if (!file || seen.has(file)) continue;
      seen.add(file);
      found.add(file);
      queue.push(file);
    }
  }
  return [...found].sort();
}

function listKept() {
  const under = (dir, pattern) =>
    treeFiles(join(root, dir))
      .map((path) => `${dir}${path}`)
      .filter((path) => pattern.test(path));
  return [...under(libDir, /\.(ts|tsx|mjs)$/), ...under(themeDir, /\.(css|json|ts)$/)];
}

/** The component folder's test files (not the visual ones, which the mutation runner leaves out). */
function testsIn(dir, rootDir = root) {
  return existsSync(join(rootDir, dir))
    ? readdirSync(join(rootDir, dir))
        .filter((file) => /\.test\.tsx?$/.test(file) && !/\.visual\.test\./.test(file))
        .map((file) => `${dir}${file}`)
    : [];
}

/** The component folders whose runtime code imports a lib/ file (`lib/ouro/<name>`), directly. */
function importersOf(libFile, rootDir = root) {
  const name = libFile.slice(libDir.length).replace(/\.tsx?$/, "");
  const pattern = new RegExp(`from "@/registry/ouro/lib/ouro/${name}"`);
  const folders = readdirSync(join(rootDir, componentsDir), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).filter((folder) =>
    readdirSync(join(rootDir, componentsDir, folder)).some((file) => runtimeSource(`${componentsDir}${folder}/${file}`) && pattern.test(readFileSync(join(rootDir, componentsDir, folder, file), "utf8"))),
  );
  return folders.sort();
}

/**
 * The test files that can kill a mutant in these runtime files: `own`, each component file's
 * folder's tests and each lib/ file's own tests, and `wider`, the tests of the folders whose code
 * imports a changed lib/ file (a helper some branch of which only a component's tests reach).
 */
export function testFilesFor(paths, rootDir = root) {
  const own = new Set();
  const wider = new Set();
  for (const path of paths) {
    if (path.startsWith(componentsDir)) {
      for (const file of testsIn(`${componentsDir}${path.slice(componentsDir.length).split("/")[0]}/`, rootDir)) own.add(file);
    } else {
      const stem = path.replace(/\.tsx?$/, "");
      for (const extension of [".test.ts", ".test.tsx"]) if (existsSync(join(rootDir, `${stem}${extension}`))) own.add(`${stem}${extension}`);
      // A file split out of another (use-ouro.ts, OuroProvider's hook) is tested where it is used.
      const pattern = new RegExp(`from "@/registry/ouro/lib/ouro/${path.slice(libDir.length).replace(/\.tsx?$/, "")}"`);
      for (const file of testsIn(libDir, rootDir)) if (pattern.test(readFileSync(join(rootDir, file), "utf8"))) own.add(file);
      for (const folder of importersOf(path, rootDir)) for (const file of testsIn(`${componentsDir}${folder}/`, rootDir)) wider.add(file);
    }
  }
  return { own: [...own].sort(), wider: [...wider].filter((file) => !own.has(file)).sort() };
}

/**
 * The key a shard's dry run (Stryker's first, unmutated run of every test file the shard needs) is
 * kept under: a hash of everything that run reads. The mutated files themselves, every test file
 * collected for them, the harness and plugin (`harnessFiles`, which holds the lockfile), every lib/
 * and theme file and each module any of these import, the shard's mutated ranges, and the runner's
 * settings (`settings`, the Stryker configuration as JSON). A push that changes any of them gets a
 * new key, so its dry run runs again.
 * @param {string[]} mutated repository-relative runtime files the shard mutates
 * @param {string[]} tests the test files collected for them
 * @param {string[]} ranges the shard's mutated ranges
 * @param {string} settings
 */
export function dryRunKey(mutated, tests, ranges, settings, options = {}) {
  const files = new Set([...dependencyFiles(mutated, { ...options, tests }), ...mutated, ...tests]);
  const read = options.read ?? ((path) => readFileSync(join(root, path), "utf8"));
  const exists = options.exists ?? ((path) => existsSync(join(root, path)));
  const hash = createHash("sha256");
  hash.update(dependencyHash([...files].filter(exists), read));
  hash.update(`\0${[...ranges].sort().join(",")}\0${settings}`);
  return hash.digest("hex").slice(0, 32);
}

/** A short hash of the files' paths and contents. */
export function dependencyHash(files, read = (path) => readFileSync(join(root, path), "utf8")) {
  const hash = createHash("sha256");
  for (const file of [...files].sort()) hash.update(`${file}\0${read(file)}\0`);
  return hash.digest("hex").slice(0, 16);
}

/**
 * One Stryker incremental report from the shards' reports. Each report numbers its tests from 0,
 * so a test is renamed by its file and name, the same in every report, and each mutant's
 * `killedBy` and `coveredBy` follow.
 */
const mutantKey = ({ id, mutatorName, replacement, location }) =>
  location ? `${location.start.line}:${location.start.column}-${location.end.line}:${location.end.column} ${mutatorName} ${replacement}` : `#${id}`;

const undetected = ({ status }) => status === "Survived" || status === "NoCoverage";

/**
 * A shard's incremental report cut to the mutants inside its own ranges (`changes`: path to
 * 1-based line ranges, as `mutateRanges` gives Stryker, which takes a mutant inside a range only
 * when it lies wholly within it). Stryker writes into the report every mutant it was not asked to
 * run as well, with the status it last had: stale in another shard's report. A mutant wholly in
 * one of the `excluded` lines (`unitExclusions` in scripts/mutation.mjs) is another shard's too:
 * this run left it out, as Ignored. A line split into node units (`owned`, from `unitOwnedNodes`)
 * is shared by several shards: a mutant on it counts only when it lies wholly within a node this
 * shard owns, so a sibling's ancestor, which `excludedNodes` can never name (excluding it would
 * blank the owned child), is not this shard's result either.
 */
const within = (location, ranges) => ranges.some(([start, end]) => location.start.line >= start && location.end.line <= end);

/**
 * A Babel `loc` (what `excludedNodes`, `owned` and the `mutate` patterns carry: 1-based lines,
 * 0-based columns) in the base Stryker's results and reports use (`toSchemaLocation`: 1-based
 * columns), the same base for live results and for the serialized report.
 */
const schemaLocation = ({ start, end }) => ({
  start: { line: start.line, column: start.column + 1 },
  end: { line: end.line, column: end.column + 1 },
});

export function scopeReport(report, changes, excluded = {}, excludedNodes = {}, owned = {}) {
  const files = {};
  const before = (a, b) => a.line < b.line || (a.line === b.line && a.column <= b.column);
  const ownedBy = (location, { lines, nodes, others = [] }) => {
    if (!within(location, lines)) return true;
    const holds = (node) => before(node.start, location.start) && before(location.end, node.end);
    const inside = (outer, node) => before(outer.start, node.start) && before(node.end, outer.end);
    const owning = nodes.map(schemaLocation).filter(holds);
    const sibling = others.map(schemaLocation).filter(holds);
    // Innermost holder wins: an owned node counts unless a sibling's node lies within it and holds the result too.
    return owning.some((node) => !sibling.some((other) => inside(node, other) && !inside(other, node)));
  };
  for (const [path, file] of Object.entries(report.files ?? {})) {
    const ranges = changes[path] ?? [];
    const nodes = (excludedNodes[path] ?? []).map(schemaLocation);
    const mutants = file.mutants.filter(
      ({ location }) =>
        location &&
        within(location, ranges) &&
        !within(location, excluded[path] ?? []) &&
        (!owned[path] || ownedBy(location, owned[path])) &&
        !nodes.some(
          (node) =>
            location.start.line === node.start.line &&
            location.start.column === node.start.column &&
            location.end.line === node.end.line &&
            location.end.column === node.end.column,
        ),
    );
    if (mutants.length > 0) files[path] = { ...file, mutants };
  }
  return { ...report, files };
}

/** The outcomes that settle a mutant: a test failed or hung on it, none did, or it was left out. */
const settled = new Set(["Killed", "Timeout", "Survived", "NoCoverage", "Ignored"]);

/**
 * Whether a mutant's run ended without a verdict, as when its browser was lost. The runner says why it
 * calls a mutant timed out; a timeout without a reason is Stryker's own limit, which passes whether or
 * not a page had the mutant.
 */
export const isUnjudged = ({ status, statusReason }) => !settled.has(status) || (status === "Timeout" && !statusReason);

/** The report without its unjudged mutants: Stryker reuses every kept status, and the next run must judge these. */
export function dropUnjudged(report) {
  const files = Object.entries(report.files ?? {}).map(([path, file]) => [path, { ...file, mutants: file.mutants.filter((mutant) => !isUnjudged(mutant)) }]);
  return { ...report, files: Object.fromEntries(files.filter(([, file]) => file.mutants.length > 0)) };
}

const digest = (text) => createHash("sha256").update(text).digest("hex");

/** Each path's digest, leaving out a path that cannot be read. */
function digestsOf(paths, read) {
  const digests = {};
  for (const path of paths) {
    try {
      digests[path] = digest(read(path));
    } catch {
      // Gone: no digest, so it counts as changed next time.
    }
  }
  return digests;
}

/**
 * The report with each of `paths`' digest as this run found it (`ouroSources`), for
 * `pruneChangedFiles`: Stryker keeps a file's source only when it has mutants in the report.
 */
export function recordSources(report, paths, read = (path) => readFileSync(join(root, path), "utf8")) {
  return { ...report, ouroSources: digestsOf(paths, read) };
}

/**
 * The report with each path's test files' digests as this run found them (`ouroTests`: path to
 * test file to digest), for `pruneChangedFiles`: Stryker does not compare the test files its
 * mutants run against either.
 */
export function recordTests(report, paths, testsFor = testsOf, read = (path) => readFileSync(join(root, path), "utf8")) {
  return { ...report, ouroTests: Object.fromEntries(paths.map((path) => [path, digestsOf(testsFor(path), read)])) };
}

/**
 * The test files a runtime file's mutants run against: its own, then the wider ones (`testFilesFor`),
 * less a file a live whole-file quarantine keeps out of the run (`quarantined`). Results found
 * while a file was out then count it as added once its entry expires, so its tests judge them again.
 */
export function testsOf(path, quarantined = quarantinedFilesNow()) {
  const { own, wider } = testFilesFor([path]);
  const out = new Set(quarantined);
  return [...own, ...wider].filter((file) => !out.has(file));
}

/**
 * The kept report without the results of any file that changed since they were found, or that
 * imports, directly or through other local modules, a changed file of the pull request (`changed`,
 * or one recorded in `ouroSources`, which a revert to the base takes off the changed list) that
 * did: Stryker would reuse a Killed on a line a change left alone, and it compares only the mutated
 * file, not what that imports. A file's state then is its source in the report or its
 * digest in `ouroSources` (recordSources); a changed file with neither counts as changed.
 *
 * A mutated file's results also go when one of its test files (`testsFor`, by default `testsOf`)
 * changed, or was added or removed, since `ouroTests` recorded them (recordTests). A report with no
 * `ouroTests` predates that record, so its results are kept as before; a mutated file it does not
 * record counts as changed.
 */
export function pruneChangedFiles(
  report,
  { changed = [], read = (path) => readFileSync(join(root, path), "utf8"), exists = (path) => existsSync(join(root, path)), testsFor = testsOf } = {},
) {
  const files = report.files ?? {};
  const current = (path) => {
    try {
      return digest(read(path));
    } catch {
      return null;
    }
  };
  const testsChanged = (path) => {
    if (report.ouroTests === undefined) return false;
    const was = report.ouroTests[path];
    if (was === undefined) return true;
    const now = digestsOf(testsFor(path), read);
    const names = Object.keys(now);
    return names.length !== Object.keys(was).length || names.some((name) => was[name] !== now[name]);
  };
  const stored = (path) => (files[path]?.source !== undefined ? digest(files[path].source) : report.ouroSources?.[path]);
  // Every file with a recorded state too: one a push reverted to the base is no longer changed, but
  // its importers' results were found against the changed version.
  const checked = new Set([...Object.keys(files), ...changed, ...Object.keys(report.ouroSources ?? {})]);
  const stale = new Set([...checked].filter((path) => stored(path) === undefined || current(path) !== stored(path)));
  const reachesStale = (path) => {
    const seen = new Set([path]);
    const queue = [path];
    while (queue.length > 0) {
      const next = queue.shift();
      if (stale.has(next)) return true;
      let text;
      try {
        text = read(next);
      } catch {
        continue;
      }
      for (const stem of importsOf(next, text)) {
        const file = resolve(stem, exists);
        if (file && !seen.has(file)) {
          seen.add(file);
          queue.push(file);
        }
      }
    }
    return false;
  };
  return { ...report, files: Object.fromEntries(Object.entries(files).filter(([path]) => !reachesStale(path) && !testsChanged(path))) };
}

export function mergeReports(reports) {
  // A report with no test digests (ouroTests) is merged without them, as before they were recorded.
  const tests = reports.some((report) => report.ouroTests) ? Object.assign({}, ...reports.map((report) => report.ouroTests ?? {})) : undefined;
  const merged = { ...reports[0], files: {}, testFiles: {}, ouroSources: Object.assign({}, ...reports.map((report) => report.ouroSources ?? {})), ...(tests ? { ouroTests: tests } : {}) };
  const ids = new Map();
  const canonical = (file, name) => {
    const key = `${file}\0${name}`;
    if (!ids.has(key)) {
      ids.set(key, String(ids.size));
      (merged.testFiles[file] ??= { ...(reports.find((report) => report.testFiles?.[file])?.testFiles[file] ?? {}), tests: [] }).tests.push({ id: ids.get(key), name });
    }
    return ids.get(key);
  };
  for (const report of reports) {
    const local = new Map();
    for (const [file, { tests }] of Object.entries(report.testFiles ?? {})) {
      for (const test of tests) local.set(test.id, canonical(file, test.name));
    }
    const rename = (list) => list?.map((id) => local.get(id) ?? id);
    // A file's changed ranges can fall in different shards, so a file's mutants are the union of theirs.
    for (const [path, file] of Object.entries(report.files ?? {})) {
      const kept = merged.files[path]?.mutants ?? [];
      const mutants = file.mutants.map((mutant) => ({ ...mutant, ...(mutant.killedBy ? { killedBy: rename(mutant.killedBy) } : {}), ...(mutant.coveredBy ? { coveredBy: rename(mutant.coveredBy) } : {}) }));
      const fresh = new Set(mutants.map(mutantKey));
      const taken = new Set(mutants.map((mutant) => mutant.id));
      // The same mutant twice: a shard's report is cut to its own ranges (scopeReport), so this is
      // a report that was not; its copy may be a status carried over from an older run, and a
      // mutant no test failed on must not be hidden by one.
      const keep = new Map(kept.map((mutant) => [mutantKey(mutant), mutant]));
      for (const [index, mutant] of mutants.entries()) {
        const old = keep.get(mutantKey(mutant));
        if (old && undetected(old) && !undetected(mutant)) mutants[index] = { ...old, id: mutant.id };
      }
      const others = kept.filter((mutant) => !fresh.has(mutantKey(mutant)));
      for (const mutant of others) {
        let { id } = mutant;
        while (taken.has(id)) id = `${id}'`;
        taken.add(id);
        mutant.id = id;
      }
      merged.files[path] = { ...file, mutants: [...others, ...mutants] };
    }
  }
  return merged;
}

function main([command, ...args]) {
  if (command === "seconds") {
    const seconds = parseTestSeconds(readFileSync(args[0], "utf8"));
    writeFileSync(join(root, secondsFile), `${JSON.stringify(seconds, null, 2)}\n`);
    console.log(`${Object.keys(seconds).length} test files timed into ${secondsFile}.`);
    return 0;
  }
  if (command === "key") {
    const diff = spawnSync("git", ["diff", "--name-only", "-M", args[0] ?? "origin/main", "--", componentsDir, libDir], { cwd: root, encoding: "utf8" });
    if (diff.status !== 0) throw new Error(`git diff failed: ${diff.stderr}`);
    const changed = diff.stdout.split("\n").filter((path) => path && runtimeSource(path) && existsSync(join(root, path)));
    const { own, wider } = testFilesFor(changed);
    console.log(dependencyHash(dependencyFiles(changed, { tests: [...own, ...wider] })));
    return 0;
  }
  if (command === "merge") {
    const [out, ...inputs] = args;
    const reports = inputs.filter((path) => existsSync(path)).map((path) => JSON.parse(readFileSync(path, "utf8")));
    if (reports.length === 0) {
      console.log("No shard kept results: nothing to merge.");
      return 0;
    }
    writeFileSync(out, JSON.stringify(mergeReports(reports)));
    console.log(`Merged ${reports.length} shard report(s) into ${out}.`);
    return 0;
  }
  console.error("usage: cache.mjs seconds <vitest log> | key <base> | merge <out> <report>...");
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
