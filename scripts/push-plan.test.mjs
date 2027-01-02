import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { parse } from "yaml";
import { designPages, pageGlobs, DOCS_SHELL_CANARIES } from "./design-pages.mjs";
import { fewFolders, folded, notOnTheSite, outputsFor, pushPages, pushPlan, SWEEP_ENGINE } from "./push-plan.mjs";
import { scratchDir } from "./scratch.mjs";
import { e2eFiles, shardKeys, sweepFiles } from "./shard.mjs";
import { treeFiles } from "./tree.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const workflowsDir = join(root, ".github/workflows");
const ci = parse(readFileSync(join(workflowsDir, "ci.yml"), "utf8"), { maxAliasCount: -1 });
const canaries = DOCS_SHELL_CANARIES.map(({ page }) => page);
const count = (list) => JSON.parse(list).length;

// ---- What a push asks for ----

test("push plan: a change the plan could not map keeps every job, whatever else it says", () => {
  for (const full of ["true", "", undefined]) assert.deepEqual(pushPlan(["docs/platforms/android.md"], { full, components: [] }), {});
  assert.deepEqual(pushPlan([], { full: "false", components: [] }), {}, "no changed file was found, so nothing is known");
});

test("push plan: a mapped change to few components folds its browser, end-to-end and theme jobs, and sweeps the site in one engine", () => {
  const plan = pushPlan(["registry/ouro/components/ouro/slider/slider.tsx"], { full: "false", components: ["slider"] });
  assert.deepEqual([plan.browser_shards, plan.e2e_shards, plan.sweep_shards, plan.theme_shards].map(count), [folded.browser, folded.e2e, folded.sweeps, folded.themes]);
  assert.equal(plan.browser_shard_count, folded.browser);
  assert.ok(folded.browser < 12 && folded.e2e < 10 && folded.sweeps < 14 && folded.themes < 6, "fewer than the plan's own counts");
  assert.equal(plan.sweep_engine, SWEEP_ENGINE);
  assert.equal(plan.installs, undefined, "the installs run for a component");
});

test("push plan: a mapped change to many components folds only the sweeps, whose work does not grow with them", () => {
  const plan = pushPlan(["registry/ouro/components/ouro/button/button.tsx"], { full: "false", components: readdirSync(join(root, "registry/ouro/components/ouro")).slice(0, 40) });
  assert.ok(40 > fewFolders);
  assert.deepEqual(Object.keys(plan).filter((key) => /shard/.test(key) && key !== "shards"), ["sweep_shards"]);
});

test("push plan: a fold never asks for more browser jobs than the plan itself did", () => {
  const files = ["registry/ouro/components/ouro/slider/slider.tsx"];
  for (const own of [1, folded.browser]) assert.equal(pushPlan(files, { full: "false", components: ["slider"], browserShards: own }).browser_shards, undefined, String(own));
  assert.equal(count(pushPlan(files, { full: "false", components: ["slider"], browserShards: 12 }).browser_shards), folded.browser);
});

test("push plan: a change to the Platforms pages runs no install test, and one file the installs may read brings it back", () => {
  const files = ["docs/platforms/README.md", "docs/platforms/android.md", "scripts/claims-urls.json", "scripts/parity-data/platforms.json", "site/src/platforms/android.tsx"];
  assert.equal(pushPlan(files, { full: "false", components: [] }).installs, "skip");
  for (const other of ["README.md", "docs/guides/installing.md", "package.json", "registry/ouro/theme/ouro-base.css", "a/new/folder.txt"]) assert.equal(pushPlan([...files, other], { full: "false", components: [] }).installs, undefined, other);
});

test("push plan: the command writes nothing for a shared change or a diff it cannot read, so the jobs fall back to every one", () => {
  const run = (args, env) => {
    const out = join(scratchDir("push-plan-"), "out");
    writeFileSync(out, "");
    const { status } = spawnSync(process.execPath, [join(root, "scripts/push-plan.mjs"), ...args], { cwd: root, encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: out, ...env } });
    return { status, text: readFileSync(out, "utf8") };
  };
  assert.deepEqual(run(["HEAD", "HEAD"], { FULL: "true", COMPONENTS: "" }), { status: 0, text: "" });
  assert.equal(run(["no-such-commit", "HEAD"], { FULL: "false", COMPONENTS: "" }).text, "");
  assert.equal(run([], { FULL: "false", COMPONENTS: "" }).text, "");
  assert.equal(outputsFor({ sweep_engine: "chromium", browser_shard_count: 6 }), "sweep_engine=chromium\nbrowser_shard_count=6\n");
});

// ---- Which site pages a push checks ----

test("push pages: a docs page's Markdown checks that page and the canaries, and a platform page's source the voyage pages", () => {
  const android = pushPages(["docs/platforms/android.md", "docs/platforms/README.md"]);
  for (const page of ["/docs/platforms/android/", "/docs/platforms/", ...canaries]) assert.ok(android.includes(page), page);
  assert.ok(!android.includes("/android/"));
  const source = pushPages(["site/src/platforms/android.tsx", "scripts/parity-data/platforms.json"]);
  for (const page of ["/android/", "/", "/hx/"]) assert.ok(source.includes(page), page);
  assert.ok(pushPages(["docs/guides/testing.md"]).includes("/docs/testing/"));
  assert.ok(pushPages(["docs/Button.md"]).includes("/docs/button/"));
});

test("push pages: Markdown the voyage pages also show checks them too", () => {
  for (const path of ["docs/guides/agent-interfaces.md", "docs/guides/model-reviews.md"]) assert.ok(pushPages([path]).includes("/proof/"), path);
});

test("push pages: a component beside the README it regenerates checks what the component alone does", () => {
  const component = "registry/ouro/components/ouro/ouro-screen/ouro-screen.tsx";
  const alone = pageGlobs(designPages([component]));
  assert.ok(alone.length > 0);
  assert.deepEqual(pushPages(["README.md", component]), alone);
});

test("push pages: anything the graph does not map checks every page", () => {
  for (const path of ["site/src/styles.css", "site/src/components/docs-shell.tsx", "site/src/docs/content.ts", "docs/guides/no-such-guide.md", "site/src/platforms/removed.tsx", "site/scripts/prerender.mts", "docs/picture.png", "UPGRADING.md", "registry/ouro/theme/ouro-base.css"]) {
    assert.equal(pushPages([path]), null, path);
    assert.equal(pushPages(["docs/platforms/android.md", path]), null, `${path} beside a mapped file`);
  }
});

test("push pages: no site source or build script reads a file this says the site does not show", () => {
  const sources = ["site/src", "site/scripts"].flatMap((dir) => treeFiles(join(root, dir)).map((file) => join(dir, file))).filter((file) => /\.(ts|tsx|mts|mjs)$/.test(file) && !/\.test\./.test(file));
  assert.ok(sources.length > 100);
  for (const path of notOnTheSite) {
    assert.ok(existsSync(join(root, path)), path);
    // A read, or an import, of the repository's own copy: not a link to another repository's file of that name.
    const reads = new RegExp(`(?:read\\w*\\([^\\n]*|from |import\\()["'\`](?:\\.\\./|@/|\\./)*${path.replaceAll(".", "\\.")}["'\`?]`);
    for (const file of sources) assert.doesNotMatch(readFileSync(join(root, file), "utf8"), reads, `${file} reads ${path}`);
  }
});

// ---- Every kind of job still runs before people get the change ----

/** A GitHub expression over `context`, as Actions reads it: an unset output is an empty string. */
function evaluate(expression, { event, plan, matrix = {} }) {
  const source = String(expression)
    .replace(/^\$\{\{|\}\}$/g, "")
    .replace(/!cancelled\(\)/g, "true")
    .replace(/needs\.plan\.outputs\.(\w+)/g, "(plan.$1 ?? '')")
    .replace(/needs\.[\w-]+\.outputs\.(\w+)/g, "(other.$1 ?? '')")
    .replace(/needs\.[\w-]+\.result/g, "'success'")
    .replace(/github\.event_name/g, "event")
    .replace(/github\.event\.pull_request\.head\.repo\.full_name|github\.repository/g, "'ourostack/ouro-ui'")
    .replace(/github\.head_ref/g, "'feature'")
    .replace(/github\.ref\b/g, "'refs/heads/gh-readonly-queue/main/pr-1'");
  return runInNewContext(source, { event, plan, matrix, other: { count: "1", shards: "[1]" }, fromJSON: JSON.parse, startsWith: (text, start) => text.startsWith(start) });
}

/** How many machines a job asks for: none when its `if:` is false, else one for each combination of its matrix. */
function machines(job, context) {
  if (job.if !== undefined && !evaluate(job.if, context)) return 0;
  const { include, exclude = [], ...keys } = job.strategy?.matrix ?? {};
  assert.equal(include, undefined);
  let rows = [{}];
  for (const [key, value] of Object.entries(keys)) {
    const values = Array.isArray(value) ? value : evaluate(value, context);
    rows = rows.flatMap((row) => values.map((each) => ({ ...row, [key]: each })));
  }
  return rows.filter((row) => !exclude.some((each) => Object.entries(each).every(([key, value]) => row[key] === value))).length;
}

// The plan's own answers for a mapped change that reaches every kind of job, before this step narrows a push.
const mapped = { full: "false", tested: "", components: "slider", rendered: "slider", browser: "true", design: "true", design_matrix: JSON.stringify(Array.from({ length: 28 }, (_, i) => i + 1)), feel_gate: "true", feel_gate_matrix: "[1]", installs: "here", heavy: "here", check_node: "true", quarantined_files: "true", screen_reader: "none", conformance_shards: "[1]", install_shards: "[1]", browser_shards: "[1,2,3,4,5,6,7,8,9,10,11,12]" };
/** The plan job's outputs once the push step has written `push`, read the way ci.yml joins the two. */
const narrowed = (push) => ({ ...mapped, ...Object.fromEntries(Object.entries({ browser_shards: push.browser_shards, installs: push.installs, design_matrix: push.design_matrix, e2e_shards: push.e2e_shards, sweep_shards: push.sweep_shards, sweep_engine: push.sweep_engine, theme_shards: push.theme_shards }).filter(([, value]) => value !== undefined)) });

/** Jobs the merge queue starts none of: each is about a pull request, a release or main, or, as browser-fallback, waits for a job to ask. */
const notInTheQueue = ["yield", "sr-yield", "screen-reader", "fresh-main", "tree-proof", "browser-fallback", "install-prep-vega-full", "install-latest", "install-github"];

test("every kind of job in ci.yml runs in the merge queue, which alone decides what lands", () => {
  const idle = Object.entries(ci.jobs).filter(([, job]) => machines(job, { event: "merge_group", plan: { ...mapped, full: "true" } }) === 0).map(([id]) => id);
  assert.deepEqual(idle.sort(), [...notInTheQueue].sort(), "a kind left out of the queue: nothing else holds it before people get the change");
});

test("a push never leaves out a kind of job the queue does not run, and the kinds it narrows are the ones listed here", () => {
  const docs = narrowed(pushPlan(["docs/platforms/android.md"], { full: "false", components: [] }));
  const component = narrowed(pushPlan(["registry/ouro/components/ouro/slider/slider.tsx"], { full: "false", components: ["slider"] }));
  const fewer = (plan) => Object.keys(ci.jobs).filter((id) => machines(ci.jobs[id], { event: "pull_request", plan }) < machines(ci.jobs[id], { event: "merge_group", plan: mapped })).sort();
  assert.deepEqual(fewer(component), ["browser", "design", "e2e-shard", "sweep-shard", "themes-shard"]);
  assert.deepEqual(fewer(docs), ["browser", "design", "e2e-shard", "install-checks", "install-checks-ouro", "install-checks-vega", "install-current", "install-prep", "install-prep-ouro", "install-prep-vega", "install-shard", "install-upgrade", "sweep-shard", "themes-shard"]);
  for (const id of new Set([...fewer(docs), ...fewer(component)])) assert.ok(machines(ci.jobs[id], { event: "merge_group", plan: mapped }) > 0, `${id} runs nowhere before the change lands`);
});

test("only a pull request's plan is narrowed: the merge queue, main and a shared change get exactly the jobs they had", () => {
  const step = ci.jobs.plan.steps.find(({ id }) => id === "push");
  assert.match(step.if, /^github\.event_name == 'pull_request' && steps\.base\.outputs\.ref != '' && steps\.plan\.outputs\.full == 'false'$/);
  // Each output the step can write is joined to the plan's own by ||, so a step that wrote nothing changes nothing.
  const { outputs } = ci.jobs.plan;
  for (const [output, own] of Object.entries({ browser_shards: "plan.outputs.browser_shards", browser_shard_count: "plan.outputs.browser_shard_count", design_pages: "design-pages.outputs.pages", design_shards: "design-pages.outputs.shards", design_matrix: "design-pages.outputs.matrix", installs: "tiers.outputs.installs" })) {
    assert.equal(outputs[output], `\${{ steps.push.outputs.${output} || steps.${own} }}`);
  }
  for (const output of ["e2e_shards", "sweep_shards", "sweep_engine", "theme_shards"]) assert.equal(outputs[output], `\${{ steps.push.outputs.${output} }}`);
  const plain = { ...mapped };
  for (const [id, pr] of Object.entries({ "e2e-shard": 13, "sweep-shard": 14, "themes-shard": 6, browser: 12 })) for (const event of ["pull_request", "merge_group"]) assert.equal(machines(ci.jobs[id], { event, plan: plain }), pr, `${id} on ${event}`);
  for (const event of ["pull_request", "merge_group"]) assert.equal(machines(ci.jobs.browser, { event, plan: { ...plain, full: "true" } }), 22);
});

// ---- What one engine of the sweeps leaves out ----

test("a one-engine sweep runs every state sweep and that engine's sameness sweep, each once, and the shards without one run every file", () => {
  const all = sweepFiles();
  const one = sweepFiles(root, SWEEP_ENGINE);
  assert.deepEqual(all.filter((file) => !one.includes(file)), all.filter((file) => /sameness-\w+-webkit/.test(file)));
  const shards = count(pushPlan(["docs/platforms/android.md"], { full: "false", components: [] }).sweep_shards);
  const shares = Array.from({ length: shards }, (_, index) => shardKeys(one, { index: index + 1, count: shards }, JSON.parse(readFileSync(join(root, "scripts/shard-timings.json"), "utf8")).e2e));
  assert.deepEqual(shares.flat().sort(), one);
  assert.ok(shares.every((share) => share.length > 0));
  assert.throws(() => sweepFiles(root, "firefox"), /firefox/);
  assert.ok(e2eFiles().length > 0);
  const run = ci.jobs["sweep-shard"].steps.find(({ name }) => name === "Sweep specs").run;
  assert.match(run, /shard\.mjs sweeps "\$SHARD" \$ENGINE\)/);
  assert.match(run, /pnpm test:e2e \$specs \$\{ENGINE:\+--project="site-\$ENGINE"\}/);
  assert.match(readFileSync(join(root, "playwright.config.ts"), "utf8"), new RegExp(`name: "site-${SWEEP_ENGINE}"`));
});

test("a waiver counts as stale only where both engines swept, so a one-engine push never fails on the other engine's waivers", () => {
  const steps = ci.jobs["ci-budget"].steps.filter((step) => /timings-sweeps-|scripts\/waivers\.mjs \.tmp/.test(step.run ?? ""));
  assert.equal(steps.length, 2);
  const ask = (step, plan) => evaluate(step.if.replace("needs.e2e.result", "'success'"), { event: "pull_request", plan });
  for (const step of steps) assert.deepEqual([ask(step, mapped), ask(step, { ...mapped, sweep_engine: SWEEP_ENGINE })], [true, false]);
});

// ---- The small workflows ----

test("a small workflow starts on a push only for the paths its own check names, always runs in the queue, and is no required check", () => {
  const required = JSON.parse(readFileSync(join(root, ".github/required-checks.json"), "utf8"));
  /** Each alternative of the check's pattern, as the workflow filter that matches the same files. */
  const filterOf = (part) => part.replace(/^\^/, "").replace(/\$$/, "").replace(/\\\./g, ".").replace(/\/(?:\.\*)?$/, "/**");
  for (const file of ["ax-xray.yml", "chromium-floor-smoke.yml", "incumbent.yml", "lcd-text-windows.yml"]) {
    const workflow = parse(readFileSync(join(workflowsDir, file), "utf8"));
    const [[id, job]] = Object.entries(workflow.jobs);
    const pattern = job.steps.find((step) => step.id === "impact").run.match(/grep -Eq '([^']+)'/)[1].replace(/^\^\((.*)\)$/, "$1");
    assert.deepEqual([...workflow.on.pull_request.paths].sort(), pattern.split("|").map(filterOf).sort(), file);
    assert.ok(Object.hasOwn(workflow.on, "merge_group") && workflow.on.merge_group === null, `${file} runs in the queue`);
    // GitHub waits for ever for a required check whose workflow a path filter skipped.
    assert.ok(!required.includes(job.name ?? id), `${job.name ?? id} is required`);
  }
  const capture = parse(readFileSync(join(workflowsDir, "feel-critic-capture.yml"), "utf8"));
  assert.deepEqual(capture.on.pull_request.paths, ["registry/ouro/components/ouro/**", "site/src/docs/demos/*.demo.tsx"], "what feel/critic/pr-frames.mjs takes a picture for");
  assert.ok(!required.includes("capture"));
});

test("push pages: a voyage file a demo also loads keeps that demo's page, and Markdown a shared module loads checks every page", () => {
  const scratch = scratchDir("push-pages-graph-");
  const files = {
    "site/src/entry-client.tsx": 'import "./shared"; import "./pages/voyage";',
    "site/src/entry-server.tsx": 'import "./shared"; import "./pages/voyage";',
    "site/src/shared.ts": '',
    "site/src/pages/voyage.tsx": 'import "../voyage/only";',
    "site/src/voyage/only.tsx": '',
    "site/src/docs/demos/leaf.demo.tsx": 'import "../../voyage/only";',
    "docs/leaf.md": '# Leaf',
    "site/src/docs/pages.json": JSON.stringify([{ name: "leaf", markdown: "docs/leaf.md" }]),
    "site/src/docs/catalog.json": '[]',
    "site/src/paths.ts": readFileSync(join(root, "site/src/paths.ts"), "utf8"),
  };
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(scratch, path)), { recursive: true }); writeFileSync(join(scratch, path), text); }
  const shown = pushPages(["site/src/voyage/only.tsx"], scratch);
  assert.ok(shown === null || shown.includes("/docs/leaf/"), String(shown));
  writeFileSync(join(scratch, "site/src/shared.ts"), 'import "../../docs/leaf.md?raw";');
  assert.equal(pushPages(["docs/leaf.md"], scratch), null);
  writeFileSync(join(scratch, "site/src/shared.ts"), '');
  writeFileSync(join(scratch, "site/src/docs/demos/leaf.demo.tsx"), 'import "../../../../docs/leaf.md?raw";');
  assert.equal(pushPages(["docs/leaf.md"], scratch), null, "a demo loads the Markdown");
});
