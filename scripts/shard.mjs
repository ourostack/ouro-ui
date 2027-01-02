// Timing-balanced shards for CI (.github/workflows/ci.yml). Each shard gets a share of the test files
// whose measured times add up to about the same as every other shard's: the longest file first, each
// to the shard with the least so far. The times are scripts/shard-timings.json, written from a CI
// run's timing reports (`refresh`); a file it does not know yet weighs the median of every time it holds.
//
//   node scripts/shard.mjs scripts <index>/<count>   the script test files of one shard, one per line
//   node scripts/shard.mjs e2e <index>/<count> [<path>...]
//                                                    the end-to-end spec files of one shard, of those
//                                                    that are a <path> or under one when any is given;
//                                                    a shard has the site's specs or the components',
//                                                    so it starts one server (e2eShards)
//   node scripts/shard.mjs install <index>/<count> <app>
//                                                    the shipped Vitest test files of one install
//                                                    shard, paths in the installed app <app>
//   node scripts/shard.mjs install-e2e <index>/<count> <app>
//                                                    the shipped end-to-end spec files of one install
//                                                    shard, paths in the installed app <app>
//   node scripts/shard.mjs plan <kind> <count>       every shard of a kind, with its weight
//   node scripts/shard.mjs refresh <dir>             rewrites scripts/shard-timings.json and
//                                                    test/story-costs.json from the timing reports
//                                                    under <dir> (any depth; several runs average)
//   node scripts/shard.mjs refresh <dir> --only <file>...
//                                                    changes only the named test files' times
//   node scripts/shard.mjs time <file>...            runs the named browser tests and end-to-end specs
//                                                    and writes how long each took to .tmp/timings/
//                                                    (.github/workflows/time-tests.yml)
//   node scripts/shard.mjs untimed [<branch>]        how to time the tests CI would fail for having no
//                                                    time, or nothing (scripts/pre-push.mjs)
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { quarantinedFilesNow } from "./quarantined-files.mjs";
import { storyCostsFile, writeStoryCosts } from "./story-costs.mjs";
import { fileURLToPath } from "node:url";
import { scriptTestFiles } from "./script-tests.mjs";
import { treeFiles } from "./tree.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const timingsFile = join(root, "scripts/shard-timings.json");

/**
 * The browser test files every shard runs, each over its own slice of the stories or pages it
 * iterates (test/slice.ts): alone, one of them took longer than a whole shard should
 * (scripts/vitest-shards.mts).
 */
export const slicedSuites = [
  "site/src/site.test.tsx",
  "test/controls.test.tsx",
  "test/controls.touch.test.tsx",
  "test/feel-chrome-craft.test.tsx",
  "test/feel-chrome.test.tsx",
  "test/feel-layers.test.tsx",
  "test/feel-modal-body.test.tsx",
  "test/first-frame.test.tsx",
  "test/feel-gesture.test.tsx",
  "test/stories.test.tsx",
  "test/feel-origin.test.tsx",
  "test/text-size.touch.test.tsx",
  "test/theme-tokens.test.tsx",
  "test/themes/cookbook-dark.test.ts",
  "test/themes/cookbook-light.test.ts",
  "test/themes/nova-check.test.tsx",
  "test/themes/nova-dark.test.ts",
  "test/themes/nova-light.test.ts",
  "test/themes/vega-dark.test.ts",
  "test/themes/vega-light.test.ts",
];

/** Whether a `<project> <path>` timing key (the project as Vitest names it, `ouro-chromium (chromium)`) is a sliced suite's. */
const isSliced = (key) => slicedSuites.some((suite) => key.endsWith(` ${suite}`));

/** `<index>/<count>`, as Vitest's and Playwright's --shard take it. */
export function parseShard(text) {
  const match = /^(\d+)\/(\d+)$/.exec(text ?? "");
  const shard = match && { index: Number(match[1]), count: Number(match[2]) };
  if (!shard || shard.count < 1 || shard.index < 1 || shard.index > shard.count) throw new Error(`A shard is <index>/<count> with 1 <= index <= count, not "${text}".`);
  return shard;
}

/** The measured times (ms) of one kind of test, by key, or {} when there are none. */
export function readTimings(kind, file = timingsFile) {
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8"))[kind] ?? {}) : {};
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length === 0 ? 1 : sorted[Math.floor(sorted.length / 2)];
};

/** How far (ms) above the lightest shard a shard may be and still take a key for its group's sake: spreading groups never costs more total weight than this. */
const groupSlack = 30_000;

/**
 * Splits `keys` into `count` shards whose weights add up as evenly as the longest-first greedy split
 * gets them: heaviest first (ties by key), each to the lightest shard so far (ties to the lowest
 * index). The same keys and times give the same shards on every machine.
 *
 * With `groupOf`, each group's keys are spread as evenly as the shards allow too: a key goes to the
 * shard with the least of its group so far among those within `groupSlack` of the lightest, then the least in all (ties to the lowest index). Vitest
 * runs its projects side by side, each in its own browser, so a shard takes about as long as its
 * heaviest project, not the sum of them: a shard with twice another's WebKit files ran longest (run
 * 39773408723), and one with the heaviest touch files ran them slowest (run 39776130394).
 */
export function balance(keys, count, timings, groupOf) {
  const fallback = median(Object.values(timings).filter((value) => typeof value === "number"));
  const weightOf = (key) => (typeof timings[key] === "number" ? timings[key] : fallback);
  const shards = Array.from({ length: count }, () => ({ keys: [], weight: 0, groups: new Map() }));
  const ordered = [...new Set(keys)].sort((a, b) => weightOf(b) - weightOf(a) || (a < b ? -1 : a > b ? 1 : 0));
  for (const key of ordered) {
    const group = groupOf?.(key);
    const of = (shard) => shard.groups.get(group) ?? 0;
    const floor = Math.min(...shards.map((shard) => shard.weight));
    const near = groupOf ? shards.filter((shard) => shard.weight <= floor + groupSlack) : shards;
    const lightest = near.reduce((best, shard) => (of(shard) < of(best) || (of(shard) === of(best) && shard.weight < best.weight) ? shard : best), near[0]);
    lightest.keys.push(key);
    lightest.weight += weightOf(key);
    lightest.groups.set(group, of(lightest) + weightOf(key));
  }
  for (const shard of shards) delete shard.groups;
  for (const shard of shards) shard.keys.sort();
  return shards;
}

/** The keys shard `index` (from 1) of `count` runs, each group spread across the shards with `groupOf` (balance). */
export const shardKeys = (keys, { index, count }, timings, groupOf) => balance(keys, count, timings, groupOf)[index - 1].keys;

/**
 * The browser shards: the test files (but not the sliced suites, which every shard runs), weighed
 * by their recorded times, in one longest-first split. `extra` are files with no recorded time,
 * each added to the lightest shard at the median. The installed-subset checks
 * (scripts/subset-coverage.mjs) run in their own jobs and take no part in this split.
 */
export function browserBalance(count, extra = [], file = timingsFile) {
  const vitest = readTimings("vitest", file);
  const timings = vitest;
  const shards = balance(Object.keys(vitest).filter((key) => !isSliced(key)), count, timings, projectOf);
  apartFromWindowing(shards, timings);
  const fallback = median(Object.values(timings).filter((value) => typeof value === "number"));
  for (const key of [...new Set(extra)].filter((key) => !(key in timings)).sort()) {
    const lightest = shards.reduce((best, shard) => (shard.weight < best.weight ? shard : best), shards[0]);
    lightest.keys.push(key);
    lightest.weight += fallback;
  }
  return shards;
}

const isWindowing = (key) => key.includes(".windowing.test");
const isHeavySite = (timings) => (key) => key.startsWith("site ") && timings[key] > 60_000;

/**
 * A windowing test reads frames and times out on a loaded runner, so no shard runs one beside a site suite over a minute:
 * the suite swaps places with the closest-timed file of a shard that has no windowing test.
 */
function apartFromWindowing(shards, timings) {
  const heavy = isHeavySite(timings);
  for (const shard of shards) {
    if (!shard.keys.some(isWindowing)) continue;
    for (const suite of shard.keys.filter(heavy)) {
      const others = shards.filter((other) => other !== shard && !other.keys.some(isWindowing));
      const candidates = others.flatMap((other) => other.keys.filter((key) => !heavy(key) && !isWindowing(key)).map((key) => ({ other, key })));
      const pick = candidates.sort((a, b) => Math.abs(timings[a.key] - timings[suite]) - Math.abs(timings[b.key] - timings[suite]))[0];
      if (!pick || Math.abs(timings[pick.key] - timings[suite]) > 10_000) continue;
      shard.keys.splice(shard.keys.indexOf(suite), 1, pick.key);
      pick.other.keys.splice(pick.other.keys.indexOf(pick.key), 1, suite);
      shard.weight += timings[pick.key] - timings[suite];
      pick.other.weight += timings[suite] - timings[pick.key];
    }
  }
  for (const shard of shards) shard.keys.sort();
}

/** A Vitest timing key's project, as Vitest names it: `ouro-touch (chromium)` of `ouro-touch (chromium) <path>`. */
export const projectOf = (key) => key.slice(0, key.indexOf(") ") + 1);

/** The modules `file` (relative to `rootDir`) imports for their runtime, not for types only: the specifiers. */
const runtimeImports = (file, rootDir) => {
  const source = readFileSync(join(rootDir, file), "utf8");
  return [
    ...source.matchAll(/^import (?!type )[^;]*?from ["']([^"']+)["'];/gms),
    ...source.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g),
  ].map((match) => match[1]);
};

/**
 * Whether the script test `file` drives a browser: it, or a module of this repository it imports
 * at any depth, imports Playwright's runtime ("playwright"), as the agent usability scorer does.
 * Those run in Playwright's image (CI's scripts-browser job); the other script tests need no browser.
 */
export function drivesBrowser(file, rootDir = root, seen = new Set()) {
  if (seen.has(file)) return false;
  seen.add(file);
  return runtimeImports(file, rootDir).some((spec) => {
    if (spec === "playwright" || spec === "playwright-core") return true;
    if (!spec.startsWith(".")) return false;
    const next = join(dirname(file), spec).split("\\").join("/");
    return existsSync(join(rootDir, next)) && drivesBrowser(next, rootDir, seen);
  });
}

/** Every file under `dir`, at any depth. */
const filesUnder = (dir) => readdirSync(dir, { recursive: true }).map(String).map((file) => join(dir, file));

/**
 * An install shard's Vitest JSON report (scripts/install-test.sh) as the time each shipped file took
 * in the app, `src/<path>` to milliseconds, summed over the Vitest projects that ran it.
 */
export function installVitestTimes(report) {
  const times = {};
  for (const { name, startTime, endTime } of report.testResults ?? []) {
    const at = name.split("\\").join("/").lastIndexOf("/src/");
    if (at < 0 || typeof startTime !== "number" || typeof endTime !== "number") continue;
    const key = name.split("\\").join("/").slice(at + 1);
    times[key] = (times[key] ?? 0) + Math.max(0, endTime - startTime);
  }
  return times;
}

/**
 * An install shard's Playwright JSON report as the time each shipped spec took in the app,
 * `e2e/ouro/<file>` to milliseconds, summed over its tests and browsers.
 */
export function installPlaywrightTimes(report) {
  const times = {};
  const total = (suite) => [...(suite.specs ?? []).flatMap((spec) => spec.tests ?? []).flatMap((test) => test.results ?? []).map((result) => result.duration ?? 0), ...(suite.suites ?? []).map(total)].reduce((sum, ms) => sum + ms, 0);
  for (const suite of report.suites ?? []) {
    const file = /(?:^|\/)(ouro\/[^/]+\.spec\.ts)$/.exec(suite.file ?? "")?.[1];
    if (file) times[`e2e/${file}`] = (times[`e2e/${file}`] ?? 0) + total(suite);
  }
  return times;
}

/**
 * The times in the timing reports under `dir`: each `vitest-*.json` maps `<project> <file>`, and each
 * `scripts-*.json` and `e2e-*.json` maps `<file>`, to milliseconds. A key two reports both hold keeps
 * the longer time. An install shard's `install-vitest*.json` and `install-playwright*.json` (Vitest's
 * and Playwright's own JSON reports) give the `install` times: how long each shipped file and spec took
 * in an installed app.
 */
export function collectTimings(dir) {
  const timings = { vitest: {}, scripts: {}, e2e: {}, subset: {}, install: {} };
  for (const file of filesUnder(dir).sort()) {
    const report = /(?:^|\/)install-(vitest|playwright)[^/]*\.json$/.exec(file)?.[1];
    if (report) {
      const times = (report === "vitest" ? installVitestTimes : installPlaywrightTimes)(JSON.parse(readFileSync(file, "utf8")));
      for (const [key, ms] of Object.entries(times)) timings.install[key] = Math.max(timings.install[key] ?? 0, Math.round(ms));
      continue;
    }
    const kind = /(?:^|\/)(vitest|scripts|e2e|subset)-[^/]*\.json$/.exec(file)?.[1];
    if (!kind) continue;
    for (const [key, ms] of Object.entries(JSON.parse(readFileSync(file, "utf8")))) timings[kind][key] = Math.max(timings[kind][key] ?? 0, Math.round(ms));
  }
  return timings;
}

/**
 * The end-to-end spec files `pnpm test:e2e` runs (playwright.config.ts): the shipped specs under
 * registry/ouro/e2e and the site's under site/e2e, without the screen-reader and latency specs,
 * which run on their own, and the probes (registry/ouro/e2e/probes, playwright.probes.config.ts).
 */
export function e2eFiles(rootDir = root) {
  const specs = (dir) => (existsSync(join(rootDir, dir)) ? treeFiles(join(rootDir, dir)).map((file) => `${dir}/${file}`) : []);
  return [...specs("registry/ouro/e2e"), ...specs("site/e2e")].filter((file) => file.endsWith(".spec.ts") && !/\.(sr|latency)\.spec\.ts$/.test(file) && !/\/probes\//.test(file) && !SWEEP.test(file)).sort();
}

const SWEEP = /^site\/e2e\/(sameness|states)-[\w-]+\.spec\.ts$/;

/**
 * The sweep specs (cross-page sameness and state sweeps), which run in their own shards beside the e2e ones. With an
 * `engine`, those that sweep in it: a sameness spec names its one engine, and a state sweep runs in both.
 */
export function sweepFiles(rootDir = root, engine = undefined) {
  if (engine !== undefined && !["chromium", "webkit"].includes(engine)) throw new Error(`No sweep runs in ${engine}: name chromium or webkit.`);
  const dir = join(rootDir, "site/e2e");
  return existsSync(dir) ? treeFiles(dir).map((file) => `site/e2e/${file}`).filter((file) => SWEEP.test(file) && (engine === undefined || !/\/sameness-/.test(file) || file.includes(`-${engine}`))).sort() : [];
}

/**
 * What a shard waits for before its first spec (ms), by the server its specs need (scripts/playwright-servers.mjs):
 * about 27 s for Storybook and 80 s to build the site, one after the other when it needs both (run 53258673132).
 * Counted twice, because a spec's recorded time is shared by a shard's two workers and this wait is not.
 */
const serverWait = { components: 2 * 27_000, site: 2 * 80_000 };
const isSiteSpec = (file) => file.startsWith("site/e2e/");

/**
 * The end-to-end shards of `files`: each has the site's specs or the components', so it starts one server and not both,
 * with the shards divided between the two kinds so that the longest ends soonest, its server's start included. When a
 * split that mixes them ends sooner, as with one shard or a handful of specs, that one.
 */
export function e2eShards(files, count, timings) {
  const site = files.filter(isSiteSpec);
  const components = files.filter((file) => !isSiteSpec(file));
  const longest = (shards) => Math.max(...shards.map(({ keys, weight }) => weight + (keys.some(isSiteSpec) ? serverWait.site : 0) + (keys.some((key) => !isSiteSpec(key)) ? serverWait.components : 0)));
  const apart = Array.from({ length: count - 1 }, (_, index) => [...balance(site, index + 1, timings), ...balance(components, count - index - 1, timings)]);
  return [balance(files, count, timings), ...apart].reduce((best, shards) => (longest(shards) < longest(best) ? shards : best));
}

/** The test file a timing key names: a `vitest` key's path after its project, and any other kind's whole key. */
const fileOf = (kind, key) => (kind === "vitest" ? key.slice(projectOf(key).length + 1) : key);

/**
 * `previous` (every kind's times) with the times of `files` alone replaced by the ones in `found`, for a
 * new test file whose run timed nothing else. Throws when `found` has no time for one of them, or when one
 * is a sliced suite, whose recorded time is one shard's slice and not the whole file's. Every other line
 * stays where it is, so two pull requests that each add a test rarely conflict.
 */
export function mergeTimings(previous, found, files) {
  if (files.length === 0) throw new Error("--only needs the test files whose times to add.");
  const sliced = files.filter((file) => slicedSuites.includes(file));
  if (sliced.length > 0) throw new Error(`Every shard runs a slice of ${sliced.join(", ")}, so only a whole CI run can time it.`);
  const next = Object.fromEntries(Object.entries(previous).map(([kind, times]) => [kind, { ...times }]));
  for (const file of files) {
    const kinds = ["vitest", "e2e"].filter((kind) => Object.keys(found[kind]).some((key) => fileOf(kind, key) === file));
    if (kinds.length === 0) throw new Error(`The timing reports have no time for ${file}.`);
    for (const kind of kinds) {
      const entries = Object.entries(next[kind] ?? {}).filter(([key]) => fileOf(kind, key) !== file);
      for (const [key, ms] of Object.entries(found[kind]).filter(([key]) => fileOf(kind, key) === file)) {
        const after = entries.findIndex(([other]) => other > key);
        entries.splice(after === -1 ? entries.length : after, 0, [key, ms]);
      }
      next[kind] = Object.fromEntries(entries);
    }
  }
  return next;
}

/** How to add the times of test files that have none, for the pull request's `branch`, whose own CI run stops before it could time them (#7512). */
export const howToTime = (files, branch = "<branch>") => {
  const list = files.join(" ");
  return `time them on the pushed branch, with main merged in: gh workflow run time-tests.yml --ref ${branch} -f files="${list}"; when that run ends, gh run download <run id> -n timings -D .tmp/new-timings-<run id> && node scripts/shard.mjs refresh .tmp/new-timings-<run id> --only ${list}`;
};

/** The shared browser tests (not a component's own, which are small) that run whole in one shard and have no recorded time. */
export function untimedSharedTests(rootDir = root) {
  const measured = new Set(Object.keys(readTimings("vitest", join(rootDir, "scripts/shard-timings.json"))).map((key) => fileOf("vitest", key)));
  return ["test", "site/src", "site/test"].flatMap((dir) => (existsSync(join(rootDir, dir)) ? treeFiles(join(rootDir, dir)).map((path) => `${dir}/${path}`) : []))
    .filter((path) => /\.test\.tsx?$/.test(path) && !/^test\/(?:conformance|paint)\/|\.visual\.test\./.test(path) && !measured.has(path) && !slicedSuites.includes(path));
}

/** The end-to-end specs that have no recorded time. */
export function untimedSpecs(rootDir = root) {
  const timings = readTimings("e2e", join(rootDir, "scripts/shard-timings.json"));
  return e2eFiles(rootDir).filter((path) => !(path in timings));
}

/**
 * The commands that time `files` as CI's shards do: browser tests with coverage in one Vitest shard, whose
 * reporter writes their times, and end-to-end specs with Playwright's timings reporter. Throws on a path
 * that is neither, before anything runs.
 */
export function timeCommands(files, rootDir = root) {
  if (files.length === 0) throw new Error("Name the test files to time.");
  const specs = new Set([...e2eFiles(rootDir), ...sweepFiles(rootDir)]);
  const e2e = files.filter((file) => specs.has(file));
  const vitest = files.filter((file) => !specs.has(file));
  const tests = new Set(["registry/ouro", "site/src", "site/test", "test"].flatMap((dir) => (existsSync(join(rootDir, dir)) ? treeFiles(join(rootDir, dir)).map((file) => `${dir}/${file}`) : [])).filter((file) => /\.test\.tsx?$/.test(file) && !/^test\/(?:conformance|paint)\/|\.visual\.test\./.test(file) && !slicedSuites.includes(file)));
  const unknown = vitest.filter((file) => !tests.has(file));
  if (unknown.length > 0) throw new Error(`Not a browser test or end-to-end spec that runs whole in one shard: ${unknown.join(", ")}`);
  return [
    ...(vitest.length > 0 ? [{ args: ["exec", "vitest", "run", "--coverage", "--shard=1/1", ...vitest], env: {} }] : []),
    ...(e2e.length > 0 ? [{ args: ["test:e2e", ...e2e], env: { CI: "true", OURO_E2E_TIMINGS: ".tmp/timings/e2e-1of1.json" } }] : []),
  ];
}

/**
 * The `files` that are one of `paths` or under one of them (a path ending in / or not), in their order:
 * a reduced run's selected specs (scripts/test-impact.mjs e2e), split by measured time as a full
 * run's are.
 */
export function filesWithin(files, paths) {
  const wanted = paths.map((path) => path.replace(/\/+$/, ""));
  return files.filter((file) => wanted.some((path) => file === path || file.startsWith(`${path}/`)));
}

/**
 * The Vitest test files an installed app runs from Ouro UI's shipped tests: under src/, in an ouro
 * folder, named *.test.ts or *.test.tsx (as ouroTestProjects includes them), visual tests left out.
 * Paths are relative to the app.
 */
export function installFiles(app, quarantined = quarantinedFilesNow()) {
  if (!existsSync(join(app, "src"))) return [];
  const apart = quarantined.map((file) => file.replace(/^registry\/ouro\//, "src/"));
  return filesUnder(join(app, "src"))
    .map((file) => relative(app, file).split("\\").join("/"))
    .filter((file) => /(^|\/)ouro\/.*\.test\.tsx?$/.test(file) && !/\.visual\.test\.tsx?$/.test(file) && !apart.includes(file))
    .sort();
}

/** The end-to-end specs an installed app has from Ouro UI (e2e/ouro/*.spec.ts), relative to the app. */
export function installSpecs(app) {
  const dir = join(app, "e2e/ouro");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith(".spec.ts"))
    .map((file) => `e2e/ouro/${file}`)
    .sort();
}

/**
 * One install shard's share of an app's shipped Vitest `files` (`src/...`) and `specs`
 * (`e2e/ouro/...`), in one split by the time each took here: an app's `src/<path>` is this
 * repository's `registry/ouro/<path>`, summed over the Vitest projects that ran it, and its
 * `e2e/ouro/<file>` is `registry/ouro/e2e/ouro/<file>`, in both browsers. A shard runs its files and
 * then its specs, so it takes their sum: split apart, the heaviest of each went to shard 1 together
 * (message-list's windowing test and spec, #3852's run 46131416147). Each kind is spread across the
 * shards too (balance's `groupOf`), so every shard gets some of both. Once install shards have reported
 * (the `install` times), the split uses those instead: this repository's own times are taken under
 * coverage, beside other projects, and don't carry over to the app file by file.
 */
export function installShare(files, specs, shard, vitest = readTimings("vitest"), e2e = readTimings("e2e"), install = readTimings("install")) {
  const isSpec = new Set(specs);
  if (Object.keys(install).length > 0) {
    const keys = shardKeys([...files, ...specs], shard, install, (key) => isSpec.has(key));
    return { files: keys.filter((key) => !isSpec.has(key)), specs: keys.filter((key) => isSpec.has(key)) };
  }
  const weights = {};
  for (const [key, ms] of Object.entries(vitest)) {
    const path = /^.+? \(\w+\) registry\/ouro\/(.+)$/.exec(key)?.[1];
    if (path) weights[`src/${path}`] = (weights[`src/${path}`] ?? 0) + ms;
  }
  for (const [key, ms] of Object.entries(e2e)) if (key.startsWith("registry/ouro/e2e/ouro/")) weights[key.slice("registry/ouro/".length)] = ms;
  const keys = shardKeys([...files, ...specs], shard, weights, (key) => isSpec.has(key));
  return { files: keys.filter((key) => !isSpec.has(key)), specs: keys.filter((key) => isSpec.has(key)) };
}

/** Splits optional `--files ... --specs ...` arguments for a reduced install shard, or returns null for a full run. */
export function parseInstallFilters(args) {
  if (args.length === 0) return null;
  const files = [];
  const specs = [];
  let mode = null;
  for (const arg of args) {
    if (arg === "--files") {
      mode = "files";
      continue;
    }
    if (arg === "--specs") {
      mode = "specs";
      continue;
    }
    if (mode === "files") files.push(arg.startsWith("src/") ? arg : `src/${arg}`);
    else if (mode === "specs") specs.push(arg);
  }
  return { files, specs };
}

const sortedObject = (object) => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : 1)));

/** Script tests that run as their own CI jobs, in pieces (scripts/check-node-coverage.mjs), so no scripts-browser shard runs them. */
export const ownJobs = ["scripts/check.test.mjs"];

/** Tests whose import graph includes an optional browser loader that they never call. */
export const browserlessScriptTests = ["scripts/adoption/ledger.test.mjs"];

function main([command, ...args]) {
  if (command === "scripts-browser") {
    const files = scriptTestFiles().filter((file) => drivesBrowser(file) && !browserlessScriptTests.includes(file) && !ownJobs.includes(file));
    console.log((args[0] ? shardKeys(files, parseShard(args[0]), readTimings("scripts")) : files).join("\n"));
    return 0;
  }
  if (command === "scripts") {
    const files = scriptTestFiles().filter((file) => browserlessScriptTests.includes(file) || !drivesBrowser(file));
    console.log(shardKeys(files, parseShard(args[0]), readTimings("scripts")).join("\n"));
    return 0;
  }
  if (command === "e2e") {
    const files = args.length > 1 ? filesWithin(e2eFiles(), args.slice(1)) : e2eFiles();
    const { index, count } = parseShard(args[0]);
    console.log(e2eShards(files, count, readTimings("e2e"))[index - 1].keys.join("\n"));
    return 0;
  }
  if (command === "sweeps") {
    console.log(shardKeys(sweepFiles(root, args[1]), parseShard(args[0]), readTimings("e2e")).join("\n"));
    return 0;
  }
  if (command === "install-e2e" || command === "install") {
    const app = args[1] ?? ".";
    const filters = parseInstallFilters(args.slice(2));
    const files = filters ? (filters.files.length > 0 ? filesWithin(installFiles(app), filters.files) : []) : installFiles(app);
    const specs = filters ? (filters.specs.length > 0 ? filesWithin(installSpecs(app), filters.specs) : []) : installSpecs(app);
    const share = installShare(files, specs, parseShard(args[0]));
    console.log((command === "install" ? share.files : share.specs).join("\n"));
    return 0;
  }
  if (command === "plan") {
    const [kind, count] = args;
    const timings = readTimings(kind);
    const keys = kind === "scripts" ? scriptTestFiles() : kind === "e2e" ? [...e2eFiles(), ...sweepFiles()] : Object.keys(timings).filter((key) => !isSliced(key));
    // Every browser shard also runs its slice of each sliced suite; a shard's report holds its slice's time.
    const sliced = kind === "vitest" ? Object.keys(timings).filter(isSliced).reduce((sum, key) => sum + timings[key], 0) : 0;
    for (const [position, shard] of balance(keys, Number(count), timings).entries()) console.log(`${position + 1}/${count}: ${((shard.weight + sliced) / 1000).toFixed(0)} s of test files, ${shard.keys.length} files${sliced ? " and a slice of each sliced suite" : ""}`);
    return 0;
  }
  if (command === "untimed") {
    const files = [...untimedSharedTests(), ...untimedSpecs()];
    if (files.length > 0) console.log(`CI will fail this branch, because scripts/shard-timings.json has no time for ${files.join(", ")}. The push goes ahead. Slice a test that iterates the stories or pages (slicedSuites, test/slice.ts), or ${howToTime(files, args[0])}`);
    return 0;
  }
  if (command === "time") {
    // One argument may hold several paths, as the workflow's input does.
    const files = args.join(" ").split(/[\s,]+/).filter(Boolean);
    const dir = join(root, ".tmp/timings");
    const commands = timeCommands(files);
    rmSync(dir, { recursive: true, force: true });
    for (const { args: command, env } of commands) {
      const { status } = spawnSync("pnpm", command, { cwd: root, env: { ...process.env, ...env }, stdio: "inherit" });
      if (status !== 0) return status ?? 1;
    }
    mergeTimings({}, collectTimings(dir), files);
    return 0;
  }
  if (command === "refresh") {
    const [, only, ...files] = args;
    if (only !== undefined && only !== "--only") throw new Error(`Unknown argument ${only}: refresh <dir> [--only <file>...]`);
    const found = collectTimings(args[0]);
    const counts = Object.entries(found).map(([kind, times]) => `${Object.keys(times).length} ${kind}`);
    if (Object.values(found).every((times) => Object.keys(times).length === 0)) {
      console.error(`No timing reports under ${args[0]}: download a CI run's timings-* artifacts there first.`);
      return 1;
    }
    const previous = existsSync(timingsFile) ? JSON.parse(readFileSync(timingsFile, "utf8")) : {};
    if (only) {
      const merged = mergeTimings(previous, found, files);
      writeFileSync(timingsFile, `${JSON.stringify(merged, null, 2)}\n`);
      console.log(`Wrote ${relative(root, timingsFile)}: the times of ${files.join(", ")}.`);
      return 0;
    }
    const next = Object.fromEntries(["vitest", "scripts", "e2e", "subset", "install"].map((kind) => [kind, sortedObject(Object.keys(found[kind]).length > 0 ? found[kind] : (previous[kind] ?? {}))]));
    writeFileSync(timingsFile, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`Wrote ${relative(root, timingsFile)}: ${counts.join(", ")} timings.`);
    const items = writeStoryCosts(args[0]);
    if (items > 0) console.log(`Wrote ${relative(root, storyCostsFile)}: ${items} story and page costs.`);
    return 0;
  }
  console.error("Usage: node scripts/shard.mjs scripts <index>/<count> | scripts-browser [<index>/<count>] | e2e <index>/<count> [<path>...] | install <index>/<count> <app> | install-e2e <index>/<count> <app> | plan <kind> <count> | refresh <dir> [--only <file>...] | time <file>... | untimed [<branch>]");
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
