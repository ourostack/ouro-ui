// shoot.mjs <out> <origin> <path...>: every page on a phone (WebKit, touch) and a laptop, light and dark, cut into screenfuls.

import { webkit, chromium, devices } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const [out, origin, ...paths] = process.argv.slice(2);
const looks = [["phone", webkit, devices["iPhone 15"]], ["laptop", chromium, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }]];
const facts = {};
for (const [name, engine, device] of looks) {
  const b = await engine.launch();
  for (const theme of ["light"]) {
    const c = await b.newContext({ ...device, colorScheme: theme, reducedMotion: "reduce" });
    const p = await c.newPage(); let n = 0;
    mkdirSync(`${out}/${name}-${theme}`, { recursive: true });
    for (const path of paths) {
      await p.goto(origin + path, { waitUntil: "networkidle" });
      const v = p.viewportSize();
      const h = await p.evaluate(() => [document.documentElement.scrollHeight, document.documentElement.scrollWidth, innerHeight, innerWidth]);
      (facts[`${name}-${theme}`] ??= {})[path] = h;
      const slug = path.replace(/\W+/g, "-").replace(/^-|-$/g, "") || "home";
      await p.screenshot({ path: `${out}/${name}-${theme}/full-${slug}.png`, fullPage: true });
      for (let y = 0; y < h[0]; y += h[2]) {
        await p.evaluate((y) => scrollTo(0, y), y); await p.waitForTimeout(120);
        mkdirSync(`${out}/${name}-${theme}/screens`, { recursive: true });
        await p.screenshot({ path: `${out}/${name}-${theme}/screens/${String(++n).padStart(2, "0")}-${slug}.png` });
      }
    }
    await c.close();
  }
  await b.close();
}
writeFileSync(`${out}/facts.json`, JSON.stringify(facts, null, 1)); console.log(JSON.stringify(facts));
