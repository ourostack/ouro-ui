import { mkdir, writeFile } from "node:fs/promises";
import { chromium, webkit } from "playwright";
import { pressTab } from "../registry/ouro/e2e/ouro/story.ts";

const results = [];
const variants = [
  { name: "standard", activeHeight: 144, idleHeight: 144, activePadding: 24, idlePadding: 4 },
  { name: "narrow", activeHeight: 168, idleHeight: 176, activePadding: 24, idlePadding: 0 },
];
await mkdir(".tmp/agent-change-geometry-captures", { recursive: true });

async function geometry(scroller) {
  return scroller.evaluate(async (element) => {
    let previous = -1;
    let stable = 0;
    for (let frame = 0; frame < 600 && stable < 8; frame++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      stable = Math.abs(element.scrollTop - previous) < 0.1 ? stable + 1 : 0;
      previous = element.scrollTop;
    }
    if (stable < 8) throw new Error("The settings scroll did not settle");
    const bounds = element.getBoundingClientRect();
    const top = bounds.top + element.clientTop;
    const bottom = top + element.clientHeight;
    const receipt = element.querySelector('[data-ouro-part="dismiss"]')?.closest(".sticky")?.getBoundingClientRect();
    const rows = [...element.querySelectorAll('[data-ouro="switch"]')].map((row) => {
      const rect = row.getBoundingClientRect();
      const control = row.querySelector('[role="switch"]');
      const label = document.getElementById(control?.getAttribute("aria-labelledby") ?? "");
      const visible = Math.min(rect.bottom, bottom) - Math.max(rect.top, top);
      return {
        name: label?.textContent?.trim() ?? "unnamed",
        top: Math.round(rect.top - top),
        bottom: Math.round(rect.bottom - top),
        clipped: visible > 1 && (rect.top < top + 4 || rect.bottom > bottom - 4),
        covered: Boolean(receipt && rect.top < receipt.bottom - 1 && rect.bottom > receipt.bottom + 1),
      };
    });
    const target = rows.find((row) => row.name === "Task alerts");
    return {
      height: element.clientHeight,
      scrollTop: Math.round(element.scrollTop),
      scrollHeight: element.scrollHeight,
      scrollPadding: getComputedStyle(element).scrollPaddingBlockStart,
      receipt: receipt ? { top: Math.round(receipt.top - top), bottom: Math.round(receipt.bottom - top) } : null,
      targetVisible: Boolean(target && target.top >= 0 && target.bottom <= element.clientHeight && (!receipt || target.top >= receipt.bottom - top)),
      rows,
    };
  });
}

for (const [engine, browserType] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await browserType.launch({ headless: true });
  try {
    for (const [width, height] of [[320, 500], [320, 568], [330, 568], [340, 568], [345, 568], [348, 568], [350, 568], [375, 667], [390, 844], [1280, 800]]) {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 640, ignoreHTTPSErrors: true });
      try {
        for (const { name, activeHeight, idleHeight, activePadding, idlePadding } of variants) {
            const page = await context.newPage();
            page.setDefaultTimeout(5000);
            try {
            await page.goto("https://127.0.0.1:46174/docs/agent-change/", { waitUntil: "networkidle" });
            await page.addStyleTag({ content: `
              [aria-label="Settings options"] { max-height: ${idleHeight}px !important; padding-bottom: ${idlePadding}px !important; }
              [aria-label="Settings options"]:has([data-ouro-part="dismiss"]) { max-height: ${activeHeight}px !important; padding-bottom: ${activePadding}px !important; }
            ` });
            const demo = page.locator("[data-site-demo]");
            const message = demo.getByRole("textbox", { name: "Message" });
            await message.fill("Turn task alerts on");
            await message.press("Enter");
            const setting = demo.getByRole("switch", { name: "Task alerts" });
            await setting.and(page.locator('[aria-checked="true"]')).waitFor();
            await demo.getByText("Task alerts: off to on").waitFor();
            await page.waitForFunction(() => {
              const highlight = document.querySelector('[data-ouro-part="highlight"]');
              return highlight && getComputedStyle(highlight).opacity === "0";
            });
            const scroller = demo.getByRole("region", { name: "Settings options" });
            const after = await geometry(scroller);
            if (engine === "chromium" && height === 568 && [320, 340, 350].includes(width)) {
              await demo.getByRole("region", { name: "Agent settings" }).screenshot({ path: `.tmp/agent-change-geometry-captures/${width}-${name}-active.png` });
            }
            const dismiss = demo.getByRole("button", { name: "Dismiss" });
            for (let count = 0; count < 12 && !(await dismiss.evaluate((element) => document.activeElement === element)); count++) {
              await pressTab(page);
            }
            const keyboard = await geometry(scroller);
            const dismissFocused = await dismiss.evaluate((element) => document.activeElement === element);
            await demo.getByRole("button", { name: "Undo" }).click();
            await setting.and(page.locator('[aria-checked="false"]')).waitFor();
            const undo = await geometry(scroller);
            if (engine === "chromium" && height === 568 && [320, 340, 350].includes(width)) {
              await demo.getByRole("region", { name: "Agent settings" }).screenshot({ path: `.tmp/agent-change-geometry-captures/${width}-${name}-undo.png` });
            }
            const settingFocused = await setting.evaluate((element) => document.activeElement === element);
            const clear = (state) => state.targetVisible
              && (!state.receipt || (state.receipt.top >= 0 && state.receipt.bottom <= state.height))
              && state.rows.every((row) => !row.clipped && !row.covered);
            results.push({
              engine, width, height, name, activeHeight, idleHeight, activePadding, idlePadding,
              pass: clear(after) && clear(keyboard) && clear(undo) && dismissFocused && settingFocused,
              after, keyboard, undo, dismissFocused, settingFocused,
            });
            } catch (error) {
              results.push({ engine, width, height, name, activeHeight, idleHeight, activePadding, idlePadding, pass: false, error: String(error) });
            } finally {
              await page.close();
            }
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}

const candidates = variants.map((candidate) => {
  const variant = results.filter((result) => result.name === candidate.name);
  return { ...candidate, passed: variant.filter((result) => result.pass).length, total: variant.length };
});
await writeFile(".tmp/agent-change-geometry-variants.json", `${JSON.stringify({ candidates, results }, null, 2)}\n`);
console.log(JSON.stringify(candidates));
