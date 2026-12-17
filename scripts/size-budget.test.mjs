import assert from "node:assert/strict";
import { test } from "node:test";
import { inlineStyles, judgeBudget, linkedStyles, pages, readCeilings, readMargin } from "./size-budget.mjs";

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
    ["page-css:home", "page-css:nautilus", "page-css:docs", "shell-css:badge", "shell-css:docs-shell"],
  );
});

test("a page's inline CSS is the <style> in its head, not one in its body", () => {
  assert.equal(inlineStyles("<html><head><style>a{b:c}</style></head><body><style>x{y:z}</style></body></html>"), "a{b:c}");
});

test("a page's linked stylesheets are read from its built HTML", () => {
  assert.deepEqual(linkedStyles('<link rel="stylesheet" crossorigin href="/assets/docs-shell-1.css" /><link rel="modulepreload" href="/x.js">'), [
    "assets/docs-shell-1.css",
  ]);
});

test("judgeBudget ignores exact-raise slack from newer main commits while still failing ceiling and budget breaches", () => {
  const results = [
    { name: "home", bytes: 62_423, ceiling: 61_588, ok: false },
    { name: "nautilus", bytes: 62_423, ceiling: 61_588, ok: false },
    { name: "docs", bytes: 63_944, ceiling: 64_662, ok: true },
    { name: "badge", bytes: 38_872, ceiling: 44_054, ok: true },
    { name: "docs-shell", bytes: 33_117, ceiling: 32_891, ok: false },
  ];
  const basePageCss = {
    "home CSS, gzip bytes": { bytes: 62_423, ceiling: 61_588, budget: 512, raise: 835 },
    "nautilus CSS, gzip bytes": { bytes: 62_423, ceiling: 61_588, budget: 512, raise: 835 },
    "docs CSS, gzip bytes": { bytes: 63_902, ceiling: 64_662, budget: 512, raise: 0 },
  };
  const baseShellCss = {
    "badge CSS, gzip bytes": { bytes: 38_872, ceiling: 44_054, budget: 512, raise: 0 },
    "docs-shell CSS, gzip bytes": { bytes: 33_117, ceiling: 32_891, budget: 512, raise: 261 },
  };
  const baseFor = (check) => (check === "page-css" ? basePageCss : baseShellCss);
  // Newer main merged into fresh-main adds +23 to home/nautilus CSS raises, leaving 23 bytes of slack against the old base report.
  const raisesWithNewerMain = {
    "home CSS, gzip bytes": 835 + 23,
    "nautilus CSS, gzip bytes": 835 + 23,
    "docs-shell CSS, gzip bytes": 261,
  };
  const prevEvent = process.env.GITHUB_EVENT_NAME;
  process.env.GITHUB_EVENT_NAME = "pull_request";
  try {
    const clean = judgeBudget(results, { mode: "pull", baseFor, raises: raisesWithNewerMain, budget: 512 });
    assert.equal(clean.ok, true, "must not blame this PR for slack on a newer main commit's ceiling raise");

    const breached = judgeBudget(
      results.map((r) => (r.name === "home" ? { ...r, bytes: 62_447 } : r)),
      { mode: "pull", baseFor, raises: raisesWithNewerMain, budget: 512 },
    );
    assert.equal(breached.ok, false, "must still fail when the merged tree exceeds the effective ceiling");
  } finally {
    if (prevEvent === undefined) delete process.env.GITHUB_EVENT_NAME;
    else process.env.GITHUB_EVENT_NAME = prevEvent;
  }
});
