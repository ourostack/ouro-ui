import assert from "node:assert/strict";
import test from "node:test";
import postcss from "postcss";
import { chromium, webkit } from "playwright";
import { findOffThemeIssues } from "../registry/ouro/check/token-check.ts";
import { squircleCorners, squircleCornersDedupe } from "../registry/ouro/lib/ouro/squircle-corners.ts";
import { nestSquircleFallbacks } from "../site/scripts/color-mix-fallbacks.mts";

const run = async (css) => (await postcss([squircleCorners()]).process(css, { from: undefined })).css;

test("squircle corners: stroke macros inset each inner corner on its own axes and expand every declaration", async () => {
  const out = await run(".edge{--ouro-squircle-stroke-bottom:2px;clip-path:squircle-stroke()}.other{clip-path:squircle-stroke()}");
  assert.doesNotMatch(out, /squircle-stroke\(\)/);
  assert.equal((out.match(/shape\(evenodd from/g) ?? []).length, 2);
  assert.equal((out.match(/curve by/g) ?? []).length, 48);
  const start = "move to clamp(0px, var(--ouro-squircle-stroke-left, 1px), 50%) calc(clamp(0px, var(--ouro-squircle-stroke-top, 1px), 50%) + ";
  assert.ok(out.includes(start));
  const inner = out.slice(out.indexOf(start)).split(", close")[0];
  const deltas = [...inner.matchAll(/curve by (.*?) with /g)].map((match) => match[1]);
  for (const [i, [corner, x, y]] of [
    ["tl", "left", "top"], ["tr", "right", "top"], ["br", "right", "bottom"], ["bl", "left", "bottom"],
  ].entries()) {
    for (const side of [x, y]) {
      assert.ok(deltas[i * 4].includes(`max(0px, calc(var(--sq-${corner}, 0px) - clamp(0px, var(--ouro-squircle-stroke-${side}, 1px), 50%)))`), `${corner}: inner ${side} radius`);
    }
  }
});

// Runs the dedupe plugin's generateBundle hook over one fake CSS asset, as Vite would call it.
const dedupe = (source) => {
  const bundle = { "a.css": { type: "asset", fileName: "a.css", source } };
  squircleCornersDedupe().generateBundle({}, bundle);
  return bundle["a.css"].source;
};

test("squircle corners: a rounded rule records its radii and shrinks its own, and gets one clip path in the lowest layer", async () => {
  const out = await run("@layer utilities{.card{border-radius:12px}}");
  assert.match(out, /^@layer squircle-corners;@property --sq-notch/);
  assert.match(out, /\.card\{--ouro-r:12px;--sq-tl:var\(--ouro-r\);--sq-tr:var\(--ouro-r\);--sq-br:var\(--ouro-r\);--sq-bl:var\(--ouro-r\);border-radius:calc\(var\(--ouro-r\) \* 0\.6\)/);
  assert.match(out, /@layer squircle-corners\{@supports \(corner-shape: squircle\)\{\.card\{corner-shape:var\(--sq-s-tl, squircle\)/);
  assert.match(out, /--sq-clip:shape\(nonzero from -9999px -9999px.*move to 0 var\(--sq-tl\), curve by/);
  assert.match(out, /close, var\(--sq-notch, move to 0 0, close\)\);clip-path:var\(--sq-clip\)\}/);
});

test("squircle corners: pills, circles, half a set height and corner-shape: round stay round, and a mixed rule squares only its squircle corners", async () => {
  const out = await run(".a{border-radius:9999px}.b{border-radius:50%}.c{height:2rem;border-radius:1rem}.d{border-radius:8px;corner-shape:round}.e{border-top-left-radius:8px;border-bottom-right-radius:calc(infinity * 1px)}");
  assert.match(out, /\.a,\.b,\.c,\.d\{--ouro-r:0px;--sq-tl:var\(--ouro-r\);--sq-tr:var\(--ouro-r\);--sq-br:var\(--ouro-r\);--sq-bl:var\(--ouro-r\)\}/);
  assert.doesNotMatch(out.slice(out.indexOf("@layer squircle-corners{")), /\.[abcd](?=[,{])/);
  assert.match(out, /\.e\{--sq-tl:8px;--sq-br:0px;/);
  assert.doesNotMatch(out, /\.e\{--sq-tl:8px;[^}]*--sq-tr:/);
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
  const sibling = /\.a,\.c\{--ouro-r:8px;--sq-tl:var\(--ouro-r\);--sq-tr:var\(--ouro-r\);--sq-br:var\(--ouro-r\);--sq-bl:var\(--ouro-r\);border-radius:calc\(var\(--ouro-r\) \* 0\.6\)[^}]*\}/;
  assert.match(out, sibling);
  // written once: no second, separate .a{...} or .c{...} fallback sibling remains
  assert.equal((out.match(/--ouro-r:8px/g) ?? []).length, 1);
});

test("squircle corners: the site nests an unshared fallback without repeating its selector", async () => {
  const out = nestSquircleFallbacks(await run("@layer utilities{.card{border-radius:8px}.pill{border-radius:50%}}"));
  const utilities = postcss.parse(out).nodes.find((node) => node.name === "layer" && node.params === "utilities");
  const card = utilities.nodes.find((node) => node.type === "rule" && node.selector === ".card");
  const fallback = card.nodes.find((node) => node.name === "supports" && node.params.includes("not"));
  assert.ok(fallback);
  assert.equal(fallback.nodes.find((node) => node.prop === "--ouro-r").value, "8px");
});

test("squircle corners: the same radii in different places keep their own fallback declarations", async () => {
  const out = await run("@layer utilities{.a{border-radius:8px}@media (width>=40rem){.b{border-radius:8px}}}");
  const media = postcss.parse(out).nodes.find((node) => node.name === "layer" && node.params === "utilities").nodes.find((node) => node.name === "media");
  assert.equal(media.nodes[0].selector, ".b");
  const fallback = media.nodes.find((node) => node.name === "supports" && node.params.includes("not"));
  assert.equal(fallback.nodes[0].selector, ".b");
  assert.equal(fallback.nodes[0].nodes.find((node) => node.prop === "--ouro-r").value, "8px");
  assert.match(out, /@supports[^{]*\{\.a\{--ouro-r:8px/);
  assert.equal((out.match(/--ouro-r:8px/g) ?? []).length, 2);
});

test("squircle corners: generated fallback radii do not make a theme radius look fixed", async () => {
  const generated = await run(`
    :root { --radius: 10px; }
    .themed { border-radius: var(--radius); }
    .fixed { border-radius: 17px; }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-native-corner-shape: squircle)");
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    const tab = await browser.newPage();
    try {
      await tab.setContent(`<style>${css}</style><div class="themed"></div><div class="fixed"></div>`);
      const findings = await tab.evaluate(findOffThemeIssues);
      assert.equal(findings.some((finding) => finding.element.includes(".themed")), false, engine.name());
      assert.equal(findings.some((finding) => finding.element.includes(".fixed")), true, engine.name());
    } finally {
      await browser.close();
    }
  }
});

test("squircle corners: the fallback keeps a control's own radius variable intact", async () => {
  const generated = await run(`
    .control {
      width: 120px; height: 80px; background: #dce5ef;
      --ouro-sq-r: 20px; --ouro-control-r: calc(var(--ouro-sq-r));
      border-radius: var(--ouro-control-r);
    }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-native-corner-shape: squircle)");
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    const tab = await browser.newPage();
    try {
      await tab.setContent(`<style>${css}</style><div class="control"></div>`);
      const radii = await tab.locator(".control").evaluate((element) => {
        const style = globalThis.getComputedStyle(element);
        return [style.getPropertyValue("--ouro-sq-r"), style.getPropertyValue("--sq-tl"), style.borderTopLeftRadius].map(parseFloat);
      });
      assert.equal(radii[0], 20, `${engine.name()}: control radius`);
      assert.equal(radii[1], 20, `${engine.name()}: fallback curve`);
      assert.ok(Math.abs(radii[2] - 12) < 0.01, `${engine.name()}: enclosing border`);
    } finally {
      await browser.close();
    }
  }
});

test("squircle corners: an unsupported selector cannot discard another surface's native or fallback shape", async () => {
  const generated = await run(`
    .surface { position: relative; width: 120px; height: 80px; border-radius: 20px; background: #dce5ef; }
    .surface::before { content: ""; position: absolute; inset: 0; border-radius: 20px; background: #557799; }
    .quoted[data-note="::,]"] { width: 120px; height: 80px; border-radius: 20px; background: #dce5ef; }
    .picker::-moz-color-swatch { border-radius: 20px; }
    .other:ouro-unavailable { border-radius: 20px; }
  `);
  const pseudo = nestSquircleFallbacks(await run('.solo::before { content: ""; border-radius: 20px; }'));
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    const tab = await browser.newPage();
    try {
      for (const built of [generated, nestSquircleFallbacks(generated), dedupe(generated + generated)]) {
        for (const fallback of [false, true]) {
          const css = fallback ? built.replaceAll("(corner-shape: squircle)", "(ouro-native-corner-shape: squircle)") : built;
          await tab.setContent(`<style>${css}</style><div class="surface"></div><div class="quoted" data-note="::,]"></div>`);
          const styles = await tab.evaluate(() => {
            const { document, getComputedStyle } = globalThis;
            const read = (element, pseudo) => {
              const style = getComputedStyle(element, pseudo);
              return { radius: style.getPropertyValue("--sq-tl").trim(), clip: style.clipPath, shape: style.getPropertyValue("corner-top-left-shape") };
            };
            const surface = document.querySelector(".surface");
            return [read(surface, null), read(surface, "::before"), read(document.querySelector(".quoted"), null)];
          });
          for (const style of styles) {
            if (fallback) {
              assert.equal(style.radius, "20px", `${engine.name()}: fallback radius`);
              assert.notEqual(style.clip, "none", `${engine.name()}: fallback clip`);
            } else {
              assert.equal(style.shape, "superellipse(2)", `${engine.name()}: native shape`);
            }
          }
        }
      }
      const css = pseudo.replaceAll("(corner-shape: squircle)", "(ouro-native-corner-shape: squircle)");
      await tab.setContent(`<style>${css}</style><span class="solo"></span>`);
      const radius = await tab.locator(".solo").evaluate((element) => globalThis.getComputedStyle(element, "::before").getPropertyValue("--sq-tl").trim());
      assert.equal(radius, "20px", `${engine.name()}: a nested fallback keeps a pseudo-element's radius`);
    } finally {
      await browser.close();
    }
  }
});

test("squircle corners: separate longhand classes preserve each other's corners", async () => {
  const generated = await run(`
    .surface { width: 120px; height: 80px; background: #dce5ef; }
    .top { border-top-left-radius: 20px; border-top-right-radius: 20px; }
    .bottom { border-bottom-left-radius: 12px; border-bottom-right-radius: 12px; }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-native-corner-shape: squircle)");
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    const tab = await browser.newPage();
    try {
      await tab.setContent(`<style>${css}</style><div class="surface top bottom"></div>`);
      const corners = await tab.locator(".surface").evaluate((element) => {
        const style = globalThis.getComputedStyle(element);
        return {
          clip: ["tl", "tr", "br", "bl"].map((corner) => parseFloat(style.getPropertyValue(`--sq-${corner}`))),
          border: ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"].map((property) => parseFloat(style[property])),
        };
      });
      assert.deepEqual(corners.clip, [20, 20, 12, 12], `${engine.name()}: opposite corner clips compose`);
      corners.border.forEach((actual, index) => {
        assert.ok(Math.abs(actual - corners.clip[index] * 0.6) < 0.01, `${engine.name()}: the enclosing border follows each corner`);
      });
    } finally {
      await browser.close();
    }
  }
});

test("squircle corners: logical corners follow the writing direction", async () => {
  const generated = await run(`
    .surface { width: 120px; height: 80px; background: #dce5ef; }
    .start { border-start-start-radius: 20px; border-end-start-radius: 12px; }
    .end { border-start-end-radius: 16px; border-end-end-radius: 8px; }
    .marker:before { content: ""; border-start-start-radius: 10px; }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-native-corner-shape: squircle)");
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    const tab = await browser.newPage();
    try {
      for (const [direction, expected] of [["ltr", [20, 16, 8, 12]], ["rtl", [16, 20, 12, 8]]]) {
        await tab.setContent(`<style>${css}</style><div dir="${direction}" class="surface start end"><span class="marker"></span></div>`);
        const corners = await tab.locator(".surface").evaluate((element) => {
          const style = globalThis.getComputedStyle(element);
          return ["tl", "tr", "br", "bl"].map((corner) => parseFloat(style.getPropertyValue(`--sq-${corner}`)));
        });
        assert.deepEqual(corners, expected, `${engine.name()}: ${direction}`);
        const pseudo = await tab.locator(".marker").evaluate((element) => {
          const style = globalThis.getComputedStyle(element, "::before");
          return ["tl", "tr"].map((corner) => parseFloat(style.getPropertyValue(`--sq-${corner}`)));
        });
        assert.deepEqual(pseudo, direction === "ltr" ? [10, 0] : [0, 10], `${engine.name()}: ${direction} pseudo-element`);
      }
    } finally {
      await browser.close();
    }
  }
});

test("squircle corners: grouping fallback rules preserves the source cascade", async () => {
  const generated = await run(`
    .surface { width: 120px; height: 80px; background: #dce5ef; }
    .first { border-radius: 8px; }
    .middle { border-radius: 24px; }
    .last { border-radius: 8px; }
    .early { border-radius: 8px; }
    .reset { all: unset; }
    .again { border-radius: 8px; }
    .strong { border-radius: 20px !important; }
    .weak { border-radius: 8px; }
    .upper { border-top-left-radius: 12px !important; }
    @media (min-width: 500px) { .wide { border-radius: 28px; } }
  `);
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    const tab = await browser.newPage();
    try {
      for (const built of [generated, nestSquircleFallbacks(generated)]) {
        const css = built.replaceAll("(corner-shape: squircle)", "(ouro-native-corner-shape: squircle)");
        await tab.setContent(`<style>${css}</style><div class="surface first middle last"></div>`);
        const radius = await tab.locator(".surface").evaluate((element) => parseFloat(globalThis.getComputedStyle(element).getPropertyValue("--sq-tl")));
        assert.equal(radius, 8, `${engine.name()}: the last radius wins`);
        await tab.locator(".surface").evaluate((element) => { element.className = "surface first wide"; });
        const wide = await tab.locator(".surface").evaluate((element) => parseFloat(globalThis.getComputedStyle(element).getPropertyValue("--sq-tl")));
        assert.equal(wide, 28, `${engine.name()}: the later media rule wins`);
        await tab.locator(".surface").evaluate((element) => { element.className = "surface early reset"; });
        const reset = await tab.locator(".surface").evaluate((element) => globalThis.getComputedStyle(element).borderTopLeftRadius);
        assert.equal(reset, "0px", `${engine.name()}: an intervening all reset wins`);
        await tab.locator(".surface").evaluate((element) => { element.className = "surface strong weak upper"; });
        const important = await tab.locator(".surface").evaluate((element) => {
          const style = globalThis.getComputedStyle(element);
          return [
            ...["--sq-tl", "--sq-tr", "--sq-br", "--sq-bl"],
            ...["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"],
          ].map((property) => parseFloat(style.getPropertyValue(property)));
        });
        assert.deepEqual(important.slice(0, 4), [12, 20, 20, 20], `${engine.name()}: a longhand overrides only its corner of an important radius`);
        important.slice(4).forEach((radius, index) => {
          assert.ok(Math.abs(radius - important[index] * 0.6) < 0.01, `${engine.name()}: each enclosing border follows its clip`);
        });
      }
    } finally {
      await browser.close();
    }
  }
});

test("squircle corners: a later circle clears an earlier squircle", async () => {
  const generated = await run(`
    .surface { width: 120px; height: 80px; background: #dce5ef; }
    .squircle { border-radius: 20px; }
    .circle { border-radius: 50%; }
    .later { border-radius: 12px; }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-native-corner-shape: squircle)");
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    const tab = await browser.newPage();
    try {
      await tab.setContent(`<style>${css}</style><div class="surface squircle circle"></div>`);
      const read = () => tab.locator(".surface").evaluate((element) => {
        const style = globalThis.getComputedStyle(element);
        return [parseFloat(style.getPropertyValue("--sq-tl")), style.borderTopLeftRadius];
      });
      assert.deepEqual(await read(), [0, "50%"], `${engine.name()}: a circle has no stale squircle clip`);
      await tab.locator(".surface").evaluate((element) => { element.classList.add("later"); });
      const later = await read();
      assert.equal(later[0], 12, `${engine.name()}: a still-later squircle wins`);
      assert.ok(Math.abs(parseFloat(later[1]) - 7.2) < 0.01, `${engine.name()}: its enclosing border wins too`);
    } finally {
      await browser.close();
    }
  }
});

test("squircle corners: native shapes follow a later circle and a still-later squircle", async () => {
  const css = await run(`
    .surface { width: 120px; height: 80px; background: #dce5ef; }
    .squircle { border-radius: 20px; }
    .circle { border-radius: 50%; }
    .later { border-radius: 12px; }
    .one-round { border-top-left-radius: 50% !important; }
    .explicit { corner-shape: bevel; }
  `);
  const browser = await chromium.launch({ headless: true });
  const tab = await browser.newPage();
  try {
    await tab.setContent(`<style>${css}</style><div class="surface squircle circle"></div>`);
    const shape = () => tab.locator(".surface").evaluate((element) => globalThis.getComputedStyle(element).getPropertyValue("corner-top-left-shape"));
    assert.ok(["round", "superellipse(1)"].includes(await shape()), "the later circle remains round");
    await tab.locator(".surface").evaluate((element) => { element.classList.add("later"); });
    assert.equal(await shape(), "superellipse(2)", "the still-later squircle wins");
    await tab.locator(".surface").evaluate((element) => { element.className = "surface squircle one-round later"; });
    const corners = await tab.locator(".surface").evaluate((element) =>
      ["top-left", "top-right", "bottom-right", "bottom-left"].map((corner) => globalThis.getComputedStyle(element).getPropertyValue(`corner-${corner}-shape`)),
    );
    assert.ok(["round", "superellipse(1)"].includes(corners[0]), "an important round longhand keeps its corner");
    assert.deepEqual(corners.slice(1), ["superellipse(2)", "superellipse(2)", "superellipse(2)"], "other corners stay squircles");
    await tab.locator(".surface").evaluate((element) => { element.classList.add("explicit"); });
    assert.ok(["bevel", "superellipse(0)"].includes(await shape()), "an explicit corner shape still wins");
  } finally {
    await browser.close();
  }
});

test("squircle corners: fallback radii honor important declarations", async () => {
  const generated = await run(`
    .surface { width: 120px; height: 80px; background: #dce5ef; }
    .first { border-top-left-radius: 20px !important; border-top-right-radius: 10px !important; border-top-right-radius: 5px; }
    .later { border-top-left-radius: 8px; }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-native-corner-shape: squircle)");
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    const tab = await browser.newPage();
    try {
      await tab.setContent(`<style>${css}</style><div class="surface first later"></div>`);
      const corners = await tab.locator(".surface").evaluate((element) => {
        const style = globalThis.getComputedStyle(element);
        return ["--sq-tl", "--sq-tr", "border-top-left-radius", "border-top-right-radius"].map((property) => parseFloat(style.getPropertyValue(property)));
      });
      assert.deepEqual(corners.slice(0, 2), [20, 10], `${engine.name()}: important radii keep their clip`);
      assert.ok(Math.abs(corners[2] - 12) < 0.01 && Math.abs(corners[3] - 6) < 0.01, `${engine.name()}: their enclosing borders match`);
    } finally {
      await browser.close();
    }
  }
});

test("squircle corners: fallback scaling works in a shadow root and leaves unsupported browsers' radii alone", async () => {
  const generated = await run(".surface { width: 120px; height: 80px; border-radius: 20px; background: #dce5ef; }");
  const fallback = generated.replaceAll("(corner-shape: squircle)", "(ouro-native-corner-shape: squircle)");
  const unsupported = fallback.replaceAll("(clip-path: shape(from 0 0, close))", "(ouro-shape: supported)");
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    const tab = await browser.newPage();
    try {
      for (const [css, expected] of [[fallback, 12], [dedupe(fallback + fallback), 12], [unsupported, 20]]) {
        await tab.setContent("<div id=host></div>");
        const radius = await tab.locator("#host").evaluate((host, style) => {
          const root = host.attachShadow({ mode: "open" });
          root.innerHTML = `<style>${style}</style><div class="surface"></div>`;
          return parseFloat(globalThis.getComputedStyle(root.querySelector(".surface")).borderTopLeftRadius);
        }, css);
        assert.ok(Math.abs(radius - expected) < 0.01, `${engine.name()}: shadow-root radius ${radius}`);
      }
    } finally {
      await browser.close();
    }
  }
});

test("squircleCornersDedupe: merges two source files' complete squircle-corners layers, bundled into one chunk, into one", async () => {
  const a = await run("@layer utilities{.a{border-radius:8px}}");
  const b = await run("@layer utilities{.b{border-radius:8px}.c{border-radius:4px}}");
  const bundled = a + b;
  const out = dedupe(bundled);
  // one merged layer, one corner-shape rule and one --sq-clip rule, covering every selector from both files
  assert.equal((out.match(/@layer squircle-corners\{/g) ?? []).length, 1);
  assert.equal((out.match(/corner-shape:var\(--sq-s-tl, squircle\)/g) ?? []).length, 1);
  assert.equal((out.match(/--sq-clip:/g) ?? []).length, 1);
  for (const sel of [".a", ".b", ".c"]) assert.match(out, new RegExp(`${sel}[,{]`));
});

test("squircleCornersDedupe: within one chunk, collapses the same selector list repeated under both @layer blocks into one, same declarations", async () => {
  const a = await run("@layer utilities{.a{border-radius:8px}}");
  const out = dedupe(a + a);
  assert.equal((out.match(/@layer squircle-corners\{/g) ?? []).length, 1);
  assert.equal((out.match(/corner-shape:var\(--sq-s-tl, squircle\)/g) ?? []).length, 1);
  assert.equal((out.match(/--sq-clip:/g) ?? []).length, 1);
  const layer = out.match(/@layer squircle-corners\{(.*?)\}\}(?=@layer squircle-corners;|$)/s)[1];
  assert.equal((layer.match(/\.a/g) ?? []).length, 2); // once per @supports fallback group, not once per source file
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

test("squircle corners: a later stylesheet resets an earlier round corner", async () => {
  const first = await run(".circle { border-radius: 50%; }");
  const later = await run(".squircle { border-radius: 20px; }");
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  try {
    await page.setContent(`<style>${first}</style><style>${later}</style><div class="circle squircle"></div>`);
    const shape = await page.locator("div").evaluate((element) => globalThis.getComputedStyle(element).getPropertyValue("corner-top-left-shape"));
    assert.equal(shape, "superellipse(2)");
  } finally {
    await browser.close();
  }
});

test("squircle corners: a zero-radius reset leaves a later inline rounded input alone", async () => {
  const css = await run("input { border-radius: 0 } .card { border-radius: 12px }");
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    const page = await browser.newPage();
    try {
      await page.setContent(`<style>${css}</style><input style="border-radius: 18px">`);
      const style = await page.locator("input").evaluate((element) => {
        const computed = globalThis.getComputedStyle(element);
        return {
          radius: computed.borderTopLeftRadius,
          shape: computed.getPropertyValue("corner-top-left-shape"),
          clip: computed.clipPath,
        };
      });
      assert.equal(style.radius, "18px");
      assert.equal(style.clip, "none");
      if (engine === chromium) assert.equal(style.shape, "superellipse(1)");
    } finally {
      await browser.close();
    }
  }
});

test("squircle corners: nested support pairs keep selector and pseudo-element specificity", async () => {
  const native = "(corner-shape: squircle)";
  const fallback = "(not (corner-shape: squircle)) and (clip-path: shape(from 0 0, close))";
  const generated = `
    @supports ${native}{.card,#special{--sq-test:8px}}
    @supports ${fallback}{.card,#special{--sq-test:8px}}
    @supports ${native}{.card::before,#special::before{--sq-test:8px}}
    @supports ${fallback}{.card::before,#special::before{--sq-test:8px}}
    .card,.card::before{--sq-test:16px}
    .card::before{content:""}
  `;
  const css = nestSquircleFallbacks(generated);
  assert.match(css, /\.card,#special\{\s*@supports/);
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    const tab = await browser.newPage();
    try {
      for (const forced of [false, true]) {
        await tab.setContent(`<style>${forced ? css.replaceAll(native, "(ouro-native-corner-shape: squircle)") : css}</style><div class="card"></div><div class="card" id="special"></div>`);
        const values = await tab.locator(".card").evaluateAll((elements) => elements.map((element) =>
          [null, "::before"].map((pseudo) => globalThis.getComputedStyle(element, pseudo).getPropertyValue("--sq-test").trim())));
        assert.deepEqual(values, [["16px", "16px"], ["8px", "8px"]], `${engine.name()}: ${forced ? "fallback" : "native"}`);
      }
    } finally {
      await browser.close();
    }
  }
});

test("squircle corners: a vendor pseudo-element selector gets a rule of its own, so no engine drops the shared list", async () => {
  const out = await run(".a{border-radius:8px}.b::-moz-color-swatch{border-radius:8px}");
  const layer = out.slice(out.indexOf("@layer squircle-corners{"));
  assert.match(layer, /\.a\{corner-shape:var\(--sq-s-tl, squircle\)[^}]*\}\.b::-moz-color-swatch\{corner-shape:/);
  assert.match(layer, /\.a\{--sq-clip:[^}]*\}\.b::-moz-color-swatch\{--sq-clip:/);
});
