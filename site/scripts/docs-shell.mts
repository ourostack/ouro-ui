// What the docs' shared sheet (site/src/docs/shell.css) builds: the classes the docs' own pages use, and
// each demo's classes that draw a border, an outline or a corner.
//
// Those last ones can't go in a demo's inline CSS. Where the engine lacks corner-shape, squircleCorners()
// redraws an element's corners, border and focus ring from every rule that sets one of them, so it has to
// see those rules in one sheet: a border width it misses leaves the ring off-centre by that width (#7519).
//
// The build is Tailwind's own compiler and scanner, the ones @tailwindcss/vite uses. They are not a
// dependency of the repository, so they load from @tailwindcss/vite's own dependencies and the
// manifest stays as it is.
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import type { Plugin } from "vite";
import { reachable, unreached } from "./page-css.mts";

export const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const site = join(repo, "site/src");
export const styles = join(site, "styles.css");
export const entry = join(site, "entry-client.tsx");
export const docsPage = join(site, "pages/docs.tsx");
const shellSheet = join(site, "docs/shell.css");
const demos = join(site, "docs/demos");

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
export const tailwind = fromTailwind("@tailwindcss/node") as Tailwind;
const { Scanner } = fromTailwind("@tailwindcss/oxide") as Oxide;

/** styles.css compiled with `@source not` for each excluded path, as shell.css and each page's build compile it. */
export async function compileWith(excluded: string[]): Promise<Compiled> {
  return tailwind.compile(stylesWith(excluded), { base: site, from: styles, onDependency() {} });
}

export function stylesWith(excluded: string[]): string {
  const extra = excluded.map((path) => `@source not "${relative(site, path).replaceAll("\\", "/")}";`).join("\n");
  return `${readFileSync(styles, "utf8")}\n${extra}\n`;
}

/** The classes a build's sources spell. */
export const scan = (compiled: Compiled) => new Scanner({ sources: compiled.sources }).scan();

const EDGE = /^(?:border(?!-(?:spacing|collapse|image))|outline|--tw-(?:border|outline)-style$)/;

/**
 * The candidates of an unoptimised Tailwind build whose own rule draws a border, an outline or a corner. One that
 * clips itself away (sr-only) has no edge to draw, and it also sets a size, which has to stay in its page's order.
 */
export function edgeCandidates(css: string, candidates: string[]): string[] {
  const edges = new Set<string>();
  postcss.parse(css).walkRules((rule) => {
    if (rule.parent?.type === "rule" || !rule.selector.startsWith(".")) return;
    let edge = false;
    let clipped = false;
    rule.walkDecls((declaration) => {
      edge ||= EDGE.test(declaration.prop);
      clipped ||= declaration.prop === "clip-path";
    });
    if (edge && !clipped) edges.add(unescaped(rule.selector.slice(1)));
  });
  return candidates.filter((candidate) => edges.has(candidate));
}

const unescaped = (name: string) => name.replace(/\\(?:([0-9a-f]{1,6})\s?|(.))/gi, (_, code: string | undefined, char: string) => code ? String.fromCodePoint(parseInt(code, 16)) : char);

/** The file that draws a component page's demo: its page-only composition when it has one. */
export function pageDemo(demo: string): string {
  const own = demo.replace(/\.demo\.tsx$/, ".page-demo.tsx");
  return existsSync(own) ? own : demo;
}

let shell: Promise<{ excluded: string[]; candidates: string[]; edges: string[] }> | undefined;

/** What the shell scans, and what it builds: its own classes and the demos' `edges`. */
export function shellCandidates(): Promise<{ excluded: string[]; candidates: string[]; edges: string[] }> {
  return (shell ??= (async () => {
    const excluded = unreached(reachable([entry, docsPage], docsPage));
    const own = new Set(scan(await compileWith(excluded)));
    const drawn = readdirSync(demos).filter((name) => name.endsWith(".demo.tsx")).map((name) => pageDemo(join(demos, name)));
    const all = await compileWith(unreached(reachable([entry, docsPage, ...drawn], docsPage)));
    const added = scan(all).filter((candidate) => !own.has(candidate));
    const edges = edgeCandidates(all.build(added), added).sort();
    return { excluded, candidates: [...own, ...edges], edges };
  })());
}

/** Adds the demos' edge classes to shell.css, so Tailwind builds them there. */
export function docsShellEdges(): Plugin {
  return {
    name: "docs-shell-edges",
    enforce: "pre",
    async load(id) {
      if (id.split("?")[0] !== shellSheet) return;
      const { edges } = await shellCandidates();
      const sources = edges.map((candidate) => {
        const quote = ['"', "'"].find((mark) => !candidate.includes(mark));
        if (!quote || /[{}]/.test(candidate)) throw new Error(`The docs' shell cannot name the class ${candidate} in an @source inline().`);
        return `@source inline(${quote}${candidate}${quote});`;
      });
      return `${readFileSync(shellSheet, "utf8")}\n${sources.join("\n")}\n`;
    },
  };
}
