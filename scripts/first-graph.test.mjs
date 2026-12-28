import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const probe = join(root, "scripts/fixtures/first-graph-probe.tsx");
const components = ["Dialog", "Sheet", "Select", "Toaster", "EmojiPicker", "Command", "Combobox"];

async function firstGraph(omit) {
  let removed = false;
  const result = await build({
    root,
    configFile: false,
    logLevel: "silent",
    mode: "production",
    plugins: omit ? [{
      name: "omit-example-component",
      enforce: "pre",
      transform(code, id) {
        if (id !== probe) return;
        const lines = code.split("\n");
        const kept = lines.filter((line) => !line.trim().startsWith(`<${omit} `) && line.trim() !== `<${omit} />`);
        removed = kept.length !== lines.length;
        return kept.join("\n");
      },
    }] : [],
    resolve: { alias: { "@": root } },
    build: { write: false, rollupOptions: { input: probe } },
  });
  if (omit) assert.ok(removed, `the example must contain ${omit}`);
  const chunks = (Array.isArray(result) ? result[0] : result).output.filter((output) => output.type === "chunk");
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const first = new Set();
  function visit(chunk) {
    if (!chunk || first.has(chunk.fileName)) return;
    first.add(chunk.fileName);
    for (const name of chunk.imports) visit(byName.get(name));
  }
  chunks.filter((chunk) => chunk.isEntry).forEach(visit);
  const loaded = chunks.filter((chunk) => first.has(chunk.fileName));
  const bytes = loaded.reduce((sum, chunk) => sum + Buffer.byteLength(chunk.code), 0);
  const modules = [...new Set(loaded.flatMap((chunk) => Object.keys(chunk.modules).map((id) => id.startsWith("\0") ? id.slice(1) : relative(root, id))))].sort();
  return { bytes, modules };
}

test("the example records the modules and bytes loaded in its first graph", async () => {
  const { bytes, modules } = await firstGraph();
  assert.ok(bytes > 0 && modules.length > 0);
  console.log(`First graph: ${bytes} bytes, ${modules.length} modules`);
  if (process.env.OURO_FIRST_GRAPH_MODULES) console.log(modules.join("\n"));
  for (const component of components) {
    const without = await firstGraph(component);
    console.log(`Without ${component}: ${without.bytes} bytes (${bytes - without.bytes} fewer)`);
  }
});
