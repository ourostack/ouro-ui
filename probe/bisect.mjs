// Which CSS rules make WebKit restyle the page when an element is added to <body>? Deletes rules and times the write again.
import * as playwright from "@playwright/test";
import { preview } from "vite";
const server = await preview({ root: "probe", configFile: "probe/vite.config.ts", preview: { port: 4181, strictPort: true, host: "127.0.0.1" } });
const browser = await playwright[process.env.ENGINE ?? "webkit"].launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const url = "http://127.0.0.1:4181/?x&behind=1000";
const load = async () => { await page.goto(url); await page.waitForTimeout(1200); };
await page.addInitScript(() => {
  const leaves = () => {
    const out = [];
    const walk = (parent) => { for (let i = 0; i < parent.cssRules.length; i++) { const r = parent.cssRules[i]; if (r.selectorText !== undefined) out.push([parent, i, r]); else if (r.cssRules) walk(r); } };
    for (const s of document.styleSheets) walk(s);
    return out;
  };
  window.list = () => leaves().map(([, , r]) => r.selectorText + (r.cssRules?.length ? ` {{ ${[...r.cssRules].map((n) => n.cssText).join(" ").slice(0, 200)} }}` : ""));
  // Keeps only the rules whose index passes, deleting from the end so the indexes hold.
  window.drop = (indexes) => { const all = leaves(); for (const i of [...indexes].sort((a, b) => b - a)) { const [parent, at] = all[i]; parent.deleteRule(at); } };
  window.time = () => {
    const flush = () => { getComputedStyle(document.querySelector("main div:last-child p")).color; return document.body.offsetHeight; };
    const el = document.createElement("div"); const each = [];
    for (let i = 0; i < 7; i++) { flush(); const at = performance.now(); document.body.append(el); flush(); each.push(performance.now() - at); el.remove(); flush(); }
    return each.sort((a, b) => a - b)[3];
  };
});
await load();
const selectors = await page.evaluate(() => list());
console.log("rules", selectors.length, "as shipped", await page.evaluate(() => time()));
const cost = async (dropped) => { await load(); return page.evaluate((d) => { drop(d); return time(); }, dropped); };
const all = selectors.map((_, i) => i);
const groups = {
  ":has": (s) => s.includes(":has("),
  "structural (nth, first, last, only, empty)": (s) => /:(nth|first|last|only|empty)/.test(s),
  "sibling + ~": (s) => /[+~](?!=)/.test(s),
  "body/html/:root": (s) => /(^|[\s,>])(body|html|:root|\*)/.test(s),
};
const suspects = all.filter((i) => groups["structural (nth, first, last, only, empty)"](selectors[i]));
const ms = [];
for (const i of suspects) { await page.evaluate((d) => drop(d), []); ms.push([i, await cost(suspects.filter((k) => k !== i))]); }
for (const [i, t] of ms.sort((a, b) => b[1] - a[1])) console.log(String(t).padStart(5), selectors[i].slice(0, 260));
await browser.close(); await server.close();
process.exit(0);
