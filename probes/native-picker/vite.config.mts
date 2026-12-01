import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { squircleCorners } from "../../registry/ouro/lib/ouro/squircle-corners.ts";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": resolve(".") } },
  css: { postcss: { plugins: [squircleCorners()] } },
  build: { rollupOptions: { input: resolve("probes/native-picker/index.html") } },
});
