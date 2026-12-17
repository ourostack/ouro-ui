import { expect, test } from "@playwright/test";
import { holdPress } from "./press";

// The states sweep reads a control's pressed look by holding the button down on it and releasing it away from it
// (states-sweep.ts). Moved with the button held, a press drags what it is on, and in WebKit dragging a picture crashed the
// page, which then answered nothing while its crash was written to disk: the sweep read it as a page that never settled
// (ourostack/ouro-ui#2428).

test("a press released away from a picture leaves the page answering", async ({ page }) => {
  await page.setContent(`<img alt="Square" width="200" height="200" src="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="teal"/></svg>')}">`);
  await page.locator("img").evaluate((img: HTMLImageElement) => img.decode());
  await page.mouse.move(100, 100);
  const release = await holdPress(page);
  await release();
  expect(await page.evaluate(() => document.querySelector("img")?.alt)).toBe("Square");
});
