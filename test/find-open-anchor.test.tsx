import { afterEach, expect, it } from "vitest";
import { storyFrames } from "./find-open-frames.ts";
import { cleanupStories } from "./stories.tsx";

afterEach(async () => {
  await cleanupStories();
});

// Its own file, so the find layer's code has not loaded when the story mounts.
it("ConversationFind/LongConversation, opened at its search hit, shows the hit from its first frame and never its newest message", async () => {
  const frames = await storyFrames("ConversationFind/LongConversation", "m12", "m299");
  expect(frames[0]).toEqual({ match: true, newest: false });
  expect(frames.filter((frame) => frame.newest)).toEqual([]);
});
