import { describe, expect, it } from "vitest";
import { canTransitionScrollBand, isSteadyBandHit, isTailAppend, pastEnd, pickDripCount, plainTextWithoutLayout, readTop, writeTop } from "@/registry/ouro/components/ouro/message/message-list-styles";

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
    const call = (overrides: Partial<{
      scrolled: boolean;
      wide: boolean;
      farJump: boolean;
      byCode: boolean;
      arrivingCount: number;
      chunked: boolean;
      drawnFrom: number;
      drawnTo: number;
      lastIndex: number;
      viewTop: number;
      viewBottom: number;
      safePx: number;
    }> = {}) =>
      canTransitionScrollBand(
        overrides.scrolled ?? true,
        overrides.wide ?? true,
        overrides.farJump ?? false,
        overrides.byCode ?? false,
        overrides.arrivingCount ?? 0,
        overrides.chunked ?? false,
        overrides.drawnFrom ?? 8,
        overrides.drawnTo ?? 17,
        overrides.lastIndex ?? 29,
        starts,
        extents,
        overrides.viewTop ?? 1000,
        overrides.viewBottom ?? 1600,
        overrides.safePx ?? 200,
      );
    // Exact boundary: starts[8]=800 === 1000-200 and starts[17]+100=1800 === 1600+200.
    expect(call()).toBe(true);
    expect(call({ drawnFrom: 0, viewTop: 50, viewBottom: 650, drawnTo: 10 })).toBe(true);
    expect(call({ drawnTo: 29, viewTop: 2300, viewBottom: 2950, drawnFrom: 20 })).toBe(true);
    // Reject one pixel past top or bottom safePx buffer.
    expect(call({ viewTop: 999 })).toBe(false);
    expect(call({ viewBottom: 1601 })).toBe(false);
    // Reject each state flag and index boundary.
    expect(call({ scrolled: false })).toBe(false);
    expect(call({ wide: false })).toBe(false);
    expect(call({ farJump: true })).toBe(false);
    expect(call({ byCode: true })).toBe(false);
    expect(call({ arrivingCount: 1 })).toBe(false);
    expect(call({ chunked: true })).toBe(false);
    expect(call({ drawnFrom: Number.NaN })).toBe(false);
    expect(call({ drawnTo: Number.NaN })).toBe(false);
    expect(call({ drawnFrom: -1 })).toBe(false);
    expect(call({ drawnTo: 30 })).toBe(false);
  });
});

describe("isSteadyBandHit", () => {
  it("returns true only inside the contiguous overscan hysteresis band and rejects every edge boundary", () => {
    const starts = Array.from({ length: 120 }, (_, i) => i * 100);
    const extents = Array.from({ length: 120 }, () => 100);
    // viewTop=5000, viewBottom=5400, overscan=800 -> margin=740, keep(reader)=1600, keep(code)=6400.
    const hit = (overrides: Partial<{
      drawnFrom: number;
      drawnTo: number;
      lastIndex: number;
      byCode: boolean;
      overscan: number;
      viewTop: number;
      viewBottom: number;
    }> = {}) =>
      isSteadyBandHit(
        overrides.drawnFrom ?? 42,
        overrides.drawnTo ?? 61,
        overrides.lastIndex ?? 119,
        overrides.byCode ?? false,
        overrides.overscan ?? 800,
        starts,
        extents,
        overrides.viewTop ?? 5000,
        overrides.viewBottom ?? 5400,
      );
    expect(hit()).toBe(true);
    // Exact margin boundaries: starts[42]=4200 === viewTop-740 (viewTop=4940), ends[61]=6200 === viewBottom+740 (viewBottom=5460).
    expect(hit({ viewTop: 4940, viewBottom: 5460 })).toBe(true);
    expect(hit({ viewTop: 4939 })).toBe(false);
    expect(hit({ viewBottom: 5461 })).toBe(false);
    // Exact keep eviction boundaries (reader keep = 2*800 = 1600):
    expect(hit({ drawnFrom: 34, viewTop: 5099 })).toBe(true);
    expect(hit({ drawnFrom: 34, viewTop: 5100 })).toBe(false);
    expect(hit({ drawnTo: 70, viewBottom: 5401 })).toBe(true);
    expect(hit({ drawnTo: 70, viewBottom: 5400 })).toBe(false);
    // byCode uses 8*overscan (6400) keep range so drawn rows stay cached far wider.
    expect(hit({ byCode: true, drawnFrom: 0, drawnTo: 117, viewTop: 5000, viewBottom: 5400 })).toBe(true);
    expect(hit({ byCode: true, drawnFrom: 0, drawnTo: 118, viewTop: 5000, viewBottom: 5400 })).toBe(false);
    // Clamping margin at 0 when overscan < 60.
    expect(hit({ overscan: 40, drawnFrom: 50, drawnTo: 54, viewTop: 5000, viewBottom: 5400 })).toBe(true);
    expect(hit({ overscan: 40, drawnFrom: 50, drawnTo: 54, viewTop: 4999, viewBottom: 5400 })).toBe(false);
    // Start and end of list bypass their respective edge checks.
    expect(hit({ drawnFrom: 0, drawnTo: 12, viewTop: 20, viewBottom: 420 })).toBe(true);
    expect(hit({ drawnFrom: 107, drawnTo: 119, viewTop: 11500, viewBottom: 11980 })).toBe(true);
    // NaN indices fail cleanly.
    expect(hit({ drawnFrom: Number.NaN })).toBe(false);
    expect(hit({ drawnTo: Number.NaN })).toBe(false);
  });
});
