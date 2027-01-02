// Core's A2UI module, vendored as one file. Core (ourostack/ouro-ui-core) splits it into src/composed.mts (Ouro's own
// composed-UI tree), its adapters, Ouro Fluid and the released screen module, which import each other with relative `.mts` paths. An app
// that adds a registry item must not need `allowImportingTsExtensions`, so web ships them joined into one file
// with no relative imports: each module's text in order, with the imports and re-exports between them taken out.
// Nothing else changes, so every line is still core's.
//
//   node scripts/core-bundle.mts --update <tag>   fetch core's files at <tag>, write them and pin them in core.json
//   node scripts/core-bundle.mts --check          fetch the pinned tag again and fail if a vendored file differs
//
// test/fixtures/a2ui/core.json pins the tag, each source's SHA-256 and each written file's; test/a2ui.test.ts checks
// the written files against those pins on every run.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as ts from "./ts71.mts";

export type Module = { path: string; source: string };

/** The names a module declares at its top level. */
function declared(file: ts.SourceFile): string[] {
  const names: string[] = [];
  for (const statement of file.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name)) names.push(declaration.name.text);
    } else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isEnumDeclaration(statement)) && statement.name) {
      names.push(statement.name.text);
    }
  }
  return names;
}

const relative = (node: ts.Statement): boolean =>
  (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && !!node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text.startsWith(".");

/**
 * Joins modules, each after the ones it imports, into one: every import and re-export between them is taken out, since
 * the names are then declared and exported in the same file. Throws when two modules declare the same name, when a
 * module imports one that is not given, or when a re-export renames (which joining cannot keep).
 */
export function bundleCore(modules: Module[], banner: string): string {
  const seen = new Map<string, string>();
  const given = new Set(modules.map((module) => module.path.split("/").at(-1)));
  if (given.has("composed.mts")) given.add("ouro-composed.mts");
  const parts = modules.map((module, index) => {
    const file = ts.createSourceFile(module.path, module.source, ts.ScriptKind.TS);
    for (const name of declared(file)) {
      const other = seen.get(name);
      if (other) throw new Error(`${module.path} and ${other} both declare ${name}; they cannot share one file.`);
      seen.set(name, module.path);
    }
    let text = module.source;
    const cuts = file.statements.filter(relative).reverse();
    for (const statement of cuts) {
      const specifier = ((statement as ts.ImportDeclaration | ts.ExportDeclaration).moduleSpecifier as ts.StringLiteral).text;
      if (!given.has(specifier.split("/").at(-1))) throw new Error(`${module.path} imports ${specifier}, which is not bundled.`);
      if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause) && statement.exportClause.elements.some((element) => element.propertyName)) {
        throw new Error(`${module.path} re-exports ${specifier} under another name; joining cannot keep that.`);
      }
      let end = statement.getEnd();
      if (text[end] === "\n") end += 1;
      // A blank line on both sides of the cut becomes one.
      if (text[end] === "\n" && text.slice(0, statement.getStart()).endsWith("\n\n")) end += 1;
      text = text.slice(0, statement.getStart()) + text.slice(end);
    }
    if (index > 0) return text;
    // No comment goes before the first statement (shadcn's CLI drops it when the registry installs the file), so the
    // banner follows it.
    const first = file.statements[0]!;
    const end = first.getEnd() + (text[first.getEnd()] === "\n" ? 1 : 0);
    return `${text.slice(0, end)}\n${banner}\n${text.slice(end)}`;
  });
  return parts.map((part) => part.replace(/\n+$/, "\n")).join("\n");
}

/** Core's app-host protocol, kept apart from a2ui-core.ts so an app with no host doesn't carry it. */
export const APP_HOST = { path: "registry/ouro/lib/ouro/app-host-core.ts", from: "dist/hx/ouro-app-host.mts" };

/** Core's reference host, which the app-host model's test compares it with. No app gets it. */
export const APP_HOST_REFERENCE = { path: "test/fixtures/a2ui/app-host-reference.ts", from: "src/app-host-reference.mts" };

const A2UI_CORE = "@/registry/ouro/lib/ouro/a2ui-core";
const APP_HOST_IMPORTS: Record<string, string> = { "ouro-composed.mts": A2UI_CORE, "ouro-screen.mts": A2UI_CORE };
const REFERENCE_IMPORTS: Record<string, string> = { "app-host.mts": "@/registry/ouro/lib/ouro/app-host-core", "composed.mts": A2UI_CORE, "screen.mts": A2UI_CORE };

/**
 * One of core's app-host modules: its imports first, read from web's copies (`from`) instead of core's own files, then the
 * banner, then the rest as core wrote it, with `BigInt(1)` for `1n`: an app that targets less than ES2020, as Next's do,
 * can't compile the short form. Throws when it imports a file `from` does not name.
 */
export function appHostModule(source: string, banner: string, from: Record<string, string> = APP_HOST_IMPORTS): string {
  const file = ts.createSourceFile("ouro-app-host.mts", source, ts.ScriptKind.TS);
  const imports = file.statements.filter(relative);
  if (!imports.length) throw new Error("ouro-app-host.mts no longer imports core's composed and screen modules.");
  const lines = imports.map((statement) => {
    const specifier = (statement as ts.ImportDeclaration).moduleSpecifier as ts.StringLiteral;
    const here = from[specifier.text.split("/").at(-1)!];
    if (!here) throw new Error(`ouro-app-host.mts imports ${specifier.text}, which web has no copy of.`);
    return source.slice(statement.getStart(), statement.getEnd()).replace(specifier.text, here);
  });
  const rest = [...imports].reverse().reduce((text, statement) => text.slice(0, statement.getStart()) + text.slice(statement.getEnd() + 1), source);
  return `${lines.join("\n")}\n\n${banner}\n\n${calledBigInts(rest).replace(/\n{3,}/g, "\n\n")}`;
}

function calledBigInts(source: string): string {
  const found: ts.Node[] = [];
  const file = ts.createSourceFile("ouro-app-host.mts", source, ts.ScriptKind.TS);
  const visit = (node: ts.Node) => {
    if (node.kind === ts.SyntaxKind.BigIntLiteral) found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found.reverse().reduce((text, node) => `${text.slice(0, node.getStart(file))}BigInt(${text.slice(node.getStart(file), node.getEnd() - 1)})${text.slice(node.getEnd())}`, source);
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export type Pin = { from: string; sha256: string; bundled?: Record<string, string> };
export type Core = { repository: string; coreTag: string; note: string; files: Record<string, Pin> };

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const corePath = join(root, "test/fixtures/a2ui/core.json");

async function fetchCore(repository: string, tag: string, path: string): Promise<string> {
  const url = path.startsWith("dist/")
    ? `https://github.com/${repository}/releases/download/${tag}/${path.split("/").at(-1)}`
    : `https://raw.githubusercontent.com/${repository}/${tag}/${path}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.text();
}

/** The modules a bundled file joins, in dependency order, including core's released screen contract. */
export const A2UI_MODULES = ["src/composed.mts", "src/mcp-app.mts", "src/a2ui.mts", "src/fluid.mts", "dist/composed/ouro-screen.mts"];

const appHostBanner = (repository: string, tag: string, from: string) =>
  [
    `// Vendored from ${repository} ${tag}: ${from}, with its imports read from web's copies and its BigInts called, by scripts/core-bundle.mts.`,
    "// Never edit it: run `node scripts/core-bundle.mts --update <tag>`.",
  ].join("\n");

const bannerFor = (repository: string, tag: string) =>
  [
    `// Vendored from ${repository} ${tag}: ${A2UI_MODULES.join(", ")}, joined into one file by scripts/core-bundle.mts`,
    "// with the imports between them taken out. Never edit it: run `node scripts/core-bundle.mts --update <tag>`.",
  ].join("\n");

/** Every file core.json pins, as core's release at `tag` writes it, each of core's files read by `fetchFile`. */
export async function build(core: Core, tag: string, fetchFile: (path: string) => Promise<string> = (path) => fetchCore(core.repository, tag, path)): Promise<{ files: Record<string, string>; pins: Record<string, Pin> }> {
  const files: Record<string, string> = {};
  const pins: Record<string, Pin> = {};
  for (const [path, pin] of Object.entries(core.files)) {
    if (path === "registry/ouro/lib/ouro/a2ui-core.ts") {
      const modules = await Promise.all(A2UI_MODULES.map(async (from) => ({ path: from, source: await fetchFile(from) })));
      files[path] = bundleCore(modules, bannerFor(core.repository, tag));
      pins[path] = { from: "src/a2ui.mts", bundled: Object.fromEntries(modules.map((module) => [module.path, sha256(module.source)])), sha256: sha256(files[path]) };
    } else if (path === APP_HOST.path || path === APP_HOST_REFERENCE.path) {
      const source = await fetchFile(pin.from);
      files[path] = appHostModule(source, appHostBanner(core.repository, tag, pin.from), path === APP_HOST.path ? APP_HOST_IMPORTS : REFERENCE_IMPORTS);
      pins[path] = { from: pin.from, bundled: { [pin.from]: sha256(source) }, sha256: sha256(files[path]) };
    } else {
      files[path] = await fetchFile(pin.from);
      pins[path] = { from: pin.from, sha256: sha256(files[path]) };
    }
  }
  const bundle = pins["registry/ouro/lib/ouro/a2ui-core.ts"]?.bundled;
  const released = pins["registry/ouro/lib/ouro/ouro-composed.mts"];
  if (bundle && released && bundle["src/composed.mts"] !== released.sha256) {
    throw new Error("Core's released ouro-composed.mts differs from src/composed.mts; reconcile the bundled module before updating.");
  }
  return { files, pins };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const core = JSON.parse(readFileSync(corePath, "utf8")) as Core;
  const [mode, tag] = process.argv.slice(2);
  if (mode === "--update" && tag) {
    const { files, pins } = await build(core, tag);
    for (const [path, text] of Object.entries(files)) writeFileSync(join(root, path), text);
    writeFileSync(corePath, `${JSON.stringify({ ...core, coreTag: tag, files: pins }, null, 2)}\n`);
    console.log(`Vendored ${Object.keys(files).length} files from ${core.repository} ${tag}.`);
  } else if (mode === "--check") {
    const { files } = await build(core, core.coreTag);
    const differ = Object.entries(files).filter(([path, text]) => readFileSync(join(root, path), "utf8") !== text).map(([path]) => path);
    if (differ.length > 0) {
      console.error(`${differ.join(", ")} differ from ${core.repository} ${core.coreTag}. Fix: node scripts/core-bundle.mts --update ${core.coreTag}`);
      process.exit(1);
    }
    console.log(`${Object.keys(files).length} vendored files match ${core.repository} ${core.coreTag}.`);
  } else {
    console.error("Usage: node scripts/core-bundle.mts --update <tag> | --check");
    process.exit(2);
  }
}
