import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { commentUtilities, excludedWords, scannedFiles } from "./comment-utilities.mjs";

test("comment utilities: a utility only a comment spells is found, with the file that spells it", async () => {
  const found = await commentUtilities([
    { path: "registry/ouro/a.tsx", text: '// Its soft corners, antialiased, read heavier.\nexport const a = "rounded-ouro-lg";\n' },
    { path: "registry/ouro/b.tsx", text: '/* antialiased again */\nexport const b = 1;\n' },
  ]);
  assert.deepEqual(found, [{ word: "antialiased", files: ["registry/ouro/a.tsx", "registry/ouro/b.tsx"] }]);
});

test("comment utilities: a word used as a class, kept out by the stylesheet, shown in an @example, or no utility at all is not found", async () => {
  const files = [
    // Used outside a comment, so the comment adds no rule.
    { path: "registry/ouro/a.tsx", text: '// The outline, and a surface for the scroller: [--ouro-scroller-surface:var(--card)].\nexport const a = "outline [--ouro-scroller-surface:var(--card)]";\n' },
    // Kept out by the site's @source not inline.
    { path: "registry/ouro/b.tsx", text: "// It eases with ease-out.\nexport const b = 1;\n" },
    // A JSDoc example shows real class names on purpose.
    { path: "registry/ouro/c.tsx", text: '/**\n * A box.\n *\n * @example\n * <Box className="max-w-md mt-6" />\n */\nexport const c = 1;\n' },
    // Prose that is no utility, and a claim's check pattern.
    { path: "registry/ouro/d.tsx", text: '/**\n * Holds the reader\'s place.\n * @claim "Holds" a.test.ts verify:fileLine(a.ts, /h-dvh/)\n */\nexport const d = 1;\n' },
  ];
  assert.deepEqual(await commentUtilities(files, new Set(["ease-out"])), []);
});

test("comment utilities: excludedWords reads the site stylesheet's @source not inline lists", () => {
  assert.deepEqual([...excludedWords('@source not inline("{a,b-2,c:d,bottom-[calc(1rem+max(1rem,env(x)))]}");\n@source not inline("{e}");')], ["a", "b-2", "c:d", "bottom-[calc(1rem+max(1rem,env(x)))]", "e"]);
});

test("comment utilities: no comment in a shipped registry or site source compiles a rule nothing applies", async () => {
  const files = scannedFiles().map((path) => ({ path, text: readFileSync(path, "utf8") }));
  assert.ok(files.length > 300, `${files.length} files scanned`);
  const found = await commentUtilities(files, excludedWords(readFileSync("site/src/styles.css", "utf8")));
  assert.deepEqual(
    found,
    [],
    found.map(({ word, files: where }) => `"${word}" in a comment in ${where.join(", ")} compiles into CSS as a Tailwind utility. Fix: reword the comment, or, for a word the site's own prose needs, add it to @source not inline in site/src/styles.css.`).join("\n"),
  );
});
