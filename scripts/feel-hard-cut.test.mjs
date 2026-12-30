/* global addEventListener, document, Event, history, Image, KeyboardEvent, ouroFeel, performance, PointerEvent, queueMicrotask, requestAnimationFrame, setTimeout, window */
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
async function watch(set, change, { reducedMotion = "no-preference", viewport = { width: 480, height: 480 }, tries = 3, again = (reason) => /without a frame/.test(reason), routes } = {}) {
  const results = {};
  // A busy machine can leave a gap between frames, which the measure says it could not judge: that watch is taken again.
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

const cuts = async (set, change, { size = 160, ...options } = {}) => {
  const results = await watch(set, change, options);
  for (const [engine, result] of Object.entries(results)) {
    assert.equal(result.unmeasured?.motionHardCuts, undefined, engine);
    assert.equal(result.measures.motionHardCuts, 1, `${engine}: ${JSON.stringify(result)}`);
    assert.match(result.motionDetails.find((d) => d.measure === "motionHardCuts").detail, new RegExp(`^a picture of ${size} by ${size}px changed to another in one frame`), engine);
  }
};
const passes = async (...args) => {
  const results = await watch(...args);
  for (const [engine, result] of Object.entries(results)) {
    assert.equal(result.unmeasured?.motionHardCuts, undefined, engine);
    assert.equal(result.measures.motionHardCuts, 0, `${engine}: ${JSON.stringify(result)}`);
  }
};

// Two pictures whose tones are 44 apart, and `blend`, which draws a share of the second over the first.
const closeTones = [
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
  test("a picture whose two halves change a frame apart", () => cuts(() => { window.place.append(window.paint(document.createElement("canvas"), "a")); }, async () => {
    const [canvas, next] = [document.querySelector("canvas"), window.paint(document.createElement("canvas"), "b")];
    canvas.getContext("2d").drawImage(next, 0, 0, 160, 80, 0, 0, 160, 80);
    await new Promise((done) => requestAnimationFrame(done));
    canvas.getContext("2d").drawImage(next, 0, 80, 160, 80, 0, 80, 160, 80);
  }));
  test("a picture inside a part that pulses for as long as it shows", () => cuts(() => {
    window.place.append(window.image("a"));
    window.place.animate([{ transform: "scale(1)" }, { transform: "scale(1.002)" }], { duration: 900, iterations: Infinity, direction: "alternate" });
  }, () => { document.querySelector("img").src = window.url("b"); }));
  test("a picture that changes a while after it faded in", () => cuts(async () => {
    const image = window.image("a");
    window.place.append(image);
    await image.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 60, fill: "forwards" }).finished;
  }, () => { document.querySelector("img").src = window.url("b"); }));
  test("a picture whose words change along with it", () => cuts(() => { window.place.append(window.image("a")); }, () => {
    document.getElementById("words").textContent = "Other words in their place";
    document.querySelector("h1").textContent = "Places";
    document.querySelector("img").src = window.url("b");
  }));
  const drawing = (part) => `<svg viewBox="0 0 160 160"><rect id="sky" width="160" height="160" fill="#1d4ed8"/><circle id="sun" cx="80" cy="80" r="50" fill="#facc15"/>${part}</svg>`;
  const scenery = () => {
    document.getElementById("sky").setAttribute("fill", "#b91c1c");
    document.getElementById("sun").setAttribute("fill", "#86efac");
  };
  test("a drawing whose scenery changes while a dot in it blinks for ever", () => cuts(`window.place.innerHTML = \`<style>@keyframes blink { 50% { opacity: 0 } } .dot { animation: blink 400ms steps(1) infinite }</style>${drawing('<circle class="dot" cx="20" cy="20" r="8" fill="#fff"/>')}\``, scenery));
  test("a drawing whose scenery changes while SVG's own animation runs in it", () => cuts(`window.place.innerHTML = \`${drawing('<circle cx="20" cy="20" r="8" fill="#fff"><animate attributeName="opacity" values="1;0;1" dur="0.4s" repeatCount="indefinite"/></circle>')}\``, scenery));
  test("a drawing whose scenery changes as a ring in it turns", () => cuts(`window.place.innerHTML = \`${drawing('<circle id="ring" cx="80" cy="80" r="70" fill="none" stroke="#fff" stroke-width="4" stroke-dasharray="60 40" style="transform-origin: 80px 80px"/>')}\``, `(${scenery})(); document.getElementById("ring").animate([{ transform: "rotate(0deg)" }, { transform: "rotate(180deg)" }], 300)`));
  test("a drawing that shows another group when its class changes", () => cuts(() => {
    window.place.innerHTML = `<style>svg:not(.two) .second, svg.two .first { display: none }</style><svg viewBox="0 0 160 160"><g class="first"><rect width="160" height="160" fill="#1d4ed8"/><circle cx="80" cy="80" r="60" fill="#facc15"/></g><g class="second"><rect width="160" height="160" fill="#b91c1c"/><circle cx="80" cy="80" r="60" fill="#86efac"/></g></svg>`;
  }, () => { document.querySelector("svg").classList.add("two"); }));
  for (const [name, control] of [
    ["a select", `<select><option>a</option><option>b</option></select>`],
    ["a radio", `<label><input type="radio" name="which"> Second</label>`],
    ["a slider", `<input type="range" min="0" max="1" value="0">`],
  ]) test(`a picture that shows what ${name} beside it chose`, () => cuts(`window.place.append(window.image("a")); document.getElementById("words").innerHTML = ${JSON.stringify(control)}`, () => {
    const control = document.querySelector("select, input");
    if (control.type === "radio") control.click();
    else {
      control.value = control.type === "range" ? "1" : "b";
      control.dispatchEvent(new Event("change", { bubbles: true }));
    }
    document.querySelector("img").src = window.url("b");
  }));
  test("a picture stepped through quickly", () => cuts(() => { window.place.append(window.image("a")); }, async () => {
    for (const which of ["b", "c", "a", "b"]) {
      document.querySelector("img").src = window.url(which);
      await window.after(120);
    }
  }));
  test("a picture that fills the window", () => cuts(() => {
    const image = window.image("a");
    image.style.cssText = "position: fixed; inset: 0; width: 480px; height: 480px";
    window.place.append(image);
  }, () => { document.querySelector("img").src = window.url("b"); }, { size: 480 }));
  test("a picture that takes no pointer", () => cuts(() => {
    const image = window.image("a");
    image.style.pointerEvents = "none";
    window.place.style.background = "#fff";
    window.place.append(image);
  }, () => { document.querySelector("img").src = window.url("b"); }));
  test("a gallery whose caption changes while its page's link stays the current one", () => cuts(() => {
    window.place.append(window.image("a"));
    document.body.insertAdjacentHTML("afterbegin", `<nav><a href="#x" aria-current="page">Trips</a> <a href="#y">Stays</a></nav>`);
  }, () => {
    document.getElementById("words").textContent = "The second photo";
    document.querySelector("img").src = window.url("b");
  }));
  test("a light drawing on clear ground", () => cuts(() => {
    document.body.style.background = "#111";
    window.place.innerHTML = `<svg viewBox="0 0 160 160"><circle cx="80" cy="80" r="70" fill="#fff"/></svg>`;
  }, () => { window.place.innerHTML = `<svg viewBox="0 0 160 160"><path d="M0 0H50V160H0zM110 0H160V160H110z" fill="#fff"/></svg>`; }));
  test("a plain cover with a small title", () => cuts(() => {
    window.place.innerHTML = `<svg viewBox="0 0 160 160"><rect width="160" height="160" fill="#b91c1c"/><rect x="50" y="70" width="60" height="16" fill="#fff"/></svg>`;
  }, () => { window.place.innerHTML = `<svg viewBox="0 0 160 160"><rect width="160" height="160" fill="#15803d"/><rect x="50" y="70" width="60" height="16" fill="#fff"/></svg>`; }));
  test("a picture that is always a little clear", () => cuts(() => {
    window.place.append(window.image("a"));
    document.querySelector("img").style.opacity = "0.6";
  }, () => { document.querySelector("img").src = window.url("b"); }));
  test("a picture under a layer of grain", () => cuts(() => {
    const grain = document.createElement("canvas");
    grain.width = grain.height = 160;
    const context = grain.getContext("2d");
    context.fillStyle = "rgb(0 0 0 / 10%)";
    context.fillRect(0, 0, 160, 160);
    window.place.className = "stack";
    window.place.append(window.image("a"), grain);
  }, () => { document.querySelector("img").src = window.url("b"); }));
  for (const opacity of [0.15, 0.29]) test(`a picture under a layer at ${opacity}`, () => cuts(`window.place.className = "stack"; window.place.append(window.image("a"), window.image("c")); window.place.lastChild.style.opacity = "${opacity}"`, () => { document.querySelector("img").src = window.url("b"); }));
  test("a picture on a page whose ground never stops changing colour", () => cuts(() => {
    document.head.insertAdjacentHTML("beforeend", "<style>@keyframes glow { from { background-color: #fff } to { background-color: #fde68a } } body { animation: glow 2s linear infinite alternate }</style>");
    window.place.append(window.image("a"));
  }, () => { document.querySelector("img").src = window.url("b"); }));
  test("a photo that changes along with the page's tint", () => cuts(() => {
    document.querySelector("main").style.cssText = "background: #dbeafe; min-height: 100vh";
    window.place.append(window.image("a"));
  }, () => {
    document.querySelector("main").style.background = "#fee2e2";
    document.querySelector("img").src = window.url("b");
  }));
  const sky = `<svg viewBox="0 0 160 160"><style>.night stop { stop-color: #7f1d1d } .night stop + stop { stop-color: #fca5a5 }</style><defs><linearGradient id="sky"><stop stop-color="#1d4ed8"/><stop offset="1" stop-color="#93c5fd"/></linearGradient></defs><rect width="160" height="160" fill="url(#sky)"/></svg>`;
  test("a drawing whose gradient is given other colours", () => cuts(`window.place.innerHTML = ${JSON.stringify(sky)}`, () => {
    document.querySelectorAll("stop").forEach((stop, index) => stop.setAttribute("stop-color", ["#b91c1c", "#fde68a"][index]));
  }));
  test("a drawing whose gradient takes other colours from a class", () => cuts(`window.place.innerHTML = ${JSON.stringify(sky)}`, () => { document.querySelector("svg").classList.add("night"); }));
  test("a drawing whose symbol is drawn again", () => cuts(() => {
    window.place.innerHTML = `<svg viewBox="0 0 160 160"><symbol id="pet" viewBox="0 0 160 160"><rect width="160" height="160" fill="#1d4ed8"/><circle cx="80" cy="80" r="40" fill="#fff"/></symbol><use href="#pet" width="160" height="160"/></svg>`;
  }, () => { document.querySelector("symbol").innerHTML = `<rect width="160" height="160" fill="#b91c1c"/><circle cx="80" cy="80" r="60" fill="#facc15"/>`; }));
  test("a drawing whose image is given another address", () => cuts(() => {
    window.place.innerHTML = `<svg viewBox="0 0 160 160"><image href="${window.url("a")}" width="160" height="160"/></svg>`;
  }, () => { document.querySelector("image").setAttribute("href", window.url("b")); }));
  test("a figure that becomes another on the ground they share", () => cuts(() => {
    window.place.innerHTML = `<svg viewBox="0 0 160 160"><rect width="160" height="160" fill="#fde68a"/><path d="M30 30H130V60H30z" fill="#1d4ed8"/></svg>`;
  }, () => { document.querySelector("path").outerHTML = `<path d="M65 20H95V140H65z" fill="#b91c1c"/>`; }));
  test("a character that becomes another while it bobs", () => cuts(() => {
    window.place.innerHTML = `<style>@keyframes bob { 50% { transform: translateY(3px) } } .bob { animation: bob 800ms linear infinite } svg:not(.dog) .second, svg.dog .first { display: none }</style><svg viewBox="0 0 160 160"><g class="bob"><g class="first"><rect width="160" height="160" fill="#1d4ed8"/><circle cx="80" cy="80" r="40" fill="#fff"/></g><g class="second"><rect width="160" height="160" fill="#b91c1c"/><circle cx="80" cy="80" r="60" fill="#86efac"/></g></g></svg>`;
  }, () => { document.querySelector("svg").classList.add("dog"); }));
  test("a drawing in thin black lines", () => cuts(() => {
    window.place.innerHTML = `<svg viewBox="0 0 160 160" fill="none" stroke="#000" stroke-width="6"><rect width="160" height="160" fill="#fff" stroke="none"/><circle cx="80" cy="80" r="60"/></svg>`;
  }, () => { document.querySelector("circle").outerHTML = `<path d="M10 10L150 150M150 10L10 150"/>`; }));
  test("a picker that notes its item in the address", () => cuts(() => { window.place.append(window.image("a")); }, () => {
    history.replaceState(null, "", "#dog");
    document.querySelector("h1").textContent = "A dog";
    for (const line of document.querySelectorAll("p")) line.textContent = "Barks";
    document.querySelector("img").src = window.url("b");
  }));
  test("a round trip through other pictures", () => cuts(() => { window.place.append(window.image("a")); }, async () => {
    for (const which of ["b", "c", "a"]) {
      document.querySelector("img").src = window.url(which);
      await window.after(170);
    }
  }));
  for (const [kind, put, show] of [
    ["canvas", `window.place.append(window.paint(document.createElement("canvas"), "a"))`, `window.paint(document.querySelector("canvas"), which)`],
    ["drawing", `window.place.innerHTML = window.svg("a")`, `window.place.innerHTML = window.svg(which)`],
  ]) for (const [input, start, step, end] of [
    ["a drag", `new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 })`, `new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: window.moved = (window.moved ?? 0) + 20 })`, `new PointerEvent("pointerup", { bubbles: true, pointerId: 1 })`],
    ["a wheel", `new Event("wheel-begins")`, `new WheelEvent("wheel", { bubbles: true, deltaY: 40 })`, `new Event("wheel-ends")`],
    ["a held key", `new KeyboardEvent("keydown", { bubbles: true, code: "ArrowRight" })`, `new KeyboardEvent("keydown", { bubbles: true, code: "ArrowRight", repeat: true })`, `new KeyboardEvent("keyup", { bubbles: true, code: "ArrowRight" })`],
  ]) for (const ms of [130, 400]) test(`a ${kind} that ${input} steps through others, ${ms}ms apart`, () => cuts(put, `(async () => {
    window.place.dispatchEvent(${start});
    for (const which of ["b", "c", "a", "b", "c"]) {
      window.place.dispatchEvent(${step});
      ${show};
      await window.after(${ms});
    }
    window.place.dispatchEvent(${end});
  })()`));
  // The issue's own case: a ring beside its segments, which share a card with it.
  const card = `const card = document.createElement("div");
    window.place.before(card);
    card.append(window.place, Object.assign(document.createElement("div"), { id: "segments", textContent: "Rain, sun, wind" }))`;
  for (const [kind, put, show] of [
    ["canvas", `window.place.append(window.paint(document.createElement("canvas"), "a"))`, `window.paint(document.querySelector("canvas"), which)`],
    ["drawing", `window.place.innerHTML = window.svg("a")`, `window.place.innerHTML = window.svg(which)`],
  ]) {
    for (const [input, start, step, end] of [
      ["a drag", `new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 })`, `new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: window.moved = (window.moved ?? 0) + 20 })`, `new PointerEvent("pointerup", { bubbles: true, pointerId: 1 })`],
      ["a wheel", `new Event("wheel-begins")`, `new WheelEvent("wheel", { bubbles: true, deltaY: 40 })`, `new Event("wheel-ends")`],
    ]) test(`a ${kind} that ${input} on the segments beside it steps through others`, () => cuts(`${put}; ${card};`, `(async () => {
      const segments = document.getElementById("segments");
      segments.dispatchEvent(${start});
      for (const which of ["b", "c", "a", "b", "c"]) {
        segments.dispatchEvent(${step});
        ${show};
        await window.after(130);
      }
      segments.dispatchEvent(${end});
    })()`));
    test(`a ${kind} that a slider in its card steps through others, with a value in every frame`, () => cuts(`${put}; ${card};`, `(async () => {
      const slider = document.getElementById("segments").appendChild(Object.assign(document.createElement("input"), { type: "range" }));
      let values = 0;
      slider.addEventListener("input", () => {
        const which = ["b", "c", "a", "b", "c"][values / 8];
        values++;
        if (which) { ${show}; }
      });
      while (values < 40) {
        slider.dispatchEvent(new Event("input", { bubbles: true }));
        await window.frames(1);
      }
    })()`));
  }
  for (const ms of [500, 1500, 2500]) test(`a canvas that a drag spins through others before the finger rests for ${ms}ms`, () => cuts(() => { window.place.append(window.paint(document.createElement("canvas"), "a")); }, `(async () => {
    window.place.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
    for (const [turn, which] of ["b", "c", "a", "b", "c", "b", "c"].entries()) {
      window.place.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 20 * (turn + 1) }));
      window.paint(document.querySelector("canvas"), which);
      await window.frames(4);
    }
    await window.after(${ms});
    window.place.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
  })()`));
  test("a canvas that cuts to a scene, which then bobs", () => cuts(() => { window.place.append(window.paint(document.createElement("canvas"), "a")); }, async () => {
    const canvas = document.querySelector("canvas");
    const scene = window.paint(document.createElement("canvas"), "b");
    for (let turn = 0; turn < 90; turn++) {
      canvas.getContext("2d").drawImage(scene, 0, Math.round(3 * Math.sin(turn / 5)));
      await window.frames(1);
    }
  }));
  test("a detailed canvas that cuts to another, which then pans", () => cuts(() => {
    // Squares of 5 px in random shades of one of two colours, from a fixed start so every run draws the same.
    window.detailed = (hue, seed) => {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [320, 160];
      const context = canvas.getContext("2d");
      let next = seed;
      for (let x = 0; x < 320; x += 5) for (let y = 0; y < 160; y += 5) {
        next = (next * 16807) % 2147483647;
        context.fillStyle = `hsl(${hue} 80% ${15 + (next % 70)}%)`;
        context.fillRect(x, y, 5, 5);
      }
      return canvas;
    };
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 160;
    canvas.getContext("2d").drawImage(window.detailed(220, 7), 0, 0);
    window.place.append(canvas);
  }, async () => {
    const [context, scene] = [document.querySelector("canvas").getContext("2d"), window.detailed(10, 11)];
    for (let x = 0; x < 90; x++) {
      context.drawImage(scene, -x, 0);
      await window.frames(1);
    }
  }));
  test("a canvas that a slider beside it steps through others", () => cuts(() => { window.place.append(window.paint(document.createElement("canvas"), "a")); }, async () => {
    const slider = document.body.appendChild(Object.assign(document.createElement("input"), { type: "range" }));
    for (const which of ["b", "c", "a", "b", "c"]) {
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      window.paint(document.querySelector("canvas"), which);
      await window.after(130);
    }
  }));
  for (const [kind, put, show] of [
    ["canvas", `window.place.append(window.paint(document.createElement("canvas"), "a"))`, `window.paint(document.querySelector("canvas"), which)`],
    ["drawing", `window.place.innerHTML = window.svg("a")`, `window.place.innerHTML = window.svg(which)`],
  ]) test(`a ${kind} that follows an arrow key held in a search field`, () => cuts(put, `(async () => {
    const field = document.body.appendChild(document.createElement("input"));
    for (const which of ["b", "c", "a", "b", "c"]) {
      field.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, code: "ArrowDown", repeat: which !== "b" }));
      ${show};
      await window.after(130);
    }
    field.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, code: "ArrowDown" }));
  })()`));
  for (const [input, start, end] of [
    ["a wheel", `window.place.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 40 }))`, ""],
    ["a flick, after the finger lifts", `window.place.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
    window.place.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 40 }))`, `window.place.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }))`],
  ]) test(`a canvas that ${input} spins quickly through others`, () => cuts(() => { window.place.append(window.paint(document.createElement("canvas"), "a")); }, `(async () => {
    ${start};
    ${end};
    for (const which of ["b", "c", "a", "b", "c", "b", "c"]) {
      window.paint(document.querySelector("canvas"), which);
      await window.frames(4);
    }
  })()`));
  test("a canvas that changes by itself less than three times a second", () => cuts(() => { window.place.append(window.paint(document.createElement("canvas"), "a")); }, async () => {
    for (const which of ["b", "c"]) {
      window.paint(document.querySelector("canvas"), which);
      await window.after(400);
    }
  }));
  test("a character that opacity swaps for another while both bob", () => cuts(() => {
    window.place.innerHTML = `<style>@keyframes bob { 50% { transform: translateY(3px) } } .bob { animation: bob 800ms linear infinite } svg:not(.dog) .second, svg.dog .first { opacity: 0 }</style><svg viewBox="0 0 160 160"><g class="bob"><g class="first"><rect width="160" height="160" fill="#1d4ed8"/><circle cx="80" cy="80" r="40" fill="#fff"/></g><g class="second"><rect width="160" height="160" fill="#b91c1c"/><circle cx="80" cy="80" r="60" fill="#86efac"/></g></g></svg>`;
  }, () => { document.querySelector("svg").classList.add("dog"); }));
  test("a character that opacity swaps for another while each bobs by itself", () => cuts(() => {
    window.place.innerHTML = `<style>@keyframes bob { 50% { transform: translateY(3px) } } .bob { animation: bob 800ms linear infinite } svg:not(.dog) .second, svg.dog .first { opacity: 0 }</style><svg viewBox="0 0 160 160"><g class="bob first"><rect width="160" height="160" fill="#1d4ed8"/><circle cx="80" cy="80" r="40" fill="#fff"/></g><g class="bob second"><rect width="160" height="160" fill="#b91c1c"/><circle cx="80" cy="80" r="60" fill="#86efac"/></g></svg>`;
  }, () => { document.querySelector("svg").classList.add("dog"); }));
  const black = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="#111"/></svg>')}`;
  for (const [name, dark] of [
    ["a dark part beside it", `<div style="background: #111"></div>`],
    ["a dark part that takes no pointer", `<div style="background: #111; pointer-events: none"></div>`],
    ["a dark photo", `<img src="${black}">`],
    ["a dark part inside one that takes no pointer", `<div style="pointer-events: none"><div style="height: 100%; background: #111"></div></div>`],
    ["a dark part in front of a white one, neither taking a pointer", `<div style="background: #fff; pointer-events: none"></div><div style="background: #111; pointer-events: none"></div>`],
  ]) test(`a pale drawing over ${name}`, () => cuts(`window.place.classList.add("stack"); window.place.innerHTML = ${JSON.stringify(`${dark}<svg viewBox="0 0 160 160"><path d="M20 20H140V60H20z" fill="#fff"/></svg>`)}`,
    () => { document.querySelector("path").outerHTML = `<circle cx="80" cy="95" r="55" fill="#fff"/>`; }));
  test("a pale drawing whose middle is scrolled out of view", () => cuts(() => {
    window.place.style.overflow = "hidden";
    window.place.innerHTML = `<div style="position: relative; height: 400px"><div style="position: absolute; inset: 0 0 auto; height: 160px; background: #111; pointer-events: none"></div><svg viewBox="0 0 160 400" width="160" height="400" style="position: absolute; inset: 0"><path d="M20 20H140V60H20z" fill="#fff"/></svg></div>`;
  }, () => { document.querySelector("path").outerHTML = `<circle cx="80" cy="95" r="55" fill="#fff"/>`; }));
  const split = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="#f5f5f4"/><rect width="240" height="96" fill="#111"/></svg>')}`;
  test("a pale drawing over the dark part of a light photo", () => cuts(`window.place.classList.add("stack");
    window.place.innerHTML = ${JSON.stringify(`<style>#place, #place > :not(style) { width: 240px; height: 240px }</style><img src="${split}"><svg viewBox="0 0 240 240"><path d="M20 3H120V93H20z" fill="#fff"/></svg>`)}`,
  () => { document.querySelector("path").setAttribute("d", "M110 93H230L170 3z"); }, { size: 240 }));
  test("a drawing whose scenery changes behind a part that blinks and bobs", () => cuts(() => {
    window.place.innerHTML = `<style>@keyframes blink { 50% { opacity: 0 } } @keyframes bob { 50% { transform: translateY(3px) } } .dot { animation: blink 400ms steps(1) infinite, bob 800ms linear infinite }</style><svg viewBox="0 0 160 160"><rect width="160" height="160" fill="#1d4ed8"/><circle class="dot" cx="80" cy="80" r="50" fill="#facc15"/></svg>`;
  }, async () => {
    await window.after(450);
    document.querySelector("rect").setAttribute("fill", "#b91c1c");
  }));
  // A real slider's keys: each sends a value, the page answers it, and the key goes on being held at the end.
  for (const each of [1, 2]) test(`a canvas that arrow keys held on a slider step through others, ${each === 1 ? "a value" : "two values"} a picture, held on at its end`, () => cuts(() => { window.place.append(window.paint(document.createElement("canvas"), "a")); }, `(async () => {
    const slider = document.querySelector("main").appendChild(Object.assign(document.createElement("input"), { type: "range", min: 0, max: ${each * 5}, value: 0 }));
    slider.addEventListener("input", () => { if (slider.value % ${each} === 0) window.paint(document.querySelector("canvas"), "abcabc"[slider.value / ${each}]); });
    for (let turn = 0; turn < ${each * 5 + 12}; turn++) {
      slider.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, code: "ArrowRight", repeat: turn > 0 }));
      if (Number(slider.value) < ${each * 5}) {
        slider.value = Number(slider.value) + 1;
        slider.dispatchEvent(new Event("input", { bubbles: true }));
      }
      await window.after(${130 / each});
    }
    slider.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, code: "ArrowRight" }));
  })()`));
  test("a canvas that a page steps through others in a microtask after each tap", () => cuts(() => { window.place.append(window.paint(document.createElement("canvas"), "a")); }, async () => {
    const [next, turns] = [document.getElementById("next"), ["b", "c", "a", "b", "c"]];
    next.addEventListener("click", () => queueMicrotask(() => window.paint(document.querySelector("canvas"), turns.shift())));
    while (turns.length > 0) {
      next.click();
      await window.after(130);
    }
  }));
  test("a drawing that a key steps through others by an attribute on the element around it", () => cuts(() => {
    const card = document.createElement("div");
    window.place.before(card);
    card.append(window.place);
    card.dataset.step = "a";
    window.place.innerHTML = `<style>svg path { display: none } ${["a", "b", "c"].map((which) => `[data-step=${which}] .${which} { display: inline }`).join(" ")}</style>
      <svg viewBox="0 0 160 160"><path class="a" d="M0 0H160V160H0z" fill="#1d4ed8"/><path class="b" d="M0 0H160V160H0z" fill="#b91c1c"/><path class="c" d="M0 0H160V160H0z" fill="#facc15"/></svg>`;
    addEventListener("keydown", () => { card.dataset.step = window.turns.shift(); });
  }, async () => {
    const shows = (which) => {
      const shown = [...window.place.querySelectorAll("path")].filter((path) => window.getComputedStyle(path).display !== "none").map((path) => path.getAttribute("class"));
      if (shown.join() !== which) throw new Error(`shows ${shown.join() || "nothing"}, not ${which}`);
    };
    window.turns = ["b", "c", "a", "b", "c"];
    shows("a");
    while (window.turns.length > 0) {
      const [next] = window.turns;
      document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, code: "ArrowRight" }));
      shows(next);
      document.body.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, code: "ArrowRight" }));
      await window.after(130);
    }
  }));
  for (const [input, start, step] of [
    ["a drag", `new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 })`, `new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: window.moved = (window.moved ?? 0) + 20 })`],
    ["a wheel", `new Event("wheel-begins")`, `new WheelEvent("wheel", { bubbles: true, deltaY: 40 })`],
  ]) test(`a canvas that ${input} steps through others in a card that fills most of a phone's window`, () => cuts(`window.place.append(window.paint(document.createElement("canvas"), "a"));
    const card = document.querySelector("main").appendChild(document.createElement("div"));
    card.style.cssText = "position: fixed; inset: 0 0 auto; height: 700px; background: #fff";
    card.append(window.place, Object.assign(document.createElement("div"), { id: "segments", textContent: "Rain, sun, wind" }));`, `(async () => {
    const segments = document.getElementById("segments");
    segments.dispatchEvent(${start});
    for (const which of ["b", "c", "a", "b", "c"]) {
      segments.dispatchEvent(${step});
      // A framework can draw in a task of its own, after the event.
      await new Promise((done) => setTimeout(done));
      window.paint(document.querySelector("canvas"), which);
      await window.after(130);
    }
    segments.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
  })()`, { viewport: { width: 390, height: 844 } }));
  for (const [when, from] of [["shows", 20], ["is off", 220]]) test(`a drawing whose scenery changes while its blinking part ${when}`, () => cuts(() => {
    window.place.innerHTML = `<style>@keyframes blink { 50% { opacity: 0 } } .dot { animation: blink 400ms steps(1) infinite }</style><svg viewBox="0 0 160 160"><rect width="160" height="160" fill="#1d4ed8"/><circle class="dot" cx="80" cy="80" r="50" fill="#facc15"/></svg>`;
  }, `(async () => {
    const [blink] = document.querySelector(".dot").getAnimations();
    do await window.frames(1); while (blink.currentTime % 400 < ${from} || blink.currentTime % 400 > ${from + 100});
    document.querySelector("rect").setAttribute("fill", "#b91c1c");
  })()`));
  test("a canvas that cuts to a dim scene, which then brightens", () => cuts(() => {
    window.scene = (sky, land, light) => {
      const context = document.querySelector("canvas").getContext("2d");
      for (const [colour, top] of [[sky, 0], [land, 80]]) {
        context.fillStyle = `rgb(${colour.map((value) => value * light).join(" ")})`;
        context.fillRect(0, top, 160, 80);
      }
    };
    window.place.innerHTML = `<canvas width="160" height="160"></canvas>`;
    window.scene([30, 58, 138], [120, 130, 90], 1);
  }, async () => {
    for (let frame = 0; frame <= 20; frame++) {
      window.scene([191, 219, 254], [187, 247, 208], 0.75 + frame / 80);
      await window.frames(1);
    }
  }));
  test("a canvas that goes from night to dusk to day, each for a moment", () => cuts(() => {
    window.sky = (colour) => {
      const context = document.querySelector("canvas").getContext("2d");
      context.fillStyle = colour;
      context.fillRect(0, 0, 160, 160);
      context.fillStyle = "#facc15";
      context.fillRect(60, 60, 40, 40);
    };
    window.place.innerHTML = `<canvas width="160" height="160"></canvas>`;
    window.sky("rgb(20 30 60)");
  }, async () => {
    window.sky("rgb(100 120 150)");
    await window.after(300);
    window.sky("rgb(180 210 240)");
  }));
  test("a pale drawing over a see-through scrim", () => cuts(() => {
    window.place.classList.add("stack");
    window.place.innerHTML = `<div style="background: rgb(0 0 0 / 60%)"></div><svg viewBox="0 0 160 160"><path d="M20 20H140V60H20z" fill="#fff"/></svg>`;
  }, () => { document.querySelector("path").outerHTML = `<circle cx="80" cy="95" r="55" fill="#fff"/>`; }));
  test("a pale drawing over a dark strip that misses its middle", () => cuts(() => {
    window.place.innerHTML = `<style>#place, #place > svg { width: 240px; height: 240px }</style><div style="position: absolute; inset: 0 0 auto; width: 240px; height: 100px; background: #111"></div><svg viewBox="0 0 240 240" style="position: absolute; inset: 0"><path d="M20 3H120V93H20z" fill="#fff"/></svg>`;
  }, () => { document.querySelector("path").setAttribute("d", "M110 93H230L170 3z"); }, { size: 240 }));
  test("a figure on clear ground that changes in part where it stands", () => cuts(() => {
    window.place.innerHTML = `<style>#place, #place > canvas { width: 240px; height: 240px }</style><canvas width="240" height="240"></canvas>`;
    const context = document.querySelector("canvas").getContext("2d");
    context.fillStyle = "#1d4ed8";
    context.fillRect(60, 60, 120, 120);
  }, () => {
    const context = document.querySelector("canvas").getContext("2d");
    context.fillStyle = "#facc15";
    context.fillRect(60, 60, 30, 30);
    context.fillRect(150, 150, 30, 30);
  }, { size: 240 }));
  for (const [kind, put] of closeTones) test(`a ${kind} that changes at once to another in tones close to it`, () => cuts(put, () => window.blend(1)));
  test("a picture whose button darkens as it is pressed", () => cuts(() => {
    window.place.innerHTML = `<button style="padding: 0; border: 0; transition: filter 150ms"></button>`;
    window.place.firstChild.append(window.image("a"));
  }, () => {
    window.place.firstChild.style.filter = "brightness(0.9)";
    document.querySelector("img").src = window.url("b");
  }));
});

test("a change that could not be judged does not hide a later cut in the same place", async () => {
  const results = await watch(() => { window.place.append(window.image("a")); }, async () => {
    window.place.replaceChildren(await window.loaded("b"));
    for (const start = performance.now(); performance.now() - start < 300;);
    await window.after(1200);
    document.querySelector("img").src = window.url("c");
  }, { again: (reason, result) => /in which a short fade/.test(reason) && result.measures.motionHardCuts === 0 });
  for (const [engine, result] of Object.entries(results)) assert.equal(result.motionDetails.filter((d) => d.measure === "motionHardCuts").length, 1, `${engine}: ${JSON.stringify(result)}`);
});

test("a change during a press of over four seconds is not judged, since the picture might go back", async () => {
  const results = await watch(() => { window.place.append(window.image("a")); }, async () => {
    window.place.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
    document.querySelector("img").src = window.url("b");
    await window.after(5000);
    window.place.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
  });
  for (const [engine, result] of Object.entries(results)) {
    assert.deepEqual(result.motionDetails.filter((detail) => detail.measure === "motionHardCuts"), [], engine);
    assert.match(result.unmeasured.motionHardCuts ?? "", /lasted over 4 seconds/, engine);
  }
});

test("a picture that goes back when a press of over four seconds ends is no cut", async () => {
  const results = await watch(() => { window.place.append(window.image("a")); }, async () => {
    window.place.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
    document.querySelector("img").src = window.url("b");
    await window.after(5000);
    window.place.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
    document.querySelector("img").src = window.url("a");
  });
  for (const [engine, result] of Object.entries(results)) {
    assert.deepEqual(result.motionDetails.filter((detail) => detail.measure === "motionHardCuts"), [], engine);
    assert.match(result.unmeasured.motionHardCuts ?? "", /lasted over 4 seconds/, engine);
  }
});

test("a grey stand-in that gives way to a photo from another origin is no cut", async () => {
  const results = await watch(() => {
    window.place.innerHTML = `<svg viewBox="0 0 160 160"><rect width="160" height="160" fill="#e5e7eb"/><circle cx="80" cy="70" r="40" fill="#9ca3af"/></svg>`;
  }, async () => {
    const photo = new Image(160, 160);
    photo.src = "https://pictures.example/red.svg";
    await photo.decode();
    window.place.replaceChildren(photo);
  }, { routes: (page) => page.route("https://pictures.example/*", (route) => route.fulfill({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="#b91c1c"/></svg>` })) });
  for (const [engine, result] of Object.entries(results)) assert.deepEqual([result.measures.motionHardCuts, result.unmeasured.motionHardCuts], [0, undefined], `${engine}: ${JSON.stringify(result)}`);
});

test("a change between pictures from another origin is not judged, since their pixels cannot be read", async () => {
  const pixel = (fill) => `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="${fill}"/><circle cx="80" cy="80" r="50" fill="#fff"/></svg>`;
  const results = await watch(async () => {
    const image = document.createElement("img");
    image.src = "https://pictures.example/red.svg";
    window.place.append(image);
  }, async () => {
    const next = new Image();
    next.src = "https://pictures.example/blue.svg";
    await next.decode();
    window.place.replaceChildren(next);
  }, {
    tries: 3,
    routes: (page) => page.route("https://pictures.example/*", (route) => route.fulfill({ contentType: "image/svg+xml", body: pixel(route.request().url().includes("red") ? "#b91c1c" : "#1d4ed8") })),
  });
  for (const [engine, result] of Object.entries(results)) {
    assert.equal(result.motionDetails.some((d) => d.measure === "motionHardCuts"), false, `${engine}: ${JSON.stringify(result)}`);
    assert.match(result.unmeasured.motionHardCuts ?? "", /crossorigin/, `${engine}: ${JSON.stringify(result)}`);
  }
});

test("a change across a gap with no frames is not judged, since a fade could have played in it", async () => {
  const results = await watch(() => { window.place.append(window.image("a")); }, async () => {
    const next = window.image("b");
    await next.decode();
    window.place.replaceChildren(next);
    for (const start = performance.now(); performance.now() - start < 300;);
  }, { tries: 1 });
  for (const [engine, result] of Object.entries(results)) {
    assert.equal(result.measures.motionHardCuts, undefined, `${engine}: ${JSON.stringify(result)}`);
    assert.match(result.unmeasured.motionHardCuts, /without a frame/, engine);
  }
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
  test("a photo arriving over a skeleton", () => passes(() => {
    window.place.innerHTML = "<div style='background:linear-gradient(90deg,#e5e5e5,#f0f0f0,#e5e5e5)'></div>";
  }, async () => {
    const next = window.image("b");
    await next.decode();
    window.place.replaceChildren(next);
  }));
  test("a photo arriving over a grey drawing that holds its place", () => passes(() => {
    window.place.innerHTML = `<svg viewBox="0 0 160 160"><rect width="160" height="160" fill="#e5e5e5"/><circle cx="80" cy="60" r="30" fill="#999"/><rect x="30" y="100" width="100" height="60" fill="#999"/></svg>`;
  }, async () => {
    const next = window.image("b");
    await next.decode();
    window.place.replaceChildren(next);
  }));
  test("a choice drawn on the chosen part", () => passes(() => {
    window.place.innerHTML = `<button aria-pressed="false">${window.svg("a")}</button>`;
  }, () => {
    document.querySelector("#place button").setAttribute("aria-pressed", "true");
    document.querySelector("#place button").innerHTML = window.svg("b");
  }));
  test("another tab", () => passes(() => {
    window.place.innerHTML = `<div role="tabpanel"></div>`;
    window.place.firstChild.append(window.image("a"));
    document.querySelector("p").innerHTML = `<button role="tab" aria-selected="true">One</button><button role="tab" aria-selected="false">Two</button>`;
  }, async () => {
    const next = window.image("b");
    await next.decode();
    const [one, two] = document.querySelectorAll("[role=tab]");
    one.setAttribute("aria-selected", "false");
    two.setAttribute("aria-selected", "true");
    document.querySelector("[role=tabpanel]").replaceChildren(next);
  }));
  test("another page", () => passes(() => { window.place.append(window.image("a")); }, async () => {
    const next = window.image("b");
    await next.decode();
    const { top } = window.place.getBoundingClientRect();
    document.querySelector("main").innerHTML = `<div id="place" style="position: absolute; top: ${top}px"></div><p style="position: absolute; top: 400px">The end</p>`;
    document.getElementById("place").append(next);
  }));
  test("an icon too small to be a picture", () => passes(() => {
    window.place.append(window.image("a"));
    document.querySelector("#place img").style.cssText = "width: 48px; height: 48px";
  }, () => { document.querySelector("img").src = window.url("b"); }));
  test("a border around a picture", () => passes(() => { window.place.innerHTML = window.svg("a"); }, () => {
    document.querySelector("svg").insertAdjacentHTML("beforeend", `<rect x="4" y="4" width="152" height="152" fill="none" stroke="#fff" stroke-width="8"/>`);
  }));
  test("the same picture at another size", () => passes(() => { window.place.append(window.image("a")); }, () => { document.querySelector("img").src = window.url("a", 320); }));
  test("a scroll that puts the next row's picture in the place", () => passes(() => {
    window.place.style.overflow = "auto";
    window.place.append(window.image("a"), window.image("b"));
  }, () => { window.place.scrollTop = 160; }));
  for (const [kind, put] of closeTones) for (const [curve, ease] of [["exponential", "1 - 2 ** (-10 * part)"], ["quintic", "1 - (1 - part) ** 5"]]) for (const count of [6, 9]) {
    test(`a ${kind} that a script fades to another in tones close to it, on a fast ${curve} curve over ${count} frames`, () => passes(put, `(async () => {
      for (let frame = 1; frame <= ${count}; frame++) {
        const part = frame / ${count};
        window.blend(part === 1 ? 1 : ${ease});
        await window.frames(1);
      }
    })()`));
  }
  // Each ends on another picture that stands, so none passes for going back.
  const play = (act, ms, turns) => passes(() => { window.place.append(window.paint(document.createElement("canvas"), "a")); }, `(async () => {
    ${act}
    for (let turn = 0; turn < ${turns}; turn++) {
      window.paint(document.querySelector("canvas"), turn === ${turns - 1} ? "c" : turn % 2 ? "a" : "b");
      await window.after(${ms});
    }
  })()`);
  test("a canvas that plays", () => play("", 125, 12));
  for (const [how, act] of [
    ["an unsteady press starts", `window.place.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
    window.place.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 1 }));
    window.place.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));`],
    ["plays while a person writes", `const field = document.body.appendChild(document.createElement("input"));
    const writing = setInterval(() => field.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, code: "KeyA" })), 60);
    setTimeout(() => clearInterval(writing), 1500);`],
    ["plays while a wheel turns elsewhere", `document.getElementById("words").dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 40 }));`],
    ["plays while a slider elsewhere is dragged", `const slider = document.body.appendChild(Object.assign(document.createElement("input"), { type: "range" }));
    slider.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
    let x = 0;
    const dragging = setInterval(() => {
      slider.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: x += 8 }));
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    }, 16);
    setTimeout(() => {
      clearInterval(dragging);
      slider.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
    }, 1500);`],
    ...[33, 60, 100, 130].map((every) => [`plays while a key is held in a list elsewhere, every ${every}ms`, `const list = document.body.appendChild(Object.assign(document.createElement("ul"), { tabIndex: 0 }));
    const holding = setInterval(() => list.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, code: "ArrowDown", repeat: true })), ${every});
    setTimeout(() => {
      clearInterval(holding);
      list.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, code: "ArrowDown" }));
    }, 1500);`]),
    ["plays through quick taps elsewhere", `for (const at of [80, 200, 320]) setTimeout(() => {
      const next = document.getElementById("next");
      for (const type of ["pointerdown", "pointerup"]) next.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1 }));
      next.click();
    }, at);`],
    ["plays while the volume slider in its card is dragged", `const card = document.createElement("div");
    window.place.before(card);
    const slider = Object.assign(document.createElement("input"), { type: "range" });
    card.append(window.place, slider);
    slider.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
    let x = 0;
    const dragging = setInterval(() => {
      slider.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: x += 8 }));
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    }, 16);
    setTimeout(() => {
      clearInterval(dragging);
      slider.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
    }, 1500);`],
    ...[33, 67, 100].flatMap((every) => [
      [`plays while a held key marks the element around it, every ${every}ms`, `const card = document.createElement("div");
    window.place.before(card);
    const list = Object.assign(document.createElement("ul"), { tabIndex: 0 });
    card.append(window.place, list);
    list.addEventListener("keydown", () => { card.dataset.input = "keyboard"; });
    const holding = setInterval(() => list.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, code: "ArrowDown", repeat: true })), ${every});
    setTimeout(() => {
      clearInterval(holding);
      list.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, code: "ArrowDown" }));
    }, 1500);`],
      [`plays while a volume slider sets its value on their card, every ${every}ms`, `const card = document.createElement("div");
    window.place.before(card);
    const slider = Object.assign(document.createElement("input"), { type: "range" });
    card.append(window.place, slider);
    slider.addEventListener("input", () => { card.style.setProperty("--volume", slider.value); });
    const dragging = setInterval(() => {
      slider.value = Number(slider.value) + 1;
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    }, ${every});
    setTimeout(() => clearInterval(dragging), 1500);`],
      [`plays while the page draws it again for a mouse over it, every ${every}ms`, `const { paint } = window;
    let shown = "a";
    window.paint = (canvas, which) => paint(canvas, shown = which);
    const canvas = document.querySelector("canvas");
    canvas.addEventListener("pointermove", () => paint(canvas, shown));
    const hovering = setInterval(() => canvas.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1 })), ${every});
    setTimeout(() => clearInterval(hovering), 1500);`],
    ]),
  ]) for (const [ms, turns] of [[67, 10], [125, 12]]) test(`a canvas that ${how}, a picture each ${ms}ms`, () => play(act, ms, turns));
  test("the whole page changing colour", () => passes(() => { window.place.innerHTML = window.svg("a"); }, () => {
    document.body.style.background = "#111";
    window.place.innerHTML = window.svg("b");
  }));
  test("an app whose own ground changes colour, with its drawing", () => passes(() => {
    window.place.innerHTML = window.svg("a");
    document.querySelector("main").style.cssText = "background: #fff; min-height: 100vh";
  }, () => {
    document.querySelector("main").style.background = "#111";
    window.place.innerHTML = window.svg("b");
  }));
  test("another page inside an app's own frame", () => passes(() => {
    window.place.append(window.image("a"));
    document.body.insertAdjacentHTML("afterbegin", `<nav><a href="#x" aria-current="page">Trips</a> <a href="#y">Stays</a></nav>`);
  }, async () => {
    const next = await window.loaded("b");
    const [trips, stays] = document.querySelectorAll("nav a");
    trips.removeAttribute("aria-current");
    stays.setAttribute("aria-current", "page");
    document.querySelector("h1").textContent = "Stays";
    for (const [index, line] of document.querySelectorAll("p").entries()) line.textContent = `Another place to stay, ${index}`;
    window.place.replaceChildren(next);
  }));
  test("a drawing whose own part blinks", () => passes(() => {
    window.place.innerHTML = `<style>@keyframes blink { 50% { opacity: 0 } } .dot { animation: blink 400ms steps(1) infinite }</style><svg viewBox="0 0 160 160"><rect width="160" height="160" fill="#1d4ed8"/><circle class="dot" cx="80" cy="80" r="60" fill="#facc15"/></svg>`;
  }, () => window.after(1600)));
  const [blink, bob] = ["blink 400ms steps(1) infinite", "bob 800ms linear infinite"];
  const [blinks, bobs] = [`<animate attributeName="opacity" values="1;0" calcMode="discrete" dur="400ms" repeatCount="indefinite"/>`, `<animateTransform attributeName="transform" type="translate" values="0 0;0 3;0 0" dur="800ms" repeatCount="indefinite"/>`];
  for (const [name, style, inside] of [
    ["CSS, the blink first", `${blink}, ${bob}`, ""],
    ["CSS, the bob first", `${bob}, ${blink}`, ""],
    ["SVG's own animations, the blink first", "none", blinks + bobs],
    ["SVG's own animations, the bob first", "none", bobs + blinks],
  ]) test(`a drawing whose own part blinks and bobs by ${name}`, () => passes(`window.place.innerHTML = ${JSON.stringify(`<style>@keyframes blink { 50% { opacity: 0 } } @keyframes bob { 50% { transform: translateY(3px) } } .dot { animation: ${style} }</style><svg viewBox="0 0 160 160"><rect width="160" height="160" fill="#1d4ed8"/><circle class="dot" cx="80" cy="80" r="60" fill="#facc15">${inside}</circle></svg>`)}`, () => window.after(1600)));
  test("a photo arriving over a drawing whose own grey part pulses", () => passes(() => {
    window.place.innerHTML = `<style>@keyframes pulse { 50% { opacity: 0 } } .bar { animation: pulse 400ms steps(1) infinite }</style><svg viewBox="0 0 160 160"><rect width="160" height="160" fill="#eee"/><rect class="bar" x="20" y="20" width="120" height="60" fill="#ddd"/></svg>`;
  }, async () => {
    const next = window.image("b");
    await next.decode();
    window.place.replaceChildren(next);
  }));
  for (const [part, wide] of [["a quarter", 60], ["a third", 80], ["half", 120]]) test(`a pale band ${part} of the chart wide that moves along it`, () => passes(`window.place.innerHTML = '<style>#place, #place > canvas { width: 240px; height: 240px }</style><canvas width="240" height="240"></canvas>';
    window.band = (x) => {
      const context = document.querySelector("canvas").getContext("2d");
      context.clearRect(0, 0, 240, 240);
      context.fillStyle = "rgb(29 78 216 / 30%)";
      context.fillRect(x, 0, ${wide}, 240);
    };
    window.band(0);`, `window.band(240 - ${wide})`));
  test("a drawing whose scenery fades", () => passes(() => {
    window.place.innerHTML = `<svg viewBox="0 0 160 160"><rect width="160" height="160" fill="#1d4ed8" style="transition: fill 200ms"/><circle cx="80" cy="80" r="40" fill="#facc15"/></svg>`;
  }, () => { document.querySelector("rect").style.fill = "#b91c1c"; }));
  test("a canvas that changes slowly", () => passes(() => { window.place.append(window.paint(document.createElement("canvas"), "a")); }, async () => {
    const [canvas, first, next] = [document.querySelector("canvas"), window.paint(document.createElement("canvas"), "a"), window.paint(document.createElement("canvas"), "b")];
    const context = canvas.getContext("2d");
    for (let step = 1; step <= 40; step++) {
      context.globalAlpha = 1;
      context.drawImage(first, 0, 0);
      context.globalAlpha = step / 40;
      context.drawImage(next, 0, 0);
      await window.frames(1);
    }
  }));
  test("drawings that change places in a list", () => passes(() => { window.place.innerHTML = window.svg("a") + window.svg("b"); }, () => { window.place.innerHTML = window.svg("b") + window.svg("a"); }));
  test("a picture on a card that is picked", () => passes(() => {
    window.place.innerHTML = `<label><input type="radio" style="position: absolute">${window.svg("a")}</label>`;
  }, () => {
    document.querySelector("input").click();
    document.querySelector("#place svg").outerHTML = window.svg("b");
  }));
  test("a picture behind something solid that takes no pointer", () => passes(() => {
    window.place.append(window.image("a"));
    document.body.insertAdjacentHTML("beforeend", `<div style="position: fixed; inset: 0; background: #fff; pointer-events: none"></div>`);
  }, () => { document.querySelector("img").src = window.url("b"); }));
  test("a picture shown for as long as a long press lasts", () => passes(() => { window.place.append(window.image("a")); }, async () => {
    const image = document.querySelector("img");
    image.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
    image.src = window.url("b");
    await window.after(1000);
    image.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
    image.src = window.url("a");
  }));
  test("a picture that goes back at once", () => passes(() => { window.place.append(window.image("a")); }, async () => {
    document.querySelector("img").src = window.url("b");
    await window.after(250);
    document.querySelector("img").src = window.url("a");
  }));
  test("a canvas drawn as a long press begins, and back when it ends", () => passes(() => {
    const canvas = window.paint(document.createElement("canvas"), "a");
    canvas.addEventListener("pointerdown", () => window.paint(canvas, "b"));
    canvas.addEventListener("pointerup", () => window.paint(canvas, "a"));
    window.place.append(canvas);
  }, async () => {
    const canvas = document.querySelector("canvas");
    canvas.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
    await window.after(1000);
    canvas.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
  }));
  for (const [name, frames] of [["three frames", 3], ["a quarter of a second", 15]]) test(`a square a script slides over a canvas in ${name}`, () => passes(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 240;
    window.place.style.cssText = "width: 240px; height: 240px";
    window.place.append(canvas);
    window.slide = (x) => {
      const context = canvas.getContext("2d");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, 240, 240);
      for (let part = 0; part < 25; part++) {
        context.fillStyle = part % 2 ? "#b91c1c" : "#1d4ed8";
        context.fillRect(20 + x + (part % 5) * 20, 70 + Math.floor(part / 5) * 20, 20, 20);
      }
    };
    window.slide(0);
  }, `(async () => {
    for (let step = 1; step <= ${frames}; step++) {
      window.slide(60 * (1 - (1 - step / ${frames}) ** (${frames} > 3 ? 3 : 1)));
      await window.frames(1);
    }
  })()`));
  const ring = `<svg viewBox="0 0 160 160" fill="none" stroke-width="5"><circle cx="80" cy="80" r="60" stroke="#f4f4f5"/><circle class="arc" cx="80" cy="80" r="60" stroke="#18181b" opacity="OPACITY"/></svg>`;
  const arc = (from, to) => passes(`window.place.innerHTML = ${JSON.stringify(ring.replace("OPACITY", from))}`, `document.querySelector(".arc").setAttribute("opacity", "${to}")`);
  test("a timer's arc that comes at once over its ring", () => arc(0, 1));
  test("a timer's arc that goes at once from its ring", () => arc(1, 0));
  const band = (page, colour) => passes(`document.body.style.background = "${page}";
    window.place.innerHTML = '<svg viewBox="0 0 160 160"><rect class="band" x="0" width="40" height="160" fill="${colour}"/>' + [10, 50, 90, 130].map((x, at) => '<rect x="' + x + '" y="' + (20 + 25 * at) + '" width="20" height="' + (140 - 25 * at) + '" fill="#2563eb"/>').join("") + '</svg>'`,
  () => { document.querySelector(".band").setAttribute("x", "80"); });
  test("the pale band behind a chart's bar", () => band("#fff", "#f5f5f5"));
  test("the band behind a chart's bar on a dark page", () => band("#0a0a0a", "#404040"));
  for (const [kind, highlight, move] of [
    ["an SVG", `<svg viewBox="0 0 160 160"><rect class="band" width="40" height="160" fill="#f5f5f5"/></svg>`, `document.querySelector(".band").setAttribute("x", "80")`],
    ["a canvas", `<canvas id="over" width="160" height="160"></canvas>`, "window.band(80)"],
  ]) for (const [chart, wide] of [["a white chart", 20], ["a chart its bars mostly fill", 38]]) test(`a pale band on ${kind} laid over ${chart}`, () => passes(`window.place.className = "stack";
    window.place.innerHTML = ${JSON.stringify(`<canvas id="chart" width="160" height="160"></canvas>${highlight}`)};
    const chart = document.getElementById("chart").getContext("2d");
    chart.fillStyle = "#fff";
    chart.fillRect(0, 0, 160, 160);
    chart.fillStyle = "#2563eb";
    [10, 50, 90, 130].forEach((x, at) => chart.fillRect(x + 10 - ${wide / 2}, 20 + 25 * at * ${wide === 20 ? 1 : 0}, ${wide}, 140));
    window.band = (x) => {
      const over = document.getElementById("over").getContext("2d");
      over.clearRect(0, 0, 160, 160);
      over.fillStyle = "#f5f5f5";
      over.fillRect(x, 0, 40, 160);
    };
    if (document.getElementById("over")) window.band(0);`, move));
  test("a grey figure drawn from a symbol, then the photo", () => passes(`window.loaded("b").then((photo) => { window.photo = photo; window.place.innerHTML = ${JSON.stringify('<svg viewBox="0 0 160 160"><symbol id="who" viewBox="0 0 160 160"><circle cx="80" cy="50" r="30"/><path d="M20 150a60 60 0 0 1 120 0z"/></symbol><use href="#who" width="160" height="160" fill="#d4d4d8"/></svg>')}; })`, () => { window.place.replaceChildren(window.photo); }));
  test("a preview painted small, then its photo", () => passes(async () => {
    const photo = await window.loaded("b");
    const [small, canvas] = [document.createElement("canvas"), document.createElement("canvas")];
    small.width = small.height = 12;
    small.getContext("2d").drawImage(photo, 0, 0, 12, 12);
    canvas.width = canvas.height = 160;
    canvas.getContext("2d").drawImage(small, 0, 0, 160, 160);
    window.place.append(canvas);
    window.photo = photo;
  }, () => { window.place.replaceChildren(window.photo); }));
  test("another spelling of a drawing's own colours", () => passes(() => {
    window.place.innerHTML = `<svg viewBox="0 0 160 160"><defs><linearGradient id="one"><stop stop-color="#fff"/><stop offset="1" stop-color="#1d4ed8"/></linearGradient></defs><rect width="160" height="160" fill="url(#one)"/></svg>`;
  }, () => {
    window.place.innerHTML = `<svg viewBox="0 0 160 160"><defs><linearGradient id="two"><stop offset="0" stop-color="white"/><stop offset="100%" stop-color="#1d4fd8"/></linearGradient></defs><rect width="160" height="160" fill="url(#two)"/></svg>`;
  }));
  test("a wide border around a big picture", () => passes(() => {
    window.place.style.cssText = "width: 800px; height: 800px";
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 800;
    canvas.getContext("2d").drawImage(window.paint(document.createElement("canvas"), "a"), 0, 0, 800, 800);
    window.place.append(canvas);
  }, () => {
    const context = document.querySelector("canvas").getContext("2d");
    context.strokeStyle = "#fff";
    context.lineWidth = 8;
    context.strokeRect(4, 4, 792, 792);
  }));
  test("another page beside links that stay, when a link was followed", () => passes(() => {
    window.place.append(window.image("a"));
    document.body.insertAdjacentHTML("afterbegin", `<div>${Array.from({ length: 8 }, (_, index) => `<a href="#/${index}">Link ${index}</a> `).join("")}</div>`);
  }, async () => {
    const next = await window.loaded("b");
    document.querySelector("a:last-child").click();
    document.querySelector("h1").textContent = "Stays";
    window.place.replaceChildren(next);
  }));
  test("reduced motion, which leaves the measure out", async () => {
    const results = await watch(() => { window.place.append(window.image("a")); }, () => { document.querySelector("img").src = window.url("b"); }, { reducedMotion: "reduce" });
    for (const [engine, result] of Object.entries(results)) assert.equal("motionHardCuts" in result.measures, false, engine);
  });
});
