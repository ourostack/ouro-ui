import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { scratchDir } from "../scratch.mjs";
import { sameCases } from "./table.mjs";

test("sameCases counts the case files a kit holds byte for byte, and names the ones that differ", () => {
  const dir = scratchDir("cross-kit");
  const core = join(dir, "core");
  const kit = join(dir, "kit");
  mkdirSync(core);
  mkdirSync(kit);
  writeFileSync(join(core, "a.json"), "{}");
  writeFileSync(join(core, "b.json"), "{}");
  writeFileSync(join(kit, "a.json"), "{}");
  writeFileSync(join(kit, "b.json"), '{"x":1}');
  assert.deepEqual(sameCases(core, kit), { cases: 2, same: 1, differing: ["b.json"] });
});

test("a kit's log becomes per-case results, and the table shows - where a kit names no case", async () => {
  const { parseCases, caseTable } = await import("./table.mjs");
  const win = parseCases("windows", 'Passed Ouro.Tests.A2UITests.Each_case_resolves_to_its_expect(name: "a.json") [1 ms]\nFailed Ouro.Tests.A2UITests.Each_case_resolves_to_its_expect(name: "b.json")');
  const web = parseCases("web", "✔ core case a.json resolves to its expect (2ms)");
  const apple = parseCases("apple", '◇ Test case passing 1 argument name → "a.json" to resolvesToExpect(_:) started.\n◇ Test case passing 1 argument name → "b.json" to resolvesToExpect(_:) started.\n✘ Test case passing 1 argument name → "b.json" to resolvesToExpect(_:) failed after 0.1 seconds.');
  assert.deepEqual([...win], [["a.json", true], ["b.json", false]]);
  assert.deepEqual([...apple], [["a.json", true], ["b.json", false]]);
  assert.equal(caseTable(["a.json", "b.json"], { web, windows: win }), "| Case | web | windows |\n|---|---|---|\n| a.json | pass | pass |\n| b.json | - | FAIL |");
});

test("Android's component case lines become results keyed spec/case, and core's specs name the cases to look for", async () => {
  const { parseComponentCases, componentCaseNames } = await import("./table.mjs");
  const results = parseComponentCases("android", "| tab-bar/two-tabs | pass |\n| sidebar/collapsed-rail | FAIL |\n| a2ui.json | pass |");
  assert.deepEqual([...results], [["tab-bar/two-tabs", true], ["sidebar/collapsed-rail", false]]);
  const win = parseComponentCases("windows", '2026-11-20T19:00:00Z Passed Ouro.Claims.Each_spec_case_holds(name: "tabs/two")\nFailed Ouro.Claims.Each_spec_case_holds(name: "sidebar/rail")');
  assert.deepEqual([...win], [["tabs/two", true], ["sidebar/rail", false]]);
  const forms = parseComponentCases("windows", 'Passed Ouro.Claims.Each_spec_case_holds(name: "switch/wifi")\nPassed Ouro.Claims.Each_spec_case_holds(name: "select/course")');
  assert.deepEqual([...forms], [["switch/wifi", true], ["select/course", true]]);
  const dir = scratchDir("cross-kit-specs");
  mkdirSync(join(dir, "standard/hx/components"), { recursive: true });
  writeFileSync(join(dir, "standard/hx/components/tabs.spec.json"), JSON.stringify({ cases: [{ id: "recipe-sections" }] }));
  assert.deepEqual(componentCaseNames(dir, ["tabs"]), ["tabs/recipe-sections"]);
});

test("a kit's behaviour lines become results keyed spec/case, and core's specs name the behaviour cases to look for", async () => {
  const { parseBehaviour, behaviourCaseNames, caseTable } = await import("./table.mjs");
  const log = "behaviour button/press-by-keyboard: pass\nbehaviour switch/toggle: FAIL: after step 1, state differs (2 more)\nbehaviour switch/toggle: pass\n| a2ui.json | pass |";
  const results = parseBehaviour(log);
  assert.deepEqual([...results], [["button/press-by-keyboard", true], ["switch/toggle", false]]);
  const dir = scratchDir("cross-kit-behaviour");
  mkdirSync(join(dir, "standard/hx/components"), { recursive: true });
  writeFileSync(join(dir, "standard/hx/components/button.spec.json"), JSON.stringify({ cases: [], behaviour: [{ id: "press-by-keyboard" }] }));
  writeFileSync(join(dir, "standard/hx/components/tabs.spec.json"), JSON.stringify({ cases: [] }));
  const names = behaviourCaseNames(dir, ["button", "tabs"]);
  assert.deepEqual(names, ["button/press-by-keyboard"]);
  assert.equal(caseTable(names, { web: results, apple: new Map() }), "| Case | web | apple |\n|---|---|---|\n| button/press-by-keyboard | pass | - |");
});
