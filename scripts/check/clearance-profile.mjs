import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { check } from "../../registry/ouro/check/run.ts";

const start = Date.now();
const times = new Map();
const samples = [];
let compared = 0;
let browser;
const wrap = (page) => {
  const evaluate = page.evaluate.bind(page);
  page.evaluate = async (fn, arg) => {
    if (Date.now() - start > 75_000) throw new Error("profile complete");
    const compare = compared < 8 && fn?.name === "stateChanges" && arg?.finish && await evaluate((ref) => {
      const target = document.querySelector(`[data-ouro-check-ref~="${ref}"]`);
      if (target?.localName !== "a" || !/benchmark|errand|reviews|adoption|current|company|borrowed/i.test(target.textContent ?? "")) return false;
      window.__ouroProfileLooks = window.__ouroCheckLooks;
      return Boolean(window.__ouroProfileLooks);
    }, arg.finish);
    const option = fn?.name === "stateChanges" && arg && typeof arg === "object"
      ? arg.capture ? ":capture" : arg.discoverOnly ? ":discover" : arg.finish ? ":finish" : ":scroll"
      : fn?.name === "findOverlaps" ? `:${JSON.stringify(arg)}` : "";
    const name = `${typeof fn === "function" ? fn.name || "frame" : "expression"}${option}`;
    const begin = performance.now();
    try {
      const result = await evaluate(fn, arg);
      if (fn?.name === "stateChanges" && arg?.finish && result?.layout && samples.length < 80) {
        if (compare) {
          compared++;
          await evaluate(() => {
            const keys = ["__ouroCheckLooks", "__ouroCheckAnimations", "__ouroCheckEnding", "__ouroCheckSheets", "__ouroCheckFast"];
            window.__ouroProfileGlobals = keys.map((key) => [key, Object.hasOwn(window, key), window[key]]);
          });
          await evaluate(fn, { capture: true });
        }
        const state = await evaluate(({ ref, compare }) => {
          const target = document.querySelector(`[data-ouro-check-ref~="${ref}"]`);
          const describe = (element) => element && ({
            tag: element.tagName,
            id: element.id,
            text: (element.getAttribute("aria-label") || element.textContent || "").trim().slice(0, 60),
          });
          const differences = [];
          const layoutDifferences = [];
          if (compare) for (const [element, before] of window.__ouroProfileLooks) {
            const now = window.__ouroCheckLooks?.get(element);
            if (now && before.layout !== now.layout) {
              const oldParts = before.layout.split("|");
              const newParts = now.layout.split("|");
              layoutDifferences.push({
                ...describe(element),
                attributes: [before.attributes, now.attributes],
                parts: Array.from({ length: Math.max(oldParts.length, newParts.length) }, (_, index) =>
                  oldParts[index] === newParts[index] ? null : { index, before: oldParts[index], after: newParts[index] }).filter(Boolean).slice(0, 12),
              });
            }
            if (!element.isConnected) {
              differences.push({ ...describe(element), removed: true });
              continue;
            }
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            const visible = rect.width > 1 && rect.height > 1 && Number(style.opacity) > 0.05 &&
              !element.closest('[hidden], [inert], [aria-hidden=true]') &&
              element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
            const oldBox = before.layout.split("|").slice(0, 4).map(Number);
            const box = [rect.x, rect.y, rect.width, rect.height];
            const tabIndex = element.getAttribute("tabindex");
            if (visible !== before.visible || tabIndex !== before.tabIndex || box.some((value, index) => value !== oldBox[index])) {
              differences.push({ ...describe(element), visible: [before.visible, visible], tabIndex: [before.tabIndex, tabIndex], box: [oldBox, box] });
            }
          }
          if (compare) for (const [key, existed, value] of window.__ouroProfileGlobals) {
            if (existed) window[key] = value;
            else delete window[key];
          }
          return {
            target: describe(target),
            active: describe(document.activeElement),
            hovered: [...document.querySelectorAll(":hover")].slice(-4).map(describe),
            elements: document.body.querySelectorAll("*").length,
            differences: differences.slice(0, 20),
            layoutDifferences: layoutDifferences.slice(0, 12),
          };
        }, { ref: arg.finish, compare });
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
