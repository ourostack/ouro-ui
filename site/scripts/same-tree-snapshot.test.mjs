import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSnapshot } from "../e2e/same-tree-snapshot.ts";

test("the ARIA snapshot reads as nested nodes, keeping names and the states the rule compares", () => {
  const tree = parseSnapshot(['- navigation "Main":', '  - link "Home"', '  - button "Menu" [expanded]', '- checkbox "Agree" [checked] [active]', '- text: Hello'].join("\n"));
  assert.deepEqual(tree, [
    { role: "navigation", name: "Main", children: [{ role: "link", name: "Home" }, { role: "button", name: "Menu", states: ["expanded"] }] },
    { role: "checkbox", name: "Agree", states: ["checked"] },
    { role: "text", name: "Hello" },
  ]);
});
