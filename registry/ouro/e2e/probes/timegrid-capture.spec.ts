import { test } from "../ouro-fixtures";
import { openStory } from "../ouro/story";

// Capture probe for the TimeGrid back-to-back events: screenshots in light and dark at 1x and 2x.
const leg = process.env["LEG"] ?? "after";

for (const dark of [false, true]) {
  for (const scale of [1, 2]) {
    test(`captures ${dark ? "dark" : "light"} at ${scale}x`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: 900, height: 560 }, deviceScaleFactor: scale });
      const page = await context.newPage();
      await openStory(page, "data-timegrid--back-to-back");
      await page.evaluate((on) => document.documentElement.classList.toggle("dark", on), dark);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.locator('[data-ouro="time-grid"]').screenshot({ path: `captures/${leg}-${dark ? "dark" : "light"}-${scale}x.png` });
      await context.close();
    });
  }
}
