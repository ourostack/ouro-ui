// A component's docs page inlines, in its head, the classes its own demo adds to the docs' shared
// shell (shell.css): the Tailwind build of the page's import closure, less the candidates the shell
// already builds and every declaration the shell's build already holds in the same block (theme
// variables, base rules, property defaults). site/scripts/prerender.mts writes each page's delta into
// its <head>; the built pages keep to what their demo renders, and the shell is linked once and cached.
//
// The build is Tailwind's own compiler and scanner, the ones @tailwindcss/vite uses. They are not a
// dependency of the repository, so they load from @tailwindcss/vite's own dependencies and the
// manifest stays as it is.
//
//   import { docsDelta } from "./docs-css.mts"   the minified delta for a demo file, or "" when the shell suffices
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postcss, { type AtRule, type Root } from "postcss";
import { build } from "vite";
import { siteCssPipeline } from "../vite.config.ts";
import { dropColorMixFallbacks } from "./color-mix-fallbacks.mts";
import { reachable, unreached } from "./page-css.mts";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const site = join(repo, "site/src");
const styles = join(site, "styles.css");
const entry = join(site, "entry-client.tsx");
const docsPage = join(site, "pages/docs.tsx");

interface Source {
  base: string;
  pattern: string;
  negated: boolean;
}
interface Compiled {
  sources: Source[];
  build(candidates: string[]): string;
}
interface Tailwind {
  compile(css: string, options: { base: string; from: string; onDependency(path: string): void }): Promise<Compiled>;
  optimize(css: string, options: { minify: boolean }): { code: Buffer | string };
}
interface Oxide {
  Scanner: new (options: { sources: Source[] }) => { scan(): string[] };
}

const fromVite = createRequire(realpathSync(join(repo, "node_modules/@tailwindcss/vite/package.json")));
const fromTailwind = createRequire(fromVite.resolve("@tailwindcss/node"));
const tailwind = fromTailwind("@tailwindcss/node") as Tailwind;
const { Scanner } = fromTailwind("@tailwindcss/oxide") as Oxide;

/** styles.css compiled with `@source not` for each excluded path, as shell.css and each page's build compile it. */
async function compileWith(excluded: string[]): Promise<Compiled> {
  return tailwind.compile(stylesWith(excluded), { base: site, from: styles, onDependency() {} });
}

function stylesWith(excluded: string[]): string {
  const extra = excluded.map((path) => `@source not "${relative(site, path).replaceAll("\\", "/")}";`).join("\n");
  return `${readFileSync(styles, "utf8")}\n${extra}\n`;
}

/** Blocks whose lines are descriptors, not declarations of a rule: their text is not deduplicated. */
const DESCRIPTORS = /^@(property|font-face|page)\b/;
const KEYFRAMES = /^@(?:-webkit-)?keyframes\b/;

interface KnownRules {
  declarations: Map<string, Set<string>>;
  keyframes: Map<string, string[]>;
}

function keyframeGroups(root: Root): Map<string, { node: AtRule; signature: string }[]> {
  const groups = new Map<string, { node: AtRule; signature: string }[]>();
  root.walkAtRules(/^(?:-webkit-)?keyframes$/, (node) => {
    const context: string[] = [];
    for (let parent = node.parent; parent && parent.type !== "root"; parent = parent.parent) {
      if (parent.type === "atrule") context.unshift(`@${parent.name} ${parent.params}`);
      else if (parent.type === "rule") context.unshift(parent.selector);
    }
    const key = `@${node.name} ${node.params}`;
    const group = groups.get(key) ?? [];
    group.push({ node, signature: JSON.stringify([context, node.toString()]) });
    groups.set(key, group);
  });
  return groups;
}

/**
 * Each declaration of an unminified Tailwind build, keyed by the blocks it is in: their headers joined, so the same text in
 * another context (a nested @media, an @supports) is another key. Keyframes are recorded whole because a later definition
 * replaces the earlier one rather than merging with it. A top-level statement (@layer order) is keyed "".
 */
export function declarationsByRule(css: string): KnownRules {
  const declarations = new Map<string, Set<string>>();
  const headers: string[] = [];
  for (const line of css.split("\n")) {
    const text = line.trim();
    if (text.endsWith("{")) headers.push(text.slice(0, -1).trim());
    else if (text === "}") headers.pop();
    else if (text.endsWith(";") && !DESCRIPTORS.test(headers.at(-1) ?? "") && !headers.some((header) => KEYFRAMES.test(header))) {
      const key = headers.join("\n");
      declarations.set(key, (declarations.get(key) ?? new Set()).add(text));
    }
  }
  const keyframes = new Map([...keyframeGroups(postcss.parse(css))].map(([name, group]) => [name, group.map(({ signature }) => signature)]));
  return { declarations, keyframes };
}

/** `css` without the declarations and statements the shell's build already has in the same block (theme variables, base rules, property defaults). */
export function dropDeclarations(css: string, known: KnownRules): string {
  const root = postcss.parse(css);
  for (const [name, group] of keyframeGroups(root)) {
    const existing = known.keyframes.get(name);
    if (existing?.length === group.length && group.every(({ signature }, index) => signature === existing[index])) {
      for (const { node } of group) node.remove();
    }
  }
  const headers: string[] = [];
  const kept: string[] = [];
  for (const line of root.toString().split("\n")) {
    const text = line.trim();
    if (text.endsWith("{")) headers.push(text.slice(0, -1).trim());
    else if (text === "}") headers.pop();
    else if (text.endsWith(";") && !DESCRIPTORS.test(headers.at(-1) ?? "") && !headers.some((header) => KEYFRAMES.test(header)) &&
      known.declarations.get(headers.join("\n"))?.has(text)) continue;
    kept.push(line);
  }
  return kept.join("\n");
}

/** Remove identical adjacent declarations emitted by the CSS optimiser. */
export function dropRepeatedDeclarations(css: string): string {
  const root = postcss.parse(css);
  root.walkDecls((declaration) => {
    const previous = declaration.prev();
    if (previous?.type === "decl" && previous.prop === declaration.prop && previous.value === declaration.value && previous.important === declaration.important) {
      declaration.remove();
    }
  });
  return root.toString();
}

let shell: Promise<{ candidates: Set<string>; declarations: KnownRules }> | undefined;

/** What shell.css builds: its candidates, and the declarations of its whole build, which a page's delta leaves out. */
function shellBuild(): Promise<{ candidates: Set<string>; declarations: KnownRules }> {
  return (shell ??= (async () => {
    const excluded = unreached(reachable([entry, docsPage], docsPage));
    const candidates = new Scanner({ sources: (await compileWith(excluded)).sources }).scan();
    const built = (await compileWith(excluded)).build(candidates);
    return { candidates: new Set(candidates), declarations: declarationsByRule(built) };
  })());
}

/** A reference build with every docs source, including the 404 and tables, for the split-sheet checks. */
export async function fullDocsReferenceCss(): Promise<string> {
  const excluded = unreached(reachable([entry, docsPage], docsPage, true));
  const { plugins, css } = siteCssPipeline();
  const result = await build({
    configFile: false,
    root: join(repo, "site"),
    logLevel: "error",
    plugins: [
      { name: "docs-reference-source", enforce: "pre", load: (id) => id === styles ? stylesWith(excluded) : undefined },
      ...plugins,
    ],
    css,
    build: { write: false, rollupOptions: { input: styles } },
  });
  const builds = Array.isArray(result) ? result : [result];
  const asset = builds.flatMap((item) => "output" in item ? item.output : [])
    .find((item) => item.type === "asset" && item.fileName.endsWith(".css"));
  if (!asset || asset.type !== "asset") throw new Error("The docs reference build did not emit CSS.");
  return typeof asset.source === "string" ? asset.source : new TextDecoder().decode(asset.source);
}

/**
 * The minified CSS a page with this demo adds to the shell, or "" when the shell alone renders it. A
 * page without a demo renders what the shell renders, since its closure is the shell's.
 */
export async function docsDelta(demo: string | undefined): Promise<string> {
  if (!demo) return "";
  const pageDemo = demo.replace(/\.demo\.tsx$/, ".page-demo.tsx");
  if (existsSync(pageDemo)) demo = pageDemo;
  const { candidates, declarations } = await shellBuild();
  const excluded = unreached(reachable([entry, docsPage, demo], docsPage));
  const compiled = await compileWith(excluded);
  // Scanning does not build; the compile is used once, because a compile accumulates the candidates it builds.
  const added = new Scanner({ sources: compiled.sources }).scan().filter((candidate) => !candidates.has(candidate));
  if (added.length === 0) return "";
  // Tailwind's licence banner is the shell's too.
  const css = dropDeclarations(compiled.build(added).replace(/\/\*![\s\S]*?\*\//g, ""), declarations);
  const minified = dropRepeatedDeclarations(dropColorMixFallbacks(tailwind.optimize(css, { minify: true }).code.toString())).trim();
  if (minified.includes("</style")) throw new Error(`The inline CSS for ${relative(repo, demo)} would end its <style> element.`);
  return minified;
}
