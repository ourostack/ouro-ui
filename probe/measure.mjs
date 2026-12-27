// Times Command's open on a built page: keydown to rows in the DOM (script), and to the frame after the one that draws them.
import { appendFileSync, writeFileSync } from "node:fs";
import * as playwright from "@playwright/test";
import { preview } from "vite";

const engines = (process.env.ENGINES ?? "webkit,chromium").split(",");
const ROUNDS = Number(process.env.ROUNDS ?? 3);
const OPENS = Number(process.env.OPENS ?? 7);
const still = '[data-ouro="dialog"],[data-ouro="dialog-backdrop"],.raw *{transition:none!important}';
const noShadow = '[data-ouro="dialog"],.raw *{box-shadow:none!important}';
const noBackdrop = '[data-ouro="dialog-backdrop"]{display:none!important}';
const LAST = { last: true };
const skipRows = '[data-ouro-command-value]{content-visibility:auto;contain-intrinsic-block-size:auto 36px}';
const noClip = '[data-ouro="dialog"] [data-ouro-bite]{clip-path:none!important}';
const noGlyph = '[data-ouro="dialog"] [data-ouro-avatar-presence]{display:none!important}';
const ARMS = {
  shipped: {},
  "A: a lasting last child of body": { ...LAST },
  "A + off-screen rows skipped (content-visibility)": { ...LAST, css: skipRows },
  "A + rows' notch not cut": { ...LAST, css: noClip },
  "A + rows' dots hidden": { ...LAST, css: noGlyph },
  "A + rows' dots hidden, notch not cut": { ...LAST, css: noClip + noGlyph },
  "A + no presence anywhere": { ...LAST, query: "&nodot" },
  "A + no avatars in rows": { ...LAST, query: "&noavatar" },
  "A + 12 rows": { ...LAST, query: "&rows=12" },
  "keepMounted": { query: "&keep" },
  "A + keepMounted": { ...LAST, query: "&keep" },
  "plain Dialog": { query: "&dialog" },
  "A + plain Dialog": { ...LAST, query: "&dialog" },
};
const only = process.env.ARMS?.split("|");
const names = Object.keys(ARMS).filter((name) => !only || only.includes(name));

const instrument = () => {
  const w = window;
  w.__runs = [];
  const nativeFocus = HTMLElement.prototype.focus;
  let focusMs = 0;
  HTMLElement.prototype.focus = function (...args) {
    const at = performance.now();
    nativeFocus.apply(this, args);
    focusMs += performance.now() - at;
  };
  const shown = () => {
    const row = document.querySelector("[data-ouro-command-value]");
    return row !== null && row.closest("[hidden]") === null;
  };
  addEventListener("keydown", (event) => {
    if (event.key !== "F2") return;
    focusMs = 0;
    const t0 = performance.now();
    const run = { script: 0, drawn: 0, focus: 0, worst: 0, over50: 0, settled: 0 };
    if (w.__raw) document.body.append(w.__raw.cloneNode(true));
    // A task after the key's own work, React's flush included.
    const channel = new MessageChannel();
    channel.port1.onmessage = () => { run.script ||= performance.now() - t0; };
    channel.port2.postMessage(0);
    let last = t0;
    let seen = 0;
    const tick = () => {
      const now = performance.now();
      const gap = now - last;
      last = now;
      run.worst = Math.max(run.worst, gap);
      if (gap > 50) run.over50 += gap - 50;
      if (seen === 1) { run.drawn = now - t0; run.focus = focusMs; }
      if (seen > 0 || shown()) seen++;
      if (now - t0 < 600 || seen < 3) requestAnimationFrame(tick);
      else { run.settled = now - t0; w.__runs.push(run); }
    };
    requestAnimationFrame(tick);
  }, true);
};
const median = (list) => { const s = [...list].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

const server = await preview({ root: "probe", configFile: "probe/vite.config.ts", preview: { port: 4179, strictPort: true, host: "127.0.0.1" } });
const all = [];
for (const engine of engines) {
  const browser = await playwright[engine].launch();
  for (let round = 0; round < ROUNDS; round++) {
    // Each round starts at another arm, so drift on the machine falls on every arm alike.
    const order = names.map((_, i) => names[(i + round * 5) % names.length]);
    for (const name of order) {
      const arm = ARMS[name];
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      page.on("pageerror", (error) => console.log("PAGE ERROR", name, error.message));
      try {
        await page.addInitScript(instrument);
        await page.goto(`http://127.0.0.1:4179/?x${arm.query ?? ""}`);
        if (arm.css) await page.addStyleTag({ content: arm.css });
        if (arm.last) await page.evaluate(() => document.body.append(document.createElement("template")));
        await page.evaluate(() => document.fonts.ready.then(() => {}));
        await page.waitForTimeout(1200);
        if (arm.raw) {
          await page.keyboard.press("F2");
          await page.waitForFunction(() => window.__runs.length === 1, null, { timeout: 30000 });
          await page.evaluate(() => {
            const portal = document.querySelector('[data-ouro="dialog"]').closest("[data-base-ui-portal]");
            const copy = portal.cloneNode(true);
            copy.classList.add("raw");
            window.__copy = copy;
          });
          await page.keyboard.press("Escape");
          await page.waitForFunction(() => !document.querySelector("[data-ouro-command-value]"));
          await page.evaluate(() => { window.__runs = []; window.__raw = window.__copy; });
          await page.waitForTimeout(500);
        }
        for (let i = 0; i < OPENS; i++) {
          await page.keyboard.press("F2");
          await page.waitForFunction((n) => window.__runs.length === n, i + 1, { timeout: 30000 });
          if (arm.raw) await page.evaluate(() => document.querySelectorAll("body > .raw").forEach((el) => el.remove()));
          else await page.keyboard.press("Escape");
          await page.waitForFunction(() => { const row = document.querySelector("[data-ouro-command-value]"); return row === null || row.closest("[hidden]") !== null; }, null, { timeout: 30000 });
          await page.waitForTimeout(400);
        }
        const runs = await page.evaluate(() => ({ runs: window.__runs, elements: document.querySelectorAll("*").length }));
        runs.runs.forEach((run, i) => all.push({ engine, name, round, open: i, ...run }));
      } catch (error) {
        console.log("ARM FAILED", engine, name, String(error).split("\n")[0]);
      }
      await page.close();
    }
  }
  await browser.close();
}
const f = (n) => n.toFixed(1);
const lines = [`### ${process.env.LABEL ?? "local"}`, "", "| engine | arm | opens | first open drawn | later: drawn (min–max) | key's script | focus() | longest frame | time past 50 ms |", "|---|---|---|---|---|---|---|---|---|"];
for (const engine of engines) for (const name of names) {
  const mine = all.filter((r) => r.engine === engine && r.name === name);
  const first = mine.filter((r) => r.open === 0), later = mine.filter((r) => r.open > 0);
  if (!later.length) { lines.push(`| ${engine} | ${name} | none |`); continue; }
  const d = later.map((r) => r.drawn);
  lines.push(`| ${engine} | ${name} | ${later.length} | ${f(median(first.map((r) => r.drawn)))} | **${f(median(d))}** (${f(Math.min(...d))}–${f(Math.max(...d))}) | ${f(median(later.map((r) => r.script)))} | ${f(median(later.map((r) => r.focus)))} | ${f(median(later.map((r) => r.worst)))} | ${f(median(later.map((r) => r.over50)))} |`);
}
console.log(lines.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n\n`);
writeFileSync("probe/results.json", JSON.stringify(all));
await server.close();
process.exit(0);
