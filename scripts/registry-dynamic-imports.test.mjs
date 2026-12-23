import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { treeFiles } from "./tree.mjs";
import * as ts from "./ts71.mts";
import { URL, fileURLToPath } from "node:url";

// A bundler (Vite's Rollup) warns "X is dynamically imported by A but also statically imported by
// B, dynamic import will not move module into another chunk" when an app installs both A and B. An
// app whose build fails on warnings then fails to build (spoonjoy/spoonjoy-v2#1074, Sheet). So a
// module the registry loads lazily is never also imported, as a value, by another shipped file: a
// lazy load goes through an entry file of its own, which nothing imports statically.

const root = fileURLToPath(new URL("../", import.meta.url));
const shipped = (dir) =>
  treeFiles(join(root, dir))
    .filter((file) => /\.(ts|tsx)$/.test(file) && !/\.(test|stories|test-d)\.|\.d\.ts$/.test(file))
    .map((file) => `${dir}/${file}`);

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

function unhandledImports(file, text) {
  if (!text.includes("import")) return [];
  const source = ts.createSourceFile(file, text);
  const found = [];
  const visit = (node) => {
    if (ts.isVoidExpression(node) || ts.isExpressionStatement(node)) {
      let expression = node.expression;
      let handler;
      while (ts.isParenthesizedExpression(expression) || ts.isCallExpression(expression)) {
        if (ts.isParenthesizedExpression(expression)) {
          expression = expression.expression;
          continue;
        }
        const callee = expression.expression;
        if (callee.kind === ts.SyntaxKind.ImportKeyword && (!handler || ["null", "undefined"].includes(handler.getText(source)))) {
          found.push(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1);
        }
        if (!ts.isPropertyAccessExpression(callee)) break;
        handler = callee.name.text === "then" ? expression.arguments[1] : callee.name.text === "catch" ? expression.arguments[0] : undefined;
        expression = callee.expression;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

test("a discarded import handles rejection on the import itself, not on the code it runs", () => {
  const source = [
    'void import("./a");',
    'void (import("./b").then(use));',
    'void import("./c").then(use).catch(ignore);',
    'void import("./d").then(use, onFailure);',
    'void import("./e").catch(onFailure);',
    'void somethingElse(); // void import("./f");',
    'void (import("./g")).then(use, undefined);',
    'import("./h");',
    'import("./i").then(use);',
    'import("./j").then(use, onFailure);',
    'const deferred = import("./k");',
  ].join("\n");
  assert.deepEqual(unhandledImports("example.ts", source), [1, 2, 3, 7, 8, 9]);
});

test("shipped code handles the rejection of each directly discarded import", () => {
  const failures = shipped("registry").flatMap((file) =>
    unhandledImports(file, readFileSync(join(root, file), "utf8")).map((line) => `${file}:${line}`));
  assert.deepEqual(failures, [], "Use lazyImport or handle the rejection in import(...).then(use, onFailure).");
});
