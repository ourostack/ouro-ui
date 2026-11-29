import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("an agent's plan counts its done steps, folds once they are all done, and opens again", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStory(page, "chat-todolist--done");
  const title = page.getByRole("button", { name: "Plan · 5 of 5" });
  await expect(title).toHaveAttribute("aria-expanded", "false");
  await title.click();
  await expect(title).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("listitem")).toHaveCount(5);
  await expect(page.getByRole("listitem").first()).toHaveText("Read the recipes in the shared folder, done");
});
