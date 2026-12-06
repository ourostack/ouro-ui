import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { restingLayers } from "../feel/checks/layers.ts";
import { sliced } from "./slice.ts";
import { cleanupStories, closeOverlay, openOverlay, overlayOpeners, renderStory, selectedStories, settle } from "./stories.tsx";
import type { Opener, StoryEntry } from "./stories.tsx";

// Ouro Feel's resting-layer check (MC-16): once a story settles, closed and with each overlay open, no element keeps a compositing
// layer it asked for (feel/checks/layers.ts). It reads 0 in every story, with no list of known findings.

/**
 * The kind of a trigger a component repeats, one per row or photo (a reorder handle's menu, a thumbnail's lightbox): its control,
 * part and popup. Each opens the same overlay in the same state, so one of them is opened. Null for any other trigger, such as a
 * Button the app passed in, which may open anything.
 */
function repeatedKind({ trigger }: Opener): string | null {
  const control = trigger?.getAttribute("data-ouro-control");
  const part = trigger?.getAttribute("data-ouro-part");
  if (!trigger || !control || !part || trigger.hasAttribute("data-ouro")) return null;
  return `${control}|${part}|${trigger.getAttribute("aria-haspopup") ?? ""}`;
}

async function layersOf({ id, Story, parameters }: StoryEntry): Promise<string[]> {
  const host = await renderStory(Story);
  await settle();
  const problems = restingLayers().map((layer) => `closed: ${layer.reason} on ${layer.element}`);
  const opened = new Set<string>();
  for (const opener of overlayOpeners(id, host, parameters)) {
    const kind = repeatedKind(opener);
    if (kind !== null && opened.has(kind)) continue;
    if (kind !== null) opened.add(kind);
    await openOverlay(opener);
    problems.push(...restingLayers().map((layer) => `"${opener.name}" open: ${layer.reason} on ${layer.element}`));
    await closeOverlay();
  }
  return problems;
}

describe("resting layers in every story", () => {
  beforeEach(async () => {
    await page.viewport(1280, 800);
  });
  afterEach(cleanupStories);

  it.each(sliced(selectedStories, "feel: resting layers"))("$id holds no compositing layer once it settles", async (entry) => {
    expect((await layersOf(entry)).join("\n")).toBe("");
  });
});

describe("resting layers prove they can fail", () => {
  afterEach(() => {
    document.body.replaceChildren();
    document.getElementById("feel-layers-sheet")?.remove();
  });

  function mount(html: string): HTMLElement {
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    return host;
  }

  it("reads 0 on a page that moves with plain transforms and asks for no layer", () => {
    mount(`<div style="transform:translate(4px,4px) scale(1.02)">Card</div><div style="translate:4px 0;opacity:0.5">Faded</div><div style="will-change:auto">Plain</div>`);
    expect(restingLayers()).toEqual([]);
  });

  it("finds will-change left on at rest", () => {
    mount(`<div style="will-change:transform">Card</div>`);
    expect(restingLayers().map((layer) => layer.reason)).toEqual(["will-change: transform"]);
  });

  it("finds translateZ(0) inline and from a stylesheet, the transform-gpu hack", () => {
    const style = document.createElement("style");
    style.id = "feel-layers-sheet";
    style.textContent = ".gpu { transform: translateZ(0); } @media (min-width: 1px) { .nested { & .inner { transform: translate3d(0, 0, 0); } } }";
    document.head.append(style);
    mount(`<div style="transform:translateZ(0)">Inline</div><div class="gpu">Sheet</div><div class="nested"><div class="inner">Nested</div></div>`);
    expect(restingLayers().map((layer) => layer.reason.replace(/\(.*\)/, "()"))).toEqual(["transform: translateZ()", "transform: translateZ()", "transform: translate3d()"]);
  });

  it("finds a backface-visibility hack outside a 3D scene, and leaves a card flip's faces alone", () => {
    mount(`<div style="backface-visibility:hidden">Hack</div><div style="transform-style:preserve-3d"><div style="backface-visibility:hidden">Face</div></div>`);
    expect(restingLayers().map((layer) => layer.reason)).toEqual(["backface-visibility: hidden"]);
  });

  it("leaves out an element that is moving now, and one that is not drawn", async () => {
    const host = mount(`<div id="moving" style="will-change:transform">Moving</div><div style="display:none;will-change:transform">Hidden</div>`);
    const animation = host.querySelector("#moving")!.animate([{ transform: "none" }, { transform: "translateX(10px)" }], { duration: 10_000 });
    try {
      expect(restingLayers()).toEqual([]);
    } finally {
      animation.cancel();
    }
    expect(restingLayers().map((layer) => layer.reason)).toEqual(["will-change: transform"]);
  });
});
