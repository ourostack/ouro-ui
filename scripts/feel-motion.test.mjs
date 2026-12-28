/* global document, getComputedStyle, ouroFeel, FocusEvent, KeyboardEvent, PointerEvent, requestAnimationFrame, setTimeout */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { feelProbeScript } from "./registry.mts";
import { judge, markdown, html } from "../feel/report.ts";
import { launchBrowser } from "./chromium-launch.mjs";
import { notApplicable, sweptModes } from "../feel/motion-modes.mts";

let browser;
before(async () => { browser = await launchBrowser(chromium); });
after(async () => { await browser?.close(); });

async function pageWithProbe() {
  const page = await browser.newPage();
  await page.setContent(`<style>:root { --ouro-duration-quick: 100ms; --ouro-duration-fast: 200ms; --ouro-duration-slow: 350ms; --ouro-ease-out: cubic-bezier(0.23, 1, 0.32, 1) } #item { width: 40px; height: 40px; }</style><div id="item"></div>`);
  await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
  return page;
}

test("Feel motion measures packaged animation properties, duration and keyboard input without counting older animations", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      const old = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 2000, iterations: Infinity });
      ouroFeel.watchMotion({ case: "key" });
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      el.animate([{ width: "40px" }, { width: "80px" }], { duration: 375 });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const result = ouroFeel.stopMotion(true);
      old.cancel();
      return result;
    });
    assert.equal(result.measures.motionProperties, 1);
    assert.ok(result.measures.motionDurations >= 1);
    assert.equal(result.measures.motionKeyboard, 1);
    assert.equal(result.unmeasured.motionPreexisting, undefined);
    assert.match(result.motionDetails.find((d) => d.measure === "motionProperties").detail, /width/);
    assert.equal(result.unmeasured.motionGesture, undefined);
    assert.equal(result.unmeasured.motionScripted, undefined);
  } finally { await page.close(); }
});

test("Feel motion allows a layout property only in the component that keeps it, not one nested inside it, and an SVG stroke drawing in, a clip reveal and a loop's object position", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      document.body.insertAdjacentHTML("beforeend", `<div data-ouro="porthole"><div><span id="kept"></span><div data-ouro="badge"><span id="nested"></span></div></div></div><div data-ouro="badge"><span id="other"></span></div><svg><path id="stroke" d="M0 0L10 10"></path></svg><img id="sprite" alt="">`);
      ouroFeel.watchMotion({ case: "allowed", allowed: { porthole: ["width"] } });
      const run = (selector, keyframes, timing = { duration: 200 }) => document.querySelector(selector).animate(keyframes, timing);
      run("#kept", [{ width: "10px" }, { width: "20px" }]);
      run("#kept", [{ height: "10px" }, { height: "20px" }]);
      run("#other", [{ width: "10px" }, { width: "20px" }]);
      run("#nested", [{ width: "10px" }, { width: "20px" }]);
      run("#stroke", [{ strokeDashoffset: "10" }, { strokeDashoffset: "0" }]);
      run("#item", [{ strokeDashoffset: "10" }, { strokeDashoffset: "0" }]);
      run("#item", [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0)" }]);
      run("#sprite", [{ objectPosition: "0 0" }, { objectPosition: "-100px 0" }], { duration: 800, iterations: Infinity });
      run("#sprite", [{ objectPosition: "0 0" }, { objectPosition: "-100px 0" }]);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return ouroFeel.stopMotion(true);
    });
    const found = result.motionDetails.filter((d) => d.measure === "motionProperties").map((d) => `${d.element} ${d.detail}`);
    assert.deepEqual(found.sort(), [
      "div#item animated properties: strokeDashoffset",
      "img#sprite animated properties: objectPosition",
      "span#kept animated properties: height",
      "span#nested animated properties: width",
      "span#other animated properties: width",
    ]);
    assert.equal(result.measures.motionProperties, 5);
  } finally { await page.close(); }
});

test("Feel motion's layout allowances give each component the properties of the allowed files it imports", async () => {
  const { layoutAllowances } = await import("../feel/layout-allowed.mts");
  const allowed = layoutAllowances(process.cwd());
  assert.deepEqual(allowed.porthole?.sort(), ["backgroundColor", "borderColor", "boxShadow", "width"]);
  assert.ok(allowed.accordion?.includes("gridTemplateRows"), "accordion imports the CSS panel");
  assert.deepEqual(allowed.card?.sort(), ["gridTemplateRows", "opacity"], "Card names its root in a props object");
  assert.ok(allowed["tool-call"]?.includes("gridTemplateRows"), "a tool call reaches the CSS panel through Collapsible");
  assert.deepEqual(allowed.composer?.filter((property) => property === "height"), ["height"]);
  assert.ok(allowed["navigation-menu"]?.includes("left") && allowed["navigation-menu"]?.includes("width"));
  assert.equal(allowed["time-grid"], undefined);
  assert.equal(allowed.badge, undefined);
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { scratchDir } = await import("./scratch.mjs");
  const root = scratchDir("feel-layout-allowed-");
  const write = (path, text) => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const list = (entries) => write("scripts/layout-animation-allowed.json", JSON.stringify(entries));
  write("registry/ouro/lib/ouro/panel.tsx", `export const panel = "transition-[height]";\nexport type Panel = string;\n`);
  write("registry/ouro/components/ouro/runs/runs.tsx", `import { panel } from "@/registry/ouro/lib/ouro/panel";\nexport const Runs = () => <div data-ouro="runs" className={panel} />;\n`);
  write("registry/ouro/components/ouro/typed/typed.tsx", `import type { Panel } from "@/registry/ouro/lib/ouro/panel";\nimport { type Panel as Same } from "@/registry/ouro/lib/ouro/panel";\nexport const Typed = (_: Panel, __: Same) => <div data-ouro="typed" />;\n`);
  list({ "registry/ouro/lib/ouro/panel.tsx": { "transition-[height]": "a reason" } });
  assert.deepEqual(layoutAllowances(root), { runs: ["height"] }, "a type-only import keeps no animation");
  list({ "registry/ouro/lib/ouro/panel.tsx": { "h-auto": "a reason" } });
  assert.throws(() => layoutAllowances(root), /"h-auto" names no transition Feel can read\. Fix:/);
  list({ "registry/ouro/lib/ouro/panel.tsx": { "transition-[height]": "a reason" }, "registry/ouro/lib/ouro/lost.tsx": { "transition-[width]": "a reason" } });
  write("registry/ouro/lib/ouro/lost.tsx", `export const lost = "transition-[width]";\n`);
  assert.throws(() => layoutAllowances(root), /registry\/ouro\/lib\/ouro\/lost\.tsx keeps an animation no component's data-ouro root reaches/);
});

test("Feel motion leaves the period and easing of a loop that never ends to the loop, and still measures its properties", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      ouroFeel.watchMotion({ case: "spinner" });
      el.animate([{ transform: "rotate(0)" }, { transform: "rotate(360deg)" }], { duration: 800, easing: "linear", iterations: Infinity });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return ouroFeel.stopMotion(true);
    });
    assert.equal(result.measures.motionDurations, 0);
    assert.equal(result.measures.motionEasing, 0);
    assert.equal(result.measures.motionProperties, 0);
    const moving = await page.evaluate(async () => {
      ouroFeel.watchMotion({ case: "looping-left" });
      document.querySelector("#item").animate([{ left: "0px" }, { left: "10px" }], { duration: 800, easing: "linear", iterations: Infinity });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return ouroFeel.stopMotion(true);
    });
    assert.ok(moving.measures.motionProperties > 0);
  } finally { await page.close(); }
});

test("Feel motion counts multiple effects once per element and action, then counts a second action", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      el.addEventListener("click", () => {
        el.animate([{ width: "40px" }, { width: "80px" }], 200);
        el.animate([{ height: "40px" }, { height: "80px" }], 200);
      });
      ouroFeel.watchMotion({ case: "actions" });
      el.click();
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      el.click();
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return ouroFeel.stopMotion(true);
    });
    assert.equal(result.measures.motionProperties, 2);
    const findings = result.motionDetails.filter((d) => d.measure === "motionProperties");
    assert.equal(findings.length, 2);
    assert.ok(findings.every((d) => d.detail.includes("width") && d.detail.includes("height")));
  } finally { await page.close(); }
});

test("Feel motion equates timing keywords with bezier tokens and reports delay and iterations separately", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      document.documentElement.style.setProperty("--ouro-ease-keyword", "cubic-bezier(.25, .1, .25, 1)");
      ouroFeel.watchMotion({ case: "timing" });
      document.querySelector("#item").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease", delay: 50, iterations: 3 });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return ouroFeel.stopMotion(true);
    });
    assert.equal(result.measures.motionDurations, 0);
    assert.equal(result.measures.motionEasing, 0);
    assert.match(result.motionDetails.find((d) => d.measure === "motionTiming").detail, /duration 200ms; delay 50ms; end delay 0ms; iterations 3/);
    assert.equal(result.unmeasured.motionTiming, undefined);
  } finally { await page.close(); }
});

test("Feel motion catches animation after text-entry keys without recording typed text", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      document.querySelector("#item").setAttribute("contenteditable", "");
      ouroFeel.watchMotion({ case: "clean" });
      document.querySelector("#item").dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
      document.querySelector("#item").animate([{ transform: "translateX(0px)", opacity: 0 }, { transform: "translateX(10px)", opacity: 1 }], { duration: 200 });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return ouroFeel.stopMotion(true);
    });
    assert.equal(result.measures.motionProperties, 0);
    assert.equal(result.measures.motionDurations, 0);
    assert.equal(result.measures.motionKeyboard, 1);
    assert.doesNotMatch(JSON.stringify(result.motionDetails), /key: a/);
  } finally { await page.close(); }
});

test("Feel motion checks easing and the fast role for frequent interactions", async () => {
  const page = await pageWithProbe();
  try {
    const results = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      const run = async (duration, easing) => {
        ouroFeel.watchMotion({ case: "frequent", frequent: true });
        document.querySelector("#item").dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
        const animation = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const result = ouroFeel.stopMotion(true);
        animation.cancel();
        return result;
      };
      return [await run(200, "cubic-bezier(0.23, 1, 0.32, 1)"), await run(350, "ease-in"), await run(100, "cubic-bezier(0.23, 1, 0.32, 1)"), await run(125, "cubic-bezier(0.23, 1, 0.32, 1)")];
    });
    assert.equal(results[0].measures.motionDurations, 0);
    assert.equal(results[0].measures.motionEasing, 0);
    assert.equal(results[0].measures.motionFrequent, 0);
    assert.equal(results[1].measures.motionDurations, 0);
    assert.equal(results[1].measures.motionEasing, 1);
    assert.equal(results[1].measures.motionFrequent, 1);
    assert.equal(results[2].measures.motionFrequent, 0);
    assert.equal(results[3].measures.motionFrequent, 1);
    assert.match(results[1].motionDetails.find((d) => d.measure === "motionFrequent").detail, /350ms.*200ms\), after a hover on div#item$/);
    assert.equal(results[0].unmeasured.motionTokenSource, undefined);
  } finally { await page.close(); }
});

test("Feel motion lets a frequent press scale last the press token, and holds opacity to the fast token", async () => {
  const page = await pageWithProbe();
  try {
    const results = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      document.documentElement.style.setProperty("--ouro-duration-press", "250ms");
      const run = async (property, from, to, duration) => {
        el.style.transition = "none";
        el.style[property] = from;
        el.getBoundingClientRect();
        ouroFeel.watchMotion({ case: property, frequent: true });
        document.querySelector("#item").dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
        el.style.transition = `${property} ${duration}ms cubic-bezier(0.23, 1, 0.32, 1)`;
        el.style[property] = to;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const result = ouroFeel.stopMotion(true);
        el.style.transition = "none";
        return result;
      };
      return [await run("scale", "1", "0.97", 250), await run("opacity", "1", "0.5", 250)];
    });
    assert.equal(results[0].measures.motionFrequent, 0);
    assert.equal(results[1].measures.motionFrequent, 1);
  } finally { await page.close(); }
});

test("Feel motion does not count a modal's entrance as frequent, but counts a menu's", async () => {
  const page = await pageWithProbe();
  try {
    const results = await page.evaluate(async () => {
      const run = async (attributes) => {
        ouroFeel.watchMotion({ case: "overlay", frequent: true });
        // The trigger is pressed, then the overlay opens.
        document.querySelector("#item").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        const el = document.createElement("div");
        for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
        document.body.append(el);
        await Promise.resolve();
        const animation = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const result = ouroFeel.stopMotion(true);
        animation.cancel();
        el.remove();
        return result;
      };
      return [await run({ "aria-modal": "true", role: "dialog" }), await run({ role: "menu" })];
    });
    assert.equal(results[0].measures.motionFrequent, 0);
    assert.equal(results[1].measures.motionFrequent, 1);
    assert.match(results[1].motionDetails.find((d) => d.measure === "motionFrequent").detail, /, after a press on div#item$/);
  } finally { await page.close(); }
});

test("Feel motion does not count a spinner's loop as a frequent interaction, but counts the same length run once", async () => {
  const page = await pageWithProbe();
  try {
    const results = await page.evaluate(async () => {
      const run = async (iterations) => {
        ouroFeel.watchMotion({ case: "spinner", frequent: true });
        document.querySelector("#item").dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
        const animation = document.querySelector("#item").animate([{ rotate: "0deg" }, { rotate: "360deg" }], { duration: 800, easing: "linear", iterations });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const result = ouroFeel.stopMotion(true);
        animation.cancel();
        return result;
      };
      return [await run(Infinity), await run(1)];
    });
    assert.equal(results[0].measures.motionFrequent, 0);
    assert.equal(results[1].measures.motionFrequent, 1);
  } finally { await page.close(); }
});

test("Feel motion counts as frequent only the motion a hover or press caused: in the control's component, what it names, or a popup it opened", async () => {
  const page = await pageWithProbe();
  try {
    const results = await page.evaluate(async () => {
      const host = document.createElement("div");
      host.innerHTML = `
        <div data-ouro="progress"><div id="bystander"></div></div>
        <div data-ouro="card"><a href="#" data-ouro-control="card"><h3 data-ouro="heading">Braising</h3></a><img id="picture" alt=""></div>
        <button data-ouro="button" data-ouro-control="button" id="trigger">Share</button>
        <div id="named" role="tooltip"></div>
        <div data-ouro="stacked-layout"><div id="bar"></div><section id="padding"><span id="inside"></span></section></div>`;
      document.body.append(host);
      const run = async (target, animate, { before, type = "pointerover" } = {}) => {
        ouroFeel.watchMotion({ case: "attribution", frequent: true });
        const early = before?.();
        await Promise.resolve();
        target?.dispatchEvent(new PointerEvent(type, { bubbles: true }));
        const animation = await animate(early);
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const result = ouroFeel.stopMotion(true);
        animation.cancel();
        return result.measures.motionFrequent;
      };
      const slow = (el) => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
      const heading = host.querySelector("h3");
      const trigger = host.querySelector("#trigger");
      const counts = {
        // A progress bar that advances on its own while a card is hovered.
        bystander: await run(heading, () => slow(host.querySelector("#bystander"))),
        // The card's picture grows when its link is hovered: the same component.
        component: await run(heading, () => slow(host.querySelector("#picture"))),
        // A tooltip that opens after its delay, in a portal at the end of the page.
        portal: await run(trigger, async () => {
          await new Promise((done) => setTimeout(done, 50));
          const popup = document.createElement("div");
          document.body.append(popup);
          await Promise.resolve();
          return slow(popup);
        }),
      };
      // Motion with no hover or press before it.
      counts.unprompted = await run(null, () => slow(host.querySelector("#picture")));
      // An element the page added before the hover or the press, not because of it.
      const added = () => document.body.appendChild(document.createElement("div"));
      counts.beforeHover = await run(heading, (early) => slow(early), { before: added });
      counts.beforePress = await run(heading, (early) => slow(early), { before: added, type: "pointerdown" });
      // The sweep scrolled the page after the hover, to bring the next control into view: what moves next is the scroll's.
      counts.afterSweepScroll = await run(heading, async () => {
        ouroFeel.cutMotion();
        return slow(host.querySelector("#picture"));
      });
      // The pointer crosses a layout's plain padding, which is no control: its layout's bar is not its motion, its own content is.
      counts.plainContent = await run(host.querySelector("#padding"), () => slow(host.querySelector("#bar")));
      counts.plainContentItself = await run(host.querySelector("#padding"), () => slow(host.querySelector("#inside")));
      trigger.setAttribute("aria-describedby", "named");
      // A popup that was already on the page and that the control names.
      counts.named = await run(trigger, () => slow(host.querySelector("#named")));
      host.remove();
      return counts;
    });
    assert.deepEqual(results, { bystander: 0, component: 1, portal: 1, unprompted: 0, beforeHover: 0, beforePress: 0, afterSweepScroll: 0, plainContent: 0, plainContentItself: 1, named: 1 });
  } finally { await page.close(); }
});

test("Feel motion does not count a toast's entrance as a frequent interaction", async () => {
  const page = await pageWithProbe();
  try {
    const results = await page.evaluate(async () => {
      const toast = document.createElement("div");
      toast.setAttribute("data-ouro", "toast");
      document.body.append(toast);
      const run = async (el) => {
        ouroFeel.watchMotion({ case: "toast", frequent: true });
        document.querySelector("#item").dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
        const animation = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const result = ouroFeel.stopMotion(true);
        animation.cancel();
        return result;
      };
      const entrance = await run(toast);
      const control = await run(document.querySelector("#item"));
      toast.remove();
      return [entrance, control];
    });
    assert.equal(results[0].measures.motionFrequent, 0);
    assert.equal(results[1].measures.motionFrequent, 1);
  } finally { await page.close(); }
});

test("Feel motion judges linear easing without mistaking neutral keyframes for an extra easing", async () => {
  const page = await pageWithProbe();
  try {
    const results = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      const token = "cubic-bezier(0.23, 1, 0.32, 1)";
      const run = async (frames, easing) => {
        ouroFeel.watchMotion({ case: "easing" });
        const animation = el.animate(frames, { duration: 200, easing });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const result = ouroFeel.stopMotion(true);
        animation.cancel();
        return result;
      };
      const plain = [{ opacity: 0 }, { opacity: 1 }];
      const segments = [{ opacity: 0, easing: token }, { opacity: 0.5, easing: "linear" }, { opacity: 1 }];
      const missingLinear = await run(plain, "linear");
      const neutralSegments = await run(plain, token);
      const mixedSegments = await run(segments, "linear");
      document.documentElement.style.setProperty("--ouro-ease-linear", "cubic-bezier(0, 0, 1, 1)");
      const matchingLinear = await run(plain, "linear");
      return [missingLinear, neutralSegments, mixedSegments, matchingLinear];
    });
    assert.equal(results[0].measures.motionEasing, 1);
    assert.match(results[0].motionDetails.find((d) => d.measure === "motionEasing").detail, /linear/);
    assert.equal(results[1].measures.motionEasing, 0);
    assert.equal(results[2].measures.motionEasing, 1);
    assert.match(results[2].motionDetails.find((d) => d.measure === "motionEasing").detail, /linear/);
    assert.equal(results[3].measures.motionEasing, 0);
  } finally { await page.close(); }
});

test("Feel motion accepts spring and keyword easing tokens but rejects a different easing", async () => {
  const page = await pageWithProbe();
  try {
    const results = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      const spring = "linear(0, .3 20%, 1)";
      el.style.setProperty("--ouro-ease-spring", spring);
      el.style.setProperty("--ouro-ease-keyword", "ease-in-out");
      const run = async (easing) => {
        ouroFeel.watchMotion({ case: "token-easing" });
        const animation = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const result = ouroFeel.stopMotion(true);
        animation.cancel();
        return result.measures.motionEasing;
      };
      return [await run(spring), await run("cubic-bezier(.42, 0, .58, 1)"), await run("steps(3, end)")];
    });
    assert.deepEqual(results, [0, 0, 1]);
  } finally { await page.close(); }
});

test("Feel motion reads a CSS reversal shortened from a declared token as that token", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      document.documentElement.style.setProperty("--ouro-duration-fast", "2000ms");
      el.style.opacity = "1";
      el.style.transition = "opacity 2000ms linear";
      getComputedStyle(el).getPropertyValue("opacity");
      ouroFeel.watchMotion({ case: "reversal", frequent: true });
      document.querySelector("#item").dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
      el.style.opacity = "0";
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const forward = el.getAnimations()[0];
      forward.currentTime = 1000;
      getComputedStyle(el).getPropertyValue("opacity");
      el.style.opacity = "1";
      getComputedStyle(el).getPropertyValue("opacity");
      const reverse = el.getAnimations()[0];
      const duration = reverse.effect.getComputedTiming().duration;
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return { duration, result: ouroFeel.stopMotion(true) };
    });
    assert.ok(result.duration > 0 && result.duration < 2000, `reversal duration ${result.duration}ms must be shortened`);
    assert.equal(result.result.measures.motionDurations, 0);
    assert.equal(result.result.measures.motionFrequent, 0);
    assert.equal(result.result.unmeasured.motionDurations, undefined);
    assert.equal(result.result.unmeasured.motionFrequent, undefined);
  } finally { await page.close(); }
});

test("Feel motion flags a CSS transition longer than any token", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      el.style.opacity = "1";
      el.style.transition = "opacity 375ms linear";
      getComputedStyle(el).getPropertyValue("opacity");
      ouroFeel.watchMotion({ case: "mixed", frequent: true });
      document.querySelector("#item").dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
      el.style.opacity = "0";
      el.animate([{ transform: "scale(1)" }, { transform: "scale(2)" }], { duration: 375 });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return ouroFeel.stopMotion(true);
    });
    assert.equal(result.measures.motionDurations, 1);
    assert.equal(result.measures.motionFrequent, 1);
    assert.equal(result.unmeasured.motionDurations, undefined);
  } finally { await page.close(); }
});

test("Feel motion reduced mode permits opacity but catches spatial transforms and filter", async () => {
  const page = await pageWithProbe();
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const results = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      const run = async (frames) => {
        ouroFeel.watchMotion({ case: "reduced" });
        const animation = el.animate(frames, { duration: 200 });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const result = ouroFeel.stopMotion(true);
        animation.cancel();
        return result;
      };
      return [
        await run([{ opacity: 0 }, { opacity: 1 }]),
        await run([{ transform: "translateX(0px)", filter: "blur(0px)" }, { transform: "translateX(10px)", filter: "blur(2px)" }]),
        await run([{ marginLeft: "0px", paddingTop: "0px" }, { marginLeft: "10px", paddingTop: "10px" }]),
      ];
    });
    assert.equal(results[0].measures.motionReduced, 0);
    assert.equal(results[0].measures.motionProperties, 0);
    assert.equal(results[1].measures.motionReduced, 1);
    assert.equal(results[1].measures.motionProperties, 1);
    assert.match(results[1].motionDetails.find((d) => d.measure === "motionReduced").detail, /transform/);
    assert.match(results[1].motionDetails.find((d) => d.measure === "motionProperties").detail, /filter/);
    assert.equal(results[2].measures.motionReduced, 1);
    assert.match(results[2].motionDetails.find((d) => d.measure === "motionReduced").detail, /marginLeft/);
    assert.match(results[2].motionDetails.find((d) => d.measure === "motionReduced").detail, /paddingTop/);
  } finally { await page.close(); }
});

test("Feel motion ignores unchanged properties, state colours and visibility while detecting spatial changes", async () => {
  const page = await pageWithProbe();
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const results = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      const run = async (frames) => {
        ouroFeel.watchMotion({ case: "visible-change" });
        const animation = el.animate(frames, { duration: 200 });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const result = ouroFeel.stopMotion(true);
        animation.cancel();
        return result;
      };
      const unchanged = await run([{ width: "40px", transform: "translateX(0px)", visibility: "visible" }, { width: "40px", transform: "translateX(0px)", visibility: "hidden" }]);
      const spatial = await run([{ left: "0px" }, { left: "10px" }]);
      const filter = await run([{ filter: "blur(0px)" }, { filter: "blur(2px)" }]);
      el.style.backgroundColor = "red";
      el.style.transition = "background-color 200ms linear";
      getComputedStyle(el).getPropertyValue("background-color");
      ouroFeel.watchMotion({ case: "state-colour" });
      el.style.backgroundColor = "blue";
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return [unchanged, spatial, filter, ouroFeel.stopMotion(true)];
    });
    assert.equal(results[0].measures.motionProperties, 0);
    assert.equal(results[0].measures.motionReduced, 0);
    assert.equal(results[1].measures.motionProperties, 1);
    assert.equal(results[1].measures.motionReduced, 1);
    assert.equal(results[2].measures.motionProperties, 1);
    assert.equal(results[2].measures.motionReduced, 0);
    assert.equal(results[3].measures.motionProperties, 0);
    assert.equal(results[3].measures.motionReduced, 0);
  } finally { await page.close(); }
});

test("Feel motion leaves animated custom properties unmeasured rather than assuming their visible effect", async () => {
  const page = await pageWithProbe();
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const result = await page.evaluate(async () => {
      globalThis.CSS.registerProperty({ name: "--test-state", syntax: "<number>", inherits: false, initialValue: "0" });
      const el = document.querySelector("#item");
      ouroFeel.watchMotion({ case: "custom-property" });
      el.animate([{ "--test-state": "0" }, { "--test-state": "1" }], 200);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return ouroFeel.stopMotion(true);
    });
    assert.equal(result.measures.motionProperties, undefined);
    assert.equal(result.measures.motionReduced, undefined);
    assert.match(result.unmeasured.motionProperties, /--test-state/);
    assert.match(result.unmeasured.motionReduced, /--test-state/);
  } finally { await page.close(); }
});

test("Feel motion reads no action as clean and missing token data as unmeasured", async () => {
  const page = await pageWithProbe();
  try {
    const [empty, missing] = await page.evaluate(async () => {
      ouroFeel.watchMotion({ case: "empty", frequent: true });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const empty = ouroFeel.stopMotion(true);
      document.querySelector("style").textContent = "";
      ouroFeel.watchMotion({ case: "missing", frequent: true });
      document.querySelector("#item").dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
      document.querySelector("#item").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return [empty, ouroFeel.stopMotion(true)];
    });
    assert.equal(empty.measures.motionProperties, 0);
    assert.equal(empty.unmeasured.motionProperties, undefined);
    assert.equal(empty.unmeasured.motionReduced, undefined);
    assert.equal(empty.measures.motionReduced, undefined);
    assert.equal(missing.measures.motionEasing, undefined);
    assert.equal(missing.measures.motionFrequent, undefined);
    assert.match(missing.unmeasured.motionEasing, /no readable/);
    assert.match(missing.unmeasured.motionFrequent, /no readable/);
  } finally { await page.close(); }
});

test("Feel motion omits unrequested frequent and reduced measures from a normal watch report", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      ouroFeel.watchMotion({ case: "normal" });
      document.querySelector("#item").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return ouroFeel.stopMotion(true);
    });
    for (const key of ["motionFrequent", "motionReduced"]) {
      assert.equal(result.measures[key], undefined);
      assert.equal(result.unmeasured[key], undefined);
    }
    const run = { ...result, engineVersion: "1", os: "test", shot: "test.png" };
    const entry = judge({ name: "normal", component: "test", does: "", limits: {} }, "chromium", [run]);
    assert.equal(entry.measures.motionFrequent, undefined);
    assert.equal(entry.measures.motionReduced, undefined);
    assert.equal(entry.measures.motionKeyboard.pass, true);
    assert.equal(entry.measures.motionGesture.pass, true);
  } finally { await page.close(); }
});

test("Feel motion attributes a focus transition started by Tab to the keyboard", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      ouroFeel.watchMotion({ case: "focus" });
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
      el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return ouroFeel.stopMotion(true);
    });
    assert.equal(result.measures.motionKeyboard, 1);
  } finally { await page.close(); }
});

test("Feel motion attributes keyboard effects to a selection in the target's controlled element, not an unrelated animation", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      el.innerHTML = '<button aria-controls="panel">Open</button><div id="panel"><div id="option" data-highlighted></div></div><div id="other" data-highlighted></div>';
      ouroFeel.watchMotion({ case: "keyboard-target" });
      el.querySelector("button").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
      el.querySelector("#option").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
      el.querySelector("#other").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return ouroFeel.stopMotion(true);
    });
    assert.equal(result.measures.motionKeyboard, 1);
    assert.equal(result.motionDetails.find((d) => d.measure === "motionKeyboard").element, "div#option");
    assert.match(result.motionDetails.find((d) => d.measure === "motionKeyboard").detail, /animating opacity\) on a selection the key moved/);
  } finally { await page.close(); }
});

test("Feel motion judges a key's motion on focus, selection and text only, and leaves out the state wash and what changes nothing", async () => {
  const page = await pageWithProbe();
  try {
    const results = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      el.innerHTML = '<button id="pressed" aria-controls="list">Open <svg id="chevron"></svg></button><button id="next">Next</button><div id="list"><div id="option" data-highlighted></div><div id="row"></div></div><textarea id="text"></textarea><div id="sheet" role="dialog" tabindex="-1" hidden><button id="inside">Done</button></div><div id="open-list" role="listbox" tabindex="-1"></div><div id="leaving" role="listbox" tabindex="-1"></div><div id="closing" role="listbox" tabindex="-1" data-closed data-ending-style></div><button id="again">Again</button><div data-ouro="chart"><div id="points" aria-controls="series"><svg id="series"><circle id="point" data-highlighted></circle><circle id="spot" data-highlighted></circle></svg></div></div><div id="icons" aria-controls="marks"><svg id="marks"><circle id="mark" data-highlighted></circle></svg></div><div id="errors" tabindex="-1"></div><div id="popup" data-side="bottom" tabindex="-1" hidden></div>';
      const run = async (animate, { focus, on = "#pressed", before, key = "Enter" } = {}) => {
        ouroFeel.watchMotion({ case: "acknowledge" });
        if (before) {
          before();
          await Promise.resolve();
        }
        el.querySelector(on).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
        if (focus) el.querySelector(focus).dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
        const animation = await animate();
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const result = ouroFeel.stopMotion(true);
        animation.cancel();
        last = result.motionDetails.filter((d) => d.measure === "motionKeyboard").map((d) => d.detail);
        serialized = JSON.stringify(result);
        return result.measures.motionKeyboard;
      };
      let last = [];
      let serialized = "";
      const pressed = el.querySelector("#pressed");
      return {
        wash: await run(() => pressed.animate([{ "--ouro-state": "0%" }, { "--ouro-state": "12%" }], { duration: 150 })),
        colour: await run(() => pressed.animate([{ backgroundColor: "white" }, { backgroundColor: "gray" }], { duration: 150 })),
        chevron: await run(() => el.querySelector("#chevron").animate([{ rotate: "0deg" }, { rotate: "180deg" }], { duration: 150 })),
        // The pressed control's own crossfade (a label giving way to a spinner) and what it reveals: neither focus nor selection.
        fade: await run(() => pressed.animate([{ opacity: 1 }, { opacity: 0.5 }], { duration: 150 })),
        reveal: await run(() => el.querySelector("#row").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 })),
        // Typed text that arrives late.
        text: await run(() => el.querySelector("#text").animate([{ opacity: 0.5 }, { opacity: 1 }], { duration: 150 }), { on: "#text", key: "ж" }),
        // What was typed never reaches the report: only a navigation key is named.
        textDetail: last,
        textTyped: serialized.includes("ж"),
        // Focus moved on to another control, whose colour fades in: focus that arrives late.
        focus: await run(() => el.querySelector("#next").animate([{ backgroundColor: "white" }, { backgroundColor: "gray" }], { duration: 150 }), { focus: "#next" }),
        // A highlight moves in the list the control names: a selection that arrives late.
        selection: await run(() => el.querySelector("#option").animate([{ backgroundColor: "white" }, { backgroundColor: "gray" }], { duration: 150 })),
        // The state wash only ever shows hover, press or open, never focus or selection: on what focus moved to too.
        focusedWash: await run(() => el.querySelector("#next").animate([{ "--ouro-state": "12%" }, { "--ouro-state": "0%" }], { duration: 150 }), { focus: "#next" }),
        // An overlay that takes focus itself: its entrance is the overlay's, judged by the duration and interruption measures.
        overlay: await run(() => {
          el.querySelector("#sheet").hidden = false;
          return el.querySelector("#sheet").animate([{ transform: "translateY(100%)" }, { transform: "none" }], { duration: 500 });
        }, { focus: "#sheet" }),
        // A positioned popup that takes focus (a select's list), marked with the side it opens on.
        popup: await run(() => {
          el.querySelector("#popup").hidden = false;
          return el.querySelector("#popup").animate([{ scale: "0.96", opacity: 0 }, { scale: "1", opacity: 1 }], { duration: 200 });
        }, { focus: "#popup" }),
        // A popup still playing its exit when the key opens it again: its entrance, as the key opened it.
        reopened: await run(() => {
          const closing = el.querySelector("#closing");
          closing.removeAttribute("data-closed");
          closing.removeAttribute("data-ending-style");
          return closing.animate([{ scale: "0.96", opacity: 0.5 }, { scale: "1", opacity: 1 }], { duration: 200 });
        }, { focus: "#closing" }),
        // A listbox already open before the key that moves as focus enters it: focus drawn late, not an entrance.
        openBefore: await run(() => el.querySelector("#open-list").animate([{ translate: "0 4px" }, { translate: "0 0" }], { duration: 150 }), { focus: "#open-list" }),
        // The finding names the key and that the overlay was open before it.
        openBeforeDetail: last,
        // An open popup the key closes, moving as focus moves into it: only an entrance is the overlay's own motion.
        closed: await run(() => {
          const leaving = el.querySelector("#leaving");
          leaving.setAttribute("data-ending-style", "");
          return leaving.animate([{ scale: "1", opacity: 1 }, { scale: "0.96", opacity: 0 }], { duration: 200 });
        }, { focus: "#leaving" }),
        // Only its entrance: an outline it draws as focus reaches it is focus drawn late.
        overlayOutline: await run(() => el.querySelector("#sheet").animate([{ outlineColor: "transparent" }, { outlineColor: "blue" }], { duration: 150 }), { focus: "#sheet" }),
        // A control focused inside it still shows focus at once.
        insideOverlay: await run(() => el.querySelector("#inside").animate([{ outlineColor: "transparent" }, { outlineColor: "blue" }], { duration: 150 }), { focus: "#inside" }),
        // A focused control dims or brightens as it turns disabled or enabled: its state, not focus drawn late.
        dims: await run(async () => {
          const again = el.querySelector("#again");
          again.setAttribute("aria-disabled", "true");
          await Promise.resolve();
          return again.animate([{ opacity: 1 }, { opacity: 0.5 }], { duration: 150 });
        }, { focus: "#again" }),
        // One that turned disabled before the key, then fades as focus reaches it: that fade is not this key's state change.
        dimmedBefore: await run(() => el.querySelector("#again").animate([{ opacity: 0.5 }, { opacity: 1 }], { duration: 150 }), {
          focus: "#again",
          before: () => el.querySelector("#again").setAttribute("aria-disabled", "false"),
        }),
        // Focused content that fades in is focus drawn late.
        fadesIn: await run(() => el.querySelector("#errors").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 }), { focus: "#errors" }),
        // A chart's point grows where it is as the arrows reach it; its place and its tooltip are there at once.
        point: await run(() => el.querySelector("#point").animate([{ scale: "1" }, { scale: "1.4" }], { duration: 150 }), { on: "#points" }),
        // A point that moves is a selection moving late.
        pointMoves: await run(() => el.querySelector("#spot").animate([{ translate: "0 0" }, { translate: "4px 0" }], { duration: 150 }), { on: "#points" }),
        // A point that grows from nothing arrives late; it was not there to see.
        // A selected marker that shrinks away is not growing where it is.
        pointShrinks: await run(() => el.querySelector("#point").animate([{ scale: "1" }, { scale: "0" }], { duration: 150 }), { on: "#points" }),
        pointSettles: await run(() => el.querySelector("#point").animate([{ scale: "1.4" }, { scale: "1" }], { duration: 150 }), { on: "#points" }),
        pointAppears: await run(() => el.querySelector("#spot").animate([{ scale: "0" }, { scale: "1" }], { duration: 150 }), { on: "#points" }),
        // An SVG selection outside a chart that grows is a selection drawn late.
        markGrows: await run(() => el.querySelector("#mark").animate([{ scale: "1" }, { scale: "1.4" }], { duration: 150 }), { on: "#icons" }),
        // HTML that scales in where focus moved is focus drawn late.
        scales: await run(() => el.querySelector("#errors").animate([{ scale: "0.96" }, { scale: "1" }], { duration: 200 }), { focus: "#errors" }),
        // A scale, translate or rotate from its identity value to none moves nothing (an open popup's transition, say).
        identity: await run(() => el.querySelector("#open-list").animate([{ scale: "1", translate: "0px", rotate: "0deg" }, { scale: "none", translate: "none", rotate: "none" }], { duration: 200 }), { focus: "#open-list", key: "Tab" }),
        // Keyframes that change nothing move nothing.
        still: await run(() => el.querySelector("#option").animate([{ opacity: 1 }, { opacity: 1 }], { duration: 150 })),
      };
    });
    assert.deepEqual(results, { wash: 0, colour: 0, chevron: 0, fade: 0, reveal: 0, text: 1, textDetail: ["motion lasting 150ms (animating opacity) on the text being typed, within two frames of keyboard input"], textTyped: false, focus: 1, selection: 1, focusedWash: 0, overlay: 0, popup: 0, reopened: 0, openBefore: 1, openBeforeDetail: ["motion lasting 150ms (animating translate) on the element focus moved to, an overlay open before the key, within two frames of the Enter key"], closed: 1, overlayOutline: 1, insideOverlay: 1, dims: 0, dimmedBefore: 1, fadesIn: 1, point: 0, pointMoves: 1, pointShrinks: 1, pointSettles: 1, pointAppears: 1, markGrows: 1, scales: 1, identity: 0, still: 0 });
  } finally { await page.close(); }
});

test("Feel motion lets a selected control's own press scale acknowledge Space or Enter, and still counts a slower scale, a slide, a pop and a typed field's pulse", async () => {
  const page = await pageWithProbe();
  try {
    const results = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      el.innerHTML = '<button id="tab" aria-current="true" aria-controls="list">Food</button><input id="field"><div id="list"><div id="option" data-highlighted></div></div>';
      const run = async (moves, keyframes, { duration = 160, token = "160ms", key = " ", on = "#tab" } = {}) => {
        const target = el.querySelector(moves);
        el.style.setProperty("--ouro-duration-press", token);
        el.style.setProperty("--ouro-press-scale", "0.97");
        ouroFeel.watchMotion({ case: "press" });
        el.querySelector(on).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
        const animation = target.animate(keyframes, { duration });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const result = ouroFeel.stopMotion(true);
        animation.cancel();
        return result.measures.motionKeyboard;
      };
      const press = [{ scale: "1" }, { scale: "0.97" }];
      return {
        press: await run("#tab", press),
        release: await run("#tab", [{ scale: "0.97" }, { scale: "none" }]),
        turnedBack: await run("#tab", [{ scale: "0.985" }, { scale: "1" }]),
        enter: await run("#tab", press, { key: "Enter" }),
        arrow: await run("#tab", press, { key: "ArrowRight" }),
        popsIn: await run("#tab", [{ scale: "0" }, { scale: "1" }]),
        popsOut: await run("#tab", [{ scale: "1" }, { scale: "1.3" }]),
        typed: await run("#field", press, { on: "#field" }),
        slower: await run("#tab", press, { duration: 200 }),
        noToken: await run("#tab", press, { token: "" }),
        slides: await run("#tab", [{ scale: "1", translate: "0 0" }, { scale: "0.97", translate: "4px 0" }]),
        option: await run("#option", press),
      };
    });
    assert.deepEqual(results, {
      press: 0, release: 0, turnedBack: 0, enter: 0,
      arrow: 1, popsIn: 1, popsOut: 1, typed: 1, slower: 1, noToken: 1, slides: 1, option: 1,
    });
  } finally { await page.close(); }
});

test("Feel motion leaves a hover's colour on the focused element to the hover, but never a late focus ring, nor once the pointer left or lifted", async () => {
  const page = await pageWithProbe();
  try {
    await page.evaluate(() => {
      const el = document.querySelector("#item");
      el.innerHTML = '<button id="trigger" style="width: 40px; height: 40px; border: 1px solid">Pick</button><div id="list" tabindex="-1"></div>';
    });
    // The pointer rests where a popup closed: over the trigger focus comes back to.
    const box = await page.locator("#trigger").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const results = await page.evaluate(async () => {
      const trigger = document.querySelector("#trigger");
      const run = async (keyframes) => {
        ouroFeel.watchMotion({ case: "hovered" });
        document.querySelector("#list").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        trigger.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
        const animation = trigger.animate(keyframes, { duration: 150 });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const result = ouroFeel.stopMotion(true);
        animation.cancel();
        return result.measures.motionKeyboard;
      };
      return {
        border: await run([{ borderColor: "gray" }, { borderColor: "blue" }]),
        ring: await run([{ outlineColor: "transparent" }, { outlineColor: "blue" }]),
        moves: await run([{ translate: "0 0" }, { translate: "4px 0" }]),
      };
    });
    // With the pointer elsewhere, the same colour is focus drawn late.
    await page.mouse.move(300, 300);
    const away = await page.evaluate(async () => {
      const trigger = document.querySelector("#trigger");
      ouroFeel.watchMotion({ case: "away" });
      document.querySelector("#list").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      trigger.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      const animation = trigger.animate([{ borderColor: "gray" }, { borderColor: "blue" }], { duration: 150 });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const result = ouroFeel.stopMotion(true);
      animation.cancel();
      return result.measures.motionKeyboard;
    });
    // A pointer that left the page, or a finger that lifted, hovers nothing: where it last was is forgotten.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const gone = await page.evaluate(async ({ x, y }) => {
      const trigger = document.querySelector("#trigger");
      const run = async (leave) => {
        leave();
        ouroFeel.watchMotion({ case: "gone" });
        document.querySelector("#list").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        trigger.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
        const animation = trigger.animate([{ borderColor: "gray" }, { borderColor: "blue" }], { duration: 150 });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const result = ouroFeel.stopMotion(true);
        animation.cancel();
        return result.measures.motionKeyboard;
      };
      const at = { clientX: x, clientY: y, bubbles: true };
      return {
        leftPage: await run(() => trigger.dispatchEvent(new PointerEvent("pointerout", { ...at, relatedTarget: null }))),
        stillIn: await run(() => {
          trigger.dispatchEvent(new PointerEvent("pointermove", at));
          trigger.dispatchEvent(new PointerEvent("pointerout", { ...at, relatedTarget: document.body }));
        }),
        touchEnded: await run(() => {
          trigger.dispatchEvent(new PointerEvent("pointerdown", { ...at, pointerType: "touch" }));
          trigger.dispatchEvent(new PointerEvent("pointerup", { ...at, pointerType: "touch" }));
        }),
        touchCancelled: await run(() => {
          trigger.dispatchEvent(new PointerEvent("pointerdown", { ...at, pointerType: "touch" }));
          trigger.dispatchEvent(new PointerEvent("pointercancel", { ...at, pointerType: "touch" }));
        }),
        mouseUp: await run(() => {
          trigger.dispatchEvent(new PointerEvent("pointerdown", { ...at, pointerType: "mouse" }));
          trigger.dispatchEvent(new PointerEvent("pointerup", { ...at, pointerType: "mouse" }));
        }),
      };
    }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    assert.deepEqual({ ...results, away, ...gone }, { border: 0, ring: 1, moves: 1, away: 1, leftPage: 1, stillIn: 0, touchEnded: 1, touchCancelled: 1, mouseUp: 0 });
  } finally { await page.close(); }
});

test("Feel motion lets a reduced-motion fade follow keyboard input but still counts a reduced transform", async () => {
  const page = await pageWithProbe();
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const [fade, move] = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      const run = async (frames) => {
        ouroFeel.watchMotion({ case: "reduced-keyboard" });
        el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
        el.animate(frames, { duration: 150 });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return ouroFeel.stopMotion(true);
      };
      return [await run([{ opacity: 0 }, { opacity: 1 }]), await run([{ transform: "translateY(8px)" }, { transform: "none" }])];
    });
    assert.equal(fade.measures.motionKeyboard, 0);
    assert.equal(move.measures.motionKeyboard, 1);
  } finally { await page.close(); }
});

test("Feel motion counts a key's slow motion on the same target, and not a press's that lands before the key's frames", async () => {
  const page = await pageWithProbe();
  try {
    const [slowKey, pressAfterKey] = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      // Space moves focus here, then the press scale on the same element starts within the key's two frames.
      const run = async (pressFirst) => {
        ouroFeel.watchMotion({ case: pressFirst ? "press-after-key" : "slow-key" });
        el.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
        el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
        // A pointer press before any frame has drawn, as under a stalled page: what moves after it is the press's.
        if (pressFirst) el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        const animation = el.animate([{ scale: "1" }, { scale: "0.96" }], { duration: 150 });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const result = ouroFeel.stopMotion(true);
        animation.cancel();
        return result;
      };
      return [await run(false), await run(true)];
    });
    assert.equal(slowKey.measures.motionKeyboard, 1);
    assert.equal(pressAfterKey.measures.motionKeyboard, 0);
  } finally { await page.close(); }
});

test("Feel motion records an instant keyboard action and a missing duration token honestly", async () => {
  const page = await pageWithProbe();
  try {
    const [instant, missing] = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      ouroFeel.watchMotion({ case: "instant" });
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const instant = ouroFeel.stopMotion(true);
      document.querySelector("style").textContent = "#item { width: 40px; height: 40px }";
      ouroFeel.watchMotion({ case: "missing" });
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return [instant, ouroFeel.stopMotion(true)];
    });
    assert.equal(instant.measures.motionKeyboard, 0);
    assert.equal(instant.measures.motionProperties, 0);
    assert.equal(instant.measures.motionDurations, 0);
    assert.equal(instant.unmeasured.motionScripted, undefined);
    assert.equal(missing.measures.motionDurations, undefined);
    assert.match(missing.unmeasured.motionDurations, /no readable/);
  } finally { await page.close(); }
});

test("Feel motion samples the latest pointer move in a frame and detects a lagging drag", async () => {
  const page = await pageWithProbe();
  try {
    const results = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      let factor = 1;
      el.addEventListener("pointermove", (event) => { el.style.transform = `translateX(${event.clientX * factor}px)`; });
      const run = async (value) => {
        factor = value;
        el.style.transform = "";
        ouroFeel.watchMotion({ case: "drag", gesture: "#item" });
        el.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, clientX: 0, bubbles: true }));
        for (const x of [10, 20, 30]) el.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: x, bubbles: true }));
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        el.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, bubbles: true }));
        return ouroFeel.stopMotion(true);
      };
      return [await run(1), await run(0.5)];
    });
    assert.equal(results[0].measures.motionGesture, 0);
    assert.equal(results[1].measures.motionGesture, 1);
    assert.match(results[1].motionDetails[0].detail, /pointer moved 30.0px, element moved 15.0px/);
    assert.equal(results[0].unmeasured.motionInterruption, undefined);
  } finally { await page.close(); }
});

test("Feel motion leaves a drag that starts at a separator's bound unmeasured, and judges one that starts between", async () => {
  const page = await pageWithProbe();
  try {
    const results = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      el.setAttribute("role", "separator");
      el.setAttribute("aria-valuemin", "40");
      el.setAttribute("aria-valuemax", "200");
      const run = async (now) => {
        el.setAttribute("aria-valuenow", String(now));
        ouroFeel.watchMotion({ case: "edge", gesture: "#item" });
        el.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, clientX: 0, bubbles: true }));
        el.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 30, bubbles: true }));
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        el.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, bubbles: true }));
        return ouroFeel.stopMotion(true);
      };
      return [await run(40), await run(100)];
    });
    assert.equal(results[0].measures.motionGesture, undefined);
    assert.match(results[0].unmeasured.motionGesture, /least or most size/);
    assert.equal(results[1].measures.motionGesture, 1);
  } finally { await page.close(); }
});

test("Feel motion observes a running animation that survives a pointer interruption", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      el.animate([{ transform: "translateX(0px)" }, { transform: "translateX(100px)" }], { duration: 2000 });
      ouroFeel.watchMotion({ case: "interrupt", gesture: "#item" });
      el.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, bubbles: true }));
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return ouroFeel.stopMotion(true);
    });
    assert.equal(result.measures.motionInterruption, 1);
    assert.match(result.motionDetails.find((d) => d.measure === "motionInterruption").detail, /still running/);
  } finally { await page.close(); }
});

test("Feel motion accepts an interrupted animation cancelled in place", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      const animation = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 2000 });
      el.addEventListener("pointerdown", () => animation.cancel());
      ouroFeel.watchMotion({ case: "interrupt-clean", gesture: "#item" });
      el.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, bubbles: true }));
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return ouroFeel.stopMotion(true);
    });
    assert.equal(result.measures.motionInterruption, 0);
  } finally { await page.close(); }
});

test("Feel motion leaves a colour fade a press runs through out of the interruption measure, and still counts motion beside it", async () => {
  const page = await pageWithProbe();
  try {
    const run = (moves) => page.evaluate(async (moves) => {
      const el = document.querySelector("#item");
      // A pressed handle's colour change (Resizable's) runs through the press: it moves nothing, so it is no interruption.
      el.animate([{ backgroundColor: "rgb(255, 0, 0)" }, { backgroundColor: "rgb(0, 0, 255)" }], { duration: 2000 });
      if (moves) el.animate([{ translate: "0px" }, { translate: "100px" }], { duration: 2000 });
      ouroFeel.watchMotion({ case: moves ? "interrupt-colour-and-move" : "interrupt-colour", gesture: "#item" });
      el.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, bubbles: true }));
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const result = ouroFeel.stopMotion(true);
      for (const animation of el.getAnimations()) animation.cancel();
      return result;
    }, moves);
    assert.equal((await run(false)).measures.motionInterruption, 0);
    assert.equal((await run(true)).measures.motionInterruption, 1);
  } finally { await page.close(); }
});

test("Feel motion critic holds counts to zero and includes findings and unmeasured reasons in reports", () => {
  const detail = { measure: "motionProperties", element: "div#item", detail: "animated properties: width" };
  const run = { settled: true, measures: { motionProperties: 1 }, unmeasured: { motionDurations: "no token" }, motionDetails: [detail], userAgent: "test", engineVersion: "1", os: "test", shot: "test.png" };
  const entry = judge({ name: "motion", component: "test", does: "", limits: { motionProperties: 99 } }, "chromium", [run]);
  assert.equal(entry.measures.motionProperties.limit, 0);
  assert.equal(entry.measures.motionProperties.pass, false);
  assert.equal(entry.measures.motionDurations.pass, false);
  assert.match(markdown([entry]), /div#item: animated properties: width/);
  assert.match(html([entry]), /div#item: animated properties: width/);
});

test("a gated motion sweep runs only the motion preferences its measures are judged in", () => {
  assert.deepEqual(sweptModes([]), ["normal", "reduced"]);
  assert.deepEqual(sweptModes(["motionSettleJumps"]), ["normal"]);
  assert.deepEqual(sweptModes(["motionReduced"]), ["reduced"]);
  assert.deepEqual(sweptModes(["motionSettleJumps", "motionReduced"]), ["normal", "reduced"]);
  assert.deepEqual(sweptModes(["motionKeyboard"]), ["normal", "reduced"]);
  assert.equal(notApplicable({ motion: "reduced", interaction: "frequent" }, "motionSettleJumps"), true);
  assert.equal(notApplicable({ motion: "normal", interaction: "frequent" }, "motionSettleJumps"), false);
});
