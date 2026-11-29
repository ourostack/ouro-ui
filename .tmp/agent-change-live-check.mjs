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
    await demo.getByRole("button", { name: "Replay change" }).click();
    await demo.getByText("Task alerts: off to on").waitFor();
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
    await setting.and(page.locator('[aria-checked="true"]')).waitFor();
    assert.equal(await demo.getByRole("button", { name: "Dismiss" }).count(), 0);
    const control = await setting.elementHandle();
    await page.waitForFunction((element) => element === document.activeElement, control);
    await demo.screenshot({ path: `${output}/${name}-dismissed.png` });
    await demo.getByRole("button", { name: "Replay change" }).click();
    await setting.and(page.locator('[aria-checked="true"]')).waitFor();
    await demo.getByRole("button", { name: "Undo" }).click();
    await setting.and(page.locator('[aria-checked="false"]')).waitFor();
    const restoredControl = await setting.elementHandle();
    await page.waitForFunction((element) => element === document.activeElement, restoredControl);
    await demo.screenshot({ path: `${output}/${name}-undone.png` });
    await demo.getByRole("button", { name: "Close" }).click();
    await demo.getByText("Task alerts are off.").waitFor();
    const replay = await demo.getByRole("button", { name: "Replay change" }).elementHandle();
    await page.waitForFunction((element) => element === document.activeElement, replay);
    console.log(`${name}: page rendered the change, Dismiss preserved it, Undo reversed it, and Close returned focus`);
    await context.close();
  }
} finally {
  await browser.close();
}
