// PROBE ONLY (diag/behind-backdrop-panel-toggle): traces Composer's expand move in composer/BehindBackdrop per frame.
// node feel/bb-trace.mts --engine chromium --repeats 5 [--reuse-build] --out .tmp/feel/bb-trace
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { launchBrowser } from "../scripts/chromium-launch.mjs";
import { buildAll, work, type EngineName } from "./engines.mts";
import { serveWithProbe } from "./service.mts";

const { values } = parseArgs({
  options: {
    engine: { type: "string", default: "chromium" },
    story: { type: "string", default: "composer/BehindBackdrop" },
    repeats: { type: "string", default: "5" },
    "reuse-build": { type: "boolean", default: false },
    out: { type: "string", default: join(work, "bb-trace") },
  },
});
const engine = values.engine as EngineName;
const out = resolve(values.out);
mkdirSync(out, { recursive: true });
const probe = values["reuse-build"] ? join(work, "probe/ouro-feel-probe.js") : await buildAll();
if (!existsSync(probe)) throw new Error("no probe build");
const playwright = await import("playwright");
const browser = await launchBrowser(playwright[engine as "chromium" | "webkit"]);
const service = await serveWithProbe(join(work, "page"), probe);
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
page.on("console", (message) => console.log(`[page] ${message.text()}`));
await Promise.all([service.hello(), page.goto(`${service.url}stability.html`)]);
const call = <T,>(name: string, ...args: unknown[]) =>
  page.evaluate(([name, args]) => (window as unknown as { ouroFeelCalls: Record<string, (...a: unknown[]) => unknown> }).ouroFeelCalls[name as string]!(...(args as unknown[])), [name, args] as const) as Promise<T>;

const targets = await call<string[]>("bbTargets", values.story);
const index = targets.findIndex((target) => target.includes("button[button:expand]"));
console.log(`${engine} ${browser.version()} targets:`, targets, "expand index", index);
const summary: unknown[] = [];
for (let rep = 0; rep < Number(values.repeats); rep++) {
  for (const [withWatch, collapse] of [[true, false], [false, false], [true, true], [false, true]] as const) {
    const trace = await call<{ findings: unknown[]; samples: Record<string, unknown>[] }>("bbTrace", values.story, index, 16, withWatch, collapse);
    writeFileSync(join(out, `${engine}-trace-${rep}-${withWatch ? "watch" : "bare"}-${collapse ? "collapse" : "expand"}.json`), `${JSON.stringify(trace, null, 2)}\n`);
    summary.push({ rep, withWatch, findings: trace.findings.length });
    console.log(`${engine} rep ${rep} watch=${withWatch} collapse=${collapse}: ${trace.findings.length} panelToggleGeometryJumps findings`);
  }
}

// Pictures: held at chosen animation times, and (Chromium) a screencast of a real-time press.
const frozen = await call<{ before: { storyRoot: { x: number; y: number; w: number; h: number } } }>("bbFreeze", values.story, index);
const box = frozen.before.storyRoot;
const clip = { x: Math.max(0, box.x - 8), y: Math.max(0, box.y - 8), width: box.w + 16, height: box.h + 16 };
const steps: unknown[] = [{ ms: "held-0", ...frozen }];
await page.screenshot({ path: join(out, `${engine}-held-000ms.png`), clip });
for (const ms of [8, 17, 33, 50, 67, 100, 150, 200, 300, 400, 500]) {
  const snap = await call<unknown>("bbStep", ms);
  steps.push({ ms, snap });
  await page.screenshot({ path: join(out, `${engine}-held-${String(ms).padStart(3, "0")}ms.png`), clip });
}
writeFileSync(join(out, `${engine}-held.json`), `${JSON.stringify(steps, null, 2)}\n`);

if (engine === "chromium") {
  const cdp = await page.context().newCDPSession(page);
  const shots: { ts: number; data: string }[] = [];
  cdp.on("Page.screencastFrame", (event: { data: string; sessionId: number; metadata: { timestamp: number } }) => {
    shots.push({ ts: event.metadata.timestamp, data: event.data });
    void cdp.send("Page.screencastFrameAck", { sessionId: event.sessionId });
  });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  await call("bbTargets", values.story);
  await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
  const trace = await call<{ pressWall: number }>("bbTrace", values.story, index, 30, false);
  await cdp.send("Page.stopScreencast");
  writeFileSync(join(out, `${engine}-screencast-trace.json`), `${JSON.stringify(trace, null, 2)}\n`);
  const t0 = trace.pressWall / 1000;
  shots.filter((shot) => shot.ts >= t0 - 0.1 && shot.ts <= t0 + 0.8).forEach((shot, i) => writeFileSync(join(out, `${engine}-cast-${String(i).padStart(3, "0")}-${Math.round((shot.ts - t0) * 1000)}ms.png`), Buffer.from(shot.data, "base64")));
  console.log(`screencast frames: ${shots.length}`);
}
writeFileSync(join(out, `${engine}-summary.json`), `${JSON.stringify(summary, null, 2)}\n`);
service.close();
await browser.close();
