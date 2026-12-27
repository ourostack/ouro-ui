// Times a held press on the voyage's Selects at 4x, from the mousedown to the end of the main thread's paint commit of the first
// frame that draws the trigger pressed, and of the first that shows the list. Builds take turns, a fresh browser each.
import { chromium } from "@playwright/test";
import { appendFileSync, readFileSync } from "node:fs";
import { cpus } from "node:os";
const builds = JSON.parse(process.env.BUILDS);
const ROUNDS = 3, WARM = 4, PRESSES = 14;
const out = (l) => { console.log(l); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, l + "\n"); };
const q = (a, f) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * f))] : NaN; };
out(`CPU: ${cpus()[0].model}, ${cpus().length} cores\n`);
const all = {};
for (const control of ["filter", "trade"]) {
  out(`\n### ${control}\n\n| Build | Round | Pressed painted | List painted | (old) list styled | list work before paint: style+layout | pointerdown event |\n| --- | --- | --- | --- | --- | --- | --- |`);
  for (let round = 1; round <= ROUNDS; round++) for (const [name, port] of round % 2 ? Object.entries(builds) : Object.entries(builds).reverse()) {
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
      const s = (window.s = { down: 0, evs: [] });
      const alpha = (c) => c === "transparent" ? 0 : Number(/(?:\/|rgba\(.*,)\s*([\d.]+)\)$/.exec(c)?.[1] ?? 1);
      addEventListener("mousedown", (e) => { Object.assign(s, { down: e.timeStamp, pressed: 0, list: 0 }); performance.mark("probe-down"); }, true);
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === "pointerdown") s.evs.push(e.duration); }).observe({ type: "event", durationThreshold: 16 });
      const box = document.body.appendChild(Object.assign(document.createElement("div"), { ariaHidden: "true" }));
      box.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;visibility:hidden;contain:strict";
      new ResizeObserver(() => {
        if (!s.down || s.list) return;
        if (!s.pressed && alpha(getComputedStyle(el).backgroundColor) >= 0.1) { s.pressed = 1; performance.mark("probe-pressed"); }
        const option = [...document.querySelectorAll("[role=option]")].find((o) => o.checkVisibility({ visibilityProperty: true }) && o.getBoundingClientRect().height > 0);
        let opacity = option ? 1 : -1;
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
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    for (let i = 0; i < WARM + PRESSES; i++) {
      if (i === WARM) { await page.evaluate(() => { window.s.evs.length = 0; }); await browser.startTracing(page, { path: "t.json", categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "blink.user_timing"] }); }
      await page.mouse.move(x + (i % 3), y); await page.waitForTimeout(250);
      await page.mouse.down(); await page.waitForTimeout(140); await page.mouse.up(); await page.waitForTimeout(350);
      await page.keyboard.press("Escape"); await page.waitForTimeout(300);
    }
    await browser.stopTracing();
    const evs = await page.evaluate(() => window.s.evs);
    await browser.close();
    const events = JSON.parse(readFileSync("t.json", "utf8")).traceEvents.sort((a, b) => a.ts - b.ts);
    const downs = events.filter((e) => e.name === "probe-down");
    const got = { pressed: [], list: [], styled: [], work: [] };
    downs.forEach((d, n) => {
      const until = downs[n + 1]?.ts ?? Infinity;
      const own = events.filter((e) => e.pid === d.pid && e.tid === d.tid && e.ts >= d.ts && e.ts < until);
      const painted = (mark) => { const m = own.find((e) => e.name === mark); if (!m) return [NaN, NaN]; const c = own.find((e) => e.name === "Commit" && e.ph === "X" && e.ts > m.ts); return [c ? (c.ts + c.dur - d.ts) / 1000 : NaN, (m.ts - d.ts) / 1000, m.ts]; };
      const [p] = painted("probe-pressed"), [l, s, at] = painted("probe-list");
      got.pressed.push(p); got.list.push(l); got.styled.push(s);
      got.work.push(own.filter((e) => e.ts < at && (e.name === "UpdateLayoutTree" || e.name === "Layout")).reduce((t, e) => t + (e.dur ?? 0) / 1000, 0));
    });
    const cell = (a) => `${q(a, 0.5).toFixed(1)} (p90 ${q(a, 0.9).toFixed(0)})${a.filter(Number.isFinite).length < a.length ? ` ${a.filter(Number.isFinite).length}/${a.length}` : ""}`;
    out(`| ${name} | ${round} | ${cell(got.pressed)} | ${cell(got.list)} | ${cell(got.styled)} | ${cell(got.work)} | ${cell(evs)} |`);
    for (const k of ["pressed", "list"]) (all[`${control} ${name} ${k}`] ??= []).push(...got[k]);
  }
}
out("\n### All rounds, median\n");
for (const [k, a] of Object.entries(all)) out(`- ${k}: ${q(a, 0.5).toFixed(1)} (n ${a.filter(Number.isFinite).length} of ${a.length})`);
