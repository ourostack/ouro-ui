import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("every pin workflow authors its commit as the DOCS_PIN_TOKEN account, else the app that opens the pull request, else github-actions[bot]", () => {
  const script = readFileSync(join(root, "scripts/pin-author.sh"), "utf8");
  assert.match(script, /email="\$\{uid\}\+\$\{APP_SLUG\}\[bot\]@users\.noreply\.github\.com"/);
  assert.match(script, /41898282\+github-actions\[bot\]@users\.noreply\.github\.com/);
  for (const file of ["docs-pin.yml", "core-pin.yml", "kit-pin.yml"]) {
    const text = readFileSync(join(root, ".github/workflows", file), "utf8");
    assert.match(text, /APP_SLUG: \$\{\{ steps\.app\.outputs\.app-slug \}\}/, file);
    assert.match(text, /PIN_TOKEN: \$\{\{ secrets\.DOCS_PIN_TOKEN \}\}/, file);
    assert.match(text, /bash scripts\/pin-author\.sh/, file);
  }
});
