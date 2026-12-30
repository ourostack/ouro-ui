import { chromium, webkit } from "@playwright/test";
const site = "https://ui.ouroboros.bot/docs/";
// Each page's button opens with Enter; the arrows then mark an item, and the key chooses it.
const pages = [["model-picker", '[data-ouro="model-picker"] [data-ouro-part="trigger"]'], ["select", '[role="combobox"]'], ["menu", 'button[aria-haspopup="menu"]:has-text("Actions")']];
const lines = [];
for (const [name, engine] of Object.entries({ chromium, webkit })) {
  const browser = await engine.launch();
  for (const [item, selector] of pages) for (const key of ["Space", "Enter"]) for (const how of ["80ms", "repeating"]) {
    const page = await browser.newPage();
    let line;
    try {
      await page.goto(site + item + "/");
      const button = page.locator(selector).first();
      await button.waitFor();
      await page.waitForLoadState("networkidle");
      const open = () => button.getAttribute("aria-expanded");
      const until = async (want) => { for (let i = 0; i < 50 && (await open()) !== want; i++) await page.waitForTimeout(100); return open(); };
      const before = await button.innerText();
      await button.focus();
      await page.keyboard.press("Enter");
      const opened = await until("true");
      await page.waitForTimeout(600);
      if (item !== "model-picker") await page.keyboard.press("ArrowDown");
      else for (let i = 0; i < 8; i++) {
        await page.keyboard.press("ArrowUp");
        await page.waitForTimeout(100);
        // Past the rows that open a submenu, to a model that isn't the chosen one.
        if (await page.evaluate(() => !/^(Effort|Context|Claude Sonnet 5|Claude Opus 5|Sonnet 5)/.test(document.activeElement?.textContent ?? ""))) break;
      }
      await page.waitForTimeout(300);
      if (item === "model-picker" && (await page.evaluate(() => (document.activeElement?.textContent ?? "").startsWith("Model")))) {
        await page.keyboard.press("ArrowRight");
        await page.waitForTimeout(600);
        await page.keyboard.press("ArrowDown");
        await page.waitForTimeout(300);
      }
      const on = await page.evaluate(() => (document.activeElement?.textContent ?? "").slice(0, 30));
      await button.evaluate((element) => {
        window.opens = 0;
        new MutationObserver(() => { if (element.getAttribute("aria-expanded") === "true") window.opens++; }).observe(element, { attributeFilter: ["aria-expanded"] });
      });
      await page.keyboard.down(key);
      if (how === "80ms") await page.waitForTimeout(80);
      else { await page.waitForTimeout(500); for (let i = 0; i < 3; i++) { await page.keyboard.down(key); await page.waitForTimeout(35); } }
      await page.keyboard.up(key);
      await page.waitForTimeout(1000);
      const after = await open();
      const opens = await page.evaluate(() => window.opens);
      const text = await button.innerText();
      await button.focus();
      if (after !== "true") await page.keyboard.press("Space");
      const fresh = after === "true" ? "n/a" : await until("true");
      line = `on="${on}" opened=${opened} after=${after} ${after === "false" && opens === 0 ? "STAYED CLOSED" : opens === 0 ? "NOTHING CHOSEN" : "REOPENED"} opens=${opens} changed=${before !== text} freshSpaceOpens=${fresh}`;
    } catch (error) { line = `ERROR ${String(error).split("\n")[0]}`; }
    lines.push(`${name} ${item} ${key} ${how}: ${line}`);
    await page.close();
  }
  await browser.close();
}
console.log(`::notice title=live::${lines.join("%0A")}`);
