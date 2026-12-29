import assert from "node:assert/strict";
import test from "node:test";
import { paintPlan } from "./story-paint-plan.mjs";

const avatar = "registry/ouro/components/ouro/avatar/avatar.tsx";

test("the story paint plan sweeps every story on a schedule, when the change can't be read, and when the sweep itself changes", () => {
  for (const args of [["schedule", []], ["workflow_dispatch", []], ["pull_request", null], ["pull_request", [avatar, "test/paint/stories.test.tsx"]], ["pull_request", [avatar, "test/check-known.ts"]], ["pull_request", ["test/story-axe.ts"]], ["pull_request", ["test/squircle-command.ts"]]]) {
    const { run, shards, stories } = paintPlan(...args);
    assert.deepEqual([run, JSON.parse(shards).length, stories], [true, 8, ""], JSON.stringify(args));
  }
});

test("the story paint plan sweeps a component's change over the stories that render it, and no others", () => {
  const { run, shards, stories } = paintPlan("pull_request", [avatar]);
  assert.equal(run, true);
  assert.match(shards, /^\["1\/\d+"/);
  assert.ok(stories.split(",").includes("avatar"), stories);
  assert.ok(!stories.split(",").includes("resizable"), stories);
});

test("the story paint plan leaves a change to every component to the daily run, and says so", () => {
  const shared = paintPlan("pull_request", ["app.css"]);
  assert.equal(shared.run, false);
  assert.match(shared.reason, /next daily run judges it/);
  assert.equal(paintPlan("pull_request", ["docs/guides/claims.md"]).run, false);
});
