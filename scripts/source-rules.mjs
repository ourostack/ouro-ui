// Source rules that keep what we ship intact in an app, and the suite addressable:
//
// - leadingComment: the shadcn CLI drops every comment before a file's first statement
//   when it installs the file (a header, or the JSDoc on a first export). Registry files
//   start with a statement that has no comment before it: the imports, or an export list.
// - unpreservedHints: esbuild's TypeScript transform (Vite) strips comments, so an
//   istanbul hint survives only with `@preserve`: `/* istanbul ignore next @preserve -- why */`.
// - needsClientDirective / hasClientDirective: Next.js App Router renders a file as a
//   Server Component unless it starts with "use client", and a hook there fails the build.
//   Every runtime component, parts and provider file, and every module that calls a hook
//   or creates a context, starts with the directive; shadcn keeps it when the app's
//   components.json has "rsc": true.
// - testNames: the full name of every test (describe titles and the test title), so a
//   name filter (`vitest -t`, `playwright -g`) can target each test alone.
//
// - alarmingFileName / alarmingTestTitle: a shipped file name or a test title that an app's
//   log filter reads as a warning or an error (use-dev-warnings.ts, "warn for …").
//
// - directTabPresses: a test or spec that presses Tab itself. WebKit on a Mac skips buttons and
//   links on a plain Tab unless a system setting is on, so tests use pressTab() (testing/tab.ts,
//   e2e/ouro/story.ts), which works whatever the setting.
//
// - physicalUtilities: a class that places, pads, borders or rounds a part by a physical side
//   (`left-2`, `ml-2`, `pr-4`, `border-l`, `rounded-r-xl`, `text-left`), which stays on that
//   side in a right-to-left page. Components use the logical side (`start-2`, `ms-2`, `pe-4`,
//   `border-s`, `rounded-e-xl`, `text-start`), unless `physicalAllowed` lists the class with why
//   it must follow the screen, not the text.
// - radiusSteps: a shadcn radius step (`rounded-lg`, `rounded-t-xl`, `var(--radius-lg)`) in a component or lib file.
//   shadcn init writes shadcn's `--radius-*` steps into an app's theme and an add never replaces them, so Ouro's
//   corners (the Safari fallback, --ouro-radius-scale) would not reach that app; components round with `rounded-ouro-lg`.
// - numericSizes: a fixed size written as a spacing step (`size-4`, `[&_svg]:size-5`, `pointer-fine:size-9`).
//   Spacing steps follow --spacing, so a compact app would shrink an icon or a thumb; fixed sizes are
//   `size-ouro-*`, and `h-`/`w-` stay allowed for lengths that follow density (ourostack/ouro-ui#417).
// - gradients: a gradient or a mask in a component, lib or theme file (`linear-gradient(`, `bg-linear-*`,
//   `mask-image`, `[mask:…]`). Ouro HX draws no gradient and fades no edge: content under chrome gets glass
//   (a translucent, blurred bar), never a fade. A line says why a genuine cut-out or a hard-stop line is not one
//   with `gradient-ok: <reason>`; scripts/gradient-known.json lists the files not yet converted, each with its reason.
// - layoutAnimationAllowed: the layout-property animations (ouro-source-rules' `layout-animation`)
//   that Ouro's own components keep, each with its reason; scripts/source-rules.test.mjs fails on
//   any other, and on an allowance no longer used.
// - timerBoundReads: a test or spec that waits for a state that lasts a set time on the real
//   clock: a confirmation label (Copied, Link copied), a toast with a countdown, a story's save in
//   progress. A loaded runner can take longer than that time between two steps, and the state is
//   gone when the check looks. Such a test holds the page's clock (vi.useFakeTimers, holdClock) or
//   records the state as it happens (watchAnnouncements, watchToasts). A test that means to run on
//   the real clock says why in a `// real clock: <reason>` comment.
// - shortPollTimeouts: a poll (expect.poll, expect.element, vi.waitFor) that gives up sooner than the
//   projects' 10 s, or with a timeout that is not a literal, or with vi.waitFor's 1 s default. A poll
//   that is a deliberate bound says why in a `// short poll: <reason>` comment on the line before.
//
// scripts/source-rules.test.mjs applies them to the repository; scripts/install-check.mjs
// compares the comments of each installed file with its source.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { URL } from "node:url";
import * as ts from "./ts71.mts";

const kind = (path) => (path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const parse = (path, text) => ts.createSourceFile(path, text, kind(path));

/** The comments before the first statement, as text, or "" when there are none (or no statement). */
export function leadingComment(path, text) {
  const source = parse(path, text);
  const first = source.statements[0];
  if (!first) return "";
  const ranges = ts.getLeadingCommentRanges(text, first.getFullStart()) ?? [];
  return ranges.map((range) => text.slice(range.pos, range.end)).join("\n");
}

/** Whether the file's first statement is the "use client" directive. */
export function hasClientDirective(path, text) {
  const first = parse(path, text).statements[0];
  return Boolean(first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === "use client");
}

/**
 * Runtime files under components/ouro/ or lib/ouro/*.tsx that are pure (no hooks, no
 * context, no state), so a Server Component may import their values directly. Every other
 * file there needs "use client". Add a file here only when it can never need a hook.
 */
export const pureFiles = new Set(["registry/ouro/lib/ouro/touch-target.tsx"]);

/** A component's `<stem>-styles.ts`: class strings and value lists, pure like `pureFiles`. */
const stylesFile = /\/components\/ouro\/[^/]+\/[^/]+-styles\.ts$/;

const hookNames = new Set(["use", "createContext"]);
const isHookName = (name) => hookNames.has(name) || /^use[A-Z]/.test(name);

/**
 * Whether a runtime registry file must start with "use client": every component file
 * (under components/) and every lib/ouro .tsx file unless it is in `pureFiles`, and any
 * other module that calls a hook (`useX(...)`, React 19's `use(...)`, a hook imported from
 * react under another name), calls `createContext`, or defines a class component.
 */
export function needsClientDirective(path, text) {
  if ((/\/components\//.test(path) && !stylesFile.test(path)) || /\/lib\/ouro\/[^/]+\.tsx$/.test(path)) return !pureFiles.has(path);
  const source = parse(path, text);
  // Local names bound to react's hooks: `import { useEffect as effect } from "react"`,
  // and namespace or default imports (`React.use(...)`).
  const hookAliases = new Set();
  const reactNamespaces = new Set();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== "react") continue;
    const clause = statement.importClause;
    if (!clause) continue;
    if (clause.name) reactNamespaces.add(clause.name.text);
    const bindings = clause.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) reactNamespaces.add(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        if (isHookName((element.propertyName ?? element.name).text)) hookAliases.add(element.name.text);
      }
    }
  }
  let found = false;
  const visit = (node) => {
    if (found) return;
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee) && (isHookName(callee.text) || hookAliases.has(callee.text))) found = true;
      // A member-call hook (React.use(...), React.createContext(...)) is `use`/`useX` only on a
      // known react import; `createContext` stays unrestricted, as it always has been, since no
      // other API shares that name the way plain `.use(...)` collides with Node's middleware method.
      if (ts.isPropertyAccessExpression(callee) && isHookName(callee.name.text)) {
        if (callee.name.text === "createContext") found = true;
        else if (ts.isIdentifier(callee.expression) && reactNamespaces.has(callee.expression.text)) found = true;
      }
    }
    if (ts.isClassLike(node) && node.heritageClauses?.some((clause) => /\b(Component|PureComponent)\b/.test(clause.getText(source)))) found = true;
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Every comment in a file, in order, as text. */
export function comments(path, text) {
  const found = [];
  const seen = new Set();
  // Text inside these tokens is not trivia, even when it looks like a comment.
  const literal = new Set([ts.SyntaxKind.JsxText, ts.SyntaxKind.TemplateMiddle, ts.SyntaxKind.TemplateTail]);
  const source = parse(path, text);
  // Walks every node and token (getChildren includes punctuation such as the `}` that
  // follows `{/* a JSX comment */}`), collecting the comment trivia around each.
  const visit = (node) => {
    if (!literal.has(node.kind)) {
      for (const ranges of [ts.getLeadingCommentRanges(text, node.getFullStart()), ts.getTrailingCommentRanges(text, node.getEnd())]) {
        for (const range of ranges ?? []) {
          if (seen.has(range.pos)) continue;
          seen.add(range.pos);
          found.push({ pos: range.pos, text: text.slice(range.pos, range.end) });
        }
      }
    }
    for (const child of node.getChildren(source)) visit(child);
  };
  visit(source);
  return found.sort((a, b) => a.pos - b.pos).map((comment) => comment.text);
}

/** istanbul hints without `@preserve`, as "line: comment". */
export function unpreservedHints(text) {
  const problems = [];
  const lines = text.split("\n");
  lines.forEach((line, index) => {
    for (const match of line.matchAll(/\/\*\s*istanbul\s+ignore\b[^*]*\*\//g)) {
      if (!/^\/\*\s*istanbul\s+ignore\s+(next|if|else|file)\s+@preserve\b/.test(match[0])) {
        problems.push(`${index + 1}: ${match[0]}`);
      }
    }
  });
  return problems;
}

const suiteCalls = new Set(["describe", "it", "test", "suite"]);
const modifiers = new Set(["skip", "only", "todo", "concurrent", "sequential", "fails", "fixme", "serial", "parallel", "describe", "skipIf", "runIf", "each", "for", "extend"]);

/** The root identifier of a test call's callee (`it`, `test.describe.skip`, `it.each([...])`, `chromiumOnly`), or undefined. */
function calleeRoot(expression) {
  let node = expression;
  for (;;) {
    if (ts.isIdentifier(node)) return node.text;
    if (ts.isPropertyAccessExpression(node)) {
      if (!modifiers.has(node.name.text)) return undefined;
      node = node.expression;
    } else if (ts.isCallExpression(node)) node = node.expression;
    else return undefined;
  }
}

/**
 * The full name of every test in a Vitest or Playwright file: its describe titles and
 * its own title, joined with " > ". A title that is not a string literal is kept as its
 * source text. `aliases` names local test functions, such as `const chromiumOnly = it.skipIf(…)`.
 */
export function testNames(path, text) {
  const source = parse(path, text);
  const aliases = new Set();
  const names = [];
  const title = (node) => (ts.isStringLiteralLike(node) ? node.text : node.getText(source));
  const visit = (node, scope) => {
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isIdentifier(node.name)) {
      const root = calleeRoot(node.initializer);
      if (root && (suiteCalls.has(root) || aliases.has(root)) && ts.isCallExpression(node.initializer)) aliases.add(node.name.text);
    }
    if (ts.isCallExpression(node) && node.arguments.length > 0) {
      const root = calleeRoot(node.expression);
      // `it.skipIf(…)`, `it.each(…)` and `test.extend(…)` make a test function; the title comes in the next call.
      const factory = ts.isPropertyAccessExpression(node.expression) && /^(skipIf|runIf|each|for|extend)$/.test(node.expression.name.text);
      if (root && !factory && (suiteCalls.has(root) || aliases.has(root))) {
        const callee = node.expression.getText(source);
        // Playwright's `test.skip(condition, reason)` (and fixme, fail, slow) marks the enclosing tests; only a string title makes a test.
        if (/\.(skip|fixme|fail|slow)$/.test(callee) && !ts.isStringLiteralLike(node.arguments[0]) && !ts.isTemplateExpression(node.arguments[0])) return;
        const isSuite = /(^|\.)(describe|suite)\b/.test(callee);
        const named = [...scope, title(node.arguments[0])];
        if (isSuite) {
          for (const argument of node.arguments.slice(1)) visit(argument, named);
          return;
        }
        // `test.describe.configure(...)`, `test.use(...)` and hooks have no title.
        if (!/\.(configure|use|beforeEach|afterEach|beforeAll|afterAll|step|extend)\b/.test(callee)) names.push(named.join(" > "));
        for (const argument of node.arguments.slice(1)) visit(argument, scope);
        return;
      }
    }
    ts.forEachChild(node, (child) => visit(child, scope));
  };
  visit(source, []);
  return names;
}

/** Full test names that appear more than once across `files` ({ path, text }), with where. */
export function duplicateTestNames(files) {
  const where = new Map();
  for (const { path, text } of files) {
    for (const name of testNames(path, text)) where.set(name, [...(where.get(name) ?? []), path]);
  }
  return [...where].filter(([, paths]) => paths.length > 1).map(([name, paths]) => `${name} (${paths.join(", ")})`);
}

/**
 * Words a log filter reads as trouble. An app's CI that fails on any line holding one fails
 * on a printed file name (the coverage table) or test title (a slow or failed test).
 */
const alarmWords = ["warn", "warning", "warnings", "error", "errors", "fail", "failed", "failure", "failures", "fatal", "deprecated"];

/** The alarm word in a file's own name (`use-dev-warnings.ts` has `warnings`), or null. Words are split on `-`, `_` and `.`. */
export function alarmingFileName(path) {
  const words = path.split("/").at(-1).toLowerCase().split(/[-_.]/);
  return words.find((word) => alarmWords.includes(word)) ?? null;
}

/**
 * The describe or test title in a full test name (`testNames`) that starts with an alarm
 * word, or null. "warn for …" and "Errors" are flagged; a sentence about what the component
 * does ("warns about …", "fails a submit …", "shows the error …") is not.
 */
export function alarmingTestTitle(name) {
  const starts = new RegExp(`^(${alarmWords.join("|")})(?![\\w-])`, "i");
  return name.split(" > ").find((title) => starts.test(title.trim())) ?? null;
}

/** The lines of a test or spec that press Tab directly, as "line: text", instead of with pressTab(). */
export function directTabPresses(text) {
  const press = /(keyboard|press)\(\s*["'`]([^"'`]*[{+])?Tab[}"'`]|userEvent\.tab\(/;
  return text.split("\n").flatMap((line, index) => (press.test(line) && !/^\s*(\*|\/\/)/.test(line) ? [`${index + 1}: ${line.trim()}`] : []));
}

/**
 * A Tailwind class whose side is physical, after its variants and `!`: inset (`left-*`,
 * `right-*`), margin, padding and scroll margin and padding on one side (`ml-*`, `pr-*`,
 * `scroll-ml-*`), one side's border (`border-l`, `border-r-2`), one side's or corner's radius
 * (`rounded-l-*`, `rounded-tr-*`), and alignment, float and clear (`text-left`, `float-right`).
 */
const physicalClass =
  /^-?(?:(?:left|right|ml|mr|pl|pr|scroll-ml|scroll-mr|scroll-pl|scroll-pr)-(?:\d+(?:\.\d+)?|\d+\/\d+|px|full|auto|\[.+\]|\(.+\))|(?:border|rounded)-(?:l|r|tl|tr|bl|br)(?:-.+)?|(?:text|float|clear)-(?:left|right))$/;

/**
 * Utilities with no logical form, which a right-to-left page must reverse with an `rtl:` (or
 * `ltr:`) class of the same kind in the same class list: a horizontal translate, a transform
 * origin, a background position and an object position on a side.
 */
const reversible = {
  "translate-x": /^-?translate-x-.+$/,
  origin: /^origin-(?:left|right|top-left|top-right|bottom-left|bottom-right)$/,
  "background position": /^bg-(?:left|right)(?:-(?:top|bottom))?$/,
  "object position": /^object-(?:left|right)(?:-(?:top|bottom))?$/,
};

/** The kind of `reversible` utility a class is, or undefined. */
const reversibleKind = (utility) => Object.keys(reversible).find((kind) => reversible[kind].test(utility));

/** Whether a class token applies only in one direction (`rtl:`, `ltr:`), so it is a reversal itself. */
const directional = (token) => /(?:^|:)(?:rtl|ltr):/.test(token);

/** A class token's utility, without its variants (split on `:` outside `[...]`) and its `!`. */
function utilityOf(token) {
  let depth = 0;
  let start = 0;
  for (let index = 0; index < token.length; index++) {
    const char = token[index];
    if (char === "[" || char === "(") depth++;
    else if (char === "]" || char === ")") depth--;
    else if (char === ":" && depth === 0) start = index + 1;
  }
  return token.slice(start).replace(/^!|!$/g, "");
}

/**
 * The physical-side classes allowed in a file, by path and then by class, each with why the class
 * must follow the screen rather than the direction of the text: scripts/physical-allowed.json. A
 * pull request that adds one names it in its description (scripts/conformance-exemptions.mjs).
 */
export const physicalAllowed = JSON.parse(readFileSync(new URL("./physical-allowed.json", import.meta.url), "utf8"));

/**
 * The layout-property animations Ouro's own components keep, by file and class, each with why it
 * must move the content around it (scripts/layout-animation-allowed.json). The kit's
 * `layout-animation` rule finds every other one.
 */
export const layoutAnimationAllowed = JSON.parse(readFileSync(new URL("./layout-animation-allowed.json", import.meta.url), "utf8"));

/**
 * The physical-side class tokens in a file's string literals and template text, as "line: token",
 * leaving out the ones `allowed` lists for the file (`physicalAllowed[path]`): each `physicalClass`,
 * and each `reversible` one (a horizontal translate, an origin, a background or object position on
 * a side) its class list does not reverse with an `rtl:` class of the same kind.
 */
export function physicalUtilities(path, text, allowed = physicalAllowed[path] ?? {}) {
  const source = parse(path, text);
  const found = [];
  const visit = (node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      const tokens = node.text.split(/\s+/).filter(Boolean);
      // The kinds this class list reverses for right to left.
      const reversed = new Set(tokens.filter(directional).map((token) => reversibleKind(utilityOf(token))).filter(Boolean));
      for (const token of tokens) {
        if (Object.hasOwn(allowed, token)) continue;
        const utility = utilityOf(token);
        const kind = reversibleKind(utility);
        if (physicalClass.test(utility) || (kind && !directional(token) && !reversed.has(kind))) found.push(`${line}: ${token}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const shadcnRadiusClass = /^!?rounded(?:-(?:ss|se|es|ee|tl|tr|bl|br|t|r|b|l|s|e))?-(?:sm|md|lg|xl|2xl|3xl|4xl)(?![\w-])/;
const shadcnRadiusVariable = /var\(--radius-(?:sm|md|lg|xl|2xl|3xl|4xl)\)/;

/**
 * The shadcn radius steps in a file's string literals and template text, as "line: token": a
 * `rounded-*` class of a step (`rounded-lg`, `first:rounded-s-md`, `!rounded-sm`, `data-[x=y]:rounded-2xl`),
 * or `var(--radius-<step>)` in any class or style. A component rounds with Ouro's own steps
 * (`rounded-ouro-lg`, `var(--radius-ouro-lg)`), which ouro-base adds: shadcn init writes shadcn's
 * `--radius-*` steps into an app's theme, and shadcn add never replaces them.
 */
export function radiusSteps(path, text) {
  const source = parse(path, text);
  const found = [];
  const visit = (node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      for (const token of node.text.split(/\s+/).filter(Boolean)) {
        const utility = token.split(/:(?![^[]*\])/).at(-1);
        if (shadcnRadiusClass.test(utility) || shadcnRadiusVariable.test(token)) found.push(`${line}: ${token}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const gradientToken = /gradient\(|(?<![\w-])bg-(?:gradient|linear|radial|conic)-|mask-image|\[-?(?:webkit-)?mask:|(?<![\w-])mask-\[|(?<![\w-])mask-(?:linear|radial|conic)-/;

/** The files that still draw a gradient or a mask, each with its reason: scripts/gradient-known.json. */
export const gradientKnown = JSON.parse(readFileSync(new URL("./gradient-known.json", import.meta.url), "utf8"));

/**
 * The lines of a file that draw a gradient or a mask (`linear-gradient(`, `bg-linear-to-r`, `mask-image`, `[mask:…]`,
 * `mask-[…]`), as "line: text", leaving comment lines alone and any line that says why in `gradient-ok: <reason>`
 * on itself or on the comment line above it.
 */
export function gradients(text) {
  const lines = text.split("\n");
  const says = (line) => /gradient-ok:\s*[^\s*/]/.test(line);
  const found = [];
  lines.forEach((line, index) => {
    if (/^\s*(?:\/\/|\*|\/\*)/.test(line) || !gradientToken.test(line)) return;
    if (says(line) || (index > 0 && /^\s*(?:\/\/|\*|\/\*)/.test(lines[index - 1]) && says(lines[index - 1]))) return;
    found.push(`${index + 1}: ${line.trim().slice(0, 100)}`);
  });
  return found;
}

const spreadRing = /shadow-\[0_0_0_\d|\[box-shadow:0_0_0_\d/;
// Tailwind's ring beyond the 1px hairline (ring-2, ring-[1.5px], ring-offset-1) is the same spread-only shadow.
const ringUtility = /^(?:[^:]*:)*ring-(?:[2-9]|\d\d|\[\d|offset-\d)/;
// A gradient clipped to the padding box over one clipped to the border box is a border drawn as a background.
const backgroundRing = /gradient\(.*(?:border|padding|content)[-_]box|(?:border|padding|content)[-_]box.*gradient\(/;
const outlineStyleKey = /^outline(?:Width|Offset|Color)?$/;

/** The files whose spread-only shadow rings go round circles (avatars and their stacks, dots and pills), each with its reason. */
export const spreadRingCircles = {
  "registry/ouro/components/ouro/avatar/avatar.tsx": "rings round avatars, which are circles, not squircles",
  "registry/ouro/components/ouro/porthole/porthole-styles.ts": "the status light is a dot, a circle",
  "registry/ouro/components/ouro/read-receipt/read-receipt.tsx": "rings round avatar circles",
  "registry/ouro/components/ouro/switch/switch-styles.ts": "the track is corner-shape round, a pill, so its invalid ring is circular by design",
  "registry/ouro/components/ouro/typing-indicator/typing-indicator.tsx": "rings round avatar circles",
};

/**
 * The tokens that draw a ring as a spread-only box-shadow (`shadow-[0_0_0_2px_…]`, or Tailwind's `ring-2`, `ring-[1.5px]`
 * and `ring-offset-1`; the 1px `ring-1` hairline is the raised-surface convention and passes), a ring drawn as a gradient
 * background over two boxes, and an inline `style` outline, as "line: token". Where Safari takes
 * Ouro's squircle fallback, a shadow stays circular while the element's own paint is clipped to a squircle, so the ring
 * does not nest with its fill and the fill's squarer corner pokes out. Draw a ring on a squircle as a pseudo-element
 * stroke clipped with `squircle-stroke()` (see ThemePicker's chosen option).
 */
export function spreadRings(path, text) {
  const source = parse(path, text);
  const found = [];
  const visit = (node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      for (const token of node.text.split(/\s+/).filter(Boolean)) if (spreadRing.test(token) || ringUtility.test(token)) found.push(`${line}: ${token}`);
      if (backgroundRing.test(node.text)) found.push(`${line}: ${node.text.trim().slice(0, 80)}`);
    }
    // An inline outline is not one the squircle plugin redraws as a layer, so it stays circular.
    if (ts.isJsxAttribute(node) && node.name.getText(source) === "style" && node.initializer && ts.isJsxExpression(node.initializer) && node.initializer.expression && ts.isObjectLiteralExpression(node.initializer.expression)) {
      for (const property of node.initializer.expression.properties) {
        if (ts.isPropertyAssignment(property) && outlineStyleKey.test(property.name.getText(source))) found.push(`${source.getLineAndCharacterOfPosition(property.getStart(source)).line + 1}: style ${property.name.getText(source)}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const numericSizeClass = /^!?size-\d+(?:\.\d+)?$/;

/**
 * The `size-<number>` classes in a file's string literals and template text, as "line: token",
 * after any variants (`pointer-fine:size-9`, `[&_svg]:size-4`). `size-ouro-4`, `size-full` and
 * `size-[…]` are not found.
 */
export function numericSizes(path, text) {
  const source = parse(path, text);
  const found = [];
  const visit = (node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      for (const token of node.text.split(/\s+/).filter(Boolean)) {
        if (numericSizeClass.test(token.split(/:(?![^[]*\])/).at(-1))) found.push(`${line}: ${token}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/**
 * The `render` attributes whose value is a function bound by name in the file, as "line: name".
 * Base UI warns in development when such a function's name starts with a capital, and a minifier
 * gives a named function whatever short name it likes; an inline arrow has no name to rename.
 */
export function namedRenderFunctions(path, text) {
  const source = parse(path, text);
  const functions = new Set();
  const renders = [];
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name) functions.add(node.name.text);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) {
      functions.add(node.name.text);
    }
    if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && node.name.text === "render" && node.initializer && ts.isJsxExpression(node.initializer)) {
      const value = node.initializer.expression;
      if (value && ts.isIdentifier(value)) renders.push({ line: source.getLineAndCharacterOfPosition(value.getStart(source)).line + 1, name: value.text });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return renders.filter(({ name }) => functions.has(name)).map(({ line, name }) => `${line}: ${name}`);
}

/** Labels a component shows for a set time on the real clock: CopyButton's and ShareButton's confirmations. */
const timedLabels = ["Copied", "Link copied", "Copy blocked", "Couldn't share"];

/**
 * What a call does to the page's clock, by its callee: `hold` stops it (Vitest's fake timers, a
 * file's fakeClock helper, Playwright's pauseAt and holdClock), `release` lets it run again
 * (useRealTimers, resume), and `record` keeps the toasts as they show (watchToasts). Playwright's
 * `clock.install()` alone holds nothing: its clock runs on as the real one does.
 */
function clockEffect(callee) {
  if (/^(vi\.useFakeTimers|fakeClock|showOnFakeClock|holdClock)$/.test(callee) || /\.clock\.pauseAt$/.test(callee)) return "hold";
  if (/^vi\.useRealTimers$/.test(callee) || /\.clock\.resume$/.test(callee)) return "release";
  if (callee === "watchToasts") return "record";
  return undefined;
}

/**
 * The files git tracks in `root` that match any of `patterns`, as paths from it. A pattern with a double star is
 * read as a glob, where the double star matches no folder too, so one for test/ finds test/a.test.tsx; a plain
 * pathspec needs a folder there and would skip it. A pattern without a double star stays a plain pathspec, whose
 * one star crosses folders (`*.test.ts` is every one).
 */
export function filesMatching(root, ...patterns) {
  const pathspecs = patterns.map((pattern) => (pattern.includes("**") ? `:(glob)${pattern}` : pattern));
  return execFileSync("git", ["ls-files", "--", ...pathspecs], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean);
}

/** The Vitest tests and Playwright specs in registry/, site/, test/ and feel/, as patterns for filesMatching: what timerBoundReads, shortPollTimeouts and directTabPresses read. */
export const suiteFiles = ["registry", "site", "test", "feel"].flatMap((folder) => [`${folder}/**/*.test.ts`, `${folder}/**/*.test.tsx`, `${folder}/**/*.spec.ts`]);

/** The reasons of the `// real clock: <reason>` comments in `text`, in order; one with no reason is no escape. */
export function realClockEscapes(text) {
  return [...text.matchAll(/^[ \t]*\/\/\s*real clock:[ \t]*(\S.*)$/gm)].map((match) => match[1].trim());
}

/** Whether a `// real clock: <reason>` comment leads `node`. */
function leadsEscape(text, node) {
  return (ts.getLeadingCommentRanges(text, node.getFullStart()) ?? []).some((range) => realClockEscapes(text.slice(range.pos, range.end)).length > 0);
}

/**
 * Each `// real clock: <reason>` escape in `text` (the file at `path`), keyed by the file, the
 * titles of the suites and test it is in (` > ` between them) and the whole statement it leads,
 * whitespace collapsed: `path: test: statement`, once per escape. The ratchet counts these keys,
 * so an escape moved to another statement, or added to one already escaped, counts as a new one.
 */
export function realClockEscapeKeys(path, text) {
  const source = parse(path, text);
  const keys = [];
  const testOf = (node) => {
    const titles = [];
    for (let at = node.parent; at; at = at.parent) {
      if (!ts.isCallExpression(at) || !at.arguments[0] || !ts.isStringLiteralLike(at.arguments[0])) continue;
      if (/^(it|test|describe|suite)(\.\w+)*$/.test(at.expression.getText(source))) titles.unshift(at.arguments[0].text);
    }
    return titles.join(" > ");
  };
  const visit = (node) => {
    if (ts.isStatement(node) && !ts.isBlock(node) && leadsEscape(text, node)) keys.push(`${path}: ${testOf(node)}: ${node.getText(source).trim().replace(/\s+/g, " ")}`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return keys;
}

/**
 * The escapes (`realClockEscapeKeys`, lists of keys) the head has more of than the base, counted per
 * key, in files the pull request's description does not name, as { file, message }: an escape lets
 * a wait on the real clock through, so a reviewer sees each one added or moved, as for
 * claims.config.json's.
 */
export function realClockProblems({ base, head, body = "" }) {
  const count = (keys) => keys.reduce((counts, key) => counts.set(key, (counts.get(key) ?? 0) + 1), new Map());
  const before = count([...base]);
  const added = [...count([...head])].filter(([key, n]) => n > (before.get(key) ?? 0)).map(([key]) => key);
  const files = [...new Set(added.map((key) => key.slice(0, key.indexOf(": "))))].filter((file) => !body.includes(file));
  return files.map((file) => {
    const statements = added.filter((key) => key.startsWith(`${file}: `)).map((key) => key.slice(file.length + 2));
    return { file, message: `${file} has a "// real clock:" escape the base does not have, on ${statements.map((statement) => `\`${statement}\``).join(", ")}; name the file in the pull request's description, with why the test means the real clock.` };
  });
}

/** Whether a `toast(message, options)` or `show(message, options)` call has a countdown: no `duration` of 0 or Infinity, and no `action` without a duration. */
function countsDown(call) {
  const options = call.arguments[1];
  if (!options) return true;
  if (!ts.isObjectLiteralExpression(options)) return true;
  const property = (name) => options.properties.find((each) => ts.isPropertyAssignment(each) && ts.isIdentifier(each.name) && each.name.text === name);
  const duration = property("duration");
  if (duration) return !/^(0|Infinity)$/.test(duration.initializer.getText());
  return !property("action");
}

/**
 * The reads in a Vitest test or Playwright spec of a state that lasts a set time on the real
 * clock, as "test name: statement". A wait (`expect.poll`, `expect.element`, or in a spec
 * Playwright's `expect`) is one when it reads a confirmation label (`timedLabels`, and the
 * file's own `copiedLabel` and `failedLabel` values), or, in a file with toasts, a page-wide
 * text or dialog (`page.getByText`, `page.getByRole("dialog")`), which may be a toast; in a spec,
 * also `aria-busy="true"`, `data-status="saving"` or a toast's box. A file has toasts when it
 * imports toast() or the Toaster, or is under site/, whose pages mount one. In a test, a toast
 * with a countdown is one too (`toast()`, or a file's `show()` helper, with no `duration: 0`).
 *
 * A wait for a toast to be gone passes: gone stays gone. Any other read passes when a call before it, and not undone between, holds the clock (`clockEffect`),
 * or records the toasts, for a toast. Comments and strings hold nothing: the calls are read from
 * the syntax tree. A `// real clock: <reason>` comment on the statement, or on one around it,
 * lets it through (`realClockEscapes`).
 */
export function timerBoundReads(path, text) {
  const source = parse(path, text);
  const spec = /\.spec\.ts$/.test(path);
  const labels = new Set([...timedLabels, ...[...text.matchAll(/(?:copiedLabel|failedLabel)=["']([^"']+)["']/g)].map((match) => match[1])]);
  const imports = (pattern) => source.statements.some((statement) => ts.isImportDeclaration(statement) && pattern.test(statement.moduleSpecifier.text));
  const callsToast = imports(/\/lib\/ouro\/toast$/);
  // A spec that opens a Toaster story (`feedback-toast--…`) has toasts too.
  const opensToasts = spec && /["'`]feedback-toast--/.test(text);
  const hasToasts = path.startsWith("site/") || callsToast || opensToasts || imports(/\/components\/ouro\/toast\/toaster$/);
  const calls = (node) => {
    const found = [];
    const visit = (child) => {
      if (ts.isCallExpression(child)) found.push(child);
      ts.forEachChild(child, visit);
    };
    visit(node);
    return found;
  };
  const callee = (call) => call.expression.getText(source).replace(/\s+/g, "");
  // The statement a read is in, and a loop whose one statement that is: an escape leads one of them.
  const loop = (node) => ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node);
  const escaped = (node) => {
    let at = node;
    while (at && !ts.isStatement(at)) at = at.parent;
    if (!at) return false;
    if (leadsEscape(text, at)) return true;
    const parent = at.parent;
    if (parent && loop(parent) && parent.statement === at) return leadsEscape(text, parent);
    if (parent && ts.isBlock(parent) && parent.statements.length === 1 && parent.parent && loop(parent.parent) && parent.parent.statement === parent) return leadsEscape(text, parent.parent);
    return false;
  };
  const found = [];
  // Within the test being checked: the names its Notifications region is kept under.
  let regions = new Set();
  // A read that may be a toast's: a text or dialog on the whole page, or a dialog or text in the toasts' region.
  // The toasts' region: a name it is kept under, or a `getByRole("region", { name: "Notifications" })` call.
  const isRegion = (start) => {
    // A narrowing of the region (first, last, nth, filter, locator) is still in it.
    let expression = start;
    while (ts.isCallExpression(expression) && ts.isPropertyAccessExpression(expression.expression) && /^(first|last|nth|filter|locator)$/.test(expression.expression.name.text)) expression = expression.expression.expression;
    return (ts.isIdentifier(expression) && regions.has(expression.text)) ||
    (ts.isCallExpression(expression) && /(^|\.)getByRole$/.test(callee(expression)) && /^getByRole\(\s*["']region["'][^)]*["']Notifications["']/.test(expression.getText(source).slice(expression.expression.getText(source).lastIndexOf("getByRole"))));
  };
  const toastRead = (call) => {
    const name = callee(call);
    const dialog = call.arguments[0] && ts.isStringLiteralLike(call.arguments[0]) && /^(alert)?dialog$/.test(call.arguments[0].text);
    if (name === "page.getByText" || (name === "page.getByRole" && dialog)) return true;
    if (!ts.isPropertyAccessExpression(call.expression) || !/^getBy(Text|Role)$/.test(call.expression.name.text)) return false;
    return isRegion(call.expression.expression) && (call.expression.name.text === "getByText" || Boolean(dialog));
  };
  const check = (name, body) => {
    regions = new Set();
    const effects = calls(body)
      .map((call) => ({ at: call.getStart(source), effect: clockEffect(callee(call)) }))
      .filter((each) => each.effect)
      .sort((a, b) => a.at - b.at);
    const state = (at) => {
      let held = false;
      let recorded = false;
      for (const each of effects) {
        if (each.at >= at) break;
        if (each.effect === "hold") held = true;
        if (each.effect === "release") held = false;
        if (each.effect === "record") recorded = true;
      }
      return { held, recorded };
    };
    // In a spec, the names a toast locator is kept under: `const toast = page.locator('[data-ouro="toast"]')`.
    const toastNames = new Set();
    // The names the toasts' region is kept under (`page.getByRole("region", { name: "Notifications" })`),
    // and those of a dialog or text read in that region, kept for a later wait.
    const regionNames = regions;
    const readNames = new Set();
    const declare = (node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
        const initializer = node.initializer.getText(source);
        if (/data-ouro="toast"/.test(initializer)) toastNames.add(node.name.text);
        if (isRegion(node.initializer)) regionNames.add(node.name.text);
        else if (hasToasts && calls(node.initializer).some(toastRead)) readNames.add(node.name.text);
      }
      ts.forEachChild(node, declare);
    };
    if (spec) declare(body);
    const flag = (node, label) => {
      if (!escaped(node)) found.push(`${name}: ${label}`);
    };
    const visit = (node) => {
      if (ts.isExpressionStatement(node) || ts.isVariableStatement(node) || ts.isReturnStatement(node)) {
        const inner = calls(node);
        const names = inner.map(callee);
        const waits = names.some((each) => /^expect\.(poll|element)$/.test(each) || (spec && each === "expect"));
        // A count of what a watch recorded (announcements) is no wait on the state itself.
        const counted = names.some((each) => /\.(count|matching)$/.test(each));
        const strings = [];
        const collect = (child) => {
          if (ts.isStringLiteralLike(child)) strings.push(child.text);
          ts.forEachChild(child, collect);
        };
        collect(node);
        const label = !counted && strings.some((each) => labels.has(each));
        const pageRead = inner.some(toastRead);
        const statement = node.getText(source);
        const busy = spec && names.some((each) => /\.toHaveAttribute$/.test(each)) && (/["']aria-busy["'],\s*["']true["']/.test(statement) || /["']data-status["'],\s*["']saving["']/.test(statement));
        const identifiers = [];
        const named = (child) => {
          if (ts.isIdentifier(child)) identifiers.push(child.text);
          ts.forEachChild(child, named);
        };
        named(node);
        const aboutToast = strings.some((each) => each.includes('data-ouro="toast"')) || identifiers.some((each) => toastNames.has(each));
        const readsKept = identifiers.some((each) => readNames.has(each));
        // A wait for a toast to be gone cannot miss it: gone stays gone.
        const gone =
          names.some((each) => /\.(toBeHidden|toHaveCount|not\.toBeInTheDocument)$/.test(each)) &&
          (/\.toBeHidden\(\s*\)/.test(statement) || /\.toHaveCount\(\s*0\s*\)/.test(statement) || /\.not\s*\.toBeInTheDocument\(\s*\)/.test(statement));
        const toastBox = spec && aboutToast && names.some((each) => /\.(toBeVisible|boundingBox)$/.test(each));
        const { held, recorded } = state(node.getStart(source));
        if (!held && ((waits && label) || busy || (waits && hasToasts && (pageRead || readsKept) && !recorded && !gone) || (toastBox && !recorded))) flag(node, statement.split("\n")[0].trim());
      }
      if (callsToast && !spec && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && /^(toast|show)$/.test(node.expression.text) && node.arguments.length > 0 && countsDown(node)) {
        if (!state(node.getStart(source)).held) flag(node, node.getText(source).split("\n")[0].trim());
      }
      ts.forEachChild(node, visit);
    };
    visit(body);
  };
  const aliases = new Set();
  const title = (node) => (ts.isStringLiteralLike(node) ? node.text : node.getText(source));
  const walk = (node, scope) => {
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isIdentifier(node.name)) {
      const root = calleeRoot(node.initializer);
      if (root && (suiteCalls.has(root) || aliases.has(root)) && ts.isCallExpression(node.initializer)) aliases.add(node.name.text);
    }
    if (ts.isCallExpression(node) && node.arguments.length > 1) {
      const root = calleeRoot(node.expression);
      const factory = ts.isPropertyAccessExpression(node.expression) && /^(skipIf|runIf|each|for|extend)$/.test(node.expression.name.text);
      if (root && !factory && (suiteCalls.has(root) || aliases.has(root))) {
        const callee = node.expression.getText(source);
        const named = [...scope, title(node.arguments[0])];
        if (/(^|\.)(describe|suite)\b/.test(callee)) {
          for (const argument of node.arguments.slice(1)) walk(argument, named);
          return;
        }
        const body = node.arguments.find((argument) => ts.isArrowFunction(argument) || ts.isFunctionExpression(argument));
        if (body && !/\.(configure|use|beforeEach|afterEach|beforeAll|afterAll|step|extend|skip|fixme|fail|slow)$/.test(callee)) check(named.join(" > "), body);
        return;
      }
    }
    ts.forEachChild(node, (child) => walk(child, scope));
  };
  walk(source, []);
  return found;
}

/** The timeout the projects give every poll (ouroTestProjects' expect.poll): a poll may not cut it short. */
const pollFloorMs = 10_000;

/**
 * The polls in a test or spec that give up sooner than the projects' 10 s, as "line: statement":
 * `expect.poll(fn, options)` and `expect.element(locator, options)` whose timeout is under 10 000 ms
 * or not a literal, and `vi.waitFor(fn, options)`, whose options may also be a number, and which
 * has no timeout at all (Vitest's 1 s default). Options are read where they are an object literal,
 * or a const of the same file that is one, and a timeout may name a same-file numeric const. A poll
 * that is a deliberate bound says why in a `// short poll: <reason>` comment on the line before its
 * statement, and is left alone.
 */
export function shortPollTimeouts(path, text) {
  const source = parse(path, text);
  const constants = new Map();
  const declare = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) constants.set(node.name.text, node.initializer);
    ts.forEachChild(node, declare);
  };
  declare(source);
  const resolve = (node) => (ts.isIdentifier(node) && constants.has(node.text) ? constants.get(node.text) : node);
  // The timeout the options name: undefined when they leave it out, NaN when it is not a number literal.
  const timeoutOf = (options) => {
    if (!options) return undefined;
    const node = resolve(options);
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (!ts.isObjectLiteralExpression(node)) return NaN;
    const property = node.properties.find((each) => each.name && ts.isIdentifier(each.name) && each.name.text === "timeout");
    if (!property) return undefined;
    const value = resolve(ts.isShorthandPropertyAssignment(property) ? property.name : property.initializer);
    return ts.isNumericLiteral(value) ? Number(value.text) : NaN;
  };
  const isShort = (call) => {
    const timeout = timeoutOf(call.arguments[1]);
    if (timeout === undefined) return call.expression.getText(source).replace(/\s+/g, "") === "vi.waitFor";
    return !(timeout >= pollFloorMs);
  };
  // The statement a poll is in: its `// short poll:` comment leads that statement.
  const statementOf = (node) => {
    let at = node;
    while (!ts.isStatement(at)) at = at.parent;
    return at;
  };
  const found = [];
  const visit = (node) => {
    if (ts.isCallExpression(node) && /^(expect\.(poll|element)|vi\.waitFor)$/.test(node.expression.getText(source).replace(/\s+/g, "")) && isShort(node)) {
      const statement = statementOf(node);
      const escaped = (ts.getLeadingCommentRanges(text, statement.getFullStart()) ?? []).some((range) => /^\/\/\s*short poll:\s*\S/.test(text.slice(range.pos, range.end)));
      if (!escaped) found.push(`${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: ${statement.getText(source).split("\n")[0].trim()}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The Chromium flags that keep macOS from prompting for "Chromium Safe Storage" in Keychain during unattended runs. */
export const requiredChromiumKeychainFlags = ["--use-mock-keychain", "--password-store=basic"];

/**
 * Chromium or Chrome launch sites in a source or config file that omit `--use-mock-keychain` or `--password-store=basic`,
 * as `"line: statement"`:
 * - Playwright `.launch(...)` and `.launchPersistentContext(...)` calls (excluding `webkit.launch(...)` alone and the
 *   shared helper `scripts/chromium-launch.mjs`);
 * - Vitest `@vitest/browser-playwright` `playwright(...)` provider calls;
 * - Playwright Test `devices["Desktop Chrome"]` project definitions;
 * - Direct `spawn` / `execFile` / `spawnSync` / `execFileSync` launches of a Chrome/Chromium/Edge binary.
 */
export function chromiumKeychainFlags(path, text) {
  if (path === "scripts/chromium-launch.mjs" || path.endsWith("/chromium-launch.mjs")) return [];
  const source = parse(path, text);
  const constants = new Map();
  const helperImports = new Set();
  let importsVitestPlaywright = false;
  let mentionsPlaywright = /playwright|BrowserType|\bchromium\b/.test(text);

  const collect = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text;
      if (spec === "@vitest/browser-playwright") importsVitestPlaywright = true;
      if (spec.endsWith("/chromium-launch.mjs") || spec === "./chromium-launch.mjs") {
        const bindings = node.importClause?.namedBindings;
        if (bindings && ts.isNamedImports(bindings)) {
          for (const el of bindings.elements) {
            const orig = (el.propertyName ?? el.name).text;
            if (orig === "CHROMIUM_KEYCHAIN_ARGS" || orig === "chromiumLaunchOptions") helperImports.add(el.name.text);
          }
        }
      }
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      constants.set(node.name.text, node.initializer);
    }
    if (ts.isFunctionDeclaration(node) && node.name && node.body) {
      constants.set(node.name.text, node.body);
    }
    ts.forEachChild(node, collect);
  };
  collect(source);

  const expand = (node, seen = new Set()) => {
    if (!node) return "";
    let out = node.getText(source);
    const refs = (current) => {
      if (ts.isIdentifier(current) && !seen.has(current.text)) {
        if (helperImports.has(current.text)) {
          seen.add(current.text);
          out += ` ${requiredChromiumKeychainFlags.join(" ")}`;
        } else if (constants.has(current.text)) {
          seen.add(current.text);
          out += ` ${expand(constants.get(current.text), seen)}`;
        }
      }
      ts.forEachChild(current, refs);
    };
    refs(node);
    return out;
  };
  const hasFlags = (node) => {
    const resolved = expand(node);
    return requiredChromiumKeychainFlags.every((flag) => resolved.includes(flag));
  };
  const hasAnyFlag = (node) => {
    const resolved = expand(node);
    return requiredChromiumKeychainFlags.some((flag) => resolved.includes(flag));
  };
  const propOf = (obj, name) =>
    obj?.properties?.find((p) => ts.isPropertyAssignment(p) && p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === name)?.initializer;
  const staticBrowserOf = (inst) => {
    const b = propOf(inst, "browser");
    if (!b) return null;
    const raw = ts.isAsExpression(b) ? b.expression : b;
    return ts.isStringLiteral(raw) ? raw.text : null;
  };
  const lineOf = (node) => `${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: ${node.getText(source).split("\n")[0].trim()}`;

  const found = [];
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      // 1. Direct Playwright `.launch(...)` / `.launchPersistentContext(...)`
      if (mentionsPlaywright && ts.isPropertyAccessExpression(callee) && (callee.name.text === "launch" || callee.name.text === "launchPersistentContext")) {
        const receiver = callee.expression.getText(source).replace(/\s+/g, "");
        const webkitOnly = receiver === "webkit" || receiver.endsWith(".webkit");
        const optionsArg = callee.name.text === "launchPersistentContext" ? node.arguments[1] : node.arguments[0];
        if (!webkitOnly && !hasFlags(optionsArg)) found.push(lineOf(node));
      }
      // 2. Vitest `@vitest/browser-playwright` `playwright(...)`
      if (importsVitestPlaywright && ts.isIdentifier(callee) && callee.text === "playwright") {
        // When `playwright(...)` sits directly as `provider:` inside an instance `{ browser: "webkit", provider: ... }`,
        // it must NOT carry Chromium flags (Linux WebKit rejects unknown CLI options).
        const prop = ts.isPropertyAssignment(node.parent) && ts.isIdentifier(node.parent.name) && node.parent.name.text === "provider" ? node.parent : null;
        const owner = prop && ts.isObjectLiteralExpression(prop.parent) ? prop.parent : null;
        const instBrowser = owner ? staticBrowserOf(owner) : null;
        if (instBrowser === "webkit") {
          if (hasAnyFlag(node.arguments[0])) found.push(lineOf(node));
        } else {
          const instances = owner && propOf(owner, "instances");
          if (instances && ts.isArrayLiteralExpression(instances)) {
            const elements = instances.elements.filter(ts.isObjectLiteralExpression);
            const inherited = elements.filter((el) => !propOf(el, "provider"));
            const inheritsChromium = inherited.some((el) => staticBrowserOf(el) !== "webkit");
            const inheritsWebkit = inherited.some((el) => staticBrowserOf(el) === "webkit");
            if (inheritsChromium && !hasFlags(node.arguments[0])) found.push(lineOf(node));
            if (inheritsWebkit && hasAnyFlag(node.arguments[0])) found.push(lineOf(node));
          } else if (!hasFlags(node.arguments[0])) {
            found.push(lineOf(node));
          }
        }
      }
      // 3. Direct `spawn`/`execFile` of a Chrome/Chromium/Edge binary
      const calleeName = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : "";
      if (/^(spawn|spawnSync|execFile|execFileSync)$/.test(calleeName) && node.arguments.length >= 2) {
        const bin = node.arguments[0].getText(source);
        if (/\b(chrome|chromium|msedge|edge|google-chrome)\b/i.test(bin) && !hasFlags(node.arguments[1])) {
          found.push(lineOf(node));
        }
      }
    }
    // 4. Vitest `browser: { instances: [...] }` where an instance inherits a shared helper or omits its own Chromium flags
    if (importsVitestPlaywright && ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === "browser" && ts.isObjectLiteralExpression(node.initializer)) {
      const parentProvider = propOf(node.initializer, "provider");
      const instances = propOf(node.initializer, "instances");
      if (instances && ts.isArrayLiteralExpression(instances)) {
        for (const el of instances.elements) {
          if (!ts.isObjectLiteralExpression(el)) continue;
          const b = staticBrowserOf(el);
          const ownProvider = propOf(el, "provider");
          const effective = ownProvider ?? parentProvider;
          if (!effective) continue;
          if (b === "chromium" && !hasFlags(effective)) found.push(lineOf(el));
          if (b === "webkit" && hasAnyFlag(effective)) found.push(lineOf(el));
        }
      }
    }
    // 5. Playwright Test `...devices["Desktop Chrome"]` inside a `use: { ... }` object literal
    if (ts.isSpreadAssignment(node) && /devices\[\s*["']Desktop Chrome["']\s*\]/.test(node.expression.getText(source))) {
      const obj = node.parent;
      if (ts.isObjectLiteralExpression(obj) && !hasFlags(obj)) found.push(lineOf(node));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
