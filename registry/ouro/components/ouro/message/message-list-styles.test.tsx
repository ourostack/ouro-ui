import { describe, expect, it } from "vitest";
import { canTransitionScrollBand, createScrollAnchorCache, isSteadyBandHit, isTailAppend, pastEnd, pickDripCount, plainTextWithoutLayout, readTop, writeTop } from "@/registry/ouro/components/ouro/message/message-list-styles";

describe("plainTextWithoutLayout", () => {
  const box = (html: string) => {
    const el = document.createElement("div");
    el.innerHTML = html;
    return el;
  };

  it("returns trimmed text for simple single-block plain subtrees without reading innerText", () => {
    expect(plainTextWithoutLayout(box("  Hello world  "))).toBe("Hello world");
    expect(plainTextWithoutLayout(box("<span>Hello <strong>world</strong></span><!-- note -->"))).toBe("Hello world");
    expect(plainTextWithoutLayout(box("   <span>   </span><p>Single paragraph</p>"))).toBe("Single paragraph");
    expect(plainTextWithoutLayout(box("<p><span>Nested inline</span></p>"))).toBe("Nested inline");
    expect(plainTextWithoutLayout(box('<span class="my-hidden-box uppercase-ish">Safe</span>'))).toBe("Safe");
    expect(plainTextWithoutLayout(box('<span aria-hidden="false">Visible</span>'))).toBe("Visible");
    expect(plainTextWithoutLayout(box("Lead<h0>Zero</h0><h7>Seven</h7>"))).toBe("LeadZeroSeven");
    expect(plainTextWithoutLayout(box(""))).toBe("");
  });

  it("falls back to null for own innerText, multi-whitespace, complex tags, hidden/styled/transformed nodes, or mixed/multiple blocks", () => {
    const own = box("Plain");
    Object.defineProperty(own, "innerText", { value: "Custom" });
    expect(plainTextWithoutLayout(own)).toBeNull();
    expect(plainTextWithoutLayout(box("Line 1\nLine 2"))).toBeNull();
    expect(plainTextWithoutLayout(box("Line 1\rLine 2"))).toBeNull();
    expect(plainTextWithoutLayout(box("Col 1\tCol 2"))).toBeNull();
    expect(plainTextWithoutLayout(box("Two  spaces"))).toBeNull();
    for (const tag of ["br", "hr", "table", "tr", "td", "th", "li", "ul", "ol", "pre", "blockquote", "script", "style", "template", "select", "textarea", "option", "noscript"]) {
      const host = document.createElement("div");
      host.append("Text", document.createElement(tag));
      expect(plainTextWithoutLayout(host)).toBeNull();
    }
    expect(plainTextWithoutLayout(box("<svg><title>Icon</title></svg>"))).toBeNull();
    expect(plainTextWithoutLayout(box('<span hidden>Secret</span>Visible'))).toBeNull();
    expect(plainTextWithoutLayout(box('<p><span hidden>Secret</span>Visible</p>'))).toBeNull();
    expect(plainTextWithoutLayout(box('<span aria-hidden="true">Icon</span>Text'))).toBeNull();
    expect(plainTextWithoutLayout(box('<span style="display:none">Gone</span>Text'))).toBeNull();
    for (const cls of ["hidden", "sr-only", "invisible", "uppercase", "lowercase", "capitalize"]) {
      expect(plainTextWithoutLayout(box(`<span class="${cls}">Text</span>`))).toBeNull();
      expect(plainTextWithoutLayout(box(`<span class="${cls} bar">Text</span>`))).toBeNull();
      expect(plainTextWithoutLayout(box(`<span class="foo ${cls}">Text</span>`))).toBeNull();
      expect(plainTextWithoutLayout(box(`<span class="foo ${cls} bar">Text</span>`))).toBeNull();
    }
    for (const tag of ["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "header", "footer", "aside", "main", "nav", "figure", "figcaption"]) {
      const host = document.createElement("div");
      host.append("Lead", document.createElement(tag));
      expect(plainTextWithoutLayout(host)).toBeNull();
    }
    expect(plainTextWithoutLayout(box("<p>First</p><p>Second</p>"))).toBeNull();
    expect(plainTextWithoutLayout(box("<span>Lead</span><p>Block</p>"))).toBeNull();
  });
});

describe("isTailAppend", () => {
  const base = { windowed: false, keys: ["a", "b"], reach: null };

  it("identifies pure tail appends in both whole and windowed modes and rejects every other change", () => {
    expect(isTailAppend(base, { windowed: false, keys: ["a", "b", "c"], reach: null })).toBe(true);
    expect(isTailAppend({ windowed: true, keys: ["a", "b"], reach: null }, { windowed: true, keys: ["a", "b", "c", "d"], reach: null })).toBe(true);
    expect(isTailAppend(null, { windowed: false, keys: ["a"], reach: null })).toBe(false);
    expect(isTailAppend(base, { windowed: true, keys: ["a", "b", "c"], reach: null })).toBe(false);
    expect(isTailAppend({ ...base, reach: { key: "a" } }, { windowed: false, keys: ["a", "b", "c"], reach: null })).toBe(false);
    expect(isTailAppend(base, { windowed: false, keys: ["a", "b", "c"], reach: { key: "c" } })).toBe(false);
    expect(isTailAppend({ windowed: false, keys: [], reach: null }, { windowed: false, keys: ["a"], reach: null })).toBe(false);
    expect(isTailAppend(base, { windowed: false, keys: ["a", "b"], reach: null })).toBe(false);
    expect(isTailAppend(base, { windowed: false, keys: ["a"], reach: null })).toBe(false);
    expect(isTailAppend(base, { windowed: false, keys: ["x", "a", "b"], reach: null })).toBe(false);
    expect(isTailAppend(base, { windowed: false, keys: ["a", "x", "c"], reach: null })).toBe(false);
  });
});

describe("scroll position seam", () => {
  it("reads and writes the scroller's own scrollTop, and pastEnd is the scroll range", () => {
    const scroller = document.createElement("div");
    scroller.style.cssText = "width: 200px; height: 100px; overflow: auto; position: fixed; top: 0; left: 0; box-sizing: border-box; padding: 0; border: 0";
    const content = document.createElement("div");
    content.style.height = "350px";
    scroller.append(content);
    document.body.append(scroller);
    try {
      expect(pastEnd(scroller)).toBe(250);
      writeTop(scroller, 120);
      expect(scroller.scrollTop).toBe(120);
      expect(readTop(scroller)).toBe(120);
      writeTop(scroller, 9999);
      expect(readTop(scroller)).toBe(pastEnd(scroller));
    } finally {
      scroller.remove();
    }
  });
});

describe("pickDripCount", () => {
  it("bounds off-screen slices to maxRows and maxPx while always mounting at least one row when budget allows", () => {
    const shortRows = [60, 60, 60, 60, 60];
    expect(pickDripCount(shortRows, 20, 160, 2, (h) => h)).toBe(2);
    expect(pickDripCount([60, 60, 60], 20, 160, 3, (h) => h)).toBe(2);
    expect(pickDripCount([300, 300], 20, 160, 2, (h) => h)).toBe(1);
    expect(pickDripCount([80, 80], 20, 160, 2, (h) => h)).toBe(2);
    expect(pickDripCount([80, 81], 20, 160, 2, (h) => h)).toBe(1);
    expect(pickDripCount([50], 20, 160, 2, (h) => h)).toBe(1);
    expect(pickDripCount(shortRows, 20, 160, 0, (h) => h)).toBe(1);
    expect(pickDripCount(shortRows, 0, 160, 2, (h) => h)).toBe(0);
    expect(pickDripCount([], 20, 160, 2, (h) => h)).toBe(0);
  });
});

describe("canTransitionScrollBand", () => {
  it("returns true only for well-buffered reader scroll band slides and rejects every guard boundary", () => {
    const starts = Array.from({ length: 30 }, (_, i) => i * 100);
    const extents = Array.from({ length: 30 }, () => 100);
    const base = {
      scrolled: true,
      wide: true,
      farJump: false,
      byCode: false,
      arrivingCount: 0,
      chunked: false,
      drawnFrom: 8,
      drawnTo: 17,
      lastIndex: 29,
      starts,
      extents,
      viewTop: 1000,
      viewBottom: 1600,
      safePx: 200,
    };
    // Exact boundary: starts[8]=800 === 1000-200 and starts[17]+100=1800 === 1600+200.
    expect(canTransitionScrollBand(base)).toBe(true);
    expect(canTransitionScrollBand({ ...base, drawnFrom: 0, viewTop: 50, viewBottom: 650, drawnTo: 10 })).toBe(true);
    expect(canTransitionScrollBand({ ...base, drawnTo: 29, viewTop: 2300, viewBottom: 2950, drawnFrom: 20 })).toBe(true);
    // Reject one pixel past top or bottom safePx buffer.
    expect(canTransitionScrollBand({ ...base, viewTop: 999 })).toBe(false);
    expect(canTransitionScrollBand({ ...base, viewBottom: 1601 })).toBe(false);
    // Reject each state flag and index boundary.
    expect(canTransitionScrollBand({ ...base, scrolled: false })).toBe(false);
    expect(canTransitionScrollBand({ ...base, wide: false })).toBe(false);
    expect(canTransitionScrollBand({ ...base, farJump: true })).toBe(false);
    expect(canTransitionScrollBand({ ...base, byCode: true })).toBe(false);
    expect(canTransitionScrollBand({ ...base, arrivingCount: 1 })).toBe(false);
    expect(canTransitionScrollBand({ ...base, chunked: true })).toBe(false);
    expect(canTransitionScrollBand({ ...base, drawnFrom: Number.NaN })).toBe(false);
    expect(canTransitionScrollBand({ ...base, drawnTo: Number.NaN })).toBe(false);
    expect(canTransitionScrollBand({ ...base, drawnFrom: -1 })).toBe(false);
    expect(canTransitionScrollBand({ ...base, drawnTo: 30 })).toBe(false);
  });
});

describe("createScrollAnchorCache", () => {
  it("caches content-relative boxes and overflow-anchor reads across steady scroll epochs and invalidates cleanly", () => {
    const cache = createScrollAnchorCache();
    const rowA = document.createElement("div");
    const rowB = document.createElement("div");
    let reads = 0;
    let originReads = 0;
    const origin40 = () => ((originReads += 1), 40);
    const origin999 = () => ((originReads += 1), 999);
    const readA = () => ((reads += 1), { top: 140, bottom: 200 });
    const readNull = () => ((reads += 1), null);

    // Without boxes Map, every measure reads fresh.
    expect(cache.measure(rowA, origin40, readA)).toEqual({ at: 100, bottom: 160 });
    expect(cache.measure(rowA, origin40, readA)).toEqual({ at: 100, bottom: 160 });
    expect(reads).toBe(2);
    expect(originReads).toBe(4);

    // With boxes Map, both non-null and null boxes are cached without calling readBox or getOrigin again.
    cache.boxes = new Map();
    expect(cache.measure(rowA, origin40, readA)).toEqual({ at: 100, bottom: 160 });
    expect(cache.measure(rowA, origin999, readA)).toEqual({ at: 100, bottom: 160 });
    expect(cache.measure(rowB, origin40, readNull)).toBeNull();
    expect(cache.measure(rowB, origin999, readNull)).toBeNull();
    expect(reads).toBe(4);
    expect(originReads).toBe(6);

    // readAnchoring caches false and true values until inlineAnchor changes or clear() runs.
    let computed = 0;
    expect(cache.readAnchoring("", () => ((computed += 1), false))).toBe(false);
    expect(cache.readAnchoring("", () => ((computed += 1), true))).toBe(false);
    expect(computed).toBe(1);
    expect(cache.readAnchoring("auto", () => ((computed += 1), true))).toBe(true);
    expect(cache.readAnchoring("auto", () => ((computed += 1), false))).toBe(true);
    expect(computed).toBe(2);

    // clearGeometry clears geometry fields while preserving anchoring for unchanged inline value.
    cache.items = [rowA, rowB];
    cache.offsetTop = 16;
    cache.viewSnap = { originAtZero: 0, height: 400, translate: "", pad: 0 };
    cache.wheelFloorChecked = true;
    cache.clearGeometry();
    expect(cache.items).toBeUndefined();
    expect(cache.boxes).toBeUndefined();
    expect(cache.offsetTop).toBeUndefined();
    expect(cache.viewSnap).toBeUndefined();
    expect(cache.wheelFloorChecked).toBe(false);
    expect(cache.readAnchoring("auto", () => ((computed += 1), false))).toBe(true);
    expect(computed).toBe(2);

    // clear drops anchoring and inlineAnchor as well as geometry.
    cache.items = [rowA];
    cache.wheelFloorChecked = true;
    cache.clear();
    expect(cache.items).toBeUndefined();
    expect(cache.wheelFloorChecked).toBe(false);
    expect(cache.anchoring).toBeUndefined();
    expect(cache.inlineAnchor).toBeUndefined();
    expect(cache.readAnchoring("auto", () => ((computed += 1), false))).toBe(false);
    expect(computed).toBe(3);
  });
});

describe("isSteadyBandHit", () => {
  it("returns true only inside the contiguous overscan hysteresis band and rejects every guard and edge boundary", () => {
    const starts = Array.from({ length: 120 }, (_, i) => i * 100);
    const extents = Array.from({ length: 120 }, () => 100);
    // viewTop=5000, viewBottom=5400, overscan=800 -> margin=740, keep(reader)=1600, keep(code)=6400.
    // Top band index 42: start=4200 <= 5000-740 (4260), end=4300 > 5000-1600 (3400).
    // Bottom band index 61: start=6100 < 5400+1600 (7000), end=6200 >= 5400+740 (6140).
    const base = {
      scrolled: true,
      wide: true,
      hasBand: true,
      arrivingCount: 0,
      chunked: false,
      farJump: false,
      settingNull: true,
      widenSlice: false,
      budget: 0,
      drawnFrom: 42,
      drawnTo: 61,
      heldSize: 20,
      lastIndex: 119,
      byCode: false,
      overscan: 800,
      starts,
      extents,
      viewTop: 5000,
      viewBottom: 5400,
    };
    expect(isSteadyBandHit(base)).toBe(true);
    // Exact margin boundaries: starts[42]=4200 === viewTop-740 (viewTop=4940), ends[61]=6200 === viewBottom+740 (viewBottom=5460).
    expect(isSteadyBandHit({ ...base, viewTop: 4940, viewBottom: 5460 })).toBe(true);
    expect(isSteadyBandHit({ ...base, viewTop: 4939 })).toBe(false);
    expect(isSteadyBandHit({ ...base, viewBottom: 5461 })).toBe(false);
    // Exact keep eviction boundaries (reader keep = 2*800 = 1600):
    // top: ends[34]=3500 > viewTop-1600 (viewTop=5099 -> 3499 ok; viewTop=5100 -> 3500 not > 3500 false).
    expect(isSteadyBandHit({ ...base, drawnFrom: 34, heldSize: 28, viewTop: 5099 })).toBe(true);
    expect(isSteadyBandHit({ ...base, drawnFrom: 34, heldSize: 28, viewTop: 5100 })).toBe(false);
    // bottom: starts[70]=7000 < viewBottom+1600 (viewBottom=5401 -> 7001 ok; viewBottom=5400 -> 7000 not < 7000 false).
    expect(isSteadyBandHit({ ...base, drawnTo: 70, heldSize: 29, viewBottom: 5401 })).toBe(true);
    expect(isSteadyBandHit({ ...base, drawnTo: 70, heldSize: 29, viewBottom: 5400 })).toBe(false);
    // byCode uses 8*overscan (6400) keep range so drawn rows stay cached far wider.
    expect(isSteadyBandHit({ ...base, byCode: true, drawnFrom: 0, drawnTo: 117, heldSize: 118, viewTop: 5000, viewBottom: 5400 })).toBe(true);
    expect(isSteadyBandHit({ ...base, byCode: true, drawnFrom: 0, drawnTo: 118, heldSize: 119, viewTop: 5000, viewBottom: 5400 })).toBe(false);
    // Clamping margin at 0 when overscan < 60.
    expect(isSteadyBandHit({ ...base, overscan: 40, drawnFrom: 50, drawnTo: 54, heldSize: 5, viewTop: 5000, viewBottom: 5400 })).toBe(true);
    expect(isSteadyBandHit({ ...base, overscan: 40, drawnFrom: 50, drawnTo: 54, heldSize: 5, viewTop: 4999, viewBottom: 5400 })).toBe(false);
    // Start and end of list bypass their respective edge checks.
    expect(isSteadyBandHit({ ...base, drawnFrom: 0, drawnTo: 12, heldSize: 13, viewTop: 20, viewBottom: 420 })).toBe(true);
    expect(isSteadyBandHit({ ...base, drawnFrom: 107, drawnTo: 119, heldSize: 13, viewTop: 11500, viewBottom: 11980 })).toBe(true);
    // Guard rejections.
    expect(isSteadyBandHit({ ...base, scrolled: false })).toBe(false);
    expect(isSteadyBandHit({ ...base, wide: false })).toBe(false);
    expect(isSteadyBandHit({ ...base, hasBand: false })).toBe(false);
    expect(isSteadyBandHit({ ...base, arrivingCount: 1 })).toBe(false);
    expect(isSteadyBandHit({ ...base, chunked: true })).toBe(false);
    expect(isSteadyBandHit({ ...base, farJump: true })).toBe(false);
    expect(isSteadyBandHit({ ...base, settingNull: false })).toBe(false);
    expect(isSteadyBandHit({ ...base, widenSlice: true })).toBe(false);
    expect(isSteadyBandHit({ ...base, budget: 1 })).toBe(false);
    expect(isSteadyBandHit({ ...base, heldSize: 19 })).toBe(false);
    expect(isSteadyBandHit({ ...base, drawnFrom: Number.NaN })).toBe(false);
    expect(isSteadyBandHit({ ...base, drawnTo: Number.NaN })).toBe(false);
  });
});
