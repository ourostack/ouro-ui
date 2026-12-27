// Times presses on the voyage's Selects at full speed and at 4x, held and as Playwright's quick click, in several builds.
// "in" is the first frame with the list rendered at all, "list" the first where it can be seen (opacity over 0.02).
// Trace times run from the mousedown to the end of the frame's paint commit. ET is the longest Event Timing entry of the press,
// as site/e2e/latency.ts reads it, and "page timer" is a task posted from the frame that has the list in it.
import { chromium } from "@playwright/test";
import { appendFileSync, readFileSync } from "node:fs";
import { cpus } from "node:os";
const builds = JSON.parse(process.env.BUILDS);
const RATES = [Number(process.env.RATE)];
const ROUNDS = 3, WARM = 4, PRESSES = 14, FIRSTS = 16;
const out = (l) => { console.log(l); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, l + "\n"); };
const q = (a, f) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * f))] : NaN; };
const COLS = ["pressed", "in", "list", "et", "timer"];
const all = {};
const add = (key, got) => { for (const k of COLS) ((all[key] ??= {})[k] ??= []).push(...got[k]); };

async function session(port, control, rate, mode, warm, presses) {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.goto(`http://127.0.0.1:${port}/nautilus/`);
  await page.locator("html[data-site-ready]").waitFor({ state: "attached" });
  const chapter = control === "trade" ? "#chapter-one" : "#chapter-two";
  await page.locator(chapter).scrollIntoViewIfNeeded();
  await page.locator(`${chapter}[data-chapter-ready]`).waitFor({ state: "attached" });
  const trigger = page.locator(control === "trade" ? "[data-composition='articles']" : "[data-composition='catalogue']").getByRole("combobox", { name: control === "trade" ? "Your trade" : "Show" });
  await trigger.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  await trigger.evaluate((el) => {
    const s = (window.s = { down: 0, ets: [], timers: [] });
    const alpha = (c) => c === "transparent" ? 0 : Number(/(?:\/|rgba\(.*,)\s*([\d.]+)\)$/.exec(c)?.[1] ?? 1);
    addEventListener("mousedown", (e) => { Object.assign(s, { down: e.timeStamp, pressed: 0, in: 0, list: 0 }); s.ets.push([]); s.timers.push(NaN); performance.mark("probe-down"); }, true);
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId && !e.name.startsWith("key")) s.ets.at(-1)?.push([e.name, e.duration, Math.round(e.startTime), Math.round(e.processingStart), Math.round(e.processingEnd)]); }).observe({ type: "event", durationThreshold: 16 });
    const box = document.body.appendChild(Object.assign(document.createElement("div"), { ariaHidden: "true" }));
    box.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;visibility:hidden;contain:strict";
    const channel = new MessageChannel();
    let slot = 0;
    channel.port1.onmessage = () => { s.timers[slot] = performance.now() - s.down; };
    new ResizeObserver(() => {
      if (!s.down || s.list) return;
      if (!s.pressed && alpha(getComputedStyle(el).backgroundColor) >= 0.1) { s.pressed = 1; performance.mark("probe-pressed"); }
      const option = [...document.querySelectorAll("[role=option]")].find((o) => o.checkVisibility({ visibilityProperty: true }) && o.getBoundingClientRect().height > 0);
      if (!option) return;
      if (!s.in) { s.in = 1; performance.mark("probe-in"); slot = s.timers.length - 1; channel.port2.postMessage(0); }
      let opacity = 1;
      for (let n = option; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
      if (opacity > 0.02) { s.list = 1; performance.mark("probe-list"); }
    }).observe(box);
    let odd = false;
    const loop = () => { requestAnimationFrame(loop); odd = !odd; box.style.width = odd ? "2px" : "1px"; };
    requestAnimationFrame(loop);
  });
  const box = await trigger.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  for (let i = 0; i < warm + presses; i++) {
    if (i === warm) { await page.evaluate(() => { window.s.ets.length = 0; window.s.timers.length = 0; }); await browser.startTracing(page, { path: "t.json", categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "blink.user_timing"] }); }
    await page.mouse.move(x + (i % 3), y); await page.waitForTimeout(250);
    if (mode === "held") { await page.mouse.down(); await page.waitForTimeout(140); await page.mouse.up(); await page.waitForTimeout(350); }
    else { await trigger.click(); await page.waitForTimeout(450); }
    if (i + 1 < warm + presses) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); }
  }
  await browser.stopTracing();
  const { ets, timers } = await page.evaluate(() => ({ ets: window.s.ets, timers: window.s.timers }));
  await browser.close();
  const events = JSON.parse(readFileSync("t.json", "utf8")).traceEvents.sort((a, b) => a.ts - b.ts);
  const downs = events.filter((e) => e.name === "probe-down");
  const got = { pressed: [], in: [], list: [], et: ets.map((e) => e.length ? Math.max(...e.map((n) => n[1])) : 16), timer: timers };
  downs.forEach((d, n) => {
    const until = downs[n + 1]?.ts ?? Infinity;
    const own = events.filter((e) => e.pid === d.pid && e.tid === d.tid && e.ts >= d.ts && e.ts < until);
    for (const k of ["pressed", "in", "list"]) {
      const m = own.find((e) => e.name === `probe-${k}`);
      const c = m && own.find((e) => e.name === "Commit" && e.ph === "X" && e.ts > m.ts);
      got[k].push(c ? (c.ts + c.dur - d.ts) / 1000 : NaN);
    }
  });
  return { got, ets };
}

out(`CPU: ${cpus()[0].model}, ${cpus().length} cores\n`);
for (let round = 1; round <= ROUNDS; round++) for (const rate of RATES) for (const control of ["filter", "trade"]) for (const mode of ["held", "click"])
  for (const [name, port] of round % 2 ? Object.entries(builds) : Object.entries(builds).reverse()) {
    const { got, ets } = await session(port, control, rate, mode, WARM, PRESSES);
    add(`${control} | ${rate}x | ${mode} | ${name}`, got);
    console.log(`round ${round} ${control} ${rate}x ${mode} ${name}: ${COLS.map((k) => `${k} ${q(got[k], 0.5).toFixed(1)}`).join(", ")}; entries of one press ${JSON.stringify(ets[3])}`);
  }
for (let n = 0; n < FIRSTS; n++) for (const rate of RATES) for (const control of ["filter", "trade"])
  for (const [name, port] of n % 2 ? Object.entries(builds) : Object.entries(builds).reverse()) add(`${control} | ${rate}x | first press on the page | ${name}`, (await session(port, control, rate, "held", 0, 1)).got);
out(`| Control | CPU | Press | Build | n | ${COLS.map((k) => `${k} median (p90)`).join(" | ")} |\n| --- | --- | --- | --- | --- | ${COLS.map(() => "---").join(" | ")} |`);
for (const [key, got] of Object.entries(all).sort(([a], [b]) => a.split(" | ").slice(0, 3).join() < b.split(" | ").slice(0, 3).join() ? -1 : a.split(" | ").slice(0, 3).join() > b.split(" | ").slice(0, 3).join() ? 1 : 0))
  out(`| ${key} | ${got.et.length} | ${COLS.map((k) => { const seen = got[k].filter(Number.isFinite).length; return `${q(got[k], 0.5).toFixed(1)} (${q(got[k], 0.9).toFixed(0)})${seen < got[k].length ? ` ${seen}/${got[k].length}` : ""}`; }).join(" | ")} |`);
