/* global document, ouroFeel, requestAnimationFrame, setTimeout, window */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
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
async function watch(set, change, { reducedMotion = "no-preference" } = {}) {
  const results = {};
  for (const engine of ["chromium", "webkit"]) {
    const page = await browsers[engine].newPage({ viewport: { width: 480, height: 480 }, reducedMotion });
    try {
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
      await page.evaluate(() => ouroFeel.rest(6, 5000));
      results[engine] = await page.evaluate(() => ouroFeel.stopMotion(true));
    } finally { await page.close(); }
  }
  return results;
}

const cuts = async (...args) => {
  const results = await watch(...args);
  for (const [engine, result] of Object.entries(results)) {
    assert.equal(result.unmeasured?.motionHardCuts, undefined, engine);
    assert.equal(result.measures.motionHardCuts, 1, `${engine}: ${JSON.stringify(result)}`);
    assert.match(result.motionDetails.find((d) => d.measure === "motionHardCuts").detail, /^a picture of 160 by 160px changed to another in one frame/, engine);
  }
};
const passes = async (...args) => {
  const results = await watch(...args);
  for (const [engine, result] of Object.entries(results)) assert.equal(result.measures.motionHardCuts, 0, `${engine}: ${JSON.stringify(result)}`);
};

describe("a picture that hard cuts to another fails", () => {
  test("an img given another source", () => cuts(() => { window.place.append(window.image("a")); }, () => { document.querySelector("img").src = window.url("b"); }));
  test("a picture whose source changes", () => cuts(() => {
    window.place.innerHTML = `<picture><source srcset="${window.url("a")}"><img src="${window.url("c")}" width="160" height="160"></picture>`;
  }, () => { document.querySelector("source").srcset = window.url("b"); }));
  test("a canvas drawn again", () => cuts(() => { window.place.append(window.paint(document.createElement("canvas"), "a")); }, () => { window.paint(document.querySelector("canvas"), "b"); }));
  test("an SVG drawn again", () => cuts(() => { window.place.innerHTML = window.svg("a"); }, () => { window.place.innerHTML = window.svg("b"); }));
  test("a background picture", () => cuts(() => {
    window.place.innerHTML = "<div></div>";
    window.place.firstChild.style.backgroundImage = `url(${window.url("a")})`;
  }, () => { window.place.firstChild.style.backgroundImage = `url(${window.url("b")})`; }));
  test("an img replaced by a new one in its place", () => cuts(() => { window.place.append(window.image("a")); }, async () => {
    const next = window.image("b");
    await next.decode();
    window.place.replaceChildren(next);
  }));
  test("two stacked imgs that swap which one shows", () => cuts(() => {
    window.place.className = "stack";
    window.place.append(window.image("a"), window.image("b"));
    window.place.lastChild.style.opacity = "0";
  }, () => { window.place.lastChild.style.opacity = "1"; }));
});

describe("a picture that changes over time, or at once as it should, passes", () => {
  test("a short fade between two pictures", () => passes(() => {
    window.place.className = "stack";
    window.place.append(window.image("a"), window.image("b"));
    window.place.lastChild.style.opacity = "0";
    window.place.lastChild.className = "fades";
  }, () => { window.place.lastChild.style.opacity = "1"; }));
  test("words", () => passes(() => { window.place.append(window.image("a")); }, () => { document.getElementById("words").textContent = "Other words in their place"; }));
  test("a photo arriving over a blank place", () => passes(() => { window.place.innerHTML = "<div style='background:#ddd'></div>"; }, async () => {
    const next = window.image("b");
    await next.decode();
    window.place.replaceChildren(next);
  }));
  test("the whole page changing colour", () => passes(() => { window.place.append(window.image("a")); }, () => { document.body.style.background = "#111"; }));
  test("a picture that goes back when a press lets go", () => passes(() => { window.place.append(window.image("a")); }, async () => {
    document.querySelector("img").src = window.url("b");
    await window.after(250);
    document.querySelector("img").src = window.url("a");
  }));
  test("reduced motion, which leaves the measure out", async () => {
    const results = await watch(() => { window.place.append(window.image("a")); }, () => { document.querySelector("img").src = window.url("b"); }, { reducedMotion: "reduce" });
    for (const [engine, result] of Object.entries(results)) assert.equal("motionHardCuts" in result.measures, false, engine);
  });
});
