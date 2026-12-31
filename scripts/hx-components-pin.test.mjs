import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

function checkPin(dir) {
  const pin = JSON.parse(readFileSync(`${dir}/core.json`, "utf8"));
  const onDisk = readdirSync(dir).filter((name) => name.endsWith(".json") && name !== "core.json").map((name) => `${dir}/${name}`);
  assert.deepEqual(onDisk.sort(), Object.keys(pin.files).sort());
  for (const [file, { sha256 }] of Object.entries(pin.files)) {
    assert.equal(createHash("sha256").update(readFileSync(file)).digest("hex"), sha256, `${file} differs from core ${pin.coreTag}`);
  }
}

test("the vendored core component specs are core's files byte for byte, and every file is pinned", () => checkPin("test/fixtures/hx-components"));
test("the vendored core reaction specs are core's files byte for byte, and every file is pinned", () => checkPin("test/fixtures/hx-reactions"));
