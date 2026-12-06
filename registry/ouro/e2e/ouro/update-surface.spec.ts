import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("an update flows from unchecked to installed, each state said in words", async ({ page }) => {
  await openStory(page, "feedback-updatesurface--flow");
  const surface = page.getByRole("group", { name: "Update status" });
  await expect(surface).toContainText("Updates have not been checked yet.");
  await surface.getByRole("button", { name: "Check for Updates..." }).click();
  await expect(surface).toContainText("Update 1.4.0 is available.");
  await surface.getByRole("button", { name: "Download Update" }).click();
  await surface.getByRole("button", { name: "Relaunch to Update" }).click();
  await expect(surface).toContainText("Updated to 1.4.0 on this launch.");
  await expect(surface).toHaveAttribute("data-presentation", "inline");
  await expect(surface.getByRole("button", { name: "Done" })).toHaveCount(0);
});
