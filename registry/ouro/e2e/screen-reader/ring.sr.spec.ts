import { expect } from "@playwright/test";
import { inOneSentence, saysValue } from "./phrases";
import { heard, startReading, test } from "./screen-reader";
import { storyIds } from "./stories";

test.use({ storyId: storyIds.ring });

test("Ring is announced with its name, role and choice, and an arrow key picks and says the next and the previous one", async ({ page, sr }) => {
  await startReading(sr, page);
  const ring = page.getByRole("slider", { name: "Size" });
  const says = (value: string) => (sentence: string) => saysValue(sentence, value);
  // VoiceOver reads the instructions between the name and the role ("Medium Size Use the up and down arrow keys to
  // choose. vertical slider", run 52566025014), and their full stop ends the sentence, so the role is asked for on its own.
  await heard(sr, () => ring.focus(), (phrase) => inOneSentence(phrase, /\bsize\b/i, says("Medium")) && inOneSentence(phrase, /\bslider\b/i), '"Size", Medium, slider');
  const pick = (key: string, value: string) => async () => {
    await page.keyboard.press(key);
    await expect(ring).toHaveAttribute("aria-valuetext", value);
  };
  await heard(sr, pick("ArrowUp", "Large"), (phrase) => inOneSentence(phrase, says("Large")), '"Large", after ArrowUp');
  await heard(sr, pick("ArrowDown", "Medium"), (phrase) => inOneSentence(phrase, says("Medium")), '"Medium", after ArrowDown');
});
