// X-ray (Inspector) tags each component root with the registry item its `data-ouro` name belongs
// to, and links the tag to that item's docs. A root whose name is no item, and is not an overlay's
// wrapper, would link to a docs page that does not exist: this reads every root name the
// components' source writes and holds each to an item. It runs in Node because it only reads
// source: in a browser project, Vite transformed and instrumented every component again to serve
// its text, which held up the browser commands of the tests running beside it (#237).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { URL, fileURLToPath } from "node:url";
import { itemFor } from "../registry/ouro/components/ouro/inspector/inspector-styles.ts";
import { treeFiles } from "./tree.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const components = join(root, "registry/ouro/components/ouro");

test("X-ray names a registry item for every component root, and skips only an overlay's wrappers", () => {
  const items = new Set(JSON.parse(readFileSync(join(root, "registry.json"), "utf8")).items.map((item) => item.name));
  const sources = treeFiles(components).filter((file) => file.endsWith(".tsx") && !/\.(test|stories)\.tsx$/.test(file));
  const names = [...new Set(sources.flatMap((file) => [...readFileSync(join(components, file), "utf8").matchAll(/data-ouro="([a-z-]+)"/g)].map((match) => match[1])))];
  assert.ok(names.length > 50, `found ${names.length} root names`);
  const unknown = names.filter((name) => itemFor(name) !== null && !items.has(itemFor(name)));
  assert.deepEqual(unknown, [], "map these roots to their item in inspector-styles.ts");
  const skipped = names.filter((name) => itemFor(name) === null);
  assert.deepEqual(skipped.filter((name) => !/-(portal|positioner|backdrop|viewport)$/.test(name)), []);
  assert.equal(itemFor("radio"), "radio-group");
  assert.equal(itemFor("page-section"), "page-shell");
  assert.equal(itemFor("sheet-portal"), null);
});
