import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { commands } from "vitest/browser";
import { findSquirclePaint, type PaintClip } from "@/registry/ouro/check/squircle-paint";
import { SegmentedControl } from "@/registry/ouro/components/ouro/segmented-control/segmented-control";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { forceSquircleFallback } from "./squircle-fallback";

it("records the original fractional thumb negative control before teardown", async () => {
  const state = window as Window & { __ouroPaintCapture?: (clip: PaintClip) => Promise<string> };
  const previous = state.__ouroPaintCapture;
  let count = 0;
  let tracing = false;
  state.__ouroPaintCapture = async (clip) => {
    if (tracing && count === 64) throw new Error("The bounded diagnostic exceeded 64 captures.");
    const png = await commands.squircleCapture(clip);
    if (tracing) console.info("FRACTIONAL_FRAME", JSON.stringify({ index: count++, clip, png }));
    return png;
  };
  const restore = forceSquircleFallback();
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:40px;top:40px;width:302.3125px;--shadow-sm:0 1px 3px #0004";
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(createElement(SegmentedControl, {
      label: "Example", hideLabel: true, fullWidth: true,
      items: [{ value: "one", label: "One" }, { value: "two", label: "Two" }, { value: "three", label: "Three" }],
      value: "two", onValueChange: () => {},
    })));
    const thumb = host.querySelector<HTMLElement>("[data-ouro-segment-thumb]");
    if (!thumb) throw new Error("The diagnostic has no selected thumb.");
    thumb.id = "fractional-thumb";
    expect(thumb.getBoundingClientRect().width).toBeCloseTo(99.4375, 2);
    expect((await findSquirclePaint()).map((issue) => issue.element)).not.toContain("span#fractional-thumb.pointer-events-none.absolute.inset-y-0.5");
    thumb.style.setProperty("clip-path", "none", "important");
    thumb.style.setProperty("overflow", "visible", "important");
    thumb.insertAdjacentHTML("beforeend", '<span style="position:absolute;inset:0;background:#c30"></span>');
    const describe = (element: Element, pseudo?: string) => {
      const style = getComputedStyle(element, pseudo);
      return {
        box: element.getBoundingClientRect().toJSON(),
        style: Object.fromEntries(["border-radius", "clip-path", "overflow", "overflow-clip-margin", "background-color", "box-shadow", "content", "pointer-events", "corner-shape", "--ouro-sq-r", "--ouro-control-r", "--sq-tl"].map((key) => [key, style.getPropertyValue(key)])),
      };
    };
    console.info("FRACTIONAL_STYLES", JSON.stringify({
      thumb: describe(thumb), pseudo: describe(thumb, "::before"),
      child: describe(thumb.lastElementChild!), parent: describe(thumb.parentElement!),
    }));
    tracing = true;
    const findings = await findSquirclePaint();
    console.info("FRACTIONAL_FINDINGS", JSON.stringify(findings));
    expect(findings.map((issue) => issue.element)).toContain("span#fractional-thumb.pointer-events-none.absolute.inset-y-0.5");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    restore();
    if (previous) state.__ouroPaintCapture = previous;
    else delete state.__ouroPaintCapture;
  }
}, 30_000);
