// Which tests a change can affect, for CI's pull request runs (.github/workflows/ci.yml). A pull
// request runs the tests of the components it changed and of every component that imports them;
// main, the merge queue, dispatched runs (how release.yml runs CI on its release branch) and
// release branches always run everything, and so does any change this cannot map to components.
//
//   node scripts/test-impact.mjs plan <base> <head>   the plan job: prints the plan and writes
//                                                     `full`, `components` and `rendered` to
//                                                     $GITHUB_OUTPUT
//   node scripts/test-impact.mjs vitest <components> --shard <index>/<count>
//                                                     a browser test shard: its share of the
//                                                     browser tests of those components
//                                                     (see runBrowserShard)
//   node scripts/test-impact.mjs coverage <dir> <components> --shards <count>
//                                                     the coverage job: whether the shards'
//                                                     merged coverage stands, or the full suite
//                                                     must decide (see decideReducedRun)
//   node scripts/test-impact.mjs e2e <components>     the e2e job's Playwright arguments
//   node scripts/test-impact.mjs stories <components> OURO_STORIES for the themes job
//
// <components> is the plan's comma-separated list of component stems (item names), maybe empty.
import { spawn as spawnChild, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import * as ts from "./ts71.mts";
import { classify } from "./ci-paths.mjs";
import { treeFiles } from "./tree.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const componentsDir = "registry/ouro/components/ouro/";
const e2eDir = "registry/ouro/e2e/ouro/";

/** Paths whose change runs everything, with the reason the plan prints. */
const everything = [
  [/^registry\/ouro\/theme\//, "the theme every component reads"],
  [/^registry\/ouro\/lib\/(?!ouro\/[^/]+\.tsx?$)/, "a shared helper or the test kit"],
  [/^registry\/ouro\/e2e\/(?!ouro\/[\w-]+\.spec\.ts$)/, "the shared end-to-end setup"],
  [/^scripts\//, "a generator or check"],
  [/^test\//, "the shared test setup, fixtures and matrices"],
  [/^vitest[^/]*\.config\.[cm]?[jt]s$/, "the Vitest configuration"],
  [/^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/, "the dependencies"],
  [/^\.github\//, "a workflow"],
  // test/text-size.touch.test.tsx reads it with every demo.
  [/^site\/src\/styles\.css$/, "the site's stylesheet, which the text-size scan reads with every demo"],
];

/**
 * Universal helpers under registry/ouro/lib/ouro/ (imported across nearly every component or holding
 * page-wide provider, logging or theme state): always fail closed to a full run.
 */
const universalLib = new Set([
  "registry/ouro/lib/ouro/class-name-check.ts",
  "registry/ouro/lib/ouro/cn.ts",
  "registry/ouro/lib/ouro/dev.ts",
  "registry/ouro/lib/ouro/ouro-provider.tsx",
  "registry/ouro/lib/ouro/tones.ts",
  "registry/ouro/lib/ouro/use-dev-messages.ts",
]);

/** A direct TypeScript source or test file under registry/ouro/lib/ouro/ (not .d.ts, .mjs or testing/). */
const libSource = /^registry\/ouro\/lib\/ouro\/[^/]+\.tsx?$/;

const demosDir = "site/src/docs/demos/";

/**
 * Files each component adds outside its folder, named after it, which no other component's tests read: its agent
 * snippets, which scripts/agent-types.test.mjs (every run's script tests) and test/agent-types.test.tsx (in every
 * reduced run, with all of test/) check, and its Next.js server section, which the install jobs check in full on
 * every run. A new component adds both, so mapping them by name keeps its pull request a reduced run.
 */
const agentSnippets = /^scripts\/fixtures\/agent-types\/([\w-]+)\.(?:cases\.ts|snippets\.tsx)$/;
const nextSection = /^test\/install-fixture-next\/src\/app\/sections\/([\w-]+)\.tsx$/;

/**
 * Paths no component's tests read: prose and generated files, which `pnpm run docs --check`,
 * `pnpm registry --check`, the links check and the install jobs check in full on every run, and
 * the site, whose tests (the Vitest `site` project and the site's end-to-end specs) every
 * reduced run includes.
 */
const noComponent = [
  [/^[^/]+\.md$/, "prose"],
  [/^docs\//, "the generated docs and the guides"],
  [/^changes\/[^/]+\.md$/, "a change fragment"],
  [/^ceiling-raises\/[^/]+\.md$/, "a ceiling raise"],
  [/^registry\.json$/, "the generated registry"],
  [/^site\//, "the site, whose tests every run includes"],
  [/^feel\//, "Ouro Feel, which its own workflow runs (feel.yml)"],
];

/** Every component folder with its component stems, from each folder's component.json. */
function readFolders(root) {
  const dir = join(root, componentsDir);
  const folders = new Map();
  for (const folder of readdirSync(dir).sort()) {
    const manifest = join(dir, folder, "component.json");
    if (existsSync(manifest)) folders.set(folder, JSON.parse(readFileSync(manifest, "utf8")).components);
  }
  return folders;
}

/** A component's tests, type tests, stories and specs: files that ship in its `-tests` item, not in the component. */
const devFile = /\.test\.tsx?$|\.test-d\.ts$|\.stories\.tsx$|\.spec\.ts$/;

/** A component's type test: only tsc reads it, in `pnpm typecheck`, which every run runs in full. */
const typeTest = /\.test-d\.ts$/;

/** A component's test: it runs that folder's tests, and no story renders it. */
const unitTest = /\.test\.tsx?$/;

/** A docs demo, named after its component: test/text-size.touch.test.tsx scans it with the component's stories. */
const demo = /^site\/src\/docs\/demos\/(?:.*\/)?([\w-]+)\.demo\.tsx$/;

/** Every docs demo, as a repository path. */
const demoFiles = (root) =>
  (existsSync(join(root, demosDir)) ? treeFiles(join(root, demosDir)) : [])
    .filter((file) => file.endsWith(".demo.tsx"))
    .map((file) => `${demosDir}${file}`);

/**
 * Each component folder's imports of other component folders, from the TypeScript source of every
 * file in it: `runtime` through the component's own files, `all` through any file, its tests,
 * stories and docs demo (site/src/docs/demos/<stem>.demo.tsx) included.
 */
function importGraph(root, folders) {
  const graph = new Map();
  const demos = new Map();
  for (const file of demoFiles(root)) {
    const folder = folderOf(folders, demo.exec(file)[1]);
    if (folder) demos.set(folder, [...(demos.get(folder) ?? []), file]);
  }
  for (const folder of folders.keys()) {
    const runtime = new Set();
    const all = new Set();
    const base = join(root, componentsDir, folder);
    const files = treeFiles(base)
      .filter((file) => /\.(ts|tsx|mts)$/.test(file))
      .map((file) => ({ path: join(base, file), dev: devFile.test(file) }));
    for (const file of demos.get(folder) ?? []) files.push({ path: join(root, file), dev: true });
    for (const { path, dev } of files) {
      for (const fileName of ts.importedFiles(path, readFileSync(path, "utf8"))) {
        const target = fileName.startsWith("@/") ? join(root, fileName.slice(2)) : fileName.startsWith(".") ? resolve(dirname(path), fileName) : null;
        if (!target) continue;
        const inside = relative(join(root, componentsDir), target).split(/[\\/]/);
        if (!inside[0] || inside[0] === ".." || inside[0] === folder || !folders.has(inside[0])) continue;
        all.add(inside[0]);
        if (!dev) runtime.add(inside[0]);
      }
    }
    graph.set(folder, { runtime, all });
  }
  return graph;
}

/** The folder that holds a component stem, or undefined. */
const folderOf = (folders, stem) => [...folders].find(([, stems]) => stems.includes(stem))?.[0];

/**
 * The site's files, other than the demos themselves, that the docs demos load at run time,
 * directly or through another: test/text-size.touch.test.tsx renders them with every demo.
 */
function siteFilesDemosLoad(root) {
  const site = join(root, "site");
  const asSiteFile = (target) =>
    target.startsWith(site) ? (["", ".ts", ".tsx", ".mts", "/index.ts", "/index.tsx"].map((ending) => `${target}${ending}`).find((file) => /\.m?tsx?$/.test(file) && existsSync(file)) ?? null) : null;
  const found = new Set();
  const queue = demoFiles(root).map((file) => join(root, file));
  while (queue.length > 0) {
    for (const file of runtimeImports(queue.shift(), root).map(asSiteFile)) {
      if (file === null || found.has(file)) continue;
      found.add(file);
      queue.push(file);
    }
  }
  return new Set([...found].map((file) => relative(root, file).split(sep).join("/")).filter((file) => !demo.test(file)));
}

/** Resolves a module target to a repository-relative runtime file directly under registry/ouro/lib/ouro/, or null. */
function resolveLibFile(root, target) {
  const lib = join(root, libDir);
  if (!target.startsWith(lib) || target.startsWith(join(lib, "testing"))) return null;
  const candidate = ["", ".ts", ".tsx"].map((ending) => `${target}${ending}`).find((file) => /\.tsx?$/.test(file) && !/\.d\.ts$|\.test\.tsx?$|\.test-d\.ts$/.test(file) && existsSync(file));
  if (!candidate) return null;
  const rel = relative(root, candidate).split(sep).join("/");
  return libSource.test(rel) ? rel : null;
}

/** Module targets `filePath` imports (both runtime and type imports), as absolute paths without extensions. */
function allImportTargets(filePath, root) {
  return ts
    .importedFiles(filePath, readFileSync(filePath, "utf8"))
    .map((spec) => (spec.startsWith("@/") ? join(root, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(filePath), spec) : null))
    .filter(Boolean);
}

/**
 * Reverse import graph for registry/ouro/lib/ouro/: for each runtime lib/ouro/ file, the other
 * runtime lib/ouro/ files that import it, plus the lib/ouro/ files imported by shared test harnesses
 * (test/, stories/, .storybook/, vitest config, lib/ouro/testing/, shared e2e setup, and site helpers
 * loaded by docs demos) and the component folders whose runtime or dev files import each lib/ouro/ file.
 */
function buildLibIndex(root, folders, demoLoads) {
  const libRoot = join(root, libDir);
  const reverseLib = new Map();
  const libFiles = existsSync(libRoot)
    ? readdirSync(libRoot)
        .filter((name) => /\.tsx?$/.test(name) && !/\.d\.ts$|\.test\.tsx?$|\.test-d\.ts$/.test(name))
        .map((name) => `${libDir}${name}`)
        .sort()
    : [];
  for (const file of libFiles) {
    for (const target of allImportTargets(join(root, file), root)) {
      const imported = resolveLibFile(root, target);
      if (!imported || imported === file) continue;
      if (!reverseLib.has(imported)) reverseLib.set(imported, new Set());
      reverseLib.get(imported).add(file);
    }
  }

  const sharedConsumers = new Set();
  const markShared = (filePath) => {
    if (!existsSync(filePath)) return;
    for (const target of allImportTargets(filePath, root)) {
      const imported = resolveLibFile(root, target);
      if (imported) sharedConsumers.add(imported);
    }
  };
  const scanDir = (relDir, skip = () => false) => {
    const abs = join(root, relDir);
    if (!existsSync(abs)) return;
    for (const rel of treeFiles(abs)) {
      if (!/\.(ts|tsx|mts|mjs)$/.test(rel) || skip(rel)) continue;
      markShared(join(abs, rel));
    }
  };
  scanDir("registry/ouro/lib/ouro/testing");
  scanDir("registry/ouro/e2e", (rel) => /^ouro\/[\w-]+\.spec\.ts$/.test(rel));
  scanDir("test", (rel) => /^install-fixture/.test(rel));
  scanDir("stories");
  scanDir(".storybook");
  for (const name of readdirSync(root)) if (/^vitest[^/]*\.config\.[cm]?[jt]s$/.test(name)) markShared(join(root, name));
  for (const file of demoLoads) markShared(join(root, file));

  const runtimeByLib = new Map();
  const devByLib = new Map();
  const demos = new Map();
  for (const file of demoFiles(root)) {
    const folder = folderOf(folders, demo.exec(file)[1]);
    if (folder) demos.set(folder, [...(demos.get(folder) ?? []), file]);
  }
  for (const folder of folders.keys()) {
    const base = join(root, componentsDir, folder);
    const files = treeFiles(base)
      .filter((file) => /\.(ts|tsx|mts)$/.test(file))
      .map((file) => ({ path: join(base, file), dev: devFile.test(file) }));
    for (const file of demos.get(folder) ?? []) files.push({ path: join(root, file), dev: true });
    for (const { path, dev } of files) {
      for (const target of allImportTargets(path, root)) {
        const imported = resolveLibFile(root, target);
        if (!imported) continue;
        const bucket = dev ? devByLib : runtimeByLib;
        if (!bucket.has(imported)) bucket.set(imported, new Set());
        bucket.get(imported).add(folder);
      }
    }
  }
  return { reverseLib, sharedConsumers, runtimeByLib, devByLib };
}

/** Transitive closure of `start` through `reverseLib` (every lib/ouro/ file that imports it, directly or indirectly). */
function affectedLibFiles(start, reverseLib) {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length > 0) {
    for (const importer of reverseLib.get(queue.shift()) ?? []) {
      if (seen.has(importer)) continue;
      seen.add(importer);
      queue.push(importer);
    }
  }
  return seen;
}

/**
 * What a change can affect. `full` is true when a changed file is shared by every component (the
 * theme, universal or broadly shared lib/ helpers, the test kit, the test setup, scripts,
 * configuration, dependencies, workflows) or cannot be mapped; otherwise `components` is the stem
 * of every component whose folder, imported lib/ouro/ helper or end-to-end spec changed, plus every
 * component that imports one of them: through its own code, directly or through another component,
 * or from its tests, stories and docs demo, plus every component one of whose tests changed
 * (`*.test.ts(x)`: its own tests run, and nothing else). `rendered` is `components` without those
 * test-only ones: the components whose stories can render differently, for the jobs that render
 * stories or run specs (themes, conformance, e2e). A type test (`*.test-d.ts`) selects nothing:
 * only tsc reads it. With `full`, `components` and `rendered` list every component. `reasons` says
 * why, one line per file or importer.
 */
export function testImpact(changedFiles, root = repoRoot) {
  const folders = readFolders(root);
  const all = [...folders.values()].flat().sort();
  const reasons = [];
  let full = changedFiles.length === 0;
  if (full) reasons.push("no changed file was found, so nothing can be ruled out");
  const changed = new Set();
  const tested = new Set();
  const libDevImporters = new Set();
  const libRuntimeChanged = [];
  const demoLoads = siteFilesDemosLoad(root);
  let libIndex;
  const getLibIndex = () => (libIndex ??= buildLibIndex(root, folders, demoLoads));
  for (const path of changedFiles) {
    const scope = classify(path);
    const scopedOut = scope?.scope === "scoped" && !scope.rule.components ? [scope.rule.pattern, scope.rule.reason] : undefined;
    const shared = scopedOut ? undefined : everything.find(([pattern]) => pattern.test(path));
    const none = scopedOut ?? noComponent.find(([pattern]) => pattern.test(path));
    const snippetsOf = folderOf(folders, agentSnippets.exec(path)?.[1] ?? "");
    const sectionOf = folderOf(folders, nextSection.exec(path)?.[1] ?? "");
    if (snippetsOf) {
      tested.add(snippetsOf);
      reasons.push(`${path}: ${agentSnippets.exec(path)[1]}'s agent snippets, which run its folder's tests and render no story`);
    } else if (sectionOf) {
      reasons.push(`${path}: ${nextSection.exec(path)[1]}'s server section, which the install jobs check in full on every run, no component's tests`);
    } else if (shared) {
      full = true;
      reasons.push(`${path}: ${shared[1]}, so everything runs`);
    } else if (libSource.test(path) && !path.endsWith(".d.ts")) {
      if (typeTest.test(path)) {
        reasons.push(`${path}: a type test, which only tsc reads (pnpm typecheck, on every run), no component's tests`);
      } else if (unitTest.test(path)) {
        const stem = path.replace(/\.test\.tsx?$/, "");
        const subject = [".ts", ".tsx"].map((ending) => `${stem}${ending}`).find((candidate) => existsSync(join(root, candidate)));
        if (!subject || universalLib.has(subject)) {
          full = true;
          reasons.push(`${path}: a shared helper test, so everything runs`);
        } else {
          const { reverseLib, sharedConsumers, runtimeByLib, devByLib } = getLibIndex();
          const affected = affectedLibFiles(subject, reverseLib);
          const hasShared = [...affected].some((file) => universalLib.has(file) || sharedConsumers.has(file));
          const direct = new Set([...affected].flatMap((file) => [...(runtimeByLib.get(file) ?? []), ...(devByLib.get(file) ?? [])]));
          if (hasShared || direct.size === 0 || direct.size * 2 >= folders.size || !libFilesLoadedBy([...direct], root).includes(subject)) {
            full = true;
            reasons.push(`${path}: a shared helper test, so everything runs`);
          } else {
            for (const folder of direct) tested.add(folder);
            reasons.push(`${path}: tests ${subject} (loaded by ${[...direct].sort().join(", ")}), which renders no story`);
          }
        }
      } else if (!existsSync(join(root, path))) {
        full = true;
        reasons.push(`${path}: removed helper, so everything runs`);
      } else if (universalLib.has(path)) {
        full = true;
        reasons.push(`${path}: a shared helper, so everything runs`);
      } else {
        const { reverseLib, sharedConsumers, runtimeByLib, devByLib } = getLibIndex();
        const affected = affectedLibFiles(path, reverseLib);
        const universalHit = [...affected].find((file) => universalLib.has(file));
        const sharedHit = [...affected].find((file) => sharedConsumers.has(file));
        if (universalHit) {
          full = true;
          reasons.push(`${path}: a shared helper (loaded by ${universalHit}), so everything runs`);
        } else if (sharedHit) {
          full = true;
          reasons.push(`${path}: a shared helper (loaded by shared test setup via ${sharedHit}), so everything runs`);
        } else {
          const runtimeFolders = new Set([...affected].flatMap((file) => [...(runtimeByLib.get(file) ?? [])]));
          const devFolders = new Set([...affected].flatMap((file) => [...(devByLib.get(file) ?? [])]));
          if (runtimeFolders.size === 0) {
            full = true;
            reasons.push(`${path}: a shared helper with no component runtime importer, so everything runs`);
          } else {
            for (const folder of runtimeFolders) changed.add(folder);
            for (const folder of devFolders) if (!runtimeFolders.has(folder)) libDevImporters.add(folder);
            libRuntimeChanged.push(path);
            reasons.push(`${path}: lib helper imported by ${[...runtimeFolders].sort().join(", ")}`);
          }
        }
      }
    } else if (path.startsWith(componentsDir)) {
      const folder = path.slice(componentsDir.length).split("/")[0];
      if (folders.has(folder) && typeTest.test(path)) {
        reasons.push(`${path}: a type test, which only tsc reads (pnpm typecheck, on every run), no component's tests`);
      } else if (folders.has(folder) && unitTest.test(path)) {
        tested.add(folder);
        reasons.push(`${path}: a test in the ${folder} folder (${folders.get(folder).join(", ")}), which runs that folder's tests and renders no story`);
      } else if (folders.has(folder)) {
        changed.add(folder);
        reasons.push(`${path}: the ${folder} folder (${folders.get(folder).join(", ")})`);
      } else {
        full = true;
        reasons.push(`${path}: ${folder} has no component.json at this commit, so everything runs`);
      }
    } else if (demo.test(path)) {
      const stem = demo.exec(path)[1];
      if (folderOf(folders, stem)) {
        changed.add(folderOf(folders, stem));
        reasons.push(`${path}: ${stem}'s docs demo`);
      } else {
        full = true;
        reasons.push(`${path}: a demo named after no component, so everything runs`);
      }
    } else if (demoLoads.has(path)) {
      full = true;
      reasons.push(`${path}: loaded by the docs demos the text-size scan renders, so everything runs`);
    } else if (path.startsWith(e2eDir) && folderOf(folders, path.slice(e2eDir.length).replace(/\.spec\.ts$/, ""))) {
      const stem = path.slice(e2eDir.length).replace(/\.spec\.ts$/, "");
      changed.add(folderOf(folders, stem));
      reasons.push(`${path}: ${stem}'s end-to-end spec`);
    } else if (none) {
      reasons.push(`${path}: ${none[1]}, no component's tests`);
    } else {
      full = true;
      reasons.push(`${path}: not mapped to components, so everything runs`);
    }
  }
  if (full) return { full: true, reasons, components: all, rendered: all };

  // A component whose own code imports a changed one changes with it, and so on outward; a
  // component whose tests or stories render any of those is affected too, but no further: its
  // own code did not change.
  const graph = importGraph(root, folders);
  const changing = new Set(changed);
  const queue = [...changed];
  while (queue.length > 0) {
    const folder = queue.shift();
    for (const [importer, { runtime }] of graph) {
      if (changing.has(importer) || !runtime.has(folder)) continue;
      changing.add(importer);
      queue.push(importer);
      reasons.push(`${importer}: imports ${folder}`);
    }
  }
  const selected = new Set([...changing, ...libDevImporters]);
  for (const [importer, { all }] of graph) {
    if (selected.has(importer)) continue;
    const used = [...all].filter((folder) => changing.has(folder)).sort();
    if (used.length === 0) continue;
    selected.add(importer);
    reasons.push(`${importer}: its tests, stories or docs demo import ${used.join(", ")}`);
  }
  if (libRuntimeChanged.length > 0) {
    const allSelectedFolders = new Set([...selected, ...tested]);
    if (allSelectedFolders.size * 2 >= folders.size) {
      reasons.push(`${libRuntimeChanged.join(", ")}: a shared helper reaching ${allSelectedFolders.size} of ${folders.size} component folders, so everything runs`);
      return { full: true, reasons, components: all, rendered: all };
    }
    const coveredLib = new Set(libFilesLoadedBy(withImports([...allSelectedFolders], root), root, [...allSelectedFolders]));
    const unmeasured = libRuntimeChanged.find(
      (file) => [".test.ts", ".test.tsx"].some((suffix) => existsSync(join(root, file.replace(/\.tsx?$/, suffix)))) && !coveredLib.has(file),
    );
    if (unmeasured) {
      reasons.push(`${unmeasured}: a shared helper whose own tests are not reached through runtime imports, so everything runs`);
      return { full: true, reasons, components: all, rendered: all };
    }
  }
  // A changed test runs its folder's tests and nothing else: no component's code changed, so no
  // story renders differently and no importer's tests can.
  const stems = (set) => [...set].flatMap((folder) => folders.get(folder)).sort();
  return { full: false, reasons, components: stems(new Set([...selected, ...tested])), rendered: stems(selected) };
}

/** The folders that hold `components` (stems), sorted. */
function foldersFor(components, root) {
  const folders = readFolders(root);
  return [...new Set(components.map((stem) => folderOf(folders, stem) ?? stem))].sort();
}

/** OURO_STORIES: the folders whose stories the shared suites in test/ render (test/stories.tsx). */
export const storyFolders = (components, root = repoRoot) => foldersFor(components, root).join(",");

/**
 * The conformance shards a reduced run needs, as the matrix's JSON list: one while it renders the stories of a third of the
 * component folders or fewer, else three, as a full run on a pull request has. A change to a component nearly every story
 * renders (Button) selects most stories, which one shard took 17.6 minutes to check, past the CI budget (#2774).
 */
export function conformanceShards(rendered, root = repoRoot) {
  const total = new Set(readFolders(root).keys()).size;
  return foldersFor(rendered, root).length * 3 > total ? "[1,2,3]" : "[1]";
}

/**
 * The install shards a reduced run needs, as the matrix's JSON list and its count: one per two shipped test files or specs
 * the install test runs for `components` (scripts/install-test.sh), at least one (its marker is what the gate counts) and
 * at most thirteen, a full run's. Shards past the files only boot a container to run nothing.
 */
export function installShards(components, root = repoRoot) {
  const files = foldersFor(components, root).reduce((total, folder) => {
    const dir = join(root, "registry/ouro/components/ouro", folder);
    return total + (existsSync(dir) ? readdirSync(dir).filter((name) => /\.test\.tsx?$/.test(name)).length : 0);
  }, 0) + e2eArgs(components, root).filter((path) => path.startsWith(e2eDir)).length;
  const count = Math.min(13, Math.max(1, Math.ceil(files / 2)));
  return { count, list: JSON.stringify(Array.from({ length: count }, (_, index) => index + 1)) };
}

/**
 * The browser shards a reduced run plans, as the matrix's JSON list and its count: twelve while it renders the stories of a
 * third of the component folders or fewer, else the twenty-two a full run has. Every shard runs a slice of the same shared
 * suites whatever it selected (vitestArgs), so a smaller share of folders means less to slice, and fewer containers boot.
 */
export function browserShards(rendered, root = repoRoot) {
  const total = new Set(readFolders(root).keys()).size;
  const count = foldersFor(rendered, root).length * 3 > total ? 22 : 12;
  return { count, list: JSON.stringify(Array.from({ length: count }, (_, index) => index + 1)) };
}

/** The Vitest projects every run has (vitest.config.ts; scripts/workflows.test.mjs checks the list). */
const projects = ["ouro-chromium", "ouro-webkit", "ouro-touch", "site"];

/**
 * `folders`, every folder their tests, stories or docs demos import, and every folder the code of
 * any of those imports, directly or through another.
 */
function withImports(folders, root) {
  const graph = importGraph(root, readFolders(root));
  // What their tests, stories and docs demos import, one step out: those run and reach that code.
  const all = new Set([...folders, ...folders.flatMap((folder) => [...(graph.get(folder)?.all ?? [])])]);
  const queue = [...all];
  while (queue.length > 0) {
    for (const imported of graph.get(queue.shift())?.runtime ?? []) {
      if (all.has(imported)) continue;
      all.add(imported);
      queue.push(imported);
    }
  }
  return [...all].sort();
}

const libDir = "registry/ouro/lib/ouro/";

/** The modules `path` loads at run time: every import and re-export but those of types alone. */
function runtimeImports(path, root) {
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"));
  const specifiers = [];
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      const bindings = clause?.namedBindings;
      const typesOnly = clause !== undefined && (clause.isTypeOnly || (!clause.name && bindings !== undefined && ts.isNamedImports(bindings) && bindings.elements.length > 0 && bindings.elements.every((element) => element.isTypeOnly)));
      if (!typesOnly) specifiers.push(statement.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && !statement.isTypeOnly) {
      specifiers.push(statement.moduleSpecifier.text);
    }
  }
  return specifiers.map((name) => (name.startsWith("@/") ? join(root, name.slice(2)) : name.startsWith(".") ? resolve(dirname(path), name) : null)).filter(Boolean);
}

/**
 * The lib/ files (the test kit aside) that `folders` load at run time, directly or through another
 * lib/ file, as repository paths: runtime code and unit tests of every folder in `folders`, plus
 * stories only of `selectedFolders` (OURO_STORIES renders only those folders' stories, so a
 * dependency folder's stories never execute in the reduced run).
 */
function libFilesLoadedBy(folders, root, selectedFolders = folders) {
  const lib = join(root, libDir);
  const storyFoldersSet = new Set(selectedFolders);
  const asLibFile = (target) => {
    if (!target.startsWith(lib) || target.startsWith(join(lib, "testing"))) return null;
    return [".ts", ".tsx"].map((extension) => `${target}${extension}`).find((file) => existsSync(file)) ?? null;
  };
  const found = new Set();
  const queue = [];
  const visit = (targets) => {
    for (const file of targets.map(asLibFile)) {
      if (file === null || found.has(file)) continue;
      found.add(file);
      queue.push(file);
    }
  };
  for (const folder of folders) {
    const base = join(root, componentsDir, folder);
    for (const file of treeFiles(base)) {
      if (!/\.(ts|tsx|mts)$/.test(file) || typeTest.test(file)) continue;
      if (file.endsWith(".stories.tsx") && !storyFoldersSet.has(folder)) continue;
      visit(runtimeImports(join(base, file), root));
    }
  }
  while (queue.length > 0) visit(runtimeImports(queue.shift(), root));
  return [...found].map((file) => relative(root, file).split(sep).join("/")).sort();
}

/** For each runtime lib/ouro/ file, the component folders whose own runtime code imports it. */
function runtimeOwnersByLib(root) {
  const owners = new Map();
  for (const folder of readFolders(root).keys()) {
    const base = join(root, componentsDir, folder);
    for (const file of treeFiles(base)) {
      if (!/\.(ts|tsx|mts)$/.test(file) || devFile.test(file)) continue;
      for (const target of runtimeImports(join(base, file), root)) {
        const imported = resolveLibFile(root, target);
        if (!imported) continue;
        if (!owners.has(imported)) owners.set(imported, new Set());
        owners.get(imported).add(folder);
      }
    }
  }
  return owners;
}

/**
 * The reduced Vitest run's arguments: every project, so each still writes its motion partition;
 * the tests of the selected folders, of every folder their tests, stories or docs demos import
 * and of every folder the code of any of those imports, directly or through another; the own
 * tests of the lib/ files all those folders load (and, for a lib/ file without its own test that
 * only a story or test loaded, the component folders whose runtime code owns it); the shared
 * suites in test/ (which render only the selected folders' stories and the reference stories,
 * given OURO_STORIES) and the site's tests. Coverage is measured over those folders and lib/ files
 * at the repository's thresholds: a changed test may have been the only one to reach a branch in
 * what it or its component imports, so that code is measured too. When a line there is reached
 * only by an unselected component's tests, the full suite decides (decideReducedRun). The rest of
 * lib/ is left out, as nothing the change touches loads it: measuring all of it would send every
 * reduced run to the full suite (lib/ouro/toast.ts, for one, is reached only by the toast
 * component's tests).
 */
export function vitestArgs(components, root = repoRoot) {
  const selected = foldersFor(components, root);
  let folders = withImports(selected, root);
  let libFiles;
  let libTests;
  let ownersByLib;
  for (;;) {
    libFiles = libFilesLoadedBy(folders, root, selected);
    libTests = libFiles.filter((file) => /\.tsx?$/.test(file) && [".test.ts", ".test.tsx"].some((suffix) => existsSync(join(root, file.replace(/\.tsx?$/, suffix)))));
    const coveredByLibTest = new Set(libTests);
    for (const file of libTests) {
      const queue = [join(root, file)];
      const seen = new Set(queue);
      for (const suffix of [".test.ts", ".test.tsx"]) {
        const testPath = join(root, file.replace(/\.tsx?$/, suffix));
        if (existsSync(testPath)) {
          queue.push(testPath);
          seen.add(testPath);
        }
      }
      while (queue.length > 0) {
        for (const target of runtimeImports(queue.shift(), root)) {
          const imported = resolveLibFile(root, target);
          if (!imported) continue;
          coveredByLibTest.add(imported);
          const abs = join(root, imported);
          if (!seen.has(abs)) {
            seen.add(abs);
            queue.push(abs);
          }
        }
      }
    }
    const folderSet = new Set(folders);
    const unowned = libFiles.filter((file) => !coveredByLibTest.has(file));
    if (unowned.length === 0) break;
    ownersByLib ??= runtimeOwnersByLib(root);
    const extra = [];
    for (const file of unowned) {
      const owners = ownersByLib.get(file);
      if (!owners || owners.size === 0 || [...owners].some((owner) => folderSet.has(owner))) continue;
      extra.push(...owners);
    }
    if (extra.length === 0) break;
    folders = [...new Set([...folders, ...withImports(extra, root)])].sort();
  }
  const measured = folders.length > 0;
  return [
    ...projects.map((project) => `--project=${project}`),
    ...(measured ? ["--coverage", ...folders.map((folder) => `--coverage.include=${componentsDir}${folder}/**/*.{ts,tsx}`), ...libFiles.map((file) => `--coverage.include=${file}`)] : []),
    ...folders.map((folder) => `${componentsDir}${folder}/`),
    ...libTests.map((file) => file.replace(/\.tsx?$/, ".")),
    "test/",
    "site/",
  ];
}

/** The reduced end-to-end run's arguments: the selected components' specs and the site's. */
export function e2eArgs(components, root = repoRoot) {
  return [...components.map((stem) => `${e2eDir}${stem}.spec.ts`).filter((path) => existsSync(join(root, path))), "site/e2e/"];
}

/** Runs a command, streaming its output. */
function spawnAndWait(command, args, env) {
  return new Promise((done) => {
    const child = spawnChild(command, args, { cwd: repoRoot, env, stdio: "inherit" });
    child.on("close", (status) => done({ status: status ?? 1 }));
  });
}

/** The component stems whose motion maps a reduced run holds complete: the selected ones and the rest of their folders. */
export function reducedStems(components, root = repoRoot) {
  return [...new Set([...components, ...foldersFor(components, root).flatMap((folder) => readFolders(root).get(folder) ?? [])])].sort();
}

/**
 * One CI browser test shard of a pull request's reduced run (`--shard=<index>/<count>`, see
 * scripts/vitest-shards.mts): its share of the selected components' tests, and its slice of the
 * shared suites over their stories (vitestArgs). The coverage thresholds apply to the merge of every
 * shard's coverage, in the ci job (decideReducedRun).
 */
export async function runBrowserShard(components, shard, { root = repoRoot, spawn = spawnAndWait, log = console.log } = {}) {
  const env = { ...process.env, OURO_STORIES: storyFolders(components, root) };
  log(`Reduced run, shard ${shard}: the tests of ${components.join(", ") || "no component"}, the shared suites over the stories in ${env.OURO_STORIES || "no folder"}, and the site's tests.`);
  return (await spawn("pnpm", ["exec", "vitest", "run", ...vitestArgs(components, root), `--shard=${shard}`], env)).status;
}

/**
 * The coverage job's verdict on a reduced run, once every browser test shard passed: the shards'
 * merged coverage (scripts/coverage-merge.mjs, over the files vitestArgs measures) must reach 100%. A
 * component can reach 100% only through another component's tests, so when it falls short, the full
 * suite decides instead, in the browser-fallback shards (.github/workflows/ci.yml), whose merged
 * coverage the ci job holds to 100%. Writes `reduced` (whether the reduced run stands), `stems` (the
 * components whose motion maps the motion-coverage job checks) and `fallback` (whether the full suite
 * must run, writing its own motion evidence).
 */
export async function decideReducedRun(components, coverageDir, shards, { root = repoRoot, spawn = spawnAndWait, output = (line) => appendFileSync(process.env["GITHUB_OUTPUT"] ?? "/dev/null", `${line}\n`), log = console.log } = {}) {
  const measured = vitestArgs(components, root).includes("--coverage");
  const merged = measured ? await spawn("node", ["scripts/coverage-merge.mjs", coverageDir, "--shards", String(shards)], process.env) : { status: 0 };
  if (!measured) log("The reduced run measured no coverage: it selected no component.");
  if (merged.status !== 0 && merged.status !== 1) return merged.status;
  if (merged.status === 0) {
    output("reduced=true");
    output(`stems=${reducedStems(components, root).join(",")}`);
    output("fallback=false");
    return 0;
  }
  log("::warning::Every selected test passed but coverage fell short: a line may be covered only by another component's tests. The browser-fallback shards run the full suite to decide.");
  output("reduced=false");
  output("stems=");
  output("fallback=true");
  return 0;
}

/** Whether the commits are a docs pin (scripts/pin-only.mjs): only the release tag the docs name moved. */
const isDocsPin = (base, head) => spawnSync(process.execPath, [join(repoRoot, "scripts", "pin-only.mjs"), base, head], { cwd: repoRoot, stdio: "ignore" }).status === 0;

const list = (text = "") => text.split(",").map((entry) => entry.trim()).filter(Boolean);

async function main([command, ...args]) {
  if (command === "plan") {
    const [base, head] = args;
    const diff = spawnSync("git", ["diff", "--no-renames", "--name-only", base, head], { cwd: repoRoot, encoding: "utf8" });
    if (diff.status !== 0) throw new Error(`git diff ${base} ${head} failed: ${diff.stderr}`);
    const impact = isDocsPin(base, head)
      ? { full: false, components: [], rendered: [], reasons: ["only the release tag the docs name moved (scripts/pin-only.mjs), which no component's tests or stories read"] }
      : testImpact(diff.stdout.split("\n").filter(Boolean));
    console.log(impact.full ? "Everything runs:" : `Reduced run: the tests of ${impact.components.join(", ") || "no component"}; the stories of ${impact.rendered.join(", ") || "no component"}`);
    for (const reason of impact.reasons) console.log(`- ${reason}`);
    if (process.env["GITHUB_OUTPUT"]) appendFileSync(process.env["GITHUB_OUTPUT"], `full=${impact.full}\ncomponents=${impact.full ? "" : impact.components.join(",")}\nrendered=${impact.full ? "" : impact.rendered.join(",")}\nconformance_shards=${impact.full ? "" : conformanceShards(impact.rendered)}\nbrowser_shards=${impact.full ? "" : browserShards(impact.rendered).list}\nbrowser_shard_count=${impact.full ? "" : browserShards(impact.rendered).count}\ninstall_shards=${impact.full ? "" : installShards(impact.components).list}\ninstall_shard_count=${impact.full ? "" : installShards(impact.components).count}\n`);
    return 0;
  }
  if (command === "vitest") {
    const shard = args[1] === "--shard" ? args[2] : undefined;
    if (!shard) throw new Error("Usage: node scripts/test-impact.mjs vitest <components> --shard <index>/<count>");
    return runBrowserShard(list(args[0]), shard);
  }
  if (command === "coverage") {
    if (args[2] !== "--shards") throw new Error("Usage: node scripts/test-impact.mjs coverage <dir> <components> --shards <count>");
    return decideReducedRun(list(args[1]), args[0], args[3]);
  }
  if (command === "e2e") {
    console.log(e2eArgs(list(args[0])).join(" "));
    return 0;
  }
  if (command === "stories") {
    console.log(storyFolders(list(args[0])));
    return 0;
  }
  console.error("Usage: node scripts/test-impact.mjs plan <base> <head> | vitest <components> --shard <index>/<count> | coverage <dir> <components> --shards <count> | e2e <components> | stories <components>");
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
