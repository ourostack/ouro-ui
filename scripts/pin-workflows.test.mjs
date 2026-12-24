import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("every pin workflow authors its commit through pin-author.sh, as the maintainer and never a bot", () => {
  const script = readFileSync(join(root, "scripts/pin-author.sh"), "utf8");
  assert.match(script, /email="16390116\+arimendelow@users\.noreply\.github\.com"/);
  assert.doesNotMatch(script, /\[bot\]/);
  for (const file of ["docs-pin.yml", "core-pin.yml", "kit-pin.yml", "sync-brand.yml"]) {
    const text = readFileSync(join(root, ".github/workflows", file), "utf8");
    assert.match(text, /bash scripts\/pin-author\.sh/, file);
  }
});
