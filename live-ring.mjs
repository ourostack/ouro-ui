import { appendFileSync, writeFileSync } from "node:fs";
import { chromium, webkit } from "playwright";
const say = (line) => { console.log(line); appendFileSync("ring.txt", line + "\n"); };
for (const engine of [webkit, chromium]) for (const force of [true, false]) for (const dir of ["rtl", "ltr"]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2 });
    let forced = 0;
    if (force) await page.route(/\.css(\?|$)/, async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      const next = body.replace(/\(corner-shape: ?squircle\)/g, "(ouro-check-native-shape: squircle)");
      if (next !== body) forced++;
      await route.fulfill({ response, body: next });
    });
    await page.goto("https://ui.ouroboros.bot/docs/time-grid/");
    await page.locator("html[data-site-ready]").waitFor({ state: "attached" });
    await page.evaluate((d) => { document.documentElement.dir = d; }, dir);
    const events = page.locator('[data-ouro-part="event"]');
    await events.first().waitFor();
    const n = Math.min(await events.count(), 3);
    say(`## ${engine.name()} ${browser.version()} ${dir} fallback ${force ? `forced in ${forced} sheets` : "as the engine has it"}; native corner-shape: ${await page.evaluate(() => CSS.supports("corner-shape", "squircle"))}; ${n} events`);
    for (let i = 0; i < n; i++) {
      const event = events.nth(i);
      await event.scrollIntoViewIfNeeded();
      await page.keyboard.press("Shift");
      await event.focus();
      const info = await event.evaluate(async (el) => {
        await Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {})));
        const s = getComputedStyle(el), r = el.getBoundingClientRect(), a = getComputedStyle(el, "::after");
        return { box: { x: r.x, y: r.y, width: r.width, height: r.height }, focusVisible: el.matches(":focus-visible"), dir: s.direction, borderLeft: s.borderLeftWidth, borderRight: s.borderRightWidth, outline: `${s.outlineWidth} ${s.outlineStyle} ${s.outlineColor} offset ${s.outlineOffset}`, after: `${a.content} left ${a.left} right ${a.right} border ${a.borderLeftWidth} ${a.borderRightWidth}` };
      });
      const { x, y, width, height } = info.box;
      const clip = { x: x - 8, y: y - 8, width: width + 16, height: height + 16 };
      const png = await page.screenshot({ clip });
      writeFileSync(`ring-${engine.name()}-${dir}-${force ? "forced" : "own"}-${i}.png`, png);
      const runs = await page.evaluate(async (base64) => {
        const image = new Image(); image.src = `data:image/png;base64,${base64}`; await image.decode();
        const c = document.createElement("canvas"); c.width = image.naturalWidth; c.height = image.naturalHeight;
        const g = c.getContext("2d"); g.drawImage(image, 0, 0);
        // Near the bottom of the event, under its text.
        const d = g.getImageData(0, Math.round(c.height - 16 - 24), c.width, 1).data, out = [];
        for (let k = 0; k < d.length; k += 4) { const p = `${d[k]},${d[k + 1]},${d[k + 2]}`; const last = out.at(-1); if (last?.[0] === p) last[1]++; else out.push([p, 1]); }
        const show = (list) => list.map(([p, w]) => `${p}x${w}`).join(" ");
        return `left ${show(out.slice(0, 8))}  ...  right ${show(out.slice(-8).reverse())}`;
      }, png.toString("base64"));
      say(JSON.stringify(info)); say(runs);
    }
  } catch (error) { say(`${engine.name()} ${dir}: ${error}`); }
  await browser.close();
}
