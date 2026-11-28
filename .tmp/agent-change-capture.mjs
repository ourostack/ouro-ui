import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const out = ".tmp/agent-change-proof";
await mkdir(out, { recursive: true });
const measurements = [];
const browser = await chromium.launch({ headless: true });

async function capture(page, element, path) {
  const box = await element.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) throw new Error("The capture's element or viewport is unavailable");
  const x = Math.max(0, Math.floor(box.x) - 16);
  const y = Math.max(0, Math.floor(box.y) - 16);
  const right = Math.min(viewport.width, Math.ceil(box.x + box.width) + 16);
  const bottom = Math.min(viewport.height, Math.ceil(box.y + box.height) + 16);
  await page.screenshot({ path, clip: { x, y, width: right - x, height: bottom - y } });
}

try {
  for (const [label, width, height] of [["phone", 390, 844], ["desktop", 1280, 800]]) {
    for (const theme of ["light", "dark"]) {
      const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: 2,
        colorScheme: theme,
        ignoreHTTPSErrors: true,
      });
      const page = await context.newPage();
      await page.goto("https://127.0.0.1:46174/docs/agent-change/", { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      const demo = page.locator('section[aria-label="Live demo"]');
      await demo.scrollIntoViewIfNeeded();
      await page.getByText("Turned on agent chat").waitFor();
      await page.getByRole("switch", { name: "Agent chat" }).and(page.locator('[aria-checked="true"]')).waitFor();
      await demo.screenshot({ path: `${out}/docs-${label}-${theme}-changed.png` });
      await page.screenshot({ path: `${out}/docs-${label}-${theme}-changed-viewport.png` });
      await page.getByRole("button", { name: "Dismiss" }).click();
      await page.getByText("Agent chat is on.").waitFor();
      await demo.screenshot({ path: `${out}/docs-${label}-${theme}-dismissed.png` });

      await page.goto("http://127.0.0.1:46175/?story=proposed", { waitUntil: "networkidle" });
      await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "dark");
      const proposal = page.locator('[data-ouro="agent-change"]');
      await proposal.getByText("Only you can allow messages to be sent for you.").waitFor();
      const story = page.getByRole("heading", { name: "Agent settings" }).locator("xpath=..");
      await capture(page, story, `${out}/proposal-${label}-${theme}.png`);
      await page.getByRole("switch", { name: "Send messages for me" }).click();
      await proposal.getByText("Turned on by you").waitFor();
      await capture(page, story, `${out}/accepted-${label}-${theme}.png`);
      await page.getByRole("button", { name: "Dismiss" }).click();
      await page.getByText("Sending messages for you is on.").waitFor();
      await capture(page, page.getByRole("heading", { name: "Conversation" }).locator("xpath=.."), `${out}/accepted-${label}-${theme}-dismissed.png`);

      await page.goto("http://127.0.0.1:46175/?story=changed", { waitUntil: "networkidle" });
      await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "dark");
      await page.getByRole("switch", { name: "Agent chat" }).and(page.locator('[aria-checked="true"]')).waitFor();
      const changed = page.getByRole("heading", { name: "Agent settings" }).locator("xpath=..");
      await capture(page, changed, `${out}/story-${label}-${theme}-changed.png`);
      await page.getByRole("button", { name: "Undo" }).click();
      await page.getByRole("switch", { name: "Agent chat" }).and(page.locator('[aria-checked="false"]')).waitFor();
      await capture(page, changed, `${out}/story-${label}-${theme}-undone.png`);

      await page.goto("http://127.0.0.1:46175/?story=journey", { waitUntil: "networkidle" });
      await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "dark");
      const message = page.getByRole("textbox", { name: "Message" });
      await message.focus();
      await page.screenshot({ path: `${out}/journey-${label}-${theme}-before.png` });
      await page.evaluate(() => {
        if (!window.agentChangeProof) throw new Error("The synthetic agent door is unavailable");
        window.agentChangeProof.turnOnChat();
      });
      const pane = page.getByRole("region", { name: "Agent settings" });
      const setting = page.getByRole("switch", { name: "Agent chat" });
      const dismiss = pane.getByRole("button", { name: "Dismiss" });
      await setting.and(page.locator('[aria-checked="true"]')).waitFor();
      const measured = await page.evaluate(() => {
        const pane = document.querySelector('[aria-label="Agent settings"]');
        const dismiss = pane?.querySelector('[data-ouro-part="dismiss"]');
        const receipt = dismiss?.closest(".sticky");
        const control = [...document.querySelectorAll('[role="switch"]')].find((item) => {
          const label = document.getElementById(item.getAttribute("aria-labelledby") ?? "");
          return label?.textContent?.trim() === "Agent chat";
        });
        if (!pane || !dismiss || !receipt || !control) throw new Error("The pane, receipt, or setting is missing");
        const viewport = pane.getBoundingClientRect();
        const line = receipt.getBoundingClientRect();
        const target = control.getBoundingClientRect();
        return {
          scrollTop: pane.scrollTop,
          receiptVisible: line.top >= viewport.top && line.bottom <= viewport.bottom,
          targetVisible: target.top >= line.bottom && target.bottom <= viewport.bottom,
          focusStayed: document.activeElement?.getAttribute("placeholder") === "Ask your agent",
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      assert.ok(measured.scrollTop > 0 && measured.receiptVisible && measured.targetVisible && measured.focusStayed && measured.overflow <= 1, JSON.stringify(measured));
      measurements.push({ label, theme, ...measured });
      await page.screenshot({ path: `${out}/journey-${label}-${theme}-open.png` });
      await dismiss.click();
      await page.getByText("Agent chat is on.").waitFor();
      await page.waitForFunction(() => document.activeElement?.getAttribute("placeholder") === "Ask your agent");
      await page.screenshot({ path: `${out}/journey-${label}-${theme}-returned.png` });
      await context.close();
    }
  }
  await writeFile(`${out}/measurements.json`, `${JSON.stringify(measurements, null, 2)}\n`);
} finally {
  await browser.close();
}
