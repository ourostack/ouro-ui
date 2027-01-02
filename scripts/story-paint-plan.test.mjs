import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { URL } from "node:url";
import { withRelease } from "./latest-release.mjs";
import { onlyReleasePin, paintPlan, sweep } from "./story-paint-plan.mjs";

const avatar = "registry/ouro/components/ouro/avatar/avatar.tsx";

test("the story paint plan sweeps every story on a schedule, when the change can't be read, and when the sweep itself changes", () => {
  for (const args of [["schedule", []], ["workflow_dispatch", []], ["pull_request", null], ["pull_request", [avatar, "test/paint/stories.test.tsx"]], ["pull_request", [avatar, "test/check-known.ts"]], ["pull_request", ["test/story-axe.ts"]], ["pull_request", ["test/squircle-command.ts"]], ...["vitest.config.ts", "package.json", "pnpm-lock.yaml", "test/stories.tsx", "test/slice.ts", "registry/ouro/check/in-page.ts", "registry/ouro/lib/ouro/testing/commands.ts", "scripts/test-impact.mjs"].map((file) => ["pull_request", [file]])]) {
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
  assert.match(shared.reason, /next daily run judges that/);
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

// Files the sweep's test, its config or its plan loads that a change to doesn't need every story for, and why.
const elsewhere = [
  // What is swept: a component's change sweeps its stories, and what they share waits for the daily run.
  /^registry\/ouro\/(components\/ouro\/.+|lib\/ouro\/[^/]+)$/,
  // vitest.config.ts loads these for every project: reports, shards, coverage and timing. None changes what a page shows.
  /^scripts\/(control-matrix|motion-reporter|vitest-shards|shared-instrumenter|headroom-reporter|stall-reporter|quarantine-reporter|unused-controls-reporter)\.mts$/,
  /^(scripts\/quarantined-files\.mjs|test\/warm-stories\.ts|site\/scripts\/proof\.mts)$/,
  // How long each story takes, which only says how the stories are dealt out to the slices.
  /^test\/story-costs\.json$/,
  // Other projects' commands, which the paint project doesn't get.
  /^test\/(conformance\/commands|behaviour-command)\.ts$/,
  // Read by scripts/test-impact.mjs for CI's own jobs: which paths run which job.
  /^scripts\/ci-paths\.mjs$/,
];

test("the story paint plan names each file the sweep loads, however it imports it, or says why a change to it isn't swept", () => {
  const at = (file) => new URL(`../${file}`, import.meta.url);
  const loaded = new Set();
  const queue = ["test/paint/stories.test.tsx", "vitest.config.ts", "scripts/story-paint-plan.mjs", "registry/ouro/lib/ouro/testing/setup.ts"];
  assert.match(readFileSync(at("vitest.config.ts"), "utf8"), /name: "paint",\n.*\n\s*setupFiles: \[css, "\.\/registry\/ouro\/lib\/ouro\/testing\/setup\.ts"\]/);
  while (queue.length > 0) {
    const file = queue.shift();
    if (loaded.has(file)) continue;
    loaded.add(file);
    if (elsewhere.some((pattern) => pattern.test(file))) continue;
    if (file.endsWith(".json")) continue;
    // Any import, export or import() of a repository file, in whatever form, leaving out what is only a type.
    const source = readFileSync(at(file), "utf8").replace(/^(?:import|export) type\b[^;]*;/gm, "").replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, "");
    assert.doesNotMatch(source, /\bimport\((?!\s*["'])/, `${file} imports a path this test can't read`);
    for (const [, path] of source.matchAll(/\b(?:from|import)\s*\(?\s*["']((?:\.{1,2}|@)\/[^"']+)["']/g)) {
      const base = path.startsWith("@/") ? path.slice(2) : posix.join(posix.dirname(file), path);
      const found = [base, `${base}.ts`, `${base}.tsx`].find((candidate) => existsSync(at(candidate)));
      assert.ok(found, `${file} imports ${path}`);
      queue.push(found);
    }
  }
  for (const file of ["commands", "setup", "act", "axe"]) assert.ok(loaded.has(`registry/ouro/lib/ouro/testing/${file}.ts`), file);
  for (const file of ["scripts/ts71.mts", "scripts/tree.mjs", "test/story-costs.json"]) assert.ok(loaded.has(file), file);
  assert.deepEqual([...loaded].filter((file) => !sweep.test(file) && !elsewhere.some((pattern) => pattern.test(file))), []);
  assert.deepEqual([...loaded].filter((file) => sweep.test(file) && elsewhere.some((pattern) => pattern.test(file))), []);
  assert.equal(sweep.test("registry/ouro/lib/ouro/testing/commands.test.ts"), false);
});

test("a package.json that moves only the docs' release is no change to the sweep, and any other change to it is one", () => {
  const before = readFileSync(new URL("../package.json", import.meta.url), "utf8");
  // As the docs pin writes it: the release's field, and any tag in the text.
  const release = JSON.parse(before).ouro.latestRelease;
  const pin = withRelease(before, "v99.0.1").replace(`"latestRelease": "${release}"`, '"latestRelease": "v99.0.1"');
  assert.equal(JSON.parse(pin).ouro.latestRelease, "v99.0.1");
  assert.equal(onlyReleasePin(before, pin), true);
  for (const [from, to] of [["React components", "Vue components"], ['"dependencies": {', '"dependencies": {\n    "left-pad": "1.0.0",'], ['"scripts": {', '"scripts": {\n    "extra": "true",']]) {
    const more = pin.replace(from, to);
    assert.notEqual(more, pin, from);
    assert.equal(onlyReleasePin(before, more), false, from);
  }
  for (const [one, other] of [["", pin], [before, ""], [undefined, pin]]) assert.equal(onlyReleasePin(one, other), false);
});
