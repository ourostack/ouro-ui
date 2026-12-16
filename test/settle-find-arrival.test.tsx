import { afterEach, expect, it, vi } from "vitest";
import { measureGestures, stopGestures } from "../feel/checks/gesture.ts";
import { scrollOwed } from "@/registry/ouro/lib/ouro/scroll-thumb";
import { cleanupStories, renderStory, settle, story } from "./stories.tsx";

// In a file of its own, so the find layer's code is held past MessageList's hold cap before arriving.
// On a loaded runner, settle() must wait until every surface that owes its initial scroll has finished it,
// rather than starting a gesture drag while the find layer is still in flight (#6039).
vi.mock("@/registry/ouro/components/ouro/message/message-list-parts", async (importOriginal) => {
  await new Promise((resolve) => setTimeout(resolve, 400));
  return importOriginal();
});

afterEach(async () => {
  stopGestures();
  await cleanupStories();
});

it("settles ConversationFind/LongConversationFindOnly only once its find layer has arrived and scrolled to the match", async () => {
  const host = await renderStory(story("ConversationFind/LongConversationFindOnly"));
  await settle();

  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  expect(scroller.hasAttribute(scrollOwed)).toBe(false);
  expect(host.querySelector("#m12")).not.toBeNull();
  const reports = await measureGestures(document.body, new Set());
  expect(reports.flatMap((report) => report.findings)).toEqual([]);
});
