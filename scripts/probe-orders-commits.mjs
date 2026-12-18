// Probe only (ourostack/ouro-ui#1735): counts the Base UI store writes on the Chapter III Orders menu's open path, on a 4x
// throttled CPU, to test whether redundant store syncs (mui/base-ui#6259) run before the menu's first paint. The built chunk is
// patched in place to log each store write (changed keys, time from the click, whether before the first frame that shows the menu).
// Instrumented evidence for where writes happen, never gate timing.
import { chromium } from "@playwright/test";
import { readdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";

const base = process.env.PROBE_BASE ?? "http://127.0.0.1:4179/";
const dist = process.env.PROBE_DIST ?? "site/dist";
const PRESSES = 20;
const ms = (v) => Math.round(v * 100) / 100;

let patched = 0;
for (const f of readdirSync(join(dist, "assets")).filter((n) => n.endsWith(".js"))) {
  const p = join(dist, "assets", f);
  const src = readFileSync(p, "utf8");
  const next = src.replace(/this\.state=(\w+),this\.updateTick\+=1/g, (_, n) => `window.__rec&&window.__rec(this.state,${n}),this.state=${n},this.updateTick+=1`);
  if (next !== src) { writeFileSync(p, next); patched++; }
}

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await page.addInitScript(() => {
  window.__log = [];
  window.__t0 = 0;
  window.__rec = (prev, next) => {
    const keys = Object.keys(next).filter((k) => !Object.is(prev?.[k], next[k]));
    const stack = (new Error().stack ?? "").split("\n").slice(2, 6).map((s) => s.trim().replace(/https?:\/\/[^/]+\/assets\//, "").replace(/\)$/, ""));
    window.__writesSinceCommit++;
    window.__log.push({ t: performance.now(), keys, stack });
  };
  window.__commits = [];
  window.__writesSinceCommit = 0;
  const names = (root) => {
    const out = [];
    const walk = (f, d) => {
      while (f && out.length < 10) {
        if ((f.flags & 1) && f.alternate && typeof f.type === "function") out.push(f.type.displayName || f.type.name || "anon");
        if (f.child && f.subtreeFlags) walk(f.child, d + 1);
        f = f.sibling;
      }
    };
    walk(root.current, 0);
    return out;
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, renderers: new Map(), isDisabled: false,
    inject() { return 1; }, checkDCE() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, on() {}, off() {}, sub() { return () => {}; },
    onCommitFiberRoot(_id, root, priority) {
      const t = performance.now();
      const w = window.__writesSinceCommit;
      window.__writesSinceCommit = 0;
      const stack = (new Error().stack ?? "").split("\n").slice(2, 7).map((x) => x.trim().replace(/https?:\/\/[^/]+\/assets\//, "").replace(/\)$/, ""));
      window.__commits.push({ t, writesSince: w, priority, stack, rendered: names(root) });
    },
  };
  window.addEventListener("click", (e) => { window.__t0 = e.timeStamp; window.__log = []; window.__commits = []; window.__writesSinceCommit = 0; window.__frames = []; const tick = () => { window.__frames.push(performance.now()); if (window.__frames.length < 12) requestAnimationFrame(tick); }; requestAnimationFrame(tick); }, true);
});
await page.goto(`${base}nautilus/`);
await page.locator("html[data-site-ready]").waitFor({ state: "attached" });
await page.locator("#chapter-three").scrollIntoViewIfNeeded();
await page.locator("#chapter-three[data-chapter-ready]").waitFor({ state: "attached" });
await page.evaluate(() => new Promise((done) => { let last = scrollY, still = 0; const step = () => { if (Math.abs(scrollY - last) < 0.5) { if (++still >= 3) return done(); } else { last = scrollY; still = 0; } requestAnimationFrame(step); }; requestAnimationFrame(step); }));
const cdp = await page.context().newCDPSession(page);
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
await page.evaluate(() => { window.__timing = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === "click") window.__timing.push({ start: e.startTime, dur: e.duration, processingStart: e.processingStart }); }).observe({ type: "event", durationThreshold: 16, buffered: true }); });
const orders = page.locator("[data-composition='encounter']").getByRole("button", { name: "Orders", exact: true });

const presses = [];
for (let i = 1; i <= PRESSES; i++) {
  await orders.click();
  await page.getByRole("menu").waitFor();
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => {
    const t0 = window.__t0;
    const t = window.__timing.at(-1);
    return { t0, timing: t, log: window.__log.map((l) => ({ at: l.t - t0, keys: l.keys, stack: l.stack })), frames: window.__frames.map((f) => f - t0), commits: window.__commits.map((c) => ({ ...c, at: c.t - t0 })) };
  });
  const presentedAt = r.timing ? r.timing.start + r.timing.dur - r.t0 : null;
  presses.push({ press: i, durationMs: r.timing?.dur ?? null, presentedAt, writes: r.log.map((l) => ({ ...l, at: ms(l.at), beforePresent: presentedAt == null ? null : l.at < presentedAt })), frames: r.frames.map(ms), commits: r.commits.map((c) => ({ at: ms(c.at), writesSince: c.writesSince, priority: c.priority, stack: c.stack, rendered: c.rendered, beforePresent: presentedAt == null ? null : c.at < presentedAt })) });
  await page.keyboard.press("Escape");
  await page.getByRole("menu").waitFor({ state: "hidden" });
  await page.waitForTimeout(200);
}
await browser.close();

const tally = (set) => {
  const by = new Map();
  for (const p of set) for (const w of p.writes) {
    const k = `${w.keys.join(",")} | ${w.stack.slice(0, 2).join(" < ")}`;
    const e = by.get(k) ?? { n: 0, before: 0 };
    e.n++; if (w.beforePresent) e.before++;
    by.set(k, e);
  }
  return [...by.entries()].map(([k, v]) => ({ k, perPress: ms(v.n / set.length), beforePresentPerPress: ms(v.before / set.length) })).sort((a, b) => b.perPress - a.perPress);
};
const result = {
  patchedChunks: patched,
  writesPerPress: presses.map((p) => ({ press: p.press, dur: p.durationMs, writes: p.writes.length, before: p.writes.filter((w) => w.beforePresent).length })),
  cold10: tally(presses.slice(0, 10)),
  warm10: tally(presses.slice(10)),
  commitsPerPress: presses.map((p) => ({ press: p.press, dur: p.durationMs, commits: p.commits.length, before: p.commits.filter((c) => c.beforePresent).length, catchUpBefore: p.commits.filter((c) => c.beforePresent && c.writesSince === 0).length, writesBefore: p.writes.filter((w) => w.beforePresent).length })),
  commitDetail: [presses[0], presses[2], presses[14]].map((p) => ({ press: p.press, durationMs: p.durationMs, presentedAt: p.presentedAt, commits: p.commits, writes: p.writes.map((w) => ({ at: w.at, keys: w.keys, before: w.beforePresent })) })),
  press1Detail: presses[0],
  press15Detail: presses[14],
};
writeFileSync("orders-commits.json", JSON.stringify(result, null, 2));
const text = ["### Orders store writes (instrumented, 4x throttle)", "", "```json", JSON.stringify({ patchedChunks: patched, writesPerPress: result.writesPerPress, commitsPerPress: result.commitsPerPress, commitDetail: result.commitDetail, cold10: result.cold10.slice(0, 14), warm10: result.warm10.slice(0, 14) }, null, 1).slice(0, 60000), "```"].join("\n");
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
