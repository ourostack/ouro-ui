import { afterEach, beforeEach, expect, it } from "vitest";
import { findChunk } from "@/registry/ouro/components/ouro/message/message-list-styles";
import { storyFrames } from "./find-open-frames.ts";
import { cleanupStories } from "./stories.tsx";

afterEach(async () => {
  await cleanupStories();
});

// The story mounts without the find layer's code, as a page's first find does.
beforeEach(() => {
  findChunk.loading = undefined;
  findChunk.layer = undefined;
});

it("ConversationFind/LongConversation, opened at its search hit, shows the hit from its first frame and never its newest message", async () => {
  const frames = await storyFrames("ConversationFind/LongConversation", "m12", "m299");
  expect(frames[0]).toEqual({ match: true, newest: false });
  expect(frames.filter((frame) => frame.newest)).toEqual([]);
});
