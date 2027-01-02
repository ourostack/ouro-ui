import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { URL } from "node:url";
import { createServer } from "vite";
import config from "../vite.config.ts";
import { generate, generateDocsDemo, generateDocsFull, generateDocsIndex, generateDocsShell, generateVoyageStart, globSpecifiers, specifiers } from "./page-css.mts";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("the site minifier preserves inherited direction in a FamilyBar fade selector", () => {
  const { transform } = createRequire(import.meta.resolve("vite"))("lightningcss");
  const options = config({ command: "build", mode: "production", isSsrBuild: false, isPreview: false }).css.lightningcss;
  const { code } = transform({
    filename: "family.css",
    // fade-ok: fixture for a scrolling row of links, not a picture.
    code: Buffer.from(".row:dir(rtl)[data-more] { mask-image: linear-gradient(to left, black, transparent) }"),
    minify: true,
    targets: { safari: 16 << 16 | 1024, chrome: 110 << 16 },
    ...options,
  });
  assert.match(code.toString(), /:dir\(rtl\)/);
});

test("the voyage's CSS sources are current: run node site/scripts/page-css.mts when this fails", () => {
  assert.equal(read("site/src/voyage/voyage-sources.generated.css"), generate());
});

test("the home and story pages keep their islands' CSS but leave out other pages' islands", () => {
  const css = generateVoyageStart();
  assert.equal(read("site/src/voyage/start-sources.generated.css"), css);
  for (const file of ["home-reference.tsx", "home-sections.tsx", "repaint.tsx", "chapters/chapter-one.tsx", "chapters/chapter-two.tsx", "chapters/chapter-three.tsx"]) {
    assert.ok(!css.includes(`@source not "${file}";`), file);
  }
  for (const file of ["../apple", "../platforms", "../adoption", "../current", "../proof"]) {
    assert.ok(css.includes(`@source not "${file}";`), file);
  }
});

test("the development server links voyage CSS in its HTML without changing docs pages", async () => {
  const options = config({ command: "serve", mode: "development", isSsrBuild: false, isPreview: false });
  const server = await createServer({ ...options, configFile: false, server: { middlewareMode: true }, appType: "custom", logLevel: "silent" });
  try {
    const shell = read("site/index.html");
    const home = await server.transformIndexHtml("/", shell);
    const docs = await server.transformIndexHtml("/docs/button/", shell);
    assert.match(home, /href="\/src\/voyage\/voyage-tailwind\.css(?:\?[^"]*)?"/);
    assert.doesNotMatch(docs, /voyage-tailwind\.css/);
  } finally {
    await server.close();
  }
});

test("the site's stylesheet scans no file a page never renders: tests, type tests, the test kit or data", () => {
  // Tailwind emits CSS for every class-like word in what it scans, so a test's fixture class or a JSON file's
  // prose (themes.json's copyable CSS names every --color-* token) would ship in every page's stylesheet.
  const css = read("site/src/styles.css");
  for (const left of ["../../registry/**/*.test-d.ts", "../../registry/ouro/lib/ouro/testing", "./**/*.test.ts", "./**/*.test.tsx", "./**/*.json"]) {
    assert.ok(css.includes(`@source not "${left}";`), left);
  }
});

test("the docs' shell sources are current: run node site/scripts/page-css.mts when this fails", () => {
  assert.equal(read("site/src/docs/shell-sources.generated.css"), generateDocsShell());
});

test("the full docs' CSS sources are current and keep glob-loaded demos, but leave out unrelated pages", () => {
  const css = generateDocsFull();
  assert.equal(read("site/src/docs/full-sources.generated.css"), css);
  assert.match(css, /@source not "\.\.\/apple";/);
  assert.match(css, /@source not "\.\.\/voyage\/chapters";/);
  assert.doesNotMatch(css, /@source not "demos(?:\/[^"]*)?";/);
  assert.doesNotMatch(css, /@source not "(?:chat|call|calendar)-demo\.tsx";/);
  for (const name of ["accordion", "porthole"]) assert.doesNotMatch(css, new RegExp(`components/ouro/${name}";`), name);
});

test("the docs index keeps preview CSS but leaves out page-only and undrawn demos", () => {
  const css = generateDocsIndex();
  assert.equal(read("site/src/docs/index-sources.generated.css"), css);
  for (const demo of ["level-meter", "swipe-actions", "timer", "toaster"]) {
    assert.ok(css.includes(`@source not "demos/${demo}.demo.tsx";`), demo);
  }
  for (const demo of ["media-tile", "snap-pip", "toolbar"]) {
    assert.ok(css.includes(`@source not "demos/${demo}.page-demo.tsx";`), demo);
  }
  for (const demo of ["accordion", "combobox", "emoji-picker", "message"]) {
    assert.ok(!css.includes(`@source not "demos/${demo}.demo.tsx";`), demo);
    assert.ok(!css.includes(`components/ouro/${demo}";`), demo);
  }
});

test("the live demo keeps every selectable demo but leaves out standalone compositions", () => {
  const css = generateDocsDemo();
  assert.equal(read("site/src/docs/demo-sources.generated.css"), css);
  for (const page of ["calendar-demo.tsx", "call-demo.tsx", "chat-demo.tsx"]) {
    assert.ok(css.includes(`@source not "${page}";`), page);
  }
  for (const demo of ["timer.demo.tsx", "toolbar.page-demo.tsx"]) {
    assert.ok(!css.includes(`@source not "demos/${demo}";`), demo);
  }
});

test("the full docs build leaves out the 404 and the Markdown table renderer, which its pages never draw", () => {
  const full = generateDocsFull();
  const shell = generateDocsShell();
  for (const path of ["../components/lost-at-sea.tsx", "markdown-table.tsx"]) {
    assert.ok(full.includes(`@source not "${path}";`), path);
    assert.ok(!shell.includes(`@source not "${path}";`), path);
  }
  assert.ok(!full.includes('@source not "markdown.tsx";'));
});

test("the docs' shell leaves out the demos and the components only a demo renders, and keeps the shell's own", () => {
  const css = generateDocsShell();
  assert.match(css, /@source not "demos";/);
  assert.match(css, /@source not "call-surface\.tsx";/);
  assert.match(css, /@source not "\.\.\/\.\.\/\.\.\/registry\/ouro\/components\/ouro\/porthole";/);
  assert.doesNotMatch(css, /components\/ouro\/(button|link|text)";/);
});

test("the voyage's Tailwind build leaves out what the voyage never renders, and keeps what it does", () => {
  const css = generate();
  // The docs' demos and markdown, their page module, and a component the voyage does not import. The voyage keeps the docs'
  // index of items: its palette (voyage/site-palette.tsx) lists every page through components/docs-sections.tsx, which reads docs/items.ts.
  assert.match(css, /@source not "\.\.\/docs\/demos";/);
  assert.match(css, /@source not "\.\.\/docs\/demos\.tsx";/);
  assert.match(css, /@source not "\.\.\/docs\/markdown\.tsx";/);
  assert.match(css, /@source not "\.\.\/pages\/docs\.tsx";/);
  assert.match(css, /@source not "\.\.\/\.\.\/\.\.\/registry\/ouro\/components\/ouro\/accordion";/);
  assert.match(css, /@source not "\.\.\/\.\.\/\.\.\/registry\/ouro\/components\/ouro\/sidebar";/);
  // What the voyage renders: its own modules, and the components it imports, through the islands too.
  assert.doesNotMatch(css, /"\.\.\/voyage"|"\.\.\/pages\/voyage\.tsx"/);
  for (const name of ["button", "menu", "reorderable", "toast", "inspector"]) assert.doesNotMatch(css, new RegExp(`components/ouro/${name}";`), name);
});

test("inside a component the voyage renders, a source file the voyage never imports is left out", () => {
  const css = generate();
  assert.match(css, /@source not "\.\.\/\.\.\/\.\.\/registry\/ouro\/components\/ouro\/message\/thread-summary\.tsx";/);
  assert.doesNotMatch(css, /components\/ouro\/message\/message\.tsx";|components\/ouro\/message";/);
  assert.doesNotMatch(css, /\.(test|stories)\.tsx";/);
});

test("the voyage keeps used shared helpers but scans no unused helper from the same directory", () => {
  const css = generate();
  assert.match(css, /@source not "\.\.\/\.\.\/\.\.\/registry\/ouro\/lib\/ouro\/squircle-corners\.ts";/);
  assert.doesNotMatch(css, /@source not "\.\.\/\.\.\/\.\.\/registry\/ouro\/lib\/ouro\/cn\.ts";/);
});

test("the source graph follows runtime imports but not type-only imports", () => {
  const source = [
    'import { a } from "./a";',
    'import type { B } from "./b";',
    'import "./c.css";',
    'export { d } from "./d";',
    'export type { E } from "./types";',
    'import { type F } from "./possibly-side-effectful";',
    "import {\n  e,\n  f,\n} from '@/registry/e';",
    'const g = lazy(() => import("./g"));',
    'const worker = () => new Worker(new URL("./w.ts", import.meta.url), { type: "module" });',
    'const link = new URL("./not-a-file", location.href);',
    'const text = \'import "./not-a-module"\';',
    '// import "./not-a-comment"',
  ].join("\n");
  assert.deepEqual(specifiers(source).sort(), ["./a", "./c.css", "./d", "./g", "./possibly-side-effectful", "./w.ts", "@/registry/e"]);
});

test("glob imports find a typed loader's single path and an array of paths", () => {
  const source = [
    'const demos = import.meta.glob<{ default: () => JSX.Element; named: unknown }>("./demos/*.demo.tsx");',
    'const pages = import.meta.glob(["./a.tsx", `./b.tsx`, "!./skip.test.tsx"]);',
  ].join("\n");
  assert.deepEqual(globSpecifiers(source), ["./demos/*.demo.tsx", "./a.tsx", "./b.tsx", "!./skip.test.tsx"]);
  assert.throws(() => globSpecifiers("import.meta.glob(path)"), /must name literal paths/);
});

test("a scratch folder .gitignore ignores, made inside a component folder, changes no generated list", () => {
  const before = [generate(), generateVoyageStart(), generateDocsShell(), generateDocsIndex(), generateDocsDemo(), generateDocsFull()];
  mkdirSync(new URL("../../registry/ouro/components/ouro/message/.tmp", import.meta.url), { recursive: true });
  try {
    assert.deepEqual([generate(), generateVoyageStart(), generateDocsShell(), generateDocsIndex(), generateDocsDemo(), generateDocsFull()], before);
  } finally {
    rmSync(new URL("../../registry/ouro/components/ouro/message/.tmp", import.meta.url), { recursive: true, force: true });
  }
});
