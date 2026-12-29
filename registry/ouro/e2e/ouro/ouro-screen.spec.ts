import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("an app screen draws its button and updates after a press", async ({ page }) => {
  await openStory(page, "display-ouroscreen--recipe");
  const screen = page.locator('[data-ouro="ouro-screen"]');
  await expect(screen.getByRole("heading", { name: "Lemon orzo" })).toBeVisible();
  await screen.getByRole("button", { name: "Save recipe" }).click();
  await expect(screen.getByText("Saved to your recipes.")).toBeVisible();
  await expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();
});
