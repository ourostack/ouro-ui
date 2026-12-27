import { readdirSync, readFileSync } from "node:fs";
import { chromium, webkit } from "@playwright/test";
const say = (...a) => console.log("RESULT", ...a);
const texts = [];
for (const f of readdirSync("docs/guides").filter((f) => f.endsWith(".md")).sort()) {
  const md = readFileSync(`docs/guides/${f}`, "utf8").replace(/```[\s\S]*?```/g, "").replace(/^\[\^.*$/gm, "").replace(/^[|#>].*$/gm, "");
  for (const line of md.split("\n")) {
    const t = line.replace(/\[\^[^\]]*\]/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "").replace(/^\s*(-|\d+\.)\s+/, "").trim();
    for (const s of t.split(/(?<=[.?!])\s+/)) if (/^[A-Z]/.test(s) && /[.?!]$/.test(s) && s.split(/\s+/).length >= 5 && s.split(/\s+/).length <= 40) texts.push(s);
  }
}
const step = Math.max(1, Math.floor(texts.length / 300));
const some = texts.filter((_, i) => i % step === 0).slice(0, 300);
some.unshift("It mostly shows across the contexts, and the answers had real consequences for the architecture.");
say("sentences", texts.length, "used", some.length);
for (const [name, engine] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await engine.launch();
  const page = await browser.newPage();
  say(name, browser.version());
  say(name, "supports", JSON.stringify(await page.evaluate(() => Object.fromEntries(["pretty", "balance", "stable", "avoid-orphans", "avoid-short-last-lines", "avoid-short-last-line"].map((v) => [v, CSS.supports("text-wrap-style", v) || CSS.supports("text-wrap", v)])))));
  for (const size of [14, 16, 18]) for (const least of [99, 1, 5, 6, 7, 8, 9, 10, 11]) {
    const out = await page.evaluate(({ some, size, least }) => {
      const nb = "\u00a0";
      const hold = (s) => s.replace(/(\S+) (\S+)$/, (all, a, b) => (a.length + 1 + b.length <= 24 && b.length >= least ? a + nb + b : all));
      document.body.innerHTML = `<div id=h style="font:${size}px/1.5 'Liberation Sans',Arial,sans-serif;text-wrap:pretty"></div>`;
      const h = document.getElementById("h");
      for (const s of some) { const p = document.createElement("p"); p.textContent = hold(s); p.style.margin = 0; h.append(p); }
      const groups = { "120-159": [120, 159], "160-235": [160, 235], "240-430": [240, 430], "600-720": [600, 720] };
      const res = {};
      for (const [g, [lo, hi]] of Object.entries(groups)) {
        let n = 0, lone = 0, over = 0, first = 0;
        for (let w = lo; w <= hi; w += 6) {
          h.style.width = `${w}px`;
          for (const p of h.children) {
            const node = p.firstChild, t = node.data; n++;
            if (p.scrollWidth > p.clientWidth) over++;
            const r = document.createRange();
            const words = [...t.matchAll(/[^\s]+/g)]; const L = words.at(-1), P = words.at(-2);
            if (L[0].replace(/^\W+|\W+$/g, "").length > 20) continue;
            r.setStart(node, L.index); r.setEnd(node, L.index + L[0].length); const lr = [...r.getClientRects()].at(-1);
            r.setStart(node, P.index); r.setEnd(node, P.index + P[0].length); const pr = [...r.getClientRects()].at(-1);
            if (Math.abs(lr.top - pr.top) > 3 || r.length === 0) { lone++; if (p === h.firstChild) first++; }
          }
        }
        res[g] = `lone ${(100 * lone / n).toFixed(2)}% over ${(100 * over / n).toFixed(2)}% issue-sentence ${first}`;
      }
      return res;
    }, { some, size, least });
    say(name, `${size}px`, `last word at least ${least}, held ${some.filter((s) => s.split(' ').at(-1).length >= least).length}`, JSON.stringify(out));
  }
  await browser.close();
}
