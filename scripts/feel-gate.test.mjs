import assert from "node:assert/strict";
import { test } from "node:test";
import { engines, feelGatePlan, fullShards, gatedMeasures, outputsFor, shardsFor, storiesPerShard, sweepArgs } from "./feel-gate.mjs";

test("the Feel gate sweeps every story when a change reaches anything shared, its own files included", () => {
  for (const path of [
    "registry/ouro/lib/ouro/touch-target.tsx",
    "registry/ouro/theme/ouro-base.css",
    "feel/layout-stability.ts",
    "feel/stability.mts",
    "scripts/feel-gate.mjs",
    "scripts/test-impact.mjs",
    ".github/workflows/ci.yml",
    "app.css",
    "pnpm-lock.yaml",
  ]) {
    const plan = feelGatePlan(["registry/ouro/components/ouro/resizable/resizable.tsx", path]);
    assert.deepEqual([plan.run, plan.full, plan.stories, plan.shards], [true, true, [], fullShards], path);
    assert.ok(plan.reasons.some((reason) => reason.startsWith(path)), path);
  }
  // Whatever scripts/test-impact.mjs cannot map sweeps everything too, and so does an empty diff.
  assert.equal(feelGatePlan(["scripts/some-other-check.mjs"]).full, true);
  assert.equal(feelGatePlan([]).full, true);
});

test("the Feel gate sweeps a changed component's stories and those of every component that renders it, in the jobs they need", () => {
  const plan = feelGatePlan(["registry/ouro/components/ouro/resizable/resizable-styles.ts"]);
  assert.equal(plan.full, false);
  assert.ok(plan.stories.includes("resizable"));
  assert.ok(plan.stories.includes("time-grid"), "time-grid renders Resizable");
  assert.ok(!plan.stories.includes("button"));
  assert.equal(plan.shards, 1);
  const wide = feelGatePlan(["registry/ouro/components/ouro/button/button.tsx"]);
  assert.equal(wide.full, false);
  assert.ok(wide.shards > 1 && wide.shards <= fullShards, String(wide.shards));
});

test("the Feel gate does not run for a change no story renders", () => {
  for (const path of ["changes/resizable-ring-inside.md", "registry/ouro/components/ouro/resizable/resizable.test.tsx", "docs/guides/claims.md"]) {
    assert.deepEqual([feelGatePlan([path]).run, feelGatePlan([path]).shards], [false, 0], path);
  }
});

test("the Feel gate's jobs pass every gated measure to the sweep, and every story or the planned story files", () => {
  assert.deepEqual(gatedMeasures, ["focusRingDrops"]);
  assert.deepEqual(engines, ["chromium", "webkit"]);
  assert.deepEqual(sweepArgs({ engine: "webkit", shard: "2/3", stories: [], out: "o" }), ["feel/stability.mts", "--engine", "webkit", "--shard", "2/3", "--all", "--gate", "focusRingDrops", "--out", "o"]);
  assert.deepEqual(sweepArgs({ engine: "chromium", shard: "1/1", stories: ["resizable", "time-grid"], out: "o" }).slice(5, 9), ["--story", "resizable", "--story", "time-grid"]);
  assert.throws(() => sweepArgs({ engine: "firefox", shard: "1/1", stories: [], out: "o" }), /--engine must be chromium or webkit/);
  assert.throws(() => sweepArgs({ engine: "webkit", shard: "1/0x", stories: [], out: "o" }), /--shard takes/);
  assert.deepEqual(outputsFor({ run: true, stories: ["resizable", "time-grid"], shards: 2 }), ["run=true", "stories=resizable,time-grid", "shards=2", "matrix=[1,2]"]);
  assert.deepEqual(outputsFor({ run: false, stories: [], shards: 0 }), ["run=false", "stories=", "shards=0", "matrix=[1]"]);
  assert.deepEqual([shardsFor(1), shardsFor(storiesPerShard), shardsFor(storiesPerShard + 1), shardsFor(10_000)], [1, 1, 2, fullShards]);
});
