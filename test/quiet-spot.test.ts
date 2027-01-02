import { afterEach, expect, it } from "vitest";
import { quietPoint } from "@/registry/ouro/e2e/screen-reader/quiet-spot";

let surface: HTMLDivElement | undefined;

function cover() {
  surface = document.body.appendChild(document.createElement("div"));
  Object.assign(surface.style, { position: "fixed", inset: "0", zIndex: "2147483647" });
  return surface;
}

afterEach(() => surface?.remove());

it("finds the background of a full-window screen without pressing its control", () => {
  const root = cover();
  root.tabIndex = -1;
  root.focus();
  const button = root.appendChild(document.createElement("button"));
  Object.assign(button.style, { position: "absolute", inset: "0 auto auto 0", width: "44px", height: "44px" });
  const point = quietPoint();
  expect(point).not.toBeNull();
  expect(document.elementFromPoint(point!.x, point!.y)).toBe(root);
});

it("refuses a label or an ancestor click action covering the window", () => {
  const root = cover();
  root.tabIndex = -1;
  const label = root.appendChild(document.createElement("label"));
  Object.assign(label.style, { position: "absolute", inset: "0" });
  expect(quietPoint()).toBeNull();
  label.remove();
  root.onclick = () => {};
  expect(quietPoint()).toBeNull();
});

it("refuses a programmatically focusable control covering the window", () => {
  const root = cover();
  root.tabIndex = -1;
  root.dataset.ouroControl = "test-window";
  expect(quietPoint()).toBeNull();
});

it("refuses a modal or its dismissing backdrop as a browser-focus point", () => {
  const root = cover();
  root.setAttribute("role", "dialog");
  expect(quietPoint()).toBeNull();
  root.removeAttribute("role");
  root.dataset.slot = "sheet-backdrop";
  expect(quietPoint()).toBeNull();
});
