/* global document, getComputedStyle, ouroFeel, performance, requestAnimationFrame */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { chromium, webkit } from "playwright";
import { feelProbeScript } from "./registry.mts";
import { launchBrowser } from "./chromium-launch.mjs";

// Custom properties that feed what an element draws, each started by a CSS transition: one drives a width, an inherited one a
// child's padding, one only a colour (and, beside it, a class widens that element), one nothing at all; and two whose effect
// the probe cannot follow to its end.
const fixture = `<style>
:root { --ouro-duration-fast: 150ms; --ouro-ease-out: cubic-bezier(0.23, 1, 0.32, 1) }
@property --t-x { syntax: "<number>"; inherits: false; initial-value: 0; }
@property --t-y { syntax: "<number>"; inherits: true; initial-value: 0; }
@property --t-c { syntax: "<percentage>"; inherits: false; initial-value: 0%; }
.t { display: inline-block; vertical-align: top; height: 40px; transition: --t-x 150ms var(--ouro-ease-out), --t-y 150ms var(--ouro-ease-out), --t-c 150ms var(--ouro-ease-out); }
#width { width: calc(40px + var(--t-x) * 1px); }
#width.on { --t-x: 60; }
#padding.on { --t-y: 20; }
#padding > span { display: inline-block; padding-inline: calc(var(--t-y) * 1px); }
#colour, #beside, #gone, #crowd { width: 40px; border: 1px solid color-mix(in srgb, currentColor var(--t-c), transparent); background-image: linear-gradient(color-mix(in srgb, currentColor var(--t-c), transparent) 0 0); }
#colour.on, #beside.on, #gone.on, #crowd.on, #idle.on { --t-c: 14%; }
#beside.wide { width: 80px; outline: 2px solid; }
#steady { width: 40px; height: 40px; background-image: linear-gradient(color-mix(in srgb, currentColor var(--t-c), transparent) 0 0); transition: --t-c 300ms linear; }
#steady.on { --t-c: 14%; }
#idle { width: 40px; }
</style>
<div class="t" id="width"></div><div class="t" id="padding"><span>I</span></div><div class="t" id="colour"></div><div class="t" id="beside"></div><div class="t" id="idle"></div><div class="t" id="gone"></div><div class="t" id="crowd">${"<i></i>".repeat(100)}</div><div id="mover" style="width: 20px; height: 20px"></div><div id="steady"></div>`;

/** Starts each case's transition under a fresh watch, waits it out, and returns what the watch reports. */
async function attempts(page, ids, { move = false } = {}) {
  return page.evaluate(async ({ ids, move }) => {
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    const results = {};
    for (const id of ids) {
      const el = document.getElementById(id);
      ouroFeel.watchMotion({ case: id });
      el.classList.add("on");
      // A translate that runs beside it: the transform and reduced-motion rules judge it on their own.
      const mover = move ? document.getElementById("mover").animate([{ translate: "0px" }, { translate: "10px" }], { duration: 150 }) : undefined;
      if (id === "gone" || id === "beside") {
        await frame();
        await frame();
        if (id === "gone") el.remove();
        else el.classList.add("wide");
      }
      const end = performance.now() + 400;
      while (performance.now() < end) await frame();
      mover?.cancel();
      results[id] = ouroFeel.stopMotion(true);
    }
    return results;
  }, { ids, move });
}

const browsers = {};
before(async () => {
  browsers.chromium = await launchBrowser(chromium);
  browsers.webkit = await launchBrowser(webkit);
});
after(async () => { await Promise.all(Object.values(browsers).map((browser) => browser.close())); });

/** Runs `check` on a fresh fixture page in Chromium and in WebKit. */
async function inEngines(t, check) {
  for (const engine of ["chromium", "webkit"]) {
    const page = await browsers[engine].newPage();
    try {
      await page.setContent(fixture);
      await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
      await check(page, (label, result) => t.diagnostic(`${engine} ${label}: measures ${JSON.stringify(result.measures)}; unmeasured ${JSON.stringify(result.unmeasured)}`), engine);
    } finally { await page.close(); }
  }
}
const detail = (result, measure, element) => result.motionDetails.find((d) => d.measure === measure && d.element === element)?.detail ?? "";

describe("Feel motion's custom-property attribution", () => {
  test("judges what a custom property drives by the probe's property rules, naming the property and the element, in Chromium and WebKit", async (t) => {
    await inEngines(t, async (page, log, engine) => {
      const results = await attempts(page, ["width", "padding", "colour", "beside"]);
      for (const [id, result] of Object.entries(results)) log(id, result);
      const { width, padding, colour, beside } = results;
      assert.equal(width.unmeasured.motionProperties, undefined, engine);
      assert.equal(width.measures.motionProperties, 1, engine);
      assert.match(detail(width, "motionProperties", "div#width"), /animated properties: .*\bwidth\b.*--t-x on div#width/, engine);
      assert.equal(padding.unmeasured.motionProperties, undefined, engine);
      assert.ok(padding.measures.motionProperties >= 1, `${engine}: ${JSON.stringify(padding.motionDetails)}`);
      assert.match(detail(padding, "motionProperties", "div#padding > span:nth-child(1)"), /animated properties: .*padding.*--t-y on div#padding/, engine);
      // Only the colours of its border and its flat gradient change, which a transition may fade.
      assert.equal(colour.unmeasured.motionProperties, undefined, engine);
      assert.equal(colour.measures.motionProperties, 0, engine);
      assert.deepEqual(colour.customProperties.map(({ element, properties, verdict }) => ({ element, properties, verdict })), [{ element: "div#colour", properties: ["--t-c"], verdict: "allowed" }], engine);
      assert.ok(colour.customProperties[0].changed.includes("backgroundImage"), `${engine}: ${JSON.stringify(colour.customProperties)}`);
      // A class widened the element and drew its outline while the colour faded: setting the custom property changes neither.
      assert.equal(beside.unmeasured.motionProperties, undefined, engine);
      assert.equal(beside.measures.motionProperties, 0, engine);
      assert.deepEqual(beside.customProperties.map(({ verdict, changed }) => ({ verdict, width: changed.includes("width"), outline: changed.some((property) => property.startsWith("outline")) })), [{ verdict: "allowed", width: false, outline: false }], engine);
    });
  });

  test("leaves a custom property unmeasured, with why, when its effect cannot be followed, in Chromium and WebKit", async (t) => {
    await inEngines(t, async (page, log, engine) => {
      const results = await attempts(page, ["idle", "gone", "crowd"]);
      for (const [id, result] of Object.entries(results)) log(id, result);
      const { idle, gone, crowd } = results;
      assert.equal(idle.measures.motionProperties, undefined, engine);
      assert.match(idle.unmeasured.motionProperties, /--t-c.*div#idle.*no property in it changed/, engine);
      assert.equal(gone.measures.motionProperties, undefined, engine);
      assert.match(gone.unmeasured.motionProperties, /--t-c.*div#gone.*removed during the animation/, engine);
      assert.equal(crowd.measures.motionProperties, undefined, engine);
      assert.match(crowd.unmeasured.motionProperties, /--t-c.*div#crowd.*101 elements, over the sampling budget/, engine);
    });
  });

  test("leaves the transition it watches running as the page started it, in Chromium and WebKit", async (t) => {
    await inEngines(t, async (page, log, engine) => {
      // The same transition, run unwatched and then watched: the probe's own setting of the custom property must not cancel,
      // restart or slow it.
      const runs = await page.evaluate(async () => {
        const el = document.getElementById("steady");
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        const run = async (watched) => {
          const events = [];
          const types = ["transitionrun", "transitionstart", "transitioncancel", "transitionend"];
          const listen = (event) => events.push(event.type);
          for (const type of types) el.addEventListener(type, listen);
          if (watched) ouroFeel.watchMotion({ case: "steady" });
          el.classList.toggle("on");
          const animations = new Set();
          let frames = 0;
          let back = 0;
          let last = -1;
          while (frames < 60) {
            await frame();
            frames++;
            for (const animation of el.getAnimations()) animations.add(animation);
            const value = Number.parseFloat(getComputedStyle(el).getPropertyValue("--t-c"));
            if (value < last - 1e-6) back++;
            last = value;
            if (events.includes("transitionend") && !el.getAnimations().length) break;
          }
          const result = watched ? ouroFeel.stopMotion(true) : undefined;
          for (const type of types) el.removeEventListener(type, listen);
          // Back to the start, and every event of the way back dispatched, before the next run listens.
          el.classList.toggle("on");
          while (el.getAnimations().length) await frame();
          await frame();
          await frame();
          return { events, animations: animations.size, frames, back, verdicts: result?.customProperties.map(({ verdict }) => verdict) };
        };
        return { unwatched: await run(false), watched: await run(true) };
      });
      t.diagnostic(`${engine}: ${JSON.stringify(runs)}`);
      for (const [label, run] of Object.entries(runs)) {
        assert.deepEqual(run.events, ["transitionrun", "transitionstart", "transitionend"], `${engine} ${label}`);
        assert.equal(run.animations, 1, `${engine} ${label}`);
        assert.equal(run.back, 0, `${engine} ${label}`);
      }
      assert.ok(Math.abs(runs.watched.frames - runs.unwatched.frames) <= 2, `${engine}: ${JSON.stringify(runs)}`);
      assert.deepEqual(runs.watched.verdicts, ["allowed"], engine);
    });
  });

  test("keeps the reduced-motion and transform rules beside the attribution, in Chromium and WebKit", async (t) => {
    await inEngines(t, async (page, log, engine) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const { width, colour } = await attempts(page, ["width", "colour"], { move: true });
      log("width", width);
      log("colour", colour);
      assert.equal(width.unmeasured.motionReduced, undefined, engine);
      assert.match(detail(width, "motionReduced", "div#width"), /\bwidth\b.*--t-x/, engine);
      assert.match(detail(width, "motionReduced", "div#mover"), /translate/, engine);
      assert.equal(width.measures.motionReduced, 2, engine);
      assert.equal(colour.unmeasured.motionReduced, undefined, engine);
      assert.equal(colour.measures.motionReduced, 1, engine);
      assert.match(detail(colour, "motionReduced", "div#mover"), /translate/, engine);
      assert.equal(colour.measures.motionProperties, 0, engine);
    });
  });
});
