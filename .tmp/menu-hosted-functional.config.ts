import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "../site/e2e",
  testMatch: /site-menu\.spec\.ts$/,
  workers: 1,
  timeout: 90_000,
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], baseURL: "https://127.0.0.1:4279/", ignoreHTTPSErrors: true } },
    { name: "webkit", use: { ...devices["Desktop Safari"], baseURL: "https://127.0.0.1:4279/", ignoreHTTPSErrors: true } },
  ],
  webServer: {
    command: "node ../site/scripts/serve-pages.mjs 4279",
    url: "https://127.0.0.1:4279/",
    ignoreHTTPSErrors: true,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
