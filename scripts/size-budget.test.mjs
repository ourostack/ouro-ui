import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { scratchDir } from "./scratch.mjs";
import { inlineStyles, judgeBudget, linkedStyles, measure, pages, readCeilings, readMargin } from "./size-budget.mjs";

test("the CSS ceilings are read in bytes for every kind of page, written in KiB or in bytes", () => {
  assert.deepEqual(readCeilings("const CSS_CEILINGS = { voyage: 47 * 1024, docs: 50 * 1024, docsShell: 26 * 1024, docsPage: 36 * 1024 } as const;"), {
    voyage: 47 * 1024,
    docs: 50 * 1024,
    docsShell: 26 * 1024,
    docsPage: 36 * 1024,
  });
  assert.deepEqual(readCeilings("const CSS_CEILINGS = { voyage: 61598, docs: 62710, docsShell: 31386, docsPage: 38 * 1024 } as const;"), {
    voyage: 61598,
    docs: 62710,
    docsShell: 31386,
    docsPage: 38 * 1024,
  });
  assert.deepEqual(readCeilings("const CSS_CEILINGS = { voyage: 61_588, docs: 64648 + 97 } as const;"), { voyage: 61_588, docs: 64_745 }, "a raise folded in as a sum (ceiling-fold.mjs)");
  assert.throws(() => readCeilings("const other = 1;"), /no CSS_CEILINGS/);
});

test("the CSS growth budget is read from CSS_MARGIN, in bytes", () => {
  assert.equal(readMargin("const CSS_MARGIN = 512;"), 512);
  assert.throws(() => readMargin("const other = 1;"), /no CSS_MARGIN/);
});

test("each page is judged with the same size-gate.mjs check name catalog.spec.ts writes for the same key", () => {
  // page-css is the closure test's key for home/nautilus/docs; shell-css is the shell test's key for every docs page,
  // badge included (it shares the shell test's "badge CSS, gzip bytes" key, not the closure test's).
  assert.deepEqual(
    pages.map(({ name, check }) => `${check}:${name}`),
    ["page-css:home", "page-css:nautilus", "page-css:docs", "shell-css:docs-demo", "shell-css:badge", "shell-css:message-list", "shell-css:composed-surface", "shell-css:accessibility-evidence", "shell-css:docs-shell"],
  );
});

test("fresh-main catches a demo-only CSS breach and counts each docs page's linked and inline CSS like the catalog", () => {
  const dist = scratchDir("ouro-css-pages-");
  const write = (file, text) => {
    mkdirSync(dirname(join(dist, file)), { recursive: true });
    writeFileSync(join(dist, file), text);
  };
  const bytes = (css) => gzipSync(css).byteLength;
  const sheet = "body{color:green}";
  const extra = "div{display:grid}";
  write("docs-shell-1.css", sheet);
  write("docs-demo-1.css", sheet);
  write("extra.css", extra);
  for (const file of ["index.html", "nautilus/index.html", "docs/index.html", "docs/badge/index.html"]) {
    write(file, '<head><link rel="stylesheet" href="/docs-shell-1.css"></head>');
  }
  const paths = { "docs-demo": "demo", "message-list": "message-list", "composed-surface": "composed-surface", "accessibility-evidence": "accessibility-evidence" };
  for (const path of Object.values(paths)) {
    const first = path === "demo" ? "demo" : "shell";
    write(`docs/${path}/index.html`, `<head><link rel="stylesheet" href="/docs-${first}-1.css"><link rel="stylesheet" href="/extra.css"><style>.${path}</style><style>{color:red}</style></head><body><link rel="stylesheet" href="/ignored.css"><style>ignored</style></body>`);
  }
  const demoBytes = bytes(sheet) + bytes(extra) + bytes(".demo{color:red}");
  const sizes = measure(dist, { voyage: 1000, docs: demoBytes - 1, docsPage: 1000, docsShell: 1000 });
  for (const [name, path] of Object.entries(paths)) {
    assert.equal(sizes.find((row) => row.name === name)?.bytes, bytes(sheet) + bytes(extra) + bytes(`.${path}{color:red}`), name);
  }
  const base = Object.fromEntries(sizes.map(({ name, ceiling }) => [`${name} CSS, gzip bytes`, { bytes: ceiling, ceiling, budget: 512, settled: ceiling, raises: {} }]));
  const judge = (raises) => judgeBudget(sizes, { mode: "pull", baseFor: () => base, raises, budget: 512 });
  const over = judge({});
  assert.equal(over.ok, false);
  assert.deepEqual(over.lines.filter((line) => line.includes("past its ceiling")).map((line) => line.split(" ")[0]), ["docs-demo"]);
  assert.equal(judge({ "docs-demo CSS, gzip bytes": { fixed: 0, extra: 0, upTo: { "a.md": 1 } } }).ok, true);
  assert.equal(judgeBudget(sizes, { mode: "pull", baseFor: () => null, raises: {}, budget: 512 }).ok, true, "with no exact base it only says the sizes: e2e decides");
  const shell = '<link rel="stylesheet" href="/docs-shell-1.css">';
  write("docs/badge/index.html", `<head>${shell}${shell}</head>`);
  const duplicate = measure(dist, {});
  assert.equal(duplicate.find((row) => row.name === "badge").bytes, 2 * bytes(sheet));
  assert.equal(duplicate.find((row) => row.name === "docs-shell").bytes, bytes(sheet));
  write("docs/badge/index.html", `<head><link rel="stylesheet" href="/extra.css">${shell}</head>`);
  assert.throws(() => measure(dist, {}), /first stylesheet.*docs-shell/);
  write("docs/demo/index.html", "<head></head>");
  assert.throws(() => measure(dist, {}), /no stylesheet found for docs-demo/);
});

test("a page's inline CSS is the <style> in its head, not one in its body", () => {
  assert.equal(inlineStyles("<html><head><style>a{b:c}</style></head><body><style>x{y:z}</style></body></html>"), "a{b:c}");
});

test("a page's linked stylesheets are read from its built HTML", () => {
  assert.deepEqual(linkedStyles('<link rel="stylesheet" crossorigin href="/assets/docs-shell-1.css" /><link rel="modulepreload" href="/x.js">'), [
    "assets/docs-shell-1.css",
  ]);
});

test("judgeBudget lets newer main commits' raises count, which this pull request can't be blamed for, and still fails a page past every raise", () => {
  const name = "home CSS, gzip bytes";
  const results = pages.map((page) => ({ name: page.name, bytes: 100, ceiling: 200, ok: true }));
  const row = { bytes: 62_423, ceiling: 61_588, budget: 512, settled: 62_423, raises: { "main.md": { upTo: 850, measured: 835 } } };
  const baseFor = (check) => Object.fromEntries(pages.filter((page) => page.check === check).map((page) => [`${page.name} CSS, gzip bytes`, page.name === "home" ? row : { bytes: 100, ceiling: 200, budget: 512, settled: 200, raises: {} }]));
  const judge = (bytes) => judgeBudget(results.map((result) => (result.name === "home" ? { ...result, bytes, ceiling: 61_588 } : result)), { mode: "pull", baseFor, raises: { [name]: { fixed: 0, extra: 0, upTo: { "main.md": 850, "newer.md": 50 } } }, budget: 512 });
  assert.equal(judge(62_423 + 50).ok, true, "a commit that reached main since the base was measured raised it by up to 50");
  assert.equal(judge(62_423 + 51).ok, false, "a page past that fails on the merged tree");
  assert.equal(judge(62_423).ok, true);
});
