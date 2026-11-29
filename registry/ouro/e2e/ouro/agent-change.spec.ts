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
  await expect(receipt.getByText("Task alerts: off to on")).toHaveCount(0);
  await expect(setting).toBeChecked();
  await expect(setting).toBeFocused();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("Turn task alerts back on.")).toBeVisible();
  await expect(page.getByText("Task alerts are on.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused();
});

test("undoing an agent's setting change shows the restored setting in the pane", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "feedback-agentchange--changed");
  const setting = page.getByRole("switch", { name: "Task alerts" });
  await expect(setting).toBeChecked();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(setting).not.toBeChecked();
  await expect(setting).toBeFocused();
  await expect(page.getByRole("button", { name: "Dismiss" })).toHaveCount(0);
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("region", { name: "Agent settings" })).toHaveCount(0);
  await expect(page.getByText("Task alerts are off.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused();
});
