import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const out = process.env.AGENT_CHANGE_PROOF_OUT ?? ".tmp/agent-change-proof";
await mkdir(out, { recursive: true });
const measurements = [];
const browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ["--hide-scrollbars"] });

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

try {
  for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({
      viewport: { width: 320, height: 568 },
      deviceScaleFactor: 2,
      colorScheme: theme,
      ignoreHTTPSErrors: true,
      isMobile: true,
      hasTouch: true,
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
    const setting = pane.getByRole("switch", { name: "Task alerts" });
    await setting.and(page.locator('[aria-checked="true"]')).waitFor();
    await pane.getByText(/^Task alerts: off to on/).waitFor();
    await settle(pane);
    await pane.screenshot({ path: `${out}/docs-narrow-${theme}-pane.png` });
    await pane.getByRole("button", { name: "Undo" }).tap();
    await setting.and(page.locator('[aria-checked="false"]')).waitFor();
    await settle(pane);
    await pane.screenshot({ path: `${out}/docs-narrow-${theme}-undone.png` });
    await context.close();
  }
  for (const [label, width, height] of [["phone", 390, 844], ["desktop", 1280, 800]]) {
    for (const theme of ["light", "dark"]) {
      const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: 2,
        colorScheme: theme,
        ignoreHTTPSErrors: true,
        isMobile: label === "phone",
        hasTouch: label === "phone",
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
      const docsMessage = demo.getByRole("textbox", { name: "Message" });
      await demo.screenshot({ path: `${out}/docs-${label}-${theme}-before.png` });
      await docsMessage.fill("Turn task alerts on");
      await docsMessage.press("Enter");
      assert.equal(await docsMessage.evaluate((element) => document.activeElement === element), true);
      await demo.getByText(/^Task alerts: off to on/).waitFor();
      await demo.getByRole("switch", { name: "Task alerts" }).and(page.locator('[aria-checked="true"]')).waitFor();
      assert.ok(await demo.getByRole("region", { name: "Settings options" }).evaluate((element) => element.scrollTop > 0));
      await settle(demo);
      await demo.screenshot({ path: `${out}/docs-${label}-${theme}-changed.png` });
      const docsPane = demo.getByRole("region", { name: "Agent settings" });
      await docsPane.screenshot({ path: `${out}/docs-${label}-${theme}-pane.png` });
      await demo.getByRole("button", { name: "Dismiss" }).click();
      await docsPane.waitFor({ state: "detached" });
      assert.equal(await demo.getByRole("button", { name: "Dismiss" }).count(), 0);
      await demo.getByText("Task alerts are on.").waitFor();
      await page.waitForFunction(() => document.activeElement?.getAttribute("name") === "message");
      await settle(demo);
      await demo.screenshot({ path: `${out}/docs-${label}-${theme}-dismissed.png` });
      const review = demo.getByRole("button", { name: "Review change" });
      await review.click();
      await demo.getByText(/^Task alerts: off to on/).waitFor();
      await demo.getByRole("switch", { name: "Task alerts" }).and(page.locator('[aria-checked="true"]')).waitFor();
      assert.equal(await review.evaluate((element) => document.activeElement === element), true);
      await settle(demo);
      await demo.screenshot({ path: `${out}/docs-${label}-${theme}-reviewed.png` });
      await demo.getByRole("button", { name: "Dismiss settings" }).click();
      await docsPane.waitFor({ state: "detached" });
      await docsMessage.fill("Turn task alerts off");
      await docsMessage.press("Enter");
      await demo.getByText(/^Task alerts: on to off/).waitFor();
      const docsSetting = demo.getByRole("switch", { name: "Task alerts" });
      await docsSetting.and(page.locator('[aria-checked="false"]')).waitFor();
      await demo.getByRole("button", { name: "Undo" }).click();
      await docsSetting.and(page.locator('[aria-checked="true"]')).waitFor();
      await demo.getByText("Undid: task alerts are on.").waitFor();
      const restored = await docsSetting.elementHandle();
      await page.waitForFunction((element) => document.activeElement === element, restored);
      await settle(demo);
      await docsPane.screenshot({ path: `${out}/docs-${label}-${theme}-undone.png` });
      await demo.getByRole("button", { name: "Close", exact: true }).click();
      await demo.getByText("Undid: task alerts are on.").waitFor();
      await demo.screenshot({ path: `${out}/docs-${label}-${theme}-closed.png` });
      await page.reload({ waitUntil: "networkidle" });
      await demo.scrollIntoViewIfNeeded();
      await docsMessage.fill("Set quiet hours");
      await docsMessage.press("Enter");
      await demo.getByText("This example can't do that. Ask to turn task alerts on or off, or show them.").waitFor();
      assert.equal(await docsMessage.inputValue(), "Set quiet hours");
      assert.equal(await docsMessage.evaluate((element) => document.activeElement === element), true);
      assert.equal(await docsPane.count(), 0);
      await demo.screenshot({ path: `${out}/docs-${label}-${theme}-unsupported.png` });

      await visitFixture(page, "changed", theme);
      await page.getByRole("switch", { name: "Task alerts" }).and(page.locator('[aria-checked="true"]')).waitFor();
      const changed = page.getByRole("region", { name: "Agent settings" });
      await changed.scrollIntoViewIfNeeded();
      await changed.getByText("Task alerts: off to on").waitFor();
      await settle(changed);
      await capture(page, changed, `${out}/story-${label}-${theme}-changed.png`);
      await page.getByRole("button", { name: "Undo" }).click();
      await changed.getByRole("switch", { name: "Task alerts" }).and(page.locator('[aria-checked="false"]')).waitFor();
      assert.equal(await changed.getByRole("button", { name: "Dismiss" }).count(), 0);
      await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "switch");
      await page.screenshot({ path: `${out}/story-${label}-${theme}-undone.png` });

      await visitFixture(page, "journey", theme);
      const message = page.getByRole("textbox", { name: "Message" });
      await message.focus();
      await page.screenshot({ path: `${out}/journey-${label}-${theme}-before.png` });
      await message.fill("Turn task alerts on");
      await message.press("Enter");
      const pane = page.getByRole("region", { name: "Agent settings" });
      const setting = page.getByRole("switch", { name: "Task alerts" });
      const dismiss = pane.getByRole("button", { name: "Dismiss" });
      await setting.and(page.locator('[aria-checked="true"]')).waitFor();
      await pane.getByText(/^Task alerts: off to on/).waitFor();
      await settle(pane);
      const measured = await page.evaluate(() => {
        const pane = document.querySelector('[aria-label="Agent settings"]');
        const conversation = document.querySelector('[data-testid="conversation"]');
        const scroller = pane?.querySelector('[aria-label="Settings options"]');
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
          return {
            label: label.textContent,
            clipped: partlyVisible || behindReceipt,
            labelLeft: label.getBoundingClientRect().left,
            controlLeft: switchControl.getBoundingClientRect().left,
            labelGap: switchControl.getBoundingClientRect().left - label.getBoundingClientRect().right,
          };
        });
        return {
          scrollTop: scroller.scrollTop,
          scrollNeeded: scroller.scrollHeight > scroller.clientHeight + 1,
          receiptVisible: line.top >= paneBounds.top && line.bottom <= paneBounds.bottom,
          targetVisible: target.top >= viewport.top && target.top >= line.bottom && target.bottom <= viewport.bottom,
          focusStayed: document.activeElement?.getAttribute("name") === "message",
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
          largestLabelGap: Math.max(...rows.map((row) => row.labelGap)),
        };
      });
      assert.ok((label !== "phone" || measured.scrollTop > 0) && (!measured.scrollNeeded || measured.scrollTop > 0) && measured.receiptVisible && measured.targetVisible && measured.focusStayed && measured.layoutFits && measured.alignedRows && measured.overflow <= 1, JSON.stringify(measured));
      assert.ok(label !== "desktop" || measured.largestLabelGap <= 320, JSON.stringify(measured));
      assert.deepEqual(measured.clippedRows, [], JSON.stringify(measured));
      measurements.push({ label, theme, ...measured });
      await page.screenshot({ path: `${out}/journey-${label}-${theme}-open.png` });
      await dismiss.click();
      await pane.waitFor({ state: "detached" });
      assert.equal(await dismiss.count(), 0);
      await page.getByText("Task alerts are on.").waitFor();
      await page.waitForFunction(() => document.activeElement?.getAttribute("name") === "message");
      await settle(page.getByTestId("conversation"));
      await page.screenshot({ path: `${out}/journey-${label}-${theme}-dismissed.png` });
      await page.evaluate(() => window.agentChangeProof.reopen());
      await page.getByRole("switch", { name: "Task alerts" }).and(page.locator('[aria-checked="true"]')).waitFor();
      assert.equal(await page.locator('[data-ouro-part="dismiss"]').count(), 0);
      await page.getByText("Task alerts are on.").waitFor();
      await pane.getByRole("button", { name: "Close", exact: true }).waitFor();
      await setting.scrollIntoViewIfNeeded();
      await settle(pane);
      const clippedAfterReopen = await pane.evaluate((root) => {
        const scroller = root.querySelector('[aria-label="Settings options"]');
        if (!scroller) throw new Error("The reopened settings scrollport is missing");
        const viewport = scroller.getBoundingClientRect();
        return [...root.querySelectorAll('[data-ouro="switch"]')].flatMap((row) => {
          const bounds = row.getBoundingClientRect();
          const visible = Math.min(bounds.bottom, viewport.bottom) - Math.max(bounds.top, viewport.top);
          if (visible <= 1 || (bounds.top >= viewport.top + 4 && bounds.bottom <= viewport.bottom - 4)) return [];
          const control = row.querySelector('[role="switch"]');
          const label = control && document.getElementById(control.getAttribute("aria-labelledby") ?? "");
          return [label?.textContent ?? "unnamed"];
        });
      });
      assert.deepEqual(clippedAfterReopen, [], `Reopened ${label} ${theme}: ${clippedAfterReopen.join(", ")}`);
      await page.screenshot({ path: `${out}/journey-${label}-${theme}-reopened.png` });

      await message.fill("Turn task alerts off");
      await message.press("Enter");
      await pane.getByText(/^Task alerts: on to off/).waitFor();
      await setting.and(page.locator('[aria-checked="false"]')).waitFor();
      await dismiss.click();
      await setting.and(page.locator('[aria-checked="false"]')).waitFor();
      const focusedSetting = await setting.elementHandle();
      await page.waitForFunction((element) => document.activeElement === element, focusedSetting);
      await settle(pane);
      const clippedAfterDismiss = await pane.evaluate((root) => {
        const scroller = root.querySelector('[aria-label="Settings options"]');
        if (!scroller) throw new Error("The already-open settings scrollport is missing");
        const viewport = scroller.getBoundingClientRect();
        return [...root.querySelectorAll('[data-ouro="switch"]')].flatMap((row) => {
          const bounds = row.getBoundingClientRect();
          const visible = Math.min(bounds.bottom, viewport.bottom) - Math.max(bounds.top, viewport.top);
          if (visible <= 1 || (bounds.top >= viewport.top - 1 && bounds.bottom <= viewport.bottom + 1)) return [];
          const control = row.querySelector('[role="switch"]');
          const label = control && document.getElementById(control.getAttribute("aria-labelledby") ?? "");
          return [label?.textContent ?? "unnamed"];
        });
      });
      assert.deepEqual(clippedAfterDismiss, [], `Dismissed already-open ${label} ${theme}: ${clippedAfterDismiss.join(", ")}`);
      await page.screenshot({ path: `${out}/journey-${label}-${theme}-dismissed-open.png` });

      const failurePage = await context.newPage();
      await visitFixture(failurePage, "journey", theme);
      const failureMessage = failurePage.getByRole("textbox", { name: "Message" });
      await failureMessage.fill("Change the weather");
      await failureMessage.press("Enter");
      await failurePage.getByText("This example can't do that. Ask to turn task alerts on or off, or show them.").waitFor();
      assert.equal(await failureMessage.evaluate((element) => document.activeElement === element), true);
      assert.equal(await failureMessage.inputValue(), "Change the weather");
      assert.equal(await failurePage.locator('[data-ouro="agent-change"]').count(), 0);
      await settle(failurePage.getByTestId("conversation"));
      const failureGeometry = await failurePage.getByTestId("conversation").evaluate((root) => {
        const heading = root.querySelector("h1");
        const composer = root.querySelector('textarea[name="message"]');
        if (!heading || !composer) throw new Error("The failure journey has no heading or message field");
        return {
          scrollY: window.scrollY,
          documentHeight: document.documentElement.scrollHeight,
          viewportHeight: window.innerHeight,
          headingTop: heading.getBoundingClientRect().top,
          composerBottom: composer.getBoundingClientRect().bottom,
        };
      });
      assert.ok(failureGeometry.headingTop >= 0 && failureGeometry.composerBottom <= failureGeometry.viewportHeight, JSON.stringify(failureGeometry));
      await failurePage.screenshot({ path: `${out}/journey-${label}-${theme}-unsupported.png` });
      await failureMessage.fill("Turn task alerts on");
      await failureMessage.press("Enter");
      await failurePage.getByRole("switch", { name: "Task alerts" }).and(failurePage.locator('[aria-checked="true"]')).waitFor();
      await failurePage.getByRole("region", { name: "Agent settings" }).getByText(/^Task alerts: off to on/).waitFor();
      await failurePage.waitForFunction(() => document.activeElement?.getAttribute("name") === "message");
      await failurePage.close();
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
