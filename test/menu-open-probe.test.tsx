import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupStories, closeOverlay, openOverlay, overlayOpeners, renderStory, settle, story } from "./stories.tsx";
import { parkPointer } from "./story-axe.ts";

// Probe for the WebKit "opening <name> opened no overlay" flake (#5654, #5414, #5358): opens each Menu trigger of two
// stories again and again, counting presses that open nothing and keeping what the page saw around each one.
afterEach(async () => {
  await cleanupStories();
  await parkPointer();
});

const repeats = Number(import.meta.env["VITE_PROBE_REPEATS"] ?? 40);
const cases = [
  { id: "NavigationRail/Overflow", match: /More/ },
  { id: "MessageList/Actions", match: /More actions/ },
];

describe("menu openers open", () => {
  it.each(cases)("$id", async ({ id, match }) => {
    await page.viewport(390, 844);
    let failed = 0;
    let opened = 0;
    const lines: string[] = [];
    for (let n = 0; n < repeats; n += 1) {
      await parkPointer();
      const host = await renderStory(story(id));
      await settle();
      for (const opener of overlayOpeners(id, host).filter((candidate) => match.test(candidate.name))) {
        const log: string[] = [];
        const start = performance.now();
        const note = (event: Event) => log.push(`${(performance.now() - start).toFixed(0)}ms ${event.type}${(event.target as Element)?.closest?.("[data-ouro-part]") ? ` ${(event.target as Element).closest("[data-ouro-part]")!.getAttribute("data-ouro-part")}` : ""}`);
        const types = ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "focusin", "focusout"];
        for (const type of types) document.addEventListener(type, note, true);
        try {
          await openOverlay(opener);
          opened += 1;
          await closeOverlay();
        } catch (error) {
          failed += 1;
          const trigger = opener.trigger;
          lines.push(`run ${n} "${opener.name}": ${(error as Error).message}; trigger expanded=${trigger?.getAttribute("aria-expanded")} connected=${trigger?.isConnected}; events: ${log.join(", ")}`);
          document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        } finally {
          for (const type of types) document.removeEventListener(type, note, true);
        }
      }
      await cleanupStories();
    }
    console.log(`PROBE ${id} 390px: ${repeats} rounds, opened ${opened}, failed ${failed}\n${lines.join("\n")}`);
    expect(failed).toBe(0);
  }, 600_000);
});
