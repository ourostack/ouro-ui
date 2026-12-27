import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { squircleCorners } from "../registry/ouro/lib/ouro/squircle-corners.ts";
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  resolve: { alias: { "@": fileURLToPath(new URL("..", import.meta.url)) } },
  plugins: [react(), tailwindcss()],
  css: { postcss: { plugins: [squircleCorners()] } },
  build: { outDir: "dist", minify: true },
});
