/* global addEventListener, document, Event, KeyboardEvent, queueMicrotask, window */
import { describe, test } from "node:test";
import { closeTones, cuts, twoLayers } from "./feel-hard-cut-page.mjs";

describe("a picture that hard cuts to another fails", () => {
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
    window.place.innerHTML = `<style>svg g { display: none } ${["a", "b", "c"].map((which) => `[data-step=${which}] .${which} { display: inline }`).join(" ")}</style>
      <svg viewBox="0 0 160 160">${["a", "b", "c"].map((which) => `<g class="${which}">${window.svg(which).replace(/<\/?svg[^>]*>/g, "")}</g>`).join("")}</svg>`;
    addEventListener("keydown", () => { card.dataset.step = window.turns.shift(); });
  }, async () => {
    const shows = (which) => {
      const shown = [...window.place.querySelectorAll("g")].filter((group) => window.getComputedStyle(group).display !== "none").map((group) => group.getAttribute("class"));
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
      window.scene([191, 219, 254], [134, 239, 172], 0.75 + frame / 80);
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
  for (const [kind, put] of twoLayers) for (const [how, one, other] of [["dims before the cut", 0.5, 0], ["cuts to another at half strength", 0, 0.5]]) {
    test(`a ${kind} that ${how}, then shows it in full`, () => cuts(put, `(async () => {
      window.mix(${one}, ${other});
      await window.frames(2);
      window.mix(0, 1);
    })()`));
  }
  test("a square of one colour that becomes a disc of about its size", () => cuts(() => {
    window.place.innerHTML = `<svg viewBox="0 0 160 160"><rect x="20" y="20" width="100" height="100" fill="#b91c1c"/></svg>`;
  }, () => { document.querySelector("rect").outerHTML = `<circle cx="90" cy="90" r="56" fill="#b91c1c"/>`; }));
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
