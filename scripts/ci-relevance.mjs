// Whether a pull request's change can reach a group of CI jobs that is costly to start, so a change
// that cannot skips them: each job is a runner the repository's other runs wait for.
//
//   node scripts/ci-relevance.mjs <target> <base> <head>   prints why, and writes `run` to $GITHUB_OUTPUT
//
// Targets (`targets` below):
//   browser   CI's browser shards (`pnpm test`, .github/workflows/ci.yml), and so the coverage they
//             measure and the browser-fallback shards that decide it
//   screens   CI's design shards (.github/workflows/ci.yml): Ouro check over the site as it builds,
//             which Screens (.github/workflows/screens.yml) runs at every size on main daily
//   installs  CI's install test (install-prep, install-shard, install, install-upgrade, install-current)
//   check     CI's Ouro check Node tests (check-node and check-node-merge: scripts/check/*.test.mts, in pieces)
//   heavy     CI's heavy tier (themes, visual, theme-install, latency, lighthouse, e2e and sweeps, with the sweeps comparison inside the e2e gate)
//
// Each target lists the paths it never reads. A change runs the target unless every file it
// changes is one of those, so a path nobody listed, a new folder or a renamed file runs it: it
// fails closed. An empty diff, and a diff that cannot be read, run it too. The workflows ask only on
// a pull request into main; the merge queue, main, dispatched runs and release branches run
// everything, so a path wrongly listed here is still tested before it merges.
//
// This file imports nothing outside Node, so a workflow can ask it before `pnpm i`.
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { unreadBy } from "./ci-paths.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A test, type test or story anywhere: the site build and Ouro check load none of them. */
const testOrStory = /(^|\/)[^/]+\.(test\.(ts|tsx|mts|mjs)|test-d\.ts|stories\.tsx)$/;

/** What neither the install test nor the heavy tier reads: only prose, other workflows and Node script tests. */
const quiet = [
  [/^changes\/[^/]+\.md$/, "a change fragment, which only scripts/changes.mjs reads"],
  [/^ceiling-raises\/[^/]+\.md$/, "a ceiling raise, which only the size gate, the claims check and the Node script tests read"],
  [/^AGENTS\.md$/, "the contributors' rules"],
  [/^flows\//, "a Flow review flow"],
  [/^feel\//, "Ouro Feel, which its own workflow runs (feel.yml)"],
  [/^plugins\//, "an agent plugin, which only scripts/agent-plugin.test.mjs and the claims check read"],
  [/^\.agents\/skills\//, "an agent skill, which only Ouro Current and its Node script test read"],
  [/^scripts\/.+\.test\.mjs$/, "a Node script test (pnpm test:scripts)"],
  [/^scripts\/agent-usability\//, "the agent-usability test, which runs in Node"],
  [/^claims\.config\.json$/, "the claims configuration, which only the claims check and Node script tests read"],
  [/^\.github\/workflows\/(?!ci\.yml$)/, "another workflow"],
];

/**
 * Per target, what it runs and the paths it never reads, each with the reason the plan prints.
 * `readers` are the files whose literal paths `scripts/ci-relevance.test.mjs` holds against the
 * list, so a reader that starts loading a listed path fails a test until the list makes room for it.
 */
export const targets = {
  installs: {
    name: "the install test",
    unread: [
      ...quiet,
      // The install test never builds or serves the site: only generate.mjs reads site/llms.txt
      // (to write site/public/llms.txt) and Ouro Current reads site/public/css/ for plain-CSS apps.
      [/^site\/(?!llms\.txt$|public\/css\/)/, "the site, which the install test does not read"],
      ...unreadBy("installs"),
    ],
    readers: [/^scripts\/install-[^/]+\.mjs$/],
  },
  "install-current": {
    name: "the Ouro Current install test",
    unread: [
      ...quiet.filter(([pattern]) => pattern.source !== "^\\.agents\\/skills\\/"),
      [/^site\/(?!llms\.txt$|public\/css\/)/, "the site, which the Ouro Current install test does not read"],
      ...unreadBy("install-current"),
    ],
    readers: [/^scripts\/current\/(?!.*\.test\.mjs$).+\.mjs$/],
  },
  heavy: {
    name: "the heavy tier",
    unread: [
      ...quiet,
      // Component and lib/ouro/ unit tests and type tests run only in Vitest and tsc, never in themes,
      // visual, theme-install, latency, lighthouse, e2e or sweeps; lib/ouro/testing/, stories, specs,
      // test/ and helper files stay fail-closed.
      [/^registry\/ouro\/(?:components\/ouro\/[^/]+|lib\/ouro)\/[^/]+\.(?:test\.tsx?|test-d\.ts)$/, "a component or lib unit or type test, which only Vitest and tsc read"],
      [/^registry\/ouro\/lib\/ouro\/claims-check\.mjs$/, "the Node claims checker CLI, which only the claims check, Node script tests and install checks run"],
      ...unreadBy("heavy"),
    ],
    readers: [/^site\/scripts\/[^/]+\.mts$/],
  },
  browser: {
    name: "the browser shards",
    // The Vitest projects the shards run: {registry,test}/**/*.test.{ts,tsx} and site/**/*.test.{ts,tsx}
    // (vitest.config.ts), with what they import and what vitest.config.ts loads.
    unread: [
      [/^changes\/[^/]+\.md$/, "a change fragment, which only scripts/changes.mjs reads"],
      [/^ceiling-raises\/[^/]+\.md$/, "a ceiling raise, which only the size gate, the claims check and the Node script tests read"],
      [/^AGENTS\.md$/, "the contributors' rules"],
      [/^flows\//, "a Flow review flow"],
      [/^feel\/(?!checks\/|probe\/(?:chrome\/|probe\.ts$)|fixture\/chrome-fixtures)/, "Ouro Feel, which its own workflow runs (feel.yml)"],
      [/^plugins\//, "an agent plugin, which only scripts/agent-plugin.test.mjs and the claims check read"],
      [/^\.agents\/skills\//, "an agent skill, which only Ouro Current and its Node script test read"],
      [/^scripts\/.+\.test\.mjs$/, "a Node script test (pnpm test:scripts)"],
      [/^scripts\/agent-usability\//, "the agent-usability test, which runs in Node"],
      [/^claims\.config\.json$/, "the claims configuration, which only the claims check and Node script tests read"],
      [/^registry\/ouro\/lib\/ouro\/claims-check\.mjs$/, "the Node claims checker CLI, which only the claims check, Node script tests and install checks run"],
      [/^site\/e2e\/(?!voyage-presets\.spec\.ts$).+\.spec\.ts$/, "a site end-to-end spec, which Playwright runs"],
      [/^registry\/ouro\/e2e\/.+\.spec\.ts$/, "an end-to-end spec, which Playwright runs"],
      [/^test\/__screenshots__\//, "a screenshot baseline, which only the visual job reads"],
      [/^\.github\/(?!workflows\/ci\.yml$)/, "another workflow or repository setting"],
      ...unreadBy("browser"),
    ],
    readers: [/^(registry|test|site)\/.+\.(ts|tsx|mts|mjs)$/, /^vitest[^/]*\.config\.[cm]?[jt]s$/, /^scripts\/(vitest-shards|motion-reporter|headroom-reporter)\.mts$/, /^scripts\/headroom\.mjs$/, /^\.github\/headroom\.json$/],
  },
  screens: {
    name: "Screens",
    // `pnpm site:build` (with `pnpm i`, whose postinstall writes the docs and registry files the site
    // reads) and Ouro check over site/dist, with .github/ouro-check.json and .github/actions/check.
    unread: [
      [/^changes\/[^/]+\.md$/, "a change fragment, which only scripts/changes.mjs reads"],
      [/^ceiling-raises\/[^/]+\.md$/, "a ceiling raise, which only the size gate, the claims check and the Node script tests read"],
      [/^AGENTS\.md$/, "the contributors' rules"],
      [/^flows\//, "a Flow review flow"],
      [/^feel\/(?!probe\/(?:inspection\.ts$|chrome\/))/, "Ouro Feel, which its own workflow runs (feel.yml)"],
      [/^plugins\//, "an agent plugin, which only scripts/agent-plugin.test.mjs and the claims check read"],
      [/^\.agents\/skills\//, "an agent skill, which only Ouro Current and its Node script test read"],
      [/^claims\.config\.json$/, "the claims configuration, which only the claims check and Node script tests read"],
      [/^registry\/ouro\/lib\/ouro\/claims-check\.mjs$/, "the Node claims checker CLI, which only the claims check, Node script tests and install checks run"],
      // site/scripts/proof.mts reads voyage-presets.spec.ts for the hero's proof line.
      [/^site\/e2e\/(?!voyage-presets\.spec\.ts$)/, "a site end-to-end spec or its helpers"],
      [/^site\/test\//, "a site test helper"],
      [testOrStory, "a test, type test or story"],
      // scripts/registry.mts prints ouro-fixtures.ts and axe-version.ts's minimum in the ouro-testing docs.
      [/^registry\/ouro\/e2e\/(?!ouro-fixtures\.ts$)/, "an end-to-end spec or its setup"],
      // site/scripts/proof.mts reads testing/vitest.ts for the browsers the hero names.
      [/^registry\/ouro\/lib\/ouro\/testing\/(?!vitest\.ts$|axe-version\.ts$)/, "the test kit"],
      // The A2UISurface docs demo renders core's agent-composed recipe card from test/fixtures/a2ui/, and the
      // ComposedSurface demo the recipe tree in test/fixtures/composed/.
      [/^test\/(?!fixtures\/(?:a2ui|composed)\/)/, "the shared test setup, fixtures and baselines"],
      [/^stories\//, "a repository-only story"],
      [/^\.storybook\//, "Storybook's configuration"],
      [/^\.github\/(?!workflows\/screens\.yml$|actions\/check\/|ouro-check\.json$)/, "another workflow or repository setting"],
      ...unreadBy("screens"),
    ],
    readers: [/^site\/(?!e2e\/|test\/).+\.(ts|tsx|mts|mjs)$/, /^scripts\/(generate\.mjs|gen-docs\.mts|registry\.mts|repo-only\.mjs|components\.mts|catalog-groups\.mts|docs-summary\.mts)$/],
  },
  check: {
    name: "Ouro check's Node tests",
    // They load registry/ouro/check/, scripts/check/, a few registry/ouro/lib files, scripts/scratch.mjs,
    // site/public/fonts, site/public/css and site/start, with the lockfile and toolchain, plus the check-tier helpers in scripts/ci-paths.mjs.
    unread: [
      ...quiet,
      [/^registry\/ouro\/components\//, "a component, its tests and stories, which Ouro check's tests never load"],
      // Transitive lib/ouro/ allowlist verified by scripts/ci-relevance.test.mjs against scripts/check/ and registry/ouro/check/.
      [/^registry\/ouro\/lib\/ouro\/(?!squircle-corners\.ts$|squircle-curve\.ts$|fragment-focus-script\.ts$)[^/]+\.(?:tsx?|mjs)$/, "a lib/ouro/ helper Ouro check's tests never load"],
      [/^registry\/ouro\/e2e\//, "an end-to-end spec, which Playwright runs"],
      [/^site\/(?!public\/(?:fonts\/|css(?:\/|$))|start\/)/, "the site, which these tests do not build (they read its fonts, its plain CSS and the pages a new site starts from)"],
      [/^test\/(?!install-fixture|fixtures\/accessible-name\/)/, "the shared browser test setup and baselines"],
      [/^(stories|docs)\//, "a repository-only story or a docs page"],
      [/^\.storybook\//, "Storybook's configuration"],
      [/^(?!registry\/ouro\/check\/|scripts\/check\/).+\.(test\.(ts|tsx|mts)|test-d\.ts|stories\.tsx)$/, "a test, type test or story outside Ouro check"],
      ...unreadBy("check"),
    ],
    readers: [/^scripts\/check\/.+\.mts$/, /^registry\/ouro\/check\/.+\.ts$/],
  },
};

/** `{ run, reasons }`: whether `changedFiles` can reach `target`, and why, one line per file. */
export function relevance(target, changedFiles) {
  const { name, unread } = targets[target];
  if (changedFiles.length === 0) return { run: true, reasons: ["no changed file was found, so nothing can be ruled out"] };
  const reasons = [];
  let run = false;
  for (const path of changedFiles) {
    const skip = unread.find(([pattern]) => pattern.test(path));
    if (skip) {
      reasons.push(`${path}: ${skip[1]}, which ${name} do not read`);
    } else {
      run = true;
      reasons.push(`${path}: ${name} may read it, so they run`);
    }
  }
  return { run, reasons };
}

/** Targets that skip a pure docs pin (only #vX.Y.Z / @vX.Y.Z literals moved; docs --check verifies every one). */
const pinSkips = new Set(["heavy", "screens", "check"]);

/** Whether the commits are a docs pin (scripts/pin-only.mjs): only the release tag the docs name moved. */
const isDocsPin = (base, head) => spawnSync(process.execPath, [join(repoRoot, "scripts", "pin-only.mjs"), base, head], { cwd: repoRoot, stdio: "ignore" }).status === 0;

function main([target, base, head]) {
  const output = (line) => appendFileSync(process.env["GITHUB_OUTPUT"] ?? "/dev/null", `${line}\n`);
  if (!targets[target] || !base || !head) {
    console.error(`[ouro-ui] ci-relevance: unknown target or missing commits (${[target, base, head].join(" ")}). Fix: node scripts/ci-relevance.mjs <${Object.keys(targets).join("|")}> <base> <head>.`);
    output("run=true");
    return 1;
  }
  const diff = spawnSync("git", ["diff", "--no-renames", "--name-only", base, head], { cwd: repoRoot, encoding: "utf8" });
  if (diff.status !== 0) {
    console.log(`git diff ${base} ${head} failed, so ${targets[target].name} run: ${diff.stderr}`);
    output("run=true");
    return 0;
  }
  if (pinSkips.has(target) && isDocsPin(base, head)) {
    console.log(`Nothing ${targets[target].name} read changed: only the release tag the docs name moved (scripts/pin-only.mjs), and docs --check holds every literal to it.`);
    output("run=false");
    return 0;
  }
  const { run, reasons } = relevance(target, diff.stdout.split("\n").filter(Boolean));
  console.log(run ? `${targets[target].name} run:` : `Nothing ${targets[target].name} read changed, so they pass without running:`);
  for (const reason of reasons) console.log(`- ${reason}`);
  output(`run=${run}`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
