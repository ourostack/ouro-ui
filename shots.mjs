import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
mkdirSync("shots", { recursive: true });
const browser = await chromium.launch();
const shoot = async (port, story, name, scheme) => {
  const page = await browser.newPage({ viewport: { width: 520, height: 700 }, deviceScaleFactor: 3, colorScheme: scheme, reducedMotion: "reduce" });
  await page.goto(`http://localhost:${port}/iframe.html?id=${story}&viewMode=story`, { waitUntil: "load", timeout: 180000 });
  await page.locator('[data-ouro="avatar"]').first().waitFor({ timeout: 180000 });
  if (scheme === "dark") await page.evaluate(() => { document.documentElement.classList.add("dark"); document.body.style.background = "var(--background)"; });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  await page.locator("#storybook-root").screenshot({ path: `shots/${name}-${scheme}.png` });
  console.log(name, scheme, await page.locator('[data-ouro="avatar"]').evaluateAll((els) => els.slice(0, 8).map((el) => el.textContent + "|" + [...el.querySelectorAll("[aria-label],.sr-only")].map((e) => e.getAttribute("aria-label") ?? e.textContent).join(","))));
  await page.close();
};
for (const scheme of ["light", "dark"]) {
  await shoot(6007, "display-avatar--presence", "before-presence", scheme);
  await shoot(6006, "display-avatar--presence", "after-presence", scheme);
  await shoot(6006, "display-avatar--out-of-office", "after-out-of-office", scheme);
  console.log("existing presence marks identical", scheme, readFileSync(`shots/before-presence-${scheme}.png`).equals(readFileSync(`shots/after-presence-${scheme}.png`)));
}
await browser.close();
