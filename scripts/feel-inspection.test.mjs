import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium, webkit } from "playwright";
import { feelProbeScript } from "./registry.mts";
import { launchBrowser } from "./chromium-launch.mjs";

for (const [name, engine] of Object.entries({ chromium, webkit })) {
if (process.env.OURO_FEEL_TEST_ENGINE && process.env.OURO_FEEL_TEST_ENGINE !== name) continue;
const launch = () => launchBrowser(engine, name === "chromium" && process.env.OURO_FEEL_CHROMIUM ? { executablePath: process.env.OURO_FEEL_CHROMIUM } : {});
test(`Ouro Feel inspects the final scene without exposing its contents and keeps stop's list measures in ${name}`, async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
    await page.setContent(`
      <style>
        body { margin: 0; background: white }
        #overlay { position: fixed; left: 390px; top: 0; width: 30px; height: 30px }
        #scroll { height: 12px; width: 180px; overflow: auto; line-height: 20px; font-size: 16px }
        #separator { width: 1px; height: 40px; background: white }
        #separator[data-hover] { background: black }
      </style>
      <div id="overlay" role="menu">private menu</div>
      <div id="scroll">private clipped glyphs</div>
      <div id="separator" role="separator"></div>
      <button data-ouro-feel-primary>private control</button>
      <span data-ouro-feel-count>1284 members</span>
      <div id="list" style="height:100px; overflow:auto"><div class="row">row</div></div>
    `);
    await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
    const results = await page.evaluate(async () => {
      const feel = globalThis.ouroFeel;
      const before = feel.inspect();
      globalThis.document.querySelector("button").style.display = "none";
      globalThis.document.querySelector("#separator").setAttribute("data-hover", "");
      feel.watch({ case: "inspection", scroller: "#list", rows: ".row" });
      await feel.painted();
      feel.inspect({ previous: before, dragged: true, pointer: { x: 399, y: 299 } });
      return { before, run: feel.stop(true) };
    });
    assert.equal(results.before.measures.offscreenOverlays, 1);
    assert.equal(results.before.measures.clippedTextLines, 1);
    assert.equal(results.before.unmeasured.clippedTextLines, undefined);
    assert.equal(results.before.details.filter((entry) => entry.measure === "clippedTextLines").length, 1);
    assert.equal(results.before.measures.invisibleSeparators, 1);
    assert.equal(results.before.measures.unformattedLargeCounts, 1);
    assert.equal(results.run.measures.disappearedPrimaryControls, 1);
    assert.equal(results.run.measures.stuckSeparatorHover, 1);
    assert.equal(results.run.unmeasured.stuckSeparatorHover, undefined);
    assert.equal(results.run.details.filter((entry) => entry.measure === "stuckSeparatorHover").length, 1);
    assert.ok(results.run.measures.frames >= 1);
    assert.ok(results.run.details.every((detail) => detail.selector && typeof detail.value === "number" && detail.rect));
    assert.doesNotMatch(JSON.stringify(results), /private|1284|data-hover|id=/);
  } finally {
    await browser.close();
  }
});

test(`Ouro Feel distinguishes a clean inspection from unavailable evidence in ${name}`, async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
    await page.setContent(`
      <style>body { background: white } [role=separator] { width: 1px; height: 40px; background: black }</style>
      <div role="listbox">item</div><div role="separator"></div>
      <button data-ouro-feel-primary>Save</button><span data-ouro-feel-count>1,284</span>
    `);
    await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
    const result = await page.evaluate(() => {
      const before = globalThis.ouroFeel.inspect();
      return { before, after: globalThis.ouroFeel.inspect({ previous: before, dragged: true, pointer: { x: 399, y: 299 } }) };
    });
    for (const value of Object.values(result.after.measures)) assert.equal(value, 0);
    assert.equal(result.after.measures.stuckSeparatorHover, 0);
    assert.equal(result.after.unmeasured.stuckSeparatorHover, undefined);
    assert.deepEqual(result.after.details, []);
    assert.match(result.before.unmeasured.disappearedPrimaryControls, /earlier/);
    assert.match(result.before.unmeasured.stuckSeparatorHover, /drag/);
  } finally {
    await browser.close();
  }
});

for (const fixture of [
  { title: "offscreen listbox", html: '<div role="listbox" style="position:fixed;left:390px;width:40px;height:20px">secret</div>', measure: "offscreenOverlays" },
  { title: "overlay clipped by an ancestor", html: '<div style="position:relative;width:20px;height:20px;overflow:hidden"><div role="dialog" style="position:absolute;left:200px;width:30px;height:30px">secret</div></div>', measure: "offscreenOverlays", expected: 0, details: 0 },
  { title: "offscreen menu in a window whose root clips", html: '<style>html,body{overflow:clip}</style><div role="menu" style="position:fixed;top:40px;left:-120px;width:200px;height:60px">secret</div>', measure: "offscreenOverlays" },
  { title: "a handle whose divider is its neighbour's border", html: '<div style="display:flex;width:200px;height:60px"><div style="width:80px;border-right:1px solid #e0e0e0"></div><div role="separator" aria-orientation="vertical" style="width:1px"></div><div style="flex:1"></div></div>', measure: "invisibleSeparators", expected: 0, details: 0 },
  { title: "a handle beside a transparent neighbour border", html: '<div style="display:flex;width:200px;height:60px"><div style="width:80px;border-right:1px solid transparent"></div><div style="width:0px"></div><div role="separator" aria-orientation="vertical" style="width:1px"></div><div style="flex:1"></div></div>', measure: "invisibleSeparators" },
  { title: "a handle beside a zero-width neighbour border", html: '<div style="display:flex;width:200px;height:60px"><div style="width:80px;border-right:0 solid #e0e0e0"></div><div style="width:0px"></div><div role="separator" aria-orientation="vertical" style="width:1px"></div><div style="flex:1"></div></div>', measure: "invisibleSeparators" },
  { title: "a handle with a neighbour border a gap away", html: '<div style="display:flex;width:200px;height:60px"><div style="width:80px;border-right:1px solid #e0e0e0"></div><div style="width:20px"></div><div role="separator" aria-orientation="vertical" style="width:1px"></div><div style="flex:1"></div></div>', measure: "invisibleSeparators" },
  { title: "text cut at a scroll edge", html: '<div style="width:160px;height:12px;overflow:auto;line-height:20px">secret</div>', measure: "clippedTextLines" },
  { title: "text cut at a horizontal clip edge", html: '<div style="width:24px;height:30px;overflow:hidden;white-space:nowrap">long secret text</div>', measure: "clippedTextLines" },
  { title: "screen-reader-only text clipped to zero area", html: '<h1 style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap">Hidden title</h1>', measure: "clippedTextLines", expected: 0, details: 0 },
  { title: "white splitter on white", html: '<div role="separator" style="width:1px;height:30px;background:white"></div>', measure: "invisibleSeparators" },
  { title: "raw large count", html: '<span data-ouro-feel-count>1284 secret</span>', measure: "unformattedLargeCounts" },
  { title: "a control a negative margin pulls over its sibling", html: '<div style="display:flex;width:300px"><button style="width:160px;height:32px">secret</button><button style="height:32px;margin-inline-start:-40px">secret</button></div>', measure: "controlOverlaps" },
  { title: "the same pull right to left", html: '<div dir="rtl" style="display:flex;width:300px"><button style="width:160px;height:32px">secret</button><button style="height:32px;margin-inline-start:-40px">secret</button></div>', measure: "controlOverlaps" },
  { title: "a row's own action inside the row's button", html: '<div style="position:relative;width:300px"><button style="width:300px;height:40px">secret</button><button style="position:absolute;right:8px;top:8px;height:24px">secret</button><button>secret</button></div>', measure: "controlOverlaps", expected: 0, details: 0 },
  { title: "a ghost button pulled over a painted one", html: '<div style="display:flex;width:300px"><button style="width:160px;height:32px">secret</button><button style="height:32px;margin-inline-start:-40px;border:0;background:transparent">secret</button></div>', measure: "controlOverlaps", expected: 0, details: 0 },
  { title: "controls spaced by a gap", html: '<div style="display:flex;gap:8px"><button>secret</button><button>secret</button></div>', measure: "controlOverlaps", expected: 0, details: 0 },
  { title: "a pulled control allowed to overlap", html: '<div style="display:flex;width:300px"><button style="width:160px;height:32px">secret</button><button data-ouro-allow="overlap" style="height:32px;margin-inline-start:-40px">secret</button><button>secret</button></div>', measure: "controlOverlaps", expected: 0, details: 0 },
  { title: "text floating over a sibling button", html: '<div style="position:relative;width:240px;height:60px"><button style="height:40px;width:200px">secret</button><span style="position:absolute;z-index:1;top:10px;left:10px">secret</span></div>', measure: "textControlCollisions" },
  { title: "a floating label over the scroller region a control marks", html: '<div style="position:relative;width:300px"><div data-ouro-control="scroller" tabindex="0" style="height:120px;overflow:auto"><p style="margin:0">secret</p></div><span style="position:absolute;top:40px;left:80px">secret</span></div><button>secret</button>', measure: "textControlCollisions", expected: 0, details: 0 },
  { title: "a long chip running past a sidecar's border", html: '<aside style="width:200px;border:1px solid #ccc"><div style="display:flex;flex-wrap:wrap;gap:4px"><span>secret</span><span style="white-space:nowrap">secret-secret-secret-secret-secret-secret</span></div></aside>', measure: "containerEdgeEscapes" },
  { title: "the same chip right to left", html: '<aside dir="rtl" style="width:200px;border:1px solid #ccc"><div style="display:flex;flex-wrap:wrap;gap:4px"><span>secret</span><span style="white-space:nowrap">secret-secret-secret-secret-secret-secret</span></div></aside>', measure: "containerEdgeEscapes" },
  { title: "the same chip in a sidecar that clips it", html: '<aside style="width:200px;border:1px solid #ccc;overflow:hidden"><div style="display:flex;flex-wrap:wrap;gap:4px"><span>secret</span><span style="white-space:nowrap">secret-secret-secret-secret-secret-secret</span></div></aside>', measure: "containerEdgeEscapes", expected: 0, details: 0 },
  { title: "a badge hung over a card's corner", html: '<div style="position:relative;width:120px;height:40px;background:#eee">secret<span style="position:absolute;top:-8px;right:-8px">secret</span></div>', measure: "containerEdgeEscapes", expected: 0, details: 0 },
  { title: "a floating pill's words over a button in a positioned row that paints nothing", html: '<div style="position:relative;width:300px;height:120px"><button style="width:300px;height:100px;display:flex;align-items:flex-start">secret</button><div style="position:absolute;inset-inline:0;bottom:30px;display:flex;justify-content:center"><button style="background:#222;color:#fff;border:0">secret</button></div></div>', measure: "textControlCollisions", expected: 0, details: 0 },
  { title: "a status line on a loading skeleton's bone", html: '<div style="position:relative;width:300px;height:140px"><div data-ouro="skeleton" style="height:16px;background:#e4e4e7"></div><div data-ouro="skeleton" style="height:16px;margin-top:80px;background:#e4e4e7"></div><span style="position:absolute;top:0;left:20px">secret</span></div>', measure: "textOverSkeleton" },
  { title: "a status line floating between a pane's bones", html: '<div style="position:relative;width:300px;height:140px"><div data-ouro="skeleton" style="height:16px;background:#e4e4e7"></div><div data-ouro="skeleton" style="height:16px;margin-top:80px;background:#e4e4e7"></div><p style="position:absolute;top:48px;left:20px;margin:0">secret</p></div>', measure: "textOverSkeleton" },
  { title: "an error over a pane of bones", html: '<div style="position:relative;width:300px;height:140px"><div data-ouro="skeleton" style="height:16px;background:#e4e4e7"></div><div data-ouro="skeleton" style="height:16px;margin-top:80px;background:#e4e4e7"></div><p role="alert" style="position:absolute;top:48px;left:20px;margin:0">secret</p></div>', measure: "textOverSkeleton", expected: 0, details: 0 },
  { title: "text beside a skeleton", html: '<div style="display:flex;gap:8px"><div data-ouro="skeleton" style="width:40px;height:40px;background:#e4e4e7"></div><span>secret</span></div>', measure: "textOverSkeleton", expected: 0, details: 0 },
  { title: "text on an opaque panel drawn over a sibling button", html: '<div style="position:relative;width:240px;height:60px"><button style="height:40px;width:200px">secret</button><div style="position:absolute;z-index:10;top:10px;left:0;background:#fff;padding:4px">secret</div></div>', measure: "textControlCollisions", expected: 0, details: 0 },
]) {
  test(`Ouro Feel finds ${fixture.title} in ${name}`, async () => {
    const browser = await launch();
    try {
      const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
      await page.setContent(`<body style="background:white">${fixture.html}</body>`);
      await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
      const result = await page.evaluate((options) => globalThis.ouroFeel.inspect(options), fixture.options);
      assert.equal(result.measures[fixture.measure], fixture.expected ?? 1);
      assert.equal(result.unmeasured[fixture.measure], undefined);
      assert.equal(result.details.filter((entry) => entry.measure === fixture.measure).length, fixture.details ?? 1);
      // The document's id is random letters and digits, which can spell 1284 by chance.
      assert.doesNotMatch(JSON.stringify({ ...result, document: null }), /secret|1284/);
    } finally {
      await browser.close();
    }
  });
}

for (const fixture of [
  { title: "single-line ellipsis", html: '<div style="width:60px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">long secret text for truncation</div>', candidates: 0 },
  { title: "ellipsis on an unbreakable word without nowrap", html: '<div style="width:60px;overflow:hidden;text-overflow:ellipsis">secretsecretsecretsecret</div>', candidates: 0 },
  { title: "ellipsis around an inline child", html: '<div style="width:60px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><span>long secret text for truncation</span></div>', candidates: 0 },
  { title: "ellipsis does not apply to a nested block", html: '<div style="width:60px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><div>long secret text for truncation</div></div>', candidates: 1 },
  { title: "vertical-writing ellipsis", html: '<div style="height:60px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;writing-mode:vertical-rl">long secret text for truncation</div>', candidates: 0 },
  { title: "vertical-writing ellipsis with a clipped cross-axis", html: '<div style="width:8px;height:60px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;writing-mode:vertical-rl;line-height:20px">long secret text for truncation</div>', candidates: 1 },
  { title: "ellipsis with a clipped cross-axis", html: '<div style="width:60px;height:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:20px">long secret text for truncation</div>', candidates: 1 },
  { title: "ellipsis inside a separate outer clip", html: '<div style="width:30px;overflow:hidden"><div style="width:60px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">long secret text for truncation</div></div>', candidates: 1 },
  { title: "clamped lines", html: '<div style="width:80px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2">long secret text for truncation over several lines of content</div>', candidates: 0 },
  { title: "clamp with a clipped cross-axis", html: '<div style="width:30px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;white-space:nowrap">long secret text for truncation</div>', candidates: 1 },
  { title: "inactive clamp on a normal block", html: '<div style="height:8px;overflow:hidden;-webkit-line-clamp:2">secret</div>', candidates: 1 },
  { title: "clamp inside a separate outer clip", html: '<div style="height:8px;overflow:hidden"><div style="width:80px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2">long secret text for truncation over several lines of content</div></div>', candidates: 1 },
  { title: "horizontally scrollable text", html: '<div style="width:60px;overflow:auto;white-space:nowrap">long secret text that can be scrolled</div>', candidates: 0 },
  { title: "scrollable text inside an outer clip", html: '<div style="width:30px;overflow:hidden"><div style="width:60px;overflow:auto;white-space:nowrap">long secret text that can be scrolled</div></div>', candidates: 1 },
  { title: "scroll area shorter than one line", html: '<div style="height:8px;overflow:auto;line-height:20px">secret</div>', candidates: 1 },
  { title: "revealable partial line at a vertical scroll edge", html: '<div style="height:30px;overflow:auto;line-height:20px"><div style="height:25px"></div>secret<div style="height:50px"></div></div>', candidates: 0 },
  { title: "non-revealable partial line in a scroll container", html: '<div style="position:relative;height:30px;overflow:auto;line-height:20px"><div style="position:absolute;top:-8px">secret</div><div style="height:100px"></div></div>', candidates: 1 },
  { title: "plain text without clipping", html: '<div>secret</div>', candidates: 0 },
  { title: "text an inner scroller reveals under a scroll-locked root", html: '<style>html{overflow:hidden}</style><div style="position:fixed;inset:0;display:flex"><div style="flex:1;overflow-y:auto;line-height:20px"><div style="height:290px"></div>secret<div style="height:200px"></div></div></div>', candidates: 0 },
  { title: "text an inner scroller reveals inside an outer clip that holds the scroller", html: '<div style="width:100px;height:60px;overflow:hidden"><div style="height:40px;overflow-y:auto;line-height:20px"><div style="height:30px"></div>secret<div style="height:80px"></div></div></div>', candidates: 0 },
  { title: "text a scroll-locked root clips with no inner scroller", html: '<style>html{overflow:hidden}</style><div style="position:fixed;top:290px;left:0;line-height:20px">secret</div>', candidates: 1 },
  { title: "text a plain clip loses beside a scroll-locked root", html: '<style>html{overflow:hidden}</style><div style="width:24px;height:30px;overflow:hidden;white-space:nowrap">long secret text</div>', candidates: 1 },
  { title: "a page with no text", html: '<div style="width:20px;height:20px"></div>', candidates: 0 },
  { title: "a cut line whose clip box is offscreen", html: '<div style="position:fixed;left:-100px;top:0;width:24px;height:30px;overflow:hidden;white-space:nowrap">long secret text</div>', candidates: 0 },
  { title: "a line cut by an inner clip and left unseen by an outer one", html: '<div style="width:10px;height:30px;overflow:hidden"><div style="margin-left:40px;width:24px;height:30px;overflow:hidden;white-space:nowrap">long secret text</div></div>', candidates: 0 },
  { title: "a whole second line lost in a one-line overflow box", html: '<div style="width:200px;height:20px;line-height:20px;overflow:hidden">secret<br>secret</div>', candidates: 1 },
  { title: "the same two lines under a one-line clamp", html: '<div style="width:200px;height:20px;line-height:20px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1">secret<br>secret</div>', candidates: 0 },
]) {
  test(`Ouro Feel checks ${fixture.title} without treating range boxes as glyph ink in ${name}`, async () => {
    const browser = await launch();
    try {
      const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
      await page.setContent(`<body style="background:white">${fixture.html}</body>`);
      await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
      const result = await page.evaluate(() => globalThis.ouroFeel.inspect());
      assert.equal(result.details.filter((detail) => detail.measure === "clippedTextLines").length, fixture.candidates);
      assert.equal(result.measures.clippedTextLines, fixture.candidates);
      assert.equal(result.unmeasured.clippedTextLines, undefined);
      assert.doesNotMatch(JSON.stringify(result), /secret/);
    } finally {
      await browser.close();
    }
  });
}

test(`Ouro Feel leaves control overlaps unmeasured with fewer than two controls, and text collisions without a control or edge escapes without a box that draws an edge in ${name}`, async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
    await page.setContent('<body style="background:white"><p>secret</p><button>secret</button></body>');
    await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
    const one = await page.evaluate(() => globalThis.ouroFeel.inspect());
    assert.equal(one.measures.controlOverlaps, undefined);
    assert.match(one.unmeasured.controlOverlaps, /two visible sibling interactive controls/);
    assert.equal(one.measures.textControlCollisions, 0);
    await page.setContent('<body style="background:white"><p>secret</p></body>');
    await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
    const none = await page.evaluate(() => globalThis.ouroFeel.inspect());
    assert.match(none.unmeasured.textControlCollisions, /sibling interactive control/);
    assert.match(none.unmeasured.containerEdgeEscapes, /inside a box that draws an edge/);
    assert.doesNotMatch(JSON.stringify([one, none]), /secret/);
  } finally {
    await browser.close();
  }
});

test(`Ouro Feel judges copy an app marks for people by the rules it names, and leaves code, examples, fields and unmarked text alone, without copying the text, in ${name}`, async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 600, height: 600 } });
    await page.setContent(`<body style="background:white">
      <section data-ouro-feel-copy>
        <p id="id">Shared with 8:orgid:secret-1234</p>
        <p id="guid">Ref 1b4e28ba-2fa1-11d2-883f-0016d3cca427 secret</p>
        <p id="strong">The **secret** plan</p>
        <p id="link">See [secret](https://example.com/secret</p>
        <h2 id="heading"># Secret heading</h2>
        <p id="template">Hello {name}, secret</p>
        <p id="printed">Total: undefined secret</p>
        <p id="clean">A plain secret sentence for people.</p>
        <p>Run <code>**secret**</code> or <kbd>{name}</kbd></p>
        <pre>[secret](https://example.com) and 8:orgid:secret-1234</pre>
        <input value="**secret** {name}">
        <div data-ouro-feel-copy="off"><p>Raw **secret** 8:orgid:secret-1234</p></div>
      </section>
      <section data-ouro-feel-copy="placeholder"><p id="scoped">Only {count} secret, not 8:orgid:secret-1234 or **secret**</p></section>
      <section><p>Unmarked **secret** 8:orgid:secret-1234 {name}</p></section>
    </body>`);
    await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
    const result = await page.evaluate(() => globalThis.ouroFeel.inspect());
    const found = result.details.filter((detail) => detail.measure === "copyHygiene");
    const at = (id) => `p:nth-of-type(${["id", "guid", "strong", "link"].indexOf(id) + 1})`;
    const rules = found.map((detail) => detail.rule).sort();
    assert.deepEqual(rules, ["placeholder", "placeholder", "placeholder", "protocol-id", "protocol-id", "unrendered-markdown", "unrendered-markdown", "unrendered-markdown"]);
    assert.equal(result.measures.copyHygiene, 8);
    assert.equal(result.unmeasured.copyHygiene, undefined);
    for (const [id, rule] of [["id", "protocol-id"], ["guid", "protocol-id"], ["strong", "unrendered-markdown"], ["link", "unrendered-markdown"]]) {
      assert.ok(found.some((detail) => detail.selector.endsWith(`section:nth-of-type(1) > ${at(id)}`) && detail.rule === rule), `${id} ${JSON.stringify(found)}`);
    }
    assert.ok(found.some((detail) => /h2:nth-of-type\(1\)$/.test(detail.selector) && detail.rule === "unrendered-markdown"));
    // The surface that names only placeholder judges only that.
    assert.deepEqual(found.filter((detail) => detail.selector.includes("section:nth-of-type(2)")).map((detail) => detail.rule), ["placeholder"]);
    assert.ok(found.every((detail) => !detail.selector.includes("section:nth-of-type(3)") && !/code|kbd|pre|input|div/.test(detail.selector)), JSON.stringify(found));
    assert.doesNotMatch(JSON.stringify(result), /secret|orgid|1b4e28ba|\{name\}/);
    await page.setContent('<body style="background:white"><p>secret</p></body>');
    await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
    const none = await page.evaluate(() => globalThis.ouroFeel.inspect());
    assert.equal(none.measures.copyHygiene, undefined);
    assert.match(none.unmeasured.copyHygiene, /data-ouro-feel-copy/);
  } finally {
    await browser.close();
  }
});

test(`Ouro Feel checks revealability at a scrolled position in ${name}`, async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
    await page.setContent('<div id="scroll" style="height:30px;overflow:auto;line-height:20px"><div style="height:25px"></div>secret<div style="height:100px"></div></div>');
    await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
    const result = await page.evaluate(() => {
      globalThis.document.querySelector("#scroll").scrollTop = 34;
      return globalThis.ouroFeel.inspect();
    });
    assert.equal(result.details.filter((detail) => detail.measure === "clippedTextLines").length, 0);
    assert.equal(result.measures.clippedTextLines, 0);
    assert.equal(result.unmeasured.clippedTextLines, undefined);
  } finally {
    await browser.close();
  }
});

test(`Ouro Feel compares separator paint with its resting state in ${name}`, async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
    await page.setContent(`
      <style>
        body { margin: 0; background: white }
        [role=separator] { width: 1px; height: 30px; margin: 10px; background: white }
        [role=separator][data-hover] { background: red }
      </style>
      <div role="separator"></div>
    `);
    await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
    const result = await page.evaluate(() => {
      const feel = globalThis.ouroFeel;
      const resting = feel.inspect();
      const separator = globalThis.document.querySelector("[role=separator]");
      separator.setAttribute("data-hover", "");
      const changed = feel.inspect({ previous: resting, dragged: true, pointer: { x: 399, y: 299 } });
      separator.removeAttribute("data-hover");
      const unchanged = feel.inspect({ previous: resting, dragged: true, pointer: { x: 399, y: 299 } });
      return { changed, unchanged };
    });
    assert.equal(result.changed.measures.stuckSeparatorHover, 1);
    assert.equal(result.changed.unmeasured.stuckSeparatorHover, undefined);
    assert.equal(result.changed.details.filter((detail) => detail.measure === "stuckSeparatorHover").length, 1);
    assert.equal(result.unchanged.measures.stuckSeparatorHover, 0);
    assert.equal(result.unchanged.unmeasured.stuckSeparatorHover, undefined);
    assert.equal(result.unchanged.details.filter((detail) => detail.measure === "stuckSeparatorHover").length, 0);
    assert.doesNotMatch(JSON.stringify(result), /data-hover|background-color|rgb\(/);
  } finally {
    await browser.close();
  }
});

test(`Ouro Feel excludes a fully clipped primary control and distinguishes missing count evidence in ${name}`, async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
    await page.setContent(`
      <div style="position:relative;width:20px;height:20px;overflow:hidden">
        <button data-ouro-feel-primary style="position:absolute;left:200px">Save</button>
      </div>
    `);
    await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
    const result = await page.evaluate(() => {
      const feel = globalThis.ouroFeel;
      return feel.inspect({ previous: feel.inspect() });
    });
    assert.deepEqual(result.primary, []);
    assert.equal(result.measures.unformattedLargeCounts, undefined);
    assert.match(result.unmeasured.unformattedLargeCounts, /no visible marked count/);
    assert.match(result.unmeasured.disappearedPrimaryControls, /no visible marked primary controls/);
  } finally {
    await browser.close();
  }
});

test(`Ouro Feel leaves separator disappearance unmeasured instead of clean in ${name}`, async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
    await page.setContent(`
      <style>body { margin: 0; background: white } [role=separator] { width: 1px; height: 30px; margin: 10px; background: black }</style>
      <div role="separator"></div><div role="separator"></div>
    `);
    await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
    const result = await page.evaluate(() => {
      const feel = globalThis.ouroFeel;
      const resting = feel.inspect();
      globalThis.document.querySelector("[role=separator]").remove();
      return feel.inspect({ previous: resting, dragged: true, pointer: { x: 399, y: 299 } });
    });
    assert.equal(result.measures.stuckSeparatorHover, undefined);
    assert.match(result.unmeasured.stuckSeparatorHover, /not present/);
  } finally {
    await browser.close();
  }
});

test(`Ouro Feel requires the original inspection object as a separator baseline in ${name}`, async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
    await page.setContent('<div role="separator" style="width:1px;height:30px;background:black"></div>');
    await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
    const result = await page.evaluate(() => {
      const feel = globalThis.ouroFeel;
      const resting = JSON.parse(JSON.stringify(feel.inspect()));
      return feel.inspect({ previous: resting, dragged: true, pointer: { x: 399, y: 299 } });
    });
    assert.equal(result.measures.stuckSeparatorHover, undefined);
    assert.match(result.unmeasured.stuckSeparatorHover, /no separator paint snapshot/);
  } finally {
    await browser.close();
  }
});

test(`Ouro Feel does not mistake a replaced primary control for a disappearance in ${name}`, async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
    await page.setContent('<button data-ouro-feel-primary>Save</button><div id="list"><div class="row">row</div></div>');
    await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
    const result = await page.evaluate(async () => {
      const feel = globalThis.ouroFeel;
      const before = feel.inspect();
      const button = globalThis.document.querySelector("button");
      button.replaceWith(button.cloneNode(true));
      const replaced = feel.inspect({ previous: before });
      feel.watch({ case: "first", scroller: "#list", rows: ".row" });
      feel.inspect({ previous: before, dragged: true, pointer: { x: 0, y: 0 } });
      feel.stop(true);
      feel.watch({ case: "second", scroller: "#list", rows: ".row" });
      return { replaced, next: feel.stop(true) };
    });
    assert.equal(result.replaced.measures.disappearedPrimaryControls, undefined);
    assert.match(result.replaced.unmeasured.disappearedPrimaryControls, /replaced/);
    assert.match(result.next.unmeasured.disappearedPrimaryControls, /earlier/);
    assert.match(result.next.unmeasured.stuckSeparatorHover, /drag/);
  } finally {
    await browser.close();
  }
});

test(`Ouro Feel counts a control a scroller can reveal as reachable, and one a plain clip hides as disappeared in ${name}`, async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
    await page.setContent(`
      <div id="scroller" style="height:40px; overflow:auto"><div style="height:30px"></div><button id="reach" data-ouro-feel-primary>Reach</button></div>
      <div id="clip" style="height:40px; overflow:hidden"><div style="height:30px"></div><button id="lost" data-ouro-feel-primary>Lost</button></div>
      <div id="list"><div class="row">row</div></div>`);
    await page.evaluate(() => {
      globalThis.document.querySelector("#scroller").style.height = "100px";
      globalThis.document.querySelector("#clip").style.height = "100px";
    });
    await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
    const result = await page.evaluate(async () => {
      const feel = globalThis.ouroFeel;
      const before = feel.inspect();
      globalThis.document.querySelector("#scroller").style.height = "20px";
      const scrolled = feel.inspect({ previous: before });
      globalThis.document.querySelector("#clip").style.height = "20px";
      const clipped = feel.inspect({ previous: before });
      return { scrolled, clipped };
    });
    assert.equal(result.scrolled.measures.disappearedPrimaryControls, 0);
    assert.equal(result.clipped.measures.disappearedPrimaryControls, 1);
  } finally {
    await browser.close();
  }
});
}
