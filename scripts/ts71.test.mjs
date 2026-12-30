import assert from "node:assert/strict";
import { test } from "node:test";
import { API } from "typescript7/sync";
import * as ts from "./ts71.mts";

test("createSourceFile leaves no parsed file held, and its tree still reads afterwards", (t) => {
  const { addSourceFileLease } = API.prototype;
  const clients = new Set();
  let leases = 0;
  t.mock.method(API.prototype, "addSourceFileLease", function (...args) {
    clients.add(this);
    leases += 1;
    return addSourceFileLease.apply(this, args);
  });
  const texts = ["a", "b", "c"].map((name) => `// about ${name}\nexport const ${name} = <p title="${name}">{call(${name})}</p>;\n`);
  // The same path each time, as when several rules read one file.
  const trees = texts.map((text) => ts.createSourceFile("one.tsx", text));
  assert.equal(leases, 3, "each parse takes a lease, so this test sees what holds a file");
  assert.deepEqual([...clients].map((client) => client.activeSourceFileLeases.size), [0]);
  trees.forEach((tree, index) => {
    const calls = [];
    const walk = (node) => {
      if (ts.isCallExpression(node)) calls.push(node.getText(tree));
      ts.forEachChild(node, walk);
    };
    walk(tree);
    const name = ["a", "b", "c"][index];
    assert.equal(tree.text, texts[index]);
    assert.deepEqual(calls, [`call(${name})`]);
    assert.equal(ts.getLeadingCommentRanges(tree.text, tree.statements[0].getFullStart())?.length, 1);
  });
});
