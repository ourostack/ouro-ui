import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { squircleCorners } from "../../registry/ouro/lib/ouro/squircle-corners.ts";
import { fallbackCss } from "../../test/squircle-fallback.ts";

// The page Ouro Feel's hosts open, built as an app would build it: the registry source compiled
// with Tailwind (app.css) and squircleCorners(), in production mode, so dev-only checks cost nothing in the measures.
const repo = fileURLToPath(new URL("../..", import.meta.url));

// OURO_FEEL_FALLBACK=1 builds the page as an engine without corner-shape reads it (test/squircle-fallback.ts), so the measures
// time the squircle fallback's CSS in an engine that has corner-shape.
const fallback = {
  postcssPlugin: "ouro-feel-fallback",
  OnceExit(root: { toString(): string; removeAll(): void; append(css: string): void }) {
    const css = fallbackCss(root.toString());
    root.removeAll();
    root.append(css);
  },
};

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  plugins: [react(), tailwindcss()],
  css: { postcss: { plugins: [squircleCorners(), ...(process.env.OURO_FEEL_FALLBACK === "1" ? [fallback] : [])] } },
  resolve: { alias: { "@": repo } },
  build: {
    outDir: resolve(repo, process.env.OURO_FEEL_WORK ?? ".tmp/feel", "page"),
    emptyOutDir: true,
    rollupOptions: { input: { index: fileURLToPath(new URL("index.html", import.meta.url)), corners: fileURLToPath(new URL("corners.html", import.meta.url)), settled: fileURLToPath(new URL("settled.html", import.meta.url)), stability: fileURLToPath(new URL("stability.html", import.meta.url)), chrome: fileURLToPath(new URL("chrome.html", import.meta.url)), motion: fileURLToPath(new URL("motion.html", import.meta.url)) } },
  },
  logLevel: "warn",
});
