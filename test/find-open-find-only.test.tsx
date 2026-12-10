import { afterEach, expect, it } from "vitest";
import { storyFrames } from "./find-open-frames.ts";
import { cleanupStories } from "./stories.tsx";

afterEach(async () => {
  await cleanupStories();
});

// Its own file, so the story mounts without the find layer's code, as a page's first find does.
it("ConversationFind/LongConversationFindOnly, with its find and no anchor, never shows its newest message on the way to the match", async () => {
  const frames = await storyFrames("ConversationFind/LongConversationFindOnly", "m12", "m299");
  expect(frames.filter((frame) => frame.newest)).toEqual([]);
});
