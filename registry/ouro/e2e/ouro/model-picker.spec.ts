import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("picks a model in a compose box and puts the caret back in the text", async ({ page }) => {
  await openStory(page, "chat-modelpicker--in-composer");
  const text = page.getByRole("textbox", { name: "Ask Copilot" });
  await text.fill("Fix the failing test");
  const model = page.getByRole("button", { name: /^Model/ });
  await expect(model).toContainText("Claude Sonnet 5");
  await model.click();
  await page.getByRole("menuitem", { name: /^Model/ }).click();
  // Six models are a short list, with no search.
  await expect(page.getByRole("textbox", { name: "Search" })).toHaveCount(0);
  await page.getByRole("menuitemradio", { name: /^Claude Haiku 5/ }).click();
  await expect(model).toContainText("Claude Haiku 5");
  await expect(text).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("list", { name: "Sent" })).toHaveText("Fix the failing test (claude-haiku-5)");
});

test("shows why a model can't be chosen", async ({ page }) => {
  await openStory(page, "chat-modelpicker--in-autopilot");
  await page.getByRole("button", { name: /^Model/ }).click();
  await expect(page.getByRole("menuitemradio", { name: /^Claude Opus 5/ })).toContainText("Not available for Autopilot yet");
  await expect(page.getByRole("menuitemradio", { name: /^Claude Opus 5/ })).toHaveAttribute("aria-disabled", "true");
});

test("searches the models and picks one, each marked by its provider", async ({ page }) => {
  await openStory(page, "chat-modelpicker--many-models");
  const model = page.getByRole("button", { name: /^Model/ });
  await model.click();
  await page.getByRole("menuitem", { name: /^Model/ }).click();
  const search = page.getByPlaceholder("Search");
  await expect(search).toBeFocused();
  await search.pressSequentially("GPT-6.2");
  await expect(page.getByRole("menuitemradio")).toHaveCount(2);
  const sol = page.getByRole("menuitemradio", { name: /^OpenAI,\s*GPT-6\.2 Sol/ });
  await expect(sol.locator('[data-slot="model-picker-mark"]')).toHaveText("O");
  await sol.click();
  await expect(model).toContainText("GPT-6.2 Sol");
});
