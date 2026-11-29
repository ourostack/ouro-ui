import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const output = ".tmp/agent-change-proof";
const browser = await chromium.launch({ headless: true });
const results = [];

try {
  for (const [theme, pointer] of [["light", "touch"], ["dark", "touch"], ["light", "fine"], ["dark", "fine"]]) {
    const touch = pointer === "touch";
    const suffix = touch ? theme : `fine-${theme}`;
    const context = await browser.newContext({
      viewport: { width: 390, height: 500 },
      deviceScaleFactor: 2,
      colorScheme: theme,
      isMobile: touch,
      hasTouch: touch,
    });
    const page = await context.newPage();
    await page.goto("http://127.0.0.1:46175/?story=journey", { waitUntil: "networkidle" });
    await page.evaluate(async (dark) => {
      document.documentElement.classList.toggle("dark", dark);
      await document.fonts.ready;
    }, theme === "dark");
    const message = page.getByRole("textbox", { name: "Message" });
    await message.fill("Turn task alerts on");
    await message.press("Enter");
    const pane = page.getByRole("region", { name: "Agent settings" });
    const setting = pane.getByRole("switch", { name: "Task alerts" });
    await setting.and(page.locator('[aria-checked="true"]')).waitFor();
    await pane.getByText(/^Task alerts: off to on/).waitFor();
    await pane.evaluate(async (element) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await Promise.allSettled(element.getAnimations({ subtree: true }).map((animation) => animation.finished));
    });
    const result = await page.evaluate(() => {
      const dismiss = document.querySelector('[data-ouro-part="dismiss"]');
      const receipt = dismiss?.closest(".sticky");
      const conversation = document.querySelector('[data-testid="conversation"]');
      const pane = document.querySelector('[aria-label="Agent settings"]');
      const heading = pane?.querySelector("h2");
      const close = [...pane?.querySelectorAll("button") ?? []].find((button) => button.textContent?.trim() === "Close");
      const scroller = pane?.querySelector('[aria-label="Settings options"]');
      const setting = [...document.querySelectorAll('[role="switch"]')].find((item) => {
        const label = document.getElementById(item.getAttribute("aria-labelledby") ?? "");
        return label?.textContent?.trim() === "Task alerts";
      });
      if (!receipt || !setting || !conversation || !heading || !scroller) throw new Error("The conversation, pane heading, receipt, or setting is missing");
      const line = receipt.getBoundingClientRect();
      const target = setting.getBoundingClientRect();
      const visible = (element) => {
        const bounds = element.getBoundingClientRect();
        return bounds.top >= 0 && bounds.bottom <= innerHeight;
      };
      return {
        width: innerWidth,
        height: innerHeight,
        visualHeight: visualViewport?.height,
        receipt: { top: line.top, bottom: line.bottom },
        target: { top: target.top, bottom: target.bottom },
        conversationVisible: visible(conversation),
        headingVisible: visible(heading),
        closeAbsent: !close,
        focusStayed: document.activeElement?.getAttribute("name") === "message",
        clippedRows: [...scroller.querySelectorAll('[data-ouro="switch"]')].flatMap((row) => {
          const viewport = scroller.getBoundingClientRect();
          const bounds = row.getBoundingClientRect();
          const visibleHeight = Math.min(bounds.bottom, viewport.bottom) - Math.max(bounds.top, viewport.top);
          if (visibleHeight <= 1 || (bounds.top >= viewport.top - 1 && bounds.bottom <= viewport.bottom + 1)) return [];
          const control = row.querySelector('[role="switch"]');
          return [document.getElementById(control?.getAttribute("aria-labelledby") ?? "")?.textContent ?? "unnamed"];
        }),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    await page.screenshot({ path: `${output}/journey-short-viewport-${suffix}.png` });
    assert.ok(result.receipt.top >= 0 && result.receipt.bottom <= result.height, JSON.stringify(result));
    assert.ok(result.target.top >= result.receipt.bottom && result.target.bottom <= result.height, JSON.stringify(result));
    assert.ok(result.conversationVisible && result.headingVisible && result.closeAbsent && result.focusStayed && result.overflow <= 1, JSON.stringify(result));
    assert.deepEqual(result.clippedRows, [], JSON.stringify(result));
    await pane.getByRole("button", { name: "Dismiss" }).click();
    await pane.waitFor({ state: "detached" });
    await page.getByText("Task alerts are on.").waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute("name") === "message");
    await page.screenshot({ path: `${output}/journey-short-viewport-${suffix}-dismissed.png` });
    await page.evaluate(() => window.agentChangeProof.reopen());
    await setting.and(page.locator('[aria-checked="true"]')).waitFor();
    await setting.scrollIntoViewIfNeeded();
    const scroller = page.getByRole("region", { name: "Settings options" });
    await scroller.evaluate(async (element) => {
      let previous = -1;
      let stable = 0;
      while (stable < 6) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        stable = element.scrollTop === previous ? stable + 1 : 0;
        previous = element.scrollTop;
      }
    });
    const dismissed = await scroller.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const top = bounds.top + element.clientTop;
      const bottom = top + element.clientHeight;
      return [...element.querySelectorAll('[data-ouro="switch"]')].flatMap((row) => {
        const rect = row.getBoundingClientRect();
        const visible = Math.min(rect.bottom, bottom) - Math.max(rect.top, top);
        if (visible <= 1 || (rect.top >= top - 1 && rect.bottom <= bottom + 1)) return [];
        const control = row.querySelector('[role="switch"]');
        return [document.getElementById(control?.getAttribute("aria-labelledby") ?? "")?.textContent ?? "unnamed"];
      });
    });
    await page.screenshot({ path: `${output}/journey-short-viewport-${suffix}-reopened.png` });
    assert.deepEqual(dismissed, [], JSON.stringify({ theme, pointer, dismissed }));
    results.push({ theme, pointer, ...result, dismissed });
    await context.close();
  }
  await writeFile(`${output}/short-viewport.json`, `${JSON.stringify({
    method: "A 390x500 CSS viewport with touch and fine pointers in headless Chromium; this is not a native phone keyboard.",
    results,
  }, null, 2)}\n`);
} finally {
  await browser.close();
}
