import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("an app draws what its shared code says, before and after a press", async ({ page }) => {
  await openStory(page, "display-ouroapp--running");
  const app = page.locator('[data-ouro="ouro-app"]');
  await expect(app.getByRole("heading", { name: "Lemon orzo" })).toBeVisible();
  await app.getByRole("button", { name: "Save recipe" }).click();
  await expect(app.getByText("Saved to your recipes.")).toBeVisible();
  await expect(app.getByRole("button", { name: "Remove" })).toBeFocused();
});

test("the second tab takes the app over with what the first one saved", async ({ page }) => {
  await openStory(page, "display-ouroapp--open-in-another-tab");
  const [first, second] = [page.getByRole("region", { name: "First tab" }), page.getByRole("region", { name: "Second tab" })];
  await first.getByRole("button", { name: "Save recipe" }).click();
  await second.getByRole("button", { name: "Carry on here" }).click();
  await expect(second.getByText("Saved to your recipes.")).toBeVisible();
  await expect(first.getByRole("group", { name: "Open in another tab" })).toBeVisible();
});
