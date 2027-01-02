import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readRaises, reportDir } from "./size-gate.mjs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const catalog = "site/e2e/catalog.spec.ts";
const patterns = "scripts/pattern-size.mjs";

const cssKind = { home: "voyage", nautilus: "voyage", docs: "docs", "docs-demo": "docs", badge: "docsPage", "message-list": "docsPage", "composed-surface": "docsPage", "accessibility-evidence": "docsPage" };

/**
 * Every size a ceiling-raise line may name, with the line of the constant that holds its ceiling and the key in it.
 * `margin` is any offset the spec adds on top of that constant (`CEILINGS.voyage = MEASURED.voyage + MARGIN`).
 */
export const targets = {};
for (const name of ["home", "nautilus"]) targets[`${name} initial JavaScript, gzip bytes`] = { file: catalog, scope: /^const MEASURED = /, key: "voyage", margin: 512 };
targets["docs initial JavaScript, gzip bytes"] = { file: catalog, scope: /^const MEASURED = /, key: "docs", margin: 512 };
for (const [name, kind] of Object.entries(cssKind)) targets[`${name} CSS, gzip bytes`] = { file: catalog, scope: /^const CSS_CEILINGS = /, key: kind };
targets["docs-shell CSS, gzip bytes"] = { file: catalog, scope: /^const CSS_CEILINGS = /, key: "docsShell" };
for (const pattern of ["dashboard-page", "list-detail-page", "settings-page"]) {
  targets[`${pattern} JavaScript`] = { file: patterns, scope: new RegExp(`^  "${pattern}": `), key: "js" };
  targets[`${pattern} CSS`] = { file: patterns, scope: new RegExp(`^  "${pattern}": `), key: "css" };
}

const line = /^ceiling-raise: (.+?) (?:up to )?\+(\d+) (\S.*)$/;

/** Why a raise line is invalid, or null: it must name a size the gate knows, add a positive number of bytes and say why. */
export function badRaise(text) {
  const m = line.exec(text);
  if (!m) return "write it as `ceiling-raise: <size name> up to +<bytes> <reason>`";
  if (!(m[1] in targets)) return `"${m[1]}" is not a size the gate knows; one of: ${Object.keys(targets).join("; ")}`;
  if (Number(m[2]) <= 0) return "the bytes must be positive";
  return null;
}

/** Evaluates an integer literal or `+` / `*` arithmetic expression (underscores allowed), with `*` binding tighter than `+`. */
export function evaluateExpr(expr) {
  return expr
    .split("+")
    .reduce((sum, term) => sum + term.split("*").reduce((prod, factor) => prod * Number(factor.replace(/[_\s]/g, "")), 1), 0);
}

/** Constant slots grouped by `(file, scope, key)` so shared ceilings fold once and tighten only when every member is measured. */
function targetSlots() {
  const bySlot = new Map();
  for (const [name, target] of Object.entries(targets)) {
    const id = `${target.file}\0${target.scope.source}\0${target.key}`;
    let slot = bySlot.get(id);
    if (!slot) {
      slot = { ...target, names: [] };
      bySlot.set(id, slot);
    }
    slot.names.push(name);
  }
  return [...bySlot.values()];
}

/** The measured bytes from the size check reports in `dir` (`closure.json`, `page-css.json`, `shell-css.json`, `patterns.json`). */
export function readMeasured(dir = reportDir) {
  const measured = {};
  for (const check of ["closure", "page-css", "shell-css", "patterns"]) {
    const file = join(dir, `${check}.json`);
    if (!existsSync(file)) continue;
    for (const [name, entry] of Object.entries(JSON.parse(readFileSync(file, "utf8")))) {
      if (typeof entry?.bytes === "number") measured[name] = entry.bytes;
    }
  }
  return measured;
}

/**
 * Adds the deltas into the constants the sizes' ceilings live in, in `root`, and deletes the folded files. When
 * `measured` (a map of size name to measured bytes on main) is given, tightens each constant whose members are all
 * measured down to `Math.min(folded, maxMeasured)` (accounting for any `margin` when folding raises), reclaiming
 * headroom left by shrinks, gzip sub-additivity, or growth-exact raises without ever raising a ceiling past `folded`.
 * Returns the folded raises.
 */
export function fold(raises, root = repo, dir = join(root, "ceiling-raises"), { measured } = {}) {
  // What an "up to" added is in the size reports, not in its file: folding one would make its rounding room for anybody.
  if (existsSync(dir)) for (const file of readdirSync(dir)) if (/^ceiling-raise: .+ up to \+/m.test(readFileSync(join(dir, file), "utf8"))) throw new Error(`ceiling-fold: ${file} says "up to", and only the size reports know what it added`);
  for (const name of Object.keys(raises)) {
    if (!(name in targets)) throw new Error(`ceiling-fold: "${name}" is not a size the gate knows`);
  }
  const files = new Map();
  for (const slot of targetSlots()) {
    const maxRaise = Math.max(0, ...slot.names.map((name) => raises[name] ?? 0));
    const allMeasured = measured != null && slot.names.every((name) => typeof measured[name] === "number");
    if (maxRaise === 0 && !allMeasured) continue;
    const lines = (files.get(slot.file) ?? readFileSync(join(root, slot.file), "utf8")).split("\n");
    const at = lines.findIndex((l) => slot.scope.test(l));
    if (at < 0) throw new Error(`ceiling-fold: no constant for "${slot.names[0]}" in ${slot.file}`);
    const re = new RegExp(`(\\b${slot.key}: )([^,}]+?)(\\s*[,}])`);
    const match = re.exec(lines[at]);
    if (!match) throw new Error(`ceiling-fold: no ${slot.key} in ${slot.file}: ${lines[at]}`);
    const raw = match[2].trim();
    const current = evaluateExpr(raw);
    const folded = current + maxRaise;
    let next = null;
    if (allMeasured) {
      const maxMeasured = Math.max(...slot.names.map((name) => measured[name]));
      const margin = slot.margin ?? 0;
      // Unraised MEASURED.voyage preserves its MARGIN = 512 noise buffer; folded raises strip slack down to maxMeasured.
      const measuredTarget = Math.max(0, maxRaise > 0 ? maxMeasured - margin : maxMeasured);
      const tightened = Math.min(folded, measuredTarget);
      if (tightened < folded) next = tightened === current ? null : String(tightened);
      else if (maxRaise > 0) next = `${raw} + ${maxRaise}`;
    } else if (maxRaise > 0) {
      next = `${raw} + ${maxRaise}`;
    }
    if (next !== null) {
      lines[at] = lines[at].replace(re, (_, a, _value, end) => `${a}${next}${end}`);
      files.set(slot.file, lines.join("\n"));
    }
  }
  for (const [file, text] of files) writeFileSync(join(root, file), text);
  if (existsSync(dir)) for (const f of readdirSync(dir).filter((f) => f.endsWith(".md"))) rmSync(join(dir, f));
  return raises;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const tighten = args[0] === "--tighten";
  if (args.length > 0 && !tighten) {
    console.error("usage: node scripts/ceiling-fold.mjs [--tighten [report-dir]]");
    process.exit(2);
  }
  const raises = Object.fromEntries(Object.entries(readRaises()).map(([name, { fixed }]) => [name, fixed]));
  const measured = tighten ? readMeasured(args[1] ?? reportDir) : undefined;
  fold(raises, repo, join(repo, "ceiling-raises"), { measured });
  console.log(JSON.stringify(raises));
}
