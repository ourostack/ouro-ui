// A page's own Tailwind build scans only what the page can render. site/src/styles.css scans every
// registry component and every site file, because the docs show them all. Page stylesheets leave
// out, with `@source not`, what their pages never render, from the same import graph:
//
// - The voyage (site/src/voyage/voyage-tailwind.css) leaves out each registry component, each source
//   file of a component it does render, and each part of the site the voyage's graph never reaches.
//   The home and story pages leave out islands rendered only on other pages.
// - The docs' shell (site/src/docs/shell.css) leaves out what the docs' entry and page modules never
//   reach. A component's own page adds its demo's classes inline (site/scripts/docs-css.mts).
// - The index and live-demo sheets scan the demos those pages can draw; the full docs build follows
//   every glob-loaded demo for the larger compositions.
//
//   node site/scripts/page-css.mts           writes the generated lists
//   node site/scripts/page-css.mts --check   fails when one is stale (site:build runs it)
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { ignoredFolders } from "../../scripts/tree.mjs";
import { NO_PREVIEW } from "../src/components/catalog-preview-exclusions.ts";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const site = join(repo, "site/src");
const components = join(repo, "registry/ouro/components/ouro");
const registry = join(repo, "registry/ouro");
const output = join(site, "voyage/voyage-sources.generated.css");
const voyageStartOutput = join(site, "voyage/start-sources.generated.css");
const docsShellOutput = join(site, "docs/shell-sources.generated.css");
const docsIndexOutput = join(site, "docs/index-sources.generated.css");
const docsDemoOutput = join(site, "docs/demo-sources.generated.css");
const docsFullOutput = join(site, "docs/full-sources.generated.css");
const docsEntries = ["entry-client.tsx", "pages/docs.tsx"].map((file) => join(site, file));

/** Runtime imports and re-exports, including side-effect and dynamic imports, and a worker's `new URL("./x.ts", import.meta.url)`. */
export function specifiers(source: string, name = "source.tsx", dynamic = true): string[] {
  const found = new Set<string>();
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteralLike(node.moduleSpecifier)) {
      found.add(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && !node.isTypeOnly && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
      found.add(node.moduleSpecifier.text);
    } else if (ts.isImportEqualsDeclaration(node) && !node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference) &&
      node.moduleReference.expression && ts.isStringLiteralLike(node.moduleReference.expression)) {
      found.add(node.moduleReference.expression.text);
    } else if (dynamic && ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
      found.add(node.arguments[0].text);
    } else if (dynamic && ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "URL" &&
      node.arguments?.[1]?.getText(file) === "import.meta.url" && ts.isStringLiteralLike(node.arguments[0]!)) {
      found.add(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return [...found];
}

/** Paths named by Vite's glob imports, including typed and array forms. */
export function globSpecifiers(source: string): string[] {
  if (!source.includes("import.meta.glob")) return [];
  const found: string[] = [];
  const file = ts.createSourceFile("sources.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
      ts.isMetaProperty(node.expression.expression) && node.expression.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
      node.expression.expression.name.text === "meta" && node.expression.name.text === "glob") {
      const argument = node.arguments[0];
      const paths = argument && ts.isArrayLiteralExpression(argument) ? argument.elements : argument ? [argument] : [];
      if (paths.length === 0 || paths.some((path) => !ts.isStringLiteralLike(path))) throw new Error("CSS source globs must name literal paths.");
      for (const path of paths) if (ts.isStringLiteralLike(path)) found.push(path.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

const EXTENSIONS = ["", ".tsx", ".ts", ".mts", "/index.tsx", "/index.ts"];

/** The file a specifier names from `from`, or undefined for a package, a virtual module or a missing file. */
function resolveSpecifier(specifier: string, from: string): string | undefined {
  const path = specifier.replace(/\?.*$/, "");
  let base: string;
  if (path.startsWith("@/")) base = join(repo, path.slice(2));
  else if (path.startsWith(".")) base = resolve(dirname(from), path);
  else return undefined;
  for (const extension of EXTENSIONS) {
    const candidate = base + extension;
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return undefined;
}

const inside = (file: string, dir: string) => file === dir || file.startsWith(`${dir}${sep}`);
// A folder .gitignore ignores (a test's .tmp scratch) is never part of the source, so it cannot change the lists.
const children = (dir: string) =>
  readdirSync(dir)
    .filter((name) => !ignoredFolders.has(name))
    .sort()
    .map((name) => join(dir, name));

/** Files matched by a local, single-directory Vite glob; unsupported patterns fail rather than omit a demo. */
function resolveGlob(specifier: string, from: string): string[] {
  if (!specifier.includes("*")) {
    const file = resolveSpecifier(specifier, from);
    if (!file) throw new Error(`Cannot resolve ${specifier} from ${relative(repo, from)}.`);
    return [file];
  }
  const path = specifier.startsWith("@/") ? join(repo, specifier.slice(2)) : resolve(dirname(from), specifier);
  const directory = dirname(path);
  const name = basename(path);
  if (directory.includes("*") || name.includes("**") || /[?[\]{}]/.test(path)) {
    throw new Error(`Unsupported CSS source glob ${specifier} in ${relative(repo, from)}.`);
  }
  const pattern = new RegExp(`^${name.split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
  const files = children(directory).filter((file) => pattern.test(basename(file)));
  if (files.length === 0) throw new Error(`CSS source glob ${specifier} in ${relative(repo, from)} matches no files.`);
  return files;
}

/**
 * Every file the voyage's module graph reaches, dynamic imports included: from the client entry
 * (which renders the page) and the page module, but not into the other pages' modules, which the
 * entry imports only to render those pages.
 */
export function reachable(entries: string[], page: string, includeGlobs = false, skipDynamicFrom: ReadonlySet<string> = new Set()): Set<string> {
  const seen = new Set<string>();
  const pages = join(site, "pages");
  const visit = (file: string) => {
    if (seen.has(file)) return;
    if (inside(file, pages) && file !== page) return;
    seen.add(file);
    if (!/\.(tsx?|mts)$/.test(file)) return;
    const source = readFileSync(file, "utf8");
    for (const specifier of specifiers(source, file, !skipDynamicFrom.has(file))) {
      const target = resolveSpecifier(specifier, file);
      if (target) visit(target);
    }
    if (includeGlobs) {
      for (const glob of globSpecifiers(source)) {
        if (glob.startsWith("!") || !/\.(tsx?|mts)$/.test(glob)) continue;
        for (const target of resolveGlob(glob, file)) visit(target);
      }
    }
  };
  for (const entry of entries) visit(entry);
  return seen;
}


/** What the voyage never renders: the registry components, registry folders and site parts its graph does not reach. */
export function unreached(files: Set<string>): string[] {
  const reachedAny = (dir: string) => [...files].some((file) => inside(file, dir));
  const left: string[] = [];
  // A component the voyage renders is followed into, so a part of it the voyage never imports (a
  // sibling component in the same folder, a part only other layouts use) adds none of its classes.
  const sourceOnly = (path: string) => /\.tsx?$/.test(path) && !/\.(test|stories|test-d)\.tsx?$/.test(path);
  const within = (dir: string) => {
    for (const path of children(dir)) {
      if (statSync(path).isDirectory()) {
        if (!reachedAny(path)) left.push(path);
        else within(path);
      } else if (sourceOnly(path) && !files.has(path)) left.push(path);
    }
  };
  for (const dir of children(components)) {
    if (!statSync(dir).isDirectory()) continue;
    if (!reachedAny(dir)) left.push(dir);
    else within(dir);
  }
  for (const dir of children(registry)) {
    if (dir === dirname(components) || !statSync(dir).isDirectory()) continue;
    if (!reachedAny(dir)) left.push(dir);
    else within(dir);
  }
  // The site, folder by folder: a folder the graph partly reaches is followed into.
  const walk = (dir: string) => {
    for (const path of children(dir)) {
      if (/\.(test|stories)\.tsx?$/.test(path) || /\.css$/.test(path)) continue;
      if (!reachedAny(path)) left.push(path);
      else if (statSync(path).isDirectory()) walk(path);
    }
  };
  walk(site);
  return left;
}

/** The generated stylesheet at `file`: one `@source not` per path, relative to that file. */
export function render(paths: string[], file: string, header: string[]): string {
  const lines = paths.map((path) => `@source not "${relative(dirname(file), path).replaceAll("\\", "/")}";`);
  return [...header.map((line) => `/* ${line} */`), ...lines, ""].join("\n");
}

export function generate(): string {
  const page = join(site, "pages/voyage.tsx");
  return render(
    unreached(reachable([join(site, "entry-client.tsx"), page], page)),
    output,
    ["Generated by site/scripts/page-css.mts from the voyage's import graph. Do not edit.", "What the voyage page never renders, so its Tailwind build (voyage-tailwind.css) scans none of it."],
  );
}

/** Island modules rendered by the home and story branches of VoyagePage. */
function voyageStartIslands(): string[] {
  const page = join(site, "pages/voyage.tsx");
  const islands = join(site, "voyage/chapters/island.tsx");
  const parse = (file: string) => ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const pageSource = parse(page);
  const islandSource = parse(islands);
  const islandImport = pageSource.statements.find((statement) =>
    ts.isImportDeclaration(statement) && ts.isStringLiteralLike(statement.moduleSpecifier) &&
    resolveSpecifier(statement.moduleSpecifier.text, page) === islands);
  if (!islandImport || !ts.isImportDeclaration(islandImport) || !islandImport.importClause?.namedBindings ||
    !ts.isNamedImports(islandImport.importClause.namedBindings)) {
    throw new Error("The voyage must import its islands by name; update its CSS source graph.");
  }
  const names = new Map(islandImport.importClause.namedBindings.elements.map((element) => [element.name.text, element.propertyName?.text ?? element.name.text]));
  const branches: ts.ConditionalExpression[] = [];
  const findBranch = (node: ts.Node) => {
    if (ts.isConditionalExpression(node) && ts.isIdentifier(node.condition) && node.condition.text === "nautilus") branches.push(node);
    ts.forEachChild(node, findBranch);
  };
  findBranch(pageSource);
  if (branches.length !== 1) throw new Error("The voyage must have one home/story branch; update its CSS source graph.");
  const used = new Set<string>();
  const findUses = (node: ts.Node) => {
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && ts.isIdentifier(node.tagName)) {
      const name = names.get(node.tagName.text);
      if (name) used.add(name);
    }
    ts.forEachChild(node, findUses);
  };
  findUses(branches[0]!.whenTrue);
  findUses(branches[0]!.whenFalse);
  const modules = new Map<string, string>();
  for (const statement of islandSource.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || !used.has(declaration.name.text) || !declaration.initializer) continue;
      const imports = specifiers(declaration.initializer.getText(islandSource), islands);
      const file = imports.length === 1 ? resolveSpecifier(imports[0]!, islands) : undefined;
      if (!file) throw new Error(`The ${declaration.name.text} island needs one literal module import for its CSS.`);
      modules.set(declaration.name.text, file);
    }
  }
  if (!used.size || modules.size !== used.size) throw new Error("A home/story island has no module for its CSS; update the voyage source graph.");
  return [...modules.values()];
}

/** What the home and story pages never render, including islands on the other voyage pages. */
export function generateVoyageStart(): string {
  const page = join(site, "pages/voyage.tsx");
  const islands = join(site, "voyage/chapters/island.tsx");
  const files = reachable([join(site, "entry-client.tsx"), page, ...voyageStartIslands()], page, false, new Set([islands]));
  return render(
    unreached(files),
    voyageStartOutput,
    [
      "Generated by site/scripts/page-css.mts from the home and story pages' import graph. Do not edit.",
      "What the home and story pages never render, so their Tailwind build scans none of it.",
    ],
  );
}

/** The docs' shell: what no docs page's shared stylesheet renders (the docs' entry and page modules, not their demos). */
export function generateDocsShell(): string {
  return render(
    unreached(reachable(docsEntries, docsEntries[1]!)),
    docsShellOutput,
    [
      "Generated by site/scripts/page-css.mts from the docs' import graph (entry-client.tsx and pages/docs.tsx). Do not edit.",
      "What no docs page's shell renders, so its Tailwind build (shell.css) scans none of it. A component's demo adds its own classes inline.",
    ],
  );
}

/** A docs page's demo closure, without unrelated pages or renderers it cannot use. */
function docsSubset(demos: string[], output: string, page: string): string {
  const files = reachable(docsEntries, docsEntries[1]!);
  const selectable = reachable(demos, docsEntries[1]!, true);
  for (const file of selectable) files.add(file);
  for (const file of ["components/lost-at-sea.tsx", "docs/markdown-table.tsx"].map((name) => join(site, name))) {
    if (selectable.has(file)) throw new Error(`The ${page} can render ${relative(repo, file)}; include it in its CSS sources.`);
    files.delete(file);
  }
  return render(
    unreached(files),
    output,
    [
      `Generated by site/scripts/page-css.mts from the ${page}'s import graph. Do not edit.`,
      `What the ${page} never renders, so its Tailwind build scans none of it.`,
    ],
  );
}

/** The components index draws ordinary demos, except those that cannot make a preview. */
export function generateDocsIndex(): string {
  const demos = children(join(site, "docs/demos"))
    .filter((file) => file.endsWith(".demo.tsx") && !NO_PREVIEW.has(basename(file, ".demo.tsx")));
  return docsSubset(demos, docsIndexOutput, "components index");
}

/** The live demo page can draw every demo, including its page-only compositions. */
export function generateDocsDemo(): string {
  const demos = children(join(site, "docs/demos")).filter((file) => /\.(?:page-)?demo\.tsx$/.test(file));
  return docsSubset(demos, docsDemoOutput, "live demo page");
}

/** The full docs: every page and glob-loaded demo, without unrelated site sources. */
export function generateDocsFull(): string {
  const files = reachable(docsEntries, docsEntries[1]!, true);
  const omitted = ["components/lost-at-sea.tsx", "docs/markdown-table.tsx"].map((file) => join(site, file));
  const demos = children(join(site, "docs/demos")).filter((file) => /\.(?:page-)?demo\.tsx$/.test(file));
  const selectable = reachable(
    [...demos, ...["chat-demo.tsx", "call-demo.tsx", "calendar-demo.tsx"].map((file) => join(site, "docs", file))],
    docsEntries[1]!,
    true,
  );
  for (const file of omitted) {
    if (selectable.has(file)) throw new Error(`The full docs can render ${relative(repo, file)}; include it in their CSS sources.`);
    files.delete(file);
  }
  return render(
    unreached(files),
    docsFullOutput,
    [
      "Generated by site/scripts/page-css.mts from the docs' import graph and its glob-loaded demos. Do not edit.",
      "What the docs' full build never renders, so its Tailwind build scans none of it.",
    ],
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const outputs = [
    ["site/src/voyage/voyage-sources.generated.css", output, generate()],
    ["site/src/voyage/start-sources.generated.css", voyageStartOutput, generateVoyageStart()],
    ["site/src/docs/shell-sources.generated.css", docsShellOutput, generateDocsShell()],
    ["site/src/docs/index-sources.generated.css", docsIndexOutput, generateDocsIndex()],
    ["site/src/docs/demo-sources.generated.css", docsDemoOutput, generateDocsDemo()],
    ["site/src/docs/full-sources.generated.css", docsFullOutput, generateDocsFull()],
  ] as const;
  if (process.argv.includes("--check")) {
    for (const [name, file, css] of outputs) {
      if (!existsSync(file) || readFileSync(file, "utf8") !== css) {
        console.error(`${name} is stale: run node site/scripts/page-css.mts and commit it.`);
        process.exit(1);
      }
    }
    console.log("the voyage's and the docs' CSS sources are current");
  } else {
    for (const [, file, css] of outputs) writeFileSync(file, css);
    console.log(`wrote ${outputs.map(([, file]) => relative(repo, file)).join(" and ")}`);
  }
}
