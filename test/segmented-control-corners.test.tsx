import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { findSquirclePaint, type PaintClip } from "@/registry/ouro/check/squircle-paint";
import { SegmentedControl } from "@/registry/ouro/components/ouro/segmented-control/segmented-control";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { forceSquircleFallback } from "./squircle-fallback";

const state = window as unknown as { __ouroPaintCapture?: (clip: PaintClip) => Promise<string>; __ouroCheckRef?: number };
const paintTimeout = 30_000;
let host: HTMLDivElement;

beforeAll(() => {
  state.__ouroPaintCapture = (clip) => commands.squircleCapture(clip);
});

afterEach(() => {
  host?.remove();
});

afterAll(() => {
  delete state.__ouroPaintCapture;
  delete state.__ouroCheckRef;
});

function render(): HTMLDivElement {
  host = document.createElement("div");
  host.style.cssText = "position:fixed;left:40px;top:40px";
  document.body.append(host);
  return host;
}

it.each([
  ["native, one", false, "one"],
  ["native, two", false, "two"],
  ["fallback, one", true, "one"],
  ["fallback, two", true, "two"],
] as const)(
  "keeps a selected segment and its shadow inside the track's corners: %s",
  async (_mode, fallback, value) => {
    const host = render();
    host.style.setProperty("--radius", "20px");
    host.style.setProperty("--shadow-sm", "0 4px 8px rgba(0,0,0,.4)");
    const root = createRoot(host);
    const restore = fallback ? forceSquircleFallback() : () => {};
    try {
      const select = (selected: string) => act(async () => root.render(createElement(SegmentedControl, {
        label: "View",
        items: [{ value: "one", label: "One" }, { value: "two", label: "Two" }],
        value: selected,
        onValueChange: () => {},
      })));
      if (value === "two") await select("one");
      await select(value);
      const track = host.querySelector<HTMLElement>('[role="radiogroup"]')!;
      track.id = "segment-track";
      const thumb = host.querySelector<HTMLElement>("[data-ouro-segment-thumb]")!;
      const radius = (element: HTMLElement) => {
        const style = getComputedStyle(element);
        return parseFloat(style.getPropertyValue("--sq-tl")) || parseFloat(style.borderTopLeftRadius);
      };
      expect(radius(thumb)).toBeCloseTo(radius(track) - 2);
      const shadow = getComputedStyle(thumb, "::before");
      expect(shadow.content).not.toBe("none");
      expect(shadow.boxShadow).not.toBe("none");
      expect(shadow.position).toBe("absolute");
      expect(shadow.top).toBe("0px");
      expect(shadow.borderTopLeftRadius).toBe(getComputedStyle(thumb).borderTopLeftRadius);
      expect((await findSquirclePaint()).map((issue) => issue.element)).not.toContain("div#segment-track.relative.isolate.m-0");
    } finally {
      try {
        await act(async () => root.unmount());
      } finally {
        restore();
      }
    }
  },
  paintTimeout,
);

it.each([
  ["a clipped thumb", false],
  ["a square child", true],
] as const)("checks a fractional-width segment with %s", async (_description, leaking) => {
  const restore = forceSquircleFallback();
  const host = render();
  host.style.width = "302.3125px";
  host.style.setProperty("--shadow-sm", "0 1px 3px #0004");
  const root = createRoot(host);
  try {
    await act(async () => root.render(createElement(SegmentedControl, {
      label: "Example",
      hideLabel: true,
      fullWidth: true,
      items: [{ value: "one", label: "One" }, { value: "two", label: "Two" }, { value: "three", label: "Three" }],
      value: "two",
      onValueChange: () => {},
    })));
    const thumb = host.querySelector<HTMLElement>("[data-ouro-segment-thumb]")!;
    thumb.id = "fractional-thumb";
    expect(thumb.getBoundingClientRect().width).toBeCloseTo(99.4375, 2);
    if (leaking) {
      thumb.style.setProperty("clip-path", "none", "important");
      thumb.style.setProperty("overflow", "visible", "important");
      thumb.insertAdjacentHTML("beforeend", '<span style="position:absolute;inset:0;background:#c30"></span>');
    }
    const issues = (await findSquirclePaint()).map((issue) => issue.element);
    if (leaking) expect(issues).toContain("span#fractional-thumb.pointer-events-none.absolute.inset-y-0.5");
    else expect(issues).not.toContain("span#fractional-thumb.pointer-events-none.absolute.inset-y-0.5");
  } finally {
    try {
      await act(async () => root.unmount());
    } finally {
      restore();
    }
  }
}, paintTimeout);
