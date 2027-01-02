import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { commands } from "vitest/browser";
import { DrawingPad } from "@/registry/ouro/components/ouro/drawing-pad/drawing-pad";
import { Sheet } from "@/registry/ouro/components/ouro/sheet/sheet";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Runs in the `touch` project: Chromium as a 390x844 phone with a coarse pointer, and a real finger.

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(async () => {
  await commands.touchStep({ type: "touchEnd" });
  await act(async () => root?.unmount());
  host?.remove();
  scrollTo(0, 0);
});

async function render(element: ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(element));
}

const paper = () => document.querySelector<HTMLCanvasElement>("canvas")!;
/** A point on the window, as a share of the paper's side. */
const at = (x: number, y: number): [number, number] => {
  const box = paper().getBoundingClientRect();
  return [box.left + box.width * x, box.top + box.height * y];
};

it("draws with a finger and holds the page still", async () => {
  await render(
    <div style={{ padding: "200px 24px 1600px" }}>
      <DrawingPad label="Draw a reaction" />
    </div>,
  );
  await commands.touchDrag({ from: at(0.5, 0.9), to: at(0.5, 0.1), steps: 12, durationMs: 300 });
  await expect.poll(() => paper().getAttribute("aria-label")).toBe("1 line");
  expect(scrollY).toBe(0);
});

it("lets a finger beside the paper scroll the page", async () => {
  await render(
    <div style={{ padding: "200px 24px 1600px" }}>
      <DrawingPad label="Draw a reaction" />
    </div>,
  );
  const actions = document.querySelector("[data-slot=drawing-pad-pens]")!.getBoundingClientRect();
  await commands.touchDrag({ from: [12, actions.top], to: [12, actions.top - 300], steps: 12, durationMs: 300 });
  await expect.poll(() => scrollY).toBeGreaterThan(50);
  expect(paper().getAttribute("aria-label")).toBe("No lines");
});

it("draws down the paper in a sheet without putting the sheet away", async () => {
  const onOpenChange = vi.fn();
  await render(
    <Sheet title="Draw a reaction" snapPoints={[1]} open onOpenChange={onOpenChange}>
      <DrawingPad label="Draw a reaction" fill />
    </Sheet>,
  );
  const sheet = document.querySelector<HTMLElement>("[role=dialog]")!;
  await expect.poll(() => sheet.getAnimations({ subtree: true }).length).toBe(0);
  const top = sheet.getBoundingClientRect().top;
  await commands.touchDrag({ from: at(0.5, 0.1), to: at(0.5, 0.9), steps: 12, durationMs: 200 });
  await expect.poll(() => paper().getAttribute("aria-label")).toBe("1 line");
  await expect.poll(() => sheet.getAnimations().length).toBe(0);
  expect(sheet.getBoundingClientRect().top).toBe(top);
  expect(onOpenChange).not.toHaveBeenCalled();
});
