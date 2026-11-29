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

test("undoing an agent's setting change shows the restored setting in place", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "feedback-agentchange--changed");
  await expect(page.getByRole("switch", { name: "Task alerts" })).toBeChecked();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("switch", { name: "Task alerts" })).not.toBeChecked();
  await expect(page.getByRole("region", { name: "Agent settings" })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("region", { name: "Agent settings" })).toHaveCount(0);
  await expect(page.getByText("You undid the change. Task alerts are off.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused();
});
