import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { markStateTargets } from "@/registry/ouro/check/state-check";
import { checkStory, stopStoryCheck } from "./check-story";
import { parkPointer, storyScanTimeout } from "./story-axe";
import { cleanupStories, renderStoryPage, settle, stories } from "./stories";

afterEach(async () => {
  await stopStoryCheck();
  await cleanupStories();
  await parkPointer();
});

it("inventories the initial message targets", async () => {
  await page.viewport(390, 844);
  const entry = stories.find(({ id }) => id === "MessageList/Actions")!;
  await renderStoryPage(entry.Story);
  await settle();
  const targets = markStateTargets();
  expect({
    count: targets.length,
    focus: targets.filter((target) => target.focus).length,
    examples: targets.slice(0, 30).map(({ element }) => element),
  }).toEqual({});
});

it.each([0, 9, 12, 18, 27, 36, 39, 45, 54, 63, 66, 72])("measures message state partition %i of 81", async (index) => {
  await page.viewport(390, 844);
  const entry = stories.find(({ id }) => id === "MessageList/Actions")!;
  const findings = await checkStory(entry.Story, "padded", undefined, "states", { index, count: 81 });
  expect(findings).toEqual([]);
}, storyScanTimeout);
