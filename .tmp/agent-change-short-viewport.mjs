import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const output = ".tmp/agent-change-proof";
const browser = await chromium.launch({ headless: true });
const results = [];

try {
  for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 500 },
      deviceScaleFactor: 2,
      colorScheme: theme,
    });
    const page = await context.newPage();
    await page.goto("http://127.0.0.1:46175/?story=journey", { waitUntil: "networkidle" });
    await page.evaluate(async (dark) => {
      document.documentElement.classList.toggle("dark", dark);
      await document.fonts.ready;
    }, theme === "dark");
    const message = page.getByRole("textbox", { name: "Message" });
    await message.focus();
    await page.evaluate(() => window.agentChangeProof.turnOnAlerts());
    const pane = page.getByRole("region", { name: "Agent settings" });
    const setting = pane.getByRole("switch", { name: "Task alerts" });
    await setting.and(page.locator('[aria-checked="true"]')).waitFor();
    await pane.getByText("Task alerts: off to on").waitFor();
    await pane.evaluate(async (element) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await Promise.allSettled(element.getAnimations({ subtree: true }).map((animation) => animation.finished));
    });
    const result = await page.evaluate(() => {
      const dismiss = document.querySelector('[data-ouro-part="dismiss"]');
      const receipt = dismiss?.closest(".sticky");
      const setting = [...document.querySelectorAll('[role="switch"]')].find((item) => {
        const label = document.getElementById(item.getAttribute("aria-labelledby") ?? "");
        return label?.textContent?.trim() === "Task alerts";
      });
      if (!receipt || !setting) throw new Error("The receipt or changed setting is missing");
      const line = receipt.getBoundingClientRect();
      const target = setting.getBoundingClientRect();
      return {
        width: innerWidth,
        height: innerHeight,
        visualHeight: visualViewport?.height,
        receipt: { top: line.top, bottom: line.bottom },
        target: { top: target.top, bottom: target.bottom },
        focusStayed: document.activeElement?.getAttribute("placeholder") === "Ask your agent",
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    assert.ok(result.receipt.top >= 0 && result.receipt.bottom <= result.height, JSON.stringify(result));
    assert.ok(result.target.top >= result.receipt.bottom && result.target.bottom <= result.height, JSON.stringify(result));
    assert.ok(result.focusStayed && result.overflow <= 1, JSON.stringify(result));
    await page.screenshot({ path: `${output}/journey-short-viewport-${theme}.png` });
    results.push({ theme, ...result });
    await context.close();
  }
  await writeFile(`${output}/short-viewport.json`, `${JSON.stringify({
    method: "A 390x500 CSS viewport in headless Chromium; this is not a native phone keyboard.",
    results,
  }, null, 2)}\n`);
} finally {
  await browser.close();
}
