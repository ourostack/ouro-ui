import { copyFileSync, existsSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
const root = process.cwd();
if (process.argv[2] === "one") {
  const { build } = await import("vite");
  const result = await build({ root, configFile: false, logLevel: "silent", mode: "production", define: { "process.env.NODE_ENV": '"production"' }, resolve: { alias: { "@": root } },
    build: { write: false, minify: true, rollupOptions: { input: join(root, "scripts/cl-size-entry.ts"), external: [/^react($|\/)/, /^react-dom($|\/)/, /^@base-ui/, /^tailwind-merge/, /^clsx/] } } });
  const chunks = (Array.isArray(result) ? result[0] : result).output.filter((o) => o.type === "chunk");
  const code = chunks.map((c) => c.code).join("\n");
  const at = code.indexOf("aria-controls");
  console.log(`${chunks.map((c) => c.fileName + ":" + gzipSync(c.code).byteLength + ":" + c.code.includes("aria-controls")).join(" ")} raw ${code.length} gzip ${chunks.reduce((s, c) => s + gzipSync(c.code).byteLength, 0)} at ${at}`);
  process.exit(0);
}
const targets = { "css-panel.tsx": "registry/ouro/lib/ouro/css-panel.tsx", "conversation-list.tsx": "registry/ouro/components/ouro/conversation-list/conversation-list.tsx" };
for (const variant of readdirSync(join(root, "size-variants")).sort()) {
  for (const [file, target] of Object.entries(targets)) {
    const from = join(root, "size-variants", variant, file);
    if (existsSync(from)) copyFileSync(from, join(root, target));
  }
  const run = spawnSync(process.execPath, ["scripts/cl-size.mjs", "one"], { encoding: "utf8" });
  console.log(`SIZE ${variant}: ${run.stdout.trim()} ${run.stderr.slice(0, 300)}`);
}
process.exit(1);
