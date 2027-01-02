import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("a line is drawn with the mouse, sent as a picture and undone with the keyboard", async ({ page }) => {
  await openStory(page, "forms-drawingpad--send-a-picture");
  const pad = page.getByRole("group", { name: "Draw a reaction" });
  await expect(pad.getByRole("button", { name: "Send" })).toBeDisabled();
  await pad.getByRole("button", { name: "Blue" }).click();

  const box = (await pad.locator("canvas").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(pad.getByRole("img", { name: "1 line" })).toBeVisible();

  await pad.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("img", { name: "What you drew" })).toHaveAttribute("src", /^data:image\/png;base64,/);

  await pad.getByRole("button", { name: "Undo" }).focus();
  await page.keyboard.press("Enter");
  await expect(pad.getByRole("img", { name: "No lines" })).toBeVisible();
  await expect(pad.getByRole("button", { name: "Blue" })).toBeFocused();
});
