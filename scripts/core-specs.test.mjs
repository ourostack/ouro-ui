import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { FOLDERS, takeSpecs } from "./core-specs.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const committed = (path) => {
  try {
    return readFileSync(join(root, path));
  } catch {
    return null;
  }
};
const recordOf = (folder, read = committed) => JSON.parse(read(`${folder}/core.json`).toString("utf8"));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const SPEC = "test/fixtures/hx-components/message-list.spec.json";
const FROM = "dist/hx/components/message-list.spec.json";

/** A core release that has every file web copies as it is here, except `changes` (path in core to text, or null for gone). */
function release(changes = {}) {
  const all = new Map(FOLDERS.flatMap((folder) => Object.entries(recordOf(folder).files).map(([path, { from }]) => [from, committed(path)])));
  for (const [from, text] of Object.entries(changes)) if (text === null) all.delete(from); else all.set(from, Buffer.from(text));
  const dist = [...all].filter(([from]) => from.startsWith("dist/"));
  const asset = new Map(dist.map(([from, bytes]) => [from.slice("dist/".length), bytes]));
  asset.set("dist-manifest.json", Buffer.from(JSON.stringify({ files: Object.fromEntries(dist.map(([from, bytes]) => [from, sha256(bytes)])) })));
  return {
    assetFiles: async (follows, tag, name, paths) => {
      assert.deepEqual([follows, tag, name], ["core", "v9.0.0", "ouro-ui-core-v9.0.0-dist.zip"]);
      return new Map(paths.filter((path) => asset.has(path)).map((path) => [path, asset.get(path)]));
    },
    tarball: async () => new Map([...all].filter(([from]) => !from.startsWith("dist/"))),
  };
}
const take = (changes, read = committed) => takeSpecs({ tag: "v9.0.0", read, sources: release(changes) });

test("a core release that changes a component spec brings its bytes, and every core.json names that release with each file's hash", async () => {
  const button = "standard/hx/components/button.spec.json";
  const { files, problems } = await take({ [FROM]: '{"new":1}\n', [button]: '{"new":2}\n' });
  assert.deepEqual(problems, []);
  assert.deepEqual([...files.keys()].sort(), [SPEC, "test/fixtures/behaviour/button.spec.json", ...FOLDERS.map((folder) => `${folder}/core.json`)].sort());
  assert.equal(files.get(SPEC).toString(), '{"new":1}\n');
  const after = (path) => files.get(path) ?? committed(path);
  for (const folder of FOLDERS) {
    const before = recordOf(folder);
    const now = recordOf(folder, after);
    assert.equal(now.coreTag, "v9.0.0", folder);
    assert.deepEqual({ ...now, coreTag: 0, files: Object.keys(now.files) }, { ...before, coreTag: 0, files: Object.keys(before.files) }, folder);
    for (const [path, pin] of Object.entries(now.files)) assert.equal(pin.sha256, sha256(after(path)), path);
  }
});

test("a core release that changes no copied file writes nothing, so it opens no pull request", async () => {
  assert.deepEqual(await take(), { files: new Map(), problems: [], unread: [] });
});

test("a core release that changes Turn updates its test fixture and pin", async () => {
  const { files, problems } = await take({ "dist/hx/turn.cases.json": '{"cases":[]}\n' });
  assert.deepEqual(problems, []);
  assert.equal(files.get("test/fixtures/turn/turn.cases.json").toString(), '{"cases":[]}\n');
  const pin = JSON.parse(files.get("test/fixtures/turn/core.json"));
  assert.equal(pin.coreTag, "v9.0.0");
  assert.equal(pin.files["test/fixtures/turn/turn.cases.json"].sha256, sha256(files.get("test/fixtures/turn/turn.cases.json")));
});

test("a core release that changes a reaction spec updates its separately pinned fixture", async () => {
  const path = "test/fixtures/hx-reactions/reaction-ring.spec.json";
  const { files, problems, unread } = await take({ "dist/hx/components/reaction-ring.spec.json": '{"new":1}\n' });
  assert.deepEqual(problems, []);
  assert.deepEqual(unread, []);
  assert.equal(files.get(path).toString(), '{"new":1}\n');
  const pin = JSON.parse(files.get("test/fixtures/hx-reactions/core.json"));
  assert.equal(pin.coreTag, "v9.0.0");
  assert.equal(pin.files[path].sha256, sha256(files.get(path)));
});

test("a copy edited here, or one the core release no longer has, stops every file and is named", async () => {
  const edited = await take({ [FROM]: "{}" }, (path) => (path === SPEC ? Buffer.from("edited") : committed(path)));
  assert.equal(edited.files.size, 0);
  assert.match(edited.problems.join("\n"), /^test\/fixtures\/hx-components\/message-list\.spec\.json is not the file its core\.json records/);
  const gone = await take({ [FROM]: null, "dist/hx/components/card.spec.json": "{}" });
  assert.equal(gone.files.size, 0);
  assert.match(gone.problems.join("\n"), /^core v9\.0\.0 no longer has dist\/hx\/components\/message-list\.spec\.json, which test\/fixtures\/hx-components\/message-list\.spec\.json copies/);
});

test("a component spec core has and web has no copy of is named, and holds nothing back", async () => {
  const { files, problems, unread } = await take({ "dist/hx/components/orb.spec.json": "{}", [FROM]: "{}" });
  assert.deepEqual(unread, ["dist/hx/components/orb.spec.json"]);
  assert.deepEqual(problems, []);
  assert.ok(files.has(SPEC));
});

test("the folders are every one that copies core's files for web's tests alone", () => {
  const shippedToo = ["a2ui", "accessible-name"];
  const all = readdirSync(join(root, "test/fixtures")).filter((name) => existsSync(join(root, "test/fixtures", name, "core.json")));
  assert.deepEqual(all.filter((name) => !shippedToo.includes(name)).map((name) => `test/fixtures/${name}`).sort(), [...FOLDERS].sort());
  for (const folder of FOLDERS) for (const path of Object.keys(recordOf(folder).files)) assert.ok(path.startsWith(`${folder}/`), `${path} ships outside the tests, so a change to it needs a release note`);
});
