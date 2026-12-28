import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInThisContext } from "node:vm";
import { CoverageMaps, sharedInstrumenter } from "./shared-instrumenter.mts";

const require = createRequire(import.meta.resolve("@vitest/coverage-istanbul"));
const { createCoverageMap } = require("@vitest/istanbul-lib-coverage");
const { createSourceMapStore } = require("@vitest/istanbul-lib-source-maps");

const store = "__ouro_instrumenter_test__";
const instrumenter = sharedInstrumenter({ coverageVariable: store, coverageGlobalScope: "globalThis", coverageGlobalScopeFunc: false });
const source = "const pick = (on) => (on ? 'yes' : 'no');\nfunction never() { return 1; }\npick(true);\n";
const inputMap = (names) => ({ version: 3, file: "a.js", names, sources: ["/a.tsx"], sourcesContent: [source], mappings: "AAAA;AACA;AACA" });

/** What a page sends after running `code` once: its coverage, through JSON as the browser's message is. */
function pageCoverage(code) {
  delete globalThis[store];
  runInThisContext(`{${code}}`);
  const sent = JSON.parse(JSON.stringify(globalThis[store]));
  delete globalThis[store];
  return sent;
}

/** A provider that reads `files`, with the reporter's change to it, and what its `onFileRead` gets. */
async function readBack(files) {
  const provider = { readCoverageFiles: async ({ onFileRead }) => files.forEach((file) => onFileRead(file)) };
  new CoverageMaps().onInit({ coverageProvider: provider });
  const read = [];
  await provider.readCoverageFiles({ onFileRead: (file) => read.push(file) });
  return read;
}

/** The merged, source-mapped coverage of `files`, cloned first because merging changes the first one. */
const report = async (files) => {
  const map = createCoverageMap({});
  for (const file of files) map.merge(JSON.parse(JSON.stringify(file)));
  return JSON.parse(JSON.stringify(await createSourceMapStore().transformCoverage(map)));
};

test("without the reporter a page sends the whole coverage; with it, only the counts, and the report is the same", async () => {
  const whole = pageCoverage(instrumenter.instrumentSync(source, "/a.tsx", inputMap(["whole"])));
  assert.ok(whole["/a.tsx"].statementMap && whole["/a.tsx"].inputSourceMap);

  await readBack([]);
  const counts = pageCoverage(instrumenter.instrumentSync(source, "/a.tsx", inputMap(["counts"])));
  assert.deepEqual(Object.keys(counts["/a.tsx"]).sort(), ["_coverageSchema", "b", "f", "hash", "path", "s"]);

  const restored = await readBack([counts, counts]);
  assert.deepEqual(await report(restored), await report([whole, whole]));
});

test("two builds of one file each get their own maps back", async () => {
  await readBack([]);
  const one = pageCoverage(instrumenter.instrumentSync(source, "/b.tsx", inputMap(["one"])));
  const two = pageCoverage(instrumenter.instrumentSync(`\n${source}`, "/b.tsx", inputMap(["two"])));
  const [first, second] = await readBack([one, two]);
  assert.deepEqual(first["/b.tsx"].inputSourceMap.names, ["one"]);
  assert.deepEqual(second["/b.tsx"].inputSourceMap.names, ["two"]);
  assert.equal(second["/b.tsx"].statementMap[0].start.line, first["/b.tsx"].statementMap[0].start.line + 1);
});

test("coverage that arrived whole passes through, and counts nobody can restore fail by name", async () => {
  const whole = { "/c.tsx": { path: "/c.tsx", hash: "unknown", statementMap: {}, fnMap: {}, branchMap: {}, s: {}, f: {}, b: {} } };
  assert.deepEqual(await readBack([whole]), [whole]);
  await assert.rejects(readBack([{ "/c.tsx": { path: "/c.tsx", hash: "unknown", s: {}, f: {}, b: {} } }]), /\/c\.tsx came back with no statement map/);
});

test("the test run's reporters include the one that lets pages send only their counts", () => {
  const config = readFileSync(fileURLToPath(import.meta.resolve("../vitest.config.ts")), "utf8");
  assert.match(config, /reporters: \[\n\s+\.\.\.configDefaults\.reporters,\n\s+new CoverageMaps\(\),/);
});
