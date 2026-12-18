// Probe only (ourostack/ouro-ui#1735): opens the Chapter III Orders menu 20 times on a 4x throttled CPU under a Chromium
// trace that carries call stacks, and attributes each synchronous style/layout recalculation to the code that forced it,
// through the build's source maps. Instrumented timing is evidence for where the work is, never gate timing.
import { chromium } from "@playwright/test";
import { createRequire } from "node:module";
import { readFileSync, readdirSync, writeFileSync, appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const base = process.env.PROBE_BASE ?? "http://127.0.0.1:4179/";
const dist = process.env.PROBE_DIST ?? "site/dist";
const out = process.env.PROBE_OUT ?? "orders-invalidation.json";
const PRESSES = 20;
const require = createRequire(import.meta.url);
const { SourceMapConsumer } = require(readdirSync("node_modules/.pnpm").filter((d) => d.startsWith("source-map-js@")).map((d) => join(process.cwd(), "node_modules/.pnpm", d, "node_modules/source-map-js"))[0]);

const maps = new Map();
function mapFrame(frame) {
  const file = frame.url.split("/").pop()?.split("?")[0];
  if (!file) return `${frame.functionName || "(anonymous)"} (no file)`;
  if (!maps.has(file)) {
    const path = join(dist, "assets", `${file}.map`);
    maps.set(file, existsSync(path) ? new SourceMapConsumer(JSON.parse(readFileSync(path, "utf8"))) : null);
  }
  const consumer = maps.get(file);
  const at = consumer?.originalPositionFor({ line: frame.lineNumber + 1, column: frame.columnNumber });
  if (at?.source) return `${at.name ?? frame.functionName ?? "(anonymous)"} ${at.source.replace(/^(\.\.\/)+/, "").replace(/^.*node_modules\//, "node_modules/")}:${at.line}`;
  return `${frame.functionName || "(anonymous)"} ${file}:${frame.lineNumber + 1}:${frame.columnNumber}`;
}

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await page.goto(`${base}nautilus/`);
await page.locator("html[data-site-ready]").waitFor({ state: "attached" });
await page.locator("#chapter-three").scrollIntoViewIfNeeded();
await page.locator("#chapter-three[data-chapter-ready]").waitFor({ state: "attached" });
await page.evaluate(() => new Promise((done) => { let last = scrollY, still = 0; const step = () => { if (Math.abs(scrollY - last) < 0.5) { if (++still >= 3) return done(); } else { last = scrollY; still = 0; } requestAnimationFrame(step); }; requestAnimationFrame(step); }));
const cdp = await page.context().newCDPSession(page);
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
const orders = page.locator("[data-composition='encounter']").getByRole("button", { name: "Orders", exact: true });

await browser.startTracing(page, { categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.stack", "blink.user_timing", "disabled-by-default-devtools.timeline.invalidationTracking", "cc", "viz"] });
for (let i = 1; i <= PRESSES; i++) {
  await page.evaluate((n) => performance.mark(`press-${n}`), i);
  await orders.click();
  await page.getByRole("menu").waitFor();
  await page.evaluate((n) => performance.mark(`press-${n}-end`), i);
  await page.keyboard.press("Escape");
  await page.getByRole("menu").waitFor({ state: "hidden" });
}
const traceBuffer = await browser.stopTracing();
const trace = JSON.parse(traceBuffer.toString("utf8"));
await browser.close();

import { gzipSync } from "node:zlib";
const events = trace.traceEvents ?? trace;
const marks = new Map(events.filter((e) => e.name?.startsWith("press-") && e.ts).map((e) => [e.name, e.ts]));
const windows = [];
for (let i = 1; i <= PRESSES; i++) if (marks.has(`press-${i}`) && marks.has(`press-${i}-end`)) windows.push({ i, from: marks.get(`press-${i}`), to: marks.get(`press-${i}-end`) });

const stackOf = (e) => e.args?.beginData?.stackTrace ?? e.args?.data?.stackTrace ?? e.args?.stackTrace ?? [];
const frames = (e, n) => stackOf(e).slice(0, n).map(mapFrame);
const invalidationNames = new Set(["StyleRecalcInvalidationTracking", "StyleInvalidatorInvalidationTracking", "ScheduleStyleInvalidationTracking", "LayoutInvalidationTracking", "ScheduleStyleRecalculation", "LayoutInvalidationTracking"]);
const ms = (v) => Math.round(v * 100) / 100;

const fieldCheck = {
  eventNamesPresent: Object.fromEntries([...new Set(events.map((e) => e.name))].filter((n) => /Invalidat|UpdateLayoutTree|Layout$|Paint$|Commit|DrawFrame|ScheduleStyle|PipelineReporter|EventTiming|RunTask$/.test(n)).map((n) => [n, events.filter((e) => e.name === n).length])),
  updateLayoutTreeSample: events.filter((e) => e.name === "UpdateLayoutTree").slice(0, 3).map((e) => ({ ph: e.ph, hasDur: e.dur != null, argKeys: Object.keys(e.args ?? {}), argsData: e.args?.data ?? null, beginDataKeys: Object.keys(e.args?.beginData ?? {}), elementCountAt: e.args?.elementCount != null ? "args.elementCount" : e.args?.data?.elementCount != null ? "args.data.elementCount" : e.args?.endData?.elementCount != null ? "args.endData.elementCount" : "not found" })),
  invalidationSample: events.filter((e) => invalidationNames.has(e.name)).slice(0, 3).map((e) => ({ name: e.name, ph: e.ph, argsData: { ...(e.args?.data ?? {}), stackTrace: undefined }, hasStack: stackOf(e).length > 0 })),
  elementCountPresent: events.filter((e) => e.name === "UpdateLayoutTree" && (e.args?.elementCount != null || e.args?.data?.elementCount != null || e.args?.endData?.elementCount != null)).length,
  updateLayoutTreeTotal: events.filter((e) => e.name === "UpdateLayoutTree").length,
};
const countOf = (e) => e.args?.elementCount ?? e.args?.data?.elementCount ?? e.args?.endData?.elementCount ?? null;

const perPress = windows.map((w) => {
  const inside = events.filter((e) => e.ts >= w.from && e.ts <= w.to).sort((a, b) => a.ts - b.ts);
  const recalcs = [];
  let pending = [];
  for (const e of inside) {
    if (invalidationNames.has(e.name)) pending.push(e);
    if (e.name === "UpdateLayoutTree" && e.ph === "X") {
      const by = new Map();
      for (const inv of pending) {
        const d = inv.args?.data ?? {};
        const k = `${inv.name} | ${d.reason ?? ""} | ${d.nodeName ?? ""} | ${d.selectorPart ?? d.invalidationSet ?? ""} <- ${frames(inv, 3).join(" < ")}`;
        by.set(k, (by.get(k) ?? 0) + 1);
      }
      recalcs.push({ atMs: ms((e.ts - w.from) / 1000), durMs: ms((e.dur ?? 0) / 1000), elementCount: countOf(e), reader: frames(e, 4), invalidators: [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => ({ n, k })) });
      pending = [];
    }
  }
  const layouts = inside.filter((e) => e.name === "Layout" && e.ph === "X").map((e) => ({ atMs: ms((e.ts - w.from) / 1000), durMs: ms((e.dur ?? 0) / 1000), reader: frames(e, 4), dirty: e.args?.beginData?.dirtyObjects ?? null, total: e.args?.beginData?.totalObjects ?? e.args?.endData?.totalObjects ?? null }));
  const paints = inside.filter((e) => ["Paint", "Commit", "DrawFrame", "ActivateLayerTree", "UpdateLayer"].includes(e.name)).map((e) => ({ name: e.name, atMs: ms((e.ts - w.from) / 1000), durMs: ms((e.dur ?? 0) / 1000) }));
  return { press: w.i, windowMs: ms((w.to - w.from) / 1000), recalcs, layouts, paints: paints.slice(0, 40) };
});

const summarise = (set) => {
  const rs = set.flatMap((p) => p.recalcs);
  const counts = rs.map((r) => r.elementCount).filter((n) => n != null).sort((a, b) => a - b);
  return { presses: set.length, recalcs: rs.length, recalcMs: ms(rs.reduce((a, r) => a + r.durMs, 0)), elementCount: counts.length ? { min: counts[0], median: counts[counts.length >> 1], max: counts.at(-1), sum: counts.reduce((a, n) => a + n, 0) } : null, layoutMs: ms(set.flatMap((p) => p.layouts).reduce((a, l) => a + l.durMs, 0)) };
};
const result = { fieldCheck, first: perPress.slice(0, 1), second: perPress.slice(1, 2), summary: { press1: summarise(perPress.slice(0, 1)), press2to10: summarise(perPress.slice(1, 10)), press11to20: summarise(perPress.slice(10)) } };
writeFileSync(out, JSON.stringify(result, null, 2));
writeFileSync("orders-invalidation-perpress.json", JSON.stringify(perPress));
const keep = windows.filter((w) => [1, 2, 11].includes(w.i));
writeFileSync("orders-invalidation-raw.json.gz", gzipSync(JSON.stringify(events.filter((e) => keep.some((w) => e.ts >= w.from - 2000 && e.ts <= w.to + 2000)))));

const lines = ["### Orders invalidation probe (instrumented, 4x throttle)", "", "```json", JSON.stringify({ fieldCheck: { ...fieldCheck, updateLayoutTreeSample: fieldCheck.updateLayoutTreeSample.slice(0, 1) }, summary: result.summary }, null, 1).slice(0, 9000), "```"];
const text = lines.join("\n");
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
