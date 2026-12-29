import { readFileSync, writeFileSync, rmSync } from "node:fs";
import postcss from "postcss";
import * as pw from "playwright";
import { squircleCorners as outline } from "./registry/ouro/lib/ouro/squircle-corners.ts";
import { squircleCorners as strip } from "./registry/ouro/lib/ouro/squircle-corners-strip.ts";
const LIB = "registry/ouro/lib/ouro/squircle-corners";
const ats = [0, 0.1, 0.2, 0.3, 0.35], cuts = {};
for (const at of ats) {
  const code = readFileSync(`${LIB}.ts`, "utf8");
  if (code.split("* 0.35").length !== 3) throw new Error("the split moved");
  writeFileSync(`${LIB}-at.ts`, code.replaceAll("* 0.35", `* ${at}`));
  cuts[`at${at}`] = (await import(`./${LIB}-at.ts?${at}`)).squircleCorners;
  rmSync(`${LIB}-at.ts`);
}
const base = readFileSync("registry/ouro/theme/ouro-base.css", "utf8");
const from = base.indexOf("/* An avatar's presence notch");
const notch = base.slice(from, base.indexOf("/*\n * Press feedback", from));
const input = `${notch}\n@layer utilities{.av{border-radius:44%;background:#000;position:absolute;left:20px;top:20px}}`;
const make = async (plugin, native) => { const css = (await postcss([plugin()]).process(input, { from: undefined })).css; return native ? `${css}\n.av{corner-shape:squircle}` : css.replaceAll("(corner-shape: squircle)", "(ouro-native: squircle)"); };
const sheets = { native: await make(outline, true), strip: await make(strip, false), outline: await make(outline, false) };
for (const k in cuts) sheets[k] = await make(cuts[k], false);
const tried = ["strip", ...Object.keys(cuts)];
const variants = [["native", "native", true], ["nativeWhole", "native", false], ["whole", "outline", false], ...tried.map((k) => [k, k, true])];
const src = readFileSync("registry/ouro/components/ouro/avatar/avatar.tsx", "utf8");
const table = src.slice(src.indexOf("biteSizes"), src.indexOf("biteSizes") + 900);
const boxes = { xs: 24, sm: 32, md: 40, lg: 48, xl: 64, "2xl": 72, "3xl": 112 };
// Darkness of the exact shape: a 44% squircle (exponent 4), less the notch (exponent 4), from 16 x 16 samples a pixel.
function exact(box, c, r, rtl, scale, bitten) {
  const n = box * scale, R = 0.44 * box, out = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let hit = 0;
    for (let i = 0; i < 256; i++) {
      const px = (x + ((i % 16) + 0.5) / 16) / scale, py = (y + (Math.floor(i / 16) + 0.5) / 16) / scale;
      const u = Math.max(0, R - Math.min(px, box - px)) / R, v = Math.max(0, R - Math.min(py, box - py)) / R;
      if (u ** 4 + v ** 4 > 1) continue;
      if (bitten && (((rtl ? px : box - px) - c) ** 4 + (box - py - c) ** 4) ** 0.25 < r) continue;
      hit++;
    }
    out.push(Math.round((hit / 256) * 255));
  }
  return out;
}
for (const name of (process.env.ENGINES ?? "firefox,chromium,webkit").split(",")) {
  const browser = await pw[name].launch().catch((e) => { console.log(name, "no launch", String(e).slice(0, 300)); });
  if (!browser) continue;
  console.log("==", name, browser.version());
  for (const scale of (process.env.SCALES ?? "1,2,3").split(",").map(Number)) {
    const context = await browser.newContext({ viewport: { width: 200, height: 200 }, deviceScaleFactor: scale });
    const page = await context.newPage();
    await page.setContent("<style></style><body style='margin:0;background:#fff'></body>");
    if (scale === 1) console.log("native corner-shape:", await page.evaluate(() => CSS.supports("corner-shape: squircle")));
    const read = async (clip) => { const b = (await page.screenshot({ clip })).toString("base64"); return page.evaluate(async (b) => { const i = new Image(); i.src = "data:image/png;base64," + b; await i.decode(); const k = document.createElement("canvas"); k.width = i.width; k.height = i.height; const g = k.getContext("2d"); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, i.width, i.height).data; return Array.from({ length: i.width * i.height }, (_, n) => 255 - d[n * 4 + 1]); }, b); };
    for (const [size, box] of Object.entries(boxes).filter(([k]) => !process.env.ONLY || process.env.ONLY.split(",").includes(k))) {
      const m = table.match(new RegExp(`["']?\\b${size}["']?: \\[["']([^"']+)["'], ["']([^"']+)["']\\]`));
      if (!m) { console.log("no bite", size, table); break; }
      const c = parseFloat(m[1]), r = parseFloat(m[2]);
      for (const dir of ["ltr", "rtl"]) {
        const rtl = dir === "rtl", got = { exact: exact(box, c, r, rtl, scale, true), exactWhole: exact(box, c, r, rtl, scale, false) };
        for (const [variant, sheet, bitten] of variants) {
          await page.evaluate(([css, c, r, box, dir, bitten]) => { document.querySelector("style").textContent = css; document.body.innerHTML = `<div dir="${dir}"><div class="av" ${bitten ? "data-ouro-bite" : ""} style="width:${box}px;height:${box}px;--ouro-bite-c:${c};--ouro-bite-r:${r};--ouro-avatar-size:${box}px"></div></div>`; }, [sheets[sheet], m[1], m[2], box, dir, bitten]);
          got[variant] = await read({ x: 20, y: 20, width: box, height: box });
        }
        const n = box * scale, stats = {}, rows = [];
        for (let i = 0; i < n * n; i++) {
          const x = ((i % n) + 0.5) / scale, y = (Math.floor(i / n) + 0.5) / scale;
          const q = (((rtl ? x : box - x) - c) ** 4 + (box - y - c) ** 4) ** 0.25;
          const where = q < r - 1 ? "gap" : q > r + 1 ? "out" : null;
          if (!where) continue;
          const seen = (k, d) => { stats[k] = Math.max(stats[k] ?? 0, d); };
          if (where === "gap") { for (const k of ["native", ...tried]) seen(`gap ${k}`, got[k][i]); continue; }
          for (const k of ["native", ...tried]) seen(`out ${k}-exact`, Math.abs(got[k][i] - got.exact[i]));
          for (const k of ["nativeWhole", "whole"]) seen(`out ${k}-exact`, Math.abs(got[k][i] - got.exactWhole[i]));
          for (const k of tried) { seen(`out ${k}-whole`, Math.abs(got[k][i] - got.whole[i])); seen(`out ${k}-native`, Math.abs(got[k][i] - got.native[i])); }
          if (tried.some((k) => Math.abs(got[k][i] - got.whole[i]) > 8)) rows.push([i % n, Math.floor(i / n), ...["exact", "native", "nativeWhole", "whole", ...tried].map((k) => got[k][i])]);
        }
        console.log(`${name} ${scale}x ${size} ${dir}`, JSON.stringify(stats));
        if (rows.length) console.log("  x,y,exact,native,nativeWhole,whole,strip,at0,at.1,at.2,at.3,at.35:", rows.slice(0, 14).map((w) => w.join(",")).join(" | "), rows.length > 14 ? `(+${rows.length - 14})` : "");
      }
    }
    await context.close();
  }
  await browser.close();
}
