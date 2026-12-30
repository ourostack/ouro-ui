import { expect, test, type Locator, type Page } from "@playwright/test";

const docs = async (page: Page, name: string) => {
  await page.goto(`https://ui.ouroboros.bot/docs/${name}/`, { waitUntil: "load" });
  await page.waitForLoadState("networkidle");
};

const open = async (page: Page, key: string, popup: Locator, opener: Locator) => {
  await opener.focus();
  await expect(opener).toBeFocused();
  await page.keyboard.press(key);
  await expect(popup).toBeVisible();
};

/** Holds the key through three repeats, lets go, then presses afresh. */
const closesHeld = async (page: Page, key: string, popup: Locator, opener: Locator) => {
  await page.keyboard.down(key);
  if (key === "Enter") await expect(opener).toBeFocused();
  for (let repeat = 0; repeat < 3; repeat++) await page.keyboard.down(key);
  await page.keyboard.up(key);
  await expect(popup).toBeHidden();
  await expect(opener).toBeFocused();
  await page.keyboard.press(key);
  await expect(popup).toBeVisible();
};

for (const key of ["Enter", "Space"]) {
  test(`DatePicker ${key}`, async ({ page }) => {
    await docs(page, "date-picker");
    const opener = page.getByRole("button", { name: "Choose date", includeHidden: true }).first();
    const popup = page.getByRole("dialog");
    await open(page, key, popup, opener);
    await expect(popup.locator("button:focus")).toHaveCount(1);
    await closesHeld(page, key, popup, opener);
  });
  test(`EmojiPicker ${key}`, async ({ page }) => {
    await docs(page, "emoji-picker");
    const opener = page.getByRole("button", { name: /^(React|Add a reaction)/, includeHidden: true }).first();
    const popup = page.getByRole("dialog");
    await open(page, key, popup, opener);
    await popup.getByRole("searchbox").fill("rocket");
    await expect(popup.getByRole("grid", { name: "1 emoji" })).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await expect(popup.getByRole("button", { name: "rocket" })).toBeFocused();
    await closesHeld(page, key, popup, opener);
  });
  test(`Dialog ${key}`, async ({ page }) => {
    await docs(page, "dialog");
    const opener = page.getByRole("button", { name: "Rename recipe", includeHidden: true }).first();
    const popup = page.getByRole("dialog");
    await open(page, key, popup, opener);
    await popup.getByRole("button", { name: "Cancel" }).focus();
    await closesHeld(page, key, popup, opener);
  });
  test(`Popover ${key}`, async ({ page }) => {
    await docs(page, "popover");
    const opener = page.getByRole("button", { name: "Share", exact: true, includeHidden: true }).first();
    const popup = page.getByRole("dialog");
    await open(page, key, popup, opener);
    await popup.getByRole("button", { name: /close/i }).first().focus();
    await closesHeld(page, key, popup, opener);
  });
  test.describe("on a phone", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
    test(`Combobox sheet ${key}`, async ({ page }) => {
      await docs(page, "combobox");
      const opener = page.getByRole("button", { name: /^To\b/, includeHidden: true }).first();
      const popup = page.getByRole("dialog");
      await open(page, key, popup, opener);
      await popup.getByRole("button", { name: "Done" }).focus();
      await closesHeld(page, key, popup, opener);
    });
  });
}
