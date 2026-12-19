// Probe only (ourostack/ouro-ui#1735): times the Chapter III Orders menu open on a 4x throttled CPU, 20 presses, press 1 kept apart.
// Pass "plain" has no tracing: Event Timing, Long Animation Frames, a rAF timeline and a mark at the menu's insertion.
// Pass "traced" adds a Chrome trace (main-thread work and the compositor's PipelineReporter stages on one clock). Tracing perturbs
// timing, so the two passes are reported side by side. Evidence for where time goes, never gate timing.
import { chromium } from "@playwright/test";
import { writeFileSync, appendFileSync } from "node:fs";

const base = process.env.PROBE_BASE ?? "http://127.0.0.1:4179/";
const PRESSES = 20;
const ms = (v) => Math.round(v * 100) / 100;

async function run(traced) {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.addInitScript(() => {
    window.__n = 0;
    window.__t0 = {};
    window.__frames = {};
    window.__menuAt = {};
    window.__timing = [];
    window.__loaf = [];
    window.__raf = [];
    const rawRaf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => {
      const reg = performance.now();
      const stack = (new Error().stack || "").split("\n").slice(2, 7).map((l) => l.trim()).join(" | ");
      return rawRaf((ts) => {
        const start = performance.now();
        try { cb(ts); } finally { window.__raf.push({ reg, start, d: performance.now() - start, stack }); }
      });
    };
    window.addEventListener("click", (e) => {
      const n = ++window.__n;
      window.__t0[n] = e.timeStamp;
      performance.mark(`click-${n}`, { startTime: e.timeStamp });
      window.__frames[n] = [];
      const mo = new MutationObserver(() => {
        if (document.querySelector("[role='menu']") && window.__menuAt[n] == null) {
          window.__menuAt[n] = performance.now();
          performance.mark(`menu-inserted-${n}`);
          mo.disconnect();
        }
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }, true);
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === "click") window.__timing.push({ start: e.startTime, dur: e.duration, processingStart: e.processingStart, processingEnd: e.processingEnd }); }).observe({ type: "event", durationThreshold: 16, buffered: true });
    try {
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__loaf.push({ start: e.startTime, dur: e.duration, renderStart: e.renderStart, styleAndLayoutStart: e.styleAndLayoutStart, blocking: e.blockingDuration, first: e.firstUIEventTimestamp, scripts: e.scripts.map((s) => ({ s: s.startTime, d: s.duration, inv: s.invoker, f: s.sourceFunctionName, forced: s.forcedStyleAndLayoutDuration })) }); }).observe({ type: "long-animation-frame", buffered: true });
    } catch {}
  });
  await page.goto(`${base}nautilus/`);
  await page.locator("html[data-site-ready]").waitFor({ state: "attached" });
  await page.locator("#chapter-three").scrollIntoViewIfNeeded();
  await page.locator("#chapter-three[data-chapter-ready]").waitFor({ state: "attached" });
  await page.evaluate(() => new Promise((done) => { let last = scrollY, still = 0; const step = () => { if (Math.abs(scrollY - last) < 0.5) { if (++still >= 3) return done(); } else { last = scrollY; still = 0; } requestAnimationFrame(step); }; requestAnimationFrame(step); }));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  let profileAt = null;
  if (!traced) {
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 250 });
    await cdp.send("Profiler.start");
    profileAt = await page.evaluate(() => performance.now());
  }
  if (traced) await browser.startTracing(page, { categories: ["benchmark", "cc", "viz", "devtools.timeline", "blink.user_timing", "latency", "toplevel", "disabled-by-default-v8.cpu_profiler"] });
  const orders = page.locator("[data-composition='encounter']").getByRole("button", { name: "Orders", exact: true });
  const presses = [];
  for (let i = 1; i <= PRESSES; i++) {
    await orders.click();
    await page.getByRole("menu").waitFor();
    await page.waitForTimeout(400);
    const r = await page.evaluate((n) => {
      const t0 = window.__t0[n];
      const abs = t0;
      const rel = (v) => v - t0;
      const timing = window.__timing.filter((e) => Math.abs(e.start - t0) < 1).at(-1);
      return {
        t0: abs,
        timing: timing && { dur: timing.dur, processingStart: rel(timing.processingStart), processingEnd: rel(timing.processingEnd) },
        menuInsertedAt: window.__menuAt[n] == null ? null : rel(window.__menuAt[n]),
        frames: [],
        raf: window.__raf.filter((c) => c.start >= t0 - 50 && c.start < t0 + 300).map((c) => ({ reg: rel(c.reg), s: rel(c.start), d: c.d, stack: c.stack })),
        loaf: window.__loaf.filter((e) => e.start + e.dur >= t0 && e.start < t0 + 300).map((e) => ({ start: rel(e.start), dur: e.dur, renderStart: rel(e.renderStart), styleAndLayoutStart: rel(e.styleAndLayoutStart), blocking: e.blocking, first: e.first ? rel(e.first) : null, scripts: e.scripts.map((s) => ({ ...s, s: rel(s.s) })) })),
      };
    }, i);
    presses.push({ press: i, ...r });
    await page.keyboard.press("Escape");
    await page.getByRole("menu").waitFor({ state: "hidden" });
    await page.waitForTimeout(200);
  }
  let trace = null;
  let profile = null;
  if (!traced) { const r = await cdp.send("Profiler.stop"); profile = { profileAt, ...r.profile }; }
  const pageClock = traced ? await page.evaluate(() => ({ t0: window.__t0, menuAt: window.__menuAt })) : null;
  if (traced) trace = JSON.parse((await browser.stopTracing()).toString());
  await browser.close();
  return { presses, trace, profile, pageClock };
}

const round = (p) => ({ ...p, timing: p.timing && { ...p.timing, dur: p.timing.dur, processingStart: ms(p.timing.processingStart), processingEnd: ms(p.timing.processingEnd) }, menuInsertedAt: p.menuInsertedAt == null ? null : ms(p.menuInsertedAt), raf: p.raf.map((c) => ({ ...c, reg: ms(c.reg), s: ms(c.s), d: ms(c.d) })), frames: [], loaf: p.loaf.map((e) => ({ ...e, start: ms(e.start), dur: ms(e.dur), renderStart: ms(e.renderStart), styleAndLayoutStart: ms(e.styleAndLayoutStart), first: e.first == null ? null : ms(e.first), scripts: e.scripts.map((s) => ({ ...s, s: ms(s.s), d: ms(s.d) })) })) });

const plain = await run(false);
writeFileSync("orders-profile.json", JSON.stringify({ profile: plain.profile, t0: plain.presses.map((p) => p.t0) }));
const tr = await run(true);

// Trace events inside each press's window, kept by name so the file stays small. Trace ts is microseconds on the trace clock.
const keep = new Set(["PipelineReporter", "BeginImplFrameToSendBeginMainFrame", "SendBeginMainFrameToCommit", "Commit", "EndCommitToActivation", "Activation", "EndActivateToSubmitCompositorFrame", "SubmitCompositorFrameToPresentationCompositorFrame", "EventTiming", "FunctionCall", "UpdateLayoutTree", "Layout", "PrePaint", "Paint", "Layerize", "RunTask", "DrawFrame", "BeginMainThreadFrame", "ActivateLayerTree", "UpdateLayer", "FireAnimationFrame", "HitTest", "CommitLoad"]);
const events = tr.trace.traceEvents ?? tr.trace;
const nameCounts = {};
for (const e of events) nameCounts[e.name] = (nameCounts[e.name] ?? 0) + 1;
const marks = events.filter((e) => /^(click|menu-inserted)-\d+$/.test(e.name) && e.ts);
const clickTs = {};
const menuTs = {};
for (const e of marks) { const [kind, n] = [e.name.replace(/-\d+$/, ""), Number(e.name.match(/\d+$/)[0])]; (kind === "click" ? clickTs : menuTs)[n] = e.ts; }
const perPress = [];
const small = (e) => ({ n: e.name, ph: e.ph, ts: e.ts, dur: e.dur, id: e.id ?? e.id2?.local, tid: e.tid, args: e.name === "PipelineReporter" || e.name === "EventTiming" ? e.args : undefined });
for (let i = 1; i <= PRESSES; i++) {
  const lo = clickTs[i];
  if (lo == null) { perPress.push({ press: i, unmeasured: "no click mark in the trace" }); continue; }
  const hi = lo + 400000;
  const inWin = events.filter((e) => e.ts >= lo - 20000 && e.ts <= hi && keep.has(e.name) && (e.name !== "RunTask" || e.dur >= 1000)).map(small);
  perPress.push({ press: i, menuInsertedAtMs: menuTs[i] == null ? null : ms((menuTs[i] - lo) / 1000), events: inWin.map((e) => ({ ...e, ts: ms((e.ts - lo) / 1000), dur: e.dur == null ? undefined : ms(e.dur / 1000) })) });
}

const cpuKeep = new Set([...keep, "Profile", "ProfileChunk", "TracingStartedInBrowser"]);
const cpuEvents = events.filter((e) => cpuKeep.has(e.name) || /^(click|menu-inserted)-\d+$/.test(e.name)).filter((e) => e.name !== "RunTask" || e.dur >= 1000);
writeFileSync("orders-trace-cpu.json", JSON.stringify({ pageClock: tr.pageClock, events: cpuEvents }));
const out = { plain: plain.presses.map(round), traced: tr.presses.map(round), traceNameCounts: nameCounts, tracePerPress: perPress, markCounts: { clicks: Object.keys(clickTs).length, menus: Object.keys(menuTs).length } };
writeFileSync("orders-timing.json", JSON.stringify(out));
writeFileSync("orders-trace.json", JSON.stringify(perPress));
const summary = (set) => set.map((p) => ({ press: p.press, dur: p.timing?.dur ?? null, menuInsertedAt: p.menuInsertedAt, loaf: p.loaf.length, frames: p.frames.length }));
const text = ["### Orders timing (4x throttle)", "", "```json", JSON.stringify({ plain: summary(out.plain), traced: summary(out.traced), marks: out.markCounts, traceNames: Object.entries(nameCounts).filter(([k]) => keep.has(k)) }), "```"].join("\n");
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
