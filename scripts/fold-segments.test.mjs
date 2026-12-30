/* global document, window */
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { build } from "vite";
import { launchBrowser } from "./chromium-launch.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

async function pageScript() {
  const result = await build({
    root,
    configFile: false,
    logLevel: "silent",
    resolve: { alias: { "@": root } },
    build: { write: false, rollupOptions: { input: join(root, "scripts/fixtures/fold-segments-page.tsx") } },
  });
  return (Array.isArray(result) ? result[0] : result).output.find((chunk) => chunk.type === "chunk" && chunk.isEntry).code;
}

// The component tests stub the segments, because Chrome reports none to a page in a frame. This is the browser's own API.
test("useFoldPosture follows the fold Chrome itself reports, as a screen bends, turns and opens flat", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage();
    const cdp = await page.context().newCDPSession(page);
    const screen = (width, height, displayFeature) =>
      cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true, ...(displayFeature && { displayFeature }) });
    const says = (text) => page.waitForFunction((want) => document.querySelector("output")?.textContent === want, text);
    await page.setContent('<!doctype html><meta name="viewport" content="width=device-width"><style>body { margin: 0 }</style>');
    await screen(840, 700);
    await page.evaluate(() => {
      window.resizes = 0;
      window.addEventListener("resize", () => (window.resizes += 1));
    });
    await page.addScriptTag({ content: await pageScript(), type: "module" });
    await says("single");

    const before = await page.evaluate(() => window.resizes);
    await screen(840, 700, { orientation: "vertical", offset: 410, maskLength: 20 });
    await says('book {"x":396,"y":0,"width":48,"height":700}');
    assert.equal(await page.evaluate(() => window.resizes), before, "bending the screen resized the page, so this no longer checks a fold that comes without a resize");

    await screen(700, 840, { orientation: "horizontal", offset: 420, maskLength: 0 });
    await says('tabletop {"x":0,"y":396,"width":700,"height":48}');

    await screen(700, 840);
    await says("single");
  } finally {
    await browser.close();
  }
});
