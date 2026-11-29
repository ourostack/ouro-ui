import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const url = "https://ui.ouroboros.bot/docs/agent-change/";
const output = ".tmp/agent-change-live";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });

try {
  for (const [name, width, height] of [["narrow-phone", 320, 568], ["phone", 390, 844], ["desktop", 1280, 800]]) {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 2,
      isMobile: name !== "desktop",
      hasTouch: name !== "desktop",
    });
    const page = await context.newPage();
    const response = await page.goto(url, { waitUntil: "networkidle" });
    assert.ok(response?.ok(), `The page returned ${response?.status()}`);
    await page.evaluate(() => document.fonts.ready);
    const demo = page.getByRole("region", { name: "Live demo" });
    await demo.scrollIntoViewIfNeeded();
    const setting = demo.getByRole("switch", { name: "Task alerts" });
    const message = demo.getByRole("textbox", { name: "Message" });
    await message.fill("Turn task alerts on");
    await message.press("Enter");
    await demo.getByText(/^Task alerts: off to on/).waitFor();
    await setting.and(page.locator('[aria-checked="true"]')).waitFor();
    const pane = demo.getByRole("region", { name: "Agent settings" });
    assert.ok(await demo.getByRole("button", { name: "Dismiss" }).isVisible());
    assert.equal(await message.evaluate((element) => document.activeElement === element), true);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `The live page overflows by ${overflow}px`);
    await demo.evaluate(async (root) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await Promise.all(root.getAnimations({ subtree: true }).map((animation) => animation.finished));
    });
    await pane.screenshot({ path: `${output}/${name}-changed.png` });
    await demo.getByRole("button", { name: "Dismiss" }).click();
    await pane.waitFor({ state: "detached" });
    assert.equal(await demo.getByRole("button", { name: "Dismiss" }).count(), 0);
    await demo.getByText("Task alerts are on.").waitFor();
    const composer = await message.elementHandle();
    await page.waitForFunction((element) => element === document.activeElement, composer);
    await demo.screenshot({ path: `${output}/${name}-dismissed.png` });
    await message.fill("Turn task alerts off");
    await message.press("Enter");
    await setting.and(page.locator('[aria-checked="false"]')).waitFor();
    await demo.getByText(/^Task alerts: on to off/).waitFor();
    await demo.getByRole("button", { name: "Undo" }).click();
    await setting.and(page.locator('[aria-checked="true"]')).waitFor();
    const restoredControl = await setting.elementHandle();
    await page.waitForFunction((element) => element === document.activeElement, restoredControl);
    await demo.getByText("Undid: task alerts are on.").waitFor();
    await pane.screenshot({ path: `${output}/${name}-undone.png` });
    await demo.getByRole("button", { name: "Close", exact: true }).click();
    await demo.getByText("Undid: task alerts are on.").waitFor();
    await page.waitForFunction((element) => element === document.activeElement, composer);
    console.log(`${name}: page accepted on and off requests, Dismiss returned to the conversation and preserved the change, Undo reversed it, and Close returned focus`);
    await context.close();
  }
} finally {
  await browser.close();
}
