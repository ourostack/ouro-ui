/* global document, getComputedStyle, ouroFeel, performance, requestAnimationFrame, window */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { chromium, webkit } from "playwright";
import { feelProbeScript } from "./registry.mts";
import { launchBrowser } from "./chromium-launch.mjs";

// Custom properties that feed what an element draws, each started by a CSS transition: one drives a width, an inherited one a
// child's padding, one only a colour (and, beside it, a class widens that element), one a colour and then, once a class
// goes, nothing, one nothing at all; one beside another on the same element that drives nothing; two that drive the same
// colour together; and three whose effect the probe cannot follow to its end.
const fixture = `<style>
:root { --ouro-duration-fast: 150ms; --ouro-ease-out: cubic-bezier(0.23, 1, 0.32, 1) }
@property --t-x { syntax: "<number>"; inherits: false; initial-value: 0; }
@property --t-y { syntax: "<number>"; inherits: true; initial-value: 0; }
@property --t-c { syntax: "<percentage>"; inherits: false; initial-value: 0%; }
@property --t-d { syntax: "<percentage>"; inherits: false; initial-value: 0%; }
@property --t-z { syntax: "<number>"; inherits: false; initial-value: 0; }
.t { display: inline-block; vertical-align: top; height: 40px; transition: --t-x 150ms var(--ouro-ease-out), --t-y 150ms var(--ouro-ease-out), --t-c 150ms var(--ouro-ease-out); }
#width { width: calc(40px + var(--t-x) * 1px); }
#width.on { --t-x: 60; }
#padding.on { --t-y: 20; }
#padding > span { display: inline-block; padding-inline: calc(var(--t-y) * 1px); }
#colour, #beside, #gone, #crowd { width: 40px; border: 1px solid color-mix(in srgb, currentColor var(--t-c), transparent); background-image: linear-gradient(color-mix(in srgb, currentColor var(--t-c), transparent) 0 0); }
#colour.on, #beside.on, #gone.on, #crowd.on, #idle.on { --t-c: 14%; }
#beside.wide { width: 80px; outline: 2px solid; }
#fade, #pair, #overlap, #gap { display: inline-block; width: 40px; height: 40px; transition: --t-c 300ms linear, --t-d 300ms linear, --t-z 300ms linear; }
#fade.lit, #pair, #gap { background-image: linear-gradient(color-mix(in srgb, currentColor var(--t-c), transparent) 0 0); }
#fade.on, #pair.on, #gap.on { --t-c: 14%; }
#pair.on { --t-z: 5; }
#gap { transition: --t-c 500ms linear; }
#overlap { background-image: linear-gradient(color-mix(in srgb, currentColor calc(var(--t-c) + var(--t-d)), transparent) 0 0); }
#overlap.on { --t-c: 14%; --t-d: 10%; }
#slowhover, #keyfrom, #keyto, .load { background-image: linear-gradient(color-mix(in srgb, currentColor var(--t-c), transparent) 0 0); }
#slowhover { display: inline-block; width: 40px; height: 40px; transition: --t-c 150ms var(--ouro-ease-out), scale 400ms var(--ouro-ease-out); }
#slowhover:hover { --t-c: 14%; scale: 1.2; }
#keyfrom, #keyto { width: 40px; height: 40px; transition: --t-c 150ms var(--ouro-ease-out), translate 400ms var(--ouro-ease-out); }
#keyto:focus-visible { --t-c: 14%; translate: 6px; }
.load { display: inline-block; width: 8px; height: 8px; transition: --t-c 400ms linear; }
.load.on { --t-c: 14%; }
#steady, #leak { width: 40px; height: 40px; background-image: linear-gradient(color-mix(in srgb, currentColor var(--t-c), transparent) 0 0); transition: --t-c 300ms linear; }
#steady.on, #leak.on { --t-c: 14%; }
#budget { width: 40px; height: 40px; background-image: linear-gradient(color-mix(in srgb, currentColor var(--t-c), transparent) 0 0); transition: --t-c 300ms linear; }
#budget.on { --t-c: 14%; }
#late { display: inline-block; height: 40px; transition: --t-y 600ms linear; }
#late.on { --t-y: 20; }
#late > span { display: inline-block; padding-inline: calc(max(0, var(--t-y) - 10) * 1px); }
#late > span.wide { width: 50px; outline: 2px solid; }
#idle { width: 40px; }
.host { display: inline-block; vertical-align: top; width: 40px; height: 40px; transition: --t-y 600ms linear; background-image: linear-gradient(color-mix(in srgb, currentColor calc(var(--t-y) * 1%), transparent) 0 0); }
.host.on { --t-y: 20; }
.host > span { position: relative; display: block; width: 10px; height: 10px; }
.host > span.grow::before { content: ""; position: absolute; left: 0; top: 0; height: 4px; width: calc(var(--t-y) * 1px); }
.host > span.tint::before { content: ""; position: absolute; left: 0; top: 0; height: 4px; width: 4px; background-color: color-mix(in srgb, currentColor calc(var(--t-y) * 1%), transparent); }
.host > i { display: block; width: 10px; height: 4px; }
.host > i.driven { width: calc(var(--t-y) * 1px); }
</style>
<div class="t" id="width"></div><div class="t" id="padding"><span>I</span></div><div class="t" id="colour"></div><div class="t" id="beside"></div><div class="t" id="idle"></div><div class="t" id="gone"></div><div class="t" id="crowd">${"<i></i>".repeat(100)}</div><div id="mover" style="width: 20px; height: 20px"></div><div id="steady"></div><div id="leak"></div><div id="budget"></div><div id="late"><span>I</span></div><div class="host" id="pgrow"><span></span></div><div class="host" id="ptint"><span></span></div><div class="host" id="sdriven"><i></i></div><div class="host" id="splain"><i></i></div><div id="parking"></div><div id="fade" class="lit"></div><div id="pair"></div><div id="overlap"></div><div id="gap"></div><div id="slowhover"></div><button id="keyfrom" tabindex="0">A</button><button id="keyto" tabindex="0">B</button><div>${"<i class=\"load\"></i>".repeat(30)}</div>`;

/**
 * Starts each case's transition under a fresh watch, waits it out, and returns what the watch reports. The probe rightly leaves
 * a case unmeasured when a frame comes over 100 ms late, so a case that saw a frame over 50 ms late runs again, from the start,
 * up to five times. `gap` makes its frame late itself.
 */
async function attempts(page, ids, { move = false } = {}) {
  return page.evaluate(async ({ ids, move }) => {
    let last = 0;
    let slowest = 0;
    const frame = () => new Promise((done) => requestAnimationFrame(() => {
      const now = performance.now();
      slowest = Math.max(slowest, now - last);
      last = now;
      done();
    }));
    const results = {};
    const run = async (id) => {
      const el = document.getElementById(id);
      last = performance.now();
      slowest = 0;
      ouroFeel.watchMotion({ case: id });
      el.classList.add("on");
      // A translate that runs beside it: the transform and reduced-motion rules judge it on their own.
      const mover = move ? document.getElementById("mover").animate([{ translate: "0px" }, { translate: "10px" }], { duration: 150 }) : undefined;
      // An inherited custom property starts to move a child's padding only halfway through, as a class widens that child.
      if (id === "late") {
        for (let i = 0; i < 20; i++) await frame();
        el.firstElementChild.classList.add("wide");
      }
      // Halfway, a child's ::before starts to show (its width, or only its colour, following the custom property), or a child
      // is swapped for a new one (whose width follows it, or not) while the old one moves elsewhere in the page.
      if (["pgrow", "ptint", "sdriven", "splain"].includes(id)) {
        for (let i = 0; i < 20; i++) await frame();
        const child = el.firstElementChild;
        if (id === "pgrow") child.classList.add("grow");
        else if (id === "ptint") child.classList.add("tint");
        else {
          const fresh = document.createElement("i");
          if (id === "sdriven") fresh.className = "driven";
          el.replaceChild(fresh, child);
          document.getElementById("parking").append(child);
        }
      }
      if (["gone", "beside", "fade", "gap"].includes(id)) {
        await frame();
        await frame();
        await frame();
        if (id === "gone") el.remove();
        else if (id === "beside") el.classList.add("wide");
        else if (id === "fade") el.classList.remove("lit");
        else {
          // A long task: the next frame comes over 100 ms later.
          const until = performance.now() + 200;
          while (performance.now() < until) { /* busy */ }
        }
      }
      const end = performance.now() + 400;
      while (performance.now() < end) await frame();
      mover?.cancel();
      return ouroFeel.stopMotion(true);
    };
    // A fresh page's first frames can come late on a loaded runner; a watch that first sees a transition over 100 ms after it
    // started rightly reads it as unmeasured, so the cases start once frames come steadily.
    for (let i = 0; i < 10; i++) await frame();
    for (const id of ids) {
      for (let tries = 1; ; tries++) {
        const el = document.getElementById(id);
        const { parentElement: parent, nextElementSibling: next } = el;
        const fresh = el.cloneNode(true);
        results[id] = await run(id);
        if (id === "gap" || slowest <= 50 || tries === 5) break;
        el.remove();
        parent.insertBefore(fresh, next);
        for (let i = 0; i < 10; i++) await frame();
      }
    }
    return results;
  }, { ids, move });
}

/**
 * Runs #steady's 300 ms linear transition of --t-c once, from 0% to 14%, reading each frame the timeline's time, the value, and
 * the transition's start time, rate and state. `watched` puts the probe's watch on it. `upset` does to it, at the first frame it
 * has run 100 ms of its 300, what a probe must never do, and reads it again at once, in that frame: `slow` halves its rate, `pause` holds it until two more frames have come, `restart` and `rollback` seek it to
 * its start or 100 ms back, `stretch` makes it 600 ms long with its start and rate as they were, `cancel` cancels it. `jank`
 * holds each frame that many more milliseconds and leaves the transition alone.
 */
async function steadyRun({ watched = false, upset, jank = 0 }) {
  const el = document.getElementById("steady");
  const frame = () => new Promise((done) => requestAnimationFrame(done));
  const events = [];
  const types = ["transitionrun", "transitionstart", "transitioncancel", "transitionend"];
  const listen = (event) => events.push(event.type);
  for (const type of types) el.addEventListener(type, listen);
  if (watched) ouroFeel.watchMotion({ case: "steady" });
  el.classList.toggle("on");
  const animations = new Set();
  const samples = [];
  let endAt = null;
  let upsetAt = 0;
  let upsetFrom = null;
  let upsetBefore = null;
  let upsetAfter = null;
  for (let frames = 0; frames < 120; frames++) {
    await frame();
    // The frame's own reading first, at the time the timeline gives the frame.
    const transition = el.getAnimations()[0];
    for (const animation of el.getAnimations()) animations.add(animation);
    const running = transition?.playState === "running" && transition.startTime !== null;
    samples.push({ t: document.timeline.currentTime, v: Number.parseFloat(getComputedStyle(el).getPropertyValue("--t-c")), s: transition?.startTime ?? null, r: transition?.playbackRate ?? null, running });
    if (events.includes("transitionend") && !el.getAnimations().length) {
      endAt = document.timeline.currentTime;
      break;
    }
    if (events.includes("transitioncancel")) break;
    if (upset && running && !upsetAt && transition.currentTime >= 100) {
      upsetAt = samples.length;
      upsetFrom = transition.currentTime;
      upsetBefore = samples[samples.length - 1];
      if (upset === "slow") transition.playbackRate = 0.5;
      else if (upset === "pause") transition.pause();
      else if (upset === "restart") transition.currentTime = 0;
      else if (upset === "rollback") transition.currentTime = transition.currentTime - 100;
      else if (upset === "stretch") transition.effect.updateTiming({ duration: 600 });
      else if (upset === "cancel") transition.cancel();
      // The same frame, read again: what the upset did is in the readings however long the next frame is.
      const after = upset === "cancel" ? undefined : transition;
      samples.push({ t: document.timeline.currentTime, v: Number.parseFloat(getComputedStyle(el).getPropertyValue("--t-c")), s: after?.startTime ?? null, r: after?.playbackRate ?? null, running: after?.playState === "running" && after.startTime !== null });
      upsetAfter = samples[samples.length - 1];
    }
    if (upset === "pause" && upsetAt && samples.length === upsetAt + 3) transition?.play();
    if (jank) {
      const until = performance.now() + jank;
      while (performance.now() < until) { /* busy */ }
    }
  }
  const result = watched ? ouroFeel.stopMotion(true) : undefined;
  for (const type of types) el.removeEventListener(type, listen);
  // Back to the start, and every event of the way back dispatched, before the next run listens.
  el.classList.remove("on");
  while (el.getAnimations().length) await frame();
  await frame();
  await frame();
  return { events, animations: animations.size, samples, endAt, upsetFrom, upsetBefore, upsetAfter, verdicts: result?.customProperties.map(({ verdict }) => verdict) };
}

/**
 * Which part of the contract a run of steadyRun broke, judged by the transition's own clock and never by how many frames it
 * spans: its events; one animation; every reading a number; a value that never goes back; one start time, a number, and a
 * rate of 1 while it runs; at least one running reading; each one within 0.05 of the 14 percentage points the timeline puts it
 * at, from that start over 300 ms; no running reading at or past its 300 ms; and its end seen, at a time that is a number, no
 * sooner than 300 ms after its start.
 */
function broken({ events, animations, samples, endAt }) {
  const clauses = [];
  const running = samples.filter((sample) => sample.running);
  const start = running[0]?.s;
  if (JSON.stringify(events) !== JSON.stringify(["transitionrun", "transitionstart", "transitionend"])) clauses.push("events");
  if (animations !== 1) clauses.push("animations");
  if (samples.some(({ t, v }) => !Number.isFinite(t) || !Number.isFinite(v))) clauses.push("value");
  if (samples.some((sample, index) => index > 0 && sample.v < samples[index - 1].v - 1e-6)) clauses.push("back");
  if (!running.length) clauses.push("samples");
  else {
    if (!Number.isFinite(start) || running.some(({ s }) => s !== start)) clauses.push("start");
    if (running.some(({ r }) => r !== 1)) clauses.push("rate");
    if (running.some(({ t, v }) => !(Math.abs(v - 14 * Math.min(1, Math.max(0, (t - start) / 300))) <= 0.05))) clauses.push("pace");
  }
  // Times are doubles: 1191.8 - 891.8000000000001 reads just under 300, so a nanosecond (1e-6 ms) is allowed, no more.
  if (!Number.isFinite(endAt) || !Number.isFinite(start) || !(endAt - start >= 300 - 1e-6) || running.some(({ t }) => !(t - start < 300 + 1e-6))) clauses.push("end");
  return clauses;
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
      const results = await attempts(page, ["width", "padding", "colour", "beside", "fade"]);
      for (const [id, result] of Object.entries(results)) log(id, result);
      const { width, padding, colour, beside, fade } = results;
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
      // The colour it faded first stands when, once a class goes, the rest of the same animation drives nothing.
      assert.equal(fade.unmeasured.motionProperties, undefined, engine);
      assert.equal(fade.measures.motionProperties, 0, engine);
      assert.deepEqual(fade.customProperties.map(({ properties, verdict }) => ({ properties, verdict })), [{ properties: ["--t-c"], verdict: "allowed" }], engine);
    });
  });

  test("puts each change down to the same custom property, for the same reason, whichever frame its watch begins in, in Chromium and WebKit", async (t) => {
    await inEngines(t, async (page, log, engine) => {
      const results = await attempts(page, ["late", "width", "padding", "colour", "overlap"]);
      // What the watch concluded, whole, so a run of the probe before a change and after it can be compared line by line.
      for (const [id, result] of Object.entries(results)) {
        t.diagnostic(`${engine} ${id} verdicts: ${JSON.stringify({
          measures: result.measures.motionProperties ?? null,
          unmeasured: result.unmeasured.motionProperties ?? null,
          details: result.motionDetails.filter((d) => d.measure === "motionProperties").map((d) => `${d.element}: ${d.detail}`),
          custom: result.customProperties.map(({ element, properties, verdict, changed, reason }) => ({ element, properties, verdict, changed, reason: reason ?? null })),
        })}`);
      }
      const { late, width, padding, colour, overlap } = results;
      assert.equal(late.unmeasured.motionProperties, undefined, engine);
      assert.ok(late.measures.motionProperties >= 1, `${engine}: ${JSON.stringify(late.motionDetails)}`);
      const lateDetail = detail(late, "motionProperties", "div#late > span:nth-child(1)");
      assert.match(lateDetail, /animated properties: .*padding.*\(driven by --t-y on div#late\)$/, engine);
      assert.doesNotMatch(lateDetail, /\b(width|inlineSize|outline\w*)\b/, engine);
      assert.deepEqual(late.customProperties.map(({ element, properties, verdict }) => ({ element, properties, verdict })), [{ element: "div#late", properties: ["--t-y"], verdict: "finding" }], engine);
      // The parent's own width follows the child's padding; the outline the class drew follows nothing it watches.
      assert.ok(!late.customProperties[0].changed.some((property) => property.startsWith("outline")), `${engine}: ${JSON.stringify(late.customProperties)}`);
      assert.equal(width.measures.motionProperties, 1, engine);
      assert.match(detail(width, "motionProperties", "div#width"), /animated properties: .*\bwidth\b.*--t-x on div#width/, engine);
      assert.match(detail(padding, "motionProperties", "div#padding > span:nth-child(1)"), /animated properties: .*padding.*--t-y on div#padding/, engine);
      assert.equal(colour.measures.motionProperties, 0, engine);
      assert.deepEqual(colour.customProperties.map(({ verdict }) => verdict), ["allowed"], engine);
      assert.match(overlap.unmeasured.motionProperties, /div#overlap: backgroundImage on div#overlap follows --t-[cd] and --t-[cd] at once, so what each drives cannot be told apart/, engine);
    });
  });

  test("follows what a watched element holds when a pseudo-element starts to show or a child is swapped mid-watch, in Chromium and WebKit", async (t) => {
    await inEngines(t, async (page, log, engine) => {
      const results = await attempts(page, ["pgrow", "ptint", "sdriven", "splain"]);
      for (const [id, result] of Object.entries(results)) {
        t.diagnostic(`${engine} ${id}: ${JSON.stringify({
          measures: result.measures.motionProperties ?? null,
          unmeasured: result.unmeasured.motionProperties ?? null,
          details: result.motionDetails.filter((d) => d.measure === "motionProperties").map((d) => `${d.element}: ${d.detail}`),
          custom: result.customProperties.map(({ element, verdict, changed, reason }) => ({ element, verdict, changed, reason: reason ?? null })),
        })}`);
      }
      const { pgrow, ptint, sdriven, splain } = results;
      // The ::before that appeared grows with the custom property: a finding, on it.
      assert.equal(pgrow.unmeasured.motionProperties, undefined, engine);
      assert.match(detail(pgrow, "motionProperties", "div#pgrow > span:nth-child(1)"), /animated properties: .*\bwidth\b.* on ::before \(driven by --t-y on div#pgrow\)$/, engine);
      // The ::before that appeared only takes the custom property's colour: still measured, and allowed.
      assert.equal(ptint.unmeasured.motionProperties, undefined, engine);
      assert.equal(ptint.measures.motionProperties, 0, engine);
      assert.deepEqual(ptint.customProperties.map(({ verdict }) => verdict), ["allowed"], engine);
      // A child swapped for another is a change to what the element holds, whether or not the new one follows the property.
      for (const [id, result] of Object.entries({ sdriven, splain })) {
        assert.equal(result.measures.motionProperties, undefined, `${engine} ${id}`);
        assert.match(result.unmeasured.motionProperties ?? "", new RegExp(`--t-y\\) on div#${id}: the elements it holds changed during the animation`), `${engine} ${id}`);
      }
    });
  });

  test("leaves a custom property unmeasured, with why, when its effect cannot be followed, in Chromium and WebKit", async (t) => {
    await inEngines(t, async (page, log, engine) => {
      const results = await attempts(page, ["idle", "gone", "crowd", "pair", "overlap", "gap"]);
      for (const [id, result] of Object.entries(results)) log(id, result);
      const { idle, gone, crowd, pair, overlap, gap } = results;
      assert.equal(idle.measures.motionProperties, undefined, engine);
      assert.match(idle.unmeasured.motionProperties, /--t-c.*div#idle.*no observed style change/, engine);
      // The colour one custom property drives does not vouch for another beside it that drives nothing the probe can see.
      assert.equal(pair.measures.motionProperties, undefined, engine);
      assert.match(pair.unmeasured.motionProperties, /\(--t-z\) on div#pair: no observed style change/, engine);
      assert.deepEqual(pair.customProperties.map(({ properties, verdict }) => ({ properties, verdict })), [{ properties: ["--t-c"], verdict: "allowed" }, { properties: ["--t-z"], verdict: "unmeasured" }], engine);
      assert.equal(overlap.measures.motionProperties, undefined, engine);
      assert.match(overlap.unmeasured.motionProperties, /div#overlap: backgroundImage on div#overlap follows --t-[cd] and --t-[cd] at once, so what each drives cannot be told apart/, engine);
      // Colour seen before a long task does not stand for the frames the task hid.
      assert.equal(gap.measures.motionProperties, undefined, engine);
      assert.match(gap.unmeasured.motionProperties, /--t-c.*div#gap: \d+ ms passed between two of its samples/, engine);
      assert.equal(gone.measures.motionProperties, undefined, engine);
      assert.match(gone.unmeasured.motionProperties, /--t-c.*div#gone.*removed during the animation/, engine);
      assert.equal(crowd.measures.motionProperties, undefined, engine);
      assert.match(crowd.unmeasured.motionProperties, /--t-c.*div#crowd.*101 elements, over the sampling budget/, engine);
    });
  });

  test("leaves the transition it watches running as the page started it, in Chromium and WebKit", async (t) => {
    await inEngines(t, async (page, log, engine) => {
      // The same transition, run unwatched and then watched: the probe's own setting of the custom property must not cancel,
      // restart, slow or roll it back, which the transition's own clock shows whatever the runner's frames do.
      const unwatched = await page.evaluate(steadyRun, {});
      const watched = await page.evaluate(steadyRun, { watched: true });
      const summary = (run) => ({ events: run.events, animations: run.animations, frames: run.samples.length, broken: broken(run) });
      t.diagnostic(`${engine}: ${JSON.stringify({ unwatched: summary(unwatched), watched: { ...summary(watched), verdicts: watched.verdicts } })}`);
      assert.deepEqual(broken(unwatched), [], `${engine} unwatched: ${JSON.stringify(unwatched)}`);
      assert.deepEqual(broken(watched), [], `${engine} watched: ${JSON.stringify(watched)}`);
      assert.deepEqual(watched.verdicts, ["allowed"], engine);
    });
  });

  test("judges a transition's run by its clock alone: sparse readings on pace pass, and a value off pace with its start and rate unchanged, a reading that is no number, or an end before its time fail", () => {
    const run = (samples, endAt = 320) => ({ events: ["transitionrun", "transitionstart", "transitionend"], animations: 1, samples, endAt });
    const at = (t, v, running = true) => ({ t, v, s: 1000, r: 1, running });
    // Three readings, 140 ms apart and more, each where the timeline puts it.
    assert.deepEqual(broken(run([at(1000, 0), at(1140, 14 * 140 / 300), at(1290, 14 * 290 / 300), at(1320, 14, false)], 1320)), []);
    assert.deepEqual(broken(run([at(1000, 0), at(1150, 6), at(1320, 14, false)], 1320)), ["pace"]);
    assert.deepEqual(broken(run([at(1000, 0), at(1150, 7.04), at(1320, 14, false)], 1320)), []);
    assert.deepEqual(broken(run([at(1000, 0), at(1150, 7.06), at(1320, 14, false)], 1320)), ["pace"]);
    assert.deepEqual(broken(run([at(1000, 0), at(1150, Number.NaN), at(1320, 14, false)], 1320)), ["value", "pace"]);
    assert.deepEqual(broken(run([at(1000, 0), at(1150, 7), at(1320, 14, false)], 1250)), ["end"]);
    assert.deepEqual(broken(run([at(1000, 0), at(1150, 7), at(1320, 14, false)], null)), ["end"]);
    assert.deepEqual(broken(run([at(1000, 0), at(1150, 7), at(1320, 14, false)], Number.NaN)), ["end"]);
    // An end exactly 300 ms on, as the timeline's doubles give it (1191.8 - 891.8000000000001 = 299.9999999999999), is on time.
    const doubles = (s) => ({ t: s, v: 0, s, r: 1, running: true });
    assert.deepEqual(broken(run([doubles(891.8000000000001), { ...doubles(891.8000000000001), t: 1041.8, v: 7 }, { t: 1191.8, v: 14, s: null, r: null, running: false }], 1191.8)), []);
    assert.deepEqual(broken(run([doubles(891.8000000000001), { ...doubles(891.8000000000001), t: 1041.8, v: 7 }, { t: 1191.8, v: 14, s: null, r: null, running: false }], 1191.7)), ["end"]);
    // Still running at its 300 ms, though the value a finished transition has there passes the pace check, and ended late.
    assert.deepEqual(broken(run([at(1000, 0), at(1150, 7), at(1310, 14), at(5000, 14, false)], 5000)), ["end"]);
    // A start that is no number, or none, while it runs.
    const startless = (s) => run([{ t: 1000, v: 0, s, r: 1, running: true }, { t: 1150, v: 7, s, r: 1, running: true }, at(1320, 14, false)], 1320);
    assert.deepEqual(broken(startless(Number.NaN)), ["start", "pace", "end"]);
    assert.deepEqual(broken(startless(null)), ["start", "pace", "end"]);
  });

  test("tells a transition slowed, paused, restarted, rolled back, stretched or cancelled from one whose frames only come later, in Chromium and WebKit", async (t) => {
    await inEngines(t, async (page, log, engine) => {
      const plain = await page.evaluate(steadyRun, {});
      assert.deepEqual(broken(plain), [], `${engine} plain: ${JSON.stringify(plain)}`);
      for (const [upset, clause] of [["slow", "rate"], ["pause", "start"], ["restart", "start"], ["rollback", "back"], ["stretch", "pace"], ["cancel", "events"]]) {
        const run = await page.evaluate(steadyRun, { upset });
        t.diagnostic(`${engine} ${upset} at ${run.upsetFrom} ms, ${run.upsetBefore?.v} to ${run.upsetAfter?.v}: ${JSON.stringify(broken(run))} over ${run.samples.length} readings`);
        assert.ok(run.upsetFrom >= 100, `${engine} ${upset}: never ran 100 ms to be upset: ${JSON.stringify(run)}`);
        // A seek back is seen in the readings either side of it, in the same frame: 100 ms back is 14 × 100 / 300 points lower.
        if (upset === "rollback") assert.ok(Math.abs(run.upsetBefore.v - run.upsetAfter.v - 14 * 100 / 300) <= 0.05, `${engine} rollback: ${JSON.stringify([run.upsetBefore, run.upsetAfter])}`);
        if (upset === "restart") assert.ok(run.upsetAfter.v <= 0.05 && run.upsetBefore.v >= 14 * 100 / 300 - 0.05, `${engine} restart: ${JSON.stringify([run.upsetBefore, run.upsetAfter])}`);
        assert.ok(broken(run).includes(clause), `${engine} ${upset}: ${JSON.stringify(broken(run))} ${JSON.stringify(run)}`);
        if (upset === "stretch") assert.ok(!broken(run).includes("start") && !broken(run).includes("rate"), `${engine} stretch: ${JSON.stringify(broken(run))}`);
      }
      // Frames held 25 ms longer leave the transition's own time alone, however many frames it then spans.
      const late = await page.evaluate(steadyRun, { jank: 25 });
      t.diagnostic(`${engine}: ${plain.samples.length} frames plain, ${late.samples.length} held 25 ms longer`);
      assert.deepEqual(broken(late), [], `${engine} jank: ${JSON.stringify(late)}`);
    });
  });

  test("keeps a slow hover response and a slow key response visible while custom properties animate on the same element and across the page, in Chromium and WebKit", async (t) => {
    await inEngines(t, async (page, log, engine) => {
      await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
      await page.clock.pauseAt(new Date("2026-01-01T00:01:00Z"));
      // Thirty more custom-property animations start with each response, so the probe follows them all as it judges it.
      await page.evaluate(() => {
        const loads = [...document.querySelectorAll(".load")];
        const toggle = () => {
          loads.forEach((load) => load.classList.toggle("on"));
          // The clock drives the sampler, but CSS uses the document timeline. Hold the real transitions
          // at their start and advance them one clock frame at a time, even when the runner stalls.
          const transitions = new Set(document.getAnimations());
          for (const transition of transitions) {
            transition.pause();
            transition.currentTime = 0;
          }
          const start = performance.now();
          const advance = () => {
            const elapsed = performance.now() - start;
            for (const transition of transitions) {
              if (elapsed < transition.effect.getComputedTiming().endTime) transition.currentTime = elapsed;
              else {
                transition.finish();
                transitions.delete(transition);
              }
            }
            if (transitions.size) requestAnimationFrame(advance);
          };
          requestAnimationFrame(advance);
        };
        document.getElementById("slowhover").addEventListener("pointerenter", toggle);
        document.getElementById("keyto").addEventListener("focus", toggle);
      });
      const settle = () => page.clock.runFor(50 * 16);
      const box = await page.locator("#slowhover").boundingBox();
      await page.mouse.move(1, 1);
      await settle();
      await page.evaluate(() => ouroFeel.watchMotion({ case: "slow-hover", frequent: true }));
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await settle();
      const hover = await page.evaluate(() => ouroFeel.stopMotion(true));
      log("hover", hover);
      await page.mouse.move(1, 1);
      await page.focus("#keyfrom");
      // The pointer leaving starts the reverse transitions outside the watch.
      await page.evaluate(() => document.getAnimations().forEach((animation) => animation.finish()));
      await settle();
      await page.evaluate(() => ouroFeel.watchMotion({ case: "slow-key" }));
      await page.keyboard.press("Tab");
      await settle();
      const key = await page.evaluate(() => ouroFeel.stopMotion(true));
      log("key", key);
      assert.ok(hover.customPropertySampling.watches >= 31, `${engine}: ${JSON.stringify(hover.customPropertySampling)}`);
      assert.equal(hover.unmeasured.motionProperties, undefined, engine);
      assert.ok(hover.customProperties.some(({ element, verdict }) => element === "div#slowhover" && verdict === "allowed"), `${engine}: ${JSON.stringify(hover.customProperties)}`);
      assert.match(detail(hover, "motionFrequent", "div#slowhover"), /duration 400ms/, engine);
      assert.ok(key.customPropertySampling.watches >= 31, `${engine}: ${JSON.stringify(key.customPropertySampling)}`);
      assert.equal(key.unmeasured.motionProperties, undefined, engine);
      assert.ok(key.customProperties.some(({ element }) => element === "button#keyto"), `${engine}: ${JSON.stringify(key.customProperties)}`);
      assert.match(detail(key, "motionKeyboard", "button#keyto"), /motion lasting 400ms \(animating translate\) on the element focus moved to/, engine);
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

  test("names the property and the stage, never a value it read, when the probe's test of a custom property fails to set it or to let it go, in Chromium and WebKit", async (t) => {
    await inEngines(t, async (page, log, engine) => {
      // The page's custom property reads as its own text (a sentinel) while the probe holds it back, or on the first read after
      // the probe lets go: the reason says which, and no report the probe returns carries the text.
      const sentinel = "page-text-sentinel-6809";
      const run = (stage) => page.evaluate(async ({ stage, sentinel }) => {
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        const el = document.getElementById("leak");
        const style = window.getComputedStyle;
        const animate = el.animate;
        let holding = false;
        let released = false;
        let served = 0;
        el.animate = function (...args) {
          const test = animate.apply(this, args);
          if (args[1]?.duration !== 1e9) return test;
          holding = true;
          const cancel = test.cancel.bind(test);
          test.cancel = () => { cancel(); holding = false; released = true; };
          return test;
        };
        window.getComputedStyle = function (element, pseudo) {
          const real = style.call(window, element, pseudo);
          if (element !== el || pseudo) return real;
          return new Proxy(real, {
            get(target, key) {
              if (key === "getPropertyValue") {
                return (property) => {
                  if (property === "--t-c" && ((stage === "set" && holding) || (stage === "restore" && released))) {
                    released = false;
                    served++;
                    return sentinel;
                  }
                  return target.getPropertyValue(property);
                };
              }
              const value = Reflect.get(target, key);
              return typeof value === "function" ? value.bind(target) : value;
            },
          });
        };
        try {
          for (let i = 0; i < 10; i++) await frame();
          ouroFeel.watchMotion({ case: `leak-${stage}` });
          el.classList.add("on");
          const end = performance.now() + 500;
          while (performance.now() < end) await frame();
          return { served, result: ouroFeel.stopMotion(true) };
        } finally {
          window.getComputedStyle = style;
          delete el.animate;
          el.classList.remove("on");
          for (let i = 0; i < 30; i++) await frame();
        }
      }, { stage, sentinel });
      for (const [stage, reason] of [
        ["set", /^animated custom properties \(--t-c\) on div#leak: the probe set --t-c back a frame to test what it drives, but --t-c did not take the value it set$/],
        ["restore", /^animated custom properties \(--t-c\) on div#leak: --t-c did not come back to its value after the probe's test let go of it$/],
      ]) {
        const { served, result } = await run(stage);
        log(stage, result);
        assert.ok(served > 0, `${engine} ${stage}: the page never read as its sentinel`);
        assert.match(result.unmeasured.motionProperties ?? "", reason, `${engine} ${stage}`);
        assert.deepEqual(result.customProperties.filter(({ element }) => element === "div#leak").map(({ verdict }) => verdict), ["unmeasured"], `${engine} ${stage}`);
        assert.ok(!JSON.stringify(result).includes(sentinel), `${engine} ${stage}: the report carries the page's text`);
      }
    });
  });

  test("leaves custom properties unmeasured when the sample that ends a watch takes the attempt over its sampling budget, and measured under it, in Chromium and WebKit", async (t) => {
    await inEngines(t, async (page, log, engine) => {
      // The probe's clock moves `cost` ms during the one sample that finds the transition over, the watch's last: the reads
      // before it cost what they really do, far under the budget of 1000 ms.
      const run = (cost) => page.evaluate(async (cost) => {
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        const el = document.getElementById("budget");
        const clock = performance.now.bind(performance);
        const style = window.getComputedStyle;
        let offset = 0;
        let charged = false;
        performance.now = () => clock() + offset;
        window.getComputedStyle = function (element, pseudo) {
          if (!charged && element === el && !pseudo && el.classList.contains("on") && el.getAnimations().length === 0) {
            charged = true;
            offset += cost;
          }
          return style.call(window, element, pseudo);
        };
        try {
          for (let i = 0; i < 10; i++) await frame();
          ouroFeel.watchMotion({ case: `budget-${cost}` });
          el.classList.add("on");
          const end = clock() + 600;
          while (clock() < end) await frame();
          return { charged, result: ouroFeel.stopMotion(true) };
        } finally {
          performance.now = clock;
          window.getComputedStyle = style;
          el.classList.remove("on");
          for (let i = 0; i < 30; i++) await frame();
        }
      }, cost);
      const over = await run(1100);
      const under = await run(400);
      log("over", over.result);
      log("under", under.result);
      const verdict = (result) => result.customProperties.filter(({ element }) => element === "div#budget").map(({ verdict }) => verdict);
      assert.ok(over.charged && under.charged, engine);
      assert.ok(over.result.customPropertySampling.ms > 1000, `${engine}: ${JSON.stringify(over.result.customPropertySampling)}`);
      assert.match(over.result.unmeasured.motionProperties ?? "", /^animated custom properties \(--t-c\) on div#budget: the attempt's sampling budget of 1000 ms ran out$/, engine);
      assert.deepEqual(verdict(over.result), ["unmeasured"], engine);
      assert.ok(under.result.customPropertySampling.ms > 400 && under.result.customPropertySampling.ms < 1000, `${engine}: ${JSON.stringify(under.result.customPropertySampling)}`);
      assert.equal(under.result.unmeasured.motionProperties, undefined, engine);
      assert.equal(under.result.measures.motionProperties, 0, engine);
      assert.deepEqual(verdict(under.result), ["allowed"], engine);
    });
  });
});
