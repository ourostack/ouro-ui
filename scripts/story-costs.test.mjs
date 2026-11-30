import assert from "node:assert/strict";
import { test } from "node:test";
import { stateCostsOf } from "./story-costs.mjs";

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
