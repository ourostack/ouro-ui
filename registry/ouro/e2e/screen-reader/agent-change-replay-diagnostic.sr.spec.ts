import { expect } from "@playwright/test";
import { inOneSentence, nameAndRole } from "./phrases";
import { heard, startReading, test } from "./screen-reader";

test.use({ storyId: "feedback-agentchange--changed" });

const summary = "Task alerts: off to on · Your agent";
const matches = (phrase: string) => inOneSentence(phrase, /\btask alerts\b/i, /\boff\b/i, /\bon\b/i);

test("a second identical message in a separate region on the unchanged page", async ({ page, sr }) => {
  await startReading(sr, page);
  const replay = page.getByRole("button", { name: "Replay change" });
  await heard(sr, () => replay.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Replay change", "button")), '"Replay change", button');
  await expect(page.locator('[data-ouro-announcer]').filter({ hasText: summary })).toHaveCount(1);
  await heard(
    sr,
    () => page.evaluate(async (text) => {
      const region = document.querySelector<HTMLElement>("[data-ouro-announcer]")!.cloneNode(false) as HTMLElement;
      document.body.append(region);
      await new Promise<void>((resolve) => setTimeout(() => {
        region.textContent = text;
        resolve();
      }, 100));
    }, summary),
    matches,
    "an identical independent message",
    20_000,
  );
  await expect(replay).toBeFocused();
});

for (const example of [
  { name: "100ms with distinct text", delay: 100, prefix: "Changed: " },
  { name: "600ms with identical text", delay: 600, prefix: "" },
  { name: "1500ms with identical text", delay: 1500, prefix: "" },
]) {
  test(`replay after ${example.name}`, async ({ page, sr }) => {
    await startReading(sr, page);
    const replay = page.getByRole("button", { name: "Replay change" });
    await heard(sr, () => replay.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Replay change", "button")), '"Replay change", button');
    const old = page.locator('[data-ouro-announcer]').filter({ hasText: summary });
    await expect(old).toHaveCount(1);
    await old.evaluate((region) => region.setAttribute("data-old-announcer", "true"));
    await page.evaluate(({ delay, prefix }) => {
      document.documentElement.dataset.probeAnnouncementDelay = String(delay);
      document.documentElement.dataset.probeAnnouncementPrefix = prefix;
    }, example);
    await heard(
      sr,
      async () => {
        await page.keyboard.press("Enter");
        await expect(page.locator("[data-old-announcer]")).toHaveCount(0);
        await expect(page.locator('[data-ouro-announcer]').filter({ hasText: summary })).toHaveCount(1);
        const highlight = page.locator('[data-ouro-part="highlight"]');
        await expect(highlight).toHaveAttribute("data-ending-style", "true");
        await expect.poll(() => highlight.evaluate((element) => getComputedStyle(element).opacity)).toBe("0");
      },
      matches,
      `the replay summary after ${example.name}`,
      20_000,
    );
    await expect(replay).toBeFocused();
  });
}
