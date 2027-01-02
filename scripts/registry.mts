// Generates registry.json, the shadcn registry at the repository root, from registry/.
//
//   node scripts/registry.mts           write registry.json and site/public/llms.txt
//   node scripts/registry.mts --check   on main, write both (git ignores them, scripts/generated-files.mjs)
//                                       and fail when git tracks either; on a release commit, which
//                                       adds them, fail when they are stale: a released registry.json
//                                       (one with a version) is checked as released
//   --uncommitted                       write only the ones git does not track (`pnpm i`)
//   --out <file>                        write or check another file
//   --release <x.y.z>                   pin same-repo registryDependencies to the tag v<x.y.z> and
//                                       record the version (release.yml, on the release branch)
//   --deps <template>                   point same-repo registryDependencies at <template> with
//                                       {name} replaced: @ouro/{name} for the Pages build
//                                       (pages.yml), <dir>/{name}.json for the install test
//   --from <registry.json>              with --deps: rewrite that registry (a release tag's, whose
//                                       dependencies end in #v<x.y.z>) instead of building one;
//                                       scripts/namespace.sh builds the @ouro namespace this way
//
// shadcn's CLI reads registry.json but has no way to make one: this script fills the
// gaps. Each component is two items: <name> ships the runtime source only, and the opt-in
// <name>-tests ships its tests, type tests, stories and end-to-end spec and names the test
// tooling as devDependencies. Each helper in lib/ouro is an item of its own (lib-<stem>, with
// lib-<stem>-tests when it has tests), so a component installs only the helpers it imports;
// ouro-lib and ouro-lib-tests install them all, and ouro-tests every -tests item. It derives
// each item's files and targets from the folder layout, its registryDependencies and npm
// dependencies from the imports, its runtime versions from this repository's package.json
// (the versions the tests ran against), the theme items' cssVars and css from
// registry/ouro/theme/*.css, and each description and docs message from the generated
// docs/<Component>.md. Each component also ships its usage page, and depends on ouro-index, their
// index (scripts/kit-pages.mts, written by scripts/gen-docs.mts).
//
// Two rules keep an add from undoing an app's setup (scripts/registry.test.mjs):
// - Only ouro-base, ouro-plain and ouro-theme carry cssVars or css, and no item depends on them. The CLI
//   rewrites the whole stylesheet (adds @custom-variant dark, re-adds missing defaults,
//   collapses blank lines, drops the final newline) whenever any item it resolves has either,
//   and leaves the file alone otherwise, so an app adds ouro-base once and later adds never
//   touch its stylesheet.
// - Test tooling is named without a version. The CLI skips a version-less package the app
//   already has, in any section of package.json, and hands every versioned one to the package
//   manager on every add, which rewrites the app's range. The minimum versions are in each
//   item's meta.requires and in the ouro-testing message.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { isTracked, isUncommitted, llmsSource, trackedFiles } from "./generated-files.mjs";
import { writeAtomic } from "./write-atomic.mjs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import * as ts from "./ts71.mts";
import { claim } from "../registry/ouro/lib/ouro/claims.ts";
import { axeMinimum } from "../registry/ouro/lib/ouro/testing/axe-version.ts";
import { componentsDir, MANIFEST, readComponents } from "./components.mts";
import { axDir, axMovesOut, checkDir, imagesDir, installsOutsideSrc } from "./install-folders.mts";
import { INDEX_PATH, usagePath } from "./kit-pages.mts";
import { repoOnly } from "./repo-only.mjs";
import { treeFiles } from "./tree.mjs";

const REPO = "ourostack/ouro-ui";
const DOCS_URL = "https://ui.ouroboros.bot/docs";

/** Components, from each folder's component.json (scripts/components.mts): item name, folder, file stem, export name. */
const components = readComponents();

/**
 * Repository-only folders: the screen-reader lane's specs (playwright.screen-reader.config.ts) need VoiceOver or NVDA,
 * which no app's CI has, the MCP App host harness builds the view and starts the example server from this repository,
 * and the probes (playwright.probes.config.ts) measure on a schedule, not in an app's tests.
 */
const repoOnlyDirs = ["registry/ouro/e2e/screen-reader/", "registry/ouro/e2e/mcp-app-host/", "registry/ouro/e2e/probes/"];

/** Packages every app already has. */
const appPackages = new Set(["react", "react-dom"]);

/** Packages an import needs alongside it (peer dependencies). */
const companions: Record<string, string[]> = { "@storybook/react-vite": ["storybook"] };

/**
 * Animation and gesture libraries no shipped item may depend on (MC-16 in ouro-ui-core's standard/hx/motion-craft.md): Ouro's
 * motion is CSS transitions on the theme's tokens, and its gesture settles are lib/ouro/spring.ts and lib/ouro/use-drag.ts, so a
 * library added to make motion pass is a dependency every app pays for. A scope (`@react-spring/`) covers each package in it.
 */
export const animationLibraries = [
  "motion", "framer-motion", "@motionone/", "gsap", "@gsap/", "react-spring", "@react-spring/", "animejs", "popmotion", "@formkit/auto-animate",
  "react-transition-group", "react-motion", "velocity-animate", "@use-gesture/", "lottie-web", "lottie-react", "@lottiefiles/", "@rive-app/", "theatre", "@theatre/",
];

/** The animation or gesture libraries (`animationLibraries`) among an item's dependencies, as the item names them. */
export function animationDependencies(item: { dependencies?: string[] | undefined }): string[] {
  return (item.dependencies ?? []).filter((dependency) => {
    const name = dependency.replace(/(?<=.)@[^@/]*$/, "");
    return animationLibraries.some((library) => (library.endsWith("/") ? name.startsWith(library) : name === library));
  });
}

/**
 * The files an app adds to run the shipped tests and specs, exactly as the ouro-testing
 * docs message prints them. test/install-fixture-tests holds these files verbatim (the registry
 * test checks), so the install test proves the docs work.
 */
export const testingSetup: Record<string, string> = {
  "vitest.config.ts": [
    'import { defineConfig, mergeConfig } from "vitest/config";',
    'import viteConfig from "./vite.config.ts";',
    'import { ouroTestProjects } from "./src/lib/ouro/testing/vitest.ts";',
    "",
    "// A dependency found mid-run reloads the page and drops the next test file, so bundle it up front.",
    "export default mergeConfig(",
    "  viteConfig,",
    "  defineConfig({",
    '    optimizeDeps: { include: ["class-variance-authority", "cn", "@base-ui/react/button"] },',
    '    test: { projects: ouroTestProjects({ css: "./src/index.css" }) },',
    "  }),",
    ");",
    "",
  ].join("\n"),
  ".storybook/main.ts": 'export default { stories: ["../src/**/*.stories.@(ts|tsx)"], framework: "@storybook/react-vite" };\n',
  ".storybook/preview.ts": 'import "../src/index.css";\n',
  "playwright.config.ts": [
    'import { defineConfig, devices } from "@playwright/test";',
    "",
    "// Starts the app's Storybook, where Ouro UI's specs (e2e/ouro) open their stories.",
    "export default defineConfig({",
    '  testDir: "e2e",',
    "  projects: [",
    '    { name: "chromium", use: { ...devices["Desktop Chrome"], launchOptions: { args: ["--use-mock-keychain", "--password-store=basic"] }, trace: "retain-on-failure", screenshot: "only-on-failure" } },',
    '    { name: "webkit", use: { ...devices["Desktop Safari"], trace: "retain-on-failure", screenshot: "only-on-failure" } },',
    "  ],",
    "  webServer: {",
    '    command: "npx storybook dev -p 6006 --ci --no-open",',
    '    url: "http://localhost:6006/iframe.html",',
    '    reuseExistingServer: !process.env["CI"],',
    "    timeout: 180_000,",
    "  },",
    "});",
    "",
  ].join("\n"),
  "e2e/ouro-fixtures.ts": [
    "import { expect, test as base, type Page } from \"@playwright/test\";",
    "",
    "// Ouro UI's specs (e2e/ouro) take test and expect from this file. It is yours: export your",
    "// own fixtures here to run them with your setup. No Ouro UI item ships or overwrites it.",
    "// This one fails a test on any uncaught page error and attaches each page's performance timeline",
    "// (long tasks and animation frames, slow input events, layout shifts) to a failed test, beside",
    "// its trace and screenshot.",
    "export const test = base.extend<{ timeline: void }>({",
    "  timeline: [",
    "    async ({ context }, use, testInfo) => {",
    "      const pageErrors: string[] = [];",
    "      const watch = (page: Page) => {",
    "        page.on(\"pageerror\", (error) => {",
    "          pageErrors.push(error.message || String(error));",
    "        });",
    "      };",
    "      context.on(\"page\", watch);",
    "      for (const page of context.pages()) watch(page);",
    "      await context.addInitScript(() => {",
    "        const entries: Record<string, unknown>[] = [];",
    "        (window as unknown as { __ouroTimeline: unknown }).__ouroTimeline = entries;",
    "        for (const type of [\"longtask\", \"long-animation-frame\", \"event\", \"layout-shift\", \"paint\"]) {",
    "          try {",
    "            new PerformanceObserver((list) => {",
    "              for (const entry of list.getEntries()) entries.push({ ...(entry.toJSON() as object), type });",
    "            }).observe({ type, buffered: true, ...(type === \"event\" ? { durationThreshold: 16 } : {}) });",
    "          } catch {",
    "            // This browser does not report that kind of entry.",
    "          }",
    "        }",
    "      });",
    "      await use();",
    "      const failed = testInfo.status !== testInfo.expectedStatus || pageErrors.length > 0;",
    "      if (!failed) return;",
    "      for (const [index, page] of context.pages().entries()) {",
    "        const entries = await page.evaluate(() => (window as unknown as { __ouroTimeline?: unknown }).__ouroTimeline ?? []).catch(() => []);",
    "        await testInfo.attach(`performance-timeline-${index}.json`, { body: JSON.stringify(entries, null, 1), contentType: \"application/json\" });",
    "      }",
    "      if (pageErrors.length > 0) throw new Error(`Uncaught page error(s):\\n${pageErrors.join(\"\\n\")}`);",
    "    },",
    "    { auto: true },",
    "  ],",
    "});",
    "export { expect };",
    "",
  ].join("\n"),
};

/**
 * The oldest test tooling the shipped tests are known to run on: the stack of the first app
 * that ran them on Vitest 4 (Spoonjoy, with the two changes docs/guides/testing.md gives), and
 * the axe-core audit checks for when it runs.
 * This repository's CI runs the versions in package.json. A -tests item names each package
 * without a version (see the header), and states these as ranges in meta.requires.
 */
export const toolingMinimum: Record<string, string> = {
  vitest: "4.1.11",
  "@vitest/browser-playwright": "4.1.11",
  playwright: "1.58.1",
  "@playwright/test": "1.58.1",
  storybook: "10.2.10",
  "@storybook/react-vite": "10.2.10",
  // The version this repository tested with before 8.3.8, whose fixes are to Vite itself: an app updates Vite on its own.
  vite: "8.3.2",
  // audit and the census check it when they run.
  "axe-core": axeMinimum,
};

/** What a -tests item does to an app's package.json. */
const toolingNote = claim(
  "It names Vitest, Playwright and Storybook without a version, so the CLI installs one only when your app lacks it and never changes a version you have.",
  { source: { test: "scripts/registry.test.mjs::devDependencies are named without a version, so the CLI installs it only when the app lacks it and never changes a version the app has" }, verify: { testExists: "scripts/registry.test.mjs::devDependencies are named without a version, so the CLI installs it only when the app lacks it and never changes a version the app has" } },
);

const TESTING_URL = `${DOCS_URL}/testing.md`;
/** Ouro AX's guide; each ax item's own page is ${DOCS_URL}/<item>.md, as a component's is. */
const AX_GUIDE_URL = `${DOCS_URL}/ax.md`;
const INSTALLING_URL = `${DOCS_URL}/installing.md`;

/**
 * The oldest tooling, as the ouro-testing docs state it. claim() takes only literals, so the
 * versions are written out here, and testingDocs refuses to build when one differs from toolingMinimum.
 */
const needs = claim(
  "Needs Vitest 4.1.11 or later in browser mode (@vitest/browser-playwright), Playwright 1.58.1 or later, axe-core 4.13.0 or later and, for the stories and specs, Storybook 10.2.10 or later.",
  {
    source: { file: "scripts/registry.mts" },
    verify: [
      { fileLine: "scripts/registry.mts", pattern: '^\\s+vitest: "4\\.1\\.11",$' },
      { fileLine: "scripts/registry.mts", pattern: '^\\s+playwright: "1\\.58\\.1",$' },
      { fileLine: "scripts/registry.mts", pattern: '^\\s+storybook: "10\\.2\\.10",$' },
      { fileLine: "registry/ouro/lib/ouro/testing/axe-version.ts", pattern: '^const axeMinimum = "4\\.13\\.0";$' },
    ],
  },
);

function testingDocs(): string {
  for (const [name, label] of [["vitest", "Vitest"], ["playwright", "Playwright"], ["axe-core", "axe-core"], ["storybook", "Storybook"]] as const) {
    if (!needs.includes(`${label} ${toolingMinimum[name]} or later`)) {
      throw new Error(`The ouro-testing docs name another ${name} minimum than toolingMinimum (${toolingMinimum[name]}). Update the needs sentence in scripts/registry.mts${name === "axe-core" ? " to match axeMinimum in registry/ouro/lib/ouro/testing/axe-version.ts" : " and toolingMinimum together"}.`);
    }
  }
  const file = (path: string) => `--- ${path}\n${testingSetup[path]}`;
  return [
    `${needs} ${claim(
      'Ouro UI\'s CI runs the Vitest, Playwright and Storybook of its own package.json; on Vitest 4, read "Vitest 4" in',
      {
        source: [{ file: "package.json" }, { file: "docs/guides/testing.md" }],
        verify: [{ ciJob: "ci", workflow: "ci.yml" }, { fileLine: "docs/guides/testing.md", pattern: "^## Vitest 4\\[\\^minimums\\]$" }],
      },
    )} ${TESTING_URL} first. ${claim(
      "No item sets a version: the CLI installs a package only when your app lacks it.",
      { source: { test: "scripts/registry.test.mjs::devDependencies are named without a version, so the CLI installs it only when the app lacks it and never changes a version the app has" }, verify: { testExists: "scripts/registry.test.mjs::devDependencies are named without a version, so the CLI installs it only when the app lacks it and never changes a version the app has" } },
    )}`,
    `${claim("The -tests items install Ouro UI's tests beside each component.", { source: { test: "scripts/registry.test.mjs::each component has an opt-in -tests item with its tests, type tests, stories and spec" }, verify: { testExists: "scripts/registry.test.mjs::each component has an opt-in -tests item with its tests, type tests, stories and spec" } })} To run the Vitest browser tests, add vitest.config.ts (use your components.json tailwind.css path for css), then run npx playwright install chromium webkit and npx vitest run:`,
    file("vitest.config.ts"),
    "The end-to-end specs in e2e/ouro open Ouro UI's stories in a Storybook. If your app has none, add these two files (use your stylesheet in preview.ts):",
    file(".storybook/main.ts") + file(".storybook/preview.ts"),
    "If your app has no Playwright config, add this one, which starts that Storybook and runs Chromium and WebKit:",
    file("playwright.config.ts"),
    `${claim("The specs take test and expect from e2e/ouro-fixtures.ts, a file of yours that no item ships, so no add overwrites it.", { source: { test: "scripts/registry.test.mjs::the install fixture's test setup uses exactly the files the ouro-testing docs print, and the bare fixture has none" }, verify: { testExists: "scripts/registry.test.mjs::the install fixture's test setup uses exactly the files the ouro-testing docs print, and the bare fixture has none" } })} Add it once; export your own fixtures from it to run the specs with your setup:`,
    file("e2e/ouro-fixtures.ts"),
    "Then run npx playwright test e2e/ouro. With a Playwright config of your own, start Storybook with npx storybook dev -p 6006 and run OURO_E2E_URL=http://localhost:6006 npx playwright test e2e/ouro.",
    `Docs: ${TESTING_URL}`,
  ].join("\n");
}

const foundation = [
  {
    name: "ouro-base",
    title: "Ouro base",
    css: "registry/ouro/theme/ouro-base.css",
    description: `${claim("Add it once per app, before your first component; no component installs it, so later adds never touch your stylesheet.", { source: { test: "scripts/registry.test.mjs::only ouro-base, ouro-plain and ouro-theme touch the app's stylesheet, and no other item installs them" }, verify: { testExists: "scripts/registry.test.mjs::only ouro-base, ouro-plain and ouro-theme touch the app's stylesheet, and no other item installs them" } })} ${claim(
      "What every Ouro UI component needs in the app's CSS: success and warning colors, a destructive foreground, the field border color (--input) and --radius when your theme has none, the motion tokens, the press utility, the keyframes for spinners, progress bars and skeletons, and --ouro-layer, the z-index of sheets and dialogs (50; raise it in a :root rule of your own if your app has fixed bars above z-50).",
      {
        source: [{ test: "scripts/install-check.test.mjs::a missing token, rule or file, or an unrewritten import, fails" }, { file: "registry/ouro/theme/ouro-base.css" }],
        verify: [
          { testExists: "scripts/install-check.test.mjs::a missing token, rule or file, or an unrewritten import, fails" },
          { testExists: "scripts/install-check.test.mjs::an install whose stylesheet lacks the field border color or the radius scale fails" },
          { fileLine: "registry/ouro/theme/ouro-base.css", pattern: "^\\s+--ouro-layer:\\s50;" },
        ],
      },
    )}`,
    docs: `Ouro UI's base tokens are in your CSS. Your theme's values win: a variable you already had keeps its value, and you edit the new ones like any shadcn variable. ${claim(
      "This add rewrote your stylesheet's spacing once (shadcn does that for any item with CSS); no component add touches it again.",
      { source: { test: "scripts/registry.test.mjs::only ouro-base, ouro-plain and ouro-theme touch the app's stylesheet, and no other item installs them" }, verify: { testExists: "scripts/registry.test.mjs::only ouro-base, ouro-plain and ouro-theme touch the app's stylesheet, and no other item installs them" } },
    )} Docs: ${INSTALLING_URL}`,
  },
  {
    name: "ouro-plain",
    title: "Ouro plain markup",
    css: "registry/ouro/theme/ouro-plain.css",
    description: `${claim(
      "Ouro UI's states as classes, for markup that is not an Ouro component, such as rows and controls a page builds as strings or prerenders to read without a script: the page's column and margins, the focus ring, a linked row, a disclosure, a skip link, actions shown on hover or focus, current links, toggles, segmented choices and options, and, for a site of plain pages, its type, spacing, header, footer and main button.",
      {
        source: [{ file: "registry/ouro/theme/ouro-plain.css" }, { test: "scripts/kits/source-rules.test.mjs::Ouro's focus and row classes for plain markup > exempts exactly the classes ouro-plain defines, and counts an app's own .ouro- class like any other" }],
        verify: [{ testExists: "scripts/kits/source-rules.test.mjs::Ouro's focus and row classes for plain markup > exempts exactly the classes ouro-plain defines, and counts an app's own .ouro- class like any other" }],
      },
    )} Add it once, after ouro-base, only if your app has such markup.`,
    docs: `Ouro UI's classes for plain markup are in your CSS: ouro-site, ouro-page, ouro-focus-ring, ouro-row, ouro-disclosure, ouro-skip-link, ouro-reveal, ouro-nav-link, ouro-toggle, ouro-segmented, ouro-option and the rest. Docs: ${INSTALLING_URL}`,
  },
  {
    name: "ouro-theme",
    title: "Ouro theme",
    css: "registry/ouro/theme/ouro-theme.css",
    description: "Ouro UI's own look, as a shadcn theme for :root and .dark. Skip it to keep your app's theme.",
    docs: `The Ouro theme replaced your theme's colors in :root and .dark. Docs: ${INSTALLING_URL}`,
  },
  {
    name: "ouro-lib",
    title: "Ouro lib",
    description: `${claim("Every helper in lib/ouro in one item.", { source: { test: "scripts/registry.test.mjs::ouro-tests installs every -tests item: the whole suite in one command" }, verify: { testExists: "scripts/registry.test.mjs::ouro-tests installs every -tests item: the whole suite in one command" } })} ${claim(
      "You don't need to add it: each component installs only the helpers it imports (the lib-<name> items).",
      { source: { test: "scripts/registry.test.mjs::each lib helper is its own item, so an item installs only the helpers it imports" }, verify: { testExists: "scripts/registry.test.mjs::each lib helper is its own item, so an item installs only the helpers it imports" } },
    )}`,
    docs: `${claim("Every Ouro UI helper is in lib/ouro.", { source: { test: "scripts/registry.test.mjs::ouro-tests installs every -tests item: the whole suite in one command" }, verify: { testExists: "scripts/registry.test.mjs::ouro-tests installs every -tests item: the whole suite in one command" } })} OuroProvider is optional; it routes internal hrefs through your router's link. Docs: ${INSTALLING_URL}`,
  },
  {
    name: "ouro-testing",
    title: "Ouro testing",
    description: `${claim("Installed with every -tests item; you don't need to add it.", { source: { test: "scripts/registry.test.mjs::each component has an opt-in -tests item with its tests, type tests, stories and spec" }, verify: { testExists: "scripts/registry.test.mjs::each component has an opt-in -tests item with its tests, type tests, stories and spec" } })} The test kit Ouro UI's tests use: Vitest browser projects with the drag, flick, tap, doubleTap, touchDrag, touchStep, pointerPress, emulateMedia, pageZoom, resetPageZoom, setPageZoom and restoreTouch commands, the rotate helper (which turns the phone viewport and resets Chromium's zoom; ${claim(
      "the ouro-touch project fails a test that leaves the page zoomed",
      { source: { test: "registry/ouro/lib/ouro/testing/commands.touch.test.ts::rotate names the test that had the page zoomed" }, verify: { testExists: "registry/ouro/lib/ouro/testing/commands.touch.test.ts::rotate names the test that had the page zoomed" } },
    )}), the act helper, the holdFrames helper (which holds animation frames and the clock still so a test steps a spring itself), the motion helpers (expectMotion, expectNoMotion, expectGestureSettle, expectTransition and parseDuration, ${claim("which prove exactly which CSS properties a state change runs on each part", { source: { test: "test/motion.test.ts::expectMotion > passes when exactly the declared properties run, waits for them and records them on the part" }, verify: { testExists: "test/motion.test.ts::expectMotion > passes when exactly the declared properties run, waits for them and records them on the part" } })}), watchAnnouncements (which records what live regions announce, so a test proves a message is heard once per change), axeExclude, and the end-to-end story helper.`,
    // Completed in buildRegistry, which knows the versions CI runs.
    docs: "",
  },
];

/** What a Node-only Ouro AX file needs in package.json, once, to import the shared kit: the imports entry it names. */
const AX_IMPORTS = `Its Node files import the shared Ouro AX files as #ouro-ax/<file>, so add that line to package.json once, with src/lib replaced by the folder your components.json lib alias points at: npm pkg set "imports.#ouro-ax/*=./src/lib/ouro/ax/*".`;

/**
 * The guardrail kits: files an app runs to hold itself to Ouro UI, not components. Each ships as
 * registry:file into the app's own folders (the census beside its end-to-end specs, the source
 * rule beside its scripts), with the tools they run on as devDependencies.
 */
const kits = [
  {
    name: "ouro-census",
    title: "Ouro census",
    description:
      `Optional: the census journey kit. A Playwright spec of yours lists the pages your app renders and the states a person can open on them; ${claim(
        "the census records the exact multiset of visible controls in each (role, name, Ouro marker, context) and fails on any change from the committed baseline, and on any unmarked control in a journey you enrol.",
        { source: [{ test: "scripts/kits/census-page.test.mjs::censusTests > fails a state whose page answers another status, redirects, or differs from the baseline" }, { test: "scripts/kits/census-update.test.mjs::checkCensusState > fails an enrolled journey on any unmarked control or unknown item, even when the baseline matches" }], verify: [{ testExists: "scripts/kits/census-page.test.mjs::censusTests > fails a state whose page answers another status, redirects, or differs from the baseline" }, { testExists: "scripts/kits/census-update.test.mjs::checkCensusState > fails an enrolled journey on any unmarked control or unknown item, even when the baseline matches" }] },
      )} ${claim("Unmarked controls may only fall, state by state.", { source: { test: "scripts/kits/census-update.test.mjs::the unmarked ratchet > refuses a rise in one state even when another state of the journey falls by as much" }, verify: { testExists: "scripts/kits/census-update.test.mjs::the unmarked ratchet > refuses a rise in one state even when another state of the journey falls by as much" } })} ${claim(
        "It installs e2e/ouro-census/ (the spec helper, the merge, the baseline update and a comparison of two runs).",
        { source: { test: "scripts/kits/census-compare.test.mjs::census-compare.mjs > fails, naming every difference, when two runs differ" }, verify: { testExists: "scripts/kits/census-compare.test.mjs::census-compare.mjs > fails, naming every difference, when two runs differ" } },
      )}`,
    docs: `The census kit is in e2e/ouro-census/. Call censusTests({ test, journeys, projects, componentsDir }) from a spec of yours, merge each run with node e2e/ouro-census/census-merge.mjs, and accept a change with node e2e/ouro-census/census-update.mjs <run-id | file>. Docs: ${DOCS_URL}/guardrails.md`,
  },
  {
    name: "ouro-source-rules",
    title: "Ouro source rules",
    description:
      `Optional: the hand-rolled-control source rule. ${claim(
        "It reads your app's source with the TypeScript compiler and its stylesheets with PostCSS, and finds the controls still built by hand (a raw <button>, <a>, <input>, a click handler on a <div>, another UI library's control, control-state styling) and every component that wraps one, as fingerprints held to a committed baseline that may only shrink.",
        { source: [{ test: "scripts/kits/source-rules.test.mjs::the ratchet against real changes > counts every hop of a wrapper chain, and terminates on a cycle" }, { test: "scripts/kits/source-rules.test.mjs::main > refuses to write a rise against the base ref without a reason" }], verify: [{ testExists: "scripts/kits/source-rules.test.mjs::the ratchet against real changes > counts every hop of a wrapper chain, and terminates on a cycle" }, { testExists: "scripts/kits/source-rules.test.mjs::main > refuses to write a rise against the base ref without a reason" }] },
      )} It installs scripts/ouro-source-rules.mjs.`,
    docs: `The source rule is scripts/ouro-source-rules.mjs. Run node scripts/ouro-source-rules.mjs --write-baseline once to record where your app starts, then node scripts/ouro-source-rules.mjs in CI (with --base <ref> on pull requests). Docs: ${DOCS_URL}/guardrails.md`,
  },
  {
    name: "ouro-check",
    title: "Ouro check",
    description:
      `Optional: the screen check. ${claim(
        "It opens every page of a built folder or a URL in headless Chromium at every screen size from 320 to 3840 wide, light and dark, and finds overlap, sideways scroll, clipped text, blurry pictures, pictures that fade into the page and serious axe-core violations, and long lines only where ouro-check.json declares a measure, and narrow text where a max-width holds prose well short of its column, each with a captioned close-up and a contact sheet per page.",
        {
          source: [{ test: "scripts/check/check.test.mts::Ouro check > finds each rule on its fail page and nothing on any pass page, with a report, a contact sheet and close-ups" }, { file: "registry/ouro/check/run.ts" }],
          verify: [
            { testExists: "scripts/check/check.test.mts::Ouro check > finds each rule on its fail page and nothing on any pass page, with a report, a contact sheet and close-ups" },
            { fileLine: "registry/ouro/check/run.ts", pattern: "^  \\[320, 640\\], " },
            { fileLine: "registry/ouro/check/run.ts", pattern: "\\[3840, 2160\\],$" },
          ],
        },
      )} ${claim("It measures layout shift while loading, the time to the first content and each press's time to paint, each against a budget, and records each number in its report.", {
        source: { test: "scripts/check/check.test.mts::Ouro check > measures layout shift, first content and each press against their budgets, presses at one size and theme, and records each number" },
        verify: { testExists: "scripts/check/check.test.mts::Ouro check > measures layout shift, first content and each press against their budgets, presses at one size and theme, and records each number" },
      })} ${claim("A run split with --shard k/n and joined with merge finds what one run does.", { source: { test: "scripts/check/check.test.mts::Ouro check > a sharded run, merged, finds what one run does, with every shot, and a config gates the merge again" }, verify: { testExists: "scripts/check/check.test.mts::Ouro check > a sharded run, merged, finds what one run does, with every shot, and a config gates the merge again" } })} ${claim("Its fades.ts finds every gradient used as a mask in your source, and every wash laid over a picture, so no picture fades into the page.", { source: { test: "scripts/check/fades.test.mts::the fade check > finds a gradient mask in a stylesheet: mask-image, -webkit-mask-image, mask and -webkit-mask, over several lines too" }, verify: { testExists: "scripts/check/fades.test.mts::the fade check > finds a gradient mask in a stylesheet: mask-image, -webkit-mask-image, mask and -webkit-mask, over several lines too" } })} It installs scripts/ouro/check/.`,
    docs: `${claim("Ouro check is in scripts/ouro/check/, outside your TypeScript project, so tsc -b does not read its Node imports.", { source: { test: "scripts/check-vite-types.test.mjs::a Vite app type-checks with Ouro check and Ouro images installed where the CLI puts them, outside src, and fails with their Node files in src" }, verify: { testExists: "scripts/check-vite-types.test.mjs::a Vite app type-checks with Ouro check and Ouro images installed where the CLI puts them, outside src, and fails with their Node files in src" } })} Build your app, run node scripts/ouro/check/check.ts <built folder | URL> and fix what it reports. ${AX_IMPORTS} Run node scripts/ouro/check/fades.ts src to find a picture that fades into the page in your source. To script a Mac or Windows app's first run from a fresh machine, import FirstRunSession and DETOURS from scripts/ouro/check/first-run.ts, and on Windows windowsSystem and buildWindowsEyes too; managedMac plays a managed Mac's SSO extension. Docs: ${DOCS_URL}/guardrails.md`,
    uses: ["axe-core", "playwright"],
  },
  {
    name: "ouro-images",
    title: "Ouro images",
    description: `Optional: the picture sizes. ${claim(
      "It writes each raster picture in a folder as AVIF and WebP at each width up to its own, with sharp, and images.json with the srcset of each, for a <picture> element.",
      { source: { test: "scripts/images/images.test.mts::Ouro images > writes each picture as AVIF and WebP at each width, and a manifest with the srcset of each" }, verify: { testExists: "scripts/images/images.test.mts::Ouro images > writes each picture as AVIF and WebP at each width, and a manifest with the srcset of each" } },
    )} It installs scripts/ouro/images/.`,
    docs: `Ouro images is in scripts/ouro/images/. Run node scripts/ouro/images/images.ts <folder of pictures> --out public/images --base /images/ and draw each picture from images.json. ${AX_IMPORTS} Docs: ${DOCS_URL}/guardrails.md`,
  },
  {
    name: "ouro-feel-probe",
    title: "Ouro Feel probe",
    description: `Optional: Ouro Feel's probe, ${claim("one plain script that measures list behavior and six chrome checks, with element-level device-pixel evidence.", {
      source: { test: "scripts/registry.test.mjs::ouro-feel-probe ships one plain script with the chrome measures, built from its source modules" },
      verify: { testExists: "scripts/registry.test.mjs::ouro-feel-probe ships one plain script with the chrome measures, built from its source modules" },
    })} It installs scripts/ouro/feel/ouro-feel-probe.js.`,
    docs: `Ouro Feel's probe is scripts/ouro/feel/ouro-feel-probe.js. Put it first in the page you measure, before the page's own scripts (inject it into your web view, or serve it with data-ouro-feel-bridge), and call window.ouroFeel.watch or window.ouroFeel.layoutStability from your cases. Docs: ${DOCS_URL}/guardrails.md`,
  },
  {
    name: "ouro-feel-judge",
    title: "Ouro Feel judge",
    description: "Optional: Ouro Feel's judge, a pure Node script that holds a case's measures to its limits (at most, at least or exactly), fails a measure that is missing or unmeasured with its reason, and leaves a limit for another leg out. It installs scripts/ouro/feel/ouro-feel-judge.ts.",
    docs: `Ouro Feel's judge is scripts/ouro/feel/ouro-feel-judge.ts. Call judgeCase(measures, limits, leg) for a case's checks and casePasses(checks) for its verdict. The limits come from ouro-feel-limits. Docs: ${DOCS_URL}/guardrails.md`,
  },
  {
    name: "ouro-feel-limits",
    title: "Ouro Feel limits",
    description: "Optional: Ouro Feel's limits as data: the list meter's, which cases hold which of them, and the budgets of MessageList, Composer and Picture. It installs scripts/ouro/feel/ouro-feel-limits.json.",
    docs: `Ouro Feel's limits are scripts/ouro/feel/ouro-feel-limits.json. Read meter for the list meter's limits and components for each component's budget, and hold them with ouro-feel-judge. Docs: ${DOCS_URL}/guardrails.md`,
  },
];

type FileType = "registry:ui" | "registry:component" | "registry:lib" | "registry:file";
interface RegistryFile {
  path: string;
  type: FileType;
  target: string;
}
interface CssVars {
  light?: Record<string, string>;
  dark?: Record<string, string>;
  theme?: Record<string, string>;
}
type CssTree = { [key: string]: string | CssTree };
export interface RegistryItem {
  name: string;
  type: string;
  title: string;
  description: string;
  /** What the CLI prints after an add. The helper items (lib-*) have none, so an add prints one line per component, not one per helper. */
  docs?: string;
  dependencies?: string[];
  devDependencies?: string[];
  registryDependencies?: string[];
  /** requires: the oldest version of each devDependency the item's files run on, as ranges. */
  meta?: { requires: Record<string, string> };
  files?: RegistryFile[];
  cssVars?: CssVars;
  css?: CssTree;
}
export interface Registry {
  $schema: string;
  name: string;
  homepage: string;
  version?: string;
  items: RegistryItem[];
}

const libDir = "registry/ouro/lib/ouro/";
/** The item with the index of the usage pages, which every component installs (scripts/kit-pages.mts). */
const INDEX_ITEM = "ouro-index";
const testingDir = "registry/ouro/lib/ouro/testing/";
const e2eDir = "registry/ouro/e2e/ouro/";
const themeDir = "registry/ouro/theme/";
const censusDir = "registry/ouro/census/";
/** Ouro Feel's probe, built from its source modules by feelProbeScript. */
const feelDir = "registry/ouro/feel/";
const FEEL_PROBE = `${feelDir}ouro-feel-probe.js`;
const FEEL_LAYOUT_SOURCE = "feel/layout-stability.ts";
const FEEL_TRANSITION_SOURCE = "feel/transition-check.ts";
/** What the layout sampler and inspect() share to judge overlap, inlined into both. */
const FEEL_OVERLAPS_SOURCE = "feel/overlaps.ts";
/** The bounded move context the layout sampler's boot findings carry, inlined once into the layout block. */
const FEEL_MOVE_CONTEXT_SOURCE = "feel/move-context.ts";
const FEEL_SOURCES = [
  "feel/probe/inspection.ts",
  "feel/probe/chrome/common.ts",
  "feel/probe/chrome/agent-presence.ts",
  "feel/probe/chrome/elevation-mismatch.ts",
  "feel/probe/chrome/ghost-avatar-gutter.ts",
  "feel/probe/chrome/floating-plane-tangent.ts",
  "feel/probe/chrome/label-grouping.ts",
  "feel/probe/chrome/nested-surface.ts",
  "feel/probe/chrome/opaque-scroll-shelf.ts",
  "feel/probe/chrome/pane-edge-mismatch.ts",
  "feel/probe/chrome/text-off-center.ts",
  "feel/probe/chrome/index.ts",
  // The settle-jump measure reads Ouro's own spring, so its thresholds follow the spring's defaults.
  "registry/ouro/lib/ouro/spring.ts",
  "feel/probe/hard-cut.ts",
  "feel/probe/motion.ts",
  "feel/probe/probe.ts",
];
const sourceRulesDir = "registry/ouro/source-rules/";
// A page pattern: a whole page built from the components, which an app installs into its own components folder and
// changes, as shadcn's blocks are. One folder each: registry/ouro/patterns/<name>/<name>.tsx.
const patternsDir = "registry/ouro/patterns/";
const PATTERNS_URL = "https://ui.ouroboros.bot/docs/patterns.md";

/** The item that ships an ax file. help.ts is part of ax-cli, which renders it. */
function axItem(rest: string): string {
  if (rest.startsWith("fixtures/flows-")) return "ax-flows-tests";
  if (rest.startsWith("fixtures/")) return "ax-xray-tests";
  if (rest === "example-cli.ts") return "ax-example";
  if (rest === "ax-moved.d.ts") return "ax-command";
  const stem = rest.replace(/\.test\.mts$|\.kit\.mts$|\.ts$/, "");
  // ax-command.ts and ax-claims.ts keep the item names their old files had, so the prefix goes.
  const owner = stem === "help" ? "cli" : stem.replace(/^ax-/, "");
  return rest.endsWith(".test.mts") ? `ax-${owner}-tests` : `ax-${owner}`;
}

/** How a file that installs outside src imports a shared Ouro AX file: the package's imports entry for the kit. */
const axImport = "#ouro-ax/";

/** Test-runner packages, which only the -tests items and ouro-testing may import. */
const testTooling = /^(storybook|@storybook\/.*|vitest|@vitest\/.*|playwright|@playwright\/.*)$/;

/** "Vitest browser tests, type tests, stories and Playwright spec", for the kinds of file present. */
function fileKinds(paths: string[]): string {
  const kinds = [
    paths.some((path) => /\.test\.tsx?$/.test(path)) && "Vitest browser tests",
    paths.some((path) => path.endsWith(".test-d.ts")) && "type tests",
    paths.some((path) => path.endsWith(".stories.tsx")) && "stories",
    paths.some((path) => path.endsWith(".spec.ts")) && "Playwright spec",
    // A Node-only lib file (outside ax/) tests through node --test, like Ouro AX's own files.
    paths.some((path) => path.endsWith(".test.mts")) && "node:test tests",
  ].filter((kind): kind is string => Boolean(kind));
  return kinds.length === 1 ? kinds[0]! : `${kinds.slice(0, -1).join(", ")} and ${kinds.at(-1)}`;
}

const devFile = /\.(test|touch\.test)\.tsx?$|\.test-d\.ts$|\.stories\.tsx$|\.spec\.ts$|\.test\.mts$/;

/** The item that ships a lib/ouro file: lib-<stem>, or lib-<stem>-tests for the helper's tests. */
function libItem(file: string): string {
  // The claims checker is a Node script that ships with claim(), the helper it checks.
  if (file === "claims-check.mjs") return "lib-claims";
  const stem = file.replace(/(\.touch)?\.test\.tsx?$|\.d\.ts$|\.tsx?$|\.test\.mts$|\.usage\.md$/, "");
  return devFile.test(file) ? `lib-${stem}-tests` : `lib-${stem}`;
}

/** The item that ships a registry file, or null for a repository-only file. Throws for a file no item claims. */
export function itemForFile(path: string): string | null {
  if (path === INDEX_PATH) return INDEX_ITEM;
  if (repoOnly.has(path) || repoOnlyDirs.some((dir) => path.startsWith(dir))) return null;
  const file = path.split("/").at(-1)!;
  if (path.startsWith(themeDir)) {
    const css = foundation.find((entry) => entry.css === path);
    if (css) return css.name;
  } else if (path.startsWith(axDir)) {
    return axItem(path.slice(axDir.length));
  } else if (path.startsWith(censusDir)) {
    return "ouro-census";
  } else if (path.startsWith(sourceRulesDir)) {
    return "ouro-source-rules";
  } else if (path.startsWith(checkDir)) {
    return "ouro-check";
  } else if (path.startsWith(patternsDir)) {
    const [folder, name] = path.slice(patternsDir.length).split("/");
    if (name === `${folder}.tsx`) return folder!;
  } else if (path.startsWith(imagesDir)) {
    return "ouro-images";
  } else if (path.startsWith(feelDir)) {
    if (file === "ouro-feel-judge.ts") return "ouro-feel-judge";
    if (file === "ouro-feel-limits.json") return "ouro-feel-limits";
    return "ouro-feel-probe";
  } else if (path.startsWith(testingDir) || path === `${e2eDir}story.ts`) {
    return "ouro-testing";
  } else if (path.startsWith(libDir) && !path.slice(libDir.length).includes("/")) {
    return libItem(file);
  } else if (path.startsWith(e2eDir)) {
    const stem = file.replace(/\.spec\.ts$/, "");
    const component = components.find((entry) => entry.stem === stem);
    if (component && file.endsWith(".spec.ts")) return `${component.name}-tests`;
  } else if (path.startsWith(componentsDir)) {
    const folder = path.slice(componentsDir.length).split("/")[0];
    const component = components.find(
      (entry) =>
        entry.folder === folder &&
        (new RegExp(`^${entry.stem}(-parts|-styles|-loader|-lazy)?\\.(tsx|ts|test\\.tsx|touch\\.test\\.tsx|test-d\\.ts|stories\\.tsx|usage\\.md)$`).test(file) ||
          // A test file of its own, for a case that needs fresh module state: dialog.first-mount.touch.test.tsx.
          new RegExp(`^${entry.stem}\\.[a-z][a-z-]*\\.(test|touch\\.test)\\.tsx$`).test(file)),
    );
    if (component) return devFile.test(file) ? `${component.name}-tests` : component.name;
  }
  throw new Error(`${path}: no item ships this file. Add it to an item (scripts/registry.mts), or to scripts/repo-only.mjs.`);
}

function fileEntry(path: string): RegistryFile {
  const { type, target } = codeEntry(path);
  // The CLI parses every other type as TSX, which a Markdown page is not: in an app with "tsx": false the add would fail.
  return { path, type: path.endsWith(".md") ? "registry:file" : type, target };
}

function codeEntry(path: string): RegistryFile {
  const file = path.split("/").at(-1)!;
  if (path.startsWith(e2eDir)) return { path, type: "registry:file", target: `~/e2e/ouro/${file}` };
  if (path.startsWith(censusDir)) return { path, type: "registry:file", target: `~/e2e/ouro-census/${file}` };
  if (path.startsWith(sourceRulesDir)) return { path, type: "registry:file", target: `~/scripts/ouro-${file}` };
  if (path.startsWith(checkDir)) return { path, type: "registry:file", target: `~/scripts/ouro/check/${file}` };
  if (path.startsWith(patternsDir)) return { path, type: "registry:component", target: `@components/patterns/${file}` };
  if (path.startsWith(imagesDir)) return { path, type: "registry:file", target: `~/scripts/ouro/images/${file}` };
  if (path.startsWith(feelDir)) return { path, type: "registry:file", target: `~/scripts/ouro/feel/${file}` };
  if (path.startsWith(libDir)) return { path, type: "registry:lib", target: `@lib/ouro/${path.slice(libDir.length)}` };
  if (path.startsWith(axDir)) {
    const rest = path.slice(axDir.length);
    return axMovesOut(rest) ? { path, type: "registry:file", target: `~/scripts/ouro/ax/${rest}` } : { path, type: "registry:lib", target: `@lib/ouro/ax/${rest}` };
  }
  const target = `@components/ouro/${path.slice(componentsDir.length)}`;
  return { path, type: devFile.test(file) ? "registry:component" : "registry:ui", target };
}

/**
 * Converts a theme CSS file to shadcn's item format: :root and .dark colors and @theme inline
 * to cssVars; --ouro-* tokens, @utility, @layer base, @supports, @container, @property and @keyframes to css; @font-face stays out of the item.
 */
export function cssToItem(source: string): { cssVars: CssVars; css?: CssTree } {
  const cssVars: Required<CssVars> = { light: {}, dark: {}, theme: {} };
  const css: CssTree = {};
  const clean = (value: string) => value.replace(/\s+/g, " ").trim();
  // postcss keeps `!important` apart from the value, so a declaration written with it would lose it in the item.
  const valueOf = (decl: postcss.Declaration) => clean(decl.important ? `${decl.value} !important` : decl.value);
  // A file may open the same at-rule twice (`@supports not (corner-shape: squircle)` sets the 0.7 radius factor in one
  // block and draws the surfaces in another): the second block joins the first, rule by rule, instead of replacing it,
  // or the first block's rules never reach the item.
  const put = (key: string, rules: CssTree) => {
    const into = (css[key] ??= {}) as CssTree;
    for (const [selector, body] of Object.entries(rules)) {
      const had = into[selector];
      into[selector] = had && typeof had === "object" && typeof body === "object" ? { ...had, ...body } : body;
    }
  };
  const declarations = (node: postcss.Container, where: string, customOnly: boolean) => {
    const out: Record<string, string> = {};
    node.each((child) => {
      if (child.type === "comment") return;
      if (child.type !== "decl") throw new Error(`${where}: only declarations are supported, found ${child.toString().split("\n")[0]}`);
      if (customOnly && !child.prop.startsWith("--")) throw new Error(`${where}: only custom properties are supported, found ${child.prop}`);
      out[customOnly ? child.prop.slice(2) : child.prop] = valueOf(child);
    });
    return out;
  };
  postcss.parse(source).each((node) => {
    if (node.type === "comment") return;
    if (node.type === "rule" && (node.selector === ":root" || node.selector === ".dark")) {
      // Colors go to cssVars, which the CLI also maps in `@theme inline` (--color-*). The
      // --ouro-* tokens are not colors: as cssVars they would get a self-referential
      // `--ouro-x: var(--ouro-x)` mapping, so they go to css under the same selector.
      for (const [name, value] of Object.entries(declarations(node, node.selector, true))) {
        if (name.startsWith("ouro-")) {
          const rule = (css[node.selector] ??= {}) as CssTree;
          rule[`--${name}`] = value;
        } else {
          cssVars[node.selector === ":root" ? "light" : "dark"][name] = value;
        }
      }
    } else if (node.type === "atrule" && node.name === "theme" && node.params === "inline") {
      Object.assign(cssVars.theme, declarations(node, "@theme inline", true));
    } else if (node.type === "atrule" && node.name === "utility") {
      const utility: CssTree = {};
      node.each((child) => {
        if (child.type === "comment") return;
        if (child.type === "rule") utility[clean(child.selector)] = declarations(child, `@utility ${node.params} ${child.selector}`, false);
        else if (child.type === "decl") utility[child.prop] = valueOf(child);
        else if (child.type === "atrule" && child.name === "media") utility[`@media ${child.params}`] = declarations(child, `@utility ${node.params} @media ${child.params}`, false);
        else throw new Error(`@utility ${node.params}: unsupported ${child.toString().split("\n")[0]}; use declarations or supported nested rules.`);
      });
      css[`@utility ${node.params}`] = utility;
    } else if (node.type === "atrule" && node.name === "layer" && node.params === "base") {
      const rules: CssTree = {};
      node.each((rule) => {
        if (rule.type === "rule") rules[rule.selector] = declarations(rule, `@layer base ${rule.selector}`, false);
        else if (rule.type === "atrule" && rule.name === "media") {
          const media: CssTree = {};
          rule.each((inner) => {
            if (inner.type === "rule") media[inner.selector] = declarations(inner, `@layer base @media ${rule.params} ${inner.selector}`, false);
          });
          rules[`@media ${rule.params}`] = media;
        }
      });
      put("@layer base", rules);
    } else if (node.type === "atrule" && (node.name === "supports" || node.name === "container")) {
      const rules: CssTree = {};
      node.each((rule) => {
        if (rule.type === "rule") rules[rule.selector] = declarations(rule, `@${node.name} ${node.params} ${rule.selector}`, false);
      });
      put(`@${node.name} ${node.params}`, rules);
    } else if (node.type === "rule" && node.selector.startsWith(':root[')) {
      css[clean(node.selector)] = declarations(node, node.selector, false);
    } else if (node.type === "atrule" && node.name === "keyframes") {
      const frames: CssTree = {};
      node.each((frame) => {
        if (frame.type === "rule") frames[frame.selector] = declarations(frame, `@keyframes ${node.params}`, false);
      });
      css[`@keyframes ${node.params}`] = frames;
    } else if (node.type === "atrule" && node.name === "font-face") {
      // The shadcn CLI cannot add declarations to a bare at-rule (it parses each value as a rule and fails), so the face ships in the plain stylesheets.
    } else if (node.type === "atrule" && node.name === "property") {
      css[`@property ${node.params}`] = declarations(node, `@property ${node.params}`, false);
    } else {
      const name = node.type === "atrule" ? `@${node.name}` : node.type === "rule" ? node.selector : node.type;
      throw new Error(`Unsupported CSS in a theme file: ${name}. shadcn items carry :root, .dark, @theme inline, @utility, @layer base, @supports, @container, @property, @font-face and @keyframes.`);
    }
  });
  const vars = Object.fromEntries(Object.entries(cssVars).filter(([, values]) => Object.keys(values).length > 0)) as CssVars;
  return Object.keys(css).length > 0 ? { cssVars: vars, css } : { cssVars: vars };
}

/** The modules a file imports, statically or dynamically; an import written in a comment does not count. */
function importsOf(source: string): string[] {
  return ts.importedFiles("source.ts", source);
}

function packageName(specifier: string): string | null {
  if (specifier.startsWith(".") || specifier.startsWith("@/") || specifier.startsWith("node:")) return null;
  const parts = specifier.split("/");
  const name = specifier.startsWith("@") ? `${parts[0]}/${parts[1]}` : parts[0]!;
  return appPackages.has(name) ? null : name;
}

/** The registry file an `@/registry/...` import resolves to. */
function resolveRegistryImport(specifier: string, files: string[]): string {
  const base = specifier.slice(2);
  const match = files.find((file) => file === base || file.replace(/\.(tsx?|d\.ts)$/, "") === base);
  if (!match) throw new Error(`Import ${specifier} resolves to no registry file.`);
  return match;
}

function listFiles(root: string): string[] {
  const files = treeFiles(join(root, "registry"))
    .filter((file) => ![".DS_Store", MANIFEST].includes(basename(file)))
    .map((file) => `registry/${file}`);
  // Ouro Feel's built probe, listed before a run has built it, as in a fresh checkout.
  return FEEL_SOURCES.every((path) => existsSync(join(root, path))) ? [...new Set([...files, FEEL_PROBE])] : files;
}

/** A doc page's first sentence (its catalog line). */
function firstSentence(root: string, title: string): string {
  const doc = readFileSync(join(root, "docs", `${title}.md`), "utf8");
  const paragraph = doc.split(`# ${title}\n\n`)[1]?.split("\n\n")[0];
  const sentence = paragraph?.match(/^(.+?[.!?])(\s|$)/)?.[1];
  if (!sentence) throw new Error(`docs/${title}.md has no purpose sentence; run pnpm run docs.`);
  return sentence;
}

export function buildRegistry(root: string): Registry {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const tested: Record<string, string> = { ...pkg.dependencies, ...pkg.devDependencies };
  const pin = (name: string) => {
    const range = tested[name];
    if (!range) throw new Error(`${name} is imported by a registry file but is not in package.json, so it is untested.`);
    const exact = /^\d+\.\d+\.\d+$/.test(range) ? `^${range}` : range;
    if (!/^\^\d+\.\d+\.\d+$/.test(exact)) throw new Error(`${name}@${range}: pin a caret range (^x.y.z) in package.json.`);
    return `${name}@${exact}`;
  };

  const all = listFiles(root);
  const unwritten = [INDEX_PATH, ...components.map((entry) => usagePath(`${componentsDir}${entry.folder}/${entry.stem}.tsx`))].filter((path) => !all.includes(path));
  if (unwritten.length > 0) throw new Error(`${unwritten.join(", ")} ${unwritten.length === 1 ? "is" : "are"} not written yet; run pnpm run docs.`);
  const owner = new Map(all.map((file) => [file, itemForFile(file)]));
  const shipped = (name: string) => all.filter((file) => owner.get(file) === name && !file.endsWith(".css"));
  // A lib-tests item outside ax/ whose only files are .test.mts runs through node --test, like
  // Ouro AX: it names neither ouro-testing nor Vitest, Playwright or Storybook.
  const nodeTestOnly = (name: string) => shipped(name).every((file) => file.endsWith(".test.mts"));

  const items: RegistryItem[] = [];
  // One item per helper in lib/ouro, and one for its tests when it has any.
  const libNames = [...new Set(all.map((file) => owner.get(file)).filter((name): name is string => Boolean(name?.startsWith("lib-"))))].sort();
  const libs = libNames.filter((name) => !name.endsWith("-tests"));
  const libFile = (name: string) => shipped(name).find((file) => !file.endsWith(".md"))!.slice(libDir.length);
  const testsItems = [
    ...libNames.filter((name) => name.endsWith("-tests")).map((name) => ({ name, title: `${name.slice(0, -6)} tests`, of: name.slice(0, -6) })),
    ...components.map((entry) => ({ name: `${entry.name}-tests`, title: `${entry.title} tests`, of: entry.name })),
  ];
  const libTests = testsItems.filter((entry) => entry.name.startsWith("lib-")).map((entry) => entry.name);
  const axNames = [...new Set(all.map((file) => owner.get(file)).filter((name): name is string => Boolean(name?.startsWith("ax-"))))].sort();
  const axRuntime = axNames.filter((name) => !name.endsWith("-tests"));
  const axTests = axNames.filter((name) => name.endsWith("-tests"));
  /** An ax item's purpose: the first sentence of the first JSDoc comment in its main file. */
  const axPurpose = (name: string) => {
    const main = shipped(name).find((path) => path.endsWith(`/${name.slice(3)}.ts`) || path.endsWith(`/${name}.ts`)) ?? shipped(name)[0]!;
    const comment = readFileSync(join(root, main), "utf8").match(/\/\*\*([\s\S]*?)\*\//)?.[1] ?? "";
    const text = comment.replace(/^\s*\* ?/gm, " ").replace(/\s+/g, " ").trim();
    const sentence = text.match(/^(.+?[.!?])(\s|$)/)?.[1];
    if (!sentence) throw new Error(`${main} has no purpose sentence: give it a /** ... */ comment.`);
    return sentence;
  };
  const patterns = [...new Set(all.filter((file) => file.startsWith(patternsDir)).map((file) => owner.get(file)!))].sort();
  /** A pattern's purpose: the first sentence of the JSDoc on its exported page. */
  const patternPurpose = (name: string) => {
    const source = readFileSync(join(root, `${patternsDir}${name}/${name}.tsx`), "utf8");
    const comment = source.match(/\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*export function/)?.[1] ?? "";
    const text = comment.replace(/^\s*\* ?/gm, " ").replace(/\s+/g, " ").trim();
    const sentence = text.match(/^(.+?[.!?])(\s|$)/)?.[1];
    if (!sentence) throw new Error(`${patternsDir}${name}/${name}.tsx has no purpose sentence: give its exported page a /** ... */ comment.`);
    return sentence;
  };
  const entries = [
    ...foundation.map((entry) => ({ ...entry, kind: "foundation" as const, ...(entry.name === "ouro-testing" ? { docs: testingDocs() } : {}) })),
    ...libs.map((name) => ({
      name,
      title: name,
      kind: "lib" as const,
      description:
        name === "lib-ouro-provider"
          ? `OuroProvider, ${claim("which routes every href through your router's link and groups tooltips", {
              source: [{ test: "registry/ouro/lib/ouro/ouro-provider.test.tsx::OuroProvider and useOuro > supplies a custom linkComponent, including a ref" }, { test: "registry/ouro/components/ouro/tooltip/tooltip.test.tsx::Tooltip delay group > opens a neighbour instantly once one tooltip is showing, inside OuroProvider" }],
              verify: [{ testExists: "registry/ouro/lib/ouro/ouro-provider.test.tsx::OuroProvider and useOuro > supplies a custom linkComponent, including a ref" }, { testExists: "registry/ouro/components/ouro/tooltip/tooltip.test.tsx::Tooltip delay group > opens a neighbour instantly once one tooltip is showing, inside OuroProvider" }],
            })}. ${claim("It comes with every component that renders links and with tooltip", { source: { test: "scripts/registry.test.mjs::a component that renders links brings OuroProvider, which only the app imports" }, verify: { testExists: "scripts/registry.test.mjs::a component that renders links brings OuroProvider, which only the app imports" } })}; add it by name when your app has neither and you want the provider. The helper lib/ouro/ouro-provider.tsx.`
          : name === "lib-claims"
            ? `${claim(
                "claim(), which marks a sentence of your copy with its primary source and a check, and the checker that lints your Markdown and copy and runs those checks (node <your lib folder>/ouro/claims-check.mjs check, on Node 22.18 or later).",
                {
                  source: [{ test: "scripts/claims.test.mjs::the claims checker ships in lib-claims and runs in an app" }, { spec: "https://nodejs.org/api/typescript.html#type-stripping" }],
                  verify: [{ testExists: "scripts/claims.test.mjs::the claims checker ships in lib-claims and runs in an app" }, { urlOk: "https://nodejs.org/api/typescript.html#type-stripping" }],
                },
              )} ${claim("No component imports it; add it by name.", { source: { test: "scripts/registry.test.mjs::registryDependencies are the same-repo items each item imports, as full unpinned addresses" }, verify: { testExists: "scripts/registry.test.mjs::registryDependencies are the same-repo items each item imports, as full unpinned addresses" } })} The helper lib/ouro/claims.ts and the script lib/ouro/claims-check.mjs.`
            : name === "lib-fragment-focus-script"
              ? `${claim("fragmentFocusScript(), the inline script for the start of <body> that keeps focus in Safari on a page opened at a place on it while a stylesheet loads.", { source: { test: "site/e2e/fragment-focus.spec.ts::fragmentFocusScript > keeps focus as later styles load, on a page opened at a place while its stylesheet loads" }, verify: { testExists: "site/e2e/fragment-focus.spec.ts::fragmentFocusScript > keeps focus as later styles load, on a page opened at a place while its stylesheet loads" } })} ${claim("No component imports it; add it by name.", { source: { test: "scripts/registry.test.mjs::registryDependencies are the same-repo items each item imports, as full unpinned addresses" }, verify: { testExists: "scripts/registry.test.mjs::registryDependencies are the same-repo items each item imports, as full unpinned addresses" } })} The helper lib/ouro/fragment-focus-script.ts.`
              : name === "lib-live-facts"
                ? `${claim("settleHtml(), until() and since(), which tie a line that is only true for now to its source, so it goes, or appears, by itself.", { source: { test: "registry/ouro/lib/ouro/live-facts.test.ts::settleHtml > keeps a for-now line until its version is out, then takes it away and shows what came" }, verify: { testExists: "registry/ouro/lib/ouro/live-facts.test.ts::settleHtml > keeps a for-now line until its version is out, then takes it away and shows what came" } })} ${claim("No component imports it; add it by name.", { source: { test: "scripts/registry.test.mjs::registryDependencies are the same-repo items each item imports, as full unpinned addresses" }, verify: { testExists: "scripts/registry.test.mjs::registryDependencies are the same-repo items each item imports, as full unpinned addresses" } })} The helper lib/ouro/live-facts.ts.`
                  : name === "lib-early-input"
                    ? `${claim("earlyInputScript(), keepEarlyInput(), the inline script for server-rendered pages that keeps presses, text and pointer drags until React can answer their exact controls, drops uncertain replay and supports root or whole-document React rendering.", { source: { test: "registry/ouro/lib/ouro/early-input.test.ts::early-input > replays each press in order in FIFO mode and never answers one twice" }, verify: { testExists: "registry/ouro/lib/ouro/early-input.test.ts::early-input > replays each press in order in FIFO mode and never answers one twice" } })} ${claim("No component imports it; add it by name.", { source: { test: "scripts/registry.test.mjs::registryDependencies are the same-repo items each item imports, as full unpinned addresses" }, verify: { testExists: "scripts/registry.test.mjs::registryDependencies are the same-repo items each item imports, as full unpinned addresses" } })} The helper lib/ouro/early-input.ts.`
                    : name === "lib-crash-reports"
                      ? `${claim("startCrashReports(), which sends your own server where a web app's code stopped, the next time the app opens.", { source: { test: "registry/ouro/lib/ouro/crash-reports.test.ts::a web app's crash reports > keeps an error nothing caught, and sends it the next time the app opens" }, verify: { testExists: "registry/ouro/lib/ouro/crash-reports.test.ts::a web app's crash reports > keeps an error nothing caught, and sends it the next time the app opens" } })} ${claim("No component imports it; add it by name.", { source: { test: "scripts/registry.test.mjs::registryDependencies are the same-repo items each item imports, as full unpinned addresses" }, verify: { testExists: "scripts/registry.test.mjs::registryDependencies are the same-repo items each item imports, as full unpinned addresses" } })} The helper lib/ouro/crash-reports.ts.`
                      : `Installed with the components that import it; you don't need to add it. The helper lib/ouro/${libFile(name)}.`,
      docs: undefined as string | undefined,
    })),
    ...components.map((entry) => ({
      ...entry,
      kind: "component" as const,
      description: firstSentence(root, entry.title),
      // Completed below, once every item's registryDependencies are known.
      docs: "",
    })),
    ...testsItems.map((entry) => ({
      ...entry,
      kind: "tests" as const,
      // Says what the item ships, by the kinds of file it has (ouro-lib-tests has only tests).
      // A node:test-only item (like Ouro AX's own -tests items) names no browser tooling.
      description: nodeTestOnly(entry.name)
        ? `Optional: the node:test tests for ${entry.of}; run them with node --test ${shipped(entry.name).map((file) => file.split("/").at(-1)).join(" ")}.`
        : `Optional: the ${fileKinds(shipped(entry.name))} for ${entry.of}, ${claim("and the tests of everything it installs", { source: { test: "scripts/registry.test.mjs::a -tests item installs the tests of every item it installs: link-tests brings text-tests" }, verify: { testExists: "scripts/registry.test.mjs::a -tests item installs the tests of every item it installs: link-tests brings text-tests" } })}. Add it beside ${entry.of}: add ${entry.of} ${entry.name}. ${toolingNote}`,
      docs: entry.name.startsWith("lib-")
        ? undefined
        : `${entry.of}${claim("'s tests, stories and specs are installed beside it, with the tests of everything it installs.", { source: { test: "scripts/registry.test.mjs::a -tests item installs the tests of every item it installs: link-tests brings text-tests" }, verify: { testExists: "scripts/registry.test.mjs::a -tests item installs the tests of every item it installs: link-tests brings text-tests" } })} The ouro-testing message says how to run them. Docs: ${TESTING_URL}`,
    })),
    {
      name: "ouro-lib-tests",
      title: "Ouro lib tests",
      kind: "aggregate" as const,
      description: `Optional: ${claim("the tests of every helper in lib/ouro, with ouro-lib.", { source: { test: "scripts/registry.test.mjs::ouro-tests installs every -tests item: the whole suite in one command" }, verify: { testExists: "scripts/registry.test.mjs::ouro-tests installs every -tests item: the whole suite in one command" } })} ${claim(
        "You don't need to add it: each -tests item installs the tests of the helpers its component imports.",
        { source: { test: "scripts/registry.test.mjs::a -tests item installs the tests of every item it installs: link-tests brings text-tests" }, verify: { testExists: "scripts/registry.test.mjs::a -tests item installs the tests of every item it installs: link-tests brings text-tests" } },
      )} ${toolingNote}`,
      docs: `${claim("Every Ouro UI helper and its tests are installed.", { source: { test: "scripts/registry.test.mjs::ouro-tests installs every -tests item: the whole suite in one command" }, verify: { testExists: "scripts/registry.test.mjs::ouro-tests installs every -tests item: the whole suite in one command" } })} The ouro-testing message says how to run them. Docs: ${TESTING_URL}`,
    },
    {
      name: "ouro-tests",
      title: "Ouro tests",
      kind: "aggregate" as const,
      description:
        `Optional: ${claim("every Ouro UI component with its tests, type tests, stories and Playwright spec, and the test kit.", { source: { test: "scripts/registry.test.mjs::ouro-tests installs every -tests item: the whole suite in one command" }, verify: { testExists: "scripts/registry.test.mjs::ouro-tests installs every -tests item: the whole suite in one command" } })} The whole suite in one command. ${toolingNote}`,
      docs: `${claim("Every Ouro UI component and its tests are installed.", { source: { test: "scripts/registry.test.mjs::ouro-tests installs every -tests item: the whole suite in one command" }, verify: { testExists: "scripts/registry.test.mjs::ouro-tests installs every -tests item: the whole suite in one command" } })} The ouro-testing message says how to run them. Docs: ${TESTING_URL}`,
    },
    {
      name: INDEX_ITEM,
      title: "Ouro index",
      kind: "index" as const,
      description: `${claim("Installed with every component; you don't need to add it. components/ouro/README.md lists every part by the job it does and points at the usage page beside each one, so an agent finds a part and its props from the installed files.", {
        source: { test: "scripts/registry.test.mjs::every component installs its usage page and the index that lists it, so the installed files alone say which part to use" },
        verify: { testExists: "scripts/registry.test.mjs::every component installs its usage page and the index that lists it, so the installed files alone say which part to use" },
      })}`,
      docs: `Docs: ${INSTALLING_URL}`,
    },
    ...kits.map((entry) => ({ ...entry, kind: "kit" as const })),
    ...patterns.map((name) => {
      const exported = name.replace(/(^|-)(\w)/g, (_m, _dash, c: string) => c.toUpperCase());
      return {
        name,
        title: name.replace(/-/g, " ").replace(/^\w/, (c) => c.toUpperCase()),
        kind: "pattern" as const,
        description: `A page pattern: ${patternPurpose(name).replace(/^A /, "a ")}`,
        docs: `${exported} is in components/patterns/${name}.tsx: render <${exported} /> and change it to what you are building. The comment above it says what it already does (Ouro tests that, so test only what you add), what your app wires up, and the props of the parts it uses. Docs: ${PATTERNS_URL}`,
      };
    }),
    ...axRuntime.map((name) => ({
      name,
      title: name,
      kind: "ax" as const,
      description: name === "ax-example" ? "Ouro AX: a small tool built only from the kit, the pattern to copy; the ax tests use it." : `Ouro AX: ${axPurpose(name).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}`,
      docs: `${shipped(name).some(installsOutsideSrc) ? `${AX_IMPORTS} ` : ""}Docs: ${DOCS_URL}/${name}.md`,
    })),
    ...axTests.map((name) => ({ name, title: `${name.slice(0, -6)} tests`, of: name.slice(0, -6), kind: "ax-tests" as const, description: `Optional: the node:test tests for ${name.slice(0, -6)}, in scripts/ouro/ax/; run them with node --test scripts/ouro/ax/*.test.mts.`, docs: `${AX_IMPORTS} Docs: ${DOCS_URL}/${name.slice(0, -6)}.md` })),
    {
      name: "ouro-ax",
      title: "Ouro AX",
      kind: "aggregate" as const,
      description: "Ouro AX, the agent-experience kit, in one item: the ax-* items, from one command definition to the X-ray that checks an interface against the claims.",
      docs: `Ouro AX is in lib/ouro/ax. ${claim("Its Node-only files (the X-ray, the flow runner, the surfaces check and their tests) are in scripts/ouro/ax, outside your TypeScript project, so tsc -b does not read them.", { source: { test: "scripts/check-vite-types.test.mjs::a Vite app type-checks with the Ouro AX kit and its tests installed, and still checks what it imports from the kit" }, verify: { testExists: "scripts/check-vite-types.test.mjs::a Vite app type-checks with the Ouro AX kit and its tests installed, and still checks what it imports from the kit" } })} ${AX_IMPORTS} ${claim("It runs on Node 22.18 or later, which strips the types, and has no dependencies.", { source: [{ file: "package.json" }, { test: "scripts/ax.test.mjs::the Ouro AX tests pass and cover every line, branch and function of Ouro AX" }], verify: [{ equals: "package.json#devEngines.runtime.version", is: ">=22.18" }, { testExists: "scripts/ax.test.mjs::the Ouro AX tests pass and cover every line, branch and function of Ouro AX" }] })} Docs: ${AX_GUIDE_URL}`,
    },
    { name: "ouro-ax-tests", title: "Ouro AX tests", kind: "aggregate" as const, description: "Optional: Ouro AX with the ax-* tests, the X-ray's fixtures and the example tool.", docs: `Docs: ${AX_GUIDE_URL}` },
  ];
  const aggregates: Record<string, string[]> = {
    "ouro-ax": axRuntime.filter((name) => name !== "ax-example"),
    "ouro-ax-tests": ["ouro-ax", ...axTests],
    "ouro-lib": libs,
    "ouro-lib-tests": ["ouro-lib", ...libTests],
    "ouro-tests": testsItems.map((tests) => tests.name),
  };
  for (const entry of entries) {
    const item: RegistryItem = {
      name: entry.name,
      // ouro-theme replaces the app's colors, so it is a theme (the CLI warns before it
      // overwrites variables). ouro-base only adds variables, so it is a plain item, and so
      // are the -tests items, which add files of several kinds.
      type:
        entry.name === "ouro-theme"
          ? "registry:theme"
          : "css" in entry || entry.kind === "tests" || entry.kind === "ax-tests" || entry.kind === "aggregate" || entry.kind === "kit" || entry.kind === "index"
            ? "registry:item"
            : entry.kind === "component"
              ? "registry:ui"
              : entry.kind === "pattern"
                ? "registry:block"
                : "registry:lib",
      title: entry.title,
      description: entry.description,
      ...(entry.docs === undefined ? {} : { docs: entry.docs }),
    };
    const paths = shipped(entry.name);
    const runtime = new Set<string>();
    const dev = new Set<string>();
    // No item depends on ouro-base or ouro-theme (see the header): an app adds ouro-base once.
    const registryDeps = new Set<string>(
      entry.kind === "tests" ? (nodeTestOnly(entry.name) ? [entry.of] : [entry.of, "ouro-testing"]) : entry.kind === "ax-tests" ? [entry.of] : (aggregates[entry.name] ?? []),
    );
    if (entry.kind === "component") registryDeps.add(INDEX_ITEM);
    for (const path of paths) {
      // A usage page's code is an example, not an import the item needs.
      if (path.endsWith(".md")) continue;
      // Ouro Feel's built probe, built here when no run has written it yet.
      const source = path === FEEL_PROBE && !existsSync(join(root, path)) ? feelProbeScript(root) : readFileSync(join(root, path), "utf8");
      // A helper's .mjs file is a Node script the app runs (lib-claims' checker), not code its
      // bundle loads, so what it imports is a devDependency, named without a version.
      const isDev = entry.name === "ouro-testing" || entry.kind === "tests" || entry.kind === "ax-tests" || entry.kind === "kit" || path.endsWith(".mjs");
      // env.d.ts declares process.env.NODE_ENV for apps without @types/node; nothing imports it.
      // An ax file runs in Node, whose types declare process.env.
      if (!isDev && entry.name !== "lib-env" && entry.kind !== "ax" && /\bprocess\.env\b/.test(source)) registryDeps.add("lib-env");
      // ouro-build-source-node.d.ts declares the two Node calls ouro-build-source.ts makes
      // (execFileSync, process.cwd()) for apps without @types/node; nothing imports it either.
      if (entry.name === "lib-ouro-build-source") registryDeps.add("lib-ouro-build-source-node");
      // OuroProvider is the one helper only the app imports. It comes with what it serves: a
      // component that renders links reads the app's router link from it, and it groups
      // tooltips. Any other app adds it by name (the README's Next.js steps do).
      if (entry.name === "lib-router-link" || entry.name === "tooltip") registryDeps.add("lib-ouro-provider");
      for (const specifier of importsOf(source)) {
        // Node build helpers and ax files import siblings relatively, so Node runs the copied files as they are.
        // The images and check tools import the kit the same way. A file that installs outside src imports the shared kit as
        // #ouro-ax/<file>, since the shared files install beside the app's lib, and imports only files beside it relatively.
        if (specifier.startsWith(axImport)) {
          // The shadcn CLI rewrites a # import in a .ts, .tsx, .js or .jsx file it installs to the app's path alias
          // (~/lib/ouro/ax/cli), which Node cannot resolve. It leaves an .mts file alone, so the kit is named in one.
          if (!path.endsWith(".mts")) throw new Error(`${path} imports ${specifier}, which the shadcn CLI rewrites to the app's path alias in a .ts file. Import the kit in ${path.replace(/\.[jt]sx?$/, ".kit.mts")} and import that file instead.`);
          const shared = `${axDir}${specifier.slice(axImport.length)}`;
          const dependency = owner.get(shared);
          if (!dependency || installsOutsideSrc(shared)) throw new Error(`${path} imports ${specifier}, which is no shared Ouro AX file.`);
          if (dependency !== entry.name) registryDeps.add(dependency);
          continue;
        }
        if ((path.startsWith(libDir) || path.startsWith(axDir) || path.startsWith(imagesDir) || path.startsWith(checkDir)) && specifier.startsWith(".")) {
          const target = resolveRegistryImport(`@/${join(dirname(path), specifier).split("\\").join("/")}`, all);
          const dependency = owner.get(target);
          if (!dependency) throw new Error(`${path} imports ${specifier}, which no item ships.`);
          if (installsOutsideSrc(target) !== installsOutsideSrc(path)) throw new Error(`${path} imports ${specifier}, which installs in another folder. Import a shared Ouro AX file as ${axImport}<file>.`);
          if (dependency !== entry.name) registryDeps.add(dependency);
          continue;
        }
        if (specifier.startsWith("@/")) {
          if (path.startsWith(e2eDir) || entry.kind === "kit") throw new Error(`${path}: e2e files and kits ship as registry:file, which the CLI does not rewrite; use relative imports.`);
          const dependency = owner.get(resolveRegistryImport(specifier, all));
          if (!dependency) throw new Error(`${path} imports ${specifier}, which no item ships.`);
          if (dependency !== entry.name) registryDeps.add(dependency);
          continue;
        }
        const name = packageName(specifier);
        if (!name) continue;
        for (const each of [name, ...(companions[name] ?? [])]) (isDev ? dev : runtime).add(each);
      }
    }
    // A kit names the packages it loads at run time rather than imports (Ouro check loads axe-core's script).
    for (const name of "uses" in entry ? entry.uses : []) dev.add(name);
    const dependencies = [...runtime].sort().map(pin);
    // devDependencies go without a version (see the header); meta.requires states the minimum.
    const devDependencies = [...dev].filter((name) => !runtime.has(name)).sort();
    devDependencies.forEach(pin);
    if (dependencies.length > 0) item.dependencies = dependencies;
    if (devDependencies.length > 0) item.devDependencies = devDependencies;
    if (registryDeps.size > 0) item.registryDependencies = [...registryDeps].sort().map((name) => `${REPO}/${name}`);
    if (paths.length > 0) item.files = paths.map(fileEntry);
    if ("css" in entry && entry.css) Object.assign(item, cssToItem(readFileSync(join(root, entry.css), "utf8")));
    else if (item.cssVars || item.css) throw new Error(`${entry.name} carries CSS; only the theme items may.`);
    if (entry.kind !== "tests" && entry.kind !== "aggregate" && entry.kind !== "kit" && entry.name !== "ouro-testing") {
      const tooling = [...runtime, ...dev].filter((name) => testTooling.test(name)).sort();
      if (tooling.length > 0) {
        throw new Error(`${entry.name} is a runtime item but imports test tooling: ${tooling.join(", ")}. Runtime files import no test tooling; move the import to a test or story.`);
      }
    }
    items.push(item);
  }

  // A component's docs message: what to import and what else the CLI installed with it.
  const byName = new Map(items.map((item) => [item.name, item]));
  const prefix = `${REPO}/`;
  const installedWith = (name: string, seen = new Set<string>()): Set<string> => {
    for (const dependency of byName.get(name)?.registryDependencies ?? []) {
      const dep = dependency.slice(prefix.length);
      if (!seen.has(dep)) {
        seen.add(dep);
        installedWith(dep, seen);
      }
    }
    return seen;
  };
  // The CLI installs devDependencies with `npm install --save-dev` (or the app's package
  // manager's equivalent), which moves a package the app already has in `dependencies` into
  // `devDependencies`, so a production install (`npm ci --omit=dev`) would lose it. A test
  // item therefore never lists a package as a devDependency that a runtime item needs: one
  // its registry dependencies already install is dropped, and any other is a dependency.
  const packageOf = (spec: string) => (spec.indexOf("@", 1) === -1 ? spec : spec.slice(0, spec.indexOf("@", 1)));
  const runtimePackages = new Set(
    items.filter((item) => !item.name.endsWith("-tests") && item.name !== "ouro-testing").flatMap((item) => (item.dependencies ?? []).map(packageOf)),
  );
  for (const item of items) {
    if (!item.devDependencies) continue;
    const installed = new Set(
      [item.name, ...installedWith(item.name)].flatMap((name) => (byName.get(name)?.dependencies ?? []).map(packageOf)),
    );
    const promoted = item.devDependencies.filter((spec) => !installed.has(packageOf(spec)) && runtimePackages.has(packageOf(spec)));
    const devDependencies = item.devDependencies.filter((spec) => !installed.has(packageOf(spec)) && !runtimePackages.has(packageOf(spec)));
    if (promoted.length > 0) item.dependencies = [...(item.dependencies ?? []), ...promoted].sort();
    if (devDependencies.length > 0) item.devDependencies = devDependencies;
    else delete item.devDependencies;
  }
  // The oldest tooling each item's files run on, as ranges; the packages themselves carry no version.
  for (const item of items) {
    if (!item.devDependencies) continue;
    const requires: Record<string, string> = {};
    for (const name of item.devDependencies.map(packageOf)) {
      // Test tooling and axe-core have a known minimum; any other package is as tested here.
      requires[name] = `>=${toolingMinimum[name] ?? pin(name).slice(name.length + 2)}`;
    }
    item.meta = { requires };
  }
  // A -tests item installs the tests of every item it installs, so a subset installed with its
  // tests covers every file it brought: link-tests brings text (its stories import it), so it
  // brings text-tests too. A helper without tests of its own breaks no chain: the closure is
  // taken over everything the item installs.
  const hasTests = new Set([...testsItems.map((tests) => tests.name), ...axTests]);
  for (const tests of [...testsItems, ...axTests.map((name) => ({ name }))]) {
    const item = byName.get(tests.name)!;
    const more = [...installedWith(tests.name)].filter((name) => hasTests.has(`${name}-tests`) && `${name}-tests` !== tests.name).map((name) => `${prefix}${name}-tests`);
    item.registryDependencies = [...new Set([...(item.registryDependencies ?? []), ...more])].sort();
  }
  for (const entry of components) {
    const item = byName.get(entry.name)!;
    // The components it brought by name; the helpers as one phrase, not a line of lib-* names.
    const others = [...installedWith(entry.name)].filter((name) => !name.startsWith("lib-") && name !== INDEX_ITEM).sort();
    const also = [...others, `the helpers ${others.length > 0 ? "they import" : "it imports"} in lib/ouro`].join(", ");
    item.docs =
      `${item.description} Import: import { ${entry.title} } from "@/components/ouro/${entry.folder}/${entry.stem}", ` +
      "with @/components replaced by your components alias (aliases.components in components.json, such as ~/components). " +
      `Its props are in ${entry.stem}.usage.md beside it. ${claim("components/ouro/README.md lists every part by job.", { source: { test: "scripts/registry.test.mjs::every component installs its usage page and the index that lists it, so the installed files alone say which part to use" }, verify: { testExists: "scripts/registry.test.mjs::every component installs its usage page and the index that lists it, so the installed files alone say which part to use" } })} Also installed: ${also}. Needs ouro-base in your stylesheet: add that item once per app, from the same place as this one, if you have not. Docs: ${DOCS_URL}/${entry.name}.md`;
  }
  return {
    $schema: "https://ui.shadcn.com/schema/registry.json",
    name: "ouro",
    homepage: "https://ui.ouroboros.bot/",
    items,
  };
}

/**
 * A copy of the registry whose same-repo registryDependencies point wherever `to` says (an item
 * JSON path or URL). A release's `#v<x.y.z>` ref is dropped: `to` gets the item name.
 */
export function rewriteDependencies(registry: Registry, to: (name: string) => string): Registry {
  const prefix = `${REPO}/`;
  return {
    ...registry,
    items: registry.items.map((item) =>
      item.registryDependencies
        ? { ...item, registryDependencies: item.registryDependencies.map((dep) => (dep.startsWith(prefix) ? to(dep.slice(prefix.length).replace(/#.*$/, "")) : dep)) }
        : item,
    ),
  };
}

/** The registry as released at v<version>: every same-repo dependency pinned to that tag. */
export function release(registry: Registry, version: string): Registry {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`--release takes x.y.z, without the v (got ${version}).`);
  const { items, ...head } = rewriteDependencies(registry, (name) => `${REPO}/${name}#v${version}`);
  // The CLI prints each item's docs message on add, and nothing else names the version.
  return { ...head, version, items: items.map((item) => (item.docs === undefined ? item : { ...item, docs: `${item.docs} Ouro UI v${version}.` })) };
}

/** site/public/llms.txt with its "## Items" list made from the registry: every item, and each component's docs page. */
export function withLlmsItems(llms: string, registry: Registry): string {
  const names = new Set(components.map((entry) => entry.name));
  // The helper items are one line: no app adds them by name.
  const helper = (name: string) => /^lib-/.test(name);
  const helpers = registry.items.filter((item) => helper(item.name) && !item.name.endsWith("-tests")).map((item) => `\`${item.name}\``);
  const lines = registry.items
    .filter((item) => !helper(item.name))
    .map((item) => `- \`${item.name}\`: ${item.description}${names.has(item.name) ? ` Docs: ${DOCS_URL}/${item.name}.md` : /^ax-(?!.*-tests$)/.test(item.name) ? ` Docs: ${DOCS_URL}/${item.name}.md` : ""}`);
  lines.push(
    `- ${claim("Helpers, one item per file in lib/ouro, each installed with the components that import it", { source: { test: "scripts/registry.test.mjs::each lib helper is its own item, so an item installs only the helpers it imports" }, verify: { testExists: "scripts/registry.test.mjs::each lib helper is its own item, so an item installs only the helpers it imports" } })} (and \`<name>-tests\` for a helper with tests): ${helpers.join(", ")}. ${claim(
      "No component imports `lib-claims`: add it by name to mark your own copy's claims with `claim()`.",
      { source: { test: "scripts/registry.test.mjs::registryDependencies are the same-repo items each item imports, as full unpinned addresses" }, verify: { testExists: "scripts/registry.test.mjs::registryDependencies are the same-repo items each item imports, as full unpinned addresses" } },
    )}`,
  );
  if (!/\n## Items\n\n[\s\S]*?\n\n## /.test(llms)) throw new Error("site/public/llms.txt needs an ## Items section followed by another ## section.");
  return llms.replace(/(\n## Items\n\n)[\s\S]*?(\n\n## )/, (_, head: string, tail: string) => `${head}${lines.join("\n")}${tail}`);
}

/**
 * Ouro Feel's probe as one plain script any host can put first in a page: its source modules with types and imports stripped,
 * in a function of its own so its names stay out of the page's. This script writes it, and --check fails when it differs.
 */
export function feelProbeScript(root: string): string {
  const overlaps = readFileSync(join(root, FEEL_OVERLAPS_SOURCE), "utf8").replace(/^export (?=(?:interface|type|const|function)\b)/gm, "");
  const withoutOverlapsImport = (text: string) => text.replace(/^import \{[^}]*\} from "\.\.?\/(?:\.\.\/)?overlaps\.ts";\s*/m, "");
  const inspection = ts.transpile(`${overlaps}\n${withoutOverlapsImport(readFileSync(join(root, FEEL_SOURCES[0]!), "utf8"))}`, { module: 1, removeComments: false });
  const source = FEEL_SOURCES.slice(1).map((path) => readFileSync(join(root, path), "utf8"))
    .join("\n")
    .replace(/^import .*;\s*$/gm, "")
    .replace(/^export (?:type )?\{[^}]*\};\s*$/gm, "")
    .replace(/^export\s+/gm, "");
  const outputText = ts.transpile(source, { removeComments: false });
  const body = outputText.replace(/^export \{\};\n?/m, "").trimEnd();
  const transition = readFileSync(join(root, FEEL_TRANSITION_SOURCE), "utf8").replace(/^export (?=(?:interface|type|const|function)\b)/gm, "");
  const moveContext = readFileSync(join(root, FEEL_MOVE_CONTEXT_SOURCE), "utf8").replace(/^import type \{[^}]*\} from "\.\/transition-check\.ts";\s*/m, "").replace(/^export (?=(?:interface|type|const|function)\b)/gm, "");
  const layout = withoutOverlapsImport(readFileSync(join(root, FEEL_LAYOUT_SOURCE), "utf8").replace(/^import \{ [^}]*\} from "\.\/transition-check\.ts";\s*/m, "").replace(/^import \{[^}]*\} from "\.\/move-context\.ts";\s*/m, ""));
  const layoutBody = [transition, overlaps, moveContext, layout].map((part) => ts.transpile(part, { removeComments: false }).replace(/^export \{\};\n?/m, "").trimEnd()).join("\n");
  return `(() => {\n// Generated by scripts/registry.mts from feel/probe/ and the layout helpers. Edit those files and run pnpm registry.\n{\n${layoutBody}\n}\n{\nconst inspection = {};\n((exports) => {\n${inspection}\n})(inspection);\nconst { inspect } = inspection;\n${body}\n}\n})();\n`;
}

/**
 * The census's copy of the test kit's axe-core check (registry/ouro/lib/ouro/testing/axe-version.ts),
 * as JavaScript. The census installs in e2e/ouro-census/ and the test kit in the app's lib folder,
 * and the CLI rewrites no import in a registry:file, so neither can import the other: this script
 * writes the copy and --check fails when it differs, so audit and the census share one minimum and
 * one comparison.
 */
export function censusAxeVersion(root: string): string {
  const source = readFileSync(join(root, "registry/ouro/lib/ouro/testing/axe-version.ts"), "utf8");
  const outputText = ts.transpile(source);
  return `// Generated by scripts/registry.mts from registry/ouro/lib/ouro/testing/axe-version.ts, so audit\n// and the census check axe-core alike. Edit that file and run pnpm registry.\n${outputText}`;
}

function main(argv: string[]): number {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const flag = (name: string) => {
    const index = argv.indexOf(name);
    return index === -1 ? undefined : argv[index + 1];
  };
  const out = flag("--out") ?? join(root, "registry.json");
  const check = argv.includes("--check");
  let current = "";
  try {
    current = readFileSync(out, "utf8");
  } catch {
    // Missing counts as stale.
  }
  const deps = flag("--deps");
  const releasedAs = () => {
    try {
      return (JSON.parse(current) as Registry).version;
    } catch {
      return undefined; // Unreadable counts as stale.
    }
  };
  const from = flag("--from");
  if (from !== undefined && deps === undefined) {
    process.stderr.write("--from rewrites a registry's dependencies, so it needs --deps.\n");
    return 1;
  }
  // The repository's own registry.json also lists its items in site/public/llms.txt.
  const own = flag("--out") === undefined && from === undefined && deps === undefined;
  // Main commits neither file: they are written here, as `pnpm i` writes them, and only a release
  // commit, which adds them, holds a copy to check.
  const outTracked = own && isTracked(root, "registry.json");
  const llmsTracked = own && isTracked(root, "site/public/llms.txt");
  const version = from === undefined ? (flag("--release") ?? (check && (!own || outTracked) ? releasedAs() : undefined)) : undefined;
  let registry = from === undefined ? buildRegistry(root) : (JSON.parse(readFileSync(from, "utf8")) as Registry);
  try {
    if (version) registry = release(registry, version);
    if (deps !== undefined) {
      if (!deps.includes("{name}")) throw new Error(`--deps takes a template with {name}, such as @ouro/{name} (got ${deps}).`);
      registry = rewriteDependencies(registry, (name) => deps.replaceAll("{name}", name));
    }
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n`);
    return 1;
  }
  const text = `${JSON.stringify(registry, null, 2)}\n`;
  const llmsPath = join(root, "site/public/llms.txt");
  const llms = own ? readText(llmsPath) : undefined;
  const llmsText = own ? withLlmsItems(readFileSync(join(root, llmsSource), "utf8"), buildRegistry(root)) : undefined;
  const censusPath = join(root, "registry/ouro/census/census-axe-version.mjs");
  const census = own ? censusAxeVersion(root) : undefined;
  // Ouro Feel's built probe, which main does not commit either, so no change to its sources can leave a stale copy: it is
  // built on every run, as the files the run reads, unless git tracks it (a release commit's), which --check compares.
  const feelFile = FEEL_PROBE;
  const feelPath = join(root, feelFile);
  mkdirSync(dirname(feelPath), { recursive: true });
  const feel = feelProbeScript(root);
  const feelTracked = isTracked(root, feelFile);
  if (!feelTracked || (!check && !argv.includes("--uncommitted"))) writeAtomic(feelPath, feel);
  if (argv.includes("--uncommitted")) {
    if (own && !outTracked) writeAtomic(out, text);
    if (llmsText !== undefined && !llmsTracked) writeAtomic(llmsPath, llmsText);
    return 0;
  }
  if (check) {
    const onMain = process.env["GITHUB_REF"] === "refs/heads/main" || process.env["GITHUB_BASE_REF"] === "main" || (process.env["GITHUB_REF"] ?? "").startsWith("refs/heads/gh-readonly-queue/main/");
    const committed = own ? trackedFiles(root) : [];
    if (onMain && committed.length > 0) {
      process.stderr.write(`${committed.join(", ")} ${committed.length === 1 ? "is" : "are"} committed, but main commits no generated list of the components, so two pull requests that add components never conflict there: run git rm --cached ${committed.join(" ")}. Only a release commit adds them.\n`);
      return 1;
    }
    if (own && !outTracked) writeAtomic(out, text);
    if (llmsText !== undefined && !llmsTracked) writeAtomic(llmsPath, llmsText);
    const written = own && !outTracked ? text : current;
    if (onMain && (version || /"ourostack\/ouro-ui\/[\w-]+#v/.test(written))) {
      process.stderr.write(`${relative(process.cwd(), out)} is pinned to a release (a version field or #v refs), but main stays unpinned: only release tags are pinned. Run pnpm registry and commit the result.\n`);
      return 1;
    }
    if (written !== text) {
      process.stderr.write(`${relative(process.cwd(), out)} is stale. Run pnpm registry${outTracked ? " and commit the result" : ""}.\n`);
      return 1;
    }
    if (own && !outTracked) {
      const unreadable = unreadableOnGitHub(root, registry);
      if (unreadable.length > 0) {
        process.stderr.write(`A release tag's GitHub install could not read every file registry.json lists:\n${unreadable.map((line) => `  ${line}\n`).join("")}`);
        return 1;
      }
    }
    if (llmsTracked && llmsText !== llms) {
      process.stderr.write("site/public/llms.txt lists stale items. Run pnpm registry and commit the result.\n");
      return 1;
    }
    if (census !== undefined && census !== readText(censusPath)) {
      process.stderr.write("registry/ouro/census/census-axe-version.mjs differs from the test kit's axe-version.ts. Run pnpm registry and commit the result.\n");
      return 1;
    }
    if (feelTracked && feel !== readText(feelPath)) {
      process.stderr.write(`${feelFile} differs from its feel sources. Run pnpm registry and commit the result.\n`);
      return 1;
    }
    process.stdout.write(own && !outTracked ? "registry.json and site/public/llms.txt are written, and git does not track them.\n" : "registry.json is up to date.\n");
    return 0;
  }
  writeAtomic(out, text);
  if (llmsText !== undefined) writeAtomic(llmsPath, llmsText);
  if (census !== undefined) writeAtomic(censusPath, census);
  return 0;
}

/**
 * The files `registry` lists that a GitHub install could not read at a commit made from this
 * checkout: ones git does not track, or tracks as a Git LFS pointer. `shadcn add
 * ourostack/ouro-ui/<item>#<tag>` fetches each from raw.githubusercontent.com at the tag, so on
 * main, which commits no registry.json for the CLI to validate through GitHub, `--check` checks
 * this instead.
 */
export function unreadableOnGitHub(root: string, registry: Registry): string[] {
  // The generated files main does not commit are added by the release commit (scripts/release-commit.sh).
  const paths = [...new Set(registry.items.flatMap((item) => (item.files ?? []).map((file) => file.path)))].filter((path) => !isUncommitted(path)).sort();
  if (paths.length === 0) return [];
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  // Chunks keep each command under Windows' command-line limit.
  const chunks = Array.from({ length: Math.ceil(paths.length / 100) }, (_, index) => paths.slice(index * 100, index * 100 + 100));
  const tracked = new Set(chunks.flatMap((chunk) => git("ls-files", "--", ...chunk).split("\n").filter(Boolean)));
  const lfs = new Set(
    chunks
      .flatMap((chunk) => git("check-attr", "filter", "--", ...chunk).split("\n"))
      .filter((line) => line.endsWith(": filter: lfs"))
      .map((line) => line.slice(0, -": filter: lfs".length)),
  );
  return paths.flatMap((path) => (!tracked.has(path) ? [`${path} is not committed`] : lfs.has(path) ? [`${path} is stored with Git LFS`] : []));
}

/** A file's text, or "" when it is missing (which counts as stale). */
function readText(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
