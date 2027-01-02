import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { OuroScreen } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { quietPoint } from "@/registry/ouro/e2e/screen-reader/quiet-spot";

let surface: HTMLDivElement | undefined;
let drawing: Root | undefined;

function cover() {
  surface = document.body.appendChild(document.createElement("div"));
  Object.assign(surface.style, { position: "fixed", inset: "0", zIndex: "2147483647" });
  return surface;
}

afterEach(async () => {
  const root = drawing;
  if (root) await act(async () => root.unmount());
  drawing = undefined;
  surface?.remove();
});

it("finds the native sheet's background after dismissal without pressing its opener", async () => {
  const host = cover();
  host.id = "storybook-root";
  host.style.zIndex = "0";
  const base: ComposedNode = {
    id: "recipe", component: "Screen.Page", props: { title: "Recipe" },
    children: [{ id: "open", component: "Screen.Button", props: { label: "Edit recipe" }, children: [] }],
  };
  const opened: ComposedNode = {
    ...base, children: [...base.children, { id: "edit", component: "Screen.Sheet", props: { title: "Edit recipe" }, children: [] }],
  };
  const onEvent = vi.fn(() => base);
  const root = drawing = createRoot(host);
  await act(async () => root.render(createElement(OuroScreen, {
    catalog: screenCatalog(), tree: opened, onEvent,
    onProblems: (problems) => { throw new Error(JSON.stringify(problems)); },
  })));
  await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }));
  await expect.poll(() => document.querySelectorAll('[data-ouro="sheet-backdrop"]').length).toBe(0);
  const point = quietPoint();
  expect(point, `body click handler: ${document.body.onclick?.toString()}`).not.toBeNull();
  const hit = document.elementFromPoint(point!.x, point!.y)!;
  expect(hit.closest("button")).toBeNull();
  hit.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(onEvent).toHaveBeenCalledTimes(1);
});

it("refuses a real React click action inside the Storybook root", async () => {
  const host = cover();
  host.id = "storybook-root";
  const root = drawing = createRoot(host);
  await act(async () => root.render(createElement("div", { onClick: vi.fn(), style: { position: "absolute", inset: "0" } })));
  expect(quietPoint()).toBeNull();
});

it("refuses a nonempty click handler on the page body", () => {
  cover();
  const previous = document.body.onclick;
  const action = vi.fn();
  document.body.onclick = () => action();
  try {
    expect(quietPoint()).toBeNull();
  } finally {
    document.body.onclick = previous;
  }
});

it("refuses a nonempty click handler on the hit Storybook root", () => {
  const root = cover();
  root.id = "storybook-root";
  const action = vi.fn();
  root.onclick = () => action();
  expect(quietPoint()).toBeNull();
});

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
