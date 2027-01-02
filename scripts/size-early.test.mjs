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
const judge = ({ name, check, was, ceiling }, bytes, raise, { base = true, behind = 0 } = {}) => {
  const report = { [name]: { bytes: was, ceiling, budget: 512, raise: 0 } };
  Object.defineProperty(report, "origin", { value: { commit: "abcdef1234567890", behind }, enumerable: false });
  return judgeEarly({ [check]: { [name]: { bytes, ceiling, budget: 512 } } }, { baseFor: () => (base ? report : null), raises: { [name]: raise }, own: { [name]: raise } }).failures;
};

test("#7803's and #7873's raises fail on the built site, with the figure their e2e shard named, and that figure passes", () => {
  for (const [size, bytes, raise, short, set] of [[docsCss, 69_701, 598, 50, 656], [demoCss, 72_341, 699, 18, 725], [docsJs, 168_294, 354, 8, 370]]) {
    const failures = judge(size, bytes, raise);
    assert.equal(failures.length, 1, size.name);
    assert.ok(failures[0].includes(`its raise of +${raise} is ${short} bytes short of its full growth`) && failures[0].includes(`Set the raise to +${set},`), failures[0]);
    assert.deepEqual(judge(size, bytes, set), []);
  }
});

test("a raise that is too large fails on the built site too", () => {
  assert.match(judge(docsCss, 69_701, 690)[0], /42 bytes of slack\. Set the raise to \+656/);
});

test("a page over its ceiling fails on the built site whatever base it is compared with, or with none", () => {
  const over = 69_106 + 598 + 1;
  for (const options of [{}, { behind: 3 }, { base: false }]) assert.match(judge(docsCss, over, 598, options)[0], /ceiling of 69704/, JSON.stringify(options));
});

test("without the merged commit's own report only the ceiling is judged, so nothing fails here that e2e could pass", () => {
  for (const options of [{ behind: 3 }, { base: false }]) {
    assert.deepEqual(judge(docsCss, 69_701, 598, options), [], "a short raise");
    assert.deepEqual(judge({ ...docsCss, was: 60_000 }, 69_000, 0, options), [], "growth that holds other commits' bytes");
  }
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
  const sizes = Object.values(checks).flatMap((check) => Object.entries(check));
  assert.deepEqual(sizes.map(([name]) => name).toSorted(), Object.keys(targets).filter((name) => name.endsWith("gzip bytes")).toSorted());
  for (const [name, size] of sizes) assert.ok(size.ceiling > 10_000 && size.budget > 0, `${name} has catalog.spec.ts's ceiling and budget`);
});
