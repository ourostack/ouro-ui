import { defineConfig } from "@playwright/test";
import { offlineProxy } from "./scripts/offline-browser.mjs";

export default defineConfig({
  testDir: "./test",
  testMatch: "app-host-browser.spec.js",
  workers: 1,
  // Under the script test's own limit, so Playwright stops its server and browser itself.
  globalTimeout: 90_000,
  use: {
    proxy: offlineProxy,
    baseURL: "http://127.0.0.1:4188",
    browserName: "chromium",
    launchOptions: {
      ...(process.env["OURO_CHROMIUM"] ? { executablePath: process.env["OURO_CHROMIUM"] } : {}),
      args: ["--use-mock-keychain", "--password-store=basic"],
    },
  },
  projects: [{ name: "app-host" }],
  webServer: {
    command: "node node_modules/vite/bin/vite.js --config vite.app-host.config.ts --host 127.0.0.1 --port 4188 --strictPort",
    url: "http://127.0.0.1:4188/test/fixtures/app-host/browser.html",
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
