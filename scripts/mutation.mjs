// Mutation testing of what a change touched (`pnpm mutation [<base>] [<head>] [--only <file>]`,
// CI's `mutation` job on a pull request; without a head, the working tree against the base): Stryker changes each line the diff added or changed in the runtime source
// (`registry/ouro/components/` and `registry/ouro/lib/ouro/`, not tests, stories or the test kit)
// in every way it knows, one change (a mutant) at a time, and runs the tests of the component
// the mutated file belongs to (the folders scripts/test-impact.mjs maps them to, and for a lib/ file its
// own tests and those of the components that import it). A mutant no test fails on (it survived)
// is a line the tests do not hold: the run fails and names each one. Fix it with a test that fails
// on that change; when the change cannot alter behaviour, say why on the line before it:
// `// Stryker disable next-line <Mutator>: <why>`.
//
// The tests run in Chromium through scripts/mutation/plugins.mjs (Stryker's own Vitest runner has
// no browser mode). Tailwind class strings and the development check are left out (see there).
import { parse } from "@babel/parser";
import traverse from "@babel/traverse";
import { TestStatus } from "@stryker-mutator/api/test-runner";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import { dirname, join, relative, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";
import { componentsDir, dropUnjudged, dryRunKey, hangRates, isUnjudged, libDir, planShards, pruneChangedFiles, recordSources, recordTests, runtimeSource, scopeReport, shardCost, shardCount, testFilesFor, testSeconds, unmeasuredSeconds } from "./mutation/cache.mjs";
import { GRACE_MS, ignoreReason, storedDryRun } from "./mutation/plugins.mjs";
import { pinDiff, pinProblems } from "./pin-only.mjs";
import { liveEntries } from "./quarantine.mjs";

export { runtimeSource, testFilesFor };

/**
 * Whether a change to these paths gives the mutation shards anything to do: a path that is runtime
 * source (`runtimeSource`), changed, added, removed or moved. Tests, stories, type tests, the test
 * kit and everything outside components/ and lib/ give them nothing, since only the changed lines
 * of runtime source are mutated.
 */
export const mutates = (paths) => paths.some(runtimeSource);

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The lines each file gained or changed in a unified diff with no context (`git diff -U0`), as
 * `{ path: [[start, end], ...] }` in the new file's line numbers. A hunk that only removed lines
 * changes no line of the new file.
 */
export function changedLines(diff) {
  const files = {};
  let path = null;
  for (const line of diff.split("\n")) {
    const file = /^\+\+\+ (?:b\/)?(.+)$/.exec(line);
    if (file) {
      path = file[1] === "/dev/null" ? null : file[1];
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk && path) {
      const start = Number(hunk[1]);
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      if (count > 0) (files[path] ??= []).push([start, start + count - 1]);
    }
  }
  return files;
}

/** The node kinds Stryker's mutators change: operators, conditions, literals, blocks, collections, loops and regexes. */
const mutable = new Set([
  "BinaryExpression",
  "LogicalExpression",
  "ConditionalExpression",
  "IfStatement",
  "ForStatement",
  "WhileStatement",
  "DoWhileStatement",
  "SwitchCase",
  "UnaryExpression",
  "UpdateExpression",
  "AssignmentExpression",
  "BooleanLiteral",
  "StringLiteral",
  "TemplateLiteral",
  "RegExpLiteral",
  "BlockStatement",
  "ArrayExpression",
  "ObjectExpression",
  "OptionalMemberExpression",
  "OptionalCallExpression",
  "ArrowFunctionExpression",
]);

/** Method names Stryker's MethodExpression mutator changes on CallExpression. */
const mutableMethods = new Set([
  "charAt", "endsWith", "startsWith", "every", "some", "filter", "reverse", "slice", "sort", "substr", "substring",
  "toLocaleLowerCase", "toLocaleUpperCase", "toLowerCase", "toUpperCase", "trim", "trimEnd", "trimStart", "min", "max",
  "setDate", "setTime", "setFullYear", "setMonth", "setHours", "setMinutes", "setSeconds", "setMilliseconds",
  "setUTCDate", "setUTCFullYear", "setUTCMonth", "setUTCHours", "setUTCMinutes", "setUTCSeconds", "setUTCMilliseconds",
]);

/** Whether a string literal sits where Stryker's string mutator leaves it alone, as a JSX attribute's value does (`isValidParent` in its string-literal-mutator.js). */
function isFixedString({ node, parent }) {
  if (/^(JSXAttribute|TSLiteralType|TSExternalModuleReference|ExpressionStatement|ObjectMethod|Import.*|Export.*Declaration)$/.test(parent.type)) return true;
  if (parent.type === "ObjectProperty" || parent.type === "ClassProperty") return parent.key === node;
  return parent.type === "CallExpression" && (parent.callee.type === "Import" || ["require", "Symbol"].includes(parent.callee.name));
}

/** Whether a Babel NodePath is one Stryker's mutators directly mutate (excluding Tailwind class strings). */
function isMutableNode(node) {
  if (node.isStringLiteral() && isFixedString(node)) return false;
  // A bare condition (`if (open)`, `while (next)`) is mutated whatever its kind.
  if (/^(If|For|While|DoWhile)Statement$/.test(node.parent?.type) && node.parent.test === node.node) return true;
  if ((node.isStringLiteral() || node.isTemplateLiteral()) && ignoreReason(node)?.startsWith("Tailwind")) return false;
  if (mutable.has(node.type)) return true;
  if (node.isCallExpression()) {
    const { callee } = node.node;
    if (callee.type === "Identifier" && callee.name === "Array") return true;
    return (callee.type === "MemberExpression" || callee.type === "OptionalMemberExpression") && callee.property.type === "Identifier" && mutableMethods.has(callee.property.name);
  }
  if (node.isNewExpression()) return node.node.callee.type === "Identifier" && node.node.callee.name === "Array";
  return false;
}

/** Whether a statement is one Stryker's empty-expression mutator replaces only when it holds no inner mutant. */
function isLeafMutableStatement(node) {
  if (node.isExpressionStatement()) return node.node.expression.type === "CallExpression" && node.node.expression.callee.type !== "Super";
  if (node.isThrowStatement()) return node.node.argument?.type === "NewExpression";
  return false;
}

/**
 * About how many mutants Stryker makes of a file's changed lines (`ranges`, 1-based and
 * inclusive): the mutable nodes that start on them, leaving out the class strings the ouro-classes
 * ignorer drops. Only for balancing the CI shards; Stryker counts exactly.
 */
export function estimateMutants(text, path, ranges) {
  const ast = parse(text, { sourceType: "module", sourceFilename: path, errorRecovery: true, plugins: ["typescript", "jsx"] });
  const within = (line) => ranges.some(([start, end]) => line >= start && line <= end);
  let count = 0;
  (traverse.default ?? traverse)(ast, {
    enter(node) {
      if (!within(node.node.loc?.start.line ?? 0)) return;
      if (isMutableNode(node)) count += 1;
    },
  });
  return count;
}

/** The mutants a unit of a long changed range gathers before the range may be cut after it (`splitRange`). */
export const UNIT_MUTANTS = 8;

/**
 * The mutants a part may gather inside one node, such as a component's function body, before the
 * range is cut inside that node anyway (`splitRange`): one long body of slow mutants must not
 * leave one shard running long after the others. The mutants of a node a cut crosses go to the
 * range's spanning unit (`shardUnits`).
 */
export const LONG_UNIT_MUTANTS = 32;

/**
 * The mutants a part of a file in `hangRates` gathers, inside a node too: each of its mutants may
 * wait out Stryker's timeout, so a part of thirteen ran past the job limit (CI run 44969180641).
 */
export const HANG_UNIT_MUTANTS = 3;

/**
 * The seconds of its tests, its importers' included, above which a file's units are cut as small as a
 * hang-prone file's: every mutant reruns those tests, so one short range of them ran past the job limit
 * (CI run 44972900462), and so did 20 mutants of a lib/ file whose own tests took 5 s and its importers'
 * 526 s (CI run 46520677700).
 */
export const HEAVY_TEST_SECONDS = 60;

/** Whether source position `a` comes strictly before `b`. */
const comparePositions = (a, b) => a.line - b.line || a.column - b.column;

/** Whether `outer` wholly contains `inner` (both AST node locations, never partially overlapping). */
const contains = (outer, inner) =>
  comparePositions(outer.start, inner.start) <= 0 && comparePositions(outer.end, inner.end) >= 0;

/** The nodes that lie wholly in a range (1-based, inclusive), each with whether it counts as a mutant (`estimateMutants`). */
function nodesIn(text, path, range) {
  const ast = parse(text, { sourceType: "module", sourceFilename: path, errorRecovery: true, plugins: ["typescript", "jsx"] });
  const nodes = [];
  const leafCandidates = [];
  (traverse.default ?? traverse)(ast, {
    enter(node) {
      const { start, end } = node.node.loc;
      if (node.isProgram() || start.line < range[0] || end.line > range[1]) return;
      const counts = isMutableNode(node);
      const entry = { start: start.line, end: end.line, startColumn: start.column, endColumn: end.column, counts, wrapper: false };
      nodes.push(entry);
      if (!counts && isLeafMutableStatement(node)) leafCandidates.push(entry);
    },
  });
  // Stryker's empty-expression mutator replaces a bare call or `throw new ...` statement only when
  // its subtree has no other unignored mutant. When it has no inner mutable node, include it as a
  // mutable node so node-level splitting never drops it; when it does have inner mutable nodes, mark
  // it as a `wrapper` so `unitNodeExclusions` excludes the statement in any shard that owns an
  // ancestor block without owning any node inside the statement (otherwise ignoring its inner args
  // makes Stryker's filter think it is a leaf call and emit a spurious CallExpression mutant).
  for (const candidate of leafCandidates) {
    const outer = { start: { line: candidate.start, column: candidate.startColumn }, end: { line: candidate.end, column: candidate.endColumn } };
    const hasInner = nodes.some(
      (other) =>
        other !== candidate &&
        other.counts &&
        contains(outer, { start: { line: other.start, column: other.startColumn }, end: { line: other.end, column: other.endColumn } }),
    );
    if (hasInner) candidate.wrapper = true;
    else candidate.counts = true;
  }
  return nodes;
}

/**
 * A changed range (1-based, inclusive) cut into parts of about `most` estimated mutants each, so
 * one long range of slow mutants spreads across shards. Stryker mutates a node only when one range
 * holds all of its lines, so the range is cut only after a line that no node begun in the part runs
 * past: not a mutable one, nor a statement or call (a call's mutants span all of it), nor a
 * function's body; unless the part has gathered `long` mutants without such a line, as in one
 * long component body, which is then cut where it has reached them. The nodes such a cut crosses
 * are mutated by the range's spanning unit (`spanningMutants`, `shardUnits`).
 */
export function splitRange(text, path, range, most = UNIT_MUTANTS, long = LONG_UNIT_MUTANTS) {
  const nodes = nodesIn(text, path, range);
  const parts = [];
  let from = range[0];
  let count = 0;
  let reach = 0;
  for (let line = range[0]; line < range[1]; line += 1) {
    for (const node of nodes) {
      if (node.start !== line) continue;
      if (node.counts) count += 1;
      reach = Math.max(reach, node.end);
    }
    if (count >= most && (reach <= line || count >= long)) {
      parts.push([from, line]);
      from = line + 1;
      count = 0;
      reach = 0;
    }
  }
  parts.push([from, range[1]]);
  return parts;
}

/** Whether a node's lines lie wholly in one of `parts`. */
const withinOne = (node, parts) => parts.some(([start, end]) => node.start >= start && node.end <= end);

/**
 * About how many mutants Stryker makes of a range's nodes that no one of its `parts` holds whole,
 * which none of the parts' units mutate; null when every node lies in one part, as after cuts
 * that cross no node.
 */
export function spanningMutants(text, path, range, parts) {
  const spanning = nodesIn(text, path, range).filter((node) => !withinOne(node, parts));
  return spanning.length === 0 ? null : spanning.filter((node) => node.counts).length;
}

/**
 * Locations grouped into units of about `most` mutants each, in encounter order (`nodeUnits`,
 * `spanningNodeUnits`): sorted by start, ties broken by the larger range first, so an ancestor is
 * always visited (and placed) before any of its descendants. A cut can then only ever separate a
 * node from descendants not yet reached — never from an ancestor already placed in an earlier unit
 * — because two distinct AST node ranges are always either disjoint or nested one inside the other,
 * never partially overlapping, and a subtree occupies a contiguous run of this order.
 *
 * That ordering is what makes each unit's own Stryker scope safe to build from its own nodes' exact
 * locations (`unitMutateRanges`) rather than a shared outer range: a mutate range only ever holds a
 * node wholly within it (Stryker's `shouldMutate`), so an ancestor outside this unit, or a deeper
 * descendant another unit owns, simply falls out of scope on its own — nothing needs excluding for
 * either. The one case left is a unit's own node structurally *containing* another unit's node
 * (a shallower unit sharing a chain with a deeper one): that inner node is in scope by containment,
 * so `unitNodeExclusions` excludes it, by construction always a descendant of one of this unit's own
 * nodes, never an ancestor — excluding an ancestor would wrongly blank this unit's own nodes with it
 * (Stryker's ignorer, `IgnorerBookkeeper` in `@stryker-mutator/instrumenter`, ignores a node's whole
 * subtree, not just the node), which is exactly the bug a cut across one ancestor/descendant chain
 * used to cause back when every unit's scope was the whole shared range: confirmed by instrumenting
 * a fixture with the real instrumenter and ouro's own ignorer (`scripts/mutation.test.mjs`) — 56 of a
 * 12-level nested-if's 62 mutants ran in no unit at all, because the unit excluding the outermost if
 * (owned by another unit) blanked every if nested inside it, including its own.
 */
function chunkNodes(nodes, most) {
  const sorted = [...nodes].sort(
    (a, b) => comparePositions(a.location.start, b.location.start) || comparePositions(b.location.end, a.location.end),
  );
  const parts = [];
  let part = [];
  let mutants = 0;
  for (const node of sorted) {
    part.push(node);
    mutants += node.mutants;
    if (mutants >= most) {
      parts.push({ nodes: part.map(({ location }) => location), mutants });
      part = [];
      mutants = 0;
    }
  }
  if (part.length > 0) parts.push({ nodes: part.map(({ location }) => location), mutants });
  return parts;
}

function buildNodeParts(nodes, most) {
  const grouped = new Map();
  const wrappers = [];
  for (const node of nodes) {
    const location = { start: { line: node.start, column: node.startColumn }, end: { line: node.end, column: node.endColumn } };
    if (node.wrapper) {
      wrappers.push(location);
      continue;
    }
    if (!node.counts) continue;
    const key = JSON.stringify(location);
    if (!grouped.has(key)) grouped.set(key, { location, mutants: 0 });
    grouped.get(key).mutants += 1;
  }
  return Object.assign(chunkNodes([...grouped.values()], most), { wrappers });
}

/**
 * A range's spanning mutants (`spanningMutants`), as individual node locations chunked into units
 * of about `most` each, so one node too large for any part (a long function body a heavy file's
 * cuts land inside, message-list.tsx's hold()) still spreads its own mutants across more than one
 * unit instead of collecting them all into a single, uncapped spanning unit.
 */
export function spanningNodeUnits(text, path, range, parts, most) {
  return buildNodeParts(nodesIn(text, path, range).filter((node) => !withinOne(node, parts)), most);
}

/** A slow test's partition with the smallest largest unit, including the spanning unit. */
function splitSlowRange(text, path, range) {
  let best;
  for (const long of [HANG_UNIT_MUTANTS, HANG_UNIT_MUTANTS * 4, LONG_UNIT_MUTANTS]) {
    const parts = splitRange(text, path, range, HANG_UNIT_MUTANTS, long);
    const largest = parts.reduce(
      (size, part) => Math.max(size, estimateMutants(text, path, [part])),
      spanningMutants(text, path, range, parts) ?? 0,
    );
    if (!best || largest < best.largest) best = { parts, largest };
  }
  return best.parts;
}

/**
 * The units the CI shards share out: each changed range of runtime source, a long one cut into
 * parts (`splitRange`), with its estimated mutants and its file's tests (`own`, `wider`), keyed as
 * Stryker names it (`path:start-end`). A range, not a file, so one file with many slow mutants
 * (Sheet's parts, the Toaster's announcer) spreads across shards. A range cut across a node also
 * makes a spanning unit, keyed by the whole range, with its `parts`: it mutates the whole range
 * except what lies wholly in a part (`unitExclusions`), so each mutant runs in exactly one unit.
 */
export function shardUnits(changed, { read = (path) => readFileSync(join(root, path), "utf8"), testsFor = (path) => testFilesFor([path]), seconds = testSeconds() } = {}) {
  const units = {};
  for (const [path, ranges] of Object.entries(changed)) {
    if (!runtimeSource(path)) continue;
    const text = read(path);
    const ast = parse(text, { sourceType: "module", sourceFilename: path, errorRecovery: true, plugins: ["typescript", "jsx"], tokens: true });
    const body = ast.program.body;
    const code = ast.tokens.filter((token) => token.type !== "CommentLine" && token.type !== "CommentBlock" && token.type.label !== "eof");
    const tests = testsFor(path);
    const heavy = [...tests.own, ...tests.wider].reduce((sum, file) => sum + (seconds[file] ?? unmeasuredSeconds), 0) >= HEAVY_TEST_SECONDS;
    for (const range of ranges) {
      if (!code.some(({ loc }) => loc.start.line <= range[1] && loc.end.line >= range[0])) continue;
      const statements = body.filter(({ loc }) => loc.start.line <= range[1] && loc.end.line >= range[0]);
      // Static imports have no Stryker mutants; their empty shards otherwise dry-run the entire component.
      if (statements.length && statements.every((node) => node.type === "ImportDeclaration" && !node.attributes?.length && !node.assertions?.length)) continue;
      // Nor has a range with no mutable node wholly in it, such as one JSX attribute's string: its shard would run every test for nothing.
      const mutable = (lines) => nodesIn(text, path, lines).some(({ counts }) => counts);
      if (!mutable(range)) continue;
      const parts = path in hangRates
        ? splitRange(text, path, range, HANG_UNIT_MUTANTS, HANG_UNIT_MUTANTS)
        : heavy ? splitSlowRange(text, path, range) : splitRange(text, path, range);
      if (parts.length === 1 && range[0] === range[1]) {
        const nodeParts = nodeUnits(text, path, range);
        if (nodeParts.length > 1) {
          for (const [index, nodePart] of nodeParts.entries()) {
            const id = `${path}:${range[0]}-${range[1]}@${index}`;
            units[id] = { path, range, nodes: nodePart.nodes, nodeParts, mutants: nodePart.mutants, ...tests };
          }
          continue;
        }
      }
      const partUnits = parts.map((part) => ({ part, mutants: estimateMutants(text, path, [part]) }));
      // Line-based splitting cannot cut inside a dense line (such as a chained ternary/regex helper in a
      // file with a slow test suite, e.g. message-list-styles.ts in #6241) or an over-target part: when
      // any part still holds more than HANG_UNIT_MUTANTS mutants and alone exceeds SHARD_TARGET_SECONDS,
      // split the range at AST-node boundaries instead so every unit stays bounded.
      const overTarget = (mutants) =>
        mutants > HANG_UNIT_MUTANTS &&
        shardCost([path], { [path]: { path, mutants, ...tests } }, seconds) > SHARD_TARGET_SECONDS;
      if (partUnits.some(({ mutants }) => overTarget(mutants))) {
        const nodeParts = nodeUnits(text, path, range, HANG_UNIT_MUTANTS);
        if (nodeParts.length > 1) {
          for (const [index, nodePart] of nodeParts.entries()) {
            const id = `${path}:${range[0]}-${range[1]}@${index}`;
            units[id] = { path, range, nodes: nodePart.nodes, nodeParts, mutants: nodePart.mutants, ...tests };
          }
          continue;
        }
      }
      for (const { part, mutants } of partUnits) if (mutable(part)) units[`${path}:${part[0]}-${part[1]}`] = { path, range: part, mutants, ...tests };
      const spanning = parts.length > 1 ? spanningMutants(text, path, range, parts) : null;
      if (spanning !== null && (heavy || path in hangRates) && spanning > HANG_UNIT_MUTANTS) {
        const nodeParts = spanningNodeUnits(text, path, range, parts, HANG_UNIT_MUTANTS);
        for (const [index, nodePart] of nodeParts.entries()) {
          const id = `${path}:${range[0]}-${range[1]}@${index}`;
          units[id] = { path, range, parts, nodes: nodePart.nodes, nodeParts, mutants: nodePart.mutants, ...tests };
        }
      } else if (spanning !== null) {
        units[`${path}:${range[0]}-${range[1]}`] = { path, range, parts, mutants: spanning, ...tests };
      }
    }
  }
  return units;
}

/** Changed ranges split at mutable AST-node locations when line cuts cannot keep every unit under target. */
export function nodeUnits(text, path, range, most = 1) {
  return buildNodeParts(nodesIn(text, path, range), most);
}

/** The changed lines of some units, by file, as `changedLines` gives them. */
export function unitChanges(ids, units) {
  const changes = {};
  for (const id of ids) {
    const { path, range } = units[id];
    const ranges = (changes[path] ??= []);
    if (!ranges.some(([start, end]) => start === range[0] && end === range[1])) ranges.push(range);
  }
  return changes;
}

/**
 * The lines, by file, that the chosen spanning units' ranges hold but other units own: the parts
 * of their ranges that are not among `ids`. A mutant that lies wholly in one of them is another
 * shard's, so this run leaves it out (the `ouro-parts` reason in scripts/mutation/plugins.mjs) and
 * does not report it (`scopeReport`).
 */
export function unitExclusions(ids, units) {
  const chosen = new Set(ids);
  const excluded = {};
  for (const id of ids) {
    const { path, parts } = units[id];
    for (const part of parts ?? []) if (!chosen.has(`${path}:${part[0]}-${part[1]}`)) (excluded[path] ??= []).push(part);
  }
  return excluded;
}

/**
 * Another unit's own node (or a non-leaf call/throw statement wrapper with no owned inner mutant)
 * structurally nested inside one of this shard's own nodes, excluding nothing that contains an
 * owned node of this shard (see `chunkNodes`).
 */
export function unitNodeExclusions(ids, units) {
  const excluded = {};
  const seen = new Set();
  for (const id of ids) {
    const { path, nodeParts } = units[id];
    if (!nodeParts || seen.has(nodeParts)) continue;
    seen.add(nodeParts);
    const owned = ids.filter((other) => units[other].nodeParts === nodeParts).flatMap((other) => units[other].nodes ?? []);
    const ownedKeys = new Set(owned.map((location) => JSON.stringify(location)));
    for (const node of [...nodeParts.flatMap(({ nodes }) => nodes), ...(nodeParts.wrappers ?? [])]) {
      if (ownedKeys.has(JSON.stringify(node))) continue;
      // Never exclude a node that contains one of this shard's own nodes: Stryker's ignorer skips an
      // excluded node's entire subtree, so excluding an ancestor between two owned units would blank
      // the deeper owned unit's mutants.
      if (owned.some((ownedNode) => contains(ownedNode, node)) && !owned.some((ownedNode) => contains(node, ownedNode))) {
        (excluded[path] ??= []).push(node);
      }
    }
  }
  return excluded;
}

/**
 * By file, the lines a shard shares with other node units (a range that is no spanning unit's) and the
 * nodes it owns there (`nodes`) and the node units' other nodes (`others`): what `scopeReport` keeps a mutant
 * on those lines against, apart from `unitNodeExclusions`, which only names nodes inside the shard's own,
 * never an ancestor. A result belongs to the innermost node that holds it, so a sibling's node between two
 * owned ones (which instrumentation cannot exclude) still drops its own results.
 */
export function unitOwnedNodes(ids, units) {
  const owned = {};
  for (const id of ids) {
    const { path, range, nodes, parts, nodeParts } = units[id];
    if (!nodes || parts) continue;
    const entry = (owned[path] ??= { lines: [], nodes: [], others: [] });
    if (!entry.lines.some(([start, end]) => start === range[0] && end === range[1])) entry.lines.push(range);
    entry.nodes.push(...nodes);
    for (const node of [...nodeParts.flatMap((part) => part.nodes), ...(nodeParts.wrappers ?? [])]) entry.others.push(node);
  }
  for (const entry of Object.values(owned)) {
    const keys = new Set(entry.nodes.map((node) => JSON.stringify(node)));
    entry.others = entry.others.filter((node) => !keys.has(JSON.stringify(node)));
  }
  return owned;
}

/**
 * The estimated seconds (`shardCost`) a CI shard is planned to at most. A mutation shard is on the pull
 * request's critical path (scripts/ci-budget.mjs), and the fitted `shardCost` ran 0.6 to 2.2 times the
 * actual time over the 22 longest shards of 11 pull request runs. A Combobox change (CI run 46136739670) planned
 * 633 s for its costliest shard, which ran 16.7 minutes and put the critical path at 18.4 minutes, so the target
 * is 400 s: only a change big enough to plan the 24-shard cap is unaffected.
 */
export const SHARD_TARGET_SECONDS = 400;

/** What a mutant's tests may take beyond 1.5 times their own time before it counts as hung (`strykerTimeout`, scripts/mutation/cache.mjs). */
const HANG_MS = 10_000;

/**
 * Minutes Stryker gives the first run, which runs every test file the mutated files name, the
 * importers' too: the measured seconds of those files, one after another, and never less than
 * Stryker's default of 5. A lib file every component imports (cn.ts) names some 200 files, which
 * take longer than 5 minutes even with Vitest running them side by side.
 */
export function dryRunMinutes(testsByFile, seconds = testSeconds()) {
  const files = new Set(Object.values(testsByFile).flatMap(({ own, wider }) => [...own, ...wider]));
  const total = [...files].reduce((sum, file) => sum + (seconds[file] ?? unmeasuredSeconds), 0);
  return Math.max(5, Math.ceil(total / 60));
}

/** `--shard 2/3` as a 1-based index and a count; null without one. */
export function parseShard(value) {
  if (value === undefined) return null;
  const match = /^(\d+)\/(\d+)$/.exec(value);
  const index = Number(match?.[1]);
  const count = Number(match?.[2]);
  if (!match || count < 1 || index < 1 || index > count) throw new Error(`--shard takes <index>/<count>, such as 2/3, not ${value}`);
  return { index, count };
}

/** A Stryker comment that turns mutation off for one line, naming the mutators and saying why. */
const reasonedDisable = /\/\/\s*Stryker disable next-line [A-Za-z]+(?:,[A-Za-z]+)*: \S/;

/**
 * Every Stryker comment a unified diff (`git diff -U0`) adds to runtime source that is not
 * `// Stryker disable next-line <Mutator>: <reason>`, as `path:line: comment`: `disable all`
 * would silence the rest of the file, and a disable with no reason hides why a mutant cannot
 * matter. (`restore` is never needed after a next-line disable.)
 */
export function disableProblems(diff) {
  const problems = [];
  let path = null;
  let line = 0;
  for (const text of diff.split("\n")) {
    const file = /^\+\+\+ (?:b\/)?(.+)$/.exec(text);
    if (file) {
      path = file[1] === "/dev/null" ? null : file[1];
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
    if (hunk) {
      line = Number(hunk[1]);
      continue;
    }
    if (!text.startsWith("+")) continue;
    const added = text.slice(1);
    if (path && runtimeSource(path) && /Stryker (?:disable|restore)/.test(added) && !reasonedDisable.test(added)) problems.push(`${path}:${line}: ${added.trim()}`);
    line += 1;
  }
  return problems;
}

/** How many Stryker disable comments a text holds. */
export function countDisables(text) {
  return (text.match(/Stryker disable/g) ?? []).length;
}

/** The Stryker disable comments in the runtime source at a ref, or in the working tree without one. */
function disablesAt(ref) {
  const found = spawnSync("git", ["grep", "-e", "Stryker disable", ...(ref ? [ref] : []), "--", componentsDir, libDir], { cwd: root, encoding: "utf8" });
  return found.stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => (ref ? line.slice(ref.length + 1) : line))
    .filter((line) => runtimeSource(line.slice(0, line.indexOf(":"))))
    .reduce((total, line) => total + countDisables(line), 0);
}

/** Stryker's `mutate` patterns: each changed line range of each runtime file, `path:start-end`. */
export function mutateRanges(changes) {
  return Object.entries(changes)
    .filter(([path]) => runtimeSource(path))
    .flatMap(([path, ranges]) => ranges.map(([start, end]) => `${path}:${start}-${end}`));
}

/**
 * Stryker's `mutate` patterns for a shard's units (`ids`): a node-sub-unit's (`units[id].nodes`) own
 * nodes, each as its own exact location (`path:startLine:startColumn-endLine:endColumn`), instead of
 * its whole shared range -- babel's own `node.loc` needs no adjustment to build this string (line is
 * 1-indexed, column 0-indexed and end-exclusive, on both sides of the `mutate` config's own parsing,
 * `@stryker-mutator/core`'s `project-reader.ts` and `@stryker-mutator/instrumenter`'s
 * `toBabelLineNumber`). Every other unit keeps the whole-range pattern (`mutateRanges`), unaffected.
 */
export function unitMutateRanges(ids, units) {
  const plain = unitChanges(
    ids.filter((id) => !units[id].nodes),
    units,
  );
  return [
    ...mutateRanges(plain),
    ...ids
      .filter((id) => units[id].nodes)
      .flatMap((id) => {
        const { path, nodes } = units[id];
        return nodes.map(
          (location) => `${path}:${location.start.line}:${location.start.column}-${location.end.line}:${location.end.column}`,
        );
      }),
  ];
}

/** The mutants that no test failed on: survived, or reached by no test. */
export function survivors(results) {
  return results.filter((mutant) => mutant.status === "Survived" || mutant.status === "NoCoverage");
}

/** One line per surviving mutant: where it is, what Stryker changed, and to what. */
export function describeSurvivor(mutant) {
  const { line, column } = mutant.location.start;
  return `${mutant.fileName}:${line}:${column + 1} ${mutant.mutatorName}: ${mutant.replacement ?? ""}`.trim();
}

/**
 * What a finished run says of its mutants, and whether it fails. A mutant whose browser was lost
 * neither passed nor failed a test, so it fails the run by itself, named with the reason.
 */
export function verdict(results) {
  const unjudged = results.filter(isUnjudged);
  const surviving = survivors(results);
  const lines = [];
  if (unjudged.length > 0) {
    lines.push(
      `${unjudged.length} mutant(s) in the changed lines were not judged: the run ended without a verdict, so they count neither as caught nor as survivors. Run the job again: it tests them again and keeps the others' results.\n${unjudged.map((mutant) => `${describeSurvivor(mutant)}\n  ${mutant.status}: ${mutant.statusReason ?? "no reason given"}`).join("\n")}`,
    );
  }
  if (surviving.length > 0) {
    lines.push(
      `${surviving.length} mutant(s) in the changed lines failed no test. Add a test that fails on each change, or, when it cannot alter behaviour, write the reason on the line before it: // Stryker disable next-line <Mutator>: <why>\n${surviving.map(describeSurvivor).join("\n")}`,
    );
  }
  if (lines.length > 0) return { passed: false, message: lines.join("\n") };
  return { passed: true, message: `Every one of ${results.filter((mutant) => mutant.status !== "Ignored").length} mutants in the changed lines failed a test.` };
}

/**
 * What the dry run's tests run on besides the repository: Node, the runner image and the browser
 * builds Playwright would launch (its `browsers.json`), so a new browser or image misses the
 * stored dry run's key.
 */
export function runtimeIdentity(env = process.env, node = process.version, browsers = browserBuilds()) {
  return JSON.stringify({ node, image: env["ImageVersion"] ?? "", browsers });
}

function browserBuilds() {
  try {
    const fromRoot = createRequire(join(root, "package.json"));
    // pnpm keeps playwright-core out of the root: find it from @playwright/test's own folder.
    const path = join(dirname(createRequire(fromRoot.resolve("@playwright/test")).resolve("playwright-core")), "browsers.json");
    return JSON.parse(readFileSync(path, "utf8")).browsers.map(({ name, revision, browserVersion }) => [name, revision, browserVersion]);
  } catch {
    return null;
  }
}

const devSource = `${libDir}dev.ts`;
const devTest = `${libDir}dev.test.ts`;

/** Only a pin that changes the command literal alone and its exact expectation has one known mutant. */
export function pinMutationLine(files) {
  if (pinProblems(files).length) return;
  const pkg = files.find(({ path }) => path === "package.json");
  const before = JSON.parse(pkg.before);
  const after = JSON.parse(pkg.after);
  const previous = before.ouro?.latestRelease;
  const next = after.ouro?.latestRelease;
  if (![previous, next].every((tag) => /^v\d+\.\d+\.\d+$/.test(tag))) return;
  if (!before.description?.includes(`#${previous}`) || before.description.replace(`#${previous}`, `#${next}`) !== after.description) return;
  const command = "npx shadcn@latest add ourostack/ouro-ui/ouro-base#";
  const from = command + previous;
  const to = command + next;
  for (const path of [devSource, devTest]) {
    const file = files.find((entry) => entry.path === path);
    if (!file || !file.before.includes(from) || file.before.replace(from, to) !== file.after) return;
  }
  const lines = files.find(({ path }) => path === devSource).after.split("\n");
  const index = lines.findIndex((line) => line.trim() === `"${to}",`);
  if (index >= 0) return index + 1;
}

/** A timeout, a missing result or a runner error without a failing baseline test proves no kill. */
export function pinKill(results, baseline, line) {
  if (results.length !== 1 || !baseline?.length || baseline.some((test) => test.status === TestStatus.Failed)) return false;
  const [mutant] = results;
  return typeof mutant.fileName === "string" && relative(root, resolvePath(root, mutant.fileName)).split("\\").join("/") === devSource &&
    mutant.location?.start?.line === line && mutant.location?.end?.line === line && mutant.mutatorName === "StringLiteral" &&
    mutant.status === "Killed" && mutant.testsCompleted > 0 && Array.isArray(mutant.killedBy) &&
    baseline.some((test) => test.status === TestStatus.Success && typeof test.id === "string" && mutant.killedBy.includes(test.id));
}

async function main(args) {
  // `--only <path>` mutates one file's changed lines, while you work on it; `--shard <i>/<n>`
  // mutates the ith of n groups of the changed ranges, balanced by their estimated mutants and
  // their tests' measured time (CI).
  const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const only = option("--only");
  const shard = parseShard(option("--shard"));
  const [base = "origin/main", head] = args.filter((arg, index) => !arg.startsWith("--") && !args[index - 1]?.startsWith("--"));
  const range = head ? `${base}...${head}` : base;
  // A moved file (-M) keeps its lines: only what the move changed is mutated.
  const git = (paths) => spawnSync("git", ["diff", "-U0", "-M", range, "--", ...paths], { cwd: root, encoding: "utf8" });
  const whole = git([componentsDir, libDir]);
  if (whole.status !== 0) throw new Error(`git diff failed: ${whole.stderr}`);
  // `--count <min>/<max>`: how many shards CI's mutation-plan job starts (`shardCount`), or 0 when
  // no changed path is runtime source (`mutates`), so a pull request with nothing to mutate starts none.
  const counting = option("--count");
  if (counting) {
    const names = spawnSync("git", ["diff", "--name-only", "-M", range, "--", componentsDir, libDir], { cwd: root, encoding: "utf8" });
    if (names.status !== 0) throw new Error(`git diff failed: ${names.stderr}`);
    if (!mutates(names.stdout.split("\n").filter(Boolean))) {
      console.log(0);
      return 0;
    }
    const [min, max] = counting.split("/").map(Number);
    console.log(shardCount(shardUnits(changedLines(whole.stdout)), testSeconds(), { min, max, target: SHARD_TARGET_SECONDS }));
    return 0;
  }
  // Every Stryker comment the change adds says which mutator, for one line, and why; and the
  // count may only grow by the comments the change shows.
  const unreasoned = disableProblems(whole.stdout);
  const mergeBase = spawnSync("git", ["merge-base", base, head ?? "HEAD"], { cwd: root, encoding: "utf8" }).stdout.trim();
  const [before, after] = [disablesAt(mergeBase), disablesAt(head)];
  const shown = whole.stdout.split("\n").filter((line) => line.startsWith("+") && !line.startsWith("+++")).reduce((total, line) => total + countDisables(line), 0);
  console.log(`Stryker disable comments in the runtime source: ${before} at the base, ${after} now.`);
  if (unreasoned.length > 0 || after - before > shown) {
    console.error(
      [
        ...unreasoned.map((problem) => `${problem}: a Stryker comment must be // Stryker disable next-line <Mutator>: <why>, for one line with its reason.`),
        ...(after - before > shown ? [`${after - before - shown} Stryker disable comment(s) appeared that the change does not show.`] : []),
      ].join("\n"),
    );
    return 1;
  }
  const diff = only ? git([only]) : whole;
  if (diff.status !== 0) throw new Error(`git diff failed: ${diff.stderr}`);
  const changed = changedLines(diff.stdout);
  let changes = changed;
  let excluded = {};
  let excludedNodes = {};
  let owned = {};
  let mutate;
  if (shard) {
    const seconds = testSeconds();
    const units = shardUnits(changed);
    const shards = planShards(units, shard.count, seconds);
    const ids = shards[shard.index - 1];
    console.log(
      `Shard ${shard.index}/${shard.count} of the changed ranges, by estimated mutants and their tests' measured time (scripts/mutation/test-seconds.json):\n${shards
        .map((shardIds, index) => `${index + 1} (~${Math.round(shardCost(shardIds, units, seconds))}s): ${shardIds.map((id) => `${id} (~${units[id].mutants})`).join(", ") || "none"}`)
        .join("\n")}`,
    );
    changes = unitChanges(ids, units);
    excluded = unitExclusions(ids, units);
    excludedNodes = unitNodeExclusions(ids, units);
    owned = unitOwnedNodes(ids, units);
    mutate = unitMutateRanges(ids, units);
  } else {
    mutate = mutateRanges(changes);
  }
  if (mutate.length === 0) {
    console.log("No runtime source line changed: nothing to mutate.");
    return 0;
  }
  const testsByFile = Object.fromEntries(Object.keys(changes).filter(runtimeSource).map((path) => [path, testFilesFor([path])]));
  console.log(
    `Mutating ${mutate.length} changed range(s), each mutant against its own file's tests, then its importers' for a mutant they miss:\n${Object.entries(testsByFile)
      .map(([path, { own, wider }]) => `- ${path}: ${own.length} + ${wider.length} test file(s), ${mutate.filter((range) => range.startsWith(`${path}:`)).map((range) => range.slice(path.length + 1)).join(", ")}`)
      .join("\n")}`,
  );
  const changedPaths = [...new Set(whole.stdout.split("\n").filter((line) => line.startsWith("+++ b/")).map((line) => line.slice(6)))];
  process.env["OURO_MUTATION_CHANGED_TESTS"] = JSON.stringify(changedPaths.filter((path) => /\.test\.tsx?$/.test(path)));
  process.env["OURO_MUTATION_TESTS"] = JSON.stringify(testsByFile);
  process.env["OURO_MUTATION_EXCLUDED"] = JSON.stringify(excluded);
  process.env["OURO_MUTATION_EXCLUDED_NODES"] = JSON.stringify(excludedNodes);
  // The quarantined tests that apply now are skipped (scripts/mutation/setup.ts): a dry run aborts on any failure, so it cannot
  // forgive one after the fact as a browser shard does (scripts/quarantine.mjs shard).
  const quarantined = (await liveEntries()).map(({ project, file, title, issue, owner, expiry }) => ({ project, file, title, issue, owner, expiry }));
  for (const entry of quarantined) {
    console.log(`::warning title=Quarantined test skipped::${entry.project} ${entry.file} > ${entry.title} is quarantined (issue ${entry.issue}, owner @${entry.owner}, expiry ${entry.expiry}), so this mutation run skips it.`);
  }
  process.env["OURO_MUTATION_QUARANTINED"] = JSON.stringify(quarantined);
  // The dry run is kept under a key over everything it reads (`dryRunKey`), so a later push to the
  // same pull request whose files, tests and settings are unchanged reuses it.
  const mutatedFiles = Object.keys(testsByFile);
  process.env["OURO_MUTATION_DRYRUN_KEY"] = dryRunKey(
    mutatedFiles,
    [...new Set(Object.values(testsByFile).flatMap(({ own, wider }) => [...own, ...wider]))],
    mutate,
    [readFileSync(fileURLToPath(import.meta.url), "utf8"), runtimeIdentity(), JSON.stringify(quarantined)].join("\0"),
  );
  process.env["OURO_MUTATION_DRYRUN_FILE"] = join(root, ".tmp/stryker-dry-run.json");
  const incrementalFile = join(root, ".tmp/stryker-incremental.json");
  const survivorFile = join(root, ".tmp/stryker-survivors.jsonl");
  rmSync(survivorFile, { force: true });
  process.env["OURO_MUTATION_SURVIVORS"] = survivorFile;
  const kept = existsSync(incrementalFile) ? JSON.parse(readFileSync(incrementalFile, "utf8")) : null;
  // Every runtime file the pull request changes, a deletion-only change too: what pruneChangedFiles
  // follows imports to, and what each run records the digest of.
  const changedFiles = changedPaths.filter(runtimeSource);
  if (kept) writeFileSync(incrementalFile, JSON.stringify(dropUnjudged(pruneChangedFiles(kept, { changed: changedFiles }))));
  const { Stryker } = await import("@stryker-mutator/core");
  // What the runners tell the ones that replace them (`attempted`, scripts/mutation/plugins.mjs), for one Stryker run.
  const attemptsFile = join(root, ".tmp/stryker-attempts.txt");
  process.env["OURO_MUTATION_ATTEMPTS"] = attemptsFile;
  rmSync(attemptsFile, { force: true });
  const options = strykerOptions({ mutate, sources: Object.keys(changes).filter(runtimeSource), dryRunTimeoutMinutes: dryRunMinutes(testsByFile) });
  // Never classify a worktree edit or a partial selection from a different commit as a pin.
  const pin = !only && !head && mutate.length === 1 && testsByFile[devSource]?.own.includes(devTest) &&
    spawnSync("git", ["diff", "--quiet", "HEAD"], { cwd: root }).status === 0 &&
    pinMutationLine(pinDiff(mergeBase, "HEAD"));
  if (pin) {
    // The short run must earn its kill from scratch. Its baseline must never seed the full importer run.
    const dryFile = process.env["OURO_MUTATION_DRYRUN_FILE"];
    const pinFile = join(root, ".tmp/stryker-pin-dry-run.json");
    rmSync(pinFile, { force: true });
    rmSync(incrementalFile, { force: true });
    process.env["OURO_MUTATION_DRYRUN_FILE"] = pinFile;
    process.env["OURO_MUTATION_TESTS"] = JSON.stringify({ [devSource]: { own: [devTest], wider: [] } });
    try {
      console.log(`Checking the release command at ${devSource}:${pin} with ${devTest} first.`);
      const first = await new Stryker({ ...options, incremental: false, reporters: ["clear-text"] }).runMutationTest();
      if (pinKill(first, storedDryRun(), pin)) {
        console.log(`The release command mutant was killed by ${first[0].killedBy.join(", ")}.`);
        return 0;
      }
    } finally {
      process.env["OURO_MUTATION_TESTS"] = JSON.stringify(testsByFile);
      process.env["OURO_MUTATION_DRYRUN_FILE"] = dryFile;
      rmSync(pinFile, { force: true });
      rmSync(attemptsFile, { force: true });
    }
    // Even a warm cache must prove the importer baseline afresh after an inconclusive short pass.
    rmSync(dryFile, { force: true });
    console.log("No proven release command kill. Running the full baseline and importer tests.");
  }
  const keep = () => {
    // What this run owns, alone: Stryker also writes every kept mutant it did not run, with the
    // status it had, which another shard's fresh result must not meet in the merge. Unjudged ones
    // are left out, so the next run tests them.
    if (existsSync(incrementalFile)) writeFileSync(incrementalFile, JSON.stringify(keptReport(JSON.parse(readFileSync(incrementalFile, "utf8")), { changes, excluded, excludedNodes, owned, changedFiles, mutatedFiles: Object.keys(testsByFile) })));
  };
  return await conclude({
    run: () => new Stryker(options).runMutationTest(),
    keep,
    mine: (mutant) => inScope(mutant, changes, excluded, excludedNodes, owned),
    proven: (results) => !pin || pinKill(results, storedDryRun(), pin),
  });
}

/**
 * Stryker's settings for a run over `mutate`, ranges in the runtime files `sources`. Its limit for a
 * mutant holds the runner's own times too (`GRACE_MS`, scripts/mutation/plugins.mjs), so the runner answers first.
 */
export function strykerOptions({ mutate, sources, dryRunTimeoutMinutes }) {
  return {
    mutate,
    testRunner: "vitest-browser",
    plugins: [join(root, "scripts/mutation/plugins.mjs")],
    ignorers: ["ouro-classes"],
    coverageAnalysis: "off",
    inPlace: true,
    // Stryker touches only the files it mutates: no `// @ts-nocheck` written into the rest.
    ignorePatterns: ["**", ...sources.map((path) => `!${path}`)],
    disableTypeChecks: false,
    concurrency: mutationRunners(),
    reporters: ["clear-text", "progress", "ouro-survivors"],
    clearTextReporter: { reportTests: false, reportMutants: false, reportScoreTable: true },
    tempDirName: ".tmp/stryker",
    // Results kept from the last run (CI restores the shards' results, merged, under a key that
    // changes with the tests, the harness and what the mutated files import, and the results of a
    // file whose source changed are dropped above): a mutant whose file and tests have not changed
    // since is not run again.
    incremental: true,
    incrementalFile: ".tmp/stryker-incremental.json",
    timeoutMS: HANG_MS + GRACE_MS,
    dryRunTimeoutMinutes,
    thresholds: { high: 100, low: 100, break: null },
  };
}

/** What a run keeps of Stryker's report: the mutants it owns and judged, with the digests that say when they still hold. */
export function keptReport(report, { changes, excluded, excludedNodes, owned, changedFiles, mutatedFiles }) {
  return recordTests(recordSources(dropUnjudged(scopeReport(report, changes, excluded, excludedNodes, owned)), changedFiles), mutatedFiles);
}

/**
 * Runs the mutants, keeps their results even when the run fails, and gives the exit code: 0 only when
 * each of this run's mutants (`mine`) was judged and caught (`verdict`), and the pin's kill is `proven`.
 */
export async function conclude({ run, keep, mine, proven = () => true }) {
  let results;
  try {
    results = await run();
  } finally {
    keep();
  }
  results = results.filter(mine);
  const { passed, message } = verdict(results);
  if (passed && !proven(results)) {
    console.error("The full run did not prove a kill of the release command mutant.");
    return 1;
  }
  if (passed) console.log(message);
  else console.error(message);
  return passed ? 0 : 1;
}

/**
 * How many test runners Stryker starts side by side, each its own Vitest and Chromium: two on a
 * machine with four or more cores (CI's runners have four), so a shard's mutants take about half
 * the time, and one on a smaller one, where two would slow each other past the mutant timeout.
 * `OURO_MUTATION_RUNNERS` overrides it.
 */
export function mutationRunners(cores = availableParallelism(), override = process.env["OURO_MUTATION_RUNNERS"]) {
  if (override !== undefined && override !== "") return Math.max(1, Number.parseInt(override, 10) || 1);
  return cores >= 4 ? 2 : 1;
}

/** Whether Stryker's result for a mutant lies in the changed ranges this run mutated, outside the lines other shards own (its file name may be absolute). */
export function inScope(mutant, changes, excluded = {}, excludedNodes = {}, owned = {}) {
  const path = relative(root, resolvePath(root, mutant.fileName)).split("\\").join("/");
  return Object.keys(scopeReport({ files: { [path]: { mutants: [mutant] } } }, changes, excluded, excludedNodes, owned).files).length > 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
