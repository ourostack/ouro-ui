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
  const saysTrigger = (phrase: string) => inOneSentence(phrase, nameAndRole("Choose a cookbook", "button"));
  const closeAndHearReturn = async (what: string) => {
    if (test.info().project.name === "nvda") {
      // Keep NVDA's own command capture outside another capture.
      await sr.clearSpokenPhraseLog();
      await sr.act({ capture: true });
      console.log(`[sr] ${what}: ${JSON.stringify(await sr.spokenPhraseLog())}`);
      await expect.poll(async () => (await sr.spokenPhraseLog()).some(saysTrigger), { message: what }).toBe(true);
    } else {
      await heard(sr, () => sr.act({ capture: false }), saysTrigger, what);
    }
  };
  await heard(sr, () => opener.focus(), saysTrigger, '"Choose a cookbook", button');
  await sr.act();
  await expect(dialog).toBeVisible();
  await heard(sr, () => close.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Close", "button")), '"Close", button');
  await closeAndHearReturn('"Choose a cookbook", button, as focus returns');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await sr.act();
  await expect(dialog).toBeVisible();
  await heard(sr, () => close.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Close", "button")), '"Close", button');
  await closeAndHearReturn('"Choose a cookbook", button, as focus returns again');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});
