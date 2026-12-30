/* global addEventListener, document, Event, KeyboardEvent, PointerEvent, setTimeout, window */
import { describe, test } from "node:test";
import { passes } from "./feel-hard-cut-page.mjs";

describe("a picture that changes over time, or at once as it should, passes", () => {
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
});
