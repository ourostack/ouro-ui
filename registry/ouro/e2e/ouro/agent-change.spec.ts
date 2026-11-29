import { expect, test } from "../ouro-fixtures";
import { openStory, pressTab } from "./story";

test("an agent's setting change stays in place after Dismiss", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "feedback-agentchange--changed");
  const receipt = page.locator('[data-ouro="agent-change"]');
  const setting = page.getByRole("switch", { name: "Task alerts" });
  await expect(receipt.getByText("Task alerts: off to on")).toBeVisible();
  await expect(setting).toBeChecked();
  await expect(page.getByRole("button", { name: "Close" })).toHaveCount(0);
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByRole("region", { name: "Agent settings" })).toHaveCount(0);
  await expect(page.getByText("Turn task alerts back on.")).toBeVisible();
  await expect(page.getByText("Task alerts are on.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Replay change" })).toBeFocused();
});

test("undoing an agent's setting change shows the restored setting in the pane", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "feedback-agentchange--changed");
  const setting = page.getByRole("switch", { name: "Task alerts" });
  await expect(setting).toBeChecked();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(setting).not.toBeChecked();
  await expect(setting).toBeFocused();
  await expect(page.getByText("Undid: task alerts are off.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Dismiss" })).toHaveCount(0);
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("region", { name: "Agent settings" })).toHaveCount(0);
  await expect(page.getByText("Undid: task alerts are off.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Replay change" })).toBeFocused();
});

test("keyboard Undo leaves visible focus on the restored setting", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "feedback-agentchange--changed");
  const setting = page.getByRole("switch", { name: "Task alerts" });
  await expect(setting).toBeChecked();
  await page.getByRole("button", { name: "Replay change" }).focus();
  await pressTab(page);
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(undo).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(undo).toHaveCount(0);
  await expect(setting).toBeFocused();
  await expect(setting).toHaveCSS("outline-style", "solid");
  await expect(setting).toHaveCSS("outline-width", "2px");
});
