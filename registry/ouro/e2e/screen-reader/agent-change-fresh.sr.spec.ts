import { expect } from "@playwright/test";
import { inOneSentence, nameAndRole } from "./phrases";
import { heard, startReading, test } from "./screen-reader";

test.use({ storyId: "diagnostics-agentchange--fresh" });

test("AgentChange speaks a first change from an initially idle pane", async ({ page, sr }) => {
  await startReading(sr, page);
  const action = page.getByRole("button", { name: "Make change" });
  await heard(sr, () => action.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Make change", "button")), '"Make change", button');
  await heard(
    sr,
    () => page.keyboard.press("Enter"),
    (phrase) => inOneSentence(phrase, /\bfresh alerts\b/i, /\boff\b/i, /\bon\b/i),
    '"Fresh alerts: off to on", the first agent change',
    20_000,
  );
  await expect(action).toBeFocused();
  await expect(page.locator('[data-ouro-announcer][aria-live="polite"]').filter({ hasText: "Fresh alerts: off to on" })).toHaveCount(1);
});
