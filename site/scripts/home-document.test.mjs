import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { HOME_DOCUMENT_LIMIT, homeDocumentProblem } from "./home-document.mjs";

/** Bytes gzip cannot shrink, so the gzipped size is known: theirs and a fixed wrapper's. */
function gzippedTo(size) {
  const random = randomBytes(size);
  return random.subarray(0, size - (gzipSync(random).byteLength - size));
}

test("the home page may fill its two round trips, and one byte more names how far over it is and why", () => {
  const full = gzippedTo(HOME_DOCUMENT_LIMIT);
  assert.equal(gzipSync(full).byteLength, HOME_DOCUMENT_LIMIT);
  assert.equal(homeDocumentProblem(full), undefined);
  assert.match(homeDocumentProblem(Buffer.concat([full, Buffer.from([7])])), /, 1 over its limit of \d+: .*third round trip/);
});
