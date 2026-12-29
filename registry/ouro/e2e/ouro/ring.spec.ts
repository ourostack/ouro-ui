import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("a size picker takes a tap, a drag and the arrow keys", async ({ page }) => {
  await openStory(page, "forms-ring--size-picker");
  const ring = page.getByRole("slider", { name: "Size" });
  await expect(ring).toHaveAttribute("aria-valuetext", "Medium");

  const box = (await ring.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.84, box.y + box.height / 2);
  await expect(ring).toHaveAttribute("aria-valuetext", "Large");
  await expect(page.getByText("Selected size: Large")).toBeVisible();

  // A quarter turn clockwise, slow enough to stop where it is let go.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.14);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.86, box.y + box.height / 2, { steps: 12 });
  await expect(ring).toHaveAttribute("aria-valuetext", "Medium");
  await page.waitForTimeout(150); // real clock: a finger that rests 80ms before it lifts leaves no flick
  await page.mouse.up();
  await expect(page.getByText("Selected size: Medium")).toBeVisible();

  await ring.focus();
  await page.keyboard.press("ArrowUp");
  await expect(ring).toHaveAttribute("aria-valuetext", "Large");
});
