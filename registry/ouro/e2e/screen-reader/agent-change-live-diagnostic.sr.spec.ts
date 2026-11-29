import { expect } from "@playwright/test";
import { inOneSentence, nameAndRole } from "./phrases";
import { heard, startReading, test } from "./screen-reader";

test.use({ storyId: "feedback-agentchange--changed" });

const cases = [
  { name: "cloned 100", kind: "clone", delay: 100 },
  { name: "cloned 600", kind: "clone", delay: 600 },
  { name: "cloned 1500", kind: "clone", delay: 1500 },
  { name: "fresh 100", kind: "fresh", delay: 100 },
  { name: "fresh 600", kind: "fresh", delay: 600 },
  { name: "primed 100", kind: "primed", delay: 100 },
] as const;

for (const example of cases) {
  test(`live-region diagnostic ${example.name}`, async ({ page, sr }) => {
    if (example.kind === "primed") {
      await page.evaluate(() => {
        const region = document.createElement("div");
        region.id = "agent-change-diagnostic";
        region.setAttribute("role", "status");
        region.setAttribute("aria-live", "polite");
        region.setAttribute("aria-atomic", "true");
        Object.assign(region.style, { position: "absolute", width: "1px", height: "1px", overflow: "hidden", clipPath: "inset(50%)" });
        document.body.append(region);
      });
    }
    await startReading(sr, page);
    const replay = page.getByRole("button", { name: "Replay change" });
    await heard(sr, () => replay.focus(), (phrase) => inOneSentence(phrase, nameAndRole("Replay change", "button")), '"Replay change", button');
    await heard(
      sr,
      () => page.evaluate(async ({ kind, delay, name }) => {
        let region: HTMLElement;
        if (kind === "primed") {
          region = document.getElementById("agent-change-diagnostic")!;
        } else if (kind === "clone") {
          region = document.querySelector<HTMLElement>("[data-ouro-announcer]")!.cloneNode(false) as HTMLElement;
          document.body.append(region);
        } else {
          region = document.createElement("div");
          region.setAttribute("role", "status");
          region.setAttribute("aria-live", "polite");
          region.setAttribute("aria-atomic", "true");
          Object.assign(region.style, { position: "absolute", width: "1px", height: "1px", overflow: "hidden", clipPath: "inset(50%)" });
          document.body.append(region);
        }
        await new Promise<void>((resolve) => {
          setTimeout(() => {
            region.textContent = `Probe ${name} ready`;
            resolve();
          }, delay);
        });
      }, example),
      (phrase) => inOneSentence(phrase, /\bprobe\b/i, new RegExp(`\\b${example.name.split(" ")[0]}\\b`, "i"), /\bready\b/i),
      `probe ${example.name}`,
      20_000,
    );
    await expect(replay).toBeFocused();
  });
}
