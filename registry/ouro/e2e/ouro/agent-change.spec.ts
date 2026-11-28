import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("an agent's setting change stays in place after Dismiss", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "feedback-agentchange--changed");
  const receipt = page.locator('[data-ouro="agent-change"]');
  const setting = page.getByRole("switch", { name: "Agent chat" });
  await expect(receipt.getByText("Turned on agent chat")).toBeVisible();
  await expect(setting).toBeChecked();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(receipt.getByText("Turned on agent chat")).toHaveCount(0);
  await expect(setting).toBeChecked();
  await expect(setting).toBeFocused();
});

test("a person turns on a proposed person-only setting", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "feedback-agentchange--proposed");
  const receipt = page.locator('[data-ouro="agent-change"]');
  const setting = page.getByRole("switch", { name: "Send messages for me" });
  await expect(receipt.getByText("Your agent can send for you once you turn this on")).toBeVisible();
  await expect(receipt.getByText("Let your agent send messages in your name.")).toBeVisible();
  await expect(setting).not.toBeChecked();
  await setting.click();
  await expect(setting).toBeChecked();
  await expect(receipt.getByText("Turned on by you")).toBeVisible();
});
