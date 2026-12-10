import { afterEach, expect, it } from "vitest";
import { storyFrames } from "./find-open-frames.ts";
import { cleanupStories } from "./stories.tsx";

afterEach(async () => {
  await cleanupStories();
});

// Its own file, so the find layer's code has not loaded when the story mounts.
it("ConversationFind/LongConversationFindOnly, with its find and no anchor, never shows its newest message on the way to the match", async () => {
  const frames = await storyFrames("ConversationFind/LongConversationFindOnly", "m12", "m299");
  expect(frames.filter((frame) => frame.newest)).toEqual([]);
});
