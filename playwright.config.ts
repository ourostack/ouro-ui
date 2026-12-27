import { defineConfig, devices } from "@playwright/test";
import { offlineProxy } from "./scripts/offline-browser.mjs";
import { e2eServersNeeded } from "./scripts/playwright-servers.mjs";

// End-to-end specs: registry/ouro/e2e/ouro/*.spec.ts, the specs each item installs into an
// app's e2e/ouro/. They open stories in a Storybook (OURO_E2E_URL, default
// http://localhost:6006); here, this repository's own.
/** Where the site's specs find the built site (site/scripts/serve-pages.mjs). */
const SITE = "https://127.0.0.1:4179/";
const servers = e2eServersNeeded();
const webServer = [
  ...(servers.storybook
    ? [
        {
          command: "pnpm exec storybook dev -p 6006 --ci --no-open",
          url: "http://localhost:6006/iframe.html",
          reuseExistingServer: !process.env["CI"],
          timeout: 180_000,
        },
      ]
    : []),
  ...(servers.site
    ? [
        {
          // Vite preview's HTTP/1.1 server, with gzip made on the fly in chunks, left WebKit with pages
          // whose own requests failed ("WebKit encountered an internal error") or whose HTML arrived
          // still compressed (probe run 41191679257: 9 such runs of the 320 px reflow loop in 80 under
          // Vite preview, 1 in 160 served this way).
          // Playwright shows stderr. Keep the build's stdout quiet, then surface its success and the server's listen callback.
          command: "pnpm site:build && echo site:build complete 1>&2 && node site/scripts/serve-pages.mjs 4179 1>&2",
          url: SITE,
          ignoreHTTPSErrors: true,
          reuseExistingServer: false,
          timeout: 180_000,
        },
      ]
    : []),
];

export default defineConfig({
  testDir: "registry/ouro/e2e",
  // The screen-reader specs need VoiceOver or NVDA: playwright.screen-reader.config.ts runs them. The probes
  // (registry/ouro/e2e/probes/) are measurements that run on their own schedule: playwright.probes.config.ts runs them.
  testIgnore: /\.sr\.spec\.ts$|[\\/]probes[\\/]/,
  // Every test on its own, so CI's --shard splits tests, not files: by file, the site projects'
  // long specs all landed in the last of the e2e shards (8.5 min of specs against 3-4 for the
  // others). The specs share no state between tests.
  fullyParallel: true,
  forbidOnly: !!process.env["CI"],
  // The site's voyage pages, opened once per browser before any spec, so no spec pays a fresh
  // runner's one-time cost of their first visit (site/e2e/warm-up.ts).
  ...(servers.site ? { globalSetup: "./site/e2e/warm-up.ts" } : {}),
  retries: process.env["CI"] ? 1 : 0,
  reporter: process.env["CI"]
    ? [
        ["list"],
        ["html", { open: "never" }],
        // CI's e2e shards: how long each spec file took, for `node scripts/shard.mjs refresh`.
        ...(process.env["OURO_E2E_TIMINGS"] ? [["./scripts/timings-playwright-reporter.mjs", { outputFile: process.env["OURO_E2E_TIMINGS"] }] as const] : []),
        // A page load that timed out: whether the server still answers, and the machine's load, for the job's report (#1845).
        ["./scripts/goto-timeout-reporter.mjs", { outputFile: ".tmp/e2e-stalls/goto-timeouts.txt" }] as const,
      ]
    : "list",
  use: { proxy: offlineProxy },
  projects: [
    // A failed test keeps its trace (each step and how long it took) and a screenshot of where it stood.
    { name: "chromium", use: { ...devices["Desktop Chrome"], launchOptions: { args: ["--use-mock-keychain", "--password-store=basic"] }, trace: "retain-on-failure", screenshot: "only-on-failure" } },
    { name: "webkit", use: { ...devices["Desktop Safari"], trace: "retain-on-failure", screenshot: "only-on-failure" } },
    // The stage's latency spec runs alone (playwright.latency.config.ts). The site's specs run
    // against the build served as GitHub Pages serves it (site/scripts/serve-pages.mjs: HTTP/2, TLS,
    // gzip with a length), so they check what people get; its certificate is self-signed. With no retry to record on, a failed
    // test keeps its trace: each step and how long it took, no screenshots or DOM snapshots, which cost time on every test (#2685).
    { name: "site-chromium", testDir: "site/e2e", testIgnore: /\.latency\.spec\.ts$/, retries: 0, use: { ...devices["Desktop Chrome"], launchOptions: { args: ["--use-mock-keychain", "--password-store=basic"] }, baseURL: SITE, ignoreHTTPSErrors: true, trace: { mode: "retain-on-failure", screenshots: false, snapshots: false } } },
    { name: "site-webkit", testDir: "site/e2e", testIgnore: /\.latency\.spec\.ts$/, retries: 0, use: { ...devices["Desktop Safari"], baseURL: SITE, ignoreHTTPSErrors: true, trace: { mode: "retain-on-failure", screenshots: false, snapshots: false } } },
  ],
  ...(webServer.length > 0 ? { webServer } : {}),
});
