import { defineConfig, devices } from "@playwright/test";
import { offlineProxy } from "./scripts/offline-browser.mjs";
import { latencyServersNeeded } from "./scripts/playwright-servers.mjs";

const servers = latencyServersNeeded();
const webServer = [
  ...(servers.sitePreview
    ? [
        {
          command: "pnpm site:build && pnpm site:preview --host 127.0.0.1 --port 4179 --strictPort",
          url: "http://127.0.0.1:4179/",
          reuseExistingServer: !process.env["CI"],
          timeout: 180_000,
        },
      ]
    : []),
  ...(servers.patterns
    ? [
        {
          command: "node scripts/pattern-size.mjs --out node_modules/.cache/pattern-apps; pnpm exec vite preview node_modules/.cache/pattern-apps --outDir . --host 127.0.0.1 --port 4183 --strictPort",
          url: "http://127.0.0.1:4183/bare-app/dist/",
          reuseExistingServer: !process.env["CI"],
          timeout: 120_000,
        },
      ]
    : []),
  ...(servers.webkitPages
    ? [
        {
          command: "node site/scripts/serve-pages.mjs 4181",
          url: "https://127.0.0.1:4181/",
          ignoreHTTPSErrors: true,
          reuseExistingServer: !process.env["CI"],
          timeout: 60_000,
        },
      ]
    : []),
];

// The voyage stage's interaction latency (`pnpm test:latency`, CI's latency job):
// site/e2e/*.latency.spec.ts against the production build, in Chromium (CPU throttling is a DevTools
// feature), one test at a time, so no other worker shares the CPU being measured. The stage's switch
// to still water is also measured in WebKit (site/e2e/stage-switch.latency.spec.ts).
export default defineConfig({
  testDir: "site/e2e",
  testMatch: /\.latency\.spec\.ts$/,
  outputDir: "test-results/latency",
  workers: 1,
  // Each control is pressed 22 times, or 42 when its first 20 call for 20 more, each press settling before the next
  // (site/e2e/latency.ts).
  timeout: 120_000,
  fullyParallel: false,
  retries: 0,
  forbidOnly: !!process.env["CI"],
  reporter: process.env["CI"] ? [["list"], ["html", { open: "never", outputFolder: "playwright-report/latency" }]] : "list",
  use: { proxy: offlineProxy },
  projects: [
    { name: "site-latency", testIgnore: /patterns\.latency\.spec\.ts$/, use: { ...devices["Desktop Chrome"], launchOptions: { args: ["--use-mock-keychain", "--password-store=basic"] }, baseURL: "http://127.0.0.1:4179/" } },
    // The page patterns' first paint (site/e2e/patterns.latency.spec.ts), each a production app of its own.
    { name: "patterns-latency", testMatch: /patterns\.latency\.spec\.ts$/, use: { ...devices["Desktop Chrome"], launchOptions: { args: ["--use-mock-keychain", "--password-store=basic"] }, baseURL: "http://127.0.0.1:4183/" } },
    // The switch to still water's frames in WebKit too, where its costs were found (#667). Served as GitHub Pages serves
    // the site (site/scripts/serve-pages.mjs), as the site's other WebKit specs are: under Vite preview WebKit lost pages.
    { name: "site-latency-webkit", testMatch: /(stage-switch|tabs)\.latency\.spec\.ts$/, use: { ...devices["Desktop Safari"], baseURL: "https://127.0.0.1:4181/", ignoreHTTPSErrors: true } },
  ],
  // In order: the first builds the site, then the second serves that build; the third builds and serves the page
  // patterns' apps (scripts/pattern-size.mjs, whose own test holds their sizes, so a size over its ceiling still serves).
  ...(webServer.length > 0 ? { webServer } : {}),
});
