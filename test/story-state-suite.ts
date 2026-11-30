import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";
import { commands, page, server } from "vitest/browser";
import { knownFindings, knownFor } from "./check-known.ts";
import { stopStoryCheck } from "./check-story.ts";
import { sweepStoryCheck } from "./check-sweep.ts";
import { stateWork } from "./slice-core.ts";
import { sliced } from "./slice.ts";
import { parkPointer, storyScanTimeout } from "./story-axe.ts";
import { storyStateVisits, type StoryStateSuite } from "./story-state-evidence.ts";
import { cleanupStories, selectedStories } from "./stories.tsx";
import { applyThemeFixture } from "./theme-fixtures.ts";

export function storyStateSuite(suite: StoryStateSuite, scheme: "light" | "dark"): void {
  if (server.browser !== "chromium") return;
  const states = stateWork(selectedStories);
  let remove = () => {};
  if (suite === "nova") {
    beforeAll(() => { remove = applyThemeFixture("nova"); });
    afterAll(() => remove());
  }
  beforeEach(async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    if (suite === "nova") await page.viewport(1280, 800);
  });
  afterEach(async () => {
    await stopStoryCheck();
    await cleanupStories();
    await parkPointer();
  });
  const visits = storyStateVisits[suite].filter((visit) => visit.scheme === scheme);
  const checks = () => {
    describe.each(visits)(suite === "ouro" ? "states at $width x $height in $scheme" : "states at $width x $height", ({ width, height }) => {
      const key = suite === "ouro" ? `stories: states ${width} ${scheme}` : `nova ${scheme}: states ${width}`;
      for (const { id, Story, partition, part } of sliced(states, key)) {
        it(`${id} passes Ouro check in hover and focus${part}`, async () => {
          await sweepStoryCheck({
            id, Story, sizes: [[width, height]], schemes: [scheme],
            known: knownFor(knownFindings, id, suite === "nova" ? "nova" : undefined),
            ...(suite === "nova" ? { inherited: knownFor(knownFindings, id) } : {}),
            restore: suite === "nova" ? [1280, 800] : [390, 844], mode: "states", partition, suite,
          });
        }, storyScanTimeout);
      }
    });
  };
  if (suite === "ouro") describe("stories pass Ouro check's rules", checks);
  else describe("nova theme, Ouro check", () => { describe(`nova ${scheme}`, checks); });
}
