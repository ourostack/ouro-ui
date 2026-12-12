import { afterEach, expect, it, vi } from "vitest";
import { storyFrames } from "./find-open-frames.ts";
import { cleanupStories } from "./stories.tsx";

afterEach(async () => {
  await cleanupStories();
});

// Its own file, so the story mounts without the find layer's code, as a page's first find does.
it("ConversationFind/LongConversationFindOnly, with its find and no anchor, never shows its newest message on the way to the match", async () => {
  // The hold's cap is a timer of the held clock, so on a loaded runner, where the code can take longer than the cap to come, the
  // list still waits for the find rather than showing its end, as it would by design once the cap passes.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let mounted = false;
  const frames = await storyFrames("ConversationFind/LongConversationFindOnly", "m12", "m299", () => {
    mounted = true;
    vi.useRealTimers();
  });
  expect(mounted).toBe(true);
  expect(frames.filter((frame) => frame.newest)).toEqual([]);
});
