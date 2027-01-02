// What a change under scripts/, test/ or .github/ can reach in CI, so a pull request that touches
// only a CI helper does not start every browser shard. Each file is in one of two lists:
//
//   `scoped`   files that reach only the CI tiers a rule names (browser, screens, installs, heavy;
//              scripts/ci-relevance.mjs) and, with `components: false`, no component's tests
//              (scripts/test-impact.mjs). Everything outside a rule's tiers is skipped.
//   `runsAll`  files that may reach everything, by top-level entry: a folder ends in "/".
//
// A new file under those folders that is in neither list fails scripts/ci-relevance.test.mjs until it
// is put in one, and that test also holds every scoped rule to what its readers actually name.
// Pushes to main, dispatched runs and release branches run everything regardless.
// This file imports nothing outside Node, so a workflow can ask before `pnpm i`.

// Keep full browser coverage: changing a spec test can change which component lines it exercises.
export const hxSpecTests = {
  pattern: /^test\/(?:hx-components|hx-overlays|keyboard-operable(?:\.more|\.rest)?)\.test\.tsx$/,
  tiers: ["browser"],
  components: true,
  reason: "a standalone HX keyboard test that no story, install or site page loads",
};

/** The changed scripts scripts/ci-reach.mjs found no planned job can load, on a push to a pull request; null everywhere else. */
const names = (process.env["OURO_UNREACHED"] ?? "").split(" ").filter(Boolean);
export const unreached = names.length === 0 ? null : { pattern: new RegExp(`^(?:${names.map((name) => name.replaceAll(".", "\\.")).join("|")})$`), tiers: [], components: false, reason: "a script no job the plan narrows can load (scripts/ci-reach.mjs)" };

/** @type {{ pattern: RegExp, tiers: string[], components: boolean, reason: string }[]} */
export const scoped = [
  ...(unreached ? [unreached] : []),
  { pattern: /^scripts\/feel-hard-cut-page\.mjs$/, tiers: [], components: false, reason: "the page the Feel hard-cut script tests share, which only they import and the scripts-browser shards run" },
  { pattern: /^scripts\/feel-reach-sweep\.mjs$/, tiers: [], components: false, reason: "the motion sweep the Feel reach script tests share, which only they import and the scripts-browser shards run" },
  { pattern: /^scripts\/feel-motion-timeout\.test\.mjs$/, tiers: [], components: false, reason: "a Feel script test run by the scripts-browser shard, not by the component, design or install tiers" },
  { pattern: /^scripts\/[^/]+\.test\.mjs$/, tiers: [], components: false, reason: "a Node script test (pnpm test:scripts)" },
  { pattern: /^scripts\/queue-requeue\.mjs$/, tiers: [], components: false, reason: "which dropped merge queue entries go back, which only a workflow and its Node script test run" },
  { pattern: /^scripts\/comment-utilities\.mjs$/, tiers: [], components: false, reason: "the comment-utilities check, which only its own Node script test runs" },
  {
    pattern: /^scripts\/(api-reserve|ceiling-ratchet|ceiling-fold|ci-budget|ci-fail-fast|ci-proof|ci-yield|docs-pin-release-check|fresh-main|main-green|required-checks|required-producers|cache-prune|lockfile-age|patch-guard|quarantine|repeat-red-quarantine|rerun-guard|live-sites|live-site-requests|size-budget|size-early|agents-md-budget|release-api|release-candidate|release-commit|release-note|renamed-parts|release-proof|push-new-ref|release-handoff|release-wait|sr-revert|run-script-tests|run-tests-in-order|script-tests|main-red-signatures|cascade-retrigger|queue-unmergeable|ceiling-fix-exempt|fail-fast-fresh-main|fetch-newest-release|fetch-internal-names|install-outputs)\.(mjs|sh)$|^scripts\/(required-ci|dispatch-required|scheduled-failure|sr-infra-issue|pages-clear)\.sh$|^scripts\/release-gh\/gh$/,
    tiers: [],
    components: false,
    reason: "a CI or release helper that only the workflows and the Node script tests run",
  },
  {
    pattern: /^scripts\/run-jobs\.mjs$/,
    tiers: ["install-current"],
    components: false,
    reason: "a helper Ouro Current and the workflows read, which only install-current and the Node script tests exercise",
  },
  {
    pattern: /^scripts\/retry\.sh$/,
    tiers: ["installs", "install-current"],
    components: false,
    reason: "the retry around the workflows' downloads and the install test's git fetches, which the installs and the Node script tests exercise",
  },
  {
    pattern: /^scripts\/(check-node-coverage|check-node-coverage-merge|download-newest-artifacts)\.mjs$/,
    tiers: ["check"],
    components: false,
    reason: "Ouro check's Node coverage runner, merger and artifact downloader, which check-node and check-node-merge run",
  },
  { pattern: /^\.github\/live-sites\.json$/, tiers: [], components: false, reason: "the live sites the daily Ouro check opens, which only its workflow and its Node script test read" },
  { pattern: /^\.github\/owed-issues\.json$/, tiers: [], components: false, reason: "where the Owed sweep keeps an issue, which only its workflow and its Node script test read (scripts/current/owed.test.mjs)" },
  { pattern: /^\.github\/main-red-signatures\.json$/, tiers: [], components: false, reason: "the filed main-red coverage entries, which only the report-signatures job and its Node script test read" },
  {
    pattern: /^scripts\/current\/stylesheet\.mjs$/,
    tiers: ["installs", "install-current"],
    components: false,
    reason: "Ouro Current's stylesheet module, which both install-check.mjs (the install checks job) and install-current import; no browser shard, design shard or heavy job loads it",
  },
  {
    pattern: /^scripts\/current\/(?!stylesheet\.mjs$)/,
    // Kept in installs until ci.yml wires install-current to its own plan output after #6576/#6549 clear ci.yml.
    tiers: ["installs", "install-current"],
    components: false,
    reason: "Ouro Current, which only the install test's current variant and the Node script tests run; no browser shard, design shard or heavy job loads it",
  },
  {
    pattern: /^\.github\/ouro-check\.json$/,
    tiers: ["screens", "installs", "install-current", "heavy"],
    components: false,
    reason: "the Ouro check waivers and budgets, which only the check action, the design shards, Screens and scripts/workflows.test.mjs read; no browser shard reads it",
  },
  { pattern: /^scripts\/lane\.sh$/, tiers: [], components: false, reason: "the lane worktree helper, which people and agents run by hand and no workflow or test runs" },
  { pattern: /^scripts\/probe-windowing\.mjs$/, tiers: [], components: false, reason: "the MessageList windowing probe, which only the dispatch-only windowing-probe workflow runs" },
  { pattern: /^scripts\/bar-eval\//, tiers: [], components: false, reason: "the bar evaluation, run by hand, which no workflow or test runs" },
  { pattern: /^scripts\/load\.mjs$/, tiers: [], components: false, reason: "the shared CPU-load harness, which only its Node script test and a lane proving a test under load run" },
  { pattern: /^scripts\/probe-flake\.mjs$/, tiers: [], components: false, reason: "the dispatch-only flake probe's runner, which only the flake-probe workflow runs" },
  { pattern: /^scripts\/scroller-probe\.mjs$/, tiers: [], components: false, reason: "a probe run by hand for #2891, which no workflow or test runs" },
  { pattern: /^scripts\/chromium-floor-smoke\.mjs$/, tiers: [], components: false, reason: "the Chromium floor smoke test, which only the chromium-floor-smoke.yml workflow runs" },
  { pattern: /^scripts\/lcd-text\//, tiers: [], components: false, reason: "the Vitest config for the scrollers' LCD-text surface tests, which only the report-only lcd-text-windows.yml workflow runs" },
  { pattern: /^scripts\/ax-feel\//, tiers: [], components: false, reason: "AX Feel, which only its own workflow (ax-feel.yml) and its Node script test run" },
  { pattern: /^scripts\/ouro-census\//, tiers: [], components: false, reason: "the Ouro AX census, which only its Node script test (scripts/ouro-census.test.mjs) runs" },
  { pattern: /^scripts\/ax-claim-sets\.(json|mjs)$/, tiers: [], components: false, reason: "the Ouro AX claim-set history, which only its Node script test and the adoption ledger read" },
  { pattern: /^\.github\/agents-md-budget\.json$/, tiers: [], components: false, reason: "AGENTS.md's byte budget, which only its Node script test reads (scripts/agents-md-budget.test.mjs)" },
  { pattern: /^scripts\/page-pictures\.mjs$/, tiers: [], components: false, reason: "the page of an app's shared pages side by side, which only the page-pictures.yml workflow that apps call and its Node script test run" },
  { pattern: /^scripts\/page-needs\.mjs$/, tiers: [], components: false, reason: "the list of pages an app still has to draw, which only the page-needs.yml workflow that apps call and its Node script test run" },
  { pattern: /^scripts\/claims-urls\.json$/, tiers: [], components: false, reason: "the claim URL list, which only the Node script tests read" },
  { pattern: /^scripts\/fixtures\/interactive-components\.json$/, tiers: [], components: false, reason: "the list of interactive components, which only its Node script test (scripts/control-matrix.test.mjs) reads" },
  { pattern: /^scripts\/model-reviews\//, tiers: ["screens"], components: false, reason: "the model reviews and their pages, which the Node script tests read and the site renders at install (#2600)" },
  {
    pattern: /^scripts\/parity-data\/[^/]+\.json$/,
    tiers: ["browser", "screens", "heavy"],
    components: false,
    reason: "the platform parity data, which only the site's Apple pages, the site tests and the Node script tests read; no component or install reads it",
  },
  { pattern: /^scripts\/latency-shards\.mjs$/, tiers: ["heavy"], components: false, reason: "the latency shard table, which only the heavy tier's latency shards read" },
  { pattern: /^scripts\/playwright-servers\.(?:mjs|d\.mts)$/, tiers: ["heavy"], components: false, reason: "which local servers playwright.config.ts and playwright.latency.config.ts start for the heavy tier's e2e, sweeps and latency shards" },
  { pattern: /^\.github\/headroom\.json$/, tiers: ["browser"], components: false, reason: "the tests the browser shards may run past half their timeout, which changes no test" },
  { pattern: /^scripts\/(shard\.mjs|shard-timings\.json|vitest-shards\.mts)$/, tiers: ["browser"], components: false, reason: "how the browser shards split their tests, which changes no test" },
  {
    pattern: /^scripts\/(install-test\.sh|watchdog\.sh|install-delta\.mjs|raw-fetch-retry\.mjs|raw-fetch-retry-preload\.mjs|upgrade-git\/git|upgrade-note\.mjs|split-items\.mjs)$/,
    tiers: ["installs", "install-current", "heavy", "browser", "screens"],
    components: false,
    reason: "the install test's own scripts, which the theme install test runs and the docs claims name",
  },
  { pattern: /^scripts\/layout-animation-allowed\.json$/, tiers: [], components: false, reason: "the layout-animation allowances, which only scripts/source-rules.mjs and its Node script test read" },
  {
    pattern: /^evidence\//,
    tiers: [],
    components: false,
    reason: "recorded measurements, which no workflow, script, test or page reads",
  },
  {
    pattern: /^test\/(action-token|axe-exclude|census-collect|check-components|check-decision|check-[a-z-]+-in-page|check-known|check-measure|composer-first-paint|current-page|disabled-reason-look|field-cap-height|field-contract|finding-fields|focus-modality|inspector-toaster|message-list-switching|message-list-windowing\.bench|navbar-first-paint|navigation-docs|offline-browser|part-names|root-margins|same-screen|server-elements|stock-theme|theme-findings)\.test\.tsx?$/,
    tiers: ["browser", "screens", "heavy"],
    components: false,
    reason: "a test that renders no story and that no other file imports: a reduced run already runs every test file under test/, so its own change needs no wider run",
  },
  hxSpecTests,
  { pattern: /^test\/same-screen\//, tiers: ["browser"], components: false, reason: "core's list journey screen and its reader, which only test/same-screen.test.tsx imports" },
  { pattern: /^test\/app-host-(walk|worker)\.ts$/, tiers: ["browser"], components: true, reason: "the made-up host inputs and the Worker the app-host tests run, which only those tests import" },
  { pattern: /^test\/__screenshots__\//, tiers: ["heavy"], components: false, reason: "a screenshot baseline, which only the visual job reads" },
  { pattern: /^\.github\/workflows\/(?!ci\.yml$|screens\.yml$)/, tiers: [], components: false, reason: "another workflow, which runs on its own trigger" },
];

/** Top-level entries under each folder that may reach everything. */
export const runsAll = {
  scripts: [
    "a11y-evidence/", "addresses.d.mts", "addresses.mjs", "adoption/", "agent-benchmark/", "agent-usability/", "apple-release.mjs", "attribution.mjs", "ax-docs.mts",
    "branch-holds-pin.mjs", "browser-deps.sh", "catalog-groups.mts", "changes.mjs", "check/", "chromium-launch.d.mts", "chromium-launch.mjs", "ci-paths.mjs", "ci-reach.mjs", "ci-relevance.mjs", "claims.mjs", "components.mts", "conformance-exemptions.mjs", "control-matrix.mts",
    "core-actions.mjs", "core-apps.mts", "core-bundle.mts", "core-note.mjs", "core-specs.mjs", "coverage-merge.mjs", "design-pages.mjs", "design-pages.test.mjs", "design-weights.mjs", "design-weights.test.mjs", "cross-kit/", "docs-summary.mts", "drift/", "empty-coverage.mjs", "feel-gate.mjs", "fixtures/", "form-answer-impact.mjs", "gen-docs.mts", "generate.mjs",
    "generated-files.d.mts", "generated-files.mjs", "git-hooks/", "goto-timeout-reporter.mjs", "gradient-known.json", "headroom-ratchet.mjs", "headroom-reporter.mts", "headroom.d.mts", "headroom.mjs", "images/", "install-check.mjs", "install-folders.mts", "install-hooks.mjs",
    "kit-pages.mts", "kit-pin.mjs", "kits/", "latency-quiet.mjs", "latency-retry.mjs", "latest-release.mjs", "local-test-gate.sh", "links.mjs", "lint/", "mcp-app.mts", "mcp-app/", "memory-note.mjs", "mirror/", 
    "motion-actions.mjs", "motion-coverage.mts", "motion-reporter.mts", "motion-states.mts", "mutation.mjs", "mutation/", "namespace.sh", "npm-cutoff.mjs", "npm-cutoff/", "offline-browser.d.mts", "offline-browser.mjs", "ouro-actions/", "parity-matrix.mjs",
    "parity-rows.d.mts", "parity-rows.mjs", "part-needs.mjs", "part-names-baseline.json", "part-names.mts", "pattern-size.json", "pattern-size.mjs", "physical-allowed.json", "pin-only.mjs", "platform-parity.mjs", "platform-versions.mjs",
    "pin-author.sh", "open-pin-pr.sh", "pin-has-other-work.sh", "pin-needs-rebuild.sh", "pre-push.mjs", "public-registry.mjs", "push-pin-branch.sh", "push-plan.mjs", "quarantine-reporter.mts", "quarantined-files.d.mts", "quarantined-files.mjs", "published-release.mjs", "radius-codemod.mjs", "read-stdin.mjs", "readme-steps.mjs", "real-clock-ratchet.mjs", "registry.mts",
    "sandbox.mjs", "scratch.mjs", "screen-parts.mjs", "shard.d.mts", "shared-instrumenter.mts", "size-gate.d.mts", "size-gate.mjs", "source-rules.mjs", "sr-classify.mjs", "sr-impact.mjs",
    "sr-lane-timings.mjs", "sr-permission-prompts.mjs", "sr-yield.mjs", "stale-pages.mjs", "stall-reporter-default.mts", "stall-reporter.mts", "story-costs.mjs", "subset-coverage.mjs", "subset-watchdog-budget.mjs", "sweeps-compare.mjs", "sweeps-retake.mjs",
    "test-impact.mjs", "ts71.mts", "timings-node-reporter.mjs", "timings-playwright-reporter.mjs", "tree.d.mts", "tree.mjs", "unused-controls-reporter.mts", "upkeep/", "vendored.d.mts", "vendored.mjs", "waivers.mjs",
    "repo-only.mjs",
    "write-atomic.d.mts", "write-atomic.mjs",
  ],
  test: [
    "__screenshots__/", "behaviour-command.ts", "check-known.ts", "check-story.ts", "check-sweep.ts", "conformance/", "control-suite.tsx", "controls.ts", "find-open-frames.ts", "fixtures/", "form-answer-fixture/",
    "form-answer.config.ts", "form-answer.probe.tsx", "incumbent-fixture/", "ax-standalone-fixture/", "install-fixture-next/", "install-fixture-tests/",
    "install-fixture-themes/", "install-fixture-upgrade/", "install-fixture/", "mcp-app/", "motion.ts", "next-story.tsx", "screenshots.tsx", "scroll-rest.ts", "shadcn-stock.css", "slice-core.ts", "slice.ts", "stories.tsx",
    "squircle-command.ts", "squircle-fallback.ts", "story-axe.ts", "story-costs.json", "story-selection.ts", "theme-fixtures.ts", "theme-fixtures/", "themes/", "warm-stories.ts",
  ],
  ".github": ["actions/", "copilot/", "dependabot.yml", "ouro-current.json", "quarantine.json", "repeat-red-quarantine.json", "required-checks.json", "workflows/ci.yml", "workflows/screens.yml"],
};

/** A shared suite over the stories: it can fail on any component, so a change to one runs them all. */
const sharedSuite = /^test\/[^/]+\.test\.tsx?$/;

/** `{ scope: "scoped", rule }`, `{ scope: "all" }`, or undefined for a path in neither list (the test fails on it). */
export function classify(path) {
  const rule = scoped.find(({ pattern }) => pattern.test(path));
  if (rule) return { scope: "scoped", rule };
  if (sharedSuite.test(path)) return { scope: "all" };
  const [folder, ...rest] = path.split("/");
  const entries = runsAll[folder];
  if (!entries) return undefined;
  const inner = rest.join("/");
  return entries.some((entry) => (entry.endsWith("/") ? inner.startsWith(entry) : inner === entry)) ? { scope: "all" } : undefined;
}

/** `[pattern, reason]` pairs for the paths the scoped rules say `target` never reads. */
export const unreadBy = (target) => scoped.filter((rule) => !rule.tiers.includes(target)).map(({ pattern, reason }) => [pattern, `${reason}`]);
