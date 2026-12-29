import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("a size picker turns a chosen stop to the top and follows the arrow keys", async ({ page }) => {
  await openStory(page, "forms-ring--size-picker");
  const ring = page.getByRole("slider", { name: "Size" });
  await expect(ring).toHaveAttribute("aria-valuetext", "Medium");

  const box = (await ring.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.84, box.y + box.height / 2);
  await expect(ring).toHaveAttribute("aria-valuetext", "Large");
  await expect(page.getByText("Selected size: Large")).toBeVisible();

  await ring.focus();
  await page.keyboard.press("ArrowUp");
  await expect(ring).toHaveAttribute("aria-valuetext", "Family");
});
