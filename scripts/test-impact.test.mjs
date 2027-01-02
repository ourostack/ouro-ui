import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { classify } from "./ci-paths.mjs";
import { storyFileSelected } from "../test/story-selection.ts";
import { browserShards, conformanceShards, decideReducedRun, e2eArgs, installShards, runBrowserShard, storyFolders, testImpact, vitestArgs } from "./test-impact.mjs";
import { treeFiles } from "./tree.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const components = "registry/ouro/components/ouro";

/**
 * A repository of component folders: checklist's runtime imports checkbox, form's story renders a
 * checklist, radio's test a checkbox, field's test a radio, and slider imports none of them.
 */
function fixture() {
  mkdirSync(join(root, ".tmp"), { recursive: true });
  const dir = mkdtempSync(join(root, ".tmp/test-impact-"));
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  write(`${components}/checkbox/component.json`, JSON.stringify({ order: 1, components: ["checkbox", "checkbox-group"] }));
  write(`${components}/checkbox/checkbox-styles.ts`, 'import { cn } from "@/registry/ouro/lib/ouro/cn";\nexport const box = cn("size-4");\n');
  // lib/: cn loads tones at run time and kind only for a type; the checkbox test's act is the test kit; nothing loads toast.
  write("registry/ouro/lib/ouro/cn.ts", 'import { tone } from "./tones";\nimport type { Kind } from "./kind";\nexport const cn = (name: Kind) => tone + name;\n');
  write("registry/ouro/lib/ouro/cn.test.ts", 'import { cn } from "./cn";\nexport const used = cn;\n');
  write("registry/ouro/lib/ouro/tones.ts", 'export const tone = "";\n');
  write("registry/ouro/lib/ouro/kind.ts", "export type Kind = string;\n");
  write("registry/ouro/lib/ouro/toast.ts", "export const toast = 1;\n");
  write("registry/ouro/lib/ouro/testing/act.ts", "export const act = 1;\n");
  write(`${components}/checkbox/checkbox.test.tsx`, 'import { act } from "@/registry/ouro/lib/ouro/testing/act";\nexport const used = act;\n');
  write(`${components}/checkbox/checkbox.tsx`, 'import { box } from "./checkbox-styles";\nexport const Checkbox = () => box;\n');
  write(`${components}/checkbox/checkbox-group.tsx`, 'import { Checkbox } from "./checkbox";\nexport const CheckboxGroup = Checkbox;\n');
  write(`${components}/checklist/component.json`, JSON.stringify({ order: 2, components: ["checklist"] }));
  write(`${components}/checklist/checklist.tsx`, 'import { Checkbox } from "@/registry/ouro/components/ouro/checkbox/checkbox";\nexport const Checklist = Checkbox;\n');
  write(`${components}/form/component.json`, JSON.stringify({ order: 3, components: ["form"] }));
  write(`${components}/form/form.stories.tsx`, 'import { Checklist } from "../checklist/checklist";\nexport default { title: "Forms/Form", component: Checklist };\n');
  write(`${components}/slider/component.json`, JSON.stringify({ order: 4, components: ["slider"] }));
  write(`${components}/slider/slider.tsx`, '// import { Checkbox } from "../checkbox/checkbox";\nimport { cn } from "@/registry/ouro/lib/ouro/cn";\nexport const Slider = cn;\n');
  // radio's test renders a checkbox; field's test renders a radio, whose runtime never imports checkbox.
  write(`${components}/radio/component.json`, JSON.stringify({ order: 5, components: ["radio"] }));
  write(`${components}/radio/radio.test.tsx`, 'import { Checkbox } from "@/registry/ouro/components/ouro/checkbox/checkbox";\nexport const used = Checkbox;\n');
  write(`${components}/radio/radio.tsx`, "export const Radio = 1;\n");
  write(`${components}/field/component.json`, JSON.stringify({ order: 6, components: ["field"] }));
  write(`${components}/field/field.test.tsx`, 'import { Radio } from "../radio/radio";\nexport const used = Radio;\n');
  write("site/src/docs/demos/checklist.demo.tsx", 'import { Checklist } from "@/registry/ouro/components/ouro/checklist/checklist";\nimport { Icon } from "../../components/icons";\nimport { wait } from "./wait";\nexport default [Checklist, Icon, wait];\n');
  // Files the demos load (and so the text-size scan renders), and a site page they do not.
  write("site/src/docs/demos/wait.ts", "export const wait = 1;\n");
  write("site/src/components/icons.tsx", 'import type { JSX } from "react";\nexport const Icon = (): JSX.Element | null => null;\n');
  write("site/src/pages/home.tsx", 'import { Icon } from "../components/icons";\nexport default Icon;\n');
  // toggle's own code imports nothing, but its docs demo renders a checkbox.
  write(`${components}/toggle/component.json`, JSON.stringify({ order: 7, components: ["toggle"] }));
  write(`${components}/toggle/toggle.tsx`, "export const Toggle = 1;\n");
  write("site/src/docs/demos/toggle.demo.tsx", 'import { Checkbox } from "@/registry/ouro/components/ouro/checkbox/checkbox";\nexport default Checkbox;\n');
  write("registry/ouro/e2e/ouro/checklist.spec.ts", 'import { test } from "../ouro-fixtures";\ntest("x", () => {});\n');
  return dir;
}

test("a change to checkbox-styles.ts selects checkbox, its siblings and every component that imports them, and not slider", () => {
  const impact = testImpact([`${components}/checkbox/checkbox-styles.ts`], fixture());
  assert.equal(impact.full, false);
  // An import through a component's runtime carries on to its importers; one from a test or story stops there.
  assert.deepEqual(impact.components, ["checkbox", "checkbox-group", "checklist", "form", "radio", "toggle"]);
  assert.ok(!impact.components.includes("slider"));
  assert.ok(impact.reasons.some((reason) => reason.startsWith(`${components}/checkbox/checkbox-styles.ts: `)));
  assert.ok(impact.reasons.some((reason) => /checklist: imports checkbox/.test(reason)), impact.reasons.join("\n"));
});

test("a change to checkbox's type test plans no component's tests or stories: only tsc reads it, in pnpm typecheck on every run", () => {
  const impact = testImpact([`${components}/checkbox/checkbox.test-d.ts`], fixture());
  assert.equal(impact.full, false);
  assert.deepEqual(impact.components, []);
  assert.deepEqual(impact.rendered, []);
  assert.deepEqual(impact.reasons, [`${components}/checkbox/checkbox.test-d.ts: a type test, which only tsc reads (pnpm typecheck, on every run), no component's tests`]);
});

test("a change to checkbox's tests runs checkbox's tests, and renders no story: no component's code changed, so its importers' tests and stories stay out", () => {
  const impact = testImpact([`${components}/checkbox/checkbox.test.tsx`], fixture());
  assert.equal(impact.full, false);
  assert.deepEqual(impact.components, ["checkbox", "checkbox-group"]);
  assert.deepEqual(impact.rendered, []);
  assert.deepEqual(impact.reasons, [`${components}/checkbox/checkbox.test.tsx: a test in the checkbox folder (checkbox, checkbox-group), which runs that folder's tests and renders no story`]);
});

test("a change to checkbox's code and its tests together still renders checkbox and its importers", () => {
  const impact = testImpact([`${components}/checkbox/checkbox.test.tsx`, `${components}/checkbox/checkbox.tsx`], fixture());
  assert.deepEqual(impact.components, ["checkbox", "checkbox-group", "checklist", "form", "radio", "toggle"]);
  assert.deepEqual(impact.rendered, impact.components);
});

test("a change to radio's tests and checkbox's code runs both folders' tests, and renders only what checkbox's code reaches", () => {
  const impact = testImpact([`${components}/radio/radio.test.tsx`, `${components}/checkbox/checkbox-styles.ts`], fixture());
  assert.deepEqual(impact.components, ["checkbox", "checkbox-group", "checklist", "form", "radio", "toggle"]);
  assert.deepEqual(impact.rendered, ["checkbox", "checkbox-group", "checklist", "form", "radio", "toggle"]);
  const tests = testImpact([`${components}/field/field.test.tsx`, `${components}/checkbox/checkbox-styles.ts`], fixture());
  assert.ok(tests.components.includes("field") && !tests.rendered.includes("field"), JSON.stringify(tests));
});

test("in this repository, a change to button.test-d.ts alone plans no conformance or story work, for button or any component that imports it", () => {
  const impact = testImpact([`${components}/button/button.test-d.ts`]);
  assert.equal(impact.full, false);
  assert.deepEqual(impact.components, []);
  assert.deepEqual(impact.rendered, []);
  assert.equal(storyFolders(impact.rendered), "");
});

test("in this repository, a change to button.test.tsx alone runs button's tests and renders no story, for button or the components that import it", () => {
  const impact = testImpact([`${components}/button/button.test.tsx`]);
  assert.equal(impact.full, false);
  assert.deepEqual(impact.components, ["button"]);
  assert.deepEqual(impact.rendered, []);
});

test("a full run renders every component", () => {
  const impact = testImpact(["package.json"], fixture());
  assert.deepEqual(impact.rendered, impact.components);
});

test("in this repository, a change to checkbox-styles.ts selects checkbox and checkbox-group, and not slider", () => {
  const impact = testImpact([`${components}/checkbox/checkbox-styles.ts`]);
  assert.equal(impact.full, false);
  assert.ok(impact.components.includes("checkbox") && impact.components.includes("checkbox-group"), impact.components.join());
  assert.ok(!impact.components.includes("slider"));
});

test("a component's own end-to-end spec selects that component", () => {
  const impact = testImpact(["registry/ouro/e2e/ouro/checklist.spec.ts"], fixture());
  assert.deepEqual(impact, { full: false, reasons: ["registry/ouro/e2e/ouro/checklist.spec.ts: checklist's end-to-end spec", "form: its tests, stories or docs demo import checklist"], components: ["checklist", "form"], rendered: ["checklist", "form"] });
});

for (const [path, reason] of [
  ["registry/ouro/theme/ouro-base.css", /the theme/],
  ["registry/ouro/lib/ouro/cn.ts", /shared helper/],
  ["scripts/registry.mts", /generator or check/],
  ["test/stories.tsx", /shared test setup/],
  ["vitest.config.ts", /Vitest configuration/],
  ["vitest.workspace.config.mts", /Vitest configuration/],
  ["package.json", /dependencies/],
  ["pnpm-lock.yaml", /dependencies/],
  [".github/workflows/ci.yml", /workflow/],
  ["registry/ouro/e2e/ouro/story.ts", /shared end-to-end/],
  ["stories/reference/sheet-feel.stories.tsx", /not mapped/],
  ["app.css", /not mapped/],
  [`${components}/gone/gone.tsx`, /no component\.json/],
]) {
  test(`${path} runs everything, with the reason`, () => {
    const impact = testImpact(["README.md", path], fixture());
    assert.equal(impact.full, true);
    assert.ok(impact.reasons.some((line) => line.startsWith(`${path}: `) && reason.test(line)), impact.reasons.join("\n"));
    assert.deepEqual(impact.components, ["checkbox", "checkbox-group", "checklist", "field", "form", "radio", "slider", "toggle"]);
  });
}

test("a new component's agent snippets and server section, named after it, keep its pull request a reduced run", () => {
  const dir = fixture();
  const added = [
    `${components}/checklist/checklist.tsx`,
    "scripts/fixtures/agent-types/checklist.cases.ts",
    "scripts/fixtures/agent-types/checklist.snippets.tsx",
    "test/install-fixture-next/src/app/sections/checklist.tsx",
  ];
  const impact = testImpact(added, dir);
  assert.equal(impact.full, false, impact.reasons.join("\n"));
  assert.deepEqual(impact.components, ["checklist", "form"]);
  assert.ok(impact.reasons.includes("scripts/fixtures/agent-types/checklist.cases.ts: checklist's agent snippets, which run its folder's tests and render no story"), impact.reasons.join("\n"));
  assert.ok(impact.reasons.includes("test/install-fixture-next/src/app/sections/checklist.tsx: checklist's server section, which the install jobs check in full on every run, no component's tests"), impact.reasons.join("\n"));
  // Alone, the snippets run their component's tests and render no story; the section selects nothing.
  assert.deepEqual(testImpact(["scripts/fixtures/agent-types/checkbox-group.snippets.tsx"], dir), {
    full: false,
    reasons: ["scripts/fixtures/agent-types/checkbox-group.snippets.tsx: checkbox-group's agent snippets, which run its folder's tests and render no story"],
    components: ["checkbox", "checkbox-group"],
    rendered: [],
  });
  assert.deepEqual(testImpact(["test/install-fixture-next/src/app/sections/slider.tsx"], dir).components, []);
  // A file named after no component, or the shared helpers beside them, still runs everything.
  for (const path of ["scripts/fixtures/agent-types/nobody.cases.ts", "scripts/fixtures/agent-types/shared.ts", "test/install-fixture-next/src/app/sections/nobody.tsx", "test/install-fixture-next/src/app/page.tsx"]) {
    assert.equal(testImpact([path], dir).full, true, path);
  }
});

test("no changed file at all runs everything", () => {
  assert.deepEqual(testImpact([], fixture()).full, true);
});

test("docs, change fragments, generated files, the site and Ouro Feel affect no component's tests", () => {
  const impact = testImpact(["README.md", "docs/Checkbox.md", "changes/checkbox.md", "ceiling-raises/5905-site-menu.md", "registry.json", "site/src/docs/catalog.json", "site/public/llms.txt", "UPGRADING.md", "feel/probe/probe.ts"], fixture());
  assert.ok(impact.reasons.some((reason) => reason.startsWith("site/src/docs/catalog.json: the site")));
  assert.ok(impact.reasons.includes("feel/probe/probe.ts: Ouro Feel, which its own workflow runs (feel.yml), no component's tests"));
  assert.equal(impact.full, false);
  assert.deepEqual(impact.components, []);
  assert.equal(impact.reasons.length, 9);
});

test("the reduced Vitest run keeps every project, measures coverage over the selected folders and the lib/ files they load, and filters the stories", () => {
  const dir = fixture();
  const args = vitestArgs(["checkbox-group", "checklist"], dir);
  for (const project of ["ouro-chromium", "ouro-webkit", "ouro-touch", "site"]) assert.ok(args.includes(`--project=${project}`), project);
  assert.ok(args.includes("--coverage"));
  // lib/ files load at run time through checkbox-styles (cn) and through cn (tones); not kind (a type), toast (unloaded) or the test kit.
  assert.deepEqual(args.filter((arg) => arg.startsWith("--coverage.include=")), [`--coverage.include=${components}/checkbox/**/*.{ts,tsx}`, `--coverage.include=${components}/checklist/**/*.{ts,tsx}`, "--coverage.include=registry/ouro/lib/ouro/cn.ts", "--coverage.include=registry/ouro/lib/ouro/tones.ts"]);
  // Those lib/ files' own tests, the shared suites in test/ and the site's tests run too, so every project writes its partition.
  assert.deepEqual(args.filter((arg) => !arg.startsWith("--")), [`${components}/checkbox/`, `${components}/checklist/`, "registry/ouro/lib/ouro/cn.", "test/", "site/"]);
  assert.equal(storyFolders(["checkbox-group", "checklist"], dir), "checkbox,checklist");
});

test("a folder the selected components import is measured and tested too: checklist brings checkbox, and not slider", () => {
  const args = vitestArgs(["checklist"], fixture());
  assert.ok(args.includes(`--coverage.include=${components}/checkbox/**/*.{ts,tsx}`) && args.includes(`${components}/checkbox/`), args.join(" "));
  assert.ok(!args.some((arg) => arg.includes("/slider/")));
  // Its stories stay out: only the selected folders' stories are scanned.
  assert.equal(storyFolders(["checklist"], fixture()), "checklist");
});

test("a folder only the selected components' tests or stories import is measured and tested too, one step out: field's test brings radio, and not radio's checkbox", () => {
  const args = vitestArgs(["field"], fixture());
  assert.ok(args.includes(`--coverage.include=${components}/radio/**/*.{ts,tsx}`) && args.includes(`${components}/radio/`), args.join(" "));
  // radio is reached by field's test, not changed: what radio's own test imports stays out.
  assert.ok(!args.some((arg) => arg.includes("/checkbox/")), args.join(" "));
  // form's story renders checklist, whose code renders checkbox: both are measured, with the lib/ files checkbox loads.
  const form = vitestArgs(["form"], fixture());
  for (const folder of ["checklist", "checkbox"]) assert.ok(form.includes(`--coverage.include=${components}/${folder}/**/*.{ts,tsx}`), `${folder}: ${form.join(" ")}`);
  assert.ok(form.includes("--coverage.include=registry/ouro/lib/ouro/cn.ts"), form.join(" "));
});

test("in this repository, a change to radio-group's tests measures form, which only radio-group's tests reach in places", () => {
  const impact = testImpact([`${components}/radio-group/radio-group.test.tsx`]);
  assert.equal(impact.full, false);
  const args = vitestArgs(impact.components);
  assert.ok(args.includes(`--coverage.include=${components}/form/**/*.{ts,tsx}`) && args.includes(`${components}/form/`), args.join(" "));
});

test("in this repository, a change to dialog's tests measures button, sheet and the lib/ files they load too, so a branch only dialog's tests reached cannot drop out", () => {
  const impact = testImpact([`${components}/dialog/dialog.test.tsx`]);
  assert.equal(impact.full, false);
  assert.ok(impact.components.includes("dialog"));
  const args = vitestArgs(impact.components);
  for (const folder of ["dialog", "button", "sheet"]) {
    assert.ok(args.includes(`--coverage.include=${components}/${folder}/**/*.{ts,tsx}`), folder);
    assert.ok(args.includes(`${components}/${folder}/`), folder);
  }
  // confirm-dialog loads tones and button loads appearance-hints; nothing in dialog's reach loads toast or the test kit.
  for (const file of ["tones.ts", "appearance-hints.ts", "cn.ts"]) assert.ok(args.includes(`--coverage.include=registry/ouro/lib/ouro/${file}`), file);
  assert.ok(args.includes("registry/ouro/lib/ouro/appearance-hints."));
  assert.ok(!args.some((arg) => /lib\/ouro\/(toast\.ts|testing\/)/.test(arg)), args.join(" "));
});

test("a docs demo selects its component; the site's stylesheet, which the text-size scan reads, runs everything", () => {
  const dir = fixture();
  assert.deepEqual(testImpact(["site/src/docs/demos/checklist.demo.tsx"], dir), { full: false, reasons: ["site/src/docs/demos/checklist.demo.tsx: checklist's docs demo", "form: its tests, stories or docs demo import checklist"], components: ["checklist", "form"], rendered: ["checklist", "form"] });
  const css = testImpact(["site/src/styles.css"], dir);
  assert.equal(css.full, true);
  assert.match(css.reasons[0], /^site\/src\/styles\.css: the site's stylesheet, which the text-size scan reads/);
  assert.equal(testImpact(["site/src/docs/demos/nobody.demo.tsx"], dir).full, true);
  // What the demos load renders in the scan too; the rest of the site is the site project's.
  for (const path of ["site/src/docs/demos/wait.ts", "site/src/components/icons.tsx"]) {
    const loaded = testImpact([path], dir);
    assert.equal(loaded.full, true, path);
    assert.match(loaded.reasons[0], new RegExp(`^${path.replaceAll(".", "\\.")}: loaded by the docs demos the text-size scan renders, so everything runs$`));
  }
  assert.equal(testImpact(["site/src/pages/home.tsx"], dir).full, false);
  // A demo is its component's: a change to a component it renders selects it, one step out, as a story would.
  const toggle = testImpact([`${components}/checkbox/checkbox.tsx`], dir);
  assert.ok(toggle.components.includes("toggle"), toggle.components.join());
  assert.ok(toggle.reasons.includes("toggle: its tests, stories or docs demo import checkbox"), toggle.reasons.join("\n"));
  // Every demo in this repository is named after a component, so none forces a full run. Passing all
  // demos together builds the import graph once and still sets full = true if any single demo is unmapped.
  assert.equal(testImpact(["site/src/docs/demos/checklist.demo.tsx", "site/src/docs/demos/nobody.demo.tsx"], dir).full, true);
  const demos = treeFiles(join(root, "site/src/docs/demos")).filter((file) => file.endsWith(".demo.tsx"));
  assert.ok(demos.length > 0);
  const allDemos = testImpact(demos.map((file) => `site/src/docs/demos/${file}`));
  assert.equal(allDemos.full, false, allDemos.reasons.filter((reason) => reason.includes("everything runs")).join("\n"));
  for (const file of demos) {
    const stem = file.replace(/\.demo\.tsx$/, "").replace(/^.*\//, "");
    assert.ok(allDemos.reasons.includes(`site/src/docs/demos/${file}: ${stem}'s docs demo`), file);
  }
});

test("the reference stories (stories/), which no folder owns, are scanned on every reduced run", () => {
  // Their components are the shared ones (sheet-feel renders Button and Sheet); a change to them runs everything.
  const selected = new Set(["checkbox"]);
  assert.equal(storyFileSelected("../stories/reference/sheet-feel.stories.tsx", selected), true);
  assert.equal(storyFileSelected("../stories/reference/sheet-feel.stories.tsx", new Set()), true);
  assert.equal(storyFileSelected("../registry/ouro/components/ouro/checkbox/checkbox.stories.tsx", selected), true);
  assert.equal(storyFileSelected("../registry/ouro/components/ouro/sheet/sheet.stories.tsx", selected), false);
  assert.equal(storyFileSelected("../registry/ouro/components/ouro/sheet/sheet.stories.tsx", null), true);
  assert.equal(testImpact(["stories/reference/sheet-feel.stories.tsx"]).full, true);
});

test("with no component selected, the reduced Vitest run measures no coverage and still runs every project", () => {
  const args = vitestArgs([], fixture());
  assert.ok(!args.some((arg) => arg.startsWith("--coverage")));
  assert.deepEqual(args.filter((arg) => !arg.startsWith("--")), ["test/", "site/"]);
  assert.equal(args.filter((arg) => arg.startsWith("--project=")).length, 4);
});

test("each project in the reduced run has test files in test/ or site/, so none goes missing from the motion evidence", () => {
  const files = (dir) => treeFiles(join(root, dir));
  const shared = files("test").filter((file) => !file.startsWith("themes") && !file.includes("install-fixture") && !file.includes("form-answer"));
  assert.ok(shared.some((file) => /(?<!\.touch|\.visual)\.test\.tsx?$/.test(file)), "ouro-chromium and ouro-webkit");
  assert.ok(shared.some((file) => /\.touch\.test\.tsx?$/.test(file)), "ouro-touch");
  assert.ok(files("site").some((file) => /\.test\.tsx?$/.test(file) && !file.startsWith("e2e")), "site");
});

test("the reduced end-to-end run takes the selected components' specs and the site's", () => {
  const args = e2eArgs(["checkbox", "checklist"], fixture());
  assert.deepEqual(args, ["registry/ouro/e2e/ouro/checklist.spec.ts", "site/e2e/"]);
  assert.deepEqual(e2eArgs([], fixture()), ["site/e2e/"]);
  // In this repository, every component the plan can name has a spec file there or none.
  for (const arg of e2eArgs(["checkbox", "dialog"])) assert.ok(existsSync(join(root, arg)), arg);
});

test("a reduced shard runs its share of the selected tests, with the selected stories", async () => {
  const calls = [];
  const status = await runBrowserShard(["checkbox"], "2/6", {
    root: fixture(),
    spawn: async (command, args, env) => {
      calls.push([command, ...args, env.OURO_STORIES].join(" "));
      return { status: 3 };
    },
    log: () => {},
  });
  assert.equal(status, 3);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /^pnpm exec vitest run --project=ouro-chromium .*--coverage .*registry\/ouro\/components\/ouro\/checkbox\/ .*test\/ site\/ --shard=2\/6 checkbox$/);
});

test("the reduced run stands when the shards' merged coverage reaches 100%, and sends the full suite to the fallback shards only when it falls short", async () => {
  const run = async (results, components = ["checkbox"]) => {
    const calls = [];
    const outputs = [];
    const status = await decideReducedRun(components, "/cov", 6, {
      root: fixture(),
      spawn: async (command, args, env) => {
        calls.push([command, ...args, env.OURO_STORIES ?? "(every story)"].join(" "));
        return results.shift();
      },
      output: (line) => outputs.push(line),
      log: () => {},
    });
    return { status, calls, outputs };
  };
  const covered = await run([{ status: 0 }]);
  assert.equal(covered.status, 0);
  assert.deepEqual(covered.calls.map((call) => call.split(" ").slice(0, 5).join(" ")), ["node scripts/coverage-merge.mjs /cov --shards 6"]);
  assert.deepEqual(covered.outputs, ["reduced=true", "stems=checkbox,checkbox-group", "fallback=false"]);

  // Short: the job passes and says so, and the browser-fallback shards run the full suite, which the ci job then holds to 100%.
  const short = await run([{ status: 1 }]);
  assert.equal(short.status, 0);
  assert.equal(short.calls.length, 1);
  assert.deepEqual(short.outputs, ["reduced=false", "stems=", "fallback=true"]);

  // A shard's coverage missing is no question for the full suite: the run fails.
  const missing = await run([{ status: 3 }]);
  assert.equal(missing.status, 3);
  assert.equal(missing.calls.length, 1);
  assert.deepEqual(missing.outputs, []);

  // No component selected: nothing was measured, so there is no coverage to merge.
  const none = await run([], []);
  assert.equal(none.status, 0);
  assert.deepEqual(none.calls, []);
  assert.deepEqual(none.outputs, ["reduced=true", "stems=", "fallback=false"]);
});

test("a change to a CI helper, a Node script test, another workflow or a baseline selects no component, and a shared suite or test kit still runs everything", () => {
  for (const path of ["scripts/main-green.mjs", "scripts/workflows.test.mjs", ".github/workflows/release.yml", "test/__screenshots__/a/b-linux.png", "scripts/fixtures/interactive-components.json"]) {
    assert.equal(testImpact([path], fixture()).full, false, path);
  }
  for (const path of ["scripts/gen-docs.mts", "test/first-frame.test.tsx", "test/stories.tsx", ".github/workflows/ci.yml"]) {
    assert.equal(testImpact([path], fixture()).full, true, path);
  }
});

test("the Ouro check waivers file selects no component, while the check action and the workflow that runs it still run everything", () => {
  assert.equal(testImpact([".github/ouro-check.json"], fixture()).full, false);
  for (const path of [".github/actions/check/action.yml", ".github/workflows/ci.yml"]) {
    assert.equal(testImpact([path], fixture()).full, true, path);
  }
});

test("in this repository, a reduced run checks conformance on one shard for a few components' stories and on three for most of them", () => {
  assert.equal(conformanceShards(testImpact([`${components}/slider/slider.tsx`]).rendered), "[1]");
  // Nearly every story renders a Button, so a change to it selects most stories: one shard took 17.6 minutes (#2774).
  const button = testImpact([`${components}/button/button.tsx`]);
  assert.equal(button.full, false);
  assert.equal(conformanceShards(button.rendered), "[1,2,3]");
});

test("in this repository, a reduced run plans twelve browser shards for a few components' stories and twenty-two for most of them", () => {
  const slider = browserShards(testImpact([`${components}/slider/slider.tsx`]).rendered);
  assert.equal(slider.count, 12);
  assert.deepEqual(JSON.parse(slider.list), Array.from({ length: 12 }, (_, index) => index + 1));
  const button = browserShards(testImpact([`${components}/button/button.tsx`]).rendered);
  assert.equal(button.count, 22);
  assert.equal(JSON.parse(button.list).length, 22);
});

test("a test file that renders no story and that no other file imports, and the evidence folder, keep a pull request a reduced run", () => {
  for (const path of ["test/field-contract.test.tsx", "test/check-known.test.ts", "test/stock-theme.test.tsx", "evidence/4351-scroll-publication.json"]) {
    const impact = testImpact([path]);
    assert.equal(impact.full, false, path);
    assert.deepEqual(impact.components, [], path);
  }
});

test("a test file that renders the stories, or that another file imports, still runs everything", () => {
  for (const path of ["test/stories.test.tsx", "test/controls.test.tsx", "test/mount-reads.test.tsx", "test/check-story.ts", "test/themes/nova-dark.test.ts", "test/conformance/rtl.test.tsx"]) {
    assert.equal(testImpact([path]).full, true, path);
  }
});

test("no test file a rule narrows renders a story or is imported by another file, so its change cannot reach a dependent", () => {
  const tracked = spawnSync("git", ["ls-files"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).stdout.split("\n").filter(Boolean);
  const narrowed = tracked.filter((path) => /^test\/[^/]+\.test\.tsx?$/.test(path) && classify(path)?.scope === "scoped");
  assert.ok(narrowed.length > 20);
  const readable = tracked.filter((path) => /\.(tsx?|mts|mjs|json|ya?ml)$/.test(path) && !path.startsWith("docs/"));
  const harness = /story-selection|\/slice|ouroStories|renderStory|import\.meta\.glob|control-suite|theme-fixtures|check-story|check-sweep|\/stories["']/;
  const sources = new Map(readable.map((path) => [path, readFileSync(join(root, path), "utf8")]));
  for (const path of narrowed) {
    assert.equal(harness.test(sources.get(path)), false, `${path} renders the stories: leave it out of the narrowed rule in scripts/ci-paths.mjs`);
    const stem = path.replace(/^test\//, "").replace(/\.tsx?$/, "");
    const importers = [...sources].filter(([other, text]) => other !== path && text.includes(`${stem}"`) && /import|from|require/.test(text)).map(([other]) => other);
    assert.deepEqual(importers, [], `${path} is imported: leave it out of the narrowed rule in scripts/ci-paths.mjs`);
  }
});

test("installShards plans one shard for no components and never more than a full run's thirteen", () => {
  assert.deepEqual(installShards([]), { count: 1, list: "[1]" });
  const button = installShards(["button"]);
  assert.ok(button.count >= 1 && button.count <= 13);
  assert.equal(button.list, JSON.stringify(Array.from({ length: button.count }, (_, index) => index + 1)));
  const all = installShards(readdirSync(join(root, components), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name));
  assert.equal(all.count, 13);
});

test("a narrow lib/ouro/ helper selects only the components that import it directly or through another lib helper, and its unit test renders no story", () => {
  const dir = fixture();
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  write("registry/ouro/lib/ouro/narrow-leaf.ts", "export const leaf = 1;\n");
  write("registry/ouro/lib/ouro/narrow-leaf.test.ts", 'import { leaf } from "./narrow-leaf";\nexport const tested = leaf;\n');
  write("registry/ouro/lib/ouro/narrow-mid.ts", 'import { leaf } from "./narrow-leaf";\nexport const mid = leaf;\n');
  write(`${components}/slider/slider.tsx`, 'import { mid } from "@/registry/ouro/lib/ouro/narrow-mid";\nexport const Slider = mid;\n');

  const runtime = testImpact(["registry/ouro/lib/ouro/narrow-leaf.ts"], dir);
  assert.equal(runtime.full, false, runtime.reasons.join("\n"));
  assert.deepEqual(runtime.components, ["slider"]);
  assert.deepEqual(runtime.rendered, ["slider"]);
  // vitestArgs runs narrow-leaf's own test and measures its coverage through slider.
  const args = vitestArgs(runtime.components, dir);
  assert.ok(args.includes("--coverage.include=registry/ouro/lib/ouro/narrow-leaf.ts"), args.join(" "));
  assert.ok(args.includes("registry/ouro/lib/ouro/narrow-leaf."), args.join(" "));

  const unit = testImpact(["registry/ouro/lib/ouro/narrow-leaf.test.ts"], dir);
  assert.equal(unit.full, false, unit.reasons.join("\n"));
  assert.deepEqual(unit.components, ["slider"]);
  assert.deepEqual(unit.rendered, []);

  const typeOnly = testImpact(["registry/ouro/lib/ouro/narrow-leaf.test-d.ts"], dir);
  assert.equal(typeOnly.full, false);
  assert.deepEqual(typeOnly.components, []);
  assert.deepEqual(typeOnly.rendered, []);
});

test("universal, broadly imported, unreferenced, test-harness, removed or non-source lib/ouro/ files fail closed to a full run", () => {
  const dir = fixture();
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  write("registry/ouro/lib/ouro/shared-harness.ts", "export const h = 1;\n");
  write("test/shared-harness.test.ts", 'import { h } from "@/registry/ouro/lib/ouro/shared-harness";\nexport const u = h;\n');
  write(`${components}/slider/slider.tsx`, 'import { h } from "@/registry/ouro/lib/ouro/shared-harness";\nexport const Slider = h;\n');
  write("registry/ouro/lib/ouro/broad.ts", "export const b = 1;\n");
  // checkbox reaches 5 of 7 folders through checklist/form/radio/toggle (>= 50% fan-out).
  write(`${components}/checkbox/checkbox.tsx`, 'import { b } from "@/registry/ouro/lib/ouro/broad";\nexport const Checkbox = () => b;\n');
  write("registry/ouro/lib/ouro/type-tested.ts", "export type T = string;\nexport const x = 1;\n");
  write("registry/ouro/lib/ouro/type-tested.test.ts", 'import { x } from "./type-tested";\nexport const t = x;\n');
  write(`${components}/field/field.tsx`, 'import type { T } from "@/registry/ouro/lib/ouro/type-tested";\nexport const Field = (v: T) => v;\n');

  for (const path of [
    "registry/ouro/lib/ouro/cn.ts",
    "registry/ouro/lib/ouro/cn.test.ts",
    "registry/ouro/lib/ouro/tones.ts",
    "registry/ouro/lib/ouro/toast.ts",
    "registry/ouro/lib/ouro/shared-harness.ts",
    "registry/ouro/lib/ouro/broad.ts",
    "registry/ouro/lib/ouro/type-tested.ts",
    "registry/ouro/lib/ouro/removed.ts",
    "registry/ouro/lib/ouro/env.d.ts",
    "registry/ouro/lib/ouro/testing/act.ts",
  ]) {
    assert.equal(testImpact([path], dir).full, true, path);
  }
});

test("in this repository, narrow lib/ouro/ helpers like row-hover.ts scope tightly while universal or broad helpers fail closed", () => {
  const rowHover = testImpact(["registry/ouro/lib/ouro/row-hover.ts"]);
  assert.equal(rowHover.full, false, rowHover.reasons.join("\n"));
  assert.ok(rowHover.components.includes("message") && rowHover.rendered.includes("message"));
  assert.ok(!rowHover.components.includes("slider"));

  const rowHoverTest = testImpact(["registry/ouro/lib/ouro/row-hover.test.tsx"]);
  assert.equal(rowHoverTest.full, false, rowHoverTest.reasons.join("\n"));
  assert.ok(rowHoverTest.components.includes("message"));
  assert.deepEqual(rowHoverTest.rendered, []);

  for (const universal of [
    "registry/ouro/lib/ouro/cn.ts",
    "registry/ouro/lib/ouro/dev.ts",
    "registry/ouro/lib/ouro/ouro-provider.tsx",
    "registry/ouro/lib/ouro/tones.ts",
    "registry/ouro/lib/ouro/use-dev-messages.ts",
    "registry/ouro/lib/ouro/class-name-check.ts",
    "registry/ouro/lib/ouro/use-media-query.ts",
    "registry/ouro/lib/ouro/touch-target.tsx",
  ]) {
    assert.equal(testImpact([universal]).full, true, universal);
  }
});

test("reduced Vitest coverage skips unselected dependency stories' lib/ imports and pulls in the runtime owner when a running story or test loads an unowned lib/ file", () => {
  const dir = fixture();
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  // toast/ owns lib/ouro/toast.ts at runtime (no co-located toast.test.ts).
  write(`${components}/toast/component.json`, JSON.stringify({ order: 8, components: ["toast"] }));
  write(`${components}/toast/toaster.tsx`, 'import { toast } from "@/registry/ouro/lib/ouro/toast";\nexport const Toaster = () => toast;\n');
  // radio is pulled into field's run via field.test.tsx (dependency folder, NOT selected).
  // radio's story and type test import toast.ts, neither of which runs when only field is selected.
  write(`${components}/radio/radio.stories.tsx`, 'import { toast } from "@/registry/ouro/lib/ouro/toast";\nexport const S = () => toast;\n');
  write(`${components}/radio/radio.test-d.ts`, 'import { toast } from "@/registry/ouro/lib/ouro/toast";\nexport const T = toast;\n');
  // slider's own test imports toast.ts directly (runs whenever slider is selected).
  write(`${components}/slider/slider.test.tsx`, 'import { toast } from "@/registry/ouro/lib/ouro/toast";\nexport const U = toast;\n');
  // Unrelated folder owning tones.ts at runtime must NOT be pulled in when cn.test.ts already covers tones.ts.
  write(`${components}/badge/component.json`, JSON.stringify({ order: 9, components: ["badge"] }));
  write(`${components}/badge/badge.tsx`, 'import { tone } from "@/registry/ouro/lib/ouro/tones";\nexport const Badge = () => tone;\n');

  // 1. Selecting field pulls radio as a dependency folder, NOT radio.stories.tsx, so toast.ts is not measured.
  const fieldArgs = vitestArgs(["field"], dir);
  assert.ok(fieldArgs.includes(`${components}/radio/`), fieldArgs.join(" "));
  assert.ok(!fieldArgs.includes("--coverage.include=registry/ouro/lib/ouro/toast.ts"), fieldArgs.join(" "));
  assert.ok(!fieldArgs.includes(`${components}/toast/`), fieldArgs.join(" "));

  // 2. Selecting radio runs radio.stories.tsx, which loads toast.ts, so toast/ (runtime owner) is included to cover it.
  const radioArgs = vitestArgs(["radio"], dir);
  assert.ok(radioArgs.includes("--coverage.include=registry/ouro/lib/ouro/toast.ts"), radioArgs.join(" "));
  assert.ok(radioArgs.includes(`${components}/toast/`), radioArgs.join(" "));
  assert.ok(radioArgs.includes(`--coverage.include=${components}/toast/**/*.{ts,tsx}`), radioArgs.join(" "));
  // A folder's generated usage.md is not source: it must never reach the coverage include, which parses each match as code.
  assert.ok(!radioArgs.some((arg) => arg.startsWith("--coverage.include=") && !/\.(ts|\{ts,tsx\})$/.test(arg)), radioArgs.join(" "));
  assert.equal(storyFolders(["radio"], dir), "radio");

  // 3. Selecting slider runs slider.test.tsx, which loads toast.ts, so toast/ is included too.
  const sliderArgs = vitestArgs(["slider"], dir);
  assert.ok(sliderArgs.includes("--coverage.include=registry/ouro/lib/ouro/toast.ts"), sliderArgs.join(" "));
  assert.ok(sliderArgs.includes(`${components}/toast/`), sliderArgs.join(" "));

  // 4. Selecting checkbox runs cn.test.ts (which covers tones.ts), so badge/ is NOT pulled in.
  const checkboxArgs = vitestArgs(["checkbox"], dir);
  assert.ok(checkboxArgs.includes("--coverage.include=registry/ouro/lib/ouro/tones.ts"), checkboxArgs.join(" "));
  assert.ok(!checkboxArgs.includes(`${components}/badge/`), checkboxArgs.join(" "));
});

test("in this repository, markdown, message and scroll-area omit toast.ts from reduced coverage while swipe-actions and update-surface pull in toast/", () => {
  for (const stems of [
    ["attachment", "markdown", "message", "message-list", "message-list-row", "thread-summary"],
    ["scroll-area"],
  ]) {
    const args = vitestArgs(stems);
    assert.ok(!args.includes("--coverage.include=registry/ouro/lib/ouro/toast.ts"), `${stems.join(",")}: unexpected toast.ts`);
    assert.ok(!args.includes(`${components}/toast/`), `${stems.join(",")}: unexpected toast/`);
  }
  for (const stem of ["swipe-actions", "update-surface"]) {
    const args = vitestArgs([stem]);
    assert.ok(args.includes("--coverage.include=registry/ouro/lib/ouro/toast.ts"), `${stem}: missing toast.ts`);
    assert.ok(args.includes(`${components}/toast/`), `${stem}: missing toast/`);
  }
});
