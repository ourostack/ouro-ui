import { expect } from "@playwright/test";
import { inOneSentence, nameAndRole } from "./phrases";
import { heard, startReading, test } from "./screen-reader";
import { storyIds } from "./stories";

test.use({ storyId: storyIds.ouroScreen });

test("OuroScreen's button is announced with its name and role, and the screen reader's own press reaches the app", async ({ page, sr }) => {
  await startReading(sr, page);
  const save = page.getByRole("button", { name: "Save recipe" });
  await heard(sr, () => save.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Save recipe", "button")), '"Save recipe", button');
  // The screen reader's press (VO-Space, or Enter through NVDA), not a key sent to the page.
  await sr.act();
  await expect(page.getByText("Saved to your recipes.")).toBeVisible();
});
