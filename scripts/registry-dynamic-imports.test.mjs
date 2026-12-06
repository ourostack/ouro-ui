import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { URL, fileURLToPath } from "node:url";

// A bundler (Vite's Rollup) warns "X is dynamically imported by A but also statically imported by
// B, dynamic import will not move module into another chunk" when an app installs both A and B. An
// app whose build fails on warnings then fails to build (spoonjoy/spoonjoy-v2#1074, Sheet). So a
// module the registry loads lazily is never also imported, as a value, by another shipped file: a
// lazy load goes through an entry file of its own, which nothing imports statically.

const root = fileURLToPath(new URL("../", import.meta.url));
const shipped = (dir) =>
  readdirSync(join(root, dir), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name) && !/\.(test|stories|test-d)\.|\.d\.ts$/.test(entry.name))
    .map((entry) => relative(root, join(entry.parentPath, entry.name)));

const resolve = (spec) => spec.replace(/^@\/registry\//, "registry/");

export function lazyAndStatic(files, read) {
  const dynamic = new Map();
  const staticBy = new Map();
  for (const file of files) {
    const text = read(file);
    for (const [, spec] of text.matchAll(/\bimport\(\s*["'](@\/registry\/[^"']+)["']\s*\)/g)) {
      const target = resolve(spec);
      dynamic.set(target, [...new Set([...(dynamic.get(target) ?? []), file])]);
    }
    for (const [, spec] of text.matchAll(/^\s*(?:import|export)\s+(?!type\b)[^;]*?\bfrom\s+["'](@\/registry\/[^"']+)["']/gm)) {
      const target = resolve(spec);
      staticBy.set(target, [...new Set([...(staticBy.get(target) ?? []), file])]);
    }
  }
  return [...dynamic.keys()].filter((target) => staticBy.has(target)).map((target) => ({ target, lazyIn: dynamic.get(target), staticIn: staticBy.get(target) }));
}

test("no registry module is loaded lazily and also imported statically by another shipped file", () => {
  const files = shipped("registry");
  const read = (file) => readFileSync(join(root, file), "utf8");
  assert.deepEqual(lazyAndStatic(files, read), []);
});

test("the check sees a module imported both ways, and leaves type-only imports alone", () => {
  const sources = {
    "registry/a.tsx": 'const load = () => import("@/registry/x");',
    "registry/b.tsx": 'import { X } from "@/registry/x";',
    "registry/c.tsx": 'import type { Y } from "@/registry/y";\nconst load = () => import("@/registry/y");',
  };
  assert.deepEqual(lazyAndStatic(Object.keys(sources), (file) => sources[file]), [
    { target: "registry/x", lazyIn: ["registry/a.tsx"], staticIn: ["registry/b.tsx"] },
  ]);
});
