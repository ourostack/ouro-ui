import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readRaises } from "./size-gate.mjs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const catalog = "site/e2e/catalog.spec.ts";
const patterns = "scripts/pattern-size.mjs";

const cssKind = { home: "voyage", nautilus: "voyage", docs: "docs", "docs-demo": "docs", badge: "docsPage", "message-list": "docsPage", "composed-surface": "docsPage", "accessibility-evidence": "docsPage" };

/** Every size a ceiling-raise line may name, with the line of the constant that holds its ceiling and the key in it. */
export const targets = {};
for (const name of ["home", "nautilus"]) targets[`${name} initial JavaScript, gzip bytes`] = { file: catalog, scope: /^const MEASURED = /, key: "voyage" };
targets["docs initial JavaScript, gzip bytes"] = { file: catalog, scope: /^const MEASURED = /, key: "docs" };
for (const [name, kind] of Object.entries(cssKind)) targets[`${name} CSS, gzip bytes`] = { file: catalog, scope: /^const CSS_CEILINGS = /, key: kind };
targets["docs-shell CSS, gzip bytes"] = { file: catalog, scope: /^const CSS_CEILINGS = /, key: "docsShell" };
for (const pattern of ["dashboard-page", "list-detail-page", "settings-page"]) {
  targets[`${pattern} JavaScript`] = { file: patterns, scope: new RegExp(`^  "${pattern}": `), key: "js" };
  targets[`${pattern} CSS`] = { file: patterns, scope: new RegExp(`^  "${pattern}": `), key: "css" };
}

const line = /^ceiling-raise: (.+?) \+(\d+) (\S.*)$/;

/** Why a raise line is invalid, or null: it must name a size the gate knows, add a positive number of bytes and say why. */
export function badRaise(text) {
  const m = line.exec(text);
  if (!m) return "write it as `ceiling-raise: <size name> +<bytes> <reason>`";
  if (!(m[1] in targets)) return `"${m[1]}" is not a size the gate knows; one of: ${Object.keys(targets).join("; ")}`;
  if (Number(m[2]) <= 0) return "the bytes must be positive";
  return null;
}

/** Adds the deltas into the constants the sizes' ceilings live in, in `root`, and deletes the folded files. Returns the folded raises. */
export function fold(raises, root = repo, dir = join(root, "ceiling-raises")) {
  const files = new Map();
  for (const [name, bytes] of Object.entries(raises)) {
    const { file, scope, key } = targets[name];
    const lines = (files.get(file) ?? readFileSync(join(root, file), "utf8")).split("\n");
    const at = lines.findIndex((l) => scope.test(l));
    if (at < 0) throw new Error(`ceiling-fold: no constant for "${name}" in ${file}`);
    const re = new RegExp(`(\\b${key}: )([^,}]+?)(\\s*[,}])`);
    if (!re.test(lines[at])) throw new Error(`ceiling-fold: no ${key} in ${file}: ${lines[at]}`);
    lines[at] = lines[at].replace(re, (_, a, value, end) => `${a}${value.trim()} + ${bytes}${end}`);
    files.set(file, lines.join("\n"));
  }
  for (const [file, text] of files) writeFileSync(join(root, file), text);
  if (existsSync(dir)) for (const f of readdirSync(dir).filter((f) => f.endsWith(".md"))) rmSync(join(dir, f));
  return raises;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const raises = readRaises();
  fold(raises);
  console.log(JSON.stringify(raises));
}
