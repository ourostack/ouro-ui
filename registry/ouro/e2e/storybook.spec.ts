import { expect, test } from "@playwright/test";

test("Storybook opens and operates the glass SegmentedControl story", async ({ page }) => {
  const base = process.env["OURO_E2E_URL"] ?? "http://localhost:6006";
  const url = new URL("?path=/story/navigation-segmentedcontrol--glass", base);
  await page.goto(url.href);
  const story = page.frameLocator("#storybook-preview-iframe");
  const people = story.getByRole("radio", { name: /People/ });
  await expect(people).toBeVisible({ timeout: 20_000 });
  await people.click();
  await expect(people).toHaveAttribute("aria-checked", "true");
});
