import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";
import { fragmentFocusScript } from "../../registry/ouro/lib/ouro/fragment-focus-script.ts";
import { squircleCorners, squircleCornersDedupe } from "../../registry/ouro/lib/ouro/squircle-corners.ts";

const repo = process.cwd();

function fragmentFocus(): Plugin {
  return {
    name: "fragment-focus",
    transformIndexHtml: () => [{ tag: "script", children: fragmentFocusScript(), injectTo: "body-prepend" }],
  };
}

export default defineConfig({
  root: resolve(repo, ".tmp/agent-change-fixture"),
  plugins: [react(), tailwindcss(), squircleCornersDedupe(), fragmentFocus()],
  css: { postcss: { plugins: [squircleCorners()] } },
  resolve: { alias: { "@": repo } },
  build: { outDir: resolve(repo, ".tmp/agent-change-fixture-dist-v1") },
});
