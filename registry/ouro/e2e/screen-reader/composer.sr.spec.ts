import { expect } from "@playwright/test";
import { pressTab } from "../ouro/story";
import { inOneSentence } from "./phrases";
import { heard, startReading, test } from "./screen-reader";
import { storyIds } from "./stories";

test.use({ storyId: storyIds.composerBasic });

test("Composer's box and send button are announced with their names and roles, and Tab reaches Send", async ({ page, sr }) => {
  const box = page.getByRole("textbox", { name: "Message Mia" });
  // VoiceOver enters the page on its first item, which was the box, so focus moved there by script was no move for its cursor;
  // twice it then said only its hint, though most runs read the box (ourostack/ouro-ui#2148). So on a Mac the spec starts on
  // a control before the box and comes to it by Tab, as a person does. NVDA keeps the scripted move, which it reads.
  const mac = process.platform === "darwin";
  if (mac)
    await page.locator("body").evaluate((body) => {
      const before = document.createElement("button");
      before.textContent = "Before the box";
      before.dataset["testHarness"] = "";
      body.prepend(before);
    });
  await startReading(sr, page);
  if (mac) {
    await page.getByRole("button", { name: "Before the box" }).focus();
    await heard(sr, () => pressTab(page), (phrase) => inOneSentence(phrase, /\bmessage mia\b/i, /\b(edit|text area|text entry area|text field)\b/i), '"Message Mia", edit text, reached by Tab');
  } else {
    await heard(sr, () => box.focus(), (phrase) => inOneSentence(phrase, /\bmessage mia\b/i, /\b(edit|text area|text entry area|text field)\b/i), '"Message Mia", edit text');
  }
  await expect(box).toBeFocused();
  await page.keyboard.type("Running a little late");
  const button = page.getByRole("button", { name: "Send" });
  await heard(sr, () => pressTab(page), (phrase) => inOneSentence(phrase, /\bsend\b/i, /\bbutton\b/i), '"Send", button, reached by Tab');
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("");
});
