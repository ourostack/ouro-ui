/* global Buffer */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { scratchDir } from "../../scripts/scratch.mjs";
import { promisify } from "node:util";

// sync-storybook.mjs is what sync-brand.yml runs when ourostack/.github's brand art changes. A local server stands in
// for raw.githubusercontent.com, serving this site's own copy as "brand/" with a canonical provenance.json built from it.
const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const copy = join(here, "..", "public", "brand", "storybook");
const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const COMMIT = "b".repeat(40);
const served = JSON.parse(readFileSync(join(copy, "provenance.json"), "utf8"));

async function sync({ overrides = {}, canonicalFiles = served.files, limitOnce = false, prepare } = {}) {
  const files = { ...overrides, "provenance.json": Buffer.from(JSON.stringify(canonicalFiles)) };
  const requests = [];
  let limited = !limitOnce;
  const server = http.createServer((req, res) => {
    if (!limited) {
      limited = true;
      res.writeHead(429, { "retry-after": "1" }).end("");
      return;
    }
    const rel = decodeURIComponent(req.url).replace(`/${COMMIT}/brand/`, "");
    requests.push(rel);
    const body = files[rel] ?? (existsSync(join(copy, rel)) ? readFileSync(join(copy, rel)) : null);
    res.writeHead(body ? 200 : 404).end(body ?? "");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const out = scratchDir("sync-out-");
  try {
    cpSync(copy, out, { recursive: true });
    prepare?.(out);
    const { stdout } = await run("node", [join(here, "sync-storybook.mjs"), COMMIT, "--out", out], {
      env: { ...process.env, BRAND_RAW_BASE: `http://127.0.0.1:${server.address().port}` },
    });
    return { out, stdout, requests };
  } finally {
    server.close();
  }
}

test("a canonical brand identical to this site's copy leaves its provenance.json untouched", async () => {
  const { out, requests } = await sync();
  assert.equal(requests.length, 1);
  assert.equal(requests[0], "provenance.json");
  assert.equal(readFileSync(join(out, "provenance.json"), "utf8"), readFileSync(join(copy, "provenance.json"), "utf8"));
});

test("only missing or damaged art is fetched even when the local provenance lists the right hashes", async () => {
  const [missing, damaged] = served.files.slice(0, 2).map((entry) => entry.file);
  const { out, requests } = await sync({
    prepare(dir) {
      unlinkSync(join(dir, missing));
      writeFileSync(join(dir, damaged), "damaged");
    },
  });
  assert.deepEqual(requests.sort(), ["provenance.json", missing, damaged].sort());
  for (const file of [missing, damaged]) assert.deepEqual(readFileSync(join(out, file)), readFileSync(join(copy, file)));
  assert.equal(readFileSync(join(out, "provenance.json"), "utf8"), readFileSync(join(copy, "provenance.json"), "utf8"));
});

test("a redrawn file is copied over and the served provenance follows it, with the new origin commit", async () => {
  const target = served.files.find((e) => e.file.startsWith("headers/"));
  const redrawn = Buffer.concat([readFileSync(join(copy, target.file)), Buffer.from("x")]);
  const next = served.files.map((e) => (e === target ? { ...e, sha256: sha(redrawn) } : e));
  const { out, requests } = await sync({ overrides: { [target.file]: redrawn }, canonicalFiles: next });
  assert.deepEqual(requests, ["provenance.json", target.file]);
  assert.equal(sha(readFileSync(join(out, target.file))), sha(redrawn));
  const after = JSON.parse(readFileSync(join(out, "provenance.json"), "utf8"));
  assert.equal(after.files.find((e) => e.file === target.file).sha256, sha(redrawn));
  assert.equal(after.origin, `ourostack/.github@${COMMIT}:brand/`);
});

test("a file whose bytes differ from the canonical provenance fails the sync instead of shipping", async () => {
  const target = served.files.find((e) => e.file.startsWith("headers/"));
  const next = served.files.map((e) => (e === target ? { ...e, sha256: sha("new art") } : e));
  await assert.rejects(sync({ overrides: { [target.file]: Buffer.from("not the art") }, canonicalFiles: next }), /does not match provenance/);
});

test("a local copy cannot stand in for a missing canonical entry", async () => {
  await assert.rejects(sync({ canonicalFiles: served.files.slice(1) }), /is no longer in the canonical provenance/);
});

test("a rate-limited read waits as long as the server asks and then goes through", async () => {
  const { out } = await sync({ limitOnce: true });
  assert.equal(readFileSync(join(out, "provenance.json"), "utf8"), readFileSync(join(copy, "provenance.json"), "utf8"));
});
