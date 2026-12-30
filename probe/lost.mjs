// Probe for ouro-ui#6620, round 3: which clean-up between tests leaves no drag and no held button, however one was left?
import { chromium, webkit } from "playwright";
import { writeFileSync } from "node:fs";
const out = [];
const say = (value) => { out.push(value); console.log(JSON.stringify(value)); };
const kinds = ["pointermove", "pointerdown", "pointerup", "click", "pointercancel", "dragstart", "drag", "dragenter", "dragover", "dragleave", "drop", "dragend", "keydown"];
const inner = `<body style="margin:0"><button id=b style="position:absolute;left:20px;top:20px;width:100px;height:40px">b</button>
<div id=a draggable=true style="position:absolute;left:20px;top:100px;width:200px;height:40px;background:#ccc">drag</div>
<div id=zone style="position:absolute;left:20px;top:200px;width:300px;height:100px;background:#eee">zone</div>
<script>window.seen=[];for(const k of ${JSON.stringify(kinds)})window.addEventListener(k,e=>seen.push(k),true);zone.addEventListener("dragover",e=>e.preventDefault())</script></body>`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const within = (p, ms, name) => Promise.race([p, wait(ms).then(() => { throw new Error(name + " did not answer"); })]);
const cancelArgs = { type: "dragCancel", x: -1, y: -1, data: { items: [], dragOperationsMask: 65535 } };
async function fresh(browser, isChromium) {
  const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
  await page.setContent(`<body style="margin:0"><iframe id=f style="border:0;width:600px;height:400px"></iframe></body>`);
  const load = () => page.evaluate((html) => new Promise((r) => { const f = document.getElementById("f"); f.onload = () => r(); f.srcdoc = html; }), inner);
  await load();
  const kit = isChromium ? await page.context().newCDPSession(page) : null;
  const other = isChromium ? await page.context().newCDPSession(page) : null;
  const f = () => page.frames().at(-1);
  return { page, load, kit, other, take: () => f().evaluate(() => window.seen.splice(0)), cancel: () => kit?.send("Input.dispatchDragEvent", cancelArgs) };
}
const raw = (cdp, type, x, y, buttons) => cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 });
const left = {
  nothing: async () => {},
  "a held button": async ({ page }) => { await page.mouse.move(60, 40); await page.mouse.down(); },
  "a press on a draggable": async ({ page }) => { await page.mouse.move(60, 120); await page.mouse.down(); },
  "a drag Playwright holds": async ({ page }) => { await page.mouse.move(60, 120); await page.mouse.down(); await page.mouse.move(80, 120); await page.mouse.move(100, 250); },
  "a drag from another session": async ({ other }) => { if (!other) return; await raw(other, "mouseMoved", 60, 120, 0); await raw(other, "mousePressed", 60, 120, 1); for (let i = 1; i < 6; i++) await Promise.race([raw(other, "mouseMoved", 60 + i * 8, 120, 1), wait(300)]); },
  "a move still running": async (t) => { await t.page.mouse.move(60, 120); await t.page.mouse.down(); t.late = t.page.mouse.move(140, 125).catch(() => {}); },
  "two moves still running": async (t) => { await t.page.mouse.move(60, 120); await t.page.mouse.down(); t.late = Promise.allSettled([t.page.mouse.move(140, 125), t.page.mouse.move(150, 125)]); },
};
const park = (t) => t.page.mouse.move(-1, -1);
const cleanups = {
  "cancel, park (the branch now)": async (t) => { await t.cancel(); await park(t); },
  "cancel, park, up, cancel": async (t) => { await t.cancel(); await park(t); await t.page.mouse.up(); await t.cancel(); },
  "park, up, cancel": async (t) => { await park(t); await t.page.mouse.up(); await t.cancel(); },
  "up, park, up, cancel": async (t) => { await t.cancel(); await t.page.mouse.up(); await park(t); await t.page.mouse.up(); await t.cancel(); },
  "cancel, park, up, cancel, twice": async (t) => { for (let i = 0; i < 2; i++) { await t.cancel(); await park(t); await t.page.mouse.up(); await t.cancel(); } },
};
for (const [engine, type] of Object.entries({ chromium, webkit })) {
  const browser = await type.launch(); say({ engine, version: browser.version() });
  for (const [cleanName, clean] of Object.entries(cleanups)) for (const [leftName, leave] of Object.entries(left)) for (const replaced of [false, true]) {
    const tally = {}; const rounds = leftName.includes("running") ? 20 : 4;
    for (let i = 0; i < rounds; i++) {
      const t = await fresh(browser, engine === "chromium"); let row;
      try {
        await within(leave(t), 8000, "leaving"); const before = leftName.includes("running") ? [] : await t.take();
        if (replaced) await t.load();
        await within(clean(t), 8000, "clean-up");
        const during = await t.take();
        if (t.late) await Promise.race([t.late, wait(2000)]);
        const clicks = [];
        for (let n = 0; n < 2; n++) { await within((async () => { await t.page.mouse.move(60, 40); await t.page.mouse.down(); await t.page.mouse.up(); })(), 4000, "click"); await wait(60); clicks.push((await t.take()).filter((k) => k !== "pointermove").join(" ")); }
        row = JSON.stringify({ opened: before.includes("dragstart"), during: [...new Set(during)].join(" "), clicks });
      } catch (e) { row = JSON.stringify({ threw: String(e.message).slice(0, 120) }); }
      tally[row] = (tally[row] ?? 0) + 1;
      await Promise.race([t.page.close(), wait(2000)]);
    }
    say({ engine, clean: cleanName, left: leftName, replaced, results: Object.entries(tally).map(([row, times]) => ({ times, ...JSON.parse(row) })) });
    writeFileSync("lost.json", JSON.stringify(out, null, 1));
  }
  await Promise.race([browser.close(), wait(5000)]);
}
process.exit(0);
