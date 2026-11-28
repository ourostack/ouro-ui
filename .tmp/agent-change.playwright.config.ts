import { defineConfig, devices } from "@playwright/test";

const storybook = "http://localhost:46173";
process.env.OURO_E2E_URL = storybook;

export default defineConfig({
  testDir: "../registry/ouro/e2e",
  reporter: "list",
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: {
    cwd: "..",
    command: "pnpm exec storybook dev -p 46173 --ci --no-open",
    url: `${storybook}/iframe.html`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
