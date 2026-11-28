import { expect, test } from "../ouro-fixtures";
import { openStory } from "./story";

test("a ring leaves the draft in place and answers with a calm connecting line", async ({ page }) => {
  await openStory(page, "chat-ringcard--answering");
  const draft = page.getByRole("textbox", { name: "Your draft" });
  await draft.fill("Keep this draft");
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  await expect(page.getByText("Connecting...", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Incoming call from Mara Vale" })).toHaveAttribute("data-state", "pending");
  await expect(draft).toHaveValue("Keep this draft");
  await expect(page.getByRole("button", { name: "Video", exact: true })).toHaveCount(0);
});

test.describe("RingCard coarse pointers", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("keeps each call choice's full touch target separate from an inline reply", async ({ page }) => {
    await openStory(page, "chat-ringcard--quiet-alternatives");
    const card = page.getByRole("region", { name: "Incoming call from Mara Vale" });
    for (const name of ["Decline", "Audio", "Video"]) {
      const choice = card.getByRole("button", { name, exact: true });
      await choice.scrollIntoViewIfNeeded();
      const target = await choice.evaluate((button) => {
        const area = button.querySelector("[data-ouro-touch-target]")!.getBoundingClientRect();
        return {
          width: area.width,
          height: area.height,
          hits: [area.top + 1, area.bottom - 1].map((y) => button.contains(document.elementFromPoint(area.x + area.width / 2, y))),
        };
      });
      expect(target.width).toBeGreaterThanOrEqual(44);
      expect(target.height).toBeGreaterThanOrEqual(44);
      expect(target.hits).toEqual([true, true]);
    }
  });
});
