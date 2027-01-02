import { useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { commands } from "vitest/browser";
import { OuroScreen } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

it("sends a real touch on the screen button as a pointer press", async () => {
  const tree: ComposedNode = { id: "save", component: "Screen.Button", props: { label: "Save", size: "sm" }, children: [] };
  const onEvent = vi.fn(() => tree);
  const host = document.createElement("div");
  host.style.padding = "40px";
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<OuroScreen catalog={screenCatalog()} tree={tree} onEvent={onEvent} onProblems={() => {}} />));
    expect(matchMedia("(pointer: coarse)").matches).toBe(true);
    await commands.tap('[data-ouro-screen-node="save"]');
    await expect.poll(() => onEvent.mock.calls.length).toBe(1);
    expect(onEvent).toHaveBeenCalledWith({ id: "save", event: "press", origin: "pointer" });
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("draws down a pad in a sheet without putting the sheet away, and keeps the line once a drag on the handle does", async () => {
  const node = (id: string, component: string, props: ComposedNode["props"], children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
  const open = node("draw", "Screen.Button", { label: "Draw your own" });
  const sheet = node("sheet", "Screen.Sheet", { title: "Draw a reaction", height: "full" }, [node("drawing", "Screen.DrawingPad", { label: "Draw a reaction" })]);
  const shut = node("root", "Stack", {}, [open]);
  const held = node("root", "Stack", {}, [open, sheet]);
  const told: string[] = [];
  const catalog = screenCatalog();
  function App() {
    const [tree, setTree] = useState(held);
    return <OuroScreen catalog={catalog} tree={tree} onProblems={() => {}} onEvent={({ id, event }) => {
      told.push(`${id} ${event}`);
      const next = event === "close" ? shut : held;
      setTree(next);
      return next;
    }} />;
  }
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
  const paper = () => document.querySelector<HTMLCanvasElement>("canvas")!;
  const settled = () => expect.poll(() => dialog()?.getAnimations({ subtree: true }).length).toBe(0);
  try {
    await act(async () => root.render(<App />));
    await settled();
    const box = paper().getBoundingClientRect();
    await commands.touchDrag({ from: [box.left + box.width / 2, box.top + 10], to: [box.left + box.width / 2, box.bottom - 10], steps: 12, durationMs: 200 });
    await expect.poll(() => paper().getAttribute("aria-label")).toBe("1 line");
    await settled();
    expect(told).toEqual([]);

    const { left, top, width } = dialog()!.getBoundingClientRect();
    const x = left + width / 2;
    await commands.touchStep({ type: "touchStart", x, y: top + 12 });
    for (const y of [30, 120, 240, 360, 480, 600]) await commands.touchStep({ type: "touchMove", x, y: top + y });
    await commands.touchStep({ type: "touchEnd" });
    await expect.poll(() => told).toEqual(["sheet close"]);
    await expect.poll(dialog).toBe(null);
    await commands.tap('[data-ouro-screen-node="draw"]');
    await settled();
    expect(paper().getAttribute("aria-label")).toBe("1 line");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
