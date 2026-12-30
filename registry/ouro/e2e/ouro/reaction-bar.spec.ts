import { expect, test } from "../ouro-fixtures";
import { closesWithHeldKey, openStory } from "./story";

test("a reaction toggles the person's own, and a quick reaction joins the counts", async ({ page }) => {
  await openStory(page, "chat-reactionbar--in-message");
  const bar = page.getByRole("group", { name: "Reactions" });
  await expect(bar.getByRole("button", { name: "Like, 3" })).toHaveAttribute("aria-pressed", "true");
  await bar.getByRole("button", { name: "Like, 3" }).click();
  await expect(bar.getByRole("button", { name: "Like, 2" })).toHaveAttribute("aria-pressed", "false");
  await bar.getByRole("button", { name: "Heart", exact: true }).click();
  await expect(bar.getByRole("button", { name: "Heart, 1" })).toHaveAttribute("aria-pressed", "true");
});

test("Add reaction opens the app's picker, and the chosen reaction joins the counts", async ({ page }) => {
  await openStory(page, "chat-reactionbar--with-picker");
  // Found while hidden too: the open picker hides the page from assistive technology.
  const bar = page.getByRole("group", { name: "Reactions", includeHidden: true });
  const more = bar.getByRole("button", { name: "Add reaction", includeHidden: true });
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("dialog", { name: "Add a reaction" }).getByRole("button", { name: "Party" }).click();
  await expect(bar.getByRole("button", { name: "Party, 1" })).toHaveAttribute("aria-pressed", "true");
  await expect(more).toHaveAttribute("aria-expanded", "false");
});

test("the app's picker stays closed when the Enter that chose a reaction is held down, and opens at a fresh press", async ({ page }) => {
  await openStory(page, "chat-reactionbar--with-picker");
  const more = page.getByRole("button", { name: "Add reaction", includeHidden: true });
  await more.focus();
  await page.keyboard.press("Enter");
  const picker = page.getByRole("dialog", { name: "Add a reaction" });
  await picker.getByRole("button", { name: "Party" }).focus();
  await closesWithHeldKey(page, "Enter", picker, more);
});

test("with a catalogue, reactions show its images by id, and the picker's choice joins the counts", async ({ page }) => {
  await openStory(page, "chat-reactionbar--image-catalogue");
  const bar = page.getByRole("group", { name: "Reactions" });
  await expect(bar.getByRole("button", { name: "Party popper, 3" }).locator("img")).toBeVisible();
  await bar.getByRole("button", { name: "Red heart", exact: true }).click();
  await expect(bar.getByRole("button", { name: "Red heart, 1" })).toHaveAttribute("aria-pressed", "true");
  await bar.getByRole("button", { name: "Add reaction" }).click();
  const picker = page.getByRole("dialog", { name: "Add a reaction" });
  await picker.getByRole("searchbox", { name: "Search emoji" }).fill("coffee");
  await picker.getByRole("button", { name: "Team coffee" }).click();
  await expect(bar.getByRole("button", { name: "Team coffee, 1" })).toHaveAttribute("aria-pressed", "true");
});
