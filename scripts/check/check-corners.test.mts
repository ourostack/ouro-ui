import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { chromium, webkit, type Page } from "playwright";
import postcss from "postcss";
import { findCornerIssues, type CornerOptions } from "../../registry/ouro/check/corner-check.ts";
import { findDesignIssues } from "../../registry/ouro/check/design-check.ts";
import { cdpPaintCapture, check, diagnoseFreeze, diagnoseVisit, handoff, measureMotion, ownCpu, readSchedulerTrace, RendererFroze, shareReading, summary, watchFreeze, type FreezeCdp, type Gate, type PaintCdp } from "../../registry/ouro/check/run.ts";
import { findSquirclePaint, type PaintClip } from "../../registry/ouro/check/squircle-paint.ts";
import { squircleCorners } from "../../registry/ouro/lib/ouro/squircle-corners.ts";
import { dir, fixtures, page, quiet, site } from "./kit.mts";
import { launchBrowser } from "../chromium-launch.mjs";

async function styles(css: string): Promise<string> {
  return (await postcss([squircleCorners()]).process(css, { from: undefined })).css;
}

function contour(w: number, h: number, r: number): string {
  return [
    `M 0 ${r}`,
    `C 0 ${.613 * r} ${-.0092 * r} ${.3274 * r} ${.1591 * r} ${.1591 * r}`,
    `C ${.3274 * r} ${-.0092 * r} ${.613 * r} 0 ${r} 0 H ${w - r}`,
    `C ${w - .613 * r} 0 ${w - .3274 * r} ${-.0092 * r} ${w - .1591 * r} ${.1591 * r}`,
    `C ${w + .0092 * r} ${.3274 * r} ${w} ${.613 * r} ${w} ${r} V ${h - r}`,
    `C ${w} ${h - .613 * r} ${w + .0092 * r} ${h - .3274 * r} ${w - .1591 * r} ${h - .1591 * r}`,
    `C ${w - .3274 * r} ${h + .0092 * r} ${w - .613 * r} ${h} ${w - r} ${h} H ${r}`,
    `C ${.613 * r} ${h} ${.3274 * r} ${h + .0092 * r} ${.1591 * r} ${h - .1591 * r}`,
    `C ${-.0092 * r} ${h - .3274 * r} 0 ${h - .613 * r} 0 ${h - r} Z`,
  ].join(" ");
}

async function scan(name: string, html: string, config: CornerOptions = {}) {
  return check({
    targets: [site(name, { "index.html": html })],
    out: dir(name),
    sizes: [[390, 844]],
    themes: ["light"],
    axe: false,
    measured: false,
    config,
    chromium,
    log: quiet,
  });
}

async function transparentClip({ clip = 24, own = 0, clipRound = false, ownRound = false, empty = false } = {}) {
  const radius = (value: number, round: boolean) => round
    ? `border-radius: ${value}px; corner-shape: round;`
    : `border-radius: ${value * .55}px; ${["tl", "tr", "br", "bl"].map((key) => `--sq-${key}: ${value}px;`).join(" ")}
       clip-path: path("${contour(100, 100, value)}");`;
  return `<style>
    body { margin: 0; background: white; }
    .outer { position: absolute; left: 80px; top: 80px; width: 200px; height: 160px; box-shadow: 0 2px 6px #0002;
      border-radius: ${32 * .55}px; --sq-tl: 32px; --sq-tr: 32px; --sq-br: 32px; --sq-bl: 32px; }
    .clip { position: absolute; left: 8px; top: 8px; width: 100px; height: 100px; overflow: hidden; ${radius(clip, clipRound)} }
    .tile { position: absolute; inset: 0; background: #557799; ${radius(own, ownRound)} }
  </style><div class="outer"><div class="clip">${empty ? "" : '<div class="tile"></div>'}</div></div>`;
}

test("corner checks run by default without dropping the nested-frame gate", async () => {
  const folder = site("corner-default", {
    "legacy.html": page('<div class="outer"><div class="inner"></div></div>', `<style>
      .outer { width:240px; height:180px; border-radius:32px; background:#ddd; padding:4px; }
      .inner { width:120px; height:90px; border:1px solid #333; border-radius:2px; }
    </style>`),
    "framed.html": readFileSync(join(fixtures, "nested-frame-fail.html"), "utf8"),
    "nested.html": readFileSync(join(fixtures, "corners-nest-fail.html"), "utf8"),
    "paint.html": readFileSync(join(fixtures, "squircle-paint-fail.html"), "utf8"),
  });
  const options = { targets: [folder], sizes: [[390, 844]] as [number, number][], themes: ["light"], axe: false as const, measured: false, chromium, log: quiet };
  const normal = await check({ ...options, out: dir("corner-default") });
  assert.ok(normal.findings.some((finding) => finding.page === "/framed.html" && finding.rule === "nested-frame"));
  assert.ok(normal.findings.some((finding) => finding.page === "/legacy.html" && finding.rule === "corners-nest"));
  assert.ok(normal.findings.some((finding) => finding.page === "/nested.html" && finding.rule === "corners-nest"));
  assert.ok(normal.findings.some((finding) => finding.page === "/paint.html" && finding.rule === "squircle-paint"));
  const waived = await check({ ...options, pages: "paint.html", config: { skipPaint: { "/paint.html": "a page of hundreds of squircles" } }, out: dir("corner-skip-paint") });
  assert.ok(!waived.findings.some((finding) => finding.rule === "squircle-paint"));
  assert.doesNotMatch(summary(normal), /corner checks were not run on every visit/i);
  assert.match(handoff(normal), /corners do not nest/);

  const optIn: Gate = { cornerChecks: true };
  const continued = await check({ ...options, pages: "nested.html", config: optIn, out: dir("corner-opt-in") });
  assert.ok(continued.findings.some((finding) => finding.rule === "corners-nest"));

  const earlier = { ...normal, cornerChecks: false };
  assert.match(summary(earlier), /corner checks were not run on every visit/i);
  assert.doesNotMatch(handoff(earlier), /corners do not nest|paint outside a squircle/);
});

test("corners-nest checks the marked surface in the nested-frame pass fixture", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage();
    try {
      for (const width of [390, 1440]) {
        await tab.setViewportSize({ width, height: 900 });
        await tab.setContent(readFileSync(join(fixtures, "nested-frame-pass.html"), "utf8"));
        assert.deepEqual(await tab.evaluate(findCornerIssues), [], `${engine.name()}: ${width}px`);
        const design = await tab.evaluate(findDesignIssues, { legacyCorners: false });
        assert.deepEqual(design.filter((issue) => issue.rule === "nested-frame"), []);
        await tab.locator(".btn [data-ouro-surface]").evaluate((el) => { el.style.borderRadius = "0"; });
        const broken = await tab.evaluate(findCornerIssues);
        assert.equal(broken.length, 1);
        assert.match(broken[0]!.element, /span in button\.btn/);
        assert.match(broken[0]!.detail, /0px, expected 5px/);
      }
    } finally {
      await browser.close();
    }
  }
});

test("corners-nest attributes transparent clipping ancestors", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 400 } });
    try {
      for (const options of [{}, { own: 8 }, { own: 5, ownRound: true }, { clip: 12, empty: true }]) {
        await tab.setContent(await transparentClip(options));
        assert.deepEqual(await tab.evaluate(findCornerIssues), [], `${engine.name()}: ${JSON.stringify(options)}`);
      }
    } finally {
      await browser.close();
    }
  }
});

test("corners-nest preserves visible curves through transparent clips", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 400 } });
    try {
      for (const [options, detail] of [
        [{ clip: 12 }, /12px, expected 24px/],
        [{ clipRound: true }, /both corners must be squircles/],
        [{ own: 32 }, /32px, expected 24px/],
        [{ own: 24, ownRound: true }, /both corners must be squircles/],
        [{ own: 14, ownRound: true }, /incompatible clipping curves/],
      ] as const) {
        await tab.setContent(await transparentClip(options));
        const found = await tab.evaluate(findCornerIssues);
        assert.equal(found.length, 1, `${engine.name()}: ${JSON.stringify(options)}`);
        assert.match(found[0]!.element, /tile.*outer/);
        assert.match(found[0]!.detail, detail);
      }
    } finally {
      await browser.close();
    }
  }
});

test("corners-nest keeps transparent fallback shadow envelopes as anchors", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 400 } });
    try {
      await tab.setContent(await transparentClip());
      const envelope = await tab.locator(".outer").evaluate((el) => {
        const s = getComputedStyle(el);
        return { clip: s.clipPath, radius: parseFloat(s.borderTopLeftRadius) };
      });
      assert.equal(envelope.clip, "none");
      assert.ok(Math.abs(envelope.radius - 32 * .55) < .01);
      assert.deepEqual(await tab.evaluate(findCornerIssues), []);
      await tab.setContent(await transparentClip({ clip: 12 }));
      const wrong = await tab.evaluate(findCornerIssues);
      assert.equal(wrong.length, 1);
      assert.match(wrong[0]!.element, /tile.*outer/);
      assert.match(wrong[0]!.detail, /12px, expected 24px/);
      await tab.setContent(await transparentClip());
      await tab.locator(".outer").evaluate((el) => { el.style.borderRadius = "32px"; });
      assert.match((await tab.evaluate(findCornerIssues))[0]!.detail, /both corners must be squircles/);
      await tab.setContent(await transparentClip());
      await tab.locator(".outer").evaluate((el) => { el.style.background = "#778899"; });
      assert.match((await tab.evaluate(findCornerIssues))[0]!.detail, /both corners must be squircles/);
    } finally {
      await browser.close();
    }
  }
});

test("corners-nest does not mistake an inherited radius for a clipped square", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 400 } });
    try {
      await tab.setContent(`<style>
        body { margin: 0; background: white; }
        .outer { position:absolute; left:40px; top:40px; width:200px; height:160px; background:#ddd;
          border-radius:17.376px; clip-path:path("${contour(200, 160, 32)}");
          --sq-tl:32px; --sq-tr:32px; --sq-br:32px; --sq-bl:32px; }
        .wrapper { position:absolute; left:8px; top:8px; width:100px; height:100px;
          --sq-tl:24px; --sq-tr:24px; --sq-br:24px; --sq-bl:24px; }
        .inner { position:absolute; inset:0; background:#557799; clip-path:inset(0); }
      </style><div class="outer"><div class="wrapper"><div class="inner"></div></div></div>`);
      const wrapperStyle = await tab.locator(".wrapper").getAttribute("style");
      const issue = (await tab.evaluate(findCornerIssues))[0];
      assert.match(issue?.detail ?? "", /0px, expected 24px/, engine.name());
      assert.match(issue?.detail ?? "", /both corners must be squircles/);
      assert.equal(await tab.locator(".wrapper").getAttribute("style"), wrapperStyle);
      await tab.locator(".inner").evaluate((el, path) => {
        el.style.borderRadius = "13.032px";
        el.style.clipPath = `path("${path}")`;
        for (const corner of ["tl", "tr", "br", "bl"]) el.style.setProperty(`--sq-${corner}`, "24px");
      }, contour(100, 100, 24));
      assert.deepEqual(await tab.evaluate(findCornerIssues), [], `${engine.name()}: explicitly declared matching tokens`);
    } finally {
      await browser.close();
    }
  }
});

test("corners-nest finds a mismatched bottom corner through a wrapper in a clipping shell", async () => {
  const css = await styles(`
    .shell { position: relative; width: 240px; height: 180px; overflow: hidden; border-radius: 32px; background: #dce5ef; }
    .wrapper { position: absolute; inset: 4px; }
    .panel { width: 100%; height: 100%; border-radius: 28px 28px 8px 28px; background: #557799; }
    .good { border-bottom-right-radius: 28px; }
  `);
  const fixture = (good: boolean) => page(
    `<h1>Projects</h1><div id="shell" class="shell"><div class="wrapper"><div id="panel" class="panel${good ? " good" : ""}">Notes</div></div></div>`,
    `<style>${css}</style>`,
  );
  const broken = (await scan("corners-broken", fixture(false))).findings.filter((finding) => finding.rule === "corners-nest");
  assert.equal(broken.length, 1);
  assert.match(broken[0]!.element, /#panel.*#shell/);
  assert.match(broken[0]!.detail, /bottom right/i);
  assert.match(broken[0]!.detail, /28px/);
  const sound = (await scan("corners-sound", fixture(true))).findings.filter((finding) => finding.rule === "corners-nest");
  assert.deepEqual(sound, []);
});

test("corners-nest accepts the rounded surface in the nested-frame pass fixture", async () => {
  const fixture = readFileSync(join(fixtures, "nested-frame-pass.html"), "utf8");
  const report = await scan("nested-frame-corners", fixture);
  assert.deepEqual(report.findings.filter((finding) => finding.rule === "corners-nest"), []);
});

test("corners-nest reads the rounded clip around a picture before a box of the same size that does not clip", async () => {
  const picture = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><path fill="#557799" d="M0 0h80v80H0z"/></svg>')}`;
  const css = await styles(`
    .root { position: relative; width: 80px; height: 80px; border-radius: 24px; background: #dce5ef; }
    .face { position: absolute; inset: 0; border-radius: 24px; background: #334455; }
    .clips { overflow: hidden; }
    .face img { display: block; width: 100%; height: 100%; }
  `);
  const fixture = (clips: boolean) => page(`<h1>People</h1><div class="root"><span class="face${clips ? " clips" : ""}"><img src="${picture}" alt="Ana"></span></div>`, `<style>${css}</style>`);
  const nest = async (name: string, clips: boolean) => (await scan(name, fixture(clips))).findings.filter((finding) => finding.rule === "corners-nest");
  assert.deepEqual(await nest("picture-clipped", true), []);
  assert.notDeepEqual(await nest("picture-square", false), []);
});

test("corners-nest accepts a clip whose hairline lands on part of a pixel", async () => {
  const css = await styles(`
    .shell { box-sizing: border-box; width: 240.02px; height: 180px; overflow: hidden; border: 1px solid #334455; border-radius: 24px; background: #dce5ef; }
    .panel { width: 238px; height: 178px; background: #557799; }
  `);
  const report = await scan("clip-part-pixel", page(`<h1>Projects</h1><div class="shell"><div class="panel">Notes</div></div>`, `<style>${css}</style>`));
  assert.deepEqual(report.findings.filter((finding) => finding.rule === "corners-nest"), []);
});

test("corners-nest leaves out a panel that a toast fixed over the page only passes over", async () => {
  const css = await styles(`
    .panel { position: absolute; inset: 16px 16px auto; height: 200px; border-radius: 24px; background: #dce5ef; }
    .toast { position: fixed; inset: 20px 20px auto; height: 60px; border-radius: 12px; background: #557799; }
  `);
  const toast = '<div class="toast" role="status">Saved</div>';
  const fixture = (inside: boolean) => page(`<h1>Projects</h1><div class="panel">${inside ? `${toast}</div>` : `</div>${toast}`}`, `<style>${css}</style>`);
  const nest = async (name: string, inside: boolean) => (await scan(name, fixture(inside))).findings.filter((finding) => finding.rule === "corners-nest");
  assert.deepEqual(await nest("toast-over", false), []);
  const onCorner = page('<h1>Projects</h1><div class="panel"></div><div class="toast corner" role="status">Saved</div>', `<style>${css} .corner { inset: 16px 16px auto; }</style>`);
  assert.deepEqual((await scan("toast-on-corner", onCorner)).findings.filter((finding) => finding.rule === "corners-nest"), []);
  assert.equal((await nest("toast-inside", true)).length, 1);
});

test("corners-nest finds a square toolbar fixed inside a rounded panel that cannot scroll away from it, and leaves out one the panel scrolls under", async () => {
  const css = await styles(`
    .panel { position: absolute; inset: 8px; border-radius: 24px; background: #dce5ef; }
    .long .panel { height: 3000px; }
    .scroller { position: absolute; inset: 0; overflow: auto; }
    .scroller .panel { height: 3000px; }
    .toolbar { position: fixed; inset: 12px 12px auto; height: 60px; background: #557799; }
  `);
  const nest = async (name: string, body: string) => (await scan(name, page(body, `<style>${css}</style>`))).findings.filter((finding) => finding.rule === "corners-nest");
  const toolbar = '<div class="toolbar">Projects</div>';
  assert.equal((await nest("toolbar-still", `<div class="panel"></div>${toolbar}`)).length, 1);
  assert.deepEqual(await nest("toolbar-long-page", `<div class="long"><div class="panel"></div></div>${toolbar}`), []);
  assert.deepEqual(await nest("toolbar-scroller", `<div class="scroller"><div class="panel"></div></div>${toolbar}`), []);
});

test("corners-nest finds a fixed toolbar that stays in a panel's corner through all the page scrolls, and leaves out one the panel leaves", async () => {
  const css = await styles(`
    .panel { position: absolute; left: 8px; right: 8px; height: 500px; border-radius: 24px; background: #dce5ef; }
    .toolbar { position: fixed; inset: 12px 12px auto; height: 60px; background: #557799; }
  `);
  // How far the page scrolls past the window, where it stands, and where the panel starts on it.
  const nest = async (scroll: number, at: number, top: number) => {
    const browser = await launchBrowser(chromium, { headless: true });
    try {
      const tab = await browser.newPage({ viewport: { width: 390, height: 600 } });
      await tab.setContent(`<style>body { margin: 0; height: ${600 + scroll}px } ${css}</style><div class="panel" style="top: ${top}px"></div><div class="toolbar">Projects</div>`);
      await tab.evaluate((top) => scrollTo({ top, behavior: "instant" }), at);
      return (await tab.evaluate(findCornerIssues)).length;
    } finally {
      await browser.close();
    }
  };
  assert.equal(await nest(4, 0, 8), 1);
  assert.equal(await nest(4, 4, 8), 1);
  assert.equal(await nest(400, 0, 8), 0);
  // Four pixels short of the page's end, the panel stays on the way down and leaves on the way up.
  assert.equal(await nest(400, 396, 404), 0);
});

test("corners-nest finds a fixed toolbar over a panel that scrolling leaves where it is, sticky or placed outside the scroller", async () => {
  const css = await styles(`
    .panel { border-radius: 24px; background: #dce5ef; }
    .long { height: 3000px; padding: 8px; }
    .pad { padding: 8px; }
    .sticky { position: sticky; top: 8px; height: 400px; }
    .scroller { position: absolute; inset: 0; overflow: auto; }
    .plain { position: static; height: 50vh; }
    .escaped { position: absolute; inset: 8px; }
    .toolbar { position: fixed; inset: 12px 12px auto; height: 60px; background: #557799; }
  `);
  const nest = async (name: string, body: string) => (await scan(name, page(`${body}<div class="toolbar">Projects</div>`, `<style>body { margin: 0; padding: 0 } ${css}</style>`))).findings.filter((finding) => finding.rule === "corners-nest");
  assert.equal((await nest("toolbar-sticky", '<div class="long"><div class="panel sticky"></div></div>')).length, 1);
  assert.equal((await nest("toolbar-escaped", '<div class="scroller plain"><div class="panel escaped"></div><div class="long"></div></div>')).length, 1);
  assert.deepEqual(await nest("toolbar-sticky-no-room", '<div class="pad"><div><div class="panel sticky"></div></div></div><div class="long"></div>'), []);
});

test("corners-nest leaves out a sticky panel that still scrolls out from under a fixed toolbar", async () => {
  const css = await styles(`
    .panel { position: sticky; top: 8px; height: 400px; border-radius: 24px; background: #dce5ef; }
    .bottom { top: auto; bottom: 8px; height: 200px; }
    .long { height: 3000px; padding: 8px; }
    .hidden { overflow: hidden; }
    .idle { overflow: auto; }
    .toolbar { position: fixed; inset: 12px 12px auto; height: 60px; background: #557799; }
    .lower { top: 56px; }
  `);
  const nest = async (name: string, body: string, lower = "") => (await scan(name, page(`${body}<div class="toolbar${lower}">Projects</div>`, `<style>body { margin: 0; padding: 0 } ${css}</style>`))).findings.filter((finding) => finding.rule === "corners-nest");
  const section = (after: string) => `<section style="padding: 0 8px"><header style="height: 52px"></header><div class="panel"></div>${after}</section>`;
  assert.deepEqual(await nest("sticky-last-child", `${section("")}<div class="long"></div>`, " lower"), []);
  assert.deepEqual(await nest("sticky-not-yet", section('<div class="long"></div>'), " lower"), []);
  assert.deepEqual(await nest("sticky-in-hidden", '<div class="long hidden"><div class="panel"></div></div>'), []);
  assert.deepEqual(await nest("sticky-in-idle-scroller", '<div class="long idle"><div class="panel"></div></div>'), []);
  assert.deepEqual(await nest("sticky-bottom", '<div class="long"><div class="panel bottom"></div></div>'), []);
  // Stuck down the page, but a wide board carries it out sideways.
  assert.deepEqual(await nest("sticky-wide", '<div class="long" style="width: 3000px"><div class="panel" style="width: 374px"></div></div>'), []);
  assert.equal((await nest("sticky-both-ways", '<div class="long" style="width: 3000px"><div class="panel" style="width: 374px; left: 8px"></div></div>')).length, 1);
});

test("corners-nest puts back every scroller it moves to see whether a panel stays", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  try {
    const tab = await browser.newPage({ viewport: { width: 390, height: 600 } });
    await tab.setContent(`<style>html { scroll-behavior: smooth } body { margin: 0; height: 3000px }
      .panel { position: sticky; top: 8px; margin: 0 8px; height: 400px; border-radius: 24px; background: #dce5ef; }
      .toolbar { position: fixed; inset: 12px 12px auto; height: 60px; background: #557799; }</style>
      <div class="panel"></div><div class="toolbar">Projects</div>`);
    await tab.evaluate(() => scrollTo({ top: 700, behavior: "instant" }));
    assert.equal((await tab.evaluate(findCornerIssues)).length, 1);
    assert.equal(await tab.evaluate(() => scrollY), 700);
    // Nested scrollers that move both ways go back too, whether the panel stays (stuck in both) or leaves.
    for (const [stuck, found] of [["position: sticky; top: 8px; left: 8px;", 1], ["position: relative; top: 8px; left: 8px;", 0]] as const) {
      await tab.setContent(`<style>html { scroll-behavior: smooth } body { margin: 0; width: 1200px; height: 2000px }
        .scroller { position: sticky; top: 0; left: 0; width: 390px; height: 600px; overflow: auto; scroll-behavior: smooth }
        .board { width: 3000px; height: 3000px }
        .panel { ${stuck} width: 374px; height: 400px; border-radius: 24px; background: #dce5ef; }
        .toolbar { position: fixed; left: 12px; top: 12px; width: 366px; height: 60px; background: #557799; }</style>
        <div class="scroller"><div class="board"><div class="panel"></div></div></div><div class="toolbar">Projects</div>`);
      const places = () => tab.evaluate(() => {
        const scroller = document.querySelector(".scroller")!;
        return [scrollX, scrollY, scroller.scrollLeft, scroller.scrollTop];
      });
      const at = found ? [90, 300, 200, 500] : [90, 300, 0, 0];
      await tab.evaluate(([x, y, left, top]) => {
        scrollTo({ left: x!, top: y!, behavior: "instant" });
        document.querySelector(".scroller")!.scrollTo({ left: left!, top: top!, behavior: "instant" });
      }, at);
      assert.deepEqual(await places(), at);
      assert.equal((await tab.evaluate(findCornerIssues)).length, found, stuck);
      assert.deepEqual(await places(), at);
    }
  } finally {
    await browser.close();
  }
});

test("corners-nest judges a fixed toolbar on a page with no doctype whose <body> scrolls by itself, where the document has no scrolling element", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  try {
    const tab = await browser.newPage({ viewport: { width: 390, height: 600 } });
    for (const [overflow, place, at, found] of [["auto", "position: sticky; top: 8px", 300, 1], ["auto", "position: relative; top: 8px", 0, 0], ["hidden", "position: relative; top: 8px", 0, 1]] as const) {
      await tab.setContent(`<style>html, body { height: 100%; margin: 0; overflow: ${overflow} }
        .long { height: 3000px }
        .panel { ${place}; margin: 0 8px; height: 400px; border-radius: 24px; background: #dce5ef; }
        .toolbar { position: fixed; inset: 12px 12px auto; height: 60px; background: #557799; }</style>
        <div class="long"><div class="panel"></div></div><div class="toolbar">Projects</div>`);
      await tab.evaluate((top) => document.body.scrollTo({ top, behavior: "instant" }), at);
      const places = () => tab.evaluate(() => [document.scrollingElement === null, scrollY, document.body.scrollTop]);
      assert.deepEqual(await places(), [true, 0, at]);
      assert.equal((await tab.evaluate(findCornerIssues)).length, found, `${overflow}, ${place}`);
      assert.deepEqual(await places(), [true, 0, at]);
    }
  } finally {
    await browser.close();
  }
});

test("corners-nest leaves out what is shown for a while over a panel, and judges a bar that stays by the panel, whatever is around it", async () => {
  const css = await styles(`
    .panel { position: absolute; inset: 8px; border-radius: 24px; background: #dce5ef; }
    .layer { position: fixed; inset: 12px auto auto 12px; width: 200px; height: 100px; margin: 0; padding: 0; border: 0; background: #557799; }
  `);
  const nest = async (name: string, body: string) => (await scan(name, page(body, `<style>${css}</style>`))).findings.filter((finding) => finding.rule === "corners-nest");
  for (const [name, layer] of [["menu", '<div class="layer" role="menu">Rename</div>'], ["tooltip", '<div class="layer" role="tooltip">Rename</div>'], ["dialog", '<dialog class="layer" open>Rename</dialog>'], ["output", '<output class="layer">Saved</output>']])
    assert.deepEqual(await nest(`layer-${name}`, `<div class="panel"></div>${layer}`), [], name);
  assert.equal((await nest("bar-in-live-page", '<main aria-live="polite"><div class="panel"></div><div class="layer">Projects</div></main>')).length, 1);
  assert.equal((await nest("log-stays", '<div class="panel"></div><div class="layer" role="log">Ana: hello</div>')).length, 1);
});

test("corners-nest finds a square header fixed on the corner of a rounded panel beside it", async () => {
  for (const position of ["fixed", "absolute"]) {
    const css = await styles(`
      .panel { position: ${position}; inset: 8px 8px auto; height: 200px; border-radius: 24px; background: #dce5ef; }
      .header { position: fixed; inset: 8px 8px auto; height: 60px; background: #557799; }
    `);
    const { findings } = await scan(`header-over-${position}`, page(`<h1>Projects</h1><div class="panel"></div><div class="header">Projects</div>`, `<style>${css}</style>`));
    assert.equal(findings.filter((finding) => finding.rule === "corners-nest").length, 1, position);
  }
  const long = async (name: string, inset: string) => {
    const css = await styles(`
      .panel { position: absolute; inset: 8px 8px auto; height: 3000px; border-radius: 24px; background: #dce5ef; }
      .header { position: fixed; inset: ${inset}; height: 60px; background: #557799; }
    `);
    const { findings } = await scan(name, page('<h1>Projects</h1><div class="panel"></div><div class="header">Projects</div>', `<style>${css}</style>`));
    return findings.filter((finding) => finding.rule === "corners-nest").length;
  };
  assert.equal(await long("header-on-corner-long", "8px 8px auto"), 1);
  assert.equal(await long("header-inside-corner-long", "12px 12px auto"), 0);
});

test("corners-nest compares a surface with the native window only when its radius is supplied", async () => {
  const css = await styles(`
    .window-panel { position: fixed; inset: 4px; border-radius: 8px; background: #557799; }
  `);
  const fixture = page(`<h1>Projects</h1><div id="window-panel" class="window-panel">Notes</div>`, `<style>${css}</style>`);
  const withoutWindow = (await scan("window-unspecified", fixture)).findings.filter((finding) => finding.rule === "corners-nest");
  assert.deepEqual(withoutWindow, []);
  const withWindow = (await scan("window-specified", fixture, { windowRadius: 32 })).findings.filter((finding) => finding.rule === "corners-nest");
  assert.equal(withWindow.length, 1);
  assert.match(withWindow[0]!.element, /#window-panel/);
  assert.match(withWindow[0]!.detail, /28px/);
  const asymmetric = page(`<h1>Projects</h1><div id="window-panel" class="window-panel">Notes</div>`, `<style>${css} .window-panel { border-radius: 8px 8px 28px 28px; }</style>`);
  const offsetWindow = await scan("window-offset", asymmetric, { windowRadius: 32, windowBounds: { x: 0, y: -40, width: 390, height: 884 } });
  assert.deepEqual(offsetWindow.findings.filter((finding) => finding.rule === "corners-nest"), []);
  const insetWindow = await scan("window-insets", asymmetric, { windowRadius: 32, windowInsets: { top: 40, right: 0, bottom: 0, left: 0 } });
  assert.deepEqual(insetWindow.findings.filter((finding) => finding.rule === "corners-nest"), []);
});

test("corners-nest uses native window bounds relative to the viewport", async () => {
  const css = await styles(`
    body { margin: 0; background: white; }
    .panel { position: fixed; inset: 8px; border-radius: 12px 12px 40px 40px; background: #557799; }
  `);
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
    try {
      await tab.setContent(`<style>${css}</style><div class="panel"></div>`);
      const bounds = { x: 0, y: -52, width: 390, height: 352 };
      const viewport = await tab.evaluate(findCornerIssues, { windowRadius: 48 });
      assert.match(viewport[0]!.detail, /top left/, `${engine.name()}: a viewport edge alone invents top corners`);
      assert.deepEqual(await tab.evaluate(findCornerIssues, { windowRadius: 48, windowBounds: bounds }), [], `${engine.name()}: the native top is outside the viewport`);
      await assert.rejects(tab.evaluate(findCornerIssues, { windowRadius: 48, windowBounds: { ...bounds, width: 300 } }), /native window bounds must contain the viewport/);
      await tab.locator(".panel").evaluate((el) => { el.style.borderBottomRightRadius = "12px"; });
      const bottom = await tab.evaluate(findCornerIssues, { windowRadius: 48, windowBounds: bounds });
      assert.equal(bottom.length, 1);
      assert.match(bottom[0]!.detail, /bottom right/);
      assert.doesNotMatch(bottom[0]!.detail, /top/);
      await tab.locator(".panel").evaluate((el) => {
        el.style.borderBottomRightRadius = "40px";
        el.style.borderBottomLeftRadius = "12px";
      });
      assert.deepEqual(await tab.evaluate(findCornerIssues, { windowRadius: 48, windowBounds: { x: -52, y: -52, width: 442, height: 352 } }), [], `${engine.name()}: the native left is outside the viewport`);
      await tab.setContent('<style>html, body { margin: 0; width: 100%; height: 100%; box-sizing: border-box; } body { background: white; }</style>');
      assert.deepEqual(await tab.evaluate(findCornerIssues, { windowRadius: 48 }), [], `${engine.name()}: the native window clips a full-bleed background`);
      await tab.locator("body").evaluate((el) => { el.style.border = "2px solid #557799"; });
      assert.match((await tab.evaluate(findCornerIssues, { windowRadius: 48 }))[0]!.detail, /bottom right/, `${engine.name()}: a full-bleed square border still shows`);
      await tab.locator("body").evaluate((el) => { el.style.background = "transparent"; el.style.border = "0"; });
      await tab.locator("html").evaluate((el) => { el.style.background = "white"; el.style.border = "2px solid #557799"; });
      assert.match((await tab.evaluate(findCornerIssues, { windowRadius: 48 }))[0]!.element, /^html/, `${engine.name()}: the document root is a painted surface too`);
    } finally {
      await browser.close();
    }
  }
});

test("corners-nest resolves native window insets at each viewport size", async () => {
  const css = await styles(`
    body { margin: 0; background: white; }
    .panel { position: fixed; inset: 8px; border-radius: 12px 12px 40px 40px; background: #557799; }
  `);
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage();
  try {
    for (const [width, height] of [[390, 300], [1440, 900]] as const) {
      await tab.setViewportSize({ width, height });
      await tab.setContent(`<style>${css}</style><div class="panel"></div>`);
      const options = { windowRadius: 48, windowInsets: { top: 52, right: 0, bottom: 0, left: 0 } };
      assert.deepEqual(await tab.evaluate(findCornerIssues, options), [], `${width}x${height}`);
      await tab.locator(".panel").evaluate((el) => { el.style.borderBottomRightRadius = "12px"; });
      assert.match((await tab.evaluate(findCornerIssues, options))[0]!.detail, /bottom right/);
      const insets = { top: 13, right: 7, bottom: 5, left: 3 };
      const windowBounds = { x: -insets.left, y: -insets.top, width: width + insets.left + insets.right, height: height + insets.top + insets.bottom };
      const insetIssues = await tab.evaluate(findCornerIssues, { windowRadius: 48, windowInsets: insets });
      const boundIssues = await tab.evaluate(findCornerIssues, { windowRadius: 48, windowBounds });
      assert.ok(insetIssues.length > 0);
      assert.deepEqual(insetIssues.map(({ element, detail }) => ({ element, detail })), boundIssues.map(({ element, detail }) => ({ element, detail })));
    }
  } finally {
    await browser.close();
  }
});

test("corners-nest reads a root corner painted by an inverse squircle cutout", async () => {
  const hole = (radius: number, round = false) => {
    const r = radius;
    const w = 374;
    const h = 284;
    const edge = round
      ? `M 0 ${r} A ${r} ${r} 0 0 1 ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h - r} Z`
      : contour(w, h, r);
    return `path(evenodd, "M 0 0 H ${w} V ${h} H 0 Z ${edge}")`;
  };
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
    await bindCapture(tab);
    try {
      await tab.setContent(`<style>
        body { margin: 0; background: white; }
        .panel { position: fixed; inset: 8px; background: #557799; }
        .cutout { position: absolute; inset: 0; background: white; pointer-events: none; --sq-tl: 40px; --sq-tr: 40px; --sq-br: 40px; --sq-bl: 40px; }
      </style><main class="panel"><div class="cutout" aria-hidden="true"></div></main>`);
      const bounds = { x: 0, y: -52, width: 390, height: 352 };
      await tab.locator(".cutout").evaluate((el, path) => { el.style.clipPath = path; }, hole(40));
      const before = await tab.locator(".panel, .cutout").evaluateAll((els) => els.map((el) => el.getAttribute("style")));
      assert.deepEqual(await tab.evaluate(findCornerIssues, { windowRadius: 48, windowBounds: bounds }), [], `${engine.name()}: the cutout supplies the visible corners`);
      assert.deepEqual(await tab.locator(".panel, .cutout").evaluateAll((els) => els.map((el) => el.getAttribute("style"))), before);
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()}: an inverse layer is not itself a rounded surface`);
      for (const radius of [32, 36, 44]) {
        await tab.locator(".cutout").evaluate((el, path) => { el.style.clipPath = path; }, hole(radius));
        assert.notDeepEqual(await tab.evaluate(findCornerIssues, { windowRadius: 48, windowBounds: bounds }), [], `${engine.name()}: a ${radius}px cutout cannot claim to be 40px`);
      }
      await tab.locator(".cutout").evaluate((el, path) => { el.style.clipPath = path; }, hole(40));
      await tab.locator(".panel").evaluate((el) => {
        const wrapper = document.createElement("div");
        wrapper.style.cssText = "position:absolute;inset:0";
        el.prepend(wrapper);
      });
      assert.deepEqual(await tab.evaluate(findCornerIssues, { windowRadius: 48, windowBounds: bounds }), [], `${engine.name()}: a transparent wrapper does not hide the cutout`);
      await tab.locator(".cutout").evaluate((el, path) => {
        el.style.clipPath = path;
        for (const corner of ["tl", "tr", "br", "bl"]) el.style.setProperty(`--sq-${corner}`, "12px");
      }, hole(12));
      const mismatch = await tab.evaluate(findCornerIssues, { windowRadius: 48, windowBounds: bounds });
      assert.ok(mismatch.some((issue) => /bottom right/.test(issue.detail)), `${engine.name()}: a smaller cutout does not nest`);
      await tab.locator(".cutout").evaluate((el, path) => {
        el.style.clipPath = path;
        for (const corner of ["tl", "tr", "br", "bl"]) el.style.setProperty(`--sq-${corner}`, "40px");
      }, hole(40, true));
      assert.notDeepEqual(await tab.evaluate(findCornerIssues, { windowRadius: 48, windowBounds: bounds }), [], `${engine.name()}: a circular cutout is not a squircle`);
      await tab.locator(".cutout").evaluate((el, path) => {
        el.style.clipPath = path;
        el.style.background = "transparent";
      }, hole(40));
      assert.notDeepEqual(await tab.evaluate(findCornerIssues, { windowRadius: 48, windowBounds: bounds }), [], `${engine.name()}: a transparent cutout does not cover the square`);
      await tab.locator(".cutout").evaluate((el) => { el.style.background = "#557799"; });
      assert.notDeepEqual(await tab.evaluate(findCornerIssues, { windowRadius: 48, windowBounds: bounds }), [], `${engine.name()}: a cutout the same color as the panel does not cover the square`);
    } finally {
      await browser.close();
    }
  }
});

test("corners-nest reports when cross-origin image pixels cannot be inspected", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
    try {
      const image = await tab.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 40;
        const pen = canvas.getContext("2d")!;
        pen.fillStyle = "#789";
        pen.fillRect(0, 0, 40, 40);
        return canvas.toDataURL().split(",")[1]!;
      });
      await tab.route("https://images.invalid/picture.png", (route) => route.fulfill({
        status: 200, contentType: "image/png", body: Buffer.from(image, "base64"),
      }));
      await tab.setContent(`<div style="position:relative;width:160px;height:120px;background:#345;border-radius:24px;corner-shape:squircle">
        <img alt="" src="https://images.invalid/picture.png" style="position:absolute;inset:4px;width:152px;height:112px">
      </div>`);
      await tab.locator("img").evaluate((el) => el.decode());
      assert.match((await tab.evaluate(findCornerIssues))[0]!.detail, /cannot inspect.*CORS/);
      await tab.locator("img").evaluate((el) => { el.style.objectFit = "contain"; });
      assert.deepEqual(await tab.evaluate(findCornerIssues), [], `${engine.name()}: letterboxing does not need image pixels`);
      await tab.locator("img").evaluate((el) => { el.style.border = "1px solid red"; });
      assert.match((await tab.evaluate(findCornerIssues))[0]!.detail, /expected 20px/);
    } finally {
      await browser.close();
    }
  }
});

test("squircle-paint finds a descendant's square fill beyond a squircle, but passes the clipped surface", async () => {
  const css = await styles(`
    body { background: linear-gradient(110deg, #f8f3e7, #dce8f4); }
    .surface { position: relative; width: 220px; height: 140px; border-radius: 32px; background: #557799; }
    .broken { clip-path: none !important; }
    .square-clip { clip-path: inset(0) !important; }
    .sound { overflow: hidden; }
    .fill { position: absolute; inset: 0; background: #cc6655; }
  `);
  const fixture = (broken: boolean) => page(
    `<h1>Projects</h1><div id="surface" class="surface${broken ? " broken" : " sound"}"><div class="fill"></div></div>`,
    `<style>${css}</style>`,
  );
  const leaked = (await scan("paint-broken", fixture(true))).findings.filter((finding) => finding.rule === "squircle-paint");
  assert.equal(leaked.length, 1);
  assert.match(leaked[0]!.element, /#surface/);
  assert.match(leaked[0]!.detail, /corner/i);
  const clipped = (await scan("paint-clipped", fixture(false))).findings.filter((finding) => finding.rule === "squircle-paint");
  assert.deepEqual(clipped, []);
});

test("a page's paint scan split into slices of one surface finds what the whole scan finds, each finding in its own tab", async () => {
  const surface = '<div class="surface"><div class="fill"></div></div>';
  const page = readFileSync(join(fixtures, "squircle-paint-fail.html"), "utf8").replace(surface, `${surface}<div style="height: 16px"></div>${surface}`);
  const folder = site("paint-sliced", { "paint.html": page });
  const options = { targets: [folder], sizes: [[390, 844]] as [number, number][], themes: ["light"], axe: false as const, measured: false, chromium, log: quiet };
  const whole = await check({ ...options, out: dir("paint-whole") });
  const sliced = await check({ ...options, paintSlice: 1, out: dir("paint-slices") });
  const paint = (report: typeof whole) => report.findings.filter((finding) => finding.rule === "squircle-paint").map((finding) => [finding.element, finding.detail]).sort();
  assert.equal(page.split('class="surface"').length - 1, 2);
  assert.equal(paint(whole).length, 2);
  assert.deepEqual(paint(sliced), paint(whole));
});

test("a page whose paint capture fails fails the run, naming the rule, the surface, the size and the theme", async () => {
  const folder = site("corner-capture-fails", { "paint.html": readFileSync(join(fixtures, "squircle-paint-fail.html"), "utf8") });
  const failing = {
    ...chromium,
    name: () => "chromium",
    launch: async (launchOptions?: Parameters<typeof chromium.launch>[0]) => {
      const browser = await launchBrowser(chromium, launchOptions);
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (...args: Parameters<typeof newContext>) => {
        const context = await newContext(...args);
        const newCDPSession = context.newCDPSession.bind(context);
        context.newCDPSession = async (tab) => {
          const session = await newCDPSession(tab);
          const send = session.send.bind(session);
          session.send = ((method: string, params?: unknown) => method === "Page.captureScreenshot"
            ? Promise.reject(new Error("Timeout 10000ms exceeded"))
            : send(method as never, params as never)) as typeof session.send;
          return session;
        };
        return context;
      };
      return browser;
    },
  } as unknown as typeof chromium;
  const result = await check({ targets: [folder], sizes: [[390, 844]], themes: ["light"], axe: false, measured: false, chromium: failing, log: quiet, out: dir("corner-capture-fails") });
  const found = result.findings.filter((finding) => finding.page === "/paint.html" && finding.rule === "squircle-paint");
  assert.equal(found.length, 1);
  assert.match(found[0]!.detail, /could not run at 390×844 light: .*squircle-paint could not capture \S+: Timeout 10000ms exceeded/);
});

test("squircle-paint fails by name, fast, when a capture cannot be taken", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 400 } });
  try {
    await tab.exposeFunction("__ouroPaintCapture", () => Promise.reject(new Error("Timeout 10000ms exceeded")));
    await tab.setContent(readFileSync(join(fixtures, "squircle-paint-fail.html"), "utf8"));
    const started = Date.now();
    await assert.rejects(tab.evaluate(findSquirclePaint), /squircle-paint could not capture \S+: Timeout 10000ms exceeded/);
    assert.ok(Date.now() - started < 5000);
  } finally {
    await browser.close();
  }
});

test("squircle-paint fails by name, and quickly, in a tab that never runs an animation frame", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  try {
    const found: string[][] = [];
    for (const frames of [true, false]) {
      const tab = await browser.newPage({ viewport: { width: 390, height: 400 } });
      await bindCapture(tab);
      await tab.setContent(readFileSync(join(fixtures, "squircle-paint-fail.html"), "utf8"));
      if (!frames) await tab.evaluate(() => { window.requestAnimationFrame = () => 0; });
      const started = Date.now();
      if (frames) found.push((await tab.evaluate(findSquirclePaint)).map((issue) => issue.element));
      else {
        await assert.rejects(tab.evaluate(findSquirclePaint), /squircle-paint: no frame painted in 5 s/);
        assert.ok(Date.now() - started < 20_000);
      }
      await tab.close();
    }
    assert.ok(found[0]!.length > 0);
  } finally {
    await browser.close();
  }
});

test("corners-nest reads all four corners, geometric siblings, clipping, and both squircle shapes", async () => {
  const css = await styles(`
    body { margin: 0; background: white; }
    .area { position: relative; width: 240px; height: 180px; }
    .shell { position: absolute; inset: 0; overflow: hidden; border-radius: 32px; background: #dce5ef; }
    .panel { position: absolute; inset: 4px; border-radius: 28px; background: #557799; }
    .paint { position: absolute; inset: 0; background: #557799; }
    .round { corner-shape: round !important; }
  `);
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 400 } });
  try {
    for (const [property, name] of [
      ["border-top-left-radius", "top left"],
      ["border-top-right-radius", "top right"],
      ["border-bottom-right-radius", "bottom right"],
      ["border-bottom-left-radius", "bottom left"],
    ]) {
      await tab.setContent(`<style>${css}</style><div class="area"><div id="shell" class="shell"></div><div id="panel" class="panel" style="${property}:8px"></div></div>`);
      const found = await tab.evaluate(findCornerIssues, {});
      assert.equal(found.length, 1, name);
      assert.match(found[0]!.element, /#panel.*#shell/);
      assert.match(found[0]!.detail, new RegExp(name));
    }
    await tab.setContent(`<style>${css}</style><div class="area"><div id="shell" class="shell"></div><div id="panel" class="panel round"></div></div>`);
    const round = await tab.evaluate(findCornerIssues, {});
    assert.equal(round.length, 1);
    assert.match(round[0]!.detail, /both corners must be squircles/);
    await tab.setContent(`<style>${css}</style><div class="area"><div id="shell" class="shell"></div><div id="panel" class="panel"></div></div>`);
    assert.deepEqual(await tab.evaluate(findCornerIssues, {}), []);
    await tab.setContent(`<style>${css}</style><div class="area"><div id="shell" class="shell"></div><div id="panel" class="panel" style="border-radius:0;border:1px solid #224466"></div></div>`);
    const square = await tab.evaluate(findCornerIssues, {});
    assert.equal(square.length, 1, "a square bordered card near a pane's corners");
    assert.match(square[0]!.detail, /0px, expected 28px/);
    await tab.setContent(`<style>${css}</style><div class="area"><div id="shell" class="shell"><div class="paint"></div></div></div>`);
    assert.deepEqual(await tab.evaluate(findCornerIssues, {}), [], "a fill clipped to the outer surface is not a second corner");
    await tab.setContent(`<style>${css} body { position: fixed; inset: 4px; border-radius: 8px; background: #557799; corner-shape: squircle; }</style><body></body>`);
    const root = await tab.evaluate(findCornerIssues, { windowRadius: 32 });
    assert.equal(root.length, 1, "the native window also judges a rounded body");
    assert.match(root[0]!.element, /body.*native window/);
  } finally {
    await browser.close();
  }
});

async function bindCapture(tab: Page) {
  await tab.exposeBinding("__ouroPaintCapture", async ({ page: current }, clip: PaintClip) =>
    (await current.screenshot({ clip, scale: "device", animations: "disabled", caret: "initial" })).toString("base64"),
  );
}

test("squircle-paint finds a square fill just inside a small transparent surface's border", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    try {
      for (const density of [1, 2]) {
        const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor: density });
        await bindCapture(tab);
        await tab.setContent(`<style>
          body { margin: 0; background: #f8f8fc; }
          #surface { position: absolute; left: 40px; top: 40px; width: 178px; height: 120px; box-sizing: border-box;
            padding: 0; border: 1px solid transparent; background: transparent; border-radius: 18px; corner-shape: squircle;
            --sq-tl: 18px; --sq-tr: 18px; --sq-br: 18px; --sq-bl: 18px; }
          #fill { position: absolute; inset: 0; background: #c43; }
        </style><button id="surface"><span id="fill"></span></button>`);
        for (const color of ["#c43", "#f5f5f9"]) {
          await tab.locator("#fill").evaluate((fill, value) => { fill.style.background = value; }, color);
          assert.match((await tab.evaluate(findSquirclePaint))[0]?.element ?? "", /#surface/, `${engine.name()} ${density}x: ${color} square fill`);
          await tab.locator("#surface").evaluate((surface, path) => {
            if (CSS.supports("corner-shape", "squircle")) surface.style.overflow = "hidden";
            else surface.style.clipPath = `path("${path}")`;
          }, contour(178, 120, 18));
          assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()} ${density}x: ${color} clipped fill`);
          await tab.locator("#surface").evaluate((surface) => { surface.style.overflow = "visible"; surface.style.clipPath = "none"; });
        }
        await tab.locator("#fill").evaluate((fill) => fill.remove());
        assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()} ${density}x: empty surface`);
        await tab.close();
      }
    } finally {
      await browser.close();
    }
  }
});

test("squircle-paint judges a squircle on the browser's snapped box at every density and fractional offset", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    try {
      // The model is Chromium's snap and the check runs only in Chromium. WebKit snaps to device pixels (Linux WebKit fails at 3x), so 1x and 2x here are not proof it holds there; if the check ever runs in WebKit, the model must change.
      for (const density of engine === webkit ? [1, 2] : [1, 2, 3]) {
        const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor: density });
        await bindCapture(tab);
        await tab.setContent(`<style>
          body { margin: 0; background: #f8f8fc; }
          #surface { position: absolute; width: 160px; height: 100px; isolation: isolate; overflow: hidden; border-radius: 25.2px;
            corner-shape: squircle; --sq-tl: 25.2px; --sq-tr: 25.2px; --sq-br: 25.2px; --sq-bl: 25.2px; }
          #fill { position: absolute; inset: 0; background: linear-gradient(#724, #412); }
          #ring { position: absolute; inset: 0; z-index: 1; border-radius: inherit; corner-shape: squircle;
            box-shadow: inset 0 0 0 3px #44c, inset 0 0 0 4px #fff; }
        </style><div id="surface"><div id="fill"></div><span id="ring"></span></div>`);
        for (const x of [.25, .5, .65625, .75]) {
          for (const y of [.25, .5, .65625, .75]) {
            await tab.locator("#surface").evaluate((surface, [left, top]) => {
              surface.style.left = `${40 + left}px`;
              surface.style.top = `${40 + top}px`;
              surface.style.overflow = "hidden";
              document.getElementById("ring")!.style.borderRadius = "inherit";
            }, [x, y]);
            assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()} ${density}x at ${x},${y}: correct radius`);
            await tab.locator("#surface").evaluate((surface) => {
              surface.style.overflow = "visible";
              document.getElementById("ring")!.style.borderRadius = "12px";
            });
            assert.notDeepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()} ${density}x at ${x},${y}: wrong radius`);
          }
        }
        await tab.close();
      }
    } finally {
      await browser.close();
    }
  }
});

test("squircle-paint detects a square sibling over a clipped small surface", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
  await bindCapture(tab);
  try {
    await tab.setContent(`<style>
      body { margin: 0; background: #f8f8fc; }
      .stage { position: absolute; left: 40px; top: 40px; width: 178px; height: 120px; }
      #surface { position: absolute; inset: 0; border-radius: 18px; corner-shape: squircle; overflow: hidden; background: #def; }
      #fill { position: absolute; inset: 1px; background: #c43; }
    </style><div class="stage"><div id="surface"></div><div id="fill"></div></div>`);
    assert.match((await tab.evaluate(findSquirclePaint))[0]?.element ?? "", /#surface/);
    await tab.locator("#fill").evaluate((fill) => fill.remove());
    assert.deepEqual(await tab.evaluate(findSquirclePaint), []);
  } finally {
    await browser.close();
  }
});

test("squircle-paint detects positioned descendant paint that escapes an overflow clip", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
  await bindCapture(tab);
  try {
    for (const position of ["fixed", "absolute"]) {
      await tab.setContent(`<style>
        body { margin: 0; background: #f8f8fc; }
        .stage { position: absolute; left: 40px; top: 40px; width: 178px; height: 120px; }
        #surface { width: 178px; height: 120px; border-radius: 18px; corner-shape: squircle; overflow: hidden; background: #def; }
        #fill { position: ${position}; ${position === "fixed" ? "left: 41px; top: 41px; width: 176px; height: 118px" : "inset: 1px"}; background: #c43; }
      </style><div class="stage"><div id="surface"><div id="fill"></div></div></div>`);
      assert.match((await tab.evaluate(findSquirclePaint))[0]?.element ?? "", /#surface/, position);
      await tab.locator("#fill").evaluate((fill) => fill.remove());
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], position);
    }
  } finally {
    await browser.close();
  }
});

test("squircle-paint finds fixed paint that escapes through a query container", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
  await bindCapture(tab);
  try {
    await tab.setContent(`<style>
      body { margin: 0; background: #f8f8fc; }
      #surface { position: absolute; left: 40px; top: 40px; width: 178px; height: 120px;
        border-radius: 18px; corner-shape: squircle; overflow: hidden; background: #def; }
      #container { container-type: size; width: 100%; height: 100%; }
      #fill { position: fixed; left: 41px; top: 41px; width: 176px; height: 118px; background: #c43; }
    </style><div id="surface"><div id="container"><div id="fill"></div></div></div>`);
    assert.match((await tab.evaluate(findSquirclePaint))[0]?.element ?? "", /#surface/);
  } finally {
    await browser.close();
  }
});

test("squircle-paint separates a window bar's clipped corner and wrapped code from square paint", async () => {
  const css = await styles(`
    body { margin: 0; background: #09090b; color: #eee; font: 16px/24px sans-serif; }
    .window { position: absolute; top: 40.40625px; left: 16px; width: 360px; height: 150px; border: 1px solid #444;
      border-radius: 20px; background: #18181b; }
    .bar { position: relative; height: 44px; border-bottom: 1px solid #444; border-radius: 19px 19px 0 0; background: #27272a; }
    .copy { position: absolute; top: 220.40625px; left: 16px; width: 300px; }
    code { border-radius: 2px; background: #27272a; padding: .1em .3em; font: 14px/24px monospace; overflow-wrap: anywhere; }
  `);
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  await bindCapture(tab);
  try {
    await tab.setContent(`<style>${css}</style><div class="window"><div class="bar">Example</div></div><p class="copy">An example <code>node tools/sample/inspect.ts check-an-example</code> in a line.</p>`);
    assert.deepEqual(await tab.evaluate(findSquirclePaint), []);
    await tab.locator(".bar").evaluate((bar) => { bar.insertAdjacentHTML("beforeend", '<span style="position:absolute;inset:0;background:#c65"></span>'); });
    assert.ok((await tab.evaluate(findSquirclePaint)).some((issue) => /bar/.test(issue.element)));
  } finally {
    await browser.close();
  }
});

test("squircle-paint measures fills, borders, outlines, shadows and pseudo-elements on the actual background", async () => {
  const css = await styles(`
    body { margin: 0; background: linear-gradient(110deg, #f8f3e7, #dce8f4); }
    .surface { position: absolute; left: 60px; top: 60px; width: 200px; height: 140px; border-radius: 32px; background: #557799; }
    .layer { position: absolute; inset: 0; }
    .fill .layer { background: #cc6655; }
    .border .layer { border: 6px solid #cc6655; }
    .outline .layer { outline: 6px solid #cc6655; }
    .shadow .layer { box-shadow: 0 0 0 6px #cc6655; }
    .pseudo::before { content: ""; position: absolute; inset: 0; background: #cc6655; }
    .clipped { overflow: hidden; }
    .soft { box-shadow: 0 5px 16px #18202980; outline: 3px solid #182029; }
  `);
  const browser = await launchBrowser(chromium, { headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 300 }, deviceScaleFactor: 2 });
  const tab = await context.newPage();
  await bindCapture(tab);
  try {
    for (const name of ["fill", "border", "outline", "shadow", "pseudo"]) {
      await tab.setContent(`<style>${css}</style><div id="surface" class="surface ${name}" style="color: navy"><div class="layer"></div></div>`);
      const before = await tab.locator("#surface").getAttribute("style");
      const found = await tab.evaluate(findSquirclePaint);
      assert.deepEqual(found.map((issue) => issue.rule), ["squircle-paint"], name);
      assert.equal(await tab.locator("#surface").getAttribute("style"), before, `${name}: restores inline styles`);
    }
    for (const name of ["clipped fill", "soft", ""]) {
      await tab.setContent(`<style>${css}</style><div id="surface" class="surface ${name}"><div class="layer"></div></div>`);
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], name || "plain squircle");
      assert.equal(await tab.locator("#surface").getAttribute("style"), null, `${name}: removes temporary styles`);
    }
    await tab.setContent(`<style>${css}</style><div id="surface" class="surface fill"><div class="layer"></div></div><div style="position:absolute;inset:0;background:#eee"></div>`);
    assert.deepEqual(await tab.evaluate(findSquirclePaint), [], "a fully obscured surface");
  } finally {
    await browser.close();
  }
});

test("squircle-paint passes a clipped surface at fractional layout coordinates", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const tab = await context.newPage();
  await bindCapture(tab);
  try {
    await tab.setContent(readFileSync(join(fixtures, "squircle-paint-pass.html"), "utf8"));
    assert.deepEqual(await tab.evaluate(findSquirclePaint), []);
  } finally {
    await browser.close();
  }
});

test("squircle-paint keeps a scaled fill clipped at a fractional corner", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor: 2 });
  await bindCapture(tab);
  try {
    await tab.setContent(`<style>
      body { margin: 0; background: #f8f8fc; }
      #surface { position: absolute; left: 16px; top: 80.5px; width: 120px; height: 80px; display: flex;
        align-items: center; justify-content: center; overflow: hidden; border-radius: 25.2px;
        corner-shape: squircle; background: rgba(245, 245, 247, .5); }
      #scaled { position: relative; width: 360px; height: 240px; flex: none; scale: .3333; }
      #fill { position: absolute; left: 15px; bottom: 0; width: 90px; height: 3px; background: #f1f1f5; }
    </style><div id="surface"><div id="scaled"><div id="fill"></div></div></div>`);
    for (const height of ["3px", "4.5px"]) {
      await tab.locator("#fill").evaluate((fill, value) => { fill.style.height = value; }, height);
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], height);
      await tab.locator("#surface").evaluate((surface) => { surface.style.overflow = "visible"; });
      assert.match((await tab.evaluate(findSquirclePaint))[0]?.element ?? "", /#surface/, height);
      await tab.locator("#surface").evaluate((surface) => { surface.style.overflow = "hidden"; });
    }
  } finally {
    await browser.close();
  }
});

test("squircle-paint keeps a fixed descendant inside a transformed clipping surface", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor: 2 });
  await bindCapture(tab);
  try {
    await tab.setContent(`<style>
      body { margin: 0; background: #f8f8fc; }
      #surface { position: absolute; left: 16px; top: 80.5px; width: 120px; height: 80px; display: flex;
        align-items: center; justify-content: center; overflow: hidden; border-radius: 25.2px;
        corner-shape: squircle; background: rgba(245, 245, 247, .5); }
      #scaled { display: flex; align-items: safe center; justify-content: center; box-sizing: border-box;
        width: 360px; height: 240px; padding: 16px; flex: none; scale: .3333; }
      #content { align-self: flex-start; width: 100%; height: 245px; background: repeating-linear-gradient(45deg, #edb547 0 3px, #394b25 3px 4px); }
      #hidden { position: fixed; width: 1px; height: 1px; clip-path: inset(50%); }
    </style><div id="surface"><div id="scaled"><div id="content"></div><input id="hidden"></div></div>`);
    assert.deepEqual(await tab.evaluate(findSquirclePaint), []);
  } finally {
    await browser.close();
  }
});

// ThemePicker's chosen look: an unpainted button whose tile has its box and native squircle, a ring layer 4px out whose
// radius is the tile's plus 4px, and a paper gap 2px out. Each layer is a squircle of its own that nests with the tile.
function nestedLayers({ ring = true, squareRing = false } = {}) {
  return `<style>
    body { margin: 0; background: rgb(245, 239, 224); }
    button { position: absolute; left: 154px; top: 86.6px; width: 133.55px; height: 40px; margin: 0; padding: 0; border: 0;
      background: transparent; border-radius: 9.6px; corner-shape: squircle; isolation: isolate; }
    button::before { content: ""; position: absolute; inset: -2px; z-index: -10; border-radius: 11.6px; corner-shape: squircle;
      background: rgb(245, 239, 224); }
    .ring { position: absolute; inset: -4px; pointer-events: none; border: 2px solid rgb(31, 36, 28);
      border-radius: ${squareRing ? 0 : 13.6}px; corner-shape: squircle; }
    .tile { position: relative; isolation: isolate; box-sizing: border-box; display: flex; align-items: center; width: 100%;
      height: 100%; padding: 0 12px; border: 1px solid rgb(203, 214, 196); border-radius: 9.6px; corner-shape: squircle;
      background: rgb(245, 239, 224); font: 600 20px serif; color: rgb(31, 36, 28); }
  </style><button aria-selected="true">${ring ? '<span class="ring"></span>' : ""}<span class="tile">Ouroboros</span></button>`;
}

test("squircle-paint passes layers that nest with a native squircle and judges each as its own surface", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  try {
    for (const density of [1, 2]) {
      const tab = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: density });
      await bindCapture(tab);
      for (const ring of [true, false]) {
        await tab.setContent(nestedLayers({ ring }));
        assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `ring ${ring} at ${density}x`);
      }
      await tab.setContent(nestedLayers({ squareRing: true }));
      const found = await tab.evaluate(findSquirclePaint);
      assert.deepEqual(found.map((issue) => issue.rule), ["squircle-paint"], `square ring at ${density}x`);
      await tab.close();
    }
  } finally {
    await browser.close();
  }
});

test("squircle-paint compares restored native antialiasing with the surface alone", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  try {
    for (const ownPaint of [true, false]) {
      const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
      await tab.setContent(`<style>
        body { margin: 0; background: #000; }
        #surface { position: absolute; left: 40px; top: 40px; width: 160px; height: 120px;
          background: #030303; border-radius: 28px; corner-shape: squircle; }
      </style><div id="surface"></div>`);
      let frames = 0;
      await tab.exposeBinding("__ouroPaintCapture", async ({ page: current }, clip: PaintClip) => {
        const state = await current.locator("#surface").evaluate((surface) => ({
          solo: surface.hasAttribute("data-ouro-paint-solo"),
          masked: Boolean(surface.style.clipPath) || surface.style.opacity === "0",
        }));
        const twoPixels = state.solo || (!state.masked && ++frames % 2 === 0);
        return current.evaluate(({ bounds, visible, pair }) => {
          const canvas = document.createElement("canvas");
          canvas.width = bounds.width;
          canvas.height = bounds.height;
          const context = canvas.getContext("2d")!;
          context.fillStyle = "#000";
          context.fillRect(0, 0, canvas.width, canvas.height);
          if (visible) {
            context.fillStyle = "#030303";
            context.fillRect(41 - bounds.x, 41 - bounds.y, pair ? 2 : 1, 1);
          }
          return canvas.toDataURL("image/png");
        }, { bounds: clip, visible: !state.masked && (!state.solo || ownPaint), pair: twoPixels });
      });
      if (ownPaint) assert.deepEqual(await tab.evaluate(findSquirclePaint), []);
      else await assert.rejects(tab.evaluate(findSquirclePaint), /could not capture a stable corner/);
      await tab.close();
    }
  } finally {
    await browser.close();
  }
});

test("squircle-paint separates a matching native surface's edge from the shadow behind it", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await bindCapture(tab);
  try {
    await tab.setContent(`<style>
      body { margin: 0; background: #f8f8fc; }
      #surface { position: absolute; left: 20px; top: 399.546875px; width: 72.921875px; height: 44px;
        border-radius: 14.4px; corner-shape: squircle; box-shadow: 0 0 0 1px #f8f8fc, 0 0 0 4px #1d1d1f; }
      #fill { position: absolute; inset: 0; box-sizing: border-box; border: 1px solid #e3e3e8;
        border-radius: inherit; corner-shape: inherit; background: #fffaf3; }
      #fill.leaking::before { content: ""; position: absolute; inset: 0; background: inherit; }
    </style><div id="surface"><div id="fill" style="background-color:#fffaf3 !important"></div></div>`);
    const before = await tab.locator("#fill").getAttribute("style");
    assert.deepEqual(await tab.evaluate(findSquirclePaint), [], "matching curves");
    assert.equal(await tab.locator("#fill").getAttribute("style"), before, "restores important inline paint");
    await tab.locator("#fill").evaluate((fill) => {
      fill.insertAdjacentHTML("beforeend", '<span style="position:absolute;inset:0;background:#f8f8fc"></span>');
    });
    assert.ok((await tab.evaluate(findSquirclePaint)).some((issue) => /#surface/.test(issue.element)), "square paint matching the background still hides the shadow");
    await tab.locator("#fill span").evaluate((fill) => fill.remove());
    await tab.locator("#fill").evaluate((fill) => {
      fill.insertAdjacentHTML("beforeend", '<span style="position:absolute;inset:0;background:inherit"></span>');
    });
    assert.ok((await tab.evaluate(findSquirclePaint)).some((issue) => /#surface/.test(issue.element)), "inherited square descendant paint");
    await tab.locator("#fill span").evaluate((fill) => fill.remove());
    await tab.locator("#fill").evaluate((fill) => { fill.classList.add("leaking"); });
    assert.ok((await tab.evaluate(findSquirclePaint)).some((issue) => /#surface/.test(issue.element)), "inherited square pseudo-element paint");
    await tab.locator("#fill").evaluate((fill) => { fill.classList.remove("leaking"); });
    await tab.locator("#fill").evaluate((fill) => {
      fill.style.border = "0";
      fill.style.borderRadius = "0";
      fill.style.setProperty("background-color", "#c43", "important");
    });
    assert.match((await tab.evaluate(findSquirclePaint))[0]?.element ?? "", /#surface/, "square fill");
  } finally {
    await browser.close();
  }
});

test("squircle-paint distinguishes a matching pseudo shadow from square corner paint", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor: 2 });
  await bindCapture(tab);
  try {
    await tab.setContent(`<style>
      body { margin: 0; background: #f5f5f7; }
      #surface { position: absolute; left: 96px; top: 101.609375px; width: 78px; height: 40px;
        border-radius: 16px; corner-shape: squircle; background: white; }
      #surface::before { content: ""; position: absolute; inset: 0; border-radius: inherit;
        corner-shape: inherit; box-shadow: 0 1px 2px #0006, 0 2px 6px #0004; }
      #surface.rounded-fill::before { background: #e8eef3; }
      #surface.square::before { border-radius: 0; box-shadow: 0 0 0 6px #c43; }
      #surface.fill::after { content: ""; position: absolute; inset: 0; background: #c43; }
      #surface.important::after { content: ""; position: absolute; inset: 0; background: #c43; opacity: 1 !important; }
      #surface.camouflage::after { content: ""; position: absolute; left: -4px; top: -4px;
        width: 16px; height: 12px; background: #f5f5f7; }
      #surface.clipped { overflow: clip; overflow-clip-margin: 6px; }
    </style><div id="surface"></div>`);
    assert.deepEqual(await tab.evaluate(findSquirclePaint), [], "a shadow following the native curve");
    await tab.locator("#surface").evaluate((surface) => { surface.className = "clipped"; });
    assert.deepEqual(await tab.evaluate(findSquirclePaint), [], "a shadow clipped with an expanded margin");
    await tab.locator("#surface").evaluate((surface) => { surface.className = "rounded-fill"; });
    assert.deepEqual(await tab.evaluate(findSquirclePaint), [], "a matching native fill and shadow");
    for (const kind of ["square", "fill", "important", "camouflage", "clipped fill"]) {
      await tab.locator("#surface").evaluate((surface, value) => { surface.className = value; }, kind);
      assert.match((await tab.evaluate(findSquirclePaint))[0]?.element ?? "", /#surface/, kind);
    }
    await tab.addStyleTag({ content: '#surface#surface#surface#surface.locked::after { content: ""; position: absolute; inset: 0; background: #c43; opacity: 1 !important; }' });
    await tab.locator("#surface").evaluate((surface) => { surface.className = "locked"; });
    await assert.rejects(tab.evaluate(findSquirclePaint), /could not isolate a surface's descendant paint/);
    assert.equal(await tab.locator("#surface").getAttribute("style"), null);
  } finally {
    await browser.close();
  }
});

test("squircle-paint separates low-contrast antialiasing from square fill at each density", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  try {
    for (const density of [1, 2]) {
      const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor: density });
      await bindCapture(tab);
      for (const [width, height, radius, offset] of [[160, 120.65625, 25.2, 0.375], [39.5, 30, 18, 0.5]] as const) {
        await tab.setContent(`<style>
          body { margin: 0; background: #000; }
          #surface { position: absolute; left: ${40 + offset}px; top: ${40 + offset}px;
            width: ${width}px; height: ${height}px; border-radius: ${radius}px; corner-shape: squircle; overflow: clip; }
          #fill { position: absolute; inset: 0; background: #030303; }
        </style><div id="surface"><div id="fill"></div></div>`);
        assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${density}x ${width}x${height}: clipped`);
        await tab.locator("#surface").evaluate((surface) => { surface.style.overflow = "visible"; });
        assert.match((await tab.evaluate(findSquirclePaint))[0]?.element ?? "", /#surface/, `${density}x ${width}x${height}: square`);
      }
      await tab.close();
    }
  } finally {
    await browser.close();
  }
});

test("squircle-paint finds a small corner's square fill at high pixel density", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor: 3 });
    await bindCapture(tab);
    try {
      await tab.setContent(`<style>
        body { margin: 0; background: white; }
        #surface { position: absolute; left: 40px; top: 40px; width: 80px; height: 60px;
          --sq-tl: 3px; --sq-tr: 3px; --sq-br: 3px; --sq-bl: 3px;
          clip-path: path("${contour(80, 60, 3)}"); }
        #fill { position: absolute; inset: 0; background: #cc6655; }
      </style><div id="surface"><div id="fill"></div></div>`);
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()}: clipped`);
      await tab.locator("#surface").evaluate((surface) => { surface.style.clipPath = "none"; });
      assert.match((await tab.evaluate(findSquirclePaint))[0]?.element ?? "", /#surface/, `${engine.name()}: square`);
    } finally {
      await browser.close();
    }
  }
});

test("squircle-paint finds square fill on a thin surface at high pixel density", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor: 3 });
    await bindCapture(tab);
    try {
      for (const [width, height, rx, ry] of [[1.5, 60, 1.5, 12], [60, 1.5, 12, 1.5]] as const) {
        const curve = [
          `M 0 ${ry} C 0 ${.613 * ry} ${-.0092 * rx} ${.3274 * ry} ${.1591 * rx} ${.1591 * ry}`,
          `C ${.3274 * rx} ${-.0092 * ry} ${.613 * rx} 0 ${rx} 0 H ${width} V ${height} H 0 Z`,
        ].join(" ");
        await tab.setContent(`<style>
          body { margin: 0; background: white; }
          #surface { position: absolute; left: 40px; top: 40px; width: ${width}px; height: ${height}px;
            --sq-tl: ${rx}px ${ry}px; clip-path: path("${curve}"); }
          #fill { position: absolute; inset: 0; background: #cc6655; }
        </style><div id="surface"><div id="fill"></div></div>`);
        assert.notEqual(await tab.locator("#surface").evaluate((surface) => getComputedStyle(surface).clipPath), "none");
        assert.equal(await tab.locator("#fill").evaluate((fill) => getComputedStyle(fill).backgroundColor), "rgb(204, 102, 85)");
        assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()}: ${width}x${height} clipped`);
        await tab.locator("#surface").evaluate((surface) => { surface.style.clipPath = "none"; });
        assert.match((await tab.evaluate(findSquirclePaint))[0]?.element ?? "", /#surface/, `${engine.name()}: ${width}x${height} square`);
      }
    } finally {
      await browser.close();
    }
  }
});

test("squircle-paint separates a detached divider from an unpainted focus wrapper", async () => {
  const generated = await styles(`
    body { margin: 0; background: white; }
    .surface { position: absolute; left: 45px; top: 69.25px; width: 300px; height: 200px; border-radius: 18px; }
    .body { position: relative; margin: 4px 0 0 44px; width: 256px; height: 180px; }
    .body::before { content: ""; position: absolute; left: 0; right: 0; top: var(--divider-top, -12px); translate: var(--divider-shift, none); border-top: 1px solid #778899; }
    .body.square::after { content: ""; position: absolute; left: -56px; top: -16px; width: 8px; height: 8px; background: #b44939; }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-check-native-shape: squircle)");
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 400 } });
    await bindCapture(tab);
    try {
      await tab.setContent(`<style>${css}</style><article class="surface"><div class="body">Example</div></article>`);
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()}: a separate divider is not a surface`);
      await tab.locator(".surface").evaluate((surface) => {
        surface.style.clipPath = "none";
        surface.style.setProperty("--divider-top", "-4px");
      });
      assert.equal((await tab.evaluate(findSquirclePaint)).length, 1, `${engine.name()}: a divider crossing the corner is paint`);
      await tab.locator(".surface").evaluate((surface) => {
        surface.style.removeProperty("--divider-top");
        surface.style.setProperty("--divider-shift", "0 8px");
      });
      assert.equal((await tab.evaluate(findSquirclePaint)).length, 1, `${engine.name()}: a translated divider crossing the corner is paint`);
      await tab.locator(".surface").evaluate((surface) => {
        surface.style.removeProperty("--divider-shift");
        surface.style.removeProperty("clip-path");
        surface.style.background = "#eef1f4";
      });
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()}: the painted surface clips its own corner`);
      await tab.locator(".body").evaluate((body) => body.classList.add("square"));
      assert.equal((await tab.evaluate(findSquirclePaint)).length, 1, `${engine.name()}: a distant square pseudo-element remains detectable`);
      await tab.locator(".body").evaluate((body) => body.classList.remove("square"));
      await tab.locator(".surface").evaluate((surface) => {
        surface.insertAdjacentHTML("beforeend", '<div style="position:absolute;left:-12px;top:-12px;width:8px;height:8px;background:#b44939"></div>');
      });
      assert.equal((await tab.evaluate(findSquirclePaint)).length, 1, `${engine.name()}: a distant square layer remains detectable`);
      assert.equal(await tab.locator("[data-ouro-paint-line]").count(), 0, `${engine.name()}: temporary markers are removed`);
    } finally {
      await browser.close();
    }
  }
});

test("squircle-paint distinguishes a wrapped underline from square highlight fill", async () => {
  const generated = await styles(`
    body { margin: 0; background: white; }
    .line { position: absolute; left: 54px; top: 128px; width: 238.03125px; font: 16px/24px Arial, sans-serif; }
    .mark { box-decoration-break: clone; border-radius: 2px; color: #333; -webkit-text-fill-color: transparent;
      background: rgba(0,102,204,.1); text-decoration: underline dotted #0066cc 2px; text-underline-offset: 4px; }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-check-native-shape: squircle)");
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor: 3 });
    await bindCapture(tab);
    try {
      await tab.setContent(`<style>${css}</style><div class="line"><span class="mark">Blue bird follows a winding path past the garden gate today.</span></div>`);
      assert.equal(await tab.locator(".mark").evaluate((mark) => mark.getClientRects().length), 2);
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()}: a wrapped underline is not square fill`);
      await tab.locator(".mark").evaluate((mark: HTMLElement) => {
        mark.style.clipPath = "none";
        mark.style.backgroundColor = "#b44939";
        for (const corner of ["tl", "tr", "br", "bl"]) mark.style.setProperty(`--sq-${corner}`, "8px");
      });
      assert.match((await tab.evaluate(findSquirclePaint))[0]?.element ?? "", /span\.mark/, `${engine.name()}: square fill remains detectable`);
      await tab.locator(".mark").evaluate((mark: HTMLElement) => {
        mark.style.backgroundColor = "rgba(0,102,204,.1)";
        mark.style.borderRadius = "4.344px";
        mark.style.textDecorationStyle = "solid";
        mark.style.textDecorationColor = "#b44939";
        mark.style.textUnderlineOffset = "0px";
      });
      assert.match((await tab.evaluate(findSquirclePaint))[0]?.element ?? "", /span\.mark/, `${engine.name()}: an underline crossing the curve is paint on the corner`);
      await tab.locator(".mark").evaluate((mark: HTMLElement) => { mark.style.textDecorationLine = "none"; });
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()}: removing the crossing underline clears the finding`);
    } finally {
      await browser.close();
    }
  }
});

test("squircle-paint separates an ancestor's detached underline from a wrapped surface", async () => {
  const generated = await styles(`
    body { margin: 0; background: white; }
    .line { position: absolute; left: 54px; top: 128px; width: 238.03125px; font: 16px/24px Arial, sans-serif; }
    .mark { box-decoration-break: clone; border-radius: 2px; color: #333; -webkit-text-fill-color: transparent; background: rgba(0,102,204,.1); }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-check-native-shape: squircle)");
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor: 3 });
    await bindCapture(tab);
    try {
      await tab.setContent(`<style>${css}</style><div class="line"><span class="outer" style="text-decoration: underline dotted #0066cc 2px !important; text-underline-offset: 4px"><span class="mark">Blue bird follows a winding path past the garden gate today.</span></span></div>`);
      const outer = tab.locator(".outer");
      const original = await outer.getAttribute("style");
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()}: a detached ancestor underline is not square fill`);
      assert.equal(await outer.getAttribute("style"), original, `${engine.name()}: restores the ancestor's important inline decoration`);
      await outer.evaluate((element: HTMLElement) => {
        element.style.setProperty("text-decoration", "underline solid #b44939 12px", "important");
        element.style.textUnderlineOffset = "0px";
      });
      await tab.locator(".mark").evaluate((mark: HTMLElement) => {
        mark.style.clipPath = "none";
        mark.style.borderRadius = "4.344px";
        for (const corner of ["tl", "tr", "br", "bl"]) mark.style.setProperty(`--sq-${corner}`, "8px");
      });
      assert.match((await tab.evaluate(findSquirclePaint))[0]?.element ?? "", /span\.mark/, `${engine.name()}: an ancestor underline crossing the curve is paint on the corner`);
      await outer.evaluate((element: HTMLElement) => { element.style.setProperty("text-decoration-line", "none", "important"); });
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()}: removing the crossing underline clears the finding`);
    } finally {
      await browser.close();
    }
  }
});

test("squircle-paint does not treat an inherited fallback token as a square child's corner", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
    await bindCapture(tab);
    try {
      await tab.setContent(`<style>
        body { margin: 0; background: #eee; }
        .outer { position: absolute; left: 40px; top: 40px; width: 300px; height: 200px; background: white;
          border-radius: 30px; clip-path: inset(0 round 30px);
          --sq-tl: 30px; --sq-tr: 30px; --sq-br: 30px; --sq-bl: 30px; }
        .child { position: absolute; left: 50px; top: 50px; width: 100px; height: 100px; background: #557799; }
      </style><div class="outer"><div class="child"></div></div>`);
      assert.equal(await tab.locator(".child").evaluate((el) => getComputedStyle(el).getPropertyValue("--sq-tl").trim()), "30px");
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], engine.name());
      await tab.locator(".child").evaluate((el) => {
        el.style.borderRadius = "16.29px";
        for (const corner of ["tl", "tr", "br", "bl"]) el.style.setProperty(`--sq-${corner}`, "30px");
        el.insertAdjacentHTML("beforeend", '<div style="position:absolute;inset:0;background:#b44939"></div>');
      });
      assert.equal((await tab.evaluate(findSquirclePaint)).length, 1, `${engine.name()}: an explicit token equal to its parent's still detects square paint`);
      assert.equal(await tab.locator(".outer").getAttribute("style"), null, `${engine.name()}: restores the parent's inline style`);
    } finally {
      await browser.close();
    }
  }
});

test("squircle-paint treats wrapped inline fragments as separate painted boxes", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const tab = await context.newPage();
  await bindCapture(tab);
  try {
    const font = readFileSync("site/public/fonts/geist-mono-5.3.0.woff2").toString("base64");
    await tab.setContent(`<style>
      @font-face { font-family: FixtureMono; src: url(data:font/woff2;base64,${font}); }
      body { margin: 0; background: white; }
      .line { position: absolute; left: 424px; top: 1202.453125px; width: 723px; font: 16px/21px sans-serif; }
      .prefix { display: inline-block; width: 550px; }
      a { color: #1d1d1f; text-decoration: underline; text-decoration-color: #1d1d1f66; text-decoration-thickness: 1px; text-underline-offset: 4px; }
      code { font: 14px/20px FixtureMono, monospace; background: #f5f5f7; border-radius: 4.806px; corner-shape: squircle; padding: 0.1em 0.3em; overflow-wrap: break-word; }
    </style><div class="line"><span class="prefix"></span><a href="#example"><code><span>example/</span><span>parts/<wbr></span><span>documents/<wbr></span><span>AnotherInput.tsx</span></code></a></div>`);
    await tab.evaluate(() => document.fonts.ready);
    const rects = await tab.locator("code").evaluate((el) => [...el.getClientRects()].map((rect) => rect.toJSON()));
    assert.equal(rects.length, 2);
    assert.ok(rects[0]!.left > rects[1]!.left);
    assert.deepEqual(await tab.evaluate(findSquirclePaint), []);
    await tab.locator("code").evaluate((el) => {
      const line = el.closest(".line")!.getBoundingClientRect();
      const fragment = el.getClientRects()[1]!;
      el.insertAdjacentHTML("beforeend", `<span class="probe" style="position:absolute;left:${fragment.left - line.left}px;top:${fragment.bottom - line.top - 4}px;width:4px;height:4px;background:#b44939"></span>`);
    });
    assert.deepEqual(await tab.evaluate(findSquirclePaint), [], "the continuation's flat edge is not a squircle corner");
    await tab.locator("code").evaluate((el) => {
      const line = el.closest(".line")!.getBoundingClientRect();
      const fragment = el.getClientRects()[0]!;
      const probe = el.querySelector<HTMLElement>(".probe")!;
      probe.style.left = `${fragment.left - line.left}px`;
      probe.style.top = `${fragment.top - line.top}px`;
    });
    assert.equal((await tab.evaluate(findSquirclePaint)).length, 1, "the first fragment's curved start still catches paint");
  } finally {
    await browser.close();
  }
});

test("squircle-paint accepts native antialiasing on a wrapped inline surface", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const context = await browser.newContext({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 2 });
  const tab = await context.newPage();
  await bindCapture(tab);
  try {
    const font = readFileSync("site/public/fonts/geist-mono-5.3.0.woff2").toString("base64");
    await tab.setContent(`<style>
      @font-face { font-family: FixtureMono; src: url(data:font/woff2;base64,${font}); font-weight: 100 900; }
      body { margin: 0; background: #000; }
      .line { position: absolute; left: 1086.4375px; top: 1320px; width: 180px; font: 15.75px/27px FixtureMono, monospace; }
      code { font: inherit; font-size-adjust: .46; background: #1c1c1e; color: #f5f5f7; border-radius: 5.40675px;
        corner-shape: squircle; padding: .1em .3em; }
    </style><div class="line"><code>aaaaaaaa aaaaaa[] | (aaaaaa &amp; { 'Aaa aa aaaaa: aaaa={["aaa", "a"]}': aaaaa })</code></div>`);
    await tab.evaluate(async () => {
      await document.fonts.ready;
      const line = document.querySelector<HTMLElement>(".line")!;
      const first = document.querySelector("code")!.getClientRects()[0]!;
      line.style.top = `${parseFloat(line.style.top || "1320") + 1334.53125 - first.top}px`;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const rects = await tab.locator("code").evaluate((el) => [...el.getClientRects()].map((rect) => rect.toJSON()));
    assert.equal(rects.length, 4);
    assert.equal(rects[0]!.top, 1334.53125);
    assert.deepEqual(await tab.evaluate(findSquirclePaint), []);
    await tab.locator("code").evaluate((element) => {
      const rect = element.getClientRects()[0]!;
      const leak = document.createElement("span");
      leak.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.bottom - 3}px;width:3px;height:3px;background:red`;
      element.append(leak);
    });
    assert.equal((await tab.evaluate(findSquirclePaint)).length, 1);
  } finally {
    await browser.close();
  }
});

test("squircle-paint finds a native squircle's square border image", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  try {
    for (const density of [1, 2]) {
      const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor: density });
      await bindCapture(tab);
      await tab.setContent(`<style>
        body { margin: 0; background: white; }
        .surface { position: absolute; left: 80px; top: 80px; width: 160px; height: 120px;
          border: 8px solid transparent; border-image: linear-gradient(red, red) 8;
          border-radius: 28px; corner-shape: squircle; }
      </style><div class="surface"></div>`);
      for (const [radius, overflow] of [[28, "visible"], [18, "hidden"]] as const) {
        await tab.locator(".surface").evaluate((element, [r, value]) => {
          element.style.borderRadius = `${r}px`;
          element.style.overflow = value;
        }, [radius, overflow] as const);
        const findings = await tab.evaluate(findSquirclePaint);
        assert.equal(findings.length, 1, `${density}x: ${radius}px: ${overflow}`);
        assert.match(findings[0]!.element, /div\.surface/);
      }
      await tab.locator(".surface").evaluate((element) => {
        element.style.borderImage = "none";
        element.style.borderColor = "red";
      });
      assert.deepEqual(await tab.evaluate(findSquirclePaint), []);
      await tab.close();
    }
  } finally {
    await browser.close();
  }
});

test("squircle-paint separates distant fractional inline fragments and still finds a leaking end", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 300 }, deviceScaleFactor: 2 });
  const tab = await context.newPage();
  await bindCapture(tab);
  try {
    await tab.setContent(`<style>
      body { margin: 0; background: #fffaf7; }
      .line { position: absolute; left: 16px; top: 100.609375px; width: 350px; font: 16px/21px sans-serif; }
      .prefix { display: inline-block; width: 301.375px; }
      code { font: 14px/20px monospace; background: #f5f5f7; border-radius: 4.806px; corner-shape: squircle; padding: 0.1em 0.3em; }
    </style><div class="line"><span class="prefix"></span><code>alpha beta</code></div>`);
    const rects = await tab.locator("code").evaluate((el) => [...el.getClientRects()].map((rect) => rect.toJSON()));
    assert.equal(rects.length, 2);
    assert.ok(rects[0]!.left - rects[1]!.right > 200);
    assert.deepEqual(await tab.evaluate(findSquirclePaint), []);
    await tab.locator("code").evaluate((el) => {
      const line = el.closest(".line")!.getBoundingClientRect();
      const fragment = el.getClientRects()[0]!;
      el.insertAdjacentHTML("beforeend", `<span style="position:absolute;left:${fragment.left - line.left}px;top:${fragment.top - line.top}px;width:5px;height:5px;background:#b44939"></span>`);
    });
    assert.equal((await tab.evaluate(findSquirclePaint)).length, 1);
  } finally {
    await browser.close();
  }
});

test("squircle-paint leaves a wrapped link beside wrapped code alone", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  try {
    for (const density of [1, 2]) {
      const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor: density });
      await bindCapture(tab);
      await tab.setContent(`<style>
        body { margin: 0; background: #f8f8fc; }
        .line { position: absolute; left: 16px; top: 80.40625px; width: 358px; font: 16px/24px sans-serif; }
        .prefix { display: inline-block; width: 129px; }
        code { font: 14px/21px monospace; background: #f5f5f7; border-radius: 4.806px; corner-shape: squircle; padding: .1em .3em; }
        a { color: #7b69d0; white-space: nowrap; }
      </style><p class="line"><span class="prefix"></span><code>alpha/bravo/charlie/delta<br>echo</code> text words and a <a href="#">violet<br>link</a> more words</p>`);
      const rects = await tab.locator("code").evaluate((el) => [...el.getClientRects()]);
      assert.equal(rects.length, 2);
      assert.equal(await tab.locator("a").evaluate((el) => [...el.getClientRects()].filter((rect) => rect.width > 0).length), 2);
      assert.deepEqual(await tab.evaluate(findSquirclePaint), []);
      await tab.locator("code").evaluate((el) => {
        const rect = el.getClientRects()[0]!;
        el.insertAdjacentHTML("beforeend", `<span style="position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;background:#c43;border-radius:4.806px;corner-shape:squircle"></span>`);
      });
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${density}x: a matching rounded fill`);
      await tab.locator("code > span").evaluate((el) => { el.style.borderRadius = "0"; });
      assert.match((await tab.evaluate(findSquirclePaint))[0]?.element ?? "", /code/, `${density}x`);
      await tab.close();
    }
  } finally {
    await browser.close();
  }
});

test("squircle-paint does not hide a neighbor in a wrapped inline's bounding gap", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 300 }, deviceScaleFactor: 2 });
  const tab = await context.newPage();
  await bindCapture(tab);
  try {
    await tab.setContent(`<style>
      body { margin: 0; background: #fffaf7; }
      .line { position: absolute; left: 16px; top: 100.609375px; width: 350px; font: 16px/21px sans-serif; }
      .neighbor { position: absolute; left: 0; top: 0; width: 30px; height: 18px; background: #b44939; }
      .prefix { display: inline-block; width: 39px; }
      code { font: 14px/20px monospace; background: #f5f5f7; border-radius: 16px; corner-shape: squircle; padding: 0.1em 0.3em; }
    </style><div class="line"><span class="neighbor"></span><span class="prefix"></span><code>one two three four five six seven eight nine ten eleven twelve</code></div>`);
    const rects = await tab.locator("code").evaluate((el) => [...el.getClientRects()].map((rect) => rect.toJSON()));
    assert.equal(rects.length, 2);
    assert.ok(rects[0]!.left > rects[1]!.left);
    assert.deepEqual(await tab.evaluate(findSquirclePaint), []);
    await tab.locator(".neighbor").evaluate((el) => {
      const line = el.parentElement!.getBoundingClientRect();
      const fragment = el.nextElementSibling!.nextElementSibling!.getClientRects()[0]!;
      el.setAttribute("style", `left:${fragment.left - line.left}px;top:${fragment.top - line.top}px;width:8px;height:8px`);
    });
    assert.equal((await tab.evaluate(findSquirclePaint)).length, 1);
  } finally {
    await browser.close();
  }
});

test("squircle-paint passes adjacent native buttons at a fractional edge", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const tab = await context.newPage();
  await bindCapture(tab);
  try {
    for (const [first, second] of [[125.484375, 116.90625], [129.171875, 99.828125]]) {
      await tab.setContent(`<style>
      body { margin: 0; background: rgb(247,245,240); }
      .row { display: flex; position: absolute; left: 16px; top: 40px; }
      button { position: relative; isolation: isolate; display: inline-flex; align-items: center; justify-content: center;
        box-sizing: border-box; height: 44px; border: 1px solid transparent; border-radius: 6px;
        corner-shape: squircle; background: rgb(11,110,79); color: white; }
      .label { display: inline-flex; isolation: isolate; }
    </style><div class="row"><button style="width:${first}px"><span class="label">First</span></button><button style="width:${second}px"><span class="label">Second</span></button></div>`);
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${first}px beside ${second}px`);
    }
  } finally {
    await browser.close();
  }
});

test("squircle-paint finds a two-level difference in a square fill", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
  await bindCapture(tab);
  try {
    await tab.setContent(`<style>
      body { margin: 0; background: white; }
      .surface { position: absolute; left: 60px; top: 60px; width: 200px; height: 140px; background: white; border-radius: 32px; corner-shape: squircle; }
      .fill { position: absolute; inset: 0; background: #fdfdfd; }
    </style><div class="surface"><div class="fill"></div></div>`);
    assert.equal((await tab.evaluate(findSquirclePaint)).length, 1);
  } finally {
    await browser.close();
  }
});

test("squircle-paint detects black paint against a transparent background", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
  await tab.exposeBinding("__ouroPaintCapture", async ({ page: current }, clip: PaintClip) =>
    (await current.screenshot({ clip, scale: "device", animations: "disabled", omitBackground: true })).toString("base64"),
  );
  try {
    await tab.setContent(`<style>
      html, body { margin: 0; background: transparent; }
      .surface { position: absolute; left: 60px; top: 60px; width: 200px; height: 140px; border-radius: 32px; corner-shape: squircle; }
      .fill { position: absolute; inset: 0; background: black; }
    </style><div class="surface"><div class="fill"></div></div>`);
    assert.equal((await tab.evaluate(findSquirclePaint)).length, 1);
  } finally {
    await browser.close();
  }
});

test("squircle-paint ignores a surface fully hidden by an opaque sibling", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
  await bindCapture(tab);
  try {
    for (const [top, pointer] of [[800, "none"], [60, "auto"], [60, "none"]] as const) {
      await tab.setContent(`<style>
        body { margin: 0; min-height: 1200px; background: white; }
        .stage { position: absolute; left: 60px; top: ${top}px; width: 200px; height: 140px; }
        .surface, .cover { position: absolute; inset: 0; }
        .surface { background: white; border-radius: 32px; corner-shape: squircle; }
        .fill { position: absolute; inset: 0; background: #d11; }
        .cover { background: #eee; pointer-events: ${pointer}; }
      </style><div class="stage"><div class="surface"><div class="fill"></div></div><div class="cover"></div></div>`);
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${top}px, pointer-events ${pointer}`);
      assert.equal(await tab.locator(".surface").getAttribute("style"), null);
      assert.equal(await tab.locator(".cover").getAttribute("style"), null);
    }
  } finally {
    await browser.close();
  }
});

test("squircle-paint finds a square sibling exposed when the fallback clips a corner-covering shadow", async () => {
  const generated = await styles(`
    body { margin: 0; background: #edf2f6; }
    .stage { position: absolute; left: 60px; top: 60px; width: 200px; height: 140px; }
    .stage.sound { overflow: hidden; border-radius: 20px; }
    .content { position: absolute; inset: 0; background: #b44939; }
    .overlay { position: absolute; inset: 0; border-radius: 20px; box-shadow: 0 0 0 6px #edf2f6; }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-check-native-shape: squircle)");
  const browser = await launchBrowser(chromium, { headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 300 }, deviceScaleFactor: 2 });
  const tab = await context.newPage();
  await bindCapture(tab);
  try {
    for (const sound of [false, true]) {
      await tab.setContent(`<style>${css}</style><div class="stage${sound ? " sound" : ""}"><div class="content"></div><div class="overlay"></div></div>`);
      const style = await tab.locator(".overlay").evaluate((el) => ({ radius: getComputedStyle(el).getPropertyValue("--sq-tl").trim(), clip: getComputedStyle(el).clipPath }));
      assert.equal(style.radius, "20px");
      assert.notEqual(style.clip, "none");
      const found = await tab.evaluate(findSquirclePaint);
      assert.equal(found.length, sound ? 0 : 1, sound ? "the stage clips the square fill" : "the square fill is exposed");
    }
  } finally {
    await browser.close();
  }
});

test("squircle-paint finds a surface's own square paint outside its fallback corners", async () => {
  const generated = await styles(`
    body { margin: 0; background: white; }
    .surface { position: absolute; left: 60px; top: 60px; width: 200px; height: 140px; border-radius: 32px; box-shadow: 0 0 0 6px #b44939; }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-check-native-shape: squircle)");
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
    await bindCapture(tab);
    try {
      await tab.setContent(`<style>${css}</style><div class="surface"></div>`);
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()}: a curved shadow`);
      for (const paint of [
        "background:#b44939",
        "border:6px solid #b44939",
        "outline:6px solid #b44939",
        "outline:2px solid #b44939;outline-offset:6px",
        "box-shadow:0 0 0 6px #b44939",
      ]) {
        await tab.locator(".surface").evaluate((el, value) => { el.style.cssText = `border-radius:0;clip-path:none;box-shadow:none;${value}`; }, paint);
        assert.equal((await tab.evaluate(findSquirclePaint)).length, 1, `${engine.name()}: ${paint}`);
      }
    } finally {
      await browser.close();
    }
  }
});



test("squircle-paint attributes a distant shadow separately from an overlapping overlay", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
    await bindCapture(tab);
    try {
      await tab.setContent(`<style>
        body { margin: 0; background: #e8edf2; }
        .surface { position: absolute; left: 60px; top: 100px; width: 300px; height: 44px;
          background: #cdd7df; border-radius: 9.774px;
          --sq-tl: 18px; --sq-tr: 18px; --sq-br: 18px; --sq-bl: 18px;
          clip-path: path("M -500 -500 H 800 V 500 H -500 Z M 0 0 V 44 H 300 V 0 Z ${contour(300, 44, 18)}"); }
        .selected { position: absolute; left: 110px; top: 2px; width: 90px; height: 40px;
          background: white; box-shadow: 0 1px 3px #0008; }
        .overlay { position: absolute; left: 60px; top: 90px; width: 50px; height: 14px;
          z-index: 1; background: #1d1d1f; }
        .stage:has(.surface[style*="clip-path"]) + .overlay, .stage:has(.surface[data-ouro-paint-solo]) + .overlay { background: #2e2e30; }
        .stage:has(.surface[style*="opacity: 0"]) + .overlay { background: #272729; }
      </style><div class="stage"><div class="surface"><div class="selected"></div></div></div><div class="overlay"></div>`);
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()}: an unrelated overlay is not the distant shadow`);
      await tab.locator(".surface").evaluate((el) => {
        el.insertAdjacentHTML("beforeend", '<div style="position:absolute;left:0;bottom:-6px;width:10px;height:10px;background:#b44939"></div>');
      });
      assert.equal((await tab.evaluate(findSquirclePaint)).length, 1, `${engine.name()}: a nearby leaking layer is still found`);
    } finally {
      await browser.close();
    }
  }
});

test("squircle-paint finds a leaking child under a strict content policy", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
    await bindCapture(tab);
    try {
      await tab.setContent(`<meta http-equiv="Content-Security-Policy" content="style-src 'self'; img-src 'self'"><div class="surface"><div class="leak"></div></div>`);
      await tab.evaluate(() => {
        const surface = document.querySelector<HTMLElement>(".surface")!;
        const leak = document.querySelector<HTMLElement>(".leak")!;
        for (const [property, value] of Object.entries({
          position: "absolute", left: "60px", top: "60px", width: "200px", height: "140px",
          "border-radius": "32px", "corner-shape": "squircle", background: "#dce5ef",
        })) surface.style.setProperty(property, value);
        for (const [property, value] of Object.entries({
          position: "absolute", left: "0", top: "0", width: "24px", height: "24px", background: "#b44939",
        })) leak.style.setProperty(property, value);
      });
      const before = await tab.locator(".surface").getAttribute("style");
      assert.equal((await tab.evaluate(findSquirclePaint)).length, 1, `${engine.name()}: a visible square child`);
      assert.equal(await tab.locator(".surface").getAttribute("style"), before);
      await tab.locator(".surface").evaluate((el) => { el.style.setProperty("overflow", "hidden"); });
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()}: the child is clipped`);
    } finally {
      await browser.close();
    }
  }
});

test("squircle-paint checks a separate SVG outline over a rounded surface", async () => {
  const generated = await styles(`
    body { margin: 0; background: #dce5ef; }
    .surface { position: absolute; left: 60px; top: 60px; width: 200px; height: 140px; background: white; border-radius: 32px; }
    .layer { position: fixed; inset: 0; pointer-events: none; }
    svg { position: absolute; left: 60px; top: 60px; width: 200px; height: 140px; overflow: visible; }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-check-native-shape: squircle)");
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
    await bindCapture(tab);
    try {
      await tab.setContent(`<style>${css}</style><div class="surface"></div><div class="layer" data-ouro="inspector"><svg viewBox="0 0 200 140"><path d="${contour(200, 140, 32)}" fill="none" stroke="#b44939" stroke-width="2"></path></svg></div>`);
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()}: a curved outline follows the surface`);
      await tab.locator("path").evaluate((path) => { path.setAttribute("stroke-width", "6"); });
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()}: a thicker curved outline still follows the surface`);
      await tab.locator(".surface").evaluate((el) => { el.innerHTML = '<div style="position:absolute;left:-12px;top:-12px;width:8px;height:8px;background:#b44939"></div>'; });
      assert.equal((await tab.evaluate(findSquirclePaint)).length, 1, `${engine.name()}: the curved outline does not hide a leaking child`);
      await tab.locator(".surface").evaluate((el) => { el.replaceChildren(); });
      await tab.locator("svg").evaluate((svg) => { svg.insertAdjacentHTML("beforeend", '<rect x="0" y="0" width="12" height="12" fill="#b44939"></rect>'); });
      assert.equal((await tab.evaluate(findSquirclePaint)).length, 1, `${engine.name()}: a square SVG fill is still checked`);
      await tab.locator("rect").evaluate((rect) => rect.remove());
      await tab.locator("path").evaluate((path) => { path.setAttribute("d", "M 1 1 H 199 V 139 H 1 Z"); });
      assert.ok((await tab.evaluate(findSquirclePaint)).some((issue) => issue.element === "div.surface"), `${engine.name()}: a square outline crosses the curve`);
      await tab.locator("svg").evaluate((svg) => { svg.style.left = "300px"; });
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()}: an unrelated outline is not attributed to the surface`);
      await tab.locator(".surface").evaluate((el) => { el.style.transform = "scale(.8)"; el.style.transformOrigin = "top left"; });
      await tab.locator("svg").evaluate((svg) => { svg.style.cssText = "left:60px;top:60px;width:160px;height:112px"; });
      assert.equal((await tab.evaluate(findSquirclePaint)).length, 1, `${engine.name()}: a square outline is checked on a scaled surface`);
      await tab.locator("path").evaluate((path, d) => { path.setAttribute("d", d); }, contour(200, 140, 32));
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], `${engine.name()}: a curved outline follows a scaled surface`);
    } finally {
      await browser.close();
    }
  }
});

test("squircle-paint finds a sibling control protruding from a rounded pane's corner", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
  await bindCapture(tab);
  try {
    for (const leaking of [false, true]) {
      await tab.setContent(`<style>
        body { margin: 0; background: white; }
        .stage { position: absolute; left: 60px; top: 60px; width: 200px; height: 140px; }
        .surface { position: absolute; inset: 0; border-radius: 32px; corner-shape: squircle; background: #dce5ef; }
        .control { position: absolute; width: 24px; height: 24px; background: #b44939; box-shadow: 0 0 4px #b44939; }
      </style><div class="stage"><div class="surface"></div><div class="control" style="${leaking ? "top:-6px;right:-6px" : "top:24px;right:24px"}"></div></div>`);
      const found = await tab.evaluate(findSquirclePaint);
      assert.equal(found.length, leaking ? 1 : 0, leaking ? "control protrudes" : "control is inset");
    }
  } finally {
    await browser.close();
  }
});

test("squircle-paint checks overlapping rounded surfaces independently", async () => {
  const generated = await styles(`
    body { margin: 0; background: white; }
    .row { position: absolute; left: 60px; top: 60px; display: flex; }
    .surface { position: relative; width: 48px; height: 48px; border-radius: 40%; background: #557799; }
    .surface + .surface { margin-left: -8px; background: #b44939; }
    .leak { position: absolute; inset: 0; background: #4a9; }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-check-native-shape: squircle)");
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
    await bindCapture(tab);
    try {
      await tab.setContent(`<style>${css}</style><div class="row"><div class="surface"></div><div class="surface"></div></div>`);
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], engine.name());
      await tab.locator(".surface").last().evaluate((el) => { el.style.clipPath = "none"; el.innerHTML = '<div class="leak"></div>'; });
      assert.equal((await tab.evaluate(findSquirclePaint)).length, 1, `${engine.name()}: a separate surface still catches its own leak`);
    } finally {
      await browser.close();
    }
  }
});

test("squircle-paint distinguishes a round badge in a cut-out from square or unnotched paint", async () => {
  const generated = await styles(`
    body { margin: 0; background: white; }
    .frame { position: absolute; left: 60px; top: 60px; width: 80px; height: 80px; border-radius: 40%; }
    .surface { position: absolute; inset: 0; background: #dce5ef; border-radius: 40%; }
    .cut { --sq-notch: move to calc(100% + 8px) calc(100% - 5px), arc to calc(100% - 18px) calc(100% - 5px) of 13px, arc to calc(100% + 8px) calc(100% - 5px) of 13px, close; }
    .badge { position: absolute; right: -5px; bottom: -5px; width: 20px; height: 20px; border-radius: 50%; corner-shape: round; --corner-shape: round; background: #149b55; }
    .square { border-radius: 0; }
    .leak { position: absolute; left: -6px; top: -6px; width: 8px; height: 8px; background: #b44939; }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-check-native-shape: squircle)");
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
    await bindCapture(tab);
    try {
      for (const [cut, square, leak, expected] of [
        [true, false, false, false],
        [false, false, false, true],
        [true, true, false, true],
        [true, false, true, true],
      ] as const) {
        await tab.setContent(`<style>${css}</style><div class="frame"><div class="surface${cut ? " cut" : ""}"></div><div class="badge${square ? " square" : ""}"></div>${leak ? '<div class="leak"></div>' : ""}</div>`);
        const found = await tab.evaluate(findSquirclePaint);
        assert.equal(found.length > 0, expected, `${engine.name()}: cut=${cut}, square=${square}, leak=${leak}`);
      }
    } finally {
      await browser.close();
    }
  }
});

for (const engine of [chromium, webkit]) test(`squircle-paint recognizes a notched SVG badge under ancestor blur in ${engine.name()}`, async () => {
  const browser = await launchBrowser(engine, { headless: true });
  const css = `
    body { margin: 0; background: white; }
    .scene { position: fixed; inset: 0; }
    .frame { position: absolute; left: 60px; top: 60px; width: 32px; height: 32px; border-radius: 44%; corner-shape: squircle; }
    .surface { position: absolute; inset: 0; border-radius: inherit; corner-shape: inherit; background: #dce5ef; }
    .cut {
      --notch: shape(nonzero from 0 0, hline to 100%, vline to 100%, hline to 0, close,
        move to calc(100% + 3.6px) calc(100% - 2.5px),
        arc to calc(100% - 8.6px) calc(100% - 2.5px) of 6.1px,
        arc to calc(100% + 3.6px) calc(100% - 2.5px) of 6.1px, close);
      clip-path: var(--notch);
    }
    .badge { position: absolute; right: -2px; bottom: -2px; width: 9px; height: 9px; border-radius: 50%; corner-shape: round; pointer-events: none; }
    svg { display: block; width: 100%; height: 100%; fill: #149b55; }
    .square { position: absolute; inset: 0; background: #b44939; }
    .leak { position: absolute; left: -6px; top: -6px; width: 8px; height: 8px; background: #b44939; }
    .near { left: auto; top: auto; right: -3px; bottom: -3px; width: 12px; height: 12px; }
  `;
  try {
    for (const deviceScaleFactor of [1, 2]) {
      const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor });
      await bindCapture(tab);
      for (const [blur, own] of [[0, false], [1, false], [4, false], [4, true]] as const) {
        for (const [cut, square, leak, expected] of [
          [true, false, false, false],
          [true, true, false, true],
          [true, false, true, true],
          [true, false, "near", true],
        ] as const) {
          await tab.setContent(`<style>${css}</style><div class="scene" style="filter:blur(${own ? 0 : blur}px)"><div class="frame"${own ? ` style="filter:blur(${blur}px)"` : ""}><div class="surface${cut ? " cut" : ""}" style="mask-image:linear-gradient(white,white);mask-size:100% 100% !important"></div><span class="badge"><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="8" /></svg>${square ? '<i class="square"></i>' : ""}</span>${leak ? `<div class="leak${leak === "near" ? " near" : ""}"></div>` : ""}</div></div>`);
          const before = await tab.locator(".frame,.surface,.badge").evaluateAll((els) => els.map((el) => el.getAttribute("style")));
          const found = await tab.evaluate(findSquirclePaint);
          assert.equal(found.length > 0, expected,
            `dpr=${deviceScaleFactor}, blur=${blur}${own ? " on the frame" : ""}, cut=${cut}, square=${square}, leak=${leak}; findings=${JSON.stringify(found)}`);
          assert.deepEqual(await tab.locator(".frame,.surface,.badge").evaluateAll((els) => els.map((el) => el.getAttribute("style"))), before);
        }
      }
      await tab.close();
    }
  } finally {
    await browser.close();
  }
});

for (const engine of [chromium, webkit]) test(`squircle-paint reports a square corner that an ancestor's blur hides in ${engine.name()}`, async () => {
  const browser = await launchBrowser(engine, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
  try {
    await bindCapture(tab);
    await tab.setContent(`<style>
      .card { position: absolute; left: 60px; top: 60px; width: 160px; height: 120px; background: #dce5ef; border-radius: 28px; corner-shape: squircle; }
      .card div { position: absolute; left: 0; top: 0; width: 30px; height: 30px; background: #b44939; }
    </style><div style="filter:blur(4px)"><div class="card"><div></div></div></div>`);
    assert.deepEqual((await tab.evaluate(findSquirclePaint)).map((issue) => issue.element), ["div.card"]);
  } finally {
    await browser.close();
  }
});

for (const engine of [chromium, webkit]) test(`squircle-paint tells a blurred notch's own edge from paint showing beside its badge in ${engine.name()}`, async () => {
  const css = `
    body { margin: 0; }
    .scene { position: fixed; inset: 0; }
    .frame { position: absolute; left: 60px; top: 60px; width: 32px; height: 32px; border-radius: 44%; corner-shape: squircle; }
    .surface { position: absolute; inset: 0; border-radius: inherit; corner-shape: inherit; }
    .cut { clip-path: shape(nonzero from 0 0, hline to 100%, vline to 100%, hline to 0, close,
      move to calc(100% + 3.6px) calc(100% - 2.5px),
      arc to calc(100% - 8.6px) calc(100% - 2.5px) of 6.1px,
      arc to calc(100% + 3.6px) calc(100% - 2.5px) of 6.1px, close); }
    .badge { position: absolute; right: -2px; bottom: -2px; width: 9px; height: 9px; border-radius: 50%; corner-shape: round; }
    .leak { position: absolute; right: -3px; bottom: -3px; }
  `;
  const solid = "#149b55";
  const translucent = "rgba(20,155,85,.5)";
  const browser = await launchBrowser(engine, { headless: true });
  try {
    for (const deviceScaleFactor of [1, 2]) {
      const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor });
      await bindCapture(tab);
      for (const [fill, back] of [["#111", "#fff"], ["#fff", "#111"]] as const) {
        for (const [name, blur, badge, leak, expected] of [
          ...[0.5, 1, 1.5, 2].map((blur) => ["clean", blur, solid, "", false] as const),
          ["faint leak", 4, translucent, "width:12px;height:12px;background:rgba(180,73,57,.06)", true],
          ["partly covered leak", 4, solid, "width:6px;height:6px;background:#b44939", true],
        ] as const) {
          await tab.setContent(`<style>${css}</style><body style="background:${back}"><div class="scene" style="filter:blur(${blur}px)"><div class="frame"><div class="surface cut" style="background:${fill}"></div>${leak ? `<div class="leak" style="${leak}"></div>` : ""}<span class="badge" style="background:${badge}"></span></div></div></body>`);
          const found = await tab.evaluate(findSquirclePaint);
          assert.equal(found.length > 0, expected, `dpr=${deviceScaleFactor}, ${fill} on ${back}, ${name}, blur=${blur}; findings=${JSON.stringify(found)}`);
        }
      }
      await tab.close();
    }
  } finally {
    await browser.close();
  }
});

test("squircle-paint does not attribute changing background pixels to a surface", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
  try {
    await tab.setContent('<div style="position:absolute;left:60px;top:60px;width:160px;height:120px;background:white;border-radius:28px;corner-shape:squircle"></div>');
    const captures = await tab.evaluate(() => ["red", "blue", "green", "purple", "orange", "red", "blue", "green", "purple", "orange"].map((color) => {
      const canvas = document.createElement("canvas");
      canvas.width = 224;
      canvas.height = 184;
      const context = canvas.getContext("2d")!;
      context.fillStyle = color;
      context.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png");
    }));
    await tab.exposeBinding("__ouroPaintCapture", () => captures.shift()!);
    assert.deepEqual(await tab.evaluate(findSquirclePaint), []);
  } finally {
    await browser.close();
  }
});

test("squircle-paint ignores compositing noise on an unchanged overlapping surface", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
  try {
    await tab.setContent('<div style="position:absolute;left:60px;top:60px;width:160px;height:120px;background:white;border-radius:28px;corner-shape:squircle;box-shadow:0 0 0 1px black"></div>');
    const captures = await tab.evaluate(() => [false, true, true, false].map((noise) => {
      const canvas = document.createElement("canvas");
      canvas.width = 224;
      canvas.height = 184;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#777";
      context.fillRect(0, 0, canvas.width, canvas.height);
      if (noise) {
        context.fillStyle = "#797979";
        context.fillRect(0, 0, 32, canvas.height);
      }
      return canvas.toDataURL("image/png");
    }));
    await tab.exposeBinding("__ouroPaintCapture", () => captures.shift()!);
    assert.deepEqual(await tab.evaluate(findSquirclePaint), []);
  } finally {
    await browser.close();
  }
});

test("squircle-paint preserves focus while it measures a raised surface", async () => {
  const generated = await styles(`
    body { margin: 0; background: white; }
    .stage:focus-within .trigger { background: #b44939; }
    .trigger { position: absolute; left: 65px; top: 43px; width: 30px; height: 22px; background: #557799; }
    .surface { position: absolute; left: 60px; top: 70px; width: 200px; height: 140px; border-radius: 32px; background: white; box-shadow: 0 4px 12px #0008; }
    input { position: absolute; left: 40px; top: 40px; }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-check-native-shape: squircle)");
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
    await bindCapture(tab);
    try {
      await tab.setContent(`<style>${css}</style><div class="stage"><div class="trigger"></div><div class="surface"><input aria-label="Search"></div></div>`);
      await tab.locator("input").focus();
      assert.deepEqual(await tab.evaluate(findSquirclePaint), [], engine.name());
      assert.equal(await tab.evaluate(() => document.activeElement?.tagName), "INPUT", `${engine.name()}: keeps the focused field`);
    } finally {
      await browser.close();
    }
  }
});

test("squircle-paint finds an external descendant beside a native surface's intentional shadow", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor: 2 });
  await bindCapture(tab);
  try {
    for (const leaking of [false, true]) {
      await tab.setContent(`<style>
        body { margin: 0; background: white; }
        .stage { position: absolute; left: 60px; top: 60px; width: 200px; height: 140px; }
        .under, .surface { position: absolute; inset: 0; }
        .surface { background: white; border-radius: 20px; corner-shape: squircle; box-shadow: 0 4px 12px #0008; }
        .square { position: absolute; left: -12px; top: -12px; width: 8px; height: 8px; background: #d11; }
      </style><div class="stage"><div class="under"></div><div class="surface">${leaking ? '<div class="square"></div>' : ""}</div></div>`);
      const found = await tab.evaluate(findSquirclePaint);
      assert.equal(found.length, leaking ? 1 : 0, leaking ? "external descendant" : "native shadow");
    }
  } finally {
    await browser.close();
  }
});

test("squircle-paint keeps a fallback popup's soft shadow separate from its content", async () => {
  const generated = await styles(`
    body { margin: 0; background: #f8f8f9; }
    .surface { position: absolute; left: 69px; top: 73px; width: 288px; height: 240px; border-radius: 18px; background: white;
      box-shadow: 0 0 0 1px #eee9, 0 10px 15px -3px #0002, 0 4px 6px -4px #0002; }
    .content { position: absolute; inset: 16px; }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-check-native-shape: squircle)");
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await bindCapture(tab);
  try {
    await tab.setContent(`<style>${css}</style><div class="surface"><div class="content">Members</div></div>`);
    assert.deepEqual(await tab.evaluate(findSquirclePaint), []);
  } finally {
    await browser.close();
  }
});

test("squircle-paint reads the generated fallback in both browser engines", async () => {
  const generated = await styles(`
    body { margin: 0; background: #eef4fa; }
    .surface { position: absolute; left: 60px; top: 60px; width: 200px; height: 140px; border-radius: 32px; background: #557799; }
    .broken { clip-path: none !important; }
    .layer { position: absolute; inset: 0; background: #cc6655; }
  `);
  const css = generated.replaceAll("(corner-shape: squircle)", "(ouro-check-native-shape: squircle)");
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const context = await browser.newContext({ viewport: { width: 390, height: 300 }, deviceScaleFactor: 2 });
    const tab = await context.newPage();
    await bindCapture(tab);
    try {
      for (const broken of [true, false]) {
        await tab.setContent(`<style>${css}</style><div id="surface" class="surface${broken ? " broken" : ""}"><div class="layer"></div></div>`);
        const computed = await tab.locator("#surface").evaluate((el) => {
          const style = getComputedStyle(el);
          return { radius: style.getPropertyValue("--sq-tl").trim(), clip: style.clipPath, shape: style.getPropertyValue("corner-shape") };
        });
        assert.equal(computed.radius, "32px", `${engine.name()}: fallback radii are active`);
        assert.notEqual(computed.shape, "superellipse(2)", `${engine.name()}: native squircle is inactive`);
        assert.equal(computed.clip === "none", broken, `${engine.name()}: fallback clip is ${broken ? "broken" : "active"}`);
        const found = await tab.evaluate(findSquirclePaint);
        assert.equal(found.length, broken ? 1 : 0, `${engine.name()}: ${broken ? "square fill" : "clipped fill"}`);
      }
    } finally {
      await browser.close();
    }
  }
});



test("squircle-paint restores inline styles and scroll positions when a capture fails", async () => {
  const css = await styles(`
    html { scroll-behavior: smooth; }
    body { height: 1200px; }
    .surface { position: absolute; top: 600px; left: 30px; width: 200px; height: 140px; border-radius: 32px; background: #557799; }
  `);
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 300 } });
  await tab.exposeBinding("__ouroPaintCapture", () => { throw new Error("capture failed"); });
  try {
    await tab.setContent(`<style>${css}</style><div id="surface" class="surface" style="color: navy"></div>`);
    const before = await tab.locator("#surface").getAttribute("style");
    await assert.rejects(tab.evaluate(findSquirclePaint), /capture failed/);
    assert.equal(await tab.locator("#surface").getAttribute("style"), before);
    assert.equal(await tab.evaluate(() => scrollY), 0);
  } finally {
    await browser.close();
  }
});

test("corners-nest finds a popover whose footer paints square corners outside its rounded shape, and passes once it clips", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine, { headless: true });
    const tab = await browser.newPage();
    try {
      await tab.setContent(readFileSync(join(fixtures, "popover-square-corners-fail.html"), "utf8"));
      const broken = await tab.evaluate(findCornerIssues);
      assert.equal(broken.length, 1, engine.name());
      assert.match(broken[0]!.element, /div\.footer in div\.popover/);
      assert.match(broken[0]!.detail, /bottom left: 0px, expected/);
      await tab.setContent(readFileSync(join(fixtures, "popover-square-corners-pass.html"), "utf8"));
      assert.deepEqual(await tab.evaluate(findCornerIssues), [], engine.name());
    } finally {
      await browser.close();
    }
  }
});

test("a page deadline that trips in the painted-corner scan names the slice and the surface it was at", async () => {
  const html = readFileSync(join(fixtures, "squircle-paint-fail.html"), "utf8");
  // Frames stop once the scan has begun, so the scan waits on a frame that never comes.
  const stalled = `<script>setTimeout(() => { window.requestAnimationFrame = () => 0; }, 0);</script>${html}`;
  const folder = site("paint-stall", { "stall.html": stalled });
  const result = await check({ targets: [folder], out: dir("paint-stall"), sizes: [[390, 844]], themes: ["light"], axe: false, measured: false, pageDeadline: 3000, chromium, log: quiet });
  const stuck = result.findings.find((finding) => finding.rule === "not-ready");
  assert.match(stuck?.detail ?? "", /did not finish its checks in 3 s, in findSquirclePaint \(slice 1: surface \d+ of \d+ \(.+\), step \d+: wait \d frames?\)$/);
});

test("a surface that runs past its budget in the painted-corner scan fails naming the surface and the step", async () => {
  const browser = await launchBrowser(chromium, { headless: true });
  const tab = await browser.newPage({ viewport: { width: 390, height: 400 } });
  try {
    await tab.exposeFunction("__ouroPaintCapture", () => Promise.reject(new Error("unused")));
    await tab.setContent(`<script>window.requestAnimationFrame = (run) => setTimeout(() => run(performance.now()), 150);</script><div style="height: 2000px"></div>${readFileSync(join(fixtures, "squircle-paint-fail.html"), "utf8")}`);
    await assert.rejects(tab.evaluate(findSquirclePaint, { surfaceMs: 200 }), /squircle-paint: one surface took over 0\.2 s, at surface \d+ of \d+ \(.+\), step \d+: (?:wait \d frames?|capture)/);
  } finally {
    await browser.close();
  }
});

test("a slice whose tab freezes is run again in a new tab, and a second freeze fails naming the surface", async () => {
  const surface = '<div class="surface"><div class="fill"></div></div>';
  const html = readFileSync(join(fixtures, "squircle-paint-fail.html"), "utf8").replace(surface, `${surface}<div style="height: 16px"></div>${surface}`);
  // Once the scan names a step, the page blocks its own thread, so no timer in it can say so.
  const frozen = `<script>(() => { let at; Object.defineProperty(window, "__ouroPaintAt", { configurable: true, get: () => at, set: (host) => { at = (where) => { if (/step/.test(where)) for (;;); host(where); }; } }); })();</script>${html}`;
  const folder = site("paint-froze", { "froze.html": frozen });
  const lines: string[] = [];
  const result = await check({ targets: [folder], out: dir("paint-froze"), sizes: [[390, 844]], themes: ["light"], axe: false, measured: false, paintSlice: 1, frozenAfter: 1500, chromium, log: (line) => lines.push(line) });
  const froze = result.findings.filter((finding) => finding.rule === "squircle-paint");
  assert.equal(froze.length, 2);
  for (const finding of froze) assert.match(finding.detail, /could not run at 390×844 light: renderer froze on surface \d+ of \d+ \(.+\) \(eval=unanswered, cpu=\[renderer:\d+\.\d{2}s[^\]]*\].*\), with \d+ MB of memory free/);
  assert.equal(lines.filter((line) => /froze at .+ \(eval=unanswered, cpu=\[renderer:[^\]]*\].*\) with \d+ MB of memory free; running it again in a new tab/.test(line)).length, 2);
  assert.equal(lines.filter((line) => /slice 1 starts with \d+ MB of memory free/.test(line)).length, 2);
});

test("a page painted in one scan is watched too: its frozen tab is run again, then named", async () => {
  const surface = '<div class="surface"><div class="fill"></div></div>';
  const html = readFileSync(join(fixtures, "squircle-paint-fail.html"), "utf8").replace(surface, `${surface}<div style="height: 16px"></div>${surface}`);
  const frozen = `<script>(() => { let at; Object.defineProperty(window, "__ouroPaintAt", { configurable: true, get: () => at, set: (host) => { at = (where) => { if (/step/.test(where)) for (;;); host(where); }; } }); })();</script>${html}`;
  const folder = site("paint-froze-whole", { "froze.html": frozen });
  const lines: string[] = [];
  const result = await check({ targets: [folder], out: dir("paint-froze-whole"), sizes: [[390, 844]], themes: ["light"], axe: false, measured: false, frozenAfter: 1500, chromium, log: (line) => lines.push(line) });
  const froze = result.findings.filter((finding) => finding.rule === "squircle-paint");
  assert.equal(froze.length, 1);
  assert.match(froze[0]!.detail, /renderer froze on surface \d+ of \d+ \(.+\) \(eval=unanswered/);
  assert.equal(lines.filter((line) => /froze at .+ \(eval=unanswered.+; running it again in a new tab/.test(line)).length, 1);
});

test("ownCpu reads the process Chromium names for the tab, and calls it idle only when it's known to be while the tab answers nothing", async () => {
  type Sample = Record<number, number> | null;
  const read = async (before: Sample, after: Sample, { names = 1 as number | null, busyTries = 0, answers = false } = {}) => {
    const samples = [before, after];
    const listeners = new Map<string, (payload: unknown) => void>();
    const page = {
      on: (event: string, listener: (payload: unknown) => void) => void listeners.set(event, listener),
      off: () => {},
      detach: async () => {},
      send: async (method: string) => {
        if (method === "Tracing.start" && busyTries-- > 0) throw new Error("Tracing has already been started (possibly in another tab).");
        if (method !== "Tracing.end") return;
        const frames = names === null ? [] : [{ processId: 2 }, { isInPrimaryMainFrame: true, processId: names }];
        listeners.get("Tracing.dataCollected")!({ value: [{ name: "other" }, { name: "TracingStartedInBrowser", args: { data: { frames } } }] });
        listeners.get("Tracing.tracingComplete")!({});
      },
    };
    const cdp = {
      detach: async () => {},
      send: async () => {
        const cpu = samples.shift();
        return cpu ? { processInfo: Object.entries(cpu).map(([id, cpuTime]) => ({ type: "renderer", id: Number(id), cpuTime })) } : {};
      },
    } as unknown as FreezeCdp;
    const tab = { evaluate: () => (answers ? Promise.resolve(1) : new Promise(() => {})), context: () => ({ newCDPSession: async () => page }) };
    return ownCpu(tab, { newBrowserCDPSession: async () => cdp });
  };
  const unknown = { idle: false, answered: false, said: "its own process's CPU is unknown" };
  const idle = { idle: true, answered: false, said: "its own process used 0.01 s of CPU in 0.5 s" };
  assert.deepEqual(await read({ 1: 1, 2: 3 }, { 1: 1.01, 2: 3.5 }), idle, "another tab's process is busy");
  assert.deepEqual(await read({ 1: 1, 2: 3 }, { 1: 1.5, 2: 3 }), { idle: false, answered: false, said: "its own process used 0.50 s of CPU in 0.5 s" }, "another tab's process is idle");
  assert.deepEqual(await read({ 1: 1 }, { 1: 1.01 }, { busyTries: 2 }), idle, "another diagnosis held the trace");
  assert.deepEqual(await read({ 1: 1 }, { 1: 1.01 }, { answers: true }), { idle: false, answered: true, said: `${idle.said}, and it answered again` }, "its script ended after it was found silent");
  assert.deepEqual(await read(null, { 1: 1 }), unknown);
  assert.deepEqual(await read({ 1: 1 }, null), unknown);
  assert.deepEqual(await read({ 1: 1 }, { 2: 1 }), unknown, "its process went");
  assert.deepEqual(await read({ 1: 1 }, { 1: 1 }, { names: null }), unknown, "Chromium named no process");
  assert.deepEqual(await ownCpu({ evaluate: async () => 1, context: () => ({}) }, {}), { ...unknown, answered: true }, "it answered, whatever its process does");
});

test("diagnoseVisit names stuck tabs one after another, and a tab that was only busy doesn't speak for a frozen one", async () => {
  let tracing = false;
  let refused = 0;
  let pids = 0;
  const cdp = { on: () => {}, off: () => {}, detach: async () => {}, send: async (method: string) => (method === "SystemInfo.getProcessInfo" ? { processInfo: Array.from({ length: 20 }, (_, id) => ({ type: "renderer", id, cpuTime: 1 })) } : {}) } as unknown as FreezeCdp;
  const never = new Promise<never>(() => {});
  const tab = (answers: (unknown | undefined)[], state?: string) => {
    const pid = pids++;
    return {
      evaluate: (script: string) => (script === "document.readyState" ? Promise.resolve(state ?? never) : answers.length ? Promise.resolve(answers.shift()).then((said) => said ?? never) : never),
      context: () => ({
        newCDPSession: async () => {
          const listeners = new Map<string, (payload: unknown) => void>();
          return {
            on: (event: string, listener: (payload: unknown) => void) => void listeners.set(event, listener),
            off: () => {},
            detach: async () => {},
            send: async (method: string) => {
              if (method === "Tracing.start") {
                if (tracing) {
                  refused++;
                  throw new Error("Tracing has already been started (possibly in another tab).");
                }
                tracing = true;
                await new Promise((done) => setTimeout(done, 50));
              } else if (method === "Tracing.end") {
                tracing = false;
                listeners.get("Tracing.dataCollected")!({ value: [{ name: "TracingStartedInBrowser", args: { data: { frames: [{ isInPrimaryMainFrame: true, processId: pid }] } } }] });
              }
            },
          };
        },
      }),
    };
  };
  const browser = { newBrowserCDPSession: async () => cdp };
  const many = await diagnoseVisit(new Map(Array.from({ length: 7 }, (_, n) => [tab([]), `step ${n}`])), browser);
  assert.equal(many.froze, true, many.said);
  assert.equal(refused, 0);
  // Silent when first asked, then drawing: one is asked twice, and the other still answers nothing.
  const busy = await diagnoseVisit(new Map([[tab([undefined, "frame"]), "busy"], [tab([]), "frozen"]]), browser);
  assert.deepEqual([busy.froze, busy.step], [true, "frozen"], busy.said);
  const alone = await diagnoseVisit(new Map([[tab([undefined, "frame"]), "busy"]]), browser);
  assert.deepEqual([alone.froze, alone.step], [false, "busy"], alone.said);
  for (const [state, froze] of [["complete", true], ["loading", false]] as const) {
    const drawn = await diagnoseVisit(new Map([[tab(["no-frame", "no-frame"], state), "blank"]]), browser);
    assert.equal(drawn.froze, froze, drawn.said);
  }
  const beside = await diagnoseVisit(new Map([[tab(["no-frame", "no-frame"], "loading"), "loading"], [tab([]), "frozen"]]), browser);
  assert.deepEqual([beside.froze, beside.step], [true, "frozen"], beside.said);
});

test("diagnoseVisit goes by whether a tab had loaded when it was first asked, not by what arrives while it is read", async () => {
  let state = "loading";
  const late = { evaluate: async (script: string) => (script === "document.readyState" ? state : ((state = "complete"), "no-frame")), context: () => ({}) };
  const read = await diagnoseVisit(new Map([[late, "opening the page"]]), {});
  assert.deepEqual([read.froze, read.said], [false, "eval=no-frame, readyState=loading"]);
  const busy = new Promise((done) => setTimeout(done, 1200));
  const slow = { evaluate: async (script: string) => (await busy, script === "document.readyState" ? "complete" : "no-frame"), context: () => ({}) };
  const blank = await diagnoseVisit(new Map([[slow, "measure"]]), {});
  assert.deepEqual([blank.froze, blank.said], [true, "eval=no-frame, readyState=complete"], "busy when first asked, then blank");
});

test("shareReading hands everyone who asks during a reading that one, and reads again once it is done", async () => {
  const visit: { reading?: Promise<number> } = {};
  let reads = 0;
  const read = async () => ++reads;
  assert.deepEqual(await Promise.all([shareReading(visit, read), shareReading(visit, read)]), [1, 1]);
  assert.equal(await shareReading(visit, read), 2);
});

test("measureMotion gives the next reading its turn once a hung one's visit is over", async () => {
  let end = () => {};
  const ended = new Promise<void>((done) => (end = done));
  const read: string[] = [];
  void measureMotion(() => new Promise(() => {}), ended);
  const next = measureMotion(async () => void read.push("next"));
  await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual(read, []);
  end();
  await next;
  assert.deepEqual(read, ["next"]);
});

test("measureMotion keeps readings apart when a visit ends while its own reading waits, and never starts that one", async () => {
  let end = () => {};
  const ended = new Promise<void>((done) => (end = done));
  let finish = () => {};
  const read: string[] = [];
  const running = measureMotion(() => new Promise<void>((done) => (finish = done)).then(() => void read.push("running")));
  const waiting = measureMotion(async () => void read.push("waiting"), ended).catch((problem: Error) => problem.message);
  const next = measureMotion(async () => void read.push("next"));
  end();
  await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual(read, []);
  finish();
  await Promise.all([running, next]);
  assert.deepEqual(read, ["running", "next"]);
  assert.equal(await waiting, "the visit is over");
});

test("diagnoseFreeze gives up on a trace the browser never hands over", async () => {
  const cdp = {
    on: (_event: string, listener: (payload: unknown) => void) => void setTimeout(() => listener({ stream: "s" }), 0),
    off: () => {},
    detach: async () => {},
    send: (method: string) => (method === "IO.read" ? new Promise(() => {}) : Promise.resolve({})),
  } as unknown as FreezeCdp;
  assert.equal(await diagnoseFreeze({ evaluate: async () => "frame" } as never, { newBrowserCDPSession: async () => cdp }, 20), "eval=frame");
});

test("diagnoseFreeze reports eval state, renderer CPU delta, and Chromium compositor scheduler state without throwing", async () => {
  const makeCdp = (opts: {
    procs?: Array<{ processInfo?: Array<{ type: string; id: number; cpuTime: number }> } | null>;
    tracingFail?: boolean;
    stream?: string | null;
    endReject?: boolean;
    endTimeout?: boolean;
    chunks?: Array<{ data?: string; eof?: boolean } | null | Error>;
    closeReject?: boolean;
  }): FreezeCdp => {
    const listeners = new Map<string, Set<(payload: unknown) => void>>();
    let procIndex = 0;
    let chunkIndex = 0;
    return {
      on(event, fn) {
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event)!.add(fn);
      },
      off(event, fn) {
        listeners.get(event)?.delete(fn);
      },
      async send(method) {
        if (method === "SystemInfo.getProcessInfo") return opts.procs?.[procIndex++] ?? null;
        if (method === "Tracing.start") {
          if (opts.tracingFail) throw new Error("tracing off");
          return {};
        }
        if (method === "Tracing.end") {
          if (opts.endReject) throw new Error("end failed");
          if (!opts.endTimeout) {
            queueMicrotask(() => {
              for (const fn of [...(listeners.get("Tracing.tracingComplete") ?? [])]) {
                fn(opts.stream === null ? {} : { stream: opts.stream ?? "s1" });
              }
            });
          }
          return {};
        }
        if (method === "IO.read") {
          const next = opts.chunks?.[chunkIndex++] ?? { eof: true };
          if (next instanceof Error) throw next;
          return next;
        }
        if (method === "IO.close") {
          if (opts.closeReject) throw new Error("close failed");
          return {};
        }
        return {};
      },
      async detach() {
        return {};
      },
    };
  };

  // No CDP session (for example WebKit) or a session open that rejects returns only the eval state.
  assert.equal(await diagnoseFreeze({ evaluate: async () => "frame" } as never, {}, 20), "eval=frame");
  assert.equal(await diagnoseFreeze({ evaluate: async () => "no-frame" } as never, { newBrowserCDPSession: async () => { throw new Error("no cdp"); } }, 20), "eval=no-frame");

  // Full Chromium freeze: unresponsive eval, renderer + GPU CPU deltas sorted descending, and compositor scheduler state across multiple stream chunks.
  const schedulerLine = '{"begin_main_frame_state":"READY_TO_COMMIT","has_pending_tree":true,"pending_tree_is_ready_for_activation":false}';
  const full = await diagnoseFreeze(
    { evaluate: () => new Promise(() => {}) } as never,
    {
      newBrowserCDPSession: async () =>
        makeCdp({
          procs: [
            { processInfo: [{ type: "browser", id: 1, cpuTime: 1 }, { type: "GPU", id: 2, cpuTime: 2.0 }, { type: "renderer", id: 3, cpuTime: 5.0 }] },
            { processInfo: [{ type: "browser", id: 1, cpuTime: 1.5 }, { type: "GPU", id: 2, cpuTime: 2.1 }, { type: "renderer", id: 3, cpuTime: 5.45 }, { type: "renderer", id: 4, cpuTime: 0.2 }] },
          ],
          chunks: [{}, { data: schedulerLine.slice(0, 40), eof: false }, { data: schedulerLine.slice(40), eof: true }],
        }),
    },
    20,
  );
  assert.equal(full, "eval=unanswered, cpu=[renderer:0.45s,GPU:0.10s], scheduler=READY_TO_COMMIT(pending=true,ready=false)");

  // Missing process samples, empty renderer list, tracing failure, and non-matching trace all degrade cleanly.
  assert.equal(
    await diagnoseFreeze(
      { evaluate: async () => "frame" } as never,
      { newBrowserCDPSession: async () => makeCdp({ procs: [{ processInfo: [] }, { processInfo: [] }], tracingFail: true }) },
      20,
    ),
    "eval=frame",
  );
  assert.equal(
    await diagnoseFreeze(
      { evaluate: async () => "no-frame" } as never,
      { newBrowserCDPSession: async () => makeCdp({ procs: [null, null], chunks: [{ data: "{}", eof: true }] }) },
      20,
    ),
    "eval=no-frame",
  );
  assert.equal(
    await diagnoseFreeze(
      { evaluate: async () => "frame" } as never,
      { newBrowserCDPSession: async () => makeCdp({ procs: [{ processInfo: [] }, null], tracingFail: true }) },
      20,
    ),
    "eval=frame",
  );

  // readSchedulerTrace edge cases: no stream, Tracing.end rejection, timeout, IO.read failure, non-eof cap, and IO.close failure.
  assert.equal(await readSchedulerTrace(makeCdp({ stream: null }), 50), null);
  assert.equal(await readSchedulerTrace(makeCdp({ endReject: true }), 50), null);
  assert.equal(await readSchedulerTrace(makeCdp({ endTimeout: true }), 20), null);
  assert.equal(await readSchedulerTrace(makeCdp({ chunks: [new Error("read failed")], closeReject: true }), 50), null);
  assert.equal(await readSchedulerTrace(makeCdp({ chunks: Array.from({ length: 10 }, () => ({ data: "x", eof: false })) }), 50), null);
});

test("a page painted in one scan, with no slicing, finishes and judges its surfaces", async () => {
  const folder = site("paint-one-scan", { "one.html": readFileSync(join(fixtures, "squircle-paint-fail.html"), "utf8") });
  const result = await check({ targets: [folder], out: dir("paint-one-scan"), sizes: [[390, 844]], themes: ["light"], axe: false, measured: false, chromium, log: quiet });
  assert.equal(result.findings.filter((finding) => /needs a screenshot capture/.test(finding.detail)).length, 0);
  assert.ok(result.findings.some((finding) => finding.rule === "squircle-paint"));
});

test("a slice whose scan throws is reported with the error's own message, and is not run again as a freeze", async () => {
  const surface = '<div class="surface"><div class="fill"></div></div>';
  const html = readFileSync(join(fixtures, "squircle-paint-fail.html"), "utf8").replace(surface, `${surface}<div style="height: 16px"></div>${surface}`);
  const broken = `<script>(() => { let at; Object.defineProperty(window, "__ouroPaintAt", { configurable: true, get: () => at, set: (host) => { at = (where) => { if (/step/.test(where)) throw new Error("page broke"); host(where); }; } }); })();</script>${html}`;
  const folder = site("paint-throws", { "throws.html": broken });
  const lines: string[] = [];
  const result = await check({ targets: [folder], out: dir("paint-throws"), sizes: [[390, 844]], themes: ["light"], axe: false, measured: false, paintSlice: 1, frozenAfter: 1500, chromium, log: (line) => lines.push(line) });
  const failed = result.findings.filter((finding) => finding.rule === "squircle-paint" && /could not run/.test(finding.detail));
  assert.ok(failed.length > 0);
  for (const finding of failed) assert.match(finding.detail, /page broke/);
  assert.equal(lines.filter((line) => /froze at|renderer froze/.test(line)).length, 0);
});

test("watchFreeze settles with a RendererFroze when its ticks stop, and passes work that ticks or ends first", async () => {
  let ticks = 0;
  const moving = setInterval(() => ticks++, 20);
  try {
    assert.equal(await watchFreeze(new Promise((done) => setTimeout(() => done("done"), 400)), () => ticks, 100), "done");
    assert.ok((await watchFreeze(new Promise(() => {}), () => 0, 100)) instanceof RendererFroze);
    await assert.rejects(watchFreeze(Promise.reject(new Error("boom")), () => 0, 100), /boom/);
  } finally {
    clearInterval(moving);
  }
});

test("cdpPaintCapture sends one fast Page.captureScreenshot clip, falls back to viewport offsets, and bounds hangs by timeout", async () => {
  const calls: Array<{ method: string; params: unknown }> = [];
  const cdp: PaintCdp = {
    async send(method, params) {
      calls.push({ method, params });
      return { data: "BASE64PNG" };
    },
    async detach() {},
  };
  assert.equal(await cdpPaintCapture(cdp, { x: 10, y: 20, width: 120, height: 80, pageX: 10, pageY: 1020 }), "BASE64PNG");
  assert.equal(await cdpPaintCapture(cdp, { x: 5, y: 8, width: 64, height: 48 }), "BASE64PNG");
  assert.deepEqual(calls, [
    { method: "Page.captureScreenshot", params: { format: "png", clip: { x: 10, y: 1020, width: 120, height: 80, scale: 1 }, captureBeyondViewport: false, optimizeForSpeed: true } },
    { method: "Page.captureScreenshot", params: { format: "png", clip: { x: 5, y: 8, width: 64, height: 48, scale: 1 }, captureBeyondViewport: false, optimizeForSpeed: true } },
  ]);
  const stalled: PaintCdp = { send: () => new Promise(() => {}), detach: async () => {} };
  await assert.rejects(cdpPaintCapture(stalled, { x: 0, y: 0, width: 20, height: 20 }, 20), /Timeout 20ms exceeded/);
  const broken: PaintCdp = { send: async () => { throw new Error("target closed"); }, detach: async () => {} };
  await assert.rejects(cdpPaintCapture(broken, { x: 0, y: 0, width: 20, height: 20 }, 50), /target closed/);
});

test("check captures scrolled animated squircle paint via CDP on Chromium and falls back to Playwright screenshots on WebKit", async () => {
  const html = page(
    `<div style="height: 1000px"></div>` +
    `<div id="clean" style="position:relative;width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle;overflow:hidden"><span class="spin"></span></div>` +
    `<div id="leak" style="position:relative;margin-top:24px;width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle"><div style="position:absolute;inset:0;background:#d11"></div></div>`,
    `<style>@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } } .spin { display:block; width:16px; height:16px; background:#06c; animation: spin 0.2s linear infinite; }</style>`,
  );
  const webkitFail = page(
    `<div id="leak" style="position:relative;width:160px;height:120px;background:#fff;border-radius:28px;corner-shape:squircle;--sq-tl:28px;--sq-tr:28px;--sq-br:28px;--sq-bl:28px"><div style="position:absolute;inset:0;background:#d11"></div></div>`,
  );
  const folder = site("paint-cdp-and-webkit", { "scrolled.html": html, "webkit-fail.html": webkitFail });
  const cdpRun = await check({ targets: [folder], pages: "scrolled.html", out: dir("paint-cdp"), sizes: [[390, 844], [3840, 2160]], themes: ["light"], axe: false, measured: false, chromium, log: quiet });
  const cdpPaint = cdpRun.findings.filter((finding) => finding.rule === "squircle-paint");
  assert.deepEqual(cdpPaint.map((finding) => `${finding.width}:${finding.element}`).sort(), ["3840:div#leak", "390:div#leak"]);
  const webkitRun = await check({ targets: [folder], pages: "webkit-fail.html", out: dir("paint-webkit"), sizes: [[390, 844]], themes: ["light"], axe: false, measured: false, engine: "webkit", chromium: webkit, log: quiet });
  assert.deepEqual(webkitRun.findings.filter((finding) => finding.rule === "squircle-paint").map((finding) => finding.element), ["div#leak"]);
});

test("hard-corner runs only where ouro-check.json declares rounded corners, naming the theme's radius and the surfaces it rounds too little", async () => {
  // A theme with Fluent's 6px radius: its menu rounds on the md step and its button on the sm step.
  const html = page(
    `<h1>Models</h1><div role="menu" aria-label="Models" class="menu">Opus 5.5</div><button type="button" class="send">Send</button>`,
    `<style>:root { --radius: 6px } body { background: #f3f3f3 } .menu { box-sizing: border-box; width: 200px; height: 40px; padding: 8px; background: #fff; border-radius: calc(var(--radius) * 0.8) }
      .send { display: block; margin-top: 16px; width: 96px; height: 40px; border: 0; padding: 0; background: #5b5fc7; color: #fff; font: inherit; border-radius: calc(var(--radius) * 0.6) }</style>`,
  );
  const options = { targets: [site("hard-corner", { "index.html": html })], sizes: [[390, 844]] as [number, number][], themes: ["light"], axe: false as const, measured: false, chromium, log: quiet };
  const square = await check({ ...options, out: dir("hard-corner-square") });
  assert.deepEqual(square.findings.filter((f) => f.rule === "hard-corner"), [], "a theme that declares no corner family keeps its square corners");
  const rounded = await check({ ...options, out: dir("hard-corner-rounded"), config: { corners: "rounded" } });
  assert.deepEqual(rounded.findings.filter((f) => f.rule === "hard-corner").map((f) => [f.element, f.detail]).sort(), [
    [":root --radius", "6px, so the md step Ouro's fields and listboxes round with draws 4.8px, under 6px: give the theme a --radius of 7.5px or more"],
    ['button.send "Send"', "its corners 3.6px on a 96×40 control, under the 6px a rounded theme draws: round it on the theme's radius steps (rounded-ouro-*)"],
    ['div.menu[role=menu] "Models"', "its corners 4.8px on a 200×40 popup, under the 6px a rounded theme draws: round it on the theme's radius steps (rounded-ouro-*)"],
  ]);
  assert.equal(rounded.shots[0]!.rules, square.shots[0]!.rules + 1);
});

test("hard-corner holds a popup the walk opens to the rounded theme", async () => {
  const html = page(
    `<h1>Models</h1><button id="open" type="button" aria-expanded="false" aria-controls="menu" class="trigger">Opus</button><div id="menu" role="menu" aria-label="Models" class="menu" hidden>Opus 5.5</div>
    <script>
      const open = document.getElementById("open");
      const menu = document.getElementById("menu");
      open.addEventListener("click", () => { menu.hidden = false; open.setAttribute("aria-expanded", "true"); });
      document.addEventListener("keydown", (event) => { if (event.key === "Escape") { menu.hidden = true; open.setAttribute("aria-expanded", "false"); } });
    </script>`,
    `<style>body { background: #f3f3f3 } .trigger { border: 0; padding: 8px 16px; background: #fff; font: inherit; border-radius: 12px }
      .menu { margin-top: 8px; width: 200px; padding: 8px; background: #fff; border-radius: 3px }</style>`,
  );
  const result = await check({ targets: [site("hard-corner-walk", { "index.html": html })], out: dir("hard-corner-walk"), sizes: [[390, 844]], themes: ["light"], axe: false, config: { corners: "rounded" }, chromium, log: quiet });
  assert.deepEqual(result.findings.filter((f) => f.rule === "hard-corner").map((f) => f.element), ['opening button#open "Opus": div#menu.menu[role=menu] "Models"']);
});

test("ring-nest reports a clipped button and a clipped wrapped link in Chromium and WebKit, and nothing for rings that fit", async () => {
  const rings = (room: number) => page(
    `<h1>Rings</h1><div class="box"><button id="save">Save</button></div><div class="box"><a id="guide" href="#x">the guide<br>to focus rings</a></div><div class="box"><button id="ouro" data-ouro="button">Share</button></div>`,
    `<style>.box { width: max-content; margin: 16px 0; padding: ${room}px; overflow: hidden } button { min-height: 48px; border: 0 } a { line-height: 48px }
      button:focus-visible, a:focus-visible { outline: 2px solid #111; outline-offset: 2px }
      /* As ouro-base hides Ouro's rings until the first press or key. */
      :root:not([data-ouro-input-seen]) [data-ouro]:focus-visible { outline-style: none }</style>`,
  );
  const folder = site("ring-nest", { "cut.html": rings(0), "fits.html": rings(4) });
  for (const [name, browser] of [["chromium", { chromium }], ["webkit", { engine: "wkwebview" as const, chromium: webkit }]] as const) {
    const report = await check({ targets: [folder], out: dir(`ring-nest-${name}`), sizes: [[390, 844]], themes: ["light"], axe: false, measured: false, log: quiet, ...browser });
    const rings = report.findings.filter((finding) => finding.rule === "ring-nest");
    assert.deepEqual(rings.map((finding) => [finding.page, finding.element]).sort(), [["/cut.html", "a#guide focus ring"], ["/cut.html", "button#ouro focus ring"], ["/cut.html", "button#save focus ring"]], name);
  }
});
