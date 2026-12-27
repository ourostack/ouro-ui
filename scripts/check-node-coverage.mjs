// Ouro check's Node side (scripts/check/*.test.mts) under Node's own coverage, in parallel pieces.
//
//   node scripts/check-node-coverage.mjs run <group>   runs one group's tests, keeping V8's raw coverage of the included files in .tmp/check-coverage/<group>/
//   node scripts/check-node-coverage.mjs merge <dir>   has Node's own test runner merge every group's raw coverage in <dir> and hold it to 100%
//   node scripts/check-node-coverage.mjs groups        lists the groups, for CI's matrix
//
// One `node --test` run of all twelve files took over six minutes on a runner with four cores, alone on its
// shard. The groups below run as separate CI jobs. `merge` feeds their raw V8 coverage to the runner that
// computes the report (scripts/check-node-coverage-merge.mjs puts it where the runner reads it), so the merged
// report is Node's own, held to the same 100% of lines, branches and functions the single run was.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The source files whose coverage is held to 100%. */
export const included = ["run", "serve", "fades", "base-check", "repository-check", "watch", "first-run-judges", "first-run-eyes", "first-run-machine", "first-run-network", "first-run-session", "first-run-detours", "first-run-system", "first-run-windows", "first-run-sso", "hold-words"].map((name) => `registry/ouro/check/${name}.ts`);

/** Titles of check-pages' tests that run in the `pages-a` group; every other title is skipped by `pages-a`'s complement `pages-b`, so a new test is never dropped. */
export const pagesA = ["names a page by site", "draws a screen wider", "never waives a blurry", "names a picture's file", "dark-art:", "judges a page once", "leaves the page behind", "reads an open tooltip", "checks a state a page reaches", "photographs a finding", "checks long lines only"];

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pagesPattern = `(?:${pagesA.map(escape).join("|")})`;

/** check.test.mjs's two longest tests, each in a group of its own; every other title runs in `check`. */
export const checkAlone = ["finds each rule on its fail page", "a sharded run, merged"];
const small = ["fades", "snap", "base-check", "check-repository", "ax-hooks", "first-run-units", "first-run-session", "first-run-windows", "first-run-sso", "hold-words"].map((name) => `scripts/check/${name}.test.mts`);

/** Each group: the test files it runs and, for a file split by title, the pattern of the titles it runs. */
export const groups = {
  "pages-a": { files: ["scripts/check/check-pages.test.mts"], pattern: pagesPattern },
  "pages-b": { files: ["scripts/check/check-pages.test.mts"], skip: pagesPattern },
  "rules-command": { files: ["scripts/check/check-rules.test.mts", "scripts/check/check-command.test.mts", "scripts/check/check-corners.test.mts", "scripts/check/check-accessible-name.test.mts"] },
  "watch-small": { files: ["scripts/check/check-watch.test.mts", ...small] },
  "check-rules": { files: ["scripts/check/check.test.mts"], pattern: escape(checkAlone[0]) },
  "check-shards": { files: ["scripts/check/check.test.mts"], pattern: escape(checkAlone[1]) },
  check: { files: ["scripts/check/check.test.mts"], skip: `(?:${checkAlone.map(escape).join("|")})` },
};


/** The flags that pick which tests of a group's files run. A lookahead in --test-name-pattern still matches the describe's own name, which runs every test inside it; skipping by title does not. */
export function selectionFlags(group) {
  return [...(group.pattern ? [`--test-name-pattern=${group.pattern}`] : []), ...(group.skip ? [`--test-skip-pattern=${group.skip}`] : [])];
}

/** V8's raw coverage `report` with only the included files' scripts left, which is all the merged report reads. */
export function onlyIncluded(report) {
  const urls = included.map((file) => pathToFileURL(join(root, file)).href);
  return { ...report, result: report.result.filter((script) => urls.includes(script.url)) };
}

const compareStrings = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Build a delta-encoded range tree from one function's V8 ranges (pre-order nested intervals).
function toRangeTree(ranges) {
  const sorted = [...ranges]
    .filter((range, index) => index === 0 || range.startOffset < range.endOffset)
    .sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
  const root = { start: sorted[0].startOffset, end: sorted[0].endOffset, count: sorted[0].count, children: [] };
  const stack = [root];
  for (let i = 1; i < sorted.length; i++) {
    const range = sorted[i];
    while (stack.length > 1 && stack[stack.length - 1].end <= range.startOffset) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent.start === range.startOffset && parent.end === range.endOffset) {
      parent.count = range.count;
      continue;
    }
    const node = { start: range.startOffset, end: range.endOffset, count: range.count, children: [] };
    parent.children.push(node);
    stack.push(node);
  }
  const toDelta = (node, parentCount) => ({
    start: node.start,
    end: node.end,
    delta: node.count - parentCount,
    children: node.children.map((child) => toDelta(child, node.count)),
  });
  return toDelta(root, 0);
}

// Split a delta-encoded range tree at `offset` (strictly inside it), absorbing any child whose span matches a half
// so every child remains strictly shorter than its parent.
function splitTree(tree, offset) {
  let leftDelta = tree.delta;
  let rightDelta = tree.delta;
  const leftChildren = [];
  const rightChildren = [];
  const pushLeft = (child) => {
    if (child.start === tree.start && child.end === offset) {
      leftDelta += child.delta;
      for (const grand of child.children) pushLeft(grand);
    } else leftChildren.push(child);
  };
  const pushRight = (child) => {
    if (child.start === offset && child.end === tree.end) {
      rightDelta += child.delta;
      for (const grand of child.children) pushRight(grand);
    } else rightChildren.push(child);
  };
  for (const child of tree.children) {
    if (child.end <= offset) pushLeft(child);
    else if (child.start >= offset) pushRight(child);
    else {
      const [left, right] = splitTree(child, offset);
      pushLeft(left);
      pushRight(right);
    }
  }
  return [
    { start: tree.start, end: offset, delta: leftDelta, children: leftChildren },
    { start: offset, end: tree.end, delta: rightDelta, children: rightChildren },
  ];
}

// Merge identical `(start, end)` spans canonically and sort by `(start ASC, end DESC)`.
function groupBySpan(nodes) {
  const bySpan = new Map();
  for (const node of nodes) {
    const key = `${node.start}:${node.end}`;
    const bucket = bySpan.get(key);
    if (bucket) bucket.push(node);
    else bySpan.set(key, [node]);
  }
  return [...bySpan.values()]
    .map((bucket) => ({
      start: bucket[0].start,
      end: bucket[0].end,
      delta: bucket.reduce((sum, node) => sum + node.delta, 0),
      children: bucket.length === 1 ? bucket[0].children : mergeTreeLists(bucket.map((node) => node.children)),
    }))
    .sort((a, b) => a.start - b.start || b.end - a.end);
}

// Merge sibling range-tree lists from any number of processes into one canonical laminar list whose pointwise count
// equals the exact sum of the inputs at every byte offset, independent of input order.
function mergeTreeLists(lists) {
  const flat = lists.flat();
  if (flat.length === 0) return [];
  let work = groupBySpan(flat);
  // Resolve any partial overlaps (rare in V8 JS block coverage, possible with source maps or synthetic ranges).
  for (;;) {
    let split = false;
    for (let i = 0; i < work.length && !split; i++) {
      const a = work[i];
      for (let j = i + 1; j < work.length && work[j].start < a.end; j++) {
        const b = work[j];
        if (a.start < b.start && a.end < b.end) {
          const [a1, a2] = splitTree(a, b.start);
          const [b1, b2] = splitTree(b, a.end);
          work.splice(j, 1, b1, b2);
          work.splice(i, 1, a1, a2);
          work = groupBySpan(work);
          split = true;
          break;
        }
      }
    }
    if (!split) break;
  }
  // `work` is now laminar and sorted in pre-order: nest strictly contained spans into their tightest enclosing span.
  const roots = [];
  const stack = [];
  const extras = new Map();
  for (const node of work) {
    while (stack.length > 0 && stack[stack.length - 1].end <= node.start) stack.pop();
    if (stack.length === 0) roots.push(node);
    else {
      const parent = stack[stack.length - 1];
      const list = extras.get(parent);
      if (list) list.push(node);
      else extras.set(parent, [node]);
    }
    stack.push(node);
  }
  const finalize = (node) => {
    const added = extras.get(node);
    if (!added) return node;
    return {
      start: node.start,
      end: node.end,
      delta: node.delta,
      children: mergeTreeLists([node.children, added.map(finalize)]),
    };
  };
  return roots.map(finalize);
}

function mergeTrees(trees) {
  if (trees.length === 1) return trees[0];
  return {
    start: trees[0].start,
    end: trees[0].end,
    delta: trees.reduce((sum, tree) => sum + tree.delta, 0),
    children: mergeTreeLists(trees.map((tree) => tree.children)),
  };
}

function treeToRanges(tree) {
  const ranges = [];
  const walk = (node, parentCount) => {
    const count = parentCount + node.delta;
    if (ranges.length === 0 || count !== parentCount) {
      ranges.push({ startOffset: node.start, endOffset: node.end, count });
    }
    for (const child of node.children) walk(child, count);
  };
  walk(tree, 0);
  return ranges;
}

/**
 * Merges raw V8 coverage `reports` from separate processes into one canonical report whose function and block ranges
 * hold the exact sum of execution counts at every offset, independent of file or process order.
 */
export function mergeV8CoverageReports(reports) {
  const byUrl = new Map();
  const sourceMapEntries = new Map();
  for (const report of reports) {
    for (const script of report.result ?? []) {
      const list = byUrl.get(script.url);
      if (list) list.push(script);
      else byUrl.set(script.url, [script]);
    }
    for (const [key, value] of Object.entries(report["source-map-cache"] ?? {})) {
      if (!sourceMapEntries.has(key)) sourceMapEntries.set(key, value);
    }
  }
  const result = [];
  let scriptId = 1;
  for (const url of [...byUrl.keys()].sort(compareStrings)) {
    const byFn = new Map();
    for (const script of byUrl.get(url)) {
      for (const fn of script.functions ?? []) {
        const rootRange = fn.ranges?.[0];
        if (!rootRange) continue;
        const key = `${fn.functionName}\0${rootRange.startOffset}\0${rootRange.endOffset}`;
        const list = byFn.get(key);
        if (list) list.push(fn);
        else byFn.set(key, [fn]);
      }
    }
    const functions = [...byFn.values()]
      .map((fns) => ({
        functionName: fns[0].functionName,
        ranges: treeToRanges(mergeTrees(fns.map((fn) => toRangeTree(fn.ranges)))),
        isBlockCoverage: fns.some((fn) => fn.isBlockCoverage),
      }))
      .sort((a, b) => a.ranges[0].startOffset - b.ranges[0].startOffset || b.ranges[0].endOffset - a.ranges[0].endOffset || compareStrings(a.functionName, b.functionName));
    result.push({ scriptId: String(scriptId++), url, functions });
  }
  const merged = { result, timestamp: 1_000_000_000_000 };
  if (sourceMapEntries.size > 0) {
    merged["source-map-cache"] = Object.fromEntries([...sourceMapEntries.entries()].sort(([a], [b]) => compareStrings(a, b)));
  }
  return merged;
}

const thresholds = ["lines", "branches", "functions"].map((kind) => `--test-coverage-${kind}=100`);
const includeFlags = included.map((file) => `--test-coverage-include=${file}`);
// NODE_TEST_CONTEXT would make the child report to a parent runner instead of printing its report.
const nodeEnv = (extra) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== "NODE_TEST_CONTEXT")), ...extra });

function run(name) {
  const group = groups[name];
  if (!group) {
    console.error(`No group ${name}. Groups: ${Object.keys(groups).join(", ")}.`);
    return 1;
  }
  const out = join(root, ".tmp/check-coverage", name);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const args = ["--test", "--test-reporter=tap", "--experimental-test-coverage", ...includeFlags];
  args.push(...selectionFlags(group));
  const result = spawnSync(process.execPath, [...args, ...group.files], { cwd: root, stdio: "inherit", env: nodeEnv({ NODE_V8_COVERAGE: out }) });
  for (const file of readdirSync(out)) {
    const path = join(out, file);
    writeFileSync(path, JSON.stringify(onlyIncluded(JSON.parse(readFileSync(path, "utf8")))));
  }
  return result.status ?? 1;
}

function merge(dir) {
  const folder = resolve(root, dir);
  const missing = Object.keys(groups).filter((name) => !existsSync(join(folder, name)));
  if (missing.length > 0) {
    console.error(`No coverage from group ${missing.join(", ")} in ${dir}.`);
    return 1;
  }
  const result = spawnSync(process.execPath, ["--test", "--experimental-test-coverage", ...includeFlags, ...thresholds, join(root, "scripts/check-node-coverage-merge.mjs")], {
    cwd: root,
    stdio: "inherit",
    env: nodeEnv({ OURO_CHECK_COVERAGE_DIR: folder }),
  });
  return result.status ?? 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, arg] = process.argv.slice(2);
  if (command === "run") process.exitCode = run(arg);
  else if (command === "merge") process.exitCode = merge(arg ?? ".tmp/check-coverage");
  else if (command === "groups") console.log(JSON.stringify(Object.keys(groups)));
  else {
    console.error("Usage: check-node-coverage.mjs run <group> | merge <dir> | groups");
    process.exitCode = 1;
  }
}
