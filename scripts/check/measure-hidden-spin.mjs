import { chromium, webkit } from "playwright";
import { launchBrowser } from "../chromium-launch.mjs";

const wait = (ms) => new Promise((resolve) => globalThis.setTimeout(resolve, ms));
const spinner = '<svg class="spinner" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="36 15"/></svg>';
const cases = {
  shown: `<div>${spinner}</div>`,
  display: `<div style="display:none">${spinner}</div>`,
  visibility: `<div style="visibility:hidden">${spinner}</div>`,
  opacity: `<div style="opacity:0">${spinner}</div>`,
  details: `<details><summary>Closed</summary>${spinner}</details>`,
  hidden: `<div hidden>${spinner}</div>`,
  inert: `<div inert>${spinner}</div>`,
  zero: `<div style="--size:0px">${spinner}</div>`,
};

async function traceFrames(page, name) {
  const counts = name === "chromium" ? { BeginFrame: 0, DrawFrame: 0, Paint: 0 } : { RenderingFrame: 0, Paint: 0, Composite: 0, Layout: 0 };
  const count = (type) => { counts[type] = (counts[type] ?? 0) + 1; };
  if (name === "chromium") {
    const session = await page.context().newCDPSession(page);
    session.on("Tracing.dataCollected", ({ value }) => {
      for (const event of value) {
        if (event.ph !== "E" && ["DrawFrame", "Paint", "BeginFrame"].includes(event.name)) count(event.name);
      }
    });
    await session.send("Tracing.start", { categories: "devtools.timeline,disabled-by-default-devtools.timeline.frame,cc,benchmark,viz", transferMode: "ReportEvents" });
    return async () => {
      const done = new Promise((resolve) => session.once("Tracing.tracingComplete", resolve));
      await session.send("Tracing.end");
      await done;
      await session.detach();
      return counts;
    };
  }
  // The pinned driver exposes WebKit's native timeline through its in-process session.
  const session = page._connection.toImpl(page).delegate._session;
  const recorded = ({ record }) => {
    const visit = (entry) => {
      if (["RenderingFrame", "Paint", "Composite", "Layout"].includes(entry.type)) count(entry.type);
      for (const child of entry.children ?? []) visit(child);
    };
    visit(record);
  };
  session.on("Timeline.eventRecorded", recorded);
  await session.send("Timeline.start", { maxCallStackDepth: 0 });
  return async () => {
    await session.send("Timeline.stop");
    session.off("Timeline.eventRecorded", recorded);
    return counts;
  };
}

const results = {};
for (const [name, engine] of Object.entries({ chromium, webkit })) {
  const rows = {};
  for (const [id, markup] of Object.entries(cases)) {
    const browser = await launchBrowser(engine, { headless: true });
    try {
      results[name] ??= { version: browser.version(), requestedWindowMs: 320, rows };
      const page = await browser.newPage();
      await page.setContent(`
        <style>
          @keyframes ouro-spin { to { transform: rotate(360deg); } }
          .spinner { display:block; width:var(--size,20px); height:var(--size,20px); animation:ouro-spin .8s linear infinite; }
        </style>${markup}`);
      await page.evaluate(() => Promise.all(globalThis.document.getAnimations().map((animation) => animation.ready)));
      await wait(100);
      const first = await page.evaluate(() => {
        const el = globalThis.document.querySelector(".spinner");
        const animation = el.getAnimations()[0];
        return { visible: el.checkVisibility({ visibilityProperty: true, opacityProperty: true }), width: el.getBoundingClientRect().width, state: animation?.playState ?? "none", time: animation?.currentTime ?? null };
      });
      const stop = await traceFrames(page, name);
      const start = globalThis.performance.now();
      await wait(320);
      const sampleMs = Math.round(globalThis.performance.now() - start);
      const frames = await stop();
      const second = await page.evaluate(() => globalThis.document.querySelector(".spinner").getAnimations()[0]?.currentTime ?? null);
      rows[id] = { ...first, advances: second > first.time, sampleMs, frames };
    } finally {
      await browser.close();
    }
  }
}
console.log(JSON.stringify(results, null, 2));
