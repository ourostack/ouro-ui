import { expect, type Page } from "@playwright/test";
import { inOneSentence, nameAndRole } from "./phrases";
import { heard, startReading, test } from "./screen-reader";
import { storyIds } from "./stories";

test.use({ storyId: storyIds.ouroScreenPageFade });

/** Where focus went from now on, one entry a move, so a page that takes it twice is seen. */
async function focusMoves(page: Page): Promise<() => Promise<string[]>> {
  const moves = await page.evaluateHandle(() => {
    const names: string[] = [];
    document.addEventListener("focusin", (event) => names.push((event.target as HTMLElement).textContent));
    return names;
  });
  return () => moves.jsonValue();
}

test("a page that fades in over another is heard by its title, and focus goes to it once, there and back", async ({ page, sr }) => {
  await startReading(sr, page);
  for (const [button, title] of [["Get started", "Market"], ["Show the welcome again", "Welcome"]] as const) {
    const press = page.getByRole("button", { name: button });
    await heard(sr, () => press.focus(), (phrase) => inOneSentence(phrase, nameAndRole(button, "button")), `"${button}", button`);
    const moves = await focusMoves(page);
    await heard(sr, () => page.keyboard.press("Enter"), (phrase) => inOneSentence(phrase, nameAndRole(title, "heading")), `"${title}", heading, as its page fades in`);
    await expect(page.locator('[data-slot="ouro-screen-page-title"]'), "the page before is gone once the fade ends").toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeFocused();
    expect(await moves()).toEqual([title]);
  }
});
