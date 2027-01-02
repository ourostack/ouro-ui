// The gzip size of the stylesheets each built page links, and the <style> it inlines in its head, against the
// ceilings site/e2e/catalog.spec.ts holds the loaded pages to (CSS_CEILINGS), read from a build with no
// browser, so fresh-main.mjs can check them on a merge of two pull requests in seconds. Judged the same way as
// site/e2e/catalog.spec.ts's own CSS sizes (scripts/size-gate.mjs): this pull request's CSS fails for its own
// growth past budget over its base (fresh-main.mjs merges the newest main in first, so that growth includes any
// commit that landed on main since this pull request's own e2e job measured its base), and also, whatever its base,
// when its CSS is over its ceiling: a ceiling main was already over before this pull request, or that another pull
// request racing this one to main tips it over, still fails here, not only size-ceilings.yml's issue after CI on
// main. With no base report to compare with (no CI run has fetched one, or this ran by hand), the ceiling alone
// decides, as size-gate.mjs's judgeSizes does everywhere else.
//
//   node scripts/size-budget.mjs [site/dist]
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { evaluateExpr } from "./ceiling-fold.mjs";
import { gateMode, judgeSizes, readBase } from "./size-gate.mjs";

/** Each page measured: its built HTML, its ceiling kind, the size-gate.mjs check it is judged with, and, for the
 * shell alone, the one sheet it links. */
export const pages = [
  { name: "home", kind: "voyage", check: "page-css", file: "index.html" },
  { name: "nautilus", kind: "voyage", check: "page-css", file: "nautilus/index.html" },
  { name: "docs", kind: "docs", check: "page-css", file: "docs/index.html" },
  { name: "docs-demo", kind: "docs", check: "shell-css", file: "docs/demo/index.html" },
  { name: "badge", kind: "docsPage", check: "shell-css", file: "docs/badge/index.html" },
  { name: "message-list", kind: "docsPage", check: "shell-css", file: "docs/message-list/index.html" },
  { name: "composed-surface", kind: "docsPage", check: "shell-css", file: "docs/composed-surface/index.html" },
  { name: "accessibility-evidence", kind: "docsPage", check: "shell-css", file: "docs/accessibility-evidence/index.html" },
  { name: "docs-shell", kind: "docsShell", check: "shell-css", file: "docs/badge/index.html", sheet: /(^|\/)docs-shell-/ },
];

/** The ceilings in catalog.spec.ts's CSS_CEILINGS, in bytes. */
export function readCeilings(spec) {
  const line = spec.match(/const CSS_CEILINGS = \{([^}]*)\}/)?.[1];
  if (!line) throw new Error("catalog.spec.ts has no CSS_CEILINGS.");
  return Object.fromEntries([...line.matchAll(/(\w+):\s*([^,]+)/g)].map(([, kind, bytes]) => [kind, evaluateExpr(bytes)]));
}

/** The pull request's CSS growth budget, catalog.spec.ts's CSS_MARGIN, in bytes. */
export function readMargin(spec) {
  const margin = spec.match(/const CSS_MARGIN = (\d+);/)?.[1];
  if (!margin) throw new Error("catalog.spec.ts has no CSS_MARGIN.");
  return Number(margin);
}

/** The stylesheet files a page's HTML links, as paths inside the build. */
export function linkedStyles(html) {
  return [...html.matchAll(/<link\b[^>]*>/g)]
    .map(([tag]) => tag)
    .filter((tag) => /rel="?stylesheet/.test(tag))
    .map((tag) => tag.match(/href="?([^"\s>]+)/)?.[1])
    .filter(Boolean)
    .map((href) => href.replace(/^\/(ouro-ui\/)?/, ""));
}

/** The CSS a page's head inlines in <style> elements. */
export function inlineStyles(html) {
  const head = html.slice(0, html.indexOf("</head>"));
  return [...head.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(([, css]) => css).join("");
}

/** Each page's CSS in gzip bytes, with the ceiling it must stay within and whether it does. */
export function measure(dist, ceilings) {
  return pages.map(({ name, kind, file, sheet, check }) => {
    const html = readFileSync(resolve(dist, file), "utf8");
    // The closure check counts unique requests. The catalog's shell check counts each link in the head.
    const links = check === "shell-css" ? linkedStyles(html.slice(0, html.indexOf("</head>"))) : [...new Set(linkedStyles(html))];
    if (!links.length) throw new Error(`${file}: no stylesheet found for ${name}`);
    if (sheet && !sheet.test(links[0])) throw new Error(`${file}: first stylesheet must be the docs-shell sheet`);
    const sheets = sheet ? [links[0]] : links;
    const sheetBytes = sheets.reduce((sum, path) => sum + gzipSync(readFileSync(resolve(dist, path))).byteLength, 0);
    const inline = sheet ? "" : inlineStyles(html);
    const bytes = sheetBytes + (inline ? gzipSync(inline).byteLength : 0);
    return { name, bytes, ceiling: ceilings[kind], ok: bytes <= ceilings[kind] };
  });
}

/**
 * Judges each measured page against its growth budget and effective ceiling. `fresh-main` merges newer `main` commits
 * on top of the pull request's pre-merge base report, so exact-raise slack is disabled here (just as in merge groups):
 * the pull request's own `e2e` job checks its raises against its actual base commit, while this gate catches any
 * combined ceiling or budget breach on the merged tree.
 */
export function judgeBudget(results, { mode = gateMode(), baseFor = readBase, raises, budget }) {
  const byCheck = new Map();
  for (const { name, check } of pages) byCheck.set(check, [...(byCheck.get(check) ?? []), name]);
  const lines = [];
  const tips = [];
  let ok = true;
  for (const [check, names] of byCheck) {
    const sizes = Object.fromEntries(names.map((name) => [`${name} CSS, gzip bytes`, { ...results.find((result) => result.name === name), budget }]));
    const base = baseFor(check);
    // Without the exact sizes of the base nothing here says whose bytes are over, so e2e and the merge queue, which find out, decide.
    const verdict = judgeSizes(sizes, { mode: base && !(base.origin?.behind > 0) ? mode : mode === "pull" ? "main" : mode, base, ...(raises === undefined ? {} : { raises }), own: false });
    lines.push(...verdict.lines);
    tips.push(...verdict.tips);
    if (!verdict.ok) ok = false;
  }
  return { ok, lines, tips };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const spec = readFileSync("site/e2e/catalog.spec.ts", "utf8");
  const ceilings = readCeilings(spec);
  const budget = readMargin(spec);
  const results = measure(process.argv[2] ?? "site/dist", ceilings);
  for (const { name, bytes, ceiling, ok } of results) console.log(`${ok ? "ok  " : "FAIL"} ${name} CSS ${bytes} of ${ceiling} gzip bytes`);
  const verdict = judgeBudget(results, { budget });
  for (const line of verdict.lines) console.log(`css-size-gate ${line}`);
  for (const tip of verdict.tips) console.log(`::warning title=Pull request tips a size ceiling::${tip}`);
  if (!verdict.ok) process.exit(1);
}
