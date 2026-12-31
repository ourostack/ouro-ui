import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("CI type-checks every shipped Ouro AX source against newest @types/node", () => {
  const config = JSON.parse(readFileSync(join(root, "tsconfig.ax.json"), "utf8"));
  const sources = readdirSync(join(root, "registry/ouro/ax")).filter((file) => file.endsWith(".ts"));
  assert.ok(sources.includes("xray.ts"));
  assert.deepEqual(config.include, ["registry/ouro/ax/*.ts"]);
  assert.deepEqual(config.compilerOptions.types, ["node"]);

  const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  assert.match(ci, /^ {6}- run: pnpm typecheck$/m);
  assert.match(ci, /npm install --prefix "\$RUNNER_TEMP\/ouro-ax-node-types" --no-save --no-package-lock @types\/node@latest/);
  assert.match(ci, /node node_modules\/typescript7\/bin\/tsc --project tsconfig\.ax\.json --typeRoots "\$RUNNER_TEMP\/ouro-ax-node-types\/node_modules\/@types"/);
});
