import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "../../site/e2e",
  testMatch: "orders-paint.latency.spec.ts",
  workers: 1, retries: 0, timeout: 120_000, reporter: "list",
  projects: [{
    name: "orders-probe",
    use: { ...devices["Desktop Chrome"], baseURL: "http://127.0.0.1:4179/", launchOptions: { args: ["--use-mock-keychain", "--password-store=basic"] } },
  }],
  webServer: {
    cwd: process.cwd(),
    command: "pnpm site:preview --host 127.0.0.1 --port 4179 --strictPort",
    url: "http://127.0.0.1:4179/",
    timeout: 60_000,
  },
});
