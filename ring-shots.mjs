import { webkit, chromium } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };
const server = createServer(async (q, r) => {
  let p = decodeURIComponent(new URL(q.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html";
  try { const b = await readFile(join("site/dist", p)); r.writeHead(200, { "content-type": types[extname(p)] ?? "application/octet-stream" }); r.end(b); } catch { r.writeHead(404); r.end(); }
}).listen(4599);
for (const [name, type] of [["webkit", webkit], ["chromium", chromium]]) {
  const b = await type.launch();
  for (const dark of [false, true]) {
    const c = await b.newContext({ javaScriptEnabled: false, deviceScaleFactor: 2, viewport: { width: 900, height: 900 } });
    const p = await c.newPage();
    await p.goto("http://localhost:4599/docs/composer/");
    if (dark) await p.evaluate(() => document.documentElement.classList.add("dark"));
    const f = p.locator("[data-ouro-composer-frame]").first(), t = f.locator("textarea");
    console.log(name, dark, await p.locator("[data-ouro-composer-frame]").count());
    await f.scrollIntoViewIfNeeded();
    for (const s of ["rest", "focus"]) {
      if (s === "focus") await t.focus();
      await p.waitForTimeout(600);
      const x = await f.boundingBox();
      await p.screenshot({ path: `/tmp/v/${name}-${dark ? "dark" : "light"}-${s}.png`, clip: { x: x.x - 12, y: x.y - 12, width: x.width + 24, height: x.height + 24 } });
      console.log(await t.evaluate((e) => { const g = getComputedStyle(e); return [g.outlineStyle, g.outlineWidth, g.outlineOffset, g.borderRadius, g.outlineColor].join(" "); }));
    }
    // Nothing above the text, so the ring's corners meet the frame's: the default, round and larger corners.
    for (const [k, css] of [["plain", ""], ["round", ":root{--ouro-corner-shape:round!important}"], ["big", "[data-ouro-composer-frame]{border-radius:20px!important}"]]) {
      await p.addStyleTag({ content: css + "[data-ouro-composer-frame]>:not([data-ouro-composer-body]){display:none!important}" });
      await t.focus(); await p.waitForTimeout(400);
      const x = await f.boundingBox();
      await p.screenshot({ path: `/tmp/v/${name}-${dark ? "dark" : "light"}-${k}.png`, clip: { x: x.x - 12, y: x.y - 12, width: x.width + 24, height: x.height + 24 } });
      console.log(k, await f.evaluate((e) => { const a = e.getBoundingClientRect(), b = e.querySelector("textarea").getBoundingClientRect(), g = getComputedStyle(e); return [a.x - b.x, a.y - b.y, g.borderRadius, g.cornerShape, g.clipPath].join(" "); }));
    }
    await c.close();
  }
  await b.close();
}
server.close();
