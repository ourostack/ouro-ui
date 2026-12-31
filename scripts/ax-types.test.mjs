import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("CI type-checks every shipped Ouro AX source against newest @types/node", () => {
  const config = JSON.parse(readFileSync(join(root, "tsconfig.ax.json"), "utf8"));
  const sources = readdirSync(join(root, "registry/ouro/ax")).filter((file) => file.endsWith(".ts"));
  assert.ok(sources.includes("xray.ts"));
  assert.deepEqual(config.include, ["registry/ouro/ax/**/*.ts", "registry/ouro/ax/**/*.mts"]);
  assert.deepEqual(config.compilerOptions.types, ["node"]);

  const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  assert.match(ci, /^ {6}- run: pnpm typecheck$/m);
  assert.match(ci, /npm install --prefix "\$RUNNER_TEMP\/ouro-ax-node-types" --no-save --no-package-lock "@types\/node@latest"/);
  assert.doesNotMatch(ci, /npm view @types\/node dist-tags\.latest/);
  assert.match(ci, /node node_modules\/typescript7\/bin\/tsc --project tsconfig\.ax\.json --typeRoots "\$RUNNER_TEMP\/ouro-ax-node-types\/node_modules\/@types"/);
});

test("AX compiles without Node's PlatformPath export and rejects importing it again", () => {
  const config = ts.readConfigFile(join(root, "tsconfig.ax.json"), ts.sys.readFile);
  assert.equal(config.error, undefined);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  assert.deepEqual(parsed.errors, []);
  const options = { ...parsed.options, noUnusedLocals: true };
  const xray = join(root, "registry/ouro/ax/xray.ts");
  const axTest = join(root, "registry/ouro/ax/exit-codes.test.mts");
  const fixture = join(root, "registry/ouro/ax/fixtures/notes.mts");
  const declarations = join(root, "registry/ouro/ax/ax-moved.d.ts");
  assert.ok(parsed.fileNames.includes(axTest), "shipped AX tests are checked too");
  assert.ok(parsed.fileNames.includes(fixture), "shipped AX fixtures are checked too");
  const compile = (reintroduce) => {
    const host = ts.createCompilerHost(options);
    const read = host.readFile;
    let changed = false;
    host.readFile = (file) => {
      const source = read(file);
      if (source === undefined) return source;
      if (file.replaceAll("\\", "/").endsWith("/@types/node/path.d.ts")) {
        changed = true;
        return source.replaceAll("PlatformPath", "RemovedPlatformPath");
      }
      if (file === reintroduce) return `${source}\nimport type { PlatformPath as ReintroducedPath } from "node:path";\n`;
      return source;
    };
    const program = ts.createProgram(parsed.fileNames, options, host);
    const diagnostics = ts.getPreEmitDiagnostics(program);
    assert.ok(changed, "the compiler read the Node path declarations without PlatformPath");
    return diagnostics;
  };
  const clean = compile(undefined);
  assert.deepEqual(clean.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")), []);
  for (const file of [xray, axTest, fixture, declarations]) {
    const broken = compile(file);
    assert.ok(broken.some((diagnostic) => diagnostic.file?.fileName === file && diagnostic.code === 2305 && ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n").includes("PlatformPath")));
  }
});
