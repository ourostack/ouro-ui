/* global Buffer */
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const probe = join(root, "scripts/fixtures/dev-strip-probe.ts");
const appProbe = join(root, "scripts/fixtures/dev-strip-app-probe.ts");
const emojiProbe = join(root, "scripts/fixtures/dev-strip-emoji-probe.ts");

// Peer dependencies stay external, so the output is only Ouro UI's code.
const external = [/^react($|\/)/, /^react-dom($|\/)/, /^@base-ui\/react($|\/)/, /^motion($|\/)/];

// Vite in app mode statically replaces process.env.NODE_ENV, as a consumer's build does.
// `input` is either the helper probe (the dev helpers themselves) or the app probe (the
// components, imported from the registry source as an app that installed them would).
// With `chunks`, the code of every chunk the build writes, joined: the app probe's components load
// some of their parts lazily (Sheet, Menu), and an app ships those chunks too.
async function bundle(mode, input = probe, { chunks = false } = {}) {
  // Vite builds always set NODE_ENV=production, whatever the mode; the control sets it explicitly.
  const define = mode === "development" ? { "process.env.NODE_ENV": '"development"' } : {};
  const result = await build({
    root,
    configFile: false,
    logLevel: "silent",
    mode,
    define,
    resolve: { alias: { "@": root } },
    build: {
      write: false,
      minify: mode === "production",
      rollupOptions: { input, external: input === appProbe ? external : [], preserveEntrySignatures: "strict" },
    },
  });
  const output = (Array.isArray(result) ? result[0] : result).output;
  if (chunks) return output.filter((chunk) => chunk.type === "chunk").map((chunk) => chunk.code).join("\n");
  return output.find((chunk) => chunk.type === "chunk" && chunk.isEntry).code;
}

const load = (code) => import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

// Short hint literals passed as hook arguments (such as PROBE_HINT) stay in the bundle:
// they are call-site arguments outside any guard. The messages and logic are removed.
const DEV_STRINGS = [
  "Fix:",
  "PROBE_PROBLEM_TEXT",
  "PROBE_FIX_TEXT",
  "PROBE_THROW_FIX",
  "sets appearance",
];

test("a Vite development bundle still contains the dev messages (control)", async () => {
  const code = await bundle("development");
  for (const text of DEV_STRINGS) assert.ok(code.includes(text), `missing ${text}`);
});

test("a Vite production bundle removes every dev message string", async () => {
  const code = await bundle("production");
  for (const text of DEV_STRINGS) assert.ok(!code.includes(text), `still contains ${text}`);
});

// The Fix code each component builds for an appearance class, and the message text.
const APP_DEV_STRINGS = [
  "Toaster owns toast-content alignment",
  "Fix:",
  "sets appearance",
  "className is for layout only",
  'tone="',
  'size="',
  ":root { --radius",
  "<Text><strong>",
  'align="center"',
  "is not a prop",
  "is not a tone",
  "is not a variant",
  "without href",
  "Pass trigger={<Button>",
  "aria-label=\"Actions for Ana's message\"",
  "…</Menu></MenuBar>",
  "move the children into items",
  "<SheetPortal><SheetBackdrop />",
  "onOpenChange={setOpen}",
  "snapPoints={[0.5, 1]}",
  ":root { --popover",
  "a Dialog is centered",
  "result is not a prop",
  "formErrors(answer, messages, { key: acceptedAnswerKey })",
  "select only this form's display messages",
  "<DialogPortal><DialogBackdrop />",
  "onConfirm rejected",
  "setError(error.message)",
  "<ConfirmDialog tone=",
  "ran outside an event handler",
  "measureInteraction(\"",
  "<MenuItem>Edit</MenuItem>",
  "<DialogTitle>",
];

test("a Vite development bundle of the components keeps their dev messages (control)", async () => {
  const code = await bundle("development", appProbe, { chunks: true });
  for (const text of APP_DEV_STRINGS) assert.ok(code.includes(text), `missing ${text}`);
});

test("a Vite production bundle of the components (Button with a bad className) has no dev message text", async () => {
  const code = await bundle("production", appProbe, { chunks: true });
  assert.ok(code.includes("bg-red-500"), "the probe's className should survive");
  for (const text of APP_DEV_STRINGS) assert.ok(!code.includes(text), `still contains ${text}`);
});

test("in a production bundle devWarn is silent and devThrow carries no fix", async () => {
  const mod = await load(await bundle("production"));
  const warnings = [];
  const original = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    mod.warnProbe();
  } finally {
    console.warn = original;
  }
  assert.deepEqual(warnings, []);
  assert.throws(() => mod.throwProbe(), {
    message: "[ouro-ui] Sheet.Title: PROBE_THROW_PROBLEM",
  });
});

const REBUILD_TEXT = "the index of the same emoji was built";

/** What `run` writes with console.warn. */
function warningsOf(run) {
  const warnings = [];
  const original = console.warn;
  console.warn = (...args) => warnings.push(args.join(" "));
  try {
    run();
  } finally {
    console.warn = original;
  }
  return warnings;
}

test("a Vite development bundle warns once when the same emoji are indexed again and again (control)", async () => {
  const mod = await load(await bundle("development", emojiProbe));
  const warnings = warningsOf(() => mod.rebuildProbe(20));
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes(REBUILD_TEXT), warnings[0]);
});

test("in a production bundle the emoji index never warns about rebuilds and carries no message", async () => {
  const code = await bundle("production", emojiProbe);
  assert.ok(!code.includes(REBUILD_TEXT), "still contains the rebuild message");
  const mod = await load(code);
  assert.deepEqual(
    warningsOf(() => mod.rebuildProbe(20)),
    [],
  );
});
