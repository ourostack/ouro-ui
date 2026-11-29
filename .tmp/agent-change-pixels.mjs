import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true });
try {
  for (const [name, width, height] of [["narrow", 320, 568], ["phone", 390, 844], ["short", 390, 500], ["desktop", 1280, 800]]) {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 2,
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await page.goto("https://127.0.0.1:46174/docs/agent-change/", { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const demo = page.getByRole("region", { name: "Live demo" });
    await demo.scrollIntoViewIfNeeded();
    const message = demo.getByRole("textbox", { name: "Message" });
    await message.fill("Turn task alerts on");
    await message.press("Enter");
    const pane = demo.getByRole("region", { name: "Agent settings" });
    await pane.getByRole("switch", { name: "Task alerts" }).and(page.locator('[aria-checked="true"]')).waitFor();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-ouro-part="highlight"]')).opacity === "0");
    await pane.screenshot({ path: `.tmp/agent-change-geometry-captures/docs-${name}-active.png` });
    await pane.getByRole("button", { name: "Undo" }).click();
    await pane.getByRole("switch", { name: "Task alerts" }).and(page.locator('[aria-checked="false"]')).waitFor();
    await pane.screenshot({ path: `.tmp/agent-change-geometry-captures/docs-${name}-undo.png` });
    await context.close();
  }
} finally {
  await browser.close();
}
