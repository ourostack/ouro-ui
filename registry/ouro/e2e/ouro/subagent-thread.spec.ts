import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("a helper's thread opens beside the conversation, its permission prompt sets them running, and closing gives focus back", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await openStory(page, "chat-subagentthread--in-a-conversation");
  const helper = page.getByRole("article", { name: /^Shopping helper Build the grocery list ?, waiting for you$/ });
  await expect(helper.getByText("Waiting for you: Asking to add a package")).toBeVisible();
  // Found by its own name, not through the row, whose name changes with its status.
  const open = page.getByRole("button", { name: "Open thread for Shopping helper" });
  await open.click();
  await expect(open).toHaveAttribute("aria-expanded", "true");
  const rail = page.getByRole("complementary", { name: "Shopping helper", exact: true });
  await rail.getByRole("button", { name: "Allow once" }).click();
  await expect(rail.getByRole("status")).toHaveText("Allowed by you from this app");
  await expect(page.getByRole("article", { name: /^Shopping helper Build the grocery list ?, running$/ }).getByText("Adding the leeks")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(rail).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect(open).toHaveAttribute("aria-expanded", "false");
});
