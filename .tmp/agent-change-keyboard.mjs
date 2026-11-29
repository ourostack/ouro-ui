import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { pressTab } from "../registry/ouro/e2e/ouro/story.ts";

const output = ".tmp/agent-change-proof";
const browser = await chromium.launch({ headless: true });
const results = [];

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
    assert.equal(await message.evaluate((element) => document.activeElement === element), true);
    await pressTab(page);
    const send = page.getByRole("button", { name: "Send" });
    assert.equal(await send.evaluate((element) => document.activeElement === element), true);
    await pressTab(page);
    const close = pane.getByRole("button", { name: "Close" });
    assert.equal(await close.evaluate((element) => document.activeElement === element), true);
    const dismiss = pane.getByRole("button", { name: "Dismiss message" });
    for (let count = 0; count < 10 && !(await dismiss.evaluate((element) => document.activeElement === element)); count++) {
      await pressTab(page);
    }
    assert.equal(await dismiss.evaluate((element) => document.activeElement === element), true);
    await page.screenshot({ path: `${output}/journey-keyboard-${theme}-dismiss.png` });
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "switch");
    const measured = await setting.evaluate((element) => {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      const viewport = element.closest('[data-testid="settings-scroll"]')?.getBoundingClientRect();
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
    results.push({ theme, ...measured });
    await context.close();
  }
  await writeFile(`${output}/keyboard.json`, `${JSON.stringify({
    method: "A headless Chromium keyboard at a 390x844 CSS viewport; not a native phone keyboard.",
    results,
  }, null, 2)}\n`);
} finally {
  await browser.close();
}
