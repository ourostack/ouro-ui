import { expect } from "@playwright/test";
import { inOneSentence, nameAndRole } from "./phrases";
import { heard, startReading, test } from "./screen-reader";

test.use({ storyId: "feedback-agentchange--changed" });

test("AgentChange speech while the replay finishes", async ({ page, sr }) => {
  await startReading(sr, page);
  const replay = page.getByRole("button", { name: "Replay change" });
  await heard(sr, () => replay.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Replay change", "button")), '"Replay change", button');
  await heard(
    sr,
    async () => {
      await page.keyboard.press("Enter");
      await expect(page.locator('[data-ouro-announcer][aria-live="polite"]').filter({ hasText: "Task alerts: off to on" })).toHaveCount(1);
      const highlight = page.locator('[data-ouro-part="highlight"]');
      await expect(highlight).toHaveAttribute("data-ending-style", "true");
      await expect.poll(() => highlight.evaluate((element) => getComputedStyle(element).opacity)).toBe("0");
    },
    (phrase) => inOneSentence(phrase, /\btask alerts\b/i, /\boff\b/i, /\bon\b/i),
    '"Task alerts: off to on", the agent change',
    20_000,
  );
  await expect(replay).toBeFocused();
});
