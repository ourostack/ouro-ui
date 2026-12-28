import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { offlineProxy } from "./offline-browser.mjs";
import { treeFiles } from "./tree.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// The projects vitest.config.ts adds only for some jobs: read the config with all of them.
Object.assign(process.env, { OURO_THEMES: "1", OURO_CONFORMANCE: "1", OURO_PAINT: "1", CI_VISUAL: "1" });

test("every browser a Vitest project launches reaches only this machine, and keeps its own launch options", async () => {
  const { default: config } = await import("../vitest.config.ts");
  const launches = config.test.projects.flatMap(({ test: { name, browser } }) =>
    browser.instances.map((instance) => ({ name: `${name}/${instance.browser}`, options: (instance.provider ?? browser.provider).options.launchOptions })),
  );
  assert.deepEqual(
    launches.map(({ name }) => name).sort(),
    ["conformance/chromium", "ouro-chromium/chromium", "ouro-touch/chromium", "ouro-webkit/webkit", "paint/chromium", "paint/webkit", "site/chromium", "themes-contrast/chromium", "themes/chromium", "visual/chromium", "visual/webkit"],
  );
  for (const { name, options } of launches) {
    assert.deepEqual(options.proxy, offlineProxy, name);
    if (name.endsWith("/chromium")) assert.ok(options.args.includes("--use-mock-keychain"), name);
  }
  const touch = config.test.projects.find((project) => project.test.name === "ouro-touch").test.browser.provider.options;
  assert.equal(touch.contextOptions.hasTouch, true);
  assert.ok(touch.launchOptions.args.includes("--site-per-process"));
});

test("every Playwright config's browsers reach only this machine", async () => {
  const configs = [...treeFiles(root)].filter((file) => /(^|\/)playwright[^/]*\.config\.ts$/.test(file) && !file.startsWith("test/") && !file.includes("/runs/"));
  assert.ok(configs.includes("playwright.config.ts") && configs.includes("playwright.latency.config.ts"), configs.join(", "));
  for (const file of configs) {
    const { default: config } = await import(join(root, file));
    assert.deepEqual(config.use?.proxy, offlineProxy, file);
    for (const project of config.projects) assert.ok(!("proxy" in (project.use ?? {})), `${file}: ${project.name} sets a proxy of its own`);
  }
});
