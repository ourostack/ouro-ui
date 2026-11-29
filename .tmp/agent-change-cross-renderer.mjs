import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium, webkit } from "playwright";

const output = ".tmp/agent-change-proof";
const measurements = [];

for (const [engine, browserType] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await browserType.launch({ headless: true });
  try {
    for (const theme of ["light", "dark"]) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        reducedMotion: "reduce",
      });
      try {
        const page = await context.newPage();
        await page.goto("http://127.0.0.1:46175/?story=changed", { waitUntil: "networkidle" });
        await page.evaluate(async (dark) => {
          document.documentElement.classList.toggle("dark", dark);
          await document.fonts.ready;
        }, theme === "dark");
        const setting = page.getByRole("switch", { name: "Task alerts" });
        await setting.and(page.locator('[aria-checked="true"]')).waitFor();
        const highlight = page.locator('[data-ouro-part="highlight"]');
        await highlight.waitFor();
        await highlight.evaluate(async (element) => {
          element.style.transition = "none";
          element.style.opacity = "1";
          element.removeAttribute("data-ending-style");
          element.setAttribute("data-highlighted", "");
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        });
        assert.equal(await setting.getAttribute("aria-checked"), "true");
        const row = highlight.locator("..");
        const shape = await highlight.evaluate((element) => {
          const style = getComputedStyle(element);
          const box = element.getBoundingClientRect();
          return {
            native: CSS.supports("corner-shape", "squircle"),
            shapePath: CSS.supports("clip-path", "shape(from 0 0, close)"),
            corner: style.getPropertyValue("corner-shape"),
            clip: style.clipPath,
            width: box.width,
            height: box.height,
            background: style.backgroundColor,
          };
        });
        assert.ok(shape.native || shape.shapePath, `${engine}: no squircle renderer`);
        if (shape.native) assert.match(shape.corner, /squircle|superellipse\(2\)/);
        else assert.notEqual(shape.clip, "none", `${engine}: the squircle fallback is absent`);
        assert.notEqual(shape.background, "rgba(0, 0, 0, 0)");
        await row.screenshot({ path: `${output}/highlight-${engine}-${theme}.png` });
        measurements.push({ engine, theme, ...shape });
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}

for (const theme of ["light", "dark"]) {
  const first = measurements.find((item) => item.engine === "chromium" && item.theme === theme);
  const second = measurements.find((item) => item.engine === "webkit" && item.theme === theme);
  assert.ok(Math.abs(first.width - second.width) <= 1, JSON.stringify({ first, second }));
  assert.ok(Math.abs(first.height - second.height) <= 2, JSON.stringify({ first, second }));
}
await writeFile(`${output}/cross-renderer.json`, `${JSON.stringify(measurements, null, 2)}\n`);
