import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { check } from "../../registry/ouro/check/run.ts";

const start = Date.now();
const times = new Map();
const samples = [];
let browser;
const wrap = (page) => {
  const evaluate = page.evaluate.bind(page);
  page.evaluate = async (fn, arg) => {
    if (Date.now() - start > 75_000) throw new Error("profile complete");
    const option = fn?.name === "stateChanges" && arg && typeof arg === "object"
      ? arg.capture ? ":capture" : arg.discoverOnly ? ":discover" : arg.finish ? ":finish" : ":scroll"
      : fn?.name === "findOverlaps" ? `:${JSON.stringify(arg)}` : "";
    const name = `${typeof fn === "function" ? fn.name || "frame" : "expression"}${option}`;
    const begin = performance.now();
    try {
      const result = await evaluate(fn, arg);
      if (fn?.name === "stateChanges" && arg?.finish && result?.layout && samples.length < 80) {
        const state = await evaluate((ref) => {
          const target = document.querySelector(`[data-ouro-check-ref~="${ref}"]`);
          const describe = (element) => element && ({
            tag: element.tagName,
            id: element.id,
            text: (element.getAttribute("aria-label") || element.textContent || "").trim().slice(0, 60),
          });
          return {
            target: describe(target),
            active: describe(document.activeElement),
            hovered: [...document.querySelectorAll(":hover")].slice(-4).map(describe),
            elements: document.body.querySelectorAll("*").length,
          };
        }, arg.finish);
        samples.push({ ...state, changes: result, stack: new Error().stack?.split("\n").slice(2, 6) });
      }
      return result;
    } finally {
      const current = times.get(name) ?? { calls: 0, milliseconds: 0 };
      current.calls++;
      current.milliseconds += performance.now() - begin;
      times.set(name, current);
    }
  };
  return page;
};
const engine = {
  launch: async (options) => {
    browser = await chromium.launch(options);
    const newPage = browser.newPage.bind(browser);
    browser.newPage = async (...args) => wrap(await newPage(...args));
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (...args) => {
      const context = await newContext(...args);
      const create = context.newPage.bind(context);
      context.newPage = async (...pageArgs) => wrap(await create(...pageArgs));
      return context;
    };
    return browser;
  },
};

try {
  await check({
    targets: ["site/dist"], pages: "/apple/reins/", out: ".tmp/clearance-profile",
    sizes: [[1440, 900]], themes: ["light"], shard: [1, 4], chromium: engine,
    measured: false, config: JSON.parse(readFileSync(".github/ouro-check.json", "utf8")),
  });
} catch (error) {
  if (!String(error).includes("profile complete")) throw error;
} finally {
  await browser?.close();
  mkdirSync(".tmp", { recursive: true });
  const result = { seconds: (Date.now() - start) / 1000, times: [...times.entries()].sort((a, b) => b[1].milliseconds - a[1].milliseconds), samples };
  writeFileSync(".tmp/clearance-state-profile.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ seconds: result.seconds, times: result.times.slice(0, 15), samples: samples.length }));
}
