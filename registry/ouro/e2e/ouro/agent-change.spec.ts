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
  await expect(receipt).toHaveCount(0);
  await expect(page.getByText("Agent chat is on.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused();
});

test("a person turns on a proposed person-only setting", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "feedback-agentchange--proposed");
  const receipt = page.locator('[data-ouro="agent-change"]');
  const setting = page.getByRole("switch", { name: "Send messages for me" });
  await expect(receipt.getByText("Only you can let your agent send messages for you.")).toBeVisible();
  await expect(setting).not.toBeChecked();
  await setting.click();
  await expect(setting).toBeChecked();
  await expect(receipt.getByText("Turned on by you")).toBeVisible();
  await expect(receipt.getByText("· Send messages for me")).toBeVisible();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText("Sending messages for you is on.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused();
});
