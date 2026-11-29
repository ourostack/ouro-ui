import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const out = process.env.AGENT_CHANGE_PROOF_OUT ?? ".tmp/agent-change-proof";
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

async function settle(element) {
  await element.evaluate(async (root) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await Promise.all(root.getAnimations({ subtree: true }).map((animation) => animation.finished));
  });
}

async function visitFixture(page, story, theme) {
  await page.goto(`http://127.0.0.1:46175/?story=${story}`, { waitUntil: "networkidle" });
  await page.evaluate(async (dark) => {
    document.documentElement.classList.toggle("dark", dark);
    await document.fonts.ready;
  }, theme === "dark");
}

async function headingTypography(story) {
  return story.getByRole("heading", { name: "Agent settings" }).evaluate((heading) => {
    const style = getComputedStyle(heading);
    return { family: style.fontFamily, weight: style.fontWeight, size: style.fontSize, lineHeight: style.lineHeight, fontStatus: document.fonts.status };
  });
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
      await page.goto("https://127.0.0.1:46174/docs/switch/", { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      const switchDemo = page.locator('section[aria-label="Live demo"]');
      await switchDemo.scrollIntoViewIfNeeded();
      await switchDemo.getByRole("switch", { name: "Cooking timers" }).and(page.locator('[aria-checked="true"]')).waitFor();
      await switchDemo.getByRole("switch", { name: "Keep screen awake" }).and(page.locator('[aria-checked="false"]')).waitFor();
      await settle(switchDemo);
      await switchDemo.screenshot({ path: `${out}/switch-${label}-${theme}.png` });

      await page.goto("https://127.0.0.1:46174/docs/agent-change/", { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      const demo = page.locator('section[aria-label="Live demo"]');
      await demo.scrollIntoViewIfNeeded();
      await demo.getByRole("switch", { name: "Task alerts" }).scrollIntoViewIfNeeded();
      await demo.getByText("Task alerts: off to on").waitFor();
      await demo.getByRole("switch", { name: "Task alerts" }).and(page.locator('[aria-checked="true"]')).waitFor();
      await settle(demo);
      await demo.screenshot({ path: `${out}/docs-${label}-${theme}-changed.png` });
      await page.screenshot({ path: `${out}/docs-${label}-${theme}-changed-viewport.png` });
      await demo.getByRole("button", { name: "Dismiss" }).click();
      await demo.getByText("Task alerts are on.").waitFor();
      await settle(demo);
      await demo.screenshot({ path: `${out}/docs-${label}-${theme}-dismissed.png` });

      await visitFixture(page, "proposed", theme);
      const proposal = page.locator('[data-ouro="agent-change"]');
      await proposal.getByText("Only you can allow sending without asking each time.").waitFor();
      const story = page.getByRole("region", { name: "Agent settings" });
      await story.scrollIntoViewIfNeeded();
      await settle(story);
      const proposedHeading = await headingTypography(story);
      assert.equal(proposedHeading.fontStatus, "loaded");
      await capture(page, story, `${out}/proposal-${label}-${theme}.png`);
      await page.getByRole("button", { name: "Dismiss" }).click();
      await page.getByText("Sending without asking stays off.", { exact: false }).waitFor();
      const conversation = page.getByRole("heading", { name: "Conversation" }).locator("xpath=..");
      await settle(conversation);
      await capture(page, conversation, `${out}/proposal-${label}-${theme}-declined.png`);
      await page.getByRole("button", { name: "Review sending without asking" }).click();
      const recovered = page.getByRole("switch", { name: "Send messages without asking" });
      assert.equal(await recovered.isChecked(), false);
      await page.waitForFunction((element) => document.activeElement === element, await recovered.elementHandle());
      await page.locator('[data-ouro-part="highlight"][data-highlighted]').waitFor();
      await settle(story);
      await capture(page, story, `${out}/proposal-${label}-${theme}-recovered.png`);
      await visitFixture(page, "proposed", theme);
      await page.getByRole("switch", { name: "Send messages without asking" }).click();
      await proposal.getByText("Turned on by you").waitFor();
      await settle(story);
      assert.deepEqual(await headingTypography(story), proposedHeading);
      await capture(page, story, `${out}/accepted-${label}-${theme}.png`);
      await page.getByRole("button", { name: "Dismiss" }).click();
      await page.getByText("I can send messages to people you choose without asking each time.").waitFor();
      await settle(conversation);
      await capture(page, conversation, `${out}/accepted-${label}-${theme}-dismissed.png`);

      await visitFixture(page, "changed", theme);
      await page.getByRole("switch", { name: "Task alerts" }).and(page.locator('[aria-checked="true"]')).waitFor();
      const changed = page.getByRole("region", { name: "Agent settings" });
      await changed.scrollIntoViewIfNeeded();
      await changed.getByText("Task alerts: off to on").waitFor();
      await settle(changed);
      await capture(page, changed, `${out}/story-${label}-${theme}-changed.png`);
      await page.getByRole("button", { name: "Undo" }).click();
      await page.getByText("You undid the change. Task alerts are off.").waitFor();
      assert.equal(await changed.count(), 0);
      await page.waitForFunction(() => document.activeElement?.getAttribute("placeholder") === "Ask your agent");
      await settle(conversation);
      await capture(page, conversation, `${out}/story-${label}-${theme}-undone.png`);

      await visitFixture(page, "journey", theme);
      const message = page.getByRole("textbox", { name: "Message" });
      await message.focus();
      await page.screenshot({ path: `${out}/journey-${label}-${theme}-before.png` });
      await page.evaluate(() => {
        if (!window.agentChangeProof) throw new Error("The synthetic agent door is unavailable");
        window.agentChangeProof.turnOnAlerts();
      });
      const pane = page.getByRole("region", { name: "Agent settings" });
      const setting = page.getByRole("switch", { name: "Task alerts" });
      const dismiss = pane.getByRole("button", { name: "Dismiss" });
      await setting.and(page.locator('[aria-checked="true"]')).waitFor();
      await pane.getByText("Task alerts: off to on").waitFor();
      await settle(pane);
      const measured = await page.evaluate(() => {
        const pane = document.querySelector('[aria-label="Agent settings"]');
        const conversation = document.querySelector('[data-testid="conversation"]');
        const scroller = pane?.querySelector('[data-testid="settings-scroll"]');
        const dismiss = pane?.querySelector('[data-ouro-part="dismiss"]');
        const receipt = dismiss?.closest(".sticky");
        const control = [...document.querySelectorAll('[role="switch"]')].find((item) => {
          const label = document.getElementById(item.getAttribute("aria-labelledby") ?? "");
          return label?.textContent?.trim() === "Task alerts";
        });
        if (!pane || !conversation || !scroller || !dismiss || !receipt || !control) throw new Error("The conversation, pane, receipt, or setting is missing");
        const paneBounds = pane.getBoundingClientRect();
        const conversationBounds = conversation.getBoundingClientRect();
        const viewport = scroller.getBoundingClientRect();
        const line = receipt.getBoundingClientRect();
        const target = control.getBoundingClientRect();
        const rows = [...pane.querySelectorAll('[role="switch"]')].map((switchControl) => {
          const row = switchControl.closest('[data-ouro="switch"]');
          const label = document.getElementById(switchControl.getAttribute("aria-labelledby") ?? "");
          if (!row || !label) throw new Error("The setting has no row or label");
          const bounds = row.getBoundingClientRect();
          const visibleTop = Math.max(bounds.top, viewport.top);
          const visibleBottom = Math.min(bounds.bottom, viewport.bottom);
          const partlyVisible = visibleBottom > visibleTop + 1 && (bounds.top < viewport.top - 1 || bounds.bottom > viewport.bottom + 1);
          const behindReceipt = visibleTop < line.bottom - 1 && visibleBottom > line.bottom + 1;
          return { label: label.textContent, clipped: partlyVisible || behindReceipt, labelLeft: label.getBoundingClientRect().left, controlLeft: switchControl.getBoundingClientRect().left };
        });
        return {
          scrollTop: scroller.scrollTop,
          scrollNeeded: scroller.scrollHeight > scroller.clientHeight + 1,
          receiptVisible: line.top >= paneBounds.top && line.bottom <= paneBounds.bottom,
          targetVisible: target.top >= viewport.top && target.top >= line.bottom && target.bottom <= viewport.bottom,
          focusStayed: document.activeElement?.getAttribute("placeholder") === "Ask your agent",
          layoutFits: window.innerWidth >= 768
            ? paneBounds.left >= conversationBounds.right && Math.abs(paneBounds.top - conversationBounds.top) <= 1
            : paneBounds.top >= conversationBounds.bottom,
          layout: {
            width: window.innerWidth,
            conversation: { top: conversationBounds.top, right: conversationBounds.right, bottom: conversationBounds.bottom },
            pane: { top: paneBounds.top, left: paneBounds.left },
          },
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          clippedRows: rows.filter((row) => row.clipped).map((row) => row.label),
          alignedRows: rows.every((row) => Math.abs(row.labelLeft - rows[0].labelLeft) <= 1 && Math.abs(row.controlLeft - rows[0].controlLeft) <= 1),
        };
      });
      assert.ok((label !== "phone" || measured.scrollTop > 0) && (!measured.scrollNeeded || measured.scrollTop > 0) && measured.receiptVisible && measured.targetVisible && measured.focusStayed && measured.layoutFits && measured.alignedRows && measured.overflow <= 1, JSON.stringify(measured));
      assert.deepEqual(measured.clippedRows, [], JSON.stringify(measured));
      measurements.push({ label, theme, ...measured });
      await page.screenshot({ path: `${out}/journey-${label}-${theme}-open.png` });
      await dismiss.click();
      await page.getByText("Task alerts are on.").waitFor();
      await page.waitForFunction(() => document.activeElement?.getAttribute("placeholder") === "Ask your agent");
      await settle(page.getByTestId("conversation"));
      await page.screenshot({ path: `${out}/journey-${label}-${theme}-returned.png` });
      await page.evaluate(() => window.agentChangeProof.reopen());
      await page.getByRole("switch", { name: "Task alerts" }).and(page.locator('[aria-checked="true"]')).waitFor();
      assert.equal(await page.locator('[data-ouro-part="dismiss"]').count(), 0);
      await setting.scrollIntoViewIfNeeded();
      await settle(pane);
      await page.screenshot({ path: `${out}/journey-${label}-${theme}-reopened.png` });
      await visitFixture(page, "journey", theme);
      await message.focus();
      await page.evaluate(() => window.agentChangeProof.fail());
      await page.getByText("I couldn't confirm whether task alerts were turned on because the service didn't respond.").waitFor();
      assert.equal(await message.evaluate((element) => document.activeElement === element), true);
      const retry = page.getByRole("button", { name: "Retry" });
      await retry.waitFor();
      assert.equal(await page.locator('[data-ouro="agent-change"]').count(), 0);
      await settle(page.getByTestId("conversation"));
      await page.screenshot({ path: `${out}/journey-${label}-${theme}-failed.png` });
      await retry.click();
      await setting.and(page.locator('[aria-checked="true"]')).waitFor();
      await pane.getByText("Task alerts: off to on").waitFor();
      await page.waitForFunction(() => document.activeElement?.getAttribute("placeholder") === "Ask your agent");
      await visitFixture(page, "changed", theme);
      await page.evaluate(() => { document.documentElement.dir = "rtl"; });
      const direction = await page.getByRole("switch", { name: "Task alerts" }).evaluate((control) => {
        const label = document.getElementById(control.getAttribute("aria-labelledby") ?? "");
        if (!label) throw new Error("The setting has no label");
        return { controlRight: control.getBoundingClientRect().right, labelLeft: label.getBoundingClientRect().left };
      });
      assert.ok(direction.controlRight < direction.labelLeft, JSON.stringify(direction));
      await context.close();
    }
  }
  await writeFile(`${out}/measurements.json`, `${JSON.stringify(measurements, null, 2)}\n`);
} finally {
  await browser.close();
}
