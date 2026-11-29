import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { pressTab } from "../registry/ouro/e2e/ouro/story.ts";

const output = ".tmp/agent-change-proof";
const browser = await chromium.launch({ headless: true });
const results = [];

async function settledRows(scroller) {
  return scroller.evaluate(async (element) => {
    let previous = -1;
    let stable = 0;
    for (let frame = 0; frame < 600 && stable < 6; frame++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      stable = element.scrollTop === previous ? stable + 1 : 0;
      previous = element.scrollTop;
    }
    if (stable < 6) throw new Error("The settings scroll did not settle");
    const viewport = element.getBoundingClientRect();
    const receipt = element.querySelector('[data-ouro-part="dismiss"]')?.closest(".sticky")?.getBoundingClientRect();
    return [...element.querySelectorAll('[data-ouro="switch"]')].flatMap((row) => {
      const bounds = row.getBoundingClientRect();
      const top = Math.max(bounds.top, viewport.top);
      const bottom = Math.min(bounds.bottom, viewport.bottom);
      const clipped = bottom > top + 1 && (bounds.top < viewport.top - 1 || bounds.bottom > viewport.bottom + 1);
      const behindReceipt = receipt && top < receipt.bottom - 1 && bottom > receipt.bottom + 1;
      if (!clipped && !behindReceipt) return [];
      const control = row.querySelector('[role="switch"]');
      return [document.getElementById(control?.getAttribute("aria-labelledby") ?? "")?.textContent ?? "unnamed"];
    });
  });
}

try {
  for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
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
    await message.fill("Turn task alerts on");
    await message.press("Enter");
    const pane = page.getByRole("region", { name: "Agent settings" });
    const setting = pane.getByRole("switch", { name: "Task alerts" });
    await setting.and(page.locator('[aria-checked="true"]')).waitFor();
    await pane.getByText(/^Task alerts: off to on/).waitFor();
    assert.equal(await message.evaluate((element) => document.activeElement === element), true);
    await pressTab(page);
    assert.equal(await pane.getByRole("button", { name: "Close", exact: true }).count(), 0);
    const dismiss = pane.getByRole("button", { name: "Dismiss" });
    for (let count = 0; count < 10 && !(await dismiss.evaluate((element) => document.activeElement === element)); count++) {
      await pressTab(page);
    }
    assert.equal(await dismiss.evaluate((element) => document.activeElement === element), true);
    const scroller = page.getByRole("region", { name: "Settings options" });
    assert.deepEqual(await settledRows(scroller), [], `${theme}: clipped rows while Dismiss has focus`);
    await page.screenshot({ path: `${output}/journey-keyboard-${theme}-dismiss.png` });
    await page.keyboard.press("Enter");
    await pane.waitFor({ state: "detached" });
    const composer = await message.elementHandle();
    await page.waitForFunction((element) => document.activeElement === element, composer);
    const returned = await message.evaluate((element) => {
      const frame = element.closest("[data-ouro-composer-frame]");
      if (!frame) throw new Error("The focused composer has no frame");
      const style = getComputedStyle(frame);
      const box = frame.getBoundingClientRect();
      return {
        focused: document.activeElement === element,
        focusVisible: element.matches(":focus-visible"),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        visible: box.top >= 0 && box.bottom <= innerHeight,
      };
    });
    assert.deepEqual(returned, {
      focused: true,
      focusVisible: true,
      outlineStyle: "solid",
      outlineWidth: "2px",
      visible: true,
    });
    await page.screenshot({ path: `${output}/journey-keyboard-${theme}-returned.png` });

    await page.evaluate(() => window.agentChangeProof.reopen());
    await pane.getByRole("button", { name: "Close", exact: true }).waitFor();
    await message.fill("Turn task alerts off");
    await message.press("Enter");
    await setting.and(page.locator('[aria-checked="false"]')).waitFor();
    for (let count = 0; count < 12 && !(await dismiss.evaluate((element) => document.activeElement === element)); count++) {
      await pressTab(page);
    }
    assert.equal(await dismiss.evaluate((element) => document.activeElement === element), true);
    assert.deepEqual(await settledRows(scroller), [], `${theme}: clipped rows in the already-open pane`);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "switch");
    assert.deepEqual(await settledRows(scroller), [], `${theme}: clipped rows after Dismiss in the already-open pane`);
    const measured = await setting.evaluate((element) => {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      const viewport = element.closest('[aria-label="Settings options"]')?.getBoundingClientRect();
      return {
        focused: document.activeElement === element,
        focusVisible: element.matches(":focus-visible"),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        visible: Boolean(viewport && box.top >= viewport.top && box.bottom <= viewport.bottom),
      };
    });
    assert.deepEqual(measured, {
      focused: true,
      focusVisible: true,
      outlineStyle: "solid",
      outlineWidth: "2px",
      visible: true,
    });
    await page.screenshot({ path: `${output}/journey-keyboard-${theme}-setting.png` });
    results.push({ theme, returned, alreadyOpen: measured });
    await context.close();
  }
  await writeFile(`${output}/keyboard.json`, `${JSON.stringify({
    method: "A headless Chromium keyboard at a 390x844 CSS viewport; not a native phone keyboard.",
    results,
  }, null, 2)}\n`);
} finally {
  await browser.close();
}
