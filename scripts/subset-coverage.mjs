// An app that installs some components with their tests must reach 100% coverage of the
// files it installed: every file an add brings is one the installed tests cover. The first
// app to adopt the forms could not, because every helper in lib/ouro came with any
// component, and the tests of the helpers it never used belonged to components it had not
// installed.
//
//   node scripts/subset-coverage.mjs            checks each set below
//   node scripts/subset-coverage.mjs button     checks one set of items
//   node scripts/subset-coverage.mjs --list button
//   node scripts/subset-coverage.mjs --touching checkbox,checkbox-group
//                                               checks only the sets that install one of these
//                                               items (a pull request's reduced run in CI)
//   node scripts/subset-coverage.mjs [--touching <items>] --shard 2/6
//                                               checks every 6th of those sets, from the 2nd
//                                               (CI's subsets jobs share them out)
//
// For a set of components it reads registry.json as the shadcn CLI does: the install is the
// closure of each `<name>-tests` item. It runs only the test files in that closure, in the
// three browser projects, and measures coverage over only the runtime files in it, with the
// repository's 100% thresholds. A line that only another component's tests reach fails.
//
// Sets that install the same files share one run, and a set that installs all of another's files
// runs only the rest of its tests over the rest of its files (`coverageRuns`): coverage only grows
// with more tests, so the smaller set's 100% holds inside the larger one.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { balance, parseShard, readTimings } from "./shard.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The form controls an app builds a form from, with the form itself. */
export const formsSet = ["field", "fieldset", "text-field", "text-area", "checkbox", "checkbox-group", "radio-group", "switch", "form", "select", "native-select", "combobox"];

/** The sets CI checks: each alone, because a union can hide a line only another set's tests reach. */
export const sets = [["button"], ["dialog"], ["sheet"], formsSet, ["button", "dialog", "sheet", ...formsSet]];

const isTest = (path) => /\.test\.tsx?$/.test(path);
const isRuntime = (path) =>
  /\.tsx?$/.test(path) && !/\.d\.ts$|\.test\.tsx?$|\.test-d\.ts$|\.stories\.tsx$|\.spec\.ts$/.test(path) && !path.includes("/lib/ouro/testing/") && !path.includes("/e2e/");

/**
 * What installing `names` with their tests brings: the items in the closure of each
 * `<name>-tests`, the runtime files among their files (what coverage is measured over) and
 * the test files (what runs).
 */
export function subset(registry, names) {
  const byName = new Map(registry.items.map((item) => [item.name, item]));
  const items = new Set();
  const visit = (name) => {
    if (items.has(name)) return;
    const item = byName.get(name);
    if (!item) throw new Error(`registry.json has no ${name} item`);
    items.add(name);
    for (const dep of item.registryDependencies ?? []) visit(dep.split("/").at(-1).split("#")[0]);
  };
  for (const name of names) visit(`${name}-tests`);
  const files = [...items].flatMap((name) => (byName.get(name).files ?? []).map((file) => file.path));
  return { items: [...items].sort(), runtime: files.filter(isRuntime).sort(), tests: files.filter(isTest).sort() };
}

/**
 * The Vitest runs that prove `chosen`, each `{ sets, items, runtime, tests }`: one for every different install among them, less
 * the files of the largest other install it contains, whose own run already holds those to 100%. Every test of every set is
 * in a run, and a line that no test in its set's install reaches still fails one. `items` is the whole install, so a change
 * to any part of it selects the run.
 */
export function coverageRuns(registry, chosen = sets) {
  const installs = [];
  const same = (a, b) => a.length === b.length && a.every((path, position) => path === b[position]);
  for (const set of chosen) {
    const install = subset(registry, set);
    const twin = installs.find((other) => same(other.runtime, install.runtime) && same(other.tests, install.tests));
    if (twin) {
      twin.sets.push(set);
      twin.items = [...new Set([...twin.items, ...install.items])].sort();
    } else installs.push({ sets: [set], ...install });
  }
  const within = (a, b) => a.every((path) => b.includes(path));
  return installs.map((install) => {
    const [base] = installs
      .filter((other) => other !== install && within(other.runtime, install.runtime) && within(other.tests, install.tests))
      .sort((a, b) => b.tests.length - a.tests.length);
    if (!base) return install;
    const runtime = install.runtime.filter((path) => !base.runtime.includes(path));
    const tests = install.tests.filter((path) => !base.tests.includes(path));
    // With no test left Vitest would run every test, and with no file left it would measure every file: run the whole install.
    return runtime.length > 0 && tests.length > 0 ? { ...install, runtime, tests } : install;
  });
}

/** The runs whose install brings any of `items` (a pull request's selected components, scripts/test-impact.mjs). */
export const runsTouching = (runs, items) => runs.filter((run) => run.items.some((name) => items.includes(name)));

/** A run's key in scripts/shard-timings.json's `subset` times: the first set it proves. */
export const runKey = (run) => run.sets[0].join(",");

/**
 * The runs shard `index` (from 1) of `count` makes, each placed by its recorded time in a
 * longest-first split (CI's `subsets` jobs). A run with no time goes to every `count`th shard.
 */
export function shardRuns(chosen, { index, count }, times = readTimings("subset")) {
  const placed = balance(Object.keys(times), count, times);
  const known = new Set(Object.keys(times));
  const mine = new Set(placed[index - 1].keys);
  return chosen.filter((run, position) => (known.has(runKey(run)) ? mine.has(runKey(run)) : (position % count) + 1 === index));
}

/** The tabs the browser projects share in CI/sharded subset runs, two for each engine: vitest.config.ts's browserShard cap (#545), avoiding 9-10 concurrent renderers on 4-vCPU runners (#4739). */
export const SUBSET_MAX_WORKERS = 4;

/** Default CI step budget for StallReporter when running under ci.yml's 660 s watchdog (#4739). */
export const SUBSET_WATCHDOG_BUDGET_MS = 660_000;

/**
 * Vitest arguments for one subset coverage run. Sharded and CI runs cap the browser workers
 * (`--maxWorkers`), and CI runs attach `stall-reporter-default.mts` so a hung browser tab names
 * the test in flight before the 660 s watchdog kills the process group (#4739).
 */
export function vitestArgs(runtime, tests, { root: repoRoot = root, ci = false, shard = null } = {}) {
  return [
    "run",
    "--coverage",
    ...runtime.map((path) => `--coverage.include=${path}`),
    "--coverage.reporter=text",
    "--coverage.reportOnFailure",
    `--coverage.reportsDirectory=${join(repoRoot, ".tmp/subset-coverage")}`,
    "--project=ouro-chromium",
    "--project=ouro-webkit",
    "--project=ouro-touch",
    ...(shard !== null || ci ? [`--maxWorkers=${SUBSET_MAX_WORKERS}`] : []),
    ...(ci ? ["--reporter=default", `--reporter=${join(repoRoot, "scripts/stall-reporter-default.mts")}`] : []),
    ...tests,
  ];
}

/**
 * Environment for one subset Vitest run: tightens `OURO_CI_STEP_BUDGET_MS` to the smallest active
 * ceiling among an explicit step budget, `OURO_WATCHDOG_SECONDS`, and CI's default 660 s watchdog,
 * minus time already spent by earlier sets in the same shard.
 */
export function vitestEnv(baseEnv, elapsedMs = 0) {
  const positive = (raw) => {
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : Infinity;
  };
  const explicit = positive(baseEnv.OURO_CI_STEP_BUDGET_MS);
  const watchdog = positive(baseEnv.OURO_WATCHDOG_SECONDS) * 1000;
  const fallback = baseEnv.CI ? SUBSET_WATCHDOG_BUDGET_MS : Infinity;
  const budget = Math.min(explicit, watchdog, fallback);
  if (!Number.isFinite(budget)) return baseEnv;
  return { ...baseEnv, OURO_CI_STEP_BUDGET_MS: String(Math.max(1, Math.floor(budget - elapsedMs))) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const all = process.argv.slice(2);
  const shardAt = all.indexOf("--shard");
  const shard = shardAt >= 0 ? parseShard(all[shardAt + 1]) : null;
  const args = shardAt >= 0 ? all.filter((_, position) => position !== shardAt && position !== shardAt + 1) : all;
  const list = args[0] === "--list";
  const touching = args[0] === "--touching";
  const names = touching ? [] : args.filter((arg) => !arg.startsWith("--"));
  const registry = JSON.parse(readFileSync(join(root, "registry.json"), "utf8"));
  const items = touching ? (args[1] ?? "").split(",").filter(Boolean) : [];
  const runs = coverageRuns(registry, names.length > 0 ? [names] : sets);
  const every = touching ? runsTouching(runs, items) : runs;
  const chosen = shard ? shardRuns(every, shard) : every;
  const describe = (run) => run.sets.map((set) => set.join(", ")).join("; ");
  if (shard) console.log(`Shard ${shard.index}/${shard.count}: ${chosen.length} of ${every.length} run${every.length === 1 ? "" : "s"}${chosen.length > 0 ? `, for the sets ${chosen.map(describe).join("; ")}` : ""}.`);
  if (touching) console.log(chosen.length > 0 ? `Sets that install ${items.join(", ")}: ${chosen.map(describe).join("; ")}` : `No set here installs ${items.join(", ") || "any selected component"}; nothing to check.`);
  const times = {};
  const runStarted = Date.now();
  for (const run of chosen) {
    const { items, runtime, tests } = run;
    if (list) {
      console.log(JSON.stringify({ items, runtime, tests }, null, 2));
      continue;
    }
    const started = Date.now();
    console.log(`::group::Coverage of an install of ${describe(run)} with tests: ${runtime.length} files, ${tests.length} test files${names.length > 0 ? "" : " that no other run has"}`);
    const result = spawnSync(
      join(root, "node_modules/.bin/vitest"),
      vitestArgs(runtime, tests, { root, ci: Boolean(process.env.CI), shard }),
      { cwd: root, stdio: "inherit", env: vitestEnv(process.env, started - runStarted) },
    );
    console.log("::endgroup::");
    times[runKey(run)] = Date.now() - started;
    if (result.status !== 0) {
      console.log(`::error::An app that installs ${describe(run)} with tests does not reach 100% coverage of the installed files (or a test failed). Cover the line in the item's own tests.`);
      process.exit(result.status ?? 1);
    }
  }
  if (shard && !list && !touching && chosen.length > 0) {
    mkdirSync(join(root, ".tmp/timings"), { recursive: true });
    writeFileSync(join(root, ".tmp/timings", `subset-${shard.index}of${shard.count}.json`), `${JSON.stringify(times, null, 2)}\n`);
  }
  if (!list && chosen.length > 0) console.log("Each set's installed tests cover its installed files to 100%.");
}
