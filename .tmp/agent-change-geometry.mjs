import { chromium, webkit } from "playwright";

for (const [engine, browserType] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await browserType.launch({ headless: true });
  try {
    for (const height of [96, 112, 128, 144, 160, 176, 192, 208, 224]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await page.goto("http://127.0.0.1:46175/?story=journey", { waitUntil: "networkidle" });
      await page.addStyleTag({ content: `[data-testid="settings-scroll"] { max-height: ${height}px !important; }` });
      await page.waitForFunction(() => Boolean(window.agentChangeProof));
      await page.evaluate(() => window.agentChangeProof.turnOnAlerts());
      await page.getByRole("switch", { name: "Task alerts" }).and(page.locator('[aria-checked="true"]')).waitFor();
      const geometry = await page.evaluate(() => {
        const scroller = document.querySelector('[data-testid="settings-scroll"]');
        const rect = scroller.getBoundingClientRect();
        return {
          viewport: { top: rect.top, bottom: rect.bottom, height: rect.height, client: scroller.clientHeight, scrollTop: scroller.scrollTop },
          rows: [...scroller.querySelectorAll('[data-ouro="switch"]')].map((row) => {
            const box = row.getBoundingClientRect();
            return { text: row.textContent.trim(), top: box.top - rect.top, bottom: box.bottom - rect.top };
          }),
        };
      });
      console.log(JSON.stringify({ engine, height, ...geometry }));
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
