import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { URL, fileURLToPath } from "node:url";
import { scratchDir } from "./scratch.mjs";
import { WarmStories } from "../test/warm-stories.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

/** What the warm-up asks a project's Vite server for, with `imports` as the module graph. */
async function warmed(name, imports = {}, from = root) {
  const asked = [];
  const client = {
    warmupRequest: async (url) => void asked.push(url),
    moduleGraph: { getModuleByUrl: async (url) => ({ importedModules: (imports[url] ?? []).map((imported) => ({ url: imported })) }) },
  };
  await new WarmStories().onBrowserInit({ name, config: { root: from }, browser: { vite: { environments: { client } } } });
  return asked;
}

test("the warm-up transforms the Ouro check rules every shard runs over its stories, which no story imports, and what they import", async () => {
  const rule = "/registry/ouro/check/design-check.ts";
  const asked = await warmed("ouro-chromium (chromium)", { [rule]: ["/registry/ouro/check/only-a-rule-imports-this.ts", "/node_modules/a.js"] });
  assert.ok(asked.includes(rule));
  assert.ok(asked.includes("/registry/ouro/check/only-a-rule-imports-this.ts"));
  assert.ok(!asked.includes("/node_modules/a.js"));
  assert.equal(new Set(asked).size, asked.length, "no module twice");
  const missing = asked.filter((url) => !url.includes("only-a-rule") && !existsSync(join(root, url)));
  const imported = [...readFileSync(join(root, "test/check-story.ts"), "utf8").matchAll(/^import (?!type).*registry\/ouro\/check\/([\w-]+)/gm)].map(([, name]) => name);
  assert.ok(imported.length > 10, `found ${imported.length} rules`);
  assert.deepEqual(imported.filter((name) => !asked.some((url) => url.startsWith(`/registry/ouro/check/${name}.`))), [], "every rule the story check imports is warmed");
  assert.deepEqual(missing, [], "each address names a file, so the test page's own request finds it warm");
});

test("the warm-up finds a check rule however its import is written and whichever helper imports it", async () => {
  const dir = scratchDir("warm-stories-");
  const files = {
    "test/stories.test.tsx": 'import { it } from "vitest";\nimport { a } from "./a.ts";\n',
    "test/a.ts": 'import {\n  alias,\n} from "@/registry/ouro/check/alias";\nimport { b } from "./b";\nimport type { T } from "@/registry/ouro/check/type-only";\n',
    "test/b.ts": 'import css from "./b.css?raw";\nexport const card = ".card";\nconst later = () => import("@/registry/ouro/check/dynamic");\nimport { relative } from "../registry/ouro/check/relative.mts";\nimport { a } from "./a.ts";\n',
    "test/b.css": "",
    "registry/ouro/check/alias.ts": "",
    "registry/ouro/check/dynamic.ts": "",
    "registry/ouro/check/relative.mts": "",
    "registry/ouro/check/type-only.ts": "",
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  assert.deepEqual((await warmed("ouro-webkit (webkit)", {}, dir)).sort(), ["/registry/ouro/check/alias.ts", "/registry/ouro/check/dynamic.ts", "/registry/ouro/check/relative.mts"]);
  writeFileSync(join(dir, "test/b.ts"), 'import { gone } from "@/registry/ouro/check/gone";\n');
  await assert.rejects(warmed("ouro-webkit (webkit)", {}, dir), /test\/b\.ts imports @\/registry\/ouro\/check\/gone, which names no file/);
});

test("the warm-up leaves the site's project alone", async () => {
  assert.deepEqual(await warmed("site (chromium)"), []);
});
