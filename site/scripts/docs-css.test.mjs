import assert from "node:assert/strict";
import { test } from "node:test";
import { URL, fileURLToPath } from "node:url";
import { build } from "vite";
import { declarationsByRule, docsDelta, dropDeclarations, dropRepeatedDeclarations, fullDocsReferenceCss } from "./docs-css.mts";
import { docsShellEdges, edgeCandidates } from "./docs-shell.mts";
import { siteCssPipeline } from "../vite.config.ts";

const demo = (name) => fileURLToPath(new URL(`../src/docs/demos/${name}.demo.tsx`, import.meta.url));

test("a declaration the shell has in the same block is dropped, and the same text in another block stays", () => {
  const shell = declarationsByRule(":root, :host {\n  --a: 1;\n}\n@media (width < 40rem) {\n  :target {\n    scroll-margin-top: 5rem;\n  }\n}\n");
  const css = ":root, :host {\n  --a: 1;\n  --b: 2;\n}\n:target {\n  scroll-margin-top: 5rem;\n}\n";
  assert.equal(dropDeclarations(css, shell), css.replace("  --a: 1;\n", ""));
});

test("a top-level statement the shell has is dropped, and a descriptor's lines are kept", () => {
  const css = "@layer theme, base;\n@property --x {\n  syntax: \"*\";\n}\n";
  assert.equal(dropDeclarations(css, declarationsByRule(css)), css.replace("@layer theme, base;\n", ""));
});

test("shared keyframes are omitted, while changed keyframes stay whole", () => {
  const spin = "@keyframes spin {\n  to {\n    transform: rotate(360deg);\n  }\n}\n";
  const fade = "@keyframes fade {\n  from {\n    opacity: 0;\n  }\n  to {\n    opacity: 1;\n  }\n}\n";
  const changedFade = fade.replace("    opacity: 0;\n", "    opacity: 0;\n    transform: scale(.9);\n");
  const delta = dropDeclarations(spin + changedFade, declarationsByRule(spin + fade));
  assert.doesNotMatch(delta, /@keyframes spin/);
  assert.equal(delta, changedFade);
  const shorterFade = fade.replace("  to {\n    opacity: 1;\n  }\n", "");
  assert.equal(dropDeclarations(shorterFade, declarationsByRule(fade)), shorterFade);
});

test("keyframes with the same name in different conditions keep their order", () => {
  const spin = "@keyframes spin {\n  to {\n    transform: rotate(360deg);\n  }\n}\n";
  const reduced = "@media (prefers-reduced-motion: reduce) {\n  @keyframes spin {\n    to {\n      transform: none;\n    }\n  }\n}\n";
  assert.equal(dropDeclarations(spin, declarationsByRule(spin + reduced)), spin);
});

test("the page delta drops only adjacent identical declarations from the same block", () => {
  const css = ".a{-webkit-text-decoration-color:red;-webkit-text-decoration-color:red;text-decoration-color:red;color:red!important;color:red;color:blue;color:red}" +
    "@media (hover:hover){.a{color:red;color:red}}.b{color:red}";
  const expected = ".a{-webkit-text-decoration-color:red;text-decoration-color:red;color:red!important;color:red;color:blue;color:red}" +
    "@media (hover:hover){.a{color:red}}.b{color:red}";
  assert.equal(dropRepeatedDeclarations(css), expected);
});

test("the full reference includes the production squircle declarations used by the cascade check", async () => {
  const css = await fullDocsReferenceCss();
  assert.ok(/\.border\{[^}]*--sq-/.test(css), "border has the squircle declarations");
  assert.ok(css.includes("@layer squircle-corners"), "the squircle layer is present");
});

test("a page without a demo adds nothing to the shell, and a demo adds the classes the shell lacks", async () => {
  assert.equal(await docsDelta(undefined), "");
  const delta = await docsDelta(demo("message-list"));
  assert.match(delta, /\.h-72\{/);
  assert.doesNotMatch(delta, /\.flex-wrap\{/, "flex-wrap is in the shell");
  assert.doesNotMatch(delta, /\/\*!/, "Tailwind's licence banner is the shell's");
  assert.doesNotMatch(delta, /@keyframes ouro-spin\b/, "the shared animation remains defined by the shell");
  assert.doesNotMatch(delta, /@supports \(color:color-mix/, "the colour-mix fallbacks are dropped");
});

test("the call pages add the full scene's layout without putting it in the shared shell", async () => {
  for (const name of ["toolbar", "media-tile", "snap-pip"]) {
    assert.match(await docsDelta(demo(name)), /\.bottom-14\{/);
  }
});

test("a class that draws a border, an outline or a corner is an edge, and one that hides its element or draws none is not", () => {
  const css = "@layer utilities {\n  .border-s-3 {\n    border-inline-start-width: 3px;\n  }\n  .focus\\:outline-2 {\n    &:focus {\n      outline-width: 2px;\n    }\n  }\n" +
    "  .rounded-\\[2px\\] {\n    border-radius: 2px;\n  }\n  .\\32 xl\\:border {\n    @media (width >= 96rem) {\n      border-width: 1px;\n    }\n  }\n" +
    "  .sr-only {\n    clip-path: inset(50%);\n    border-width: 0;\n  }\n  .border-spacing-2 {\n    border-spacing: 2px;\n  }\n  .p-2 {\n    padding: 2px;\n  }\n}\n";
  const edges = ["border-s-3", "focus:outline-2", "rounded-[2px]", "2xl:border"];
  assert.deepEqual(edgeCandidates(css, [...edges, "sr-only", "border-spacing-2", "p-2"]), edges);
});

test("the shell draws a demo's borders with the corner fallback, and the demo's own CSS leaves them out (#7519)", async () => {
  const { plugins, css } = siteCssPipeline();
  const input = fileURLToPath(new URL("../src/docs/shell.css", import.meta.url));
  const result = await build({
    configFile: false,
    root: fileURLToPath(new URL("..", import.meta.url)),
    logLevel: "error",
    plugins: [docsShellEdges(), ...plugins],
    css,
    build: { write: false, rollupOptions: { input } },
  });
  const shell = String([result].flat().flatMap(({ output }) => output).find(({ fileName }) => fileName.endsWith(".css")).source);
  // TimeGrid's event has a wide start border, which only its demo uses. The ring's layer reads its width from these copies.
  assert.match(shell, /\.border-s-3:where\([^{]*:dir\(ltr\)[^{]*\{--sq-wl:3px/);
  assert.match(shell, /\.border-s-3:where\([^{]*:dir\(rtl\)[^{]*\{--sq-wr:3px/);
  const delta = await docsDelta(demo("time-grid"));
  assert.notEqual(delta, "");
  assert.doesNotMatch(delta, /border-s-3/);
});
