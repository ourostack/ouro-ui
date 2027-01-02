import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("an app draws what its shared code says, before and after a press", async ({ page }) => {
  await openStory(page, "display-ouroapp--running");
  const app = page.locator('[data-ouro="ouro-app"]');
  await expect(app.getByRole("heading", { name: "Lemon orzo" })).toBeVisible();
  // By keyboard: Safari on a Mac doesn't focus a button that is clicked.
  await app.getByRole("button", { name: "Save recipe" }).press("Enter");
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

test("two real tabs share one app: one runs, and the link the other was opened for reaches it", async ({ page, context }) => {
  const name = `tabs-${Date.now()}-${test.info().workerIndex}`;
  await openStory(page, `display-ouroapp--running&args=name:${name}`);
  await expect(page.getByRole("button", { name: "Save recipe" })).toBeVisible();
  const other = await context.newPage();
  await openStory(other, `display-ouroapp--running&args=name:${name};link:save`);
  await expect(other.getByText("The link you opened went to the other tab.")).toBeVisible();
  await expect(page.getByText("Saved to your recipes.")).toBeVisible();
  await expect(other.getByRole("heading", { name: "Lemon orzo" })).toBeHidden();
  await other.getByRole("button", { name: "Carry on here" }).click();
  await expect(other.getByText("Saved to your recipes.")).toBeVisible();
  await expect(page.getByRole("group", { name: "Open in another tab" })).toBeVisible();
});
