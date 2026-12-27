import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { brief, INDEX_LIMIT, INDEX_PATH, indexLine, kitPages, plainType, usageSection } from "./kit-pages.mts";
import { treeFiles } from "./tree.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const page = (path) => read(`registry/ouro/components/ouro/${path}.usage.md`);
const usage = (extra = {}) => ({
  name: "Box",
  file: "registry/ouro/components/ouro/box/box.tsx",
  group: "Layout",
  purpose: "A box.",
  summary: "A box.",
  usage: [],
  instead: [],
  example: "<Box />",
  props: [],
  modes: [],
  native: [],
  types: [],
  ...extra,
});

test("the index names a page that exists on every line, and stays short enough for one read", () => {
  const index = read(INDEX_PATH);
  const pages = [...index.matchAll(/^- (\S+\.usage\.md): /gm)].map((match) => match[1]);
  assert.ok(pages.length > 100, `${pages.length} pages`);
  assert.equal(new Set(pages).size, pages.length, "a page is listed twice");
  for (const path of pages) assert.ok(existsSync(join(root, posix.join("registry/ouro/components/ouro", path))), `${path} does not exist`);
  assert.equal(pages.length, treeFiles(join(root, "registry")).filter((path) => path.endsWith(".usage.md")).length, "a usage page is missing from the index");
  assert.ok(index.length <= INDEX_LIMIT);
});

test("a usage page gives what a screen needs without the source: import, example, props, modes and the types they name", () => {
  const confirm = page("dialog/confirm-dialog");
  assert.match(confirm, /^# ConfirmDialog\n\nGenerated from the source beside it and installed with it, so the two match\.\n/);
  assert.match(confirm, /import \{ ConfirmDialog \} from "@\/components\/ouro\/dialog\/confirm-dialog";/);
  assert.match(confirm, /^- onConfirm\*: \(\) => void \| Promise<void>\. /m);
  // A layout prop is a prop: Table's text tells the reader to pass one.
  assert.match(page("table/table"), /^- className: string\. Layout/m);
  // An option's unit, and what 0 means.
  assert.match(read("registry/ouro/lib/ouro/toast.usage.md"), /in milliseconds\..*`0` or `Infinity` keeps it.*@default 5000.*\*\/\n {2}duration\?: number/);
  // Text can be drawn with neither of its modes.
  assert.match(page("text/text"), /props of at most one of these/);
  // What a tighter cut dropped, and agents then opened the source for.
  assert.match(confirm, /when it rejects .* the dialog stays open/);
  assert.match(confirm, /When `onConfirm` removes the trigger, point this at what replaces it/);
  // The two ways to open it are apart, so nobody passes both.
  assert.match(confirm, /props of exactly one of these; mixing them is a type error\.\n\nControlled\.[^\n]*\n- onOpenChange\*[^\n]*\n- open\*[^\n]*\n\nWith trigger\.[^\n]*\n- trigger\*/);
  assert.match(page("select/select"), /^type SelectOptions = ReadonlyArray<SelectOption \| SelectOptionGroup>;$/m);
  assert.match(page("text-field/text-field"), /^- required: boolean\. .*never calls `onSubmit`/m);
});

test("no usage page keeps what only this repository reads: its import paths, claim marks or type-error hints", () => {
  for (const path of treeFiles(join(root, "registry")).filter((file) => file.endsWith(".usage.md"))) {
    const text = read(`registry/${path}`);
    assert.doesNotMatch(text, /@\/registry\/|\[\^|@claim/, path);
    assert.doesNotMatch(text, /'[^'\n]*': never/, path);
  }
});

test("a file with several exports has one page, headed and listed by the export it is named after", () => {
  const file = "registry/ouro/lib/ouro/toast.ts";
  const pages = kitPages([usage({ name: "announce", file, summary: "Announces." }), usage({ name: "toast", file, summary: "Shows a toast." })], ["Layout"], "v1.2.3");
  assert.deepEqual([...pages.keys()], ["registry/ouro/lib/ouro/toast.usage.md", INDEX_PATH]);
  assert.match(pages.get("registry/ouro/lib/ouro/toast.usage.md"), /^# toast\n[\s\S]*\n# announce\n/);
  assert.match(pages.get(INDEX_PATH), /\n- \.\.\/\.\.\/lib\/ouro\/toast\.usage\.md: Shows a toast\n/);
  assert.match(pages.get(INDEX_PATH), /ourostack\/ouro-ui\/confirm-dialog#v1\.2\.3/);
});

test("an index too long for one read fails, with the fix", () => {
  const many = Array.from({ length: 400 }, (_, at) => usage({ file: `registry/ouro/components/ouro/box/box-${at}.tsx`, summary: `${"A long summary ".repeat(8)}.` }));
  assert.throws(() => kitPages(many, ["Layout"], "v1.2.3"), /over 28000.*Shorten/s);
});

test("a usage section skips a paragraph that only introduces a list, and shows what a mode and a function take", () => {
  const section = usageSection(usage({ usage: ["Not here:", "- Numbers: `NumberField`.", "Put it in a row."], native: ["InputHTMLAttributes"], parts: "registry/ouro/components/ouro/box/box-parts.tsx" }));
  assert.doesNotMatch(section, /Not here|Numbers/);
  assert.match(section, /\n\nPut it in a row\.\n\n/);
  assert.match(section, /`value`, `defaultValue` and `onChange`\.\n\nFor a layout these props can't express, see the parts in `box-parts\.tsx`\.$/);
  const call = usageSection(usage({ name: "ping", props: [{ name: "{\n  to,\n}", required: true, type: "{ /** Where. */ to: string }", default: undefined, description: "" }], returns: "void" }));
  assert.match(call, /Parameters \(\* is required\):\n- \{ to, \}\*: \{ \/\*\* Where\. \*\/ to: string \}\n\nReturns `void`\.$/);
  const modes = usageSection(usage({ modes: [{ label: "Link", description: "", props: [{ name: "href", required: true, type: "string", default: undefined, description: "Where it goes." }] }] }));
  assert.match(modes, /The props of exactly one of these; mixing them is a type error\.\n\nLink:\n- href\*: string\. Where it goes\.$/);
});

test("a long page cuts its props' descriptions to their first sentences, and a short one keeps them", () => {
  const prop = (name) => ({ name, required: false, type: "string", default: undefined, description: `First. ${"More words here. ".repeat(20)}Last.` });
  assert.match(usageSection(usage({ props: [prop("a")] })), /Last\.$/);
  const long = usageSection(usage({ props: Array.from({ length: 30 }, (_, at) => prop(`p${at}`)) }));
  assert.doesNotMatch(long, /Last\./);
  assert.match(long, /^- p29: string\. First\. More words here\./m);
});

test("brief keeps whole sentences up to the limit, and indexLine cuts at an aside only when enough is left", () => {
  assert.equal(brief("One `a. B` here. Two here. Three here.", 27), "One `a. B` here. Two here.");
  assert.equal(brief("A first sentence longer than the limit. Two.", 5), "A first sentence longer than the limit.");
  assert.equal(indexLine("A form that validates with the browser: pass `errors`."), "A form that validates with the browser");
  assert.equal(indexLine("A date (and time) in the reader's own zone."), "A date (and time) in the reader's own zone");
});

test("a mode whose label joins many props lists them with commas", () => {
  const prop = (name) => ({ name, required: true, type: "string", default: undefined, description: "" });
  assert.match(usageSection(usage({ modes: [{ label: "With a and b and c and d", description: "", props: [prop("a")] }] })), /\n\nWith a, b, c, d:\n- a\*/);
});

test("plainType shortens JSDoc to a line, drops the members that only name a fix with theirs, and keeps the rest", () => {
  assert.equal(
    plainType(`export interface Options {\n  /** The color. */\n  tone?: "a" | (string & { 'error is "a"': never }) | undefined;\n  title?: { 'Use "x"': never };\n  /** Not a prop. */\n  size?: { 'Use tone': never } | undefined;\n  /**\n   * How long,\n   * in ms.\n   * @default 5\n   */\n  wait?: number;\n  href?: never;\n}`),
    `interface Options {\n  /** The color. */\n  tone?: "a" | undefined;\n  /** How long, in ms. @default 5 */\n  wait?: number;\n  href?: never;\n}`,
  );
});
