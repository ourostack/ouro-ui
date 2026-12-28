// Holds Vite between "is there a deps folder?" and the rename onto it, so two runners meet there each time, not once in hundreds.
import { readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
const seen = new Set();
for (const from of ["vitest/package.json", "vite/package.json"]) {
  const file = createRequire(join(process.cwd(), "x.js")).resolve(from);
  let vite;
  try { vite = createRequire(realpathSync(file)).resolve("vite/package.json"); } catch { vite = file; }
  const chunks = join(dirname(realpathSync(vite)), "dist/node/chunks");
  for (const name of readdirSync(chunks)) {
    const path = join(chunks, name);
    if (seen.has(path)) continue;
    const text = readFileSync(path, "utf8");
    const line = "const depsCacheDirPresent = fs.existsSync(depsCacheDir);";
    if (!text.includes(line)) continue;
    seen.add(path);
    writeFileSync(path, text.replace(line, `${line} if (process.env.OURO_MUTATION) await new Promise((done) => setTimeout(done, 4000));`));
    console.log("widened", path);
  }
}
if (seen.size === 0) throw new Error("no Vite commit() found");
