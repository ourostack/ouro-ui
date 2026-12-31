/* global document, PointerEvent, window */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { closeTones, nightSky, passes, twoLayers, twoTones, watch } from "./feel-hard-cut-page.mjs";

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
  for (const [kind, put] of twoLayers) for (const [curve, ease] of [["exponential", "1 - 2 ** (-10 * part)"], ["quintic", "1 - (1 - part) ** 5"]]) {
    test(`a ${kind} whose old picture fades out while the new one fades in over it, on a fast ${curve} curve`, () => passes(put, `(async () => {
      for (let frame = 1; frame <= 6; frame++) {
        const part = frame / 6;
        const share = part === 1 ? 1 : ${ease};
        window.mix(1 - share, share);
        await window.frames(1);
      }
    })()`));
  }
  test("a night scene whose light comes up evenly after a cut, which looks like a fade", () => passes(() => {
    const context = window.place.appendChild(Object.assign(document.createElement("canvas"), { width: 160, height: 160 })).getContext("2d");
    window.light = (share) => {
      for (const [colour, top] of [[[191, 219, 254], 0], [[134, 239, 100], 80]]) {
        context.fillStyle = `rgb(${colour.map((value) => Math.round(value * share)).join(" ")})`;
        context.fillRect(0, top, 160, 80);
      }
    };
    window.light(0.35);
  }, async () => {
    for (let frame = 0; frame <= 6; frame++) {
      window.light(0.7 + frame / 20);
      await window.frames(1);
    }
  }));
  test("a pale drawing over a dark strip between the points looked at behind it", () => passes(() => {
    window.place.innerHTML = `<style>#place, #place > svg { width: 340px; height: 340px }</style><div style="position: absolute; top: 62px; width: 340px; height: 102px; background: #111"></div><svg viewBox="0 0 340 340" style="position: absolute; inset: 0"><path d="M20 65H160V160H20z" fill="#fff"/></svg>`;
  }, () => { document.querySelector("path").setAttribute("d", "M150 160H320L240 65z"); }));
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
  // A gap in the measure, not a wish: a picture within 48 levels of its main tone is taken for a blank place, before the cut or after it.
  const [bright, vivid] = [["#1d4ed8", "#facc15"], ["#b91c1c", "#86efac"]];
  test("a flat colour that becomes another", () => passes(twoTones(["#1d4ed8", "#1d4ed8"], ["#b91c1c", "#b91c1c"]), () => window.next()));
  test("a pale scene that becomes a bright one", () => passes(twoTones(["rgb(224 242 254)", "rgb(220 252 231)"], bright), () => window.next()));
  test("a dark scene that becomes a bright one", () => passes(twoTones(["rgb(15 23 42)", "rgb(51 65 85)"], vivid), () => window.next()));
  test("a bright scene that becomes a dark one", () => passes(twoTones(bright, ["rgb(15 23 42)", "rgb(51 65 85)"]), () => window.next()));
  test("a night sky with a moon on 1% of it that becomes a bright scene", () => passes(nightSky(15), () => window.next()));
  test("a scene in two greys 40 levels apart that becomes a bright one", () => passes(twoTones(["rgb(60 60 60)", "rgb(100 100 100)"], bright), () => window.next()));
  test("reduced motion, which leaves the measure out", async () => {
    const results = await watch(() => { window.place.append(window.image("a")); }, () => { document.querySelector("img").src = window.url("b"); }, { reducedMotion: "reduce" });
    for (const [engine, result] of Object.entries(results)) assert.equal("motionHardCuts" in result.measures, false, engine);
  });
});
