import { afterEach, describe, expect, it } from "vitest";
import { cleanupStories, renderStory, story } from "./stories.tsx";

afterEach(cleanupStories);

// The Feel motion sweep's baseline holds the Find story's Jump to latest button, so a story that shows it only when the
// reveal happens to leave the list above its newest message fails the gate on some runs (#6286).
describe("the MessageList Find story", () => {
  it("always shows its Jump to latest button once its play function has run", async () => {
    for (let run = 0; run < 5; run++) {
      const host = await renderStory(story("MessageList/Find"));
      expect(host.querySelector("[data-ouro-message-list-jump]"), `run ${run}`).not.toBeNull();
      await cleanupStories();
    }
  });
});
