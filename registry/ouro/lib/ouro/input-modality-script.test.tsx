import { createElement } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it } from "vitest";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { Link } from "@/registry/ouro/components/ouro/link/link";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import { inputModalityScript } from "@/registry/ouro/lib/ouro/input-modality-script";

let frame: HTMLIFrameElement | undefined;
let root: Root | undefined;
let observer: MutationObserver | undefined;

afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  root = undefined;
  observer?.disconnect();
  observer = undefined;
  frame?.remove();
  frame = undefined;
});

const ring = (element: Element) => {
  const style = element.ownerDocument.defaultView!.getComputedStyle(element);
  return style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0;
};

it("shows keyboard focus from server markup before hydration, keeps it through hydration, and leaves startup focus quiet", async () => {
  const tree = createElement(
    "main",
    null,
    createElement(Button, { autoFocus: true, children: "Startup" }),
    createElement(Button, null, "Save"),
    createElement(Link, { href: "#field", children: "Name" }),
    createElement(TextField, { label: "Name", id: "field" }),
    createElement(Composer, { label: "Message", onSend: () => {} }),
  );
  const markup = renderToString(tree);
  const css = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]).map((rule) => rule.cssText).join("\n");
  const html = `<!doctype html><html><head><style>${css}</style><script>${inputModalityScript().replaceAll("</", "<\\/")}</script></head><body><div id="root">${markup}</div></body></html>`;
  frame = document.createElement("iframe");
  frame.srcdoc = html;
  const loaded = new Promise<void>((resolve) => frame!.addEventListener("load", () => resolve(), { once: true }));
  document.body.append(frame);
  await loaded;

  const view = frame.contentWindow! as Window & typeof globalThis;
  const doc = view.document;
  const container = doc.querySelector("#root")!;
  const [startup, save, link] = [...container.querySelectorAll("button, a")] as HTMLElement[];
  const input = container.querySelector("input")!;
  const field = input.closest("[data-ouro-input-group]")!;
  const composerFrame = container.querySelector<HTMLElement>("[data-ouro-composer-frame]")!;
  const composerInput = composerFrame.querySelector("textarea")!;
  const mutations: MutationRecord[] = [];
  observer = new MutationObserver((records) => mutations.push(...records));
  observer.observe(doc.documentElement, { attributes: true, subtree: true });

  expect(doc.documentElement.hasAttribute("data-ouro-input-seen")).toBe(false);
  startup!.focus();
  expect(doc.activeElement).toBe(startup);
  expect(ring(startup!)).toBe(false);
  doc.dispatchEvent(new view.KeyboardEvent("keydown", { key: "Shift", bubbles: true }));
  doc.dispatchEvent(new view.KeyboardEvent("keydown", { key: "a", bubbles: true }));
  expect(doc.documentElement.hasAttribute("data-ouro-input-seen")).toBe(false);
  expect(observer.takeRecords()).toEqual([]);

  view.focus();
  await pressTab();
  expect(doc.activeElement).toBe(save);
  expect(doc.documentElement.hasAttribute("data-ouro-input-seen")).toBe(true);
  expect(ring(save!)).toBe(true);
  const firstWrite = [...mutations.splice(0), ...observer.takeRecords()];
  expect(firstWrite.map(({ target, attributeName }) => [target, attributeName])).toEqual([
    [doc.documentElement, "data-ouro-input-seen"],
  ]);

  await pressTab();
  expect(doc.activeElement).toBe(link);
  expect(ring(link!)).toBe(true);

  await pressTab();
  expect(doc.activeElement).toBe(input);
  expect(ring(field)).toBe(true);

  composerInput.focus();
  expect(ring(composerInput)).toBe(true);
  expect(ring(composerFrame)).toBe(false);
  input.focus();
  const runtimeRoot = hydrateRoot(container, tree);
  root = runtimeRoot;
  await act(async () => {});
  expect(doc.activeElement).toBe(input);
  expect(ring(field)).toBe(true);
  expect(container.querySelector("[data-ouro-pressed-focus], [data-ouro-pressed-within]")).toBeNull();
  const laterWrites = [...mutations.splice(0), ...observer.takeRecords()].filter(
    ({ target, attributeName }) => target === doc.documentElement && attributeName === "data-ouro-input-seen",
  );
  expect(laterWrites).toEqual([]);
});

it("keeps pointer focus quiet after a key before the runtime loads, then hands tracking to the runtime", async () => {
  const tree = createElement(TextField, { label: "Name" });
  const css = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]).map((rule) => rule.cssText).join("\n");
  frame = document.createElement("iframe");
  frame.srcdoc = `<!doctype html><html><head><style>${css}</style><script>${inputModalityScript()}</script></head><body>${renderToString(tree)}</body></html>`;
  const loaded = new Promise<void>((resolve) => frame!.addEventListener("load", () => resolve(), { once: true }));
  document.body.append(frame);
  await loaded;

  const view = frame.contentWindow! as Window & typeof globalThis;
  const doc = view.document;
  const input = doc.querySelector("input")!;
  const field = input.closest("[data-ouro-input-group]")!;
  doc.dispatchEvent(new view.KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  input.focus();
  expect(ring(field)).toBe(true);

  doc.dispatchEvent(new view.PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
  expect(ring(field)).toBe(false);

  const runtime = doc.createElement("script");
  runtime.type = "module";
  runtime.src = new URL("./last-input.ts", import.meta.url).href;
  const runtimeLoaded = new Promise<void>((resolve, reject) => {
    runtime.addEventListener("load", () => resolve(), { once: true });
    runtime.addEventListener("error", () => reject(new Error("Could not load input tracker")), { once: true });
  });
  doc.head.append(runtime);
  await runtimeLoaded;
  doc.dispatchEvent(new view.KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  expect(ring(field)).toBe(true);
  doc.dispatchEvent(new view.PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
  expect(ring(field)).toBe(false);
  expect(input.hasAttribute("data-ouro-pressed-focus")).toBe(true);
});
