import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("a held Space chooses a model without reopening the menu", async ({ page }) => {
  await openStory(page, "chat-modelpicker--more-models");
  const trigger = page.getByRole("button", { name: /^Model/ });
  await trigger.click();
  const sonnet = page.getByRole("menuitemradio", { name: /^Claude Sonnet 5/ });
  // The menu takes the keyboard just after it shows; an arrow pressed before that moves nothing.
  await expect(page.locator('[role="menu"]:focus, [role="menu"] :focus')).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(sonnet).toBeFocused();
  await page.keyboard.press("Space", { delay: 80 });
  await expect(trigger).toContainText("Claude Sonnet 5");
  await expect(trigger).toBeFocused();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.keyboard.press("Space");
  await page.getByRole("menuitem", { name: /^Effort/ }).click();
  await page.getByRole("menuitemradio", { name: "Low" }).focus();
  await page.keyboard.press("Space", { delay: 80 });
  await expect(trigger).toContainText("Low");
  await expect(trigger).toBeFocused();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.keyboard.press("Space");
  await page.getByRole("menuitem", { name: /^Model/ }).click();
  await page.getByRole("menuitemradio", { name: /^GPT-6 mini/ }).focus();
  await page.keyboard.press("Space", { delay: 80 });
  await expect(trigger).toContainText("GPT-6 mini");
  await expect(trigger).toBeFocused();
  await expect(page.getByRole("menu")).toHaveCount(0);
});

for (const key of ["Space", "Enter"]) test(`a held ${key} that repeats chooses a model without reopening the menu`, async ({ page }) => {
  await openStory(page, "chat-modelpicker--more-models");
  const trigger = page.getByRole("button", { name: /^Model/ });
  await trigger.click();
  await page.getByRole("menuitemradio", { name: /^Claude Sonnet 5/ }).focus();
  await page.keyboard.down(key);
  await expect(trigger).toBeFocused();
  // Playwright marks a key pressed again before its release as a repeat, as a held key is.
  await page.keyboard.down(key);
  await page.keyboard.up(key);
  await expect(trigger).toContainText("Claude Sonnet 5");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
});

test("a Space released after focus leaves and returns does not open ModelPicker", async ({ page }) => {
  await openStory(page, "chat-modelpicker--more-models");
  const trigger = page.getByRole("button", { name: /^Model/ });
  await trigger.focus();
  await page.keyboard.down("Space");
  await trigger.evaluate((element) => element.blur());
  await trigger.focus();
  await page.keyboard.up("Space");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
});

test("picks a model in a compose box and puts the caret back in the text", async ({ page }) => {
  await openStory(page, "chat-modelpicker--in-composer");
  const text = page.getByRole("textbox", { name: "Ask Copilot" });
  await text.fill("Fix the failing test");
  const model = page.getByRole("button", { name: /^Model/ });
  await expect(model).toContainText("Claude Sonnet 5");
  await model.click();
  await page.getByRole("menuitem", { name: /^Model/ }).click();
  // A few models are a short list, with no search.
  await expect(page.getByRole("textbox", { name: "Search" })).toHaveCount(0);
  await page.getByRole("menuitemradio", { name: /^GPT-6 mini/ }).click();
  await expect(model).toContainText("GPT-6 mini");
  await expect(text).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("list", { name: "Sent" })).toHaveText("Fix the failing test (gpt-6-mini)");
});

test("shows why a model can't be chosen", async ({ page }) => {
  await openStory(page, "chat-modelpicker--in-autopilot");
  await page.getByRole("button", { name: /^Model/ }).click();
  await expect(page.getByRole("menuitemradio", { name: /^Claude Opus 5/ })).toContainText("Not available for Autopilot yet");
  await expect(page.getByRole("menuitemradio", { name: /^Claude Opus 5/ })).toHaveAttribute("aria-disabled", "true");
});

test("searches the models and picks one, each marked by its provider", async ({ page }) => {
  await openStory(page, "chat-modelpicker--search-at-once");
  const model = page.getByRole("button", { name: /^Model/ });
  await model.click();
  const search = page.getByPlaceholder("Search");
  await expect(search).toBeFocused();
  await search.pressSequentially("Claude");
  await expect(page.getByRole("menuitemradio")).toHaveCount(3);
  const haiku = page.getByRole("menuitemradio", { name: /^Anthropic,\s*Claude Haiku 5\.5/ });
  await expect(haiku.locator('[data-slot="model-picker-mark"]')).toHaveText("A");
  await haiku.click();
  await expect(model).toContainText("Claude Haiku 5.5");
});
