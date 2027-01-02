import { expect, test } from "../ouro-fixtures";
import { openStory, pressTab } from "./story";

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

test("a page refreshes from its bar by keyboard, and somebody halfway down keeps their row", async ({ page }) => {
  await openStory(page, "display-ouroscreen--page-own-color");
  await expect(page).toHaveTitle("Market");
  const row = page.getByText("Basket 10", { exact: true });
  await page.evaluate(() => window.scrollTo(0, 500));
  const before = (await row.boundingBox())!.y;
  const refresh = page.getByRole("button", { name: "Look for new ones" });
  await refresh.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toHaveText("Refreshing");
  await expect(page.getByText("Basket 26", { exact: true })).toBeAttached();
  await expect(page.getByText("Basket 27", { exact: true })).not.toBeAttached();
  expect(Math.abs((await row.boundingBox())!.y - before)).toBeLessThanOrEqual(1);
  await expect(refresh).toBeFocused();
  await expect(refresh).not.toHaveAttribute("aria-disabled");
});

test("a centred group is read from the top down, and is no stop of its own", async ({ page }) => {
  await openStory(page, "display-ouroscreen--centered");
  await expect(page.getByRole("main")).toMatchAriaSnapshot(`
    - main "Welcome":
      - /children: equal
      - img "A waving hand"
      - heading "How would you like to be reminded to cook dinner?" [level=2]
      - paragraph: You can change this later in Settings.
      - button "Not now"
      - paragraph: Most people like the evening.
      - paragraph: It takes a minute.
  `);
  await pressTab(page);
  await expect(page.getByRole("button", { name: "Not now" })).toBeFocused();
});
