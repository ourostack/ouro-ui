import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { closure, designPages, DOCS_SHELL_CANARIES, FULL_SHARDS, outputsFor, pageGlobs, shardsFor, voyagePaths } from "./design-pages.mjs";
import { scratchDir } from "./scratch.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

// A small site: the shell imports `shared`; `leaf` and `twin` are read only by their demos; `leaf` has a docs page.
function site(extra = {}) {
  const root = scratchDir("design-pages-");
  const files = {
    "site/src/entry-server.tsx": 'import "./shell.tsx";',
    "site/src/entry-client.tsx": 'import "./shell.tsx";',
    "site/src/shell.tsx": 'import { Shared } from "@/registry/ouro/components/ouro/shared/shared";\n// import "./nothing"\n/** import "@/components/ouro-router-link" */',
    "registry/ouro/components/ouro/shared/shared.tsx": "export const Shared = 1;",
    "registry/ouro/components/ouro/shared/component.json": '{"components":["shared"]}',
    "registry/ouro/components/ouro/leaf/leaf.tsx": 'import { Shared } from "@/components/ouro/shared/shared";',
    "registry/ouro/components/ouro/leaf/leaf-parts.tsx": "export const Part = 1;",
    "registry/ouro/components/ouro/leaf/component.json": '{"components":["leaf"]}',
    "registry/ouro/components/ouro/twin/twin.tsx": "export const Twin = 1;",
    "registry/ouro/components/ouro/twin/component.json": '{"components":["twin"]}',
    "site/src/docs/demos/leaf.demo.tsx": 'import "@/registry/ouro/components/ouro/leaf/leaf";\nimport "@/registry/ouro/components/ouro/twin/twin";',
    "site/src/docs/demos/twin.demo.tsx": 'import "@/registry/ouro/components/ouro/twin/twin";',
    "docs/leaf.md": "# Leaf",
    "docs/twin.md": "# Twin",
    ...extra,
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const leaf = "registry/ouro/components/ouro/leaf/leaf.tsx";

test("design-pages: a component's own source that only demos import checks its pages, and the pages of every demo that imports it", () => {
  const root = site();
  assert.deepEqual(designPages([leaf], root).pages, ["leaf"]);
  assert.deepEqual(designPages(["registry/ouro/components/ouro/twin/twin.tsx"], root).pages, ["leaf", "twin"]);
  assert.deepEqual(designPages(["site/src/docs/demos/twin.demo.tsx", leaf], root).pages, ["leaf", "twin"]);
});

test("design-pages: a file the shell imports, a parts file, any other file and a diff that cannot be read check every page", () => {
  const root = site();
  for (const path of ["registry/ouro/components/ouro/shared/shared.tsx", "registry/ouro/components/ouro/leaf/leaf-parts.tsx", "registry/ouro/lib/ouro/dev.ts", "site/src/shell.tsx", "site/src/app.css", "registry/ouro/theme/ouro-base.css", ".github/ouro-check.json", "registry/ouro/check/run.ts", "site/src/docs/content.ts"]) {
    assert.equal(designPages([path], root).all, true, path);
  }
  assert.equal(designPages([], root).all, true);
  assert.equal(designPages([leaf, "registry/ouro/lib/ouro/dev.ts"], root).all, true, "one shared file among component files");
  assert.equal(designPages(["registry/ouro/components/ouro/leaf/removed.tsx"], root).all, true);
});

test("design-pages: a changed test file beside a component adds no page of its own", () => {
  const root = site();
  assert.deepEqual(designPages([leaf, "registry/ouro/components/ouro/leaf/leaf.test.tsx"], root).pages, ["leaf"]);
});

test("design-pages: an import the graph cannot follow, checks every page", () => {
  assert.equal(designPages([leaf], site({ "site/src/shell.tsx": 'import "./missing.tsx";' })).all, true);
  assert.equal(designPages([leaf], site({ "site/src/shell.tsx": "const m = (n) => import(`./${n}.tsx`);" })).all, true);
  assert.equal(designPages([leaf], site({ "site/src/shell.tsx": 'import.meta.glob("./x/*.tsx");' })).all, true);
});

test("design-pages: closure follows imports, import() and a literal glob (including TypeScript arrow generics), and skips comments and the files it is told to", () => {
  const root = site({ "site/src/lazy.tsx": 'import("./a.tsx");\nimport.meta.glob("./b.tsx");\nimport.meta.glob<{ default: () => JSX.Element }>("./c.tsx");', "site/src/a.tsx": "", "site/src/b.tsx": "", "site/src/c.tsx": "" });
  const found = closure(root, [join(root, "site/src/lazy.tsx")]);
  assert.deepEqual([...found].map((file) => file.slice(root.length + 1)).sort(), ["site/src/a.tsx", "site/src/b.tsx", "site/src/c.tsx", "site/src/lazy.tsx"]);
  assert.equal(closure(root, [join(root, "site/src/lazy.tsx")], (file) => file.endsWith("a.tsx")).size, 3);
});

test("design-pages: the shards follow the pages, never more than a full run's, and the matrix lists them", () => {
  assert.deepEqual([0, 1, 4, 5, 9, 1000].map(shardsFor), [1, 1, 1, 2, 3, 28]);
  assert.deepEqual(outputsFor("", 3), ["pages=", "shards=3", "matrix=[1,2,3]"]);
});

test("design-pages: a glob literal holding /* does not hide the imports after it", () => {
  const root = site({ "site/src/shell.tsx": 'import.meta.glob("./demos/*.tsx");\nimport "./late.tsx";\n/* a comment */', "site/src/late.tsx": 'import "@/registry/ouro/components/ouro/twin/twin";', "site/src/demos/x.tsx": "" });
  assert.equal(designPages(["registry/ouro/components/ouro/twin/twin.tsx"], root).all, true);
});

test("design-pages: a component only the voyage module imports checks the voyage pages and its own, and the docs shell's own files still check every page", () => {
  const paths = 'export const APPLE_PATHS = ["/apple/", "/apple/hx/"] as const;\nexport const PLATFORM_PATHS = ["/hx/", "/windows/", "/android/"] as const;\nexport const PART_PATHS = ["/actions/", "/xray/"] as const;\nexport const VOYAGE_PATHS = ["/", "/nautilus/", "/ax/", ...APPLE_PATHS, ...PLATFORM_PATHS, "/adoption/", ...PART_PATHS] as const;';
  const extra = {
    "site/src/entry-server.tsx": 'import "./app.tsx";',
    "site/src/app.tsx": 'import("./pages/voyage.tsx");\nimport("./pages/docs.tsx");',
    "site/src/pages/voyage.tsx": 'import "@/registry/ouro/components/ouro/twin/twin";',
    "site/src/pages/docs.tsx": 'import "@/registry/ouro/components/ouro/shared/shared";',
    "site/src/paths.ts": paths,
  };
  const root = site(extra);
  const twin = designPages(["registry/ouro/components/ouro/twin/twin.tsx"], root);
  assert.equal(twin.all, false);
  assert.equal(twin.voyage, true);
  assert.deepEqual(twin.pages, ["leaf", "twin"]);
  assert.equal(designPages([leaf], root).voyage, false);
  assert.equal(designPages(["registry/ouro/components/ouro/shared/shared.tsx"], root).all, true);
  assert.equal(designPages(["registry/ouro/components/ouro/twin/twin.tsx"], site({ ...extra, "site/src/paths.ts": "export const VOYAGE_PATHS = [];" })).all, true, "voyage pages that cannot be listed");
  assert.equal(voyagePaths(site({ ...extra, "site/src/paths.ts": paths.replace("...PART_PATHS", "...PART_PATHS, ...NEW_PATHS") })), null, "a spread of a list it does not read");
  assert.equal(voyagePaths(site({ ...extra, "site/src/paths.ts": paths.replace("PLATFORM_PATHS = [", "PLATFORM_PATHS = [\n") })), null, "a list wrapped onto several lines");
  assert.equal(voyagePaths(root).includes("/"), true);
  assert.equal(voyagePaths(root).includes("/apple/hx/"), true);
});

test("design-pages: a component named in kebab case has its page at /docs/<stem>/ though its docs file is named by its export", () => {
  const root = site({
    "registry/ouro/components/ouro/time-grid/time-grid.tsx": "export const TimeGrid = 1;",
    "registry/ouro/components/ouro/time-grid/component.json": '{"components":["time-grid"]}',
    "site/src/docs/demos/time-grid.demo.tsx": 'import "@/registry/ouro/components/ouro/time-grid/time-grid";',
    "docs/TimeGrid.md": "# TimeGrid",
  });
  assert.deepEqual(designPages(["registry/ouro/components/ouro/time-grid/time-grid.tsx"], root).pages, ["time-grid"]);
  const orphan = site({ "site/src/docs/demos/ghost.demo.tsx": 'import "@/registry/ouro/components/ouro/twin/twin";' });
  assert.equal(designPages(["registry/ouro/components/ouro/twin/twin.tsx"], orphan).all, true, "a demo stem with no docs file and no component has no page to name");
});

test("design-pages: a narrow lib/ouro/ helper checks only its importing docs and voyage pages, while shell-shared, documented or unreferenced helpers check every page", () => {
  const paths = 'export const APPLE_PATHS = ["/apple/"] as const;\nexport const PLATFORM_PATHS = ["/hx/", "/windows/", "/android/"] as const;\nexport const PART_PATHS = ["/actions/", "/xray/"] as const;\nexport const VOYAGE_PATHS = ["/", "/nautilus/", "/ax/", ...APPLE_PATHS, ...PLATFORM_PATHS, "/adoption/", "/proof/", "/current/", ...PART_PATHS] as const;';
  const root = site({
    "site/src/entry-server.tsx": 'import "./app.tsx";',
    "site/src/app.tsx": 'import("./pages/voyage.tsx");\nimport("./pages/docs.tsx");',
    "site/src/pages/voyage.tsx": 'import { Hero } from "../voyage/hero";\nexport default Hero;',
    "site/src/pages/docs.tsx": 'import { Header } from "../voyage/header";\nexport default Header;',
    "site/src/voyage/hero.tsx": 'import { Twin } from "@/registry/ouro/components/ouro/twin/twin";\nexport const Hero = Twin;',
    "site/src/voyage/header.tsx": 'import { Shared } from "@/registry/ouro/components/ouro/shared/shared";\nexport const Header = Shared;',
    "site/src/voyage/unused.tsx": "export const Unused = 1;",
    "site/src/voyage/voyage.css": ".v {}",
    "site/src/paths.ts": paths,
    "registry/ouro/lib/ouro/leaf-helper.ts": "export const h = 1;",
    "registry/ouro/lib/ouro/shell-helper.ts": "export const s = 1;",
    "registry/ouro/lib/ouro/doc-helper.ts": "export const d = 1;",
    "registry/ouro/lib/ouro/orphan-helper.ts": "export const o = 1;",
    "registry/ouro/components/ouro/leaf/leaf.tsx": 'import { h } from "@/registry/ouro/lib/ouro/leaf-helper";\nexport const Leaf = h;',
    "registry/ouro/components/ouro/shared/shared.tsx": 'import { s } from "@/registry/ouro/lib/ouro/shell-helper";\nexport const Shared = s;',
    "registry/ouro/components/ouro/twin/twin.tsx": 'import { d } from "@/registry/ouro/lib/ouro/doc-helper";\nexport const Twin = d;',
    "scripts/gen-docs.mts": 'const componentFiles = ["registry/ouro/lib/ouro/doc-helper.ts"];',
  });

  const narrow = designPages(["registry/ouro/lib/ouro/leaf-helper.ts"], root);
  assert.equal(narrow.all, false);
  assert.equal(narrow.voyage, false);
  assert.deepEqual(narrow.pages, ["leaf"]);

  assert.equal(designPages(["registry/ouro/lib/ouro/shell-helper.ts"], root).all, true, "imported by docs shell");
  assert.equal(designPages(["registry/ouro/lib/ouro/doc-helper.ts"], root).all, true, "documented by gen-docs.mts");
  assert.equal(designPages(["registry/ouro/lib/ouro/orphan-helper.ts"], root).all, true, "unreferenced helper");
  assert.equal(designPages(["registry/ouro/lib/ouro/removed.ts"], root).all, true, "removed helper");

  // Voyage-only source checks only the voyage pages; a voyage file imported by docs.tsx still checks every page.
  const voyageOnly = designPages(["site/src/voyage/hero.tsx"], root);
  assert.equal(voyageOnly.all, false);
  assert.equal(voyageOnly.voyage, true);
  assert.deepEqual(voyageOnly.pages, []);

  const voyageRoot = designPages(["site/src/pages/voyage.tsx"], root);
  assert.equal(voyageRoot.all, false);
  assert.equal(voyageRoot.voyage, true);
  assert.deepEqual(voyageRoot.pages, []);

  assert.equal(designPages(["site/src/voyage/header.tsx"], root).all, true, "shared with docs shell");
  assert.equal(designPages(["site/src/voyage/unused.tsx"], root).all, true, "not reached from voyage.tsx");
  assert.equal(designPages(["site/src/voyage/voyage.css"], root).all, true, "voyage stylesheet fails closed");
});

test("design-pages: a component or lib helper reached through DocsShell checks its own pages, importing demos, route pages and the shell canaries, while shell/CSS/body edits fail closed", () => {
  const paths = 'export const APPLE_PATHS = ["/apple/"] as const;\nexport const PLATFORM_PATHS = ["/hx/", "/windows/", "/android/"] as const;\nexport const PART_PATHS = ["/actions/", "/xray/"] as const;\nexport const VOYAGE_PATHS = ["/", "/nautilus/", "/ax/", ...APPLE_PATHS, ...PLATFORM_PATHS, "/adoption/", "/proof/", "/current/", ...PART_PATHS] as const;';
  const docsSource = [
    'import { DocsShell } from "../components/docs-shell";',
    'import { BodyComp } from "@/registry/ouro/components/ouro/body-comp/body-comp";',
    'const ThemeDots = () => import("../voyage/theme-dots");',
    'const chat = import.meta.glob<{ default: () => JSX.Element }>("../docs/chat-demo.tsx");',
    'export function view(page: { name: string }, route: string) {',
    '  if (page.name === "theming") return ThemeDots;',
    '  if (route === "/docs/chat-demo/") return chat;',
    '  return [DocsShell, BodyComp];',
    "}",
  ].join("\n");
  const base = {
    "site/src/entry-server.tsx": 'import "./app.tsx";',
    "site/src/entry-client.tsx": 'import "./app.tsx";',
    "site/src/app.tsx": 'import("./pages/voyage.tsx");\nimport("./pages/docs.tsx");',
    "site/src/pages/voyage.tsx": 'import { Header } from "../voyage/header";\nexport default Header;',
    "site/src/pages/docs.tsx": docsSource,
    "site/src/components/docs-shell.tsx": 'import { Header } from "../voyage/header";\nimport { ShellOnly } from "@/registry/ouro/components/ouro/shell-only/shell-only";\nexport const DocsShell = [Header, ShellOnly];',
    "site/src/voyage/header.tsx": 'import { Picker } from "@/registry/ouro/components/ouro/picker/picker";\nexport const Header = Picker;',
    "site/src/voyage/theme-dots.tsx": 'import { Picker } from "@/registry/ouro/components/ouro/picker/picker";\nexport const ThemeDots = Picker;',
    "site/src/docs/chat-demo.tsx": 'import { DocsShell } from "../components/docs-shell";\nimport { ChatOnly } from "@/registry/ouro/components/ouro/chat-only/chat-only";\nexport default [DocsShell, ChatOnly];',
    "site/src/paths.ts": paths,
    "docs/guides/installing.md": "# Installing",
    "docs/guides/theming.md": "# Theming",
    "registry/ouro/components/ouro/button/button.tsx": "export const Button = 1;",
    "registry/ouro/components/ouro/button/component.json": '{"components":["button"]}',
    "registry/ouro/components/ouro/body-comp/body-comp.tsx": "export const BodyComp = 1;",
    "registry/ouro/components/ouro/body-comp/component.json": '{"components":["body-comp"]}',
    "registry/ouro/components/ouro/shell-only/shell-only.tsx": 'import { helper } from "@/registry/ouro/lib/ouro/shell-only-helper";\nexport const ShellOnly = helper;',
    "registry/ouro/components/ouro/shell-only/component.json": '{"components":["shell-only"]}',
    "registry/ouro/components/ouro/picker/picker.tsx": "export const Picker = 1;",
    "registry/ouro/components/ouro/picker/component.json": '{"components":["picker"]}',
    "registry/ouro/components/ouro/chat-only/chat-only.tsx": "export const ChatOnly = 1;",
    "registry/ouro/components/ouro/chat-only/component.json": '{"components":["chat-only"]}',
    "registry/ouro/lib/ouro/shell-only-helper.ts": "export const helper = 1;",
    "site/src/docs/demos/button.demo.tsx": 'import "@/registry/ouro/components/ouro/shell-only/shell-only";',
  };
  const root = site(base);

  // Component in DocsShell (and button's demo, not voyage) checks its page, button's demo, and all 4 shell canaries (deduplicating /docs/button/).
  const shellOnly = designPages(["registry/ouro/components/ouro/shell-only/shell-only.tsx"], root);
  assert.equal(shellOnly.all, false);
  assert.equal(shellOnly.shell, true);
  assert.equal(shellOnly.voyage, false);
  assert.deepEqual(shellOnly.pages, ["button", "shell-only"]);
  assert.deepEqual(shellOnly.extraPages, DOCS_SHELL_CANARIES.map((c) => c.page).sort());
  const shellGlobs = pageGlobs(shellOnly, root);
  assert.deepEqual(shellGlobs, ["/404.html", "/docs/", "/docs/button/", "/docs/installing/", "/docs/shell-only/"]);

  // A lib helper reached only via DocsShell scopes identically.
  const shellHelper = designPages(["registry/ouro/lib/ouro/shell-only-helper.ts"], root);
  assert.equal(shellHelper.all, false);
  assert.equal(shellHelper.shell, true);
  assert.deepEqual(pageGlobs(shellHelper, root), ["/404.html", "/docs/", "/docs/button/", "/docs/installing/", "/docs/shell-only/"]);

  // Component in DocsShell + voyage + guarded theming route adds all three without scanning every docs page.
  const picker = designPages(["registry/ouro/components/ouro/picker/picker.tsx"], root);
  assert.equal(picker.all, false);
  assert.equal(picker.shell, true);
  assert.equal(picker.voyage, true);
  assert.ok(picker.extraPages.includes("/docs/theming/"));
  for (const canary of DOCS_SHELL_CANARIES) assert.ok(picker.extraPages.includes(canary.page), canary.page);

  // Component imported only by a single-route lazy glob (chat-demo.tsx) adds /docs/chat-demo/ and does not pull in DocsShell.
  const chatOnly = designPages(["registry/ouro/components/ouro/chat-only/chat-only.tsx"], root);
  assert.equal(chatOnly.all, false);
  assert.equal(chatOnly.shell, false);
  assert.deepEqual(chatOnly.pages, ["chat-only"]);
  assert.deepEqual(chatOnly.extraPages, ["/docs/chat-demo/"]);

  // Shell code, voyage header shared with DocsShell, body components and stylesheets all fail closed.
  for (const full of [
    "site/src/components/docs-shell.tsx",
    "site/src/voyage/header.tsx",
    "site/src/voyage/theme-dots.tsx",
    "site/src/pages/docs.tsx",
    "site/src/docs/chat-demo.tsx",
    "registry/ouro/components/ouro/body-comp/body-comp.tsx",
  ]) {
    assert.equal(designPages([full], root).all, true, full);
  }

  // Missing a docs-shell canary page fails closed.
  const missingCanaryRoot = site(Object.fromEntries(Object.entries(base).filter(([k]) => k !== "docs/guides/installing.md")));
  assert.equal(designPages(["registry/ouro/components/ouro/shell-only/shell-only.tsx"], missingCanaryRoot).all, true, "missing canary guide");

  // Removing a single-route guard in docs.tsx makes sharedBody follow the import and fail closed.
  const unguardedDocs = docsSource.replace('page.name === "theming"', "true");
  assert.equal(designPages(["registry/ouro/components/ouro/picker/picker.tsx"], site({ ...base, "site/src/pages/docs.tsx": unguardedDocs })).all, true, "unguarded route module");

  // Another body module importing a route module also fails closed (only docs.tsx's guarded import is skipped).
  const leaked = site({
    ...base,
    "site/src/pages/docs.tsx": `${docsSource}\nimport "../components/leak";`,
    "site/src/components/leak.tsx": 'import "../voyage/theme-dots";',
  });
  assert.equal(designPages(["registry/ouro/components/ouro/picker/picker.tsx"], leaked).all, true, "non-docs.tsx importer of route module");
});

test("design-pages: in this repository, DocsShell-only components drop well below 28 shards while shell, CSS and docs-body edits fail closed", () => {
  const hero = designPages(["site/src/voyage/hero.tsx"]);
  assert.equal(hero.all, false);
  assert.equal(hero.voyage, true);
  assert.equal(hero.shell, false);
  assert.deepEqual(hero.pages, []);

  const rowHover = designPages(["registry/ouro/lib/ouro/row-hover.ts"]);
  assert.equal(rowHover.all, false);
  assert.ok(rowHover.pages.includes("message"));

  // Shell-only components (SegmentedControl, Popover styles, Sheet, ThemePicker, Command, Navbar, NavigationMenu, Sidebar, TextField)
  // drop from 28 shards (326 pages) to a scoped subset that still includes their own page and every DocsShell canary.
  const shellScoped = [
    ["registry/ouro/components/ouro/segmented-control/segmented-control.tsx", "segmented-control", 14],
    ["registry/ouro/components/ouro/popover/popover-styles.ts", "popover", 15],
    ["registry/ouro/components/ouro/sheet/sheet.tsx", "sheet", 18],
    ["registry/ouro/components/ouro/theme-picker/theme-picker.tsx", "theme-picker", 12],
    ["registry/ouro/components/ouro/command/command.tsx", "command", 12],
    ["registry/ouro/components/ouro/navbar/navbar.tsx", "navbar", 12],
    ["registry/ouro/components/ouro/navigation-menu/navigation-menu.tsx", "navigation-menu", 12],
    ["registry/ouro/components/ouro/sidebar/sidebar.tsx", "sidebar", 12],
    ["registry/ouro/components/ouro/text-field/text-field.tsx", "text-field", 16],
  ];
  for (const [path, stem, maxShards] of shellScoped) {
    const res = designPages([path]);
    assert.equal(res.all, false, path);
    assert.equal(res.shell, true, path);
    const globs = pageGlobs(res);
    assert.ok(globs.includes(`/docs/${stem}/`), `${path} missing own page`);
    for (const canary of DOCS_SHELL_CANARIES) assert.ok(globs.includes(canary.page), `${path} missing canary ${canary.page}`);
    const shards = shardsFor(globs.length);
    assert.ok(shards <= maxShards && shards < FULL_SHARDS, `${path}: expected <= ${maxShards} shards, got ${shards} (${globs.length} pages)`);
  }

  // Shell-only lib helper (use-media-query.ts) also scopes below 28 shards.
  const mediaQuery = designPages(["registry/ouro/lib/ouro/use-media-query.ts"]);
  assert.equal(mediaQuery.all, false);
  assert.equal(mediaQuery.shell, true);
  assert.ok(shardsFor(pageGlobs(mediaQuery).length) < FULL_SHARDS);

  // Actual shell/header/sidebar/CSS edits, parts files, docs-body components (Text, Heading, Link, Collapsible, Button, Tooltip)
  // and documented/universal lib helpers still fail closed to every page.
  for (const full of [
    "site/src/components/docs-shell.tsx",
    "site/src/components/docs-header.tsx",
    "site/src/components/docs-sidebar.tsx",
    "site/src/voyage/header.tsx",
    "site/src/voyage/site-nav.tsx",
    "site/src/voyage/theme-dots.tsx",
    "site/src/pages/docs.tsx",
    "site/src/styles.css",
    "registry/ouro/theme/ouro-base.css",
    "registry/ouro/components/ouro/text/text.tsx",
    "registry/ouro/components/ouro/text/heading.tsx",
    "registry/ouro/components/ouro/link/link.tsx",
    "registry/ouro/components/ouro/collapsible/collapsible.tsx",
    "registry/ouro/components/ouro/button/button.tsx",
    "registry/ouro/components/ouro/tooltip/tooltip.tsx",
    "registry/ouro/components/ouro/sheet/sheet-parts.tsx",
    "registry/ouro/lib/ouro/ouro-provider.tsx",
    "registry/ouro/lib/ouro/cn.ts",
    "registry/ouro/lib/ouro/dev.ts",
  ]) {
    assert.equal(designPages([full]).all, true, full);
  }
});

test("design-pages: CLI writes docs-shell canaries and scoped shards when a DocsShell-only component changes", () => {
  const root = site({
    "site/src/entry-server.tsx": 'import "./app.tsx";',
    "site/src/entry-client.tsx": 'import "./app.tsx";',
    "site/src/app.tsx": 'import("./pages/docs.tsx");',
    "site/src/pages/docs.tsx": 'import { DocsShell } from "../components/docs-shell";\nexport default DocsShell;',
    "site/src/components/docs-shell.tsx": 'import { Seg } from "@/registry/ouro/components/ouro/seg/seg";\nexport const DocsShell = Seg;',
    "docs/guides/installing.md": "# Installing",
    "registry/ouro/components/ouro/button/button.tsx": "export const Button = 1;",
    "registry/ouro/components/ouro/button/component.json": '{"components":["button"]}',
    "registry/ouro/components/ouro/seg/seg.tsx": "export const Seg = 1;",
    "registry/ouro/components/ouro/seg/component.json": '{"components":["seg"]}',
    "scripts/design-pages.mjs": readFileSync(join(repoRoot, "scripts/design-pages.mjs"), "utf8"),
    "scripts/ci-relevance.mjs": readFileSync(join(repoRoot, "scripts/ci-relevance.mjs"), "utf8"),
    "scripts/ci-paths.mjs": readFileSync(join(repoRoot, "scripts/ci-paths.mjs"), "utf8"),
  });
  const git = (...args) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: root, encoding: "utf8" });
  git("init", "-q");
  git("add", ".");
  git("commit", "-q", "-m", "base");
  writeFileSync(join(root, "registry/ouro/components/ouro/seg/seg.tsx"), "export const Seg = 2;");
  git("commit", "-q", "-am", "seg edit");
  const out = join(root, "github-output.txt");
  const res = spawnSync(process.execPath, ["scripts/design-pages.mjs", "HEAD~1", "HEAD"], { cwd: root, encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: out } });
  assert.equal(res.status, 0, res.stderr + res.stdout);
  const output = readFileSync(out, "utf8");
  assert.match(output, /^pages=\/404\.html,\/docs\/,\/docs\/button\/,\/docs\/installing\/,\/docs\/seg\/$/m, output);
  assert.match(output, /^shards=2$/m, output);
  assert.match(output, /^matrix=\[1,2\]$/m, output);
});

test("design-pages: CLI writes only voyage pages (not all 28 shards) when a voyage-only file changes", () => {
  const paths = 'export const APPLE_PATHS = ["/apple/"] as const;\nexport const PLATFORM_PATHS = ["/hx/", "/windows/", "/android/"] as const;\nexport const PART_PATHS = ["/actions/", "/xray/"] as const;\nexport const VOYAGE_PATHS = ["/", "/nautilus/", "/ax/", ...APPLE_PATHS, ...PLATFORM_PATHS, "/adoption/", "/proof/", "/current/", ...PART_PATHS] as const;';
  const root = site({
    "site/src/entry-server.tsx": 'import "./app.tsx";',
    "site/src/app.tsx": 'import("./pages/voyage.tsx");\nimport("./pages/docs.tsx");',
    "site/src/pages/voyage.tsx": 'import { Hero } from "../voyage/hero";\nexport default Hero;',
    "site/src/pages/docs.tsx": 'import { Shared } from "@/registry/ouro/components/ouro/shared/shared";\nexport default Shared;',
    "site/src/voyage/hero.tsx": "export const Hero = 1;",
    "site/src/paths.ts": paths,
    "scripts/design-pages.mjs": readFileSync(join(repoRoot, "scripts/design-pages.mjs"), "utf8"),
    "scripts/ci-relevance.mjs": readFileSync(join(repoRoot, "scripts/ci-relevance.mjs"), "utf8"),
    "scripts/ci-paths.mjs": readFileSync(join(repoRoot, "scripts/ci-paths.mjs"), "utf8"),
  });
  const git = (...args) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: root, encoding: "utf8" });
  git("init", "-q");
  git("add", ".");
  git("commit", "-q", "-m", "base");
  writeFileSync(join(root, "site/src/voyage/hero.tsx"), "export const Hero = 2;");
  git("commit", "-q", "-am", "voyage edit");
  const out = join(root, "github-output.txt");
  const res = spawnSync(process.execPath, ["scripts/design-pages.mjs", "HEAD~1", "HEAD"], { cwd: root, encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: out } });
  assert.equal(res.status, 0, res.stderr + res.stdout);
  const output = readFileSync(out, "utf8");
  assert.match(output, /^pages=\/.*\/nautilus\//m, output);
  assert.match(output, /^shards=3$/m, output);
});
