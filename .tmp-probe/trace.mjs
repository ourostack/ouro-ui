// Traces a few presses at 4x and prints, per build, what the page's main thread did between the press and the list's frame.
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
const builds = JSON.parse(process.env.BUILDS);
const NAMES = new Set(["EventDispatch", "FireAnimationFrame", "TimerFire", "FunctionCall", "RunMicrotasks", "UpdateLayoutTree", "Layout", "PrePaint", "Paint", "Layerize", "Commit", "HitTest", "IntersectionObserverController::computeIntersections", "ResizeObserverController", "V8.GC_MINOR_MC", "MinorGC", "MajorGC"]);
for (const control of ["filter", "trade"]) for (const [name, port] of Object.entries(builds)) {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.goto(`http://127.0.0.1:${port}/nautilus/`);
  await page.locator("html[data-site-ready]").waitFor({ state: "attached" });
  const chapter = control === "trade" ? "#chapter-one" : "#chapter-two";
  await page.locator(chapter).scrollIntoViewIfNeeded();
  await page.locator(`${chapter}[data-chapter-ready]`).waitFor({ state: "attached" });
  const trigger = page.locator(control === "trade" ? "[data-composition='articles']" : "[data-composition='catalogue']").getByRole("combobox", { name: control === "trade" ? "Your trade" : "Show" });
  await trigger.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  const box = await trigger.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const press = async () => { await page.mouse.move(x, y); await page.waitForTimeout(250); await page.mouse.down(); await page.waitForTimeout(140); await page.mouse.up(); await page.waitForTimeout(450); await page.keyboard.press("Escape"); await page.waitForTimeout(350); };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  for (let i = 0; i < 4; i++) await press();
  await browser.startTracing(page, { path: "t.json", categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "toplevel", "v8"] });
  for (let i = 0; i < 9; i++) await press();
  await browser.stopTracing();
  const events = JSON.parse(readFileSync("t.json", "utf8")).traceEvents;
  const downs = events.filter((e) => e.name === "EventDispatch" && e.args?.data?.type === "mousedown");
  const sums = {};
  downs.forEach((d, n) => {
    const span = events.filter((e) => e.ph === "X" && e.pid === d.pid && e.tid === d.tid && e.ts >= d.ts - 3000 && e.ts < d.ts + 100000);
    for (const e of span) if (NAMES.has(e.name) && e.ts < d.ts + 75000) { const k = e.name + (e.args?.data?.type ? `:${e.args.data.type}` : ""); (sums[k] ??= []).push(e.dur / 1000); }
    if (n < 3) for (const e of span.sort((a, b) => a.ts - b.ts || b.dur - a.dur)) {
      if (e.ts > d.ts + 85000 || e.dur < 400) continue;
      if (!NAMES.has(e.name) && !/RunTask|ThreadControllerImpl::RunTask|BeginMainFrame/.test(e.name)) continue;
      const depth = span.filter((o) => o !== e && o.ts <= e.ts && o.ts + o.dur >= e.ts + e.dur).length;
      console.log(`TRACE ${control} ${name} ${n} ${" ".repeat(Math.min(depth, 12))}${((e.ts - d.ts) / 1000).toFixed(1)} +${(e.dur / 1000).toFixed(1)} ${e.name} ${e.args?.data?.type ?? e.args?.data?.functionName ?? ""} ${e.args?.elementCount ?? e.args?.beginData?.dirtyObjects ?? ""}`);
    }
  });
  for (const [k, v] of Object.entries(sums)) console.log(`TSUM ${control} ${name} ${k}: ${(v.reduce((a, b) => a + b, 0) / downs.length).toFixed(1)} ms a press, ${(v.length / downs.length).toFixed(1)} times`);
  await browser.close();
}
