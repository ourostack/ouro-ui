// Whether a lasting last child of <body> stops the restyle, and whether other forms of the rules avoid it.
import * as playwright from "@playwright/test";
const rows = Array.from({ length: 1500 }, (_, i) => `<div class="r"><b>${i}</b><p>words <em>and</em> <a href="#">more</a></p></div>`).join("");
const decl = "--m:0;margin-bottom:calc(4px*(1 - var(--m)))";
const sheets = {
  "no rule": "",
  "Tailwind's :where(.s > :not(:last-child))": `:where(.s > :not(:last-child)){${decl}}`,
  ".s > :not(:last-child)": `.s > :not(:last-child){${decl}}`,
  ":where(.s) > :not(:last-child)": `:where(.s) > :not(:last-child){${decl}}`,
  ".s > * + *": `.s > * + *{${decl}}`,
  ":where(.s > :not(:first-child))": `:where(.s > :not(:first-child)){${decl}}`,
};
const filler = Array.from({ length: 3000 }, (_, i) => `.f${i} .r p{color:rgb(${i % 255},0,0)}`).join("");
for (const engine of ["webkit", "chromium", "firefox"]) {
  let browser; try { browser = await playwright[engine].launch(); } catch { continue; }
  for (const lasting of [false, true]) for (const [name, css] of Object.entries(sheets)) {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html><head><style>${filler}${css}</style></head><body><div id="root">${rows}</div>${lasting ? "<div hidden></div>" : ""}</body></html>`);
    const ms = await page.evaluate(() => {
      const flush = () => { getComputedStyle(document.querySelector("#root > div:last-child a")).color; return document.body.offsetHeight; };
      const el = document.createElement("div"); const on = [], off = [];
      for (let i = 0; i < 21; i++) { flush(); let at = performance.now(); document.body.append(el); flush(); on.push(performance.now() - at); at = performance.now(); el.remove(); flush(); off.push(performance.now() - at); }
      const mid = (l) => l.sort((a, b) => a - b)[10];
      return [mid(on), mid(off)];
    });
    console.log(engine.padEnd(9), lasting ? "lasting last child" : "as is             ", `add ${ms[0].toFixed(1).padStart(6)}  remove ${ms[1].toFixed(1).padStart(6)} `, name);
    await page.close();
  }
  await browser.close();
}
