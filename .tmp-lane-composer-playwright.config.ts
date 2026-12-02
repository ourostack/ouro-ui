import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "registry/ouro/e2e",
  testMatch: "ouro/composer.spec.ts",
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "pnpm exec storybook dev -p 6006 --ci --no-open",
    url: "http://localhost:6006/iframe.html",
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
