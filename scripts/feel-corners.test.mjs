import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { webkit } from "playwright";
import { judge, readKnown, storiesToMeasure, totals, writeKnown } from "../feel/corners-known.mts";
import { gaps } from "../feel/gaps.mts";
import { buildAll, open, work } from "../feel/engines.mts";
import { stateCss } from "../feel/fixture/states.ts";
import { serveWithProbe } from "../feel/service.mts";
import { fallbackCss } from "../test/squircle-fallback.ts";
import { scratchDir } from "./scratch.mjs";

const corners = (...args) => cornersOf("button/Playground", ...args);
const cornersOf = async (story, ...args) => {
  // The measure opens Playwright's WebKit; importing it here also runs this file where CI has browsers (scripts/shard.mjs).
  assert.ok(existsSync(webkit.executablePath()), `Playwright's WebKit is not installed at ${webkit.executablePath()}: run pnpm exec playwright install webkit.`);
  const out = scratchDir("feel-corners-");
  const run = await new Promise((resolve) => {
    const child = spawn(process.execPath, ["feel/corners.mts", "--story", story, "--scale", "1", "--out", out, ...args], { env: { ...process.env, OURO_FEEL_WORK: scratchDir("feel-corners-work-") } });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("close", (status) => resolve({ status, output }));
  });
  return { status: run.status, output: run.output, out, report: existsSync(join(out, "corners-report.json")) ? JSON.parse(readFileSync(join(out, "corners-report.json"), "utf8")) : undefined };
};

// Both sweeps start together on first use, so the two tests that read them cost one sweep's time between them.
let sweeps;
const sweepsOnce = () => {
  sweeps ??= (() => {
    // An empty known file gives every story a budget of none.
    const none = join(scratchDir("feel-corners-known-"), "known.json");
    writeFileSync(none, JSON.stringify({ reason: "", issue: 0, budgets: {} }));
    return { noise: corners("--noise-check"), known: corners("--known", none) };
  })();
  return sweeps;
};

test("Ouro Feel's corner page draws hover, focus and active as classes, so a host with no pointer pictures them", () => {
  const css = ".b:hover{color:red}.b:focus-visible{outline:1px}.b:focus{outline:2px}.b:focus-within{outline:3px}.b:active{scale:.9}";
  assert.equal(stateCss(css, "hover"), ".b.ouro-feel-hover{color:red}.b:focus-visible{outline:1px}.b:focus{outline:2px}.b:focus-within{outline:3px}.b:active{scale:.9}");
  assert.equal(stateCss(css, "focus"), ".b:hover{color:red}.b.ouro-feel-focus{outline:1px}.b.ouro-feel-focus{outline:2px}.b:focus-within{outline:3px}.b:active{scale:.9}");
  assert.equal(stateCss(css, "active"), ".b.ouro-feel-hover{color:red}.b:focus-visible{outline:1px}.b:focus{outline:2px}.b:focus-within{outline:3px}.b.ouro-feel-active{scale:.9}");
  assert.equal(stateCss(css, "rest"), css);
  assert.equal(stateCss(css, "disabled"), css);
});

test("Ouro Feel's corner page rewrites a state's pseudo-class and leaves a Tailwind variant's escaped class name and the hover media feature alone, so its rule still matches", () => {
  const css = String.raw`.not-data-disabled\:active\:x:not([data-disabled]):active{a:1}.pointer-fine\:hover\:y:hover{b:1}.focus-visible\:z:focus-visible{c:1}`;
  assert.equal(stateCss(css, "active"), String.raw`.not-data-disabled\:active\:x:not([data-disabled]).ouro-feel-active{a:1}.pointer-fine\:hover\:y.ouro-feel-hover{b:1}.focus-visible\:z:focus-visible{c:1}`);
  assert.equal(stateCss(css, "focus"), String.raw`.not-data-disabled\:active\:x:not([data-disabled]):active{a:1}.pointer-fine\:hover\:y:hover{b:1}.focus-visible\:z.ouro-feel-focus{c:1}`);
  const escaped = String.raw`.active\:bg-\[var\(--x\)\]:active{f:1}.hover\:bg-primary\/80:hover{g:1}.active\:scale-\[0\.98\]:active{h:1}.group:hover .group-hover\:x{i:1}`;
  assert.equal(stateCss(escaped, "active"), String.raw`.active\:bg-\[var\(--x\)\].ouro-feel-active{f:1}.hover\:bg-primary\/80.ouro-feel-hover{g:1}.active\:scale-\[0\.98\].ouro-feel-active{h:1}.group.ouro-feel-hover .group-hover\:x{i:1}`);
  assert.equal(stateCss("@media (hover:hover){.h\\:w:hover{d:1}}@media (any-hover: hover){.v:hover{e:1}}", "hover"), "@media (hover:hover){.h\\:w.ouro-feel-hover{d:1}}@media (any-hover: hover){.v.ouro-feel-hover{e:1}}");
});

test("Ouro Feel's corner page forces the squircle fallback as an engine without corner-shape reads the stylesheet", () => {
  const css = fallbackCss("@supports (corner-shape: squircle){.a{x:1}}@supports not (corner-shape:squircle){.a{y:1}}");
  assert.match(css, /@supports \(ouro-native-corner-shape: squircle\)\{\.a\{x:1\}\}@supports not \(ouro-native-corner-shape: squircle\)/);
  assert.match(css, /corner-shape: round !important/);
});

test("Ouro Feel's synthetic focus pictures the keyboard outline in both corner modes", { timeout: 300_000 }, async () => {
  const probe = await buildAll();
  const service = await serveWithProbe(join(work, "page"), probe);
  const browser = await webkit.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${service.url}corners.html`);
    await page.waitForFunction(() => globalThis.ouroFeelCalls);
    await page.evaluate(() => globalThis.ouroFeelCalls.mount("button/Playground"));
    for (const mode of ["own", "fallback"]) {
      await page.evaluate((mode) => globalThis.ouroFeelCalls.set("focus", "light", mode), mode);
      const outline = await page.locator('[data-ouro-control="button"]').first().evaluate((element) => globalThis.getComputedStyle(element).outlineStyle);
      assert.equal(outline, "solid", mode);
    }
  } finally {
    await browser.close();
    service.close();
  }
});

test("Ouro Feel's corner page sizes the fallback's hosts as an app does, so a wide short box gets circular corners, and stops sizing when the mode changes", { timeout: 300_000 }, async () => {
  const probe = await buildAll();
  const service = await serveWithProbe(join(work, "page"), probe);
  const browser = await webkit.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${service.url}corners.html?fixtures`);
    await page.waitForFunction(() => globalThis.ouroFeelCalls);
    await page.evaluate(() => globalThis.ouroFeelCalls.mount("fixture/DashedRight"));
    const cap = () => page.evaluate(() => globalThis.document.querySelector('[data-ouro="fixture"]').style.getPropertyValue("--sq-m"));
    await page.evaluate(() => globalThis.ouroFeelCalls.set("rest", "light", "fallback"));
    await page.waitForFunction(() => globalThis.document.querySelector('[data-ouro="fixture"]').style.getPropertyValue("--sq-m") !== "");
    assert.equal(await cap(), "36px");
    await page.evaluate(() => globalThis.ouroFeelCalls.set("rest", "light", "own"));
    await page.evaluate(() => globalThis.document.querySelector('[data-ouro="fixture"]').style.removeProperty("--sq-m"));
    await page.evaluate(() => (globalThis.document.querySelector('[data-ouro="fixture"]').style.width = "100px"));
    await page.evaluate(() => new Promise((resolve) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve))));
    assert.equal(await cap(), "");
  } finally {
    await browser.close();
    service.close();
  }
});

test("Ouro Feel's corner page draws a dashed or dotted border solid in both corner modes, in the same width and colour, so a dash offset is not a gap", { timeout: 300_000 }, async () => {
  const probe = await buildAll();
  const service = await serveWithProbe(join(work, "page"), probe);
  const browser = await webkit.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${service.url}corners.html`);
    await page.waitForFunction(() => globalThis.ouroFeelCalls);
    const probeBorders = () =>
      page.evaluate(() => {
        const styles = [...globalThis.document.querySelectorAll("[data-ouro-part]")].map((el) => globalThis.getComputedStyle(el));
        return styles.flatMap((s) => ["top", "right", "bottom", "left"].map((side) => `${s.getPropertyValue(`border-${side}-style`)}|${s.getPropertyValue(`border-${side}-width`)}|${s.getPropertyValue(`border-${side}-color`)}`));
      });
    await page.evaluate(() => globalThis.ouroFeelCalls.mount("time-grid/BackgroundEvents"));
    await page.evaluate(() => {
      const bar = globalThis.document.createElement("div");
      bar.id = "dash-probe";
      bar.style.cssText = "border-left: 3px dashed rgb(0, 100, 200); border-top: 2px dotted rgb(0, 100, 200); width: 20px; height: 20px";
      globalThis.document.body.append(bar);
    });
    const before = await page.locator("#dash-probe").evaluate((el) => ({ left: globalThis.getComputedStyle(el).borderLeftStyle, top: globalThis.getComputedStyle(el).borderTopStyle }));
    assert.deepEqual(before, { left: "dashed", top: "dotted" });
    for (const mode of ["own", "fallback"]) {
      await page.evaluate((mode) => globalThis.ouroFeelCalls.set("rest", "light", mode), mode);
      await page.evaluate(() => {
        if (!globalThis.document.getElementById("dash-probe")) {
          const bar = globalThis.document.createElement("div");
          bar.id = "dash-probe";
          bar.style.cssText = "border-left: 3px dashed rgb(0, 100, 200); border-top: 2px dotted rgb(0, 100, 200); width: 20px; height: 20px";
          globalThis.document.body.append(bar);
        }
        globalThis.ouroFeelCalls.solidBorders();
      });
      const after = await page.locator("#dash-probe").evaluate((el) => {
        const s = globalThis.getComputedStyle(el);
        return [s.borderLeftStyle, s.borderLeftWidth, s.borderLeftColor, s.borderTopStyle, s.borderTopWidth, s.borderTopColor];
      });
      assert.deepEqual(after, ["solid", "3px", "rgb(0, 100, 200)", "solid", "2px", "rgb(0, 100, 200)"], mode);
      assert.ok(!(await probeBorders()).some((b) => /^(dashed|dotted)\|[^0]/.test(b)), `${mode}: no dashed or dotted border with a width is left`);
    }
  } finally {
    await browser.close();
    service.close();
  }
});

test("Ouro Feel's corner measure reads a dashed box with the right fallback radius as the antialiasing sliver only and still fails one with a wrong fallback radius", { timeout: 300_000 }, async () => {
  const none = join(scratchDir("feel-corners-known-"), "known.json");
  writeFileSync(none, JSON.stringify({ reason: "", issue: 0, budgets: {} }));
  const [right, wrong] = await Promise.all([cornersOf("fixture/DashedRight", "--fixtures", "--known", none), cornersOf("fixture/DashedWrongRadius", "--fixtures", "--known", none)]);
  assert.ok(right.report?.measured > 0, right.output);
  assert.ok(wrong.report?.measured > 0, wrong.output);
  // A right radius leaves only the sliver along the curve that antialiasing leaves (a few pixels a corner); a wrong radius leaves several times that, which is what the budgets count.
  const gaps = (run) => run.report.findings.reduce((sum, f) => sum + f.gaps, 0);
  assert.ok(gaps(right) <= 10, `a dashed box whose fallback radius is right has only the antialiasing sliver (${gaps(right)} gap pixels)`);
  assert.ok(gaps(wrong) > 2 * gaps(right), `a dashed box with a wrong fallback radius has several times as many (${gaps(wrong)} against ${gaps(right)})`);
  assert.equal(wrong.status, 1, wrong.output);
});

test("Ouro Feel's corner measure reports the same corners in the same order from several pages as from one", { timeout: 300_000 }, async () => {
  // The first story has controls, so it is pictured in each state; the second has none and is done long before it.
  const stories = ["button/TonesAndVariants", "fixture/DashedWrongRadius"];
  const both = (pages) => cornersOf(stories[0], "--story", stories[1], "--fixtures", "--pages", pages);
  const [one, two] = await Promise.all([both("1"), both("2")]);
  const finished = ({ output }) => [...output.matchAll(/^(\S+) in webkit at 1x: pictured$/gm)].map((line) => line[1]);
  assert.deepEqual(finished(one), stories, one.output);
  assert.deepEqual(finished(two), [...stories].reverse(), two.output);
  assert.deepEqual([...new Set(one.report.findings.map((f) => f.story))], stories);
  assert.deepEqual(two.report, one.report, two.output);
});

test("Ouro Feel's engine fails what waits for a browser that ended, instead of waiting for it", { timeout: 300_000 }, async () => {
  const probe = await buildAll();
  const service = await serveWithProbe(join(work, "page"), probe);
  const launch = webkit.launch;
  let browser;
  webkit.launch = async (...args) => (browser = await launch.apply(webkit, args));
  try {
    const hello = service.hello();
    await open({ engine: "webkit", url: `${service.url}corners.html`, service, size: { width: 300, height: 200 } });
    await hello;
    const waiting = service.send({ type: "call", name: "mount", args: ["button/Playground"] });
    await Promise.all([assert.rejects(waiting, /webkit ended while its page was open/), browser.close()]);
  } finally {
    webkit.launch = launch;
    await browser?.close();
    service.close();
  }
});

test("Ouro Feel's corner measure sees no difference between two pictures of the same corners, so every difference it reports is paint", { timeout: 300_000 }, async () => {
  const { status, output, report } = await sweepsOnce().noise;
  assert.ok(report, output);
  assert.ok(report.measured > 0, "it measured squircle corners");
  assert.deepEqual(report.findings, []);
  assert.equal(status, 0, output);
});

test("Ouro Feel's corner measure names each differing corner's story, element, state, scheme and scale, with its crop, and fails on any", { timeout: 300_000 }, async () => {
  const { status, output, out, report } = await sweepsOnce().known;
  assert.ok(report, output);
  assert.ok(report.measured > 0, "it measured squircle corners");
  for (const finding of report.findings) {
    assert.equal(finding.story, "button/Playground");
    assert.ok(["tl", "tr", "br", "bl"].includes(finding.corner));
    assert.ok(["rest", "hover", "focus", "active", "disabled"].includes(finding.state));
    assert.ok(finding.gaps > 0 && finding.pixels >= finding.gaps / 2 && finding.element && finding.scheme && finding.scale === 1);
    if (finding.crop) assert.ok(existsSync(join(out, finding.crop)), finding.crop);
  }
  assert.equal(status, report.findings.length > 0 ? 1 : 0, output);
});

test("Ouro Feel's corner budgets fail a story over its budget in gap pixels or unlisted with gaps, name one under, and judge only what was measured", () => {
  const found = totals([{ story: "a/S", scale: 2, gaps: 30 }, { story: "a/S", scale: 2, gaps: 20 }, { story: "b/S", scale: 2, gaps: 5 }, { story: "c/S", scale: 2, gaps: 1 }]);
  assert.deepEqual(found.get(2), { "a/S": 50, "b/S": 5, "c/S": 1 });
  const known = { reason: "r", issue: 1, budgets: { webkit: { 2: { "a/S": 50, "b/S": 9, "d/S": 7 } } } };
  const measured = new Map([[2, new Set(["a/S", "b/S", "c/S", "d/S"])]]);
  const verdict = judge(known, "webkit", measured, found);
  assert.deepEqual(verdict.over, [{ story: "c/S", scale: 2, gaps: 1, budget: 0 }]);
  assert.deepEqual(verdict.under.map((r) => r.story), ["b/S", "d/S"]);
  // Another engine's budgets, or a scale that was not measured, are not this run's.
  assert.equal(judge(known, "wkwebview", measured, found).over.length, 3);
  assert.deepEqual(judge(known, "webkit", new Map([[1, new Set(["a/S"])]]), found), { over: [], under: [] });
  // Writing keeps the reason and other scales, drops a story with no difference, and the written file passes the same run.
  const path = join(scratchDir("feel-corners-known-"), "known.json");
  writeFileSync(path, JSON.stringify({ ...known, budgets: { webkit: { 1: { "x/S": 3 }, 2: { "d/S": 7 } } } }));
  writeKnown(path, "webkit", measured, found);
  const written = readKnown(path);
  assert.equal(written.reason, "r");
  assert.deepEqual(written.budgets.webkit, { 1: { "x/S": 3 }, 2: { "a/S": 50, "b/S": 5, "c/S": 1 } });
  assert.deepEqual(judge(written, "webkit", measured, found), { over: [], under: [] });
});

test("Ouro Feel's corner measure covers each component's first story, the extras and every story a budget lists, so no budget goes unmeasured", () => {
  const stories = ["a/One", "a/Two", "a/Three", "b/One", "b/Two"];
  const known = { reason: "r", issue: 1, budgets: { webkit: { 1: { "a/Two": 4 }, 2: { "b/Two": 9 } }, other: { 1: { "a/Three": 1 } } } };
  assert.deepEqual(storiesToMeasure(stories, known, "webkit", ["b/Two"], false), ["a/One", "a/Two", "b/One", "b/Two"]);
  assert.deepEqual(storiesToMeasure(stories, { ...known, budgets: {} }, "webkit", [], false), ["a/One", "b/One"]);
  assert.deepEqual(storiesToMeasure(stories, known, "webkit", [], true), stories);
});

test("Ouro Feel's gap count ignores an edge one pixel off and the antialiasing along a curve, and counts a line a pixel wide, background inside the edge and an edge two pixels off", () => {
  const size = 12;
  // A blue fill whose right edge sits at `edge`, with `ramp` a half-blue column at the edge, like an antialiased curve.
  const picture = ({ edge, ramp = false, seam = -1, hole = false }) => {
    const data = new Uint8Array(size * size * 4).fill(255);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const o = (y * size + x) * 4;
        const blue = x < edge && x !== seam && !(hole && x > 3 && x < 7 && y > 3 && y < 7);
        const half = ramp && x === edge;
        if (blue || half) data.set(half ? [128, 128, 255] : [0, 0, 255], o);
      }
    }
    return { data, width: size, height: size };
  };
  const box = { x: 0, y: 0, width: size, height: size };
  const count = (a, b) => gaps(a, b, box, box, 8);
  assert.equal(count(picture({ edge: 8 }), picture({ edge: 8 })), 0, "the same picture");
  assert.equal(count(picture({ edge: 8 }), picture({ edge: 9 })), 0, "an edge one pixel off");
  assert.equal(count(picture({ edge: 8 }), picture({ edge: 8, ramp: true })), 0, "antialiasing at the edge");
  assert.ok(count(picture({ edge: 8 }), picture({ edge: 8, seam: 4 })) > 0, "a line one pixel wide across the fill");
  assert.ok(count(picture({ edge: 8 }), picture({ edge: 8, hole: true })) > 0, "background inside the edge");
  assert.ok(count(picture({ edge: 8 }), picture({ edge: 10 })) > 0, "an edge two pixels off");
});
