// Holds a press on the voyage's two Selects in several builds of the site, turn about on one machine, and reads after each paint
// whether the trigger is drawn pressed and whether the list shows.
import { appendFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { chromium } from "@playwright/test";
const builds = JSON.parse(process.env.BUILDS); // { name: port }
const ROUNDS = 4, PRESSES = 16, WARM = 3, HOLD = 140;
const out = (line) => { console.log(line); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + "\n"); };
const q = (a, f) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * f))] : NaN; };
out(`CPU: ${cpus()[0].model}, ${cpus().length} cores\n`);
const browser = await chromium.launch();
const raw = [];
for (const control of ["trade", "filter"]) {
  const pages = {};
  for (const [name, port] of Object.entries(builds)) {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await page.goto(`http://127.0.0.1:${port}/nautilus/`);
    await page.locator("html[data-site-ready]").waitFor({ state: "attached" });
    const chapter = control === "trade" ? "#chapter-one" : "#chapter-two";
    await page.locator(chapter).scrollIntoViewIfNeeded();
    await page.locator(`${chapter}[data-chapter-ready]`).waitFor({ state: "attached" });
    const trigger = page.locator(control === "trade" ? "[data-composition='articles']" : "[data-composition='catalogue']").getByRole("combobox", { name: control === "trade" ? "Your trade" : "Show" });
    await trigger.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1500);
    await trigger.evaluate((el) => {
      const s = (window.s = { down: 0 });
      const rest = () => getComputedStyle(el).backgroundColor;
      addEventListener("mousedown", (e) => { Object.assign(s, { down: e.timeStamp, ev: 0, frame: 0, tint: 0, full: 0, list: 0, solid: 0, bg: undefined, trail: [] }); }, true);
      s.rest = rest();
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === "pointerdown") s.ev = Math.max(s.ev, e.duration); }).observe({ type: "event", durationThreshold: 16 });
      const mc = new MessageChannel();
      // Posted just before a frame paints, so it runs just after, with the style it painted.
      mc.port1.onmessage = ({ data }) => {
        if (!s.down || data.down !== s.down) return;
        const t = performance.now() - s.down;
        s.frame ||= t;
        if (data.bg !== s.rest) s.tint ||= t;
        if (data.bg !== s.rest && data.bg === s.pressed) s.full ||= t;
        if (data.opacity > 0.02) s.list ||= t;
        if (data.opacity > 0.98) s.solid ||= t;
      };
      // A box that changes size every frame: its observer runs after every animation frame callback and React's commits in
      // them, just before the frame paints, so the style it reads is the one painted.
      const box = document.body.appendChild(Object.assign(document.createElement("div"), { ariaHidden: "true" }));
      box.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;visibility:hidden;contain:strict";
      let odd = false;
      new ResizeObserver(() => {
        const down = s.down;
        if (!down || s.solid) return;
        const option = [...document.querySelectorAll("[role=option]")].find((o) => o.checkVisibility({ visibilityProperty: true }) && o.getBoundingClientRect().height > 0);
        let opacity = option ? 1 : 0;
        for (let n = option; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
        mc.port2.postMessage({ down, bg: rest(), opacity });
      }).observe(box);
      const loop = () => { requestAnimationFrame(loop); odd = !odd; box.style.width = odd ? "2px" : "1px"; };
      requestAnimationFrame(loop);
    });
    // The pressed colour once its fade is over.
    const box = await trigger.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(700);
    await trigger.evaluate((el) => { window.s.pressed = getComputedStyle(el).backgroundColor; });
    await page.mouse.up(); await page.waitForTimeout(200); await page.keyboard.press("Escape"); await page.waitForTimeout(500);
    out(`${control} ${name}: "${(await trigger.innerText()).trim()}", rest ${await page.evaluate(() => window.s.rest)}, pressed ${await page.evaluate(() => window.s.pressed)}\n`);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    pages[name] = { page, x, y };
  }
  for (const focus of ["blurred", "focused"]) {
    out(`\n### ${control}, trigger ${focus} before the press\n\n| Build | Round | Next frame | Looks pressed | Fully pressed | List shows | List solid | pointerdown event |\n| --- | --- | --- | --- | --- | --- | --- | --- |`);
    for (let round = 1; round <= ROUNDS; round++) {
      const got = Object.fromEntries(Object.keys(builds).map((n) => [n, []]));
      for (let i = 0; i < PRESSES + WARM; i++) for (const name of i % 2 ? Object.keys(builds) : Object.keys(builds).reverse()) {
        const { page, x, y } = pages[name];
        await page.bringToFront();
        await page.mouse.move(x + (i % 3), y);
        if (focus === "blurred") await page.evaluate(() => document.activeElement?.blur?.());
        await page.waitForTimeout(250);
        await page.mouse.down();
        await page.waitForTimeout(HOLD);
        await page.mouse.up();
        await page.waitForTimeout(450);
        const s = await page.evaluate(() => ({ ...window.s }));
        if (i >= WARM) { got[name].push(s); raw.push({ control, focus, round, build: name, ...s }); }
        await page.keyboard.press("Escape");
        await page.waitForTimeout(350);
      }
      for (const [name, list] of Object.entries(got)) {
        const cell = (k) => { const seen = list.map((s) => s[k]).filter(Boolean); return `${q(seen, 0.5).toFixed(0)} (p90 ${q(seen, 0.9).toFixed(0)})${seen.length < list.length ? ` ${seen.length}/${list.length}` : ""}`; };
        out(`| ${name} | ${round} | ${cell("frame")} | ${cell("tint")} | ${cell("full")} | ${cell("list")} | ${cell("solid")} | ${cell("ev")} |`);
      }
    }
  }
  for (const { page } of Object.values(pages)) await page.context().close();
}
writeFileSync("press.json", JSON.stringify(raw));
await browser.close();
