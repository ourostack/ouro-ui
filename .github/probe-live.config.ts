import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  testMatch: "probe-live.spec.ts",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: 1,
  workers: 2,
  reporter: "list",
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
