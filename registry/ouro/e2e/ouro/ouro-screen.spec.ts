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

test("an app's part keeps its text, its caret and the focus when it moves to another card", async ({ page }) => {
  await openStory(page, "display-ouroscreen--moving-part");
  const screen = page.locator('[data-ouro="ouro-screen"]');
  const note = screen.getByRole("textbox", { name: "Lemon orzo note" });
  await note.fill("Buy two lemons");
  await note.evaluate((field: HTMLInputElement) => field.setSelectionRange(4, 7));
  // Pressed without moving focus, as an update from the app's server would arrive.
  await screen.getByRole("button", { name: "Move to tomorrow" }).evaluate((button: HTMLButtonElement) => button.click());
  await expect(screen.getByRole("button", { name: "Move to today" })).toBeVisible();
  await expect(note).toHaveValue("Buy two lemons");
  await expect(note).toBeFocused();
  await page.keyboard.type("six");
  await expect(note).toHaveValue("Buy six lemons");
});

test("a drawing stays on its pad when its sheet is put away and opened again", async ({ page }) => {
  await openStory(page, "display-ouroscreen--drawing-sheet");
  const sheet = page.getByRole("dialog", { name: "Draw a reaction" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Send" })).toBeInViewport({ ratio: 1 });
  const box = (await sheet.locator("canvas").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.1);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.9, { steps: 8 });
  await page.mouse.up();
  await expect(sheet.getByRole("img", { name: "1 line" })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await page.getByRole("button", { name: "React" }).click();
  await expect(sheet.getByRole("img", { name: "1 line" })).toBeVisible();
});
