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

test("state costs combine every partition, keep the slowest scenario, and treat a timeout as a lower bound", () => {
  const first = report(
    state("Calendar/Locales", 4_200, " (part 1/2)"),
    state("Calendar/Locales", 4_700, " (part 2/2)"),
    state("Message/Chat", 30_000, "", ["Test timed out in 30000ms"]),
    state("Button/Basic", 500),
  );
  const second = report(state("Calendar/Locales", 3_900, " (part 1/2)"), state("Calendar/Locales", 4_000, " (part 2/2)"));
  assert.deepEqual(stateCostsOf([first, second]), { "Calendar/Locales": 8900, "Message/Chat": 60000 });
});

test("state costs reject an incomplete partitioned scenario rather than underestimating it", () => {
  assert.throws(() => stateCostsOf([report(state("Calendar/Locales", 4_200, " (part 1/2)"))]), /missing part 2\/2/);
});
