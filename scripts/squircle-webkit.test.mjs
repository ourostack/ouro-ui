import assert from "node:assert/strict";
import test from "node:test";
import postcss from "postcss";
import { chromium, webkit } from "playwright";
import { squircleCorners } from "../registry/ouro/lib/ouro/squircle-corners.ts";

// A bordered control in every state Ouro HX paints one (rest, hover overlay, focus ring, disabled), drawn by Chromium's corner-shape
// (the reference) and by WebKit on the plugin's fallback branch, in light and dark, at 1x, 2x and 3x. The fallback must keep its
// border ring unbroken through every corner and keep each fill and overlay inside it.
const states = {
  rest: "",
  hover: ".b::before{content:'';position:absolute;inset:-1px;border-radius:inherit;corner-shape:inherit;background:currentColor;opacity:.08}",
  focus: ".b{outline:2px solid #3b82f6;outline-offset:2px}",
  disabled: ".b{opacity:.5}",
};
const schemes = {
  light: { page: "#ffffff", ink: [29, 78, 216], fill: "#ffffff" },
  dark: { page: "#111111", ink: [147, 197, 253], fill: "#111111" },
};

const stylesheet = async (extra, scheme) => (await postcss([squircleCorners()]).process(
  `.b{position:relative;box-sizing:border-box;width:80px;height:40px;margin:12px;border:1px solid rgb(${scheme.ink});border-radius:16px;background:${scheme.fill};color:rgb(${scheme.ink})}${extra}`,
  { from: undefined },
)).css;

async function pixels(page, scale) {
  const png = (await page.screenshot()).toString("base64");
  return page.evaluate(async ({ png, scale }) => {
    const image = new globalThis.Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = globalThis.document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    return { data: [...context.getImageData(0, 0, canvas.width, canvas.height).data], width: canvas.width, scale };
  }, { png, scale });
}

const distance = (data, width, x, y, page) => {
  const i = (Math.round(y) * width + Math.round(x)) * 4;
  return Math.hypot(data[i] - page[0], data[i + 1] - page[1], data[i + 2] - page[2]);
};

test("WebKit's squircle fallback draws every corner's border unbroken and keeps overlays inside it, in every state", { timeout: 240_000 }, async () => {
  const measured = {};
  for (const [engineName, engine, forced] of [["chromium", chromium, false], ["webkit", webkit, true]]) {
    const browser = await engine.launch({ headless: true });
    try {
      for (const scale of [1, 2, 3]) {
        const page = await browser.newPage({ viewport: { width: 104, height: 64 }, deviceScaleFactor: scale });
        for (const [schemeName, scheme] of Object.entries(schemes)) {
          const pageRgb = scheme.page === "#ffffff" ? [255, 255, 255] : [17, 17, 17];
          for (const [stateName, extra] of Object.entries(states)) {
            let css = await stylesheet(extra, scheme);
            if (forced) css = `${css.replaceAll(/\(corner-shape:\s*squircle\)/g, "(ouro-native-corner-shape: squircle)")}*{corner-shape:round !important}`;
            await page.setContent(`<style>html{background:${scheme.page}}body{margin:0}${css}</style><div class="b"></div>`);
            const { data, width } = await pixels(page, scale);
            // The ring's brightest pixel on the top edge is what a whole border looks like; each corner's diagonal must keep most of it.
            const edge = Math.max(...Array.from({ length: 6 * scale }, (_, k) => distance(data, width, (52 + k) * scale, 12.5 * scale, pageRgb)));
            const box = { left: 12, top: 12, right: 92, bottom: 52 };
            for (const [name, sx, sy] of [["tl", 1, 1], ["tr", -1, 1], ["br", -1, -1], ["bl", 1, -1]]) {
              const cx = sx > 0 ? box.left : box.right, cy = sy > 0 ? box.top : box.bottom;
              // Rays from the corner circle's centre sweep the whole arc; the ring must show along every one.
              const centre = [cx + sx * 9.2, cy + sy * 9.2];
              let ring = Infinity;
              for (let angle = 0; angle <= 90; angle += 3) {
                const dx = -sx * Math.cos((angle * Math.PI) / 180), dy = -sy * Math.sin((angle * Math.PI) / 180);
                let best = 0;
                for (let r = 6; r <= 12.5; r += 0.25) best = Math.max(best, distance(data, width, (centre[0] + dx * r) * scale, (centre[1] + dy * r) * scale, pageRgb));
                ring = Math.min(ring, best);
              }
              const corner = `${engineName} ${scale}x ${schemeName} ${stateName} ${name}`;
              measured[corner] = ring / edge;
              assert.ok(ring / edge >= 0.88, `${corner}: the border breaks at the corner (${(ring / edge).toFixed(2)} of its edge)`);
              if (stateName === "hover") {
                const outside = distance(data, width, (cx - sx * 0.25) * scale, (cy - sy * 0.25) * scale, pageRgb);
                assert.ok(outside < 40, `${corner}: the hover fill leaves the border's corner (${outside.toFixed(0)})`);
              }
            }
          }
        }
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
  assert.ok(Object.keys(measured).length === 2 * 3 * 2 * 4 * 4);
});
