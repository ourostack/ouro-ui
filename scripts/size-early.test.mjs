import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { targets } from "./ceiling-fold.mjs";
import { scratchDir } from "./scratch.mjs";
import { judgeEarly, measureSite, readScriptCeilings } from "./size-early.mjs";

const spec = readFileSync(join(import.meta.dirname, "../site/e2e/catalog.spec.ts"), "utf8");

// What CI measured on 2 January 2027 (runs 53280818778 for #7803 and 53282884333 for #7873), each over the same commit's
// report: main's bytes, the ceiling main had with its raises, and the pull request's own raise (#8009).
const docsCss = { name: "docs CSS, gzip bytes", check: "page-css", was: 69_053, ceiling: 69_106 };
const demoCss = { name: "docs-demo CSS, gzip bytes", check: "shell-css", was: 71_624, ceiling: 71_675 };
const docsJs = { name: "docs initial JavaScript, gzip bytes", check: "closure", was: 167_932, ceiling: 167_942 };
const judge = ({ name, check, was, ceiling }, bytes, most, { base = true, behind = 0 } = {}) => {
  const report = { [name]: { bytes: was, ceiling, budget: 512, settled: ceiling, raises: {} } };
  Object.defineProperty(report, "origin", { value: { commit: "abcdef1234567890", behind }, enumerable: false });
  const raises = most ? { [name]: { fixed: 0, extra: 0, upTo: { "a.md": most } } } : {};
  return judgeEarly({ [check]: { [name]: { bytes, ceiling, budget: 512 } } }, { baseFor: () => (base ? report : null), raises }).failures;
};

test("a page that grows past what its raise says fails on the built site, with a figure that then passes", () => {
  for (const [size, bytes, most] of [[docsCss, 69_701, 550], [demoCss, 72_341, 650], [docsJs, 168_294, 300], [docsCss, 69_150, 0]]) {
    const failures = judge(size, bytes, most);
    assert.equal(failures.length, 1, size.name);
    const figure = Number(failures[0].match(/up to \+(\d+) <why>/)?.[1]);
    assert.ok(figure > 0, failures[0]);
    assert.deepEqual(judge(size, bytes, figure), []);
  }
});

test("a page over its ceiling fails on the built site", () => {
  assert.match(judge(docsCss, 69_106 + 1, 0)[0], /past its ceiling of 69106/);
  assert.match(judge(docsCss, 69_053 + 599, 598)[0], /past its ceiling of 69651/);
});

test("without the merged commit's own report nothing fails on the built site, since main may be over already: e2e measures whose bytes they are", () => {
  for (const options of [{ behind: 3 }, { base: false }]) assert.deepEqual(judge(docsCss, 70_000, 0, options), []);
});

test("the JavaScript ceilings are catalog.spec.ts's: what it measured plus its margin, after a raise is folded in too", () => {
  assert.deepEqual(readScriptCeilings("const MEASURED = { voyage: 1_000, docs: 204_001 + 529 } as const;\nconst MARGIN = 512;\nconst CSS_MARGIN = 9;\n"), { ceilings: { voyage: 1_512, docs: 205_042 }, margin: 512 });
  assert.throws(() => readScriptCeilings("const CSS_MARGIN = 9;"), /no MEASURED or no MARGIN/);
});

test("the built site is measured for every page size a raise can name, each page's JavaScript by its entry's and its module's static imports", () => {
  const dist = scratchDir("ouro-size-early-");
  const write = (file, text) => {
    mkdirSync(dirname(join(dist, file)), { recursive: true });
    writeFileSync(join(dist, file), text);
  };
  const code = { entry: "export const entry=1;", shared: "export const shared=2;", voyage: "export const voyage=3;", docs: "export const docs=4;", lazy: "export const lazy=5;" };
  for (const [name, text] of Object.entries(code)) write(`assets/${name}-aaaaaaaa.js`, text);
  const chunk = (name, more) => ({ file: `assets/${name}-aaaaaaaa.js`, ...more });
  write(".vite/manifest.json", JSON.stringify({
    "index.html": chunk("entry", { isEntry: true, imports: ["shared"], dynamicImports: ["src/pages/voyage.tsx", "src/pages/docs.tsx"] }),
    shared: chunk("shared"),
    "src/pages/voyage.tsx": chunk("voyage", { imports: ["shared"] }),
    "src/pages/docs.tsx": chunk("docs", { imports: ["shared"], dynamicImports: ["lazy"] }),
    lazy: chunk("lazy"),
  }));
  write("docs-shell-1.css", "body{color:green}");
  for (const page of ["", "nautilus/", "docs/", "docs/demo/", "docs/badge/", "docs/message-list/", "docs/composed-surface/", "docs/accessibility-evidence/"]) write(`${page}index.html`, '<head><link rel="stylesheet" href="/docs-shell-1.css"></head>');

  const checks = measureSite(dist, spec);
  const gzip = (...names) => names.reduce((sum, name) => sum + gzipSync(code[name]).byteLength, 0);
  assert.equal(checks.closure["home initial JavaScript, gzip bytes"].bytes, gzip("entry", "shared", "voyage"));
  assert.equal(checks.closure["docs initial JavaScript, gzip bytes"].bytes, gzip("entry", "shared", "docs"));
  assert.equal(checks["shell-css"]["badge CSS, gzip bytes"].bytes, gzipSync("body{color:green}").byteLength);
  // A base that is built has to hold every size catalog.spec.ts judges under each check, or one would be judged by its constant.
  const judged = { "page-css": ["home", "nautilus", "docs"], "shell-css": ["docs-shell", ...spec.match(/const pages = \[([\s\S]*?)\] as const;/)[1].matchAll(/name: "([^"]+)"/g).map(([, name]) => name)] };
  for (const [check, names] of Object.entries(judged)) assert.deepEqual(Object.keys(checks[check]).toSorted(), names.map((name) => `${name} CSS, gzip bytes`).toSorted(), check);
  const sizes = Object.values(checks).flatMap((check) => Object.entries(check));
  assert.deepEqual([...new Set(sizes.map(([name]) => name))].toSorted(), Object.keys(targets).filter((name) => name.endsWith("gzip bytes")).toSorted());
  for (const [name, size] of sizes) assert.ok(size.ceiling > 10_000 && size.budget > 0, `${name} has catalog.spec.ts's ceiling and budget`);
});
