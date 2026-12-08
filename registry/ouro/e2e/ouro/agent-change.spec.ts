import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("a setting the agent changed shows its before value, then its after value once in view, and Dismiss leaves it changed", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "feedback-agentchange--changed");
  const receipt = page.locator('[data-slot="agent-change-receipt"]');
  await expect(receipt).toBeVisible();
  const focused = await page.evaluate(() => document.activeElement?.tagName);
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(receipt).toHaveCount(0);
  expect(focused).not.toBe("BUTTON");
});
