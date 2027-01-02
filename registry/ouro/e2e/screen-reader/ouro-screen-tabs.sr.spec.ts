import { expect } from "@playwright/test";
import { inOneSentence, nameAndRole } from "./phrases";
import { heard, startReading, test } from "./screen-reader";
import { storyIds } from "./stories";

test.use({ storyId: storyIds.ouroScreenTabs });

test("OuroScreen's main tabs choose a page with the screen reader's press and keep focus on its named button", async ({ page, sr }) => {
  await startReading(sr, page);
  const me = page.getByRole("button", { name: "Me", exact: true });
  await heard(sr, () => me.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Me", "button")), '"Me", button');
  await sr.act();
  await expect(me).toHaveAttribute("aria-current", "page");
  await expect(me).toBeFocused();
  await expect(page.getByRole("heading", { name: "My page", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "The Toilet", exact: true })).toHaveCount(0);
  const feed = page.getByRole("button", { name: "Feed", exact: true });
  await heard(sr, () => feed.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Feed", "button")), '"Feed", button');
  await sr.act();
  await expect(feed).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "The Toilet", exact: true })).toBeVisible();
});
