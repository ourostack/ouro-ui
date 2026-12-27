// Checks an app after scripts/install-test.sh installed Ouro UI items and built it: the
// files landed where spec §3 says, every registry import was rewritten, the base tokens
// reached the app's CSS and its build, no token refers to itself, and the theme is the
// one the variant wants.
//
//   node scripts/install-check.mjs <app-dir> <shadcn|ouro|next> <runtime|tests>
//
// runtime: only the component items were added, so the app must have no Ouro test,
//          story, spec or test kit, and no test tooling in package.json.
// tests:   the -tests items were added too, so their files must be there.
// Both:    every package an installed runtime file imports is in package.json's dependencies,
//          never only in devDependencies (where a -tests item's --save-dev install would move it).
// next:    a Next.js App Router app: the CSS file is the one components.json names
//          (src/app/globals.css), the build is `next build` (.next/static), and the app
//          keeps the theme `shadcn init` wrote.
//
// Every installed Ouro file must also equal its source once import paths are mapped to the
// app's aliases, and keep every comment: the shadcn CLI drops comments before a file's first
// statement, so a header or a first export's JSDoc would vanish (scripts/source-rules.mjs).
// A file whose source starts with "use client" must keep it, or a Next.js Server Component
// that renders it fails to build.
//
//   node scripts/install-check.mjs --sources <app-dir> <source-root>
//
// Checks only that every installed Ouro file equals its source under <source-root> (a release
// tag's files, for the @ouro namespace install).
//
//   node scripts/install-check.mjs --strip-field-tokens <css-file>
//
// Rewrites the file without `--input`, `--radius` and their `@theme inline` mappings, so the
// install job can prove ouro-base gives fields their border in an app whose theme has none.
//
//   node scripts/install-check.mjs --layer-override <css-file>
//
// Checks that an app's own `:root { --ouro-layer: … }` rule, after the Ouro tokens and
// outside any @layer, is still the declaration that wins after a later `shadcn add`.
//
//   node scripts/install-check.mjs --node-tools <app-dir>
//
// Checks that the Node-only Ouro tools (Ouro check, Ouro images, and the X-ray, flow runner and
// surfaces check of Ouro AX) installed under scripts/ouro, outside src, that each Ouro AX file
// installed once, and that package.json names the kit's imports entry.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import * as ts from "./ts71.mts";
import { baseImport } from "./current/stylesheet.mjs";
import { comments, hasClientDirective } from "./source-rules.mjs";
import { treeFiles } from "./tree.mjs";

const runtimeFiles = [
  "src/components/ouro/button/button.tsx",
  "src/components/ouro/text/heading.tsx",
  "src/components/ouro/sheet/sheet-parts.tsx",
  "src/components/ouro/dialog/confirm-dialog.tsx",
  "src/components/ouro/field/field-parts.tsx",
  "src/components/ouro/link/link.tsx",
  "src/components/ouro/text-field/text-field.tsx",
  "src/components/ouro/text-field/text-area-styles.ts",
  "src/components/ouro/README.md",
  "src/components/ouro/button/button.usage.md",
  "src/lib/ouro/cn.ts",
  "src/lib/ouro/env.d.ts",
];
const testFiles = [
  "src/components/ouro/button/button.test.tsx",
  "src/components/ouro/button/button.stories.tsx",
  "src/lib/ouro/testing/vitest.ts",
  "e2e/ouro/sheet.spec.ts",
  "e2e/ouro/story.ts",
];
const testFile = /\.(test|touch\.test)\.tsx?$|\.test-d\.ts$|\.stories\.tsx$|\.spec\.ts$/;
const ouroToken = /^--(color-)?(ouro-|success|warning|destructive-foreground)/;
const testTooling = /^(storybook|@storybook\/.*|vitest|@vitest\/.*|playwright|@playwright\/.*)$/;

/** Problems with an installed app, as readable lines; empty when it passes. */
export function checkInstall(app, variant, stage) {
  const problems = [];
  const read = (path) => readFileSync(join(app, path), "utf8");
  const files = (dir) => entriesUnder(app, dir).map((file) => join(dir, file));

  for (const path of stage === "tests" ? [...runtimeFiles, ...testFiles] : runtimeFiles) {
    if (!existsSync(join(app, path))) problems.push(`missing ${path}`);
  }
  if (stage === "runtime") {
    const ouroFiles = [...files("src/components/ouro"), ...files("src/lib/ouro"), ...files("e2e/ouro")];
    for (const path of ouroFiles.filter((file) => testFile.test(file) || file.startsWith("src/lib/ouro/testing/") || file.startsWith("e2e/"))) {
      if (/\.\w+$/.test(path)) problems.push(`the runtime install added ${path}`);
    }
    const pkg = JSON.parse(read("package.json"));
    const tooling = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((name) => testTooling.test(name)).sort();
    if (tooling.length > 0) problems.push(`the runtime install added ${tooling.join(", ")} to package.json`);
  }
  // The CLI installs a -tests item's devDependencies with `--save-dev`, which moves a package
  // the app already has in dependencies; a production install (`npm ci --omit=dev`) would then
  // lack it. Every package a runtime file imports must stay in dependencies.
  {
    const pkg = JSON.parse(read("package.json"));
    const runtimeSources = [...files("src/components/ouro"), ...files("src/lib/ouro")].filter(
      (file) => /\.(ts|tsx)$/.test(file) && !testFile.test(file) && !file.startsWith("src/lib/ouro/testing/"),
    );
    const needed = new Set();
    for (const path of runtimeSources) {
      // The TypeScript parser, as scripts/registry.mts reads imports: dynamic imports count, and
      // an import written in a comment or a string does not.
      for (const specifier of ts.importedFiles(path, read(path))) {
        // A Node built-in (`node:fs`, as the Ouro AX kit's x-ray uses) is no package to depend on.
        if (/^(\.|~\/|@\/|#|node:)/.test(specifier)) continue;
        needed.add(specifier.startsWith("@") ? specifier.split("/").slice(0, 2).join("/") : specifier.split("/")[0]);
      }
    }
    for (const name of [...needed].sort()) {
      if (!pkg.dependencies?.[name]) {
        problems.push(
          pkg.devDependencies?.[name]
            ? `${name} moved to devDependencies, so a production install would lack it`
            : `${name} is imported by an Ouro runtime file but is not in dependencies`,
        );
      }
    }
  }
  if (existsSync(join(app, "src/components/ui/sheet.tsx"))) problems.push("an Ouro item landed in components/ui");

  for (const path of [...files("src"), ...files("e2e")].filter((file) => /\.(ts|tsx)$/.test(file))) {
    if (read(path).includes("@/registry/")) problems.push(`${path} still imports @/registry/`);
  }

  const cssPath = existsSync(join(app, "components.json")) ? JSON.parse(read("components.json")).tailwind.css : "src/index.css";
  const css = read(cssPath);
  const declares = (name) => new RegExp(`${name}\\s*:`).test(css);
  for (const name of [
    "--success",
    "--success-foreground",
    "--warning",
    "--warning-foreground",
    "--destructive-foreground",
    "--ouro-spring-duration",
    "--ouro-ease-spring",
    "--ouro-press-scale",
    "--ouro-backdrop-color",
    "--color-success",
    "--color-warning",
    // The field border color and the radius scale: from the app's theme, or from ouro-base
    // when the theme has none (the shadcn install job strips them first, stripFieldTokens).
    "--input",
    "--radius",
    "--color-input",
    "--radius-md",
    // Components round with --radius-ouro-*, which only ouro-base adds: an app's own --radius-lg never replaces them.
    "--radius-ouro-lg",
  ]) {
    if (!declares(name)) problems.push(`${cssPath} does not declare ${name}`);
  }
  if (!/--radius-ouro-lg\s*:[^;]*--ouro-radius-scale/.test(css)) problems.push(`${cssPath} does not set --radius-ouro-lg from --ouro-radius-scale`);
  // `--x: var(--x)` is a cycle: it only works while another declaration of --x wins the cascade.
  // Only Ouro's tokens are checked: an app's own theme may map a variable that something else
  // sets on an element (shadcn's Next.js theme writes `--font-sans: var(--font-sans)` for next/font).
  for (const match of css.matchAll(/(--[\w-]+)\s*:\s*var\(\s*(--[\w-]+)\s*\)/g)) {
    if (match[1] === match[2] && ouroToken.test(match[1])) problems.push(`${cssPath}: ${match[1]}: var(${match[2]}) refers to itself`);
  }
  for (const rule of ["@utility press", "@keyframes ouro-spin", "@keyframes ouro-pulse"]) {
    if (!css.includes(rule)) problems.push(`${cssPath} has no ${rule}`);
  }
  const primary = css.match(/:root\s*\{[^}]*?--primary:\s*([^;]+);/)?.[1]?.trim();
  if (variant === "ouro" && primary !== "#0066cc") problems.push(`--primary is ${primary}, not the Ouro theme's #0066cc`);
  if ((variant === "shadcn" || variant === "next") && (!primary || primary === "#0066cc")) problems.push(`--primary is ${primary}; the app's shadcn theme was not kept`);

  const builder = variant === "next" ? { dir: ".next/static", name: "next build" } : { dir: "dist/assets", name: "vite build" };
  const built = files(builder.dir)
    .filter((file) => file.endsWith(".css"))
    .map(read)
    .join("\n");
  if (!built) problems.push(`${builder.name} wrote no CSS`);
  for (const needle of ["@keyframes ouro-spin", "--ouro-spring-duration", "--success"]) {
    if (built && !built.includes(needle)) problems.push(`the built CSS has no ${needle}`);
  }
  return problems;
}

/**
 * `css` without the field border color and the radius scale: every `--input`, `--radius`,
 * `--color-input` and `--radius-*` declaration. The install job runs it on the stylesheet
 * `shadcn init` wrote, before it adds ouro-base, to stand for an app whose theme has neither.
 */
export function stripFieldTokens(css) {
  const root = postcss.parse(css);
  root.walkDecls(/^--(input|radius|color-input|radius-[\w-]+)$/, (decl) => {
    decl.remove();
  });
  return root.toString();
}

/** Where the CLI installs a registry file in an app with src/ aliases, or undefined for a non-file. */
function installedPath(path) {
  const match = /^registry\/ouro\/(components\/ouro|lib\/ouro|e2e\/ouro)\/(.+\.tsx?)$/.exec(path);
  if (!match) return undefined;
  return match[1] === "e2e/ouro" ? `e2e/ouro/${match[2]}` : `src/${match[1]}/${match[2]}`;
}

/**
 * Installed files whose comments differ from their source's, as readable lines; empty when
 * every installed Ouro file kept them all. Files the app does not have are skipped.
 */
export function checkComments(app, root) {
  const problems = [];
  const sources = treeFiles(join(root, "registry/ouro")).map((file) => `registry/ouro/${file}`);
  for (const path of sources) {
    const target = installedPath(path);
    if (!target || !existsSync(join(app, target))) continue;
    const want = comments(path, readFileSync(join(root, path), "utf8"));
    const have = comments(target, readFileSync(join(app, target), "utf8"));
    const lost = want.filter((comment, index) => have[index] !== comment);
    if (lost.length > 0) problems.push(`${target} lost comments from ${path}: ${lost[0].split("\n")[0]}`);
  }
  return problems;
}

/**
 * Installed files whose source starts with "use client" but which lost it, as readable lines.
 * Files the app does not have are skipped.
 */
export function checkDirectives(app, root) {
  const problems = [];
  const sources = treeFiles(join(root, "registry/ouro")).map((file) => `registry/ouro/${file}`);
  for (const path of sources) {
    const target = installedPath(path);
    if (!target || !existsSync(join(app, target))) continue;
    if (hasClientDirective(path, readFileSync(join(root, path), "utf8")) && !hasClientDirective(target, readFileSync(join(app, target), "utf8"))) {
      problems.push(`${target} lost "use client" from ${path}`);
    }
  }
  return problems;
}

/**
 * Installed files that differ from their source other than in import paths, as readable lines.
 * `aliases` are components.json's (`{ components: "~/components", lib: "~/lib" }`).
 */
export function checkSources(app, root, aliases) {
  const problems = [];
  // Only module specifiers on import and export lines, and in a dynamic import("..."), are
  // rewritten: JSDoc may quote an installed import such as `from "@/components/ouro/sheet/sheet-parts"`,
  // which an app with the @/components alias also has.
  const at = (prefix) =>
    new RegExp(`(^(?:import|export)\\b.*?from\\s*|^\\}\\s*from\\s*|^import\\s*|\\bimport\\(\\s*)"${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/`, "gm");
  const specifier = (alias) => at(`${alias}/ouro`);
  // The ax kit installs to lib/ouro/ax/ from registry/ouro/ax/, so a component's `@/registry/ouro/ax/<file>`
  // import is installed as the lib alias's `ouro/ax/<file>`.
  const toSource = (text) =>
    text
      .replace(specifier(aliases.components), '$1"@/registry/ouro/components/ouro/')
      .replace(specifier(aliases.lib), '$1"@/registry/ouro/lib/ouro/')
      .replace(at("@/registry/ouro/lib/ouro/ax"), '$1"@/registry/ouro/ax/');
  // shadcn drops a TypeScript extension as it rewrites an import: `@/registry/ouro/ax/ax-command.ts` installs as `~/lib/ouro/ax/ax-command`.
  const extensionless = (text) => text.replace(new RegExp(`${at("@/registry/ouro").source}([^"\\n]*?)\\.tsx?"`, "gm"), '$1"@/registry/ouro/$2"');
  const sources = treeFiles(join(root, "registry/ouro")).map((file) => `registry/ouro/${file}`);
  for (const path of sources) {
    const target = installedPath(path);
    if (!target || !existsSync(join(app, target))) continue;
    const want = extensionless(readFileSync(join(root, path), "utf8"));
    const have = toSource(readFileSync(join(app, target), "utf8"));
    if (have === want) continue;
    const wantLines = want.split("\n");
    const haveLines = have.split("\n");
    const line = wantLines.findIndex((text, index) => haveLines[index] !== text);
    problems.push(`${target} differs from ${path} at line ${line + 1}: ${JSON.stringify(wantLines[line])} became ${JSON.stringify(haveLines[line])}`);
  }
  return problems;
}

/**
 * Problems with an app's `--ouro-layer` override: the last declaration must be the app's
 * value, in a plain `:root` rule outside any `@layer`, so it wins over ouro-base's 50.
 */
export function checkLayerOverride(css, value) {
  const declarations = [];
  postcss.parse(css).walkDecls("--ouro-layer", (decl) => declarations.push(decl));
  const last = declarations.at(-1);
  if (!last) return ["no --ouro-layer declaration"];
  const problems = [];
  if (last.value !== value) problems.push(`the last --ouro-layer is ${last.value}, not the app's ${value}`);
  if (last.parent?.type !== "rule" || last.parent.selector !== ":root") problems.push("the override is not in a :root rule");
  for (let node = last.parent; node; node = node.parent) {
    if (node.type === "atrule" && node.name === "layer") problems.push("the override is inside @layer, where the unlayered default wins");
  }
  return problems;
}

const nodeTools = [
  { path: "scripts/ouro/check/check.ts", item: "ouro-check" },
  { path: "scripts/ouro/images/images.ts", item: "ouro-images" },
  { path: "scripts/ouro/ax/xray.ts", item: "ouro-ax" },
  { path: "scripts/ouro/ax/flows.ts", item: "ouro-ax" },
  { path: "scripts/ouro/ax/surfaces.ts", item: "ouro-ax" },
];
const outsideSrc = [
  { folder: "src/lib/ouro/check", item: "ouro-check" },
  { folder: "src/lib/ouro/images", item: "ouro-images" },
];

/**
 * Everything under `dir` in an app, files and folders, relative to it and recursive; none when the
 * folder is missing. The one walk this script makes, and it walks only the installed app.
 */
function entriesUnder(app, dir) {
  return existsSync(join(app, dir)) ? readdirSync(join(app, dir), { recursive: true }).map(String) : [];
}

/** The files under `dir` in an app, relative to it and recursive; none when the folder is missing. */
function filesUnder(app, dir) {
  return entriesUnder(app, dir).filter((file) => statSync(join(app, dir, file)).isFile());
}

/**
 * What a theme item (ouro-base) puts in an app's stylesheet and the stylesheet lacks: each variable of its `cssVars`,
 * each variable its `css` declares under `:root` or `.dark`, and each of its `@keyframes` and `@utility` blocks. An
 * update that moved the components alone leaves the new ones out, and a component that reads one draws without it (#1843).
 */
export function checkThemeItem(css, item, cssPath = "the stylesheet") {
  const problems = [];
  const names = new Set();
  for (const group of Object.values(item.cssVars ?? {})) for (const name of Object.keys(group)) names.add(`--${name}`);
  for (const [selector, block] of Object.entries(item.css ?? {})) {
    if (selector === ":root" || selector === ".dark") {
      for (const name of Object.keys(block)) if (name.startsWith("--")) names.add(name);
    } else if (/^@(keyframes|utility) /.test(selector) && !css.includes(selector)) {
      problems.push(`${cssPath} has no ${selector}, which ${item.name} adds`);
    }
  }
  for (const name of names) {
    if (!new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:`).test(css)) problems.push(`${cssPath} does not declare ${name}, which ${item.name} adds`);
  }
  return problems;
}

/**
 * Problems with where the Node-only Ouro tools installed, as readable lines; empty when each is
 * under scripts/ouro, none is left in src, every Ouro AX file is installed once (compared by path
 * relative to its folder), no installed file imports the kit by a path the CLI rewrote, and
 * package.json maps `#ouro-ax/*` to the shared kit, which is how Node resolves the tools' imports
 * with no loader.
 */
export function checkNodeTools(app) {
  const problems = [];
  for (const { path, item } of nodeTools) {
    if (!existsSync(join(app, path))) problems.push(`missing ${path}: add ${item}, which installs it under scripts/ouro`);
  }
  for (const { folder, item } of outsideSrc) {
    for (const file of filesUnder(app, folder)) {
      problems.push(`${folder}/${file} is in src, where tsc -b reads its Node imports: remove it, since ${item} installs it under scripts/ouro`);
    }
  }
  const shared = new Set(filesUnder(app, "src/lib/ouro/ax"));
  for (const file of filesUnder(app, "scripts/ouro/ax")) {
    if (shared.has(file)) {
      problems.push(`src/lib/ouro/ax/${file} and scripts/ouro/ax/${file} are both installed: remove the copy that does not belong, since each Ouro AX file installs once`);
    }
  }
  // The shadcn CLI rewrites a # import in a .ts file it installs to the app's path alias (~/lib/ouro/ax/cli), which Node
  // cannot resolve, so the tools name the kit in .mts files, which it leaves alone. Any such rewrite shows up here.
  for (const file of filesUnder(app, "scripts/ouro")) {
    const text = readFileSync(join(app, "scripts/ouro", file), "utf8");
    for (const [, specifier] of text.matchAll(/^(?:import|export)\b[^;]*?\bfrom "([^"]+)"/gm)) {
      if (!specifier.startsWith(".") && !specifier.startsWith("#ouro-ax/") && /\/ouro\/ax\//.test(specifier)) {
        problems.push(`scripts/ouro/${file} imports ${specifier}, which Node cannot resolve: the CLI rewrote #ouro-ax/ there; import the kit in an .mts file, which it leaves alone`);
      }
    }
  }
  const kit = JSON.parse(readFileSync(join(app, "package.json"), "utf8")).imports?.["#ouro-ax/*"];
  if (kit !== "./src/lib/ouro/ax/*") {
    problems.push(`package.json imports["#ouro-ax/*"] is ${kit === undefined ? "missing" : JSON.stringify(kit)}, not "./src/lib/ouro/ax/*": fix it with npm pkg set "imports.#ouro-ax/*=./src/lib/ouro/ax/*"`);
  }
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === "--strip-field-tokens") {
  const css = readFileSync(process.argv[3], "utf8");
  const stripped = stripFieldTokens(css);
  if (stripped === css) {
    console.error(`install check: ${process.argv[3]} had no --input or --radius to strip`);
    process.exitCode = 1;
  } else {
    writeFileSync(process.argv[3], stripped);
    console.log(`install check: stripped --input, --radius and their mappings from ${process.argv[3]}`);
  }
} else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === "--layer-override") {
  const problems = checkLayerOverride(readFileSync(process.argv[3], "utf8"), process.argv[4] ?? "60");
  for (const problem of problems) console.error(`install check: ${problem}`);
  if (problems.length === 0) console.log("install check: the app's --ouro-layer override survived");
  process.exitCode = problems.length === 0 ? 0 : 1;
} else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === "--node-tools") {
  const problems = checkNodeTools(process.argv[3]);
  for (const problem of problems) console.error(`install check: ${problem}`);
  if (problems.length === 0) console.log(`install check: the Node-only Ouro tools are where the CLI puts them in ${process.argv[3]}`);
  process.exitCode = problems.length === 0 ? 0 : 1;
} else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === "--theme-item") {
  const [, , , cssPath, registryPath, name] = process.argv;
  const item = JSON.parse(readFileSync(registryPath, "utf8")).items.find((each) => each.name === name);
  // A stylesheet that imports ouro-base's own file has what that file has.
  const css = readFileSync(cssPath, "utf8");
  const imported = baseImport(css);
  const text = imported ? `${css}\n${readFileSync(join(dirname(cssPath), imported), "utf8")}` : css;
  const problems = item ? checkThemeItem(text, item, cssPath) : [`${registryPath} has no item ${name}`];
  for (const problem of problems) console.error(`install check: ${problem}`);
  if (problems.length === 0) console.log(`install check: ${cssPath} has everything ${name} adds`);
  process.exitCode = problems.length === 0 ? 0 : 1;
} else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === "--sources") {
  const [, , , app, sourceRoot] = process.argv;
  const { aliases } = JSON.parse(readFileSync(join(app, "components.json"), "utf8"));
  const problems = checkSources(app, sourceRoot, aliases);
  for (const problem of problems) console.error(`install check: ${problem}`);
  if (problems.length === 0) console.log(`install check: every installed file equals its source in ${sourceRoot}`);
  process.exitCode = problems.length === 0 ? 0 : 1;
} else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [app, variant, stage] = process.argv.slice(2);
  if (stage !== "runtime" && stage !== "tests") {
    console.error("usage: install-check.mjs <app-dir> <shadcn|ouro|next> <runtime|tests>");
    process.exitCode = 2;
  } else {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    const { aliases } = JSON.parse(readFileSync(join(app, "components.json"), "utf8"));
    const problems = [
      ...checkInstall(app, variant, stage),
      ...checkComments(app, root),
      ...checkDirectives(app, root),
      ...checkSources(app, root, aliases),
    ];
    for (const problem of problems) console.error(`install check: ${problem}`);
    if (problems.length === 0) console.log(`install check: ${variant} app passes (${stage})`);
    process.exitCode = problems.length === 0 ? 0 : 1;
  }
}
