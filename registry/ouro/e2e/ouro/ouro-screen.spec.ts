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

for (const how of ["a press", "Return"]) {
  test(`an app has all of the words typed just before ${how}`, async ({ page }) => {
    await openStory(page, "display-ouroscreen--text-field-in-tree");
    const screen = page.locator('[data-ouro="ouro-screen"]');
    await screen.getByRole("textbox", { name: "Email or phone number" }).click();
    await page.keyboard.type("sam@example.com");
    if (how === "Return") await page.keyboard.press("Enter");
    else await screen.getByRole("button", { name: "Send code" }).click();
    await expect(screen.getByText("We sent a code to sam@example.com.")).toBeVisible();
  });
}

test("an app hears a full code with no button to press, and clears a wrong one", async ({ page }) => {
  await openStory(page, "display-ouroscreen--code-field-in-tree");
  const screen = page.locator('[data-ouro="ouro-screen"]');
  await screen.getByRole("textbox", { name: "Six-digit code" }).click();
  await page.keyboard.type("111111");
  await expect(screen.getByText("That code didn't match.")).toBeVisible();
  await page.keyboard.type("123456");
  await expect(screen.getByRole("heading", { name: "You're in" })).toBeVisible();
});
