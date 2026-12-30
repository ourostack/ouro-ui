import { mkdirSync } from "node:fs";
import { chromium, webkit } from "playwright";
import { launchBrowser } from "../chromium-launch.mjs";
mkdirSync("out", { recursive: true });
const site = "https://ui.ouroboros.bot";
const scan = () => {
  const { document, getComputedStyle } = globalThis;
  const num = (v, w, h) => (v.endsWith("%") ? (parseFloat(v) / 100) * Math.min(w, h) : parseFloat(v) || 0);
  const rows = [];
  for (const el of document.querySelectorAll("*")) {
    const s = getComputedStyle(el);
    if (s.clipPath === "none" && !s.getPropertyValue("--sq-tl")) continue;
    const { width: w, height: h } = el.getBoundingClientRect();
    if (!w || !h) continue;
    const raw = ["tl", "tr", "br", "bl"].map((c) => s.getPropertyValue(`--sq-${c}`).trim());
    const k = raw.map((v) => num(v, w, h));
    if (!k.some(Boolean)) continue;
    const f = Math.min(1, w / (k[0] + k[1] || 1), h / (k[1] + k[2] || 1), w / (k[2] + k[3] || 1), h / (k[3] + k[0] || 1));
    const half = Math.min(w, h) / 2;
    rows.push({ slot: el.dataset.slot ?? el.dataset.ouroPart ?? el.dataset.ouro ?? el.tagName, text: (el.textContent ?? "").slice(0, 40), w: +w.toFixed(1), h: +h.toFixed(1), raw, m: s.getPropertyValue("--sq-m"), css: k.map((v) => +(v * f).toFixed(1)), drawn: k.map((v) => +Math.min(v, half).toFixed(1)), clip: s.clipPath.slice(0, 260), radius: s.borderRadius });
  }
  return rows;
};
for (const engine of [webkit, chromium]) {
  const browser = await launchBrowser(engine, { headless: true });
  const name = engine.name();
  const step = async (what, fn) => { try { await fn(); } catch (error) { console.log(name, what, "FAILED", String(error).slice(0, 400)); } };
  const open = async (path, { forced, dark = false, width = 390 }) => {
    const context = await browser.newContext({ viewport: { width, height: 1400 }, colorScheme: dark ? "dark" : "light" });
    const page = await context.newPage();
    let swapped = 0;
    if (forced) await page.route(/\.css(\?|$)|\/$|\.html/, async (route) => {
      const response = await route.fetch();
      const text = await response.text();
      swapped += (text.match(/corner-shape:\s*squircle\s*\)/g) ?? []).length;
      await route.fulfill({ response, body: text.replace(/\(\s*corner-shape:\s*squircle\s*\)/g, "(ouro-none: squircle)") });
    });
    await page.goto(site + path, { waitUntil: "load" });
    await page.waitForTimeout(4000);
    console.log(name, browser.version(), path, "supports corner-shape:", await page.evaluate(() => globalThis.CSS.supports("corner-shape", "squircle")), "forced:", forced, "swapped:", swapped);
    return page;
  };
  for (const [path, tag] of [["/storybook/iframe.html?id=chat-message--chat&viewMode=story", "chat"], ["/storybook/iframe.html?id=chat-message--flat-channel&viewMode=story", "flat"], ["/docs/app-window/", "window"], ["/docs/message/", "message"], ["/", "home"]]) await step(tag, async () => {
    const page = await open(path, { forced: true });
    const rows = await page.evaluate(scan);
    console.log(tag, "boxes", rows.length);
    for (const row of rows) {
      const off = row.css.some((v, i) => Math.abs(v - row.drawn[i]) > 0.5);
      if (off || (tag === "chat" && /seating plan|Perfect, thank/.test(row.text)) || row.slot === "app-window-bar") console.log(off ? "DIFFERS" : "same", JSON.stringify(row));
    }
    await page.screenshot({ path: `out/${name}-${tag}-forced.png` });
  });
  for (const forced of [true, false]) await step("lightbox", async () => {
    const page = await open("/storybook/iframe.html?id=display-lightbox--photos&viewMode=story", { forced });
    await page.locator("button").first().click();
    await page.waitForTimeout(1500);
    console.log("LIGHTBOX", forced, JSON.stringify(await page.evaluate(() => [...globalThis.document.querySelectorAll('[role="dialog"]')].map((el) => { const s = globalThis.getComputedStyle(el); return { w: el.clientWidth, radius: s.borderRadius, sq: ["tl", "tr", "br", "bl"].map((c) => s.getPropertyValue(`--sq-${c}`)), clip: s.clipPath.slice(0, 200) }; }))));
    await page.screenshot({ path: `out/${name}-lightbox-${forced}.png` });
  });
  for (const forced of [true, false]) for (const id of ["chat", "avatar", "item-group"]) await step(id, async () => {
    if (id === "chat") return;
    const page = await open(`/docs/${id}/`, { forced, dark: true, width: 1280 });
    if (id === "avatar") {
      const found = await page.evaluate(() => [...globalThis.document.querySelectorAll('[data-ouro="avatar"]')].map((el) => { const s = globalThis.getComputedStyle(el); return { text: el.getAttribute("aria-label"), html: el.outerHTML.slice(0, 700), w: el.clientWidth, radius: s.borderRadius, shape: s.cornerShape, children: [...el.querySelectorAll("*")].slice(0, 4).map((c) => { const t = globalThis.getComputedStyle(c); return [c.tagName, t.borderRadius, t.cornerShape, t.borderWidth, t.boxShadow.slice(0, 80), t.outline]; }) }; }).filter((a) => /agent/.test(a.html)));
      console.log("AVATARS", JSON.stringify(found.slice(0, 3)));
    } else console.log("ITEMS", JSON.stringify(await page.evaluate(() => [...globalThis.document.querySelectorAll('[data-ouro="item-group"]')].map((g) => [...g.querySelectorAll('[data-ouro="item"]')].map((el) => { const s = globalThis.getComputedStyle(el); return [el.textContent.slice(0, 24), s.paddingInlineStart, s.paddingInlineEnd]; })))));
    const first = page.locator(`[data-ouro="${id}"]`).first();
    await first.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `out/${name}-${id}-${forced}.png`, fullPage: false });
  });
  await browser.close();
}
