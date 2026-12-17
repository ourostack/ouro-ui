import type { Page } from "@playwright/test";

/**
 * Holds the mouse button down where the mouse is, so a control's pressed look can be read, and returns the release,
 * which first moves the mouse to the page's corner so the press clicks nothing (states-sweep.ts).
 *
 * Moved with the button held, a press drags whatever it is on: a picture, a link, or text an earlier press selected.
 * WebKit's page process rejects the drag message Playwright's WebKit sends it as invalid and crashes, and until the
 * crash's core dump is written (a minute or more for a page process of 1 GB) every call to the page waits: the sweep
 * saw a settle read that never answered, or a route that took over a minute (ourostack/ouro-ui#2428). A press is not a
 * drag, so the page cancels any drag before it starts.
 */
export async function holdPress(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(() => {
    const own = window as Window & { ouroNoDrag?: true };
    if (own.ouroNoDrag) return;
    own.ouroNoDrag = true;
    document.addEventListener("dragstart", (event) => event.preventDefault(), true);
  });
  await page.mouse.down();
  return async () => {
    await page.mouse.move(0, 0);
    await page.mouse.up();
  };
}
