import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { configDefaults, defineConfig } from "vitest/config";
import type { BrowserCommand } from "vitest/node";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { writeMatrices } from "./scripts/control-matrix.mts";
import { MotionReporter } from "./scripts/motion-reporter.mts";
import { UnusedControlsReporter } from "./scripts/unused-controls-reporter.mts";
import { shardArgument, TimedSequencer, TimingsReporter } from "./scripts/vitest-shards.mts";
import { CoverageMaps, sharedInstrumenter } from "./scripts/shared-instrumenter.mts";
import { WarmStories } from "./test/warm-stories.ts";
import { HeadroomReporter } from "./scripts/headroom-reporter.mts";
import { StallReporter } from "./scripts/stall-reporter.mts";
import { QuarantineReporter } from "./scripts/quarantine-reporter.mts";
import { proofPlugin } from "./site/scripts/proof.mts";
import { squircleCorners } from "./registry/ouro/lib/ouro/squircle-corners.ts";
import { commands } from "./registry/ouro/lib/ouro/testing/commands.ts";
import { ouroTestProjects } from "./registry/ouro/lib/ouro/testing/vitest.ts";
import { quarantinedFilesNow } from "./scripts/quarantined-files.mjs";
import { conformanceCommands } from "./test/conformance/commands.ts";
import { behaviourCommands } from "./test/behaviour-command.ts";
import { squircleCommands } from "./test/squircle-command.ts";
import { CHROMIUM_KEYCHAIN_ARGS } from "./scripts/chromium-launch.mjs";
import { offlineProjects } from "./scripts/offline-browser.mjs";

const chromiumPlaywright = () => playwright({ launchOptions: { args: CHROMIUM_KEYCHAIN_ARGS } });

const quarantinedList = quarantinedFilesNow();
const quarantinedOnly = process.env["OURO_QUARANTINED_ONLY"] === "1";
const visual = process.env["CI_VISUAL"] === "1";
// test/themes/: every story under each third-party theme fixture, heavy enough to run apart
// (`pnpm test:themes`, CI's sharded `themes` job), so `pnpm test` leaves it out.
const themes = process.env["OURO_THEMES"] === "1";
const themeTests = "test/themes/**";
// test/conformance/: the conformance matrix, every story through each recurring-finding check
// (focus, hydration under foreign time zones and locales, right-to-left, forced colours,
// announcements), only with OURO_CONFORMANCE=1 (`pnpm conformance`, CI's sharded `conformance` job).
const conformance = process.env["OURO_CONFORMANCE"] === "1";
const conformanceTests = "test/conformance/**";
// test/paint/: every story's squircle corners read pixel by pixel in Chromium and WebKit, a screenshot or more a surface, only
// with OURO_PAINT=1 (`pnpm test:paint`, the Story paint workflow, whose jobs each take a slice of the stories, OURO_PAINT_SHARD).
const paint = process.env["OURO_PAINT"] === "1";
const paintTests = "test/paint/**";
// A mutation run (`pnpm mutation`, scripts/mutation.mjs): Stryker's mutants are switched on in the
// browser by scripts/mutation/setup.ts, from the mutant the runner in scripts/mutation/plugins.mjs
// is running, which the `ouroMutant` command reads in this process.
const mutation = process.env["OURO_MUTATION"] === "1";
// Each of its runners has a Vite cache of its own (scripts/mutation/vite-cache.mjs).
const mutationCache = mutation ? process.env["OURO_MUTATION_VITE_CACHE"] : undefined;
const ouroMutant: BrowserCommand<[]> = ({ testPath, page }) => (globalThis as { __ouroMutant?: (file?: string, page?: unknown) => string }).__ouroMutant?.(testPath, page) ?? null;
// CI's browser test shards (`vitest run --shard=<index>/<count>`, scripts/vitest-shards.mts): each
// measures part of the coverage, so the thresholds apply where CI merges them
// (scripts/coverage-merge.mjs), and the sliced suites read the shard (test/slice.ts).
const shard = shardArgument(process.argv);
// The browser projects run side by side and share `maxWorkers` tabs (since Vitest 5.0.5; before, each
// project had that many to itself). Four gives Chromium and WebKit two each once the short projects end.
// Two a project gave the heaviest tests a quarter more headroom under the 15s timeout in the same wall
// clock as more (issue #545); one a project made the shards two minutes slower.
const browserShard = shard !== null && !themes && !conformance && !mutation;

// The repository as its own app: app.css compiles the registry source with Tailwind,
// and `@/` is the repo root, as in an app's components.json, so registry imports resolve.
// The test projects are the ones the `ouro-testing` item ships to apps
// (registry/ouro/lib/ouro/testing/vitest.ts), so the repo runs its tests the way apps do.
const css = "./app.css";

// The control and motion matrices the browser tests import (test/control-suite.tsx,
// test/motion.ts) come from the components' manifests and source on every run, never from git.
writeMatrices();

declare module "vitest" {
  export interface ProvidedContext {
    /** A mutation run's quarantined tests that apply now (scripts/mutation/setup.ts skips them): project, file and full title, `*` for a file. */
    ouroQuarantined: { project: string; file: string; title: string }[];
  }
}

const headroom = new HeadroomReporter();

export default defineConfig({
  ...(mutationCache ? { cacheDir: mutationCache } : {}),
  plugins: [react(), tailwindcss()],
  css: { postcss: { plugins: [squircleCorners()] } },
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  // Pre-bundle Base UI entry points up front. A dependency Vite discovers mid-run
  // triggers a re-optimization and reload, which can load React twice for one file.
  optimizeDeps: {
    include: [
      "@base-ui/react/accordion",
      "@base-ui/react/alert-dialog",
      "@base-ui/react/autocomplete",
      "@base-ui/react/avatar",
      "@base-ui/react/button",
      "@base-ui/react/checkbox",
      "@base-ui/react/checkbox-group",
      "@base-ui/react/collapsible",
      "@base-ui/react/combobox",
      "@base-ui/react/context-menu",
      "@base-ui/react/csp-provider",
      "@base-ui/react/dialog",
      "@base-ui/react/direction-provider",
      "@base-ui/react/drawer",
      "@base-ui/react/field",
      "@base-ui/react/fieldset",
      "@base-ui/react/form",
      "@base-ui/react/menu",
      "@base-ui/react/menubar",
      "@base-ui/react/meter",
      "@base-ui/react/merge-props",
      "@base-ui/react/navigation-menu",
      "@base-ui/react/number-field",
      "@base-ui/react/otp-field",
      "@base-ui/react/popover",
      "@base-ui/react/preview-card",
      "@base-ui/react/progress",
      "@base-ui/react/radio",
      "@base-ui/react/radio-group",
      "@base-ui/react/scroll-area",
      "@base-ui/react/select",
      "@base-ui/react/separator",
      "@base-ui/react/slider",
      "@base-ui/react/switch",
      "@base-ui/react/tabs",
      "@base-ui/react/toast",
      "@base-ui/react/toggle",
      "@base-ui/react/toggle-group",
      "@base-ui/react/tooltip",
      "clsx",
      "react-dom/client",
      "recharts",
      "tailwind-merge",
      // The hydration check's frames (test/conformance/frame.tsx) import it only once they load,
      // too late for Vite's scan: found mid-run, it reloads the page and drops the next test file.
      "react-dom/server",
    ],
  },
  test: {
    passWithNoTests: true,
    // Mutation runs the same browser files one project at a time; give their frames the same headroom.
    ...(browserShard ? { maxWorkers: 4 } : mutation ? { maxWorkers: 2 } : {}),
    // A pull request's reduced run (scripts/test-impact.mjs) names the component folders whose
    // stories the shared suites in test/ render; unset, they render every story (test/stories.tsx).
    // The host's platform, for the rules that depend on how text wraps: a host's fonts break lines differently, so the story
    // guard (test/stories.test.tsx) judges those rules on Linux only, where CI's baseline comes from.
    // A mutation run's quarantined tests, which scripts/mutation/setup.ts skips (scripts/mutation.mjs reads which apply now).
    provide: {
      ouroStories: process.env["OURO_STORIES"] ?? null,
      ouroSlice: paint ? (process.env["OURO_PAINT_SHARD"] ?? null) : shard,
      ouroShard: process.env["OURO_CONFORMANCE_SHARD"] ?? null,
      hostPlatform: process.platform,
      ouroQuarantined: mutation ? JSON.parse(process.env["OURO_MUTATION_QUARANTINED"] ?? "[]") : [],
    },
    // Each shard's files by measured time (scripts/shard-timings.json), and every shard the sliced suites.
    sequence: { sequencer: TimedSequencer },
    // Vitest's own reporters, and the motion evidence each run writes to .tmp/motion/ for
    // `pnpm motion:coverage` (scripts/motion-reporter.mts). A themes, conformance or paint run proves no
    // motion and writes none, so it leaves `pnpm test`'s partitions as they were. A shard also writes
    // how long each file took, for the next split (`node scripts/shard.mjs refresh`).
    // A shard also fails a stall in minutes, naming the tests in flight (scripts/stall-reporter.mts, issue #671).
    // A browser shard's last reporter writes its failures for the quarantine (scripts/quarantine-reporter.mts), with the
    // headroom reporter's, which it never forgives.
    reporters: [
      ...configDefaults.reporters,
      new CoverageMaps(),
      ...(browserShard ? [new WarmStories()] : []),
      ...(themes || conformance || paint ? [] : [new MotionReporter()]),
      ...(conformance ? [new UnusedControlsReporter()] : []),
      ...(shard && !themes && !conformance ? [new TimingsReporter(), new StallReporter(), ...(browserShard ? [headroom, new QuarantineReporter([headroom])] : [])] : []),
    ],
    coverage: {
      provider: "istanbul",
      instrumenter: sharedInstrumenter,
      // The census kit's in-page collector is JavaScript an app's Playwright runs in the page; its
      // Node side is covered by scripts/kits.test.mjs.
      include: ["registry/**/*.{ts,tsx}", "registry/ouro/census/census-collect.mjs"],
      // Ouro AX (registry/ouro/ax/) runs in Node: its node:test tests and their coverage run in scripts/ax.test.mjs. So
      // do the Node sides of Ouro check (the first-run harness too), in scripts/check.test.mjs (its in-page side is covered here), and Ouro images, in
      // scripts/images.test.mjs. Files vendored from core are core's to cover (scripts/vendored.mjs).
      // ouroBuildSource() needs node:child_process, so it runs in no browser project either: its coverage is its own
      // node --test gate instead, scripts/ouro-build-source.test.mjs.
      exclude: ["registry/ouro/lib/ouro/a2ui-core.ts", "registry/ouro/lib/ouro/app-host-core.ts", "registry/ouro/lib/ouro/squircle-corners.ts", "registry/ouro/lib/ouro/ouro-build-source.ts", "**/*.stories.tsx", "registry/ouro/lib/ouro/testing/**", "registry/ouro/e2e/**", "registry/ouro/ax/**", "registry/ouro/check/check.ts", "registry/ouro/check/run.ts", "registry/ouro/check/watch.ts", "registry/ouro/check/check-register.ts", "registry/ouro/check/ax-hooks.ts", "registry/ouro/check/serve.ts", "registry/ouro/check/fades.ts", "registry/ouro/check/base-check.ts", "registry/ouro/check/repository-check.ts", "registry/ouro/check/first-run.ts", "registry/ouro/check/first-run-{judges,eyes,machine,network,session,detours,system,windows,sso,sso-serve}.ts", "registry/ouro/images/**", "**/*.test.{ts,tsx}", "**/*.test-d.ts", "**/*.d.ts"],
      // A shard writes its share as coverage/coverage-final.json; CI merges the shards' shares and
      // holds them to the same 100% (scripts/coverage-merge.mjs).
      reporter: shard ? ["json"] : ["text", "lcov"],
      // A shard that fails only quarantined tests still passes (scripts/quarantine.mjs), and its share must be written all the same:
      // by default Vitest writes none after a failed run, and the merge counts one file per shard.
      ...(shard ? { reportOnFailure: true } : {}),
      ...(shard ? {} : { thresholds: { lines: 100, branches: 100, functions: 100, statements: 100 } }),
    },
    // Every browser reaches only this machine, so a link a test follows never loads a live page (#7198).
    projects: offlineProjects([
      ...ouroTestProjects({ css, include: ["{registry,test}/**/*.test.{ts,tsx}"] }).map((project) => ({
        ...project,
        test: {
          ...project.test,
          browser: { ...project.test?.browser, commands: { ...project.test?.browser?.commands, ...squircleCommands, ...behaviourCommands, ...(mutation ? { ouroMutant } : {}) } },
          // A whole-file quarantine entry's file runs only in the one non-blocking job (OURO_QUARANTINED_ONLY=1).
          ...(quarantinedOnly ? { include: quarantinedList } : {}),
          exclude: [...(project.test?.exclude ?? configDefaults.exclude), themeTests, conformanceTests, paintTests, ...(quarantinedOnly ? [] : quarantinedList)],
          ...(mutation
            ? {
                // A dry run over a shared file's 100-odd importers runs their touch files side by
                // side and fails one finger test at random (issue #3982): one file at a time.
                ...(project.test?.name === "ouro-touch" ? { fileParallelism: false } : {}),
                setupFiles: [...[project.test?.setupFiles ?? []].flat(), "./scripts/mutation/setup.ts"],
              }
            : {}),
        },
      })),
      {
        // The landing page and docs site (site/), rendered at the widths it is built for. It
        // inherits this file's Vite setup (React, Tailwind, the `@` alias), which matches
        // site/vite.config.ts.
        extends: true as const,
        publicDir: fileURLToPath(new URL("./site/public", import.meta.url)),
        // The hero's proof line, computed from the repository (site/scripts/proof.mts).
        plugins: [proofPlugin()],
        test: {
          name: "site",
          expect: { poll: { timeout: 10_000 } },
          setupFiles: ["./site/test/setup.ts"],
          include: quarantinedOnly ? quarantinedList.filter((file) => file.startsWith("site/")) : ["site/**/*.test.{ts,tsx}"],
          exclude: [...configDefaults.exclude, ...(quarantinedOnly ? [] : quarantinedList)],
          browser: {
            enabled: true,
            headless: true,
            provider: chromiumPlaywright(),
            instances: [{ browser: "chromium" }],
            commands,
          },
        },
      },
      ...(themes
        ? [
            {
              extends: true as const,
              test: {
                name: "themes",
                expect: { poll: { timeout: 10_000 } },
                setupFiles: [css, "./registry/ouro/lib/ouro/testing/setup.ts"],
                include: [`${themeTests}/*.test.{ts,tsx}`],
                browser: {
                  enabled: true,
                  headless: true,
                  provider: chromiumPlaywright(),
                  instances: [{ browser: "chromium" as const }],
                  commands,
                },
              },
            },
            // The components' tests under Spoonjoy's cookbook theme, whose dark text is brighter than Ouro's. `pnpm
            // test:themes-contrast` runs the shipped contrast tests in it (a name with "contrast" or a ratio such as
            // "4.5:1") and the tests of how a control looks off (a name with "looks off"): apps vendor these tests and run
            // them in their own theme, so one that holds only in Ouro's palette or Ouro's dimming fails here first
            // (spoonjoy/spoonjoy-v2#784, #770, #815).
            {
              extends: true as const,
              test: {
                name: "themes-contrast",
                expect: { poll: { timeout: 10_000 } },
                setupFiles: [css, "./registry/ouro/lib/ouro/testing/setup.ts", "./test/themes/cookbook-contrast-setup.ts"],
                include: ["registry/ouro/components/**/*.test.tsx"],
                browser: {
                  enabled: true,
                  headless: true,
                  provider: chromiumPlaywright(),
                  instances: [{ browser: "chromium" as const }],
                  commands,
                },
              },
            },
          ]
        : []),
      ...(conformance
        ? [
            {
              extends: true as const,
              test: {
                name: "conformance",
                expect: { poll: { timeout: 10_000 } },
                // The mouse is parked before each test, as in the other mouse projects: left where the last one pressed, it showed the
                // next story a button that is there only while hovered, gone once the check moved the mouse (Message/ChatTimes).
                setupFiles: [css, "./registry/ouro/lib/ouro/testing/setup.ts", "./registry/ouro/lib/ouro/testing/pointer-setup.ts"],
                include: [`${conformanceTests}/*.test.{ts,tsx}`],
                browser: {
                  enabled: true,
                  headless: true,
                  provider: chromiumPlaywright(),
                  instances: [{ browser: "chromium" as const }],
                  commands: { ...commands, ...conformanceCommands },
                },
              },
            },
          ]
        : []),
      ...(paint
        ? [
            {
              extends: true as const,
              test: {
                name: "paint",
                expect: { poll: { timeout: 10_000 } },
                setupFiles: [css, "./registry/ouro/lib/ouro/testing/setup.ts"],
                include: [`${paintTests}/*.test.{ts,tsx}`],
                browser: {
                  enabled: true,
                  headless: true,
                  instances: [
                    { browser: "chromium" as const, name: "paint-chromium", provider: chromiumPlaywright() },
                    { browser: "webkit" as const, name: "paint-webkit", provider: playwright() },
                  ],
                  commands: { ...commands, ...squircleCommands },
                },
              },
            },
          ]
        : []),
      ...(visual
        ? [
            {
              extends: true as const,
              test: {
                name: "visual",
                expect: { poll: { timeout: 10_000 } },
                // The pointer is parked before each shot, as in the mouse projects, so no screenshot
                // shows a hover left by an earlier subject's press (a hovered label hovers its control).
                setupFiles: [css, "./registry/ouro/lib/ouro/testing/setup.ts", "./registry/ouro/lib/ouro/testing/pointer-setup.ts"],
                include: ["test/**/*.visual.test.{ts,tsx}"],
                browser: {
                  enabled: true,
                  headless: true,
                  // WebKit shoots only the subjects that ask for it (`screenshot.webkit`), so its baselines stay few.
                  // Pass Chromium's mock-keychain flags on the Chromium instance alone: Linux WebKit rejects unknown flags.
                  instances: [
                    { browser: "chromium" as const, provider: chromiumPlaywright() },
                    { browser: "webkit" as const, provider: playwright() },
                  ],
                  commands,
                  // The shots are split over files that run side by side, by width; their baselines share one folder.
                  expect: {
                    toMatchScreenshot: {
                      resolveScreenshotPath: ({ arg, browserName, platform, ext, root, testFileDirectory, screenshotDirectory }: Record<"arg" | "browserName" | "platform" | "ext" | "root" | "testFileDirectory" | "screenshotDirectory", string>) =>
                        join(root, testFileDirectory, screenshotDirectory, "screenshots.visual.test.tsx", `${arg}-${browserName}-${platform}${ext}`),
                    },
                  },
                },
              },
            },
          ]
        : []),
    ], playwright),
  },
});
