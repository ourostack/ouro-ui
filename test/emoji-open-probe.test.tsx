import { afterEach, describe, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupStories, closeOverlay, openOverlay, overlayOpeners, renderStory, settle, story } from "./stories.tsx";

// Probe for #5738's EmojiPicker/InsertIntoText hit: opens each opener in turn, closing with Escape, and says what stands after each close.
afterEach(cleanupStories);

const repeats = Number(import.meta.env["VITE_PROBE_REPEATS"] ?? 20);

const state = () =>
  `portals=${document.querySelectorAll("[data-base-ui-portal]").length} inert=${document.querySelectorAll("[data-base-ui-inert]").length} expanded=${[...document.querySelectorAll("[aria-expanded]")].map((e) => e.getAttribute("aria-expanded")).join("/")} focus=${document.activeElement?.tagName}`;

describe("emoji open", () => {
  it("InsertIntoText", async () => {
    await page.viewport(1280, 800);
    const id = "EmojiPicker/InsertIntoText";
    const lines: string[] = [];
    let bad = 0;
    for (let n = 0; n < repeats; n += 1) {
      const host = await renderStory(story(id));
      await settle();
      const openers = overlayOpeners(id, host, story(id).parameters);
      let index = 0;
      for (const opener of openers) {
        index += 1;
        try {
          await openOverlay(opener);
          await closeOverlay();
          const after = state();
          if (/portals=[1-9]|inert=[1-9]/.test(after)) {
            bad += 1;
            lines.push(`round ${n} opener ${index} "${opener.name}" left: ${after}`);
          }
        } catch (error) {
          bad += 1;
          lines.push(`round ${n} opener ${index} "${opener.name}" failed: ${String((error as Error).message).slice(0, 1500)} | ${state()}`);
        }
      }
      lines.push(`round ${n}: ${openers.length} openers: ${openers.map((o) => o.name).join(", ")}`);
      await cleanupStories();
    }
    throw new Error(`EMOJIPROBE ${repeats} rounds, bad ${bad}\n${lines.slice(0, 60).join("\n")}`);
  });
});
