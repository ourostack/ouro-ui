import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { compile } from "tailwindcss";
import postcss from "postcss";
import { findOffendersInSource } from "../registry/ouro/source-rules/source-rules.mjs";
import { viewportClass } from "../registry/ouro/components/ouro/toast/toaster-styles.ts";
import { cn } from "../registry/ouro/lib/ouro/cn.ts";
import { squircleCorners } from "../registry/ouro/lib/ouro/squircle-corners.ts";
import { alarmingFileName, alarmingTestTitle, chromiumKeychainFlags, comments, directTabPresses, duplicateTestNames, gradientKnown, gradients, hasClientDirective, leadingComment, namedRenderFunctions, needsClientDirective, numericSizes, layoutAnimationAllowed, physicalAllowed, physicalUtilities, radiusSteps, realClockEscapeKeys, realClockEscapes, realClockProblems, shortPollTimeouts, spreadRingCircles, spreadRings, suiteFiles, testNames, timerBoundReads, filesMatching, unpreservedHints } from "./source-rules.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tracked = (...patterns) => filesMatching(root, ...patterns);
const read = (path) => ({ path, text: readFileSync(join(root, path), "utf8") });
const viewportTokens = () => cn(viewportClass).split(/\s+/);

test("Toaster emits the original named-only spacing scale without requiring a universal token", async () => {
  const compiler = await compile("@theme { --spacing: initial; --spacing-4: 1rem; --spacing-6: 1.5rem; --spacing-90: 22.5rem; --breakpoint-sm: 40rem; } @tailwind utilities;");
  const css = postcss.parse(compiler.build([...viewportTokens(), "start-4", "end-4", "end-6", "bottom-6", "w-90"]));
  const values = new Map();
  css.walkDecls((decl) => values.set(decl.prop, [...(values.get(decl.prop) ?? []), decl.value]));
  for (const [originalProperty, viewportProperty, token] of [
    ["inset-inline-start", "--ouro-toaster-start", "--spacing-4"],
    ["inset-inline-end", "--ouro-toaster-end", "--spacing-4"],
    ["inset-inline-end", "--ouro-toaster-end", "--spacing-6"],
    ["bottom", "--ouro-toaster-bottom", "--spacing-6"],
    ["width", "--ouro-toaster-width", "--spacing-90"],
  ]) {
    assert.ok(values.get(originalProperty).includes(`var(${token})`), `original utility consumes ${token}`);
    assert.ok(values.get(viewportProperty)?.some((value) => value.includes(`var(${token}`)), `${viewportProperty} must still emit for ${token} when --spacing is absent`);
  }
});

test("Toaster omits unavailable responsive spacing in sparse and absent scales, preserving the phone fallback", async () => {
  const original = "fixed start-4 end-4 bottom-[max(1rem,env(safe-area-inset-bottom))] outline-none sm:start-auto sm:end-6 sm:bottom-6 sm:w-90";
  const declarations = (css) => {
    const rows = [];
    postcss.parse(css).walkDecls((decl) => {
      let responsive = false;
      for (let parent = decl.parent; parent; parent = parent.parent) {
        if (parent.type === "atrule" && parent.name === "media") responsive = true;
      }
      rows.push({ property: decl.prop, value: decl.value, responsive });
    });
    return rows;
  };
  for (const named of [true, false]) {
    const theme = `@theme { --spacing: initial; ${named ? "--spacing-4: 1rem; --spacing-90: 22.5rem;" : ""} --breakpoint-sm: 40rem; } @tailwind utilities;`;
    const stock = declarations((await compile(theme)).build(original.split(/\s+/)));
    const candidate = declarations((await compile(theme)).build(viewportTokens()));
    for (const property of ["inset-inline-end", "bottom"]) {
      assert.deepEqual(stock.filter((row) => row.responsive && row.property === property), [], `08 omits unavailable sm ${property}`);
    }
    assert.ok(stock.some((row) => !row.responsive && row.property === "bottom" && row.value.includes("env(safe-area-inset-bottom)")));
    for (const property of ["--ouro-toaster-end", "--ouro-toaster-bottom"]) {
      assert.deepEqual(candidate.filter((row) => row.responsive && row.property === property), [], `${property} must omit unavailable sm spacing, not invalidate its phone fallback`);
    }
    const phoneEnd = candidate.filter((row) => !row.responsive && row.property === "--ouro-toaster-end");
    const desktopWidth = candidate.filter((row) => row.responsive && row.property === "--ouro-toaster-width");
    if (named) {
      assert.ok(phoneEnd.some((row) => row.value.includes("var(--spacing-4")));
      assert.ok(desktopWidth.some((row) => row.value.includes("var(--spacing-90")));
    } else {
      assert.deepEqual(phoneEnd, [], "missing named and universal spacing emits no phone end declaration");
      assert.deepEqual(candidate.filter((row) => !row.responsive && row.property === "--ouro-toaster-start"), []);
      assert.deepEqual(desktopWidth, [], "missing named and universal spacing emits no desktop width declaration");
    }
    assert.deepEqual(candidate.filter((row) => row.property === "--spacing"), [], "no global spacing default introduced");
  }
});

test("Toaster preserves named spacing tokens when Tailwind compiles an app's spacing scale", async () => {
  const compiler = await compile("@theme { --spacing: 0.25rem; --spacing-4: 1.125rem; --spacing-6: 1.75rem; --spacing-90: 25rem; --breakpoint-sm: 40rem; } @tailwind utilities;");
  const css = postcss.parse(compiler.build([...viewportTokens(), "start-4", "end-6", "w-90"]));
  const values = new Map();
  css.walkDecls((decl) => values.set(decl.prop, [...(values.get(decl.prop) ?? []), decl.value]));
  // The original utilities read the named token, not just the universal spacing multiplier.
  assert.ok(values.get("inset-inline-start").includes("var(--spacing-4)"));
  assert.ok(values.get("inset-inline-end").includes("var(--spacing-6)"));
  assert.ok(values.get("width").includes("var(--spacing-90)"));
  for (const [property, token] of [
    ["--ouro-toaster-start", "--spacing-4"],
    ["--ouro-toaster-end", "--spacing-4"],
    ["--ouro-toaster-end", "--spacing-6"],
    ["--ouro-toaster-bottom", "--spacing-6"],
    ["--ouro-toaster-width", "--spacing-90"],
  ]) {
    assert.ok(values.get(property).some((value) => value.includes(`var(${token}`)), `${property} must consume ${token}, as the original spacing utility does`);
  }
});

test("Toaster named candidates do not outrank later responsive universal defaults after cn", async () => {
  const compiler = await compile("@theme { --spacing: 0.25rem; --spacing-4: 1.125rem; --breakpoint-sm: 40rem; } @tailwind utilities;");
  const values = new Map();
  postcss.parse(compiler.build(viewportTokens())).walkDecls((decl) => {
    values.set(decl.prop, [...(values.get(decl.prop) ?? []), decl.value]);
  });
  assert.equal(values.get("--ouro-toaster-start").at(-1), "auto", "desktop start must override the named phone inset");
  assert.ok(values.get("--ouro-toaster-end").at(-1).includes("calc(var(--spacing) * 6)"), "desktop universal end wins over named phone end");
});

test("Toaster keeps inline spacing aliases evaluated at the viewport, like the original utilities", async () => {
  const compiler = await compile("@theme inline { --spacing: 0.25rem; --spacing-4: var(--app-gap-4); --spacing-6: var(--app-gap-6); --spacing-90: var(--app-width); --breakpoint-sm: 40rem; } @tailwind utilities;");
  const css = postcss.parse(compiler.build([...viewportTokens(), "start-4", "end-6", "w-90"]));
  const values = new Map();
  const phoneValues = new Map();
  css.walkDecls((decl) => {
    values.set(decl.prop, [...(values.get(decl.prop) ?? []), decl.value]);
    let responsive = false;
    for (let parent = decl.parent; parent; parent = parent.parent) {
      if (parent.type === "atrule" && parent.name === "media") responsive = true;
    }
    if (!responsive) phoneValues.set(decl.prop, [...(phoneValues.get(decl.prop) ?? []), decl.value]);
  });
  for (const [originalProperty, viewportProperty, alias] of [
    ["inset-inline-start", "--ouro-toaster-start", "--app-gap-4"],
    ["inset-inline-end", "--ouro-toaster-end", "--app-gap-6"],
    ["width", "--ouro-toaster-width", "--app-width"],
  ]) {
    assert.ok(values.get(originalProperty).includes(`var(${alias})`));
    const applicable = viewportProperty === "--ouro-toaster-start" ? phoneValues : values;
    assert.ok(applicable.get(viewportProperty).at(-1).startsWith(`var(${alias}`), `${viewportProperty} must evaluate ${alias} at the viewport after the universal candidate, not inherit a pre-resolved theme alias`);
  }
});

test("Toaster preserves an inline universal spacing multiplier instead of introducing a live global dependency", async () => {
  const compiler = await compile("@theme inline { --spacing: 0.3rem; --breakpoint-sm: 40rem; } @tailwind utilities;");
  const css = postcss.parse(compiler.build([...viewportTokens(), "start-4", "end-6", "w-90"]));
  const values = new Map();
  css.walkDecls((decl) => values.set(decl.prop, [...(values.get(decl.prop) ?? []), decl.value]));
  for (const [originalProperty, viewportProperty, multiplier] of [
    ["inset-inline-start", "--ouro-toaster-start", 4],
    ["inset-inline-end", "--ouro-toaster-end", 6],
    ["width", "--ouro-toaster-width", 90],
  ]) {
    const expected = `calc(0.3rem * ${multiplier})`;
    assert.ok(values.get(originalProperty).includes(expected));
    assert.ok(values.get(viewportProperty).some((value) => value.includes(expected)), `${viewportProperty} must preserve the inline spacing multiplier`);
  }
});

test("leadingComment finds a header and a first export's JSDoc, and nothing after the imports", () => {
  assert.equal(leadingComment("a.ts", "// header\nimport { a } from 'a';\n"), "// header");
  assert.equal(leadingComment("a.ts", "/** Doc. */\nexport const a = 1;\n"), "/** Doc. */");
  assert.equal(leadingComment("a.ts", "import { a } from 'a';\n\n/** Doc. */\nexport const b = a;\n"), "");
  assert.equal(leadingComment("a.ts", "export { a };\n\n/** Doc. */\nconst a = 1;\n"), "");
  assert.equal(leadingComment("a.ts", "// only a comment\n"), "");
});

test("no registry file has a comment before its first statement, which the shadcn CLI drops on install", () => {
  const files = tracked("registry/**/*.ts", "registry/**/*.tsx", "registry/ouro/lib/**/*.mjs");
  assert.ok(files.length > 40);
  const problems = files
    .map(read)
    .filter(({ path, text }) => leadingComment(path, text) !== "")
    .map(({ path, text }) => `${path}: ${leadingComment(path, text).split("\n")[0]}`);
  assert.deepEqual(problems, [], "Move the comment after the imports, as JSDoc on the first export it explains.");
});

test("no runtime file passes a named function as a render prop, which a minifier can give a capitalised name Base UI warns about", () => {
  const files = tracked("registry/ouro/components/*.ts", "registry/ouro/components/*.tsx", "registry/ouro/lib/**/*.ts", "registry/ouro/lib/**/*.tsx")
    .filter((path) => !/\.(test|test-d|stories)\.tsx?$/.test(path))
    .map(read);
  assert.ok(files.length > 40);
  const problems = files.flatMap(({ path, text }) => namedRenderFunctions(path, text).map((found) => `${path}:${found}`));
  assert.deepEqual(problems, [], "Pass an inline arrow as render, such as render={(props) => <button {...props} />}: its name is empty whatever the minifier does.");
});

test("namedRenderFunctions flags a render prop bound to a named function, and nothing else", () => {
  const named = 'const unlabelled = (props: object) => <button {...props} />;\nconst r = <Part render={unlabelled} />;';
  assert.deepEqual(namedRenderFunctions("a.tsx", named), ["2: unlabelled"]);
  assert.deepEqual(namedRenderFunctions("a.tsx", "function Icon(props: object) { return <svg {...props} />; }\nconst r = <Part render={Icon} />;"), ["2: Icon"]);
  assert.deepEqual(namedRenderFunctions("a.tsx", "const r = <Part render={(props) => <button {...props} />} />;"), []);
  assert.deepEqual(namedRenderFunctions("a.tsx", "const element = <Button />;\nconst r = <Part render={element} />;"), []);
  assert.deepEqual(namedRenderFunctions("a.tsx", "function Panel({ trigger }: { trigger: JSX.Element }) { return <Part render={trigger} />; }"), []);
});

test("hasClientDirective finds \"use client\" only as the first statement", () => {
  assert.equal(hasClientDirective("a.tsx", '"use client";\n\nimport { a } from "a";\n'), true);
  assert.equal(hasClientDirective("a.ts", "'use client'\nexport { a };\n"), true);
  assert.equal(hasClientDirective("a.ts", 'import { a } from "a";\n"use client";\n'), false);
  assert.equal(hasClientDirective("a.ts", '"use strict";\n'), false);
  assert.equal(hasClientDirective("a.ts", ""), false);
});

test("needsClientDirective requires the directive in every component and lib .tsx file unless it is listed as pure", () => {
  assert.equal(needsClientDirective("registry/ouro/components/ouro/text/text.tsx", "export { Text };\n"), true);
  assert.equal(needsClientDirective("registry/ouro/components/ouro/text/new-part.ts", "export const a = 'b';\n"), true);
  assert.equal(needsClientDirective("registry/ouro/lib/ouro/ouro-provider.tsx", "export { OuroProvider };\n"), true);
  assert.equal(needsClientDirective("registry/ouro/lib/ouro/badge.tsx", "export const Badge = () => null;\n"), true);
  assert.equal(needsClientDirective("registry/ouro/components/ouro/sheet/sheet-styles.ts", "export const a = 'b';\n"), false);
  // Every component's -styles.ts is pure by its name, unless it calls a hook.
  assert.equal(needsClientDirective("registry/ouro/components/ouro/select/select-styles.ts", "export const a = 'b';\n"), false);
  assert.equal(needsClientDirective("registry/ouro/components/ouro/select/select-styles.ts", "import { useId } from 'react';\nexport const a = () => useId();\n"), true);
  assert.equal(needsClientDirective("registry/ouro/lib/ouro/touch-target.tsx", "export function TouchTarget() { return null; }\n"), false);
});

test("needsClientDirective finds hooks in other modules, also under another name or as React 19's use()", () => {
  const lib = (text) => needsClientDirective("registry/ouro/lib/ouro/a.ts", text);
  assert.equal(lib("import { useRef } from 'react';\nexport function useA() { return useRef(0); }\n"), true);
  assert.equal(lib("import { useEffect as effect } from 'react';\nexport function a() { effect(() => {}); }\n"), true);
  assert.equal(lib("import { use } from 'react';\nexport function a(p) { return use(p); }\n"), true);
  assert.equal(lib("import * as React from 'react';\nexport function a(p) { return React.use(p); }\n"), true);
  assert.equal(lib("export const C = React.createContext(null);\n"), true);
  assert.equal(lib("import { Component } from 'react';\nexport class A extends Component {}\n"), true);
  assert.equal(lib("/** useEffect(() => {}) in a comment */\nexport const cn = () => '';\n"), false);
  assert.equal(lib("import { memo as m } from 'react';\nexport const a = m(() => null);\n"), false);
  assert.equal(lib("export function a(server) { server.middlewares.use(() => {}); }\n"), false);
});

test("every runtime registry file that renders or calls hooks starts with \"use client\", so a Next.js Server Component can render it", () => {
  const runtime = tracked("registry/**/*.ts", "registry/**/*.tsx").filter(
    (path) => !/\.(test|test-d|stories)\.tsx?$|\.d\.ts$|\/lib\/ouro\/testing\/|\/e2e\/|\/theme\//.test(path),
  );
  assert.ok(runtime.length > 20);
  const files = runtime.map(read);
  const missing = files.filter(({ path, text }) => needsClientDirective(path, text) && !hasClientDirective(path, text)).map(({ path }) => path);
  assert.deepEqual(missing, [], 'Start these files with "use client"; (before the imports).');
  const extra = files.filter(({ path, text }) => !needsClientDirective(path, text) && hasClientDirective(path, text)).map(({ path }) => path);
  assert.deepEqual(extra, [], 'These files need no "use client": a Server Component may import their values directly.');
});

test("comments lists every comment in order, including JSX and end-of-file comments", () => {
  const text = "// a\nimport x from 'x';\n/** b */\nexport const y = (\n  <div>{/* c */}</div>\n); // d\n// e\n";
  assert.deepEqual(comments("a.tsx", text), ["// a", "/** b */", "/* c */", "// d", "// e"]);
});

test("unpreservedHints flags an istanbul hint without @preserve", () => {
  assert.deepEqual(unpreservedHints("a\n/* istanbul ignore next @preserve -- production only */ b"), []);
  assert.deepEqual(unpreservedHints("/* istanbul ignore else @preserve */\nif (x) y();"), []);
  assert.deepEqual(unpreservedHints("x\n  /* istanbul ignore else */\n"), ["2: /* istanbul ignore else */"]);
  assert.deepEqual(unpreservedHints("/* istanbul ignore next -- production only */"), ["1: /* istanbul ignore next -- production only */"]);
});

test("every istanbul hint in registry/ carries @preserve, so it survives esbuild in an app", () => {
  const problems = tracked("registry/**/*.ts", "registry/**/*.tsx")
    .map(read)
    .flatMap(({ path, text }) => unpreservedHints(text).map((problem) => `${path}:${problem}`));
  assert.deepEqual(problems, [], "Write hints as /* istanbul ignore <next|if|else> @preserve -- reason */.");
});

test("testNames joins describe titles, follows aliases and each, and skips hooks and steps", () => {
  const text = `
    const chromiumOnly = it.skipIf(true);
    describe("menu", () => {
      it("opens", () => {});
      describe.each(["a"])("with %s", () => { test.skip("closes", () => {}); });
      chromiumOnly("drags", () => {});
      it.each(["tap"])("after a %s", () => {});
    });
    test.describe("spec", () => {
      test.describe.configure({ mode: "serial" });
      test.beforeEach(async () => {});
      test("loads", async () => { await test.step("step", async () => {}); });
    });
    expect.poll(() => 1);
  `;
  assert.deepEqual(testNames("a.test.ts", text), [
    "menu > opens",
    "menu > with %s > closes",
    "menu > drags",
    "menu > after a %s",
    "spec > loads",
  ]);
});

test("testNames reads Playwright's test.skip, fixme, fail and slow with a condition as a condition, not a test", () => {
  const text = `
    test.describe("on a phone", () => {
      test.skip(({ browserName }) => browserName !== "chromium", "coarse pointer emulation is Chromium's");
      test.fixme(true, "flaky");
      test.slow(isCI);
      test.fail(({ isMobile }) => isMobile);
      test.skip("skipped by title", async () => {});
      test("opens", async () => {});
    });
  `;
  assert.deepEqual(testNames("a.spec.ts", text), ["on a phone > skipped by title", "on a phone > opens"]);
});

test("duplicateTestNames reports a full name shared by two files or repeated in one", () => {
  const dialog = { path: "dialog.test.tsx", text: 'describe("iOS backdrop rule", () => { it("covers", () => {}); });' };
  const sheet = { path: "sheet.test.tsx", text: 'describe("iOS backdrop rule", () => { it("covers", () => {}); });' };
  assert.deepEqual(duplicateTestNames([dialog, sheet]), ["iOS backdrop rule > covers (dialog.test.tsx, sheet.test.tsx)"]);
  assert.deepEqual(duplicateTestNames([{ path: "a.test.ts", text: 'it("x", f); it("x", g);' }]), ["x (a.test.ts, a.test.ts)"]);
  assert.deepEqual(duplicateTestNames([dialog]), []);
});

test("every test's full name is unique across the suite, so a name filter runs exactly one", () => {
  const files = tracked("*.test.ts", "*.test.tsx", "*.test.mjs", "registry/ouro/e2e/**/*.spec.ts").map(read);
  assert.ok(files.length > 40);
  assert.deepEqual(duplicateTestNames(files), [], "Rename the tests so each full name (describe titles and title) is unique.");
});

// An app's CI often fails on any output line that reads as a warning or an error. A test
// runner prints file names (the coverage table) and test titles (a slow or failed test), so
// a shipped module named use-dev-warnings.ts or a test titled "warn for …" fails such a run
// though nothing is wrong.

test("alarmingFileName flags a shipped file whose name has a word a log filter reads as trouble", () => {
  assert.equal(alarmingFileName("registry/ouro/lib/ouro/use-dev-warnings.ts"), "warnings");
  assert.equal(alarmingFileName("registry/ouro/lib/ouro/error.test.tsx"), "error");
  assert.equal(alarmingFileName("registry/ouro/components/ouro/x/x-deprecated.tsx"), "deprecated");
  assert.equal(alarmingFileName("registry/ouro/lib/ouro/use-dev-messages.ts"), null);
  // Only the file's own name counts, and only whole words in it.
  assert.equal(alarmingFileName("registry/ouro/components/ouro/failover/terror.tsx"), null);
});

test("alarmingTestTitle flags a title that starts with such a word, and allows the verb forms", () => {
  assert.equal(alarmingTestTitle("Field > warn for appearance classes on parts"), "warn for appearance classes on parts");
  assert.equal(alarmingTestTitle("Errors > shows one"), "Errors");
  assert.equal(alarmingTestTitle("Field > Warning: the label is missing"), "Warning: the label is missing");
  assert.equal(alarmingTestTitle("Field > warns about appearance classes on parts"), null);
  assert.equal(alarmingTestTitle("Form > fails a submit while a field is empty"), null);
  assert.equal(alarmingTestTitle("Form > shows the error under its field"), null);
});

test("no shipped file's name reads as a warning or an error in an app's test output", () => {
  const named = tracked("registry/**").flatMap((path) => (alarmingFileName(path) ? [path] : []));
  assert.deepEqual(named, [], "Rename the file: a log filter that fails on these words fails the app's run when the name is printed.");
});

test("no test or describe title starts with a word that reads as a warning or an error", () => {
  const files = tracked("registry/**/*.test.ts", "registry/**/*.test.tsx", "registry/ouro/e2e/**/*.spec.ts").map(read);
  const titles = files.flatMap(({ path, text }) => testNames(path, text).flatMap((name) => (alarmingTestTitle(name) ? [`${path}: ${alarmingTestTitle(name)}`] : [])));
  assert.deepEqual([...new Set(titles)], [], 'Start the title with what the component does ("warns about …", "shows an error …").');
});

test("directTabPresses finds a Tab pressed by hand, in Vitest and in Playwright", () => {
  assert.deepEqual(directTabPresses('await userEvent.keyboard("{Tab}");\nawait pressTab();'), ['1: await userEvent.keyboard("{Tab}");']);
  assert.equal(directTabPresses('await userEvent.keyboard("{Shift>}{Tab}{/Shift}");').length, 1);
  assert.equal(directTabPresses('await press("{Tab}");').length, 1);
  assert.equal(directTabPresses('await page.keyboard.press("Tab");').length, 1);
  assert.equal(directTabPresses('await page.keyboard.press("Shift+Tab");').length, 1);
  assert.equal(directTabPresses("await userEvent.tab();").length, 1);
  // Other keys, a tab in a word, and comments are fine.
  assert.deepEqual(directTabPresses('await page.keyboard.press("Enter");\nconst tabs = page.getByRole("tab");\n// press("{Tab}") skips buttons\n * userEvent.keyboard("{Tab}")'), []);
});

// The forms pull request converts these two files; until it merges they are listed here.
const tabPressPending = new Set(["registry/ouro/components/ouro/sheet/sheet.test.tsx", "registry/ouro/components/ouro/text-field/text-field.test.tsx"]);

test("no test or spec presses Tab itself: they use pressTab(), which works in WebKit on a Mac", () => {
  const files = tracked(...suiteFiles).filter((path) => !tabPressPending.has(path));
  const presses = files.map(read).flatMap(({ path, text }) => directTabPresses(text).map((line) => `${path}:${line}`));
  assert.deepEqual(presses, [], "Use pressTab() from lib/ouro/testing/tab (Vitest) or e2e/ouro/story (Playwright).");
  for (const path of tabPressPending) assert.ok(directTabPresses(read(path).text).length > 0, `${path} no longer presses Tab itself: remove it from tabPressPending`);
});

test("timerBoundReads finds a wait for a state that lasts a set time, in a test that holds no clock", () => {
  const vitest = (body) => timerBoundReads("a.test.tsx", `import { toast } from "@/registry/ouro/lib/ouro/toast";\nit("t", async () => {\n${body}\n});`);
  assert.deepEqual(vitest('await expect.poll(() => button.textContent).toBe("Link copied");'), ['t: await expect.poll(() => button.textContent).toBe("Link copied");']);
  assert.equal(vitest('await expect.element(page.getByRole("button", { name: "Copied" })).toBeVisible();').length, 1);
  // A label the file gives the component counts too.
  assert.equal(timerBoundReads("a.test.tsx", 'it("t", async () => {\nrender(<CopyButton copiedLabel="Key copied" />);\nawait expect.poll(() => text()).toBe("Key copied");\n});').length, 1);
  // A toast that counts down: no duration, or a finite one; one with an action and no duration stays.
  assert.deepEqual(vitest('toast("Saved");\ntoast("Brief", { duration: 100 });\nawait show("Plain", options);'), ['t: toast("Saved")', 't: toast("Brief", { duration: 100 })', 't: show("Plain", options)']);
  assert.deepEqual(vitest('toast("Kept", { duration: 0 });\ntoast("Forever", { duration: Infinity });\ntoast("Undo", { action: { label: "Undo", onClick } });'), []);
  // Held clocks, recorded states and a stated reason pass; so do a sync read and a label in a name.
  for (const body of [
    'vi.useFakeTimers({ toFake: ["setTimeout"] });\nawait expect.poll(() => text()).toBe("Copied");\ntoast("Saved");',
    'fakeClock();\ntoast("Saved");',
    '// real clock: nothing here ends on a timer.\ntoast("Saved");',
    'expect(button.textContent).toBe("Copied");',
    'await expect.poll(() => announced.count("Copied the theme")).toBe(1);',
  ])
    assert.deepEqual(vitest(body), [], body);
  // In a spec: Playwright's waits, a busy or saving state, and a toast's box.
  const spec = (body) => timerBoundReads("a.spec.ts", `test("s", async ({ page }) => {\n${body}\n});`);
  assert.equal(spec('await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();').length, 1);
  assert.equal(spec('await expect(save).toHaveAttribute("aria-busy", "true");').length, 1);
  assert.equal(spec('await expect(status).toHaveAttribute("data-status", "saving");').length, 1);
  assert.equal(spec(`const box = await page.locator('[data-ouro="toast"]').first().boundingBox();`).length, 1);
  assert.equal(spec(`const toast = page.locator('[data-ouro="toast"]').first();\nawait expect(toast).toBeVisible();`).length, 1);
  // A count of what a watch recorded is no wait on the label itself.
  assert.deepEqual(vitest('await expect.poll(() => announced.count("Link copied")).toBe(1);'), []);
  assert.deepEqual(spec('await page.clock.install();\nawait holdClock(page);\nawait expect(save).toHaveAttribute("aria-busy", "true");'), []);
  assert.deepEqual(spec('const toasts = await watchToasts(page);\nawait expect.poll(toasts.titles).toContain("Saved");'), []);
  // describe titles name the test.
  assert.deepEqual(timerBoundReads("a.spec.ts", 'test.describe("d", () => {\ntest("s", async ({ page }) => {\nawait expect(b).toHaveAttribute("aria-busy", "true");\n});\n});'), ['d > s: await expect(b).toHaveAttribute("aria-busy", "true");']);
});

test("timerBoundReads finds a toast the page raises, read by its text, as the four site tests once read theirs", () => {
  const site = (path, body, head = "") => timerBoundReads(path, `${head}\nit("t", async () => {\n${body}\n});`);
  const spec = (path, body) => timerBoundReads(path, `test("s", async ({ page }) => {\n${body}\n});`);
  // site/ renders pages that mount a Toaster, so a page-wide text or dialog read there may be a toast.
  assert.equal(site("site/src/voyage/voyage.test.tsx", 'await expect.element(page.getByText("Copied the Brass theme", { exact: true })).toBeVisible();').length, 1);
  assert.equal(site("site/src/voyage/voyage.test.tsx", `await expect.element(page.getByText("Couldn't copy", { exact: true }).first()).toBeVisible();`).length, 1);
  assert.equal(site("site/src/voyage/stage/stage.test.tsx", 'await expect.element(page.getByText("Copied the install command", { exact: true })).toBeVisible();').length, 1);
  assert.equal(site("site/src/voyage/stage/stage.test.tsx", "await expect.element(page.getByText(`${BELL_TOASTS[0]!.name}: ${BELL_TOASTS[0]!.text}`)).toBeVisible();").length, 1);
  assert.equal(spec("site/e2e/stage.spec.ts", "await expect(page.getByText(`${BELL_TOASTS[0]!.name}: ${BELL_TOASTS[0]!.text}`)).toBeVisible();").length, 1);
  assert.equal(spec("site/e2e/chapter-one.spec.ts", 'await expect(page.getByText(ARTICLES.signed("Ana Lind"))).toBeVisible();').length, 1);
  // Outside site/, a file that imports toast() or the Toaster has toasts; one that imports neither has none.
  const dialog = 'await expect.element(page.getByRole("dialog", { name: "Saved" })).toBeVisible();';
  assert.equal(site("registry/a.test.tsx", dialog, 'import { Toaster } from "@/registry/ouro/components/ouro/toast/toaster";').length, 1);
  assert.deepEqual(site("registry/a.test.tsx", dialog), []);
  // A read inside a part of the page is not a toast's; a held clock passes.
  assert.deepEqual(site("site/src/a.test.tsx", 'await expect.element(dialog.getByText("Saved")).toBeVisible();'), []);
  assert.deepEqual(site("site/src/a.test.tsx", 'vi.useFakeTimers();\nawait expect.element(page.getByText("Saved")).toBeVisible();'), []);
  // A wait for one to be gone cannot miss it; a wait for one to come can, however it is asked.
  assert.deepEqual(site("site/src/a.test.tsx", 'await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();'), []);
  assert.equal(site("site/src/a.test.tsx", 'await expect.element(page.getByRole("dialog")).toBeInTheDocument();').length, 1);
});

test("timerBoundReads counts only a hold that is a call, made before the read and not undone before it", () => {
  const vitest = (body) => timerBoundReads("a.test.tsx", `it("t", async () => {\n${body}\n});`);
  const spec = (body) => timerBoundReads("a.spec.ts", `test("s", async ({ page }) => {\n${body}\n});`);
  const busy = 'await expect(save).toHaveAttribute("aria-busy", "true");';
  // Playwright's clock runs on after install(); only pauseAt (holdClock) stops it.
  assert.equal(spec(`await page.clock.install();\n${busy}`).length, 1);
  assert.deepEqual(spec(`await page.clock.install();\nawait page.clock.pauseAt(at);\n${busy}`), []);
  // A hold after the read, or one undone before it, does not hold the read.
  assert.equal(spec(`${busy}\nawait holdClock(page);`).length, 1);
  assert.equal(spec(`await holdClock(page);\nawait page.clock.resume();\n${busy}`).length, 1);
  const copied = 'await expect.poll(() => text()).toBe("Copied");';
  assert.equal(vitest(`vi.useFakeTimers();\nvi.useRealTimers();\n${copied}`).length, 1);
  // A hold in a comment or a string is no hold.
  assert.equal(vitest(`// vi.useFakeTimers()\n${copied}`).length, 1);
  assert.equal(vitest(`const note = "holdClock(page)";\n${copied}`).length, 1);
});

test("a real-clock escape needs a reason, and covers the statement it leads", () => {
  const vitest = (body) => timerBoundReads("a.test.tsx", `import { toast } from "@/registry/ouro/lib/ouro/toast";\nit("t", async () => {\n${body}\n});`);
  assert.equal(vitest('// real clock:\ntoast("Saved");').length, 1);
  assert.deepEqual(vitest('// real clock: no Toaster is mounted, so nothing shows.\ntoast("Saved");'), []);
  assert.deepEqual(vitest('// real clock: no Toaster is mounted, so nothing shows.\nfor (const message of ["A", "B"]) toast(message);'), []);
  assert.deepEqual(vitest('// real clock: no Toaster is mounted, so nothing shows.\ntoast("Saved");\ntoast("Again");'), ['t: toast("Again")']);
  assert.deepEqual(realClockEscapes('// real clock: a reason\nx();\n  // real clock: another\n// real clock:\n"// real clock: in a string"'), ["a reason", "another"]);
});

test("realClockProblems names each escaped statement the pull request adds, counted per file, test and statement, unless the description names the file", () => {
  const a = "a.spec.ts: s: await expect(a).toBeVisible();";
  const b = "a.spec.ts: s: await expect(b).toBeVisible();";
  const base = [a];
  const head = [a, b, 'b.test.tsx: t: toast("Saved");'];
  assert.deepEqual(realClockProblems({ base, head, body: "" }).map((problem) => problem.file), ["a.spec.ts", "b.test.tsx"]);
  assert.deepEqual(realClockProblems({ base, head, body: "Escapes: `a.spec.ts` (static copy) and `b.test.tsx`." }), []);
  // Removing an escape needs no mention; moving one to another statement, as many as before, does.
  assert.deepEqual(realClockProblems({ base: head, head: base, body: "" }), []);
  assert.deepEqual(realClockProblems({ base, head: [b], body: "" }).map((problem) => problem.file), ["a.spec.ts"]);
  // A second escape on the same statement of the same test is one more.
  assert.deepEqual(realClockProblems({ base, head: [a, a], body: "" }).map((problem) => problem.file), ["a.spec.ts"]);
});

test("realClockEscapeKeys names each escape by its file, its test and the whole statement it leads, whitespace collapsed", () => {
  const text = 'it("t", async () => {\n  // real clock: no Toaster is mounted.\n  toast("Saved");\n  // real clock:\n  toast("Again");\n  // real clock: one line\n  for (const each of list)\n    toast(each);\n});\nit("u", async () => {\n  // real clock: wrapped.\n  await expect(\n    page.getByText("A"),\n  ).toBeVisible();\n  // real clock: wrapped.\n  await expect(\n    page.getByText("B"),\n  ).toBeVisible();\n  // real clock: again.\n  toast("Saved");\n});';
  assert.deepEqual(realClockEscapeKeys("a.test.tsx", text), [
    'a.test.tsx: t: toast("Saved");',
    "a.test.tsx: t: for (const each of list) toast(each);",
    'a.test.tsx: u: await expect( page.getByText("A"), ).toBeVisible();',
    'a.test.tsx: u: await expect( page.getByText("B"), ).toBeVisible();',
    'a.test.tsx: u: toast("Saved");',
  ]);
});

test("a real-clock escape covers only the statement it leads, or the one statement of a loop it leads, not every read inside a block", () => {
  const vitest = (body) => timerBoundReads("a.test.tsx", `it("t", async () => {\n${body}\n});`);
  const copied = 'await expect.poll(() => text()).toBe("Copied");';
  assert.deepEqual(vitest(`// real clock: the label is the point.\n${copied}`), []);
  assert.deepEqual(vitest(`// real clock: the label is the point.\nfor (const each of list) ${copied}`), []);
  assert.deepEqual(vitest(`// real clock: the label is the point.\nfor (const each of list) {\n${copied}\n}`), []);
  // A block it leads (try, if, a loop of many statements) lets nothing inside through.
  assert.equal(vitest(`// real clock: the label is the point.\ntry {\n${copied}\n} finally {\nclean();\n}`).length, 1);
  assert.equal(vitest(`// real clock: the label is the point.\nif (ready) {\n${copied}\n}`).length, 1);
  assert.equal(vitest(`// real clock: the label is the point.\nfor (const each of list) {\nclick();\n${copied}\n}`).length, 1);
});

test("a registry spec that opens a Toaster story has toasts: a dialog read in the Notifications region counts, and toaster.spec.ts without its held clock is flagged", () => {
  const path = "registry/ouro/e2e/ouro/toaster.spec.ts";
  const text = readFileSync(join(root, path), "utf8");
  assert.deepEqual(timerBoundReads(path, text), []);
  const loose = text.replace(/^\s*await holdClock\(page\);\n/gm, "");
  assert.notEqual(loose, text);
  const reads = timerBoundReads(path, loose);
  assert.ok(reads.some((read) => read.startsWith("a press shows a toast that is announced politely and can be dismissed: await expect(toast).toBeVisible();")), reads.join("\n"));
  assert.ok(reads.some((read) => read.startsWith('the Undo action runs and dismisses its toast: await expect(page.getByRole("dialog", { name: "Recipe restored" })).toBeVisible();')), reads.join("\n"));
  const spec = (body) => timerBoundReads("registry/ouro/e2e/ouro/a.spec.ts", `test("s", async ({ page }) => {\n${body}\n});`);
  const region = 'const region = page.getByRole("region", { name: "Notifications" });';
  assert.equal(spec(`await openStory(page, "feedback-toast--stack");\n${region}\nawait expect(region.getByRole("alertdialog", { name: "Couldn't save" })).toBeVisible();`).length, 1);
  assert.equal(spec(`await openStory(page, "feedback-toast--stack");\n${region}\nconst toast = region.getByRole("dialog", { name: "Saved" });\nawait expect(toast).toBeVisible();`).length, 1);
  // Page-wide reads kept under a name, and a chain through the Notifications region, in a spec that opens the playground.
  const playground = (body) => spec(`await openStory(page, "feedback-toast--playground");\n${body}`);
  assert.equal(playground('const toast = page.getByRole("dialog", { name: "Saved" });\nawait expect(toast).toBeVisible();').length, 1);
  assert.equal(playground('const saved = page.getByText("Saved");\nawait expect(saved).toBeVisible();').length, 1);
  assert.equal(playground('await expect(page.getByRole("region", { name: "Notifications" }).getByRole("dialog", { name: "Saved" })).toBeVisible();').length, 1);
  // Narrowing the region (first, last, nth, filter, locator) keeps a read in it a toast's.
  for (const step of ["first()", "last()", "nth(0)", 'filter({ hasText: "Saved" })', 'locator("li")']) {
    assert.equal(playground(`await expect(page.getByRole("region", { name: "Notifications" }).${step}.getByText("Saved")).toBeVisible();`).length, 1, step);
    assert.equal(playground(`const region = page.getByRole("region", { name: "Notifications" }).${step};\nawait expect(region.getByText("Saved")).toBeVisible();`).length, 1, step);
  }
  // A spec with no Toaster story reads its own dialogs.
  assert.deepEqual(spec('await openStory(page, "overlays-dialog--playground");\nawait expect(page.getByRole("dialog")).toBeVisible();'), []);
});

test("filesMatching reads the files directly in a pattern's folder, and in every folder below it", () => {
  const under = (folder, pattern) => filesMatching(root, folder).filter((path) => pattern.test(path));
  for (const [folder, extension] of [["test", ".test.tsx"], ["site/src", ".test.tsx"], ["scripts", ".test.mjs"]]) {
    const all = under(folder, new RegExp(`${extension.replaceAll(".", "\\.")}$`));
    assert.ok(all.some((path) => !path.slice(folder.length + 1).includes("/")), `${folder}/ has a test of its own`);
    assert.ok(all.some((path) => path.slice(folder.length + 1).includes("/")), `${folder}/ has a test in a folder`);
    assert.deepEqual(filesMatching(root, `${folder}/**/*${extension}`), all);
  }
  // A pattern with no double star still crosses folders.
  assert.deepEqual(filesMatching(root, "*.test.tsx"), filesMatching(root, "**/*.test.tsx"));
});

test("the checks for waits on the real clock and for Tab presses read every .test.ts, .test.tsx and .spec.ts file in the registry, the site, test/ and feel/", () => {
  const suites = filesMatching(root, "registry", "site", "test", "feel").filter((path) => /\.(test\.tsx?|spec\.ts)$/.test(path));
  assert.ok(suites.includes("site/src/site.test.tsx") && suites.includes("test/focus-modality.test.tsx"));
  assert.deepEqual(filesMatching(root, ...suiteFiles), suites);
  // The ratchet on `// real clock:` escapes reads the same files.
  assert.match(read("scripts/real-clock-ratchet.mjs").text, /^const files = filesMatching\(root, \.\.\.suiteFiles\);$/m);
});

test("no test or spec waits for a state that lasts a set time on the real clock", () => {
  const files = tracked(...suiteFiles);
  const reads = files.map(read).flatMap(({ path, text }) => timerBoundReads(path, text).map((line) => `${path}: ${line}`));
  assert.deepEqual(reads, [], "Hold the page's clock (vi.useFakeTimers, holdClock) or record the state as it happens (watchAnnouncements, watchToasts); see timerBoundReads in scripts/source-rules.mjs.");
});

test("shortPollTimeouts finds a poll that gives up sooner than the projects' 10 s, or with a timeout it cannot read", () => {
  const poll = (body) => shortPollTimeouts("a.test.tsx", `it("t", async () => {\n${body}\n});`);
  assert.deepEqual(poll("await expect.poll(() => x, { timeout: 2000 }).toBe(1);"), ["2: await expect.poll(() => x, { timeout: 2000 }).toBe(1);"]);
  assert.equal(poll("await expect.poll(() => x, { timeout: length(false) + 5000 }).toBeNull();").length, 1);
  assert.equal(poll("await expect.element(page.getByText('a'), { timeout: 3000 }).toBeVisible();").length, 1);
  assert.equal(poll("await expect.poll(() => x, {\n  timeout: 2000,\n}).toBe(1);").length, 1);
  assert.deepEqual(poll("await expect.poll(() => x, { timeout: 10_000 }).toBe(1);"), []);
  assert.deepEqual(poll("await expect.poll(() => x, { timeout: 10000 }).toBe(1);"), []);
  assert.deepEqual(poll("await expect.poll(() => x, { timeout: 12_000 }).toBe(1);"), []);
  assert.equal(poll("const limit = 2000;\nawait expect.poll(() => x, { timeout: limit }).toBe(1);").length, 1);
  assert.deepEqual(poll("const limit = 10_000;\nawait expect.poll(() => x, { timeout: limit }).toBe(1);"), []);
  assert.deepEqual(poll("await expect.poll(() => x).toBe(1);"), []);
  assert.deepEqual(poll("await expect.poll(() => x, { interval: 20 }).toBe(1);"), []);
});

test("shortPollTimeouts reads vi.waitFor's own default, a number, and a same-file options const", () => {
  const wait = (body, head = "") => shortPollTimeouts("a.test.tsx", `${head}\nit("t", async () => {\n${body}\n});`);
  assert.equal(wait("await vi.waitFor(() => expect(x).toBe(1));").length, 1, "1 s by default");
  assert.equal(wait("await vi.waitFor(() => expect(x).toBe(1), 500);").length, 1);
  assert.deepEqual(wait("await vi.waitFor(() => expect(x).toBe(1), 10_000);"), []);
  assert.deepEqual(wait("await vi.waitFor(() => expect(x).toBe(1), { timeout: 10_000, interval: 20 });"), []);
  assert.equal(wait("await vi.waitFor(() => expect(x).toBe(1), { timeout, interval: 20 });").length, 1, "a timeout passed in");
  assert.equal(wait("await vi.waitFor(() => expect(x).toBe(1), waitOptions);", "const waitOptions = { timeout: 2000 };").length, 1);
  assert.deepEqual(wait("await vi.waitFor(() => expect(x).toBe(1), waitOptions);", "const waitOptions = { timeout: 10_000, interval: 20 };"), []);
});

test("shortPollTimeouts lets a deliberate bound through, when its comment gives a reason on the line before the statement", () => {
  const poll = (body) => shortPollTimeouts("a.spec.ts", `test("t", async () => {\n${body}\n});`);
  assert.deepEqual(poll("// short poll: a dropped key never changes the highlight, so each step gives up after 1 s.\nawait expect.poll(now, { timeout: 1000 }).not.toBe(before).catch(() => undefined);"), []);
  assert.deepEqual(poll("for (let step = 0; step < 12; step++) {\n  // short poll: each step gives up after 1 s.\n  await expect.poll(now, { timeout: 1000 }).not.toBe(before);\n}"), []);
  assert.deepEqual(poll("// short poll: a toast's arrival is due by its own deadline.\nconst toasted = () => expect.poll(now, { timeout: 2000 }).toContain('a');"), []);
  // An empty reason, or any other comment, is no escape.
  assert.equal(poll("// short poll:\nawait expect.poll(now, { timeout: 1000 }).toBe(1);").length, 1);
  assert.equal(poll("// a short wait\nawait expect.poll(now, { timeout: 1000 }).toBe(1);").length, 1);
  assert.equal(poll("await expect.poll(now, { timeout: 1000 }).toBe(1);\n// short poll: too late, it leads the next statement.").length, 1);
});

test("no test or spec gives a poll a timeout under the projects' 10 s, unless it says why", () => {
  const polls = tracked(...suiteFiles).map(read).flatMap(({ path, text }) => shortPollTimeouts(path, text).map((line) => `${path}:${line}`));
  assert.deepEqual(polls, [], "Drop the timeout (the projects give every poll 10 s), or, for a deliberate bound, put `// short poll: <reason>` on the line before the statement. See shortPollTimeouts in scripts/source-rules.mjs.");
});

/** The class tokens in a file that use a hover variant without `pointer-fine:` before it. */
const ungatedHover = (text) =>
  [
    ...new Set(
      text.split(/[\s"'`]+/).filter((token) => {
        const parts = token.split(":");
        const at = parts.findIndex((part) => /^(group-|peer-)?hover(\/.+)?$/.test(part));
        return at !== -1 && parts.slice(at + 1).some(Boolean) && !parts.slice(0, at).includes("pointer-fine");
      }),
    ),
  ];

test("ungatedHover finds a hover variant with no pointer-fine before it", () => {
  assert.deepEqual(ungatedHover('"hover:bg-accent pointer-fine:hover:bg-accent not-disabled:hover:text-x group-hover/tab:underline"'), [
    "hover:bg-accent",
    "not-disabled:hover:text-x",
    "group-hover/tab:underline",
  ]);
  assert.deepEqual(ungatedHover("'hover:bg-accent' `peer-hover/x:flex` 'pointer-fine:hover:flex'"), ["hover:bg-accent", "peer-hover/x:flex"]);
  assert.deepEqual(ungatedHover('"hover:[color:var(--accent)] hover:bg-[color:var(--accent)]"'), [
    "hover:[color:var(--accent)]",
    "hover:bg-[color:var(--accent)]",
  ]);
  // An object's key (core's fillColors returns one) is no class.
  assert.deepEqual(ungatedHover("return { fill, hover: shade(fill, 8) };"), []);
  assert.deepEqual(ungatedHover('"not-data-disabled:pointer-fine:hover:before:opacity-8 data-hovering:opacity-100 hover"'), []);
  assert.deepEqual(ungatedHover("interface Colors { hover: string; } const colors = { hover: value };"), []);
});

test("every hover style is gated on a fine pointer (pointer-fine:hover:), so a tap on a phone leaves no hover state behind", () => {
  const runtime = tracked("registry/**/*.ts", "registry/**/*.tsx").filter(
    (path) => !/\.(test|test-d|stories)\.tsx?$|\.d\.ts$|\/lib\/ouro\/testing\/|\/e2e\/|\/theme\//.test(path),
  );
  const offenders = runtime.map(read).filter(({ text }) => ungatedHover(text).length > 0).map(({ path }) => path);
  assert.deepEqual(offenders, [], "Write hover as pointer-fine:hover:…; Tailwind's hover: checks (hover: hover) only.");
});

const ungatedStylesheetHover = (text) => {
  const offenders = new Set();
  postcss.parse(text).walk((node) => {
    if (node.type !== "decl" && !(node.type === "atrule" && node.name === "apply")) return;
    let hover = false;
    let fine = false;
    let selector;
    for (let parent = node.parent; parent; parent = parent.parent) {
      const prelude = parent.type === "rule" ? parent.selector : parent.type === "atrule" && parent.name === "scope" ? parent.params : "";
      if (!selector && /:hover\b/i.test(prelude)) selector = prelude;
      if (parent.type !== "atrule" || parent.name !== "media") continue;
      const alternatives = parent.params.split(",");
      const requires = (feature) => alternatives.every((query) => !/\b(?:not|or)\b/i.test(query) && feature.test(query));
      hover ||= requires(/\(\s*hover\s*:\s*hover\s*\)/i);
      fine ||= requires(/\(\s*pointer\s*:\s*fine\s*\)/i);
    }
    if (selector && (!hover || !fine)) offenders.add(selector);
  });
  return [...offenders];
};

test("stylesheet hover rules require both hover and fine-pointer capabilities", () => {
  assert.deepEqual(ungatedStylesheetHover(".item:hover { color: red }"), [".item:hover"]);
  assert.deepEqual(ungatedStylesheetHover("@media (hover: hover) { .item:hover { color: red } }"), [".item:hover"]);
  assert.deepEqual(ungatedStylesheetHover("@media (hover: hover) and (pointer: fine), (hover: none) { .item:hover { color: red } }"), [".item:hover"]);
  assert.deepEqual(ungatedStylesheetHover(".item:HOVER { color: red }"), [".item:HOVER"]);
  assert.deepEqual(ungatedStylesheetHover("@scope (.item:hover) { :scope { color: red } }"), ["(.item:hover)"]);
  assert.deepEqual(ungatedStylesheetHover("@media (hover: hover) { @media (pointer: fine) { .item:hover { color: red } } }"), []);
  assert.deepEqual(ungatedStylesheetHover("@media (hover: hover) and (pointer: fine) { .item:hover { color: red } }"), []);
  assert.deepEqual(ungatedStylesheetHover(".item:hover { @media (hover: hover) and (pointer: fine) { color: red } }"), []);
  assert.deepEqual(ungatedStylesheetHover("@media (hover: hover) and (pointer: fine) and (prefers-color-scheme: dark), (hover: hover) and (pointer: fine) and (prefers-color-scheme: light) { .item:hover { color: red } }"), []);
});

test("shipped theme styles gate hover on hover and fine pointer", () => {
  const offenders = tracked("registry/ouro/theme/*.css").map(read).flatMap(({ path, text }) =>
    ungatedStylesheetHover(text).map((selector) => `${path}: ${selector}`),
  );
  assert.deepEqual(offenders, [], "Wrap hover selectors in @media (hover: hover) and (pointer: fine).");
});

/**
 * The class tokens in a file whose shadow ignores the theme: a standard shadow class, which
 * Tailwind compiles to its fixed value (`shadow-lg`, not `shadow-(--shadow-lg)`), or a shadow
 * written with a color of its own (`[box-shadow:0_8px_24px_rgb(0_0_0/0.12)]`).
 */
const fixedShadows = (text) =>
  [
    ...new Set(
      text.split(/[\s"'`]+/).filter((token) => {
        const base = token.replace(/^(?:[^[\]:]+:|\[[^\]]*\]:)*/, "");
        if (/^!?(?:inset-)?shadow-(?:2xs|xs|sm|md|lg|xl|2xl)!?$/.test(base)) return true;
        return /^(?:shadow-\[|\[box-shadow:)/.test(base) && /rgba?\(|hsla?\(|oklch\(|#[0-9a-f]{3,8}\b|\b(?:black|white)\b/i.test(base);
      }),
    ),
  ];

test("fixedShadows finds a shadow that does not read the theme's tokens", () => {
  assert.deepEqual(fixedShadows('"shadow-lg data-dragging:shadow-md [box-shadow:0_8px_24px_rgb(0_0_0/0.12)] shadow-[0_1px_#000]"'), [
    "shadow-lg",
    "data-dragging:shadow-md",
    "[box-shadow:0_8px_24px_rgb(0_0_0/0.12)]",
    "shadow-[0_1px_#000]",
  ]);
  assert.deepEqual(fixedShadows('"shadow-(--shadow-lg) data-dragging:shadow-(--shadow-lg) [box-shadow:var(--ouro-shadow-sheet-left)] shadow-[inset_0_-1px_0_0_var(--border)] shadow-none"'), []);
});

test("every shadow reads the theme: shadcn's --shadow-* tokens or --ouro-shadow-sheet-*, never a fixed color", () => {
  const runtime = tracked("registry/**/*.ts", "registry/**/*.tsx").filter(
    (path) => !/\.(test|test-d|stories)\.tsx?$|\.d\.ts$|\/lib\/ouro\/testing\/|\/e2e\/|\/theme\//.test(path),
  );
  const offenders = runtime.map(read).flatMap(({ path, text }) => fixedShadows(text).map((token) => `${path}: ${token}`));
  assert.deepEqual(offenders, [], "Write shadow-(--shadow-lg), so a theme's --shadow-lg applies; a sheet reads --ouro-shadow-sheet-<side>.");
});

/**
 * Declarations in `css` whose value holds a `shape()` with a top-level segment that is only
 * a `var()` call, outside a custom property (a property starting with `--`). Chromium 149 to
 * 157 eagerly parses an ordinary property's value and, finding a `shape()` segment that is
 * nothing but a `var()`, drops the whole declaration and every rule after it in the same
 * stylesheet; the same `shape()` written into a custom property's value is fine there, since a
 * custom property's value is parsed lazily (ourostack/ouro-ui#3491). A fallback inside the
 * `var()` (`var(--x, move to 0 0, close)`) does not help: the whole segment is still a `var()`.
 */
const bareVarShapeDecls = (css) => {
  const topLevelSegments = (value) => {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i <= value.length; i++) {
      const ch = value[i];
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      else if ((ch === "," || i === value.length) && depth === 0) {
        parts.push(value.slice(start, i).trim());
        start = i + 1;
      }
    }
    return parts;
  };
  const offenders = [];
  postcss.parse(css).walkDecls((decl) => {
    if (decl.prop.startsWith("--")) return;
    let index = decl.value.indexOf("shape(");
    while (index !== -1) {
      const start = index + "shape(".length;
      let depth = 1;
      let i = start;
      for (; i < decl.value.length && depth > 0; i++) {
        if (decl.value[i] === "(") depth++;
        else if (decl.value[i] === ")") depth--;
      }
      for (const segment of topLevelSegments(decl.value.slice(start, i - 1))) {
        if (/^var\(--[\w-]+(?:,[\s\S]*)?\)$/.test(segment)) offenders.push(`${decl.prop}: ${segment}`);
      }
      index = decl.value.indexOf("shape(", i);
    }
  });
  return offenders;
};

test("bareVarShapeDecls finds an ordinary property's shape() segment that is only a var(), and clears it once the shape() moves into a custom property", () => {
  assert.deepEqual(bareVarShapeDecls("a{clip-path: shape(from 0 0, hline to 100%, close, var(--x));}"), ["clip-path: var(--x)"]);
  assert.deepEqual(
    bareVarShapeDecls("a{clip-path: shape(from 0 0, hline to 100%, close, var(--x, move to 0 0, close));}"),
    ["clip-path: var(--x, move to 0 0, close)"],
  );
  assert.deepEqual(bareVarShapeDecls("a{--c: shape(from 0 0, hline to 100%, close, var(--x)); clip-path: var(--c);}"), []);
});

test("ouro-base's avatar notch and squircleCorners()'s clip path read their shape() back through a custom property, never straight into an ordinary one", async () => {
  assert.deepEqual(bareVarShapeDecls(read("registry/ouro/theme/ouro-base.css").text), []);

  // A rule a real app would round under half its box, the case squircleCorners() draws a shape() clip path for.
  const result = await postcss([squircleCorners()]).process(".card { border-radius: 12px; }", { from: undefined });
  assert.match(result.css, /shape\(/, "the plugin emits a shape() clip path for this fixture");
  assert.deepEqual(bareVarShapeDecls(result.css), []);
});

test("physicalUtilities finds a class on a physical side, after its variants, and leaves logical sides, words and allowed classes", () => {
  const source = [
    'const a = "ml-2 pr-[env(safe-area-inset-right)] -left-1/2 sm:right-0 data-[side=x]:border-l rounded-tr-xl text-left float-right !pl-4";',
    'const b = `ms-2 pe-4 start-0 end-0 border-s rounded-e-xl text-start border-r-border ${x} right-click scroll-mr-2`;',
    'const c = "left right border-ring rounded-lg text-lefty";',
  ].join("\n");
  assert.deepEqual(physicalUtilities("x.ts", source, {}), [
    "1: ml-2",
    "1: pr-[env(safe-area-inset-right)]",
    "1: -left-1/2",
    "1: sm:right-0",
    "1: data-[side=x]:border-l",
    "1: rounded-tr-xl",
    "1: text-left",
    "1: float-right",
    "1: !pl-4",
    "2: border-r-border",
    "2: scroll-mr-2",
  ]);
  assert.deepEqual(physicalUtilities("x.ts", 'const a = "ml-2 left-1/2";', { "left-1/2": "centred" }), ["1: ml-2"]);
});

test("physicalUtilities finds a horizontal translate, a transform origin, a background or object position on a side, unless the same classes reverse it for right to left", () => {
  const source = [
    'const a = "translate-x-2 -translate-x-full data-open:translate-x-0 origin-left origin-top-right bg-left object-right-bottom bg-right-top";',
    'const b = "-translate-x-[calc(100%-var(--p))] rtl:translate-x-[calc(100%-var(--p))] origin-left rtl:origin-right object-left ltr:object-left rtl:object-right";',
    'const c = "translate-y-2 origin-center origin-top bg-center object-cover object-top bg-local translate-x";',
  ].join("\n");
  assert.deepEqual(physicalUtilities("x.ts", source, {}), [
    "1: translate-x-2",
    "1: -translate-x-full",
    "1: data-open:translate-x-0",
    "1: origin-left",
    "1: origin-top-right",
    "1: bg-left",
    "1: object-right-bottom",
    "1: bg-right-top",
  ]);
});

test("no component places, pads, borders or rounds a part by a physical side unless physicalAllowed says why, and every allowance is still used", () => {
  const runtime = tracked("registry/**/*.ts", "registry/**/*.tsx").filter(
    (path) => !/\.(test|test-d|stories)\.tsx?$|\.d\.ts$|\/lib\/ouro\/testing\/|\/e2e\/|\/theme\//.test(path),
  );
  const offenders = runtime.map(read).flatMap(({ path, text }) => physicalUtilities(path, text).map((found) => `${path}:${found}`));
  assert.deepEqual(offenders, [], "Use the logical side, which follows the text in a right-to-left page: start-*/end-*, ms-*/me-*, ps-*/pe-*, border-s/border-e, rounded-s/rounded-e (rounded-ss/se/es/ee), text-start/text-end. A class that must follow the screen goes in physicalAllowed (scripts/source-rules.mjs) with its reason.");
  for (const [path, allowed] of Object.entries(physicalAllowed)) {
    for (const [token, reason] of Object.entries(allowed)) {
      assert.ok(reason.length > 0, `${path}: ${token} needs a reason`);
      assert.ok(physicalUtilities(path, read(path).text, {}).some((found) => found.endsWith(`: ${token}`)), `${path} no longer uses ${token}: remove it from physicalAllowed`);
    }
  }
});

test("radiusSteps finds a shadcn radius step, a variant's or a side's included, and a var of one", () => {
  const source = [
    'const a = "rounded-lg first:rounded-s-md rounded-t-xl !rounded-sm data-[state=open]:rounded-2xl";',
    'const b = `rounded-[calc(var(--radius-md)-1px)] style var(--radius-lg)`;',
  ].join("\n");
  assert.deepEqual(radiusSteps("x.tsx", source), [
    "1: rounded-lg",
    "1: first:rounded-s-md",
    "1: rounded-t-xl",
    "1: !rounded-sm",
    "1: data-[state=open]:rounded-2xl",
    "2: rounded-[calc(var(--radius-md)-1px)]",
    "2: var(--radius-lg)",
  ]);
});

test("radiusSteps leaves Ouro's own steps, circles, zero and the bare rounded class alone, and reads no comment", () => {
  const source = [
    '// rounded-lg in a comment',
    'const a = "rounded-ouro-lg first:rounded-ouro-md rounded-t-ouro-xl rounded-full rounded-none rounded rounded-lgx rounded-[12px] var(--radius-ouro-lg)";',
  ].join("\n");
  assert.deepEqual(radiusSteps("x.tsx", source), []);
});

test("no component or lib file rounds with a shadcn radius step, so every app gets Ouro's corners", () => {
  const runtime = tracked("registry/ouro/components/*.ts", "registry/ouro/components/*.tsx", "registry/ouro/lib/ouro/*.ts", "registry/ouro/lib/ouro/*.tsx").filter(
    (path) => !/\.(test|test-d|stories)\.tsx?$|\.d\.ts$|\/lib\/ouro\/testing\/|\/e2e\/|\/theme\//.test(path),
  );
  const offenders = runtime.map(read).flatMap(({ path, text }) => radiusSteps(path, text).map((found) => `${path}:${found}`));
  assert.deepEqual(offenders, [], "Round with Ouro's own step: rounded-ouro-lg (or var(--radius-ouro-lg) in a style). shadcn init's --radius-* steps keep shadcn's values in an app, so Ouro's corner shape and --ouro-radius-scale would not reach it.");
});

test("spreadRings finds a spread-only box-shadow ring, in a class or a style, and leaves real shadows alone", () => {
  const source = 'const a = "shadow-[0_0_0_2px_var(--x)] aria-selected:shadow-[0_0_0_1.5px_red] [box-shadow:0_0_0_4px_red] shadow-(--shadow-lg) shadow-[0_1px_2px_red]";';
  assert.deepEqual(spreadRings("x.tsx", source), [
    "1: shadow-[0_0_0_2px_var(--x)]",
    "1: aria-selected:shadow-[0_0_0_1.5px_red]",
    "1: [box-shadow:0_0_0_4px_red]",
  ]);
});

test("spreadRings also finds Tailwind's ring beyond the hairline, a gradient border drawn as a background, and an inline outline", () => {
  const source = [
    'const a = "ring-1 ring-border/60 ring-0 contrast-more:ring-2 ring-[1.5px] ring-offset-1 ring-offset-card ring-inset focus-visible:outline-2";',
    'const b = "[background:linear-gradient(red,red)_padding-box,linear-gradient(blue,blue)_border-box]";',
    'const c = "[background-image:repeating-linear-gradient(135deg,transparent_0_5px,red_5px_10px)]";',
    "const d = <i style={{ outline: '2px solid red', color: 'red' }} />;",
    "const e = <i style={{ outlineOffset: 2 }} className=\"outline-2\" />;",
  ].join("\n");
  assert.deepEqual(spreadRings("x.tsx", source), [
    "1: contrast-more:ring-2",
    "1: ring-[1.5px]",
    "1: ring-offset-1",
    "2: [background:linear-gradient(red,red)_padding-box,linear-gradient(blue,blue)_bord",
    "4: style outline",
    "5: style outlineOffset",
  ]);
});

test("no component draws a ring as a spread-only box-shadow, which a squircle's fallback clip leaves circular, unless it rings circles", () => {
  const runtime = tracked("registry/ouro/components/*.ts", "registry/ouro/components/*.tsx", "registry/ouro/lib/ouro/*.ts", "registry/ouro/lib/ouro/*.tsx").filter(
    (path) => !/\.(test|test-d|stories)\.tsx?$|\.d\.ts$|\/lib\/ouro\/testing\/|\/e2e\/|\/theme\//.test(path) && !(path in spreadRingCircles),
  );
  const offenders = runtime.map(read).flatMap(({ path, text }) => spreadRings(path, text).map((found) => `${path}:${found}`));
  assert.deepEqual(offenders, [], "Draw a ring on a squircle as a pseudo-element stroke clipped with squircle-stroke(): a box-shadow stays circular in Safari's fallback and the fill's squarer corner pokes out past it.");
});

test("numericSizes finds a size step after its variants, and leaves Ouro's sizes, keywords, arbitrary values and comments alone", () => {
  const source = [
    '// size-4 in a comment',
    'const a = "size-4 pointer-fine:size-9 [&_svg]:size-5 data-[x=y]:size-2.5 !size-6";',
    'const b = "size-ouro-4 size-full size-[3px] size-px sm:size-ouro-8 h-9 w-4 size-4x";',
  ].join("\n");
  assert.deepEqual(numericSizes("x.tsx", source), ["2: size-4", "2: pointer-fine:size-9", "2: [&_svg]:size-5", "2: data-[x=y]:size-2.5", "2: !size-6"]);
});

test("no component or lib file sizes with a spacing step, so a compact density never shrinks an icon", () => {
  const runtime = tracked("registry/ouro/components/*.ts", "registry/ouro/components/*.tsx", "registry/ouro/lib/ouro/*.ts", "registry/ouro/lib/ouro/*.tsx").filter(
    (path) => !/\.(test|test-d|stories)\.tsx?$|\.d\.ts$|\/lib\/ouro\/testing\/|\/e2e\/|\/theme\//.test(path),
  );
  const offenders = runtime.map(read).flatMap(({ path, text }) => numericSizes(path, text).map((found) => `${path}:${found}`));
  assert.deepEqual(offenders, [], "Size with Ouro's fixed steps: size-ouro-4 (ouro-base's --spacing-ouro-*), which --spacing never changes. h-* and w-* stay for lengths that follow density.");
});

test("no component or theme file animates a layout property unless layoutAnimationAllowed says why, and every allowance is still used", () => {
  const shipped = tracked("registry/**/*.ts", "registry/**/*.tsx", "registry/**/*.css").filter(
    (path) => !/\.(test|test-d|stories)\.tsx?$|\.d\.ts$|\/lib\/ouro\/testing\/|\/e2e\//.test(path),
  );
  const found = shipped.map(read).flatMap(({ path, text }) =>
    findOffendersInSource(path, text)
      .filter((offender) => offender.category === "layout-animation")
      .map((offender) => ({ path, tag: offender.fingerprint.split("::")[3] })),
  );
  const offenders = found.filter(({ path, tag }) => !layoutAnimationAllowed[path]?.[tag]).map(({ path, tag }) => `${path}: ${tag}`);
  assert.deepEqual(offenders, [], "Animate transform and opacity, which the compositor runs without layout. An animation that must move the content around it goes in layoutAnimationAllowed (scripts/layout-animation-allowed.json) with its reason.");
  for (const [path, allowed] of Object.entries(layoutAnimationAllowed)) {
    for (const [tag, reason] of Object.entries(allowed)) {
      assert.ok(reason.length > 0, `${path}: ${tag} needs a reason`);
      assert.ok(found.some((entry) => entry.path === path && entry.tag === tag), `${path} no longer animates ${tag}: remove it from layoutAnimationAllowed`);
    }
  }
});

test("no component, helper or kit file builds an index in render: each is memoised on its inputs or built at module scope", () => {
  const shipped = tracked("registry/**/*.ts", "registry/**/*.tsx").filter((path) => !/\.(test|test-d|stories)\.tsx?$|\.d\.ts$|\/lib\/ouro\/testing\/|\/e2e\//.test(path));
  const found = shipped
    .map(read)
    .flatMap(({ path, text }) => findOffendersInSource(path, text).filter((offender) => offender.category === "render-index").map((offender) => `${offender.file}:${offender.line}`));
  assert.deepEqual(found, [], "Build the index where its data changes: useMemo on its inputs (useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows])), or a constant at module scope.");
});

test("gradients finds a gradient or a mask in code, and leaves comments, plain words and lines that say why alone", () => {
  const source = [
    '// linear-gradient( in a comment',
    ' * mask-image in a doc line',
    'const a = "bg-[linear-gradient(to_right,red,blue)]";',
    'const b = "data-x:[mask-image:linear-gradient(#000,transparent)] bg-linear-to-r mask-[url(a.svg)]";',
    'const c = "[background-image:repeating-linear-gradient(red,blue)]"; // gradient-ok: a hard-stop hatch',
    '// gradient-ok: a bite cut out of a circle',
    'const d = "[mask-image:radial-gradient(circle,transparent,#000)]";',
    'const e = "[mask-image:radial-gradient(circle,transparent,#000)]"; // gradient-ok:',
    'mask-image: var(--ramps);',
    'const f = { mask: true, masked: "mask-type" };',
  ].join("\n");
  assert.deepEqual(gradients(source).map((found) => found.split(":")[0]), ["3", "4", "8", "9"]);
});

test("no component, lib or theme file draws a gradient or a mask unless gradient-ok says why or gradientKnown lists the file, and every listing is still needed", () => {
  const shipped = tracked("registry/ouro/components/*.ts", "registry/ouro/components/*.tsx", "registry/ouro/lib/ouro/*.ts", "registry/ouro/lib/ouro/*.tsx", "registry/ouro/theme/*.css").filter(
    (path) => !/\.(test|test-d|stories)\.tsx?$|\.d\.ts$|\/lib\/ouro\/testing\/|\/e2e\//.test(path),
  );
  const found = shipped.map(read).map(({ path, text }) => ({ path, lines: gradients(text) })).filter(({ lines }) => lines.length > 0);
  const offenders = found.filter(({ path }) => !gradientKnown[path]).flatMap(({ path, lines }) => lines.map((line) => `${path}:${line}`));
  assert.deepEqual(offenders, [], "Ouro HX draws no gradient and fades no edge: use a solid colour, or, for content under chrome, a translucent blurred bar (glass). A genuine cut-out or hard-stop line says why with `gradient-ok: <reason>`.");
  for (const [path, reason] of Object.entries(gradientKnown)) {
    assert.ok(reason.length > 0, `${path} needs a reason`);
    assert.ok(found.some((entry) => entry.path === path), `${path} no longer draws a gradient: remove it from scripts/gradient-known.json`);
  }
});

test("chromiumKeychainFlags catches any Chromium or Chrome launch omitting --use-mock-keychain or --password-store=basic, and lets guarded launches through", () => {
  const bad = [
    'import { chromium, webkit } from "playwright";',
    'import { playwright } from "@vitest/browser-playwright";',
    'import { devices } from "@playwright/test";',
    'import { spawn } from "node:child_process";',
    'await chromium.launch();',
    'await chromium.launch({ args: ["--use-mock-keychain"] });',
    'await chromium.launchPersistentContext("/tmp/p", { headless: true });',
    'await webkit.launch({ headless: true });',
    'const provider = playwright();',
    'const proj = { use: { ...devices["Desktop Chrome"] } };',
    'spawn(edge, ["--no-first-run"]);',
    'const mixed = { browser: { provider: playwright({ launchOptions: { args: ["--use-mock-keychain", "--password-store=basic"] } }), instances: [{ browser: "chromium" }, { browser: "webkit" }] } };',
  ].join("\n");
  assert.deepEqual(
    chromiumKeychainFlags("x.ts", bad).map((line) => line.split(":")[0]),
    ["5", "6", "7", "9", "10", "11", "12", "12"],
  );

  const good = [
    'import { chromium } from "playwright";',
    'import { playwright } from "@vitest/browser-playwright";',
    'import { devices } from "@playwright/test";',
    'import { spawn } from "node:child_process";',
    'import { CHROMIUM_KEYCHAIN_ARGS, launchBrowser } from "./chromium-launch.mjs";',
    'const flags = ["--use-mock-keychain", "--password-store=basic"];',
    'await launchBrowser(chromium);',
    'await chromium.launch({ args: flags });',
    'const provider = playwright({ launchOptions: { args: CHROMIUM_KEYCHAIN_ARGS } });',
    'const mixed = { browser: { instances: [{ browser: "chromium", provider: playwright({ launchOptions: { args: CHROMIUM_KEYCHAIN_ARGS } }) }, { browser: "webkit", provider: playwright() }] } };',
    'const proj = { use: { ...devices["Desktop Chrome"], launchOptions: { args: ["--use-mock-keychain", "--password-store=basic"] } } };',
    'spawn(edge, ["--no-first-run", "--use-mock-keychain", "--password-store=basic"]);',
  ].join("\n");
  assert.deepEqual(chromiumKeychainFlags("x.ts", good), []);
});

test("every Chromium or Chrome launch in the repository and in ouro-check passes --use-mock-keychain and --password-store=basic", () => {
  const files = tracked(
    "registry/**/*.ts", "registry/**/*.tsx", "registry/**/*.mts", "registry/**/*.mjs",
    "feel/**/*.ts", "feel/**/*.tsx", "feel/**/*.mts", "feel/**/*.mjs",
    "scripts/**/*.ts", "scripts/**/*.tsx", "scripts/**/*.mts", "scripts/**/*.mjs",
    "site/**/*.ts", "site/**/*.tsx", "site/**/*.mts", "site/**/*.mjs",
    "test/**/*.ts", "test/**/*.tsx", "test/**/*.mts", "test/**/*.mjs",
    "*.config.ts", "*.config.mts", "*.config.mjs",
  ).filter((path) => !/\.d\.m?ts$/.test(path));
  const offenders = files.map(read).flatMap(({ path, text }) => chromiumKeychainFlags(path, text).map((found) => `${path}:${found}`));
  assert.deepEqual(offenders, [], "Every Chromium/Chrome launch must pass --use-mock-keychain and --password-store=basic so unattended macOS runs never pop a Keychain dialog. Use launchBrowser() / CHROMIUM_KEYCHAIN_ARGS from scripts/chromium-launch.mjs, or pass both flags directly in shipped files.");
});
