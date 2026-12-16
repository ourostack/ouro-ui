import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { appendFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import type { BrowserCommand } from "vitest/node";
import { commands } from "../registry/ouro/lib/ouro/testing/commands.ts";
import { squircleCorners } from "../registry/ouro/lib/ouro/squircle-corners.ts";
import { CHROMIUM_KEYCHAIN_ARGS } from "../scripts/chromium-launch.mjs";

const repo = fileURLToPath(new URL("..", import.meta.url));
const report = process.env.OURO_FEEL_LAYOUT_OUT;
if (!report) throw new Error("Set OURO_FEEL_LAYOUT_OUT to a new report file path.");
const out = resolve(repo, report);

const begin: BrowserCommand<[string]> = async (_context, record) => {
  await writeFile(out, `${record}\n`, { flag: "wx" });
};
const record: BrowserCommand<[string]> = async (_context, line) => {
  await appendFile(out, `${line}\n`);
};

export default defineConfig({
  root: repo,
  plugins: [react(), tailwindcss()],
  css: { postcss: { plugins: [squircleCorners()] } },
  resolve: { alias: { "@": repo } },
  test: {
    include: ["feel/layout-sweep.test.tsx"],
    setupFiles: ["./app.css"],
    provide: { ouroStories: null, ouroSlice: null, hostPlatform: process.platform, feelStory: process.env.OURO_FEEL_STORY ?? null },
    expect: { poll: { timeout: 10_000 } },
    browser: {
      enabled: true,
      headless: true,
      provider: playwright({
        launchOptions: {
          ...(process.env.OURO_FEEL_BROWSER === "webkit" ? {} : { args: CHROMIUM_KEYCHAIN_ARGS }),
          ...(process.env.OURO_FEEL_CHROMIUM_PATH ? { executablePath: process.env.OURO_FEEL_CHROMIUM_PATH } : {}),
        },
      }),
      instances: [{ browser: process.env.OURO_FEEL_BROWSER === "webkit" ? "webkit" : "chromium" }],
      commands: { ...commands, beginFeelLayout: begin, recordFeelLayout: record },
    },
  },
});
