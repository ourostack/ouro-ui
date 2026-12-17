import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildRegistry } from "./registry.mts";
import { scratchDir } from "./scratch.mjs";

// What an app's linter says about the source the runtime items install. A stock Vite app
// lints with oxlint and the config in scripts/fixtures/vite-oxlint (Vite's react-ts
// template), so a fresh install must add no warnings to its `npm run lint`.

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const optional = (name) => name === "ouro-testing" || name === "ouro-tests" || name.endsWith("-tests");

test("the runtime items' source passes a stock Vite app's oxlint with no warnings", () => {
  const files = buildRegistry(root)
    .items.filter((item) => !optional(item.name))
    .flatMap((item) => item.files ?? [])
    .map((file) => file.path)
    .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".d.ts"));
  assert.ok(files.length > 10);
  const result = spawnSync(
    join(root, "node_modules/.bin/oxlint"),
    ["-c", "scripts/fixtures/vite-oxlint/.oxlintrc.json", "--format", "unix", ...files],
    { cwd: root, encoding: "utf8" },
  );
  const warnings = result.stdout.split("\n").filter((line) => /: (warning|error) /i.test(line) || /\[(Warning|Error)/.test(line));
  assert.deepEqual(warnings, [], result.stdout);
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

// Children passed as a prop, which apps lint for (react(no-children-prop), in oxlint's and ESLint's React rules) and
// some hold to a ratchet that refuses a new hit: every file an item installs, its tests and type tests too, passes
// children as children, so an update never raises that count in an app (spoonjoy-v2#814).
test("no file an item installs passes children as a prop", () => {
  const files = [...new Set(buildRegistry(root).items.flatMap((item) => item.files ?? []).map((file) => file.path))].filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".d.ts"));
  assert.ok(files.some((path) => path.endsWith(".test-d.ts")), "the type tests are among them");
  const result = spawnSync(join(root, "node_modules/.bin/oxlint"), ["--react-plugin", "-A", "all", "-D", "react/no-children-prop", "--format", "unix", ...files], { cwd: root, encoding: "utf8" });
  const hits = result.stdout.split("\n").filter((line) => line.includes("no-children-prop"));
  assert.deepEqual(hits, [], "pass children as JSX children; a type test checks a call's props through propsOf, as menu.test-d.ts does");
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

// The React rules an app's oxlint denies, held over everything under registry/ (tests and stories too), so an update
// never adds a hit to an app that gates on them.
const reactRules = ["react/globals", "react/jsx-key", "react/immutability", "react/no-danger-with-children", "react/rules-of-hooks"];
const reactArgs = ["--react-plugin", "-A", "all", ...reactRules.flatMap((rule) => ["-D", rule]), "--format", "unix"];

test("registry/ passes the React rules an app's oxlint denies", () => {
  const result = spawnSync(join(root, "node_modules/.bin/oxlint"), [...reactArgs, "registry"], { cwd: root, encoding: "utf8" });
  const hits = result.stdout.split("\n").filter((line) => /react\//.test(line));
  assert.deepEqual(hits, [], "fix the hit: add a key to each mapped element, call hooks at the top level of a component, and leave props and refs unmutated");
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test("the React rules catch a list item with no key and a hook called in a condition", () => {
  const dir = scratchDir("oxlint-react");
  writeFileSync(
    join(dir, "bad.tsx"),
    'import { useState } from "react";\nexport function Bad({ items, on }: { items: string[]; on: boolean }) {\n  if (on) useState(0);\n  return <ul>{items.map((item) => <li>{item}</li>)}</ul>;\n}\n',
  );
  const result = spawnSync(join(root, "node_modules/.bin/oxlint"), [...reactArgs, dir], { cwd: root, encoding: "utf8" });
  assert.match(result.stdout, /jsx-key/);
  assert.match(result.stdout, /rules-of-hooks/);
  assert.notEqual(result.status, 0);
});
