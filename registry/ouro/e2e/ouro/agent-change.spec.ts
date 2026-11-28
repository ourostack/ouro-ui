import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("an agent's setting change stays in place after Dismiss", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "feedback-agentchange--changed");
  const setting = page.getByRole("switch", { name: "Agent chat" });
  await expect(page.getByText("Turned on agent chat")).toBeVisible();
  await expect(setting).toBeChecked();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText("Turned on agent chat")).toHaveCount(0);
  await expect(setting).toBeChecked();
  await expect(setting).toBeFocused();
});

test("a person turns on a proposed person-only setting", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "feedback-agentchange--proposed");
  const setting = page.getByRole("switch", { name: "Agent chat" });
  await expect(page.getByText("Your agent can send for you once you turn this on")).toBeVisible();
  await expect(setting).not.toBeChecked();
  await setting.click();
  await expect(setting).toBeChecked();
  await expect(page.getByText("Turned on by you")).toBeVisible();
});
