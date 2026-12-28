// Probe only: presses a second tab, then a third while the line slides, and writes where the line is on each frame, with a film.
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
const [name, url] = process.argv.slice(2);
mkdirSync("film", { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, recordVideo: { dir: `film/${name}`, size: { width: 1280, height: 900 } } });
const page = await context.newPage();
await page.goto(url, { waitUntil: "networkidle" });
const runs = [];
for (const wait of [50, 70, 90]) for (let n = 0; n < 4; n++) {
  const run = await page.evaluate(async (wait) => {
    const line = [...document.querySelectorAll("[data-ouro-tabs-indicator]")].find((e) => e.closest("[data-ouro=tabs]")?.querySelectorAll("[role=tab]").length > 2 && e.dataset.orientation !== "vertical");
    const tabs = [...line.closest("[data-ouro=tabs]").querySelectorAll("[role=tab]")];
    line.scrollIntoView({ block: "center" });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    tabs[0].click();
    await sleep(700);
    const at = [];
    const start = performance.now();
    let on = true, second = null;
    const tick = () => { at.push([+(performance.now() - start).toFixed(1), +line.getBoundingClientRect().left.toFixed(2)]); if (on) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    const press = (t) => { t.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); t.click(); };
    press(tabs[1]);
    await sleep(wait);
    second = performance.now() - start;
    press(tabs[2]);
    await sleep(700);
    on = false;
    return { wait, second: +second.toFixed(1), tabs: tabs.slice(0, 3).map((t) => t.getBoundingClientRect().left), at };
  }, wait);
  const speeds = run.at.slice(1).map(([t, x], i) => [t, Math.round(((x - run.at[i][1]) / (t - run.at[i][0])) * 1000)]);
  const end = run.at.at(-1)[1];
  run.arrived = run.at.find(([, x]) => Math.abs(x - end) < 1)[0];
  const i = speeds.findIndex(([t]) => t > run.second);
  run.around = speeds.slice(Math.max(0, i - 3), i + 7);
  // How long the line is nearly still, after the second press and before it arrives.
  run.nearlyStillMs = Math.round(speeds.reduce((sum, [t, v], k) => sum + (k > 0 && t > run.second && t < run.arrived && Math.abs(v) < 150 ? t - speeds[k - 1][0] : 0), 0));
  runs.push(run);
  console.log(`${name} second press ${run.second} ms, arrived ${run.arrived} ms, nearly still ${run.nearlyStillMs} ms; px/s around it: ${run.around.map(([t, v]) => `${t}:${v}`).join(" ")}`);
}
writeFileSync(`film/${name}.json`, JSON.stringify(runs));
await context.close();
await browser.close();
