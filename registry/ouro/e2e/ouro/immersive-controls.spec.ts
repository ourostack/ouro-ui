import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("a press on the photo hides the controls, and another brings them back", async ({ page }) => {
  await openStory(page, "layout-immersivecontrols--in-context");
  const close = page.getByRole("button", { name: "Close" });
  await expect(close).toBeVisible();
  await page.getByRole("button", { name: "Hide controls" }).click();
  await expect(close).toBeHidden();
  for (const part of ["top", "bottom"]) await expect(page.locator(`[data-ouro="immersive-controls"] [data-ouro-part="${part}"]`)).toHaveAttribute("inert", "");
  await page.getByRole("button", { name: "Show controls" }).click();
  await expect(close).toBeVisible();
});
