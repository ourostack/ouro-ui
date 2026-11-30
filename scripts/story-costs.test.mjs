import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { scratchDir } from "./scratch.mjs";
import { costsOf, storyTimings } from "./story-costs.mjs";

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
