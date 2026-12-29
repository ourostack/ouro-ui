import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { errorFields, errorNotFields } from "../test/error-fields.ts";
import { scratchDir } from "./scratch.mjs";
import { copyTree } from "./tree.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const script = join(root, "scripts/gen-docs.mts");
const run = (...args) => spawnSync("node", [script, ...args], { cwd: root, encoding: "utf8" });
const doc = (name) => readFileSync(join(root, "docs", name), "utf8");

test("the committed docs and README catalog are up to date", () => {
  const result = run("--check");
  assert.equal(result.status, 0, result.stderr);
});

test("--check fails when the docs are missing or stale", () => {
  const out = scratchDir("ouro-docs-");
  const missing = run("--check", "--out", out);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /stale/);
  assert.equal(run("--out", out).status, 0);
  assert.equal(run("--check", "--out", out).status, 0);
  writeFileSync(join(out, "docs/Button.md"), "# Button\n");
  assert.equal(run("--check", "--out", out).status, 1);
});

test("--check fails on a doc for a component that no longer exists", () => {
  const out = scratchDir("ouro-docs-");
  assert.equal(run("--out", out).status, 0);
  writeFileSync(join(out, "docs/Gone.md"), "# Gone\n");
  const result = run("--check", "--out", out);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Gone\.md/);
});

/** A copy of the repository's inputs, whose components a test can change, with Link's file and its source. */
const copyOfInputs = () => {
  const copy = scratchDir("ouro-docs-root-");
  for (const path of [".gitignore", "registry", "scripts", "docs", "site/public", "README.md", "UPGRADING.md", "package.json", "tsconfig.json"]) {
    mkdirSync(dirname(join(copy, path)), { recursive: true });
    copyTree(join(root, path), join(copy, path));
  }
  symlinkSync(join(root, "node_modules"), join(copy, "node_modules"));
  const link = join(copy, "registry/ouro/components/ouro/link/link.tsx");
  return { copy, link, source: readFileSync(link, "utf8") };
};

test("an export with no @group, or an unknown one, fails the generator with the fix", () => {
  // Link's JSDoc loses its group.
  const { copy, link, source } = copyOfInputs();
  const generate = () => spawnSync("node", [join(copy, "scripts/gen-docs.mts"), "--check"], { cwd: copy, encoding: "utf8" });
  writeFileSync(link, source.replace(" * @group Text\n", ""));
  assert.match(generate().stderr, /Link is exported from registry\/ouro\/components\/ouro\/link\/link\.tsx but has no catalog group\. Add `@group/);
  writeFileSync(link, source.replace(" * @group Text\n", " * @group Typography\n"));
  assert.match(generate().stderr, /Link's @group Typography is not a catalog group/);
});

/** The components whose generated page, in `docs`, has a row for an `error` prop. The rows are the type checker's, so how the prop is written doesn't matter. */
const takingError = (docs) =>
  readdirSync(docs)
    .filter((file) => /^[A-Z].*\.md$/.test(file) && /^\| `error`(?: \(required\))? \|/m.test(readFileSync(join(docs, file), "utf8")))
    .map((file) => file.replace(/\.md$/, ""))
    .sort();

test("every component that takes an error is listed as a field, whose root's mark is tested, or as no field with why", () => {
  assert.deepEqual(takingError(join(root, "docs")), [...errorFields, ...Object.keys(errorNotFields)].sort(), "list it in test/error-fields.ts");
  for (const [name, why] of Object.entries(errorNotFields)) assert.ok(why.length > 10, `${name} says why it is no field`);
});

test("a component that takes an error is found however its props are written, one by one in a file, and a hint isn't a prop", () => {
  const { copy, link, source } = copyOfInputs();
  const component = (name, parameter) => `
/**
 * A made-up component.
 *
 * Use \`Link\` instead when it goes somewhere.
 *
 * @example
 * <${name} />
 * @group Text
 */
export function ${name}(${parameter}) {
  return <p>{String(props)}</p>;
}
`;
  writeFileSync(link, `${source}
interface MadeUpBase { label?: string; error?: string | string[] | undefined }
interface MadeUpExtended extends MadeUpBase { name?: string }
type MadeUpUnion = { mode: "a"; error?: ReactNode } | { mode: "b"; error?: { "Use mode a": never } };
${[
    component("MadeUpInline", "props: { label?: string; error?: string }"),
    component("MadeUpRequired", "props: {\n      error:\n        | string\n        | undefined;\n}"),
    component("MadeUpInherited", "props: MadeUpExtended"),
    component("MadeUpPicked", 'props: Pick<MadeUpBase, "error">'),
    component("MadeUpOmitted", 'props: Omit<MadeUpExtended, "label"> & { size?: number }'),
    component("MadeUpMode", "props: MadeUpUnion"),
    component("MadeUpHint", 'props: { failed?: boolean; error?: { "Use failed": never } }'),
    component("MadeUpDropped", 'props: Omit<MadeUpBase, "error">'),
    component("MadeUpOther", "props: { errorText?: string; onError?: () => void }"),
  ].join("")}`);
  const out = scratchDir("ouro-docs-");
  const result = spawnSync("node", [join(copy, "scripts/gen-docs.mts"), "--out", out], { cwd: copy, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(takingError(join(out, "docs")), [...takingError(join(root, "docs")), "MadeUpInherited", "MadeUpInline", "MadeUpMode", "MadeUpOmitted", "MadeUpPicked", "MadeUpRequired"].sort());
});

test("generating is deterministic and matches the committed files", () => {
  const out = scratchDir("ouro-docs-");
  assert.equal(run("--out", out).status, 0);
  const files = readdirSync(join(out, "docs")).filter((name) => name.endsWith(".md")).sort();
  // docs/guides, docs/platforms and docs/decisions are hand-written; everything else in docs/ is generated, docs/ax too.
  const committed = readdirSync(join(root, "docs"), { withFileTypes: true });
  assert.deepEqual(committed.filter((entry) => entry.isDirectory()).map((entry) => entry.name), ["ax", "decisions", "guides", "platforms"]);
  const ax = readdirSync(join(out, "docs/ax")).sort();
  assert.deepEqual(ax, readdirSync(join(root, "docs/ax")).sort());
  for (const file of ax) assert.equal(readFileSync(join(out, "docs/ax", file), "utf8"), readFileSync(join(root, "docs/ax", file), "utf8"), file);
  assert.deepEqual(files, committed.filter((entry) => entry.isFile()).map((entry) => entry.name).sort());
  for (const file of files) {
    assert.equal(readFileSync(join(out, "docs", file), "utf8"), doc(file), file);
  }
  for (const file of ["README.md", "site/src/docs/catalog.json", "site/src/docs/sources.json", "site/src/docs/pages.json"]) {
    assert.equal(readFileSync(join(out, file), "utf8"), readFileSync(join(root, file), "utf8"), file);
  }
});

test("a guide or platform page's title drops a claim's footnote mark, so the docs menu shows only the page's name (ourostack/ouro-ui#3556)", () => {
  const out = scratchDir("ouro-docs-title-");
  const result = run("--out", out);
  assert.equal(result.status, 0, result.stderr);
  const pages = JSON.parse(readFileSync(join(out, "site/src/docs/pages.json"), "utf8"));
  const browserSupport = pages.find((page) => page.name === "browser-support");
  assert.equal(browserSupport.title, "Browser support");
  for (const page of pages) assert.doesNotMatch(page.title, /\[\^[^\]]+\]/, page.name);
});

test("the Platforms pages are listed under docs/platforms: the index, Apple, the others by name, then the parity matrix, your platform and the contributor guide", () => {
  const out = scratchDir("ouro-docs-platforms-");
  const result = run("--out", out);
  assert.equal(result.status, 0, result.stderr);
  const pages = JSON.parse(readFileSync(join(out, "site/src/docs/pages.json"), "utf8")).filter((page) => page.kind === "platform");
  const files = readdirSync(join(root, "docs/platforms")).filter((file) => file.endsWith(".md"));
  assert.equal(pages.length, files.length, "every Markdown file in docs/platforms has a page");
  assert.deepEqual(pages.slice(0, 2).map((page) => page.name), ["platforms", "platforms/apple"]);
  assert.deepEqual(pages.slice(-3).map((page) => page.name), ["platforms/parity", "platforms/your-platform", "platforms/contributing"]);
  const middle = pages.slice(2, -3).map((page) => page.name);
  assert.deepEqual(middle, [...middle].sort());
  for (const page of pages) {
    assert.equal(page.group, "Platforms");
    assert.equal(page.markdown, page.name === "platforms" ? "docs/platforms/README.md" : `docs/${page.name}.md`);
    assert.ok(page.summary.length > 0, `${page.markdown} has a summary`);
  }
});

test("each mode of a union gets its own heading, so a reader can tell the modes apart", () => {
  for (const file of readdirSync(join(root, "docs")).filter((name) => name.endsWith(".md"))) {
    const modes = doc(file).split("\n## ").find((section) => section.startsWith("Modes\n"));
    if (!modes) continue;
    const headings = [...modes.matchAll(/^### (.+)$/gm)].map(([, heading]) => heading);
    assert.equal(new Set(headings).size, headings.length, `${file} repeats a mode heading: ${headings.join(" | ")}`);
  }
  assert.match(doc("ToggleGroup.md"), /^### Single: `ToggleGroupSingleProps`$/m);
  assert.match(doc("ToggleGroup.md"), /^### Multiple: `ToggleGroupMultipleProps`$/m);
});

test("there is one doc per component, plus parts", () => {
  const files = readdirSync(join(root, "docs")).sort();
  for (const name of ["Button", "ConfirmDialog", "Dialog", "Field", "Fieldset", "Heading", "Link", "OuroProvider", "Sheet", "Text", "TextArea", "TextField", "parts"]) {
    assert.ok(files.includes(`${name}.md`), `docs/${name}.md is missing`);
  }
});

test("a component doc has purpose, import, example, props, and use-instead guidance", () => {
  const button = doc("Button.md");
  assert.match(button, /^# Button\n\nA button, or a link styled as one\./m);
  assert.match(button, /import \{ Button \} from "@\/registry\/ouro\/components\/ouro\/button\/button";/);
  assert.match(button, /## Example\n\n```tsx\n<Button onClick=\{save\} loading=\{saving\}>Save<\/Button>/);
  assert.match(button, /## Use instead when\n\n- Use `Text` with an `<a>` instead when a link sits inside running text\./);
  assert.match(button, /\| Prop \| Type \| Default \| Description \|/);
  assert.match(button, /\| `tone` \| `"primary" \\\| "secondary" \\\| "destructive" \\\| "success" \\\| "warning"` \| `"primary"` \|/);
  assert.match(button, /\| `children` \(required\) \| `ReactNode` \|/);
});

test("props are sorted by name", () => {
  const table = doc("Button.md").split("## Props")[1].split("\n## ")[0];
  const names = [...table.matchAll(/^\| `([^`]+)`/gm)].map((match) => match[1]);
  assert.ok(names.length > 5);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, "en")));
});

test("discriminated unions become modes, each with its own props and exclusions", () => {
  const button = doc("Button.md");
  assert.match(button, /## Modes/);
  assert.match(button, /### Link: `ButtonLinkProps`\n\nA Button with `href`: renders a link that looks like a button\./);
  assert.match(button, /### Button: `ButtonButtonProps`/);
  assert.match(button, /- `disabled`: A link cannot be disabled\./);
  const sheet = doc("Sheet.md");
  assert.match(sheet, /### With trigger: `SheetWithTriggerProps`/);
  assert.match(sheet, /### Controlled: `SheetControlledProps`/);
  assert.match(sheet, /\| `trigger` \(required\) \| `ReactElement` \|/);
  assert.match(sheet, /- `open`: Not with `trigger`\./);
  const text = doc("Text.md");
  assert.match(text, /### With `lines`/);
  assert.match(text, /### With `truncate`/);
});

test("guard props are listed under Don't use, with their redirect", () => {
  const button = doc("Button.md");
  assert.match(button, /## Don't use\n/);
  assert.match(button, /- `isLoading`: Not a prop\. Ouro UI uses `loading`: `<Button loading>`\./);
  assert.doesNotMatch(button.split("## Props")[1].split("\n## ")[0], /isLoading/);
  assert.match(doc("Sheet.md"), /- `onClose`: Not a prop\./);
});

test("the className rule is spelled out where className is accepted", () => {
  const button = doc("Button.md");
  assert.match(button, /## `className` is for layout only/);
  assert.match(button, /`bg-`/);
  const text = doc("Text.md");
  assert.match(text, /use the `align` prop/);
});

test("referenced types are defined in the doc", () => {
  assert.match(doc("Sheet.md"), /### `SheetSnapPoint`[\s\S]*type SheetSnapPoint = number \| `\$\{number\}px` \| `\$\{number\}rem`;/);
});

test("the parts doc shows the required nesting and every part", () => {
  const parts = doc("parts.md");
  assert.match(parts, /import \{\n {2}DialogBackdrop,\n[\s\S]* {2}DialogViewport,\n\} from "@\/registry\/ouro\/components\/ouro\/dialog\/dialog-parts";/);
  assert.match(parts, /import \{\n {2}SheetBackdrop,\n[\s\S]* {2}SheetViewport,\n\} from "@\/registry\/ouro\/components\/ouro\/sheet\/sheet-parts";/);
  for (const internal of ["DialogPopupUnchecked", "SheetPopupUnchecked", "AlertDialogRoot", "SheetFrame"]) {
    assert.doesNotMatch(parts, new RegExp(internal), internal);
  }
  assert.match(parts, /## Sheet parts[\s\S]*### Required nesting\n\n```tsx\n<SheetRoot side="bottom">/);
  assert.match(parts, /## Dialog parts[\s\S]*<DialogRoot>/);
  assert.match(parts, /throws in development/);
  for (const part of ["SheetBackdrop", "SheetClose", "SheetContent", "DialogFooter", "DialogViewport"]) {
    assert.match(parts, new RegExp(`\\| \`${part}\` \\|`), part);
  }
  assert.match(doc("Sheet.md"), /\[parts\.md\]\(parts\.md#sheet-parts\)/);
});

test("the catalog is grouped by job in README", async () => {
  // Checks structure and membership, never which components sit next to each other, so
  // parallel component PRs that add to the same group do not conflict here.
  const { groupOrder, APP_SETUP } = await import("./catalog-groups.mts");
  const readme = readFileSync(join(root, "README.md"), "utf8");
  const catalog = readme.split("<!-- catalog:start -->")[1].split("<!-- catalog:end -->")[0];
  const sections = new Map(
    catalog.split(/^### /m).slice(1).map((chunk) => {
      const [heading, ...lines] = chunk.split("\n");
      return [heading.trim(), lines.filter((line) => line.startsWith("- **")).map((line) => line.slice(4, line.indexOf("**", 4)))];
    }),
  );
  const headings = [...sections.keys()];
  const groups = headings.filter((heading) => groupOrder.includes(heading));
  assert.deepEqual(groups, groupOrder.filter((group) => sections.has(group)), "component groups follow groupOrder");
  assert.ok(headings.indexOf(APP_SETUP) > headings.indexOf(groups.at(-1)), "App setup follows the component groups");
  for (const [heading, names] of sections) {
    assert.ok(names.length > 0, `${heading} lists at least one component`);
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, "en")), `${heading} is alphabetical`);
  }
  const member = (group, name) => assert.ok(sections.get(group)?.includes(name), `${name} is listed under ${group}`);
  member("Actions", "Button");
  member("Text", "Link");
  member("Forms", "TextField");
  member("Overlays", "Sheet");
  assert.match(catalog, /- \*\*Button\*\* — A button, or a link styled as one\./);
});

test("the README's item list has one component and one helper per line, alphabetically, so pull requests that add different ones merge", () => {
  const readme = readFileSync(join(root, "README.md"), "utf8");
  const items = readme.split("<!-- items:start -->")[1].split("<!-- items:end -->")[0].split("\n");
  const list = (heading) => {
    const start = items.findIndex((line) => line.startsWith(heading)) + 1;
    const end = items.findIndex((line, index) => index >= start && !/^`[a-z0-9-]+`,$/.test(line));
    assert.match(items[end], /^`[a-z0-9-]+`\.$/, `${heading} ends with one name and a full stop`);
    return items.slice(start, end + 1).map((line) => line.slice(1, line.indexOf("`", 1)));
  };
  for (const names of [list("Components:"), list("Helpers,")]) {
    assert.ok(names.length > 1);
    assert.deepEqual(names, [...names].sort());
  }
  assert.ok(list("Components:").includes("button"));
  assert.ok(list("Helpers,").includes("lib-cn"));
});

test("generated docs have no timestamps", () => {
  // Example dates in code (Calendar's `value="2026-10-11"`) are not timestamps; prose must have none.
  // Guides are authored separately; a comparison's cohort dates are provenance, not build timestamps.
  const prose = (text) => text.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
  for (const file of readdirSync(join(root, "docs")).filter((name) => name.endsWith(".md"))) {
    assert.doesNotMatch(prose(doc(file)), /\b20\d\d-\d\d-\d\d\b/, file);
  }
  assert.match(prose("Generated 2026-10-11."), /\b20\d\d-\d\d-\d\d\b/);
});

test("Sheet's usage names the import of every part it tells you to use", () => {
  assert.match(doc("Sheet.md"), /`import \{ SheetClose \} from "@\/components\/ouro\/sheet\/sheet-parts"`, with your components alias/);
});

test("a function whose @see is a component's page is documented on that page", () => {
  const catalog = JSON.parse(readFileSync(join(root, "site/src/docs/catalog.json"), "utf8"));
  const pages = Object.fromEntries(catalog.filter((item) => item.functions).map((item) => [item.name, item.functions]));
  assert.deepEqual(pages, { "color-scheme-toggle": ["colorSchemeScript", "useColorScheme"], hero: ["heroPreloadScript"], "install-prompt": ["useInstallPrompt"], link: ["usePrefetchIntent"], "reaction-bar": ["useOptimisticAction"], "share-button": ["canShare", "copyText", "share"], skeleton: ["useLoadingVisible"], timer: ["buzz", "chime", "createChimeContext", "formatDuration", "useTimer"], toaster: ["toast"], "update-surface": ["announceUpdated"] });
  assert.match(doc("toast.md"), /^# toast$/m);
  assert.match(doc("announceUpdated.md"), /^# announceUpdated$/m);
});

test("a parameter or prop table has only the columns it fills, and there is no table without rows", () => {
  // A table column with no cell under its header, or a header row with no rows, is a table screen readers cannot read (axe's th-has-data-cells).
  assert.doesNotMatch(doc("buzz.md"), /## Parameters/);
  assert.match(doc("copyText.md"), /\| Parameter \| Type \|\n\| --- \| --- \|\n\| `text` \| `string` \|\n/);
  assert.match(doc("ChartLegend.md"), /Type: `ChartLegendProps`\.\n\n## Don't use/);
  assert.match(doc("toast.md"), /\| Parameter \| Type \| Default \|\n\| --- \| --- \| --- \|\n\| `message` \| `string` \| {2}\|\n\| `options` \| `ToastOptions` \| `\{\}` \|\n/);
});
