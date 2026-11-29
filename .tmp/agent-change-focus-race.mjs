import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { pressTab } from "../registry/ouro/e2e/ouro/story.ts";

const browser = await chromium.launch({ headless: true });
const results = [];
try {
  for (let trial = 0; trial < 12; trial++) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.__focusTrace = [];
      const read = (kind, extra = {}) => {
        const scroller = document.querySelector('[aria-label="Settings options"]');
        const receipt = scroller?.querySelector('[data-ouro-part="dismiss"]')?.closest(".sticky");
        const target = scroller?.querySelector('[data-ouro-part="highlight"]')?.parentElement;
        const viewport = scroller?.getBoundingClientRect();
        const line = receipt?.getBoundingClientRect();
        const row = target?.getBoundingClientRect();
        window.__focusTrace.push({
          kind,
          time: Math.round(performance.now()),
          scrollTop: scroller?.scrollTop,
          receiptTop: viewport && line ? Math.round(line.top - viewport.top) : null,
          receiptBottom: viewport && line ? Math.round(line.bottom - viewport.top) : null,
          targetTop: viewport && row ? Math.round(row.top - viewport.top) : null,
          targetBottom: viewport && row ? Math.round(row.bottom - viewport.top) : null,
          active: document.activeElement?.textContent?.trim().slice(0, 40),
          focusVisible: document.activeElement?.matches(":focus-visible"),
          ...extra,
        });
      };
      document.addEventListener("focusin", (event) => {
        const element = event.target;
        if (element instanceof HTMLElement) read("focus", { part: element.dataset.ouroPart, name: element.getAttribute("aria-label") });
      }, true);
      document.addEventListener("scroll", (event) => {
        if (event.target instanceof HTMLElement && event.target.getAttribute("aria-label") === "Settings options") read("scroll");
      }, true);
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (options) {
        if (this.querySelector('[data-ouro-part="highlight"]')) read("target-scroll", { options });
        return original.call(this, options);
      };
    });
    try {
      await page.goto("http://127.0.0.1:46175/?story=journey", { waitUntil: "networkidle" });
      const message = page.getByRole("textbox", { name: "Message" });
      await message.fill("Turn task alerts on");
      await message.press("Enter");
      const pane = page.getByRole("region", { name: "Agent settings" });
      await pane.getByRole("switch", { name: "Task alerts" }).and(page.locator('[aria-checked="true"]')).waitFor();
      await pane.getByText(/^Task alerts: off to on/).waitFor();
      const dismiss = pane.getByRole("button", { name: "Dismiss" });
      for (let count = 0; count < 12 && !(await dismiss.evaluate((element) => document.activeElement === element)); count++) {
        await pressTab(page);
      }
      const scroller = page.getByRole("region", { name: "Settings options" });
      const state = await scroller.evaluate(async (element) => {
        let previous = -1;
        let stable = 0;
        for (let frame = 0; frame < 600 && stable < 10; frame++) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          stable = Math.abs(element.scrollTop - previous) < 0.1 ? stable + 1 : 0;
          previous = element.scrollTop;
        }
        if (stable < 10) throw new Error("The focused scroller did not settle");
        const viewport = element.getBoundingClientRect();
        const receipt = element.querySelector('[data-ouro-part="dismiss"]')?.closest(".sticky")?.getBoundingClientRect();
        const target = element.querySelector('[data-ouro-part="highlight"]')?.parentElement?.getBoundingClientRect();
        return {
          scrollTop: element.scrollTop,
          receiptTop: receipt?.top - viewport.top,
          receiptBottom: receipt?.bottom - viewport.top,
          targetTop: target?.top - viewport.top,
          targetBottom: target?.bottom - viewport.top,
          height: viewport.height,
          targetVisible: Boolean(receipt && target && target.top >= receipt.bottom && target.bottom <= viewport.bottom),
        };
      });
      results.push({ trial, state, trace: await page.evaluate(() => window.__focusTrace) });
      if (!state.targetVisible) await pane.screenshot({ path: `.tmp/agent-change-geometry-captures/focus-race-${trial}.png` });
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
await writeFile(".tmp/agent-change-geometry-variants.json", `${JSON.stringify({ results }, null, 2)}\n`);
console.log(`${results.filter((result) => !result.state.targetVisible).length} of ${results.length} focus journeys left the target clipped`);
