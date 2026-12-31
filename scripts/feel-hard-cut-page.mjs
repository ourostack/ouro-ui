/* global document, ouroFeel, requestAnimationFrame, setTimeout, window */
import assert from "node:assert/strict";
import { after, before } from "node:test";
import { chromium, webkit } from "playwright";
import { feelProbeScript } from "./registry.mts";
import { launchBrowser } from "./chromium-launch.mjs";

// A page with a heading, a line of words and one 160 px place a picture stands in. `paint` draws one of two pictures that
// differ all over; `url` is the same drawing as an image's address.
const fixture = `<style>
body { margin: 0; font: 16px sans-serif; background: #fff; color: #111 }
main { padding: 20px }
#place { position: relative; width: 160px; height: 160px }
#place > * { display: block; width: 160px; height: 160px }
#place > style { display: none }
.stack > * { position: absolute; inset: 0 }
.fades { transition: opacity 150ms ease-out }
</style>
<main><h1>Trips</h1><p id="words">A line of words that stays</p><div id="place"></div><p>Another line</p><button id="next">Next</button></main>`;

const helpers = () => {
  const colours = { a: ["#1d4ed8", "#facc15"], b: ["#b91c1c", "#86efac"], c: ["#111827", "#f9a8d4"] };
  window.paint = (canvas, which, size = 160) => {
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d");
    const step = size / 4;
    for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
      context.fillStyle = colours[which][(x + y) % 2];
      context.fillRect(x * step, y * step, step, step);
    }
    return canvas;
  };
  window.url = (which, size) => window.paint(document.createElement("canvas"), which, size).toDataURL();
  window.svg = (which) => `<svg viewBox="0 0 160 160" width="160" height="160"><rect width="160" height="160" fill="${colours[which][0]}"/><circle cx="80" cy="80" r="60" fill="${colours[which][1]}"/></svg>`;
  window.place = document.getElementById("place");
  window.image = (which) => {
    const image = document.createElement("img");
    image.src = window.url(which);
    return image;
  };
  window.frames = async (count) => { for (let i = 0; i < count; i++) await new Promise((done) => requestAnimationFrame(done)); };
  window.loaded = async (which) => {
    const image = window.image(which);
    await image.decode();
    return image;
  };
  window.after = (ms) => new Promise((done) => setTimeout(done, ms));
};

const browsers = {};
before(async () => {
  browsers.chromium = await launchBrowser(chromium);
  browsers.webkit = await launchBrowser(webkit);
});
after(async () => { await Promise.all(Object.values(browsers).map((browser) => browser.close())); });

/**
 * One watch in each engine: `set` puts the first picture up, `change` runs once it has stood still, and the count is read once
 * the page has come to rest.
 */
export async function watch(set, change, { reducedMotion = "no-preference", viewport = { width: 480, height: 480 }, tries = 3, again = (reason) => /without a frame|too slow to read/.test(reason), routes } = {}) {
  const results = {};
  // A busy machine can leave a gap between frames, or read a drawing too slowly, and the measure says it could not judge: that watch is taken again.
  for (const engine of ["chromium", "webkit"]) for (let tried = 0; tried < tries; tried++) {
    const page = await browsers[engine].newPage({ viewport, reducedMotion });
    try {
      if (routes) await routes(page);
      await page.setContent(fixture);
      await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
      await page.evaluate(helpers);
      await page.evaluate(set);
      await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
      await page.evaluate(() => ouroFeel.watchMotion({ case: "hard-cut" }));
      const still = () => page.evaluate(async () => {
        for (let i = 0; i < 20; i++) await new Promise((done) => requestAnimationFrame(done));
      });
      await still();
      await page.evaluate(change);
      await still();
      assert.equal(await page.evaluate(() => ouroFeel.rest(6, 8000)), true, `${engine}: the page came to rest`);
      results[engine] = await page.evaluate(() => ouroFeel.stopMotion(true));
      if (!again(results[engine].unmeasured?.motionHardCuts ?? "", results[engine])) break;
    } finally { await page.close(); }
  }
  return results;
}

export const cuts = async (set, change, { size = 160, ...options } = {}) => {
  const results = await watch(set, change, options);
  for (const [engine, result] of Object.entries(results)) {
    assert.equal(result.unmeasured?.motionHardCuts, undefined, engine);
    assert.equal(result.measures.motionHardCuts, 1, `${engine}: ${JSON.stringify(result)}`);
    assert.match(result.motionDetails.find((d) => d.measure === "motionHardCuts").detail, new RegExp(`^a picture of ${size} by ${size}px changed to another in one frame`), engine);
  }
};
export const passes = async (...args) => {
  const results = await watch(...args);
  for (const [engine, result] of Object.entries(results)) {
    assert.equal(result.unmeasured?.motionHardCuts, undefined, engine);
    assert.equal(result.measures.motionHardCuts, 0, `${engine}: ${JSON.stringify(result)}`);
  }
};

// Two pictures whose tones are 44 apart, and `blend`, which draws a share of the second over the first.
export const closeTones = [
  ["canvas", `const canvas = window.place.appendChild(Object.assign(document.createElement("canvas"), { width: 160, height: 160 }));
    window.blend = (share) => {
      const context = canvas.getContext("2d");
      for (let part = 0; part < 16; part++) {
        const tone = Math.round((part + Math.floor(part / 4)) % 2 * 100 + 60 + 44 * share);
        context.fillStyle = \`rgb(\${tone} \${tone} \${tone})\`;
        context.fillRect(part % 4 * 40, Math.floor(part / 4) * 40, 40, 40);
      }
    };
    window.blend(0);`],
  ["drawing", `window.place.innerHTML = '<svg viewBox="0 0 160 160"><rect width="160" height="160" fill="rgb(60 60 60)"/><circle cx="80" cy="80" r="60" fill="rgb(160 160 160)"/><g opacity="0"><rect width="160" height="160" fill="rgb(104 104 104)"/><circle cx="80" cy="80" r="60" fill="rgb(204 204 204)"/></g></svg>';
    window.blend = (share) => document.querySelector("g").setAttribute("opacity", share);`],
];

/** Puts up a canvas in two tones, one over the other, which `next` draws again in two others. */
export const twoTones = (...tones) => `const context = window.place.appendChild(Object.assign(document.createElement("canvas"), { width: 160, height: 160 })).getContext("2d");
  const tones = ${JSON.stringify(tones)};
  window.next = () => {
    for (const [at, tone] of tones.shift().entries()) {
      context.fillStyle = tone;
      context.fillRect(0, at * 80, 160, 80);
    }
  };
  window.next();`;

/** Puts up a dark canvas with a white square `size` px wide in it, which `next` draws again as a bright scene. */
export const nightSky = (size) => `const context = window.place.appendChild(Object.assign(document.createElement("canvas"), { width: 160, height: 160 })).getContext("2d");
  const fill = (tone, ...box) => {
    context.fillStyle = tone;
    context.fillRect(...box);
  };
  fill("rgb(15 23 42)", 0, 0, 160, 160);
  fill("white", 100, 30, ${size}, ${size});
  window.next = () => {
    fill("#1d4ed8", 0, 0, 160, 80);
    fill("#facc15", 0, 80, 160, 80);
  };`;

/** Two pictures in one canvas or SVG, and `mix`, which draws the first at one opacity and the second over it at another, on clear ground. */
export const twoLayers = [
  ["canvas", `const [first, second] = ["a", "b"].map((which) => window.paint(document.createElement("canvas"), which));
    const context = window.place.appendChild(Object.assign(document.createElement("canvas"), { width: 160, height: 160 })).getContext("2d");
    window.mix = (one, other) => {
      context.clearRect(0, 0, 160, 160);
      for (const [picture, opacity] of [[first, one], [second, other]]) {
        context.globalAlpha = opacity;
        context.drawImage(picture, 0, 0);
      }
    };
    window.mix(1, 0);`],
  ["drawing", `const inside = (which) => window.svg(which).replace(/<\\/?svg[^>]*>/g, "");
    window.place.innerHTML = '<svg viewBox="0 0 160 160"><g>' + inside("a") + '</g><g opacity="0">' + inside("b") + '</g></svg>';
    window.mix = (one, other) => [...document.querySelectorAll("#place g")].forEach((group, index) => group.setAttribute("opacity", [one, other][index]));`],
];
