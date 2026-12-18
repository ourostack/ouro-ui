// Probe only (ourostack/ouro-ui#1735): opens the Chapter III Orders menu 20 times on a 4x throttled CPU under a Chromium
// trace that carries call stacks, and attributes each synchronous style/layout recalculation to the code that forced it,
// through the build's source maps. Instrumented timing is evidence for where the work is, never gate timing.
import { chromium } from "@playwright/test";
import { createRequire } from "node:module";
import { readFileSync, readdirSync, writeFileSync, appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const base = process.env.PROBE_BASE ?? "http://127.0.0.1:4179/";
const dist = process.env.PROBE_DIST ?? "site/dist";
const out = process.env.PROBE_OUT ?? "orders-layout-stack.json";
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

await browser.startTracing(page, { categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.stack", "blink.user_timing"] });
for (let i = 1; i <= PRESSES; i++) {
  await page.evaluate((n) => performance.mark(`press-${n}`), i);
  await orders.click();
  await page.getByRole("menu").waitFor();
  await page.evaluate((n) => performance.mark(`press-${n}-end`), i);
  await page.keyboard.press("Escape");
  await page.getByRole("menu").waitFor({ state: "hidden" });
}
const trace = JSON.parse((await browser.stopTracing()).toString("utf8"));
await browser.close();

const events = trace.traceEvents ?? trace;
const marks = new Map(events.filter((e) => e.name?.startsWith("press-") && e.ts).map((e) => [e.name, e.ts]));
const windows = [];
for (let i = 1; i <= PRESSES; i++) if (marks.has(`press-${i}`) && marks.has(`press-${i}-end`)) windows.push({ i, from: marks.get(`press-${i}`), to: marks.get(`press-${i}-end`) });

const groups = { early: new Map(), later: new Map() };
const totals = { early: { events: 0, withStack: 0, ms: 0 }, later: { events: 0, withStack: 0, ms: 0 } };
for (const e of events) {
  if (!["UpdateLayoutTree", "Layout"].includes(e.name) || e.ph !== "X") continue;
  const window = windows.find((w) => e.ts >= w.from && e.ts <= w.to);
  if (!window) continue;
  const group = window.i <= 10 ? "early" : "later";
  const stack = e.args?.beginData?.stackTrace ?? e.args?.data?.stackTrace;
  totals[group].events++;
  totals[group].ms += (e.dur ?? 0) / 1000;
  if (!stack?.length) continue;
  totals[group].withStack++;
  const key = `${e.name} <- ${stack.slice(0, 4).map(mapFrame).join(" < ")}`;
  const entry = groups[group].get(key) ?? { key, count: 0, ms: 0 };
  entry.count++;
  entry.ms += (e.dur ?? 0) / 1000;
  groups[group].set(key, entry);
}

const top = (group) => [...groups[group].values()].sort((a, b) => b.ms - a.ms).slice(0, 12).map((x) => ({ ...x, ms: Math.round(x.ms * 10) / 10 }));
const result = { presses: windows.length, totals, early: top("early"), later: top("later") };
writeFileSync(out, JSON.stringify(result, null, 2));

const lines = ["### Orders synchronous layout and style, by forcing stack (instrumented, 4x throttle)", "", `Presses traced: ${windows.length}. ` + JSON.stringify(totals), ""];
for (const group of ["early", "later"]) {
  lines.push(`**${group === "early" ? "Presses 1-10" : "Presses 11-20"}**`, "");
  for (const x of result[group]) lines.push(`- ${x.ms} ms over ${x.count}: ${x.key}`);
  if (!result[group].length) lines.push("- no stack-carrying layout or style events attributed");
  lines.push("");
}
const text = lines.join("\n");
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
