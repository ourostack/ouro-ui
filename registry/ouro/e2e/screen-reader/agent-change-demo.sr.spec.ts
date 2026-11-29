import { expect } from "@playwright/test";
import { inOneSentence } from "./phrases";
import { heard, startReading, test } from "./screen-reader";

test.use({ storyId: "diagnostics-agentchange--docs-demo" });

test("the AgentChange docs demo speaks its first setting change", async ({ page, sr }) => {
  await startReading(sr, page);
  const message = page.getByRole("textbox", { name: "Message" });
  await heard(sr, () => message.focus(), (phrase) => inOneSentence(phrase, /\bmessage\b/i), '"Message", the composer');
  await heard(
    sr,
    () => page.keyboard.press("Enter"),
    (phrase) => inOneSentence(phrase, /\btask alerts\b/i, /\boff\b/i, /\bon\b/i),
    '"Task alerts: off to on", the demo change',
    20_000,
  );
  await expect(message).toBeFocused();
});
