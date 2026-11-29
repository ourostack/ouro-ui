import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true });
const results = [];
try {
  for (const [name, width, height] of [["narrow", 320, 568], ["phone", 390, 844], ["short", 390, 500], ["desktop", 1280, 800]]) {
    const context = await browser.newContext({ viewport: { width, height }, ignoreHTTPSErrors: true });
    const page = await context.newPage();
    await page.goto("https://127.0.0.1:46174/docs/agent-change/", { waitUntil: "networkidle" });
    const demo = page.getByRole("region", { name: "Live demo" });
    await demo.scrollIntoViewIfNeeded();
    const message = demo.getByRole("textbox", { name: "Message" });
    await message.fill("Turn task alerts on");
    await message.press("Enter");
    const pane = demo.getByRole("region", { name: "Agent settings" });
    const setting = pane.getByRole("switch", { name: "Task alerts" });
    await setting.and(page.locator('[aria-checked="true"]')).waitFor();
    await pane.getByRole("button", { name: "Undo" }).click();
    await setting.and(page.locator('[aria-checked="false"]')).waitFor();
    const scroller = pane.getByRole("region", { name: "Settings options" });
    for (const padding of [16, 32, 48, 64, 80, 96, 112, 128, 160, 192, 256]) {
      for (const alignment of ["none", "start", "end", "center"]) {
        const state = await scroller.evaluate(async (viewport, options) => {
          const target = viewport.querySelector('[data-ouro="agent-change"]');
          const grid = target.parentElement;
          viewport.style.scrollSnapType = "none";
          grid.style.paddingBottom = `${options.padding}px`;
          target.style.scrollSnapAlign = options.alignment;
          viewport.scrollTop = viewport.scrollHeight;
          await new Promise((resolve) => requestAnimationFrame(resolve));
          viewport.style.scrollSnapType = "y mandatory";
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const bounds = viewport.getBoundingClientRect();
          const rows = [...viewport.querySelectorAll('[data-ouro="switch"]')].map((row) => {
            const box = row.getBoundingClientRect();
            const visible = Math.min(box.bottom, bounds.bottom) - Math.max(box.top, bounds.top);
            return {
              name: row.textContent.trim(),
              top: Math.round(box.top - bounds.top),
              bottom: Math.round(box.bottom - bounds.top),
              clipped: visible > 1 && (box.top < bounds.top + 4 || box.bottom > bounds.bottom - 4),
            };
          });
          return {
            top: viewport.scrollTop,
            height: viewport.clientHeight,
            max: viewport.scrollHeight - viewport.clientHeight,
            rows,
          };
        }, { padding, alignment });
        results.push({ name, padding, alignment, ...state });
      }
    }
    await context.close();
  }
} finally {
  await browser.close();
}
await writeFile(".tmp/agent-change-snap-variants.json", `${JSON.stringify(results, null, 2)}\n`);
const good = results.filter((result) => !result.rows.some((row) => row.clipped)
  && result.rows.at(-1).top >= 4 && result.rows.at(-1).bottom <= result.height - 4);
console.log(JSON.stringify(good.map(({ name, padding, alignment, top, height }) => ({ name, padding, alignment, top, height }))));
