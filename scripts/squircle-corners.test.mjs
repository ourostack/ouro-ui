import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { chromium, webkit } from "playwright";
import postcss from "postcss";
import { build } from "vite";
import { squircleCorners, squircleCornersDedupe } from "../registry/ouro/lib/ouro/squircle-corners.ts";
import { launchBrowser } from "./chromium-launch.mjs";

const run = async (css) => (await postcss([squircleCorners()]).process(css, { from: undefined })).css;

// What an app ships: the same stylesheet through a production build with Vite's defaults, its minifier and targets included.
const viteBuild = async (css) => {
  const id = "/squircle-probe.css";
  const result = await build({
    configFile: false,
    logLevel: "silent",
    css: { postcss: { plugins: [squircleCorners()] } },
    plugins: [{ name: "probe-css", enforce: "pre", resolveId: (source) => (source === id ? id : null), load: (source) => (source === id ? css : null) }],
    build: { write: false, rollupOptions: { input: id } },
  });
  return String([result].flat()[0].output.find((file) => file.fileName.endsWith(".css")).source);
};

test("squircle corners: stroke macros inset each inner corner on its own axes and expand every declaration", async () => {
  const out = await run(".edge{--ouro-squircle-stroke-bottom:2px;clip-path:squircle-stroke()}.other{clip-path:squircle-stroke()}");
  assert.doesNotMatch(out, /squircle-stroke\(\)/);
  assert.equal((out.match(/shape\(evenodd from/g) ?? []).length, 2);
  // Two Bézier halves a corner, four corners, outer and inner, in each of the two declarations.
  assert.equal((out.match(/curve to/g) ?? []).length, 32);
  assert.match(out, /--sq-r-tl:min\(var\(--sq-tl, 0px\), var\(--sq-m\), 50%\)/);
  assert.match(out, /0\.55995 \* var\(--sq-r-tl\)/);
  for (const side of ["top", "right", "bottom", "left"]) assert.match(out, new RegExp(`clamp\\(0px, var\\(--ouro-squircle-stroke-${side}, 1px\\), 50%\\)`));
  const sheet = postcss.parse(out);
  for (const selector of [".edge", ".other"]) {
    const rule = sheet.nodes.find((node) => node.selector === selector);
    const clip = rule.nodes.find((node) => node.prop === "clip-path").value;
    const edges = rule.nodes.filter((node) => node.value === "var(--ouro-sf, 100%)");
    assert.equal(edges.length, 1, `${selector} defines the unsnapped fallback once`);
    const contours = clip.split("move to");
    assert.equal(contours.length, 2);
    for (const contour of contours) {
      assert.ok(contour.includes(`var(${edges[0].prop})`), "both contours use the snapped edge");
      assert.ok(!contour.includes("100%"), "no coordinate repeats the unsnapped edge");
    }
  }
});

// Runs the dedupe plugin's generateBundle hook over one fake CSS asset, as Vite would call it.
const dedupe = (source) => {
  const bundle = { "a.css": { type: "asset", fileName: "a.css", source } };
  squircleCornersDedupe().generateBundle({}, bundle);
  return bundle["a.css"].source;
};

test("squircle corners: a rounded rule gets a sibling that records its radii and shrinks its own, and one --sq-clip shape in the lowest layer, which and the fallback clip", async () => {
  const out = await run("@layer utilities{.card{border-radius:12px}.card:focus-visible{outline:2px solid blue}}");
  assert.match(out, /^@layer squircle-corners;@property --sq-clip-use\{syntax:"\*";inherits:false\}/);
  assert.match(out, /\.card\{--sq-r:12px;--sq-tl:var\(--sq-r\);--sq-tr:var\(--sq-r\);--sq-br:var\(--sq-r\);--sq-bl:var\(--sq-r\);border-radius:var\(--sq-d\);--sq-clip-use:var\(--sq-clip\)\}/);
  assert.match(out, /@layer squircle-corners\{@supports \(corner-shape: squircle\)\{\.card\{corner-shape:squircle\}\}/);
  assert.match(out, /--sq-clip:shape\(nonzero from -9999px -9999px.*move to 0px calc\(\(min\(var\(--sq-tl, 0px\), var\(--sq-m\), var\(--sq-h\)\)\)\), curve to/);
  assert.match(out, /close, var\(--sq-notch, move to 0 0, close\)\);clip-path:var\(--sq-clip-use, var\(--sq-clip\)\);/);
  // A solid border's inner corners and the focus ring are each a layer of their own, clipped to its squircle, while the host
  // draws them and its own classes leave that pseudo-element free; the host's own outline then goes transparent.
  const free = (p) => `:where\\(\\.card\\):not\\(\\[class\\*="${p}:"\\], \\[class\\*="::${p}"\\], \\[class\\*="overflow-auto"\\][^)]*\\)`;
  assert.match(out, new RegExp(`@container style\\(--sq-bon: 1\\)[^{]*\\{${free("before")}::before\\{--sq-tl:inherit !important;[^}]*z-index:-1;[^}]*clip-path:shape\\(evenodd `));
  assert.match(out, new RegExp(`@container style\\(--sq-on: 1\\)[^{]*\\{${free("after")}::after\\{--sq-tl:inherit !important;[^}]*background:var\\(--sq-oc, currentColor\\);[^}]*clip-path:shape\\(evenodd from .*min\\(var\\(--sq-tl, 0px\\), var\\(--sq-m\\), var\\(--sq-h\\) - 16px\\)`));
  // Only a host a rule with an outline selects hides its own, which the ring's layer redraws; any other outline still draws.
  assert.match(out, new RegExp(`${free("after")}:where\\(\\.card\\)\\{outline-color:color-mix\\(in srgb, var\\(--sq-oc\\) calc\\(max\\(var\\(--sq-oi\\), var\\(--sq-own\\)\\) \\* 100%\\), transparent\\) !important\\}`));
  // An element with no pseudo-elements draws its own outline and border, and its clip leaves them be.
  assert.match(out, /:is\(\.card\):is\(input, textarea, select, img, video, iframe, canvas, svg, \[class\*="overflow-auto"\][^)]*\[class\*="overflow-y-scroll"\], \[class\*="overflow-hidden"\][^)]*\[class\*="line-clamp-"\]\)\{outline-color:var\(--sq-oc, currentColor\) !important;--sq-clip:shape/);
  // A scroll container's pseudo-elements would scroll with its content, so it is drawn as a replaced element is, and while
  // focused its radius narrows to the circle that best follows a squircle ring, still inside the squircle's clip.
  assert.match(out, /\[class\*="overflow-y-scroll"\], \[class\*="overflow-hidden"\][^)]*\[class\*="line-clamp-"\]\):focus-visible\{(?:--sq-d-(?:tl|tr|br|bl):calc\(0\.5 \* min\(var\(--sq-(?:tl|tr|br|bl)\), 50%\)\) !important;?){4}\}/);
});

test("squircle corners: the layer is named ahead of a sheet's own layer order, so a utility's explicit round shape outranks it", async () => {
  const out = await run("@layer theme, base, components, utilities;@layer base{.card{border-radius:12px}}@layer utilities{.keep{border-radius:12px;corner-shape:round}}");
  const order = out.match(/@layer [^{;]*;/g);
  assert.deepEqual(order, ["@layer squircle-corners;", "@layer theme, base, components, utilities;"]);
  assert.match(out, /\.keep\{--sq-tl:-0\.01px;[^}]*border-radius:12px;--sq-clip-use:none\}/);
});

test("squircle corners: pills, circles, half a set height and corner-shape: round stay round, and a mixed rule squares only its squircle corners", async () => {
  const out = await run(".a{border-radius:9999px}.b{border-radius:50%}.c{height:2rem;border-radius:1rem}.d{border-radius:8px;corner-shape:round}.e{border-top-left-radius:8px;border-bottom-right-radius:calc(infinity * 1px)}");
  // A round rule only clears the squircle an earlier class set: it writes its own radius again and is no host.
  for (const [name, radius] of [["a", "9999px"], ["b", "50%"], ["c", "1rem"], ["d", "8px"]]) assert.ok(out.includes(`.${name}{--sq-tl:-0.01px;--sq-tr:-0.01px;--sq-br:-0.01px;--sq-bl:-0.01px;border-radius:${radius};--sq-clip-use:none}`), name);
  assert.doesNotMatch(out, /:is\([^)]*\.[abcd]\b/);
  assert.match(out, /\.e\{--sq-tl:8px;--sq-br:-0\.01px;border-top-left-radius:/);
});

test("squircle corners: a rule that squares its corners makes no host, so a button Tailwind's preflight squares and a later class rounds fully keeps its own round corners and outline", async () => {
  const out = await run("button,input{border-radius:0}.none{border-radius:0px 0rem 0% 0}.full{border-radius:calc(infinity * 1px)}");
  assert.doesNotMatch(out, /--sq-clip:|clip-path:var|outline-color/);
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
  // A keyword can't go in calc(), so it is written as it is, in a longhand when only some corners have it.
  assert.match(await run(".j{border-radius:inherit}"), /\.j\{--sq-tl:inherit;--sq-tr:inherit;--sq-br:inherit;--sq-bl:inherit;border-radius:inherit;--sq-clip-use:var\(--sq-clip\)\}/);
  assert.match(await run(".k{border-radius:4px;border-top-left-radius:inherit}"), /\.k\{--sq-tl:inherit;--sq-tr:4px;--sq-br:4px;--sq-bl:4px;border-top-left-radius:inherit;border-top-right-radius:var\(--sq-d-tr\);[^}]*--sq-clip-use:var\(--sq-clip\)/);
  assert.doesNotMatch(await run(".h{.i{border-radius:4px}}"), /--sq/);
});

test("squircle corners: only a host that sets --sq-hold reads it, so every other host keeps the literal factor", async () => {
  const out = await run("@layer utilities{.card{border-radius:12px}.glass{--sq-hold:0.9}}");
  assert.match(out, /\.card\{--sq-r:12px;--sq-tl:var\(--sq-r\);--sq-tr:var\(--sq-r\);--sq-br:var\(--sq-r\);--sq-bl:var\(--sq-r\);border-radius:var\(--sq-d\);--sq-clip-use:var\(--sq-clip\)\}/);
  assert.match(out, /\.glass\{(--sq-d-(?:tl|tr|br|bl):calc\(var\(--sq-hold\) \* min\(var\(--sq-(?:tl|tr|br|bl)\), 50%\)\);){4}--sq-seam:1px\}/);
  assert.equal((out.match(/--sq-hold\)/g) ?? []).length, 4);
});

test("squircle corners: neighbouring rules share one fallback block, in source order, after the last of them", async () => {
  const out = await run("@layer utilities{.a{border-radius:8px}.b{color:red}.c{border-top-left-radius:4px}}");
  assert.match(out, /\.c\{border-top-left-radius:4px\}@supports[^{]*\{\.a\{--sq-r:8px[^}]*\}\.c\{--sq-tl:4px;border-top-left-radius:/);
  assert.equal((out.match(/\.a\{--sq-r/g) ?? []).length, 1);
});

test("squircle corners: a fallback stays ahead of a later rule or media query that sets a corner itself", async () => {
  const out = await run("@layer utilities{.a{border-radius:8px}.full{border-radius:9999px}.b{border-radius:4px}@media print{.c{border-radius:0}}.d{border-radius:6px}}");
  const at = (text) => { assert.notEqual(out.indexOf(text), -1, text); return out.indexOf(text); };
  assert.ok(at(".a{--sq-r:8px") < at(".full{--sq-tl:-0.01px"));
  assert.ok(at(".full{--sq-tl:-0.01px") < at(".b{--sq-r:4px"));
  assert.ok(at(".b{--sq-r:4px") < at("@media print"));
  assert.ok(at("@media print") < at(".d{--sq-r:6px"));
});

test("squircle corners: the same radii in different places (a media query, a different layer) keep their own fallback siblings", async () => {
  const out = await run("@layer utilities{.a{border-radius:8px}@media (width>=40rem){.b{border-radius:8px}}}");
  assert.match(out, /@media \(width>=40rem\)\{\.b\{border-radius:8px\}@supports[^{]*\{\.b\{--sq-r:8px/);
  assert.match(out, /@supports[^{]*\{\.a\{--sq-r:8px/);
  assert.equal((out.match(/--sq-r:8px/g) ?? []).length, 2);
});

test("squircle corners: partial and zero rules follow the authored cascade without making zero-only hosts", async () => {
  const css = (await run(`
    @layer base { button { border-radius: 0 } }
    @layer utilities {
      .a { border-radius: 24px }
      .b { border-top-right-radius: 8px }
      .logical { border-start-end-radius: 8px }
      .forced { border-radius: 24px !important }
      .z { border-radius: 0 }
      @media (max-width: 640px) { .mobile { border-radius: 0 } }
      .full { border-radius: 9999px; outline: 2px solid red }
    }
  `)).replaceAll("(corner-shape: squircle)", "(ouro-check-native-shape: squircle)");
  const browser = await launchBrowser(chromium, { headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 600 } });
    await page.setContent(`<style>${css}</style><div class="a b"></div><div class="a logical"></div><div class="a z"></div><div class="a mobile"></div><button class="full">Round</button><div class="a logical" dir="rtl"></div><div class="forced z"></div>`);
    const values = await page.locator("div, button").evaluateAll((elements) => elements.map((element) => {
      const style = globalThis.getComputedStyle(element);
      return { corners: ["tl", "tr", "br", "bl"].map((key) => style.getPropertyValue(`--sq-${key}`).trim()), radii: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius], radius: style.borderRadius, clip: style.clipPath, outline: style.outlineStyle };
    }));
    assert.deepEqual(values[0].corners, ["24px", "8px", "24px", "24px"]);
    assert.deepEqual(values[1].corners, ["24px", "8px", "24px", "24px"]);
    for (const value of values.slice(2, 4)) {
      assert.deepEqual(value.corners, ["0px", "0px", "0px", "0px"]);
      assert.equal(value.radius, "0px");
    }
    assert.equal(values[4].clip, "none");
    assert.equal(values[4].outline, "solid");
    assert.deepEqual(values[5].corners, ["8px", "24px", "24px", "24px"]);
    // Each native radius follows its own corner, so changing the top left leaves the other three.
    assert.equal(new Set(values[5].radii.slice(1)).size, 1);
    assert.notEqual(values[5].radii[0], values[5].radii[1]);
    assert.deepEqual(values[5].radii.slice(1), values[0].radii.slice(2).concat(values[0].radii[0]));
    // An important radius still wins over a later ordinary zero, so its clip stays.
    assert.deepEqual(values[6].corners, ["24px", "24px", "24px", "24px"]);
    assert.notEqual(values[6].radius, "0px");
  } finally {
    await browser.close();
  }
});

test("squircle corners: a sheet that only squares corners still squares a host from another sheet, and makes no host", async () => {
  const out = await run("@media (max-width:640px){.z{border-radius:0}}");
  assert.match(out, /\.z\{border-radius:0\}@supports[^{]*\{\.z\{--sq-tl:0px;--sq-tr:0px;--sq-br:0px;--sq-bl:0px;border-radius:0;--sq-clip-use:none\}/);
  assert.doesNotMatch(out, /--sq-clip:/);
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
  assert.match(layer, /\.a\{--sq-d-tl:[^}]*\}\.b::-moz-color-swatch\{--sq-d-tl:/);
  assert.match(dedupe(out), /\.a\{--sq-d-tl:[^}]*\}\.b::-moz-color-swatch\{--sq-d-tl:/);
  assert.match(await run(".a,.b::-moz-color-swatch{border-radius:8px}"), /@supports[^{]*\{\s*\.a\{--sq-r:8px[^}]*\}\s*\.b::-moz-color-swatch\{--sq-r:8px/);
});

test("squircle corners: a WebKit-only pseudo-element or pseudo-class also gets a rule of its own", async () => {
  const out = await run(".a{border-radius:8px}.b::-webkit-slider-thumb{border-radius:8px}.c:-webkit-autofill{border-radius:8px}");
  const layer = out.slice(out.indexOf("@layer squircle-corners{"));
  assert.match(layer, /\.a\{corner-shape:squircle\}\.b::-webkit-slider-thumb\{corner-shape:squircle\}\.c:-webkit-autofill\{corner-shape:squircle\}/);
  assert.match(layer, /\.a\{--sq-d-tl:[^}]*\}\.b::-webkit-slider-thumb\{--sq-d-tl:/);
});

test("squircle corners: every outline and border declaration also sets the copy the fallback's layers read", async () => {
  const out = await run(".x{outline:2px solid blue;outline-offset:-1px}.y{border-width:2px 3px}.v{border-inline-start:4px solid red}.l{border-left:none}.w{outline-style:none}");
  assert.match(out, /\.x\{outline:2px solid blue;--sq-oc:blue;--sq-on:1;--sq-ow:2px;outline-offset:-1px;--sq-oi:1;--sq-oo:-1px\}/);
  const tw = await run(".i{outline-offset:calc(2px * -1)}.o{outline-offset:3px}");
  assert.match(tw, /\.i\{[^}]*--sq-oi:1/);
  assert.match(tw, /\.o\{[^}]*--sq-oi:0/);
  assert.match(out, /\.y\{border-width:2px 3px;--sq-wl:3px;--sq-wb:2px;--sq-wr:3px;--sq-wt:2px\}/);
  assert.match(out, /\.v\{border-inline-start:4px solid red;--sq-bon:1\}/);
  assert.match(out, /\.l\{border-left:none;--sq-wl:0px\}/);
  assert.match(out, /\.w\{outline-style:none;--sq-on:0\}/);
});

test("squircle corners: a start or end border and radius is copied to the side it is on in each direction, at the rule's own specificity", async () => {
  const border = await run(".s{border-inline-start-width:3px}.e::before{border-inline-end:2px solid red}.two{border-inline-width:1px 4px}.same{border-inline-width:2px}");
  assert.match(border, /\.s\{border-inline-start-width:3px\}\.s:where\(:nth-child\(n of :dir\(ltr\)\)\)\{--sq-wl:3px\}\.s:where\(:nth-child\(n of :dir\(rtl\)\)\)\{--sq-wr:3px\}/);
  assert.match(border, /\.e:where\(:nth-child\(n of :dir\(ltr\)\)\)::before\{--sq-wr:2px\}\.e:where\(:nth-child\(n of :dir\(rtl\)\)\)::before\{--sq-wl:2px\}/);
  assert.match(border, /\.two:where\(:nth-child\(n of :dir\(ltr\)\)\)\{--sq-wl:1px;--sq-wr:4px\}\.two:where\(:nth-child\(n of :dir\(rtl\)\)\)\{--sq-wr:1px;--sq-wl:4px\}/);
  assert.match(border, /\.same\{border-inline-width:2px;--sq-wr:2px;--sq-wl:2px\}$/);
  // A declaration after it in the same rule wins, and an escaped or quoted colon is no pseudo-element.
  assert.doesNotMatch(await run(".o{border-inline-start-width:3px;border-width:1px}"), /:dir/);
  assert.match(await run('.before\\:x[data-a="::b"]{border-inline-start-width:3px}'), /\.before\\:x\[data-a="::b"\]:where\(:nth-child\(n of :dir\(ltr\)\)\)\{/);
  const radius = await run(".r{border-start-start-radius:8px;border-end-start-radius:8px}.t{border-start-start-radius:6px;border-start-end-radius:6px}");
  assert.match(radius, /\.r:where\(:nth-child\(n of :dir\(ltr\)\)\)\{--sq-tl:8px;--sq-bl:8px;border-top-left-radius:[^;]*;border-bottom-left-radius:[^;]*;--sq-clip-use:var\(--sq-clip\)\}/);
  assert.match(radius, /\.r:where\(:nth-child\(n of :dir\(rtl\)\)\)\{--sq-tr:8px;--sq-br:8px;border-top-right-radius:[^;]*;border-bottom-right-radius:[^;]*;--sq-clip-use:var\(--sq-clip\)\}/);
  assert.match(radius, /\.t\{--sq-tl:6px;--sq-tr:6px;border-top-left-radius:[^;]*;border-top-right-radius:[^;]*;--sq-clip-use:var\(--sq-clip\)\}/);
  // Each direction keeps the source's order, though .a right to left and .y left to right round the same corner.
  const order = await run(".a{border-start-start-radius:8px}.x{border-end-start-radius:8px}.y{border-start-end-radius:8px}");
  for (const direction of ["ltr", "rtl"]) {
    const at = [".a", ".x", ".y"].map((name) => order.indexOf(`${name}:where(:nth-child(n of :dir(${direction}))){--sq-`));
    assert.ok(at[0] >= 0 && at[0] < at[1] && at[1] < at[2], `${direction}: ${at}`);
  }
});

test("squircle corners: a focus ring keeps the same gap on both sides of a box with a start-side border, right to left as left to right", async () => {
  const source = `
    .box{box-sizing:border-box;width:120px;height:60px;margin:20px;border-radius:12px;background:rgb(0,0,255);border:0 solid rgb(0,0,255)}
    .thin{border-width:1px}
    .start{border-inline-start-width:6px}
    .ring{outline:2px solid rgb(255,0,0);outline-offset:3px}
  `;
  // The fallback's branch, forced on in engines that have corner-shape.
  const forced = (css) => css.replace(/\(corner-shape: ?squircle\)/g, "(ouro-check-native-shape: squircle)");
  const sheets = [["the plugin's CSS", forced(await run(source))], ["a default Vite build", forced(await viteBuild(source))]];
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 200, height: 420 } });
      const boxes = '<div class="box start ring"></div><div class="box thin start ring"></div>';
      // The languages disagree with the directions on purpose: only `dir` may decide the side.
      for (const [name, css] of sheets) {
        await page.setContent(`<style>body{margin:0;background:#fff}${css}</style><div dir="rtl">${boxes}<div dir="ltr" lang="ar">${boxes}</div></div>`);
        const png = (await page.screenshot()).toString("base64");
        const rows = await page.evaluate(async (base64) => {
          const { document, getComputedStyle, Image } = globalThis;
          const image = new Image();
          image.src = `data:image/png;base64,${base64}`;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext("2d");
          context.drawImage(image, 0, 0);
          return [...document.querySelectorAll(".box")].map((box) => {
            const { left, top, width, height } = box.getBoundingClientRect();
            const { data } = context.getImageData(left - 10, top + height / 2, width + 20, 1);
            let row = "";
            for (let i = 0; i < data.length; i += 4) row += data[i] > 200 && data[i + 1] < 60 ? "r" : data[i + 2] > 200 && data[i] < 60 ? "b" : data[i + 1] > 200 ? "." : "?";
            return { row, ringed: getComputedStyle(box, "::after").content };
          });
        }, png);
        assert.equal(rows.length, 4);
        for (const [i, { row, ringed }] of rows.entries()) {
          assert.equal(ringed, '""', `${engine.name()}, ${name}: box ${i}'s ring is the fallback's layer`);
          assert.equal(row, `${".".repeat(5)}rr...${"b".repeat(120)}...rr${".".repeat(5)}`, `${engine.name()}, ${name}: box ${i}`);
        }
      }
    } finally {
      await browser.close();
    }
  }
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
    const browser = await launchBrowser(engine, { headless: true });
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

test("squircle corners: a calc() radius past half a short box's height clamps on each axis, with no crescent holes and a rounded focus ring", async () => {
  const css = (await run(`
    :root { --radius: 16px; }
    .chip { width: 180px; height: 32px; background: #0066cc; border-radius: calc(var(--radius) * 2.6); }
    .sized { --sq-m: 16px; }
    .stale { --sq-m: 41.6px; }
    .ring { outline: 2px solid #00aa00; outline-offset: 2px; --sq-m: 16px; }
    .stroke { position: relative; width: 180px; height: 32px; background: #fff; border-radius: calc(var(--radius) * 2.6); --sq-m: 41.6px; }
    .stroke::after { content: ""; position: absolute; inset: 0; --sq-tl: inherit; --sq-tr: inherit; --sq-br: inherit; --sq-bl: inherit; --sq-m: inherit; background: #0066cc; clip-path: squircle-stroke(); }
  `)).replaceAll("(corner-shape: squircle)", "(ouro-check-native-shape: squircle)");
  const browser = await webkit.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 260, height: 320 } });
    await page.setContent(`
      <style>body{margin:20px;background:#fff;display:flex;flex-direction:column;gap:20px}${css}</style>
      <div id="default" class="chip"></div>
      <div id="sized" class="chip sized"></div>
      <div id="stale" class="chip stale"></div>
      <div id="ring" class="chip ring"></div>
      <div id="stroke" class="stroke"></div>
    `);
    const decode = (png) => page.evaluate(async (base64) => {
      const image = new globalThis.Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = globalThis.document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      canvas.width = canvas.height = 0;
      return { data: [...data], width, height };
    }, png.toString("base64"));

    // Every filled chip row must be one contiguous blue run: crossing past 50% carves white crescent holes inside detached slivers.
    for (const id of ["default", "sized", "stale"]) {
      const { data, width, height } = await decode(await page.locator(`#${id}`).screenshot());
      let holes = 0;
      let blue = 0;
      for (let y = 0; y < height; y++) {
        let seenBlue = false;
        let seenGap = false;
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          const isBlue = data[i + 2] - data[i] > 60;
          const isWhite = data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240;
          if (isBlue) {
            blue++;
            if (seenGap) holes++;
            seenBlue = true;
          } else if (isWhite && seenBlue) {
            seenGap = true;
          }
        }
      }
      assert.ok(blue > 4000, `#${id} painted its fill (${blue} blue px)`);
      assert.equal(holes, 0, `#${id} has no detached slivers or crescent holes`);
    }

    // With --sq-m: 16px set by watchSquircleHosts, the focus ring layer must keep rounded corners rather than subtracting shift (16px) down to 0px.
    const box = await page.locator("#ring").boundingBox();
    const ringShot = await decode(await page.screenshot({ clip: { x: box.x - 6, y: box.y - 6, width: box.width + 12, height: box.height + 12 } }));
    const pixel = (x, y) => {
      const i = (y * ringShot.width + x) * 4;
      return [ringShot.data[i], ringShot.data[i + 1], ringShot.data[i + 2]];
    };
    const isGreen = ([r, g, b]) => g > r + 40 && g > b + 40;
    const isWhite = ([r, g, b]) => r > 240 && g > 240 && b > 240;
    assert.ok(isGreen(pixel(Math.round(ringShot.width / 2), 2)), "#ring paints its top green edge");
    assert.ok(isGreen(pixel(2, Math.round(ringShot.height / 2))), "#ring paints its left green edge");
    assert.ok(isWhite(pixel(3, 3)), "#ring rounds its top-left corner instead of squaring it at (3, 3)");

    // squircle-stroke() with a stale --sq-m past height/2 must also stay clamped on each axis (no self-intersecting bowties in the left/right halves).
    const strokeShot = await decode(await page.locator("#stroke").screenshot());
    let strokeBlue = 0;
    for (let y = 0; y < strokeShot.height; y++) {
      let runs = 0;
      let inBlue = false;
      for (let x = 0; x < strokeShot.width; x++) {
        const i = (y * strokeShot.width + x) * 4;
        const isBlue = strokeShot.data[i + 2] - strokeShot.data[i] > 60;
        if (isBlue) strokeBlue++;
        if (isBlue && !inBlue) runs++;
        inBlue = isBlue;
      }
      if (y >= 8 && y < strokeShot.height - 8) {
        assert.equal(runs, 2, `#stroke row ${y} has only its left and right border runs (got ${runs})`);
      }
    }
    assert.ok(strokeBlue > 200, `#stroke painted its contour (${strokeBlue} blue px)`);
  } finally {
    await browser.close();
  }
});

// The classes a component ships, compiled as an app compiles them: Tailwind, ouro-base and the plugin, in a browser without corner-shape.
const fallbackClasses = async (classes) => {
  const id = fileURLToPath(new URL("../squircle-classes.css", import.meta.url));
  const css = `@import "tailwindcss" source(none);@import "./registry/ouro/theme/ouro-base.css";@source inline(${JSON.stringify(classes)});`;
  const result = await build({
    configFile: false,
    logLevel: "silent",
    css: { postcss: { plugins: [squircleCorners()] } },
    plugins: [tailwindcss(), { name: "probe-css", enforce: "pre", resolveId: (source) => (source === id ? id : null), load: (source) => (source === id ? css : null) }],
    build: { write: false, rollupOptions: { input: id } },
  });
  const sheet = String([result].flat()[0].output.find((file) => file.fileName.endsWith(".css")).source);
  return sheet.replace(/\(corner-shape:\s*squircle\)/g, "(ouro-check-native-shape: squircle)");
};

test("squircle corners: AppWindow's bar and Message's joined corner draw the radius CSS would, at ouro-theme's radius and at a larger one", async () => {
  const source = (file) => readFileSync(new URL(`../registry/ouro/components/ouro/${file}`, import.meta.url), "utf8");
  const bar = source("app-window/app-window.tsx").match(/data-slot="app-window-bar" className="([^"]+)"/)[1];
  const bubble = source("message/message.tsx").match(/const bubbles = \{\s*user: "([^"]+)"/)[1];
  const css = await fallbackClasses(`${bar} ${bubble}`);
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 400, height: 600 } });
      const box = (id, style) => `<div data-probe id="${id}" class="${bar}" style="width:300px;margin:8px;background:blue;border-radius:0!important;${style}"></div>`;
      const message = (id, style) => `<div class="group/message" data-continued style="${style}"><div class="${bubble}" style="--sq-m:20px"><i id="${id}" style="display:block;width:var(--ouro-jr)"></i></div></div>`;
      // A tall box has room for its corners, so it shows what the radius looks like: the bar has to match its top corner.
      // Only the clips are compared: the boxes drop the border layer and the rounding the plugin draws under each clip, whose edges blend differently.
      await page.setContent(`<style>${css}:root{--radius:1.125rem}[data-probe]::before{display:none!important}</style>${box("bar", "")}${box("tall", "height:200px")}${box("huge", "--radius-ouro-xl:201px")}${box("full", "height:200px;--radius-ouro-xl:45px")}${message("default", "")}${message("override", "--ouro-message-joined-radius:999px")}`);
      const corner = async (id) => {
        const { x, y } = await page.locator(`#${id}`).boundingBox();
        return page.screenshot({ clip: { x, y, width: 80, height: 20 } });
      };
      assert.ok((await corner("bar")).equals(await corner("tall")), `${engine.name()}: the bar's 24.2px corner under ouro-theme is not capped at half its 44px`);
      assert.ok((await corner("huge")).equals(await corner("full")), `${engine.name()}: a radius past the bar's height draws a 44px corner, as wide as it is tall`);
      const width = (id) => page.locator(`#${id}`).evaluate((element) => Number.parseFloat(globalThis.getComputedStyle(element).width));
      assert.ok(Math.abs((await width("default")) - (20 * 7) / 9) < 0.1, `${engine.name()}: the default joined corner is 7/9 of the 20px cap`);
      assert.ok(Math.abs((await page.locator("#override").evaluate((element) => Number.parseFloat(globalThis.getComputedStyle(element.parentElement).getPropertyValue("--ouro-jr")))) - 999) < 0.1, `${engine.name()}: an app's --ouro-message-joined-radius is kept as written`);
    } finally {
      await browser.close();
    }
  }
});

test("squircle corners: in the fallback a round class after a squircle class draws the browser's own border, ring and corners, and a squircle class after a round one draws a squircle", async () => {
  const css = (await run(`
    div,button{width:80px;height:80px;margin:24px;background:rgb(0, 0, 255)}
    button{border:0;border-radius:0}
    .card{border-radius:24px;border:2px solid rgb(255, 0, 0)}
    .ring:focus-visible{outline:2px solid rgb(0, 160, 0)}
    .own{border-radius:4px;corner-shape:round}
    .full{border-radius:calc(infinity * 1px)}
    .top{border-top-left-radius:50%;border-top-right-radius:50%}
    .late{border-radius:24px}
    .overflow-auto{overflow:auto}
  `)).replaceAll("(corner-shape: squircle)", "(ouro-check-native-shape: squircle)");
  const transparent = /^(transparent|rgba\(0, 0, 0, 0\)|color\(srgb .* \/ 0\))$/;
  const green = /^(rgb\(0, 160, 0\)|color\(srgb 0 0\.627\d* 0\))$/;
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 400, height: 1200 } });
      const box = (id, name) => `<div id="${id}" class="${name}" tabindex="0"></div>`;
      await page.setContent(`<style>body{margin:0}${css}</style>${box("card", "card ring")}${box("own", "card ring own")}${box("full", "card ring full")}${box("top", "card ring top")}${box("late", "card ring own late")}${box("scroll", "card ring own overflow-auto")}<button id="only" class="full ring">a</button>`);
      const read = async (id) => {
        await page.keyboard.press("Shift");
        await page.locator(`#${id}`).focus();
        return page.evaluate((id) => {
          const { document, getComputedStyle } = globalThis;
          const el = document.getElementById(id);
          const own = getComputedStyle(el);
          return { radius: own.borderTopLeftRadius, outline: own.outlineColor, clip: own.clipPath, own: own.getPropertyValue("--sq-own").trim(), before: getComputedStyle(el, "::before").content, after: getComputedStyle(el, "::after").content };
        }, id);
      };
      const say = (id, what) => `${engine.name()}: #${id} ${what}`;
      const card = await read("card");
      assert.equal(card.before, '""', say("card", "draws its squircle border"));
      assert.equal(card.after, '""', say("card", "draws its squircle ring"));
      assert.match(card.outline, transparent, say("card", "hides its own ring"));
      for (const id of ["own", "full", "scroll"]) {
        const got = await read(id);
        assert.equal(got.own, "1", say(id, "knows all its corners are round"));
        assert.equal(got.before, "none", say(id, "leaves the border to the browser"));
        assert.equal(got.after, "none", say(id, "leaves the ring to the browser"));
        assert.equal(got.clip, "none", say(id, "clears an earlier squircle clip"));
        assert.match(got.outline, green, say(id, "shows its own ring"));
      }
      assert.equal((await read("own")).radius, "4px", say("own", "keeps the round radius"));
      assert.equal((await read("scroll")).radius, "4px", say("scroll", "keeps the round radius while focused"));
      const top = await read("top");
      assert.equal(top.own, "-1", say("top", "still has squircle corners"));
      assert.notEqual(top.clip, "none", say("top", "keeps its mixed squircle corners clipped"));
      assert.equal(top.before, '""', say("top", "draws the border as a layer"));
      const late = await read("late");
      assert.deepEqual([late.before, late.after, late.radius], [card.before, card.after, card.radius], say("late", "is a squircle again"));
      assert.notEqual(late.clip, "none", say("late", "restores its squircle clip"));
      const only = await read("only");
      assert.equal(only.clip, "none", say("only", "is no host"));
      assert.match(only.outline, green, say("only", "shows its own ring"));

      // Compare the round fallback with the same box, in the same position, after removing its plugin classes.
      await page.setContent(`<style>body{margin:0}${css}</style>${box("compare", "card own")}`);
      const pixels = async () => page.evaluate(async (base64) => {
        const image = new globalThis.Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = globalThis.document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0);
        const rect = globalThis.document.getElementById("compare").getBoundingClientRect();
        return [...ctx.getImageData(Math.round(rect.x), Math.round(rect.y + globalThis.scrollY), Math.round(rect.width), Math.round(rect.height)).data];
      }, (await page.screenshot({ fullPage: true })).toString("base64"));
      const own = await pixels();
      await page.locator("#compare").evaluate((el) => {
        el.className = "";
        Object.assign(el.style, { position: "relative", isolation: "isolate", opacity: "0.9999", borderRadius: "4px", border: "2px solid rgb(255, 0, 0)", cornerShape: "round" });
      });
      const plain = await pixels();
      assert.deepEqual(own, plain, say("own", "is drawn as its unstyled round equivalent is"));
      await page.locator("#compare").evaluate((el) => {
        el.removeAttribute("style");
        el.className = "card full";
      });
      const full = await pixels();
      await page.locator("#compare").evaluate((el) => {
        el.className = "";
        Object.assign(el.style, { position: "relative", isolation: "isolate", opacity: "0.9999", borderRadius: "calc(infinity * 1px)", border: "2px solid rgb(255, 0, 0)", cornerShape: "round" });
      });
      const round = await pixels();
      assert.deepEqual(full, round, say("full", "is drawn as its unstyled round equivalent is"));
    } finally {
      await browser.close();
    }
  }
});
