// What opening does to the page behind: the writes it makes outside the popup, and what each kind of write costs on its own.
import * as playwright from "@playwright/test";
import { preview } from "vite";
const server = await preview({ root: "probe", configFile: "probe/vite.config.ts", preview: { port: 4180, strictPort: true, host: "127.0.0.1" } });
const behind = process.env.BEHIND ?? 1000;
for (const engine of (process.env.ENGINES ?? "webkit,chromium").split(",")) {
  const browser = await playwright[engine].launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`http://127.0.0.1:4180/?x&behind=${behind}`);
  await page.waitForTimeout(1500);
  const writes = await page.evaluate(async () => {
    const log = [];
    const mo = new MutationObserver((records) => {
      for (const r of records) {
        if (r.target.closest?.("[data-base-ui-portal]")) continue;
        const where = r.target.nodeName + (r.target.id ? `#${r.target.id}` : "");
        log.push(r.type === "attributes" ? `${where} ${r.attributeName}: ${r.oldValue} -> ${r.target.getAttribute(r.attributeName)}` : `${where} +${[...r.addedNodes].map((n) => (n.outerHTML ?? n.nodeName).slice(0, 160))} -${r.removedNodes.length}`);
      }
    });
    mo.observe(document, { subtree: true, attributes: true, attributeOldValue: true, childList: true });
    dispatchEvent(new KeyboardEvent("keydown", { key: "F2" }));
    await new Promise((r) => setTimeout(r, 800));
    mo.disconnect();
    return log;
  });
  console.log(`\n## ${engine}: writes outside the popup on opening\n${writes.join("\n")}`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(700);
  const costs = await page.evaluate(() => {
    const flush = () => { getComputedStyle(document.querySelector("main div:last-child p")).color; return document.body.offsetHeight; };
    const root = document.getElementById("root");
    const input = Object.assign(document.createElement("input"), { className: "ouro-input" });
    const link = document.querySelector("main a");
    const empty = document.createElement("div");
    const kinds = {
      "nothing": [() => {}, () => {}],
      "body: append an empty div": [() => document.body.append(empty), () => empty.remove()],
      "body: append an input": [() => document.body.append(input), () => {}],
      "focus the input": [() => input.focus({ preventScroll: true }), () => input.blur()],
      "focus a link in the page": [() => link.focus({ preventScroll: true }), () => link.blur()],
      "#root aria-hidden": [() => root.setAttribute("aria-hidden", "true"), () => root.removeAttribute("aria-hidden")],
      "#root data-base-ui-inert": [() => root.setAttribute("data-base-ui-inert", ""), () => root.removeAttribute("data-base-ui-inert")],
      "#root inert": [() => root.setAttribute("inert", ""), () => root.removeAttribute("inert")],
      "body overflow hidden": [() => { document.body.style.overflow = "hidden"; }, () => { document.body.style.overflow = ""; }],
      "html overflow hidden": [() => { document.documentElement.style.overflow = "hidden"; }, () => { document.documentElement.style.overflow = ""; }],
      "html scrollbar-gutter": [() => { document.documentElement.style.scrollbarGutter = "stable"; }, () => { document.documentElement.style.scrollbarGutter = ""; }],
      "html overscroll-behavior": [() => { document.documentElement.style.overscrollBehavior = "contain"; }, () => { document.documentElement.style.overscrollBehavior = ""; }],
      "html a data attribute": [() => document.documentElement.setAttribute("data-x", ""), () => document.documentElement.removeAttribute("data-x")],
      "html data-base-ui-scroll-locked": [() => document.documentElement.setAttribute("data-base-ui-scroll-locked", ""), () => document.documentElement.removeAttribute("data-base-ui-scroll-locked")],
      "html a custom property": [() => document.documentElement.style.setProperty("--x", "1px"), () => document.documentElement.style.removeProperty("--x")],
      "body user-select none": [() => { document.body.style.userSelect = "none"; document.body.style.webkitUserSelect = "none"; }, () => { document.body.style.userSelect = ""; document.body.style.webkitUserSelect = ""; }],
      "head: append a style": [() => { document.head.append(Object.assign(document.createElement("style"), { id: "p", textContent: ".zzz{color:red}" })); }, () => document.getElementById("p").remove()],
    };
    const out = {};
    for (const [name, [on, off]] of Object.entries(kinds)) {
      const each = [];
      for (let i = 0; i < 9; i++) {
        flush();
        const at = performance.now(); on(); flush(); each.push(performance.now() - at);
        off(); flush();
      }
      each.sort((a, b) => a - b);
      out[name] = each[4];
    }
    return out;
  });
  console.log(`\n## ${engine}: cost of one write, ${behind} rows behind (median of 9, ms)`);
  for (const [name, ms] of Object.entries(costs)) console.log(`${ms.toFixed(1).padStart(7)}  ${name}`);
  await browser.close();
}
await server.close();
process.exit(0);
