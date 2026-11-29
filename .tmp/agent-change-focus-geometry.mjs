import { chromium, webkit } from "playwright";
import { pressTab } from "../registry/ouro/e2e/ouro/story.ts";

const variants = [
  "baseline",
  "button-margin-80",
  "button-margin-128",
  "scroll-padding-80",
  "focus-center",
  "focus-nearest",
];

for (const [engine, browserType] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await browserType.launch({ headless: true });
  try {
    for (const [width, height] of [[390, 500], [390, 844], [1280, 800]]) {
      for (const variant of variants) {
        const page = await browser.newPage({ viewport: { width, height } });
        await page.goto("http://127.0.0.1:46175/?story=journey", { waitUntil: "networkidle" });
        const message = page.getByRole("textbox", { name: "Message" });
        await message.fill("Turn task alerts on");
        await message.press("Enter");
        const pane = page.getByRole("region", { name: "Agent settings" });
        await pane.getByText(/^Task alerts: off to on/).waitFor();
        await page.evaluate((choice) => {
          const button = document.querySelector('[data-ouro-part="dismiss"]');
          const scroller = document.querySelector('[aria-label="Settings options"]');
          const highlight = document.querySelector('[data-ouro-part="highlight"]');
          if (!button || !scroller || !highlight) throw new Error("Missing receipt, scroller, or highlight");
          if (choice.startsWith("button-margin-")) button.style.scrollMarginBlockEnd = `${choice.split("-").pop()}px`;
          if (choice === "scroll-padding-80") scroller.style.scrollPaddingBlockEnd = "80px";
          if (choice.startsWith("focus-")) {
            button.addEventListener("focus", () => requestAnimationFrame(() => {
              highlight.scrollIntoView({ block: choice === "focus-center" ? "center" : "nearest", behavior: "instant" });
            }));
          }
        }, variant);
        const dismiss = pane.getByRole("button", { name: "Dismiss" });
        for (let count = 0; count < 10 && !(await dismiss.evaluate((element) => document.activeElement === element)); count++) {
          await pressTab(page);
        }
        const scroller = page.getByRole("region", { name: "Settings options" });
        const geometry = await scroller.evaluate(async (element) => {
          let previous = -1;
          let stable = 0;
          for (let frame = 0; frame < 600 && stable < 10; frame++) {
            await new Promise((resolve) => requestAnimationFrame(resolve));
            stable = element.scrollTop === previous ? stable + 1 : 0;
            previous = element.scrollTop;
          }
          const viewport = element.getBoundingClientRect();
          const receipt = element.querySelector('[data-ouro-part="dismiss"]')?.closest(".sticky")?.getBoundingClientRect();
          if (!receipt || stable < 10) throw new Error("The focused receipt or settled scroller is missing");
          return {
            scrollTop: element.scrollTop,
            height: element.clientHeight,
            receipt: { top: receipt.top - viewport.top, bottom: receipt.bottom - viewport.top },
            rows: [...element.querySelectorAll('[data-ouro="switch"]')].map((row) => {
              const rect = row.getBoundingClientRect();
              const top = rect.top - viewport.top;
              const bottom = rect.bottom - viewport.top;
              const visible = Math.min(bottom, viewport.height) - Math.max(top, 0);
              return {
                name: row.textContent.trim(),
                top,
                bottom,
                clipped: visible > 1 && (top < -1 || bottom > viewport.height + 1),
                covered: visible > 1 && rect.top < receipt.bottom - 1 && rect.bottom > receipt.bottom + 1,
              };
            }),
          };
        });
        console.log(JSON.stringify({ engine, width, height, variant, focused: await dismiss.evaluate((element) => document.activeElement === element), ...geometry }));
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}
