import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fragmentFocusScript } from "../../registry/ouro/lib/ouro/fragment-focus-script.ts";
import { inputModalityScript } from "../../registry/ouro/lib/ouro/input-modality-script.ts";
import { baseCss, build, outDir, plainBlocks, plainClasses, presetCss, splitBase, SYSTEM_DARK, systemDark } from "./static-css.mts";
import { declarations, parseBlocks, presets, readFonts, themesDir } from "./themes.mts";

const repo = resolve(outDir, "../../..");
const outputs = build();
const fonts = readFonts();

test("the committed files under site/public/css are what the script writes", () => {
  assert.deepEqual(Object.keys(outputs).sort(), ["ouro-base.css", "ouro-fragment-focus.js", "ouro-input-modality.js", "ouro-plain.css", "ouro-theme.css", ...presets.map((preset) => `themes/${preset.name}.css`)].sort());
  for (const [file, text] of Object.entries(outputs)) {
    assert.equal(readFileSync(join(outDir, file), "utf8"), text, `${file} is stale; run node site/scripts/static-css.mts`);
  }
});

test("ouro-fragment-focus.js is the script fragmentFocusScript writes", () => {
  assert.ok(outputs["ouro-fragment-focus.js"].endsWith(`*/\n${fragmentFocusScript()}\n`));
});

test("ouro-input-modality.js is the parser-run inputModalityScript", () => {
  assert.ok(outputs["ouro-input-modality.js"].endsWith(`*/\n${inputModalityScript()}\n`));
});

test("ouro-plain keeps every class of ouro-plain.css and its tokens, as plain CSS", () => {
  const source = readFileSync("registry/ouro/theme/ouro-plain.css", "utf8");
  const classes = [...new Set([...source.matchAll(/\.(ouro-[\w-]+)/g)].map((match) => match[1]))];
  assert.ok(classes.length > 10);
  const { utilities } = splitBase(readFileSync(join(repo, "registry/ouro/theme/ouro-base.css"), "utf8"));
  assert.deepEqual(utilities.filter((name) => classes.includes(name)), [], "a Tailwind utility would also style plain markup using the same class");
  for (const name of classes) assert.ok(outputs["ouro-plain.css"].includes(`.${name}`), `ouro-plain.css lacks .${name}`);
  assert.match(outputs["ouro-plain.css"], /--ouro-segment-selected: var\(--background\)/);
  assert.match(outputs["ouro-plain.css"], /prefers-color-scheme: dark/);
  assert.ok(!outputs["ouro-base.css"].includes(".ouro-focus-ring"), "ouro-base.css still carries ouro-plain's classes");
});

test("the files are plain CSS: no Tailwind at-rules, imports or nested rules", () => {
  for (const [file, text] of Object.entries(outputs)) {
    for (const tailwind of ["@theme", "@utility", "@apply", "@import", "@source", "@custom-variant", "@layer"]) {
      assert.ok(!text.includes(tailwind), `${file} has ${tailwind}`);
    }
  }
});

test("ouro-base keeps every value of ouro-base.css, turns @theme inline into :root and leaves out its Tailwind utilities", () => {
  const source = readFileSync(join(repo, "registry/ouro/theme/ouro-base.css"), "utf8");
  const split = splitBase(source);
  const utilities = ["rounded-full", "rounded-ouro-control", "rounded-ouro-control-md", "rounded-ouro-inner", "rounded-ouro-picture", "rounded-ouro-check", "ouro-option-highlighted", "ouro-option-ring", "press", "ouro-fade-end", "ouro-fade-start", "ouro-fade-scroll", "ouro-theme-picker-spacing", "bdt", "state-layer", "bdw", "state-wash", "ouro-inline-context", "ouro-rich-gap", "ouro-code-gap", "ouro-code-surface", "ouro-code-copy", "ouro-code-text", "ouro-fade", "ouro-rise"];
  assert.deepEqual(split.utilities, utilities);
  assert.deepEqual(
    split.keyframes.map((text) => /@keyframes\s+([\w-]+)/.exec(text)[1]),
    ["ouro-fade-s", "ouro-fade-e", "ouro-spin", "ouro-composer-reveal", "ouro-composer-conceal", "ouro-composer-toolbar-in", "ouro-composer-fade-in", "ouro-pulse", "ouro-progress", "ouro-skeleton-breathe", "ouro-hero-rise", "ouro-hero-fade", "ouro-fade", "ouro-rise", "ouro-moment-arrive"],
  );
  assert.deepEqual(split.properties, ['@property --ouro-fade-s {\n  syntax: "<length>";\n  inherits: false;\n  initial-value: 0px;\n}', '@property --ouro-fade-e {\n  syntax: "<length>";\n  inherits: false;\n  initial-value: 0px;\n}', '@property --ouro-state {\n  syntax: "<percentage>";\n  inherits: false;\n  initial-value: 0%;\n}', '@property --ouro-wash-clip {\n  syntax: "*";\n  inherits: false;\n}', '@property --ouro-wash-b {\n  syntax: "*";\n  inherits: false;\n}', '@property --ouro-composer-inset {\n  syntax: "<length>";\n  inherits: false;\n  initial-value: 0;\n}', '@property --ouro-fade {\n  syntax: "<number>";\n  inherits: false;\n  initial-value: 1;\n}']);
  for (const property of split.properties) assert.ok(outputs["ouro-base.css"].includes(property), "ouro-base.css carries the registered properties");
  const css = outputs["ouro-base.css"];
  const root = parseBlocks(css.replace(/@media[^{]*\{[\s\S]*?\n\}/g, "").replace(/@(?:supports|container)[^{]*\{[\s\S]*?\n\}/g, "").replace(/@keyframes[\s\S]*$/, "")).find((block) => block.selector === ":root");
  const rootLines = declarations(root.body);
  for (const line of [...declarations(split.inline), ...declarations(split.blocks.find((block) => block.selector === ":root").body)]) {
    assert.ok(rootLines.includes(line), line);
  }
  for (const name of ["ouro-spin", "ouro-pulse", "ouro-progress", "ouro-skeleton-breathe"]) assert.ok(css.includes(`@keyframes ${name} {`), name);
  assert.ok(css.includes(`Tailwind utilities left out: ${utilities.join(", ")}.`));
  assert.equal(split.supports.length, 2);
  assert.match(split.supports[1], /^@supports \(animation-timeline: scroll\(\)\) \{/);
  assert.match(split.supports[0], /^@supports \(corner-shape: squircle\) and \(clip-path: shape\(from 0 0, close\)\) \{\n {2}\[data-ouro-bite\] \{/);
  for (const text of [...split.supports, ...split.fontFaces]) assert.ok(css.includes(text), text);
  assert.match(split.fontFaces[0], /^@font-face \{\n {2}font-family: "Ouro Text";/);
  assert.throws(() => baseCss(":root { --a: 1; }"), /no @theme inline block/);
  assert.throws(() => baseCss("@theme inline { --a: 1; }\n.dark { --a: 2; }"), /no :root block/);
});

test("the plain base leaves nested Tailwind utilities out as a whole", () => {
  const source = "@theme inline { --alias: var(--color); } :root { --color: red; } @utility nested { &[data-on] { color: red; } }";
  const split = splitBase(source);
  assert.deepEqual(split.utilities, ["nested"]);
  assert.deepEqual(split.blocks, [{ selector: ":root", body: " --color: red; " }]);
  assert.ok(!baseCss(source).includes("[data-on]"));
});

test("the plain base carries the picture token and floating surface with its preference rules", () => {
  const { classes } = plainClasses("@layer base { @media (prefers-contrast: more) { .ouro-surface { background: var(--card) !important; } } }");
  assert.deepEqual(classes, ["@media (prefers-contrast: more) {\n  .ouro-surface {\n    background: var(--card) !important;\n  }\n}"]);
  const css = outputs["ouro-base.css"];
  assert.match(css, /--ouro-picture-radius: 44%/);
  assert.match(css, /--ouro-floating-surface: color-mix\(in oklab, color-mix\(in oklab, var\(--card/);
  assert.match(css, /\.ouro-floating-surface \{[\s\S]*?box-shadow: var\(--shadow-sm, none\)/);
  assert.match(css, /@media \(prefers-reduced-transparency: reduce\) \{\s*\.ouro-floating-surface/);
  assert.match(css, /@media \(prefers-contrast: more\) \{\s*\.ouro-floating-surface/);
  assert.match(css, /@media \(forced-colors: active\) \{\s*\.ouro-floating-surface/);
  assert.match(css, /-webkit-backdrop-filter: blur\(var\(--blur-xl, 24px\)\)/);
  assert.equal((css.match(/-webkit-backdrop-filter: none !important/g) ?? []).length, 3);
});

test("each .dark block is mirrored for the system's dark mode, at :root's specificity, unless the page chose .light or .dark", () => {
  assert.equal(SYSTEM_DARK, ":root:where(:not(.light, .dark))");
  assert.equal(systemDark(["--a: 2"]), "@media (prefers-color-scheme: dark) {\n  :root:where(:not(.light, .dark)) {\n    --a: 2;\n  }\n}");
  const css = plainBlocks(parseBlocks(":root { --a: 1; }\n.dark { --a: 2; }\n:root, .dark { --b: var(--a); }"));
  assert.equal(css, ":root {\n  --a: 1;\n}\n\n.dark {\n  --a: 2;\n}\n\n" + systemDark(["--a: 2"]) + "\n\n:root, .dark {\n  --b: var(--a);\n}");
  assert.throws(() => plainBlocks(parseBlocks("body { --a: 1; }")), /may only be :root or \.dark/);
  for (const [file, text] of Object.entries(outputs)) {
    assert.equal(text.split("\n.dark {").length, text.split("@media (prefers-color-scheme: dark)").length, file);
  }
});

test("every token of each theme reaches its file, in light and dark", () => {
  const themes = [["ouro-theme.css", readFileSync(join(repo, "registry/ouro/theme/ouro-theme.css"), "utf8")]];
  for (const preset of presets) themes.push([`themes/${preset.name}.css`, readFileSync(join(themesDir, `${preset.name}.css`), "utf8")]);
  for (const [file, source] of themes) {
    for (const block of parseBlocks(source)) {
      for (const line of declarations(block.body)) assert.ok(outputs[file].includes(`  ${line};`), `${file}: ${line}`);
    }
  }
});

test("a preset's fonts load from site/public/fonts, by a path that holds on Pages and in the repository", () => {
  for (const preset of presets) {
    const file = `themes/${preset.name}.css`;
    const urls = [...outputs[file].matchAll(/url\("([^"]+)"\)/g)].map((match) => match[1]);
    const families = [...outputs[file].matchAll(/font-family: "([^"]+)";/g)].map((match) => match[1]);
    const webFamilies = families.filter((name) => !name.endsWith(" Fallback"));
    assert.ok(webFamilies.includes(preset.heading), `${file} names ${preset.heading}`);
    assert.ok(families.includes("Geist Fallback"), `${file} carries Geist Fallback`);
    assert.equal(urls.length, webFamilies.length, file);
    for (const url of urls) {
      assert.match(url, /^\.\.\/\.\.\/fonts\/[\w.-]+\.woff2$/);
      assert.ok(existsSync(resolve(dirname(join(outDir, file)), url)), `${file}: ${url}`);
    }
    assert.ok(outputs[file].includes('--font-sans: "Geist", '), file);
    assert.ok(outputs[file].includes('--font-mono: "Geist Mono", '), file);
  }
  assert.throws(() => presetCss({ ...presets[0], heading: "Missing" }, ":root { --radius: 1rem; }", fonts), /fonts.json has no "Missing"/);
  assert.throws(() => presetCss(presets[0], ".dark { --radius: 1rem; }", fonts), /has no :root block/);
});

test("each file names its source, says not to edit it, and carries the MIT notice", () => {
  for (const [file, text] of Object.entries(outputs)) {
    assert.ok(text.startsWith("/*\n"), file);
    assert.ok(text.includes("Generated by site/scripts/static-css.mts. Don't edit; run it again."), file);
    assert.ok(text.includes("MIT License: https://github.com/ourostack/ouro-ui/blob/main/LICENSE"), file);
  }
});
