import assert from "node:assert/strict";
import { test } from "node:test";

import { knownKey as checkKey } from "../../registry/ouro/check/run.ts";
import { knownKey } from "./known.mjs";

test("an update seeds a known finding with the key the check reads it by, at any width", () => {
  for (const detail of [
    "a 412 KB file of 1600×1430 drawn at 604×540: offer a smaller one with srcset and sizes",
    "its words sit 6.0px nearer its left edge (12.0px of room on the left, 18.0px on the right, by their text): give it the same padding on both sides",
    ".hero-sub sets color: var(--ink-soft), a fixed colour; use --muted-foreground",
  ]) assert.equal(knownKey(detail), checkKey(detail));
  assert.equal(knownKey("a 412 KB file of 1600×1430 drawn at 604×540: x"), knownKey("a 412 KB file of 1600×1430 drawn at 272×243: x"));
});
