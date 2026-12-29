import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { onlyReleasePin, paintPlan, sweep } from "./story-paint-plan.mjs";

const avatar = "registry/ouro/components/ouro/avatar/avatar.tsx";

test("the story paint plan sweeps every story on a schedule, when the change can't be read, and when the sweep itself changes", () => {
  for (const args of [["schedule", []], ["workflow_dispatch", []], ["pull_request", null], ["pull_request", [avatar, "test/paint/stories.test.tsx"]], ["pull_request", [avatar, "test/check-known.ts"]], ["pull_request", ["test/story-axe.ts"]], ["pull_request", ["test/squircle-command.ts"]], ...["vitest.config.ts", "package.json", "pnpm-lock.yaml", "test/stories.tsx", "test/slice.ts", "registry/ouro/check/in-page.ts"].map((file) => ["pull_request", [file]])]) {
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

test("the story paint plan sweeps a component's change whatever shared file changes with it, and leaves that file to the daily run", () => {
  const alone = paintPlan("pull_request", [avatar]);
  for (const file of ["registry/ouro/theme/ouro-base.css", "scripts/unlisted.mjs", "test/other.test.ts"]) {
    const both = paintPlan("pull_request", [avatar, file]);
    assert.deepEqual([both.run, both.stories, both.shards], [true, alone.stories, alone.shards], file);
    assert.match(both.reason, /the next daily run judges that/, file);
  }
  assert.equal(paintPlan("pull_request", ["app.css", "docs/guides/claims.md"]).run, false);
});

test("the story paint plan names each file of the repository that the sweep's test loads as part of the sweep", () => {
  const files = ["test/paint/stories.test.tsx", "test/story-axe.ts", "test/stories.tsx", "test/slice.ts"];
  const loaded = files.flatMap((file) => [...readFileSync(new URL(`../${file}`, import.meta.url), "utf8").matchAll(/from "(\.{1,2}\/[^"]+|@\/registry\/ouro\/check\/[^"]+)"/g)]
    .map(([, path]) => path.startsWith("@/") ? `${path.slice(2)}.ts` : new URL(path, `file:///${file}`).pathname.slice(1)));
  assert.ok(loaded.length > 6, loaded.join(", "));
  assert.deepEqual(loaded.filter((file) => !sweep.test(file)), []);
});

test("a package.json that moves only the docs' release is no change to the sweep, and any other line is one", () => {
  const pin = '--- a/package.json\n+++ b/package.json\n@@ -14 +14 @@\n-    "latestRelease": "v1.3.1"\n+    "latestRelease": "v1.3.2"\n';
  assert.equal(onlyReleasePin(pin), true);
  assert.equal(onlyReleasePin(`${pin}@@ -20 +20 @@\n-    "vitest": "4.0.0"\n+    "vitest": "4.1.0"\n`), false);
  assert.equal(onlyReleasePin(""), false);
});
