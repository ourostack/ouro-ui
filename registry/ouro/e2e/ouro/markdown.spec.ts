import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("an agent's reply draws its table, list and code, and its link opens in a new tab", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "chat-markdown--playground");
  await expect(page.getByRole("heading", { name: "Three dinners for Thursday" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Dinner, Time, Oven" })).toBeVisible();
  // Three dinners, the third with its two notes in a list of its own.
  const list = page.getByRole("list").first();
  await expect.poll(() => list.evaluate((element) => element.children.length)).toBe(3);
  await expect(list.getByRole("listitem")).toHaveCount(5);
  const link = page.getByRole("link", { name: /recipe you saved/ });
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(page.getByRole("button", { name: "Copy code" })).toBeVisible();
  await expect(page.locator("[data-ouro=markdown]").locator("script, img")).toHaveCount(0);
});
