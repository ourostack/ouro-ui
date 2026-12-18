import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const components = join(root, "registry/ouro/components/ouro");

// Style modules a consumer loads under Node, where the "@/" alias does not resolve.
const PURE = ["local-date/local-date-styles.ts", "relative-time/relative-time-styles.ts"];
const IMPORT = /from\s+"([^"]+)"/g;

const imports = (file) => [...readFileSync(file, "utf8").matchAll(IMPORT)].map((match) => match[1]);

const reached = (file, seen = new Set()) => {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const spec of imports(file)) {
    if (!spec.startsWith(".")) continue;
    const base = resolve(dirname(file), spec);
    for (const candidate of [`${base}.ts`, join(base, "index.ts")]) {
      try {
        readFileSync(candidate);
        reached(candidate, seen);
        break;
      } catch {
        // Not this extension.
      }
    }
  }
  return seen;
};

test("pure style modules, and what they import, use no alias imports", () => {
  for (const name of PURE) {
    for (const file of reached(join(components, name))) {
      const aliased = imports(file).filter((spec) => spec.startsWith("@/"));
      assert.deepEqual(aliased, [], `${file.replace(root, "")} imports through the alias`);
    }
  }
});
