import { defineConfig, devices } from "@playwright/test";

const site = "https://127.0.0.1:4179/";

export default defineConfig({
  testDir: "../site/e2e",
  reporter: "list",
  projects: [
    { name: "site-chromium", use: { ...devices["Desktop Chrome"], baseURL: site, ignoreHTTPSErrors: true, launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } } },
    { name: "site-webkit", use: { ...devices["Desktop Safari"], baseURL: site, ignoreHTTPSErrors: true } },
  ],
  webServer: {
    command: "node site/scripts/serve-pages.mjs 4179",
    cwd: process.cwd(),
    url: site,
    ignoreHTTPSErrors: true,
    timeout: 120_000,
  },
});
