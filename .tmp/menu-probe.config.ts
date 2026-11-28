import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "../site/e2e",
  testMatch: /site-menu\.latency\.spec\.ts$/,
  workers: 1,
  timeout: 120_000,
  projects: [
    { name: "site-latency", use: { ...devices["Desktop Chrome"], baseURL: "http://127.0.0.1:4179/" } },
  ],
  webServer: {
    command: "pnpm site:preview --host 127.0.0.1 --port 4179 --strictPort",
    url: "http://127.0.0.1:4179/",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
