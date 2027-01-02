/* global document, Event, history, Image, performance, PointerEvent, requestAnimationFrame, window */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cuts, nightSky, twoLayers, twoTones, watch } from "./feel-hard-cut-page.mjs";

describe("a picture that hard cuts to another fails", () => {
  test("a scene in two greys 60 levels apart that becomes a bright one", () => cuts(twoTones(["rgb(60 60 60)", "rgb(120 120 120)"], ["#1d4ed8", "#facc15"]), () => window.next()));
  test("a bright scene that becomes one in two greys 60 levels apart", () => cuts(twoTones(["#1d4ed8", "#facc15"], ["rgb(60 60 60)", "rgb(120 120 120)"]), () => window.next()));
  test("a night sky with a moon on 3% of it that becomes a bright scene", () => cuts(nightSky(30), () => window.next()));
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

test("a fade that a busy machine holds up with no frames is no cut", async () => {
  // How long the page is held up after the fade's first frame, how many frames then come before it draws the next, and the share of the second picture in each.
  const fast = [0.685, 0.9, 0.97, 0.99, 1];
  for (const [, put] of twoLayers) for (const [held, still, shares] of [[150, 0, fast], [150, 1, fast], [700, 1, fast], [700, 1, [0.6, 0.68, 0.9, 1]], [700, 0, [0.7, 0.75, 0.8, 1]], [1300, 1, [0.3, 1]], [1300, 1, [0.3, 0.35, 1]]]) {
    const results = await watch(put, `(async () => {
      for (const [at, share] of ${JSON.stringify(shares)}.entries()) {
        window.mix(1 - share, share);
        await window.frames(1);
        if (at > 0) continue;
        for (const start = performance.now(); performance.now() - start < ${held};);
        await window.frames(${still});
      }
    })()`, { tries: 1 });
    // It passes, or could not be judged: either is right, and a finding is not.
    for (const [engine, result] of Object.entries(results)) assert.notEqual(result.measures.motionHardCuts, 1, `${engine}, ${held}ms and ${still} frames: ${JSON.stringify(result)}`);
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
