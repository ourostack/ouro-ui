import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

const hold = async (page: Page, trigger: Locator) => {
  await page.keyboard.down("Enter");
  await expect(trigger).toBeFocused();
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
};

test("HELD ENTER ModelPicker", async ({ page }) => {
  await openStory(page, "chat-modelpicker--more-models");
  const trigger = page.getByRole("button", { name: /^Model/ });
  await trigger.click();
  await page.getByRole("menuitem", { name: /^Model/ }).click();
  await page.getByRole("menuitemradio", { name: /^GPT-6 mini/ }).focus();
  await hold(page, trigger);
});

test("HELD ENTER Menu", async ({ page }) => {
  await openStory(page, "menus-menu--playground");
  const trigger = page.getByRole("button", { name: "Actions" });
  await trigger.click();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: /^Edit/ })).toBeFocused();
  await hold(page, trigger);
});

test("HELD ENTER Select", async ({ page }) => {
  await openStory(page, "forms-select--playground");
  const course = page.getByRole("combobox", { name: "Course" });
  await course.click();
  await page.getByRole("option", { name: "Main", exact: true }).focus();
  await hold(page, course);
});
