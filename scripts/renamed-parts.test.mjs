import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { test } from "node:test";
import { lostNames, renamedPartProblems } from "./renamed-parts.mjs";
import { scratchDir } from "./scratch.mjs";

const source = (stem, ...names) => names.map((name) => `<div data-slot="${name}" />`).join("\n") + `\n// ${stem}\n`;
const component = (stem, before, after) => ({ path: `registry/ouro/components/ouro/${stem}/${stem}.tsx`, before, after });
const hero = component("hero", source("hero", "hero", "title"), source("hero", "hero", "hero-title"));
const problems = (files, changes = [], upgrading = changes) => renamedPartProblems({ files, added: { changes, upgrading } });

test("renamed parts: a part name a component loses fails for each place that does not say so, naming the part, the place and the fix", () => {
  const found = problems([hero]);
  assert.equal(found.length, 2);
  assert.match(found[0], /^hero no longer has the part name\(s\) title, .* no line added to changes\/ says so\. Fix: keep the name, or add/);
  assert.match(found[1], /no line added to UPGRADING\.md says so/);
  assert.equal(problems([hero], ["- Changed: Hero: `title` is now `hero-title`."], []).length, 1);
});

test("renamed parts: a line that names the component and gives the old name with its new one, or as removed, passes", () => {
  assert.deepEqual(problems([hero], ["- **After v1.3.1 (Hero):** `title` is now `hero-title`."]), []);
  const paneHeader = component("pane-header", source("p", "pill", "actions"), source("p", "pane-header-pill"));
  assert.deepEqual(problems([paneHeader], ["- PaneHeader: `pill` is now `pane-header-pill`, and `actions` was removed."]), []);
  assert.deepEqual(problems([component("hero", source("h", "a", "b", "c"), "")], ["- Hero: `a`, `b` and `c` were removed."]), []);
});

test("renamed parts: a line about another component, a name the component has not got, or a passing mention does not pass", () => {
  for (const line of ["- Dialog: `title` is now `hero-title`.", "- Hero: `title` is now `hero-heading`.", "- New: Hero shows its `title`.", "- Hero: the title was removed."]) {
    assert.equal(problems([hero], [line]).length, 2, line);
  }
});

test("renamed parts: another component that keeps a part of the same name does not hide the loss", () => {
  const banner = component("banner", source("banner", "title"), source("banner", "title"));
  assert.equal(problems([hero, banner]).length, 2);
});

test("renamed parts: a name that moves between a component's own files, or changes only in a test, a story, a comment or a selector, is not lost", () => {
  const parts = { path: "registry/ouro/components/ouro/hero/hero-parts.tsx", before: null, after: source("hero", "title") };
  assert.deepEqual(problems([hero, parts]), []);
  assert.deepEqual(problems([{ ...hero, path: hero.path.replace(".tsx", ".test.tsx") }, { ...hero, path: hero.path.replace(".tsx", ".stories.tsx") }]), []);
  assert.deepEqual(problems([component("hero", '// <p data-slot="title" />\nquery(\'[data-slot="title"]\');\n', "")]), []);
});

test("renamed parts: a name chosen by a condition, set as a property or passed to a field counts", () => {
  for (const before of ['<div data-slot={open ? "title" : undefined} />', '<div {...{ "data-slot": "title" }} />', 'useOwner({ name: "Hero", data: "title" })', 'Object.assign(node.dataset, { state: "on", slot: "title" });', 'node.dataset.slot = "title";']) {
    assert.equal(problems([component("hero", before, "")]).length, 2, before);
    assert.equal(problems([{ path: "registry/ouro/lib/ouro/hero-node.ts", before, after: "" }]).length, 2, before);
  }
});

test("renamed parts: a name a shared layout drops is lost from every component that draws it", () => {
  const layout = (...ends) => ends.map((end) => `<div data-slot={\`\${slot}-${end}\`} />`).join("\n");
  const row = { path: "registry/ouro/lib/ouro/status-row.tsx", before: layout("icon", "dot"), after: layout("icon") };
  const alert = component("alert", '<StatusRow slot="alert" />', '<StatusRow slot="alert" />');
  const found = problems([row, alert]);
  assert.equal(found.length, 2);
  assert.match(found[0], /^alert no longer has the part name\(s\) alert-dot,/);
  assert.deepEqual(problems([{ ...row, after: row.before }, component("alert", '<p data-slot="alert-dot" />', '<StatusRow slot="alert" />')]), []);
});

test("renamed parts: a part moved into a lib file is kept by the component that imports it, and lost by one that does not", () => {
  const moved = { path: "registry/ouro/lib/ouro/hero-title.tsx", before: null, after: source("hero", "title") };
  const drawsIt = 'import { HeroTitle } from "@/registry/ouro/lib/ouro/hero-title";\n';
  assert.deepEqual(problems([component("hero", source("hero", "title"), drawsIt), moved]), []);
  assert.equal(problems([component("hero", source("hero", "title"), ""), moved]).length, 2);
  assert.equal(problems([component("hero", source("hero", "title"), drawsIt), { ...moved, before: moved.after }]).length, 2);
});

test("renamed parts: the release note command fails a lost name even with no-release, and passes once both files say it", () => {
  const dir = scratchDir("renamed-parts-");
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: dir, encoding: "utf8" });
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const commit = () => (git("add", "-A"), git("commit", "-qm", "change"));
  const run = () => {
    try {
      const stdout = execFileSync(process.execPath, [fileURLToPath(new URL("release-note.mjs", import.meta.url))], { cwd: dir, encoding: "utf8", stdio: "pipe", env: { ...process.env, BASE_REF: "base", PR_BODY: "no-release: a refactor only" } });
      return { status: 0, stdout, stderr: "" };
    } catch ({ status, stdout, stderr }) {
      return { status, stdout, stderr };
    }
  };
  git("init", "-q", "-b", "work");
  write(hero.path, `${hero.before}// Größe\n`);
  write("registry/ouro/components/ouro/zebra/zebra.tsx", source("zebra", "zebra"));
  write("UPGRADING.md", "# Upgrading\n");
  commit();
  git("branch", "base");
  write(hero.path, hero.after);
  commit();
  const silent = run();
  assert.equal(silent.status, 1);
  assert.deepEqual(silent.stderr.match(/release note: hero no longer has the part name\(s\) title,/g)?.length, 2);
  write("changes/hero.md", "- Changed: Hero: `title` is now `hero-title`.\n");
  write("UPGRADING.md", "# Upgrading\n\n- **After v1.3.1 (Hero):** `title` is now `hero-title`.\n");
  commit();
  assert.equal(run().status, 0);
});

test("renamed parts: each new name UPGRADING.md gives is in the component today, or a later entry says what became of it", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const said = readFileSync(join(root, "UPGRADING.md"), "utf8")
    .split("\n")
    .filter((line) => line.startsWith("- ") && line.includes("[^upgrade-part-names]"))
    .flatMap((line) => [...line.matchAll(/(?<=[.\]] )([A-Z]\w+): (`.*?)\.(?= [A-Z]|\[)/g)].map(([, name, text]) => ({ name, text })));
  const sources = globSync("registry/ouro/{components/ouro/*,lib/ouro}/*.{ts,tsx}", { cwd: root }).map((path) => ({ path, before: readFileSync(join(root, path), "utf8"), after: "" }));
  const names = new Map(lostNames(sources).map(({ component, lost }) => [component.replaceAll("-", ""), lost]));
  const renames = said.flatMap(({ name, text }) => [...text.matchAll(/`([^`]+)` is now `([^`]+)`/g)].map(([, , next]) => ({ name, next })));
  assert.ok(renames.length > 0);
  for (const { name, next } of renames) {
    const explained = said.some((entry) => entry.name === name && new RegExp(`\`${next}\`(?: is now| was removed)`).test(entry.text));
    assert.ok(explained || names.get(name.toLowerCase())?.includes(next), `${name} has no ${next}, and no entry says what became of it`);
  }
});
