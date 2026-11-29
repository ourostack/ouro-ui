import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("an agent's setting change stays in place after Dismiss", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "feedback-agentchange--changed");
  const receipt = page.locator('[data-ouro="agent-change"]');
  const setting = page.getByRole("switch", { name: "Task alerts" });
  await expect(receipt.getByText("Task alerts: off to on")).toBeVisible();
  await expect(setting).toBeChecked();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(receipt).toHaveCount(0);
  await expect(page.getByText("Turn task alerts back on.")).toBeVisible();
  await expect(page.getByText("Task alerts are on.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused();
});

test("undoing an agent's setting change closes the pane and returns focus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "feedback-agentchange--changed");
  await expect(page.getByRole("switch", { name: "Task alerts" })).toBeChecked();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("region", { name: "Agent settings" })).toHaveCount(0);
  await expect(page.getByText("You undid the change. Task alerts are off.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused();
});

test("a person turns on a proposed person-only setting", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "feedback-agentchange--proposed");
  const receipt = page.locator('[data-ouro="agent-change"]');
  const setting = page.getByRole("switch", { name: "Send messages without asking" });
  await expect(receipt.getByText("Only you can allow sending without asking each time.")).toBeVisible();
  await expect(page.getByText("Your agent can send messages to people you choose without asking you each time.")).toBeVisible();
  await expect(setting).not.toBeChecked();
  await setting.click();
  await expect(setting).toBeChecked();
  await expect(receipt.getByText("Turned on by you")).toBeVisible();
  await expect(receipt.getByText("· Send messages without asking")).toBeVisible();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText("Can you send messages without asking each time?")).toBeVisible();
  await expect(page.getByText("I can send messages to people you choose without asking each time.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused();
});

test("dismissing a person-only proposal leaves the setting off", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "feedback-agentchange--proposed");
  await expect(page.getByRole("switch", { name: "Send messages without asking" })).not.toBeChecked();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText("Sending without asking stays off.", { exact: false })).toBeVisible();
  await expect(page.getByText("I can still send with your confirmation.", { exact: false })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused();
  await page.getByRole("button", { name: "Review sending without asking" }).click();
  const setting = page.getByRole("switch", { name: "Send messages without asking" });
  await expect(page.getByText("Only you can allow sending without asking each time.")).toBeVisible();
  await expect(page.locator('[data-ouro-part="highlight"]')).toHaveAttribute("data-highlighted", "true");
  await expect(setting).not.toBeChecked();
  await expect(setting).toBeFocused();
  await setting.click();
  await expect(setting).toBeChecked();
});
