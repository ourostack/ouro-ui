import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readTimings } from "./shard.mjs";
import { SUBSET_MAX_WORKERS, SUBSET_WATCHDOG_BUDGET_MS, coverageRuns, formsSet, runKey, runsTouching, sets, shardRuns, subset, vitestArgs, vitestEnv } from "./subset-coverage.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const registry = JSON.parse(readFileSync(join(root, "registry.json"), "utf8"));

const stub = {
  items: [
    { name: "a", registryDependencies: ["ourostack/ouro-ui/lib-x"], files: [{ path: "registry/ouro/components/ouro/a/a.tsx" }] },
    { name: "a-tests", registryDependencies: ["ourostack/ouro-ui/a#v1.0.0", "ourostack/ouro-ui/lib-x-tests", "ourostack/ouro-ui/ouro-testing"], files: [{ path: "registry/ouro/components/ouro/a/a.test.tsx" }, { path: "registry/ouro/components/ouro/a/a.stories.tsx" }, { path: "registry/ouro/e2e/ouro/a.spec.ts" }] },
    { name: "lib-x", files: [{ path: "registry/ouro/lib/ouro/x.ts" }] },
    { name: "lib-x-tests", registryDependencies: ["ourostack/ouro-ui/lib-x"], files: [{ path: "registry/ouro/lib/ouro/x.test.ts" }] },
    { name: "lib-y", files: [{ path: "registry/ouro/lib/ouro/y.ts" }] },
    { name: "ouro-testing", files: [{ path: "registry/ouro/lib/ouro/testing/vitest.ts" }, { path: "registry/ouro/lib/ouro/testing/commands.test.ts" }] },
  ],
};

test("subset is what the CLI installs for <name>-tests: its closure, split into runtime and test files", () => {
  assert.deepEqual(subset(stub, ["a"]), {
    items: ["a", "a-tests", "lib-x", "lib-x-tests", "ouro-testing"],
    runtime: ["registry/ouro/components/ouro/a/a.tsx", "registry/ouro/lib/ouro/x.ts"],
    tests: ["registry/ouro/components/ouro/a/a.test.tsx", "registry/ouro/lib/ouro/testing/commands.test.ts", "registry/ouro/lib/ouro/x.test.ts"],
  });
  assert.throws(() => subset(stub, ["nope"]), /no nope-tests item/);
});

test("CI checks the button, the dialog, the sheet and the forms set, each alone and together", () => {
  assert.deepEqual(sets.slice(0, 3), [["button"], ["dialog"], ["sheet"]]);
  assert.deepEqual(sets[3], formsSet);
  assert.deepEqual(sets[4], ["button", "dialog", "sheet", ...formsSet]);
  for (const name of sets[4]) assert.ok(registry.items.some((item) => item.name === `${name}-tests`), `${name}-tests`);
});

test("installing the button with its tests brings only the helpers it imports, each with the tests that cover it", () => {
  const { runtime, tests } = subset(registry, ["button"]);
  // The helpers the first app excluded from coverage by hand: none arrives with the button.
  for (const stem of ["toast", "stretched-link"]) assert.ok(!runtime.includes(`registry/ouro/lib/ouro/${stem}.ts`), stem);
  assert.ok(runtime.includes("registry/ouro/components/ouro/button/button.tsx"));
  assert.ok(tests.includes("registry/ouro/components/ouro/button/button.test.tsx"));
  // Every installed helper that has a test file has it installed too.
  for (const path of runtime.filter((file) => file.includes("/lib/ouro/"))) {
    const stem = path.replace(/\.tsx?$/, "");
    const own = registry.items.flatMap((item) => item.files ?? []).map((file) => file.path).filter((file) => file.startsWith(`${stem}.`) && /\.test\.tsx?$/.test(file));
    for (const file of own) assert.ok(tests.includes(file), `${file} is not installed with ${path}`);
  }
});

test("the runs hold every set's install to what it would take alone: each test once, each file measured with only its set's tests", () => {
  const runs = coverageRuns(registry);
  assert.deepEqual(runs.flatMap((run) => run.sets).map(String).sort(), sets.map(String).sort());
  for (const set of sets) {
    const install = subset(registry, set);
    // The runs wholly inside this install: each file in one of them, measured by tests this install brings.
    const inside = runs.filter((run) => [...run.runtime, ...run.tests].every((path) => install.runtime.includes(path) || install.tests.includes(path)));
    assert.deepEqual([...new Set(inside.flatMap((run) => run.runtime))].sort(), install.runtime, String(set));
    assert.deepEqual([...new Set(inside.flatMap((run) => run.tests))].sort(), install.tests, String(set));
  }
  const ran = runs.flatMap((run) => run.tests);
  assert.equal(new Set(ran).size, ran.length, "a test file runs twice");
});

test("sets with the same install share a run, a larger install runs only the rest, and sets that only overlap each run whole", () => {
  const item = (name, deps = []) => [
    { name, files: [{ path: `${name}.ts` }] },
    { name: `${name}-tests`, registryDependencies: [name, ...deps.flatMap((dep) => [dep, `${dep}-tests`])], files: [{ path: `${name}.test.ts` }] },
  ];
  const made = { items: [...item("a"), ...item("b"), ...item("big", ["a"]), { name: "alias-tests", registryDependencies: ["a-tests"] }, { name: "untested", files: [{ path: "untested.ts" }] }, { name: "gap-tests", registryDependencies: ["a-tests", "untested"] }] };
  const plan = (chosen) => coverageRuns(made, chosen).map(({ sets: proven, runtime, tests }) => [proven.map(String), runtime, tests]);
  assert.deepEqual(plan([["a"], ["alias"], ["big"]]), [[["a", "alias"], ["a.ts"], ["a.test.ts"]], [["big"], ["big.ts"], ["big.test.ts"]]]);
  assert.deepEqual(plan([["a", "b"], ["big"]]), [[["a,b"], ["a.ts", "b.ts"], ["a.test.ts", "b.test.ts"]], [["big"], ["a.ts", "big.ts"], ["a.test.ts", "big.test.ts"]]]);
  // A file no test came with still fails its set: the run keeps the whole install rather than lose its tests.
  assert.deepEqual(plan([["a"], ["gap"]])[1], [["gap"], ["a.ts", "untested.ts"], ["a.test.ts"]]);
});

test("a pull request's reduced run makes only the runs whose install has a selected component", () => {
  const runs = coverageRuns(registry);
  const proven = (items) => runsTouching(runs, items).flatMap((run) => run.sets);
  assert.deepEqual(proven(["checkbox-group"]), [formsSet, sets[4]]);
  assert.deepEqual(proven(["radio-group"]), sets);
  assert.ok(proven(["dialog"]).some((set) => set.length === 1 && set[0] === "dialog"));
  assert.ok(!proven(["dialog"]).includes(formsSet) || subset(registry, formsSet).items.includes("dialog"));
  assert.deepEqual(proven(["chart"]), []);
  assert.deepEqual(proven([]), []);
});

test("CI's subsets jobs share the runs out: each run in exactly one shard, whatever the count, and every shard has one", () => {
  const runs = coverageRuns(registry);
  for (const times of [undefined, {}]) {
    for (const count of [1, 2, 5, 6, 8]) {
      const shards = Array.from({ length: count }, (_, position) => shardRuns(runs, { index: position + 1, count }, times));
      assert.deepEqual(shards.flat().map(runKey).sort(), runs.map(runKey).sort(), `${count} shards`);
    }
  }
  const jobs = Number(/^ {4}name: subsets \(\$\{\{ matrix\.shard \}\}\/(\d+)\)$/m.exec(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8"))[1]);
  assert.equal(jobs, runs.length, "CI needs one subsets job for each run");
  assert.deepEqual(Object.keys(readTimings("subset")).sort(), runs.map(runKey).sort());
});

test("subset coverage caps browser workers in sharded/CI runs and attaches StallReporter in CI (#4739)", () => {
  const local = vitestArgs(["registry/a.tsx"], ["registry/a.test.tsx"], { root: "/repo", ci: false, shard: null });
  assert.ok(!local.includes(`--maxWorkers=${SUBSET_MAX_WORKERS}`), "local unsharded runs keep Vitest defaults");
  assert.ok(!local.some((arg) => arg.includes("stall-reporter-default.mts")), "local unsharded runs omit StallReporter");

  const sharded = vitestArgs(["registry/a.tsx"], ["registry/a.test.tsx"], { root: "/repo", ci: false, shard: { index: 2, count: 5 } });
  assert.ok(sharded.includes(`--maxWorkers=${SUBSET_MAX_WORKERS}`), "sharded runs cap browser workers");
  assert.ok(!sharded.some((arg) => arg.includes("stall-reporter-default.mts")), "non-CI sharded runs omit StallReporter");

  const ci = vitestArgs(["registry/a.tsx"], ["registry/a.test.tsx"], { root: "/repo", ci: true, shard: { index: 2, count: 5 } });
  assert.ok(ci.includes(`--maxWorkers=${SUBSET_MAX_WORKERS}`), "CI runs cap browser workers");
  assert.ok(ci.includes("--reporter=default"));
  assert.ok(ci.includes("--reporter=/repo/scripts/stall-reporter-default.mts"));
});

test("subset coverage tightens OURO_CI_STEP_BUDGET_MS to the remaining watchdog ceiling (#4739)", () => {
  const plain = { PATH: "/usr/bin" };
  assert.equal(vitestEnv(plain, 0), plain);

  const ciDefault = vitestEnv({ CI: "true" }, 10_000);
  assert.equal(ciDefault.OURO_CI_STEP_BUDGET_MS, String(SUBSET_WATCHDOG_BUDGET_MS - 10_000));

  const watched = vitestEnv({ CI: "true", OURO_WATCHDOG_SECONDS: "300" }, 5_000);
  assert.equal(watched.OURO_CI_STEP_BUDGET_MS, "295000");

  const tighterExplicit = vitestEnv({ CI: "true", OURO_WATCHDOG_SECONDS: "660", OURO_CI_STEP_BUDGET_MS: "200000" }, 50_000);
  assert.equal(tighterExplicit.OURO_CI_STEP_BUDGET_MS, "150000");

  const floored = vitestEnv({ CI: "true", OURO_WATCHDOG_SECONDS: "10" }, 20_000);
  assert.equal(floored.OURO_CI_STEP_BUDGET_MS, "1");
});
