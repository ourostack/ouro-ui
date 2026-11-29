import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { squircleCorners } from "../../registry/ouro/lib/ouro/squircle-corners.ts";

// The page Ouro Feel's hosts open, built as an app would build it: the registry source compiled
// with Tailwind (app.css) and squircleCorners(), in production mode, so dev-only checks cost nothing in the measures.
const repo = fileURLToPath(new URL("../..", import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  plugins: [react(), tailwindcss()],
  css: { postcss: { plugins: [squircleCorners()] } },
  resolve: { alias: { "@": repo } },
  build: {
    outDir: `${repo}.tmp/feel/page`,
    emptyOutDir: true,
    rollupOptions: { input: { index: fileURLToPath(new URL("index.html", import.meta.url)), corners: fileURLToPath(new URL("corners.html", import.meta.url)) } },
  },
  logLevel: "warn",
});
