// Which of the site's pages a pull request's change can reach, so CI's design shards check only those.
//
//   node scripts/design-pages.mjs <base> <head>
//
// Writes `pages=<comma-separated page globs>` (empty: every page) and `shards=<n>` to $GITHUB_OUTPUT. A page is
// left out only when the change is files that one docs page and its demo read: a component's own source that no
// shared part of the site imports (the docs shell, the voyage pages, the entries), a docs demo, or a docs page's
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

/** Pages one shard checks, at the three sizes and both themes (a full run is 36 shards over about 440 pages). */
export const PAGES_PER_SHARD = 4;
export const FULL_SHARDS = 36;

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
  let shared;
  let demos;
  try {
    for (const path of changedFiles) {
      if (!relevance("screens", [path]).run) {
        reasons.push(`${path}: the site build and Ouro check do not read it`);
        continue;
      }
      const folder = /^registry\/ouro\/components\/ouro\/([^/]+)\/[^/]+\.tsx?$/.exec(path)?.[1];
      const demo = /^site\/src\/docs\/demos\/[^/]+\.(page-)?demo\.tsx$/.test(path);
      if (!folder && !demo) return everything(`${path}: not a component's own source or a docs demo, so every page can show it`);
      if (/-parts\.tsx?$/.test(path)) return everything(`${path}: parts files are listed on the parts page and in every item's source`);
      if (!existsSync(join(root, path))) return everything(`${path}: removed, so what read it cannot be traced`);
      shared ??= closure(root, [join(root, "site/src/entry-server.tsx"), join(root, "site/src/entry-client.tsx")], isDemo);
      const file = join(root, path);
      if (shared.has(file)) return everything(`${path}: the docs shell, the home page or the navigation imports it`);
      demos ??= readdirSync(join(root, "site/src/docs/demos"))
        .filter((name) => isDemo(name))
        .map((name) => ({ stem: demoStem(name), files: closure(root, [join(root, "site/src/docs/demos", name)]) }));
      const readers = demos.filter(({ files }) => files.has(file)).map(({ stem }) => stem);
      if (demo) readers.push(demoStem(path));
      if (folder) {
        const manifest = JSON.parse(readFileSync(join(root, "registry/ouro/components/ouro", folder, "component.json"), "utf8"));
        readers.push(...manifest.components);
      }
      const known = [...new Set(readers)].filter((stem) => existsSync(join(root, "docs", `${stem}.md`)));
      if (known.length !== new Set(readers).size) return everything(`${path}: read by ${[...new Set(readers)].sort().join(", ")}, one of which has no docs/<name>.md, so its page cannot be named`);
      for (const stem of known) pages.add(stem);
      reasons.push(`${path}: read only by ${[...new Set(readers)].sort().join(", ")}`);
    }
  } catch (error) {
    return everything(`the import graph could not be read (${error.message}), so every page is checked`);
  }
  return { all: false, pages: [...pages].sort(), reasons };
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
  if (result.all || result.pages.length === 0) {
    console.log("Every page is checked.");
    all();
    return 0;
  }
  const shards = shardsFor(result.pages.length);
  console.log(`Only ${result.pages.length} page(s) can show the change: ${result.pages.join(", ")}, in ${shards} shard(s).`);
  output(outputsFor(result.pages.map((name) => `/docs/${name}/`).join(","), shards));
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
