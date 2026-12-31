import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { chromium, webkit } from "@playwright/test";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".webp": "image/webp", ".png": "image/png", ".avif": "image/avif" };
const server = createServer(async (req, res) => {
  let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path.endsWith("/")) path += "index.html";
  try {
    const body = await readFile(join("site/dist", path));
    res.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((done) => server.listen(4173, done));
for (const [name, type] of Object.entries({ chromium, webkit })) {
  const browser = await type.launch(name==="chromium"?{args:["--use-mock-keychain","--password-store=basic"]}:{});
  for (const hold of [true, false]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
    const held = [];
    if (hold) await page.route(/chapter-two[^/]*\.js/, (route) => { held.push(route.request().url().split("/").pop()); });
    await page.goto("http://localhost:4173/nautilus/", { waitUntil: "load" });
    await page.keyboard.press("Shift");
    const box = page.locator("[data-ouro-composer-frame] textarea").first();
    await box.scrollIntoViewIfNeeded();
    if (!hold) await page.waitForFunction(() => Object.keys(document.querySelector("[data-ouro-composer-frame] textarea")).some((k) => k.startsWith("__reactProps")));
    const read = await box.evaluate((el) => {
      const frame = el.closest("[data-ouro-composer-frame]");
      document.documentElement.setAttribute("data-ouro-input-seen", "");
      el.focus({ preventScroll: true, focusVisible: true });
      const look = (n) => { const s = getComputedStyle(n); return `${s.outlineStyle} ${s.outlineWidth}`; };
      return { id: el.id, hydrated: Object.keys(el).some((k) => k.startsWith("__reactProps")), textarea: look(el), frame: look(frame), marked: frame.hasAttribute("data-ouro-composer-focused") };
    });
    console.log(`RESULT ${name} held=${hold} ${JSON.stringify(read)} chunks=${[...new Set(held)]}`);
    const r = await page.locator("[data-ouro-composer-frame]").first().boundingBox();
    await page.screenshot({ path: `probe-out/${process.env.VARIANT}-${name}-${hold ? "held" : "hydrated"}.png`, clip: { x: Math.max(0, r.x - 20), y: Math.max(0, r.y - 20), width: r.width + 40, height: r.height + 40 } });
    await page.close({ runBeforeUnload: false });
  }
  await browser.close();
}
server.close();
process.exit(0);
