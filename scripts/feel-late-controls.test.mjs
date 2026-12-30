import assert from "node:assert/strict";
import { test } from "node:test";
import { parentRoute } from "../feel/late-control-route.mts";

test("a late control takes the route of its deepest visited parent across both path separators", () => {
  const root = "div:0>ul:0";
  const row = `${root}>li:1`;
  const popup = `${row}⇢div:0`;
  const routes = new Map([[root, []], [row, []], [popup, [{ target: row }]]]);

  assert.equal(parentRoute(`${popup}>button:0`, routes), popup);
  assert.equal(parentRoute(`${row}>button:0`, routes), row);
  assert.equal(parentRoute(`${root}>button:0`, routes), root);
  assert.equal(parentRoute("button:0", routes), undefined);
  assert.equal(parentRoute(`${root}⇢div:0>button:0`, new Map([[root, []]])), undefined);
});
