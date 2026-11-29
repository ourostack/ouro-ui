import { webkit } from "playwright";
import { pressTab } from "../registry/ouro/e2e/ouro/story.ts";

const browser = await webkit.launch({ headless: true });

try {
  for (const padding of [null, 0, 4, 8, 12, 16, 20, 32, 48]) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 500 },
      hasTouch: true,
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await page.goto("https://127.0.0.1:46174/docs/agent-change/", { waitUntil: "networkidle" });
    const demo = page.locator("[data-site-demo]");
    await demo.getByRole("textbox", { name: "Message" }).fill("Turn task alerts on");
    await demo.getByRole("textbox", { name: "Message" }).press("Enter");
    await demo.getByRole("switch", { name: "Task alerts" }).and(page.locator('[aria-checked="true"]')).waitFor();
    await demo.getByText("Task alerts: off to on").waitFor();
    const scroller = demo.getByRole("region", { name: "Settings options" });
    if (padding !== null) {
      await scroller.evaluate((element, value) => {
        element.style.scrollPaddingBlockStart = `${value}px`;
      }, padding);
    }
    const dismiss = demo.getByRole("button", { name: "Dismiss" });
    for (let count = 0; count < 12 && !(await dismiss.evaluate((element) => document.activeElement === element)); count++) {
      await pressTab(page);
    }
    const result = await scroller.evaluate(async (element) => {
      let previous = -1;
      let stable = 0;
      for (let frame = 0; frame < 600 && stable < 10; frame++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        stable = element.scrollTop === previous ? stable + 1 : 0;
        previous = element.scrollTop;
      }
      if (stable < 10) throw new Error("The scroller did not settle");
      const bounds = element.getBoundingClientRect();
      const top = bounds.top + element.clientTop;
      const bottom = top + element.clientHeight;
      const receipt = element.querySelector('[data-ouro-part="dismiss"]')?.closest(".sticky")?.getBoundingClientRect();
      if (!receipt) throw new Error("The receipt is missing");
      return {
        scrollTop: element.scrollTop,
        scrollHeight: element.scrollHeight,
        height: element.clientHeight,
        padding: getComputedStyle(element).scrollPaddingBlockStart,
        receipt: { top: receipt.top - top, bottom: receipt.bottom - top },
        rows: [...element.querySelectorAll('[data-ouro="switch"]')].map((row) => {
          const rect = row.getBoundingClientRect();
          const visible = Math.min(rect.bottom, bottom) - Math.max(rect.top, top);
          return {
            name: row.textContent.trim(),
            top: rect.top - top,
            bottom: rect.bottom - top,
            clipped: visible > 1 && (rect.top < top + 4 || rect.bottom > bottom - 4),
            covered: rect.top < receipt.bottom - 1 && rect.bottom > receipt.bottom + 1,
          };
        }),
      };
    });
    console.log(JSON.stringify({ padding, focused: await dismiss.evaluate((element) => document.activeElement === element), ...result }));
    await context.close();
  }
} finally {
  await browser.close();
}
