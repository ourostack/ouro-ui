import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { check } from "./registry/ouro/check/run.ts";

const timings = new Map();
const states = [];
const limit = Number(process.env.OURO_PROFILE_LIMIT ?? 50);
let stopped = false;
async function wrapPage(page) {
  await page.addInitScript(() => {
    const data = {};
    window.__ouroApiProfile = data;
    const record = (name, action) => {
      const start = performance.now();
      try { return action(); }
      finally {
        const entry = data[name] ??= { calls: 0, milliseconds: 0 };
        entry.calls++;
        entry.milliseconds += performance.now() - start;
      }
    };
    const method = (object, name, label) => {
      const original = object[name];
      object[name] = function (...args) { return record(label, () => original.apply(this, args)); };
    };
    const getter = (object, name, label) => {
      const descriptor = Object.getOwnPropertyDescriptor(object, name);
      if (!descriptor?.get) return;
      Object.defineProperty(object, name, { ...descriptor, get() { return record(label, () => descriptor.get.call(this)); } });
    };
    method(Document.prototype, "querySelectorAll", "document.querySelectorAll");
    method(Element.prototype, "querySelectorAll", "element.querySelectorAll");
    method(Element.prototype, "getBoundingClientRect", "getBoundingClientRect");
    method(Element.prototype, "checkVisibility", "checkVisibility");
    method(Range.prototype, "getClientRects", "range.getClientRects");
    method(window, "getComputedStyle", "getComputedStyle");
    getter(CSSStyleSheet.prototype, "cssRules", "sheet.cssRules");
    getter(CSSStyleRule.prototype, "cssText", "rule.cssText");
    getter(HTMLElement.prototype, "innerText", "innerText");
  });
  const evaluate = page.evaluate.bind(page);
  page.evaluate = async (fn, ...args) => {
    const name = typeof fn === "function" ? fn.name || "anonymous" : "expression";
    const start = performance.now();
    try {
      const result = await evaluate(fn, ...args);
      if (name === "stateChanges") {
        const request = args[0];
        const fastSaved = request?.capture ? await evaluate(() => Boolean(window.__ouroCheckFast)) : undefined;
        states.push({ request, result, fastSaved });
      }
      return result;
    }
    finally {
      const entry = timings.get(name) ?? { calls: 0, milliseconds: 0 };
      entry.calls++;
      entry.milliseconds += performance.now() - start;
      timings.set(name, entry);
      if (!stopped && name === "stateChanges" && entry.calls >= limit) {
        stopped = true;
        console.log("API", await evaluate(() => window.__ouroApiProfile));
        console.log("STATES", JSON.stringify(states));
        throw new Error("profile limit reached");
      }
    }
  };
  return page;
}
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
  await check({
    targets: ["site/dist"], pages: "/docs/avatar-group/", out: ".tmp-lane-profile-internals",
    sizes: [[390, 844]], themes: ["light"], shard: [3, 4], chromium,
    config: JSON.parse(await readFile(".github/ouro-check.json", "utf8")),
    axe: false, measured: false,
  });
} catch (error) {
  if (error.message !== "profile limit reached") throw error;
} finally {
  console.log("elapsed seconds", (performance.now() - start) / 1000);
  console.log([...timings].sort((a, b) => b[1].milliseconds - a[1].milliseconds).slice(0, 20));
}
