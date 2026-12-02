import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, page as browserPage, userEvent } from "vitest/browser";
import { findLayoutIssues } from "@/registry/ouro/check/layout-check";
import { findOverlaps } from "@/registry/ouro/check/overlap-check";
import { focusState, markStateTargets, rememberState, restoreState, stateChanges, statePoint, stateScrolled, stateTargetAvailable, stateTargetHovered, walkStates } from "@/registry/ouro/check/state-check";
import { stateGroupCount, verifyStateShares, type StateProof } from "@/registry/ouro/check/state-proof";
import { findThemeIssues } from "@/registry/ouro/check/theme-check";
import { findOffThemeIssues } from "@/registry/ouro/check/token-check";

let host: HTMLDivElement | undefined;
const spacing = document.documentElement.style.getPropertyValue("--spacing");

function render(html: string): HTMLDivElement {
  host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  return host;
}

/** Spaces the letters of #time so its text paints 50px wide in any engine's monospace font. */
function fitTimeTo50(page: HTMLElement): void {
  const time = page.querySelector<HTMLElement>("#time")!;
  const text = document.createRange();
  text.selectNodeContents(time);
  const count = time.textContent!.length;
  time.style.letterSpacing = `${(50 - text.getBoundingClientRect().width) / count}px`;
}

afterEach(() => {
  host?.remove();
  host = undefined;
  if (spacing) document.documentElement.style.setProperty("--spacing", spacing);
  else document.documentElement.style.removeProperty("--spacing");
  (document.activeElement as HTMLElement | null)?.blur();
  window.scrollTo(0, 0);
});

const clearance = () => findOverlaps({ clearance: true, currentOnly: true }).filter((issue) => issue.rule === "clearance");

async function changesOnHover(ref: string, fast = false) {
  await commands.prepareStoryPointer();
  await commands.parkStoryPointer();
  rememberState();
  stateChanges({ capture: true, fast });
  rememberState();
  try {
    const point = statePoint(ref);
    if (!point) throw new Error("The hover target has no reachable point");
    await commands.moveStoryPointer(point);
    return stateChanges({ finish: ref, fast });
  } finally {
    await commands.parkStoryPointer();
    restoreState();
    restoreState();
  }
}

describe("Ouro check clearance", () => {
  it.each([
    ["direct text", "ltr", "A long thread title that must be truncated"],
    ["nested text", "ltr", "<span>A long thread title that must be truncated</span>"],
    ["right-to-left text", "rtl", "<span>A long thread title that must be truncated</span>"],
  ] as const)("judges %s with ellipsis at the painted content edge, not its logical text range", (_name, direction, text) => {
    const page = render(`
      <style>#ellipsized:focus-visible { outline:2px solid blue; outline-offset:-2px }</style>
      <a id="ellipsized" href="#thread" style="display:inline-block;box-sizing:border-box;width:140px;padding:4px;
        overflow:hidden;text-overflow:ellipsis;white-space:nowrap;direction:${direction};font:16px/24px monospace;
        text-decoration:underline">${text}</a>`);
    const link = page.querySelector<HTMLAnchorElement>("#ellipsized")!;
    link.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    const rings = () => clearance().filter((issue) => /focus ring/.test(issue.detail) && issue.element.includes("#ellipsized"));
    expect(link.scrollWidth).toBeGreaterThan(link.clientWidth);
    expect(rings()).toEqual([]);
    link.style.paddingInline = "0";
    expect(rings()).not.toEqual([]);
  });

  it.each([
    ["positioned overflowing text", "position:relative;left:-4px", "A long thread title that must be truncated"],
    ["text that does not overflow", "position:relative;left:-4px", "Short"],
  ] as const)("still reports an inset ring crossed by %s", (_name, style, text) => {
    const page = render(`
      <style>#ringed:focus-visible { outline:2px solid blue; outline-offset:-2px }</style>
      <a id="ringed" href="#thread" style="display:inline-block;box-sizing:border-box;width:140px;padding:4px;
        overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:16px/24px monospace;text-decoration:underline">
        <span id="shifted" style="${style}">${text}</span></a>`);
    page.querySelector<HTMLAnchorElement>("#ringed")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/shifted.*ringed/), detail: expect.stringContaining("focus ring") }),
    ]));
  });

  it("recognizes controls layered over their shared grid-cell button without hiding spills or focus-ring crossings", () => {
    const page = render(`
      <style>#remove-pick:focus-visible { outline:2px solid blue; outline-offset:0 }</style>
      <div style="display:grid;position:relative;width:240px;height:48px">
        <button id="pick-trigger" style="grid-area:1/1;position:relative;border:1px solid #777;background:#333"></button>
        <div id="picks-layer" style="grid-area:1/1;position:relative;pointer-events:none;display:flex;align-items:center;padding:8px">
          <div id="pick-chip" style="display:flex;align-items:center;background:#555;color:white;padding-left:4px">
            <span id="pick-label">Basil</span><button id="remove-pick" style="pointer-events:auto;width:24px;height:24px;padding:0;border:0;background:transparent;color:white">x</button>
          </div>
          <span id="outside-pick" style="position:absolute;left:230px;top:10px;width:80px;color:white">Spill</span>
          <div id="ring-intruder" style="position:absolute;width:6px;height:20px;background:white;visibility:hidden"></div>
        </div>
      </div>`);
    const triggerAnd = (id: string) => clearance().filter((issue) =>
      issue.element.includes("pick-trigger") && issue.element.includes(id),
    );
    expect(triggerAnd("pick-label")).toEqual([]);
    expect(triggerAnd("pick-chip")).toEqual([]);
    expect(triggerAnd("outside-pick")).not.toEqual([]);

    const remove = page.querySelector<HTMLButtonElement>("#remove-pick")!;
    const layer = page.querySelector<HTMLElement>("#picks-layer")!;
    const intruder = page.querySelector<HTMLElement>("#ring-intruder")!;
    const buttonBox = remove.getBoundingClientRect();
    const layerBox = layer.getBoundingClientRect();
    intruder.style.left = `${buttonBox.left - layerBox.left - 3}px`;
    intruder.style.top = `${buttonBox.top - layerBox.top + 2}px`;
    intruder.style.visibility = "visible";
    remove.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    const rings = clearance().filter((issue) => /focus ring/.test(issue.detail) && issue.element.includes("remove-pick"));
    expect(rings.filter((issue) => issue.element.includes("pick-trigger"))).toEqual([]);
    expect(rings.filter((issue) => issue.element.includes("ring-intruder"))).not.toEqual([]);

    intruder.style.visibility = "hidden";
    const frame = page.querySelector<HTMLElement>("#pick-trigger")!.getBoundingClientRect();
    remove.style.transform = `translateY(${frame.top - remove.getBoundingClientRect().top + 1}px)`;
    expect(clearance().filter((issue) => /focus ring/.test(issue.detail) &&
      issue.element.includes("pick-trigger") && issue.element.includes("remove-pick"))).not.toEqual([]);
  });

  it("remeasures a moving clip at each page scroll position", () => {
    const step = Math.max(200, Math.floor(innerHeight * 0.8));
    render(`
      <div id="fixed-label" style="position:fixed;top:0;left:8px;font:20px/24px monospace">First</div>
      <div style="position:absolute;top:${step + 4}px;left:8px;width:180px;height:24px;overflow:hidden">
        <span id="moving-label" style="font:20px/24px monospace">Second</span>
      </div>
      <div style="height:${step * 3}px"></div>`);
    expect(findOverlaps({ clearance: true, maxSteps: 4 })).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/fixed-label.*moving-label|moving-label.*fixed-label/) }),
    ]));
    expect(window.scrollY).toBe(0);
  });

  it("bounds geometry reads when many painted elements share a clip", () => {
    const page = render(`
      <div id="shared-clip" style="position:relative;width:400px;height:400px;overflow:hidden">
        ${Array.from({ length: 40 }, (_, index) =>
          `<span style="position:absolute;left:${(index % 5) * 70}px;top:${Math.floor(index / 5) * 40}px">Text</span>`).join("")}
      </div>`);
    const clip = page.querySelector<HTMLElement>("#shared-clip")!;
    const reads = vi.spyOn(clip, "getBoundingClientRect");
    try {
      clearance();
      expect(reads.mock.calls.length).toBeLessThan(12);
    } finally {
      reads.mockRestore();
    }
  });

  it.each(["fixed", "sticky"])("does not judge a page surface against a %s header it scrolls beneath", async (position) => {
    const page = render(`
      <div id="page-header" style="position:${position};top:0;width:180px;height:30px;background:black;z-index:2"></div>
      <div style="height:1200px"></div>
      <div id="page-content" style="width:180px;height:40px;background:gray"></div>
      <div style="height:1200px"></div>`);
    const content = page.querySelector<HTMLElement>("#page-content")!;
    window.scrollTo({ top: content.getBoundingClientRect().top + window.scrollY - 31, behavior: "instant" });
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    expect(content.getBoundingClientRect().top).toBeCloseTo(31);
    expect(findLayoutIssues({ clearance: true }).filter((issue) =>
      /page-header/.test(issue.element) && /page-content/.test(issue.element),
    )).toEqual([]);
  });

  it("still judges nearby page headers that both stay fixed", () => {
    render(`
      <div id="fixed-first" style="position:fixed;top:0;width:180px;height:30px;background:black"></div>
      <div id="fixed-second" style="position:fixed;top:31px;width:180px;height:30px;background:gray"></div>
      <div style="height:1200px"></div>`);
    expect(findLayoutIssues({ clearance: true })).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: "near-miss", element: expect.stringMatching(/fixed-first.*fixed-second/) }),
      expect.objectContaining({ rule: "clearance", element: expect.stringMatching(/fixed-first.*fixed-second/) }),
    ]));
  });

  it("treats a floating glass toolbar and the scene behind it as separate planes", () => {
    render(`
      <div style="position:relative;width:240px;height:120px">
        <div id="scene-tile" style="position:absolute;left:0;top:0;width:120px;height:32px;background:gray"></div>
        <div style="position:absolute;left:0;top:36px">
          <div id="glass-tools" role="toolbar" style="display:flex;background:rgba(255,255,255,.75);backdrop-filter:blur(8px)">
            <button id="tool" style="width:60px;height:32px;background:black;color:white">Action</button>
          </div>
        </div>
        <div id="ordinary-first" style="position:absolute;left:150px;top:0;width:40px;height:32px;background:gray"></div>
        <div id="ordinary-second" style="position:absolute;left:150px;top:36px;width:40px;height:32px;background:black"></div>
      </div>`);
    const near = findLayoutIssues({ clearance: true }).filter((issue) => issue.rule === "near-miss");
    expect(near.filter((issue) => /scene-tile/.test(issue.element) && /glass-tools|tool/.test(issue.element))).toEqual([]);
    expect(near).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/ordinary-first.*ordinary-second/) }),
    ]));
  });

  it.each([
    ["a static glass toolbar", "position:static;margin-top:4px", "rgba(255,255,255,.75)", "blur(8px)"],
    ["a translucent toolbar without blur", "position:absolute;top:36px", "rgba(255,255,255,.75)", "none"],
    ["a nearly transparent blurred toolbar", "position:absolute;top:36px", "rgba(255,255,255,.2)", "blur(8px)"],
  ] as const)("still judges the neighboring surface of %s", (_name, position, color, filter) => {
    render(`
      <div style="position:relative;width:240px;height:120px">
        <div id="near-scene" style="width:120px;height:32px;background:gray"></div>
        <div id="near-toolbar" role="toolbar" style="${position};width:120px;height:32px;background:${color};backdrop-filter:${filter}"></div>
      </div>`);
    expect(findLayoutIssues({ clearance: true })).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: "near-miss", element: expect.stringMatching(/near-scene.*near-toolbar/) }),
    ]));
  });

  it("still judges a sticky header's natural gap before it pins to the page", () => {
    render(`
      <div id="natural-header" style="position:sticky;top:0;width:180px;height:30px;background:black"></div>
      <div id="natural-content" style="width:180px;height:30px;margin-top:1px;background:gray"></div>
      <div style="height:1200px"></div>`);
    expect(findLayoutIssues({ clearance: true })).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: "near-miss", element: expect.stringMatching(/natural-header.*natural-content/) }),
      expect.objectContaining({ rule: "clearance", element: expect.stringMatching(/natural-header.*natural-content/) }),
    ]));
  });

  it("still judges a fixed surface captured by a transformed scrolling ancestor", () => {
    render(`
      <div style="position:relative;transform:translateZ(0);padding-top:31px">
        <div id="captured-header" style="position:fixed;top:0;width:180px;height:30px;background:black"></div>
        <div id="captured-content" style="width:180px;height:30px;background:gray"></div>
        <div style="height:1200px"></div>
      </div>`);
    expect(findLayoutIssues({ clearance: true })).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: "near-miss", element: expect.stringMatching(/captured-header.*captured-content/) }),
      expect.objectContaining({ rule: "clearance", element: expect.stringMatching(/captured-header.*captured-content/) }),
    ]));
  });

  it("discovers a dense page's hover targets without interleaving marker writes and layout reads", () => {
    render(Array.from({ length: 40 }, (_, index) => `<div style="height:24px"><span>Row ${index}</span></div>`).join(""));
    const observer = new MutationObserver(() => {});
    observer.observe(document.body, { attributes: true, subtree: true });
    const original = Element.prototype.getBoundingClientRect;
    let layoutsAfterWrite = 0;
    const read = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (observer.takeRecords().length) layoutsAfterWrite++;
      return original.call(this);
    });
    try {
      expect(markStateTargets().filter(({ element }) => element.includes("Row ")).length).toBeGreaterThanOrEqual(40);
      expect(layoutsAfterWrite).toBe(0);
    } finally {
      read.mockRestore();
      observer.disconnect();
    }
  });

  it("does not measure decorative descendants while discovering a dense page's targets", () => {
    const page = render(Array.from({ length: 40 }, (_, index) =>
      `<div>Row ${index}<svg><path d="M0 0h1v1z"></path></svg></div>`).join(""));
    const original = Element.prototype.getBoundingClientRect;
    const measured: Element[] = [];
    const read = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (page.contains(this)) measured.push(this);
      return original.call(this);
    });
    try {
      expect(markStateTargets().filter(({ element }) => element.includes("Row ")).length).toBeGreaterThanOrEqual(40);
      expect(measured.some((element) => element.tagName.toLowerCase() === "path")).toBe(false);
    } finally {
      read.mockRestore();
    }
  });

  it("does not focus a tooltip surface but keeps roving controls focusable", () => {
    render(`
      <div id="ouro-tooltip" data-ouro="tooltip" tabindex="-1">Tip</div>
      <div id="aria-tooltip" role="tooltip" tabindex="-1">Tip</div>
      <button id="roving-button" tabindex="-1">Action</button>
      <div id="roving-option" role="option" tabindex="-1">Option</div>
    `);
    const targets = markStateTargets();
    const focus = (id: string) => targets.find(({ element }) => element.includes(`#${id}`))?.focus;
    expect(focus("ouro-tooltip")).toBe(false);
    expect(focus("aria-tooltip")).toBe(false);
    expect(focus("roving-button")).toBe(true);
    expect(focus("roving-option")).toBe(true);
  });

  it("does not scroll to an unreachable row, but still reaches a pointer-enabled child", () => {
    const page = render(`
      <style>#pointer-pseudo::before { content:""; position:absolute; inset:0; pointer-events:auto }</style>
      <div id="pointer-scroll" style="width:160px;height:60px;overflow:auto">
        <div style="height:100px"></div>
        <div id="pointer-inert" style="width:120px;height:40px;pointer-events:none"></div>
        <div id="pointer-parent" style="width:120px;height:40px;pointer-events:none">
          <i style="display:block;width:100%;height:100%;pointer-events:auto"></i>
        </div>
        <div id="pointer-pseudo" style="position:relative;width:120px;height:40px;pointer-events:none"></div>
      </div>`);
    const scroll = page.querySelector<HTMLElement>("#pointer-scroll")!;
    const targets = markStateTargets();
    const inert = targets.find((target) => target.element.startsWith("div#pointer-inert"))!;
    const parent = targets.find((target) => target.element.startsWith("div#pointer-parent"))!;
    const pseudo = targets.find((target) => target.element.startsWith("div#pointer-pseudo"))!;
    expect(statePoint(inert.ref)).toBeNull();
    expect(scroll.scrollTop).toBe(0);
    expect(statePoint(parent.ref)).not.toBeNull();
    expect(scroll.scrollTop).toBeGreaterThan(0);
    expect(statePoint(pseudo.ref)).not.toBeNull();
  });

  it("uses a visible part of a hover target without scrolling its container", () => {
    const page = render(`
      <div id="partial-scroll" style="width:160px;height:100px;overflow:auto">
        <div style="height:70px"></div>
        <div id="partial-row" style="width:120px;height:60px"></div>
      </div>`);
    const scroll = page.querySelector<HTMLElement>("#partial-scroll")!;
    const row = page.querySelector<HTMLElement>("#partial-row")!;
    const target = markStateTargets().find(({ element }) => element.startsWith("div#partial-row"))!;
    const point = statePoint(target.ref);
    expect(point).not.toBeNull();
    expect(row.contains(document.elementFromPoint(point!.x, point!.y))).toBe(true);
    expect(scroll.scrollTop).toBe(0);
  });

  it("checks a partially visible target without scrolling to newly mounted offscreen rows", () => {
    const page = render(`
      <div id="bounded-scroll" style="width:160px;height:60px;overflow:auto">
        <div style="height:40px"></div>
        <button id="partial-control" style="display:block;height:40px">Partial</button>
        <button id="offscreen-control" style="display:block;height:40px">Offscreen</button>
      </div>`);
    const scroll = page.querySelector<HTMLElement>("#bounded-scroll")!;
    const targets = markStateTargets();
    const partial = targets.find(({ element }) => element.startsWith("button#partial-control"))!;
    const offscreen = targets.find(({ element }) => element.startsWith("button#offscreen-control"))!;
    expect(statePoint({ ref: offscreen.ref, visibleOnly: true })).toBeNull();
    expect(focusState({ ref: offscreen.ref, visibleOnly: true })).toBe(false);
    expect(statePoint({ ref: partial.ref, visibleOnly: true })).not.toBeNull();
    expect(focusState({ ref: partial.ref, visibleOnly: true })).toBe(true);
    expect(scroll.scrollTop).toBe(0);
  });

  it("does not scroll a clipping box to hover a line the person cannot reach", () => {
    const page = render(`
      <div id="hidden-clip" style="display:flex;flex-wrap:wrap;width:32px;height:20px;overflow:hidden;font:12px/20px monospace">
        <span style="width:0;height:20px"></span>
        <span id="hidden-row" style="white-space:nowrap">10:45 am</span>
      </div>
      <div style="width:160px;height:60px;overflow:hidden">
        <div id="nested-scroll" style="width:160px;height:60px;overflow:auto">
          <div style="height:100px"></div>
          <div id="reachable-row" style="height:30px">Reachable</div>
        </div>
      </div>
      <div id="hidden-outer" style="width:160px;height:60px;overflow:hidden">
        <div style="height:100px"></div>
        <div style="width:160px;height:40px;overflow:auto">
          <div style="height:100px"></div>
          <div id="unreachable-row" style="height:30px">Unreachable</div>
        </div>
      </div>`);
    const targets = markStateTargets();
    const hidden = targets.find(({ element }) => element.startsWith("span#hidden-row"))!;
    const reachable = targets.find(({ element }) => element.startsWith("div#reachable-row"))!;
    const unreachable = targets.find(({ element }) => element.startsWith("div#unreachable-row"))!;
    expect(statePoint(hidden.ref)).toBeNull();
    expect(page.querySelector<HTMLElement>("#hidden-clip")!.scrollTop).toBe(0);
    expect(statePoint(reachable.ref)).not.toBeNull();
    expect(page.querySelector<HTMLElement>("#nested-scroll")!.scrollTop).toBeGreaterThan(0);
    expect(statePoint(unreachable.ref)).toBeNull();
    expect(page.querySelector<HTMLElement>("#hidden-outer")!.scrollTop).toBe(0);
  });

  it("moves between hover targets with trusted events and no press or release", async () => {
    const page = render(`
      <div id="pointer-first" style="display:inline-block;width:60px;height:40px"></div>
      <div id="pointer-second" style="display:inline-block;width:60px;height:40px"></div>`);
    const events: { type: string; target: string; trusted: boolean }[] = [];
    for (const type of ["pointerenter", "mouseenter", "pointerdown", "pointerup", "mousedown", "mouseup", "click"]) {
      for (const target of page.querySelectorAll<HTMLElement>("#pointer-first, #pointer-second")) {
        target.addEventListener(type, (event) => events.push({ type, target: target.id, trusted: event.isTrusted }));
      }
    }
    await commands.prepareStoryPointer();
    await commands.parkStoryPointer();
    for (const target of page.querySelectorAll<HTMLElement>("#pointer-first, #pointer-second")) {
      const box = target.getBoundingClientRect();
      await commands.moveStoryPointer({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
      expect(target.matches(":hover")).toBe(true);
    }
    expect(events).toEqual([
      { type: "pointerenter", target: "pointer-first", trusted: true },
      { type: "mouseenter", target: "pointer-first", trusted: true },
      { type: "pointerenter", target: "pointer-second", trusted: true },
      { type: "mouseenter", target: "pointer-second", trusted: true },
    ]);
    await commands.parkStoryPointer();
  });

  it("finds a 50px time that paints beyond its 32px gutter and into a neighboring surface", () => {
    const page = render(`
      <div style="display:flex;align-items:center">
        <span id="time" style="display:block;width:32px;white-space:nowrap;font:12px/20px monospace">1:23 pm</span>
        <div id="bubble" style="width:100px;height:40px;margin-left:4px;background:#ddd"></div>
      </div>`);
    fitTimeTo50(page);
    const time = page.querySelector<HTMLElement>("#time")!;
    const text = document.createRange();
    text.selectNodeContents(time);
    expect(time.getBoundingClientRect().width).toBe(32);
    expect(text.getBoundingClientRect().width).toBeCloseTo(50, 0);
    const issues = clearance();
    expect(issues.some((issue) => /time/.test(issue.element) && /outside|overflow|spill/.test(issue.detail))).toBe(true);
    expect(issues.some((issue) => /time/.test(issue.element) && /bubble/.test(issue.element))).toBe(true);
  });

  it("measures italic ink beyond its advance box, including wrapping and clipping", () => {
    render(`
      <div style="position:relative;margin-left:20px;width:160px">
        <span id="italic-spill" style="display:block;width:17px;font:italic 60px/1.5 serif">f</span>
        <div id="italic-neighbor" style="position:absolute;left:22px;top:0;width:30px;height:90px;background:gray"></div>
      </div>
      <span id="italic-wrapped" style="display:block;margin-left:20px;width:17px;overflow-wrap:anywhere;font:italic 60px/1.5 serif">ff</span>
      <div style="margin-left:20px;width:17px;overflow:hidden">
        <span id="italic-clipped" style="display:block;width:17px;font:italic 60px/1.5 serif">f</span>
      </div>
      <span id="italic-rtl" dir="rtl" style="display:block;margin-left:20px;width:17px;font:italic 60px/1.5 serif">f</span>
      <span id="italic-contained" style="display:block;margin-left:20px;width:40px;padding-inline:12px;font:italic 60px/1.5 serif">f</span>
      <div style="position:relative;margin-left:20px;width:160px">
        <span id="italic-lines" style="display:block;width:17px;white-space:pre-line;font:italic 60px/1.5 serif">f
i</span>
        <div id="second-line-neighbor" style="position:absolute;left:22px;top:90px;width:30px;height:90px;background:gray"></div>
      </div>`);
    const issues = clearance();
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/italic-spill/), detail: expect.stringMatching(/outside its box/) }),
      expect.objectContaining({ element: expect.stringMatching(/italic-spill.*italic-neighbor/), detail: expect.stringMatching(/overlaps/) }),
      expect.objectContaining({ element: expect.stringMatching(/italic-wrapped/), detail: expect.stringMatching(/outside its box/) }),
      expect.objectContaining({ element: expect.stringMatching(/italic-clipped/), detail: expect.stringMatching(/clipped/) }),
      expect.objectContaining({ element: expect.stringMatching(/italic-rtl/), detail: expect.stringMatching(/outside its box/) }),
      expect.objectContaining({ element: expect.stringMatching(/italic-lines/), detail: expect.stringMatching(/outside its box/) }),
    ]));
    expect(issues.filter(({ element }) => /italic-contained/.test(element))).toEqual([]);
    expect(issues.filter(({ element }) => /italic-lines.*second-line-neighbor/.test(element))).toEqual([]);
  });

  it("finds separate inline text crossing a sibling surface in the same row", () => {
    render(`
      <div style="position:relative;width:200px;height:40px">
        <span id="inline-time" style="font:12px monospace;white-space:nowrap">10:45 am</span>
        <button id="sibling-bubble" style="position:absolute;left:45px;top:0;width:100px;height:32px;background:gray">Message</button>
      </div>`);
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/inline-time.*sibling-bubble/), detail: expect.stringMatching(/overlaps/) }),
    ]));
  });

  it("recognizes a floating row action over its background without hiding text that crosses it", () => {
    const page = render(`
      <div style="position:relative;width:200px;height:40px">
        <button id="row-background" style="position:relative;width:200px;height:40px;background:#ddd">
          <span id="row-time" style="position:absolute;right:10px;top:10px;font:16px monospace">8:15</span>
        </button>
        <button id="row-action" style="position:absolute;right:10px;top:10px;width:30px;height:20px;outline:2px solid blue;outline-offset:2px"><span id="action-icon">X</span></button>
      </div>`);
    page.querySelector<HTMLButtonElement>("#row-action")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    const issues = clearance();
    expect(issues.filter(({ element }) => /row-background/.test(element) && /row-action|action-icon/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/row-time.*action-icon/) }),
    ]));
  });

  it("ignores transparent text but still checks a visible text shadow", () => {
    render(`
      <div style="position:relative;width:200px;height:80px">
        <span id="transparent-ink" style="position:absolute;left:0;top:0;-webkit-text-fill-color:transparent;font:20px sans-serif">Hidden</span>
        <div id="transparent-neighbor" style="position:absolute;left:0;top:0;width:24px;height:24px;background:gray"></div>
        <span id="shadowed-ink" style="position:absolute;left:0;top:40px;color:transparent;text-shadow:0 0 black;font:20px sans-serif">Text</span>
        <div id="shadow-neighbor" style="position:absolute;left:0;top:40px;width:40px;height:24px;background:gray"></div>
      </div>`);
    const issues = clearance();
    expect(issues.filter(({ element }) => /transparent-ink/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/shadowed-ink.*shadow-neighbor/), detail: expect.stringMatching(/overlaps/) }),
    ]));
  });

  it("measures opaque black and red text, whose blue channel is zero", () => {
    render(`
      <div style="width:32px;overflow:hidden"><span id="black-ink" style="display:block;width:100px;white-space:nowrap;color:rgb(0, 0, 0)">10:45 am</span></div>
      <div style="width:32px;overflow:hidden"><span id="red-ink" style="display:block;width:100px;white-space:nowrap;color:rgb(255, 0, 0)">10:45 am</span></div>
      <div style="width:32px;overflow:hidden"><span id="clear-ink" style="display:block;width:100px;white-space:nowrap;color:rgba(0, 0, 0, 0)">10:45 am</span></div>`);
    const issues = clearance();
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/black-ink/), detail: expect.stringMatching(/clipped/) }),
      expect.objectContaining({ element: expect.stringMatching(/red-ink/), detail: expect.stringMatching(/clipped/) }),
    ]));
    expect(issues.filter(({ element }) => /clear-ink/.test(element))).toEqual([]);
  });

  it("reuses a reasoned clipped-text allowance without hiding ink that escapes its own box", () => {
    render(`
      <div data-ouro-allow="clipped-text" data-ouro-allow-why="A collapsed window hides older lines">
        <div style="width:40px;overflow:hidden">
          <span id="allowed-cut" style="display:block;width:240px;white-space:nowrap;font:12px monospace">A deliberately clipped line</span>
        </div>
        <span id="still-spills" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>
      </div>
      <div data-ouro-allow="clipped-text" style="width:40px;overflow:hidden">
        <span id="unreasoned-cut" style="display:block;width:240px;white-space:nowrap;font:12px monospace">An accidentally clipped line</span>
      </div>`);
    const issues = clearance();
    expect(issues.filter(({ element }) => /allowed-cut/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/still-spills/), detail: expect.stringMatching(/outside/) }),
      expect.objectContaining({ element: expect.stringMatching(/unreasoned-cut/), detail: expect.stringMatching(/clipped/) }),
    ]));
  });

  it("keeps an icon on a backed picture chip while finding an unbacked image", () => {
    render(`
      <div style="position:relative;width:120px;height:80px">
        <img id="chip-picture" alt="" style="width:120px;height:80px">
        <div style="position:absolute;left:8px;top:8px;padding:4px;background:white">
          <svg id="chip-icon" width="16" height="16"><rect width="16" height="16"></rect></svg>
        </div>
        <svg id="unbacked-icon" style="position:absolute;left:50px;top:8px" width="16" height="16"><rect width="16" height="16"></rect></svg>
      </div>`);
    const issues = clearance();
    expect(issues.filter(({ element }) => /chip-picture/.test(element) && /chip-icon/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/chip-picture.*unbacked-icon/), detail: expect.stringMatching(/overlaps/) }),
    ]));
  });

  it("allows a decorative form icon only inside the control's reserved padding", () => {
    const page = render(`
      <div style="position:relative;width:160px">
        <select id="adorned-select" aria-label="Choice" style="appearance:none;box-sizing:border-box;width:160px;height:40px;padding-right:36px;background:rgba(40,40,40,.3)">
          <option>A choice</option>
        </select>
        <svg id="select-icon" aria-hidden="true" style="position:absolute;right:8px;top:12px;pointer-events:none" width="16" height="16">
          <rect width="16" height="16"></rect>
        </svg>
      </div>`);
    const pair = ({ element }: { element: string }) => /adorned-select/.test(element) && /select-icon/.test(element);
    const icon = page.querySelector<SVGElement>("#select-icon")!;
    const select = page.querySelector<HTMLSelectElement>("#adorned-select")!;
    expect(clearance().filter(pair)).toEqual([]);
    icon.style.pointerEvents = "auto";
    expect(clearance().filter(pair)).not.toEqual([]);
    icon.style.pointerEvents = "none";
    icon.removeAttribute("aria-hidden");
    expect(clearance().filter(pair)).not.toEqual([]);
    icon.setAttribute("aria-hidden", "true");
    icon.style.right = "auto";
    icon.style.left = "40px";
    expect(clearance().filter(pair)).not.toEqual([]);
    select.style.background = "#ddd";
    expect(clearance().filter(pair)).not.toEqual([]);
    select.style.paddingRight = "0";
    select.style.paddingLeft = "36px";
    icon.style.left = "8px";
    expect(clearance().filter(pair)).toEqual([]);
    select.style.appearance = "auto";
    if (parseFloat(getComputedStyle(select).paddingLeft) === 0) expect(clearance().filter(pair)).not.toEqual([]);
  });

  it("recognizes a textarea's mirrored highlights without hiding other paint or a crossed focus ring", () => {
    const page = render(`
      <div data-ouro-highlights style="position:relative;width:180px;height:60px">
        <textarea id="highlight-input" style="box-sizing:border-box;width:180px;height:60px;background:rgba(50,50,50,.3);outline:2px solid blue;outline-offset:-2px">A marked word</textarea>
        <div data-ouro-highlights-layer aria-hidden="true" style="position:absolute;inset:0;padding:8px;pointer-events:none">
          <span id="highlight-mark" style="background:rgba(255,255,0,.1);color:transparent;text-decoration:underline;text-decoration-color:black">marked</span>
        </div>
        <span id="highlight-intruder" style="position:absolute;left:0;top:35px;width:8px;height:8px;background:red"></span>
      </div>`);
    const textarea = page.querySelector<HTMLTextAreaElement>("#highlight-input")!;
    textarea.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    const issues = clearance();
    expect(issues.filter(({ element }) => /highlight-input/.test(element) && /highlight-mark/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/highlight-input.*highlight-intruder|highlight-intruder.*highlight-input/), detail: expect.stringMatching(/focus ring/) }),
    ]));
    const layer = page.querySelector<HTMLElement>("[data-ouro-highlights-layer]")!;
    layer.removeAttribute("aria-hidden");
    expect(clearance().filter(({ element }) => /highlight-input/.test(element) && /highlight-mark/.test(element))).not.toEqual([]);
    layer.setAttribute("aria-hidden", "true");
    layer.style.pointerEvents = "auto";
    expect(clearance().filter(({ element }) => /highlight-input/.test(element) && /highlight-mark/.test(element))).not.toEqual([]);
    layer.style.pointerEvents = "none";
    layer.style.right = "2px";
    expect(clearance().filter(({ element }) => /highlight-input/.test(element) && /highlight-mark/.test(element))).not.toEqual([]);
    layer.style.right = "0";
    const mark = page.querySelector<HTMLElement>("#highlight-mark")!;
    mark.style.position = "absolute";
    mark.style.left = "0";
    mark.style.top = "8px";
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/highlight-mark.*highlight-input/), detail: expect.stringMatching(/focus ring/) }),
    ]));
  });

  it("keeps a floating scroll control separate from the content under it, including its focus ring", () => {
    const page = render(`
      <div style="position:relative;width:180px;height:80px">
        <div style="height:80px;overflow:auto">
          <div style="height:120px">
            <div id="scroll-content" style="position:relative;top:40px;height:32px;background:#ddd">A message underneath</div>
          </div>
        </div>
        <div style="position:absolute;inset:40px 0 auto;pointer-events:none">
          <button id="float-control" style="position:relative;pointer-events:auto;background:white;width:130px;height:32px;outline:2px solid blue;outline-offset:2px">Jump to latest</button>
        </div>
      </div>`);
    const control = page.querySelector<HTMLButtonElement>("#float-control")!;
    control.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance().filter(({ element }) => /scroll-content/.test(element) && /float-control/.test(element))).toEqual([]);
    control.style.background = "transparent";
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/scroll-content.*float-control/) }),
    ]));
    control.style.background = "white";
    page.querySelector<HTMLElement>("#scroll-content")!.style.zIndex = "3";
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/scroll-content.*float-control/), detail: expect.stringMatching(/focus ring/) }),
    ]));
  });

  it("keeps a backed floating control on its own layer over scrolling text and surfaces", () => {
    const page = render(`
      <div style="position:relative;width:180px;height:80px">
        <div style="position:relative;height:80px;overflow:auto">
          <div style="height:160px">
            <div id="scroll-message" style="position:relative;top:40px;height:24px;background:#ddd">A message underneath</div>
          </div>
        </div>
        <div style="position:absolute;inset:40px 0 auto;pointer-events:none">
          <button id="scroll-jump" style="position:relative;pointer-events:auto;background:white;width:130px;height:32px">Jump to latest</button>
        </div>
      </div>`);
    const pair = ({ element }: { element: string }) => /scroll-message/.test(element) && /scroll-jump/.test(element);
    expect(findOverlaps({ currentOnly: true }).filter(pair)).toEqual([]);
    page.querySelector<HTMLElement>("#scroll-message")!.style.top = "15px";
    expect(findLayoutIssues({ clearance: true }).filter(pair)).toEqual([]);
    page.querySelector<HTMLElement>("#scroll-jump")!.style.background = "transparent";
    page.querySelector<HTMLElement>("#scroll-message")!.style.top = "40px";
    expect(findOverlaps({ currentOnly: true }).filter(pair)).not.toEqual([]);
  });

  it("recognizes an explicitly marked overlap without ignoring other clearance problems", () => {
    const page = render(`
      <div style="position:relative;width:200px;height:60px">
        <p id="marked-copy" style="margin:0">Words under the stamp</p>
        <div data-ouro-allow="overlap" data-ouro-allow-why="the stamp is drawn over the words">
          <span id="marked-stamp" style="position:absolute;top:0;left:0;background:white">Stamp</span>
        </div>
      </div>
      <div data-ouro-allow="overlap" data-ouro-allow-why="a different overlay">
        <div style="position:relative;width:200px;height:60px">
          <span id="shared-first" style="position:absolute;top:0;left:0;background:white">First</span>
          <span id="shared-second" style="position:absolute;top:0;left:0;background:white">Second</span>
        </div>
        <span id="marked-spill" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>
      </div>`);
    const issues = clearance();
    expect(issues.filter(({ element }) => /marked-copy/.test(element) && /marked-stamp/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/shared-first.*shared-second/) }),
      expect.objectContaining({ element: expect.stringMatching(/marked-spill/), detail: expect.stringMatching(/outside its box/) }),
    ]));
    page.querySelector("[data-ouro-allow-why]")!.removeAttribute("data-ouro-allow-why");
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/marked-copy.*marked-stamp/) }),
    ]));
  });

  it("reuses a picture's marked translucent plate without hiding an unbacked overlay", () => {
    const page = render(`
      <div data-ouro-allow="overlap" data-ouro-allow-why="The name plate sits over the picture"
        style="position:relative;width:160px;height:80px">
        <img id="marked-picture" alt="" style="width:160px;height:80px">
        <div id="marked-plate" style="position:absolute;left:8px;top:8px;background:rgba(255,255,255,.76)">
          <span id="marked-name">Presenting</span>
        </div>
        <span id="unbacked-name" style="position:absolute;left:8px;top:48px">Unbacked</span>
      </div>`);
    const picture = ({ element }: { element: string }) => /marked-picture/.test(element);
    expect(clearance().filter((issue) => picture(issue) && /marked-name|marked-plate/.test(issue.element))).toEqual([]);
    expect(clearance().filter((issue) => picture(issue) && /unbacked-name/.test(issue.element))).not.toEqual([]);
    page.querySelector("[data-ouro-allow-why]")!.removeAttribute("data-ouro-allow-why");
    expect(clearance().filter((issue) => picture(issue) && /marked-name|marked-plate/.test(issue.element))).not.toEqual([]);
  });

  it("keeps an opaque floating status over a scroller separate from its content, but not its focus ring", () => {
    const page = render(`
      <div style="position:relative;width:180px;height:80px">
        <div style="position:relative;height:80px;overflow:auto">
          <div style="height:160px">
            <button id="status-message" style="position:relative;top:40px;width:130px;height:24px;background:#ddd;outline:2px solid blue;outline-offset:2px">A message underneath</button>
          </div>
        </div>
        <div style="position:absolute;inset:37px 0 auto;pointer-events:none">
          <span id="floating-status" style="display:block;position:relative;background:white;width:130px;height:24px">Loading older messages</span>
        </div>
      </div>`);
    const pair = ({ element }: { element: string }) => /status-message/.test(element) && /floating-status/.test(element);
    expect(clearance().filter(pair)).toEqual([]);
    expect(findOverlaps({ currentOnly: true }).filter(pair)).toEqual([]);
    page.querySelector<HTMLButtonElement>("#status-message")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance().filter(pair)).toEqual(expect.arrayContaining([
      expect.objectContaining({ detail: expect.stringMatching(/focus ring/) }),
    ]));
    page.querySelector<HTMLButtonElement>("#status-message")!.blur();
    page.querySelector<HTMLElement>("#floating-status")!.style.background = "transparent";
    expect(clearance().filter(pair)).not.toEqual([]);
  });

  it("recognizes a message's backed time tooltip as an overlay, but not an unmarked box", () => {
    const page = render(`
      <div style="position:relative;width:180px;height:80px">
        <div id="prior-bubble" style="width:160px;height:40px;background:#ddd">Previous message</div>
        <span id="time-tooltip" data-ouro-message-time-tooltip style="position:absolute;top:24px;left:8px;background:black;color:white">7:59 AM</span>
      </div>`);
    const pair = ({ element }: { element: string }) => /prior-bubble/.test(element) && /time-tooltip/.test(element);
    expect(clearance().filter(pair)).toEqual([]);
    expect(findOverlaps({ currentOnly: true }).filter(pair)).toEqual([]);
    page.querySelector("#time-tooltip")!.removeAttribute("data-ouro-message-time-tooltip");
    expect(clearance().filter(pair)).not.toEqual([]);
  });

  it("keeps backed plates over decorative pictures without hiding unrelated foreground collisions", () => {
    render(`
      <div style="position:relative;width:220px;height:120px">
        <div aria-hidden="true" style="position:absolute;inset:0">
          <div id="picture-backdrop" style="width:100%;height:100%;background:linear-gradient(black,gray)"></div>
        </div>
        <div id="picture-plate" style="position:absolute;left:8px;top:8px;z-index:2;background:rgba(255,255,255,.76)">Mara Lind</div>
        <div id="plate-intruder" style="position:absolute;left:12px;top:8px;z-index:3;background:black;color:white">Intruder</div>
      </div>
      <div style="position:relative;width:180px;height:100px">
        <div id="picture-circle" aria-hidden="true" style="position:absolute;left:0;top:0;width:80px;height:80px;border-radius:50%;background:gray"></div>
        <span id="picture-chip" style="position:absolute;left:8px;top:8px;background:white">Name</span>
        <span id="picture-unbacked" style="position:absolute;left:8px;top:40px">Unbacked</span>
      </div>`);
    const issues = clearance();
    expect(issues.filter(({ element }) => /picture-backdrop/.test(element) && /picture-plate/.test(element))).toEqual([]);
    expect(issues.filter(({ element }) => /picture-circle/.test(element) && /picture-chip/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/picture-plate.*plate-intruder/) }),
      expect.objectContaining({ element: expect.stringMatching(/picture-unbacked.*picture-circle|picture-circle.*picture-unbacked/) }),
    ]));
  });

  it("recognizes a picture's full scrim without losing a tile's visible focus ring", async () => {
    const page = render(`
      <button id="picture-tile" style="position:relative;display:block;width:120px;height:80px;padding:0;border:0;outline:2px solid red;outline-offset:-2px">
        <img id="tile-picture" alt="" style="display:block;width:100%;height:100%" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='80'%3E%3Crect width='120' height='80' fill='white'/%3E%3C/svg%3E">
        <span id="tile-scrim" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;background:rgba(0,0,0,.45);color:white">+2</span>
      </button>`);
    const tile = page.querySelector<HTMLButtonElement>("#picture-tile")!;
    await page.querySelector<HTMLImageElement>("#tile-picture")!.decode();
    tile.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    const ringPixel = async () => {
      const shot = new Image();
      shot.src = `data:image/png;base64,${await browserPage.screenshot({ save: false, element: tile, animations: "disabled" })}`;
      await shot.decode();
      const canvas = document.createElement("canvas");
      canvas.width = shot.width;
      canvas.height = shot.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(shot, 0, 0);
      return [...context.getImageData(Math.floor(shot.width / 120), Math.floor(shot.height / 2), 1, 1).data.slice(0, 3)];
    };
    const ring = ({ element, detail }: { element: string; detail: string }) =>
      /tile-scrim/.test(element) && /picture-tile/.test(element) && /focus ring/.test(detail);
    expect(await ringPixel()).toEqual([140, 0, 0]);
    expect(clearance().filter(ring)).not.toEqual([]);
    page.insertAdjacentHTML("beforeend", `<style>#picture-tile::after { content:""; position:absolute; inset:0; z-index:1; pointer-events:none }
      #picture-tile:focus-visible::after { outline:2px solid red; outline-offset:-2px }</style>`);
    tile.style.outline = "none";
    expect(await ringPixel()).toEqual([255, 0, 0]);
    const issues = clearance();
    expect(issues.filter(({ element }) => /tile-picture/.test(element) && /tile-scrim/.test(element))).toEqual([]);
    expect(issues.filter(ring)).toEqual([]);
    tile.insertAdjacentHTML("beforeend", '<span id="tile-intruder" style="position:absolute;left:40px;top:20px;width:20px;height:20px;background:black"></span>');
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/tile-picture.*tile-intruder|tile-intruder.*tile-picture/) }),
    ]));
  });

  it("keeps a glass toolbar over its backdrop but catches foreground paint over its focus ring", () => {
    const page = render(`
      <div style="position:relative;width:220px;height:120px">
        <div id="toolbar-backdrop" style="width:220px;height:120px;background:gray"></div>
        <div style="position:absolute;left:10px;top:20px">
          <div id="glass-toolbar" role="toolbar" style="display:flex;background:rgba(255,255,255,.75);backdrop-filter:blur(8px);padding:10px">
            <button id="toolbar-action" style="width:80px;height:32px;outline:2px solid blue;outline-offset:2px">Action</button>
          </div>
        </div>
        <div id="toolbar-intruder" style="position:absolute;left:17px;top:27px;width:8px;height:12px;z-index:2;background:black"></div>
      </div>`);
    page.querySelector<HTMLButtonElement>("#toolbar-action")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    const issues = clearance();
    expect(issues.filter(({ element }) => /toolbar-backdrop/.test(element) && /glass-toolbar|toolbar-action/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/toolbar-intruder.*toolbar-action/), detail: expect.stringMatching(/focus ring/) }),
    ]));
  });

  it("recognizes an opaque toolbar positioned by its wrapper as a separate overlay", () => {
    const page = render(`
      <div style="position:relative;width:180px;height:80px">
        <div id="toolbar-bubble" style="width:160px;height:40px;background:#ddd">A message</div>
        <div style="position:absolute;left:8px;top:24px">
          <div id="opaque-toolbar" role="toolbar" style="display:flex;width:80px;height:28px;background:white">
            <button type="button">Reply</button>
          </div>
        </div>
      </div>`);
    const pair = ({ element }: { element: string }) => /toolbar-bubble/.test(element) && /opaque-toolbar|Reply/.test(element);
    expect(clearance().filter(pair)).toEqual([]);
    expect(findOverlaps({ currentOnly: true }).filter(pair)).toEqual([]);
    page.querySelector<HTMLElement>("#opaque-toolbar")!.style.background = "transparent";
    expect(clearance().filter(pair)).not.toEqual([]);
  });

  it("recognizes a sticky wrapper's opaque child without hiding paint above its focus ring", () => {
    const page = render(`
      <div style="position:relative;width:200px;height:100px">
        <div id="sticky-shell" style="position:sticky;top:0;z-index:1">
          <div id="sticky-backing" style="width:160px;height:40px;background:white">
            <button id="sticky-action" style="width:80px;height:30px;outline:2px solid blue;outline-offset:2px">Action</button>
          </div>
        </div>
        <div id="under-sticky" style="position:absolute;left:8px;top:8px">Behind</div>
        <div id="over-sticky" style="position:absolute;left:78px;top:8px;width:8px;height:12px;background:black;z-index:2"></div>
      </div>`);
    const pair = ({ element }: { element: string }) => /under-sticky/.test(element) && /sticky-action/.test(element);
    expect(clearance().filter(pair)).toEqual([]);
    expect(findOverlaps({ currentOnly: true }).filter(pair)).toEqual([]);
    page.querySelector<HTMLButtonElement>("#sticky-action")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/over-sticky.*sticky-action/), detail: expect.stringMatching(/focus ring/) }),
    ]));
    page.querySelector<HTMLElement>("#sticky-backing")!.style.width = "40px";
    page.querySelector<HTMLElement>("#under-sticky")!.style.left = "60px";
    expect(clearance().filter(pair)).not.toEqual([]);
    page.querySelector<HTMLElement>("#sticky-backing")!.style.background = "transparent";
    expect(clearance().filter(pair)).not.toEqual([]);
  });

  it("only hides the part of text covered by a sticky child's opaque backing", () => {
    const page = render(`
      <div style="position:relative;width:200px;height:100px">
        <div style="position:sticky;top:0;z-index:1">
          <div style="width:160px;height:30px;background:white">
            <span id="sticky-label" style="position:absolute;top:5px;left:8px;font:20px/20px sans-serif">Navbar</span>
          </div>
        </div>
        <div id="under-heading" style="position:absolute;left:8px;top:18px;font:20px/20px sans-serif">Heading</div>
      </div>`);
    const pair = ({ element }: { element: string }) => /sticky-label/.test(element) && /under-heading/.test(element);
    expect(findOverlaps({ currentOnly: true }).filter(pair)).toEqual([]);
    expect(clearance().filter(pair)).toEqual([]);
    page.querySelector<HTMLElement>("#sticky-label")!.style.top = "20px";
    expect(findOverlaps({ currentOnly: true }).filter(pair)).not.toEqual([]);
    expect(clearance().filter(pair)).not.toEqual([]);
  });

  it("measures text ink between separate lines rather than treating their touching line boxes as paint", () => {
    render(`
      <div style="display:flex;flex-direction:column;font:16px/16px sans-serif">
        <span id="ink-title">UPPER TITLE</span><span id="ink-time">TIME</span>
      </div>
      <div style="display:flex;flex-direction:column;font:16px/16px sans-serif">
        <span id="ink-overlap-first">gyp</span><span id="ink-overlap-second" style="margin-top:-10px">Title</span>
      </div>`);
    const issues = clearance();
    expect(issues.filter(({ element }) => /ink-title/.test(element) && /ink-time/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/ink-overlap-first.*ink-overlap-second/) }),
    ]));
  });

  it("measures glyph ink rather than an untrimmed range around cap-trimmed text", () => {
    if (!CSS.supports("text-box", "trim-both cap alphabetic")) return;
    render(`
      <span id="cap-trimmed" style="display:block;width:200px;font:30px/1 Arial;text-box:trim-both cap alphabetic">TIDE</span>
      <span id="cap-descender" style="display:block;width:200px;font:30px/1 Arial;text-box:trim-both cap alphabetic">gyp</span>`);
    const issues = clearance();
    expect(issues.filter(({ element }) => /cap-trimmed/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/cap-descender/), detail: expect.stringMatching(/outside its box/) }),
    ]));
  });

  it("finds a clipped input placeholder without treating hidden or fitting hints as paint", () => {
    render(`
      <style>
        #large-prompt::placeholder { font-size: 32px }
        #spaced-prompt::placeholder { letter-spacing: 5px }
        #upper-prompt::placeholder { text-transform: uppercase }
        #invisible-prompt::placeholder { color: transparent }
      </style>
      <input id="narrow-prompt" placeholder="Add a category" style="box-sizing:border-box;width:64px;padding:4px;font:16px sans-serif">
      <input id="wide-prompt" placeholder="Add a category" style="box-sizing:border-box;width:180px;padding:4px;font:16px sans-serif">
      <input id="rtl-fit-prompt" dir="rtl" placeholder="Herbs" style="box-sizing:border-box;width:180px;padding:4px;font:16px sans-serif;text-align:right">
      <input id="center-fit-prompt" placeholder="Herbs" style="box-sizing:border-box;width:180px;padding:4px;font:16px sans-serif;text-align:center">
      <input id="filled-prompt" placeholder="Add a category" value="Herb" style="box-sizing:border-box;width:64px;padding:4px;font:16px sans-serif">
      <input id="date-prompt" type="date" placeholder="Add a category" style="box-sizing:border-box;width:64px;padding:4px;font:16px sans-serif">
      <input id="large-prompt" placeholder="Herbs" style="box-sizing:border-box;width:64px;padding:4px;font:16px sans-serif">
      <input id="spaced-prompt" placeholder="Herbs" style="box-sizing:border-box;width:64px;padding:4px;font:16px sans-serif">
      <input id="upper-prompt" placeholder="iiiiii" style="box-sizing:border-box;width:30px;padding:4px;font:16px sans-serif">
      <input id="rtl-prompt" dir="rtl" placeholder="Add a category" style="box-sizing:border-box;width:64px;padding:4px;font:16px sans-serif">
      <input id="zero-prompt" placeholder="Herbs" style="box-sizing:border-box;width:8px;padding:4px;border:0;font:16px sans-serif">
      <div style="width:40px;overflow:hidden"><input id="ancestor-prompt" placeholder="Add a category" style="box-sizing:border-box;width:180px;padding:4px;font:16px sans-serif"></div>
      <input id="invisible-prompt" placeholder="Add a category" style="box-sizing:border-box;width:64px;padding:4px;font:16px sans-serif">
      <input id="ellipsized-prompt" placeholder="Add a category" style="box-sizing:border-box;width:64px;padding:4px;font:16px sans-serif;text-overflow:ellipsis">
      <input id="opted-out-prompt" data-ouro-allow="clearance" data-ouro-allow-why="Demo" placeholder="Add a category" style="box-sizing:border-box;width:64px;padding:4px;font:16px sans-serif">`);
    const issues = clearance();
    for (const id of ["narrow-prompt", "large-prompt", "spaced-prompt", "upper-prompt", "rtl-prompt", "zero-prompt", "ancestor-prompt"]) {
      expect(issues).toEqual(expect.arrayContaining([
        expect.objectContaining({ element: expect.stringMatching(id), detail: expect.stringMatching(/placeholder.*clipped.*(increase|fit)/) }),
      ]));
    }
    expect(issues.filter(({ element }) => /wide-prompt|rtl-fit-prompt|center-fit-prompt|filled-prompt|date-prompt|invisible-prompt|ellipsized-prompt|opted-out-prompt/.test(element))).toEqual([]);
  });

  it("finds a placeholder painting across another control's focus ring", () => {
    const page = render(`
      <div style="position:relative;height:48px">
        <input id="ring-prompt" placeholder="MMMMMM" style="position:absolute;left:0;top:10px;width:100px;height:28px;border:0;padding:0;background:transparent;font:20px/24px monospace">
        <button id="prompt-ring" style="position:absolute;left:30px;top:0;width:60px;height:40px;border:0;background:transparent;outline:2px solid blue;outline-offset:2px"></button>
      </div>`);
    page.querySelector<HTMLButtonElement>("#prompt-ring")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    for (const focusOnly of [false, true]) {
      expect(findOverlaps({ clearance: true, currentOnly: true, focusOnly })).toEqual(expect.arrayContaining([
        expect.objectContaining({ element: expect.stringMatching(/ring-prompt.*prompt-ring/), detail: expect.stringMatching(/focus ring/) }),
      ]));
    }
  });

  it("measures wrapped code without treating whitespace beyond a line as ink", () => {
    render(`
      <pre id="code-width" style="white-space:pre-wrap;overflow-wrap:break-word;font:14px/24px monospace"><code id="wrapped-code" style="display:block">curl -X POST https://api.example.com/v1/projects -H "Authorization: Bearer $TOKEN" -d '{"name":"Field notes","public":false}'</code></pre>`);
    const pre = host!.querySelector<HTMLElement>("#code-width")!;
    for (let width = 200; width <= 360; width += 1) {
      pre.style.width = `${width}px`;
      expect(clearance().filter(({ element }) => /wrapped-code/.test(element)), `width ${width}`).toEqual([]);
    }
  });

  it("recognizes a table's cell borders as the edge of its striped rows without hiding spilled text", () => {
    render(`
      <table style="border-collapse:separate;border-spacing:0">
        <tbody>
          <tr><td id="table-cell" style="position:relative;border-bottom:1px solid black;padding:8px">First
            <span id="table-spill" style="position:absolute;top:30px;left:8px;white-space:nowrap">overhang</span>
          </td></tr>
          <tr id="table-stripe" style="background:#ddd"><td style="padding:8px">Second</td></tr>
        </tbody>
      </table>
      <table style="border-collapse:separate;border-spacing:0;margin-top:20px">
        <tbody>
          <tr><td id="filled-cell" style="border-bottom:1px solid black;padding:8px;background:#aaa">First</td></tr>
          <tr id="filled-stripe" style="background:#ddd"><td style="padding:8px">Second</td></tr>
        </tbody>
      </table>`);
    const issues = clearance();
    const surfaces = findLayoutIssues({ clearance: true }).filter(({ rule }) => rule === "clearance");
    expect(surfaces.filter(({ element }) => /table-cell.*table-stripe|table-stripe.*table-cell/.test(element))).toEqual([]);
    expect(surfaces).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/filled-cell.*filled-stripe|filled-stripe.*filled-cell/) }),
    ]));
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/table-spill.*table-stripe|table-stripe.*table-spill/) }),
    ]));
  });

  it("keeps a raised row focus layer over cell borders without hiding a foreground collision", async () => {
    const page = render(`
      <style>#table-link::after { content:""; position:absolute; inset:0; z-index:1 }
        #table-link:focus-visible::after { outline:2px solid red; outline-offset:-2px }</style>
      <div style="position:relative;width:160px">
        <table id="focus-table" style="width:160px;border-collapse:separate;border-spacing:0">
          <tbody><tr style="position:relative;height:40px">
            <td style="border-bottom:1px solid gray"><a id="table-link" href="#row">Row</a></td>
            <td id="table-border" style="border-bottom:1px solid gray">Value</td>
          </tr></tbody>
        </table>
        <span id="table-intruder" style="display:none;position:absolute;z-index:2;right:4px;bottom:0;width:20px;height:5px;background:black"></span>
      </div>`);
    const link = page.querySelector<HTMLAnchorElement>("#table-link")!;
    link.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    const table = page.querySelector<HTMLElement>("#focus-table")!;
    const shot = new Image();
    shot.src = `data:image/png;base64,${await browserPage.screenshot({ save: false, element: table, animations: "disabled" })}`;
    await shot.decode();
    const canvas = document.createElement("canvas");
    canvas.width = shot.width;
    canvas.height = shot.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(shot, 0, 0);
    const pixel = context.getImageData(Math.floor(shot.width * 0.75), shot.height - Math.max(1, Math.floor(shot.height / 40)), 1, 1).data;
    expect([...pixel.slice(0, 3)]).toEqual([255, 0, 0]);
    const pair = ({ element, detail }: { element: string; detail: string }) => /table-border/.test(element) && /table-link/.test(element) && /focus ring/.test(detail);
    expect(clearance().filter(pair)).toEqual([]);
    page.querySelector<HTMLElement>("#table-intruder")!.style.display = "block";
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/table-intruder.*table-link/), detail: expect.stringMatching(/focus ring/) }),
    ]));
  });

  it("keeps a slider's indicator joined to its thumb without hiding unrelated overlapping paint", () => {
    render(`
      <div data-ouro-slider-control style="position:relative;width:200px;height:40px">
        <div id="slider-indicator" data-ouro-slider-indicator style="position:absolute;top:17px;width:120px;height:6px;background:gray"></div>
        <div id="slider-thumb" data-ouro-slider-thumb style="position:absolute;left:100px;top:10px;width:20px;height:20px;background:black"></div>
        <div id="slider-stray" style="position:absolute;left:20px;top:14px;width:20px;height:12px;background:black"></div>
      </div>`);
    const issues = clearance();
    expect(issues.filter(({ element }) => /slider-indicator.*slider-thumb/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/slider-indicator.*slider-stray/) }),
    ]));
  });

  it("recognizes time-slot previews over their grid lines without hiding a colliding marker", () => {
    render(`
      <div data-ouro="time-grid" style="position:relative;width:180px;height:80px">
        <div id="grid-line" data-slot="time-grid-line" style="position:absolute;top:12px;width:160px;height:1px;background:gray"></div>
        <div id="now-line" data-ouro-time-grid-now="today" style="position:absolute;top:25px;width:160px;height:2px;background:red"></div>
        <div id="slot-preview" data-ouro-time-grid-slot style="position:absolute;left:8px;top:12px;width:150px;height:30px;border:2px dashed blue"></div>
        <span id="now-marker" style="position:absolute;left:5px;top:22px;width:8px;height:8px;background:red"></span>
      </div>`);
    const issues = clearance();
    expect(issues.filter(({ element }) => /(?:grid-line|now-line).*slot-preview/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/slot-preview.*now-marker|now-marker.*slot-preview/) }),
    ]));
  });

  it("keeps a background event's bar over the grid and now lines, without hiding other collisions", () => {
    const root = render(`
      <div data-ouro="time-grid" style="position:relative;width:180px;height:80px">
        <div data-ouro-time-grid-day style="position:relative;width:180px;height:80px">
          <div data-slot="time-grid-lines" aria-hidden="true">
            <span id="background-grid-line" data-slot="time-grid-line" style="position:absolute;top:15px;width:160px;height:1px;background:gray"></span>
          </div>
          <div id="background-now-line" data-ouro-time-grid-now="today" aria-hidden="true" style="position:absolute;top:30px;width:160px;height:2px;background:red">
            <span id="background-now-dot" style="position:absolute;left:8px;top:-3px;width:8px;height:8px;background:red"></span>
          </div>
          <ul data-ouro-time-grid-background style="margin:0;padding:0">
            <li><button data-ouro-event-key="one" data-background style="position:absolute;left:8px;top:8px;width:12px;height:50px">
              <span id="background-bar" data-ouro-time-grid-bar aria-hidden="true" style="position:absolute;inset:0;background:blue"></span>
            </button></li>
          </ul>
          <span id="background-intruder" style="position:absolute;left:10px;top:45px;width:8px;height:8px;background:black"></span>
        </div>
      </div>`);
    const issues = clearance();
    expect(issues.filter(({ element }) => /background-bar/.test(element) && /background-(?:grid-line|now-line|now-dot)/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/background-bar.*background-intruder|background-intruder.*background-bar/) }),
    ]));
    root.querySelector("[data-background]")!.removeAttribute("data-background");
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/background-grid-line.*background-bar/) }),
    ]));
  });

  it("recognizes the adjoining sidebar and header of one shell, not a control at their edge", () => {
    render(`
      <div data-ouro="sidebar-layout" style="display:grid;grid-template-columns:100px 100px">
        <div data-ouro-sidebar-layout-sidebar>
          <div data-ouro="sidebar"><nav id="shell-nav" style="height:100px;background:#ddd">
            <div id="shell-nav-header" style="height:40px;background:white"></div>
            <button id="shell-intruder" style="position:relative;left:85px;width:15px;height:20px;background:black"></button>
          </nav></div>
        </div>
        <header id="shell-header" data-ouro-sidebar-layout-header style="height:40px;background:white;border-bottom:1px solid black"></header>
      </div>`);
    const issues = findLayoutIssues({ clearance: true }).filter(({ rule }) => rule === "clearance");
    expect(issues.filter(({ element }) => /shell-header/.test(element) && /shell-nav(?:\b|-header)/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/shell-intruder.*shell-header|shell-header.*shell-intruder/) }),
    ]));
  });

  it("recognizes a sidebar's continuous footer surface but still checks a gap or a different surface", () => {
    const root = render(`
      <div data-ouro="sidebar"><nav style="display:flex;flex-direction:column;width:100px;background:#ddd">
        <div id="shell-collapse" style="height:25px;background:white"></div>
        <div id="shell-account" style="height:25px;background:white"></div>
      </nav></div>`);
    const pair = ({ element, rule }: { element: string; rule: string }) =>
      rule === "clearance" && /shell-collapse.*shell-account/.test(element);
    expect(findLayoutIssues({ clearance: true }).filter(pair)).toEqual([]);
    root.querySelector<HTMLElement>("nav")!.style.gap = "1px";
    expect(findLayoutIssues({ clearance: true }).filter(pair)).not.toEqual([]);
    root.querySelector<HTMLElement>("nav")!.style.gap = "0";
    root.querySelector<HTMLElement>("#shell-account")!.style.backgroundColor = "black";
    expect(findLayoutIssues({ clearance: true }).filter(pair)).not.toEqual([]);
  });

  it("recognizes stepped calendar event surfaces without hiding text or unrelated paint over them", () => {
    render(`
      <div data-ouro="time-grid" style="position:relative;width:220px;height:80px">
        <ul style="margin:0;padding:0;list-style:none">
          <li style="--ouro-time-grid-cover:20px"><button id="stepped-event" data-ouro-event-key="one" style="position:absolute;left:0;top:0;width:80px;height:40px;background:#aaa">First<span id="hidden-event-text" style="position:absolute;left:65px;top:8px;white-space:nowrap">hidden</span></button></li>
          <li><button id="covering-event" data-ouro-event-key="two" style="position:absolute;left:60px;top:0;width:80px;height:40px;background:#ccc">Second</button></li>
        </ul>
        <span id="event-intruder" style="position:absolute;left:70px;top:12px;width:10px;height:10px;background:black"></span>
      </div>`);
    const issues = clearance();
    expect(issues.filter(({ element }) => /stepped-event.*covering-event|covering-event.*stepped-event/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/event-intruder.*covering-event|covering-event.*event-intruder/) }),
      expect.objectContaining({ element: expect.stringMatching(/hidden-event-text.*covering-event|covering-event.*hidden-event-text/) }),
    ]));
  });

  it("ignores an inert action entirely outside a clipping container, but reports a visible box with cut text", () => {
    render(`
      <div style="position:relative;width:120px;height:40px;overflow:clip">
        <button id="hidden-action" inert style="position:absolute;left:120px;width:80px;height:40px">Hidden action</button>
      </div>
      <div style="position:relative;width:120px;height:40px;overflow:clip">
        <button id="cut-action" style="position:absolute;left:110px;width:80px;height:40px;white-space:nowrap">Cut action</button>
      </div>`);
    const issues = clearance();
    expect(issues.filter((issue) => /hidden-action/.test(issue.element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/cut-action/), detail: expect.stringMatching(/clipped/) }),
    ]));
  });

  it("keeps adjacent inline text in one sentence together while checking separate flex items", () => {
    render(`
      <p><span id="word-start">un</span><strong id="word-end">broken</strong></p>
      <div style="display:flex"><span id="flex-first">A</span><span id="flex-second">B</span></div>
      <div style="position:relative;height:20px">
        <span id="positioned-first" style="position:absolute;left:0">One</span>
        <span id="positioned-second" style="position:absolute;left:5px">Two</span>
      </div>`);
    const issues = clearance();
    expect(issues.filter((issue) => /word-start.*word-end/.test(issue.element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/flex-first.*flex-second/), detail: expect.stringMatching(/0px apart/) }),
      expect.objectContaining({ element: expect.stringMatching(/positioned-first.*positioned-second/), detail: expect.stringMatching(/overlaps/) }),
    ]));
  });

  it("reports subpixel contact as a zero gap rather than a zero overlap", () => {
    render(`
      <div style="position:relative;height:32px">
        <div id="near-contact-first" style="position:absolute;left:0;width:40px;height:24px;background:gray"></div>
        <div id="near-contact-second" style="position:absolute;left:39.99px;width:40px;height:24px;background:gray"></div>
      </div>`);
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/near-contact-first.*near-contact-second/), detail: expect.stringMatching(/0px apart/) }),
    ]));
  });

  it("checks separate inline painted fragments without splitting one marked-up sentence", () => {
    render(`
      <p><span id="paint-word-start" style="background:gray">un</span><strong id="paint-word-end" style="background:gray">broken</strong></p>
      <div style="display:flex">
        <div><span id="inline-fill-first" style="background:gray;padding:0 10px">&nbsp;</span></div>
        <div style="margin-left:1px"><span id="inline-fill-second" style="background:gray;padding:0 10px">&nbsp;</span></div>
      </div>`);
    const issues = clearance();
    expect(issues.filter((issue) => /paint-word-start.*paint-word-end/.test(issue.element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/inline-fill-first.*inline-fill-second/), detail: expect.stringMatching(/1px apart/) }),
    ]));
  });

  it("finds a separate label crossing a control inside an ordinary group", () => {
    render(`
      <div role="group" style="position:relative;width:200px;height:40px">
        <span id="group-label" style="font:12px monospace;white-space:nowrap">10:45 am</span>
        <button id="group-button" style="position:absolute;left:45px;top:0;width:100px;height:32px;background:gray">Message</button>
      </div>`);
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/group-label.*group-button/), detail: expect.stringMatching(/overlaps/) }),
    ]));
  });

  it("finds two surfaces too close inside an ordinary group", () => {
    render(`
      <div role="group" style="display:flex;gap:1px">
        <div id="group-first-surface" style="width:40px;height:40px;background:gray"></div>
        <div id="group-second-surface" style="width:40px;height:40px;background:gray"></div>
      </div>`);
    expect(findLayoutIssues({ clearance: true })).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: "clearance", element: expect.stringMatching(/group-first-surface.*group-second-surface/), detail: expect.stringMatching(/1px apart/) }),
    ]));
  });

  it("keeps the edges of table cells and description pairs joined without hiding separate surfaces inside them", () => {
    render(`
      <table style="border-collapse:collapse">
        <tr><td id="grid-a" style="border:1px solid gray">A</td><td id="grid-b" style="border:1px solid gray">B</td></tr>
        <tr><td id="grid-c" style="border:1px solid gray">C</td><td id="grid-d" style="border:1px solid gray">D</td></tr>
      </table>
      <table style="border-collapse:separate;border-spacing:1px">
        <tr><td id="separate-a" style="border:1px solid gray">A</td><td id="separate-b" style="border:1px solid gray">B</td></tr>
      </table>
      <table style="border-collapse:collapse;width:200px">
        <tr><th id="cell-one" style="border-bottom:1px solid gray">One</th><th id="cell-two" style="border-bottom:1px solid gray">Two</th></tr>
        <tr><td colspan="2"><div style="display:flex;gap:1px">
          <div id="cell-content-one" style="width:40px;height:20px;background:gray"></div>
          <div id="cell-content-two" style="width:40px;height:20px;background:gray"></div>
        </div></td></tr>
      </table>
      <dl style="display:grid;grid-template-columns:1fr 1fr;width:200px">
        <dt id="term" style="border-top:1px solid gray">Term</dt><dd id="details" style="margin:0;border-top:1px solid gray">Details</dd>
      </dl>
      <div style="display:flex;gap:1px">
        <div id="short-line-one" style="width:40px;height:1px;background:gray"></div>
        <div id="short-line-two" style="width:40px;height:1px;background:gray"></div>
      </div>`);
    const issues = findLayoutIssues({ clearance: true }).filter(({ rule }) => rule === "clearance");
    expect(issues.filter(({ element }) => /cell-one.*cell-two|grid-[abcd].*grid-[abcd]|term.*details/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/separate-a.*separate-b/) }),
      expect.objectContaining({ element: expect.stringMatching(/cell-content-one.*cell-content-two/) }),
      expect.objectContaining({ element: expect.stringMatching(/short-line-one.*short-line-two/) }),
    ]));
  });

  it("measures a fill clipped inside a transparent border rather than the whole control box", () => {
    const page = render(`
      <style>#clipped-focus:focus-visible { outline:2px solid blue; outline-offset:-2px }</style>
      <div style="display:flex">
        <button id="clipped-selected" style="box-sizing:border-box;width:40px;height:40px;border:2px solid transparent;background:gray;background-clip:padding-box">1</button>
        <button id="clipped-focus" style="box-sizing:border-box;width:40px;height:40px;border:2px solid transparent;background:gray;background-clip:padding-box">2</button>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#clipped-focus"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    page.querySelector<HTMLButtonElement>("#clipped-focus")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance().filter(({ element }) => /clipped-selected/.test(element) && /clipped-focus/.test(element))).toEqual([]);
    expect(findLayoutIssues({ clearance: true }).filter(({ rule, element }) => rule === "clearance" && /clipped-selected/.test(element) && /clipped-focus/.test(element))).toEqual([]);
  });

  it("keeps text outside a clipped fill even when their element boxes overlap", () => {
    const page = render(`
      <div style="position:relative;height:48px">
        <span id="clip-neighbor" style="position:absolute;left:0;top:8px;font:12px monospace">A</span>
        <div id="clip-surface" style="position:absolute;top:0;width:40px;height:40px;box-sizing:border-box;border:8px solid transparent;background:gray;background-clip:padding-box"></div>
      </div>`);
    const text = page.querySelector<HTMLElement>("#clip-neighbor")!;
    const surface = page.querySelector<HTMLElement>("#clip-surface")!;
    const range = document.createRange();
    range.selectNodeContents(text);
    surface.style.left = `${range.getBoundingClientRect().right - surface.parentElement!.getBoundingClientRect().left - 5}px`;
    expect(clearance().filter(({ element }) => /clip-neighbor/.test(element) && /clip-surface/.test(element))).toEqual([]);
  });

  it("finds text across the focused control's outline, including its offset", () => {
    const page = render(`
      <div style="display:flex;align-items:center">
        <span id="time" style="display:block;width:32px;white-space:nowrap;font:12px/20px monospace">1:23 pm</span>
        <button id="bubble" style="width:100px;height:40px;margin-left:4px;outline:2px solid blue;outline-offset:2px">Message</button>
      </div>`);
    fitTimeTo50(page);
    page.querySelector("button")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/time/), detail: expect.stringMatching(/focus ring/) }),
    ]));
  });

  it("finds a child painting across the focus ring on its surrounding row", () => {
    const page = render(`
      <style>#ring:focus-within { outline:2px solid blue; outline-offset:2px }</style>
      <div id="ring" style="position:relative;width:100px;height:40px;margin-left:20px">
        <button id="focus">Focus</button>
        <span id="spill" style="position:absolute;left:-6px;top:8px;font:12px monospace">W</span>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#focus"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    page.querySelector("button")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/spill.*ring/), detail: expect.stringMatching(/focus ring.*by [\d.]+px.*move/) }),
    ]));
  });

  it("recognizes a focus ring redrawn above glass without hiding paint above that ring", () => {
    const page = render(`
      <style>
        #ring-card:focus-within { outline:2px solid blue; outline-offset:-2px }
        #ring-card::after { content:"";position:absolute;inset:0;z-index:20;outline:inherit;outline-offset:inherit;pointer-events:none }
        #ring-card.no-copy::after { outline:none }
        #ring-card.translucent::after { opacity:0.5 }
        #ring-card.shifted::after { transform:translateX(10px) }
      </style>
      <div id="ring-card" style="position:relative;isolation:isolate;width:100px;height:100px;border:1px solid gray">
        <a id="ring-link" href="#">Focus</a>
        <div id="ring-glass" style="position:absolute;z-index:1;left:0;right:0;bottom:0;height:40px;background:white"></div>
        <div id="ring-front" style="display:none;position:absolute;z-index:30;left:0;bottom:8px;width:4px;height:12px;background:red"></div>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#ring-link"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    page.querySelector<HTMLElement>("#ring-link")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    const rings = () => clearance().filter(({ detail }) => detail.includes("focus ring"));
    expect(rings().filter(({ element }) => /ring-glass.*ring-card/.test(element))).toEqual([]);
    page.querySelector<HTMLElement>("#ring-front")!.style.display = "block";
    expect(rings()).toEqual(expect.arrayContaining([expect.objectContaining({ element: expect.stringMatching(/ring-front.*ring-card/) })]));
    page.querySelector<HTMLElement>("#ring-front")!.style.display = "none";
    const card = page.querySelector<HTMLElement>("#ring-card")!;
    for (const change of ["no-copy", "translucent", "shifted"]) {
      card.classList.add(change);
      expect(rings()).toEqual(expect.arrayContaining([expect.objectContaining({ element: expect.stringMatching(/ring-glass.*ring-card/) })]));
      card.classList.remove(change);
    }
  });

  it("finds paint across a focus ring drawn on a sibling overlay", () => {
    const page = render(`
      <style>#control:focus-visible + #ring-overlay { outline:2px solid blue; outline-offset:2px }</style>
      <div style="display:flex;align-items:center">
        <div style="position:relative;width:100px;height:40px">
          <input id="control" style="box-sizing:border-box;width:100%;height:100%;outline:none">
          <span id="ring-overlay" style="position:absolute;inset:0;pointer-events:none"></span>
        </div>
        <span id="neighbor" style="font:12px monospace">Time</span>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#control"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    page.querySelector("input")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/neighbor.*ring-overlay/), detail: expect.stringMatching(/focus ring/) }),
    ]));
  });

  it.each([["round", 54], ["squircle", 52]] as const)(
    "checks the painted arc of a %s focus ring, not its empty bounding-box corners",
    (shape, arc) => {
      const page = render(`
        <style>#round-focus:focus-visible { outline:2px solid blue; outline-offset:0 }</style>
        <div style="position:relative;width:140px;height:120px">
          <button id="round-focus" style="position:absolute;left:50px;top:50px;width:40px;height:40px;padding:0;border:0;border-radius:50%;corner-shape:${shape}">Go</button>
          <span id="round-empty" style="position:absolute;z-index:2;left:48px;top:48px;width:3px;height:3px;background:red"></span>
          <span id="round-arc" style="position:absolute;z-index:2;left:${arc}px;top:${arc}px;width:3px;height:3px;background:red"></span>
        </div>`);
      const target = markStateTargets().find(({ element }) => element.includes("#round-focus"))!;
      findThemeIssues({ focusRef: target.ref, captureFocus: true });
      page.querySelector<HTMLButtonElement>("#round-focus")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
      for (const focusOnly of [false, true]) {
        const rings = findOverlaps({ clearance: true, currentOnly: true, focusOnly }).filter(({ detail }) => detail.includes("focus ring"));
        expect(rings.filter(({ element }) => /round-empty.*round-focus/.test(element))).toEqual([]);
        expect(rings).toEqual(expect.arrayContaining([
          expect.objectContaining({ element: expect.stringMatching(/round-arc.*round-focus/) }),
        ]));
      }
    },
  );

  it("measures a rounded surface against the focus ring by its paint, not its empty corners", () => {
    const page = render(`
      <style>#surface-ring:focus-visible { outline:2px solid blue; outline-offset:0 }</style>
      <button id="surface-ring" style="position:relative;width:120px;height:48px;padding:0;border:0;border-radius:20px">
        <span id="round-surface" style="position:absolute;left:0;top:0;width:40px;height:40px;border-radius:50%;background:red"></span>
      </button>`);
    const target = markStateTargets().find(({ element }) => element.includes("#surface-ring"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    page.querySelector<HTMLButtonElement>("#surface-ring")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    const surface = page.querySelector<HTMLElement>("#round-surface")!;
    const rings = (focusOnly: boolean) => findOverlaps({ clearance: true, currentOnly: true, focusOnly })
      .filter(({ element, detail }) => /round-surface.*surface-ring/.test(element) && detail.includes("focus ring"));
    for (const focusOnly of [false, true]) {
      expect(rings(focusOnly)).toEqual([]);
      surface.style.borderRadius = "0";
      expect(rings(focusOnly)).not.toEqual([]);
      surface.style.borderRadius = "50%";
      surface.style.left = "-4px";
      expect(rings(focusOnly)).not.toEqual([]);
      surface.style.left = "0";
    }
  });

  it("measures a surface through its rounded clipping frame against a focus ring", () => {
    const page = render(`
      <style>#picture-ring:focus-visible { outline:2px solid blue; outline-offset:0 }</style>
      <div id="picture-ring" tabindex="0" style="position:relative;translate:20px 10px;width:120px;height:60px;border-radius:20px">
        <div id="picture-frame" style="width:100%;height:100%;overflow:hidden;border-radius:inherit">
          <div id="picture-content" style="width:100%;height:100%;background:red"></div>
        </div>
        <div id="picture-intruder" style="display:none;position:absolute;z-index:2;left:1px;top:8px;width:6px;height:8px;background:black"></div>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#picture-ring"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    page.querySelector<HTMLElement>("#picture-ring")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    const frame = page.querySelector<HTMLElement>("#picture-frame")!;
    const intruder = page.querySelector<HTMLElement>("#picture-intruder")!;
    const rings = (focusOnly: boolean) => findOverlaps({ clearance: true, currentOnly: true, focusOnly })
      .filter(({ detail }) => detail.includes("focus ring"));
    for (const focusOnly of [false, true]) {
      expect(rings(focusOnly).filter(({ element }) => /picture-content.*picture-ring/.test(element))).toEqual([]);
      intruder.style.display = "block";
      expect(rings(focusOnly)).toEqual(expect.arrayContaining([
        expect.objectContaining({ element: expect.stringMatching(/picture-intruder.*picture-ring/) }),
      ]));
      intruder.style.display = "none";
      frame.style.overflow = "visible";
      expect(rings(focusOnly)).toEqual(expect.arrayContaining([
        expect.objectContaining({ element: expect.stringMatching(/picture-content.*picture-ring/) }),
      ]));
      frame.style.overflow = "hidden";
      frame.style.boxSizing = "border-box";
      frame.style.border = "4px solid transparent";
      expect(rings(focusOnly).filter(({ element }) => /picture-content.*picture-ring/.test(element))).toEqual([]);
      frame.style.border = "";
    }
  });

  it("keeps a scroller's content behind its sibling focus overlay while finding paint above it", () => {
    const page = render(`
      <style>#scroll-focus:focus-visible + #scroll-ring { outline:2px solid blue; outline-offset:-2px }</style>
      <div style="position:relative;width:100px;height:60px">
        <div id="scroll-focus" tabindex="0" style="position:relative;width:100%;height:100%;overflow:auto;outline:none;background:white">
          <div id="scroll-paint" style="width:100%;height:100px;background:gray"></div>
          <div id="inner-front" style="position:absolute;z-index:3;left:40px;top:0;width:12px;height:4px;background:red"></div>
        </div>
        <span id="scroll-ring" style="position:absolute;inset:0;pointer-events:none"></span>
        <span id="front-paint" style="position:absolute;z-index:2;left:20px;top:0;width:12px;height:4px;background:red"></span>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#scroll-focus"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    expect(focusState(target.ref)).toBe(true);
    for (const focusOnly of [false, true]) {
      const rings = findOverlaps({ clearance: true, currentOnly: true, focusOnly }).filter(({ detail }) => detail.includes("focus ring"));
      expect(rings.filter(({ element }) => /(?:scroll-focus|scroll-paint).*scroll-ring/.test(element))).toEqual([]);
      expect(rings).toEqual(expect.arrayContaining([
        expect.objectContaining({ element: expect.stringMatching(/front-paint.*scroll-ring/) }),
        expect.objectContaining({ element: expect.stringMatching(/inner-front.*scroll-ring/) }),
      ]));
    }
    page.querySelector<HTMLElement>("#scroll-focus")!.blur();
  });

  it("finds the same crossings when checking only a focused ring", () => {
    const page = render(`
      <style>#ring-focus:focus-visible + #ring-cover { outline:2px solid blue; outline-offset:3px }</style>
      <div style="position:relative;width:180px;height:40px">
        <span id="ring-time" style="position:absolute;left:0;top:8px;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>
        <input id="ring-focus" style="position:absolute;left:44px;width:100px;height:40px;outline:none">
        <span id="ring-cover" style="position:absolute;left:44px;width:100px;height:40px;pointer-events:none"></span>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#ring-focus"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    page.querySelector<HTMLInputElement>("#ring-focus")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    const ringIssues = (focusOnly: boolean) => findOverlaps({ clearance: true, currentOnly: true, focusOnly })
      .filter(({ detail }) => detail.includes("focus ring"))
      .map(({ element, detail }) => ({ element, detail }));
    expect(ringIssues(false)).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/ring-time.*ring-cover/) }),
    ]));
    expect(ringIssues(true)).toEqual(ringIssues(false));
  });

  it("keeps a focused picture button's image behind its own inset ring", () => {
    const page = render(`
      <style>#thumbnail:focus-visible { outline:2px solid blue; outline-offset:-4px }</style>
      <button id="thumbnail" style="width:100px;height:60px;padding:0">
        <img id="picture" alt="" style="display:block;width:100%;height:100%">
      </button>`);
    const target = markStateTargets().find(({ element }) => element.includes("#thumbnail"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    page.querySelector("button")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance().filter((issue) => /picture.*thumbnail/.test(issue.element) && /focus ring/.test(issue.detail))).toEqual([]);
  });

  it("measures a box shadow outside its box, not as paint beneath a floating control", () => {
    const page = render(`
      <style>#shadow-action:focus-visible, #outside-action:focus-visible { outline:2px solid blue; outline-offset:0 }</style>
      <div style="position:relative;width:240px;height:48px">
        <button id="shadow-row" style="position:relative;width:200px;height:40px;background:gray;box-shadow:0 0 0 1px black">Row</button>
        <button id="shadow-action" style="position:absolute;left:160px;top:8px;width:24px;height:24px">More</button>
        <button id="outside-action" style="position:absolute;left:202px;top:8px;width:24px;height:24px">Next</button>
      </div>`);
    const focus = (id: string) => {
      const target = markStateTargets().find(({ element }) => element.includes(`#${id}`))!;
      findThemeIssues({ focusRef: target.ref, captureFocus: true });
      page.querySelector<HTMLElement>(`#${id}`)!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
      return findOverlaps({ clearance: true, currentOnly: true, focusOnly: true }).filter(({ detail }) => detail.includes("focus ring"));
    };
    expect(focus("shadow-action").filter(({ element }) => /shadow-row.*shadow-action/.test(element))).toEqual([]);
    expect(focus("outside-action")).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/shadow-row.*outside-action/) }),
    ]));
  });

  it("finds text clipped by an ancestor while leaving deliberate truncation and scrollable text alone", () => {
    render(`
      <div style="width:32px;overflow:hidden"><span id="cut" style="display:block;width:100px;white-space:nowrap">10:45 am</span></div>
      <p id="ellipsis" style="width:32px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">10:45 am</p>
      <div style="width:32px;overflow:auto"><span id="scroll" style="display:block;width:100px;white-space:nowrap">10:45 am</span></div>`);
    const issues = clearance();
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/cut/), detail: expect.stringMatching(/clipped/) }),
    ]));
    expect(issues.filter((issue) => /ellipsis|scroll/.test(issue.element))).toEqual([]);
  });

  it("finds an inner clip even when an outer ancestor scrolls", () => {
    render(`
      <div style="width:150px;height:60px;overflow-x:auto">
        <div style="width:400px"><div style="width:32px;overflow:hidden">
          <span id="inner-cut" style="display:block;width:100px;white-space:nowrap;font:12px monospace">10:45 am</span>
        </div></div>
      </div>`);
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/inner-cut/), detail: expect.stringMatching(/clipped/) }),
    ]));
  });

  it.each([
    ["horizontal", "overflow-x:visible;overflow-y:clip;width:24px;height:40px", "left:40px;top:0"],
    ["vertical", "overflow-x:clip;overflow-y:visible;width:100px;height:10px", "left:0;top:14px"],
  ])("keeps paint visible along the %s axis when only the other axis clips", (_axis, clipping, neighbor) => {
    render(`
      <div style="position:relative;height:70px">
        <div style="${clipping}"><span id="visible-ink" style="display:block;width:100px;height:24px;white-space:nowrap;font:16px monospace">Visible text</span></div>
        <span id="visible-neighbor" style="position:absolute;${neighbor};width:18px;height:18px;background:gray"></span>
      </div>`);
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/(?=.*visible-ink)(?=.*visible-neighbor)/) }),
    ]));
  });

  it("finds text that is entirely clipped by its container", () => {
    render('<div style="width:32px;height:24px;overflow:hidden"><span id="lost" style="display:block;width:100px;white-space:nowrap;transform:translateX(40px)">10:45 am</span></div>');
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/lost/), detail: expect.stringMatching(/clipped/) }),
    ]));
  });

  it("recognizes a whole label wrapped below a one-line flex clip, but not a partially cut label", () => {
    const page = render(`
      <div id="wrap-clip" style="display:flex;flex-wrap:wrap;width:32px;height:20px;overflow:hidden;font:12px/20px monospace">
        <span style="width:0;height:20px"></span><span id="wrapped-label" style="white-space:nowrap">10:45 am</span>
      </div>`);
    const label = page.querySelector<HTMLElement>("#wrapped-label")!;
    const clips = () => clearance().filter(({ element }) => /wrapped-label/.test(element));
    expect(clips()).toEqual([]);
    label.style.transform = "translateY(-10px)";
    expect(clips()).toEqual(expect.arrayContaining([expect.objectContaining({ detail: expect.stringMatching(/clipped/) })]));
    label.style.transform = "";
    page.querySelector<HTMLElement>("#wrap-clip")!.style.flexWrap = "nowrap";
    expect(clips()).toEqual(expect.arrayContaining([expect.objectContaining({ detail: expect.stringMatching(/clipped/) })]));
  });

  it("does not report text clipped away for screen readers", () => {
    render('<h1 id="screen-reader-heading" style="position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0">Story</h1>');
    expect(clearance().filter((issue) => /screen-reader-heading/.test(issue.element))).toEqual([]);
  });

  it("measures text ink without counting trailing whitespace as paint", () => {
    document.documentElement.style.setProperty("--spacing", "8px");
    const page = render('<div style="position:relative;height:40px"><span id="first" style="display:inline-block;white-space:pre;font:12px monospace">A     </span><span id="second" style="position:absolute;top:0;font:12px monospace">B</span></div>');
    const first = page.querySelector<HTMLElement>("#first")!;
    const second = page.querySelector<HTMLElement>("#second")!;
    const letter = document.createRange();
    letter.setStart(first.firstChild!, 0);
    letter.setEnd(first.firstChild!, 1);
    second.style.left = `${letter.getBoundingClientRect().right - first.parentElement!.getBoundingClientRect().left + 5}px`;
    expect(clearance().filter((issue) => /first/.test(issue.element) && /second/.test(issue.element))).toEqual([]);
  });

  it("treats an emoji icon as a picture while still checking its paint against its neighbor", () => {
    render('<div style="display:flex"><span id="emoji" style="display:inline-block;width:4px;line-height:20px;font-size:16px">👍</span><span id="neighbor" style="display:inline-block;font:12px monospace">X</span></div>');
    const issues = clearance();
    expect(issues.filter((issue) => /emoji/.test(issue.element) && /text paints/.test(issue.detail))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/emoji.*neighbor/), detail: expect.stringMatching(/overlaps/) }),
    ]));
  });

  it("finds separate pictures that overlap but leaves a designed picture group alone", () => {
    render(`
      <div style="position:relative;width:100px;height:40px">
        <svg id="first-picture" style="position:absolute;left:0" width="32" height="32"><rect width="32" height="32"></rect></svg>
        <svg id="second-picture" style="position:absolute;left:24px" width="32" height="32"><rect width="32" height="32"></rect></svg>
      </div>
      <div data-ouro="avatar-group" style="position:relative;width:100px;height:40px">
        <svg id="group-first" style="position:absolute;left:0" width="32" height="32"><rect width="32" height="32"></rect></svg>
        <svg id="group-second" style="position:absolute;left:24px" width="32" height="32"><rect width="32" height="32"></rect></svg>
      </div>`);
    const issues = clearance();
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/first-picture.*second-picture/), detail: expect.stringMatching(/overlaps/) }),
    ]));
    expect(issues.filter((issue) => /group-first.*group-second/.test(issue.element))).toEqual([]);
  });

  it("recognizes deliberately stacked sibling avatars without hiding other picture overlaps", () => {
    render(`
      <div style="display:flex">
        <span data-ouro="avatar" style="position:relative;display:block;width:24px;height:24px"><img id="stack-first" alt="" style="width:24px;height:24px"></span>
        <span data-ouro="avatar" style="position:relative;display:block;width:24px;height:24px;margin-left:-6px"><img id="stack-second" alt="" style="width:24px;height:24px"></span>
      </div>
      <div style="position:relative;width:60px;height:30px">
        <img id="other-first" alt="" style="position:absolute;left:0;width:24px;height:24px">
        <img id="other-second" alt="" style="position:absolute;left:18px;width:24px;height:24px">
      </div>`);
    const issues = clearance();
    expect(issues.filter((issue) => /stack-first.*stack-second/.test(issue.element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/other-first.*other-second/), detail: expect.stringMatching(/overlaps/) }),
    ]));
  });

  it("recognizes a now-line dot crossing its adjoining day without hiding an event", () => {
    render(`
      <div data-ouro="time-grid" style="position:relative;width:100px;height:40px">
        <div id="prior-now" data-ouro-time-grid-now="" style="position:absolute;left:0;top:20px;width:50px;border-top:1px solid red"></div>
        <div data-ouro-time-grid-now="today" style="position:absolute;left:50px;top:20px;width:50px;border-top:2px solid red">
          <span id="now-dot" style="position:absolute;left:-4px;top:-5px;width:10px;height:10px;background:red"></span>
        </div>
        <div id="real-event" style="position:absolute;left:43px;top:14px;width:5px;height:10px;background:blue"></div>
      </div>`);
    const issues = clearance();
    expect(issues.filter((issue) => /prior-now.*now-dot/.test(issue.element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/(?=.*real-event)(?=.*now-dot)/), detail: expect.stringMatching(/overlaps/) }),
    ]));
  });

  it("measures an SVG's painted shape rather than its transparent viewport", () => {
    render(`
      <div style="display:flex;align-items:center">
        <svg id="inset-icon" width="24" height="24" viewBox="0 0 24 24"><circle cx="8" cy="12" r="4" fill="black"></circle></svg>
        <span id="inset-label">Label</span>
      </div>
      <div style="display:flex;align-items:center;margin-top:8px">
        <svg id="full-icon" width="24" height="24" viewBox="0 0 24 24"><circle cx="20" cy="12" r="4" fill="black"></circle></svg>
        <span id="full-label">Label</span>
      </div>`);
    const issues = clearance();
    expect(issues.filter((issue) => /(?=.*inset-icon)(?=.*inset-label)/.test(issue.element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/(?=.*full-icon)(?=.*full-label)/) }),
    ]));
  });

  it("keeps text and a focus ring inside an SVG's empty ring while detecting paint across the stroke", () => {
    const page = render(`
      <div style="position:relative;width:160px;height:160px">
        <svg id="clock-ring" style="position:absolute;inset:0" width="160" height="160" viewBox="0 0 160 160">
          <circle cx="80" cy="80" r="70" fill="none" stroke="black" stroke-width="4"></circle>
        </svg>
        <span id="clock-label" style="position:absolute;left:55px;top:65px">10:00</span>
        <span id="ring-crossing" style="position:absolute;left:146px;top:72px">X</span>
        <button id="clock-action" style="position:absolute;left:60px;top:98px;width:40px;height:20px;outline:2px solid blue;outline-offset:2px"></button>
      </div>`);
    page.querySelector<HTMLButtonElement>("#clock-action")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    const issues = clearance();
    expect(issues.filter(({ element }) => /clock-ring/.test(element) && /clock-label|clock-action/.test(element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/(?=.*ring-crossing)(?=.*clock-ring)/) }),
    ]));
    const action = page.querySelector<HTMLButtonElement>("#clock-action")!;
    action.style.left = "128px";
    action.style.top = "70px";
    action.style.width = "20px";
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/clock-ring.*clock-action/), detail: expect.stringMatching(/focus ring/) }),
    ]));
    page.querySelector("circle")!.setAttribute("fill", "black");
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/(?=.*clock-label)(?=.*clock-ring)/) }),
    ]));
  });

  it("keeps a hollow SVG path clear of a focus ring but catches a path crossing it", () => {
    const page = render(`
      <div style="position:relative;width:160px;height:160px">
        <button id="path-action" style="position:absolute;left:60px;top:98px;width:40px;height:20px;outline:2px solid blue;outline-offset:2px"></button>
        <svg id="path-frame" style="position:absolute;inset:0;pointer-events:none" width="160" height="160" viewBox="0 0 160 160">
          <path d="M1 1H159V159H1Z" fill="none" stroke="black" stroke-width="2"></path>
        </svg>
      </div>`);
    page.querySelector<HTMLButtonElement>("#path-action")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance().filter(({ element }) => /path-frame.*path-action/.test(element))).toEqual([]);
    page.querySelector("path")!.setAttribute("d", "M1 1H159M159 1V159M159 159H1M1 159V1");
    expect(clearance().filter(({ element }) => /path-frame.*path-action/.test(element))).toEqual([]);
    page.querySelector("path")!.setAttribute("d", "M1 1H159V110H1V159H159");
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/path-frame.*path-action/), detail: expect.stringMatching(/focus ring/) }),
    ]));
  });

  it("measures separated SVG frame strokes against the focus ring rather than their bounding box", () => {
    const page = render(`
      <div style="position:relative;margin:20px;width:160px;height:80px">
        <button id="frame-action" style="position:absolute;left:0;top:0;width:40px;height:20px;outline:2px solid blue"></button>
        <svg id="frame-outline" style="position:absolute;inset:0;overflow:visible;pointer-events:none" width="160" height="80">
          <path d="M0 .5H38M45 .5H160M0 79.5H160M.5 0V15M.5 25V80M159.5 0V80" fill="none" stroke="black"></path>
        </svg>
      </div>`);
    page.querySelector<HTMLButtonElement>("#frame-action")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance().filter(({ element }) => /frame-outline.*frame-action/.test(element))).toEqual([]);
    page.querySelector("path")!.setAttribute("d", "M0 -.5H38M45 .5H160M0 79.5H160M.5 0V15M.5 25V80M159.5 0V80");
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/frame-outline.*frame-action/), detail: expect.stringMatching(/focus ring/) }),
    ]));
  });

  it("keeps the hairline between one group avatar's picture slices without hiding neighboring avatars", () => {
    render(`
      <div style="display:flex;gap:1px">
        <div data-ouro="avatar" data-shape="group" style="display:flex;gap:1px">
          <span id="avatar-slice-a" style="display:block;width:20px;height:20px;background:gray"><img id="avatar-image-a" alt="" style="display:block;width:20px;height:20px"></span>
          <span id="avatar-slice-b" style="display:block;width:20px;height:20px;background:gray"><img id="avatar-image-b" alt="" style="display:block;width:20px;height:20px"></span>
        </div>
        <div id="next-avatar" data-ouro="avatar" style="width:20px;height:20px;background:gray"></div>
      </div>`);
    const issues = [...clearance(), ...findLayoutIssues({ clearance: true })].filter((issue) => issue.rule === "clearance");
    expect(issues.filter((issue) => /avatar-(slice|image)-a/.test(issue.element) && /avatar-(slice|image)-b/.test(issue.element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/avatar-slice-b.*next-avatar/), detail: expect.stringMatching(/1px apart/) }),
    ]));
  });

  it("keeps a presence mark on its clipped avatar picture without hiding neighboring pictures", () => {
    const page = render(`
      <div data-ouro="avatar" style="position:relative;width:60px;height:60px">
        <span id="avatar-surface" data-ouro-avatar-surface data-ouro-bite style="position:absolute;inset:0;clip-path:path(evenodd, 'M0 0H60V60H0Z M38 38H60V60H38Z');background:gray">
          <img id="avatar-photo" alt="" style="display:block;width:60px;height:60px">
        </span>
        <span data-ouro-avatar-presence style="position:absolute;right:0;bottom:0">
          <svg id="avatar-presence" width="20" height="20"><rect width="20" height="20"></rect></svg>
        </span>
      </div>
      <div style="position:relative;width:60px;height:60px">
        <img id="other-photo" alt="" style="position:absolute;width:60px;height:60px">
        <svg id="other-mark" style="position:absolute;right:0;bottom:0" width="20" height="20"><rect width="20" height="20"></rect></svg>
      </div>`);
    const issues = clearance();
    expect(issues.filter((issue) => /avatar-photo.*avatar-presence/.test(issue.element))).toEqual([]);
    expect(issues.filter((issue) => /avatar-surface.*avatar-presence|avatar-presence.*avatar-surface/.test(issue.element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/other-photo.*other-mark/), detail: expect.stringMatching(/overlaps/) }),
    ]));
    page.querySelector<HTMLElement>("#avatar-surface")!.style.clipPath = "circle(40%)";
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/(?=.*avatar-surface)(?=.*avatar-presence)/), detail: expect.stringMatching(/overlaps/) }),
    ]));
  });

  it("recognizes an avatar's clipped presence notch at the edge of a scroller", () => {
    const page = render(`
      <div style="position:relative;width:60px;height:7px;overflow:hidden">
        <div data-ouro="avatar" style="position:absolute;top:-53px;width:60px;height:60px">
          <span id="edge-avatar-surface" data-ouro-avatar-surface data-ouro-bite style="position:absolute;inset:0;clip-path:path(evenodd, 'M0 0H60V60H0Z M38 38H60V60H38Z');background:gray"></span>
          <span data-ouro-avatar-presence style="position:absolute;right:0;bottom:0">
            <svg id="edge-avatar-presence" width="20" height="20"><rect width="20" height="20"></rect></svg>
          </span>
        </div>
      </div>`);
    const pair = (issue: { element: string }) => /edge-avatar-surface.*edge-avatar-presence|edge-avatar-presence.*edge-avatar-surface/.test(issue.element);
    expect(clearance().filter(pair)).toEqual([]);
    page.querySelector<HTMLElement>("#edge-avatar-surface")!.style.clipPath = "inset(0)";
    expect(clearance().filter(pair)).toEqual(expect.arrayContaining([
      expect.objectContaining({ detail: expect.stringMatching(/overlaps/) }),
    ]));
  });

  it("checks a presence notch outside the viewport without hiding an uncut surface", () => {
    const page = render(`
      <div id="offscreen-container" style="position:absolute;top:200vh">
        <div data-ouro="avatar" style="position:relative;width:60px;height:60px">
          <span id="offscreen-avatar-surface" data-ouro-avatar-surface data-ouro-bite style="position:absolute;inset:0;clip-path:path(evenodd, 'M0 0H60V60H0Z M38 38H60V60H38Z');background:gray"></span>
          <span data-ouro-avatar-presence style="position:absolute;right:0;bottom:0">
            <svg id="offscreen-avatar-presence" width="20" height="20"><rect width="20" height="20"></rect></svg>
          </span>
        </div>
      </div>`);
    const pair = (issue: { element: string }) => /offscreen-avatar-surface.*offscreen-avatar-presence|offscreen-avatar-presence.*offscreen-avatar-surface/.test(issue.element);
    expect(clearance().filter(pair)).toEqual([]);
    const avatar = page.querySelector<HTMLElement>('[data-ouro="avatar"]')!;
    avatar.style.transform = "translate(12px, -6px) rotate(21deg) scale(1.2, 0.8)";
    expect(clearance().filter(pair)).toEqual([]);
    avatar.style.transform = "none";
    avatar.style.translate = "12px -6px";
    avatar.style.rotate = "21deg";
    avatar.style.scale = "1.2 0.8";
    expect(clearance().filter(pair)).toEqual([]);
    const container = page.querySelector<HTMLElement>("#offscreen-container")!;
    container.style.transformOrigin = "0 0";
    container.style.transform = "rotate(-8deg)";
    expect(clearance().filter(pair)).toEqual([]);
    page.querySelector<HTMLElement>("#offscreen-avatar-surface")!.style.clipPath = "inset(0)";
    expect(clearance().filter(pair)).toEqual(expect.arrayContaining([
      expect.objectContaining({ detail: expect.stringMatching(/overlaps/) }),
    ]));
  });

  it("measures an offscreen circular notch against the whole presence mark", () => {
    const page = render(`
      <div data-ouro="avatar" style="position:absolute;top:200vh;width:60px;height:60px">
        <span id="round-notch" data-ouro-avatar-surface data-ouro-bite style="position:absolute;inset:0;background:gray;clip-path:shape(from 0 0, hline to 100%, vline to 100%, hline to 0, close, move to calc(100% + 6px) calc(100% - 10px), arc to calc(100% - 26px) calc(100% - 10px) of 16px, arc to calc(100% + 6px) calc(100% - 10px) of 16px, close)"></span>
        <span data-ouro-avatar-presence style="position:absolute;right:0;bottom:0">
          <svg id="round-notch-mark" width="20" height="20"><rect width="20" height="20"></rect></svg>
        </span>
      </div>`);
    const pair = (issue: { element: string }) => /svg#round-notch-mark/.test(issue.element) && /span#round-notch(?:\s|")/.test(issue.element);
    expect(clearance().filter(pair)).toEqual([]);
    page.querySelector<HTMLElement>('[data-ouro="avatar"]')!.style.transform = "rotate(-19deg) scale(0.9, 1.3)";
    expect(clearance().filter(pair)).toEqual([]);
    page.querySelector<HTMLElement>("#round-notch")!.style.clipPath = "shape(from 0 0, hline to 100%, vline to 100%, hline to 0, close, move to 100% calc(100% - 10px), arc to calc(100% - 20px) calc(100% - 10px) of 10px, arc to 100% calc(100% - 10px) of 10px, close)";
    expect(clearance().filter(pair)).toEqual(expect.arrayContaining([
      expect.objectContaining({ detail: expect.stringMatching(/overlaps/) }),
    ]));
  });

  it.each([
    ["shadow", "box-shadow:0 0 0 4px blue", ""],
    ["pseudo-element", "", '<style>.pseudo-ring:focus-visible::after{content:"";position:absolute;inset:-4px;border:2px solid blue;pointer-events:none}</style>'],
  ])("finds text crossing a focus ring drawn with a %s", (_kind, ring, css) => {
    const page = render(`
      ${css}
      <div style="display:flex;align-items:center">
        <span id="time" style="display:block;width:32px;white-space:nowrap;font:12px/20px monospace">10:45 am</span>
        <button id="bubble" class="pseudo-ring" style="position:relative;width:100px;height:40px;margin-left:4px;outline:none;${ring}">Message</button>
      </div>`);
    page.querySelector("button")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/time/), detail: expect.stringMatching(/focus ring/) }),
    ]));
  });

  it.each([
    ["black", true],
    ["red", true],
    ["transparent", false],
  ])("measures a %s focus outline only when it is painted", (color, painted) => {
    const page = render(`
      <style>#color-ring:focus-visible { outline:2px solid ${color}; outline-offset:2px }</style>
      <div style="position:relative;height:60px">
        <button id="color-ring" style="position:absolute;left:60px;top:10px;width:100px;height:40px"></button>
        <div id="color-crossing" style="position:absolute;z-index:2;left:55px;top:15px;width:8px;height:15px;background:gray"></div>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#color-ring"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    page.querySelector<HTMLButtonElement>("#color-ring")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance().some(({ element, detail }) => /color-crossing.*color-ring/.test(element) && /focus ring/.test(detail))).toBe(painted);
  });

  it("does not report a screen-reader-only control's clipped focus outline", () => {
    const page = render(`
      <style>#hidden-input:focus-visible { outline:2px solid blue }</style>
      <div style="position:relative;height:40px">
        <input id="hidden-input" class="sr-only" style="position:absolute;left:20px;top:10px;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)">
        <div id="hidden-backdrop" style="position:absolute;z-index:2;left:16px;top:6px;width:12px;height:12px;background:gray"></div>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#hidden-input"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    page.querySelector<HTMLInputElement>("#hidden-input")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance().filter(({ element, detail }) => /hidden-backdrop.*hidden-input/.test(element) && /focus ring/.test(detail))).toEqual([]);
  });

  it("measures only the focus outline visible through its clipping ancestor", () => {
    const page = render(`
      <style>#clipped-ring:focus-visible { outline:2px solid blue; outline-offset:2px }</style>
      <div style="position:relative;height:80px">
        <div style="position:absolute;left:20px;top:0;width:80px;height:60px;overflow:hidden">
          <button id="clipped-ring" style="position:absolute;left:0;top:10px;width:40px;height:30px"></button>
        </div>
        <div id="ring-paint" style="position:absolute;z-index:2;left:16px;top:15px;width:3px;height:10px;background:gray"></div>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#clipped-ring"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    page.querySelector<HTMLButtonElement>("#clipped-ring")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    const issues = () => clearance().filter(({ element, detail }) => /ring-paint.*clipped-ring/.test(element) && /focus ring/.test(detail));
    expect(issues()).toEqual([]);
    page.querySelector<HTMLElement>("#ring-paint")!.style.left = "62px";
    expect(issues()).toHaveLength(1);
  });

  it.each([
    ["pseudo-element", "#ring-neighbor::before { content:''; position:absolute; inset:0; background:red }", "left:55px;width:8px"],
    ["shadow", "#ring-neighbor { background:red; box-shadow:0 0 0 7px red }", "left:45px;width:8px"],
    ["distant pseudo-element", "#ring-neighbor::before { content:''; position:absolute; left:56px; top:0; width:8px; height:15px; background:red }", "left:0;width:8px"],
    ["distant shadow", "#ring-neighbor { background:red; box-shadow:56px 0 0 red }", "left:0;width:8px"],
  ])("finds a neighboring %s crossing a focus ring", (_kind, paint, geometry) => {
    const page = render(`
      <style>
        #ring-control:focus-visible { outline:2px solid blue; outline-offset:2px }
        ${paint}
      </style>
      <div style="position:relative;height:60px">
        <button id="ring-control" style="position:absolute;z-index:1;left:60px;top:10px;width:100px;height:40px;border:0;background:transparent"></button>
        <div id="ring-neighbor" style="position:absolute;z-index:2;${geometry};top:15px;height:15px;pointer-events:none"></div>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#ring-control"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    expect(focusState(target.ref)).toBe(true);
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/ring-neighbor.*ring-control/), detail: expect.stringMatching(/focus ring/) }),
    ]));
    page.querySelector<HTMLButtonElement>("#ring-control")!.blur();
  });

  it("does not mistake paint behind a focus ring for a crossing", () => {
    const page = render(`
      <style>#front-control:focus-visible { outline:2px solid blue; outline-offset:2px }</style>
      <div style="position:relative;isolation:isolate;height:60px">
        <button id="front-control" style="position:absolute;left:60px;top:10px;width:100px;height:40px;border:0;background:transparent"></button>
        <div id="back-paint" style="position:absolute;z-index:-1;left:55px;top:15px;width:8px;height:15px;background:red"></div>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#front-control"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    expect(focusState(target.ref)).toBe(true);
    expect(clearance().filter((issue) => /back-paint.*front-control/.test(issue.element) && /focus ring/.test(issue.detail))).toEqual([]);
    page.querySelector<HTMLButtonElement>("#front-control")!.blur();
  });

  it("distinguishes a normal-flow shadow behind a focus ring from one raised over it", () => {
    const page = render(`
      <style>#shadow-ring:focus-visible { outline:2px solid blue; outline-offset:2px }</style>
      <div style="display:grid;gap:16px;width:160px">
        <div id="shadow-card" style="height:40px;background:white;box-shadow:0 12px 12px 8px gray"></div>
        <button id="shadow-ring" style="position:relative;isolation:isolate;height:40px">Action</button>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#shadow-ring"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    expect(focusState(target.ref)).toBe(true);
    const crossing = () => clearance().filter((issue) => /shadow-card.*shadow-ring/.test(issue.element) && /focus ring/.test(issue.detail));
    expect(crossing()).toEqual([]);
    const card = page.querySelector<HTMLElement>("#shadow-card")!;
    card.style.position = "relative";
    card.style.zIndex = "2";
    expect(crossing()).toHaveLength(1);
    page.querySelector<HTMLButtonElement>("#shadow-ring")!.blur();
  });

  it("distinguishes a normal-flow picture behind a focus ring from one raised over it", () => {
    const page = render(`
      <style>#picture-ring:focus-visible { outline:2px solid blue; outline-offset:2px }</style>
      <div style="position:relative;width:160px;height:60px">
        <svg id="ring-picture" width="65" height="40"><rect width="65" height="40"></rect></svg>
        <button id="picture-ring" style="position:absolute;left:60px;top:0;width:80px;height:40px">Action</button>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#picture-ring"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    expect(focusState(target.ref)).toBe(true);
    const crossing = () => clearance().filter((issue) => /ring-picture.*picture-ring/.test(issue.element) && /focus ring/.test(issue.detail));
    expect(crossing()).toEqual([]);
    const picture = page.querySelector<SVGElement>("#ring-picture")!;
    picture.style.position = "relative";
    picture.style.zIndex = "2";
    expect(crossing()).toHaveLength(1);
    page.querySelector<HTMLButtonElement>("#picture-ring")!.blur();
  });

  it("distinguishes normal-flow paint behind a positioned focus ring from a later overlay", () => {
    const page = render(`
      <style>#overlay-control:focus-visible, #static-control:focus-visible { outline:2px solid blue; outline-offset:2px }</style>
      <div style="position:relative;width:180px;height:80px">
        <div id="under-picture" style="width:160px;height:60px;background:gray"></div>
        <button id="overlay-control" style="position:absolute;left:60px;top:10px;width:40px;height:40px;background:white"></button>
        <div id="over-paint" style="position:absolute;left:57px;top:15px;width:5px;height:15px;background:red"></div>
      </div>
      <div style="position:relative;width:180px;height:80px">
        <div id="earlier-overlay" style="position:absolute;left:57px;top:15px;width:5px;height:15px;background:red"></div>
        <button id="static-control" style="display:block;margin-left:60px;margin-top:10px;width:40px;height:40px;background:white"></button>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#overlay-control"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    expect(focusState(target.ref)).toBe(true);
    const rings = clearance().filter(({ detail }) => detail.includes("focus ring"));
    expect(rings.filter(({ element }) => /under-picture.*overlay-control/.test(element))).toEqual([]);
    expect(rings).toEqual(expect.arrayContaining([expect.objectContaining({ element: expect.stringMatching(/over-paint.*overlay-control/) })]));
    page.querySelector<HTMLButtonElement>("#overlay-control")!.blur();
    const later = markStateTargets().find(({ element }) => element.includes("#static-control"))!;
    findThemeIssues({ focusRef: later.ref, captureFocus: true });
    expect(focusState(later.ref)).toBe(true);
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/earlier-overlay.*static-control/), detail: expect.stringMatching(/focus ring/) }),
    ]));
    page.querySelector<HTMLButtonElement>("#static-control")!.blur();
  });

  it("allows a backing painted behind a sibling label without hiding foreground collisions", () => {
    render(`
      <div style="position:relative;isolation:isolate;width:120px;height:40px">
        <span id="back-label" style="position:relative">Label</span>
        <span id="backing" style="position:absolute;z-index:-1;inset:0;background:gray"></span>
      </div>
      <div style="position:relative;isolation:isolate;width:120px;height:40px">
        <span id="front-label" style="position:relative">Label</span>
        <span id="covering" style="position:absolute;z-index:1;inset:0;background:gray"></span>
      </div>`);
    const issues = clearance();
    expect(issues.filter((issue) => /(?=.*back-label)(?=.*backing)/.test(issue.element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/(?=.*front-label)(?=.*covering)/) }),
    ]));
  });

  it("uses the theme's smallest spacing step for separate surfaces", () => {
    document.documentElement.style.setProperty("--spacing", "8px");
    render('<div style="display:flex;gap:1px"><div id="first" style="width:40px;height:24px;background:#ddd"></div><div id="second" style="width:40px;height:24px;background:#ddd"></div></div>');
    const issues = findLayoutIssues({ clearance: true }).filter((issue) => issue.rule === "clearance");
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/first.*second/), detail: expect.stringMatching(/1px.*4px/) }),
    ]));
  });

  it("measures clearance between diagonally adjacent painted corners", () => {
    document.documentElement.style.setProperty("--spacing", "8px");
    render(`
      <div style="position:relative;width:100px;height:100px">
        <div id="diagonal-first" style="position:absolute;left:0;top:0;width:40px;height:40px;background:gray"></div>
        <div id="diagonal-second" style="position:absolute;left:40.5px;top:40.5px;width:40px;height:40px;background:gray"></div>
      </div>`);
    expect(findLayoutIssues({ clearance: true })).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: "clearance", element: expect.stringMatching(/diagonal-first.*diagonal-second/), detail: expect.stringMatching(/0\.7px.*4px/) }),
    ]));
  });

  it("measures a single painted border edge rather than its transparent box", () => {
    document.documentElement.style.setProperty("--spacing", "8px");
    render(`
      <div style="position:relative;width:200px;height:50px">
        <div id="near-edge" style="position:absolute;left:0;top:0;box-sizing:border-box;width:40px;height:40px;border-right:1px solid black"></div>
        <div id="near-surface" style="position:absolute;left:41px;top:0;width:40px;height:40px;background:gray"></div>
        <div id="far-edge" style="position:absolute;left:100px;top:0;box-sizing:border-box;width:40px;height:40px;border-left:1px solid black"></div>
        <div id="far-surface" style="position:absolute;left:141px;top:0;width:40px;height:40px;background:gray"></div>
      </div>`);
    const issues = findLayoutIssues({ clearance: true }).filter((issue) => issue.rule === "clearance");
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/near-edge.*near-surface/), detail: expect.stringMatching(/1px.*4px/) }),
    ]));
    expect(issues.filter((issue) => /far-edge.*far-surface/.test(issue.element))).toEqual([]);
  });

  it("measures a one-pixel divider against a neighboring surface", () => {
    document.documentElement.style.setProperty("--spacing", "8px");
    render(`
      <div style="position:relative;width:80px;height:50px">
        <div id="thin-divider" style="position:absolute;left:0;top:0;width:40px;height:1px;background:gray"></div>
        <div id="below-divider" style="position:absolute;left:0;top:2px;width:40px;height:40px;background:gray"></div>
      </div>`);
    expect(findLayoutIssues({ clearance: true })).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: "clearance", element: expect.stringMatching(/thin-divider.*below-divider/), detail: expect.stringMatching(/1px.*4px/) }),
    ]));
  });

  it("does not measure a painted edge clipped away by its container", () => {
    document.documentElement.style.setProperty("--spacing", "8px");
    render(`
      <div style="position:relative;width:120px;height:40px">
        <div id="outside-surface" style="position:absolute;left:29px;top:0;width:10px;height:40px;background:gray"></div>
        <div style="position:absolute;left:50px;top:0;width:30px;height:40px;overflow:hidden">
          <div id="clipped-edge" style="position:absolute;left:-10px;top:0;box-sizing:border-box;width:40px;height:40px;border-left:1px solid black"></div>
        </div>
      </div>`);
    const issues = findLayoutIssues({ clearance: true }).filter((issue) => issue.rule === "clearance");
    expect(issues.filter((issue) => /outside-surface.*clipped-edge/.test(issue.element))).toEqual([]);
  });

  it("leaves a badge on an icon, a backed chip on a picture and an opaque popup over the page alone", () => {
    render(`
      <div style="position:relative;width:24px;height:24px">
        <svg width="24" height="24"><circle cx="12" cy="12" r="10" fill="gray"></circle></svg>
        <span style="position:absolute;top:-5px;right:-5px;background:#b11;color:white;border-radius:20px;padding:1px 4px">3</span>
      </div>
      <div style="position:relative;width:120px;height:80px;margin-top:24px">
        <svg width="120" height="80"><rect width="120" height="80" fill="gray"></rect></svg>
        <span style="position:absolute;left:8px;top:8px;background:white;padding:4px">Label</span>
      </div>
      <section style="position:relative;margin-top:24px;height:80px">
        <p style="margin:0">Words behind a popup</p>
        <div role="dialog" style="position:absolute;top:0;left:0;width:160px;height:60px;background:white">Popup words</div>
      </section>`);
    expect(clearance()).toEqual([]);
  });

  it("leaves an opaque floating toolbar over its row alone", () => {
    render(`
      <div style="position:relative;width:240px;height:80px">
        <p id="row-text" style="margin:0">Row content under the tools</p>
        <div id="tools" role="toolbar" style="position:absolute;left:0;top:0;width:80px;height:24px;background:white">
          <button>Action</button>
        </div>
      </div>`);
    expect(clearance().filter((issue) => /row-text.*tools|row-text.*button/.test(issue.element))).toEqual([]);
    expect(findOverlaps({ currentOnly: true }).filter((issue) => /row-text.*button/.test(issue.element))).toEqual([]);
  });

  it("recognizes a menu over later page content without hiding paint raised above it", () => {
    const page = render(`
      <div style="position:relative;isolation:isolate;width:180px;height:60px">
        <div id="early-menu" role="menu" style="position:absolute;inset:0 auto auto 0;width:120px;height:40px;background:white">Menu words</div>
        <p id="later-content" style="margin:0;width:120px;height:40px;background:gray">Page words</p>
      </div>`);
    const menu = page.querySelector<HTMLElement>("#early-menu")!;
    const content = page.querySelector<HTMLElement>("#later-content")!;
    const box = content.getBoundingClientRect();
    const top = () => document.elementFromPoint(box.left + 5, box.top + 5);
    const pair = ({ element }: { element: string }) => /early-menu.*later-content|later-content.*early-menu/.test(element);
    expect(top()?.closest("#early-menu")).toBe(menu);
    expect(findOverlaps({ currentOnly: true }).filter(pair)).toEqual([]);
    expect(clearance().filter(pair)).toEqual([]);

    content.style.position = "relative";
    content.style.zIndex = "2";
    expect(top()?.closest("#later-content")).toBe(content);
    expect(findOverlaps({ currentOnly: true }).filter(pair)).not.toEqual([]);
    expect(clearance().filter(pair)).not.toEqual([]);
  });

  it("treats a tooltip as an overlay while still judging gaps inside it", () => {
    render(`
      <div style="display:flex;align-items:center">
        <button id="trigger" style="width:60px;height:40px;background:gray">Action</button>
        <div id="tip" role="tooltip" style="display:flex;margin-left:4px">
          <div id="tip-first" style="width:32px;height:24px;background:black"></div>
          <div id="tip-second" style="width:32px;height:24px;margin-left:4px;background:black"></div>
        </div>
      </div>`);
    const issues = findLayoutIssues({}).filter((issue) => issue.rule === "near-miss");
    expect(issues.filter((issue) => /trigger/.test(issue.element) && /tip-/.test(issue.element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/tip-first.*tip-second/) }),
    ]));
  });

  it("visits rows and focusable controls, including photo rows with hover handlers", () => {
    render(`
      <div id="photo-row" style="display:flex">
        <span id="photo" role="img" aria-label="Group" style="display:inline-flex;width:80px;height:40px">
          <span id="photo-slice" style="display:block;width:40px;height:40px"></span>
        </span>
        <span data-ouro="avatar" role="img" aria-label="Avatar" style="display:inline-flex;width:120px;height:40px">
          <span id="avatar-slice" style="display:block;width:40px;height:40px"></span>
          <div id="nested-row" role="row" style="width:40px;height:40px"></div>
          <button id="photo-control">Action</button>
        </span>
        <span id="focusable-image" role="img" aria-label="Focusable" tabindex="0" style="display:inline-block;width:40px;height:40px"></span>
      </div>`);
    const targets = markStateTargets();
    expect(targets.some(({ element, row }) => row && element.includes("#photo-row"))).toBe(true);
    expect(targets.some(({ element, row }) => row && element.includes("span#photo "))).toBe(true);
    expect(targets.some(({ element, focus }) => focus && element.includes("#focusable-image"))).toBe(true);
    expect(targets.some(({ element, focus }) => focus && element.includes("#photo-control"))).toBe(true);
    expect(targets.some(({ element, row }) => row && element.includes("#photo-slice"))).toBe(true);
    expect(targets.some(({ element, row }) => row && element.includes("#avatar-slice"))).toBe(true);
    expect(targets.some(({ element, row }) => row && element.includes("#nested-row"))).toBe(true);
  });

  it("checks an avatar whose hover handler reveals content", async () => {
    const page = render('<span data-ouro="avatar" id="hover-avatar" role="img" style="display:inline-block;width:80px;height:40px"></span>');
    page.querySelector("#hover-avatar")!.addEventListener("mouseenter", (event) => {
      (event.currentTarget as HTMLElement).insertAdjacentHTML("beforeend", '<span style="display:block">Revealed</span>');
    });
    const target = markStateTargets().find(({ element }) => element.includes("#hover-avatar"));
    expect(target).toBeDefined();
    expect((await changesOnHover(target!.ref, true)).revealed).toBe(true);
  });

  it("rechecks a hover-dependent scope boundary on the fast path", async () => {
    if (!("CSSScopeRule" in window)) return;
    const page = render(`
      <style>@scope (#scoped-row:hover) { #scoped-paint { background: black } }</style>
      <div id="scoped-row" style="width:160px;height:40px">
        <span id="scoped-paint" style="display:block;width:40px;height:40px"></span>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#scoped-row"))!;
    expect((await changesOnHover(target.ref, true)).paint).toBe(true);
    page.remove();
  });

  it("reuses a checked hover only when another target draws the identical state", async () => {
    const page = render(`
      <style>#cache-reveal { opacity:0 } #cache-row:hover #cache-reveal { opacity:1 }</style>
      <div id="cache-row" style="display:flex">
        <div id="cache-first" style="width:40px;height:40px"></div>
        <div id="cache-second" style="width:40px;height:40px"></div>
        <div id="cache-reveal" style="width:40px;height:40px;background:gray">Action</div>
      </div>`);
    const targets = markStateTargets();
    const first = targets.find(({ element }) => element.includes("#cache-first"))!;
    const second = targets.find(({ element }) => element.includes("#cache-second"))!;
    await commands.prepareStoryPointer();
    await commands.parkStoryPointer();
    rememberState();
    stateChanges({ capture: true, fast: true });
    try {
      rememberState();
      await commands.moveStoryPointer(statePoint(first.ref)!);
      expect(stateChanges({ finish: first.ref, fast: true, hover: true })).toMatchObject({ paint: true, revealed: true });
      restoreState();
      rememberState();
      await commands.moveStoryPointer(statePoint(second.ref)!);
      expect(stateChanges({ finish: second.ref, fast: true, hover: true })).toMatchObject({ equivalent: true, revealed: true });
      restoreState();
      page.querySelector("#cache-reveal")!.textContent = "Changed";
      rememberState();
      await commands.moveStoryPointer(statePoint(first.ref)!);
      expect(stateChanges({ finish: first.ref, fast: true, hover: true }).equivalent).not.toBe(true);
      restoreState();
    } finally {
      await commands.parkStoryPointer();
      restoreState();
    }
  });

  it("rechecks an equivalent hover when a paused animation changes its paint", async () => {
    const page = render(`
      <div style="display:flex">
        <div id="animation-first" style="width:40px;height:40px"></div>
        <div id="animation-second" style="width:40px;height:40px"></div>
      </div>
      <div id="animation-paint" style="width:40px;height:40px"></div>`);
    const animation = page.querySelector("#animation-paint")!.animate([{ backgroundColor: "white" }, { backgroundColor: "white" }], 100_000);
    animation.pause();
    animation.currentTime = 500;
    const targets = markStateTargets();
    const first = targets.find(({ element }) => element.includes("#animation-first"))!;
    const second = targets.find(({ element }) => element.includes("#animation-second"))!;
    await commands.prepareStoryPointer();
    await commands.parkStoryPointer();
    rememberState();
    stateChanges({ capture: true, fast: true });
    try {
      rememberState();
      await commands.moveStoryPointer(statePoint(first.ref)!);
      stateChanges({ finish: first.ref, fast: true, hover: true });
      restoreState();
      (animation.effect as KeyframeEffect).setKeyframes([{ backgroundColor: "black" }, { backgroundColor: "black" }]);
      rememberState();
      await commands.moveStoryPointer(statePoint(second.ref)!);
      const changed = stateChanges({ finish: second.ref, fast: true, hover: true });
      expect(changed.equivalent).not.toBe(true);
      expect(changed.paint).toBe(true);
      restoreState();
    } finally {
      animation.cancel();
      await commands.parkStoryPointer();
      restoreState();
    }
  });

  it.each([
    ["visibility", 'style="visibility:hidden"', (el: HTMLElement) => { el.style.visibility = "visible"; }, true],
    ["visible attributes", "", (el: HTMLElement) => { el.setAttribute("aria-label", "Revealed"); }, true],
    ["hidden attributes", 'style="visibility:hidden"', (el: HTMLElement) => { el.setAttribute("aria-label", "Hidden"); }, false],
    ["added controls", "", (el: HTMLElement) => { el.insertAdjacentHTML("beforeend", "<button>New</button>"); }, true],
    ["removed controls", "", (el: HTMLElement) => { el.remove(); }, true],
  ] as const)("discovers %s without reading paint that another partition will judge", (_name, attrs, change, revealed) => {
    const markup = `<div id="discovery-row" style="width:160px;height:40px"><button id="discovery-action" ${attrs}>Action</button></div>`;
    const page = render(markup);
    const computed = window.getComputedStyle;
    let pseudoReads = 0;
    try {
      rememberState();
      stateChanges({ capture: true });
      change(page.querySelector<HTMLElement>("#discovery-action")!);
      const expected = stateChanges(false).revealed;
      page.innerHTML = markup;
      stateChanges({ capture: true });
      change(page.querySelector<HTMLElement>("#discovery-action")!);
      window.getComputedStyle = function (element, pseudo) {
        if (pseudo) pseudoReads++;
        return computed.call(window, element, pseudo);
      };
      expect(stateChanges({ discoverOnly: true }).revealed).toBe(expected);
      expect(expected).toBe(revealed);
      expect(pseudoReads).toBe(0);
    } finally {
      window.getComputedStyle = computed;
      restoreState();
    }
  });

  it("reuses identical hover discoveries without dropping their revealed controls", async () => {
    render(`
      <style>#discovery-reveal { visibility:hidden } #discovery-parent:hover #discovery-reveal { visibility:visible }</style>
      <div id="discovery-parent" style="display:flex">
        <div id="discovery-first" style="width:40px;height:40px"></div>
        <div id="discovery-second" style="width:40px;height:40px"></div>
        <button id="discovery-reveal">Action</button>
      </div>`);
    const targets = markStateTargets();
    const first = targets.find(({ element }) => element.includes("#discovery-first"))!;
    const second = targets.find(({ element }) => element.includes("#discovery-second"))!;
    await commands.prepareStoryPointer();
    await commands.parkStoryPointer();
    rememberState();
    stateChanges({ capture: true, fast: true });
    try {
      rememberState();
      await commands.moveStoryPointer(statePoint(first.ref)!);
      expect(stateChanges({ finish: first.ref, fast: true, hover: true, discoverOnly: true }).revealed).toBe(true);
      restoreState();
      rememberState();
      await commands.moveStoryPointer(statePoint(second.ref)!);
      expect(stateChanges({ finish: second.ref, fast: true, hover: true, discoverOnly: true })).toMatchObject({ equivalent: true, revealed: true });
      restoreState();
    } finally {
      await commands.parkStoryPointer();
      restoreState();
    }
  });

  it("rechecks hover selectors for elements mounted after the initial snapshot", async () => {
    const page = render(`
      <style>#mount-first:hover ~ #mount-reveal strong { color:red }</style>
      <div style="display:flex">
        <div id="mount-first" style="width:40px;height:40px"></div>
        <div id="mount-second" style="width:40px;height:40px"></div>
        <div id="mount-reveal" style="width:60px;height:40px"></div>
      </div>`);
    const targets = markStateTargets();
    const first = targets.find(({ element }) => element.includes("#mount-first"))!;
    const second = targets.find(({ element }) => element.includes("#mount-second"))!;
    await commands.prepareStoryPointer();
    await commands.parkStoryPointer();
    rememberState();
    stateChanges({ capture: true, fast: true });
    try {
      rememberState();
      await commands.moveStoryPointer(statePoint(first.ref)!);
      page.querySelector("#mount-reveal")!.innerHTML = "<strong>New</strong>";
      expect(stateChanges({ finish: first.ref, fast: true, hover: true }).added).toBe(true);
      restoreState();
      rememberState();
      await commands.moveStoryPointer(statePoint(second.ref)!);
      const changed = stateChanges({ finish: second.ref, fast: true, hover: true });
      expect(changed.equivalent).not.toBe(true);
      expect(changed.paint).toBe(true);
      restoreState();
    } finally {
      await commands.parkStoryPointer();
      restoreState();
    }
  });

  it("rechecks a hover handler that changes a form value without changing the DOM", async () => {
    const page = render('<div id="value-row" style="width:160px;height:40px">Row</div><input value="before">');
    const row = page.querySelector<HTMLElement>("#value-row")!;
    const input = page.querySelector<HTMLInputElement>("input")!;
    row.addEventListener("mouseenter", () => { input.value = "after"; });
    const target = markStateTargets().find(({ element }) => element.includes("#value-row"))!;
    expect((await changesOnHover(target.ref, true)).layout).toBe(true);
  });

  it("checks a validity change made by a hover handler without changing the form value", async () => {
    const page = render(`
      <style>#validity-input:invalid { transform:translateX(10px) }</style>
      <div id="validity-row" style="width:160px;height:40px">Row</div><input id="validity-input" value="before">`);
    const input = page.querySelector<HTMLInputElement>("#validity-input")!;
    page.querySelector("#validity-row")!.addEventListener("mouseenter", () => input.setCustomValidity("Invalid"));
    const target = markStateTargets().find(({ element }) => element.includes("#validity-row"))!;
    expect((await changesOnHover(target.ref, true)).layout).toBe(true);
  });

  it("checks a light-DOM child's paint changed by a closed shadow root on hover", async () => {
    const page = render('<div id="shadow-row" style="width:160px;height:40px"><span style="display:inline-block;transform:translateX(var(--offset,0px))">Text</span></div>');
    page.querySelector("#shadow-row")!.attachShadow({ mode: "closed" }).innerHTML = "<style>:host(:hover){--offset:10px}</style><slot></slot>";
    const target = markStateTargets().find(({ element }) => element.includes("#shadow-row"))!;
    expect((await changesOnHover(target.ref)).layout).toBe(true);
  });

  it("rechecks paint when hover cancels a finished animation", async () => {
    const page = render('<div id="animation-row" style="width:160px;height:40px">Row</div>');
    const row = page.querySelector<HTMLElement>("#animation-row")!;
    const animation = row.animate([{ transform: "translateX(10px)" }, { transform: "translateX(10px)" }], { duration: 1, fill: "forwards" });
    await animation.finished;
    row.addEventListener("mouseenter", () => animation.cancel());
    const target = markStateTargets().find(({ element }) => element.includes("#animation-row"))!;
    expect((await changesOnHover(target.ref, true)).layout).toBe(true);
  });

  it("rechecks a hover that changes a stylesheet through CSSOM", async () => {
    const page = render('<style>#cssom-target { width:20px;height:20px }</style><div id="cssom-row" style="width:160px;height:40px">Row</div><div id="cssom-target"></div>');
    const sheet = page.querySelector<HTMLStyleElement>("style")!.sheet!;
    page.querySelector("#cssom-row")!.addEventListener("mouseenter", () => {
      sheet.insertRule("#cssom-target { transform:translateX(10px) }", sheet.cssRules.length);
    });
    const target = markStateTargets().find(({ element }) => element.includes("#cssom-row"))!;
    expect(await changesOnHover(target.ref, true)).toMatchObject({ layout: true, stylesheets: true });
  });

  it("uses newly inserted hover selectors after an earlier state snapshot", async () => {
    const page = render('<style>#cache-paint { width:20px;height:20px }</style><div id="cache-style-row" style="width:160px;height:40px">Row</div><div id="cache-paint">Paint</div>');
    const target = markStateTargets().find(({ element }) => element.includes("#cache-style-row"))!;
    expect((await changesOnHover(target.ref, true)).paint).toBe(false);
    const sheet = page.querySelector<HTMLStyleElement>("style")!.sheet!;
    sheet.insertRule("#cache-style-row:hover + #cache-paint { color:red }", sheet.cssRules.length);
    expect((await changesOnHover(target.ref, true)).paint).toBe(true);
  });

  it("reconsiders a cached hover selector when a matching element is mounted", async () => {
    const page = render('<style>#cache-mount:hover .cache-new { color:red }</style><div id="cache-mount" style="width:160px;height:40px">Row</div>');
    const target = markStateTargets().find(({ element }) => element.includes("#cache-mount"))!;
    expect((await changesOnHover(target.ref, true)).paint).toBe(false);
    page.querySelector("#cache-mount")!.insertAdjacentHTML("beforeend", '<span class="cache-new">New</span>');
    expect((await changesOnHover(target.ref, true)).paint).toBe(true);
  });

  it("notices a hover that changes which selector in a list wins", async () => {
    render(`
      <style>#specific-row:hover, .specific-row { background:red } .specific-row { background:blue }</style>
      <div id="specific-row" class="specific-row" style="width:80px;height:40px"></div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#specific-row"))!;
    expect((await changesOnHover(target.ref, true)).paint).toBe(true);
  });

  it("rechecks the elements affected by hover without rereading unrelated styles", async () => {
    const page = render(`
      <style>#fast-control:hover + #fast-dependent { color:red }</style>
      <button id="fast-control" style="width:80px;height:40px">Action</button>
      <div id="fast-dependent"><span>Dependent</span></div>
      <div id="fast-unrelated">Unrelated</div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#fast-control"))!;
    const unrelated = page.querySelector("#fast-unrelated")!;
    const computed = window.getComputedStyle;
    let unrelatedReads = 0;
    window.getComputedStyle = function (element, pseudo) {
      if (element === unrelated) unrelatedReads++;
      return computed.call(window, element, pseudo);
    };
    await commands.prepareStoryPointer();
    await commands.parkStoryPointer();
    rememberState();
    try {
      stateChanges({ capture: true, fast: true });
      unrelatedReads = 0;
      await commands.moveStoryPointer(statePoint(target.ref)!);
      expect(stateChanges({ finish: target.ref, fast: true }).paint).toBe(true);
      expect(unrelatedReads).toBe(0);
    } finally {
      window.getComputedStyle = computed;
      await commands.parkStoryPointer();
      restoreState();
    }
  });

  it("rechecks resized containers and their descendants without rereading unrelated styles", async () => {
    const page = render(`
      <style>
        #resize-container { container-type:inline-size; width:80px }
        #resize-trigger:hover + #resize-container { width:160px }
        @container (min-width:120px) { #resize-child { color:red } }
      </style>
      <button id="resize-trigger" style="width:80px;height:40px">Action</button>
      <div id="resize-container"><span id="resize-child">Dependent</span></div>
      <div id="resize-unrelated" style="position:absolute;top:200px">Unrelated</div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#resize-trigger"))!;
    const unrelated = page.querySelector("#resize-unrelated")!;
    const computed = window.getComputedStyle;
    let unrelatedReads = 0;
    await commands.prepareStoryPointer();
    await commands.parkStoryPointer();
    rememberState();
    try {
      stateChanges({ capture: true, fast: true });
      await commands.moveStoryPointer(statePoint(target.ref)!);
      window.getComputedStyle = function (element, pseudo) {
        if (element === unrelated) unrelatedReads++;
        return computed.call(window, element, pseudo);
      };
      expect(stateChanges({ finish: target.ref, fast: true })).toMatchObject({ layout: true, paint: true });
      expect(unrelatedReads).toBe(0);
    } finally {
      window.getComputedStyle = computed;
      await commands.parkStoryPointer();
      restoreState();
    }
  });

  it("notices reparenting that preserves the element order and geometry", () => {
    const page = render(`
      <style>#new-parent:has(#moving-child) { background:red }</style>
      <div id="new-parent" style="position:fixed;left:0;top:0;width:40px;height:40px"></div>
      <div id="moving-child" style="position:fixed;left:0;top:0;width:20px;height:20px"></div>`);
    stateChanges({ capture: true, fast: true });
    page.querySelector("#new-parent")!.append(page.querySelector("#moving-child")!);
    expect(stateChanges({ fast: true }).paint).toBe(true);
  });

  it("rechecks a nested hover selector without rereading unrelated styles", async () => {
    const page = render(`
      <style>
        #nested-host, #other-host {
          @media (min-width: 1px) {
            & #nested-control[data-code="a&b"] {
              &:hover + #nested-dependent { color:red }
            }
          }
        }
      </style>
      <div id="nested-host">
        <button id="nested-control" data-code="a&b" style="width:80px;height:40px">Action</button>
        <div id="nested-dependent">Dependent</div>
      </div>
      <div id="nested-unrelated">Unrelated</div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#nested-control"))!;
    const unrelated = page.querySelector("#nested-unrelated")!;
    const computed = window.getComputedStyle;
    let unrelatedReads = 0;
    await commands.prepareStoryPointer();
    await commands.parkStoryPointer();
    rememberState();
    try {
      stateChanges({ capture: true, fast: true });
      window.getComputedStyle = function (element, pseudo) {
        if (element === unrelated) unrelatedReads++;
        return computed.call(window, element, pseudo);
      };
      await commands.moveStoryPointer(statePoint(target.ref)!);
      expect(stateChanges({ finish: target.ref, fast: true }).paint).toBe(true);
      expect(unrelatedReads).toBe(0);
    } finally {
      window.getComputedStyle = computed;
      await commands.parkStoryPointer();
      restoreState();
    }
  });

  it("keeps the fast comparison when a selector's attribute contains pseudo-element text", async () => {
    const page = render(`
      <style>#literal-trigger[data-example="::after"]:hover::before { content:"Preview"; color:red }</style>
      <button id="literal-trigger" data-example="::after" style="width:80px;height:40px">Action</button>
      <div id="literal-unrelated">Unrelated</div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#literal-trigger"))!;
    const unrelated = page.querySelector("#literal-unrelated")!;
    const computed = window.getComputedStyle;
    let unrelatedReads = 0;
    await commands.prepareStoryPointer();
    await commands.parkStoryPointer();
    rememberState();
    try {
      stateChanges({ capture: true, fast: true });
      window.getComputedStyle = function (element, pseudo) {
        if (element === unrelated) unrelatedReads++;
        return computed.call(window, element, pseudo);
      };
      await commands.moveStoryPointer(statePoint(target.ref)!);
      expect(stateChanges({ finish: target.ref, fast: true }).paint).toBe(true);
      expect(unrelatedReads).toBe(0);
    } finally {
      window.getComputedStyle = computed;
      await commands.parkStoryPointer();
      restoreState();
    }
  });

  it("tracks a hover in a forgiving selector list containing a pseudo-element", async () => {
    const page = render(`
      <style>:is(#list-trigger::before, #list-trigger:hover) + #list-dependent { color:red }</style>
      <button id="list-trigger" style="width:80px;height:40px">Action</button>
      <div id="list-dependent">Dependent</div>
      <div id="list-unrelated">Unrelated</div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#list-trigger"))!;
    const unrelated = page.querySelector("#list-unrelated")!;
    const computed = window.getComputedStyle;
    let unrelatedReads = 0;
    await commands.prepareStoryPointer();
    await commands.parkStoryPointer();
    rememberState();
    try {
      stateChanges({ capture: true, fast: true });
      window.getComputedStyle = function (element, pseudo) {
        if (element === unrelated) unrelatedReads++;
        return computed.call(window, element, pseudo);
      };
      await commands.moveStoryPointer(statePoint(target.ref)!);
      expect(stateChanges({ finish: target.ref, fast: true }).paint).toBe(true);
      expect(unrelatedReads).toBe(0);
    } finally {
      window.getComputedStyle = computed;
      await commands.parkStoryPointer();
      restoreState();
    }
  });

  it("rechecks focus-dependent paint without rereading unrelated styles", () => {
    const page = render(`
      <style>#fast-focus:focus-visible + #focus-dependent { color:red }</style>
      <button id="fast-focus" style="width:80px;height:40px">Action</button>
      <div id="focus-dependent"><span>Dependent</span></div>
      <div id="focus-unrelated">Unrelated</div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#fast-focus"))!;
    const unrelated = page.querySelector("#focus-unrelated")!;
    const modality = document.documentElement.getAttribute("data-ouro-modality");
    const computed = window.getComputedStyle;
    let unrelatedReads = 0;
    try {
      document.documentElement.removeAttribute("data-ouro-modality");
      rememberState();
      stateChanges({ capture: true, fast: true });
      expect(focusState(target.ref)).toBe(true);
      window.getComputedStyle = function (element, pseudo) {
        if (element === unrelated) unrelatedReads++;
        return computed.call(window, element, pseudo);
      };
      expect(stateChanges({ finish: target.ref, fast: true }).paint).toBe(true);
      expect(unrelatedReads).toBe(0);
    } finally {
      window.getComputedStyle = computed;
      restoreState();
      if (modality === null) document.documentElement.removeAttribute("data-ouro-modality");
      else document.documentElement.setAttribute("data-ouro-modality", modality);
    }
  });

  it("rechecks paint selected by an escaped keyboard-modality attribute", () => {
    const page = render(`
      <style>:root[data-ouro-\\6d odality="keyboard"] #modality-dependent { color:red }</style>
      <button id="modality-focus">Action</button>
      <span id="modality-dependent">Dependent</span>`);
    const target = markStateTargets().find(({ element }) => element.includes("#modality-focus"))!;
    const modality = document.documentElement.getAttribute("data-ouro-modality");
    try {
      document.documentElement.removeAttribute("data-ouro-modality");
      rememberState();
      stateChanges({ capture: true, fast: true });
      expect(focusState(target.ref)).toBe(true);
      expect(stateChanges({ finish: target.ref, fast: true }).paint).toBe(true);
      expect(getComputedStyle(page.querySelector("#modality-dependent")!).color).toBe("rgb(255, 0, 0)");
    } finally {
      restoreState();
      if (modality === null) document.documentElement.removeAttribute("data-ouro-modality");
      else document.documentElement.setAttribute("data-ouro-modality", modality);
    }
  });

  it.each([
    ["a new focus-only outline", "outline:none", "outline:2px solid blue", "", true],
    ["a changed existing outline", "outline:1px solid red", "outline:2px solid blue", "", false],
    ["a focus shadow", "outline:none", "box-shadow:0 0 0 2px blue", "", false],
    ["an unrelated outline", "outline:none", "outline:2px solid blue", "#focus-outline:focus-visible ~ #other-outline { outline:2px solid red }", false],
  ])("recognizes %s without losing other ring changes", (_name, before, focused, extra, onlyFocusOutline) => {
    const page = render(`
      <style>#focus-outline { ${before} } #focus-outline:focus-visible { ${focused} } ${extra}</style>
      <button id="focus-outline" style="width:80px;height:40px">Action</button>
      <div id="other-outline" style="width:80px;height:40px"></div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#focus-outline"))!;
    rememberState();
    try {
      findThemeIssues({ focusRef: target.ref, captureFocus: true });
      stateChanges(true);
      expect(focusState(target.ref)).toBe(true);
      expect(stateChanges(false)).toMatchObject({ ring: true, focusOutlineOnly: onlyFocusOutline });
    } finally {
      restoreState();
      page.remove();
    }
  });

  it("does not requery state selectors that cannot match any element", async () => {
    render(`
      <style>
        #absent-control:checked { color:red }
        #present-row:hover + #present-target { color:red }
      </style>
      <div id="present-row" style="width:80px;height:40px">Row</div>
      <div id="present-target">Target</div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#present-row"))!;
    await commands.prepareStoryPointer();
    await commands.parkStoryPointer();
    rememberState();
    stateChanges({ capture: true, fast: true });
    const query = document.querySelectorAll.bind(document);
    let absentQueries = 0;
    const spy = vi.spyOn(document, "querySelectorAll").mockImplementation((selector) => {
      if (selector.includes("#absent-control")) absentQueries++;
      return query(selector);
    });
    try {
      await commands.moveStoryPointer(statePoint(target.ref)!);
      expect(stateChanges({ finish: target.ref, fast: true }).paint).toBe(true);
      expect(absentQueries).toBe(0);
    } finally {
      spy.mockRestore();
      await commands.parkStoryPointer();
      restoreState();
    }
  });

  it("does not requery unrelated hover selectors when their subjects remain unhovered", async () => {
    render(`
      <style>
        #active-row:hover + #active-target { color:red }
        ${Array.from({ length: 20 }, (_, index) => `#other-row-${index}:hover + .other-target { color:red }`).join("\n")}
      </style>
      <div id="active-row" style="width:80px;height:40px">Row</div>
      <div id="active-target">Target</div>
      ${Array.from({ length: 20 }, (_, index) => `<div id="other-row-${index}">Other</div><div class="other-target">Target</div>`).join("")}`);
    const target = markStateTargets().find(({ element }) => element.includes("#active-row"))!;
    await commands.prepareStoryPointer();
    await commands.parkStoryPointer();
    rememberState();
    stateChanges({ capture: true, fast: true });
    const query = document.querySelectorAll.bind(document);
    let unrelatedQueries = 0;
    const spy = vi.spyOn(document, "querySelectorAll").mockImplementation((selector) => {
      if (selector.includes("#other-row-") && selector.includes(":hover")) unrelatedQueries++;
      return query(selector);
    });
    try {
      await commands.moveStoryPointer(statePoint(target.ref)!);
      expect(stateChanges({ finish: target.ref, fast: true }).paint).toBe(true);
      expect(unrelatedQueries).toBe(0);
    } finally {
      spy.mockRestore();
      await commands.parkStoryPointer();
      restoreState();
    }
  });

  it("rechecks a hover selector when a control changes its ancestor's hover", async () => {
    render(`
      <style>#hover-parent:hover + #ancestor-dependent { color:red }</style>
      <div id="hover-parent"><button id="hover-child">Child</button></div>
      <div id="ancestor-dependent">Dependent</div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#hover-child"))!;
    expect((await changesOnHover(target.ref, true)).paint).toBe(true);
  });

  it("rechecks a hover that mounts a previously absent selector subject", async () => {
    const page = render(`
      <style>#new-hover-scope:hover + #new-hover-target { color:red }</style>
      <div id="mount-hover-row" style="width:80px;height:40px">Row</div>
      <span id="new-hover-target">Target</span>`);
    const row = page.querySelector("#mount-hover-row")!;
    row.addEventListener("mouseenter", () => {
      row.insertAdjacentHTML("afterend", '<div id="new-hover-scope"></div>');
    });
    const target = markStateTargets().find(({ element }) => element.includes("#mount-hover-row"))!;
    expect((await changesOnHover(target.ref, true)).added).toBe(true);
  });

  it("rechecks a hover selected inside a functional pseudo-class", async () => {
    render(`
      <style>#functional-row:not(:hover) + #functional-target { color:red }</style>
      <div id="functional-row" style="width:80px;height:40px">Row</div>
      <span id="functional-target">Target</span>`);
    const target = markStateTargets().find(({ element }) => element.includes("#functional-row"))!;
    expect((await changesOnHover(target.ref, true)).paint).toBe(true);
  });

  it("rechecks a hover whose selector starts with a universal hovered parent", async () => {
    render(`
      <style>:hover > #universal-hover-target { color:red }</style>
      <div id="universal-hover-row" style="width:80px;height:40px"><span id="universal-hover-target">Target</span></div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#universal-hover-row"))!;
    expect((await changesOnHover(target.ref, true)).paint).toBe(true);
  });

  it("rechecks inherited tokens when a hover changes an ancestor through :has", async () => {
    render(`
      <style>#fast-container:has(#fast-child:hover) { --spacing:8px }</style>
      <div id="fast-container">
        <button id="fast-child" style="width:80px;height:40px">Action</button>
        <span style="display:block;width:40px;height:20px">Sibling</span>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#fast-child"))!;
    expect((await changesOnHover(target.ref, true)).layout).toBe(true);
  });

  it.each(["::after", ":after"])("notices a hover that draws a %s pseudo-element", async (pseudo) => {
    render(`
      <style>#pseudo-row:hover${pseudo} { content:"";position:absolute;inset:0;background:red }</style>
      <div id="pseudo-row" style="position:relative;width:80px;height:40px"></div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#pseudo-row"))!;
    expect((await changesOnHover(target.ref, true)).paint).toBe(true);
  });

  it("keeps comparing with rest after an earlier hover leaves a change behind", async () => {
    const page = render(`
      <div id="first-row" style="width:160px;height:40px">First</div>
      <div id="next-row" style="width:160px;height:40px">Next</div>
      <input value="before">`);
    const first = page.querySelector<HTMLElement>("#first-row")!;
    const input = page.querySelector<HTMLInputElement>("input")!;
    first.addEventListener("mouseenter", () => { input.value = "after"; });
    const targets = markStateTargets();
    const firstRef = targets.find(({ element }) => element.includes("#first-row"))!.ref;
    const nextRef = targets.find(({ element }) => element.includes("#next-row"))!.ref;
    await commands.prepareStoryPointer();
    await commands.parkStoryPointer();
    rememberState();
    stateChanges(true);
    try {
      rememberState();
      try {
        await commands.moveStoryPointer(statePoint(firstRef)!);
        expect(stateChanges({ finish: firstRef }).layout).toBe(true);
      } finally {
        restoreState();
      }
      rememberState();
      try {
        await commands.moveStoryPointer(statePoint(nextRef)!);
        expect(stateChanges({ finish: nextRef }).layout).toBe(true);
      } finally {
        restoreState();
      }
    } finally {
      await commands.parkStoryPointer();
      restoreState();
    }
  });

  it.each([
    ["corner", "border-radius:12px"],
    ["stacking order", "z-index:2"],
  ])("notices a hover that changes a surface's %s without moving its box", async (_name, declaration) => {
    const page = render(`
      <style>#surface:hover { ${declaration} }</style>
      <div id="surface" style="position:relative;width:80px;height:40px;background:gray"></div>`);
    stateChanges(true);
    await userEvent.hover(page.querySelector<HTMLElement>("#surface")!);
    expect(stateChanges(false).paint).toBe(true);
    await userEvent.unhover(page.querySelector<HTMLElement>("#surface")!);
  });

  it.each([
    ["an isolated control", "", true],
    ["another box over the control", '<div style="position:absolute;left:40px;top:0;width:40px;height:40px;background:gray"></div>', false],
    ["a shadow reaching the control", '<div style="position:absolute;left:100px;top:0;width:20px;height:40px;box-shadow:-30px 0 0 gray"></div>', false],
    ["a pseudo-element reaching the control", '<style>#stack-other::before { content:"";position:absolute;left:-70px;top:0;width:40px;height:40px;background:gray }</style><div id="stack-other" style="position:absolute;left:100px;top:0;width:20px;height:40px"></div>', false],
    ["an opaque black pseudo-element reaching the control", '<style>#stack-other::before { content:"";position:absolute;left:-70px;top:0;width:40px;height:40px;background:rgb(0,0,0) }</style><div id="stack-other" style="position:absolute;left:100px;top:0;width:20px;height:40px"></div>', false],
    ["a change to another paint property", '<style>#stack-focus:focus-visible { color:red }</style>', false],
  ])("recognizes a focus-only stacking change for %s", (name, other, isolated) => {
    render(`
      <style>#stack-focus:focus-visible { z-index:1;outline:2px solid blue }</style>
      <div style="position:relative;width:160px;height:80px">
        <button id="stack-focus" style="position:absolute;left:0;top:0;width:80px;height:40px">Focus</button>${other}
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#stack-focus"))!;
    rememberState();
    try {
      findThemeIssues({ focusRef: target.ref, captureFocus: true });
      stateChanges(true);
      expect(focusState(target.ref)).toBe(true);
      const changed = stateChanges(false);
      expect(changed.paint).toBe(true);
      expect(changed.focusStackOnly ?? false).toBe(isolated);
      expect("focusStackChangeOnly" in changed && changed.focusStackChangeOnly === true).toBe(name !== "a change to another paint property");
    } finally {
      restoreState();
    }
  });

  it.each([
    ["a shadow", "#stack-focus:focus-visible { box-shadow:0 0 0 3px red }"],
    ["a pseudo-element outline", '#stack-focus::before { content:"";position:absolute;inset:0 } #stack-focus:focus-visible::before { outline:3px solid red }'],
  ])("keeps a full check when focus changes both stacking and %s", (_name, extra) => {
    render(`<style>#stack-focus:focus-visible { z-index:1;outline:2px solid blue } ${extra}</style>
      <button id="stack-focus" style="position:relative;width:80px;height:40px">Focus</button>`);
    const target = markStateTargets().find(({ element }) => element.includes("#stack-focus"))!;
    rememberState();
    try {
      findThemeIssues({ focusRef: target.ref, captureFocus: true });
      stateChanges(true);
      expect(focusState(target.ref)).toBe(true);
      const changed = stateChanges(false);
      expect(changed.paint).toBe(true);
      expect(changed.ring).toBe(true);
      expect(changed.focusStackChangeOnly ?? false).toBe(false);
    } finally {
      restoreState();
    }
  });

  it.each([
    ["transforms", "text-transform:uppercase"],
    ["aligns", "text-align:right"],
  ])("notices a hover that %s text ink inside an unchanged box", async (_name, declaration) => {
    render(`
      <style>#text-ink:hover { ${declaration} }</style>
      <div id="text-ink" style="width:160px;height:40px;font:16px Arial">hello</div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#text-ink"))!;
    expect((await changesOnHover(target.ref, true)).layout).toBe(true);
  });

  it("notices a hover that changes a vector's paint", async () => {
    render(`
      <style>#vector-paint:hover circle { fill:red }</style>
      <div id="vector-paint" style="width:50px;height:50px"><svg width="50" height="50"><circle cx="25" cy="25" r="20" fill="black"></circle></svg></div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#vector-paint"))!;
    expect((await changesOnHover(target.ref, true)).paint).toBe(true);
  });

  it.each([
    { name: "background position", base: "background:linear-gradient(red,blue) 0 0/20px 20px", hover: "background-position:10px 0", change: "paint" as const },
    { name: "border color", base: "border-top:2px solid red", hover: "border-top-color:blue", change: "paint" as const },
    { name: "mask position", base: "mask:linear-gradient(black,transparent) 0 0/20px 20px", hover: "mask-position:10px 0", change: "layout" as const },
  ])("notices a hover that changes $name", async ({ base, hover, change }) => {
    const page = render(`<style>#paint-detail { ${base} } #paint-detail:hover { ${hover} }</style><div id="paint-detail" style="width:50px;height:50px"></div>`);
    const target = page.querySelector<HTMLElement>("#paint-detail")!;
    stateChanges(true);
    await userEvent.hover(target);
    expect(stateChanges(false)[change]).toBe(true);
    await userEvent.unhover(target);
  });

  it("notices a hover that changes a vector shape's stroke", async () => {
    const page = render(`
      <style>#stroke-paint:hover path { stroke-width:4px }</style>
      <div id="stroke-paint" style="width:50px;height:50px"><svg width="50" height="50"><path d="M5 5 L45 45" stroke="black" stroke-width="1"></path></svg></div>`);
    const target = page.querySelector<HTMLElement>("#stroke-paint")!;
    stateChanges(true);
    await userEvent.hover(target);
    expect(stateChanges(false).paint).toBe(true);
    await userEvent.unhover(target);
  });

  it("only rescans theme rules when an attribute used by a fixed rule changes", () => {
    const page = render('<style>.watch-theme[data-active] { color:#ff00ff }</style><div class="watch-theme">Ready</div>');
    const target = page.querySelector<HTMLElement>(".watch-theme")!;
    findOffThemeIssues({ maxIssues: 100000 });
    stateChanges(true);
    target.setAttribute("data-unrelated-state", "");
    expect(stateChanges(false).attributes).toBe(false);
    stateChanges(true);
    target.setAttribute("data-active", "");
    expect(stateChanges(false).attributes).toBe(true);
  });

  it("rechecks an app variable when its scoped definition becomes applicable", () => {
    const page = render(`
      <style>.radius-scope[data-active] { --custom-corner:37px } #scoped-tile { border-radius:var(--custom-corner) }</style>
      <div class="radius-scope"><div id="scoped-tile" style="width:80px;height:40px"></div></div>`);
    const scope = page.querySelector(".radius-scope")!;
    expect(findOffThemeIssues({ maxIssues: 100000 }).filter(({ element }) => element.includes("#scoped-tile"))).toEqual([]);
    stateChanges(true);
    scope.setAttribute("data-active", "");
    expect(stateChanges(false).attributes).toBe(true);
    expect(findOffThemeIssues({ maxIssues: 100000 })).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: "off-theme", element: expect.stringMatching(/#scoped-tile/) }),
    ]));
  });

  it("distinguishes a focus ring and roving tab stop from a layout change", () => {
    const page = render(`
      <style>#roving-button { outline:none } #roving-button:focus-visible { outline:2px solid blue; outline-offset:2px }</style>
      <button id="roving-button" tabindex="-1">Action</button>`);
    const button = page.querySelector<HTMLButtonElement>("#roving-button")!;
    button.addEventListener("focus", () => {
      button.tabIndex = 0;
      button.setAttribute("data-focused", "");
    });
    const target = markStateTargets().find(({ element }) => element.startsWith("button#roving-button"))!;
    stateChanges(true);
    expect(focusState(target.ref)).toBe(true);
    expect(stateChanges(false)).toMatchObject({ layout: false, ring: true, reach: true });
  });

  it("does not mistake stored tabindex metadata for a layout change", () => {
    const page = render('<a id="stored-tabindex" href="/" tabindex="-1" data-tabindex="">Action</a>');
    const link = page.querySelector<HTMLAnchorElement>("#stored-tabindex")!;
    markStateTargets();
    stateChanges(true);
    link.removeAttribute("data-tabindex");
    link.removeAttribute("tabindex");
    expect(stateChanges(false)).toMatchObject({ layout: false, reach: true, revealed: false, targetsUnchanged: true });
  });

  it("still detects paint and geometry changed by stored tabindex metadata", () => {
    const page = render(`
      <style>#styled-tabindex { display:block; width:40px; background:blue } #styled-tabindex[data-tabindex] { width:80px; background:red }</style>
      <a id="styled-tabindex" href="/" data-tabindex="">Action</a>`);
    const link = page.querySelector<HTMLAnchorElement>("#styled-tabindex")!;
    stateChanges(true);
    link.removeAttribute("data-tabindex");
    expect(stateChanges(false)).toMatchObject({ layout: true, paint: true });
  });

  it.each(["full", "discovery"] as const)("rediscovers a row made interactive by tabindex during %s", (mode) => {
    const page = render('<div id="tabindex-row" style="width:80px;height:40px">Action</div>');
    const row = page.querySelector<HTMLElement>("#tabindex-row")!;
    markStateTargets();
    stateChanges(true);
    row.tabIndex = 0;
    expect(stateChanges(mode === "discovery" ? { discoverOnly: true } : false)).toMatchObject({
      revealed: true, targetsUnchanged: false,
    });
  });

  it("does not rediscover targets for focus markers alone", () => {
    const page = render('<button id="focus-marker">Action</button>');
    page.querySelector<HTMLButtonElement>("#focus-marker")!.addEventListener("focus", (event) => {
      (event.currentTarget as HTMLButtonElement).setAttribute("data-focused", "");
    });
    const target = markStateTargets().find(({ element }) => element.includes("#focus-marker"))!;
    rememberState();
    try {
      stateChanges(true);
      expect(focusState(target.ref)).toBe(true);
      expect(stateChanges(false).revealed).toBe(false);
    } finally {
      restoreState();
    }
  });

  it("rediscovers a visible row when hover changes its display", async () => {
    const page = render(`
      <style>#display-row:hover #display-child { display:inline-flex }</style>
      <div id="display-row" style="width:160px;height:40px"><span id="display-child">Child</span></div>`);
    expect(markStateTargets().some(({ element }) => element.includes("#display-child"))).toBe(false);
    stateChanges(true);
    await userEvent.hover(page.querySelector<HTMLElement>("#display-row")!);
    expect(stateChanges(false).revealed).toBe(true);
    expect(markStateTargets().find(({ element }) => element.includes("#display-child"))?.row).toBe(true);
    await userEvent.unhover(page.querySelector<HTMLElement>("#display-row")!);
  });

  it.each(["hidden", "removed"])("rediscovers targets when a visible target is %s", (change) => {
    const page = render('<div id="changing-target" style="width:80px;height:40px">Row</div>');
    const target = page.querySelector<HTMLElement>("#changing-target")!;
    stateChanges(true);
    if (change === "hidden") target.hidden = true;
    else target.remove();
    expect(stateChanges(false).revealed).toBe(true);
  });

  it("recognizes a decorative hover reveal that cannot change the target list", async () => {
    render(`
      <style>#stable-row circle { opacity: 0 } #stable-row:hover circle { opacity: 1 }</style>
      <div id="stable-row" style="width:120px;height:40px">
        <svg width="20" height="20"><circle cx="10" cy="10" r="8"></circle></svg>
        <button>Action</button>
      </div>`);
    const row = markStateTargets().find(({ element }) => element.startsWith("div#stable-row"))!;
    const changes = await changesOnHover(row.ref, true);
    expect(changes.revealed).toBe(true);
    expect(changes.targetsUnchanged).toBe(true);
  });

  it("reuses target names when a text-bearing hover changes only opacity", async () => {
    render(`
      <style>#opacity-row span { opacity: 0 } #opacity-row:hover span { opacity: 1 }</style>
      <div id="opacity-row" style="width:120px;height:40px"><span>Action</span></div>`);
    const row = markStateTargets().find(({ element }) => element.startsWith("div#opacity-row"))!;
    const changes = await changesOnHover(row.ref, true);
    expect(changes.revealed).toBe(true);
    expect(changes.targetsUnchanged).toBe(true);
  });

  it("reuses targets when the fast comparison sees no state change", () => {
    render('<button id="still-action">Action</button>');
    markStateTargets();
    stateChanges({ capture: true, fast: true });
    expect(stateChanges({ fast: true, discoverOnly: true }).targetsUnchanged).toBe(true);
  });

  it("reuses the target inventory after a full comparison finds only a decorative paint change", async () => {
    render(`
      <style>#full-row circle { opacity:0 } #full-row:hover circle { opacity:1 }</style>
      <div id="full-row" style="width:120px;height:40px">
        <svg width="20" height="20"><circle cx="10" cy="10" r="8"></circle></svg><button>Action</button>
      </div>`);
    const row = markStateTargets().find(({ element }) => element.startsWith("div#full-row"))!;
    const changes = await changesOnHover(row.ref);
    expect(changes.revealed).toBe(true);
    expect(changes.targetsUnchanged).toBe(true);
  });

  it("reuses the target inventory after a full discovery comparison finds only decorative paint", async () => {
    const page = render(`
      <style>#discovery-row circle { opacity:0 } #discovery-row:hover circle { opacity:1 }</style>
      <div id="discovery-row" style="width:120px;height:40px">
        <svg width="20" height="20"><circle cx="10" cy="10" r="8"></circle></svg><button>Action</button>
      </div>`);
    markStateTargets();
    stateChanges(true);
    await userEvent.hover(page.querySelector<HTMLElement>("#discovery-row")!);
    const changes = stateChanges({ discoverOnly: true });
    expect(changes.revealed).toBe(true);
    expect(changes.targetsUnchanged).toBe(true);
    await userEvent.unhover(page.querySelector<HTMLElement>("#discovery-row")!);
  });

  it.each(["judgment", "discovery"])("does not reuse a full inventory during %s when a target is reparented without changing document order", (mode) => {
    const page = render(`
      <div id="holder"><div id="wrapper"><button id="action" aria-label="Action"></button></div><i></i></div>`);
    markStateTargets();
    stateChanges(true);
    const holder = page.querySelector<HTMLElement>("#holder")!;
    holder.insertBefore(page.querySelector("#action")!, holder.lastElementChild);
    expect(stateChanges(mode === "discovery" ? { discoverOnly: true } : false).targetsUnchanged).not.toBe(true);
  });

  it.each(["judgment", "discovery"])("does not reuse a full inventory during %s when an ancestor's identity changes", (mode) => {
    const page = render('<div id="old-parent"><button aria-label="Action"></button></div>');
    markStateTargets();
    stateChanges(true);
    page.querySelector<HTMLElement>("#old-parent")!.id = "new-parent";
    expect(stateChanges(mode === "discovery" ? { discoverOnly: true } : false).targetsUnchanged).not.toBe(true);
  });

  it("does not reuse targets when hover reveals an interactive element", async () => {
    render(`
      <style>#new-row button { visibility: hidden } #new-row:hover button { visibility: visible }</style>
      <div id="new-row" style="width:120px;height:40px">
        <button>Action</button>
      </div>`);
    const row = markStateTargets().find(({ element }) => element.startsWith("div#new-row"))!;
    const changes = await changesOnHover(row.ref, true);
    expect(changes.revealed).toBe(true);
    expect(changes.targetsUnchanged).not.toBe(true);
  });

  it("does not reuse target names when hover reveals text inside one", async () => {
    render(`
      <style>#named-row span { visibility: hidden } #named-row:hover span { visibility: visible }</style>
      <div id="named-row" style="width:120px;height:40px"><span>New name</span><button>Action</button></div>`);
    const row = markStateTargets().find(({ element }) => element.startsWith("div#named-row"))!;
    const changes = await changesOnHover(row.ref, true);
    expect(changes.revealed).toBe(true);
    expect(changes.targetsUnchanged).not.toBe(true);
  });

  it("does not reuse targets after hover changes their identity or order", async () => {
    const page = render('<div id="changed-row" style="width:120px;height:40px"><button>First</button><button>Second</button></div>');
    const row = page.querySelector<HTMLElement>("#changed-row")!;
    row.addEventListener("pointerenter", () => {
      row.firstElementChild!.setAttribute("aria-label", "Renamed");
      row.append(row.firstElementChild!);
    });
    const target = markStateTargets().find(({ element }) => element.startsWith("div#changed-row"))!;
    const changes = await changesOnHover(target.ref, true);
    expect(changes.revealed).toBe(true);
    expect(changes.targetsUnchanged).not.toBe(true);
  });

  it("treats a shadow-only hover as a ring change, without an unrelated paint change", async () => {
    const page = render('<style>#shadow-action:hover { box-shadow:0 0 0 2px blue }</style><button id="shadow-action">Action</button>');
    stateChanges(true);
    await userEvent.hover(page.querySelector<HTMLElement>("#shadow-action")!);
    expect(stateChanges(false)).toMatchObject({ layout: false, paint: false, ring: true });
    await userEvent.unhover(page.querySelector<HTMLElement>("#shadow-action")!);
  });

  it("notices when a hover changes the spacing token without moving a box", async () => {
    const page = render('<style>body:has(#space-row:hover) { --spacing:8px }</style><div id="space-row" style="width:80px;height:40px">Row</div>');
    stateChanges(true);
    await userEvent.hover(page.querySelector<HTMLElement>("#space-row")!);
    expect(stateChanges(false).layout).toBe(true);
    await userEvent.unhover(page.querySelector<HTMLElement>("#space-row")!);
  });

  it("does not mistake an outside focus outline for a container's inner edge", () => {
    const page = render(`
      <style>#row:focus-visible { outline:2px solid blue; outline-offset:2px }</style>
      <article id="row" tabindex="0" style="display:flow-root;width:160px;height:80px">
        <div id="avatar" style="width:32px;height:32px;margin-top:4px;background:gray"></div>
      </article>
      <article id="framed" style="width:160px;height:80px;margin-top:40px;border:1px solid black">
        <div id="inside" style="width:32px;height:32px;margin-top:4px;background:gray"></div>
      </article>`);
    page.querySelector<HTMLElement>("#row")!.focus({ focusVisible: true } as FocusOptions);
    const issues = findLayoutIssues({}).filter((issue) => issue.rule === "near-miss");
    expect(issues.filter((issue) => /row.*avatar/.test(issue.element))).toEqual([]);
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/framed.*inside/) }),
    ]));
  });

  it("does not treat a control's focus outline as a new nested surface", () => {
    const page = render(`
      <style>#outlined:focus-visible { outline:2px solid blue; outline-offset:2px }</style>
      <div id="surface" style="width:160px;height:80px;padding:4px;background:gray">
        <button id="outlined" style="width:40px;height:32px;border:0;background:transparent">Open</button>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#outlined"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    expect(focusState(target.ref)).toBe(true);
    expect(findLayoutIssues({ clearance: true }).filter((issue) => issue.rule === "near-miss" && /surface.*outlined/.test(issue.element))).toEqual([]);
    page.querySelector<HTMLButtonElement>("#outlined")!.blur();
  });

  it("keeps a persistent outline as a surface when its focus color changes", () => {
    const page = render(`
      <style>#persistent { outline:2px solid black; outline-offset:2px } #persistent:focus-visible { outline-color:blue }</style>
      <div id="persistent" tabindex="0" style="display:flow-root;width:160px;height:80px">
        <div id="persistent-child" style="width:32px;height:32px;margin-top:4px;background:gray"></div>
      </div>`);
    const target = markStateTargets().find(({ element }) => /^div#persistent(?: |$)/.test(element))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    expect(focusState(target.ref)).toBe(true);
    expect(findLayoutIssues({}).filter((issue) => issue.rule === "near-miss")).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/persistent.*persistent-child/) }),
    ]));
    page.querySelector<HTMLElement>("#persistent")!.blur();
  });

  it("restores keyboard focus, modality and a scroller after judging another control", () => {
    const root = document.documentElement;
    const modality = root.getAttribute("data-ouro-modality");
    const page = render(`
      <div id="scroller" style="height:60px;overflow:auto">
        <button id="first">First</button><div style="height:400px"></div><button id="last">Last</button>
      </div>`);
    const scroller = page.querySelector<HTMLElement>("#scroller")!;
    const first = page.querySelector<HTMLElement>("#first")!;
    const last = page.querySelector<HTMLElement>("#last")!;
    root.setAttribute("data-ouro-modality", "pointer");
    first.focus({ preventScroll: true });
    first.setAttribute("data-ouro-pressed-focus", "");
    scroller.setAttribute("data-ouro-pressed-within", "");
    scroller.scrollTop = 10;
    const target = markStateTargets().find(({ element }) => element.includes("#last"))!;
    expect(markStateTargets().find(({ element }) => element.includes("#last"))?.ref).toBe(target.ref);
    try {
      rememberState();
      statePoint(target.ref);
      expect(stateScrolled()).toBe(true);
      stateChanges(true);
      expect(focusState(target.ref)).toBe(true);
      expect(document.activeElement).toBe(last);
      expect(scroller.scrollTop).toBeGreaterThan(10);
      expect(stateChanges(false).ring).toBe(true);
      const lastScroll = scroller.scrollTop;
      rememberState();
      first.focus({ preventScroll: true });
      scroller.scrollTop = 0;
      expect(restoreState()).toBe(true);
      expect(document.activeElement).toBe(last);
      expect(scroller.scrollTop).toBe(lastScroll);
      restoreState();
      expect(document.activeElement).toBe(first);
      expect(scroller.scrollTop).toBe(10);
      expect(root.getAttribute("data-ouro-modality")).toBe("pointer");
      expect(first.hasAttribute("data-ouro-pressed-focus")).toBe(true);
      expect(scroller.hasAttribute("data-ouro-pressed-within")).toBe(true);
    } finally {
      restoreState();
      if (modality === null) root.removeAttribute("data-ouro-modality");
      else root.setAttribute("data-ouro-modality", modality);
    }
  });

  it("keeps an unchanged hover's scroll until the enclosing state is restored", () => {
    const page = render('<div id="stable-scroller" style="height:40px;overflow:auto"><div style="height:200px"></div></div>');
    const scroller = page.querySelector<HTMLElement>("#stable-scroller")!;
    rememberState();
    try {
      scroller.scrollTop = 100;
      rememberState();
      expect(stateScrolled()).toBe(false);
      expect(stateScrolled({ includeBaseline: true })).toBe(true);
      expect(restoreState(true)).toBe(false);
      expect(scroller.scrollTop).toBe(100);
    } finally {
      restoreState();
    }
    expect(scroller.scrollTop).toBe(0);
  });

  it("does not mutate the page when its saved focus and scroll have not changed", () => {
    const root = document.documentElement;
    const modality = root.getAttribute("data-ouro-modality");
    render("<div>Unchanged</div>");
    root.setAttribute("data-ouro-modality", "pointer");
    rememberState();
    const observer = new MutationObserver(() => {});
    observer.observe(root, { attributes: true, subtree: true });
    try {
      expect(restoreState()).toBe(false);
      expect(observer.takeRecords()).toEqual([]);
    } finally {
      observer.disconnect();
      if (modality === null) root.removeAttribute("data-ouro-modality");
      else root.setAttribute("data-ouro-modality", modality);
    }
  });

  it("can check whether restoring a state needs a React flush without changing it", () => {
    const page = render('<button id="restore-first">First</button><button id="restore-other">Other</button>');
    const first = page.querySelector<HTMLButtonElement>("#restore-first")!;
    const other = page.querySelector<HTMLButtonElement>("#restore-other")!;
    first.focus();
    rememberState();
    try {
      expect(restoreState(false, true)).toBe(false);
      other.focus();
      expect(restoreState(false, true)).toBe(true);
      expect(document.activeElement).toBe(other);
      expect(restoreState()).toBe(true);
      expect(document.activeElement).toBe(first);
    } finally {
      restoreState();
    }
  });

  it("checks scroll, modality and pressed attributes without changing or consuming the saved state", () => {
    const root = document.documentElement;
    const modality = root.getAttribute("data-ouro-modality");
    const page = render('<div id="restore-scroll" style="height:40px;overflow:auto"><div style="height:200px"></div></div><button id="restore-pressed">Press</button>');
    const scroller = page.querySelector<HTMLElement>("#restore-scroll")!;
    const pressed = page.querySelector<HTMLButtonElement>("#restore-pressed")!;
    root.setAttribute("data-ouro-modality", "pointer");
    pressed.setAttribute("data-ouro-pressed-focus", "");
    rememberState();
    const observer = new MutationObserver(() => {});
    try {
      scroller.scrollTop = 100;
      expect(restoreState(true, true)).toBe(false);
      expect(restoreState(false, true)).toBe(true);
      expect(scroller.scrollTop).toBe(100);
      scroller.scrollTop = 0;
      root.setAttribute("data-ouro-modality", "keyboard");
      pressed.removeAttribute("data-ouro-pressed-focus");
      scroller.setAttribute("data-ouro-pressed-within", "");
      observer.observe(root, { attributes: true, subtree: true });
      expect(restoreState(false, true)).toBe(true);
      expect(observer.takeRecords()).toEqual([]);
      expect(root.getAttribute("data-ouro-modality")).toBe("keyboard");
      expect(pressed.hasAttribute("data-ouro-pressed-focus")).toBe(false);
      expect(scroller.hasAttribute("data-ouro-pressed-within")).toBe(true);
      expect(restoreState()).toBe(true);
      expect(root.getAttribute("data-ouro-modality")).toBe("pointer");
      expect(pressed.hasAttribute("data-ouro-pressed-focus")).toBe(true);
      expect(scroller.hasAttribute("data-ouro-pressed-within")).toBe(false);
    } finally {
      observer.disconnect();
      restoreState();
      if (modality === null) root.removeAttribute("data-ouro-modality");
      else root.setAttribute("data-ouro-modality", modality);
    }
  });

  it("restores focus to an SVG control after judging another control", () => {
    const page = render('<svg id="first-svg" tabindex="0" width="40" height="40"></svg><button id="other">Other</button>');
    const first = page.querySelector<SVGElement>("#first-svg")!;
    const other = page.querySelector<HTMLButtonElement>("#other")!;
    first.focus();
    rememberState();
    other.focus();
    restoreState();
    expect(document.activeElement).toBe(first);
  });

  it("finds rows, controls and their hoverable children without treating inline text as a row", () => {
    render('<div id="row"><button id="action"><span id="icon" style="display:inline-flex">+</span>Act</button><span id="label">Label</span></div>');
    const targets = markStateTargets();
    expect(targets.map(({ element }) => element)).toEqual(expect.arrayContaining([
      expect.stringMatching(/#row/),
      expect.stringMatching(/#action/),
      expect.stringMatching(/#icon/),
    ]));
    expect(targets.filter(({ element }) => /#label/.test(element))).toEqual([]);
  });

  it("checks whether a previously discovered target is still eligible", () => {
    const page = render('<div id="available-row" style="width:100px;height:40px">Row</div>');
    const row = page.querySelector<HTMLElement>("#available-row")!;
    const target = markStateTargets().find(({ element }) => element.startsWith("div#available-row"))!;
    expect(stateTargetAvailable(target.ref)).toBe(true);
    row.hidden = true;
    expect(stateTargetAvailable(target.ref)).toBe(false);
    row.hidden = false;
    expect(stateTargetAvailable(target.ref)).toBe(true);
    row.remove();
    expect(stateTargetAvailable(target.ref)).toBe(false);
  });

  it("recognizes whether a reached target is already under the pointer", async () => {
    const page = render('<div id="hovered-row" style="width:100px;height:40px">Row</div>');
    const row = page.querySelector<HTMLElement>("#hovered-row")!;
    const target = markStateTargets().find(({ element }) => element.startsWith("div#hovered-row"))!;
    await commands.prepareStoryPointer();
    await commands.parkStoryPointer();
    expect(stateTargetHovered(target.ref)).toBe(false);
    await commands.moveStoryPointer(statePoint(target.ref)!);
    expect(stateTargetHovered(target.ref)).toBe(true);
    row.remove();
    expect(stateTargetHovered(target.ref)).toBe(false);
    await commands.parkStoryPointer();
  });

  it("visits only targets newly revealed by the current state", async () => {
    const targets = ["first", "second", "action"].map((ref) => ({ ref, element: ref, row: true, focus: false }));
    const seen: string[] = [];
    let actionVisible = false;
    await walkStates({
      targets: async () => actionVisible ? targets : targets.slice(0, 2),
      prepare: async ({ ref }) => ({ point: { x: targets.findIndex((target) => target.ref === ref), y: 0 }, focused: false }),
      point: async (ref) => ({ x: targets.findIndex((target) => target.ref === ref), y: 0 }),
      hover: async ({ x }) => { actionVisible = x === 0 || x === 2; },
      inspect: async ({ ref }, _state, context) => {
        seen.push(`${ref}:${context.join()}`);
        return { layout: true, paint: true, ring: false, reach: false, added: false, revealed: ref !== "action", attributes: false, stylesheets: false };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => { actionVisible = false; },
      restore: async () => {},
    });
    expect(seen).toEqual(["first:", "action:hover of first", "second:"]);
  });

  it("checks a restored focus state before using it as the next focus baseline", async () => {
    const targets = ["first", "later"].map((ref) => ({ ref, element: ref, row: false, focus: true }));
    const seen: string[] = [];
    let version = 0;
    let baseline = 0;
    await walkStates({
      checkedRestore: true,
      targets: async () => targets,
      prepare: async ({ ref }, state) => {
        if (state === "focus" && ref === "first") version = 1;
        return { point: null, focused: state === "focus" };
      },
      point: async () => null,
      hover: async () => {},
      inspect: async ({ ref }, _state, _context, _relative, _fast, _judge, _discover, _observe, _scrolled, after) => {
        const changed = version !== baseline;
        seen.push(`${after ? "after:" : ""}${ref}:${changed}`);
        if (after) baseline = version;
        return { layout: changed, paint: false, ring: false, reach: false, added: false,
          revealed: changed && !after, attributes: false, stylesheets: false, targetsUnchanged: true };
      },
      beginFocus: async () => { baseline = version; },
      endFocus: async () => {},
      beginHover: async () => {},
      endHover: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    });
    expect(seen).toEqual(["first:true", "after:first:true", "later:false", "after:later:false"]);
  });

  it("settles once before inspecting a restored hover", async () => {
    const target = { ref: "row", element: "row", row: true, focus: false };
    const frames: number[] = [];
    let parked = false;
    let elapsed = 0;
    const settle = async () => { if (parked) elapsed++; };
    await walkStates({
      checkedRestore: true,
      targets: async () => [target],
      prepare: async () => ({ point: { x: 0, y: 0 }, focused: false }),
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => { parked = false; },
      inspect: async (_target, _state, _context, _relative, _fast, _judge, _discover, _observe, _scrolled, after) => {
        await settle();
        if (after) frames.push(elapsed);
        return { layout: false, paint: false, ring: false, reach: false, added: false,
          revealed: false, attributes: false, stylesheets: false, targetsUnchanged: true };
      },
      beginFocus: async () => {},
      endFocus: async () => {},
      beginHover: async () => {},
      endHover: async () => {},
      settle,
      park: async () => { parked = true; elapsed = 0; },
      restore: async () => {},
    });
    expect(frames).toEqual([1]);
  });

  it("reuses a checked focus baseline within a hovered reveal", async () => {
    const row = { ref: "row", element: "row", row: true, focus: false };
    const first = { ref: "first", element: "first", row: false, focus: true, ancestors: ["row"] };
    const later = { ref: "later", element: "later", row: false, focus: true, ancestors: ["row"] };
    let hovered = false;
    let active = "";
    let version = 0;
    let baseline = 0;
    const seen: string[] = [];
    await walkStates({
      checkedRestore: true,
      targets: async () => hovered ? [row, first, later] : [row],
      prepare: async (target, state) => {
        if (state === "focus") {
          active = target.ref;
          if (target.ref === "first") version = 1;
        }
        return { point: { x: 0, y: 0 }, focused: state === "focus" };
      },
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => { hovered = true; },
      inspect: async (target, state, context, _relative, _fast, _judge, _discover, _observe, _scrolled, after) => {
        const changed = version !== baseline;
        if (state === "focus" && context.includes("hover of row")) seen.push(`${after ? "after:" : ""}${target.ref}:${changed}`);
        if (after) baseline = version;
        return { layout: changed, paint: false, ring: false, reach: false, added: false,
          revealed: target === row ? state === "hover" : state === "focus" && target === first && !after,
          attributes: false, stylesheets: false, targetsUnchanged: target !== row || state !== "hover" };
      },
      beginFocus: async () => { baseline = version; },
      endFocus: async () => {},
      beginHover: async () => {},
      endHover: async () => {},
      settle: async () => {},
      park: async () => { hovered = false; },
      restore: async () => {
        if (active === "first") version = 2;
        active = "";
      },
    });
    expect(seen.slice(0, 3)).toEqual(["first:true", "after:first:true", "later:false"]);
  });

  it.each([["the same", true], ["different", false]] as const)(
    "requires %s controls after blur across shared state partitions",
    async (_description, same) => {
      const first = { ref: "first", element: "first", row: false, focus: true };
      const added = { ref: "added", element: "added", row: false, focus: true };
      const proofs: StateProof[] = [];
      const checked: number[] = [];
      for (let index = 0; index < 2; index++) {
        let focused = false;
        let blurred = false;
        const snapshot = () => blurred && (same || index === 0) ? [first, added] : [first];
        const proof = await walkStates({
          checkedRestore: true,
          targets: async () => snapshot(),
          prepare: async (target, state) => {
            if (target.ref === "first" && state === "focus") focused = true;
            return { point: null, focused: state === "focus" };
          },
          point: async () => null,
          hover: async () => {},
          inspect: async (target, state, _context, _relative, _fast, judge, _discover, _observe, _scrolled, after) => {
            if (target.ref === "added" && state === "focus" && judge && !after) checked.push(index);
            return { layout: focused, paint: false, ring: false, reach: false, added: false,
              revealed: focused && !after, attributes: false, stylesheets: false,
              targetsUnchanged: !after, ...(after ? { targets: snapshot() } : {}) };
          },
          beginHover: async () => {},
          endHover: async () => {},
          beginFocus: async () => {},
          endFocus: async () => {},
          settle: async () => {},
          park: async () => {},
          restore: async () => {
            if (focused) { focused = false; blurred = true; }
          },
        }, undefined, { index, count: 2 });
        if (proof) proofs.push(proof);
      }
      if (same) {
        expect(() => verifyStateShares(proofs)).not.toThrow();
        expect(checked).toHaveLength(1);
      } else {
        expect(() => verifyStateShares(proofs)).toThrow(/shared reveal/i);
      }
    },
  );

  it.each([["the same", true], ["different", false]] as const)(
    "requires %s controls after pointer leave across shared state partitions",
    async (_description, same) => {
      const row = { ref: "row", element: "row", row: true, focus: false };
      const added = { ref: "added", element: "added", row: false, focus: true };
      const proofs: StateProof[] = [];
      const checked: number[] = [];
      for (let index = 0; index < 2; index++) {
        let hovered = false;
        let left = false;
        const snapshot = () => left && (same || index === 0) ? [row, added] : [row];
        const proof = await walkStates({
          checkedRestore: true,
          targets: async () => snapshot(),
          prepare: async (target, state) => ({
            point: state === "hover" ? { x: target.ref === "row" ? 0 : 1, y: 0 } : null,
            focused: state === "focus",
          }),
          point: async (ref) => ({ x: ref === "row" ? 0 : 1, y: 0 }),
          hover: async ({ x }) => { hovered = x === 0; },
          inspect: async (target, state, _context, _relative, _fast, judge, _discover, _observe, _scrolled, after) => {
            if (target.ref === "added" && state === "focus" && judge && !after) checked.push(index);
            return { layout: false, paint: hovered, ring: false, reach: false, added: false,
              revealed: false, attributes: false, stylesheets: false,
              targetsUnchanged: !after, ...(after ? { targets: snapshot() } : {}) };
          },
          beginHover: async () => {},
          endHover: async () => {},
          beginFocus: async () => {},
          endFocus: async () => {},
          settle: async () => {},
          park: async () => { if (hovered) { hovered = false; left = true; } },
          restore: async () => {},
        }, undefined, { index, count: 2 });
        if (proof) proofs.push(proof);
      }
      if (same) {
        expect(() => verifyStateShares(proofs)).not.toThrow();
        expect(checked).toHaveLength(1);
      } else {
        expect(() => verifyStateShares(proofs)).toThrow(/shared reveal/i);
      }
    },
  );

  it("reuses an identical revealed hover state without skipping its targets or a different reveal", async () => {
    const rows = ["first", "second", "third"].map((ref) => ({ ref, element: ref, row: true, focus: false }));
    const action = { ref: "action", element: "action", row: false, focus: true };
    const existing = { ref: "existing", element: "existing", row: false, focus: true, ancestors: ["second"] };
    const seen: string[] = [];
    const saved: boolean[] = [];
    let visible = false;
    await walkStates({
      targets: async () => visible ? [...rows, existing, action] : [...rows, existing],
      prepare: async ({ ref }, state) => {
        saved.push(visible);
        return { point: { x: rows.findIndex((row) => row.ref === ref), y: 0 }, focused: state === "focus" };
      },
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => { visible = true; },
      inspect: async ({ ref }, state, context) => {
        seen.push(`${state}:${ref}:${context.join()}`);
        const reveal = state === "hover" && rows.some((row) => row.ref === ref);
        return { layout: reveal, paint: false, ring: false, reach: false, added: false, revealed: reveal, attributes: false, stylesheets: false, equivalent: ref === "second" && reveal };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => { visible = false; },
      restore: async () => { visible = saved.pop()!; },
    });
    expect(seen).toEqual(expect.arrayContaining(["hover:first:", "hover:second:", "hover:third:", "focus:existing:hover of second"]));
    expect(seen.filter((item) => item.startsWith("focus:action:"))).toHaveLength(2);
  });

  it("partitions top-level states without dropping controls revealed by a row", async () => {
    const targets = [
      { ref: "row", element: "row", row: true, focus: false },
      ...["one", "two", "three", "four"].map((ref) => ({ ref, element: ref, row: false, focus: true })),
    ];
    const action = { ref: "action", element: "action", row: false, focus: true, ancestors: ["row"] };
    const scans: string[][] = [];
    const walked: string[] = [];
    for (let index = 0; index < 3; index++) {
      let revealed = false;
      const seen: string[] = [];
      await walkStates({
        targets: async () => revealed ? [...targets, action] : targets,
        prepare: async ({ ref }, state) => ({ point: { x: ref === "row" || ref === "action" ? 0 : 1, y: 0 }, focused: state === "focus" }),
        point: async () => ({ x: 0, y: 0 }),
        hover: async ({ x }) => { revealed = x === 0; },
        inspect: async ({ ref }, state, context, _relative, _fast, judge) => {
          walked.push(`${state}:${ref}:${context.join()}`);
          if (judge !== false) seen.push(`${state}:${ref}:${context.join()}`);
          return { layout: false, paint: false, ring: false, reach: false, added: false, revealed: ref === "row" && state === "hover", attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => { revealed = false; },
        restore: async () => {},
      }, undefined, { index, count: 3 });
      scans.push(seen);
    }
    const topLevel = scans.flat().filter((entry) => entry.endsWith(":")).sort();
    expect(topLevel).toEqual([
      "focus:four:", "focus:one:", "focus:three:", "focus:two:",
      "hover:four:", "hover:one:", "hover:row:", "hover:three:", "hover:two:",
    ]);
    for (const entry of topLevel) expect(walked.filter((item) => item === entry)).toHaveLength(3);
    const revealed = scans.flat().filter((entry) => entry.includes(":action:hover of row"));
    expect(revealed.sort()).toEqual(["focus:action:hover of row", "hover:action:hover of row"]);
    expect(walked.filter((entry) => entry === "hover:action:hover of row")).toHaveLength(1);
  });

  it.each([[7, "stable-3"], [9, "stable-1"]] as const)(
    "judges a stable control once across %i partitions when other targets differ",
    async (count, name) => {
      const target = { ref: "target", element: name, row: false, focus: true };
      const spare = { ref: "spare", element: "spare", row: false, focus: true };
      const extra = Array.from({ length: 18 }, (_, index) => ({
        ref: `extra-${index}`, element: `extra-${index}`, row: true, focus: false,
      }));
      const judged: string[] = [];
      for (let index = 0; index < count; index++) {
        const targets = index % 2 ? [target, spare, ...extra] : [target, spare];
        await walkStates({
          targets: async () => targets,
          prepare: async (_target, state) => ({ point: { x: 0, y: 0 }, focused: state === "focus" }),
          point: async () => ({ x: 0, y: 0 }),
          hover: async () => {},
          inspect: async (current, state, _context, _relative, _fast, judge = true) => {
            if (judge && current.ref === target.ref) judged.push(state);
            return { layout: false, paint: false, ring: false, reach: false, added: false,
              revealed: false, attributes: false, stylesheets: false };
          },
          beginHover: async () => {},
          endHover: async () => {},
          beginFocus: async () => {},
          endFocus: async () => {},
          settle: async () => {},
          park: async () => {},
          restore: async () => {},
        }, undefined, { index, count });
      }
      expect(judged.sort()).toEqual(["focus", "hover"]);
    },
  );

  it.each([
    ["an anchored host", '<div id="stable-host"><button>Continue</button></div>'],
    ["an anchored row", '<ul><li id="stable-row">Message<button>Continue</button></li></ul>'],
    ["a row without an id", '<ul><li>Message<button>Continue</button></li></ul>'],
  ] as const)("keeps a control's partition when a sibling mounts in %s", async (_name, markup) => {
    const page = render(markup);
    const button = page.querySelector<HTMLButtonElement>("button")!;
    const before = markStateTargets().find(({ element }) => element.startsWith("button"))!;
    button.before(document.createElement("span"));
    const after = markStateTargets().find(({ ref }) => ref === before.ref)!;
    expect(after.identity).toBe(before.identity);
    expect(after.route).not.toBe(before.route);
    const judged: string[] = [];
    for (let index = 0; index < 7; index++) {
      await walkStates({
        targets: async () => [index % 2 ? before : after],
        prepare: async (_target, state) => ({ point: { x: 0, y: 0 }, focused: state === "focus" }),
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => {},
        inspect: async (_target, state, _context, _relative, _fast, judge = true) => {
          if (judge) judged.push(state);
          return { layout: false, paint: false, ring: false, reach: false, added: false,
            revealed: false, attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => {},
        restore: async () => {},
      }, undefined, { index, count: 7 });
    }
    expect(judged.sort()).toEqual(["focus", "hover"]);
  });

  it("keeps state ownership when a row's words and its control's label change between partitions", async () => {
    const page = render('<ul><li><span>Message 0</span><button aria-label="Reply 0">Reply 0</button></li></ul>');
    const owners: string[][] = [];
    const judged: string[] = [];
    for (let index = 0; index < 7; index++) {
      page.innerHTML = `<ul><li><span>Message ${index}</span>${index % 2 ? "<i></i>" : ""}<button aria-label="Reply ${index}">Reply ${index}</button></li></ul>`;
      const row = page.querySelector("li")!;
      const button = page.querySelector("button")!;
      const targets = markStateTargets().filter(({ ref }) =>
        [row, button].some((element) => element.getAttribute("data-ouro-check-ref")?.split(" ").includes(ref)));
      owners.push(targets.map(({ ownerKey }) => ownerKey!));
      await walkStates({
        targets: async () => targets,
        prepare: async (_target, state) => ({ point: { x: 0, y: 0 }, focused: state === "focus" }),
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => {},
        inspect: async (target, state, _context, _relative, _fast, judge = true) => {
          if (judge && target.ref === targets[1]!.ref) judged.push(state);
          return { layout: false, paint: false, ring: false, reach: false, added: false,
            revealed: false, attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => {},
        restore: async () => {},
      }, undefined, { index, count: 7 });
    }
    expect(owners.every((owner) => JSON.stringify(owner) === JSON.stringify(owners[0]))).toBe(true);
    expect(judged.sort()).toEqual(["focus", "hover"]);
  });

  it.each([
    ["a disabled", "<button disabled>More</button>", ""],
    ["an enabled", "<button>More</button>", ""],
    ["a differently marked", '<button data-ouro-control="example" data-ouro-part="close">More</button>', ' data-ouro-control="example" data-ouro-part="open"'],
  ] as const)("keeps an anonymous control's state owner when %s same-tag sibling mounts between renders", async (_kind, sibling, attributes) => {
    const page = render("");
    const owners: Record<"focus" | "hover", number[]>[] = [];
    for (const extra of [false, true]) {
      page.innerHTML = `<ul><li>${extra ? sibling : ""}<button${attributes} aria-label="Reply ${extra}">Reply ${extra}</button></li></ul>`;
      const button = page.querySelector("button:last-of-type")!;
      const target = markStateTargets().find(({ ref }) => button.getAttribute("data-ouro-check-ref")?.split(" ").includes(ref))!;
      const judged = { focus: [] as number[], hover: [] as number[] };
      for (let index = 0; index < 7; index++) {
        await walkStates({
          targets: async () => [target],
          prepare: async (_target, state) => ({ point: { x: 0, y: 0 }, focused: state === "focus" }),
          point: async () => ({ x: 0, y: 0 }),
          hover: async () => {},
          inspect: async (_target, state, _context, _relative, _fast, judge = true) => {
            if (judge) judged[state].push(index);
            return { layout: false, paint: false, ring: false, reach: false, added: false,
              revealed: false, attributes: false, stylesheets: false };
          },
          beginHover: async () => {},
          endHover: async () => {},
          beginFocus: async () => {},
          endFocus: async () => {},
          settle: async () => {},
          park: async () => {},
          restore: async () => {},
        }, undefined, { index, count: 7 });
      }
      expect(judged.focus).toHaveLength(1);
      expect(judged.hover).toHaveLength(1);
      owners.push(judged);
    }
    expect(owners[1]).toEqual(owners[0]);
  });

  it("shares different marked control parts without losing a sibling's state", async () => {
    const page = render(`<div>${["open", "close", "remove", "add"].map((part) =>
      `<button data-ouro-control="example" data-ouro-part="${part}">${part}</button>`).join("")}</div>`);
    const buttons = [...page.querySelectorAll<HTMLButtonElement>("button")];
    const targets = markStateTargets().filter(({ ref }) =>
      buttons.some((button) => button.getAttribute("data-ouro-check-ref")?.split(" ").includes(ref)));
    const owners = new Map<string, number[]>();
    for (let index = 0; index < 32; index++) {
      await walkStates({
        targets: async () => targets,
        prepare: async (_target, state) => ({ point: { x: 0, y: 0 }, focused: state === "focus" }),
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => {},
        inspect: async (target, state, _context, _relative, _fast, judge = true) => {
          if (judge && state === "focus") {
            const name = buttons.find((button) => button.getAttribute("data-ouro-check-ref")?.split(" ").includes(target.ref))!.textContent!;
            owners.set(name, [...(owners.get(name) ?? []), index]);
          }
          return { layout: false, paint: false, ring: false, reach: false, added: false,
            revealed: false, attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => {},
        restore: async () => {},
      }, undefined, { index, count: 32 });
    }
    expect([...owners.values()].map((indexes) => indexes.length)).toEqual([1, 1, 1, 1]);
    expect(new Set([...owners.values()].flat()).size).toBeGreaterThan(1);
  });

  it("shares distinct sibling controls without repeating or dropping their states", async () => {
    const targets = Array.from({ length: 8 }, (_, index) => ({
      ref: `sibling-${index}`,
      element: `Action ${index}`,
      identity: `action-${index}`,
      ownerKey: "same-toolbar-part",
      route: `button-${index}`,
      row: false,
      focus: true,
    }));
    const scans: { ref: string; state: string; part: number }[] = [];
    const visits: { ref: string; state: string; group: number }[] = [];
    const proofs = [];
    for (let index = 0; index < 8; index++) {
      const proof = await walkStates({
        targets: async () => targets,
        prepare: async (_target, state) => ({ point: { x: 0, y: 0 }, focused: state === "focus" }),
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => {},
        inspect: async (target, state, _context, _relative, _fast, judge = true) => {
          visits.push({ ref: target.ref, state, group: index % stateGroupCount(8) });
          if (judge) scans.push({ ref: target.ref, state, part: index });
          return { layout: false, paint: false, ring: false, reach: false, added: false,
            revealed: false, attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => {},
        restore: async () => {},
      }, undefined, { index, count: 8 });
      proofs.push(proof!);
    }
    verifyStateShares(proofs);
    for (const target of targets) for (const state of ["focus", "hover"]) {
      expect(scans.filter((scan) => scan.ref === target.ref && scan.state === state)).toHaveLength(1);
      expect(new Set(visits.filter((visit) => visit.ref === target.ref && visit.state === state).map((visit) => visit.group)).size).toBe(1);
    }
    expect(new Set(visits.filter((visit) => visit.state === "focus").map((visit) => visit.group)).size).toBeGreaterThan(1);
    expect(new Set(visits.filter((visit) => visit.state === "hover").map((visit) => visit.group)).size).toBeGreaterThan(1);
    expect(new Set(scans.filter((scan) => scan.state === "focus").map((scan) => scan.part)).size).toBeGreaterThan(2);
    expect(new Set(scans.filter((scan) => scan.state === "hover").map((scan) => scan.part)).size).toBeGreaterThan(2);
  });

  it("fails closed when an anonymous row changes ownership between independent renders", async () => {
    const page = render("");
    const proofs: StateProof[] = [];
    for (let index = 0; index < 4; index++) {
      page.innerHTML = `<ul>${index % 2 ? "<li><button>Other</button></li>" : ""}<li><button>Reply</button></li></ul>`;
      const targets = markStateTargets();
      const proof = await walkStates({
        targets: async () => targets,
        prepare: async (_target, state) => ({ point: { x: 0, y: 0 }, focused: state === "focus" }),
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => {},
        inspect: async () => ({ layout: false, paint: false, ring: false, reach: false, added: false,
          revealed: false, attributes: false, stylesheets: false, targetsUnchanged: true }),
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => {},
        restore: async () => {},
      }, undefined, { index, count: 4 });
      if (proof) proofs.push(proof);
    }
    expect(proofs).toHaveLength(4);
    expect(() => verifyStateShares(proofs)).toThrow(/initial targets.*unsharded/i);
  });

  it.each([
    ["the same", "same"],
    ["a different", "missing"],
    ["a renamed", "renamed"],
  ] as const)("checks %s shared row reveal across independent runners", async (_description, variation) => {
    const row = { ref: "row", element: "row", row: true, focus: false };
    const proofs: StateProof[] = [];
    for (let index = 0; index < 4; index++) {
      const action = { ref: "action", element: "action", identity: variation === "renamed" ? `action-${Math.floor(index / 2)}` : "action", row: false, focus: true, ancestors: ["row"] };
      let revealed = false;
      const proof = await walkStates({
        targets: async () => revealed ? [row, action] : [row],
        prepare: async (_target, state) => ({ point: { x: 0, y: 0 }, focused: state === "focus" }),
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => { revealed = variation !== "missing" || index < 2; },
        inspect: async (target, state) => ({ layout: false, paint: false, ring: false, reach: false, added: false,
          revealed: target.ref === "row" && state === "hover" && revealed, attributes: false, stylesheets: false }),
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => { revealed = false; },
        restore: async () => {},
      }, undefined, { index, count: 4 });
      if (proof) proofs.push(proof);
    }
    expect(proofs).toHaveLength(4);
    if (variation === "same") expect(() => verifyStateShares(proofs)).not.toThrow();
    else expect(() => verifyStateShares(proofs)).toThrow(/reveal.*unsharded/i);
  });

  it.each([false, true])("records unchanged shared inventories once with checked restoration=%s", async (checkedRestore) => {
    const rows = Array.from({ length: 64 }, (_, index) => ({
      ref: `row-${index}`, element: `row-${index}`, row: true, focus: false,
    }));
    const proofs: StateProof[] = [];
    for (let index = 0; index < 2; index++) {
      const proof = await walkStates({
        checkedRestore,
        targets: async () => rows,
        prepare: async () => ({ point: { x: 0, y: 0 }, focused: false }),
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => {},
        inspect: async () => ({ layout: false, paint: false, ring: false, reach: false, added: false,
          revealed: false, attributes: false, stylesheets: false, targetsUnchanged: true }),
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => {},
        restore: async () => {},
      }, undefined, { index, count: 2 });
      if (proof) proofs.push(proof);
    }
    expect(proofs).toHaveLength(2);
    expect(proofs[0]!.shared).toHaveLength(rows.length * (checkedRestore ? 2 : 1));
    expect(proofs[0]!.shared.every(({ targets }) => targets === null)).toBe(true);
    expect(JSON.stringify(proofs[0]).length).toBeLessThan(12_000 * (checkedRestore ? 2 : 1));
    const expanded = { ...proofs[0]!, shared: proofs[0]!.shared.map((entry) => ({ ...entry, targets: proofs[0]!.targets })) };
    expect(() => verifyStateShares([expanded, proofs[1]!])).not.toThrow();
    const changed = { ...proofs[1]!, shared: proofs[1]!.shared.map((entry, index) => index ? entry : { ...entry, targets: [] }) };
    expect(() => verifyStateShares([expanded, changed])).toThrow(/shared reveal/i);
  });

  it.each(["id", "row", "sibling"] as const)("judges identical controls once in %s contexts", async (context) => {
    const buttons = Array.from({ length: 12 }, (_, index) => context === "sibling"
      ? "<button>Reply</button>"
      : `<li ${context === "id" ? `id="message-${index}"` : ""}><span>Message ${index}</span><button>Reply</button></li>`).join("");
    render(`<ul>${context === "sibling" ? `<li>${buttons}</li>` : buttons}</ul>`);
    const targets = markStateTargets().filter(({ element }) => element.startsWith("button"));
    const scans: string[][] = [];
    for (let index = 0; index < 7; index++) {
      const judged: string[] = [];
      await walkStates({
        targets: async () => targets,
        prepare: async (_target, state) => ({ point: { x: 0, y: 0 }, focused: state === "focus" }),
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => {},
        inspect: async (target, state, _context, _relative, _fast, judge = true) => {
          if (judge && state === "focus") judged.push(target.ref);
          return { layout: false, paint: false, ring: false, reach: false, added: false,
            revealed: false, attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => {},
        restore: async () => {},
      }, undefined, { index, count: 7 });
      scans.push(judged);
    }
    expect(scans.flat().sort()).toEqual(targets.map(({ ref }) => ref).sort());
    if (context !== "sibling") expect(scans.filter((scan) => scan.length).length).toBeGreaterThan(1);
  });

  it("keeps a row's revealed control when other roots differ between partitions", async () => {
    const row = { ref: "row", element: "row", row: true, focus: false };
    const action = { ref: "action-0", element: "action-0", row: false, focus: true, ancestors: ["row"] };
    const extra = Array.from({ length: 3 }, (_, index) => ({
      ref: `extra-row-${index}`, element: `extra-row-${index}`, row: true, focus: false,
    }));
    const judged: string[] = [];
    for (let index = 0; index < 3; index++) {
      const roots = index === 1 ? [row, ...extra] : [row];
      let revealed = false;
      const saved: boolean[] = [];
      await walkStates({
        targets: async () => revealed ? [...roots, action] : roots,
        prepare: async (target, state) => {
          saved.push(revealed);
          return { point: { x: target.ref === row.ref || target.ref === action.ref ? 0 : 1, y: 0 }, focused: state === "focus" };
        },
        point: async () => ({ x: 0, y: 0 }),
        hover: async ({ x }) => { revealed = x === 0; },
        inspect: async (target, state, _context, _relative, _fast, judge = true) => {
          if (judge && target.ref === action.ref) judged.push(state);
          return { layout: false, paint: false, ring: false, reach: false, added: false,
            revealed: target.ref === row.ref && state === "hover", attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => { revealed = false; },
        restore: async () => { revealed = saved.pop()!; },
      }, undefined, { index, count: 3 });
    }
    expect(judged.sort()).toEqual(["focus", "hover"]);
  });

  it("spreads patterned top-level state walks across partitions", async () => {
    const rows = Array.from({ length: 30 }, (_, index) => ({
      ref: `row-${index}`, element: `row-${index}`, row: true, focus: false,
    }));
    const scans: string[][] = [];
    for (let index = 0; index < 3; index++) {
      const judged: string[] = [];
      await walkStates({
        targets: async () => rows,
        prepare: async () => ({ point: { x: 0, y: 0 }, focused: false }),
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => {},
        inspect: async (target, _state, _context, _relative, _fast, judge = true) => {
          if (judge) judged.push(target.ref);
          return { layout: false, paint: false, ring: false, reach: false, added: false,
            revealed: false, attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => {},
        restore: async () => {},
      }, undefined, { index, count: 3 });
      scans.push(judged);
    }
    const sizes = scans.map((scan) => scan.length);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(3);
    expect(scans.flat().sort()).toEqual(rows.map(({ ref }) => ref).sort());
  });

  it("shares the controls revealed by a dense hover across state partitions", async () => {
    const row = { ref: "row", element: "row", row: true, focus: false };
    const actions = Array.from({ length: 12 }, (_, index) => ({
      ref: `action-${index}`, element: `action-${index}`, row: false, focus: true, ancestors: ["row"],
    }));
    const scans: string[][] = [];
    for (let index = 0; index < 3; index++) {
      let revealed = false;
      const judged: string[] = [];
      await walkStates({
        targets: async () => revealed ? [row, ...actions] : [row],
        prepare: async (_target, state) => ({ point: { x: 0, y: 0 }, focused: state === "focus" }),
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => { revealed = true; },
        inspect: async (target, state, _context, _relative, _fast, judge = true) => {
          if (judge && target.ref !== row.ref) judged.push(`${state}:${target.ref}`);
          return { layout: false, paint: false, ring: false, reach: false, added: false,
            revealed: target.ref === row.ref && state === "hover", attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => { revealed = false; },
        restore: async () => {},
      }, undefined, { index, count: 3 });
      scans.push(judged);
    }
    expect(scans.flat().filter((entry) => entry.startsWith("focus:")).sort())
      .toEqual(actions.map(({ ref }) => `focus:${ref}`).sort());
    expect(scans.filter((scan) => scan.some((entry) => entry.startsWith("focus:"))).length).toBeGreaterThan(1);
  });

  it("checks distinct sibling controls revealed by the same hover and verifies their inventory", async () => {
    const row = { ref: "row", element: "row", row: true, focus: false };
    const actions = Array.from({ length: 8 }, (_, index) => ({
      ref: `action-${index}`, element: `action-${index}`, identity: `action-${index}`,
      ownerKey: "button-siblings", row: false, focus: true, ancestors: ["row"],
    }));
    const scans: string[][] = [];
    const proofs: StateProof[] = [];
    for (let index = 0; index < 4; index++) {
      let revealed = false;
      const judged: string[] = [];
      const proof = await walkStates({
        targets: async () => revealed ? [row, ...actions] : [row],
        prepare: async (_target, state) => ({ point: { x: 0, y: 0 }, focused: state === "focus" }),
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => { revealed = true; },
        inspect: async (target, state, _context, _relative, _fast, judge = true) => {
          if (judge && target.ref !== row.ref) judged.push(`${state}:${target.ref}`);
          return { layout: false, paint: false, ring: false, reach: false, added: false,
            revealed: target.ref === row.ref && state === "hover", attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => { revealed = false; },
        restore: async () => {},
      }, undefined, { index, count: 4 });
      scans.push(judged);
      if (proof) proofs.push(proof);
    }
    expect(() => verifyStateShares(proofs)).not.toThrow();
    for (const state of ["focus", "hover"]) {
      expect(scans.flat().filter((entry) => entry.startsWith(`${state}:`)).sort())
        .toEqual(actions.map(({ ref }) => `${state}:${ref}`).sort());
    }
  });

  it.each([4, 12])("judges each row's %i revealed controls once across partitions", async (count) => {
    const rows = Array.from({ length: 4 }, (_, index) => ({
      ref: `small-row-${index}`, element: `small-row-${index}`, row: true, focus: false,
    }));
    const actions = rows.map((row) => Array.from({ length: count }, (_, index) => ({
      ref: `${row.ref}-action-${index}`, element: `${row.ref}-action-${index}`,
      row: false, focus: true, ancestors: [row.ref],
    })));
    const scans: string[][] = [];
    for (let partition = 0; partition < 3; partition++) {
      let active = -1;
      const saved: number[] = [];
      const judged: string[] = [];
      await walkStates({
        targets: async () => active < 0 ? rows : [...rows, ...actions[active]!],
        prepare: async (target, state) => {
          saved.push(active);
          const index = rows.findIndex((row) => target.ref === row.ref || target.ancestors?.includes(row.ref));
          return { point: { x: index, y: 0 }, focused: state === "focus" };
        },
        point: async () => ({ x: active, y: 0 }),
        hover: async ({ x }) => { active = x; },
        inspect: async (target, state, _context, _relative, _fast, judge = true) => {
          if (judge) judged.push(`${state}:${target.ref}`);
          return { layout: false, paint: false, ring: false, reach: false, added: false,
            revealed: target.row && state === "hover", attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => { active = -1; },
        restore: async () => { active = saved.pop()!; },
      }, undefined, { index: partition, count: 3 });
      scans.push(judged);
    }
    for (const [index, row] of rows.entries()) {
      expect(scans.flat().filter((entry) => entry === `hover:${row.ref}`)).toHaveLength(1);
      for (const action of actions[index]!) {
        expect(scans.flat().filter((entry) => entry === `focus:${action.ref}`)).toHaveLength(1);
        expect(scans.flat().filter((entry) => entry === `hover:${action.ref}`)).toHaveLength(1);
      }
    }
  });

  it.each([[7, 12], [9, 12], [10, 12], [6, 13]])("shares large reveals within %i partitions across %i rows without repeating every root", async (count, rowCount) => {
    const rows = Array.from({ length: rowCount }, (_, index) => ({
      ref: `group-row-${index}`, element: `group-row-${index}`, row: true, focus: false,
    }));
    const actions = rows.map((row) => Array.from({ length: 12 }, (_, index) => ({
      ref: `${row.ref}-action-${index}`, element: `${row.ref}-action-${index}`,
      row: false, focus: true, ancestors: [row.ref],
    })));
    const scans: string[][] = [];
    const walked: string[][] = [];
    for (let partition = 0; partition < count; partition++) {
      let active = -1;
      const saved: number[] = [];
      const judged: string[] = [];
      const visited: string[] = [];
      await walkStates({
        targets: async () => active < 0 ? rows : [...rows, ...actions[active]!],
        prepare: async (target, state) => {
          saved.push(active);
          const index = rows.findIndex((row) => target.ref === row.ref || target.ancestors?.includes(row.ref));
          return { point: { x: index, y: 0 }, focused: state === "focus" };
        },
        point: async () => ({ x: active, y: 0 }),
        hover: async ({ x }) => { active = x; },
        inspect: async (target, state, _context, _relative, _fast, judge = true) => {
          if (target.row && state === "hover") visited.push(target.ref);
          if (judge) judged.push(`${state}:${target.ref}`);
          return { layout: false, paint: false, ring: false, reach: false, added: false,
            revealed: target.row && state === "hover", attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => { active = -1; },
        restore: async () => { active = saved.pop()!; },
      }, undefined, { index: partition, count });
      scans.push(judged);
      walked.push(visited);
    }
    for (const [index, row] of rows.entries()) {
      const visits = walked.flat().filter((ref) => ref === row.ref).length;
      expect(visits).toBeGreaterThanOrEqual(2);
      expect(visits).toBeLessThanOrEqual(3);
      expect(visits).toBeLessThan(count);
      expect(scans.flat().filter((entry) => entry === `hover:${row.ref}`)).toHaveLength(1);
      const focus = actions[index]!.map(({ ref }) => `focus:${ref}`);
      expect(scans.flat().filter((entry) => focus.includes(entry)).sort()).toEqual(focus.sort());
      expect(scans.filter((scan) => scan.some((entry) => focus.includes(entry))).length).toBeGreaterThan(1);
      const hover = actions[index]!.map(({ ref }) => `hover:${ref}`);
      expect(scans.flat().filter((entry) => hover.includes(entry)).sort()).toEqual(hover.sort());
      expect(scans.filter((scan) => scan.some((entry) => hover.includes(entry))).length).toBeGreaterThan(1);
    }
  });

  it("shares controls revealed by a nested hover within the root's partition group", async () => {
    const roots = Array.from({ length: 12 }, (_, index) => ({
      ref: `nested-root-${index}`, element: `nested-root-${index}`, row: true, focus: false,
    }));
    const root = roots[0]!;
    const row = { ref: "nested-row", element: "nested-row", row: true, focus: false, ancestors: [root.ref] };
    const actions = Array.from({ length: 12 }, (_, index) => ({
      ref: `nested-action-${index}`, element: `nested-action-${index}`, row: false, focus: true, ancestors: [root.ref, row.ref],
    }));
    const scans: string[][] = [];
    for (let index = 0; index < 9; index++) {
      let level = 0;
      const saved: number[] = [];
      const judged: string[] = [];
      const point = (ref: string) => ({ x: ref === root.ref ? 1 : ref === row.ref ? 2 : 3, y: 0 });
      await walkStates({
        targets: async () => level === 2 ? [...roots, row, ...actions] : level === 1 ? [...roots, row] : roots,
        prepare: async (target, state) => {
          saved.push(level);
          return { point: point(target.ref), focused: state === "focus" };
        },
        point: async (ref) => point(ref),
        hover: async ({ x }) => { if (x === 1 || x === 2) level = x; },
        inspect: async (target, state, _context, _relative, _fast, judge = true) => {
          if (judge && target.ref.startsWith("nested-action-")) judged.push(`${state}:${target.ref}`);
          return { layout: false, paint: false, ring: false, reach: false, added: false,
            revealed: state === "hover" && (target.ref === root.ref || target.ref === row.ref), attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => { level = 0; },
        restore: async () => { level = saved.pop()!; },
      }, undefined, { index, count: 9 });
      scans.push(judged);
    }
    for (const state of ["focus", "hover"]) {
      expect(scans.flat().filter((entry) => entry.startsWith(`${state}:`)).sort())
        .toEqual(actions.map(({ ref }) => `${state}:${ref}`).sort());
      expect(scans.filter((scan) => scan.some((entry) => entry.startsWith(`${state}:`))).length).toBeGreaterThan(1);
    }
  });

  it("shares scrolling reveals within a dense root's partition group", async () => {
    const roots = Array.from({ length: 12 }, (_, index) => ({
      ref: `scroll-root-${index}`, element: `scroll-root-${index}`, row: false, focus: true,
    }));
    const actions = Array.from({ length: 12 }, (_, index) => ({
      ref: `scrolled-action-${index}`, element: `scrolled-action-${index}`, row: false, focus: true,
    }));
    const scans: string[][] = [];
    for (let index = 0; index < 7; index++) {
      let revealed = false;
      const saved: boolean[] = [];
      const judged: string[] = [];
      await walkStates({
        targets: async () => revealed ? [...roots, ...actions] : roots,
        prepare: async (target, state) => {
          saved.push(revealed);
          const scrolling = target.ref === roots[0]!.ref && state === "focus";
          if (scrolling) revealed = true;
          return { point: { x: 0, y: 0 }, focused: state === "focus", relative: scrolling };
        },
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => {},
        inspect: async (target, state, _context, _relative, _fast, judge = true) => {
          if (judge) judged.push(`${state}:${target.ref}`);
          return { layout: false, paint: false, ring: false, reach: false, added: false,
            revealed: target.ref === roots[0]!.ref && state === "focus", attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => {},
        restore: async () => { revealed = saved.pop()!; },
      }, undefined, { index, count: 7 });
      scans.push(judged);
    }
    for (const state of ["focus", "hover"]) {
      const expected = actions.map(({ ref }) => `${state}:${ref}`).sort();
      expect(scans.flat().filter((entry) => expected.includes(entry)).sort()).toEqual(expected);
    }
    expect(scans.filter((scan) => scan.some((entry) => entry.startsWith("focus:scrolled-action-"))).length).toBeGreaterThan(1);
  });

  it("keeps an existing control's focus check in a painted hover without a reveal", async () => {
    const row = { ref: "row", element: "row", row: true, focus: false };
    const action = { ref: "action", element: "action", row: false, focus: true, ancestors: ["row"] };
    const judged: string[] = [];
    for (let index = 0; index < 3; index++) {
      await walkStates({
        targets: async () => [row, action],
        prepare: async (_target, state) => ({ point: { x: 0, y: 0 }, focused: state === "focus" }),
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => {},
        inspect: async (target, state, context, _relative, _fast, judge = true, _discoverBefore, observePaint = false) => {
          if (judge) judged.push(`${state}:${target.ref}:${context.join()}`);
          return { layout: false, paint: (judge || observePaint) && target.ref === row.ref && state === "hover",
            ring: false, reach: false, added: false, revealed: false, attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => {},
        restore: async () => {},
      }, undefined, { index, count: 3 });
    }
    expect(judged.filter((entry) => entry === "focus:action:hover of row")).toHaveLength(1);
  });

  it("keeps controls revealed by scrolling when the following hover changes no targets", async () => {
    const row = { ref: "row", element: "row", row: true, focus: false };
    const action = { ref: "action", element: "action", row: false, focus: true, ancestors: ["row"] };
    const judged: string[] = [];
    await walkStates({
      targets: async () => [row],
      prepare: async (target, state) => ({
        point: { x: 0, y: 0 },
        focused: state === "focus",
        scrolled: target === row,
        relative: target === row,
        changes: target === row ? {
          layout: true, paint: false, ring: false, reach: false, added: true, revealed: true,
          attributes: false, stylesheets: false, targetsUnchanged: false, targets: [row, action],
        } : undefined,
      }),
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => {},
      inspect: async (target, state, context) => {
        judged.push(`${state}:${target.ref}:${context.join()}`);
        return { layout: target === row, paint: false, ring: false, reach: false, added: false,
          revealed: false, attributes: false, stylesheets: false, targetsUnchanged: true, hoverChanged: false };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    });
    expect(judged).toContain("focus:action:hover of row");
  });

  it("shares the states revealed by scrolling across partitions without dropping any", async () => {
    const root = { ref: "root", element: "root", identity: "root", row: true, focus: true };
    const revealed = Array.from({ length: 12 }, (_, index) => ({
      ref: `late-${index}`, element: `late-${index}`, identity: `late-${index}`, row: false, focus: true,
    }));
    const scans: string[][] = [];
    for (let index = 0; index < 3; index++) {
      let visible = false;
      const judged: string[] = [];
      await walkStates({
        targets: async () => visible ? [root, ...revealed] : [root],
        prepare: async (target, state) => {
          if (target.ref === "root" && state === "focus") visible = true;
          return { point: { x: 0, y: 0 }, focused: state === "focus", relative: target.ref === "root" && state === "focus" };
        },
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => {},
        inspect: async (target, state, _context, _relative, _fast, judge = true) => {
          if (judge) judged.push(`${state}:${target.ref}`);
          return { layout: false, paint: false, ring: false, reach: false, added: false, revealed: target.ref === "root" && state === "focus", attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => {},
        restore: async () => {},
      }, undefined, { index, count: 3 });
      scans.push(judged);
    }
    const actions = scans.flat().filter((entry) => entry.startsWith("focus:late-"));
    expect(actions.sort()).toEqual(revealed.map(({ ref }) => `focus:${ref}`).sort());
    expect(scans.filter((scan) => scan.some((entry) => entry.startsWith("focus:late-"))).length).toBeGreaterThan(1);
  });

  it("judges a scroll reveal once when the initial roots are partitioned", async () => {
    const roots = Array.from({ length: 4 }, (_, index) => ({
      ref: `root-${index}`, element: `root-${index}`, row: false, focus: true,
    }));
    const action = { ref: "after-scroll", element: "after-scroll", row: false, focus: true };
    const scans: string[][] = [];
    for (let index = 0; index < 3; index++) {
      let revealed = false;
      const saved: boolean[] = [];
      const judged: string[] = [];
      await walkStates({
        targets: async () => revealed ? [...roots, action] : roots,
        prepare: async (target, state) => {
          saved.push(revealed);
          const scrolling = target.ref === "root-0" && state === "focus";
          if (scrolling) revealed = true;
          return { point: { x: 0, y: 0 }, focused: state === "focus", relative: scrolling };
        },
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => {},
        inspect: async (target, state, _context, _relative, _fast, judge = true) => {
          if (judge) judged.push(`${state}:${target.ref}`);
          return { layout: false, paint: false, ring: false, reach: false, added: false,
            revealed: target.ref === "root-0" && state === "focus", attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => {},
        restore: async () => { revealed = saved.pop()!; },
      }, undefined, { index, count: 3 });
      scans.push(judged);
    }
    expect(scans.flat().filter((entry) => entry === "focus:root-0")).toHaveLength(1);
    expect(scans.flat().filter((entry) => entry === "focus:after-scroll")).toHaveLength(1);
    expect(scans.flat().filter((entry) => entry === "hover:after-scroll")).toHaveLength(1);
  });

  it("does not chase offscreen rows mounted by a scroll through an unbounded virtual list", async () => {
    const root = { ref: "root", element: "root", row: false, focus: true };
    const next = { ref: "next", element: "next", row: false, focus: true };
    let visible = false;
    const prepared: Array<[string, boolean]> = [];
    await walkStates({
      targets: async () => visible ? [root, next] : [root],
      prepare: async (target, state, visibleOnly = false) => {
        prepared.push([target.ref, visibleOnly]);
        if (target.ref === "root" && state === "focus") visible = true;
        return { point: null, focused: state === "focus" && (!visibleOnly || target.ref === "root"), relative: target.ref === "root" && state === "focus" };
      },
      point: async () => null,
      hover: async () => {},
      inspect: async (target, state) => ({
        layout: false, paint: false, ring: false, reach: false, added: false,
        revealed: target.ref === "root" && state === "focus", attributes: false, stylesheets: false,
      }),
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    });
    expect(prepared).toContainEqual(["next", true]);
  });

  it("can scroll to a control revealed by hovering a row mounted by an earlier scroll", async () => {
    const root = { ref: "root", element: "root", row: false, focus: true };
    const row = { ref: "row", element: "row", row: true, focus: false };
    const action = { ref: "action", element: "action", row: false, focus: true, ancestors: ["row"] };
    let scrolled = false;
    let hovering = false;
    const prepared: Array<[string, boolean]> = [];
    await walkStates({
      targets: async () => [root, ...(scrolled ? [row] : []), ...(hovering ? [action] : [])],
      prepare: async (target, state, visibleOnly = false) => {
        prepared.push([`${state}:${target.ref}`, visibleOnly]);
        const moved = target.ref === "root" && state === "focus";
        if (moved) scrolled = true;
        return { point: target.ref === "row" ? { x: 1, y: 1 } : null, focused: state === "focus",
          relative: moved || target.ref === "row", scrolled: moved };
      },
      point: async () => ({ x: 1, y: 1 }),
      hover: async () => { hovering = true; },
      inspect: async (target, state) => ({
        layout: false, paint: false, ring: false, reach: false, added: false,
        revealed: (target.ref === "root" && state === "focus") || (target.ref === "row" && state === "hover"),
        attributes: false, stylesheets: false,
      }),
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => { hovering = false; },
      restore: async () => {},
    });
    expect(prepared).toContainEqual(["focus:action", false]);
  });

  it("keeps a control revealed by one hover available while another row is hovered", async () => {
    const rows = ["first", "second"].map((ref) => ({ ref, element: ref, identity: ref, row: true, focus: false }));
    const action = { ref: "sticky", element: "sticky", identity: "sticky", row: false, focus: true };
    const judged: string[] = [];
    for (let index = 0; index < 3; index++) {
      let revealed = false;
      await walkStates({
        targets: async () => revealed ? [...rows, action] : rows,
        prepare: async (target, state) => ({ point: { x: target.ref === "first" ? 0 : 1, y: 0 }, focused: state === "focus" }),
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => { revealed = true; },
        inspect: async (target, state, context, _relative, _fast, judge = true) => {
          if (judge) judged.push(`${state}:${target.ref}:${context.join()}`);
          return { layout: false, paint: false, ring: false, reach: false, added: false, revealed: state === "hover" && target.ref !== "sticky", attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => {},
        restore: async () => {},
      }, undefined, { index, count: 3 });
    }
    expect(judged.filter((entry) => entry === "focus:sticky:hover of first")).toHaveLength(1);
    expect(judged.filter((entry) => entry === "focus:sticky:hover of second")).toHaveLength(1);
  });

  it("does not attribute controls mounted by scrolling to the row reached by that scroll", async () => {
    const rows = ["first", "second"].map((ref) => ({ ref, element: ref, row: true, focus: false }));
    const action = { ref: "scrolled-control", element: "scrolled-control", row: false, focus: true };
    const shared = { ref: "hover-control", element: "hover-control", row: false, focus: true };
    const marker = { ref: "hover-marker", element: "hover-marker", row: true, focus: false };
    const judged: string[] = [];
    let scrolled = false;
    let sharedVisible = false;
    let markerVisible = false;
    const targets = () => [...rows, ...(scrolled ? [action] : []), ...(sharedVisible ? [shared] : []), ...(markerVisible ? [marker] : [])];
    await walkStates({
      targets: async () => targets(),
      prepare: async (target, state) => {
        const moved = target.ref === "first" && state === "hover" && !scrolled;
        if (moved) scrolled = true;
        const changes = moved ? { layout: true, paint: false, ring: false, reach: false, added: true,
          revealed: true, attributes: false, stylesheets: false, targets: targets() } : undefined;
        return { point: { x: target.ref === "second" ? 2 : 1, y: 0 }, focused: state === "focus", relative: moved, scrolled: moved, changes };
      },
      point: async () => ({ x: 1, y: 0 }),
      hover: async ({ x }) => { if (x === 2) markerVisible = true; else sharedVisible = true; },
      inspect: async (target, state, context) => {
        judged.push(`${state}:${target.ref}:${context.join()}`);
        const reveal = state === "hover" && (target.ref === "first" || target.ref === "second");
        return { layout: reveal, paint: false, ring: false, reach: false, added: reveal,
          revealed: reveal, attributes: false, stylesheets: false };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    });
    expect(judged).toContain("focus:scrolled-control:");
    expect(judged).not.toContain("focus:scrolled-control:hover of first");
    expect(judged).not.toContain("focus:scrolled-control:hover of second");
    expect(judged).toContain("focus:hover-control:hover of second");
  });

  it.each([false, true])("focuses a scrolled row's controls only when its hover was already active: %s", async (hoveredBeforeMove) => {
    const row = { ref: "row", element: "row", row: true, focus: false };
    const action = { ref: "action", element: "action", row: false, focus: true, ancestors: ["row"] };
    const contexts: string[] = [];
    await walkStates({
      targets: async () => [row, action],
      prepare: async (target, state) => {
        const scrolled = target.ref === "row" && state === "hover";
        const changes = scrolled ? {
          layout: true, paint: true, ring: false, reach: false, added: false,
          revealed: true, attributes: true, stylesheets: false, targets: [row, action],
        } : undefined;
        return { point: { x: 0, y: 0 }, focused: state === "focus", relative: scrolled, scrolled, hoveredBeforeMove, changes };
      },
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => {},
      inspect: async (target, state, context) => {
        if (target.ref === "action" && state === "focus") contexts.push(context.join());
        return { layout: false, paint: false, ring: false, reach: false, added: false, revealed: false, attributes: false, stylesheets: false, hoverChanged: false };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    });
    expect(contexts).toContain("");
    expect(contexts.includes("hover of row")).toBe(hoveredBeforeMove);
  });

  it("reuses the discovered target snapshot while checking a revealed action", async () => {
    const row = { ref: "row", element: "row", row: true, focus: false };
    const action = { ref: "action", element: "action", row: false, focus: true, ancestors: ["row"] };
    const seen: string[] = [];
    let queries = 0;
    let visible = false;
    await walkStates({
      targets: async () => { queries++; return visible ? [row, action] : [row]; },
      prepare: async (target, state) => ({ point: { x: target.ref === "row" ? 0 : 1, y: 0 }, focused: state === "focus" }),
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => { visible = true; },
      inspect: async (target, state) => {
        seen.push(`${state}:${target.ref}`);
        return { layout: false, paint: false, ring: false, reach: false, added: false, revealed: target.ref === "row" && state === "hover", attributes: false, stylesheets: false };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => { visible = false; },
      restore: async () => {},
    });
    expect(seen).toEqual(expect.arrayContaining(["hover:row", "hover:action", "focus:action"]));
    expect(queries).toBeLessThanOrEqual(4);
  });

  it("batches refreshed target snapshots with the state that needs them", async () => {
    const rows = ["first", "second"].map((ref) => ({ ref, element: ref, row: true, focus: false }));
    const actions = rows.map(({ ref }) => ({ ref: `${ref}-action`, element: `${ref}-action`, row: false, focus: true, ancestors: [ref] }));
    const revealed = new Set<string>();
    const seen: string[] = [];
    let queries = 0;
    const snapshot = () => [...rows, ...actions.filter(({ ref }) => revealed.has(ref))];
    await walkStates({
      batchedTargets: true,
      targets: async () => { queries++; return snapshot(); },
      prepare: async (target, state) => ({
        point: { x: target.ref.startsWith("first") ? 0 : 1, y: 0 },
        focused: state === "focus",
      }),
      point: async () => ({ x: 0, y: 0 }),
      hover: async ({ x }) => { revealed.add(actions[x]!.ref); },
      inspect: async (target, state) => {
        seen.push(`${state}:${target.ref}`);
        const added = state === "hover" && rows.some(({ ref }) => ref === target.ref);
        return { layout: false, paint: false, ring: false, reach: false, added: false,
          revealed: added, attributes: false, stylesheets: false, targets: added ? snapshot() : undefined };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async (refresh) => refresh ? snapshot() : undefined,
      settle: async () => {},
      park: async () => {},
      restore: async (_keep, refresh) => refresh ? snapshot() : undefined,
    });
    expect(seen).toEqual(expect.arrayContaining(["focus:first-action", "focus:second-action"]));
    expect(queries).toBeLessThanOrEqual(2);
  });

  it("rejects an invalid state partition rather than silently skipping coverage", async () => {
    const driver = {} as Parameters<typeof walkStates>[0];
    await expect(walkStates(driver, undefined, { index: 3, count: 3 })).rejects.toThrow("invalid state partition");
    await expect(walkStates(driver, undefined, { index: 0, count: 0 })).rejects.toThrow("invalid state partition");
  });

  it("focuses an existing control again while its row reveals content on hover", async () => {
    const row = { ref: "row", element: "row", row: true, focus: false };
    const action = { ref: "action", element: "action", row: false, focus: true, ancestors: ["row"] };
    const reveal = { ref: "reveal", element: "reveal", row: true, focus: false, ancestors: ["row"] };
    let visible = false;
    const seen: string[] = [];
    await walkStates({
      targets: async () => visible ? [row, action, reveal] : [row, action],
      prepare: async ({ ref }) => ({ point: { x: ref === "row" ? 0 : 1, y: 0 }, focused: true }),
      point: async () => ({ x: 0, y: 0 }),
      hover: async ({ x }) => { if (x === 0) visible = true; },
      inspect: async ({ ref }, state, context) => {
        seen.push(`${state}:${ref}:${context.join()}`);
        return { layout: false, paint: false, ring: false, reach: false, added: false, revealed: ref === "row" && state === "hover", attributes: false, stylesheets: false };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    });
    expect(seen).toContain("focus:action:hover of row");
  });

  it("focuses a row's existing control in its painted hover without rediscovering unchanged targets", async () => {
    const row = { ref: "row", element: "row", row: true, focus: false };
    const action = { ref: "action", element: "action", row: false, focus: true, ancestors: ["row"] };
    const judged: string[] = [];
    for (let index = 0; index < 3; index++) {
      let queries = 0;
      await walkStates({
        targets: async () => { queries++; return [row, action]; },
        prepare: async (_target, state) => ({ point: { x: 0, y: 0 }, focused: state === "focus" }),
        point: async () => ({ x: 0, y: 0 }),
        hover: async () => {},
        inspect: async (target, state, context, _relative, _fast, judge = true, _discoverBefore, observePaint = false) => {
          if (judge) judged.push(`${state}:${target.ref}:${context.join()}`);
          return {
            layout: false, paint: (judge || observePaint) && target.ref === "row" && state === "hover",
            ring: false, reach: false, added: false, revealed: false, attributes: false, stylesheets: false,
            targetsUnchanged: true,
          };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => {},
        restore: async () => {},
      }, undefined, { index, count: 3 });
      expect(queries).toBe(2);
    }
    expect(judged.filter((entry) => entry === "focus:action:hover of row")).toHaveLength(1);
  });

  it("reuses the post-focus snapshot when an earlier focus changes a row's controls", async () => {
    const row = { ref: "row", element: "row", row: true, focus: false };
    const first = { ref: "first", element: "first", row: false, focus: true, ancestors: ["row"] };
    const later = { ref: "later", element: "later", row: false, focus: true, ancestors: ["row"] };
    let replaced = false;
    const seen: string[] = [];
    await walkStates({
      targets: async () => [row, replaced ? later : first],
      prepare: async (target, state) => {
        if (target.ref === "first" && state === "focus") replaced = true;
        return { point: { x: 0, y: 0 }, focused: state === "focus" };
      },
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => {},
      inspect: async (target, state, context) => {
        seen.push(`${state}:${target.ref}:${context.join()}`);
        const rowHover = target.ref === "row" && state === "hover";
        return {
          layout: false, paint: false, ring: false, reach: false, added: false,
          revealed: rowHover || (target.ref === "first" && state === "focus"),
          attributes: false, stylesheets: false, targetsUnchanged: rowHover,
        };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    });
    expect(seen).toContain("focus:later:hover of row");
  });

  it("checks a missing action directly before replaying its parent hover", async () => {
    const row = { ref: "row", element: "row", row: true, focus: false };
    const action = { ref: "action", element: "action", row: false, focus: true, ancestors: ["row"] };
    let visible = false;
    let hiddenOnce = false;
    const available: string[] = [];
    const seen: string[] = [];
    await walkStates({
      targets: async () => visible ? [row, action] : [row],
      available: async (ref) => { available.push(ref); return visible; },
      prepare: async (target, state) => {
        if (target.ref === "action" && state === "focus" && !hiddenOnce) {
          hiddenOnce = true;
          visible = false;
          return { point: null, focused: false };
        }
        return { point: { x: 0, y: 0 }, focused: state === "focus" };
      },
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => { visible = true; },
      inspect: async (target, state, context) => {
        seen.push(`${state}:${target.ref}:${context.join()}`);
        return { layout: false, paint: false, ring: false, reach: false, added: false, revealed: target.ref === "row" && state === "hover", attributes: false, stylesheets: false };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    });
    expect(available).toEqual(["action"]);
    expect(seen).toContain("focus:action:hover of row");
  });

  it("replays a remounted parent to reach its remounted hover action", async () => {
    const oldRow = { ref: "old-row", element: "row", identity: "row", row: true, focus: false };
    const newRow = { ...oldRow, ref: "new-row" };
    const oldAction = { ref: "old-action", element: "action", identity: "action", row: false, focus: true, ancestors: ["old-row"] };
    const newAction = { ...oldAction, ref: "new-action", ancestors: ["new-row"] };
    let replaced = false;
    let visible = false;
    const seen: string[] = [];
    await walkStates({
      targets: async () => [replaced ? newRow : oldRow, ...(visible ? [replaced ? newAction : oldAction] : [])],
      available: async () => false,
      prepare: async ({ ref }, state) => {
        if (ref === "old-action" && state === "focus") {
          replaced = true;
          visible = false;
          return { point: null, focused: false };
        }
        return { point: { x: 0, y: 0 }, focused: state === "focus" };
      },
      point: async (ref) => ref === "old-row" && replaced ? null : { x: 0, y: 0 },
      hover: async () => { visible = true; },
      inspect: async ({ ref }, state, context) => {
        seen.push(`${state}:${ref}:${context.join()}`);
        return { layout: false, paint: false, ring: false, reach: false, added: false, revealed: ref === "old-row" && state === "hover", attributes: false, stylesheets: false };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    });
    expect(seen).toContain("focus:new-action:hover of row");
  });

  it("visits a new control found while reopening a row", async () => {
    const row = { ref: "row", element: "row", row: true, focus: false };
    const first = { ref: "first", element: "first", identity: "first", route: "first", row: false, focus: true, ancestors: ["row"] };
    const second = { ref: "second", element: "second", identity: "second", route: "second", row: false, focus: true, ancestors: ["row"] };
    const nextFirst = { ...first, ref: "new-first" };
    const nextSecond = { ...second, ref: "new-second" };
    const added = { ref: "added", element: "added", identity: "added", route: "added", row: false, focus: true, ancestors: ["row"] };
    let phase = 0;
    let opened = false;
    const targets = () => phase === 0 ? [row] : phase === 1 ? [row, first, second] : [row, nextFirst, nextSecond, added];
    const seen: string[] = [];
    await walkStates({
      checkedRestore: true,
      targets: async () => targets(),
      available: async (ref) => targets().some((candidate) => candidate.ref === ref),
      prepare: async (target, state) => {
        const present = targets().some((candidate) => candidate.ref === target.ref);
        if (target === first && state === "focus") phase = 0;
        return { point: present ? { x: 0, y: 0 } : null, focused: state === "focus" && present };
      },
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => { if (!phase) { phase = opened ? 2 : 1; opened = true; } },
      inspect: async (target, state, context, _relative, _fast, judge, _discover, _observe, _scrolled, after) => {
        if (judge && state === "focus") seen.push(`${target.ref}:${context.join()}`);
        const revealed = !after && ((target === row && state === "hover") ||
          ((target === first || target === nextSecond) && state === "focus"));
        return { layout: revealed, paint: false, ring: false, reach: false, added: false,
          revealed, attributes: false, stylesheets: false, targetsUnchanged: !revealed && !after };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => { phase = 0; },
      restore: async () => {},
    });
    expect(seen).toContain("added:hover of row,after focus of second");
  });

  it("checks new controls after a focus remounts its row without repeating its existing actions", async () => {
    const row = { ref: "row", element: "row", identity: "row", route: "row", row: true, focus: false };
    let generation = 0;
    let hovered = false;
    let remount = false;
    const action = (name: string) => ({
      ref: `${name}-${generation}`, element: name, identity: name, route: name,
      row: false, focus: true, ancestors: ["row"],
    });
    const targets = () => [
      row,
      ...(hovered ? [action("first"), action("second"), ...(generation ? [action("added")] : [])] : []),
    ];
    const seen: string[] = [];
    await walkStates({
      checkedRestore: true,
      targets: async () => targets(),
      available: async (ref) => targets().some((candidate) => candidate.ref === ref),
      prepare: async (target, state) => {
        const present = targets().some((candidate) => candidate.ref === target.ref);
        if (present && target.identity === "first" && state === "focus") remount = true;
        return { point: present ? { x: 0, y: 0 } : null, focused: present && state === "focus" };
      },
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => { hovered = true; },
      inspect: async (target, state, _context, _relative, _fast, judge, _discover, _observe, _scrolled, after) => {
        if (judge && state === "focus" && !after) seen.push(target.identity!);
        const revealed = !after && target === row && state === "hover";
        return {
          layout: revealed, paint: false, ring: false, reach: false, added: false,
          revealed, attributes: false, stylesheets: false, targets: targets(),
        };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => { hovered = false; },
      restore: async () => {
        if (remount) {
          remount = false;
          if (++generation > 6) throw new Error("repeated restored action");
        }
      },
    });
    expect(seen).toContain("second");
    expect(seen).toContain("added");
  });

  it("does not refocus the same revealed control for every child of its hovered row", async () => {
    const row = { ref: "row", element: "row", row: true, focus: false };
    const first = { ref: "first", element: "first", row: true, focus: false, ancestors: ["row"] };
    const second = { ref: "second", element: "second", row: true, focus: false, ancestors: ["row"] };
    const action = { ref: "action", element: "action", row: false, focus: true, ancestors: ["row"] };
    let visible = false;
    const seen: string[] = [];
    await walkStates({
      targets: async () => visible ? [row, first, second, action] : [row, first, second],
      prepare: async ({ ref }, state) => ({ point: { x: ref === "row" ? 0 : 1, y: 0 }, focused: state === "focus" }),
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => { visible = true; },
      inspect: async ({ ref }, state, context) => {
        seen.push(`${state}:${ref}:${context.join()}`);
        return { layout: true, paint: false, ring: false, reach: false, added: false, revealed: state === "hover", attributes: false, stylesheets: false };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    });
    expect(seen.filter((item) => item.startsWith("focus:action:"))).toEqual([
      "focus:action:hover of row",
      "focus:action:hover of row,hover of action",
    ]);
    expect(seen).toEqual(expect.arrayContaining(["hover:first:", "hover:second:"]));
  });

  it("focuses a hovered control itself without refocusing another control revealed earlier", async () => {
    const first = { ref: "first", element: "first", row: false, focus: true };
    const second = { ref: "second", element: "second", row: false, focus: true };
    const action = { ref: "action", element: "action", row: false, focus: true };
    let visible = false;
    const seen: string[] = [];
    await walkStates({
      targets: async () => visible ? [first, second, action] : [first, second],
      prepare: async ({ ref }, state) => ({ point: { x: ref === "first" ? 1 : 2, y: 0 }, focused: state === "focus" }),
      point: async () => ({ x: 1, y: 0 }),
      hover: async ({ x }) => { if (x === 1) visible = true; },
      inspect: async ({ ref }, state, context) => {
        seen.push(`${state}:${ref}:${context.join()}`);
        return { layout: false, paint: state === "hover" && ref !== "action", ring: false, reach: false,
          added: false, revealed: state === "hover" && ref === "first", attributes: false, stylesheets: false };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    });
    expect(seen).toContain("focus:second:hover of second");
    expect(seen).not.toContain("focus:action:hover of second");
  });

  it("stops a reveal chain that never settles instead of recursing without a bound", async () => {
    const targets = Array.from({ length: 34 }, (_, index) => ({ ref: String(index), element: String(index), row: true, focus: false }));
    let visible = 1;
    await expect(walkStates({
      targets: async () => targets.slice(0, visible),
      prepare: async ({ ref }) => ({ point: { x: Number(ref), y: 0 }, focused: false }),
      point: async (ref) => ({ x: Number(ref), y: 0 }),
      hover: async ({ x }) => { visible = Math.max(visible, x + 2); },
      inspect: async () => ({ layout: true, paint: false, ring: false, reach: false, added: true, revealed: true, attributes: false, stylesheets: false }),
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    })).rejects.toThrow("state traversal exceeded 32 nested reveals");
  });

  it.each([true, false])("visits a control revealed by scrolling, even when the row is reachable: %s", async (reachable) => {
    const row = { ref: "row", element: "row", row: true, focus: false };
    const action = { ref: "action", element: "action", row: false, focus: true };
    let revealed = false;
    const seen: string[] = [];
    await walkStates({
      targets: async () => revealed ? [row, action] : [row],
      prepare: async ({ ref }, state) => {
        if (ref === "row" && state === "hover") {
          revealed = true;
          return { point: reachable ? { x: 0, y: 0 } : null, focused: false, revealed: true };
        }
        return { point: { x: 1, y: 0 }, focused: true };
      },
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => {},
      inspect: async ({ ref }, state) => {
        seen.push(`${state}:${ref}`);
        return { layout: false, paint: false, ring: false, reach: false, added: false, revealed: false, attributes: false, stylesheets: false };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    });
    expect(seen).toContain("focus:action");
    expect(seen).toContain("hover:action");
  });

  it("compares the state after scrolling without losing a newly revealed control", () => {
    const page = render('<div id="scroller" style="height:40px;overflow:auto"><div style="height:200px"></div></div>');
    const scroller = page.querySelector<HTMLElement>("#scroller")!;
    rememberState();
    try {
      stateChanges(true);
      scroller.scrollTop = 100;
      expect(stateChanges({ relative: true }).layout).toBe(false);
      stateChanges(true);
      scroller.insertAdjacentHTML("beforeend", "<button>New action</button>");
      expect(stateChanges({ relative: true }).revealed).toBe(true);
    } finally {
      restoreState();
    }
  });

  it.each([
    { fast: false, revealed: false },
    { fast: false, revealed: true },
    { fast: true, revealed: false },
    { fast: true, revealed: true },
  ])("checks the next state after scrolling, with fast=$fast and a scroll reveal=$revealed", ({ fast, revealed }) => {
    const page = render(`
      <style>#after-scroll:focus { background:red }</style>
      <div id="scroller" style="height:40px;overflow:auto">
        <div style="height:200px"><button id="after-scroll">Action</button></div>
      </div>`);
    const scroller = page.querySelector<HTMLElement>("#scroller")!;
    rememberState();
    try {
      stateChanges({ capture: true, fast });
      scroller.scrollTop = 100;
      if (revealed) scroller.insertAdjacentHTML("beforeend", "<button>New action</button>");
      expect(stateChanges({ relative: true, fast, captureAfter: true }).revealed).toBe(revealed);
      page.querySelector<HTMLButtonElement>("#after-scroll")!.focus({ preventScroll: true });
      const focused = stateChanges({ relative: true, fast });
      expect(focused.layout).toBe(false);
      expect(focused.paint).toBe(true);
    } finally {
      restoreState();
    }
  });

  it("does not mistake document scrolling for a layout change", () => {
    render('<div style="height:3000px">Tall page</div>');
    rememberState();
    try {
      stateChanges(true);
      window.scrollTo(0, 200);
      expect(stateChanges({ relative: true }).layout).toBe(false);
    } finally {
      restoreState();
    }
  });

  it("compares fixed and nonpainting elements without treating a retained scroll as a layout change", () => {
    const page = render(`
      <div style="display:none">Hidden</div>
      <div id="fixed-on-scroll" style="position:fixed;top:8px;left:8px;width:40px;height:20px">Fixed</div>
      <div style="display:contents">Text without a box</div>
      <div style="transform:translateZ(0)"><div style="position:fixed;top:8px;left:60px;width:40px;height:20px">Contained</div></div>
      <div style="height:3000px">Tall page</div>`);
    rememberState();
    try {
      stateChanges(true);
      window.scrollTo(0, 200);
      expect(stateChanges({ relative: true }).layout).toBe(false);
      stateChanges(true);
      page.querySelector<HTMLElement>("#fixed-on-scroll")!.style.top = "20px";
      expect(stateChanges({ relative: true }).layout).toBe(true);
    } finally {
      restoreState();
    }
  });

  it("discovers stable focus targets once rather than once per control", async () => {
    const targets = Array.from({ length: 12 }, (_, index) => ({ ref: String(index), element: String(index), row: false, focus: true }));
    let discoveries = 0;
    const focused: string[] = [];
    await walkStates({
      targets: async () => { discoveries++; return targets; },
      prepare: async () => ({ point: { x: 0, y: 0 }, focused: true }),
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => {},
      inspect: async ({ ref }, state) => {
        if (state === "focus") focused.push(ref);
        return { layout: false, paint: false, ring: state === "focus", reach: false, added: false, revealed: false, attributes: false, stylesheets: false };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    });
    expect(focused).toEqual(targets.map(({ ref }) => ref));
    expect(discoveries).toBeLessThanOrEqual(3);
  });

  it.each(["focus", "hover"] as const)("stops an interrupted %s walk and restores its state before visiting another target", async (state) => {
    const targets = ["first", "second"].map((ref) => ({ ref, element: ref, row: true, focus: state === "focus" }));
    const controller = new AbortController();
    const events: string[] = [];
    const walk = walkStates({
      targets: async () => targets,
      prepare: async ({ ref }) => { events.push(`prepare:${ref}`); return { point: { x: 0, y: 0 }, focused: true }; },
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => { events.push("hover"); },
      inspect: async () => {
        events.push("inspect");
        controller.abort();
        return { layout: false, paint: false, ring: false, reach: false, added: false, revealed: false, attributes: false, stylesheets: false };
      },
      beginHover: async () => { events.push("begin-hover"); },
      endHover: async () => { events.push("end-hover"); },
      beginFocus: async () => { events.push("begin-focus"); },
      endFocus: async () => { events.push("end-focus"); },
      settle: async () => {},
      park: async () => { events.push("park"); },
      restore: async (keepScroll) => { events.push(`restore:${Boolean(keepScroll)}`); },
    }, controller.signal);
    await expect(walk).rejects.toMatchObject({ name: "AbortError" });
    expect(events).toEqual(state === "focus"
      ? ["park", "begin-focus", "prepare:first", "inspect", "restore:false", "end-focus"]
      : ["park", "park", "begin-hover", "prepare:first", "hover", "inspect", "restore:false", "end-hover", "park"]);
  });

  it("does not inspect a hover that was cancelled while the pointer was moving", async () => {
    const controller = new AbortController();
    const inspect = vi.fn(async () => ({ layout: false, paint: false, ring: false, reach: false, added: false, revealed: false, attributes: false, stylesheets: false }));
    const restore = vi.fn(async () => {});
    const park = vi.fn(async () => {});
    const target = { ref: "row", element: "row", row: true, focus: false };
    const walk = walkStates({
      targets: async () => [target],
      prepare: async () => ({ point: { x: 0, y: 0 }, focused: false }),
      point: async () => null,
      hover: async () => { controller.abort(); },
      inspect,
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park,
      restore,
    }, controller.signal);
    await expect(walk).rejects.toMatchObject({ name: "AbortError" });
    expect(inspect).not.toHaveBeenCalled();
    expect(restore).toHaveBeenCalledOnce();
    expect(park).toHaveBeenCalledTimes(3);
  });

  it("rediscovers a target removed by one focus and restored by the next", async () => {
    const first = { ref: "first", element: "first", row: false, focus: true };
    const second = { ref: "second", element: "second", row: false, focus: true };
    const action = { ref: "action", element: "action", row: true, focus: false };
    let visible = true;
    const seen: string[] = [];
    await walkStates({
      targets: async () => visible ? [first, second, action] : [first, second],
      prepare: async () => ({ point: { x: 0, y: 0 }, focused: true }),
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => {},
      inspect: async ({ ref }, state, context) => {
        seen.push(`${state}:${ref}:${context.join()}`);
        if (state === "focus" && ref === "first") visible = false;
        if (state === "focus" && ref === "second") visible = true;
        return { layout: true, paint: false, ring: false, reach: false, added: false, revealed: state === "focus", attributes: false, stylesheets: false };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    });
    expect(seen).toContain("hover:action:focus of second");
  });

  it("parks between sibling hover targets so each starts from rest", async () => {
    const targets = ["first", "second", "third"].map((ref) => ({ ref, element: ref, row: true, focus: false }));
    const seen: string[] = [];
    const pointer: string[] = [];
    await walkStates({
      targets: async () => targets,
      prepare: async ({ ref }) => ({ point: { x: targets.findIndex((target) => target.ref === ref), y: 0 }, focused: false }),
      point: async (ref) => ({ x: targets.findIndex((target) => target.ref === ref), y: 0 }),
      hover: async ({ x }) => { pointer.push(`hover:${x}`); },
      inspect: async ({ ref }) => {
        seen.push(ref);
        return { layout: false, paint: false, ring: false, reach: false, added: false, revealed: false, attributes: false, stylesheets: false };
      },
      settle: async () => {},
      park: async () => { pointer.push("park"); },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      restore: async () => {},
    });
    expect(seen).toEqual(["first", "second", "third"]);
    expect(pointer).toEqual(["park", "park", "hover:0", "park", "hover:1", "park", "hover:2", "park"]);
  });

  it("does not revisit a target already in the current hover ancestry", async () => {
    const targets = ["first", "second", "third"].map((ref) => ({ ref, element: ref, row: true, focus: false }));
    const visible: Record<number, number[]> = { [-1]: [0], 0: [0, 1], 1: [1, 2], 2: [2, 0] };
    const seen: string[] = [];
    let pointer = -1;
    await walkStates({
      targets: async () => visible[pointer]!.map((index) => targets[index]!),
      prepare: async ({ ref }) => ({ point: { x: targets.findIndex((target) => target.ref === ref), y: 0 }, focused: false }),
      point: async (ref) => ({ x: targets.findIndex((target) => target.ref === ref), y: 0 }),
      hover: async ({ x }) => { pointer = x; },
      inspect: async ({ ref }) => {
        seen.push(ref);
        return { layout: true, paint: true, ring: false, reach: false, added: false, revealed: true, attributes: false, stylesheets: false };
      },
      settle: async () => {},
      park: async () => { pointer = -1; },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      restore: async () => {},
    });
    expect(seen).toEqual(["first", "second", "third"]);
  });

  it("finds inline and semantic rows and all operable ARIA roles", () => {
    render(`
      <section id="section-row" style="display:inline-flex;width:120px;height:40px"></section>
      <div id="custom-combobox" role="combobox" style="width:120px;height:40px"></div>
      <div id="custom-treeitem" role="treeitem" style="width:120px;height:40px"></div>
      <div id="editor" contenteditable="plaintext-only" style="width:120px;height:40px"></div>`);
    const targets = markStateTargets();
    expect(targets.find(({ element }) => element.includes("#section-row"))?.row).toBe(true);
    for (const id of ["custom-combobox", "custom-treeitem", "editor"]) {
      expect(targets.find(({ element }) => element.includes(`#${id}`))?.focus).toBe(true);
    }
  });

  it("visits an image's hover state and its nested control", () => {
    const page = render(`
      <div id="image-row" style="display:flex">
        <span id="avatar-root" data-ouro="avatar" role="img" aria-label="Person" style="display:inline-flex;width:40px;height:40px">
          <button id="avatar-control">Open</button>
        </span>
      </div>`);
    const targets = markStateTargets();
    expect(targets.find(({ element }) => element.includes("#image-row"))?.row).toBe(true);
    expect(targets.find(({ element }) => element.includes("#avatar-root"))?.row).toBe(true);
    expect(targets.find(({ element }) => element.includes("#avatar-control"))?.focus).toBe(true);
    page.remove();
  });

  it("aims at a row rather than a different nested hover target", () => {
    const page = render('<div id="outer-row" style="position:relative;width:200px;height:200px"><div id="inner-row" style="position:absolute;inset:40px"></div></div>');
    const target = markStateTargets().find(({ element }) => element.includes("#outer-row"))!;
    const point = statePoint(target.ref)!;
    expect(page.querySelector("#inner-row")!.contains(document.elementFromPoint(point.x, point.y))).toBe(false);
  });

  it("finds the reachable part of a row when nested controls cover its usual points", () => {
    const page = render(`<div id="outer-row" style="position:relative;width:200px;height:200px">
      <button style="position:absolute;left:4px;top:4px;width:32px;height:32px"></button>
      <button style="position:absolute;right:4px;top:4px;width:32px;height:32px"></button>
      <button style="position:absolute;left:4px;bottom:4px;width:32px;height:32px"></button>
      <button style="position:absolute;right:4px;bottom:4px;width:32px;height:32px"></button>
      <button style="position:absolute;left:84px;top:84px;width:32px;height:32px"></button>
    </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#outer-row"))!;
    const point = statePoint(target.ref);
    expect(point).not.toBeNull();
    expect(document.elementFromPoint(point!.x, point!.y)).toBe(page.querySelector("#outer-row"));
  });

  it("does not mistake a fully covered row for its nested control", () => {
    render('<div id="covered-row" style="position:relative;width:200px;height:200px"><button style="position:absolute;inset:0"></button></div>');
    const target = markStateTargets().find(({ element }) => element.includes("#covered-row"))!;
    expect(statePoint(target.ref)).toBeNull();
  });

  it("finds the exposed corners around a rounded nested control", () => {
    const page = render('<div id="rounded-row" style="position:relative;width:200px;height:200px"><button style="position:absolute;inset:0;border-radius:20px"></button></div>');
    const target = markStateTargets().find(({ element }) => element.includes("#rounded-row"))!;
    const point = statePoint(target.ref);
    expect(point).not.toBeNull();
    expect(document.elementFromPoint(point!.x, point!.y)).toBe(page.querySelector("#rounded-row"));
  });

  it("keeps a visible target at its current scroll position while preparing and focusing it", () => {
    const page = render('<div style="height:180vh"><button id="visible-target" style="position:absolute;top:70vh">Action</button></div>');
    const target = markStateTargets().find(({ element }) => element.includes("#visible-target"))!;
    const before = window.scrollY;
    rememberState();
    statePoint(target.ref);
    expect(stateScrolled()).toBe(false);
    expect(focusState(target.ref)).toBe(true);
    expect(window.scrollY).toBe(before);
    restoreState();
    page.querySelector("button")!.blur();
  });

  it("keeps an unrelated animation started before focus running when the page did not scroll", () => {
    const page = render('<div id="animated"></div><button id="animation-target">Action</button>');
    const target = markStateTargets().find(({ element }) => element.includes("#animation-target"))!;
    rememberState();
    stateChanges(true);
    const animation = page.querySelector("#animated")!.animate([{ opacity: 0 }, { opacity: 1 }], 100_000);
    try {
      statePoint(target.ref);
      expect(stateScrolled(true)).toBe(false);
      stateChanges({ finish: target.ref });
      expect(animation.playState).toBe("running");
    } finally {
      animation.cancel();
      restoreState();
    }
  });

  it("uses the fast comparison for a stable paused animation but catches changed keyframes", () => {
    const page = render('<div id="paused-paint" style="width:40px;height:40px;background:white"></div>');
    const animation = page.querySelector("#paused-paint")!.animate([{ opacity: 1 }, { opacity: 1 }], 100_000);
    animation.pause();
    animation.currentTime = 500;
    const computed = window.getComputedStyle.bind(window);
    let pseudos = 0;
    const spy = vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
      if (pseudo) pseudos++;
      return computed(element, pseudo);
    });
    try {
      stateChanges({ capture: true, fast: true });
      pseudos = 0;
      expect(stateChanges({ fast: true }).paint).toBe(false);
      expect(pseudos).toBe(0);
      stateChanges({ capture: true, fast: true });
      (animation.effect as KeyframeEffect).setKeyframes([{ backgroundColor: "black" }, { backgroundColor: "black" }]);
      expect(stateChanges({ fast: true }).paint).toBe(true);
    } finally {
      spy.mockRestore();
      animation.cancel();
    }
  });

  it("uses the fast comparison for a stable paused pseudo-element animation but catches changed progress", () => {
    const page = render(`<style>
      @keyframes check-pseudo-paint { from { background:white } to { background:black } }
      #paused-pseudo::before { content:"";display:block;width:40px;height:40px;animation:check-pseudo-paint 100s linear paused both }
    </style><div id="paused-pseudo"></div>`);
    const animation = page.querySelector("#paused-pseudo")!.getAnimations({ subtree: true })[0]!;
    expect((animation.effect as KeyframeEffect).pseudoElement).toBe("::before");
    animation.currentTime = 500;
    const computed = window.getComputedStyle.bind(window);
    let pseudos = 0;
    const spy = vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
      if (pseudo) pseudos++;
      return computed(element, pseudo);
    });
    try {
      stateChanges({ capture: true, fast: true });
      pseudos = 0;
      expect(stateChanges({ fast: true }).paint).toBe(false);
      expect(pseudos).toBe(0);
      stateChanges({ capture: true, fast: true });
      animation.currentTime = 80_000;
      expect(stateChanges({ fast: true }).paint).toBe(true);
    } finally {
      spy.mockRestore();
      animation.cancel();
    }
  });

  it("compares the page when a paused animation moves to another pseudo-element", async () => {
    const page = render(`<style>
      #retargeted-pseudo::before, #retargeted-pseudo::after { content:"";display:block;width:40px;height:40px;background:white }
    </style><div id="retargeted-pseudo"></div>`);
    const effect = new KeyframeEffect(page.querySelector("#retargeted-pseudo")!, [{ opacity: 0.2 }, { opacity: 0.2 }], 100_000);
    effect.pseudoElement = "::before";
    const animation = new Animation(effect, document.timeline);
    animation.play();
    animation.pause();
    animation.currentTime = 500;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    try {
      stateChanges({ capture: true, fast: true });
      effect.pseudoElement = "::after";
      expect(stateChanges({ fast: true }).paint).toBe(true);
    } finally {
      animation.cancel();
    }
  });

  it("compares the whole page while a clock-driven animation is running", () => {
    const page = render('<div id="running-paint" style="width:40px;height:40px"></div>');
    const animation = page.querySelector("#running-paint")!.animate([{ opacity: 0 }, { opacity: 1 }], 100_000);
    const computed = window.getComputedStyle.bind(window);
    let pseudos = 0;
    const spy = vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
      if (pseudo) pseudos++;
      return computed(element, pseudo);
    });
    try {
      stateChanges({ capture: true, fast: true });
      pseudos = 0;
      stateChanges({ fast: true });
      expect(pseudos).toBeGreaterThan(0);
    } finally {
      spy.mockRestore();
      animation.cancel();
    }
  });

  it.each(["element", "pseudo-element"])("uses the fast comparison for a stable scroll animation on %s but catches changed progress", async (part) => {
    if (!CSS.supports("animation-timeline: scroll()")) return;
    const page = render(`<style>
      @keyframes check-scroll-paint { from { background:white } to { background:black } }
      #scroll-paint { width:40px;height:40px }
      #scroll-paint${part === "pseudo-element" ? "::before" : ""} { ${part === "pseudo-element" ? 'content:"";display:block;width:40px;height:40px;' : ""} animation:check-scroll-paint 1s linear both;animation-timeline:scroll(nearest) }
    </style>
    <div id="animation-scroll" style="height:100px;overflow:auto"><div style="height:400px"><div id="scroll-paint"></div></div></div>`);
    const scroll = page.querySelector<HTMLElement>("#animation-scroll")!;
    const painted = page.querySelector<HTMLElement>("#scroll-paint")!;
    const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    scroll.scrollTop = 50;
    await frame();
    await frame();
    expect(painted.getAnimations({ subtree: true })).toHaveLength(1);
    const computed = window.getComputedStyle.bind(window);
    let pseudos = 0;
    const spy = vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
      if (pseudo) pseudos++;
      return computed(element, pseudo);
    });
    try {
      stateChanges({ capture: true, fast: true });
      pseudos = 0;
      expect(stateChanges({ fast: true, relative: true }).paint).toBe(false);
      expect(pseudos).toBe(0);
      stateChanges({ capture: true, fast: true });
      scroll.scrollTop = 200;
      await frame();
      await frame();
      expect(stateChanges({ fast: true, relative: true }).paint).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it("finishes newly started animations before comparing the state", () => {
    const page = render('<div id="animated"></div><button id="animation-target">Action</button>');
    const target = markStateTargets().find(({ element }) => element.includes("#animation-target"))!;
    stateChanges(true);
    const animation = page.querySelector("#animated")!.animate([{ opacity: 0 }, { opacity: 1 }], 100_000);
    try {
      stateChanges({ finish: target.ref });
      expect(animation.playState).toBe("finished");
    } finally {
      animation.cancel();
    }
  });

  it("waits for an exiting overlay after finishing its already running animation", () => {
    const page = render('<div id="closing"></div><div id="unrelated"></div><button id="outside">Action</button>');
    const target = markStateTargets().find(({ element }) => element.includes("#outside"))!;
    const closing = page.querySelector<HTMLElement>("#closing")!;
    const exit = closing.animate([{ opacity: 1 }, { opacity: 0 }], 100_000);
    const unrelated = page.querySelector("#unrelated")!.animate([{ opacity: 0 }, { opacity: 1 }], 100_000);
    stateChanges(true);
    closing.setAttribute("data-ending-style", "");
    try {
      expect(stateChanges({ finish: target.ref }).awaitingExit).toBe(true);
      expect(exit.playState).toBe("finished");
      expect(unrelated.playState).toBe("running");
      closing.remove();
      expect(stateChanges({ finish: target.ref }).awaitingExit).toBeUndefined();
    } finally {
      exit.cancel();
      unrelated.cancel();
    }
  });

  it("waits for a newly ending overlay even before its exit animation starts", () => {
    const page = render('<div id="closing"></div><button id="outside">Action</button>');
    const target = markStateTargets().find(({ element }) => element.includes("#outside"))!;
    const closing = page.querySelector<HTMLElement>("#closing")!;
    stateChanges(true);
    closing.setAttribute("data-ending-style", "");
    expect(stateChanges({ finish: target.ref }).awaitingExit).toBe(true);
    closing.remove();
    expect(stateChanges({ finish: target.ref }).awaitingExit).toBeUndefined();
  });

  it("waits for an overlay already ending when the state is captured", () => {
    const page = render('<div id="closing" data-ending-style></div><button id="outside">Action</button>');
    const target = markStateTargets().find(({ element }) => element.includes("#outside"))!;
    const closing = page.querySelector<HTMLElement>("#closing")!;
    const exit = closing.animate([{ transform: "translateY(0)" }, { transform: "translateY(100%)" }], 100_000);
    stateChanges(true);
    try {
      expect(stateChanges({ finish: target.ref }).awaitingExit).toBe(true);
      expect(exit.playState).toBe("finished");
      expect(stateChanges({ finish: target.ref }).awaitingExit).toBe(true);
      closing.remove();
      expect(stateChanges({ finish: target.ref }).awaitingExit).toBeUndefined();
    } finally {
      exit.cancel();
    }
  });

  it("does not wait for an ending marker that predates the interaction", () => {
    const page = render('<div data-ending-style></div><button id="outside">Action</button>');
    const target = markStateTargets().find(({ element }) => element.includes("#outside"))!;
    stateChanges(true);
    const animation = page.querySelector("button")!.animate([{ opacity: 0 }, { opacity: 1 }], 100_000);
    try {
      expect(stateChanges({ finish: target.ref }).awaitingExit).toBeUndefined();
      expect(animation.playState).toBe("finished");
    } finally {
      animation.cancel();
    }
  });

  it("restores the outer ending markers after a nested state", () => {
    const page = render('<div data-ending-style></div><button id="outside">Action</button>');
    const target = markStateTargets().find(({ element }) => element.includes("#outside"))!;
    const ending = page.querySelector("div")!;
    stateChanges(true);
    rememberState();
    ending.removeAttribute("data-ending-style");
    stateChanges(true);
    ending.setAttribute("data-ending-style", "");
    restoreState();
    const animation = page.querySelector("button")!.animate([{ opacity: 0 }, { opacity: 1 }], 100_000);
    try {
      expect(stateChanges({ finish: target.ref }).awaitingExit).toBeUndefined();
    } finally {
      animation.cancel();
    }
  });

  it("compares an already focused control against its unfocused appearance without losing focus", () => {
    const page = render('<style>#focused:focus-visible{outline:2px solid blue;outline-offset:2px}</style><button id="focused">Action</button>');
    const button = page.querySelector<HTMLButtonElement>("#focused")!;
    const target = markStateTargets().find(({ element }) => element.includes("#focused"))!;
    button.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    expect(document.activeElement).toBe(button);
    expect(findThemeIssues({ focusRef: target.ref })).toEqual([]);
    expect(document.activeElement).toBe(button);
  });

  it("does not require a keyboard indicator on a programmatic-only focus target", () => {
    const page = render('<div id="programmatic" tabindex="-1" style="width:80px;height:40px;outline:none">Region</div>');
    const target = markStateTargets().find(({ element }) => element.includes("#programmatic"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    page.querySelector<HTMLElement>("#programmatic")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(findThemeIssues({ focusRef: target.ref })).toEqual([]);
  });

  it("judges a roving focus target that becomes a Tab stop on focus", () => {
    const page = render('<div id="roving" tabindex="-1" style="width:80px;height:40px;outline:none">Action</div>');
    const target = markStateTargets().find(({ element }) => element.includes("#roving"))!;
    const control = page.querySelector<HTMLElement>("#roving")!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    control.tabIndex = 0;
    control.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(findThemeIssues({ focusRef: target.ref })).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: "focus-ring", element: expect.stringMatching(/roving/) }),
    ]));
  });

  it("does not treat a decorative shadow inside a focused region as its focus ring", () => {
    const page = render(`
      <div id="region" tabindex="0" style="width:160px;height:80px">
        <span id="avatar" style="position:relative;display:block;width:32px;height:32px;box-shadow:0 0 0 2px gray">
          <span style="position:absolute;inset:-1px;background:gray"></span>
        </span>
      </div>`);
    const target = markStateTargets().find(({ element }) => element.includes("#region"))!;
    stateChanges(true);
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    expect(focusState(target.ref)).toBe(true);
    expect(clearance().filter((issue) => /avatar/.test(issue.element) && /focus ring/.test(issue.detail))).toEqual([]);
    page.querySelector<HTMLElement>("#region")!.blur();
  });

  it("restores the outer focus appearance after checking a nested control", () => {
    const page = render(`
      <style>#outer:focus-visible { outline:2px solid blue; outline-offset:2px }</style>
      <div id="outer" tabindex="0" style="position:relative;width:120px;height:40px;margin-left:20px;box-shadow:0 0 0 2px gray">
        <button id="inner">Action</button>
        <span id="spill" style="position:absolute;left:-6px;top:8px;font:12px monospace">W</span>
        <span id="decoration" style="position:absolute;left:-1px;top:8px;width:2px;height:8px;background:gray"></span>
      </div>`);
    const targets = markStateTargets();
    const outer = targets.find(({ element }) => element.startsWith("div#outer"))!;
    const inner = targets.find(({ element }) => element.startsWith("button#inner"))!;
    findThemeIssues({ focusRef: outer.ref, captureFocus: true });
    expect(focusState(outer.ref)).toBe(true);
    rememberState();
    findThemeIssues({ focusRef: inner.ref, captureFocus: true });
    expect(focusState(inner.ref)).toBe(true);
    restoreState();
    expect(document.activeElement).toBe(page.querySelector("#outer"));
    const rings = clearance().filter((issue) => /spill.*outer/.test(issue.element) && /focus ring/.test(issue.detail));
    expect(rings).toEqual(expect.arrayContaining([expect.objectContaining({ detail: expect.stringMatching(/outline/) })]));
    expect(clearance().filter((issue) => /decoration.*outer/.test(issue.element) && /focus ring/.test(issue.detail))).toEqual([]);
  });

  it("reads dark-theme tokens only when a light surface needs them", () => {
    const page = render(`
      <style>.dark-fixture { --fixture-fill:#fafafa } .dark-fixture .themed { background:var(--fixture-fill) }</style>
      <div class="dark-fixture"><div style="width:100px;height:40px;background:#222"></div></div>`);
    const bodyStyle = document.body.getAttribute("style");
    const descriptor = Object.getOwnPropertyDescriptor(CSSStyleSheet.prototype, "cssRules")!;
    let reads = 0;
    Object.defineProperty(CSSStyleSheet.prototype, "cssRules", {
      ...descriptor,
      get() {
        reads++;
        return descriptor.get!.call(this);
      },
    });
    document.body.style.backgroundColor = "#000";
    document.body.style.color = "#777";
    try {
      expect(findThemeIssues({ maxControls: 0 }).filter(({ rule }) => rule === "dark-miss")).toEqual([]);
      expect(reads).toBe(0);
      page.querySelector(".dark-fixture")!.insertAdjacentHTML("beforeend", `
        <div id="themed-light" class="themed" style="width:100px;height:40px"></div>
        <div id="unthemed-light" style="width:100px;height:40px;background:#fafafa"></div>`);
      const misses = findThemeIssues({ maxControls: 0 }).filter(({ rule }) => rule === "dark-miss");
      expect(reads).toBeGreaterThan(0);
      expect(misses).toEqual([expect.objectContaining({ element: expect.stringMatching(/unthemed-light/) })]);
    } finally {
      Object.defineProperty(CSSStyleSheet.prototype, "cssRules", descriptor);
      if (bodyStyle === null) document.body.removeAttribute("style");
      else document.body.setAttribute("style", bodyStyle);
    }
  });
});
