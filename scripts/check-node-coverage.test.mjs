import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";

import { checkAlone, groups, included, mergeV8CoverageReports, onlyIncluded, pagesA, selectionFlags } from "./check-node-coverage.mjs";
import { scratchDir } from "./scratch.mjs";

const tool = fileURLToPath(new URL("./check-node-coverage.mjs", import.meta.url));
const mergeScript = fileURLToPath(new URL("./check-node-coverage-merge.mjs", import.meta.url));
const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");

function permutations(items) {
  if (items.length <= 1) return [items];
  const out = [];
  for (let i = 0; i < items.length; i++) {
    for (const rest of permutations([...items.slice(0, i), ...items.slice(i + 1)])) out.push([items[i], ...rest]);
  }
  return out;
}

// Pointwise execution count of one V8 function coverage record at `offset` (outer ranges overridden by inner ranges).
function countAt(fn, offset) {
  let count = 0;
  for (const range of fn.ranges) {
    if (range.startOffset <= offset && offset < range.endOffset) count = range.count;
  }
  return count;
}

function assertMatchesPointwiseSum(inputs, merged) {
  const points = [...new Set(inputs.flatMap((fn) => fn.ranges.flatMap((r) => [r.startOffset, r.endOffset])))].sort((a, b) => a - b);
  for (let i = 0; i < points.length - 1; i++) {
    const mid = points[i];
    const expected = inputs.reduce((sum, fn) => sum + countAt(fn, mid), 0);
    assert.equal(countAt(merged, mid), expected, `offset ${mid}`);
  }
  // Verify laminar pre-order and no redundant child equal to its parent's count.
  const stack = [];
  for (const [index, range] of merged.ranges.entries()) {
    while (stack.length > 0 && stack[stack.length - 1].endOffset <= range.startOffset) stack.pop();
    if (index > 0) {
      const parent = stack[stack.length - 1];
      assert.ok(parent && parent.startOffset <= range.startOffset && range.endOffset <= parent.endOffset, `range ${index} nested`);
      assert.notEqual(range.count, parent.count, `range ${index} redundant`);
    }
    stack.push(range);
  }
}

test("onlyIncluded keeps the scripts of the included files and drops the rest", () => {
  const url = (file) => pathToFileURL(join(root, file)).href;
  const kept = { url: url(included[0]), functions: [] };
  const report = onlyIncluded({ timestamp: 1, result: [{ url: "node:fs", functions: [] }, kept, { url: url("scripts/check/kit.mts"), functions: [] }], "source-map-cache": {} });
  assert.deepEqual(report, { timestamp: 1, result: [kept], "source-map-cache": {} });
});

test("merge fails, naming the group, when a group's coverage is missing", () => {
  const dir = scratchDir("check-coverage");
  mkdirSync(join(dir, "pages-a"));
  const merged = spawnSync(process.execPath, [tool, "merge", dir], { encoding: "utf8" });
  assert.equal(merged.status, 1);
  assert.match(merged.stderr, /No coverage from group pages-b, rules-command, watch-small, check-rules, check-shards, check/);
});

test("merge holds the groups' raw coverage to 100%: a run that leaves included files unloaded or uncovered fails", () => {
  const dir = scratchDir("check-coverage-gate");
  for (const name of Object.keys(groups)) mkdirSync(join(dir, name));
  writeFileSync(join(dir, "check/coverage-1-1-1.json"), JSON.stringify({ result: [{ scriptId: "1", url: pathToFileURL(join(root, included[0])).href, functions: [] }] }));
  const merged = spawnSync(process.execPath, [tool, "merge", dir], { encoding: "utf8" });
  assert.equal(merged.status, 1);
  assert.match(merged.stdout, /no test loaded registry\/ouro\/check\/serve\.ts/);
});

test("the groups run every file scripts/check.test.mjs runs, and every check-pages test falls in exactly one of the two page groups", () => {
  const single = readFileSync(new URL("./check.test.mjs", import.meta.url), "utf8");
  const files = [...single.matchAll(/"scripts\/check\/([\w-]+\.test\.mts)"/g)].map((match) => match[1]).sort();
  assert.deepEqual([...new Set(Object.values(groups).flatMap((group) => group.files))].map((file) => file.slice("scripts/check/".length)).sort(), files);
  const titles = [...readFileSync(new URL("./check/check-pages.test.mts", import.meta.url), "utf8").matchAll(/^ {2}test\((["`])(.*?)\1, /gm)].map((match) => match[2]);
  assert.ok(titles.length >= 20);
  const inA = (title) => new RegExp(groups["pages-a"].pattern).test(`Ouro check > ${title}`);
  const inB = (title) => !new RegExp(groups["pages-b"].skip).test(`Ouro check > ${title}`);
  for (const title of titles) assert.notEqual(inA(title), inB(title), title);
  assert.equal(titles.filter(inA).length, pagesA.length);
});

test("every check.test.mts test falls in exactly one of its three groups", () => {
  const titles = [...readFileSync(new URL("./check/check.test.mts", import.meta.url), "utf8").matchAll(/^ {2}test\((["`])(.*?)\1, /gm)].map((match) => match[2]);
  assert.ok(titles.length >= 16);
  const names = ["check-rules", "check-shards", "check"];
  const runs = (name, title) => { const g = groups[name]; const full = `Ouro check > ${title}`; return g.pattern ? new RegExp(g.pattern).test(full) : !new RegExp(g.skip).test(full); };
  for (const title of titles) assert.equal(names.filter((name) => runs(name, title)).length, 1, title);
  for (const [index, name] of checkAlone.entries()) assert.equal(titles.filter((title) => runs(names[index], title)).length, 1, name);
});

test("run by Node itself, each check test runs in exactly one group", () => {
  const dir = scratchDir("check-groups-run");
  const ran = new Map();
  const real = new Map();
  for (const file of ["check", "check-pages"]) {
    const titles = [...readFileSync(join(root, `scripts/check/${file}.test.mts`), "utf8").matchAll(/^ {2}test\((["`])(.*?)\1, /gm)].map((match) => match[2]);
    assert.ok(titles.length >= 16);
    real.set(file, titles);
    writeFileSync(join(dir, `${file}.test.mjs`), `import { describe, test } from "node:test";\ndescribe("Ouro check", () => {\n${titles.map((title) => `test(${JSON.stringify(title)}, () => {});`).join("\n")}\n});\n`);
  }
  for (const [name, group] of Object.entries(groups)) {
    const stubs = group.files.map((file) => join(dir, file.split("/").pop().replace(".mts", ".mjs")));
    const out = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...selectionFlags(group), ...stubs], { encoding: "utf8", env: Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== "NODE_TEST_CONTEXT")) }).stdout;
    for (const match of out.matchAll(/^ {4}ok \d+ - (.*)$/gm)) {
      // TAP backslash-escapes "#" (it opens a YAML comment) and "\" in a test's name; undo that so a title with an
      // issue number, like "steady drops only dropped-frames ... (#3836)", matches the real, unescaped title (#3836).
      const title = match[1].replace(/\\(.)/g, "$1");
      ran.set(title, [...new Set([...(ran.get(title) ?? []), name])]);
    }
  }
  for (const [file, titles] of real) {
    for (const title of titles) {
      const names = (ran.get(title) ?? []).filter((name) => groups[name].files.some((f) => f.endsWith(`${file}.test.mts`)));
      assert.equal(names.length, 1, `${title} ran in: ${names.join(", ") || "no group"}`);
    }
  }
});

test("mergeV8CoverageReports merges nested V8 function ranges identically across every permutation (#5991)", () => {
  const url = "file:///repo/run.ts";
  const wrap = (fn) => ({ result: [{ scriptId: "1", url, functions: [{ functionName: "", ranges: [{ startOffset: 0, endOffset: 1000, count: 1 }], isBlockCoverage: true }, fn] }] });

  // Exact #5991 shape: 4 processes where [433..442) and [588..595) were never executed in any process while [233..281)
  // and [281..285) were each covered by different processes. Node's native merger dropped the uncovered branches on 20/24 orders.
  const judgePanels = [
    { functionName: "judgePanels", isBlockCoverage: true, ranges: [{ startOffset: 100, endOffset: 747, count: 16 }, { startOffset: 333, endOffset: 381, count: 0 }, { startOffset: 389, endOffset: 725, count: 4 }, { startOffset: 533, endOffset: 542, count: 0 }, { startOffset: 688, endOffset: 695, count: 0 }] },
    { functionName: "judgePanels", isBlockCoverage: true, ranges: [{ startOffset: 100, endOffset: 747, count: 16 }, { startOffset: 333, endOffset: 381, count: 0 }, { startOffset: 389, endOffset: 725, count: 8 }, { startOffset: 533, endOffset: 542, count: 0 }, { startOffset: 688, endOffset: 695, count: 0 }] },
    { functionName: "judgePanels", isBlockCoverage: true, ranges: [{ startOffset: 100, endOffset: 747, count: 1 }, { startOffset: 381, endOffset: 385, count: 0 }, { startOffset: 533, endOffset: 542, count: 0 }, { startOffset: 688, endOffset: 695, count: 0 }] },
    { functionName: "judgePanels", isBlockCoverage: true, ranges: [{ startOffset: 100, endOffset: 747, count: 6 }, { startOffset: 333, endOffset: 381, count: 0 }, { startOffset: 389, endOffset: 725, count: 0 }] },
  ];
  const expectedUncovered = mergeV8CoverageReports(judgePanels.map(wrap));
  const mergedJudge = expectedUncovered.result[0].functions[1];
  assertMatchesPointwiseSum(judgePanels, mergedJudge);
  assert.deepEqual(
    mergedJudge.ranges.filter((r) => r.count === 0).map((r) => [r.startOffset, r.endOffset]),
    [[533, 542], [688, 695]],
  );
  for (const order of permutations(judgePanels)) {
    assert.deepEqual(mergeV8CoverageReports(order.map(wrap)), expectedUncovered);
  }

  // Cross-process full coverage including an uncalled (isBlockCoverage: false) process and an outer-zero process.
  const full = [
    { functionName: "pick", isBlockCoverage: true, ranges: [{ startOffset: 10, endOffset: 110, count: 2 }, { startOffset: 30, endOffset: 50, count: 0 }, { startOffset: 60, endOffset: 90, count: 2 }] },
    { functionName: "pick", isBlockCoverage: true, ranges: [{ startOffset: 10, endOffset: 110, count: 1 }, { startOffset: 60, endOffset: 90, count: 0 }] },
    { functionName: "pick", isBlockCoverage: true, ranges: [{ startOffset: 10, endOffset: 110, count: 3 }, { startOffset: 20, endOffset: 100, count: 0 }] },
    { functionName: "pick", isBlockCoverage: false, ranges: [{ startOffset: 10, endOffset: 110, count: 0 }] },
  ];
  const expectedFull = mergeV8CoverageReports(full.map(wrap));
  const mergedFull = expectedFull.result[0].functions[1];
  assert.equal(mergedFull.isBlockCoverage, true);
  assertMatchesPointwiseSum(full, mergedFull);
  assert.deepEqual(mergedFull.ranges.filter((r) => r.count === 0), []);
  for (const order of permutations(full)) {
    assert.deepEqual(mergeV8CoverageReports(order.map(wrap)), expectedFull);
  }

  // 3-way partial overlaps, boundary-sharing children, script-level index 0 ordering, and source-map-cache preservation.
  const overlapping = [
    { functionName: "overlap", isBlockCoverage: true, ranges: [{ startOffset: 0, endOffset: 100, count: 5 }, { startOffset: 10, endOffset: 40, count: 2 }, { startOffset: 20, endOffset: 40, count: 1 }] },
    { functionName: "overlap", isBlockCoverage: true, ranges: [{ startOffset: 0, endOffset: 100, count: 4 }, { startOffset: 20, endOffset: 50, count: 0 }] },
    { functionName: "overlap", isBlockCoverage: true, ranges: [{ startOffset: 0, endOffset: 100, count: 3 }, { startOffset: 30, endOffset: 60, count: 1 }] },
  ];
  const wrapOverlap = (fn, index) => ({
    result: [{ scriptId: String(index), url, functions: [fn, { functionName: "", ranges: [{ startOffset: 0, endOffset: 100, count: 1 }], isBlockCoverage: true }] }],
    "source-map-cache": { [url]: { lineLengths: [100] } },
  });
  const expectedOverlap = mergeV8CoverageReports(overlapping.map(wrapOverlap));
  assert.equal(expectedOverlap.result[0].functions[0].functionName, "");
  assert.deepEqual(expectedOverlap["source-map-cache"], { [url]: { lineLengths: [100] } });
  assertMatchesPointwiseSum(overlapping, expectedOverlap.result[0].functions[1]);
  for (const order of permutations(overlapping)) {
    assert.deepEqual(mergeV8CoverageReports(order.map(wrapOverlap)), expectedOverlap);
  }
});

test("check-node-coverage-merge reports the same branch verdict for every file order under Node's test runner (#5991)", () => {
  const dir = realpathSync(scratchDir("check-coverage-order"));
  const sample = "sample.mjs";
  writeFileSync(join(dir, sample), `export function judge(items, extra, opener) {
  const seen = new Set();
  let found = 0;
  for (const item of [...items, ...(extra ? ["x"] : [])]) {
    if (seen.has(item)) continue;
    seen.add(item);
    found++;
    const label = opener ? opener + ":" + item : item;
    if (!label) found--;
  }
  return found;
}
`);
  const envClean = (extra) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== "NODE_TEST_CONTEXT")), ...extra });
  const capture = (name, body) => {
    const out = join(dir, `raw-${name}`);
    mkdirSync(out, { recursive: true });
    const testFile = join(dir, `t-${name}.mjs`);
    writeFileSync(testFile, `import { test } from "node:test";\nimport { judge } from "./${sample}";\ntest(${JSON.stringify(name)}, () => { ${body} });\n`);
    const ran = spawnSync(process.execPath, ["--test", "--experimental-test-coverage", `--test-coverage-include=${sample}`, testFile], {
      cwd: dir, env: envClean({ NODE_V8_COVERAGE: out }), encoding: "utf8",
    });
    assert.equal(ran.status, 0, ran.stderr);
    for (const file of readdirSync(out)) {
      const report = JSON.parse(readFileSync(join(out, file), "utf8"));
      const kept = report.result.filter((script) => script.url.endsWith(`/${sample}`));
      if (kept.length > 0) return { ...report, result: kept };
    }
    throw new Error(`no coverage captured for ${name}`);
  };
  const parts = {
    a: capture("a", `judge(["a"], false, "btn"); judge([], false, "btn");`),
    b: capture("b", `judge(["a"], false, "btn"); judge([], false, "btn"); judge([], false, "btn");`),
    c: capture("c", `judge([], true, "btn");`),
    d: capture("d", `judge([], false, "btn"); judge([], false, "btn");`),
    e: capture("e", `judge(["a", "a", ""], false, "");`),
  };
  const runMerge = (label, orderedReports) => {
    const from = join(dir, `groups-${label}`);
    orderedReports.forEach((report, index) => {
      const groupDir = join(from, `g${index}`);
      mkdirSync(groupDir, { recursive: true });
      writeFileSync(join(groupDir, "coverage.json"), JSON.stringify(report));
    });
    return spawnSync(process.execPath, ["--test", "--experimental-test-coverage", `--test-coverage-include=${sample}`, "--test-coverage-branches=100", mergeScript], {
      cwd: dir,
      encoding: "utf8",
      env: envClean({ OURO_CHECK_COVERAGE_DIR: from, OURO_CHECK_COVERAGE_INCLUDED: JSON.stringify([sample]) }),
    });
  };
  // Without `e`, three branches inside the loop are genuinely uncovered: every file order must fail with the exact same report.
  const firstUncovered = runMerge("uncovered-ab", [parts.a, parts.b, parts.c, parts.d]);
  const secondUncovered = runMerge("uncovered-cd", [parts.c, parts.d, parts.a, parts.b]);
  assert.equal(firstUncovered.status, 1);
  assert.equal(secondUncovered.status, 1);
  assert.match(firstUncovered.stdout, /sample\.mjs\s+\|\s+100\.00\s+\|\s+62\.50\s+\|\s+100\.00/);
  assert.match(secondUncovered.stdout, /sample\.mjs\s+\|\s+100\.00\s+\|\s+62\.50\s+\|\s+100\.00/);
  // With `e` covering the remaining branches, every file order passes at 100%.
  for (const [label, list] of [
    ["covered-abcde", [parts.a, parts.b, parts.c, parts.d, parts.e]],
    ["covered-ecdba", [parts.e, parts.c, parts.d, parts.b, parts.a]],
    ["covered-cdabe", [parts.c, parts.d, parts.a, parts.b, parts.e]],
  ]) {
    const merged = runMerge(label, list);
    assert.equal(merged.status, 0, `${label}:\n${merged.stdout}\n${merged.stderr}`);
    assert.match(merged.stdout, /sample\.mjs\s+\|\s+100\.00\s+\|\s+100\.00\s+\|\s+100\.00/);
  }
});
