import { defineConfig } from "@playwright/test";

// What scripts/latency-retry.test.mjs runs through the retry, to read the log Playwright itself writes: no browser, no server.
export default defineConfig({
  testDir: ".",
  testMatch: "verdicts.mjs",
  outputDir: process.env.LATENCY_RETRY_OUTPUT,
  workers: 1,
  retries: 0,
  reporter: "list",
  projects: [{ name: "site-latency" }],
});
