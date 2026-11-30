import assert from "node:assert/strict";
import test from "node:test";
import postcss from "postcss";
import { squircleCorners, squircleCornersDedupe } from "../registry/ouro/lib/ouro/squircle-corners.ts";

const run = async (css) => (await postcss([squircleCorners()]).process(css, { from: undefined })).css;

test("squircle corners: stroke macros inset each inner corner on its own axes and expand every declaration", async () => {
  const out = await run(".edge{--ouro-squircle-stroke-bottom:2px;clip-path:squircle-stroke()}.other{clip-path:squircle-stroke()}");
  assert.doesNotMatch(out, /squircle-stroke\(\)/);
  assert.equal((out.match(/shape\(evenodd from/g) ?? []).length, 2);
  // Two Bézier halves a corner, four corners, outer and inner, in each of the two declarations.
  assert.equal((out.match(/curve to/g) ?? []).length, 32);
  assert.match(out, /0\.55995 \* min\(var\(--sq-tl, 0px\), 50%\)/);
  for (const side of ["top", "right", "bottom", "left"]) assert.match(out, new RegExp(`clamp\\(0px, var\\(--ouro-squircle-stroke-${side}, 1px\\), 50%\\)`));
});

// Runs the dedupe plugin's generateBundle hook over one fake CSS asset, as Vite would call it.
const dedupe = (source) => {
  const bundle = { "a.css": { type: "asset", fileName: "a.css", source } };
  squircleCornersDedupe().generateBundle({}, bundle);
  return bundle["a.css"].source;
};

test("squircle corners: a rounded rule gets a sibling that records its radii and shrinks its own, and one --sq-clip shape in the lowest layer, which and the fallback clip", async () => {
  const out = await run("@layer utilities{.card{border-radius:12px}}");
  assert.match(out, /^@layer squircle-corners;@property --sq-notch/);
  assert.match(out, /\.card\{--sq-tl:12px;--sq-tr:12px;--sq-br:12px;--sq-bl:12px;border-radius:calc\(0\.6 \* min\(12px, 50%\)\) calc\(0\.6 \* min\(12px, 50%\)\) calc\(0\.6 \* min\(12px, 50%\)\) calc\(0\.6 \* min\(12px, 50%\)\)\}/);
  assert.match(out, /@layer squircle-corners\{@supports \(corner-shape: squircle\)\{\.card\{corner-shape:squircle\}\}/);
  assert.match(out, /--sq-clip:shape\(nonzero from -9999px -9999px.*move to 0px calc\(\(min\(var\(--sq-tl, 0px\), 50%\)\)\), curve to/);
  assert.match(out, /close, var\(--sq-notch, move to 0 0, close\)\);clip-path:var\(--sq-clip\);/);
  // A solid border's inner corners and the focus ring are each a layer of their own, clipped to its squircle, while the host
  // draws them and its own classes leave that pseudo-element free; the host's own outline then goes transparent.
  const free = (p) => `\\.card:not\\(\\[class\\*="${p}:"\\], \\[class\\*="::${p}"\\]\\)`;
  assert.match(out, new RegExp(`@container style\\(--sq-bon: 1\\)[^{]*\\{${free("before")}::before\\{--sq-tl:inherit !important;[^}]*z-index:-1;[^}]*clip-path:shape\\(evenodd `));
  assert.match(out, new RegExp(`@container style\\(--sq-on: 1\\)[^{]*\\{${free("after")}::after\\{--sq-tl:inherit !important;[^}]*background:var\\(--sq-oc, currentColor\\);[^}]*clip-path:shape\\(evenodd `));
  assert.match(out, new RegExp(`${free("after")}\\{outline-color:transparent !important\\}`));
  // An element with no pseudo-elements draws its own outline and border, and its clip leaves them be.
  assert.match(out, /:is\(\.card\):is\(input, textarea, select, img, video, iframe, canvas\)\{outline-color:var\(--sq-oc, currentColor\) !important;--sq-clip:shape/);
});

test("squircle corners: pills, circles, half a set height and corner-shape: round stay round, and a mixed rule squares only its squircle corners", async () => {
  const out = await run(".a{border-radius:9999px}.b{border-radius:50%}.c{height:2rem;border-radius:1rem}.d{border-radius:8px;corner-shape:round}.e{border-top-left-radius:8px;border-bottom-right-radius:calc(infinity * 1px)}");
  assert.doesNotMatch(out, /\.[abcd]\{--sq/);
  assert.match(out, /\.e\{--sq-tl:8px;--sq-tr:0px;--sq-br:0px;/);
});

test("squircle corners: keyframes, nested rules, slash radii, longhands and var radii are handled, and CSS with no rounding is left alone", async () => {
  assert.equal(await run(".x{color:red}"), ".x{color:red}");
  assert.doesNotMatch(await run("@keyframes k{from{border-radius:4px}}"), /--sq/);
  assert.match(await run(".f{border-radius:var(--r) 4px}"), /--sq-tl:var\(--r\);--sq-tr:4px;--sq-br:var\(--r\);--sq-bl:4px/);
  assert.match(await run(".g{border-radius:4px 8px 12px}"), /--sq-tr:8px;--sq-br:12px;--sq-bl:8px/);
  assert.doesNotMatch(await run(".h{.i{border-radius:4px}}"), /--sq/);
});

test("squircle corners: two rules in the same place that round to the same radii share one fallback sibling, written once", async () => {
  const out = await run("@layer utilities{.a{border-radius:8px}.b{color:red}.c{border-radius:8px}}");
  const sibling = /\.a,\.c\{--sq-tl:8px;--sq-tr:8px;--sq-br:8px;--sq-bl:8px;border-radius:(calc\(0\.6 \* min\(8px, 50%\)\) ?){4}\}/;
  assert.match(out, sibling);
  // written once: no second, separate .a{...} or .c{...} fallback sibling remains
  assert.equal((out.match(/--sq-tl:8px/g) ?? []).length, 1);
});

test("squircle corners: the same radii in different places (a media query, a different layer) keep their own fallback siblings", async () => {
  const out = await run("@layer utilities{.a{border-radius:8px}@media (width>=40rem){.b{border-radius:8px}}}");
  assert.match(out, /@media \(width>=40rem\)\{\.b\{border-radius:8px\}@supports[^{]*\{\.b\{--sq-tl:8px/);
  assert.match(out, /@supports[^{]*\{\.a\{--sq-tl:8px/);
  assert.equal((out.match(/--sq-tl:8px/g) ?? []).length, 2);
});

test("squircleCornersDedupe: merges two source files' complete squircle-corners layers, bundled into one chunk, into one", async () => {
  const a = await run("@layer utilities{.a{border-radius:8px}}");
  const b = await run("@layer utilities{.b{border-radius:8px}.c{border-radius:4px}}");
  const bundled = a + b;
  const out = dedupe(bundled);
  // one merged layer, one corner-shape rule and one --sq-clip rule each for hosts and for hosts with no pseudo-elements, covering every selector from both files
  assert.equal((out.match(/@layer squircle-corners\{/g) ?? []).length, 1);
  assert.equal((out.match(/corner-shape:squircle\}/g) ?? []).length, 1);
  assert.equal((out.match(/--sq-clip:/g) ?? []).length, 2);
  for (const sel of [".a", ".b", ".c"]) assert.match(out, new RegExp(`${sel}[,{]`));
});

test("squircleCornersDedupe: within one chunk, collapses the same selector list repeated under both @layer blocks into one, same declarations", async () => {
  const a = await run("@layer utilities{.a{border-radius:8px}}");
  const out = dedupe(a + a);
  assert.equal((out.match(/@layer squircle-corners\{/g) ?? []).length, 1);
  assert.equal((out.match(/corner-shape:squircle\}/g) ?? []).length, 1);
  assert.equal((out.match(/--sq-clip:/g) ?? []).length, 2);
  const layer = out.match(/@layer squircle-corners\{(.*?)\}\}(?=@layer squircle-corners;|$)/s)[1];
  // once per @supports group, once for each of the fallback's two layers, once for the host's outline and once for an
  // element with no pseudo-elements, not once per source file
  assert.equal((layer.match(/\.a/g) ?? []).length, 6);
});

test("squircleCornersDedupe: a CSS file with no squircle-corners layer, and a non-CSS asset, pass through unchanged", () => {
  const bundle = {
    "plain.css": { type: "asset", fileName: "plain.css", source: ".x{color:red}" },
    "app.js": { type: "chunk", fileName: "app.js", source: "console.log(1)" },
  };
  squircleCornersDedupe().generateBundle({}, bundle);
  assert.equal(bundle["plain.css"].source, ".x{color:red}");
  assert.equal(bundle["app.js"].source, "console.log(1)");
});

test("squircle corners: a vendor pseudo-element selector gets a rule of its own, so no engine drops the shared list", async () => {
  const out = await run(".a{border-radius:8px}.b::-moz-color-swatch{border-radius:8px}");
  const layer = out.slice(out.indexOf("@layer squircle-corners{"));
  assert.match(layer, /\.a\{corner-shape:squircle\}\.b::-moz-color-swatch\{corner-shape:squircle\}/);
  assert.match(layer, /\.a\{--sq-clip:[^}]*\}\.b::-moz-color-swatch\{--sq-clip:/);
});

test("squircle corners: every outline and border declaration also sets the copy the fallback's layers read", async () => {
  const out = await run(".x{outline:2px solid blue;outline-offset:-1px}.y{border-width:2px 3px}.v{border-inline-start:4px solid red}.l{border-left:none}.w{outline-style:none}");
  assert.match(out, /\.x\{outline:2px solid blue;--sq-oc:blue;--sq-on:1;--sq-ow:2px;outline-offset:-1px;--sq-oo:-1px\}/);
  assert.match(out, /\.y\{border-width:2px 3px;--sq-wl:3px;--sq-wb:2px;--sq-wr:3px;--sq-wt:2px\}/);
  assert.match(out, /\.v\{border-inline-start:4px solid red;--sq-wl:4px;--sq-bon:1\}/);
  assert.match(out, /\.l\{border-left:none;--sq-wl:0px\}/);
  assert.match(out, /\.w\{outline-style:none;--sq-on:0\}/);
});
