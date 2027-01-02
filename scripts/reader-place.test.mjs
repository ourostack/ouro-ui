import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { URL } from "node:url";

test("reader-place vector matches core v1.18.35's released asset", () => {
  const bytes = readFileSync(new URL("../registry/ouro/lib/ouro/testing/reader-place.cases.json", import.meta.url));
  // https://github.com/ourostack/ouro-ui-core/releases/tag/v1.18.35
  // Asset 981469867, reader-place.cases.json; release API's SHA-256 digest.
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "a7eb1fde3ea74533de54e407e486bb25e7a95aceea2bd7d396989060f98cf09c");
  const vector = JSON.parse(bytes);
  assert.equal(vector.version, "1.0.1");
  assert.equal(vector.cases.length, 13);
});
