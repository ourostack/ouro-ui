import assert from "node:assert/strict";
import test from "node:test";
import { classifyPair, translationOf } from "../feel/pair-evidence.ts";

const node = (y, ty = 0, animations = []) => ({
  tag: "div",
  rect: { x: 0, y, width: 100, height: 50 },
  transform: ty ? `matrix(1, 0, 0, 1, 0, ${ty})` : "none",
  translate: "none",
  scale: "none",
  rotate: "none",
  opacity: "1",
  ty,
  tx: 0,
  animations,
});
const sample = (frame, { y, ty = 0, animations = [], ancestorY = 10, ancestorTy = 0, deepTy = 0, neighbourY = 200 }) => ({
  frame,
  atMs: frame * 16,
  self: node(y, ty, animations),
  offsetY: y,
  scroll: [0, 0, 0, 0, 0, 0],
  chain: [node(ancestorY, ancestorTy), node(0), node(0), node(0), node(0, deepTy)],
  previous: node(neighbourY - 60),
  next: node(neighbourY),
});
const fill = [{ kind: "CSSTransition", playState: "finished", pending: false, currentTime: 200, fill: "backwards", properties: ["transform"] }];

test("pair classifier: a real layout shift on a still element is layout-moved, naming no translation", () => {
  const result = classifyPair(sample(1, { y: 128.14 }), sample(2, { y: 122.75 }));
  assert.equal(result.verdict, "layout-moved");
  assert.equal(result.translationDy, 0);
  assert.ok(Math.abs(result.layoutDy + 5.39) < 0.01);
});

test("pair classifier: a pure translation rise is transform-only, and a layout shift beside it is not", () => {
  assert.equal(classifyPair(sample(1, { y: 128, ty: 5 }), sample(2, { y: 123, ty: 0 })).verdict, "transform-only");
  assert.equal(classifyPair(sample(1, { y: 128, ty: 5 }), sample(2, { y: 118, ty: 0 })).verdict, "unknown");
});

test("pair classifier: anything ambiguous stays unknown", () => {
  const still = sample(1, { y: 128 });
  assert.equal(classifyPair(null, still).verdict, "unknown");
  assert.equal(classifyPair(still, sample(2, { y: 128 })).verdict, "unknown");
  assert.equal(classifyPair(still, sample(2, { y: 123, animations: fill })).verdict, "unknown");
  assert.equal(classifyPair(still, sample(2, { y: 123, ancestorTy: 3 })).verdict, "unknown");
  const scaled = sample(2, { y: 123 });
  scaled.self.scale = "1.1";
  scaled.self.ty = null;
  assert.equal(classifyPair(still, scaled).verdict, "unknown");
  assert.equal(classifyPair(sample(1, { y: 128, ty: 5 }), sample(2, { y: 123, ty: 0, ancestorY: 5 })).verdict, "unknown");
});

test("pair classifier: a scroll-only move and a transform on a distant ancestor stay unknown", () => {
  const still = sample(1, { y: 128 });
  const scrolled = sample(2, { y: 123 });
  scrolled.scroll[1] = 5;
  assert.equal(classifyPair(still, scrolled).verdict, "unknown");
  assert.equal(classifyPair(still, sample(2, { y: 123, deepTy: -5 })).verdict, "unknown");
});

test("pair classifier: translationOf reads matrix, matrix3d and translate, and refuses the rest", () => {
  const none = { transform: "none", translate: "none", scale: "none", rotate: "none" };
  assert.deepEqual(translationOf({ ...none, transform: "matrix(1, 0, 0, 1, 0, 8)" }), { tx: 0, ty: 8 });
  assert.deepEqual(translationOf({ ...none, transform: "matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,8,0,1)" }), { tx: 0, ty: 8 });
  assert.deepEqual(translationOf({ ...none, translate: "0px 8px" }), { tx: 0, ty: 8 });
  assert.equal(translationOf({ ...none, transform: "matrix(2, 0, 0, 1, 0, 8)" }), null);
  assert.equal(translationOf({ ...none, rotate: "10deg" }), null);
});
