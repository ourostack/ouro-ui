import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { webkit } from "playwright";
import { measureCornerContinuity, suppressElevationShadows } from "../feel/checks/corner-continuity.ts";
import { loadPngPixels, measureCornerContinuityPng, writeCornerContinuityProof } from "../feel/checks/corner-continuity-io.mts";
import { scratchDir } from "./scratch.mjs";

const VIEWPORT = { width: 320, height: 240 };
const SCALES = [1, 2];

const BASE_CSS = `
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: #f4f4f6;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
`;

let browser;
const proofDir = process.env.OURO_CONTINUITY_PROOF_DIR || null;

before(async () => {
  assert.ok(existsSync(webkit.executablePath()), `Playwright WebKit is not installed at ${webkit.executablePath()}`);
  browser = await webkit.launch();
  if (proofDir) mkdirSync(proofDir, { recursive: true });
});

after(async () => {
  await browser?.close();
});

async function renderFixture(name, scale, html, targetOverrides = {}) {
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: scale });
  try {
    await page.setContent(`<!doctype html><style>${BASE_CSS}</style>${html}`);
    await page.evaluate(
      () => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))),
    );
    const geometry = await page.evaluate(() => {
      const el = globalThis.document.querySelector("#target");
      const rect = el.getBoundingClientRect();
      const s = globalThis.getComputedStyle(el);
      const r = (prop) => Number.parseFloat(s.getPropertyValue(prop)) || 0;
      const bw = Math.max(
        Number.parseFloat(s.borderTopWidth) || 0,
        Number.parseFloat(s.borderRightWidth) || 0,
        Number.parseFloat(s.borderBottomWidth) || 0,
        Number.parseFloat(s.borderLeftWidth) || 0,
      );
      return {
        box: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        radii: {
          tl: r("border-top-left-radius"),
          tr: r("border-top-right-radius"),
          br: r("border-bottom-right-radius"),
          bl: r("border-bottom-left-radius"),
        },
        borderWidthPx: bw,
      };
    });
    const png = await page.screenshot({ animations: "disabled", caret: "hide" });
    const target = {
      id: `fixture#${name}`,
      box: geometry.box,
      radii: geometry.radii,
      scale,
      ...(geometry.borderWidthPx > 0 ? { borderWidthPx: geometry.borderWidthPx } : {}),
      ...targetOverrides,
    };
    const pixels = await loadPngPixels(png);
    const result = measureCornerContinuity(pixels, [target]);
    if (proofDir) {
      const rawPath = join(proofDir, `${name}-${scale}x-raw.png`);
      writeFileSync(rawPath, png);
      await writeCornerContinuityProof(join(proofDir, `${name}-${scale}x-proof.png`), pixels, target, result.findings);
    }
    return { png, pixels, target, result };
  } finally {
    await page.close();
  }
}

async function renderFixtureWithBackdrop(name, scale, html, targetOverrides = {}, options = {}) {
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: scale });
  try {
    await page.setContent(`<!doctype html><style>${BASE_CSS}</style>${html}`);
    await page.evaluate(
      () => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))),
    );
    const geometry = await page.evaluate(() => {
      const el = globalThis.document.querySelector("#target");
      const rect = el.getBoundingClientRect();
      const s = globalThis.getComputedStyle(el);
      const r = (prop) => Number.parseFloat(s.getPropertyValue(prop)) || 0;
      const bw = Math.max(
        Number.parseFloat(s.borderTopWidth) || 0,
        Number.parseFloat(s.borderRightWidth) || 0,
        Number.parseFloat(s.borderBottomWidth) || 0,
        Number.parseFloat(s.borderLeftWidth) || 0,
      );
      return {
        box: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        radii: {
          tl: r("border-top-left-radius"),
          tr: r("border-top-right-radius"),
          br: r("border-bottom-right-radius"),
          bl: r("border-bottom-left-radius"),
        },
        borderWidthPx: bw,
      };
    });
    const png = await page.screenshot({ animations: "disabled", caret: "hide" });
    // Suppress only blurred/offset elevation shadow layers while preserving zero-blur hairline rings (`0 0 0 1px`).
    const keptShadow = await page.evaluate(() => globalThis.getComputedStyle(globalThis.document.querySelector("#target")).boxShadow);
    const backdropShadow = suppressElevationShadows(keptShadow);
    await page.evaluate((nextShadow) => {
      const el = globalThis.document.querySelector("#target");
      el.style.setProperty("box-shadow", nextShadow, "important");
    }, backdropShadow);
    await page.evaluate(
      () => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))),
    );
    const backdropPng = await page.screenshot({ animations: "disabled", caret: "hide" });

    const target = {
      id: `fixture#${name}`,
      box: geometry.box,
      radii: geometry.radii,
      scale,
      ...(geometry.borderWidthPx > 0 ? { borderWidthPx: geometry.borderWidthPx } : {}),
      ...targetOverrides,
    };
    const pixels = await loadPngPixels(png);
    const backdrop = await loadPngPixels(backdropPng);
    const singleResult = measureCornerContinuity(pixels, [target], options);
    const isolatedResult = measureCornerContinuity(pixels, [target], { ...options, backdrop });
    if (proofDir) {
      writeFileSync(join(proofDir, `${name}-${scale}x-raw.png`), png);
      writeFileSync(join(proofDir, `${name}-${scale}x-backdrop.png`), backdropPng);
      await writeCornerContinuityProof(join(proofDir, `${name}-${scale}x-proof.png`), pixels, target, isolatedResult.findings);
    }
    return { pixels, backdrop, target, singleResult, isolatedResult };
  } finally {
    await page.close();
  }
}

describe("Ouro Feel corner continuity: missing-data controls", () => {
  test("reports unmeasured instead of clean zero for invalid, truncated, empty, out-of-bounds, and square inputs", () => {
    const emptyBuf = measureCornerContinuity(null, [{ id: "a", box: { x: 10, y: 10, width: 60, height: 60 }, radii: 12 }]);
    assert.deepEqual(emptyBuf.measures, {});
    assert.match(emptyBuf.unmeasured.cornerShadowCutoff, /invalid or truncated/);
    assert.match(emptyBuf.unmeasured.cornerBorderGap, /invalid or truncated/);

    const truncated = measureCornerContinuity({ data: new Uint8Array(10), width: 20, height: 20 }, [
      { id: "a", box: { x: 0, y: 0, width: 20, height: 20 }, radii: 6 },
    ]);
    assert.deepEqual(truncated.measures, {});
    assert.match(truncated.unmeasured.cornerShadowCutoff, /truncated/);

    const validImage = { data: new Uint8Array(120 * 120 * 4).fill(240), width: 120, height: 120 };
    const noTargets = measureCornerContinuity(validImage, []);
    assert.deepEqual(noTargets.measures, {});
    assert.match(noTargets.unmeasured.cornerShadowCutoff, /no targets/);

    const outOfBounds = measureCornerContinuity(validImage, [
      { id: "oob", box: { x: 80, y: 80, width: 80, height: 80 }, radii: 12 },
    ]);
    assert.deepEqual(outOfBounds.measures, {});
    assert.match(outOfBounds.unmeasured.cornerShadowCutoff, /outside image bounds/);

    const square = measureCornerContinuity(validImage, [
      { id: "sq", box: { x: 20, y: 20, width: 60, height: 60 }, radii: 0 },
    ]);
    assert.deepEqual(square.measures, {});
    assert.match(square.unmeasured.cornerShadowCutoff, /below minimum/);
    assert.match(square.unmeasured.cornerBorderGap, /below minimum/);

    const badScale = measureCornerContinuity(validImage, [
      { id: "s0", box: { x: 20, y: 20, width: 60, height: 60 }, radii: 12, scale: 0 },
    ]);
    assert.deepEqual(badScale.measures, {});
    assert.match(badScale.unmeasured.cornerShadowCutoff, /invalid/);

    // suppressElevationShadows preserves zero-blur hairline spread rings while removing blurred/offset shadow layers.
    assert.equal(suppressElevationShadows("none"), "none");
    assert.equal(
      suppressElevationShadows("rgba(0, 0, 0, 0.12) 0px 0px 0px 1px, rgba(0, 0, 0, 0.18) 0px 8px 16px 0px"),
      "rgba(0, 0, 0, 0.12) 0px 0px 0px 1px",
    );
    assert.equal(
      suppressElevationShadows("0px 0px 0px 1px color(srgb 0 0 0 / 0.15), 0px 4px 12px -2px rgba(0, 0, 0, 0.2), 0px 2px 4px rgba(0, 0, 0, 0.1)"),
      "0px 0px 0px 1px color(srgb 0 0 0 / 0.15)",
    );
    assert.equal(
      suppressElevationShadows("0px 0px 2px rgba(0, 0, 0, 0.12), 0px 2px 4px rgba(0, 0, 0, 0.14)"),
      "none",
    );
  });
});

for (const scale of SCALES) {
  describe(`Ouro Feel corner continuity in WebKit at ${scale}x`, () => {
    test(`intact smooth outer shadow passes with positive visibility and leaves border unmeasured at ${scale}x`, async () => {
      const { result } = await renderFixture(
        "intact-smooth-shadow",
        scale,
        `<div id="target" style="width:176px;height:108px;border-radius:18px;background:#ffffff;box-shadow:0 6px 20px rgba(0,0,0,0.28)"></div>`,
      );
      assert.equal(result.measures.cornerShadowCutoff, 0, JSON.stringify(result.findings));
      assert.equal(result.measuredCorners.cornerShadowCutoff, 4);
      assert.ok(result.visibility.every((v) => v.outerShadowDelta >= 15), JSON.stringify(result.visibility));
      assert.equal(result.measures.cornerBorderGap, undefined);
      assert.match(result.unmeasured.cornerBorderGap, /do not both draw a visible border/);
    });

    test(`intact layered shadow with continuous rounded border passes both measures at ${scale}x`, async () => {
      const { result } = await renderFixture(
        "intact-layered-shadow-border",
        scale,
        `<div id="target" style="width:176px;height:108px;border-radius:18px;background:#ffffff;border:1.5px solid #8a94a6;box-shadow:0 10px 15px -3px rgba(0,0,0,0.24),0 4px 6px -4px rgba(0,0,0,0.18)"></div>`,
      );
      assert.equal(result.measures.cornerShadowCutoff, 0, JSON.stringify(result.findings));
      assert.equal(result.measures.cornerBorderGap, 0, JSON.stringify(result.findings));
      assert.equal(result.measuredCorners.cornerShadowCutoff, 4);
      assert.equal(result.measuredCorners.cornerBorderGap, 4);
    });

    test(`intact 1px rounded border with no shadow passes border continuity and reports shadow unmeasured at ${scale}x`, async () => {
      const { result } = await renderFixture(
        "intact-border-1px",
        scale,
        `<div id="target" style="width:176px;height:108px;border-radius:16px;background:#ffffff;border:1px solid #6b7280"></div>`,
      );
      assert.equal(result.measures.cornerBorderGap, 0, JSON.stringify(result.findings));
      assert.equal(result.measuredCorners.cornerBorderGap, 4);
      assert.equal(result.measures.cornerShadowCutoff, undefined);
      assert.match(result.unmeasured.cornerShadowCutoff, /no visible shadow/);
    });

    test(`intact smooth inset shadow inside rounded corners passes with positive inner visibility at ${scale}x`, async () => {
      const { result } = await renderFixture(
        "intact-smooth-inset-shadow",
        scale,
        `<div id="target" style="width:176px;height:108px;border-radius:20px;background:#ffffff;box-shadow:inset 0 0 20px rgba(0,0,0,0.32)"></div>`,
      );
      assert.equal(result.measures.cornerShadowCutoff, 0, JSON.stringify(result.findings));
      assert.equal(result.measuredCorners.cornerShadowCutoff, 4);
      assert.ok(result.visibility.every((v) => v.innerShadowDelta >= 15), JSON.stringify(result.visibility));
    });

    test(`intact dark-surface border and smooth shadow passes both measures at ${scale}x`, async () => {
      const { result } = await renderFixture(
        "intact-dark-surface",
        scale,
        `<style>html,body{background:#27272d!important}</style>
         <div id="target" style="width:176px;height:108px;border-radius:18px;background:#18181d;border:1.5px solid #636370;box-shadow:0 6px 20px rgba(0,0,0,0.75)"></div>`,
      );
      assert.equal(result.measures.cornerShadowCutoff, 0, JSON.stringify(result.findings));
      assert.equal(result.measures.cornerBorderGap, 0, JSON.stringify(result.findings));
      assert.equal(result.measuredCorners.cornerShadowCutoff, 4);
      assert.equal(result.measuredCorners.cornerBorderGap, 4);
    });

    test(`positive visibility controls report unmeasured when shadow is absent or imperceptible and border is single-sided at ${scale}x`, async () => {
      const plain = await renderFixture(
        "control-plain",
        scale,
        `<div id="target" style="width:176px;height:108px;border-radius:18px;background:#ffffff"></div>`,
      );
      assert.equal(plain.result.measures.cornerShadowCutoff, undefined);
      assert.equal(plain.result.measures.cornerBorderGap, undefined);
      assert.ok(plain.result.unmeasured.cornerShadowCutoff);
      assert.ok(plain.result.unmeasured.cornerBorderGap);

      const faint = await renderFixture(
        "control-faint-shadow",
        scale,
        `<div id="target" style="width:176px;height:108px;border-radius:18px;background:#ffffff;box-shadow:0 6px 18px rgba(0,0,0,0.01)"></div>`,
      );
      assert.equal(faint.result.measures.cornerShadowCutoff, undefined);
      assert.match(faint.result.unmeasured.cornerShadowCutoff, /no visible shadow/);

      const oneSide = await renderFixture(
        "control-single-side-border",
        scale,
        `<div id="target" style="width:176px;height:108px;border-radius:18px;background:#ffffff;border-left:2px solid #4b5563"></div>`,
      );
      assert.equal(oneSide.result.measures.cornerBorderGap, undefined);
      assert.match(oneSide.result.unmeasured.cornerBorderGap, /do not both draw a visible border/);
    });

    test(`hard outer square overflow clip detects both horizontal and vertical shadow cutoffs at ${scale}x`, async () => {
      const { result } = await renderFixture(
        "bad-outer-clip-both",
        scale,
        `<div style="overflow:hidden;padding:6px">
           <div id="target" style="width:176px;height:108px;border-radius:18px;background:#ffffff;box-shadow:0 4px 18px rgba(0,0,0,0.38)"></div>
         </div>`,
      );
      assert.ok((result.measures.cornerShadowCutoff ?? 0) >= 2, JSON.stringify(result));
      const shadowFindings = result.findings.filter((f) => f.measure === "cornerShadowCutoff");
      assert.ok(shadowFindings.some((f) => f.axis === "horizontal" && f.zone === "outer" && f.cutDirection === "outward-clip"), JSON.stringify(shadowFindings));
      assert.ok(shadowFindings.some((f) => f.axis === "vertical" && f.zone === "outer" && f.cutDirection === "outward-clip"), JSON.stringify(shadowFindings));
      assert.equal(result.measures.cornerBorderGap, undefined);
    });

    test(`per-axis shadow clip reports horizontal-only and vertical-only cutoffs distinctly at ${scale}x`, async () => {
      const horizOnly = await renderFixture(
        "bad-clip-horizontal-only",
        scale,
        `<div style="overflow:hidden;padding:5px 44px">
           <div id="target" style="width:176px;height:108px;border-radius:18px;background:#ffffff;box-shadow:0 0 22px rgba(0,0,0,0.40)"></div>
         </div>`,
      );
      const hAxes = new Set(horizOnly.result.findings.filter((f) => f.measure === "cornerShadowCutoff").map((f) => f.axis));
      assert.deepEqual([...hAxes], ["horizontal"], JSON.stringify(horizOnly.result.findings));

      const vertOnly = await renderFixture(
        "bad-clip-vertical-only",
        scale,
        `<div style="overflow:hidden;padding:44px 5px">
           <div id="target" style="width:176px;height:108px;border-radius:18px;background:#ffffff;box-shadow:0 0 22px rgba(0,0,0,0.40)"></div>
         </div>`,
      );
      const vAxes = new Set(vertOnly.result.findings.filter((f) => f.measure === "cornerShadowCutoff").map((f) => f.axis));
      assert.deepEqual([...vAxes], ["vertical"], JSON.stringify(vertOnly.result.findings));
    });

    test(`square shadow wrapper behind a rounded card detects hard square cutout in corner spandrels at ${scale}x`, async () => {
      const { result } = await renderFixture(
        "bad-spandrel-square-cutout",
        scale,
        `<div style="border-radius:0;box-shadow:0 0 22px rgba(0,0,0,0.42)">
           <div id="target" style="width:176px;height:108px;border-radius:20px;background:#ffffff"></div>
         </div>`,
      );
      assert.ok((result.measures.cornerShadowCutoff ?? 0) >= 2, JSON.stringify(result));
      const cutouts = result.findings.filter((f) => f.measure === "cornerShadowCutoff" && f.cutDirection === "inward-cutout");
      assert.ok(cutouts.some((f) => f.axis === "horizontal"), JSON.stringify(result.findings));
      assert.ok(cutouts.some((f) => f.axis === "vertical"), JSON.stringify(result.findings));
    });

    test(`hard square shadow cutoff inside rounded corners is detected in the inner zone at ${scale}x`, async () => {
      const { result } = await renderFixture(
        "bad-inner-square-cutoff",
        scale,
        `<div id="target" style="position:relative;width:176px;height:108px;border-radius:22px;overflow:hidden;background:#ffffff;box-shadow:inset 0 0 24px rgba(0,0,0,0.42)">
           <div style="position:absolute;inset:8px;border-radius:0;background:#ffffff"></div>
         </div>`,
      );
      assert.ok((result.measures.cornerShadowCutoff ?? 0) >= 2, JSON.stringify(result));
      const inner = result.findings.filter((f) => f.measure === "cornerShadowCutoff" && f.zone === "inner");
      assert.ok(inner.some((f) => f.axis === "horizontal"), JSON.stringify(result.findings));
      assert.ok(inner.some((f) => f.axis === "vertical"), JSON.stringify(result.findings));
    });

    test(`disappearing border arc is detected while straight edges stay visible, and remains distinct from an intact smooth shadow at ${scale}x`, async () => {
      // Masking away the corner arcs leaves all four straight borders intact while the curved corner strokes disappear.
      const maskedBorder = (withShadow) => `
        <div style="position:relative;width:176px;height:108px;border-radius:20px;background:#ffffff;${withShadow ? "box-shadow:0 6px 20px rgba(0,0,0,0.28);" : ""}">
          <div id="target" style="position:absolute;inset:0;border-radius:20px;border:2px solid #4b5563;background:transparent;-webkit-mask-image:radial-gradient(circle 13px at 0 0,transparent 99%,#000 100%),radial-gradient(circle 13px at 100% 0,transparent 99%,#000 100%),radial-gradient(circle 13px at 100% 100%,transparent 99%,#000 100%),radial-gradient(circle 13px at 0 100%,transparent 99%,#000 100%);-webkit-mask-composite:source-in;mask-composite:intersect"></div>
        </div>`;

      const brokenOnly = await renderFixture("bad-border-arc-only", scale, maskedBorder(false));
      assert.equal(brokenOnly.result.measures.cornerBorderGap, 4, JSON.stringify(brokenOnly.result));
      assert.equal(brokenOnly.result.measures.cornerShadowCutoff, undefined);
      for (const finding of brokenOnly.result.findings) {
        assert.equal(finding.measure, "cornerBorderGap");
        assert.equal(finding.zone, "arc");
        assert.ok(finding.measurements.maxGapDeg >= 15, JSON.stringify(finding));
      }

      const brokenWithSmoothShadow = await renderFixture("bad-border-arc-smooth-shadow", scale, maskedBorder(true));
      assert.equal(brokenWithSmoothShadow.result.measures.cornerBorderGap, 4, JSON.stringify(brokenWithSmoothShadow.result));
      assert.equal(brokenWithSmoothShadow.result.measures.cornerShadowCutoff, 0, JSON.stringify(brokenWithSmoothShadow.result.findings));
    });

    test(`zero-padding overflow clip around a rounded shadowed card detects spandrel square cutoff at ${scale}x`, async () => {
      const { result } = await renderFixture(
        "bad-zero-pad-spandrel-clip",
        scale,
        `<div style="overflow:hidden;padding:0">
           <div id="target" style="width:176px;height:108px;border-radius:22px;background:#ffffff;box-shadow:0 0 22px rgba(0,0,0,0.45)"></div>
         </div>`,
      );
      assert.ok((result.measures.cornerShadowCutoff ?? 0) >= 2, JSON.stringify(result));
      const shadowFindings = result.findings.filter((f) => f.measure === "cornerShadowCutoff" && f.zone === "outer");
      assert.ok(shadowFindings.some((f) => f.axis === "horizontal"), JSON.stringify(shadowFindings));
      assert.ok(shadowFindings.some((f) => f.axis === "vertical"), JSON.stringify(shadowFindings));
      assert.equal(result.measures.cornerBorderGap, undefined);
    });

    test(`realistic non-square active indicator with low-opacity shadow: intact passes, tight clip catches cutoff, ultra-low opacity stays unmeasured at ${scale}x`, async () => {
      // Non-square pill active indicator (96x32, radius 10px) with realistic subtle elevation shadow (alpha 0.14).
      const intactIndicator = await renderFixture(
        "intact-active-indicator",
        scale,
        `<div style="background:#e9e9ee;padding:24px;border-radius:16px">
           <div id="target" style="width:96px;height:32px;border-radius:10px;background:#ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.14),0 1px 2px rgba(0,0,0,0.08)"></div>
         </div>`,
        { marginPx: 18 },
      );
      assert.equal(intactIndicator.result.measures.cornerShadowCutoff, 0, JSON.stringify(intactIndicator.result.findings));
      assert.ok(intactIndicator.result.measuredCorners.cornerShadowCutoff >= 2, JSON.stringify(intactIndicator.result.visibility));
      assert.equal(intactIndicator.result.measures.cornerBorderGap, undefined);

      // Same non-square active indicator clipped tightly inside a 3px-padded overflow:hidden track (classic segmented control clip).
      const clippedIndicator = await renderFixture(
        "bad-active-indicator-clipped",
        scale,
        `<div style="background:#e9e9ee;padding:24px;border-radius:16px">
           <div style="overflow:hidden;padding:3px 16px;border-radius:12px">
             <div id="target" style="width:96px;height:32px;border-radius:10px;background:#ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.16)"></div>
           </div>
         </div>`,
        { marginPx: 18 },
      );
      assert.ok((clippedIndicator.result.measures.cornerShadowCutoff ?? 0) >= 1, JSON.stringify(clippedIndicator.result));
      const clipAxes = new Set(clippedIndicator.result.findings.filter((f) => f.measure === "cornerShadowCutoff").map((f) => f.axis));
      assert.deepEqual([...clipAxes], ["horizontal"], JSON.stringify(clippedIndicator.result.findings));

      // Full-capsule active indicator (96x32, border-radius: 999px => R = 16px, zero vertical straight edge) with visible shadow:
      // outer shadow is measured cleanly, while border-arc continuity stays truthfully unmeasured when no vertical straight edge exists.
      const capsuleIndicator = await renderFixture(
        "intact-capsule-indicator",
        scale,
        `<div style="background:#e9e9ee;padding:24px;border-radius:20px">
           <div id="target" style="width:96px;height:32px;border-radius:999px;background:#ffffff;border:1.5px solid #8a94a6;box-shadow:0 2px 8px rgba(0,0,0,0.16)"></div>
         </div>`,
        { marginPx: 18 },
      );
      assert.equal(capsuleIndicator.result.measures.cornerShadowCutoff, 0, JSON.stringify(capsuleIndicator.result.findings));
      assert.ok(capsuleIndicator.result.measuredCorners.cornerShadowCutoff >= 2, JSON.stringify(capsuleIndicator.result.visibility));
      assert.equal(capsuleIndicator.result.measures.cornerBorderGap, undefined);
      assert.match(capsuleIndicator.result.unmeasured.cornerBorderGap, /do not both draw a visible border/);

      // Ultra-low-opacity active indicator shadow (rgba 0.04, blur 4px) sits below the 8-bit visibility floor and MUST stay unmeasured.
      const ultraLowIndicator = await renderFixture(
        "control-active-indicator-ultralow",
        scale,
        `<div style="background:#e9e9ee;padding:24px;border-radius:16px">
           <div id="target" style="width:96px;height:32px;border-radius:10px;background:#ffffff;box-shadow:0 1px 4px rgba(0,0,0,0.04)"></div>
         </div>`,
        { marginPx: 18 },
      );
      assert.equal(ultraLowIndicator.result.measures.cornerShadowCutoff, undefined);
      assert.match(ultraLowIndicator.result.unmeasured.cornerShadowCutoff, /no visible shadow/);
    });

    test(`multi-target completeness: unmeasured requested card blocks clean zero, real findings are preserved alongside gaps, and intentional skips stay clean at ${scale}x`, async () => {
      // 1. [valid measured card, out-of-bounds card] MUST NOT pass as clean `0`.
      const intact = await renderFixture(
        "completeness-valid-plus-oob",
        scale,
        `<div id="target" style="width:176px;height:108px;border-radius:18px;background:#ffffff;box-shadow:0 6px 20px rgba(0,0,0,0.28)"></div>`,
      );
      const oobTarget = {
        id: "fixture#oob",
        box: { x: 260, y: 180, width: 120, height: 100 },
        radii: 18,
        scale,
        checks: { shadow: true, border: false },
      };
      const validPlusOob = measureCornerContinuity(intact.pixels, [
        { ...intact.target, checks: { shadow: true, border: false } },
        oobTarget,
      ]);
      assert.equal(validPlusOob.measures.cornerShadowCutoff, undefined, "clean 0 must be withheld when a requested target was skipped");
      assert.match(validPlusOob.unmeasured.cornerShadowCutoff, /1 of 2 requested targets unmeasured.*fixture#oob.*outside image bounds/);
      assert.equal(validPlusOob.completeness.cornerShadowCutoff.complete, false);
      assert.equal(validPlusOob.completeness.cornerShadowCutoff.requestedTargets, 2);
      assert.equal(validPlusOob.completeness.cornerShadowCutoff.measuredTargets, 1);
      assert.equal(validPlusOob.completeness.cornerShadowCutoff.unmeasuredTargets, 1);
      assert.deepEqual(validPlusOob.completeness.cornerShadowCutoff.unmeasuredTargetIds, ["fixture#oob"]);

      // 2. [broken clipped card, out-of-bounds card] MUST preserve real findings AND report the completeness gap.
      const broken = await renderFixture(
        "completeness-broken-plus-oob",
        scale,
        `<div style="overflow:hidden;padding:6px">
           <div id="target" style="width:176px;height:108px;border-radius:18px;background:#ffffff;box-shadow:0 4px 18px rgba(0,0,0,0.38)"></div>
         </div>`,
      );
      const brokenPlusOob = measureCornerContinuity(broken.pixels, [
        { ...broken.target, checks: { shadow: true, border: false } },
        oobTarget,
      ]);
      assert.ok((brokenPlusOob.measures.cornerShadowCutoff ?? 0) >= 2, "real findings must remain visible alongside gaps");
      assert.ok(brokenPlusOob.findings.length >= 2);
      assert.match(brokenPlusOob.unmeasured.cornerShadowCutoff, /1 of 2 requested targets unmeasured.*fixture#oob/);
      assert.equal(brokenPlusOob.completeness.cornerShadowCutoff.complete, false);

      // 3. Intentional skip via `checks: { border: false }` on borderless card allows mixed batch to pass cleanly.
      const bordered = await renderFixture(
        "completeness-bordered",
        scale,
        `<div id="target" style="width:176px;height:108px;border-radius:18px;background:#ffffff;border:1.5px solid #8a94a6;box-shadow:0 6px 20px rgba(0,0,0,0.28)"></div>`,
      );
      const mixedWithIntentionalSkip = measureCornerContinuity(bordered.pixels, [
        { ...bordered.target, id: "fixture#bordered" },
        { ...bordered.target, id: "fixture#intentional-no-border", checks: { shadow: true, border: false } },
      ]);
      assert.equal(mixedWithIntentionalSkip.measures.cornerShadowCutoff, 0);
      assert.equal(mixedWithIntentionalSkip.measures.cornerBorderGap, 0);
      assert.deepEqual(mixedWithIntentionalSkip.unmeasured, {});
      assert.equal(mixedWithIntentionalSkip.completeness.cornerBorderGap.complete, true);
      assert.equal(mixedWithIntentionalSkip.completeness.cornerBorderGap.requestedTargets, 1);
      assert.equal(mixedWithIntentionalSkip.completeness.cornerBorderGap.intentionallySkippedTargets, 1);

      // 4. Optional coverage allows absent ink to skip intentionally, while hard out-of-bounds errors STILL fail completeness.
      const optionalOob = measureCornerContinuity(intact.pixels, [
        { ...intact.target, checks: { shadow: true, border: false } },
        { ...oobTarget, coverage: "optional" },
      ]);
      assert.equal(optionalOob.measures.cornerShadowCutoff, undefined);
      assert.equal(optionalOob.completeness.cornerShadowCutoff.complete, false);
      // When every target explicitly disables border via `checks.border = false`, both measures and unmeasured omit border.
      assert.equal(optionalOob.measures.cornerBorderGap, undefined);
      assert.equal(optionalOob.unmeasured.cornerBorderGap, undefined);
      assert.equal(optionalOob.completeness.cornerBorderGap.requestedTargets, 0);
      assert.equal(optionalOob.completeness.cornerBorderGap.intentionallySkippedTargets, 2);
      assert.equal(optionalOob.completeness.cornerBorderGap.complete, false);

      // When all enabled `"optional"` targets lack visible border ink dynamically, `unmeasured.cornerBorderGap` IS populated.
      const allOptionalNoBorder = measureCornerContinuity(intact.pixels, [
        { ...intact.target, coverage: "optional" },
      ]);
      assert.equal(allOptionalNoBorder.measures.cornerShadowCutoff, 0);
      assert.equal(allOptionalNoBorder.measures.cornerBorderGap, undefined);
      assert.match(allOptionalNoBorder.unmeasured.cornerBorderGap, /do not both draw a visible border/);
      assert.equal(allOptionalNoBorder.completeness.cornerBorderGap.intentionallySkippedTargets, 1);

      // 5. `requireAllCorners: true` rejects a target where any requested corner failed to measure (e.g. radius 0 on one corner).
      const partialCorners = measureCornerContinuity(
        intact.pixels,
        [{ ...intact.target, radii: { tl: 18, tr: 0, br: 18, bl: 18 }, checks: { shadow: true, border: false } }],
        { requireAllCorners: true },
      );
      assert.equal(partialCorners.measures.cornerShadowCutoff, undefined);
      assert.match(partialCorners.unmeasured.cornerShadowCutoff, /only 3 of 4 requested corners measured/);
      assert.equal(partialCorners.completeness.cornerShadowCutoff.complete, false);
    });

    test(`insufficient marginPx, two-tone contrasting track, neighboring surface edges, and busy backdrop controls at ${scale}x`, async () => {
      // 1. Insufficient sampling guard: marginPx=2 on a 3px-clipped indicator MUST report unmeasured (never false-clean 0).
      const clippedWithSmallMargin = await renderFixture(
        "control-margin-too-small",
        scale,
        `<div style="background:#e9e9ee;padding:24px;border-radius:16px">
           <div style="overflow:hidden;padding:3px 16px;border-radius:12px">
             <div id="target" style="width:96px;height:32px;border-radius:10px;background:#ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.16)"></div>
           </div>
         </div>`,
        { marginPx: 2, checks: { shadow: true, border: false } },
      );
      assert.equal(clippedWithSmallMargin.result.measures.cornerShadowCutoff, undefined, "marginPx=2 must not return false-clean 0");
      assert.match(clippedWithSmallMargin.result.unmeasured.cornerShadowCutoff, /below minimum/);
      assert.equal(clippedWithSmallMargin.result.completeness.cornerShadowCutoff.complete, false);

      // 2. Raised active thumb (90x32, r=12.8px, low-opacity dual shadow) inside a 2px-padded two-tone contrasting track
      //    (rgb(230) track on rgb(244) header) with overflow:visible:
      //    - Single-image mode reports explicit unmeasured (non-uniform backdrop) rather than a false positive.
      //    - Same-backdrop isolation reports clean 0 with positive visibility.
      const twoToneHtml = (overflowCss, padCss) => `
        <div style="background:rgb(244,244,244);width:100%;height:100%;display:flex;align-items:center;justify-content:center">
          <div style="display:inline-flex;align-items:center;gap:4px;padding:${padCss};border-radius:14px;background:rgb(230,230,230);overflow:${overflowCss}">
            <div style="width:72px;height:32px"></div>
            <div id="target" style="width:90px;height:32px;border-radius:12.8px;background:rgb(245,245,245);box-shadow:0 0 2px rgba(0,0,0,0.12),0 2px 4px rgba(0,0,0,0.14)"></div>
            <div style="width:72px;height:32px"></div>
          </div>
        </div>`;

      const intactTrack = await renderFixtureWithBackdrop(
        "calibration-two-tone-intact",
        scale,
        twoToneHtml("visible", "2px"),
        { marginPx: 18, checks: { shadow: true, border: false } },
      );
      assert.equal(intactTrack.singleResult.measures.cornerShadowCutoff, undefined, JSON.stringify(intactTrack.singleResult));
      assert.match(intactTrack.singleResult.unmeasured.cornerShadowCutoff, /non-uniform or busy backdrop/);
      assert.equal(intactTrack.isolatedResult.measures.cornerShadowCutoff, 0, JSON.stringify(intactTrack.isolatedResult.findings));
      assert.equal(intactTrack.isolatedResult.completeness.cornerShadowCutoff.complete, true);
      assert.ok(intactTrack.isolatedResult.visibility.some((v) => v.outerShadowDelta >= 15), JSON.stringify(intactTrack.isolatedResult.visibility));

      // 3. Same two-tone track with overflow:hidden (both 2px and 3px padding) is positively caught under backdrop isolation.
      for (const pad of ["2px", "3px"]) {
        const clippedTrack = await renderFixtureWithBackdrop(
          `calibration-two-tone-clipped-${pad}`,
          scale,
          twoToneHtml("hidden", pad),
          { marginPx: 18, checks: { shadow: true, border: false } },
        );
        assert.ok((clippedTrack.isolatedResult.measures.cornerShadowCutoff ?? 0) >= 1, `${pad}: ${JSON.stringify(clippedTrack.isolatedResult)}`);
        assert.ok(
          clippedTrack.isolatedResult.findings.some((f) => f.measure === "cornerShadowCutoff" && f.axis === "horizontal"),
          `${pad}: ${JSON.stringify(clippedTrack.isolatedResult.findings)}`,
        );
      }

      // 3b. Dark-mode two-tone track parity: intact passes clean 0 and 2px-clipped is caught under backdrop isolation.
      const darkTwoToneHtml = (overflowCss) => `
        <div style="background:rgb(32,32,38);width:100%;height:100%;display:flex;align-items:center;justify-content:center">
          <div style="display:inline-flex;align-items:center;gap:4px;padding:2px;border-radius:14px;background:rgb(48,48,56);overflow:${overflowCss}">
            <div style="width:72px;height:32px"></div>
            <div id="target" style="width:90px;height:32px;border-radius:12.8px;background:rgb(64,64,74);box-shadow:0 0 2px rgba(0,0,0,0.45),0 2px 6px rgba(0,0,0,0.65)"></div>
            <div style="width:72px;height:32px"></div>
          </div>
        </div>`;

      const darkIntact = await renderFixtureWithBackdrop(
        "calibration-dark-two-tone-intact",
        scale,
        darkTwoToneHtml("visible"),
        { marginPx: 18, checks: { shadow: true, border: false } },
      );
      assert.equal(darkIntact.singleResult.measures.cornerShadowCutoff, undefined);
      assert.match(darkIntact.singleResult.unmeasured.cornerShadowCutoff, /non-uniform or busy backdrop/);
      assert.equal(darkIntact.isolatedResult.measures.cornerShadowCutoff, 0, JSON.stringify(darkIntact.isolatedResult.findings));

      const darkClipped = await renderFixtureWithBackdrop(
        "calibration-dark-two-tone-clipped",
        scale,
        darkTwoToneHtml("hidden"),
        { marginPx: 18, checks: { shadow: true, border: false } },
      );
      assert.ok((darkClipped.isolatedResult.measures.cornerShadowCutoff ?? 0) >= 1, JSON.stringify(darkClipped.isolatedResult));

      // 4. Neighboring contrasting surface/bubble edges 5px away from a floating rounded toolbar:
      //    - Single-image mode reports unmeasured rather than mistaking the neighbor edge for a toolbar shadow cutoff.
      //    - Backdrop isolation passes intact toolbar cleanly and still catches a genuinely clipped toolbar.
      const neighborScene = (toolbarWrapStyle) => `
        <div style="position:relative;width:280px;height:190px;background:#f4f4f6">
          <div style="position:absolute;left:22px;top:18px;width:210px;height:56px;border-radius:14px;background:#dbe7fb;border:1px solid #93b4e8"></div>
          <div style="position:absolute;left:56px;top:82px;z-index:1;${toolbarWrapStyle}">
            <div id="target" style="width:128px;height:36px;border-radius:12px;background:#ffffff;box-shadow:0 4px 14px rgba(0,0,0,0.24)"></div>
          </div>
          <div style="position:absolute;left:22px;top:126px;width:210px;height:48px;border-radius:14px;background:#e2e8f0;border:1px solid #94a3b8"></div>
        </div>`;

      const intactToolbar = await renderFixtureWithBackdrop(
        "calibration-neighbor-intact",
        scale,
        neighborScene("overflow:visible;padding:0"),
        { marginPx: 18, checks: { shadow: true, border: false } },
      );
      assert.equal(intactToolbar.singleResult.measures.cornerShadowCutoff, undefined, JSON.stringify(intactToolbar.singleResult));
      assert.match(intactToolbar.singleResult.unmeasured.cornerShadowCutoff, /non-uniform or busy backdrop/);
      assert.equal(intactToolbar.isolatedResult.measures.cornerShadowCutoff, 0, JSON.stringify(intactToolbar.isolatedResult.findings));
      assert.equal(intactToolbar.isolatedResult.completeness.cornerShadowCutoff.complete, true);

      const clippedToolbar = await renderFixtureWithBackdrop(
        "calibration-neighbor-clipped",
        scale,
        neighborScene("overflow:hidden;padding:4px"),
        { marginPx: 18, checks: { shadow: true, border: false } },
      );
      assert.ok((clippedToolbar.isolatedResult.measures.cornerShadowCutoff ?? 0) >= 2, JSON.stringify(clippedToolbar.isolatedResult));

      // 4b. Raised surface with Tailwind-style hairline ring (`0 0 0 1px`) + blurred drop shadow (`0 8px 16px`):
      //     suppressElevationShadows preserves the 1px ring in the backdrop so intact surfaces read clean 0 while
      //     an overlapping opaque bottom bar cutting the drop shadow is cleanly isolated as a horizontal outward-clip.
      const ringedToolbarScene = (withBottomOccluder) => `
        <div style="position:relative;width:280px;height:190px;background:#f4f4f6">
          <div style="position:absolute;left:22px;top:18px;width:210px;height:52px;border-radius:14px;background:#dbe7fb"></div>
          <div style="position:absolute;left:56px;top:78px;z-index:1">
            <div id="target" style="width:128px;height:36px;border-radius:10px;background:#ffffff;box-shadow:0 0 0 1px rgba(15,23,42,0.18),0 8px 16px rgba(15,23,42,0.22)"></div>
          </div>
          ${withBottomOccluder ? '<div style="position:absolute;left:16px;top:121px;z-index:2;width:248px;height:52px;border-radius:12px;background:#ffffff"></div>' : ""}
        </div>`;

      const ringedIntact = await renderFixtureWithBackdrop(
        "calibration-ring-toolbar-intact",
        scale,
        ringedToolbarScene(false),
        { marginPx: 18, checks: { shadow: true, border: false } },
      );
      assert.equal(ringedIntact.isolatedResult.measures.cornerShadowCutoff, 0, JSON.stringify(ringedIntact.isolatedResult.findings));
      assert.equal(ringedIntact.isolatedResult.completeness.cornerShadowCutoff.complete, true);

      const ringedBottomCut = await renderFixtureWithBackdrop(
        "calibration-ring-toolbar-occluded",
        scale,
        ringedToolbarScene(true),
        { marginPx: 18, checks: { shadow: true, border: false } },
      );
      assert.ok((ringedBottomCut.isolatedResult.measures.cornerShadowCutoff ?? 0) >= 1, JSON.stringify(ringedBottomCut.isolatedResult));
      assert.ok(
        ringedBottomCut.isolatedResult.findings.some((f) => f.axis === "horizontal" && f.cutDirection === "outward-clip"),
        JSON.stringify(ringedBottomCut.isolatedResult.findings),
      );

      // 5. Busy striped background control: single-image -> unmeasured; backdrop -> clean 0 on intact smooth shadow.
      const busyBackdrop = await renderFixtureWithBackdrop(
        "calibration-busy-stripes",
        scale,
        `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:repeating-linear-gradient(90deg,#f4f4f6 0 12px,#d8dce6 12px 24px)">
           <div id="target" style="width:140px;height:80px;border-radius:16px;background:#ffffff;box-shadow:0 6px 18px rgba(0,0,0,0.28)"></div>
         </div>`,
        { marginPx: 18, checks: { shadow: true, border: false } },
      );
      assert.equal(busyBackdrop.singleResult.measures.cornerShadowCutoff, undefined);
      assert.match(busyBackdrop.singleResult.unmeasured.cornerShadowCutoff, /non-uniform or busy backdrop/);
      assert.equal(busyBackdrop.isolatedResult.measures.cornerShadowCutoff, 0, JSON.stringify(busyBackdrop.isolatedResult.findings));

      // 6. Backdrop sanity controls: identical image (unsuppressed shadow), wrong dimensions, and mismatched backdrop all report unmeasured.
      const unsuppressed = measureCornerContinuity(intactTrack.pixels, [intactTrack.target], { backdrop: intactTrack.pixels });
      assert.equal(unsuppressed.measures.cornerShadowCutoff, undefined);
      assert.match(unsuppressed.unmeasured.cornerShadowCutoff, /no visible shadow/);

      const wrongSize = measureCornerContinuity(intactTrack.pixels, [intactTrack.target], {
        backdrop: { data: new Uint8Array(16), width: 2, height: 2 },
      });
      assert.equal(wrongSize.measures.cornerShadowCutoff, undefined);
      assert.match(wrongSize.unmeasured.cornerShadowCutoff, /dimensions do not match/);

      const mismatched = measureCornerContinuity(intactTrack.pixels, [intactTrack.target], {
        backdrop: {
          data: new Uint8Array(intactTrack.pixels.data.length).fill(40),
          width: intactTrack.pixels.width,
          height: intactTrack.pixels.height,
        },
      });
      assert.equal(mismatched.measures.cornerShadowCutoff, undefined);
      assert.match(mismatched.unmeasured.cornerShadowCutoff, /does not align/);
    });

    test(`PNG convenience helper measures from a saved screenshot file at ${scale}x`, async () => {
      const { png, target } = await renderFixture(
        "png-helper-check",
        scale,
        `<div style="overflow:hidden;padding:6px">
           <div id="target" style="width:176px;height:108px;border-radius:18px;background:#ffffff;box-shadow:0 4px 18px rgba(0,0,0,0.38)"></div>
         </div>`,
      );
      const dir = scratchDir("feel-continuity-png-");
      const file = join(dir, "shot.png");
      writeFileSync(file, png);
      const fromFile = await measureCornerContinuityPng(file, [target]);
      assert.ok((fromFile.measures.cornerShadowCutoff ?? 0) >= 2, JSON.stringify(fromFile));
      const proof = await writeCornerContinuityProof(join(dir, "proof.png"), await loadPngPixels(file), target, fromFile.findings);
      assert.ok(existsSync(proof));
    });
  });
}
