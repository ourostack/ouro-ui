import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { URL } from "node:url";
import {
  COMPONENTS, EXTENSION, agentCatalogProblems, applyTreeUpdate, compileFluid, loadCatalog,
  mcpAppTreeResult, mcpAppTreeUpdateResult, screenCatalog, screenEventProblems, screenPartProblems,
  screenTreeProblems, treeUpdateProblems,
} from "../registry/ouro/lib/ouro/a2ui-core.ts";
import { fillColors } from "../registry/ouro/lib/ouro/fill.ts";
import { fillColors as coreFillColors } from "../registry/ouro/lib/ouro/ouro-screen.mts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));
const cases = JSON.parse(read("test/fixtures/a2ui/screen/screens.cases.json"));
const pin = JSON.parse(read("test/fixtures/a2ui/core.json"));
const screen = screenCatalog(cases.parts);

test("screen release assets match their core provenance and the bundled source pin", () => {
  for (const path of ["registry/ouro/lib/ouro/ouro-screen.mts", "registry/ouro/lib/ouro/ouro-composed.mts", "test/fixtures/a2ui/screen/screens.cases.json"]) {
    assert.equal(createHash("sha256").update(read(path)).digest("hex"), pin.files[path].sha256);
  }
  assert.equal(pin.files["registry/ouro/lib/ouro/a2ui-core.ts"].bundled["dist/composed/ouro-screen.mts"], pin.files["registry/ouro/lib/ouro/ouro-screen.mts"].sha256);
  assert.equal(pin.files["registry/ouro/lib/ouro/a2ui-core.ts"].bundled["src/composed.mts"], pin.files["registry/ouro/lib/ouro/ouro-composed.mts"].sha256);
});

for (const c of cases.catalogs) {
  test(`screen catalog case: ${c.why}`, () => {
    const components = Object.fromEntries(c.components.map((name) => [name, { description: "A part.", props: {} }]));
    assert.deepEqual(agentCatalogProblems({ components }), c.problems);
  });
}
test("screen part declarations accept the shared parts and reject invalid app names", () => {
  assert.deepEqual(screenPartProblems(cases.parts), []);
  assert.match(screenPartProblems({ Wheel: { description: "A part.", props: {} } }).join("\n"), /App\./);
});
for (const c of cases.trees) {
  test(`screen tree case: ${c.why}`, () => assert.deepEqual(screenTreeProblems(screen, c.tree), c.problems));
}
for (const c of cases.events) {
  test(`screen event case: ${c.why}`, () =>
    assert.deepEqual(screenEventProblems(screen, cases.screens[c.screen], c.event, cases.screens[c.drawn ?? c.screen]), c.problems));
}

test("every core-listed agent catalog refuser rejects screen names, while accepting a valid catalog", () => {
  const tree = { id: "card", component: "Card", props: {}, children: [] };
  const update = {};
  const local = { description: "A part.", props: {} };
  const catalog = (name) => ({ catalogId: "test", components: { Card: COMPONENTS.Card, [name]: local }, actions: {} });
  const refusers = {
    loadCatalog: (cat) => loadCatalog({ catalogId: cat.catalogId, components: cat.components, metadata: { extensions: { [EXTENSION]: { components: { [Object.keys(cat.components)[1]]: local } } } } }),
    treeUpdateProblems: (cat) => { const problems = treeUpdateProblems(cat, update); if (problems.length) throw new Error(JSON.stringify(problems)); },
    applyTreeUpdate: (cat) => { const result = applyTreeUpdate(cat, tree, {}, update); if ("problems" in result) throw new Error(JSON.stringify(result.problems)); },
    compileFluid: (cat) => { const result = compileFluid(cat, { fluid: 1, start: "main", views: { main: [] } }); if ("problems" in result) throw new Error(JSON.stringify(result.problems)); },
    mcpAppTreeResult: (cat) => mcpAppTreeResult({ text: "ok", catalog: cat, tree }),
    mcpAppTreeUpdateResult: (cat) => mcpAppTreeUpdateResult({ text: "ok", catalog: cat, update }),
  };
  assert.deepEqual(Object.keys(refusers).sort(), [...cases.refusers].sort());
  for (const [name, refuse] of Object.entries(refusers)) {
    assert.doesNotThrow(() => refuse(catalog("WineCard")), name);
    for (const dotted of ["Screen.Button", "App.Wheel", "Other.Thing"]) {
      assert.throws(() => refuse(catalog(dotted)), new RegExp(dotted.replace(".", "\\.")), `${name}: ${dotted}`);
    }
  }
});

test("Item's fill gives the colours core's fillColors gives, in every shared case and across the colour cube", () => {
  assert.ok(cases.fills.length > 0);
  for (const c of cases.fills) assert.deepEqual(fillColors(c.fill, c.moreContrast), c.colors, c.why);
  const steps = [0, 51, 102, 118, 119, 153, 204, 255].map((n) => n.toString(16).padStart(2, "0"));
  for (const r of steps) for (const g of steps) for (const b of steps) for (const more of [false, true]) {
    assert.deepEqual(fillColors(`#${r}${g}${b}`, more), coreFillColors(`#${r}${g}${b}`, more));
  }
  for (const bad of ["", "#fff", "green", "#4eac6", "#4eac63ff", "x#4eac63"]) assert.equal(fillColors(bad), undefined, bad);
});
