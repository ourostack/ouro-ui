import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const { check } = await import(process.env.OURO_PROFILE_BEFORE === "1"
  ? "./registry/ouro/check/.tmp-lane-run-before.ts"
  : "./registry/ouro/check/run.ts");

const timings = new Map();
const limit = Number(process.env.OURO_PROFILE_LIMIT ?? 0);
const limitOn = process.env.OURO_PROFILE_LIMIT_ON ?? "markStateTargets";
let stopped = false;
const wrapPage = (page) => {
  const evaluate = page.evaluate.bind(page);
  page.evaluate = async (fn, ...args) => {
    const name = typeof fn === "function" ? fn.name || "anonymous" : "expression";
    const start = performance.now();
    try {
      return await evaluate(fn, ...args);
    } finally {
      const current = timings.get(name) ?? { calls: 0, milliseconds: 0 };
      current.calls += 1;
      current.milliseconds += performance.now() - start;
      timings.set(name, current);
      if (!stopped && limit && name === limitOn && current.calls >= limit) {
        stopped = true;
        throw new Error("profile limit reached");
      }
    }
  };
  return page;
};
const launch = chromium.launch.bind(chromium);
chromium.launch = async (...args) => {
  const browser = await launch(...args);
  const newPage = browser.newPage.bind(browser);
  const newContext = browser.newContext.bind(browser);
  browser.newPage = async (...options) => wrapPage(await newPage(...options));
  browser.newContext = async (...options) => {
    const context = await newContext(...options);
    const contextPage = context.newPage.bind(context);
    context.newPage = async (...pageOptions) => wrapPage(await contextPage(...pageOptions));
    return context;
  };
  return browser;
};

const start = performance.now();
try {
  const result = await check({
    targets: ["site/dist"],
    pages: "/docs/avatar-group/",
    out: limit ? ".tmp-lane-profile-partial" : process.env.OURO_PROFILE_MEASURED === "1" ? ".tmp-lane-profile-measured" : ".tmp-lane-profile-report",
    sizes: [[390, 844]],
    themes: ["light"],
    shard: [3, 4],
    chromium,
    config: JSON.parse(await readFile(".github/ouro-check.json", "utf8")),
    axe: false,
    measured: process.env.OURO_PROFILE_MEASURED === "1",
  });
  console.log("gated", result.gated.length);
} catch (error) {
  if (error.message !== "profile limit reached") throw error;
} finally {
  console.log("elapsed seconds", (performance.now() - start) / 1000);
  console.log([...timings].sort((a, b) => b[1].milliseconds - a[1].milliseconds).slice(0, 25));
}
