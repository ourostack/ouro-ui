import { expect } from "@playwright/test";
import { inOneSentence, nameAndRole } from "./phrases";
import { heard, startReading, test } from "./screen-reader";
import { storyIds } from "./stories";

test.use({ storyId: storyIds.ouroScreenSheet });

test("OuroScreen's sheet closes with the screen reader's press and returns to its original opener", async ({ page, sr }) => {
  const dialog = page.getByRole("dialog", { name: "Choose a cookbook" });
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  await close.click();
  await expect(dialog).toHaveCount(0);
  // The dismissing backdrop can outlive the dialog.
  await expect(page.locator('[data-ouro="sheet-backdrop"]')).toHaveCount(0);
  await startReading(sr, page);
  const opener = page.getByRole("button", { name: "Choose a cookbook", exact: true });
  await heard(sr, () => opener.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Choose a cookbook", "button")), '"Choose a cookbook", button');
  await sr.act();
  await expect(dialog).toBeVisible();
  await heard(sr, () => close.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Close", "button")), '"Close", button');
  await sr.act();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await heard(sr, () => opener.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Choose a cookbook", "button")), '"Choose a cookbook", button');
  await sr.act();
  await expect(dialog).toBeVisible();
  await heard(sr, () => close.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Close", "button")), '"Close", button');
  await sr.act();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});
