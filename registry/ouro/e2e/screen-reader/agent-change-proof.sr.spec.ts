import { expect } from "@playwright/test";
import { inOneSentence, nameAndRole } from "./phrases";
import { heard, startReading, test } from "./screen-reader";

test.use({ storyId: "feedback-agentchange--changed" });

test("AgentChange speaks the setting change without moving focus", async ({ page, sr }) => {
  await startReading(sr, page);
  const replay = page.getByRole("button", { name: "Replay change" });
  await heard(sr, () => replay.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Replay change", "button")), '"Replay change", button');
  await expect(replay).toBeFocused();
  await heard(
    sr,
    () => page.keyboard.press("Enter"),
    (phrase) => inOneSentence(phrase, /\btask alerts\b/i, /\boff\b/i, /\bon\b/i),
    '"Task alerts: off to on", the agent change',
    20_000,
  );
  await expect(replay).toBeFocused();
  await expect(page.locator('[data-ouro-announcer][aria-live="polite"]').filter({ hasText: "Task alerts: off to on" })).toHaveCount(1);
});
