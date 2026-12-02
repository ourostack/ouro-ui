import assert from "node:assert/strict";
import { test } from "node:test";
import { URL, fileURLToPath } from "node:url";
import { declarationsByRule, docsDelta, dropDeclarations, dropRepeatedDeclarations, fullDocsReferenceCss } from "./docs-css.mts";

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
