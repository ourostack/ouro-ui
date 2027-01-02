import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, realpathSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { classify, scoped } from "./ci-paths.mjs";
import { relevance, targets } from "./ci-relevance.mjs";
import { feelGatePlan } from "./feel-gate.mjs";
import { scratchDir } from "./scratch.mjs";
import { testImpact } from "./test-impact.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const runs = (target, files) => relevance(target, files).run;

test("the browser shards skip a change to change fragments, Node script tests, end-to-end specs, baselines and other workflows", () => {
  const files = [
    "changes/dialog.md",
    "AGENTS.md",
    "flows/sign-in.yml",
    "feel/probe/README.md",
    "scripts/source-rules.test.mjs",
    "scripts/agent-usability/runs/2026-10-15/results.md",
    "site/e2e/stage.spec.ts",
    "registry/ouro/e2e/ouro/dialog.spec.ts",
    "registry/ouro/e2e/screen-reader/dialog.sr.spec.ts",
    "test/__screenshots__/screenshots.visual.test.tsx/dialog-open-linux.png",
    ".github/workflows/screens.yml",
    ".github/quarantine.json",
  ];
  for (const path of files) assert.equal(runs("browser", [path]), false, path);
  const { reasons } = relevance("browser", files);
  assert.equal(reasons.length, files.length);
  assert.equal(reasons[0], "changes/dialog.md: a change fragment, which only scripts/changes.mjs reads, which the browser shards do not read");
});

test("the browser shards run for anything they may read, for a path nobody listed, and for an empty diff", () => {
  for (const path of [
    ".github/workflows/ci.yml",
    "feel/probe/probe.ts",
    "scripts/ci-relevance.mjs",
    "scripts/source-rules.mjs",
    "scripts/vitest-shards.mts",
    "feel/checks/chrome/index.ts",
    "feel/checks/chrome/known.ts",
    "feel/probe/chrome/label-grouping.ts",
    "feel/fixture/chrome-fixtures.tsx",
    "site/e2e/voyage-presets.spec.ts",
    "site/e2e/toasts.ts",
    "site/src/pages/docs.tsx",
    "docs/decisions/2026-10-30-ouro-ax/evidence/xray-adopter-main.json",
    "docs/guides/testing.md",
    "README.md",
    "UPGRADING.md",
    "registry/ouro/components/ouro/dialog/dialog.test.tsx",
    "test/stories.tsx",
    "vitest.config.ts",
    "package.json",
    "a-new-folder/file.ts",
  ]) {
    assert.equal(runs("browser", [path]), true, path);
  }
  assert.equal(runs("browser", ["changes/dialog.md", "registry/ouro/lib/ouro/cn.ts"]), true, "one file they read runs them");
  assert.deepEqual(relevance("browser", []), { run: true, reasons: ["no changed file was found, so nothing can be ruled out"] });
});

test("Screens skips a change to tests, stories, specs, the test kit and setup, and other workflows", () => {
  const files = [
    "registry/ouro/components/ouro/dialog/dialog.test.tsx",
    "registry/ouro/components/ouro/dialog/dialog.touch.test.tsx",
    "registry/ouro/components/ouro/dialog/dialog.test-d.ts",
    "registry/ouro/components/ouro/dialog/dialog.stories.tsx",
    "registry/ouro/e2e/ouro/dialog.spec.ts",
    "registry/ouro/lib/ouro/testing/motion.ts",
    "site/e2e/stage.spec.ts",
    "site/e2e/toasts.ts",
    "site/test/toast-watch.test.tsx",
    "site/src/site.test.tsx",
    "feel/fixture/cases/history-prepend.tsx",
    "scripts/workflows.test.mjs",
    "test/stories.tsx",
    "test/__screenshots__/screenshots.visual.test.tsx/dialog-open-linux.png",
    "stories/reference/sheet-feel.stories.tsx",
    ".storybook/main.ts",
    ".github/workflows/ci.yml",
    "changes/dialog.md",
    "AGENTS.md",
  ];
  for (const path of files) assert.equal(runs("screens", [path]), false, path);
});

test("Screens runs for what the site build and Ouro check read, for a path nobody listed, and for an empty diff", () => {
  for (const path of [
    "registry/ouro/components/ouro/dialog/dialog.tsx",
    "registry/ouro/lib/ouro/cn.ts",
    "registry/ouro/lib/ouro/testing/vitest.ts",
    "registry/ouro/lib/ouro/testing/axe-version.ts",
    "registry/ouro/e2e/ouro-fixtures.ts",
    "registry/ouro/check/check.ts",
    "registry/ouro/theme/ouro-base.css",
    "feel/probe/chrome/index.ts",
    "site/e2e/voyage-presets.spec.ts",
    "site/src/voyage/home.tsx",
    "feel/probe/inspection.ts",
    "docs/Dialog.md",
    "docs/guides/testing.md",
    "scripts/gen-docs.mts",
    "scripts/source-rules.mjs",
    "scripts/agent-usability/runs/2026-10-15/results.md",
    "vitest.config.ts",
    "README.md",
    ".github/workflows/screens.yml",
    ".github/actions/check/action.yml",
    ".github/ouro-check.json",
    "pnpm-lock.yaml",
    "a-new-folder/file.ts",
  ]) {
    assert.equal(runs("screens", [path]), true, path);
  }
  assert.equal(runs("screens", []), true);
});

/**
 * The literal paths a file names, as repository paths: relative ones from its folder, `@/` ones
 * from the root, and bare ones as they are; a glob's wildcards stand for one name.
 */
function namedPaths(file, text) {
  const paths = [];
  for (const [, literal] of text.matchAll(/["'`]([\w@.*/-]+\/[\w@.*/-]+)["'`]/g)) {
    const path = literal.startsWith(".") ? posix.join(posix.dirname(file), literal) : literal.startsWith("@/") ? literal.slice(2) : literal;
    paths.push({ literal, path: path.replaceAll("**/", "").replaceAll("*", "x") });
  }
  return paths;
}

/**
 * The paths a reader names that its target's list says it never reads, and why that is sound:
 * a claim's source or check is read by the claims check, not by the site or the tests.
 */
const namedButUnread = {
  check: {
    "scripts/check/check-command.test.mts docs/**": "a page glob the test parses, not a file",
    "scripts/check/check-repository.test.mts docs/mcp.md": "a file of the repository the test makes up in memory or in its own scratch folder",
    "scripts/check/check-repository.test.mts docs/walks": "a file of the repository the test makes up in memory or in its own scratch folder",
    "scripts/check/check-repository.test.mts docs/walks/home.png": "a file of the repository the test makes up in memory or in its own scratch folder",
    "scripts/check/check-repository.test.mts site/index.html": "a file of the repository the test makes up in memory or in its own scratch folder",
    "scripts/check/check-repository.test.mts src/cli.test.ts": "a file of the repository the test makes up in memory or in its own scratch folder",
    "scripts/check/check-repository.test.mts src/mcp.test.ts": "a file of the repository the test makes up in memory or in its own scratch folder",
    "scripts/check/check-repository.test.mts test/fixture/ouro-check.json": "a file of the repository the test makes up in memory or in its own scratch folder",
    "scripts/check/check-repository.test.mts test/fixture/package.json": "a file of the repository the test makes up in memory or in its own scratch folder",
    "scripts/check/check-rules.test.mts docs/**": "a page glob the test parses, not a file",
    "scripts/check/check-rules.test.mts docs/Old/index.html": "a page the test writes into its own scratch site",
    "scripts/check/check-rules.test.mts docs/a.css": "a file the test writes into its own scratch site",
    "scripts/check/check-rules.test.mts docs/deep/x.html": "a page the test writes into its own scratch site",
    "scripts/check/check-rules.test.mts docs/index.html": "a page the test writes into its own scratch site",
  },
  installs: {},
  "install-current": {
    "scripts/current/owed.mjs ../../site/src/apple/feel-checks.json": "Ouro Feel's catalog, which only the daily Owed run (owed-sweep.yml) loads; the install test never runs owed.mjs",
    "scripts/current/pins.mjs plugins/desk": "a folder in ourostack/desk, read over the API, not one of this repository",
  },
  heavy: {},
  browser: {
    "registry/ouro/lib/ouro/claims.test.ts scripts/agent-usability/runs/2026-10-15/results.md": "a claim source the test parses as text",
    "site/src/voyage/stage/copy.ts site/e2e/stage.spec.ts": "a claim's source and check, read by the claims check",
    "site/src/copy.ts site/e2e/stage.spec.ts": "a claim's source and check, read by the claims check",
    ...Object.fromEntries(
      ["chapter-one", "chapter-three", "chapter-two", "stage"].map((spec) => [`site/scripts/stage-census.mts site/e2e/${spec}.spec.ts`, "the control census, which only its Node test runs"]),
    ),
    "test/screenshots.visual.test.tsx ./__screenshots__/screenshots.visual.test.tsx/*-linux.png": "the visual project, which runs only with CI_VISUAL=1, in the visual job",
  },
  screens: {
    "site/probes/route-profile.spec.ts ../e2e/looks": "an on-demand probe that no CI tier runs",
    "site/scripts/family-drift.mjs site/scripts/brand.test.mjs": "the canonical drift check, which the family policy test reads but the site build does not",
    "site/scripts/family-drift.mjs site/scripts/family-drift.test.mjs": "the family policy regression test, which the site build does not run",
    ...Object.fromEntries(
      ["registry/ouro/e2e/ouro/", "registry/ouro/e2e/screen-reader/", "registry/ouro/lib/ouro/testing/"].map((path) => [
        `scripts/registry.mts ${path}`,
        "which item ships a test file, in registry.json's -tests items, whose files no page shows",
      ]),
    ),
    "scripts/repo-only.mjs registry/ouro/e2e/storybook.spec.ts": "a Storybook regression spec for this repository, which no item ships and no page shows",
    ...Object.fromEntries(
      ["registry/ouro/theme/theme.test.tsx", "registry/ouro/theme/round-parts.test.tsx", "registry/ouro/theme/control-shape.test.tsx", "registry/ouro/theme/corner-bridge-layer.test.tsx", "registry/ouro/theme/hover-tokens.test.tsx", "registry/ouro/theme/squircle-hosts.test.tsx", "registry/ouro/theme/plain-classes.touch.test.tsx", "registry/ouro/theme/focus-ring-scope.test.tsx"].map((path) => [
        `scripts/repo-only.mjs ${path}`,
        "a test of this repository's own theme, listed because no item ships it and no page shows it",
      ]),
    ),
    "scripts/registry.mts registry/ouro/e2e/mcp-app-host/": "the repository-only specs, which no item ships and no page shows",
    "scripts/registry.mts registry/ouro/e2e/probes/": "the repository-only probes, which no item ships and no page shows",
    "scripts/registry.mts feel/probe/probe.ts": "the source of the ouro-feel-probe item's script, which no page shows",
    "scripts/registry.mts feel/layout-stability.ts": "the source of the ouro-feel-probe item's script, which no page shows",
    "scripts/registry.mts feel/transition-check.ts": "the source of the ouro-feel-probe item's script, which no page shows",
    "scripts/registry.mts feel/overlaps.ts": "the source of the ouro-feel-probe item's script, which no page shows",
    "scripts/registry.mts feel/move-context.ts": "the source of the ouro-feel-probe item's script, which no page shows",
    "scripts/registry.mts feel/probe/hard-cut.ts": "the source of the ouro-feel-probe item's script, which no page shows",
    "scripts/registry.mts feel/probe/motion.ts": "the source of the ouro-feel-probe item's script, which no page shows",
    ...Object.fromEntries(
      ["chapter-one", "chapter-three", "chapter-two", "stage"].map((spec) => [`site/scripts/stage-census.mts site/e2e/${spec}.spec.ts`, "the control census, which only its Node test runs, not the site build"]),
    ),
    "site/src/pages/docs.tsx site/src/site.test.tsx": "a claim's source and check, read by the claims check",
    "site/src/storybook.ts site/src/site.test.tsx": "a claim's source and check, read by the claims check",
    "site/src/routes.ts site/src/site.test.tsx": "a claim's source and check, read by the claims check",
    "site/src/routes.ts test/stories.test.tsx": "a claim's source and check, read by the claims check",
    "site/src/voyage/stage/copy.ts site/e2e/stage.spec.ts": "a claim's source and check, read by the claims check",
    "site/src/copy.ts site/e2e/stage.spec.ts": "a claim's source and check, read by the claims check",
    "site/src/docs/agent-prompt.ts test/install-fixture/package.json": "a claim's source and check, read by the claims check",
    "site/src/pages/docs.tsx test/install-fixture/package.json": "a claim's source and check, read by the claims check",
    "site/src/voyage/home-reference.tsx test/install-fixture/package.json": "a claim's source and check, read by the claims check",
  },
};

test("no reader of a target names a path its list says that target never reads, unless the exception says why", () => {
  const tracked = spawnSync("git", ["ls-files"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).stdout.split("\n").filter(Boolean);
  for (const [target, { readers, unread }] of Object.entries(targets)) {
    const found = new Set();
    for (const file of tracked.filter((path) => readers.some((reader) => reader.test(path)) && !unread.some(([pattern]) => pattern.test(path)))) {
      for (const { literal, path } of namedPaths(file, readFileSync(join(root, file), "utf8"))) {
        if (unread.some(([pattern]) => pattern.test(path))) found.add(`${file} ${literal}`);
      }
    }
    assert.deepEqual([...found].sort(), Object.keys(namedButUnread[target]).sort(), `${target}: a reader names a path the list skips; take it off the list, or say in namedButUnread why it is not read`);
  }
});

test("the command writes run=false only when it read the diff and every file is unread, and run=true on any failure", () => {
  const dir = scratchDir("ci-relevance-");
  const run = (args) => {
    const output = join(dir, `output-${Math.random()}`);
    const result = spawnSync(process.execPath, [join(root, "scripts/ci-relevance.mjs"), ...args], { cwd: root, encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: output } });
    return { status: result.status, out: result.stdout + result.stderr, output: readFileSync(output, "utf8") };
  };
  const empty = run(["browser", "HEAD", "HEAD"]);
  assert.equal(empty.status, 0);
  assert.equal(empty.output, "run=true\n");
  const unreadable = run(["screens", "no-such-commit", "HEAD"]);
  assert.equal(unreadable.status, 0);
  assert.equal(unreadable.output, "run=true\n");
  assert.match(unreadable.out, /^git diff no-such-commit HEAD failed, so Screens run/);
  const unknown = run(["storybook", "HEAD^", "HEAD"]);
  assert.equal(unknown.status, 1);
  assert.equal(unknown.output, "run=true\n");
  assert.match(unknown.out, /^\[ouro-ui\] ci-relevance: unknown target or missing commits \(storybook HEAD\^ HEAD\)\. Fix: node scripts\/ci-relevance\.mjs <installs\|install-current\|heavy\|browser\|screens\|check> <base> <head>\.$/m);
});

test("the install test and the heavy tier run for every risky path, and skip only prose, fragments and script tests", () => {
  const sharedRisky = [
    "registry/ouro/components/ouro/button/button.tsx",
    "registry/ouro/theme/ouro-base.css",
    "package.json",
    "pnpm-lock.yaml",
    "scripts/install-test.sh",
    "scripts/registry.mts",
    ".github/workflows/ci.yml",
    "docs/button.md",
    "README.md",
    "some/unmapped/file.txt",
    "playwright.config.ts",
    "vitest.config.ts",
    "tsconfig.json",
    "app.css",
    ".github/ouro-check.json",
    "registry/ouro/e2e/ouro/button.spec.ts",
    "site/llms.txt",
    "site/public/css/ouro-base.css",
  ];
  const siteOnly = ["site/src/styles.css", "site/src/voyage/hero.tsx", "site/e2e/looks.ts", "site/vite.config.ts"];
  for (const target of ["installs", "install-current", "heavy"]) {
    for (const file of sharedRisky) assert.equal(runs(target, [file]), true, `${target} must run for ${file}`);
    assert.equal(runs(target, ["changes/x.md", sharedRisky[0]]), true, `${target} runs when any file is risky`);
    assert.equal(runs(target, []), true, `${target} runs on an empty diff`);
    assert.equal(runs(target, ["changes/x.md", "AGENTS.md", "scripts/ci-budget.test.mjs", ".github/workflows/pages.yml"]), false, `${target} skips a quiet change`);
    assert.equal(runs(target, ["ceiling-raises/5905-site-menu.md", "scripts/layout-animation-allowed.json"]), false, `${target} skips a ceiling raise and the layout-animation allowances`);
  }
  for (const file of siteOnly) {
    assert.equal(runs("heavy", [file]), true, `heavy must run for ${file}`);
    assert.equal(runs("installs", [file]), false, `installs skips site file ${file}`);
    assert.equal(runs("install-current", [file]), false, `install-current skips site file ${file}`);
  }
  assert.equal(runs("install-current", [".agents/skills/ouro-hx/SKILL.md"]), true, "install-current runs for agent skills that Ouro Current copies");
  assert.equal(runs("installs", [".agents/skills/ouro-hx/SKILL.md"]), false);
});

test("every file under scripts/, test/ and .github/ is scoped to the tiers it reaches or explicitly runs everything", () => {
  const files = spawnSync("git", ["ls-files", "-z", "scripts", "test", ".github", "evidence"], { cwd: root, encoding: "utf8" }).stdout.split("\0").filter(Boolean);
  assert.ok(files.length > 100);
  assert.deepEqual(files.filter((path) => !classify(path)), [], "put each new file in scoped or runsAll in scripts/ci-paths.mjs");
  for (const rule of scoped) assert.ok(files.some((path) => rule.pattern.test(path)), `${rule.pattern} matches no file`);
});

test("the subset watchdog budget runs the same CI tiers as subset coverage", () => {
  const helper = "scripts/subset-watchdog-budget.mjs";
  assert.deepEqual(classify(helper), { scope: "all" });
  for (const target of Object.keys(targets)) {
    assert.equal(runs(target, [helper]), runs(target, ["scripts/subset-coverage.mjs"]), target);
  }
});

test("a change to a CI helper, a Node script test or another workflow starts no browser, install or heavy tier, and a path that reaches them still does", () => {
  for (const path of ["scripts/main-green.mjs", "scripts/fetch-newest-release.sh", "scripts/workflows.test.mjs", ".github/workflows/release.yml", "test/__screenshots__/a/b-linux.png", "scripts/release-candidate.mjs", "scripts/release-proof.mjs"]) {
    assert.equal(runs("browser", [path]), false, path);
    assert.equal(runs("installs", [path]), false, path);
  }
  assert.equal(runs("heavy", ["scripts/main-green.mjs"]), false);
  assert.equal(runs("heavy", ["scripts/fetch-newest-release.sh"]), false);
  assert.equal(runs("heavy", ["scripts/latency-shards.mjs"]), true);
  assert.equal(runs("browser", ["scripts/shard.mjs"]), true);
  assert.equal(runs("installs", ["scripts/install-test.sh"]), true);
  assert.equal(runs("browser", ["scripts/gen-docs.mts"]), true);
});

test("the Feel motion timeout script test reaches the script browser shard, not the component tiers", () => {
  const path = "scripts/feel-motion-timeout.test.mjs";
  assert.equal(classify(path)?.scope, "scoped");
  for (const target of ["browser", "screens", "installs", "heavy"]) assert.equal(runs(target, [path]), false, target);
});

test("Ouro Current reaches the install test and no browser, design or heavy tier", () => {
  for (const path of ["scripts/current/pins.mjs", "scripts/current/stylesheet.mjs", "scripts/current/current.mjs", "scripts/current/README.md", "scripts/current/fixtures/ouro-base-v1.3.244.json"]) {
    assert.equal(runs("installs", [path]), true, path);
    assert.equal(runs("install-current", [path]), true, path);
    for (const target of ["browser", "screens", "heavy"]) assert.equal(runs(target, [path]), false, `${target} ${path}`);
  }
  assert.equal(runs("install-current", ["scripts/run-jobs.mjs"]), true);
  for (const target of ["browser", "screens", "installs", "heavy"]) assert.equal(runs(target, ["scripts/run-jobs.mjs"]), false, target);
  // The install test fetches the release tag through it (scripts/namespace.sh, #7533).
  for (const target of ["installs", "install-current"]) assert.equal(runs(target, ["scripts/retry.sh"]), true, target);
  for (const target of ["browser", "screens", "heavy"]) assert.equal(runs(target, ["scripts/retry.sh"]), false, target);
});

test("the platform parity data reaches the site and the heavy tier but no install and no component's tests", () => {
  for (const path of ["scripts/parity-data/versions.json", "scripts/parity-data/platforms.json", "scripts/parity-data/provenance.json", "scripts/parity-data/components.claims.json"]) {
    assert.equal(runs("installs", [path]), false, path);
    assert.equal(runs("browser", [path]), true, path);
    assert.equal(runs("screens", [path]), true, path);
    assert.equal(runs("heavy", [path]), true, path);
  }
});

test("the heavy tier skips a docs pin and runs for a pin that changes anything else", () => {
  const dir = realpathSync(scratchDir("ci-pin-"));
  mkdirSync(join(dir, "scripts"), { recursive: true });
  for (const file of ["ci-relevance.mjs", "ci-paths.mjs", "pin-only.mjs", "latest-release.mjs"]) copyFileSync(join(root, "scripts", file), join(dir, "scripts", file));
  const git = (...args) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  writeFileSync(join(dir, "package.json"), JSON.stringify({ description: "x v1.0.0", ouro: { latestRelease: "v1.0.0" } }));
  writeFileSync(join(dir, "README.md"), "npm i ouro#v1.0.0\n");
  git("add", ".");
  git("commit", "-q", "-m", "base");
  const ask = (target, base, head) => {
    const output = join(dir, "out");
    rmSync(output, { force: true });
    const res = spawnSync(process.execPath, [join(dir, "scripts/ci-relevance.mjs"), target, base, head], { cwd: dir, encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: output } });
    return existsSync(output) ? readFileSync(output, "utf8") : res.stderr + res.stdout;
  };
  writeFileSync(join(dir, "package.json"), JSON.stringify({ description: "x v1.1.0", ouro: { latestRelease: "v1.1.0" } }));
  writeFileSync(join(dir, "README.md"), "npm i ouro#v1.1.0\n");
  git("commit", "-q", "-am", "pin");
  for (const target of ["heavy", "screens", "check"]) assert.equal(ask(target, "HEAD~1", "HEAD"), "run=false\n", `${target} skips a docs pin`);
  writeFileSync(join(dir, "README.md"), "npm i ouro#v1.1.0\nand more words\n");
  git("commit", "-q", "-am", "prose");
  for (const target of ["heavy", "screens"]) assert.equal(ask(target, "HEAD~1", "HEAD"), "run=true\n", `${target}: a README edit is not a pin`);
  writeFileSync(join(dir, "package.json"), JSON.stringify({ description: "x v1.2.0", ouro: { latestRelease: "v1.2.0" }, scripts: { a: "b" } }));
  git("commit", "-q", "-am", "pin plus script");
  for (const target of ["heavy", "screens", "check"]) assert.equal(ask(target, "HEAD~1", "HEAD"), "run=true\n", `${target}: a pin that also changes package.json's other fields runs`);
});

test("a ceiling raise reaches no tier, so a pull request that only raises a ceiling skips them all", () => {
  for (const target of ["browser", "screens", "installs", "heavy"]) assert.equal(runs(target, ["ceiling-raises/5905-site-menu.md"]), false, target);
});

test("standalone HX keyboard tests keep full browser coverage without starting installs, the heavy tier or Feel", async () => {
  const files = ["hx-components", "hx-overlays", "keyboard-operable", "keyboard-operable.more", "keyboard-operable.rest"].map((name) => `test/${name}.test.tsx`);
  for (const file of files) {
    assert.equal(runs("browser", [file]), true, file);
    for (const tier of ["installs", "install-current", "heavy"]) assert.equal(runs(tier, [file]), false, `${tier}: ${file}`);
  }
  const diff = [...files, "scripts/shard-timings.json"];
  assert.equal(testImpact(diff).full, true);
  assert.equal((await feelGatePlan(diff)).run, false);
  for (const path of ["test/keyboard-operable.new.test.tsx", "test/hx-overlays.visual.test.tsx", "test/stories.tsx", "test/fixtures/hx-components/dialog.spec.json"]) {
    const mixed = [...diff, path];
    for (const tier of ["installs", "heavy"]) assert.equal(runs(tier, mixed), true, `${tier}: ${path}`);
    assert.equal((await feelGatePlan(mixed)).full, true, path);
  }
  const component = "registry/ouro/components/ouro/slider/slider.tsx";
  const mixed = [...diff, component];
  assert.equal(runs("heavy", mixed), true);
  assert.equal(runs("installs", mixed), true);
  assert.ok((await feelGatePlan(mixed)).stories.includes("slider"));
});

test("the heavy tier skips component and lib unit/type tests, and fails closed on test helpers, harnesses, stories, specs and test/ files", () => {
  for (const file of [
    "registry/ouro/components/ouro/tooltip/tooltip.test.tsx",
    "registry/ouro/components/ouro/command/command.hold.test.tsx",
    "registry/ouro/components/ouro/button/button.test-d.ts",
    "registry/ouro/lib/ouro/intl-cache.test.ts",
    "registry/ouro/lib/ouro/row-hover.test.tsx",
    "registry/ouro/lib/ouro/use-media-query.test-d.ts",
  ]) {
    assert.equal(runs("heavy", [file]), false, `heavy skips ${file}`);
    // Shipped unit tests still reach the install test.
    assert.equal(runs("installs", [file]), true, `installs still runs for ${file}`);
  }
  for (const risky of [
    "registry/ouro/components/ouro/button/button.stories.tsx",
    "registry/ouro/components/ouro/button/button.tsx",
    "registry/ouro/components/ouro/button/test-helper.ts",
    "registry/ouro/components/ouro/button/fixtures/case.test.tsx",
    "registry/ouro/lib/ouro/testing/axe.test.ts",
    "registry/ouro/lib/ouro/testing/act.ts",
    "registry/ouro/e2e/ouro/button.spec.ts",
    "test/screenshots.visual.test.tsx",
    "test/themes/themes.test.tsx",
    "site/e2e/stage.spec.ts",
  ]) {
    assert.equal(runs("heavy", [risky]), true, `heavy fails closed for ${risky}`);
  }
});

test("Ouro check's Node tests run for what they load or run under, and skip a component, a site page, a spec, a CI helper and a test elsewhere", () => {
  const runs = (files) => relevance("check", files).run;
  for (const file of ["registry/ouro/check/run.ts", "scripts/check/check.test.mts", "scripts/check-node-coverage.mjs", "scripts/check-node-coverage-merge.mjs", "scripts/download-newest-artifacts.mjs", "registry/ouro/lib/ouro/squircle-corners.ts", "registry/ouro/lib/ouro/squircle-curve.ts", "registry/ouro/lib/ouro/fragment-focus-script.ts", "registry/ouro/ax/exit-codes.ts", "site/public/fonts/geist-mono-5.3.0.woff2", "package.json", "pnpm-lock.yaml", "tsconfig.json", ".github/workflows/ci.yml", "scripts/scratch.mjs", "unlisted/new-file.ts"]) {
    assert.equal(runs([file]), true, file);
  }
  assert.equal(runs([]), true);
  for (const file of ["registry/ouro/components/ouro/button/button.tsx", "registry/ouro/components/ouro/button/button.test.tsx", "registry/ouro/lib/ouro/dev.test.tsx", "registry/ouro/lib/ouro/parse-markdown.ts", "registry/ouro/lib/ouro/intl-cache.ts", "registry/ouro/lib/ouro/claims-check.mjs", "claims.config.json", "site/src/voyage/home.tsx", "registry/ouro/e2e/ouro/button.spec.ts", "test/stories.tsx", "changes/x.md", "scripts/ci-fail-fast.mjs", "scripts/quarantine.mjs", "scripts/ci-budget.mjs", "scripts/claims-urls.json", "scripts/shard.mjs", ".github/headroom.json", "evidence/sample.md"]) {
    assert.equal(runs([file]), false, file);
  }
  assert.equal(runs(["changes/x.md", "registry/ouro/check/run.ts"]), true);
});

test("Ouro check's lib/ouro/ allowlist covers every lib/ouro/ file transitively imported by scripts/check/ or registry/ouro/check/", () => {
  const tracked = spawnSync("git", ["ls-files", "scripts/check", "registry/ouro/check"], { cwd: root, encoding: "utf8" }).stdout.split("\n").filter((file) => /\.(?:ts|tsx|mts|mjs)$/.test(file));
  const importRe = /(?:import|export)\s[^"'`;]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
  const resolveRel = (from, spec) => {
    const raw = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? posix.join(posix.dirname(from), spec) : null;
    if (!raw) return null;
    for (const ext of ["", ".ts", ".tsx", ".mts", ".mjs"]) {
      const candidate = `${raw}${ext}`;
      if (existsSync(join(root, candidate))) return candidate;
    }
    return null;
  };
  const seen = new Set(tracked);
  const queue = [...tracked];
  const libDeps = new Set();
  while (queue.length > 0) {
    const file = queue.pop();
    const source = readFileSync(join(root, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const match of source.matchAll(importRe)) {
      const target = resolveRel(file, match[1] ?? match[2]);
      if (!target) continue;
      if (target.startsWith("registry/ouro/lib/ouro/")) libDeps.add(target);
      if (!seen.has(target)) {
        seen.add(target);
        queue.push(target);
      }
    }
  }
  assert.ok(libDeps.size > 0, "expected Ouro check to load at least one lib/ouro/ file");
  for (const dep of [...libDeps].sort()) {
    assert.equal(runs("check", [dep]), true, `${dep} is transitively imported by Ouro check and must not be skipped`);
  }
});

test("claims.config.json and claims-check.mjs skip browser, screens, heavy and check, while claims-check.mjs still runs installs", () => {
  for (const target of ["browser", "screens", "heavy", "check", "installs", "install-current"]) {
    assert.equal(runs(target, ["claims.config.json"]), false, `${target} skips claims.config.json`);
  }
  for (const target of ["browser", "screens", "heavy", "check"]) {
    assert.equal(runs(target, ["registry/ouro/lib/ouro/claims-check.mjs"]), false, `${target} skips claims-check.mjs`);
  }
  for (const target of ["installs", "install-current"]) {
    assert.equal(runs(target, ["registry/ouro/lib/ouro/claims-check.mjs"]), true, `${target} still runs for shipped claims-check.mjs`);
  }
});
