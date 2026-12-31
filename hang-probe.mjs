import { chromium } from "playwright";
import { appendFileSync } from "node:fs";
const [variant, minutes, worker] = process.argv.slice(2);
const out = (o) => appendFileSync(process.env.OUT, JSON.stringify({ variant, worker, ...o }) + "\n");
const within = (p, ms, name) => { let t; return Promise.race([p, new Promise((_, no) => (t = setTimeout(() => no(new Error("STUCK " + name)), ms)))]).finally(() => clearTimeout(t)); };
const INNER = `<body style="margin:0"><div id=d draggable=true style="width:200px;height:40px">Drag</div><button id=b style="width:200px;height:40px">Press</button><script>window.ev=[];for(const t of ["dragstart","drop","dragend","click","pointerup"])addEventListener(t,e=>ev.push(t),true)</script>`;
const second = (p) => { let t; return Promise.race([p, new Promise((r) => (t = setTimeout(r, 1000)))]).catch(() => {}).finally(() => clearTimeout(t)); };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
/** The reset, with the wait each variant puts before a cancel. */
async function reset(page, raw, cancel) {
  const raf = () => second(page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))));
  const barrier = { reset: async () => {}, evaluate: async () => { await second(page.evaluate(() => 0)); await raw.send("Browser.getVersion"); }, raf, wait: () => pause(50), "ups-raf": raf, "intercept-raf": raf }[variant];
  const release = async () => { await second(page.mouse.move(-1, -1)); for (const button of ["left", "right", "middle"]) await page.mouse.up({ button }); };
  if (variant === "intercept-raf") await raw.send("Input.setInterceptDrags", { enabled: true });
  for (let pass = 0; pass < 2; pass++) {
    if (variant === "ups-raf") { await release(); await barrier(); await cancel(); }
    else { await barrier(); await cancel(); await release(); }
  }
  await barrier(); await cancel();
  if (variant === "intercept-raf") await raw.send("Input.setInterceptDrags", { enabled: false });
}
const took = { heard: [], during: [] };
const kinds = { heard: { rounds: 0, hangs: 0, lost: 0, drops: 0 }, during: { rounds: 0, hangs: 0, lost: 0, drops: 0 } };
const end = Date.now() + minutes * 60000;
let rounds = 0, hangs = 0, lost = 0, drops = 0, noDrag = 0;
while (Date.now() < end) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const other = await context.newPage(); await other.setContent("<p>other</p>");
    const page = await context.newPage();
    await page.setContent(`<body style="margin:0"><iframe id=f style="border:0;width:900px;height:600px"></iframe>`);
    await page.locator("#f").evaluate((f, s) => { f.srcdoc = s; return new Promise((r) => (f.onload = r)); }, INNER);
    const frame = page.frames()[1];
    const raw = await context.newCDPSession(page);
    const ctx = { page, provider: { name: "playwright" } };
    const m = (type, x, buttons) => raw.send("Input.dispatchMouseEvent", { type, x, y: 20, button: "left", buttons, clickCount: 1 }).catch(() => {});
    const cancel = () => raw.send("Input.dispatchDragEvent", { type: "dragCancel", x: -1, y: -1, data: { items: [], dragOperationsMask: 65535 } });
    for (let i = 0; i < 60 && Date.now() < end; i++) {
      rounds++;
      const kind = i % 2 ? "during" : "heard"; const k = kinds[kind]; k.rounds++;
      let step = "start";
      const run = async (name, p, ms = 12000) => { step = name; return within(p, ms, name); };
      try {
        await run("clear", frame.evaluate(() => { ev.length = 0; }));
        m("mouseMoved", 20, 0); m("mousePressed", 20, 1);
        for (const x of [30, 40, 60, 80]) m("mouseMoved", x, 1);
        if (kind === "during") await pause(Math.random() * 25);
        else if (!(await run("dragstart", frame.evaluate(() => new Promise((r) => { const t0 = performance.now(); const c = () => ev.includes("dragstart") ? r(true) : performance.now() - t0 > 3000 ? r(false) : setTimeout(c, 1); c(); }))))) noDrag++;
        const t0 = performance.now();
        await run("reset", reset(page, raw, cancel));
        took[kind].push(performance.now() - t0);
        await run("read", frame.evaluate(() => new Promise((r) => setTimeout(r, 300))));
        if (await run("drop?", frame.evaluate(() => ev.includes("drop")))) { drops++; k.drops++; }
        await run("clear 2", frame.evaluate(() => { ev.length = 0; }));
        await run("press", page.mouse.click(100, 60));
        await run("settle", frame.evaluate(() => new Promise((r) => setTimeout(r, 50))));
        if (!(await run("click?", frame.evaluate(() => ev.includes("click"))))) { lost++; k.lost++; }
      } catch (error) {
        hangs++; k.hangs++;
        const alive = {};
        for (const [k, p] of [["frame", () => frame.evaluate(() => 1)], ["other page", () => other.evaluate(() => 1)], ["new page", () => context.newPage()], ["browser CDP", async () => (await browser.newBrowserCDPSession()).send("Browser.getVersion")]])
          alive[k] = await within(p(), 4000, k).then(() => true, (e) => String(e.message).slice(0, 80));
        out({ hang: (hangs < 4 ? String(error.message).slice(0, 6000) : String(error.message).slice(0, 80)), kind, step, round: rounds, inBrowser: i, alive });
        break;
      }
    }
  } catch (error) { out({ setup: String(error.message).slice(0, 200) }); }
  await within(browser.close(), 8000, "close").catch(() => out({ closeStuck: true }));
}
out({ total: true, rounds, hangs, lost, drops, noDrag, kinds, medianMs: Object.fromEntries(Object.entries(took).map(([n, v]) => [n, Math.round(v.sort((x, y) => x - y)[v.length >> 1] ?? -1)])) });
process.exit(0);
