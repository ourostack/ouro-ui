import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as ts from "./ts71.mts";
import { appHostModule, APP_HOST, APP_HOST_REFERENCE, build, bundleCore } from "./core-bundle.mts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const tree = { path: "src/composed.mts", source: 'export const VERSION = "1";\n\n// Tree.\nexport const isObj = (v) => typeof v === "object";\nexport type Node = { id: string };\n' };
const app = { path: "src/mcp-app.mts", source: 'export const MIME = "text/html";\n\nimport { VERSION, type Node } from "./composed.mts";\n\nexport const result = (node: Node) => ({ VERSION, node });\n' };
const adapter = {
  path: "src/a2ui.mts",
  source: 'export const A2UI = "1.0";\n\nimport { isObj } from "./composed.mts";\n\nexport { VERSION, type Node } from "./composed.mts";\nexport { MIME } from "./mcp-app.mts";\nexport const check = (v: unknown) => isObj(v);\n',
};

test("core-bundle joins core's modules in order, with the imports between them taken out and the banner after the first statement", () => {
  const out = bundleCore([tree, app, adapter], "// Banner.");
  assert.equal(
    out,
    [
      'export const VERSION = "1";',
      "",
      "// Banner.",
      "",
      "// Tree.",
      'export const isObj = (v) => typeof v === "object";',
      "export type Node = { id: string };",
      "",
      'export const MIME = "text/html";',
      "",
      "export const result = (node: Node) => ({ VERSION, node });",
      "",
      'export const A2UI = "1.0";',
      "",
      "export const check = (v: unknown) => isObj(v);",
      "",
    ].join("\n"),
  );
  const imports = ts.importedFiles("out.ts", out);
  assert.deepEqual(imports, []);
});

test("core-bundle refuses modules that declare the same name, import a module not given, or rename a re-export", () => {
  const twice = { path: "src/a2ui.mts", source: 'export const A2UI = "1.0";\nconst isObj = 1;\n' };
  assert.throws(() => bundleCore([tree, twice], ""), /src\/a2ui\.mts and src\/composed\.mts both declare isObj/);
  const stray = { path: "src/a2ui.mts", source: 'export const A2UI = "1.0";\nimport { x } from "./other.mts";\n' };
  assert.throws(() => bundleCore([tree, stray], ""), /imports \.\/other\.mts, which is not bundled/);
  const renamed = { path: "src/a2ui.mts", source: 'export const A2UI = "1.0";\nexport { isObj as obj } from "./composed.mts";\n' };
  assert.throws(() => bundleCore([tree, renamed], ""), /under another name/);
});

test("the vendored a2ui-core.ts has no relative import, so an app needs no allowImportingTsExtensions", () => {
  const source = readFileSync(join(root, "registry/ouro/lib/ouro/a2ui-core.ts"), "utf8");
  assert.deepEqual(
    ts.importedFiles("a2ui-core.ts", source),
    [],
  );
});

test("the released screen module may import the released name of the bundled composed module", () => {
  const screen = { path: "dist/composed/ouro-screen.mts", source: 'export const SCREEN_VERSION = 0;\nimport { VERSION } from "./ouro-composed.mts";\nexport const version = VERSION;\n' };
  assert.match(bundleCore([tree, screen], "// Banner."), /export const version = VERSION/);
  assert.throws(() => bundleCore([screen], ""), /imports \.\/ouro-composed\.mts, which is not bundled/);
});

test("appHostModule puts core's imports first, read from a2ui-core, then the banner and the rest as core wrote it", () => {
  const source = '// What it is.\n\nimport { isObj, type Node } from "../composed/ouro-composed.mts";\nimport { VERSION } from "../composed/ouro-screen.mts";\n\nexport const check = (v: unknown): v is Node => isObj(v) && VERSION > 0;\n';
  assert.equal(
    appHostModule(source, "// Banner."),
    'import { isObj, type Node } from "@/registry/ouro/lib/ouro/a2ui-core";\nimport { VERSION } from "@/registry/ouro/lib/ouro/a2ui-core";\n\n// Banner.\n\n// What it is.\n\nexport const check = (v: unknown): v is Node => isObj(v) && VERSION > 0;\n',
  );
  assert.throws(() => appHostModule('import { x } from "./other.mts";\n', ""), /imports \.\/other\.mts, which web has no copy of/);
  assert.throws(() => appHostModule("export const x = 1;\n", ""), /no longer imports/);
});

test("appHostModule calls BigInt where core writes one short, which an app that targets less than ES2020 can't compile", () => {
  const source = 'import { a } from "../composed/ouro-screen.mts";\n\n// 1n stays here.\nexport const MAX = (1n << 63n) - 1_000n;\nexport const text = "2n";\n';
  assert.match(appHostModule(source, "// Banner."), /\/\/ 1n stays here\.\nexport const MAX = \(BigInt\(1\) << BigInt\(63\)\) - BigInt\(1_000\);\nexport const text = "2n";\n$/);
});

test("the reference host imports web's copy of the protocol, and the protocol may not import the reference's modules", async () => {
  const source = 'import { V } from "./app-host.mts";\nimport { isObj } from "./composed.mts";\nimport { S } from "./screen.mts";\n\nexport const all = [V, isObj, S];\n';
  const core = { repository: "o/core", coreTag: "v1", note: "", files: { [APP_HOST_REFERENCE.path]: { from: APP_HOST_REFERENCE.from, sha256: "" } } };
  const { files, pins } = await build(core, "v2", async () => source);
  const text = files[APP_HOST_REFERENCE.path];
  assert.match(text, /^import \{ V \} from "@\/registry\/ouro\/lib\/ouro\/app-host-core";\nimport \{ isObj \} from "@\/registry\/ouro\/lib\/ouro\/a2ui-core";\nimport \{ S \} from "@\/registry\/ouro\/lib\/ouro\/a2ui-core";\n\n\/\/ Vendored from o\/core v2: src\/app-host-reference\.mts,/);
  assert.deepEqual(Object.keys(pins[APP_HOST_REFERENCE.path].bundled), [APP_HOST_REFERENCE.from]);
  await assert.rejects(build({ ...core, files: { [APP_HOST.path]: { from: APP_HOST.from, sha256: "" } } }, "v2", async () => source), /imports \.\/app-host\.mts, which web has no copy of/);
});
