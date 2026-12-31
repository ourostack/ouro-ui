import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { URL, fileURLToPath } from "node:url";
import { takeApps } from "./core-apps.mts";
import { A2UI_MODULES } from "./core-bundle.mts";
import { sha256 } from "./core-specs.mjs";
import { releaseNoteProblems } from "./release-note.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const A2UI = "test/fixtures/a2ui/core.json";
const NAMES = "test/fixtures/accessible-name/core.json";
const BUNDLE = "registry/ouro/lib/ouro/a2ui-core.ts";
const APP_HOST = "registry/ouro/lib/ouro/app-host-core.ts";
const REFERENCE = "test/fixtures/a2ui/app-host-reference.ts";
const RULE = "registry/ouro/check/ouro-accessible-name.mts";
const CASE = "standard/hx/a2ui/conformance/cases/bindings.json";

// A core release of four small modules, web's real cases and the real accessible-name files, and the web that copied it.
const modules = {
  "src/composed.mts": 'export const VERSION = "1";\n\nexport const isObj = (v) => typeof v === "object";\n',
  "src/mcp-app.mts": 'export const MIME = "text/html";\n\nimport { VERSION } from "./composed.mts";\n\nexport const result = () => VERSION;\n',
  "src/a2ui.mts": 'export const A2UI = "1.0";\n\nimport { isObj } from "./composed.mts";\n\nexport const check = (v) => isObj(v);\n',
  "src/fluid.mts": "export const FLUID = 1;\n",
};
const onDisk = (path) => readFileSync(join(root, path));
const committed = { a2ui: JSON.parse(onDisk(A2UI)), names: JSON.parse(onDisk(NAMES)) };
const core = new Map(Object.entries(modules).map(([path, text]) => [path, Buffer.from(text)]));
for (const [path, { from }] of [...Object.entries(committed.a2ui.files), ...Object.entries(committed.names.files)]) if (![BUNDLE, APP_HOST, REFERENCE].includes(path)) core.set(from, onDisk(path));
core.set("dist/hx/ouro-app-host.mts", Buffer.from('// The protocol.\n\nimport { isObj } from "../composed/ouro-composed.mts";\n\nexport const isPacket = isObj;\n'));
core.set("src/app-host-reference.mts", Buffer.from('import { isPacket } from "./app-host.mts";\n\nexport const step = isPacket;\n'));
core.set("dist/composed/ouro-composed.mts", core.get("src/composed.mts"));

const commits = { "v8.0.0": { "src/composed.mts": ["old"] }, "v9.0.0": { "src/composed.mts": ["new", "old"], "src/accessible-name.mts": ["name"] } };
const messages = { new: "A confirmed press says how it arrived (#264)\n\nMore.", old: "An older change (#1)", name: "Names may hold an emoji (#270)" };
const github = {
  get: async (address) => {
    const query = new URL(address, "https://api.github.com/").searchParams;
    return (commits[query.get("sha")][query.get("path")] ?? []).map((sha) => ({ sha, commit: { message: messages[sha], committer: { date: "2026-12-27" } } }));
  },
};
const release = (changes) => {
  const all = new Map(core);
  for (const [from, text] of Object.entries(changes)) if (text === null) all.delete(from); else all.set(from, Buffer.from(text));
  if ("src/composed.mts" in changes && !("dist/composed/ouro-composed.mts" in changes)) {
    if (changes["src/composed.mts"] === null) all.delete("dist/composed/ouro-composed.mts");
    else all.set("dist/composed/ouro-composed.mts", all.get("src/composed.mts"));
  }
  const dist = [...all].filter(([from]) => from.startsWith("dist/"));
  const asset = new Map([...dist.map(([from, bytes]) => [from.slice(5), bytes]), ["dist-manifest.json", Buffer.from(JSON.stringify({ files: Object.fromEntries(dist.map(([from, bytes]) => [from, sha256(bytes)])) }))]]);
  return { tarball: async () => new Map([...all].filter(([from]) => !from.startsWith("dist/"))), assetFiles: async (follows, tag, name, paths) => new Map(paths.filter((path) => asset.has(path)).map((path) => [path, asset.get(path)])) };
};

// Web as it is once it has taken v8.0.0, which is what the first take writes.
const web = new Map();
const read = (path) => web.get(path) ?? null;
const take = (tag, changes = {}, from = read) => takeApps({ tag, read: from, sources: release(changes), github });
for (const [path, bytes] of [...Object.keys(committed.a2ui.files), ...Object.keys(committed.names.files)].map((path) => [path, [BUNDLE, APP_HOST, REFERENCE].includes(path) ? Buffer.from("before") : onDisk(path)])) web.set(path, bytes);
web.set(A2UI, Buffer.from(JSON.stringify({ ...committed.a2ui, coreTag: "v8.0.0", files: { ...committed.a2ui.files, [BUNDLE]: { from: "src/a2ui.mts", sha256: sha256(Buffer.from("before")) }, [APP_HOST]: { from: "dist/hx/ouro-app-host.mts", sha256: sha256(Buffer.from("before")) }, [REFERENCE]: { from: "src/app-host-reference.mts", sha256: sha256(Buffer.from("before")) } } })));
web.set(NAMES, Buffer.from(JSON.stringify({ ...committed.names, coreTag: "v8.0.0" })));
for (const [path, bytes] of (await take("v8.0.0")).files) web.set(path, bytes);

test("a core release that changes the A2UI module brings it joined, names itself in both records, and adds core's title as the release note", async () => {
  const { files, problems } = await take("v9.0.0", { "src/composed.mts": `${modules["src/composed.mts"]}export const added = 1;\n` });
  assert.deepEqual(problems, []);
  assert.deepEqual([...files.keys()].sort(), [A2UI, NAMES, BUNDLE, APP_HOST, REFERENCE, "registry/ouro/lib/ouro/ouro-composed.mts", "changes/core-apps-v9.0.0.md"].sort());
  assert.match(String(files.get(BUNDLE)), /ouro-ui-core v9\.0\.0[\s\S]*export const added = 1;/);
  const record = JSON.parse(files.get(A2UI));
  assert.equal(record.coreTag, "v9.0.0");
  assert.equal(JSON.parse(files.get(NAMES)).coreTag, "v9.0.0");
  assert.equal(record.files[BUNDLE].sha256, sha256(files.get(BUNDLE)));
  assert.deepEqual(Object.keys(record.files[BUNDLE].bundled), A2UI_MODULES);
  assert.equal(
    String(files.get("changes/core-apps-v9.0.0.md")).replace(/ "verify:[^"]*"/g, ""),
    "- Changed: `a2ui-core` is [core's newer version](registry/ouro/lib/ouro/a2ui-core.ts). In core: [A confirmed press says how it arrived](https://github.com/ourostack/ouro-ui-core/pull/264).\n",
  );
});

test("a core release that changes the app-host protocol brings it with its imports read from a2ui-core", async () => {
  const { files, problems } = await take("v9.0.0", { "dist/hx/ouro-app-host.mts": 'import { isObj } from "../composed/ouro-composed.mts";\n\nexport const isReply = isObj;\n' });
  assert.deepEqual(problems, []);
  const text = String(files.get(APP_HOST));
  assert.match(text, /^import \{ isObj \} from "@\/registry\/ouro\/lib\/ouro\/a2ui-core";\n\n\/\/ Vendored from \S+ v9\.0\.0: [\s\S]*export const isReply = isObj;\n$/);
  assert.equal(JSON.parse(files.get(A2UI)).files[APP_HOST].sha256, sha256(text));
});

test("a core release that changes the accessible-name rule brings it with its own release note", async () => {
  const { files } = await take("v9.0.0", { "dist/hx/ouro-accessible-name.mts": "export {};\n" });
  assert.equal(String(files.get(RULE)), "export {};\n");
  assert.match(String(files.get("changes/core-apps-v9.0.0.md")), /^- Changed: Ouro check's `accessible-name` rule is .*Names may hold an emoji/);
  assert.equal(JSON.parse(files.get(NAMES)).files[RULE].sha256, sha256(files.get(RULE)));
});

test("the released screen module and cases update together and an asset missing or inconsistent with the manifest stops the take", async () => {
  const module = "dist/composed/ouro-screen.mts";
  const cases = "dist/hx/screens.cases.json";
  const { files, problems } = await take("v9.0.0", { [module]: `${core.get(module)}\n`, [cases]: "{}\n" });
  assert.deepEqual(problems, []);
  assert.equal(String(files.get("registry/ouro/lib/ouro/ouro-screen.mts")), `${core.get(module)}\n`);
  assert.equal(String(files.get("test/fixtures/a2ui/screen/screens.cases.json")), "{}\n");
  assert.equal(JSON.parse(files.get(A2UI)).files[BUNDLE].bundled[module], sha256(files.get("registry/ouro/lib/ouro/ouro-screen.mts")));
  const missing = await take("v9.0.0", { [cases]: null });
  assert.equal(missing.files.size, 0);
  assert.match(missing.problems.join("\n"), /no longer has dist\/hx\/screens\.cases\.json/);
  const sources = release({});
  const assetFiles = sources.assetFiles;
  sources.assetFiles = async (...args) => {
    const assets = await assetFiles(...args);
    assets.set("composed/ouro-screen.mts", Buffer.from("tampered"));
    return assets;
  };
  const bad = await takeApps({ tag: "v9.0.0", read, sources, github });
  assert.equal(bad.files.size, 0);
  assert.match(bad.problems.join("\n"), /dist\/composed\/ouro-screen\.mts .* not the file its dist-manifest\.json lists/);
  const mismatch = await take("v9.0.0", { "dist/composed/ouro-composed.mts": "export const VERSION = 2;\n" });
  assert.equal(mismatch.files.size, 0);
  assert.match(mismatch.problems.join("\n"), /released ouro-composed\.mts differs from src\/composed\.mts/);
});

test("a core release that changes only the version stamped in these files writes nothing", async () => {
  const catalog = "standard/hx/a2ui/catalog.json";
  const stamped = String(core.get(catalog)).replace(/("generator": "ouro-a2ui )[\d.]+/, (_, start) => `${start}9.0.0`);
  assert.notEqual(stamped, String(core.get(catalog)));
  assert.deepEqual(await take("v9.0.0", { [catalog]: stamped }), { files: new Map(), problems: [] });
});

test("a conformance case core adds or drops comes and goes with the release, with no release note", async () => {
  const added = CASE.replace("bindings", "a-new-case");
  const { files, problems } = await take("v9.0.0", { [added]: "{}\n", [CASE]: null });
  assert.deepEqual(problems, []);
  assert.equal(String(files.get("test/fixtures/a2ui/cases/a-new-case.json")), "{}\n");
  assert.equal(files.get("test/fixtures/a2ui/cases/bindings.json"), null);
  const pins = JSON.parse(files.get(A2UI)).files;
  assert.equal(pins["test/fixtures/a2ui/cases/a-new-case.json"].from, added);
  assert.ok(!("test/fixtures/a2ui/cases/bindings.json" in pins));
  assert.ok(![...files.keys()].some((path) => path.startsWith("changes/")));
  // The module's text is as it was but for the release it names, so the Release note check asks for no line.
  assert.notEqual(String(files.get(BUNDLE)), String(read(BUNDLE)));
  assert.deepEqual(releaseNoteProblems({ files: [...files].map(([path, after]) => ({ path, before: read(path) && String(read(path)), after: after && String(after) })) }), []);
});

test("a copy of core's app files edited here, or a module core dropped, stops every file and is named", async () => {
  const edited = await take("v9.0.0", {}, (path) => (path === RULE ? Buffer.from("edited") : read(path)));
  assert.equal(edited.files.size, 0);
  assert.match(edited.problems.join("\n"), /^registry\/ouro\/check\/ouro-accessible-name\.mts is not the file its core\.json records/);
  const gone = await take("v9.0.0", { "src/fluid.mts": null });
  assert.equal(gone.files.size, 0);
  assert.match(gone.problems.join("\n"), /^core v9\.0\.0 no longer has src\/fluid\.mts/);
});

test("no change fragment checks which core release a copy names, since Core pin moves it", () => {
  for (const file of readdirSync(join(root, "changes"))) assert.doesNotMatch(readFileSync(join(root, "changes", file), "utf8"), /(?:core|dist-manifest|provenance)\.json#coreTag/, `changes/${file}`);
});
