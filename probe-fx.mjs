import { readFileSync } from "node:fs";
import postcss from "postcss";
import * as pw from "playwright";
import { squircleCorners } from "./registry/ouro/lib/ouro/squircle-corners.ts";
const base = readFileSync("registry/ouro/theme/ouro-base.css", "utf8");
const from = base.indexOf("/* An avatar's presence notch");
const notch = base.slice(from, base.indexOf("/*\n * Press feedback", from));
const css = (await postcss([squircleCorners()]).process(`${notch}
@layer utilities{
.chip{border-radius:8px;background:rgb(60,60,60);box-sizing:border-box;position:absolute;width:90.3px;height:28px;top:20px}
.av{border-radius:44%;background:#000;position:absolute;left:20px}}`, { from: undefined })).css.replaceAll("(corner-shape: squircle)", "(ouro-native: squircle)");
const bites = [["xs",20],["md",32],["xl",56],["3xl",96]];
const src = readFileSync("registry/ouro/components/ouro/avatar/avatar.tsx","utf8");
const sizesSrc = src.slice(src.indexOf("biteSizes"), src.indexOf("biteSizes")+700);
for (const name of ["firefox","chromium","webkit"]) {
  const browser = await pw[name].launch().catch((e) => { console.log(name, "no launch", String(e).slice(0,300)); });
  if (!browser) continue;
  console.log("==", name, browser.version());
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  await page.setContent(`<style>${css}</style><body style="margin:0;background:rgb(21,21,21)"></body>`);
  console.log("supports", await page.evaluate(() => [CSS.supports("corner-shape: squircle"), CSS.supports("clip-path: shape(from 0 0, close)")]));
  const px = async (clip) => { const b = (await page.screenshot({ clip })).toString("base64"); return page.evaluate(async (b) => { const i = new Image(); i.src = "data:image/png;base64," + b; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const x = c.getContext("2d"); x.drawImage(i,0,0); const d = x.getImageData(0,0,i.width,i.height).data; return Array.from({length:i.height},(_,r)=>Array.from({length:i.width},(_,k)=>d[(r*i.width+k)*4+1])); }, b); };
  for (const left of [31, 31.2, 31.39, 31.5, 31.7]) {
    await page.evaluate((l) => { document.body.innerHTML = `<div class="chip" style="left:${l}px"></div>`; }, left);
    const rows = await px({ x: 29, y: 19, width: 8, height: 12 });
    console.log("chip", left); for (const r of rows) console.log(r.join("\t"));
  }
  for (const [size] of bites) {
    const m = sizesSrc.match(new RegExp(`["']?${size}["']?: \\[["']([^"']+)["'], ["']([^"']+)["']\\]`));
    const box = { xs: 24, md: 40, xl: 64, "3xl": 128 }[size];
    if (!m) { console.log("no bite", size, sizesSrc.slice(0,400)); break; }
    for (const dir of ["ltr","rtl"]) for (const old of [false,true]) {
      await page.evaluate(([c,r,box,dir,old]) => { document.body.style.background = "#fff"; document.body.innerHTML = `<div dir="${dir}"><div class="av" ${old?"":"data-x"} data-ouro-bite style="width:${box}px;height:${box}px;top:20px;--ouro-bite-c:${c};--ouro-bite-r:${r};--ouro-avatar-size:${box}px"></div></div>`; }, [m[1],m[2],box,dir,old]);
      if (old) await page.addStyleTag({ content: "" });
      const rows = await px({ x: 20, y: 20, width: box, height: box });
      const c = parseFloat(m[1]), r = parseFloat(m[2]); let worst = 0;
      rows.forEach((row, y) => row.forEach((v, x) => { const u = (dir==="rtl" ? x+.5 : box-x-.5)-c, w = box-y-.5-c; if ((u**4+w**4)**.25 < r-1) worst = Math.max(worst, 255-v); }));
      if (!old) console.log("avatar", size, dir, m[1], m[2], "gap darkness", worst, "body darkness", 255-rows[box>>1][box>>1]);
    }
  }
  await browser.close();
}
