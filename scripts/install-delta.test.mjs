import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import test from "node:test";
import { appPath, closure, manifestOf, plan, pruneItems, readItems, refreshableBase, refreshBaseStylesheet, refreshRefusal, removeStale } from "./install-delta.mjs";
import { scratchDir } from "./scratch.mjs";

const item = (hash, paths = ["a.ts"], dependencies = [], packages = []) => ({ hash, paths, dependencies, packages });
const base = () => ({
  "ouro-tests": item("t", ["t.ts"], ["button", "button-tests"]),
  button: item("b1", ["button.tsx"]),
  "button-tests": item("bt1", ["button.test.tsx"], ["button"]),
  extra: item("e1", ["extra.tsx"]),
});

const files = (items, names) => Object.fromEntries([...names].flatMap((name) => items[name].paths.map((path) => [path, items[name].hash])));
const fullAdd = (items) => files(items, closure(items, "ouro-tests"));

// An app restored from the manifest holds a full add of the earlier registry; the delta removes what the plan
// says and adds the items it names (an add overwrites), and the result must be a full add of the new registry.
const applyDelta = (before, now) => {
  const result = plan(now, manifestOf(before));
  assert.equal(result.mode, "incremental");
  const app = fullAdd(before);
  for (const path of result.remove) delete app[path];
  return Object.assign(app, files(now, new Set(result.items)));
};

test("the install delta adds only the changed items the shipped tests install", () => {
  const before = manifestOf(base());
  const now = base();
  now["button-tests"] = item("bt2", ["button.test.tsx"], ["button"]);
  assert.deepEqual(plan(now, before), { mode: "incremental", items: ["button-tests"], remove: ["button.test.tsx"] });
  assert.deepEqual(plan(base(), before), { mode: "incremental", items: [], remove: [] });
  const outside = base();
  outside.extra = item("e2", ["extra.tsx"]);
  assert.deepEqual(plan(outside, before), { mode: "incremental", items: [], remove: [] });
});

test("the install delta result equals a full add when items are changed, added, removed or moved", () => {
  const before = base();
  const grown = base();
  grown["button-tests"] = item("bt3", ["button.test.tsx", "button.weight.test.tsx"], ["button"]);
  const gained = base();
  gained["button-tests"] = item("bt1", ["button.test.tsx"], ["button", "extra"]);
  const added = base();
  added["ouro-tests"] = item("t", ["t.ts"], ["button", "button-tests", "fresh-tests"]);
  added["fresh-tests"] = item("f", ["fresh.test.tsx"], ["button"]);
  const removed = base();
  removed["ouro-tests"] = item("t", ["t.ts"], ["button"]);
  const moved = base();
  moved.button = item("b2", ["ui/button.tsx"]);
  const shrunk = base();
  shrunk["button-tests"] = item("bt5", ["button.test.tsx"], ["button"]);
  const swapped = base();
  swapped["button-tests"] = item("bt6", ["other.test.tsx"], ["button"]);
  for (const now of [grown, gained, added, removed, moved, shrunk, swapped]) assert.deepEqual(applyDelta(before, now), fullAdd(now));
  assert.deepEqual(plan(moved, manifestOf(before)).remove, ["button.tsx", "ui/button.tsx"]);
  assert.deepEqual(plan(removed, manifestOf(before)).remove, ["button.test.tsx"]);
  const shared = base();
  shared["button-tests"] = item("bt7", ["button.tsx"], ["button"]);
  assert.deepEqual(plan(shared, manifestOf(before)).remove, ["button.test.tsx", "button.tsx"]);
});

test("the install delta deletes the files of each item it adds again, before and after the change, and leaves its dependencies' files", () => {
  // shadcn resolves an import wrongly when it updates a file in place, so every file an item added again writes is created anew (#2757).
  const before = base();
  const now = base();
  now["button-tests"] = item("bt8", ["button.test.tsx", "button.touch.test.tsx"], ["button", "extra"]);
  now["ouro-tests"] = item("t", ["t.ts"], ["button", "button-tests", "extra"]);
  before.extra = item("e1", ["extra.tsx"]);
  const result = plan(now, manifestOf(before));
  assert.deepEqual(result, { mode: "incremental", items: ["button-tests", "extra"], remove: ["button.test.tsx", "button.touch.test.tsx", "extra.tsx"] });
  assert.equal(result.remove.includes("button.tsx"), false);
});

test("the install delta adds everything when a theme item changed, since only the base writes the app's stylesheet", () => {
  const withTheme = () => ({ ...base(), "ouro-base": { ...item("o1", []), stylesheet: true } });
  const before = manifestOf(withTheme());
  assert.equal(plan(withTheme(), before).mode, "incremental");
  const changed = withTheme();
  changed["ouro-base"] = { ...item("o2", []), stylesheet: true };
  assert.deepEqual(plan(changed, before), { mode: "full", reason: "ouro-base changed the app's stylesheet, which only the base adds" });
  assert.equal(plan(withTheme(), manifestOf(base())).mode, "full");
  // An item that is not a theme item and is outside the closure still changes nothing.
  const outside = withTheme();
  outside.extra = item("e2", ["extra.tsx"]);
  assert.equal(plan(outside, before).mode, "incremental");
});

const styledBase = (hash, shapeHash = "unchanged") => ({ ...item(hash, []), stylesheet: true, shapeHash });

test("a fresh base replaces a changed stylesheet before the remaining items are added as a delta", () => {
  const before = { ...base(), "ouro-base": styledBase("old") };
  const now = { ...base(), "ouro-base": styledBase("new") };
  now["button-tests"] = item("bt2", ["button.test.tsx"], ["button"]);
  const manifest = manifestOf(before);
  const app = scratchDir("delta-style-app-");
  const fresh = scratchDir("delta-style-base-");
  for (const dir of [app, fresh]) {
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "components.json"), JSON.stringify({ tailwind: { css: "src/index.css" }, aliases: { lib: "~/lib" } }));
  }
  writeFileSync(join(app, ".ouro-added.json"), JSON.stringify(manifest));
  writeFileSync(join(app, "src/index.css"), ":root { --old: red }\n.app-own { color: red }\n");
  writeFileSync(join(fresh, "src/index.css"), ":root { --new: blue }\n.app-own { color: red }\n");
  writeFileSync(join(app, "src/keep.ts"), "untouched");

  assert.equal(refreshableBase(now, manifest), true);
  assert.equal(refreshBaseStylesheet(now, app, fresh), true);
  assert.equal(readFileSync(join(app, "src/index.css"), "utf8"), readFileSync(join(fresh, "src/index.css"), "utf8"));
  assert.equal(readFileSync(join(app, "src/keep.ts"), "utf8"), "untouched");
  const updated = JSON.parse(readFileSync(join(app, ".ouro-added.json"), "utf8"));
  assert.equal(updated.items["ouro-base"].hash, "new");
  assert.equal(updated.items["button-tests"].hash, "bt1");
  assert.deepEqual(plan(now, updated), { mode: "incremental", items: ["button-tests"], remove: ["button.test.tsx"] });
});

test("a refused base refresh says why, so a full add in CI can be explained", () => {
  const before = { ...base(), "ouro-base": styledBase("old"), "ouro-theme": styledBase("theme") };
  const now = { ...base(), "ouro-base": styledBase("new"), "ouro-theme": styledBase("theme") };
  const manifest = manifestOf(before);
  const legacy = JSON.parse(JSON.stringify(manifest));
  delete legacy.items["ouro-base"].shapeHash;
  assert.equal(refreshRefusal(now, manifest), null);
  assert.match(refreshRefusal(now, legacy), /no shapeHash/);
  assert.match(refreshRefusal({ ...now, "ouro-base": styledBase("new", "different") }, manifest), /beyond its CSS/);
  assert.match(refreshRefusal(before, manifest), /did not change/);
  assert.match(refreshRefusal({ ...now, "ouro-theme": styledBase("other") }, manifest), /not incremental/);
});

test("a base refresh is refused when the old manifest or another change cannot prove a delta safe", () => {
  const before = { ...base(), "ouro-base": styledBase("old"), "ouro-theme": styledBase("theme") };
  const now = { ...base(), "ouro-base": styledBase("new"), "ouro-theme": styledBase("theme") };
  const manifest = manifestOf(before);
  const legacy = JSON.parse(JSON.stringify(manifest));
  delete legacy.items["ouro-base"].shapeHash;
  assert.equal(refreshableBase(now, legacy), false);
  assert.equal(refreshableBase({ ...now, "ouro-base": styledBase("new", "different") }, manifest), false);
  assert.equal(refreshableBase({ ...now, "ouro-theme": styledBase("other") }, manifest), false);
  assert.equal(refreshableBase({ ...now, "ouro-tests": item("changed", ["t.ts"], ["button"]) }, manifest), false);
  assert.equal(refreshableBase({ ...now, "ouro-base": { ...now["ouro-base"], dependencies: ["new-dependency"] } }, manifest), false);
  assert.equal(refreshableBase(before, manifest), false);

  const hadPackage = JSON.parse(JSON.stringify(before));
  hadPackage.button.packages = ["needed"];
  assert.equal(refreshableBase(now, manifestOf(hadPackage)), false);
});

test("a different app configuration cannot take the fresh base's stylesheet", () => {
  const before = { ...base(), "ouro-base": styledBase("old") };
  const now = { ...base(), "ouro-base": styledBase("new") };
  const app = scratchDir("delta-style-old-");
  const fresh = scratchDir("delta-style-new-");
  for (const dir of [app, fresh]) mkdirSync(join(dir, "src"));
  writeFileSync(join(app, "components.json"), JSON.stringify({ tailwind: { css: "src/index.css" }, aliases: { lib: "~/lib" } }));
  writeFileSync(join(fresh, "components.json"), JSON.stringify({ tailwind: { css: "src/index.css" }, aliases: { lib: "@/lib" } }));
  writeFileSync(join(app, ".ouro-added.json"), JSON.stringify(manifestOf(before)));
  writeFileSync(join(app, "src/index.css"), "old");
  writeFileSync(join(fresh, "src/index.css"), "new");
  assert.equal(refreshBaseStylesheet(now, app, fresh), false);
  assert.equal(readFileSync(join(app, "src/index.css"), "utf8"), "old");
  assert.equal(JSON.parse(readFileSync(join(app, ".ouro-added.json"), "utf8")).items["ouro-base"].hash, "old");
});

test("the install delta adds everything when the app cannot be proved to match a full add", () => {
  const before = manifestOf(base());
  const assertFull = (result) => {
    assert.equal(result.mode, "full");
    assert.equal(typeof result.reason, "string");
    assert.ok(result.reason.length > 0);
  };
  assertFull(plan(base(), null));
  assertFull(plan(base(), {}));
  assertFull(plan(base(), { items: Object.fromEntries(Object.entries(before.items).map(([name, entry]) => [name, { ...entry, packages: undefined }])) }));
  const root = base();
  root["ouro-tests"] = item("t2", ["t.ts"], ["button", "button-tests"]);
  assertFull(plan(root, before));
  const needed = base();
  needed.button = item("b3", ["button.tsx"], [], ["clsx"]);
  const withPackage = manifestOf(needed);
  assertFull(plan(base(), withPackage));
});

test("app paths come from the app's own aliases, and a path they do not cover stops the removal", () => {
  const ts = { "~/*": ["./src/*"] };
  const aliases = { components: "~/components", lib: "~/lib" };
  assert.equal(appPath("~/e2e/ouro/a.spec.ts", aliases, ts), "e2e/ouro/a.spec.ts");
  assert.equal(appPath("@components/ouro/a/a.tsx", aliases, ts), "src/components/ouro/a/a.tsx");
  assert.equal(appPath("@lib/ouro/x.ts", aliases, ts), "src/lib/ouro/x.ts");
  assert.equal(appPath("@lib/ouro/x.ts", {}, ts), null);
  assert.equal(appPath("@elsewhere/x.ts", aliases, ts), null);
  const app = scratchDir("delta-app-");
  writeFileSync(join(app, "components.json"), JSON.stringify({ aliases }));
  writeFileSync(join(app, "tsconfig.app.json"), JSON.stringify({ compilerOptions: { paths: ts } }));
  mkdirSync(join(app, "src/lib/ouro"), { recursive: true });
  writeFileSync(join(app, "src/lib/ouro/x.ts"), "x");
  assert.equal(removeStale(app, ["@elsewhere/y.ts", "@lib/ouro/x.ts"]), false);
  assert.ok(existsSync(join(app, "src/lib/ouro/x.ts")));
  assert.equal(removeStale(app, ["@lib/ouro/x.ts", "@lib/ouro/missing.ts"]), true);
  assert.ok(!existsSync(join(app, "src/lib/ouro/x.ts")));
});

test("the install delta closure follows dependencies from the root", () => {
  assert.deepEqual([...closure(base(), "ouro-tests")].sort(), ["button", "button-tests", "ouro-tests"]);
});

test("the install delta reads built items without the folder their dependencies name", () => {
  const dir = scratchDir("delta-");
  {
    const write = (name, registryDependencies, content) =>
      writeFileSync(join(dir, `${name}.json`), JSON.stringify({ name, registryDependencies, files: [{ path: `${name}.tsx`, content }] }));
    write("one", ["/tmp/x/two.json"], "a");
    write("two", [], "b");
    const first = readItems(dir);
    write("one", ["/tmp/y/two.json"], "a");
    assert.equal(readItems(dir).one.hash, first.one.hash);
    assert.deepEqual(first.one.dependencies, ["two"]);
    write("one", ["/tmp/y/two.json"], "changed");
    assert.notEqual(readItems(dir).one.hash, first.one.hash);
    assert.equal(first.one.stylesheet, false);
    writeFileSync(join(dir, "theme.json"), JSON.stringify({ name: "theme", cssVars: { theme: { "radius-ouro-lg": "1rem" } } }));
    writeFileSync(join(dir, "plain.json"), JSON.stringify({ name: "plain", css: { ".x": { color: "red" } } }));
    assert.equal(readItems(dir).theme.stylesheet, true);
    assert.equal(readItems(dir).plain.stylesheet, true);
    const old = readItems(dir).plain;
    writeFileSync(join(dir, "plain.json"), JSON.stringify({ name: "plain", css: { ".x": { color: "blue" } } }));
    const recolored = readItems(dir).plain;
    assert.notEqual(recolored.hash, old.hash);
    assert.equal(recolored.shapeHash, old.shapeHash);
    writeFileSync(join(dir, "plain.json"), JSON.stringify({ name: "plain", description: "new", css: { ".x": { color: "blue" } } }));
    assert.notEqual(readItems(dir).plain.shapeHash, old.shapeHash);
  }
});

test("a delta keeps an unchanged dependency an item imports from a folder shadcn would rewrite wrongly outside the same add (#4818)", () => {
  const dir = scratchDir("delta-prune-off-path-");
  const out = join(scratchDir("delta-pruned-off-path-"), "delta");
  const write = (name, files, registryDependencies) =>
    writeFileSync(join(dir, `${name}.json`), JSON.stringify({ name, registryDependencies, files: files.map(([path, content = ""]) => ({ path, content })) }));
  write("lib-cn", [["registry/ouro/lib/ouro/cn.ts"]], []);
  write("button", [["registry/ouro/components/ouro/button/button.tsx", 'import { cn } from "@/registry/ouro/lib/ouro/cn";']], [join(dir, "lib-cn.json")]);
  write("ax-component", [["registry/ouro/ax/component.ts"]], []);
  // A dependency in another folder that nothing here imports, as each -tests item's spec under e2e/ is to the others.
  write("dialog-tests", [["registry/ouro/e2e/ouro/dialog.spec.ts"]], []);
  write("snap-pip-tests", [
    ["registry/ouro/components/ouro/snap-pip/snap-pip.test.tsx", 'import { Button } from "@/registry/ouro/components/ouro/button/button";\nimport type { ComponentAx } from "@/registry/ouro/ax/component";'],
    ["registry/ouro/e2e/ouro/snap-pip.spec.ts"],
  ], [join(dir, "ax-component.json"), join(dir, "button.json"), join(dir, "dialog-tests.json")]);
  pruneItems(dir, ["snap-pip-tests"], out);
  const read = (name) => JSON.parse(readFileSync(join(out, `${name}.json`), "utf8"));
  // ax/ is no folder shadcn's own rewrite places right, so the item imported from it stays in the add; components/ and lib/
  // rewrite right without theirs, and an item in another folder that nothing imports stays out.
  assert.deepEqual(read("snap-pip-tests").registryDependencies, [join(dir, "ax-component.json")]);
});

test("the install test adds a delta's items by their pruned built address, never a bare name the shadcn registry would be asked for", () => {
  const script = readFileSync(new URL("./install-test.sh", import.meta.url), "utf8");
  assert.match(script, /"\$delta_plan" \| node "\$root\/scripts\/install-delta\.mjs" prune "\$registry\/r" "\$registry\/delta"\)/);
});

test("a delta adds each item depending only on the items it adds again, so shadcn does not resolve the unchanged closure", () => {
  const dir = scratchDir("delta-prune-");
  const out = join(scratchDir("delta-pruned-"), "delta");
  const write = (name, registryDependencies) =>
    writeFileSync(join(dir, `${name}.json`), JSON.stringify({ name, registryDependencies, dependencies: [`${name}-pkg`], files: [{ path: `registry/ouro/components/ouro/${name}/${name}.tsx`, content: name }] }));
  write("button", []);
  write("ouro-testing", []);
  write("dialog", [join(dir, "button.json")]);
  write("dialog-tests", [join(dir, "dialog.json"), join(dir, "button.json"), join(dir, "ouro-testing.json")]);
  const paths = pruneItems(dir, ["dialog", "dialog-tests"], out);
  assert.deepEqual(paths, [join(out, "dialog.json"), join(out, "dialog-tests.json")]);
  const read = (name) => JSON.parse(readFileSync(join(out, `${name}.json`), "utf8"));
  assert.deepEqual(read("dialog").registryDependencies, []);
  assert.deepEqual(read("dialog-tests").registryDependencies, [join(out, "dialog.json")]);
  const built = JSON.parse(readFileSync(join(dir, "dialog-tests.json"), "utf8"));
  assert.deepEqual({ ...read("dialog-tests"), registryDependencies: built.registryDependencies }, built);
  assert.equal(readItems(out)["dialog-tests"].hash, readItems(dir)["dialog-tests"].hash);
});

test("the install test adds a full shadcn nova add in two parts and every other add in four, runs each part through shadcn, and fails when one part fails", () => {
  const script = readFileSync(new URL("./install-test.sh", import.meta.url), "utf8");
  const fns = script.slice(script.indexOf("add_part_count() {"), script.indexOf("\nadd_test_items\n"));
  const items = Array.from({ length: 12 }, (_, index) => `item-${index}`);
  const registry = scratchDir("add-parts-");
  mkdirSync(join(registry, "r"));
  mkdirSync(join(registry, "serial-npm"));
  for (const item of items) writeFileSync(join(registry, "r", `${item}.json`), JSON.stringify({ files: [{}, {}] }));
  const splitter = fileURLToPath(new URL(".", import.meta.url)).replace(/scripts\/$/, "");
  const brokenRoot = scratchDir("add-broken-root-");
  mkdirSync(join(brokenRoot, "scripts"));
  writeFileSync(join(brokenRoot, "scripts", "split-items.mjs"), "process.exit(1);\n");
  const emptyRoot = scratchDir("add-empty-root-");
  mkdirSync(join(emptyRoot, "scripts"));
  writeFileSync(join(emptyRoot, "scripts", "split-items.mjs"), "process.stdin.resume();\n");
  const run = (variant, preset, deltaMode, count, failing = "", fixture = "") => {
    const list = items.slice(0, count);
    const body = `set -euo pipefail
${fns}
root="${fixture === "split" ? brokenRoot : fixture === "empty" ? emptyRoot : splitter}" registry="${registry}" variant=${variant} preset=${preset} delta_mode=${deltaMode}
test_items=(${list.join(" ")})
shadcn() { ${fixture === "log" ? `rm -f "$registry/add-0.log";` : ""} echo "$*" | tr ' ' '\\n' | grep '^item-' | sort | tr '\\n' ' '; echo; case " $* " in *" ${failing || "none"} "*) return 3;; esac; }
shadcn=(shadcn)
add_test_items
echo reached-after`;
    const result = spawnSync("bash", ["-c", body], { encoding: "utf8" });
    const seen = [...result.stdout.matchAll(/item-\d+/g)].map((match) => match[0]);
    return { status: result.status, seen, out: result.stdout };
  };
  const partsOf = (result) => result.out.split("\n").filter((line) => /^item-/.test(line.trim())).length;
  const full = run("shadcn", "nova", "full", 12);
  assert.equal(full.status, 0);
  assert.equal(partsOf(full), 2);
  assert.deepEqual([...full.seen].sort(), [...items].sort());
  for (const [variant, preset, mode, count, expected] of [["shadcn", "nova", "incremental", 12, 4], ["shadcn", "vega", "full", 12, 4], ["ouro", "nova", "full", 12, 4], ["shadcn", "nova", "full", 1, 1]]) {
    const result = run(variant, preset, mode, count);
    assert.equal(partsOf(result), expected, `${variant} ${preset} ${mode} ${count}`);
    assert.deepEqual([...result.seen].sort(), items.slice(0, count).sort());
  }
  const failed = run("shadcn", "nova", "full", 12, "item-0");
  assert.notEqual(failed.status, 0);
  assert.match(failed.out, /adding the ouro-tests items failed/);
  assert.equal(partsOf(failed), 2);
  const brokenSplit = run("shadcn", "nova", "full", 12, "", "split");
  assert.notEqual(brokenSplit.status, 0);
  assert.match(brokenSplit.out, /splitting the ouro-tests items for part 0 failed/);
  assert.deepEqual(brokenSplit.seen, []);
  assert.doesNotMatch(brokenSplit.out, /reached-after/);
  const emptySplit = run("shadcn", "nova", "full", 12, "", "empty");
  assert.notEqual(emptySplit.status, 0);
  assert.deepEqual(emptySplit.seen, []);
  const lostLog = run("shadcn", "nova", "full", 12, "", "log");
  assert.notEqual(lostLog.status, 0);
  assert.doesNotMatch(lostLog.out, /reached-after/);
  assert.doesNotMatch(failed.out, /reached-after/);
});
