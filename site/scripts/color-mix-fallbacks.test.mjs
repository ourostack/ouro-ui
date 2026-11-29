import assert from "node:assert/strict";
import { test } from "node:test";
import { dropColorMixFallbacks, nestSquircleFallbacks } from "./color-mix-fallbacks.mts";

const SUPPORTS = "@supports (color:color-mix(in lab, red, red))";

test("drops the plain fallback and keeps the color-mix() rule, unwrapped", () => {
  const css = `.a{color:red}.bg-p\\/10{background-color:var(--p)}${SUPPORTS}{.bg-p\\/10{background-color:color-mix(in oklab,var(--p)10%,transparent)}}.b{color:blue}`;
  assert.equal(dropColorMixFallbacks(css), ".a{color:red}.bg-p\\/10{background-color:color-mix(in oklab,var(--p)10%,transparent)}.b{color:blue}");
});

test("works inside a media query, where the fallback follows the query's opening brace", () => {
  const css = `@media (hover:hover){.h:hover{border-color:var(--b)}${SUPPORTS}{.h:hover{border-color:color-mix(in oklab,var(--b)70%,transparent)}}}`;
  assert.equal(dropColorMixFallbacks(css), "@media (hover:hover){.h:hover{border-color:color-mix(in oklab,var(--b)70%,transparent)}}");
});

test("keeps a rule before it that is not its fallback: another selector, or other properties", () => {
  const other = `.x{background-color:var(--p)}${SUPPORTS}{.y{background-color:color-mix(in oklab,var(--p)10%,transparent)}}`;
  assert.equal(dropColorMixFallbacks(other), ".x{background-color:var(--p)}.y{background-color:color-mix(in oklab,var(--p)10%,transparent)}");
  const more = `.y{background-color:var(--p);padding:0}${SUPPORTS}{.y{background-color:color-mix(in oklab,var(--p)10%,transparent)}}`;
  assert.equal(dropColorMixFallbacks(more), ".y{background-color:var(--p);padding:0}.y{background-color:color-mix(in oklab,var(--p)10%,transparent)}");
});

test("leaves other @supports blocks alone", () => {
  const css = "@supports (-webkit-touch-callout:none){.t{color:red}}";
  assert.equal(dropColorMixFallbacks(css), css);
});

test("nests a squircle fallback under its identical preceding selector", () => {
  const css = ".a{border-radius:8px}@supports (not (corner-shape:squircle)) and (clip-path:shape(from 0 0, close)){.a{--sq-tl:8px}}";
  assert.equal(nestSquircleFallbacks(css), ".a{border-radius:8px;@supports (not (corner-shape:squircle)) and (clip-path:shape(from 0 0, close)){--sq-tl:8px}}");
});

test("squircle fallback nesting leaves different selectors and other supports rules in place", () => {
  const otherSelector = ".a{border-radius:8px}@supports (not (corner-shape:squircle)) and (clip-path:shape(from 0 0, close)){.b{--sq-tl:8px}}";
  const otherSupport = ".a{border-radius:8px}@supports (display:grid){.a{--sq-tl:8px}}";
  assert.equal(nestSquircleFallbacks(otherSelector), otherSelector);
  assert.equal(nestSquircleFallbacks(otherSupport), otherSupport);
});

test("squircle fallback nesting leaves selector lists alone, preserving each selector's specificity", () => {
  const css = ".card,#special{border-radius:8px}@supports (not (corner-shape: squircle)) and (clip-path: shape(from 0 0, close)){.card,#special{--sq-r:8px}}";
  assert.equal(nestSquircleFallbacks(css), css);
});

test("squircle support pairs with the same selector share it without moving either declaration", () => {
  const css = "@supports (corner-shape: squircle){.card,#special{--sq-s-tl:squircle}}@supports (not (corner-shape: squircle)) and (clip-path: shape(from 0 0, close)){.card,#special{--sq-tl:8px}}";
  assert.equal(nestSquircleFallbacks(css), ".card,#special{@supports (corner-shape: squircle){--sq-s-tl:squircle}@supports (not (corner-shape: squircle)) and (clip-path: shape(from 0 0, close)){--sq-tl:8px}}");
});

test("squircle support pairs with different selectors or intervening rules stay separate", () => {
  const native = "@supports (corner-shape: squircle){.a{--sq-s-tl:squircle}}";
  const fallback = "@supports (not (corner-shape: squircle)) and (clip-path: shape(from 0 0, close)){.b{--sq-tl:8px}}";
  assert.equal(nestSquircleFallbacks(native + fallback), native + fallback);
  assert.equal(nestSquircleFallbacks(native + ".other{color:red}" + fallback.replace(".b", ".a")), native + ".other{color:red}" + fallback.replace(".b", ".a"));
});
