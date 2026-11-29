import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("an agent's reply draws its table, list and code, and its link opens in a new tab", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "chat-markdown--playground");
  await expect(page.getByRole("heading", { name: "Three dinners for Thursday" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Dinner, Time, Oven" })).toBeVisible();
  await expect(page.getByRole("list").first().getByRole("listitem")).toHaveCount(3);
  const link = page.getByRole("link", { name: /recipe you saved/ });
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(page.getByRole("button", { name: "Copy code" })).toBeVisible();
  await expect(page.locator("script, img")).toHaveCount(0);
});
