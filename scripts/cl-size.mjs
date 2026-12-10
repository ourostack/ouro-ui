import { copyFileSync, existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { build } from "vite";
const root = process.cwd();
const targets = { "css-panel.tsx": "registry/ouro/lib/ouro/css-panel.tsx", "conversation-list.tsx": "registry/ouro/components/ouro/conversation-list/conversation-list.tsx" };
const out = [];
for (const variant of readdirSync(join(root, "size-variants")).sort()) {
  for (const [file, target] of Object.entries(targets)) {
    const from = join(root, "size-variants", variant, file);
    if (existsSync(from)) copyFileSync(from, join(root, target));
  }
  const result = await build({ root, configFile: false, logLevel: "silent", mode: "production", define: { "process.env.NODE_ENV": '"production"' }, resolve: { alias: { "@": root } },
    build: { write: false, minify: true, rollupOptions: { input: join(root, "scripts/cl-size-entry.ts"), external: [/^react($|\/)/, /^react-dom($|\/)/, /^@base-ui/, /^tailwind-merge/, /^clsx/] } } });
  const chunks = (Array.isArray(result) ? result[0] : result).output.filter((o) => o.type === "chunk");
  const entry = chunks.filter((c) => c.isEntry);
  const raw = entry.reduce((s, c) => s + c.code.length, 0);
  const gz = entry.reduce((s, c) => s + gzipSync(c.code).byteLength, 0);
  out.push(`SIZE ${variant}: raw ${raw} gzip ${gz} chunks ${chunks.length} mods ${entry.flatMap((c) => Object.keys(c.modules)).map((m) => m.replace(root, "")).filter((m) => !m.includes("node_modules")).join(",").slice(0, 600)}`);
  if (variant.startsWith("b-head")) {
    const code = entry.map((c) => c.code).join("\n");
    const at = code.indexOf("aria-controls");
    out.push(`SNIP ${variant}: ${code.slice(Math.max(0, at - 1500), at + 300).replace(/\n/g, " ")}`);
  }
}
console.log(out.join("\n"));
process.exit(1);
