import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { findSquirclePaint, type PaintClip } from "@/registry/ouro/check/squircle-paint";
import { Avatar } from "@/registry/ouro/components/ouro/avatar/avatar";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { forceSquircleFallback } from "./squircle-fallback";

const state = window as unknown as { __ouroPaintCapture?: (clip: PaintClip) => Promise<string>; __ouroCheckRef?: number };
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

it("keeps the 112px avatar's notch from showing paint between its box and its squircle corner", async () => {
  host = document.createElement("div");
  host.style.cssText = "position:fixed;left:40px;top:40px";
  document.body.append(host);
  const root = createRoot(host);
  const restore = forceSquircleFallback();
  try {
    await act(async () => root.render(createElement(Avatar, { name: "Ana Lind", size: "3xl", presence: "away", presenceLabel: "Away" })));
    const fill = getComputedStyle(host.querySelector<HTMLElement>("[data-ouro-avatar-surface]")!);
    expect(fill.maskImage).toContain("radial-gradient");
    expect(await findSquirclePaint()).toEqual([]);
  } finally {
    try {
      await act(async () => root.unmount());
    } finally {
      restore();
    }
  }
}, 120_000);
