import { expect } from "@playwright/test";
import { inOneSentence, nameAndRole } from "./phrases";
import { heard, startReading, test } from "./screen-reader";
import { storyIds } from "./stories";

test.use({ storyId: storyIds.ouroScreenPage });

test("OuroScreen's page refreshes once by the screen reader's own press, and its button is announced", async ({ page, sr }) => {
  await startReading(sr, page);
  const refresh = page.getByRole("button", { name: "Look for new ones" });
  await heard(sr, () => refresh.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Look for new ones", "button")), '"Look for new ones", button');
  await sr.act();
  await expect(page.getByText("Basket 26", { exact: true })).toBeAttached();
  await expect(page.getByText("Basket 27", { exact: true })).not.toBeAttached();
  await expect(refresh).toBeFocused();
});
