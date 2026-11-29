import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const out = ".tmp/agent-change-proof";
const docs = process.argv.includes("--docs");
const prefix = docs ? "docs-demo" : "journey";
const browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ["--hide-scrollbars"] });
const results = [];

try {
  for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      reducedMotion: "reduce",
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await page.goto(docs ? "https://127.0.0.1:46174/docs/agent-change/" : "http://127.0.0.1:46175/?story=journey", { waitUntil: "networkidle" });
    await page.evaluate(async (dark) => {
      document.documentElement.classList.toggle("dark", dark);
      await document.fonts.ready;
    }, theme === "dark");
    if (docs) await page.getByRole("region", { name: "Live demo" }).scrollIntoViewIfNeeded();
    const message = page.getByRole("textbox", { name: "Message" });
    await message.fill("Turn task alerts on");
    await page.screenshot({ path: `${out}/${prefix}-phone-${theme}-reduced-before.png` });
    await page.evaluate(() => {
      window.__reducedChanges = [];
      window.__reducedScroll = [];
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (options) {
        window.__reducedScroll.push(options);
        return original.call(this, options);
      };
      new MutationObserver(() => {
        const control = [...document.querySelectorAll('[role="switch"]')].find((item) => {
          const label = document.getElementById(item.getAttribute("aria-labelledby") ?? "");
          return label?.textContent?.trim() === "Task alerts";
        });
        if (control) window.__reducedChanges.push(control.getAttribute("aria-checked"));
      }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-checked"] });
    });
    await message.press("Enter");
    await page.waitForFunction(() => window.__reducedChanges.length > 0 && window.__reducedScroll.length > 0);
    const setting = page.getByRole("switch", { name: "Task alerts" });
    await setting.and(page.locator('[aria-checked="true"]')).waitFor();
    const result = await page.evaluate(() => {
      const control = [...document.querySelectorAll('[role="switch"]')].find((item) => {
        const label = document.getElementById(item.getAttribute("aria-labelledby") ?? "");
        return label?.textContent?.trim() === "Task alerts";
      });
      const thumb = control?.querySelector("[data-ouro-switch-thumb]");
      const highlight = control?.closest('[data-ouro="switch"]')?.parentElement?.parentElement?.querySelector('[data-ouro-part="highlight"]');
      if (!thumb || !highlight) throw new Error("The reduced-motion target is incomplete");
      return {
        firstValue: window.__reducedChanges[0],
        scrollBehavior: window.__reducedScroll[0]?.behavior,
        thumbTransition: getComputedStyle(thumb).transitionProperty,
        thumbTransitionDuration: getComputedStyle(thumb).transitionDuration,
        highlightTransition: getComputedStyle(highlight).transitionProperty,
        highlightTransitionDuration: getComputedStyle(highlight).transitionDuration,
        highlightTransitionDelay: getComputedStyle(highlight).transitionDelay,
        focusStayed: document.activeElement?.getAttribute("name") === "message",
      };
    });
    assert.equal(result.firstValue, "true", JSON.stringify(result));
    assert.equal(result.scrollBehavior, "instant", JSON.stringify(result));
    assert.ok(result.thumbTransitionDuration.split(",").every((duration) => parseFloat(duration) === 0), JSON.stringify(result));
    assert.deepEqual(result.highlightTransition.split(",").map((property) => property.trim()), ["background-color", "opacity"], JSON.stringify(result));
    assert.ok(result.highlightTransitionDuration.split(",").every((duration) => parseFloat(duration) > 0 && parseFloat(duration) <= 0.15), JSON.stringify(result));
    assert.ok(result.highlightTransitionDelay.split(",").every((delay) => parseFloat(delay) === 0), JSON.stringify(result));
    assert.equal(result.focusStayed, true, JSON.stringify(result));
    await page.screenshot({ path: `${out}/${prefix}-phone-${theme}-reduced.png` });
    results.push({ theme, ...result });
    await context.close();
  }
  await writeFile(`${out}/${docs ? "docs-demo-" : ""}reduced-motion.json`, `${JSON.stringify(results, null, 2)}\n`);
} finally {
  await browser.close();
}
