/* global document, getComputedStyle, ouroFeel, KeyboardEvent, PointerEvent, requestAnimationFrame */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { feelProbeScript } from "./registry.mts";
import { judge, markdown, html } from "../feel/report.ts";

let browser;
before(async () => { browser = await chromium.launch(); });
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
      el.animate([{ width: "40px" }, { width: "80px" }], { duration: 375 });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const result = ouroFeel.stopMotion(true);
      old.cancel();
      return result;
    });
    assert.equal(result.measures.motionProperties, 1);
    assert.ok(result.measures.motionDurations >= 1);
    assert.equal(result.measures.motionKeyboard, 1);
    assert.match(result.unmeasured.motionPreexisting, /already present/);
    assert.match(result.motionDetails.find((d) => d.measure === "motionProperties").detail, /width/);
    assert.match(result.unmeasured.motionGesture, /no pointer/);
    assert.match(result.unmeasured.motionScripted, /script-driven/);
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
    assert.match(result.unmeasured.motionTiming, /not judged/);
  } finally { await page.close(); }
});

test("Feel motion catches animation after text-entry keys without recording typed text", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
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
    assert.match(results[1].motionDetails.find((d) => d.measure === "motionFrequent").detail, /350ms.*200ms/);
    assert.match(results[0].unmeasured.motionTokenSource, /cannot prove/);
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

test("Feel motion leaves CSS reversal durations unmeasured rather than treating shortened effects as violations", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      document.documentElement.style.setProperty("--ouro-duration-fast", "2000ms");
      el.style.opacity = "1";
      el.style.transition = "opacity 2000ms linear";
      getComputedStyle(el).getPropertyValue("opacity");
      ouroFeel.watchMotion({ case: "reversal", frequent: true });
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
    assert.equal(result.result.measures.motionDurations, undefined);
    assert.equal(result.result.measures.motionFrequent, undefined);
    assert.match(result.result.unmeasured.motionDurations, /shortened by reversal/);
    assert.match(result.result.unmeasured.motionFrequent, /shortened by reversal/);
    assert.match(result.result.unmeasured.motionTokenSource, /cannot prove/);
  } finally { await page.close(); }
});

test("Feel motion keeps a duration violation visible beside an ambiguous CSS transition", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      el.style.opacity = "1";
      el.style.transition = "opacity 375ms linear";
      getComputedStyle(el).getPropertyValue("opacity");
      ouroFeel.watchMotion({ case: "mixed", frequent: true });
      el.style.opacity = "0";
      el.animate([{ transform: "scale(1)" }, { transform: "scale(2)" }], { duration: 375 });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return ouroFeel.stopMotion(true);
    });
    assert.equal(result.measures.motionDurations, 1);
    assert.equal(result.measures.motionFrequent, 1);
    assert.match(result.unmeasured.motionDurations, /shortened by reversal/);
    assert.match(result.unmeasured.motionFrequent, /shortened by reversal/);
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

test("Feel motion reports absent observations and token data without a false zero", async () => {
  const page = await pageWithProbe();
  try {
    const [empty, missing] = await page.evaluate(async () => {
      ouroFeel.watchMotion({ case: "empty", frequent: true });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const empty = ouroFeel.stopMotion(true);
      document.querySelector("style").textContent = "";
      ouroFeel.watchMotion({ case: "missing", frequent: true });
      document.querySelector("#item").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return [empty, ouroFeel.stopMotion(true)];
    });
    assert.equal(empty.measures.motionProperties, undefined);
    assert.match(empty.unmeasured.motionProperties, /no action or animation/);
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
    assert.equal(entry.measures.motionGesture.pass, false);
  } finally { await page.close(); }
});

test("Feel motion attributes a focus transition started by Tab to the keyboard", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      ouroFeel.watchMotion({ case: "focus" });
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return ouroFeel.stopMotion(true);
    });
    assert.equal(result.measures.motionKeyboard, 1);
  } finally { await page.close(); }
});

test("Feel motion attributes keyboard effects to the target or its controlled element, not an unrelated animation", async () => {
  const page = await pageWithProbe();
  try {
    const result = await page.evaluate(async () => {
      const el = document.querySelector("#item");
      el.innerHTML = '<button aria-controls="panel">Open</button><div id="panel"></div><div id="other"></div>';
      ouroFeel.watchMotion({ case: "keyboard-target" });
      el.querySelector("button").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      el.querySelector("#panel").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
      el.querySelector("#other").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return ouroFeel.stopMotion(true);
    });
    assert.equal(result.measures.motionKeyboard, 1);
    assert.equal(result.motionDetails.find((d) => d.measure === "motionKeyboard").element, "div#panel");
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
    assert.match(instant.unmeasured.motionScripted, /not observable/);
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
    assert.match(results[0].unmeasured.motionInterruption, /no running/);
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
