import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("a press on the photo hides the controls, and another brings them back", async ({ page }) => {
  await openStory(page, "layout-immersivecontrols--in-context");
  const close = page.getByRole("button", { name: "Close" });
  await expect(close).toBeVisible();
  await page.getByRole("button", { name: "Hide controls" }).click();
  await expect(close).toBeHidden();
  await expect(page.getByRole("toolbar")).toHaveCount(0);
  await page.getByRole("button", { name: "Show controls" }).click();
  await expect(close).toBeVisible();
});
