import assert from "node:assert/strict";
import { createServer } from "node:http";
import { dirname, extname, join } from "node:path";
import { after, before, test } from "node:test";
import { URL, fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { chromium, firefox, webkit } from "playwright";
import { build } from "vite";
import { launchBrowser } from "./chromium-launch.mjs";

// A production build, because what a browser does with an import that failed depends on how the code was split into files
// (ourostack/ouro-ui#7432). WebKit remembers that a file's dependency failed until the page reloads, and asks for nothing on
// the next import. Every browser here asks again when the imported file itself failed.

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };
const files = new Map();
/** The files a press on a phone needs beyond the page's own, the imported one first. */
let lazy = [];
let down;
let origin;

const server = createServer((req, res) => {
  const name = new URL(req.url, "http://localhost").pathname.slice(1);
  if (name === down) return void req.socket.destroy();
  if (!files.has(name)) return void res.writeHead(404).end();
  res.writeHead(200, { "content-type": types[extname(name)] ?? "application/octet-stream", "cache-control": "no-store" }).end(files.get(name));
});

before(async () => {
  const { output } = await build({
    root: join(root, "scripts/fixtures/failed-import"),
    configFile: false,
    logLevel: "error",
    plugins: [tailwindcss()],
    resolve: { alias: { "@": root } },
    // The sheet's styles in a file of their own, so the imported file has a dependency only it loads, as it does in an app
    // where two parts loaded on demand share code.
    build: { write: false, rolldownOptions: { output: { codeSplitting: { groups: [{ name: "sheet-dependency", test: /sheet-styles\.ts$/ }] } } } },
  });
  for (const f of output) files.set(f.fileName, f.type === "chunk" ? f.code : f.source);
  const chunks = new Map(output.filter((f) => f.type === "chunk").map((c) => [c.fileName, c]));
  const graph = (name, seen = new Set()) => {
    if (!seen.has(name)) {
      seen.add(name);
      for (const next of chunks.get(name).imports) graph(next, seen);
    }
    return seen;
  };
  const page = graph([...chunks.values()].find((c) => c.isEntry).fileName);
  lazy = [...graph([...chunks.keys()].find((name) => name.includes("sheet-lazy")))].filter((name) => !page.has(name));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

const popup = '[data-ouro="sheet"], [data-ouro="popover"]';

/** Opens the popover, reads the form it took, and closes it. */
async function press(page) {
  await page.getByRole("button", { name: "Open" }).click();
  const form = await page.locator(popup).first().getAttribute("data-ouro");
  await page.keyboard.press("Escape");
  await page.locator(popup).first().waitFor({ state: "detached" });
  return form;
}

/** Presses until the sheet opens, as a person coming back to it would, for as long as a slow machine may take. */
async function opensAsSheet(page) {
  const end = Date.now() + 15_000;
  while (Date.now() < end) if ((await press(page)) === "sheet") return true;
  return false;
}

for (const browserType of [chromium, webkit, firefox]) {
  test(`a phone's overlay opens while its sheet's code can't load, and as a sheet once it can, in ${browserType.name()}`, { timeout: 120_000 }, async (t) => {
    assert.ok(lazy.slice(1).some((name) => name.includes("sheet-dependency")), `the sheet's code is split into files, so a dependency can fail: ${lazy}`);
    const browser = await launchBrowser(browserType);
    t.after(() => browser.close());
    for (const file of lazy) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      down = file;
      const failed = page.waitForEvent("requestfailed", (request) => request.url().endsWith(file));
      await page.goto(origin + "/index.html");
      await failed;
      assert.equal(await press(page), "popover", `${file} down`);

      down = undefined;
      // WebKit keeps a dependency's failure for the life of the page, so there the way back is a reload.
      const remembers = browserType === webkit && file !== lazy[0];
      if (remembers) {
        assert.ok(["popover", "sheet"].includes(await press(page)), `${file} back`);
        await page.reload();
      }
      assert.ok(await opensAsSheet(page), `${file} back${remembers ? ", after a reload" : ""}`);
      await page.close();
    }
  });
}
