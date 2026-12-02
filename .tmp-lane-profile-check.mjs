import { writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { check } from "./registry/ouro/check/run.ts";

const start = Date.now();
const times = new Map();
const issues = new Map();
const calls = new Map();
const differences = [];
let scaleSample;
let browser;
let stopped = false;
const wrap = (page) => {
  const evaluate = page.evaluate.bind(page);
  page.evaluate = async (fn, arg) => {
    if (!stopped && Date.now() - start > 45_000) {
      stopped = true;
      throw new Error("profile complete");
    }
    const option = fn?.name === "stateChanges" && arg && typeof arg === "object"
      ? arg.capture ? ":capture" : arg.discoverOnly ? ":discover" : arg.finish ? ":finish" : ":scroll"
      : fn?.name === "findOverlaps" ? `:${JSON.stringify(arg)}` : "";
    const name = `${typeof fn === "function" ? fn.name || fn.toString().slice(0, 100).replace(/\s+/g, " ") : "expression"}${option}`;
    const begin = performance.now();
    try {
      const difference = fn?.name === "stateChanges" && arg?.finish && differences.length < 12
        ? await evaluate((ref) => {
          const before = window.__ouroCheckLooks;
          if (!before) return null;
          const transient = new Set(["tabindex", "data-focus", "data-focus-visible", "data-focused", "data-hover", "data-hovered", "data-highlighted", "data-popup-open", "data-ouro-modality", "data-ouro-pressed-focus", "data-ouro-pressed-within"]);
          const elements = [document.documentElement, document.body, ...document.body.querySelectorAll("*")];
          const changes = [];
          for (const element of elements) {
            const previous = before.get(element);
            if (!previous) {
              const style = getComputedStyle(element);
              const kind = window.__ouroCheckTargetKind?.(element, style, element.getBoundingClientRect());
              changes.push({ tag: element.tagName, added: true, markup: element.outerHTML.slice(0, 250), target: kind });
              continue;
            }
            const style = getComputedStyle(element);
            const attributes = [style.display, ...[...element.attributes].filter(({ name }) => name !== "data-ouro-check-ref" && (name === "tabindex" || !transient.has(name))).map(({ name, value }) => `${name}=${value}`)].sort().join("|");
            const kind = window.__ouroCheckTargetKind?.(element, style, element.getBoundingClientRect());
            const target = kind ? `${Number(kind.focus)}${Number(kind.row)}` : "";
            const name = (element.getAttribute("aria-label") || (element instanceof HTMLElement ? element.innerText : element.textContent) || "").trim().replace(/\s+/g, " ");
            if (attributes !== previous.attributes || target !== previous.target || (target && name !== previous.targetName) || element.parentElement !== previous.parent) {
              changes.push({ tag: element.tagName, before: previous.attributes, after: attributes, targetBefore: previous.target, targetAfter: target, nameBefore: previous.targetName.slice(0, 100), nameAfter: name.slice(0, 100), reparented: element.parentElement !== previous.parent });
            }
          }
          const current = document.querySelector(`[data-ouro-check-ref~="${ref}"]`);
          return { before: before.size, after: elements.length, current: current?.outerHTML.slice(0, 250), changes: changes.slice(0, 12) };
        }, arg.finish)
        : null;
      const result = await evaluate(fn, arg);
      if (difference && result.revealed && !result.targetsUnchanged) differences.push(difference);
      if (fn?.name === "markStateTargets") {
        const key = new Error().stack?.split("\n").slice(2, 5).join(" ");
        calls.set(key, (calls.get(key) ?? 0) + 1);
      }
      if (fn?.name === "stateChanges" && arg?.finish) {
        const key = JSON.stringify({ revealed: result.revealed, targetsUnchanged: result.targetsUnchanged, layout: result.layout, paint: result.paint, ring: result.ring, attributes: result.attributes, stylesheets: result.stylesheets });
        calls.set(key, (calls.get(key) ?? 0) + 1);
      }
      if (!scaleSample && Array.isArray(result) && result.some((issue) => issue?.rule === "type-scale")) {
        scaleSample = await evaluate(() => ({
          active: document.activeElement?.outerHTML.slice(0, 300),
          hovered: [...document.querySelectorAll(":hover")].map((element) => element.outerHTML.slice(0, 150)),
          sizes: [...document.body.querySelectorAll("*")].filter((element) =>
            [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) &&
            element.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
            .map((element) => ({ size: getComputedStyle(element).fontSize, text: element.textContent?.trim().slice(0, 80), tag: element.tagName, class: element.className }))
            .filter(({ size }) => size === "22px"),
        }));
      }
      if (Array.isArray(result)) {
        for (const issue of result) {
          if (!issue || typeof issue !== "object" || typeof issue.rule !== "string") continue;
          const key = JSON.stringify([name, issue.rule, issue.element, issue.detail]);
          issues.set(key, (issues.get(key) ?? 0) + 1);
        }
      }
      return result;
    } finally {
      const current = times.get(name) ?? { calls: 0, milliseconds: 0 };
      current.calls++;
      current.milliseconds += performance.now() - begin;
      times.set(name, current);
    }
  };
  const screenshot = page.screenshot.bind(page);
  page.screenshot = async (...args) => {
    const begin = performance.now();
    try {
      return await screenshot(...args);
    } finally {
      const current = times.get("screenshot") ?? { calls: 0, milliseconds: 0 };
      current.calls++;
      current.milliseconds += performance.now() - begin;
      times.set("screenshot", current);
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
    targets: ["site/dist"], pages: "/apple/reins/", out: ".tmp-lane-profile-check",
    sizes: [[1440, 900]], themes: ["light"], shard: [1, 4], chromium: engine,
    measured: false, config: JSON.parse(await readFile(".github/ouro-check.json", "utf8")),
  });
} catch (error) {
  if (!String(error).includes("profile complete")) console.error(error);
} finally {
  await browser?.close();
  writeFileSync(".tmp-lane-profile-check-results.json", JSON.stringify([...times.entries()].sort((a, b) => b[1].milliseconds - a[1].milliseconds), null, 2));
  writeFileSync(".tmp-lane-profile-check-issues.json", JSON.stringify([...issues.entries()].sort((a, b) => b[1] - a[1]), null, 2));
  writeFileSync(".tmp-lane-profile-check-calls.json", JSON.stringify([...calls.entries()].sort((a, b) => b[1] - a[1]), null, 2));
  writeFileSync(".tmp-lane-profile-check-differences.json", JSON.stringify(differences, null, 2));
  writeFileSync(".tmp-lane-profile-check-scale.json", JSON.stringify(scaleSample ?? null, null, 2));
  console.log("Wrote .tmp-lane-profile-check-results.json");
  process.exit(0);
}
