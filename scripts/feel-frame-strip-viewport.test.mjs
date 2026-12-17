import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { webkit } from "playwright";
import sharp from "sharp";
import {
  judgeFrameStripViewports,
  viewportPaintedContrast,
} from "../feel/checks/frame-strip-viewport.ts";
import { loadPngPixels } from "../feel/checks/corner-continuity-io.mts";

const VIEWPORT = { width: 280, height: 220 };
const SCALES = [1, 2];
const proofDir = process.env.OURO_MICRO_PROOF_DIR || null;

let browser;
let stripDataUrl;

// Generates a real 4-frame vertical PNG strip of 64x64 square frames (64x256 total), each frame a distinct crisp tile
// with a bright centered badge so any bleed of frame k+1 or rectangular crop is visually unmistakable in captures.
async function makeVerticalStripDataUrl() {
  const frameSize = 64;
  const frames = 4;
  const width = frameSize;
  const height = frameSize * frames;
  const colors = [
    [37, 99, 235],   // frame 0: blue
    [220, 38, 38],   // frame 1: red
    [22, 163, 74],   // frame 2: green
    [217, 119, 6],   // frame 3: amber
  ];
  const raw = Buffer.alloc(width * height * 4);
  for (let f = 0; f < frames; f++) {
    const [r, g, b] = colors[f];
    for (let fy = 0; fy < frameSize; fy++) {
      for (let fx = 0; fx < frameSize; fx++) {
        const y = f * frameSize + fy;
        const o = (y * width + fx) * 4;
        const inBadge = fx >= 16 && fx < 48 && fy >= 16 && fy < 48;
        const border = fx < 2 || fx >= frameSize - 2 || fy < 2 || fy >= frameSize - 2;
        if (border) {
          raw[o] = 24; raw[o + 1] = 24; raw[o + 2] = 27; raw[o + 3] = 255;
        } else if (inBadge) {
          raw[o] = 255; raw[o + 1] = 255; raw[o + 2] = 255; raw[o + 3] = 255;
        } else {
          raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = 255;
        }
      }
    }
  }
  const png = await sharp(raw, { raw: { width, height, channels: 4 } }).png().toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
}

before(async () => {
  assert.ok(existsSync(webkit.executablePath()), `Playwright WebKit is not installed at ${webkit.executablePath()}`);
  stripDataUrl = await makeVerticalStripDataUrl();
  browser = await webkit.launch();
  if (proofDir) mkdirSync(proofDir, { recursive: true });
});

after(async () => {
  await browser?.close();
});

async function runWebKitStripFixture(name, scale, html) {
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: scale });
  try {
    await page.setContent(`<!doctype html><style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:#f4f4f6}</style>${html}`);
    await page.evaluate(async () => {
      const imgs = [...globalThis.document.querySelectorAll("img")];
      await Promise.all(
        imgs.map((img) =>
          img.complete ? Promise.resolve() : new Promise((done) => { img.onload = done; img.onerror = done; }),
        ),
      );
      await new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done)));
    });
    const samples = await page.evaluate(() => {
      const out = [];
      for (const img of globalThis.document.querySelectorAll("img")) {
        let vp = img;
        for (let p = img.parentElement; p && p !== globalThis.document.body; p = p.parentElement) {
          const s = globalThis.getComputedStyle(p);
          if (/(hidden|clip)/.test(s.overflowY) || /(hidden|clip)/.test(s.overflowX)) {
            vp = p;
            break;
          }
        }
        const vpRect = vp.getBoundingClientRect();
        const imgRect = img.getBoundingClientRect();
        const vpStyle = globalThis.getComputedStyle(vp);
        const visible = vpStyle.display !== "none" && vpStyle.visibility !== "hidden" && Number(vpStyle.opacity) > 0 && vpRect.width > 0 && vpRect.height > 0;
        out.push({
          id: vp.id ? `${vp.tagName.toLowerCase()}#${vp.id}` : "strip",
          viewport: { x: vpRect.x, y: vpRect.y, width: vpRect.width, height: vpRect.height },
          stripNatural: { width: img.naturalWidth, height: img.naturalHeight },
          stripRendered: { x: imgRect.x, y: imgRect.y, width: imgRect.width, height: imgRect.height },
          loaded: img.complete && img.naturalWidth > 0 && img.naturalHeight > 0,
          visible,
          objectFit: globalThis.getComputedStyle(img).objectFit,
        });
      }
      return out;
    });
    const png = await page.screenshot({ animations: "disabled", caret: "hide" });
    const pixels = await loadPngPixels(png);
    const result = judgeFrameStripViewports(samples);
    const contrast = samples[0]?.visible ? viewportPaintedContrast(pixels, samples[0].viewport, scale) : 0;
    if (proofDir) writeFileSync(join(proofDir, `frame-strip-${name}-${scale}x.png`), png);
    return { samples, result, contrast };
  } finally {
    await page.close();
  }
}

describe("Ouro Feel frame-strip viewport: missing-data controls", () => {
  test("reports unmeasured instead of clean zero for empty, unloaded, hidden, and single-frame inputs", () => {
    const empty = judgeFrameStripViewports([]);
    assert.deepEqual(empty.measures, {});
    assert.match(empty.unmeasured.frameStripAspectMismatches, /no vertical frame-strip/);
    assert.match(empty.unmeasured.frameStripFrameBleeds, /no vertical frame-strip/);

    const unloaded = judgeFrameStripViewports([
      { id: "u", viewport: { x: 0, y: 0, width: 64, height: 64 }, stripNatural: { width: 0, height: 0 }, loaded: false },
    ]);
    assert.deepEqual(unloaded.measures, {});
    assert.match(unloaded.unmeasured.frameStripAspectMismatches, /not loaded/);

    const hidden = judgeFrameStripViewports([
      { id: "h", viewport: { x: 0, y: 0, width: 64, height: 64 }, stripNatural: { width: 64, height: 256 }, visible: false },
    ]);
    assert.deepEqual(hidden.measures, {});
    assert.match(hidden.unmeasured.frameStripAspectMismatches, /not visible/);

    const single = judgeFrameStripViewports([
      { id: "s", viewport: { x: 0, y: 0, width: 64, height: 64 }, stripNatural: { width: 64, height: 64 } },
    ]);
    assert.deepEqual(single.measures, {});
    assert.match(single.unmeasured.frameStripAspectMismatches, /not a multi-frame/);
  });
});

for (const scale of SCALES) {
  describe(`Ouro Feel frame-strip viewport in WebKit at ${scale}x`, () => {
    test(`intact square playback viewport aligned to frame 1 passes both measures with painted contrast at ${scale}x`, async () => {
      const { result, contrast } = await runWebKitStripFixture(
        "good-square",
        scale,
        `<div id="vp" style="width:64px;height:64px;overflow:hidden;border-radius:10px">
           <img src="${stripDataUrl}" style="display:block;width:64px;height:256px;transform:translateY(-64px)" alt="" />
         </div>`,
      );
      assert.equal(result.measures.frameStripAspectMismatches, 0, JSON.stringify(result.findings));
      assert.equal(result.measures.frameStripFrameBleeds, 0, JSON.stringify(result.findings));
      assert.equal(result.measuredStrips, 1);
      assert.ok(contrast >= 150, `expected visible frame pixels, got contrast ${contrast}`);
    });

    test(`tall rectangular viewport on a square vertical frame strip flags both rectangular aspect and multi-frame bleed at ${scale}x`, async () => {
      const { result, contrast } = await runWebKitStripFixture(
        "bad-tall-rect",
        scale,
        `<div id="vp" style="width:64px;height:96px;overflow:hidden;border-radius:10px">
           <img src="${stripDataUrl}" style="display:block;width:64px;height:256px;transform:translateY(0px)" alt="" />
         </div>`,
      );
      assert.equal(result.measures.frameStripAspectMismatches, 1, JSON.stringify(result.findings));
      assert.equal(result.measures.frameStripFrameBleeds, 1, JSON.stringify(result.findings));
      assert.ok(result.findings.some((f) => f.kind === "rectangular-viewport"));
      assert.ok(result.findings.some((f) => f.kind === "multi-frame-exposed" && f.measurements.framesVisibleY === 1.5));
      assert.ok(contrast >= 150);
    });

    test(`wide rectangular viewport on a square vertical frame strip flags rectangular aspect and frame scale mismatch at ${scale}x`, async () => {
      const { result } = await runWebKitStripFixture(
        "bad-wide-rect",
        scale,
        `<div id="vp" style="width:96px;height:64px;overflow:hidden;border-radius:10px">
           <img src="${stripDataUrl}" style="display:block;width:96px;height:384px;transform:translateY(0px)" alt="" />
         </div>`,
      );
      assert.equal(result.measures.frameStripAspectMismatches, 1, JSON.stringify(result.findings));
      assert.equal(result.measures.frameStripFrameBleeds, 1, JSON.stringify(result.findings));
      assert.ok(result.findings.some((f) => f.kind === "rectangular-viewport"));
      assert.ok(result.findings.some((f) => f.kind === "frame-scale-mismatch"));
    });

    test(`square viewport straddling an inter-frame seam flags seam-misaligned bleed while keeping aspect clean at ${scale}x`, async () => {
      const { result } = await runWebKitStripFixture(
        "bad-seam-offset",
        scale,
        `<div id="vp" style="width:64px;height:64px;overflow:hidden;border-radius:10px">
           <img src="${stripDataUrl}" style="display:block;width:64px;height:256px;transform:translateY(-24px)" alt="" />
         </div>`,
      );
      assert.equal(result.measures.frameStripAspectMismatches, 0, JSON.stringify(result.findings));
      assert.equal(result.measures.frameStripFrameBleeds, 1, JSON.stringify(result.findings));
      assert.ok(result.findings.some((f) => f.kind === "seam-misaligned" && f.measurements.seamOffsetPx === 24));
    });

    test(`CSS background-image sprite strip viewport distinguishes square intact vs rectangular playback at ${scale}x`, async () => {
      const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: scale });
      try {
        await page.setContent(`<!doctype html><style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;display:flex;gap:16px;align-items:center;justify-content:center;background:#f4f4f6}</style>
          <div id="bg-good" data-ouro-frame-strip data-frame-count="4" data-natural-width="64" data-natural-height="256"
            style="width:64px;height:64px;background-image:url('${stripDataUrl}');background-size:64px 256px;background-position:0 -128px;background-repeat:no-repeat"></div>
          <div id="bg-bad" data-ouro-frame-strip data-frame-count="4" data-natural-width="64" data-natural-height="256"
            style="width:64px;height:96px;background-image:url('${stripDataUrl}');background-size:64px 256px;background-position:0 -128px;background-repeat:no-repeat"></div>`);
        await page.evaluate(
          () => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))),
        );
        const samples = await page.evaluate(() =>
          [...globalThis.document.querySelectorAll("[data-ouro-frame-strip]")].map((el) => {
            const rect = el.getBoundingClientRect();
            const style = globalThis.getComputedStyle(el);
            const parts = style.backgroundSize.split(/\s+/).map((v) => Number.parseFloat(v));
            const count = Number.parseInt(el.getAttribute("data-frame-count"), 10);
            const posY = Math.abs(Number.parseFloat(style.backgroundPositionY) || 0);
            return {
              id: `div#${el.id}`,
              viewport: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
              stripNatural: {
                width: Number.parseFloat(el.getAttribute("data-natural-width")),
                height: Number.parseFloat(el.getAttribute("data-natural-height")),
              },
              renderedFrameSize: { width: parts[0], height: parts[1] / count },
              offsetY: posY,
              frameCount: count,
              loaded: style.backgroundImage !== "none",
              visible: rect.width > 0 && rect.height > 0,
            };
          }),
        );
        const good = judgeFrameStripViewports([samples[0]]);
        assert.equal(good.measures.frameStripAspectMismatches, 0, JSON.stringify(good.findings));
        assert.equal(good.measures.frameStripFrameBleeds, 0, JSON.stringify(good.findings));

        const bad = judgeFrameStripViewports([samples[1]]);
        assert.equal(bad.measures.frameStripAspectMismatches, 1, JSON.stringify(bad.findings));
        assert.equal(bad.measures.frameStripFrameBleeds, 1, JSON.stringify(bad.findings));
      } finally {
        await page.close();
      }
    });
  });
}
