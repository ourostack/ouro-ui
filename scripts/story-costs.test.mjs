import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { scratchDir } from "./scratch.mjs";
import { costsOf, stateCostsOf, storyTimings } from "./story-costs.mjs";

const state = (story, duration, part = "", failures = []) => ({
  title: `${story} passes Ouro check in hover and focus${part}`,
  ancestorTitles: ["states at 390 x 844 in light"],
  duration,
  failureMessages: failures,
});
const report = (...assertions) => ({ testResults: [{ name: "test/stories.test.tsx", assertionResults: assertions }] });

test("state costs keep each partition's slowest time and treat an unpartitioned timeout as a lower bound", () => {
  const first = report(
    state("Calendar/Locales", 4_200, " (part 1/2)"),
    state("Calendar/Locales", 4_700, " (part 2/2)"),
    state("Message/Chat", 30_000, "", ["Test timed out in 30000ms"]),
    state("Button/Basic", 500),
  );
  const second = report(state("Calendar/Locales", 3_900, " (part 1/2)"), state("Calendar/Locales", 4_000, " (part 2/2)"));
  assert.deepEqual(stateCostsOf([first, second]), {
    "Button/Basic": [500],
    "Calendar/Locales": [4200, 4700],
    "Message/Chat": [60000],
  });
});

test("refreshing partitioned state costs does not count repeated discovery as new work", () => {
  const measured = report(
    state("Calendar/Locales", 6_000, " (part 1/3)"),
    state("Calendar/Locales", 6_200, " (part 2/3)"),
    state("Calendar/Locales", 5_800, " (part 3/3)"),
  );
  assert.deepEqual(stateCostsOf([measured]), { "Calendar/Locales": [6000, 6200, 5800] });
});

test("state costs keep measured work instead of dividing repeated setup and discovery", () => {
  const measured = report(
    state("Message/Chat", 14_000, " (part 1/2)"),
    state("Message/Chat", 14_600, " (part 2/2)"),
  );
  assert.deepEqual(stateCostsOf([measured]), { "Message/Chat": [14000, 14600] });
});

test("a slow state partition keeps its own measured cost", () => {
  const measured = report(
    state("Message/Chat", 6_000, " (part 1/3)"),
    state("Message/Chat", 26_000, " (part 2/3)"),
    state("Message/Chat", 5_800, " (part 3/3)"),
  );
  assert.deepEqual(stateCostsOf([measured]), { "Message/Chat": [6000, 26000, 5800] });
});

test("a state partition nearing the stall limit keeps its measured cost", () => {
  const measured = report(
    state("Skeleton/LongScroller", 5_000, " (part 1/2)"),
    state("Skeleton/LongScroller", 9_000, " (part 2/2)"),
  );
  assert.deepEqual(stateCostsOf([measured]), { "Skeleton/LongScroller": [5000, 9000] });
});

test("state costs reject an incomplete partitioned scenario rather than underestimating it", () => {
  assert.throws(() => stateCostsOf([report(state("Calendar/Locales", 4_200, " (part 1/2)"))]), /missing part 2\/2/);
});

test("costsOf sums an item's tests in each run and averages the runs that ran it", () => {
  const costs = costsOf([
    { run: 0, times: { "ouro-chromium (chromium) at 390 px > light > Button/Basic has no axe violations": 100, "ouro-webkit (webkit) at 390 px > dark > Button/Basic has no axe violations": 50 } },
    { run: 1, times: { "ouro-chromium (chromium) at 390 px > light > Button/Basic has no axe violations": 300, "site (chromium) at 390 px > light > /docs/ has zero axe violations": 40 } },
    { run: 0, times: { "a test about no item": 999 } },
  ]);
  assert.deepEqual(costs, { "/docs/": 40, "Button/Basic": 225 });
  // A bare times object is one run's file.
  assert.deepEqual(costsOf([{ "x > Button/Basic is fine": 10 }, { "y > Button/Basic is fine": 20 }]), { "Button/Basic": 30 });
});

test("storyTimings reads each run's stories files from downloaded artifacts, one run per file of each name", () => {
  const dir = scratchDir("story-costs-");
  const write = (path, times) => {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), JSON.stringify(times));
  };
  for (const run of ["RunA", "RunB"]) {
    write(`${run}/timings-browser-1/stories-1of2.json`, { [`t > Card/${run} is fine`]: 10 });
    write(`${run}/timings-browser-2/stories-2of2.json`, { "t > Card/Both is fine": run === "RunA" ? 10 : 30 });
    write(`${run}/timings-browser-2/vitest-2of2.json`, { "not a story file": 1 });
  }
  const files = storyTimings(dir);
  assert.deepEqual(files.map((file) => file.run), [0, 0, 1, 1]);
  assert.deepEqual(costsOf(files), { "Card/Both": 20, "Card/RunA": 10, "Card/RunB": 10 });
});
