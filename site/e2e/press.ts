import type { Page } from "@playwright/test";

/**
 * Holds the mouse button down where the mouse is, so a control's pressed look can be read, and returns the release,
 * which first moves the mouse to the page's corner so the press clicks nothing (states-sweep.ts).
 */
export async function holdPress(page: Page): Promise<() => Promise<void>> {
  await page.mouse.down();
  return async () => {
    await page.mouse.move(0, 0);
    await page.mouse.up();
  };
}
