import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const url = "https://ui.ouroboros.bot/docs/agent-change/";
const output = ".tmp/agent-change-live";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });

try {
  for (const [name, width, height] of [["phone", 390, 844], ["desktop", 1280, 800]]) {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    const response = await page.goto(url, { waitUntil: "networkidle" });
    assert.ok(response?.ok(), `The page returned ${response?.status()}`);
    await page.evaluate(() => document.fonts.ready);
    const demo = page.getByRole("region", { name: "Live demo" });
    await demo.scrollIntoViewIfNeeded();
    const setting = demo.getByRole("switch", { name: "Task alerts" });
    await setting.scrollIntoViewIfNeeded();
    await demo.getByText("Turned on task alerts").waitFor();
    await setting.and(page.locator('[aria-checked="true"]')).waitFor();
    assert.ok(await demo.getByRole("button", { name: "Dismiss" }).isVisible());
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `The live page overflows by ${overflow}px`);
    await demo.evaluate(async (root) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await Promise.all(root.getAnimations({ subtree: true }).map((animation) => animation.finished));
    });
    await demo.screenshot({ path: `${output}/${name}-changed.png` });
    await demo.getByRole("button", { name: "Dismiss" }).click();
    await demo.getByText("Task alerts are on.").waitFor();
    const message = await demo.getByRole("textbox", { name: "Message" }).elementHandle();
    await page.waitForFunction((element) => element === document.activeElement, message);
    await demo.screenshot({ path: `${output}/${name}-dismissed.png` });
    console.log(`${name}: page rendered the change, Dismiss preserved it, and focus returned`);
    await context.close();
  }
} finally {
  await browser.close();
}
