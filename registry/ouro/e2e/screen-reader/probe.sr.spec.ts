import { expect } from "@playwright/test";
import { pressTab } from "../ouro/story";
import { inOneSentence } from "./phrases";
import { heard, startReading, test } from "./screen-reader";
import { storyIds } from "./stories";

const mia = (phrase: string) => inOneSentence(phrase, /\bmessage mia\b/i, /\b(edit|text area|text entry area|text field)\b/i);

test.describe("composer", () => {
  test.use({ storyId: storyIds.composerBasic });
  test("composer by script", async ({ page, sr }) => {
    await startReading(sr, page);
    await heard(sr, () => page.getByRole("textbox", { name: "Message Mia" }).focus(), mia, '"Message Mia" by script');
  });
  test("composer by Tab", async ({ page, sr }) => {
    await page.getByRole("textbox", { name: "Message Mia" }).evaluate((box) => {
      const before = document.createElement("button");
      before.textContent = "Before the box";
      box.ownerDocument.body.prepend(before);
    });
    await startReading(sr, page);
    await page.getByRole("button", { name: "Before the box" }).focus();
    await heard(sr, () => pressTab(page), mia, '"Message Mia" by Tab');
  });
});

test.describe("menu", () => {
  test.use({ storyId: storyIds.menu });
  test("menu opens on Edit", async ({ page, sr }) => {
    await startReading(sr, page);
    await heard(sr, () => page.getByRole("button", { name: "Actions" }).focus(), (phrase) => inOneSentence(phrase, /\bactions\b/i), '"Actions"');
    await heard(sr, async () => {
      await page.keyboard.press("Enter");
      await expect(page.getByRole("menuitem", { name: /^Edit/ })).toBeFocused();
    }, (phrase) => inOneSentence(phrase, /\bedit\b/i), '"Edit" as the menu opens');
  });
});

test.describe("bar", () => {
  test.use({ storyId: storyIds.menuBar });
  test("File opens on New recipe", async ({ page, sr }) => {
    await page.getByRole("menubar").evaluate((bar) => {
      const before = document.createElement("button");
      before.textContent = "Before the bar";
      bar.before(before);
    });
    await startReading(sr, page);
    await page.getByRole("button", { name: "Before the bar" }).focus();
    await heard(sr, () => pressTab(page), (phrase) => inOneSentence(phrase, /\bfile\b/i), '"File" by Tab');
    await heard(sr, async () => {
      await page.keyboard.press("Enter");
      await expect(page.getByRole("menuitem", { name: /^New recipe/ })).toBeFocused();
    }, (phrase) => inOneSentence(phrase, /\bnew recipe\b/i), '"New recipe" as File opens');
  });
});
