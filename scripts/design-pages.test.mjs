import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { closure, designPages, outputsFor, shardsFor, voyagePaths } from "./design-pages.mjs";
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

test("design-pages: closure follows imports, import() and a literal glob, and skips comments and the files it is told to", () => {
  const root = site({ "site/src/lazy.tsx": 'import("./a.tsx");\nimport.meta.glob("./b.tsx");', "site/src/a.tsx": "", "site/src/b.tsx": "" });
  const found = closure(root, [join(root, "site/src/lazy.tsx")]);
  assert.deepEqual([...found].map((file) => file.slice(root.length + 1)).sort(), ["site/src/a.tsx", "site/src/b.tsx", "site/src/lazy.tsx"]);
  assert.equal(closure(root, [join(root, "site/src/lazy.tsx")], (file) => file.endsWith("a.tsx")).size, 2);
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

test("design-pages: in this repository, voyage-only modules and row-hover.ts scope cleanly while shared header and documented lib helpers fail closed", () => {
  const hero = designPages(["site/src/voyage/hero.tsx"]);
  assert.equal(hero.all, false);
  assert.equal(hero.voyage, true);
  assert.deepEqual(hero.pages, []);

  const rowHover = designPages(["registry/ouro/lib/ouro/row-hover.ts"]);
  assert.equal(rowHover.all, false);
  assert.ok(rowHover.pages.includes("message"));

  for (const full of ["site/src/voyage/header.tsx", "site/src/voyage/site-nav.tsx", "registry/ouro/lib/ouro/ouro-provider.tsx", "registry/ouro/lib/ouro/use-media-query.ts", "registry/ouro/lib/ouro/cn.ts"]) {
    assert.equal(designPages([full]).all, true, full);
  }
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
