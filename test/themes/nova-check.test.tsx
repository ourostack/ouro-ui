import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { commands, page } from "vitest/browser";
import { knownFindings, knownFor } from "../check-known.ts";
import { stopStoryCheck } from "../check-story.ts";
import { sweepStoryCheck } from "../check-sweep.ts";
import { storyScanTimeout } from "../story-axe.ts";
import { stateWork } from "../slice-core.ts";
import { slice, sliced } from "../slice.ts";
import { storyStatePlan, storyStateVisits } from "../story-state-evidence.ts";
import { cleanupStories, selectedStories } from "../stories.tsx";
import { applyThemeFixture } from "../theme-fixtures.ts";

// Ouro check's rules at rest and in hover and focus states over every story under nova, shadcn's default preset, light and dark, at a desktop width and past the
// root type step: ouro-base.css steps the root font size up from 2400px wide (112.5%) and again from 3200px (125%), so 2560px
// is a page whose every rem size and radius is larger, which test/stories.test.tsx (390 and 1280 px, the Ouro theme) never
// reaches. The entries for nova are the ones whose `theme` is "nova" in check-known.ts, and the Ouro-theme run's entries
// for the story waive here too. The axe scan of the same fixture is
// test/themes/nova-light.test.ts and nova-dark.test.ts; this file is a sliced suite (scripts/shard.mjs), so each shard runs
// its share of every story here, and a whole file would load one shard alone.
describe("nova theme, Ouro check", () => {
  // Two sizes, the second a wider page than the other suites check: twice a story scan's budget, which a loaded runner needs.
  const checkTimeout = 2 * storyScanTimeout;
  let remove: () => void = () => {};
  const states = stateWork(selectedStories);
  const plan = storyStatePlan("nova", slice, inject("ouroStories"), states);
  beforeAll(async () => {
    remove = applyThemeFixture("nova");
    await commands.recordStoryStatePlan(plan);
  });
  afterAll(() => remove());
  beforeEach(async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    await page.viewport(1280, 800);
  });
  afterEach(async () => {
    await stopStoryCheck();
    await cleanupStories();
  });

  it("plans every selected story for the nova state checks", () => {
    expect(new Set(plan.stories.map(({ id }) => id)).size).toBe(selectedStories.length);
  });

  describe.each(["light", "dark"] as const)("nova %s", (scheme) => {
    it.each(sliced(selectedStories, `nova ${scheme}: check`))(
      `$id passes Ouro check's rules under nova (${scheme}) at 1280 and 2560 px, except its known findings`,
      async ({ id, Story }) => {
        await sweepStoryCheck({ id, Story, sizes: [[1280, 800], [2560, 1440]], schemes: [scheme], known: knownFor(knownFindings, id, "nova"), inherited: knownFor(knownFindings, id), restore: [1280, 800], mode: "rest" });
      },
      checkTimeout,
    );
    describe.each(storyStateVisits.nova.filter((visit) => visit.scheme === scheme))("states at $width x $height", ({ width, height }) => {
      for (const { id, Story, partition, part } of sliced(states, `nova ${scheme}: states ${width}`)) {
        it(`${id} passes Ouro check in hover and focus${part}`, async () => {
          await sweepStoryCheck({ id, Story, sizes: [[width, height]], schemes: [scheme], known: knownFor(knownFindings, id, "nova"), inherited: knownFor(knownFindings, id), restore: [1280, 800], mode: "states", partition, suite: "nova" });
        }, storyScanTimeout);
      }
    });
  });
});
