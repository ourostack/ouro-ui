import assert from "node:assert/strict";
import { test } from "node:test";
import { feelProbeScript } from "./registry.mts";
import * as ctx from "../feel/move-context.ts";
const { CONTEXT_ENTRIES, moveContext } = ctx;

const box = (y) => ({ x: 0, y, width: 100, height: 40 });
const node = (parent = null, previous = null) => ({ parent, previous });
const side = (boxes, extra = {}) => ({ boxes: new Map(boxes), scroll: new Map(), transformers: new Map(), transforming: new Set(), shifts: new Map(), ...extra });
const ids = new Map();
const links = {
  parent: (n) => n.parent,
  previous: (n) => n.previous,
  id: (n) => {
    if (!ids.has(n)) ids.set(n, `e${ids.size + 1}`);
    return ids.get(n);
  },
};

test("move context: the same child motion reads differently under a parent that moved and one that held", () => {
  const build = (parentY) => {
    const parent = node();
    const child = node(parent);
    return moveContext(child, side([[child, box(10)], [parent, box(0)]]), side([[child, box(11.0092)], [parent, box(parentY)]]), links);
  };
  const [moved, held] = [build(1.0092), build(0)];
  assert.equal(moved.parent.dy, 1.0092);
  assert.equal(held.parent.dy, 0);
  assert.equal(moved.relation, "current-dom");
});

test("move context: the same box with a different sampled shift reads differently", () => {
  const child = node(node());
  const run = (shift) => moveContext(child, side([[child, box(10)]]), side([[child, box(11)]], { shifts: new Map(shift ? [[child, { y: 1, reshaped: false }]] : []) }), links);
  assert.deepEqual(run(true).shift, { before: "unavailable", after: { y: 1, reshaped: false } });
  assert.deepEqual(run(false).shift, { before: "unavailable", after: "unavailable" });
});

test("move context: a value that was not sampled is unavailable, ids are opaque and stable", () => {
  const lone = node();
  const context = moveContext(lone, side([[lone, box(0)]]), side([[lone, box(1)]]), links);
  assert.equal(context.parent, "unavailable");
  assert.equal(context.precedingSibling, "unavailable");
  const parent = node();
  const child = node(parent);
  const withParent = moveContext(child, side([[child, box(0)]]), side([[child, box(1)]]), links);
  assert.deepEqual(withParent.parent, { id: ids.get(parent), before: "unavailable", after: "unavailable", dx: "unavailable", dy: "unavailable" });
  assert.match(withParent.parent.id, /^e\d+$/);
  assert.equal(moveContext(child, side([]), side([]), links).parent.id, withParent.parent.id);
});

test("move context: scroll and transform memberships name the ancestors, bounded", () => {
  const chain = [];
  for (let i = 0; i < 8; i++) chain.push(node(chain[i - 1] ?? null));
  const leaf = chain[7];
  const scroll = new Map(chain.map((n) => [n, [0, 5]]));
  const context = moveContext(leaf, side([[leaf, box(0)]], { scroll, transforming: new Set(chain) }), side([[leaf, box(1)]], { transforming: new Set([leaf]) }), links);
  assert.equal(context.scroll.length, CONTEXT_ENTRIES);
  assert.deepEqual(context.scroll[0], { id: ids.get(leaf), before: [0, 5], after: "unavailable" });
  assert.equal(context.transform.length, CONTEXT_ENTRIES);
  assert.deepEqual(context.transform[0], { id: ids.get(leaf), before: true, after: true });
  assert.deepEqual(moveContext(leaf, side([]), side([]), links).transform, []);
});

test("keepWinner: caps contexts per run, replaces a kept finding without a stale context, and loses no finding", () => {
  const { keepWinner, comparisonBuilder, CONTEXT_PER_RUN, CONTEXT_PER_COMPARISON } = ctx;
  const slots = new Map();
  const run = { kept: 0 };
  let built = 0;
  const context = (tag) => () => ({ relation: "current-dom", tag, parent: "unavailable", precedingSibling: "unavailable", shift: { before: "unavailable", after: "unavailable" }, scroll: [], transform: [] });
  const comparison = (first, count, valuePx) => {
    const here = { made: 0 };
    for (let i = first; i < first + count; i++) {
      const build = comparisonBuilder(() => (built++, context(`f${valuePx}`)()), here, CONTEXT_PER_COMPARISON);
      keepWinner(slots, `k${i}`, { valuePx }, build, run, CONTEXT_PER_RUN);
    }
  };
  comparison(0, 21, 1);
  assert.equal(slots.size, 21);
  assert.equal([...slots.values()].filter((f) => f.context).length, CONTEXT_PER_COMPARISON);
  comparison(21, 21, 1);
  comparison(42, 21, 1);
  const kept = () => [...slots.values()].filter((f) => f.context).length;
  assert.equal(slots.size, 63);
  assert.equal(kept(), CONTEXT_PER_RUN);
  assert.equal(run.kept, CONTEXT_PER_RUN);
  assert.equal(built, CONTEXT_PER_RUN);
  // A later, larger move replaces a kept finding and carries only its own context; a smaller one changes nothing.
  keepWinner(slots, "k0", { valuePx: 5 }, context("later"), run, CONTEXT_PER_RUN);
  assert.equal(slots.get("k0").valuePx, 5);
  assert.equal(slots.get("k0").context.tag, "later");
  keepWinner(slots, "k0", { valuePx: 2 }, context("smaller"), run, CONTEXT_PER_RUN);
  assert.equal(slots.get("k0").context.tag, "later");
  assert.equal(kept(), CONTEXT_PER_RUN);
  // A larger move that builds nothing leaves no stale context and frees its place.
  keepWinner(slots, "k0", { valuePx: 9 }, undefined, run, CONTEXT_PER_RUN);
  assert.equal(slots.get("k0").context, undefined);
  assert.equal(run.kept, CONTEXT_PER_RUN - 1);
  assert.equal(kept(), run.kept);
  assert.equal(slots.size, 63);
});

test("keepWinner keeps the first finding when the new value is NaN, as a strict greater-than does", () => {
  const slots = new Map([["k", { valuePx: 1 }]]);
  ctx.keepWinner(slots, "k", { valuePx: NaN }, undefined, { kept: 0 }, 8);
  assert.equal(slots.get("k").valuePx, 1);
});

test("the shipped probe script defines the move context helper once and inlines no import", () => {
  const script = feelProbeScript(process.cwd());
  assert.equal((script.match(/function keepWinner\(/g) ?? []).length, 1);
  assert.equal((script.match(/function moveContext\(/g) ?? []).length, 1);
  assert.doesNotMatch(script, /move-context/);
});
