import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { execSync } from "node:child_process";
import { join, resolve } from "node:path";
import { distGzip, distHashes } from "../site/e2e/bytes.ts";
const targets: Record<string, string> = { "css-panel.tsx": "registry/ouro/lib/ouro/css-panel.tsx", "conversation-list.tsx": "registry/ouro/components/ouro/conversation-list/conversation-list.tsx" };
execSync("node site/scripts/ship-components.mts && node site/scripts/art.mts", { stdio: "inherit" });
const lines: string[] = [];
for (const variant of readdirSync("size-variants2").sort()) {
  for (const [file, target] of Object.entries(targets)) {
    const from = join("size-variants2", variant, file);
    if (existsSync(from)) copyFileSync(from, target);
  }
  rmSync("site/dist", { recursive: true, force: true });
  execSync("npx vite build --config site/vite.config.ts --logLevel error", { stdio: "inherit" });
  const manifest = JSON.parse(readFileSync(resolve("site/dist/.vite/manifest.json"), "utf8"));
  const hashes = distHashes();
  const sizes = ["voyage", "docs"].map((kind) => {
    const entry = Object.entries<any>(manifest).find(([key, value]) => key === "index.html" && value.isEntry)!;
    const files = new Set<string>();
    const visit = (key: string) => { const item = manifest[key]; if (!item || files.has(item.file)) return; files.add(item.file); for (const d of item.imports ?? []) visit(d); };
    visit(entry[0]); visit(`src/pages/${kind}.tsx`);
    const panelFile = [...files].find((f) => readFileSync(resolve("site/dist", f), "utf8").includes("until-found"));
    return `${kind} ${[...files].reduce((s, f) => s + distGzip(f, hashes), 0)} (panel in ${panelFile} ${panelFile ? distGzip(panelFile, hashes) : "-"})`;
  });
  lines.push(`SITESIZE ${variant}: ${sizes.join("; ")}`);
}
console.log(lines.join("\n"));
process.exit(1);
