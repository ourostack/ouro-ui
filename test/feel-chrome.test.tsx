import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createRoot, type Root } from "react-dom/client";
import { Badge } from "../registry/ouro/components/ouro/badge/badge";
import { Button } from "../registry/ouro/components/ouro/button/button";
import { PaneHeader } from "../registry/ouro/components/ouro/pane-header/pane-header";
import { TextField } from "../registry/ouro/components/ouro/text-field/text-field";
import { Toolbar } from "../registry/ouro/components/ouro/toolbar/toolbar";
import { tokenPx } from "../feel/probe/chrome/common";
import { ChromeFixture } from "../feel/fixture/chrome-fixtures";
import { chromeChecks, measureChrome } from "../feel/probe/chrome/index.ts";
import { trimTakesEffect } from "../feel/probe/chrome/text-off-center.ts";
import { resetLabelFrames, sampleLabelFrame } from "../feel/probe/chrome/label-grouping.ts";
import { chromeFindings } from "../feel/probe/probe.ts";
import { act } from "../registry/ouro/lib/ouro/testing/act";
import { sliced } from "./slice.ts";
import { cleanupStories, openPopup, overlayOpeners, pressOpener, renderStory, selectedStories, settle, story, type Opener } from "./stories.tsx";

const waitOptions = { timeout: 10_000, interval: 20 };

function readingPanes(scope: ParentNode, pagePanes: ReadonlySet<HTMLElement> = new Set()): HTMLElement[] {
  const elements = [...(scope instanceof HTMLElement ? [scope] : []), ...scope.querySelectorAll<HTMLElement>("*")];
  if (scope instanceof HTMLElement) {
    for (let parent = scope.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      if (!pagePanes.has(parent)) elements.push(parent);
    }
  }
  return elements.filter((element) =>
    /^(auto|scroll|overlay)$/.test(getComputedStyle(element).overflowY) && element.scrollHeight > element.clientHeight,
  );
}

// A scroll starts no stories' own animations, so only its own frame has to land; the full settle() ran three times per pane.
async function scrollSettled(): Promise<void> {
  await new Promise((resolve) => requestAnimationFrame(resolve));
  // A scroll can start finite transitions (a sticky header's colours); the check reads their final colours, so they end now
  // instead of in real time, as an opened popup's do.
  for (const animation of document.getAnimations()) {
    if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
  }
  await vi.waitFor(() => {
    const running = document.getAnimations().some((animation) =>
      Number.isFinite(animation.effect?.getComputedTiming().endTime) && (animation.playState === "running" || animation.pending),
    );
    if (running) throw new Error("an animation is still running after the scroll");
  }, waitOptions);
}

async function sweepReadingChrome(scope: ParentNode, capture: (fraction: number) => void, pagePanes?: ReadonlySet<HTMLElement>): Promise<void> {
  const panes = readingPanes(scope, pagePanes);
  const positions = panes.map((pane) => pane.scrollTop);
  let restored = false;
  try {
    for (const fraction of panes.length > 0 ? [0, 0.5, 1] : [0]) {
      for (const pane of panes) pane.scrollTop = fraction * (pane.scrollHeight - pane.clientHeight);
      if (panes.length > 0) await scrollSettled();
      capture(fraction);
    }
  } finally {
    panes.forEach((pane, index) => {
      if (pane.scrollTop !== positions[index]!) {
        pane.scrollTop = positions[index]!;
        restored = true;
      }
    });
  }
  if (restored) await scrollSettled();
}

async function closeReadingOverlay(popup: HTMLElement): Promise<void> {
  await userEvent.keyboard("{Escape}");
  // Closed is the state the library exposes (no data-open on the popup), not unmounting: a Select keeps its portal mounted.
  await vi.waitFor(() => {
    if (openPopup() || popup.hasAttribute("data-open")) throw new Error("the overlay has not finished closing");
  }, waitOptions);
  finishPortalTransitions(popup.closest<HTMLElement>('[data-ouro$="-portal"]') ?? popup);
  await vi.waitFor(() => {
    const exiting = popup.isConnected && popup.getAnimations({ subtree: true }).some((animation) =>
      Number.isFinite(animation.effect?.getComputedTiming().endTime) && (animation.playState === "running" || animation.pending),
    );
    if (exiting) throw new Error("the overlay is still animating out");
  }, waitOptions);
}

async function finishOverlayTransitions(popup: HTMLElement): Promise<void> {
  const portal = popup.closest<HTMLElement>('[data-ouro$="-portal"]') ?? popup;
  await vi.waitFor(() => {
    if (portal.matches("[data-starting-style]") || portal.querySelector("[data-starting-style]")) {
      throw new Error("the overlay still has its starting style");
    }
  }, waitOptions);
  // getAnimations() flushes style, so the transitions the cleared starting style began exist now: finishing them here takes
  // no frames, which a large painted popup (Lightbox's images) stretched to 0.1-0.9 s each on a CI runner.
  // This check reads settled geometry, not animation frames. Finish only the popup's CSS transitions;
  // A popup with reading panes still waits for other animations before the snapshot.
  finishPortalTransitions(portal);
}

function finishPortalTransitions(portal: HTMLElement): void {
  for (const animation of portal.getAnimations({ subtree: true })) {
    if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
  }
}

async function openReadingOverlay(opener: Opener): Promise<HTMLElement> {
  const popup = await pressOpener(opener);
  await finishOverlayTransitions(popup);
  const portal = popup.closest<HTMLElement>('[data-ouro$="-portal"]') ?? popup;
  // The chrome is read at the popup's final geometry, so its finite animations end now instead of in real time; what an
  // animation's end adds (a reading pane) lands within two frames.
  finishPortalTransitions(portal);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  return popup;
}

// Snapshot the same reading-pane geometry as stop(), including sibling and portal chrome.
describe.each([390, 1280])("Ouro Feel reading panes at %i px", (width) => {
  afterEach(cleanupStories);

  it.each(sliced(selectedStories, "feel: chrome"))("$id keeps chrome within budget and clear of readable content", async ({ id, Story, parameters }) => {
    await page.viewport(width, 800);
    const host = await renderStory(Story);
    await settle();
    const findings: string[] = [];
    const pagePanes = new Set(readingPanes(document));
    async function check(state: string, scope: ParentNode): Promise<void> {
      await sweepReadingChrome(scope, (fraction) => {
        for (const finding of chromeFindings(scope === document ? undefined : readingPanes(scope, pagePanes))) findings.push(`${state} scroll=${fraction}: ${JSON.stringify(finding)}`);
      }, pagePanes);
    }
    await check("closed", document);
    // A trigger a component repeats, one per row or event (its own part, not a control the app passed), opens the same overlay,
    // with the same chrome, as the first of its kind, as the gesture and origin sweeps take it.
    const kinds = new Set<string>();
    const openers = overlayOpeners(id, host, parameters).filter(({ trigger }) => {
      const part = trigger?.hasAttribute("data-ouro") === false && trigger.getAttribute("data-ouro-part");
      if (!part) return true;
      const kind = `${trigger!.closest("[data-ouro]")?.getAttribute("data-ouro")}|${trigger!.getAttribute("aria-haspopup")}|${trigger!.getAttribute("data-ouro-control")}|${part}`;
      if (kinds.has(kind)) return false;
      kinds.add(kind);
      return true;
    });
    for (const [index, opener] of openers.entries()) {
      const popup = await openReadingOverlay(opener);
      await check(`open ${opener.name}`, popup);
      // The final popup is unmounted by cleanupStories; only another opener needs it closed first.
      if (index < openers.length - 1) await closeReadingOverlay(popup);
    }
    expect(findings.join("\n")).toBe("");
  });
});

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

async function fixture(name: string) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<ChromeFixture name={name} />));
  return host;
}

beforeEach(async () => {
  await page.viewport(1280, 800);
});

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
  await cleanupStories();
});

describe("chrome check fixtures", () => {
  it("opens and closes the same Select twice after its portal is retained", async () => {
    const host = await renderStory(story("Select/Groups"));
    await settle();
    const opener = overlayOpeners("Select/Groups", host)[0]!;
    let portal: HTMLElement | null = null;
    for (let index = 0; index < 2; index++) {
      const popup = await openReadingOverlay(opener);
      portal = popup.closest<HTMLElement>('[data-ouro="select-portal"]');
      expect(portal).not.toBeNull();
      await closeReadingOverlay(popup);
      expect(openPopup()).toBeNull();
      expect(opener.trigger?.getAttribute("aria-expanded")).toBe("false");
      expect(popup.querySelector("[data-open]")).toBeNull();
    }
    expect(portal!.isConnected).toBe(true);
  });

  it("reads a scroll's own colour transitions at their final colours instead of waiting them out", async () => {
    const host = document.createElement("div");
    host.innerHTML = `<div id="pane" style="height:60px;overflow-y:auto"><div id="bar" style="position:sticky;top:0;height:10px;background:rgb(255,0,0);transition:background-color 60s linear"></div><div style="height:400px"></div></div>`;
    document.body.append(host);
    hosts.push(host);
    const pane = host.querySelector<HTMLElement>("#pane")!;
    const bar = host.querySelector<HTMLElement>("#bar")!;
    pane.addEventListener("scroll", () => { bar.style.backgroundColor = pane.scrollTop > 0 ? "rgb(0,0,255)" : "rgb(255,0,0)"; });
    const seen: string[] = [];
    const started = performance.now();
    await sweepReadingChrome(host, () => seen.push(getComputedStyle(bar).backgroundColor));
    expect(seen).toEqual(["rgb(255, 0, 0)", "rgb(0, 0, 255)", "rgb(0, 0, 255)"]);
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it("finishes the popup's transitions at their final geometry without changing the page's", async () => {
    const host = document.createElement("div");
    host.innerHTML = `<div data-ouro="fixture-portal"><div role="dialog" style="width:100px;height:40px;transform:translateX(0px);transition:transform 60s linear"></div></div>
      <div id="outside" style="width:100px;height:40px;transform:translateX(0px);transition:transform 60s linear"></div>`;
    document.body.append(host);
    hosts.push(host);
    const popup = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const outside = host.querySelector<HTMLElement>("#outside")!;
    const original = popup.getBoundingClientRect().left;
    void popup.offsetWidth;
    popup.style.transform = "translateX(80px)";
    outside.style.transform = "translateX(80px)";
    await finishOverlayTransitions(popup);
    expect(popup.getBoundingClientRect().left).toBeCloseTo(original + 80, 1);
    expect(popup.getAnimations().filter((animation) => animation.playState === "running")).toHaveLength(0);
    expect(outside.getAnimations().some((animation) => animation.playState === "running")).toBe(true);
    outside.getAnimations().forEach((animation) => animation.cancel());
  });

  it("waits for a popup animation that adds a reading pane", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const opener: Opener = {
      name: "animated popup",
      open: async () => {
        host.innerHTML = '<div role="menu" data-open></div>';
        const popup = host.firstElementChild as HTMLElement;
        const animation = popup.animate([{ opacity: 0 }, { opacity: 1 }], 300);
        animation.onfinish = () => {
          popup.innerHTML = '<div style="height:100px;overflow:auto"><div style="height:300px"></div></div>';
        };
      },
    };
    const popup = await openReadingOverlay(opener);
    expect(readingPanes(popup)).toHaveLength(1);
  });

  it("gives the Reorderable story one menu opener per row, each a menu the story test checks", async () => {
    await page.viewport(390, 800);
    const host = await renderStory(story("Reorderable/ScrollsInPlace"));
    await settle();
    const openers = overlayOpeners("Reorderable/ScrollsInPlace", host);
    expect(openers).toHaveLength(10);
    const popup = await openReadingOverlay(openers[0]!);
    expect(popup.matches('[role="menu"][data-open]')).toBe(true);
  });

  it("sweeps the page and only the open popup's panes at every position, restoring their scroll", async () => {
    const host = document.createElement("div");
    host.innerHTML = `<div id="page-pane" style="height:100px;overflow:auto"><div style="height:300px"></div></div>
      <div id="popup" role="dialog" style="height:100px;overflow:auto"><div style="height:300px"></div></div>
      <div id="empty-popup" role="menu"></div>`;
    document.body.append(host);
    hosts.push(host);
    const pagePane = host.querySelector<HTMLElement>("#page-pane")!;
    const popup = host.querySelector<HTMLElement>("#popup")!;
    const empty = host.querySelector<HTMLElement>("#empty-popup")!;
    pagePane.scrollTop = 30;
    popup.scrollTop = 40;
    const positions: number[][] = [];
    await sweepReadingChrome(host, (fraction) => positions.push([fraction, pagePane.scrollTop, popup.scrollTop]));
    expect(positions).toEqual([[0, 0, 0], [0.5, 100, 100], [1, 200, 200]]);
    expect([pagePane.scrollTop, popup.scrollTop]).toEqual([30, 40]);
    positions.length = 0;
    await sweepReadingChrome(popup, (fraction) => positions.push([fraction, pagePane.scrollTop, popup.scrollTop]));
    expect(positions).toEqual([[0, 30, 0], [0.5, 30, 100], [1, 30, 200]]);
    expect([pagePane.scrollTop, popup.scrollTop]).toEqual([30, 40]);
    positions.length = 0;
    await sweepReadingChrome(empty, (fraction) => positions.push([fraction, pagePane.scrollTop, popup.scrollTop]));
    expect(positions).toEqual([[0, 30, 40]]);
  });

  it("matches the reading snapshot in a full probe report with sibling chrome", async () => {
    const host = document.createElement("div");
    host.innerHTML = `<div style="position:relative">
      <div id="reading-pane" style="width:300px;height:200px;overflow:auto"><p style="height:400px;margin:0">Readable text</p></div>
      <div style="position:absolute;top:0;width:180px;height:20px;background:white">Toolbar</div>
      </div>`;
    document.body.append(host);
    hosts.push(host);
    const snapshot = chromeFindings();
    expect(snapshot.some((finding) => finding.measure === "chromeOcclusion")).toBe(true);
    const feel = window.ouroFeel!;
    feel.watch({ case: "snapshot", scroller: host.querySelector("#reading-pane")!, rows: "p" });
    const report = feel.stop(true);
    expect(report.chrome).toEqual(snapshot);
    expect(report.measures.chromeOcclusion).toBe(snapshot.filter((finding) => finding.measure === "chromeOcclusion").length);
    expect(report.evidence).toBeDefined();
    expect(report.measures.agentPresence).toBeTypeOf("number");
  });

  it("lets reachable text scroll under floating glass but reports text that cannot clear it", () => {
    const host = document.createElement("div");
    host.innerHTML = `<div style="position:relative">
      <div id="glass-pane" style="width:300px;height:200px;overflow:auto">
        <div style="height:140px"></div><p style="margin:0;line-height:20px">Reachable reading</p><div id="tail" style="height:240px"></div>
      </div>
      <div style="position:absolute;left:8px;top:130px;width:284px;height:50px;background:rgba(255,255,255,.9);backdrop-filter:blur(12px)">Navigation</div>
      </div>`;
    document.body.append(host);
    hosts.push(host);
    const pane = host.querySelector<HTMLElement>("#glass-pane")!;
    expect(chromeFindings([pane]).filter((finding) => finding.measure === "chromeOcclusion")).toEqual([]);
    host.querySelector<HTMLElement>("#tail")!.style.height = "41px";
    expect(chromeFindings([pane]).some((finding) => finding.measure === "chromeOcclusion")).toBe(true);
  });

  it("does not move a glass-covered reading line into another chrome surface", () => {
    const host = document.createElement("div");
    host.innerHTML = `<div style="position:relative;width:300px">
      <div id="trapped-pane" style="height:200px;overflow:auto">
        <div style="height:110px"></div><p style="margin:0;font-size:30px;line-height:30px">Reading line</p><div style="height:860px"></div>
      </div>
      <div style="position:absolute;top:0;width:300px;height:80px;background:white">Header</div>
      <div style="position:absolute;top:100px;width:300px;height:50px;background:rgba(255,255,255,.9);backdrop-filter:blur(12px)">Navigation</div>
      </div>`;
    document.body.append(host);
    hosts.push(host);
    const pane = host.querySelector<HTMLElement>("#trapped-pane")!;
    expect(chromeFindings([pane]).some((finding) => finding.measure === "chromeOcclusion")).toBe(true);
  });

  it("measures only selected popup panes while retaining chrome outside them", async () => {
    const host = document.createElement("div");
    host.innerHTML = `<div style="position:relative">
      <div id="page-pane" style="width:300px;height:200px;overflow:auto"><p style="height:400px;margin:0">Page</p></div>
      <div style="position:absolute;top:0;width:180px;height:20px;background:white">Page toolbar</div>
      </div>
      <div style="position:relative">
      <div id="popup-pane" role="dialog" style="width:300px;height:200px;overflow:auto"><p style="height:400px;margin:0">Popup</p></div>
      <div style="position:absolute;top:0;width:180px;height:20px;background:white">Popup toolbar</div>
      </div>`;
    document.body.append(host);
    hosts.push(host);
    const popup = host.querySelector<HTMLElement>("#popup-pane")!;
    const all = chromeFindings();
    const scoped = chromeFindings([popup]);
    expect(scoped.length).toBeGreaterThan(0);
    expect(all.length).toBeGreaterThan(scoped.length);
    expect(all).toEqual(expect.arrayContaining(scoped));
    expect(chromeFindings([])).toEqual([]);
  });

  it("finds popup wrapper panes and panes added after the sweep starts", async () => {
    const host = document.createElement("div");
    host.innerHTML = `<div id="wrapper" style="height:100px;overflow:auto"><div id="popup" role="dialog">
      <div id="initial" style="height:100px;overflow:auto"><div style="height:300px"></div></div>
      <div style="height:300px"></div></div></div>`;
    document.body.append(host);
    hosts.push(host);
    const wrapper = host.querySelector<HTMLElement>("#wrapper")!;
    const popup = host.querySelector<HTMLElement>("#popup")!;
    const initial = host.querySelector<HTMLElement>("#initial")!;
    const observed: HTMLElement[][] = [];
    await sweepReadingChrome(popup, () => {
      observed.push(readingPanes(popup));
      if (observed.length === 1) {
        const added = document.createElement("div");
        added.style.cssText = "height:100px;overflow:auto";
        added.innerHTML = '<div style="height:300px"></div>';
        popup.append(added);
      }
    });
    expect(observed[0]).toEqual(expect.arrayContaining([wrapper, initial]));
    expect(observed[0]).toHaveLength(2);
    expect(observed[1]).toHaveLength(3);
    expect(readingPanes(popup, new Set([wrapper]))).not.toContain(wrapper);
  });

  it.each([
    ["paneEdgeMismatch", "pane-edge-high"],
    ["paneEdgeMismatch", "pane-corner-square"],
    ["paneEdgeMismatch", "pane-unexplained-allow"],
    ["nestedSurface", "nested-card"],
    ["nestedSurface", "nested-filled"],
    ["nestedSurface", "nested-divider"],
    ["nestedSurface", "nested-band"],
    ["labelGrouping", "label-next-to-icon"],
    ["labelGrouping", "label-same-component-other-icon"],
    ["elevationMismatch", "elevation-sibling-flat"],
    ["elevationMismatch", "elevation-nested"],
    ["textOffCenter", "text-high"],
    ["textOffCenter", "text-low"],
    ["labelGrouping", "label-outside-active-item"],
    ["agentPresence", "agent-with-presence"],
    ["agentPresence", "agent-heavy-backing"],
    ["opaqueScrollShelf", "shelf-opaque-cliff"],
    ["opaqueScrollShelf", "shelf-pushed-floating-pills"],
    ["opaqueScrollShelf", "shelf-unexplained-allow"],
    ["opaqueScrollShelf", "shelf-bottom-cliff"],
    ["opaqueScrollShelf", "veil-composer-backing"],
    ["opaqueScrollShelf", "veil-sticky-strip"],
    ["opaqueScrollShelf", "veil-fade-bottom"],
    ["opaqueScrollShelf", "veil-fade-top"],
    ["ghostAvatarGutter", "ghost-gutter-avatarless"],
    ["floatingPlaneTangent", "floating-composer-tangent"],
    ["floatingPlaneTangent", "floating-composer-asymmetric"],
    ["floatingPlaneTangent", "floating-composer-incoming-only-tangent"],
  ] as const)("%s identifies %s", async (measure, fixtureName) => {
    await fixture(fixtureName);
    expect(chromeChecks[measure]().length).toBeGreaterThan(0);
  });

  it("tells a ghost avatar gutter apart from an avatar-bearing list and catches floating composer edge tangents and asymmetry", async () => {
    await fixture("ghost-gutter-avatarless");
    const ghost = chromeChecks.ghostAvatarGutter();
    expect(ghost).toHaveLength(1);
    expect(ghost[0]!.measurements).toMatchObject({ gutterWidthPx: 32, visibleAvatars: 0, asymmetryPx: 40 });
    await act(async () => roots.pop()!.unmount());
    hosts.pop()!.remove();

    await fixture("floating-composer-tangent");
    const tangent = chromeChecks.floatingPlaneTangent();
    expect(tangent).toHaveLength(1);
    expect(tangent[0]!.measurements).toMatchObject({ leftOverhangPx: 0, rightOverhangPx: 0, tangentOrWider: 1, asymmetric: 0 });
    await act(async () => roots.pop()!.unmount());
    hosts.pop()!.remove();

    await fixture("floating-composer-asymmetric");
    const asymmetric = chromeChecks.floatingPlaneTangent();
    expect(asymmetric).toHaveLength(1);
    expect(asymmetric[0]!.measurements).toMatchObject({ leftOverhangPx: 32, rightOverhangPx: 12, asymmetryPx: 20, tangentOrWider: 0, asymmetric: 1 });
    await act(async () => roots.pop()!.unmount());
    hosts.pop()!.remove();

    await fixture("floating-composer-incoming-only-tangent");
    const columnTangent = chromeChecks.floatingPlaneTangent();
    expect(columnTangent).toHaveLength(1);
    expect(columnTangent[0]!.measurements).toMatchObject({ leftOverhangPx: 16, rightOverhangPx: 0, asymmetryPx: 16, columnEdge: 1, tangentOrWider: 1, asymmetric: 1 });
    await act(async () => roots.pop()!.unmount());
    hosts.pop()!.remove();
  });

  it("tells a bottom shelf, a solid backing over content and a fade over content apart", async () => {
    for (const [name, expected] of [
      ["shelf-bottom-cliff", { opaqueShelf: 1, bottomEdge: 1 }],
      ["veil-composer-backing", { opaqueVeil: 1, fadeVeil: 0, backsControl: 1, bottomEdge: 1 }],
      ["veil-sticky-strip", { opaqueVeil: 1, fadeVeil: 0, backsControl: 0, bottomEdge: 0 }],
      ["veil-fade-bottom", { opaqueVeil: 0, fadeVeil: 1, bottomEdge: 1 }],
      ["veil-fade-top", { opaqueVeil: 0, fadeVeil: 1, bottomEdge: 0 }],
    ] as const) {
      await fixture(name);
      const findings = chromeChecks.opaqueScrollShelf();
      expect(findings, name).toHaveLength(1);
      expect(findings[0]!.measurements, name).toMatchObject(expected);
      await act(async () => roots.pop()!.unmount());
      hosts.pop()!.remove();
    }
  });

  it("reports zero for every clean chrome fixture", async () => {
    for (const [measure, fixtureName] of [
      ["paneEdgeMismatch", "pane-clean"],
      ["paneEdgeMismatch", "pane-allowed"],
      ["paneEdgeMismatch", "pane-grid-corner"],
      ["paneEdgeMismatch", "pane-table-cells"],
      ["nestedSurface", "nested-clean"],
      ["labelGrouping", "label-selected-icon-pair"],
      ["labelGrouping", "label-inside-active-item"],
      ["elevationMismatch", "elevation-clean"],
      ["textOffCenter", "text-clean"],
      ["agentPresence", "agent-clean"],
      ["opaqueScrollShelf", "shelf-bordered-toolbar"],
      ["opaqueScrollShelf", "shelf-shadowed-bar"],
      ["opaqueScrollShelf", "shelf-glass-blur"],
      ["opaqueScrollShelf", "shelf-mask-fade"],
      ["opaqueScrollShelf", "shelf-floating-over-scrollport"],
      ["opaqueScrollShelf", "shelf-allowed"],
      ["opaqueScrollShelf", "shelf-bottom-bordered"],
      ["opaqueScrollShelf", "veil-floating-card"],
      ["opaqueScrollShelf", "veil-glass-bar"],
      ["opaqueScrollShelf", "veil-allowed"],
      ["ghostAvatarGutter", "ghost-gutter-clean-pair"],
      ["ghostAvatarGutter", "ghost-gutter-with-avatars"],
      ["ghostAvatarGutter", "ghost-gutter-allowed"],
      ["floatingPlaneTangent", "floating-composer-clean"],
      ["floatingPlaneTangent", "floating-composer-incoming-only-clean"],
      ["floatingPlaneTangent", "floating-composer-allowed"],
    ] as const) {
      await fixture(fixtureName);
      expect(chromeChecks[measure]()).toEqual([]);
      const root = roots.pop()!;
      await act(async () => root.unmount());
      hosts.pop()!.remove();
    }
  });

  it("resolves the surface radius when the app never emits --radius-ouro-sm on :root", () => {
    const root = document.documentElement;
    root.style.setProperty("--radius", "10px");
    root.style.setProperty("--radius-ouro-sm", "initial");
    try {
      expect(tokenPx("--radius-ouro-sm")).toBeCloseTo(6, 1);
    } finally {
      root.style.removeProperty("--radius");
      root.style.removeProperty("--radius-ouro-sm");
    }
  });

  it("finds no off-centre text in an untrimmed text field", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(
      <div style={{ font: "14px system-ui" }}>
        <TextField label="Search" hideLabel size="sm" defaultValue="Search" />
        <TextField label="Name" hideLabel defaultValue="Ari" />
      </div>,
    ));
    expect(chromeChecks.textOffCenter()).toEqual([]);
  });

  it("finds no off-centre text in static, button or link badges", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(
      <div style={{ font: "12px system-ui" }}>
        <Badge tone="success" variant="soft">Accepted</Badge>
        <Badge onClick={() => {}}>Filter</Badge>
        <Badge href="/tags/vegan">Vegan</Badge>
      </div>,
    ));
    expect(chromeChecks.textOffCenter()).toEqual([]);
  });

  it.skipIf(!CSS.supports("text-box", "trim-both cap alphabetic"))("trusts a text trim only when a sample in that face shrinks to its cap height", () => {
    const host = document.createElement("div");
    host.style.font = "14px/20px system-ui";
    document.body.append(host);
    hosts.push(host);
    const canvas = document.createElement("canvas").getContext("2d")!;
    canvas.font = "14px system-ui";
    const cap = canvas.measureText("H").actualBoundingBoxAscent;
    const style = getComputedStyle(host);
    expect(trimTakesEffect(style, cap)).toBe(true);
    expect(trimTakesEffect(style, cap + 3)).toBe(false);
  });

  it.skipIf(!CSS.supports("text-box", "trim-both cap alphabetic"))("measures a face once, not once per control, so it adds no layout to the frames being timed", () => {
    const host = document.createElement("div");
    host.style.font = "13.5px/19px system-ui";
    document.body.append(host);
    hosts.push(host);
    const cap = 9.7;
    const style = getComputedStyle(host);
    const answer = trimTakesEffect(style, cap);
    const append = vi.spyOn(document.body, "append");
    const rects = vi.spyOn(Element.prototype, "getBoundingClientRect");
    for (let control = 0; control < 50; control += 1) expect(trimTakesEffect(style, cap)).toBe(answer);
    expect(append).not.toHaveBeenCalled();
    expect(rects).not.toHaveBeenCalled();
    host.style.fontSize = "17px";
    trimTakesEffect(getComputedStyle(host), cap);
    expect(append).toHaveBeenCalledTimes(1);
    append.mockRestore();
    rects.mockRestore();
  });

  it("keeps a label that left its item on any frame, though it is back by the last", async () => {
    const host = await fixture("label-inside-active-item");
    const label = host.querySelector<HTMLElement>("#place-name")!;
    resetLabelFrames();
    sampleLabelFrame();
    label.style.position = "relative";
    label.style.left = "40px";
    sampleLabelFrame();
    label.style.left = "0";
    expect(chromeChecks.labelGrouping().length).toBeGreaterThan(0);
    resetLabelFrames();
    expect(chromeChecks.labelGrouping()).toEqual([]);
  });

  it("ignores wrapped text clipped inside an overflow-hidden box of an active item", () => {
    const host = document.createElement("div");
    host.innerHTML =
      `<button type="button" aria-current="true" style="display:flex;align-items:flex-start;width:120px;height:19px;padding:1px 4px;border:0;font:12px/16px system-ui">` +
      `<span style="display:flex;flex-wrap:wrap;align-content:flex-start;height:16px;overflow:hidden">` +
      `<span>Standup platform crew</span><span style="white-space:nowrap;margin-left:4px">8:00 AM</span>` +
      `</span></button>`;
    document.body.append(host);
    hosts.push(host);
    expect(chromeChecks.labelGrouping()).toEqual([]);
  });

  it("ignores a label's wrapped words clipped by an overflow-hidden ancestor above the label", () => {
    const host = document.createElement("div");
    host.innerHTML =
      `<button type="button" aria-current="true" aria-labelledby="clipped-name" style="display:block;width:80px;height:20px;padding:0;border:0;font:12px/16px system-ui">` +
      `<span style="display:block;height:16px;overflow:hidden"><span id="clipped-name">Standup platform crew weekly sync</span></span></button>`;
    document.body.append(host);
    hosts.push(host);
    expect(chromeChecks.labelGrouping()).toEqual([]);
  });

  it("skips chrome findings inside an inert or zero-opacity ancestor", () => {
    const host = document.createElement("div");
    host.innerHTML =
      `<div inert style="opacity:0">` +
      `<a role="link" aria-current="page" style="display:block;width:40px;white-space:nowrap;overflow:visible;font:14px system-ui">A label wider than its own item</a>` +
      `<button type="button" style="height:36px;padding:12px 8px 0;line-height:20px;font:14px/20px system-ui">Send</button>` +
      `</div>`;
    document.body.append(host);
    hosts.push(host);
    expect(chromeChecks.labelGrouping()).toEqual([]);
    expect(chromeChecks.textOffCenter()).toEqual([]);
  });

  it("reports all seven counts and the element-level evidence", async () => {
    await fixture("text-high");
    const report = measureChrome();
    expect(Object.keys(report.measures)).toEqual([
      "paneEdgeMismatch",
      "nestedSurface",
      "labelGrouping",
      "elevationMismatch",
      "textOffCenter",
      "agentPresence",
      "opaqueScrollShelf",
      "ghostAvatarGutter",
      "floatingPlaneTangent",
    ]);
    for (const [name, findings] of Object.entries(report.evidence)) {
      expect(report.measures[name]).toBe(findings.length);
      expect(findings.length).toBeLessThanOrEqual(50);
      for (const entry of findings) {
        expect(entry.element).not.toContain("Continue");
        expect(entry.bounds.width).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("passes Ouro PaneHeader floating/flush and bordered Toolbar while catching a shelf pushing PaneHeader floating", async () => {
    const mount = async (node: Parameters<Root["render"]>[0]) => {
      const host = document.createElement("div");
      document.body.append(host);
      hosts.push(host);
      const root = createRoot(host);
      roots.push(root);
      await act(async () => root.render(node));
      await settle();
    };

    // Clean: PaneHeader floating overlaid directly over a full-bleed scrollport
    await mount(
      <div style={{ position: "relative", width: 420, height: 320, background: "var(--background)" }}>
        <PaneHeader floating title="Design review" actions={<Button size="sm">Share</Button>} className="absolute inset-x-0 top-0 z-10" />
        <div style={{ height: "100%", overflowY: "auto", background: "var(--background)" }}>
          <div style={{ height: 640, padding: "72px 16px 16px" }}>Thread messages</div>
        </div>
      </div>,
    );
    expect(chromeChecks.opaqueScrollShelf()).toEqual([]);

    // Clean: PaneHeader flush scrolled above a scrollport
    await act(async () => roots.pop()!.unmount());
    hosts.pop()!.remove();
    await mount(
      <div style={{ display: "flex", flexDirection: "column", width: 420, height: 320, background: "var(--background)" }}>
        <PaneHeader flush scrolled title="Calendar" actions={<Button size="sm">New event</Button>} />
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", background: "var(--background)" }}>
          <div style={{ height: 640, padding: 16 }}>Event schedule</div>
        </div>
      </div>,
    );
    expect(chromeChecks.opaqueScrollShelf()).toEqual([]);

    // Clean: bordered Toolbar above a scrollport
    await act(async () => roots.pop()!.unmount());
    hosts.pop()!.remove();
    await mount(
      <div style={{ display: "flex", flexDirection: "column", width: 420, height: 320, background: "var(--background)" }}>
        <div style={{ borderBottom: "1px solid var(--border)", background: "var(--background)", padding: "6px 12px" }}>
          <Toolbar label="Formatting" items={[{ label: "Bold", onClick: () => {} }]} />
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", background: "var(--background)" }}>
          <div style={{ height: 640, padding: 16 }}>Document body</div>
        </div>
      </div>,
    );
    expect(chromeChecks.opaqueScrollShelf()).toEqual([]);

    // Fail: 48px opaque shelf above a pane that already has PaneHeader floating
    await act(async () => roots.pop()!.unmount());
    hosts.pop()!.remove();
    await mount(
      <div style={{ display: "flex", flexDirection: "column", width: 420, height: 360, background: "var(--background)" }}>
        <div style={{ height: 48, flexShrink: 0, display: "flex", alignItems: "center", padding: "0 12px", background: "var(--background)" }}>
          <Button size="sm" variant="plain">Sidebar</Button>
        </div>
        <div style={{ position: "relative", flex: 1, minHeight: 0 }}>
          <PaneHeader floating title="Design review" actions={<Button size="sm">Share</Button>} className="absolute inset-x-0 top-0 z-10" />
          <div style={{ height: "100%", overflowY: "auto", background: "var(--background)" }}>
            <div style={{ height: 640, padding: "72px 16px 16px" }}>Thread messages</div>
          </div>
        </div>
      </div>,
    );
    const findings = chromeChecks.opaqueScrollShelf();
    expect(findings).toHaveLength(1);
    expect(findings[0]!.measurements.opaqueShelf).toBe(1);
    expect(findings[0]!.measurements.pushedFloatingPills).toBe(1);
    expect(findings[0]!.measurements.shelfHeight).toBe(48);

    // Clean: unscrolled PaneHeader flush sticky inside its scrollport
    await act(async () => roots.pop()!.unmount());
    hosts.pop()!.remove();
    await mount(
      <div style={{ width: 420, height: 320, overflowY: "auto", background: "var(--background)" }}>
        <PaneHeader flush title="Calendar" className="sticky top-0 z-1" />
        <div style={{ height: 640, padding: 16 }}>Event schedule</div>
      </div>,
    );
    expect(chromeChecks.opaqueScrollShelf()).toEqual([]);

    // Clean: transparent header on a shared container (as in Dialog/Sheet) and contrasting surface tint (as in Sidebar)
    await act(async () => roots.pop()!.unmount());
    hosts.pop()!.remove();
    await mount(
      <div style={{ display: "flex", gap: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", width: 300, height: 300, background: "var(--popover)" }}>
          <div style={{ height: 48, flexShrink: 0, padding: "12px 16px" }}>Dialog title</div>
          <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}><div style={{ height: 600 }}>Body</div></div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", width: 300, height: 300, background: "var(--accent)" }}>
          <div style={{ height: 56, flexShrink: 0, padding: "12px 16px", background: "var(--background)" }}>Workspace</div>
          <div style={{ flex: 1, minHeight: 0, overflowY: "auto", background: "var(--accent)" }}><div style={{ height: 600 }}>Links</div></div>
        </div>
      </div>,
    );
    expect(chromeChecks.opaqueScrollShelf()).toEqual([]);

    // Fail: dark oklch opaque shelf matching the scrollport's dark oklch background
    await act(async () => roots.pop()!.unmount());
    hosts.pop()!.remove();
    await mount(
      <div style={{ display: "flex", flexDirection: "column", width: 360, height: 320, background: "oklch(0.145 0 0)" }}>
        <div style={{ height: 48, flexShrink: 0, padding: "0 12px", background: "oklch(0.145 0 0)", color: "#fff" }}>Dark shelf</div>
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", background: "oklch(0.145 0 0)", color: "#fff" }}>
          <div style={{ height: 600 }}>Dark thread</div>
        </div>
      </div>,
    );
    const darkFindings = chromeChecks.opaqueScrollShelf();
    expect(darkFindings).toHaveLength(1);
    expect(darkFindings[0]!.measurements.opaqueShelf).toBe(1);
  });

  it("keeps the count exact when evidence is capped", () => {
    const host = document.createElement("div");
    for (let index = 0; index < 55; index++) {
      const avatar = document.createElement("span");
      avatar.dataset["ouro"] = "avatar";
      avatar.dataset["shape"] = "agent";
      avatar.dataset["presence"] = "busy";
      host.append(avatar);
    }
    document.body.append(host);
    try {
      const report = measureChrome();
      expect(report.measures.agentPresence).toBe(55);
      expect(report.evidence.agentPresence).toHaveLength(50);
      expect(report.omitted.agentPresence).toBe(5);
    } finally {
      host.remove();
    }
  });
});

describe("chrome tokens before the document has its root element", () => {
  it("adds no probes then, and the first token read adds them once the element exists", async () => {
    vi.resetModules();
    const fresh = await import("../feel/probe/chrome/common");
    document.querySelectorAll("[data-ouro-feel-internal]").forEach((node) => node.remove());
    const root = vi.spyOn(document, "documentElement", "get").mockReturnValue(null as unknown as HTMLElement);
    try {
      expect(() => fresh.prepareChromeTokens()).not.toThrow();
    } finally {
      root.mockRestore();
    }
    expect(document.querySelector("[data-ouro-feel-internal]")).toBeNull();
    expect(fresh.tokenPx("--ouro-size-2")).toBeGreaterThanOrEqual(0);
    expect(document.querySelector("[data-ouro-feel-internal]")).not.toBeNull();
  });
});

describe("chrome checks on Ouro stories", () => {
  it.each(sliced(selectedStories, "feel: chrome craft findings"))("$id has no chrome craft findings", async (entry) => {
    await renderStory(entry.Story);
    await settle();
    const report = measureChrome();
    const findings = Object.entries(report.evidence).flatMap(([name, entries]) => entries.map((item) => `${name}: ${item.element}`));
    expect(findings, JSON.stringify(report.evidence)).toEqual([]);
  });
});
