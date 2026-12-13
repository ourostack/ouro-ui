import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { URL } from "node:url";
import { chromium, webkit } from "playwright";
import postcss from "postcss";
import { squircleCorners, squircleCornersDedupe } from "../registry/ouro/lib/ouro/squircle-corners.ts";

const run = async (css) => (await postcss([squircleCorners()]).process(css, { from: undefined })).css;

test("squircle corners: stroke macros inset each inner corner on its own axes and expand every declaration", async () => {
  const out = await run(".edge{--ouro-squircle-stroke-bottom:2px;clip-path:squircle-stroke()}.other{clip-path:squircle-stroke()}");
  assert.doesNotMatch(out, /squircle-stroke\(\)/);
  assert.equal((out.match(/shape\(evenodd from/g) ?? []).length, 2);
  // Two Bézier halves a corner, four corners, outer and inner, in each of the two declarations.
  assert.equal((out.match(/curve to/g) ?? []).length, 32);
  assert.match(out, /--sq-r-tl:min\(var\(--sq-tl, 0px\), var\(--sq-m\)\)/);
  assert.match(out, /0\.55995 \* var\(--sq-r-tl\)/);
  for (const side of ["top", "right", "bottom", "left"]) assert.match(out, new RegExp(`clamp\\(0px, var\\(--ouro-squircle-stroke-${side}, 1px\\), 50%\\)`));
});

// Runs the dedupe plugin's generateBundle hook over one fake CSS asset, as Vite would call it.
const dedupe = (source) => {
  const bundle = { "a.css": { type: "asset", fileName: "a.css", source } };
  squircleCornersDedupe().generateBundle({}, bundle);
  return bundle["a.css"].source;
};

test("squircle corners: a rounded rule gets a sibling that records its radii and shrinks its own, and one --sq-clip shape in the lowest layer, which and the fallback clip", async () => {
  const out = await run("@layer utilities{.card{border-radius:12px}.card:focus-visible{outline:2px solid blue}}");
  assert.match(out, /^@layer squircle-corners;@property --sq-notch/);
  assert.match(out, /\.card\{--sq-tl:12px;--sq-tr:12px;--sq-br:12px;--sq-bl:12px;border-radius:(calc\(0\.55 \* min\(12px, 50%\)\) ?){4}\}/);
  assert.match(out, /@layer squircle-corners\{@supports \(corner-shape: squircle\)\{\.card\{corner-shape:squircle\}\}/);
  assert.match(out, /--sq-clip:shape\(nonzero from -9999px -9999px.*move to 0px calc\(\(min\(var\(--sq-tl, 0px\), var\(--sq-m\)\)\)\), curve to/);
  assert.match(out, /close, var\(--sq-notch, move to 0 0, close\)\);clip-path:var\(--sq-clip\);/);
  // A solid border's inner corners and the focus ring are each a layer of their own, clipped to its squircle, while the host
  // draws them and its own classes leave that pseudo-element free; the host's own outline then goes transparent.
  const free = (p) => `:where\\(\\.card\\):not\\(\\[class\\*="${p}:"\\], \\[class\\*="::${p}"\\], \\[class\\*="overflow-auto"\\][^)]*\\)`;
  assert.match(out, new RegExp(`@container style\\(--sq-bon: 1\\)[^{]*\\{${free("before")}::before\\{--sq-tl:inherit !important;[^}]*z-index:-1;[^}]*clip-path:shape\\(evenodd `));
  assert.match(out, new RegExp(`@container style\\(--sq-on: 1\\)[^{]*\\{${free("after")}::after\\{--sq-tl:inherit !important;[^}]*background:var\\(--sq-oc, currentColor\\);[^}]*clip-path:shape\\(evenodd `));
  // Only a host a rule with an outline selects hides its own, which the ring's layer redraws; any other outline still draws.
  assert.match(out, new RegExp(`${free("after")}:where\\(\\.card\\)\\{outline-color:color-mix\\(in srgb, var\\(--sq-oc\\) calc\\(var\\(--sq-oi\\) \\* 100%\\), transparent\\) !important\\}`));
  // An element with no pseudo-elements draws its own outline and border, and its clip leaves them be.
  assert.match(out, /:is\(\.card\):is\(input, textarea, select, img, video, iframe, canvas, svg, \[class\*="overflow-auto"\][^)]*\[class\*="overflow-y-scroll"\], \[class\*="overflow-hidden"\][^)]*\[class\*="line-clamp-"\]\)\{outline-color:var\(--sq-oc, currentColor\) !important;--sq-clip:shape/);
  // A scroll container's pseudo-elements would scroll with its content, so it is drawn as a replaced element is, and while
  // focused its radius narrows to the circle that best follows a squircle ring, still inside the squircle's clip.
  assert.match(out, /\[class\*="overflow-y-scroll"\], \[class\*="overflow-hidden"\][^)]*\[class\*="line-clamp-"\]\):focus-visible\{border-top-left-radius:calc\(0\.5 \* min\(var\(--sq-tl\), 50%\)\) !important;/);
});

test("squircle corners: the layer is named ahead of a sheet's own layer order, so a utility's explicit round shape outranks it", async () => {
  const out = await run("@layer theme, base, components, utilities;@layer base{.card{border-radius:12px}}@layer utilities{.keep{border-radius:12px;corner-shape:round}}");
  const order = out.match(/@layer [^{;]*;/g);
  assert.deepEqual(order, ["@layer squircle-corners;", "@layer theme, base, components, utilities;"]);
  assert.doesNotMatch(out, /\.keep\{--sq/);
});

test("squircle corners: pills, circles, half a set height and corner-shape: round stay round, and a mixed rule squares only its squircle corners", async () => {
  const out = await run(".a{border-radius:9999px}.b{border-radius:50%}.c{height:2rem;border-radius:1rem}.d{border-radius:8px;corner-shape:round}.e{border-top-left-radius:8px;border-bottom-right-radius:calc(infinity * 1px)}");
  assert.doesNotMatch(out, /\.[abcd]\{--sq/);
  assert.match(out, /\.e\{--sq-tl:8px;--sq-tr:0px;--sq-br:0px;/);
});

test("squircle corners: a rule that squares its corners makes no host, so a button Tailwind's preflight squares and a later class rounds fully keeps its own round corners and outline", async () => {
  const out = await run("button,input{border-radius:0}.none{border-radius:0px 0rem 0% 0}.full{border-radius:calc(infinity * 1px)}");
  assert.doesNotMatch(out, /--sq-tl/);
  assert.doesNotMatch(out, /not \(corner-shape/);
});

test("squircle corners: a squared rule still asks a native engine for corner-shape, so an app's input that preflight squares and an inline style rounds draws a squircle", async () => {
  const out = await run("button,input{border-radius:0}.none{border-radius:0px 0rem 0% 0}.full{border-radius:calc(infinity * 1px)}");
  assert.match(out, /@layer squircle-corners\{@supports \(corner-shape: squircle\)\{button,\s*input,\s*\.none\{corner-shape:squircle\}\}\}/);
  assert.doesNotMatch(out, /\.full\{corner-shape:squircle/);
});

test("squircle corners: a rule that rounds every corner fully asks a native engine for corner-shape: round, so a pill on a button preflight squares is a stadium, not a boxy squircle", async () => {
  const out = await run("@layer base{button{border-radius:0}}@layer utilities{.pill{border-radius:9999px}.half{border-radius:50%}.cap{border-radius:calc(infinity * 1px)}.own{border-radius:9999px;corner-shape:superellipse(1.05)}.card{border-radius:12px}}");
  for (const name of ["pill", "half", "cap"]) assert.match(out, new RegExp(`\\.${name}\\{border-radius:[^;]+;corner-shape:round\\}`));
  assert.match(out, /\.own\{border-radius:9999px;corner-shape:superellipse\(1\.05\)\}/);
  assert.doesNotMatch(out, /\.card\{[^}]*corner-shape:round/);
});

test("squircle corners: keyframes, nested rules, slash radii, longhands and var radii are handled, and CSS with no rounding is left alone", async () => {
  assert.equal(await run(".x{color:red}"), ".x{color:red}");
  assert.doesNotMatch(await run("@keyframes k{from{border-radius:4px}}"), /--sq/);
  assert.match(await run(".f{border-radius:var(--r) 4px}"), /--sq-tl:var\(--r\);--sq-tr:4px;--sq-br:var\(--r\);--sq-bl:4px/);
  assert.match(await run(".g{border-radius:4px 8px 12px}"), /--sq-tr:8px;--sq-br:12px;--sq-bl:8px/);
  assert.doesNotMatch(await run(".h{.i{border-radius:4px}}"), /--sq/);
});

test("squircle corners: only a host that sets --sq-hold reads it, so every other host keeps the literal factor", async () => {
  const out = await run("@layer utilities{.card{border-radius:12px}.glass{--sq-hold:0.9}}");
  assert.match(out, /\.card\{--sq-tl:12px;--sq-tr:12px;--sq-br:12px;--sq-bl:12px;border-radius:(calc\(0\.55 \* min\(12px, 50%\)\) ?){4}\}/);
  assert.match(out, /\.glass\{border-radius:(calc\(var\(--sq-hold\) \* min\(var\(--sq-(?:tl|tr|br|bl)\), 50%\)\) ?){4};--sq-seam:1px\}/);
  assert.equal((out.match(/--sq-hold\)/g) ?? []).length, 4);
});

test("squircle corners: two rules in the same place that round to the same radii share one fallback sibling, written once", async () => {
  const out = await run("@layer utilities{.a{border-radius:8px}.b{color:red}.c{border-radius:8px}}");
  const sibling = /\.a,\.c\{--sq-tl:8px;--sq-tr:8px;--sq-br:8px;--sq-bl:8px;border-radius:(calc\(0\.55 \* min\(8px, 50%\)\) ?){4}\}/;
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
  // once per @supports group, once for each of the fallback's two layers, once for an element with no pseudo-elements and
  // once for its focus ring, and once in the list of hosts the size runtime reads, not once per source file (it sets no outline, so it keeps its own)
  assert.equal((layer.match(/\.a/g) ?? []).length, 7);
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

test("squircle corners: a WebKit-only pseudo-element or pseudo-class also gets a rule of its own", async () => {
  const out = await run(".a{border-radius:8px}.b::-webkit-slider-thumb{border-radius:8px}.c:-webkit-autofill{border-radius:8px}");
  const layer = out.slice(out.indexOf("@layer squircle-corners{"));
  assert.match(layer, /\.a\{corner-shape:squircle\}\.b::-webkit-slider-thumb\{corner-shape:squircle\}\.c:-webkit-autofill\{corner-shape:squircle\}/);
  assert.match(layer, /\.a\{--sq-clip:[^}]*\}\.b::-webkit-slider-thumb\{--sq-clip:/);
});

test("squircle corners: every outline and border declaration also sets the copy the fallback's layers read", async () => {
  const out = await run(".x{outline:2px solid blue;outline-offset:-1px}.y{border-width:2px 3px}.v{border-inline-start:4px solid red}.l{border-left:none}.w{outline-style:none}");
  assert.match(out, /\.x\{outline:2px solid blue;--sq-oc:blue;--sq-on:1;--sq-ow:2px;outline-offset:-1px;--sq-oi:1;--sq-oo:-1px\}/);
  const tw = await run(".i{outline-offset:calc(2px * -1)}.o{outline-offset:3px}");
  assert.match(tw, /\.i\{[^}]*--sq-oi:1/);
  assert.match(tw, /\.o\{[^}]*--sq-oi:0/);
  assert.match(out, /\.y\{border-width:2px 3px;--sq-wl:3px;--sq-wb:2px;--sq-wr:3px;--sq-wt:2px\}/);
  assert.match(out, /\.v\{border-inline-start:4px solid red;--sq-wl:4px;--sq-bon:1\}/);
  assert.match(out, /\.l\{border-left:none;--sq-wl:0px\}/);
  assert.match(out, /\.w\{outline-style:none;--sq-on:0\}/);
});

test("squircle corners: in the fallback only a host whose rules set an outline hides its own; the browser's focus ring, an offset alone and an outline set elsewhere still draw", async () => {
  // The fallback's branch, forced on in engines that have corner-shape, as the check's tests force it.
  const css = (await run(`
    @property --tw-outline-style{syntax:"*";inherits:false;initial-value:solid}
    button{border-radius:16px;border:0;width:120px;height:40px;margin:24px}
    .outline-offset-2{outline-offset:2px}
    .outline-none{--tw-outline-style:none;outline-style:none}
    .overflow-hidden{overflow:hidden}
    .truncate{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .focus-visible\\:outline-2:focus-visible{outline-style:var(--tw-outline-style);outline-width:2px;outline-color:rgb(0, 0, 255)}
  `)).replaceAll("(corner-shape: squircle)", "(ouro-check-native-shape: squircle)");
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.setContent(`<style>${css}</style><button id="plain">a</button><button id="offset" class="outline-offset-2">b</button><button id="none" class="outline-none">c</button><button id="ring" class="focus-visible:outline-2 outline-offset-2">d</button><button id="inline" class="outline-offset-2" style="outline:3px solid rgb(255, 0, 0)">e</button><button id="clipped" class="focus-visible:outline-2 outline-offset-2 overflow-hidden">f</button><button id="truncated" class="focus-visible:outline-2 outline-offset-2 truncate">g</button>`);
      const read = (id) => page.evaluate((id) => {
        const { document, getComputedStyle } = globalThis;
        const el = document.getElementById(id);
        el.focus();
        const own = getComputedStyle(el), after = getComputedStyle(el, "::after");
        return { style: own.outlineStyle, color: own.outlineColor, layer: after.content };
      }, id);
      const transparent = /^(transparent|rgba\(0, 0, 0, 0\)|color\(srgb 0 0 0 \/ 0\))$/;
      for (const id of ["plain", "offset"]) {
        const got = await read(id);
        assert.notEqual(got.style, "none", `${engine.name()}: #${id} keeps the browser's focus ring`);
        assert.doesNotMatch(got.color, transparent, `${engine.name()}: #${id}'s focus ring keeps its colour`);
        assert.equal(got.layer, "none", `${engine.name()}: #${id} draws no ring layer`);
      }
      const none = await read("none");
      assert.equal(none.style, "none", `${engine.name()}: outline-style none draws no native ring`);
      assert.equal(none.layer, "none", `${engine.name()}: outline-style none draws no ring layer`);
      const ring = await read("ring");
      assert.match(ring.color, transparent, `${engine.name()}: a ring the plugin copied hides the native one`);
      assert.equal(ring.layer, '""', `${engine.name()}: and its layer draws it as a squircle`);
      const inline = await read("inline");
      assert.equal(inline.color, "rgb(255, 0, 0)", `${engine.name()}: an outline the plugin never saw still draws`);
      // A host that clips its overflow would cut off a ring layer outside its box, so it keeps its own outline.
      for (const id of ["clipped", "truncated"]) {
        const got = await read(id);
        assert.equal(got.color, "rgb(0, 0, 255)", `${engine.name()}: #${id} keeps its own ring, which its overflow would clip as a layer`);
        assert.equal(got.layer, "none", `${engine.name()}: #${id} draws no ring layer`);
      }
    } finally {
      await browser.close();
    }
  }
});

test("squircle corners: the border layer's overlap with the padding box is --sq-seam, scaling with the corner radius by default, and a state wash mixes the state into the layer, and thins the overlap, only for a translucent outline border (bdw)", async () => {
  const out = await run(".r{border:1px solid red;border-radius:12px}");
  assert.match(out, /::before\{[^}]*clip-path:shape\(evenodd [^}]*var\(--sq-seam, max\(1px, 0\.14 \* min\(var\(--sq-tl\), 50%\)\)\)/);
  const base = readFileSync(new URL("../registry/ouro/theme/ouro-base.css", import.meta.url), "utf8");
  assert.match(base, /@utility state-wash \{[^}]*--sq-bc: var\(--sq-w, var\(--ouro-bd\)\);/);
});

test("squircleCornersDedupe: a bracket or paren inside a quoted attribute value does not hide the comma after it", async () => {
  for (const value of ['"]"', '"("', "')'"]) {
    const a = await run(`@layer utilities{.a[x=${value}],.b{border-radius:8px}}`);
    const b = await run("@layer utilities{.b{border-radius:8px}}");
    const out = dedupe(a + b);
    const hosts = out.match(/@supports \(corner-shape: squircle\)\{([^{]*)\{corner-shape/)[1];
    assert.equal(hosts.split(".b").length - 1, 1, `${value}: ${hosts}`);
  }
});
