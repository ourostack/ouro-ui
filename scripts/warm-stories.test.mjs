import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { WarmStories } from "../test/warm-stories.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

/** What the warm-up asks a project's Vite server for, with `imports` as the module graph. */
async function warmed(name, imports = {}) {
  const asked = [];
  const client = {
    warmupRequest: async (url) => void asked.push(url),
    moduleGraph: { getModuleByUrl: async (url) => ({ importedModules: (imports[url] ?? []).map((imported) => ({ url: imported })) }) },
  };
  await new WarmStories().onBrowserInit({ name, config: { root }, browser: { vite: { environments: { client } } } });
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
  assert.deepEqual(missing, [], "each address names a file, so the test page's own request finds it warm");
});

test("the warm-up leaves the site's project alone", async () => {
  assert.deepEqual(await warmed("site (chromium)"), []);
});
