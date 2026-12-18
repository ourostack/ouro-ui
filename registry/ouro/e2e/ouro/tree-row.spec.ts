import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("a tree row's chevron opens and closes its rows", async ({ page }) => {
  await openStory(page, "lists-treerow--tree");
  const nightly = page.getByRole("button", { name: "releases" });
  await expect(nightly).toBeVisible();
  await page.getByRole("button", { name: "Collapse Builds" }).click();
  await expect(nightly).toBeHidden();
});
