import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build, preview } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { chromium } from "playwright";

const config = {
  configFile: false,
  root: resolve(".tmp"),
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": process.cwd() } },
  build: {
    outDir: "component-proof-dist",
    emptyOutDir: false,
    rollupOptions: { input: resolve(".tmp/component-clearance-proof.html") },
  },
  preview: { host: "127.0.0.1", port: 0 },
};

const cases = {
  picker: { root: '[data-ouro="emoji-picker"]', target: '[data-ouro-part="skin-tone"]', states: ["rest", "hover", "focus"] },
  "picker-emoji": { component: "picker", root: '[data-ouro="emoji-picker"]', target: '[data-ouro-part="emoji"][aria-label="wave"]' },
  "picker-tones": { component: "picker", root: '[data-ouro="emoji-picker"]', target: '[data-ouro-part="tone"][aria-checked="true"]', states: ["focus"] },
  "picker-tones-bottom": { component: "picker", root: '[data-ouro="emoji-picker"]', target: '[data-ouro-part="tone"][aria-checked="true"]', states: ["focus"], scrollBottom: true },
  "picker-small": { component: "picker", small: true, root: '[data-ouro="emoji-picker"]', target: '[data-ouro-part="skin-tone"]', states: ["rest"] },
  "picker-small-tones": { component: "picker", small: true, root: '[data-ouro="emoji-picker"]', target: '[data-ouro-part="tone"][aria-checked="true"]', states: ["focus"] },
  header: { root: '[data-ouro="chat-header"]', target: '[data-ouro-part="back"]', states: ["rest", "hover", "focus"] },
  composer: { root: '[data-ouro="composer"]', target: '[data-ouro-part="send"]', states: ["rest", "hover", "focus"] },
  field: { root: '[data-ouro="text-field"]', target: '[data-ouro-part="show-password"]', states: ["rest", "hover", "focus"] },
  popover: { root: '[data-ouro="popover"]', target: '[data-ouro-part="close"]', states: ["focus"] },
  "popover-action": { component: "popover", root: '[data-ouro="popover"]', target: "button:has-text('Copy link')", states: ["rest", "hover", "focus"] },
};

await build(config);
const server = await preview(config);
let browser;
try {
  const address = server.httpServer.address();
  if (!address || typeof address === "string") throw new Error("Vite preview did not open a local port");
  browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ["--hide-scrollbars"] });
  const page = await browser.newPage({ viewport: { width: 390, height: 600 }, deviceScaleFactor: 2 });
  for (const [component, selectors] of Object.entries(cases)) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(component)) continue;
    for (const theme of ["light", "dark"]) {
      for (const version of ["before", "after"]) {
        for (const state of selectors.states ?? ["hover", "focus"]) {
          const query = new URLSearchParams({ component: selectors.component ?? component });
          if (selectors.small) query.set("small", "");
          if (version === "before") query.set("before", "");
          if (theme === "dark") query.set("dark", "");
          await page.goto(`http://127.0.0.1:${address.port}/component-clearance-proof.html?${query}`);
          if (component.startsWith("picker")) await page.getByRole("button", { name: "React" }).click();
          if (component.includes("tones")) await page.locator('[data-ouro-part="skin-tone"]').click();
          if (component.startsWith("popover")) await page.getByRole("button", { name: "Share link" }).click();
          const root = page.locator(selectors.root);
          const target = root.locator(selectors.target);
          await target.waitFor({ state: component === "popover" ? "attached" : "visible" });
          if (state === "hover") await target.hover();
          else if (state === "focus") {
            await page.keyboard.press("ArrowRight");
            await target.evaluate((element) => element.focus({ preventScroll: true, focusVisible: true }));
            assert.equal(await target.evaluate((element) => element.matches(":focus-visible")), true);
            await target.waitFor({ state: "visible" });
            if (component === "popover") {
              assert.equal(await target.evaluate((element) => getComputedStyle(element).outlineStyle), "solid");
            }
          }
          if (component === "composer" && state !== "rest") {
            await page.locator('[data-ouro="tooltip"]').waitFor({ state: "visible" });
          }
          if (component === "picker-emoji") {
            await page.getByText("wave", { exact: true }).waitFor({ state: "visible" });
          }
          if (selectors.scrollBottom) {
            await root.locator(".overflow-y-auto").evaluate((element) => { element.scrollTop = element.scrollHeight; });
          }
          const name = `.tmp/component-beauty-${component}-${version}-${theme}-${state}`;
          await page.screenshot({ path: `${name}.png`, animations: "disabled" });
          const box = await root.boundingBox();
          if (!box) throw new Error(`${component} has no visible box`);
          const boxes = [box];
          if (component.startsWith("picker") || component.startsWith("popover")) {
            const trigger = page.locator("button").filter({ hasText: component.startsWith("picker") ? /^React$/ : /^Share link$/ });
            const triggerBox = await trigger.boundingBox();
            if (triggerBox) boxes.push(triggerBox);
          }
          const tooltip = page.locator('[data-ouro="tooltip"]');
          if (await tooltip.isVisible()) {
            const tooltipBox = await tooltip.boundingBox();
            if (tooltipBox) boxes.push(tooltipBox);
          }
          const x = Math.max(0, Math.min(...boxes.map((item) => item.x)) - 8);
          const y = Math.max(0, Math.min(...boxes.map((item) => item.y)) - 8);
          const right = Math.min(390, Math.max(...boxes.map((item) => item.x + item.width)) + 8);
          const bottom = Math.min(600, Math.max(...boxes.map((item) => item.y + item.height)) + 8);
          await page.screenshot({
            path: `${name}-detail.png`,
            animations: "disabled",
            clip: { x, y, width: right - x, height: bottom - y },
          });
          console.log(`${component}, ${version}, ${theme}, ${state}: captured the production renderer at double density`);
        }
      }
    }
  }
} finally {
  if (browser) await browser.close();
  await new Promise((resolveClose, reject) => server.httpServer.close((error) => error ? reject(error) : resolveClose()));
}
