import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("picks a model in a compose box and puts the caret back in the text", async ({ page }) => {
  await openStory(page, "chat-modelpicker--in-composer");
  const text = page.getByRole("textbox", { name: "Ask Copilot" });
  await text.fill("Fix the failing test");
  const model = page.getByRole("combobox", { name: "Model" });
  await expect(model).toHaveText("Claude Sonnet 5");
  await model.click();
  // Six models are a short list, with no search.
  await expect(page.getByRole("combobox", { name: "Search" })).toHaveCount(0);
  await page.getByRole("option", { name: /^Claude Haiku 5/ }).click();
  await expect(model).toHaveText("Claude Haiku 5");
  await expect(text).toBeFocused();
  await expect(page.getByRole("combobox", { name: "Reasoning effort" })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("list", { name: "Sent" })).toHaveText("Fix the failing test (claude-haiku-5)");
});

test("shows why a model can't be chosen", async ({ page }) => {
  await openStory(page, "chat-modelpicker--in-autopilot");
  await page.getByRole("combobox", { name: "Model" }).click();
  await expect(page.getByRole("option", { name: /^Claude Opus 5/ })).toContainText("Not available for Autopilot yet");
  await expect(page.getByRole("option", { name: /^Claude Opus 5/ })).toHaveAttribute("aria-disabled", "true");
});

test("searches the models and picks one with Enter, each marked by its provider", async ({ page }) => {
  await openStory(page, "chat-modelpicker--many-models");
  const model = page.getByRole("combobox", { name: "Model" });
  await model.click();
  const search = page.getByRole("combobox", { name: "Search" });
  await expect(search).toBeFocused();
  await search.pressSequentially("GPT-6.2");
  await expect(page.getByRole("option")).toHaveCount(2);
  const sol = page.getByRole("option", { name: /^OpenAI,\s*GPT-6\.2 Sol/ });
  await expect(sol.locator('[data-slot="model-picker-mark"]')).toHaveText("O");
  await expect(sol).toHaveAttribute("data-highlighted", "");
  await page.keyboard.press("Enter");
  await expect(model).toHaveText("GPT-6.2 Sol");
  await expect(page.getByRole("combobox", { name: "Reasoning effort" })).toHaveText("Medium");
});
