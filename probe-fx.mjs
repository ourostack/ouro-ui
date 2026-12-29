import { readFileSync, writeFileSync, rmSync } from "node:fs";
import postcss from "postcss";
import * as pw from "playwright";
import { squircleCorners as main } from "./registry/ouro/lib/ouro/squircle-corners-main.ts";
import { squircleCorners as chord } from "./registry/ouro/lib/ouro/squircle-corners.ts";
import { squircleCorners as strip } from "./registry/ouro/lib/ouro/squircle-corners-strip.ts";
const base = readFileSync("registry/ouro/theme/ouro-base.css", "utf8");
const from = base.indexOf("/* An avatar's presence notch");
const notch = base.slice(from, base.indexOf("/*\n * Press feedback", from));
const input = `${notch}\n@layer utilities{.av{border-radius:44%;background:#000;position:absolute;left:20px;top:20px}}`;
const make = async (plugin, native) => { const css = (await postcss([plugin()]).process(input, { from: undefined })).css; return native ? `${css}\n.av{corner-shape:squircle}` : css.replaceAll("(corner-shape: squircle)", "(ouro-native: squircle)"); };
const sheets = { native: await make(main, true), main: await make(main, false), strip: await make(strip, false), chord: await make(chord, false) };
const hole = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 2 2'%3E%3Cpath d='M2 1C2 .1 1.9 0 1 0S0 .1 0 1 .1 2 1 2 2 1.9 2 1z'/%3E%3C/svg%3E")`;
const at = "calc(var(--ouro-bite-c) - var(--ouro-bite-r))";
const cut = (side) => `mask:${hole} ${side} ${at} bottom ${at} / calc(2*var(--ouro-bite-r)) calc(2*var(--ouro-bite-r)) no-repeat border-box exclude, linear-gradient(#000 0 0) border-box`;
sheets.mask = `${sheets.main}\n.av[data-ouro-bite]{--sq-notch:initial !important;${cut("right")}}[dir="rtl"] .av[data-ouro-bite]{${cut("left")}}`;
// The same notch drawn inside one image the size of the box: an outer box and the notch as a hole, placed by fractions of the box.
const boxHole = (c, r, rtl) => { const f = (n) => +n.toFixed(5), X = (u) => f(rtl ? c - r * (u - 1) : 1 - c + r * (u - 1)), Y = (v) => f(1 - c + r * (v - 1)), P = (u, v) => `${X(u)} ${Y(v)}`; const d = `M-1-1H2V2H-1zM${P(2, 1)}C${P(2, .1)} ${P(1.9, 0)} ${P(1, 0)}C${P(.1, 0)} ${P(0, .1)} ${P(0, 1)}C${P(0, 1.9)} ${P(.1, 2)} ${P(1, 2)}C${P(1.9, 2)} ${P(2, 1.9)} ${P(2, 1)}z`; return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'%3E%3Cpath fill-rule='evenodd' d='${d}'/%3E%3C/svg%3E")`; };
sheets.boxmask = `${sheets.main}\n.av[data-ouro-bite]{--sq-notch:initial !important;mask:var(--hole) 0 0 / 100% 100% no-repeat}`;
const tried = Object.keys(sheets).filter((k) => k !== "native");
const variants = [["native", "native", true], ["nativeWhole", "native", false], ["whole", "main", false], ...tried.map((k) => [k, k, true])];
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
  const all = {};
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
          if (variant === "boxmask") await page.evaluate((h) => document.querySelector(".av").style.setProperty("--hole", h), boxHole(c / box, r / box, rtl));
          got[variant] = await read({ x: 20, y: 20, width: box, height: box });
        }
        const n = box * scale, line = {};
        if (!rtl && ((size === "md" && scale === 1) || (size === "xs" && scale === 2))) for (const k of ["exact", "native", "strip", "main", "chord", "boxmask"]) { console.log(`DUMP ${name} ${size} ${scale}x ${k}`); for (let y = n - 14; y < n; y++) console.log("DUMP", got[k].slice(y * n + n - 14, y * n + n).map((v) => String(v).padStart(4)).join("")); }
        for (const k of ["native", "nativeWhole", "whole", ...tried]) {
          const own = k.endsWith("hole") ? got.exactWhole : got.exact;
          let gap = 0, off = 0, moved = 0, edge = 0;
          for (let i = 0; i < n * n; i++) {
            const x = ((i % n) + 0.5) / scale, y = (Math.floor(i / n) + 0.5) / scale;
            const q = (((rtl ? x : box - x) - c) ** 4 + (box - y - c) ** 4) ** 0.25;
            if (q < r - 1) gap = Math.max(gap, got[k][i]);
            else if (q <= r + 1) edge = Math.max(edge, Math.abs(got[k][i] - own[i]));
            if (q > r + 1 && q < r + 0.25 * box) { off = Math.max(off, Math.abs(got[k][i] - own[i])); moved = Math.max(moved, Math.abs(got[k][i] - got.whole[i])); }
          }
          const worst = (all[k] ??= { gap: 0, off: 0, moved: 0, edge: 0 });
          worst.gap = Math.max(worst.gap, gap); worst.off = Math.max(worst.off, off); worst.moved = Math.max(worst.moved, moved); worst.edge = Math.max(worst.edge, edge);
          line[k] = [gap, off, moved, edge].join("/");
        }
        console.log(`${name} ${scale}x ${size} ${dir}`, JSON.stringify(line));
      }
    }
    await context.close();
  }
  console.log(`WORST ${name} gap/off exact/moved`, JSON.stringify(all));
  await browser.close();
}
