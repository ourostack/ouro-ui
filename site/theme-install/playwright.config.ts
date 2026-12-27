import { defineConfig, devices } from "@playwright/test";
import { offlineProxy } from "../../scripts/offline-browser.mjs";

// The copy-theme install proof (site/scripts/theme-install-test.sh runs it): the built site and
// a clean shadcn app per preset, served side by side, compared in Chromium.
export default defineConfig({
  testDir: ".",
  forbidOnly: !!process.env["CI"],
  reporter: process.env["CI"] ? [["list"], ["html", { open: "never" }]] : "list",
  use: { proxy: offlineProxy },
  projects: [{ name: "theme-install", use: { ...devices["Desktop Chrome"], launchOptions: { args: ["--use-mock-keychain", "--password-store=basic"] }, baseURL: "http://127.0.0.1:4190/" } }],
  webServer: {
    command: "node serve.mjs",
    url: "http://127.0.0.1:4190/",
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
