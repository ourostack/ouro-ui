import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build, preview } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { chromium } from "playwright";
import { check } from "../registry/ouro/check/run.ts";
import { fragmentFocusScript } from "../registry/ouro/lib/ouro/fragment-focus-script.ts";

const config = {
  configFile: false,
  root: resolve(".tmp"),
  plugins: [
    react(),
    tailwindcss(),
    { name: "fragment-focus", transformIndexHtml: () => [{ tag: "script", children: fragmentFocusScript(), injectTo: "body-prepend" }] },
  ],
  resolve: { alias: { "@": process.cwd() } },
  build: {
    outDir: "component-proof-dist",
    emptyOutDir: false,
    rollupOptions: { input: resolve(".tmp/component-clearance-proof.html") },
  },
  preview: { host: "127.0.0.1", port: 0 },
};

await build(config);
const server = await preview(config);
try {
  const address = server.httpServer.address();
  if (!address || typeof address === "string") throw new Error("Vite preview did not open a local port");
  const origin = `http://127.0.0.1:${address.port}`;
  const targets = (process.argv.length > 2 ? process.argv.slice(2) : ["picker", "header", "composer", "field", "popover"]).map(
    (component) => `${origin}/component-clearance-proof.html?component=${component === "picker-small" ? "picker&small=" : component}`,
  );
  const require = createRequire(import.meta.url);
  const axe = await readFile(require.resolve("axe-core/axe.min.js"), "utf8");
  const report = await check({
    targets,
    out: ".tmp/component-check-proof",
    sizes: [[390, 844], [1280, 800]],
    themes: ["light", "dark"],
    config: {
      states: {
        "/component-clearance-proof.html?component=picker": {
          open: ['text=React'],
        },
        "/component-clearance-proof.html?component=picker&small=": {
          open: ['text=React'],
        },
        "/component-clearance-proof.html?component=popover": {
          open: ['text=Share link'],
        },
      },
    },
    axe,
    chromium,
  });
  console.log(JSON.stringify({ findings: report.findings, gated: report.gated, scanned: report.scanned }, null, 2));
  if (report.gated.length) process.exitCode = 1;
} finally {
  await new Promise((resolveClose, reject) => server.httpServer.close((error) => error ? reject(error) : resolveClose()));
}
