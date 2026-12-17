// Which of the site's pages a pull request's change can reach, so CI's design shards check only those.
//
//   node scripts/design-pages.mjs <base> <head>
//
// Writes `pages=<comma-separated page globs>` (empty: every page) and `shards=<n>` to $GITHUB_OUTPUT. A page is
// left out only when the change is files that one docs page and its demo read: a component's own source that no
// shared part of the docs shell or the entries imports (one only the voyage module imports adds the voyage pages), a docs demo, or a docs page's
// Markdown. The import graph is read from the source, so a component the shell, the home page or the navigation
// imports puts every page back in. Every other file, a file the graph cannot follow (a dynamic import with a computed
// name, an import that resolves to nothing, a glob over code), a diff that cannot be read and every event but a pull
// request into main check every page.
// This file imports nothing outside Node, so a workflow can ask it before `pnpm i`.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { relevance } from "./ci-relevance.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Pages one shard checks, at the three sizes and both themes (a full run is 28 shards over about 326 pages). */
export const PAGES_PER_SHARD = 4;
export const FULL_SHARDS = 28;

const CODE = /\.(tsx?|mts|mjs|js)$/;
const EXTENSIONS = ["", ".ts", ".tsx", ".mts", ".mjs", ".js", ".json", "/index.ts", "/index.tsx"];
const IMPORT = /(?:import|export)\s[^"'`;]*?from\s*["']([^"']+)["']|import\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
const COMPUTED_IMPORT = /import\(\s*[^"'\s)]/;
const GLOB = /import\.meta\.glob(?:<[^>]*>)?\(\s*(\[[^\]]*\]|"[^"]*"|'[^']*')/g;
/** The globs the site reads that are not code: Markdown for the docs pages and the demos, which the graph maps by name. */
const KNOWN_GLOBS = new Set(["./demos/*.demo.tsx", "./demos/*.page-demo.tsx", "../../../docs/*.md", "../../../docs/guides/*.md", "../../../docs/ax/*.md", "../../../docs/platforms/*.md"]);

function resolveImport(root, from, spec) {
  const path = spec.replace(/\?.*$/, "");
  let base;
  if (path.startsWith("@/registry/")) base = join(root, path.slice(2));
  else if (path.startsWith("@/components/ouro/") || path.startsWith("@/lib/ouro/")) base = join(root, "registry/ouro", path.slice(2));
  else if (path.startsWith("@/")) base = join(root, path.slice(2));
  else if (path.startsWith(".")) base = resolve(dirname(from), path);
  else return null;
  for (const extension of EXTENSIONS) {
    const candidate = base + extension;
    if (existsSync(candidate) && !statSync(candidate).isDirectory()) return candidate;
  }
  throw new Error(`${spec} in ${relative(root, from)} resolves to no file`);
}

/** Every file reachable from `roots` by import, import() and a literal import.meta.glob, minus those `skip` names. */
export function closure(root, roots, skip = () => false) {
  const seen = new Set();
  const queue = [...roots];
  while (queue.length > 0) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!CODE.test(file)) continue;
    const source = readFileSync(file, "utf8").replace(/(^|\s)\/\*[\s\S]*?\*\//g, "$1").replace(/(^|\s)\/\/.*$/gm, "$1");
    if (COMPUTED_IMPORT.test(source)) throw new Error(`${relative(root, file)} imports a module by a computed name`);
    for (const match of source.matchAll(IMPORT)) {
      const target = resolveImport(root, file, match[1] ?? match[2] ?? match[3]);
      if (target && !skip(target)) queue.push(target);
    }
    for (const match of source.matchAll(GLOB)) {
      const specs = [...match[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
      for (const spec of specs) {
        if (KNOWN_GLOBS.has(spec)) continue;
        if (/[*?{[]/.test(spec)) throw new Error(`${relative(root, file)} globs ${spec}`);
        const target = resolveImport(root, file, spec);
        if (target && !skip(target)) queue.push(target);
      }
    }
  }
  return seen;
}

const isDemo = (path) => /\.(page-)?demo\.tsx$/.test(path);

/** The page the voyage module renders: the docs shell never imports it, so what only it reaches shows on the voyage pages. */
const VOYAGE_MODULE = "site/src/pages/voyage.tsx";

/** The paths the voyage module renders, read from site/src/paths.ts; null when they cannot be read, so every page is checked. */
export function voyagePaths(root) {
  const lines = readFileSync(join(root, "site/src/paths.ts"), "utf8").split("\n").filter((line) => /^export const (APPLE_PATHS|PLATFORM_PATHS|PART_PATHS|VOYAGE_PATHS) =/.test(line));
  const names = new Set(lines.map((line) => /^export const (\w+)/.exec(line)[1]));
  if (lines.length !== 4 || names.size !== 4) return null;
  if (lines.some((line) => !/\]/.test(line))) return null;
  const spread = [...lines.find((line) => line.startsWith("export const VOYAGE_PATHS")).matchAll(/\.\.\.(\w+)/g)].map((match) => match[1]);
  if (spread.some((name) => !names.has(name))) return null;
  const paths = new Set(lines.flatMap((line) => [...line.matchAll(/"(\/[^"]*)"/g)].map((match) => match[1])));
  return paths.size > 10 ? [...paths].sort() : null;
}

/** The docs page a demo file belongs to, by the item name in its file name. */
const demoStem = (path) => path.replace(/^.*\//, "").replace(/\.(page-)?demo\.tsx$/, "");

/**
 * `{ all, pages, reasons }`: whether every page must be checked, else the docs pages (by item name) that can show
 * the change, and why, one line per file. `root` is the checkout; `changedFiles` its changed paths.
 */
export function designPages(changedFiles, root = repoRoot) {
  const everything = (reason) => ({ all: true, pages: [], reasons: [reason] });
  if (changedFiles.length === 0) return everything("no changed file was found, so nothing can be ruled out");
  const reasons = [];
  const pages = new Set();
  let voyage = false;
  let voyageFiles;
  let shared;
  let demos;
  let componentClosures;
  let documentedLib;
  let stems;
  try {
    for (const path of changedFiles) {
      if (!relevance("screens", [path]).run) {
        reasons.push(`${path}: the site build and Ouro check do not read it`);
        continue;
      }
      const folder = /^registry\/ouro\/components\/ouro\/([^/]+)\/[^/]+\.tsx?$/.exec(path)?.[1];
      const demo = /^site\/src\/docs\/demos\/[^/]+\.(page-)?demo\.tsx$/.test(path);
      const lib = /^registry\/ouro\/lib\/ouro\/[^/]+\.tsx?$/.test(path) && !path.endsWith(".d.ts");
      const voyageSource = /^site\/src\/(?:pages\/voyage\.tsx|voyage\/.+\.tsx?)$/.test(path) && !path.endsWith(".d.ts");
      if (!folder && !demo && !lib && !voyageSource) return everything(`${path}: not a component's own source, a lib helper, a voyage module or a docs demo, so every page can show it`);
      if (/-parts\.tsx?$/.test(path)) return everything(`${path}: parts files are listed on the parts page and in every item's source`);
      if (!existsSync(join(root, path))) return everything(`${path}: removed, so what read it cannot be traced`);
      if (lib) {
        documentedLib ??= (() => {
          const genDocs = join(root, "scripts/gen-docs.mts");
          if (!existsSync(genDocs)) return new Set();
          return new Set([...readFileSync(genDocs, "utf8").matchAll(/"(registry\/ouro\/lib\/ouro\/[^"]+\.tsx?)"/g)].map((m) => m[1]));
        })();
        if (documentedLib.has(path)) return everything(`${path}: generates its own docs page(s) in scripts/gen-docs.mts, so every page is checked`);
      }
      const voyagePage = join(root, VOYAGE_MODULE);
      const hasVoyage = existsSync(voyagePage);
      shared ??= closure(root, [join(root, "site/src/entry-server.tsx"), join(root, "site/src/entry-client.tsx")], (target) => isDemo(target) || (hasVoyage && target === voyagePage));
      voyageFiles ??= hasVoyage ? closure(root, [voyagePage], isDemo) : new Set();
      const file = join(root, path);
      if (shared.has(file)) return everything(`${path}: the docs shell or the navigation imports it`);
      const inVoyage = voyageFiles.has(file);
      if (voyageSource && !inVoyage) return everything(`${path}: not reached from the voyage module, so every page is checked`);
      if (inVoyage) voyage = true;
      demos ??= readdirSync(join(root, "site/src/docs/demos"))
        .filter((name) => isDemo(name))
        .map((name) => ({ stem: demoStem(name), files: closure(root, [join(root, "site/src/docs/demos", name)]) }));
      const readers = demos.filter(({ files }) => files.has(file)).map(({ stem }) => stem);
      if (demo) readers.push(demoStem(path));
      if (folder) {
        const manifest = JSON.parse(readFileSync(join(root, "registry/ouro/components/ouro", folder, "component.json"), "utf8"));
        readers.push(...manifest.components);
      }
      if (lib) {
        componentClosures ??= readdirSync(join(root, "registry/ouro/components/ouro")).flatMap((name) => {
          const dir = join(root, "registry/ouro/components/ouro", name);
          const manifestFile = join(dir, "component.json");
          if (!existsSync(manifestFile)) return [];
          const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
          const runtimeRoots = readdirSync(dir)
            .filter((entry) => /\.tsx?$/.test(entry) && !/\.test\.tsx?$|\.test-d\.ts$|\.stories\.tsx$|\.d\.ts$/.test(entry))
            .map((entry) => join(dir, entry));
          return [{ components: manifest.components, files: closure(root, runtimeRoots) }];
        });
        for (const entry of componentClosures) if (entry.files.has(file)) readers.push(...entry.components);
      }
      // A page is /docs/<name>/ for a docs/<name>.md and for each registry component, whose docs file is named by its export.
      stems ??= new Set(readdirSync(join(root, "registry/ouro/components/ouro")).flatMap((name) => {
        const manifestFile = join(root, "registry/ouro/components/ouro", name, "component.json");
        return existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, "utf8")).components : [];
      }));
      const uniqueReaders = [...new Set(readers)];
      const known = uniqueReaders.filter((stem) => existsSync(join(root, "docs", `${stem}.md`)) || stems.has(stem));
      if (known.length !== uniqueReaders.length) return everything(`${path}: read by ${uniqueReaders.sort().join(", ")}, one of which has no docs page, so its page cannot be named`);
      if (known.length === 0 && !inVoyage) return everything(`${path}: read by no mapped docs page or voyage page, so every page is checked`);
      for (const stem of known) pages.add(stem);
      reasons.push(
        known.length > 0
          ? `${path}: read only by ${uniqueReaders.sort().join(", ")}${inVoyage ? " and the voyage pages" : ""}`
          : `${path}: read only by the voyage pages`,
      );
    }
  } catch (error) {
    return everything(`the import graph could not be read (${error.message}), so every page is checked`);
  }
  if (voyage && voyagePaths(root) === null) return everything("the voyage pages could not be listed from site/src/paths.ts, so every page is checked");
  return { all: false, pages: [...pages].sort(), voyage, reasons };
}

/** The shards a subset of `count` pages needs: one per few pages, never more than a full run's. */
export const shardsFor = (count) => Math.min(FULL_SHARDS, Math.max(1, Math.ceil(count / PAGES_PER_SHARD)));

/** The plan's three outputs for `shards` shards: the page globs ("" for every page), the shard count and the matrix. */
export const outputsFor = (pages, shards) => [`pages=${pages}`, `shards=${shards}`, `matrix=[${Array.from({ length: shards }, (_, i) => i + 1)}]`];

function main([base, head]) {
  const output = (lines) => appendFileSync(process.env["GITHUB_OUTPUT"] ?? "/dev/null", `${lines.join("\n")}\n`);
  // `--full <shards>`: every page, in that many shards (a push, the merge queue, a change to ci.yml).
  if (base === "--full") {
    output(outputsFor("", Number(head)));
    return 0;
  }
  const all = () => output(outputsFor("", FULL_SHARDS));
  if (!base || !head) {
    console.error("[ouro-ui] design-pages: missing commits. Fix: node scripts/design-pages.mjs <base> <head>.");
    all();
    return 1;
  }
  const diff = spawnSync("git", ["diff", "--no-renames", "--name-only", base, head], { cwd: repoRoot, encoding: "utf8" });
  if (diff.status !== 0) {
    console.log(`git diff ${base} ${head} failed, so every page is checked: ${diff.stderr}`);
    all();
    return 0;
  }
  const result = designPages(diff.stdout.split("\n").filter(Boolean));
  for (const reason of result.reasons) console.log(`- ${reason}`);
  if (result.all || (result.pages.length === 0 && !result.voyage)) {
    console.log("Every page is checked.");
    all();
    return 0;
  }
  const globs = result.pages.map((name) => `/docs/${name}/`);
  if (result.voyage) globs.push(...voyagePaths(repoRoot));
  const shards = shardsFor(globs.length);
  console.log(`Only ${globs.length} page(s) can show the change${result.voyage ? ", the voyage pages among them" : ""}: ${globs.join(", ")}, in ${shards} shard(s).`);
  output(outputsFor(globs.join(","), shards));
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
