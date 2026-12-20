import { describe, expect, it } from "vitest";
import { canTransitionScrollBand, isPurePrepend, isSteadyBandHit, isTailAppend, paceBand, pastEnd, pickDripCount, plainTextWithoutLayout, readTop, scrollFeedback, writeTop } from "@/registry/ouro/components/ouro/message/message-list-styles";

describe("MessageList scroll feedback", () => {
  const payment = { from: 500, to: 740, delta: 0, sameWay: false, minimum: 240 };

  it("requires a full step away from the new position and at most a quarter of the write away from the old one", () => {
    expect(scrollFeedback(payment, 500, 2000)).toBe("echo");
    expect(scrollFeedback(payment, 501, 2000)).toBeNull();
    expect(scrollFeedback(payment, 440, 2000)).toBe("echo");
    expect(scrollFeedback(payment, 439, 2000)).toBeNull();
    expect(scrollFeedback(payment, 620, 2000)).toBe("landed");
    expect(scrollFeedback(payment, 619, 2000)).toBeNull();
  });

  it("rejects the three-to-one tie and limits the old position's tolerance to the wheel travel plus one line", () => {
    const near = { ...payment, to: 980 };
    expect(scrollFeedback(near, 619, 2000)).toBe("echo");
    expect(scrollFeedback(near, 620, 2000)).toBeNull();
    const far = { ...payment, to: 1300, delta: -130 };
    expect(scrollFeedback(far, 200, 2000)).toBe("echo");
    expect(scrollFeedback(far, 199, 2000)).toBeNull();
    expect(scrollFeedback(far, 1000, 2000)).toBe("landed");
    expect(scrollFeedback(far, 999, 2000)).toBeNull();
  });

  it("accepts up to half a same-direction write but never a tie or movement past the new position", () => {
    const forward = { ...payment, to: 700, sameWay: true, minimum: 80 };
    expect(scrollFeedback(forward, 400, 2000)).toBe("echo");
    expect(scrollFeedback(forward, 399, 2000)).toBeNull();
    expect(scrollFeedback(forward, 599, 2000)).toBe("echo");
    expect(scrollFeedback(forward, 600, 2000)).toBe("landed");
    expect(scrollFeedback({ ...forward, delta: 250 }, 750, 2000)).toBe("landed");
  });

  it("compares the two reachable destinations at the top and bottom, including exactly half a write", () => {
    const up = { ...payment, from: 300, to: 700, delta: -420 };
    expect(scrollFeedback(up, 40, 1000)).toBe("echo");
    expect(scrollFeedback(up, 41, 1000)).toBe("landed");
    const down = { ...payment, to: 900, delta: 150, sameWay: true, minimum: 80 };
    expect(scrollFeedback(down, 720, 920)).toBe("echo");
    expect(scrollFeedback(down, 721, 920)).toBeNull();
  });
});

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

it("identifies older history only when the entire previous conversation is still the suffix", () => {
  const before = ["a", "b", "c"];
  const after = ["x", "y", ...before];
  const known = before.map(() => document.createElement("article"));
  const now = [document.createElement("article"), ...known];
  expect(isPurePrepend(before, after, known, now)).toBe(true);
  expect(isPurePrepend(before, after, [], [])).toBe(false);
  expect(isPurePrepend(before, after, known, [...known.slice(0, 2), document.createElement("article")])).toBe(false);
  expect(isPurePrepend([], before, known, now)).toBe(false);
  expect(isPurePrepend(before, [...before], known, now)).toBe(false);
  expect(isPurePrepend(before, ["b", "c"], known, now)).toBe(false);
  expect(isPurePrepend(before, ["x", "a", "edited", "c"], known, now)).toBe(false);
  expect(isPurePrepend(before, ["x", ...before, "new"], known, now)).toBe(false);
});

describe("paceBand", () => {
  const keys = Array.from({ length: 12 }, (_, i) => `k${i}`);
  const starts = Array.from({ length: 12 }, (_, i) => i * 100);
  const extents = Array.from({ length: 12 }, () => 100);
  // Viewport [400, 800] -> rows 4..7 fill the viewport contiguously; 0..3 above, 8..11 below.
  const base = {
    inBand: keys,
    from: 0,
    drawn: new Set(["k4", "k5", "k6", "k7"]),
    arriving: new Set(["k0", "k1", "k2", "k3", "k8", "k9"]),
    exposed: new Set<string>(),
    everOut: new Set<string>(),
    farJump: false,
    byCode: false,
    pinned: false,
    reach: null as { key: string } | null,
    budget: 20,
    widenSlice: false,
    clientHeight: 400,
    starts,
    extents,
    viewTop: 400,
    viewBottom: 800,
  };

  const pace = (overrides: Partial<typeof base> = {}) => {
    const s = { ...base, ...overrides };
    const [inBand, later, transitionBand, shouldDrip] = paceBand(
      s.inBand,
      s.from,
      s.drawn,
      s.arriving,
      s.exposed,
      s.everOut,
      s.farJump,
      s.byCode,
      s.pinned,
      s.reach,
      s.budget,
      s.widenSlice,
      s.clientHeight,
      s.starts,
      s.extents,
      s.viewTop,
      s.viewBottom,
    );
    return { inBand, later, transitionBand, shouldDrip };
  };

  it("paces older-page out-of-view rows to at most 160px / 2 rows and transitions landing frames (budget 0) when drawn rows contiguously cover the viewport", () => {
    // Landing frame (budget=0) defers all 6 arriving rows with transitionBand=true; post-frame drip (budget=20) commits synchronously (transitionBand=false).
    const landing = pace({ budget: 0 });
    expect(landing.shouldDrip).toBe(true);
    expect(landing.transitionBand).toBe(true);
    expect(landing.later).toEqual(["k3", "k8", "k2", "k9", "k1", "k0"]);

    // k3 (off=0) and k8 (off=0) are nearest, 100px each -> 160px cap takes only 1 row (k3), deferring 5 rows synchronously during drip.
    const res = pace();
    expect(res.shouldDrip).toBe(true);
    expect(res.transitionBand).toBe(false);
    expect(res.later).toEqual(["k8", "k2", "k9", "k1", "k0"]);
    expect(res.inBand).toEqual(["k3", "k4", "k5", "k6", "k7", "k10", "k11"]);

    // With short rows the row count, not the pixel budget, limits the slice.
    const shortExtents = Array.from({ length: 12 }, () => 80);
    const shortStarts = Array.from({ length: 12 }, (_, i) => i * 80);
    const twoRows = pace({
      starts: shortStarts,
      extents: shortExtents,
      viewTop: 320,
      viewBottom: 640,
    });
    expect(twoRows.shouldDrip).toBe(true);
    expect(twoRows.later).toHaveLength(4);
    expect(pace({ starts: starts.map((start) => start / 2), extents: extents.map(() => 50), viewTop: 200, viewBottom: 400 }).later).toHaveLength(4);

    // farJump disables transitionBand while keeping shouldDrip true.
    expect(pace({ budget: 0, farJump: true }).transitionBand).toBe(false);
    // Following the end, revealing a key or scrolling by code needs a synchronous commit.
    expect(pace({ budget: 0, pinned: true }).transitionBand).toBe(false);
    expect(pace({ budget: 0, reach: { key: "k3" } }).transitionBand).toBe(false);
    expect(pace({ budget: 0, byCode: true }).transitionBand).toBe(false);
  });

  it("keeps in-view arrivals synchronous when drawn rows have a gap or leave part of the viewport uncovered, and paces in-view non-scroll arrivals when contiguously covered", () => {
    // Gap in viewport (k5 not drawn) -> deferInView is false, so in-view arriving k5 mounts synchronously.
    const withGap = pace({
      drawn: new Set(["k4", "k6", "k7"]),
      arriving: new Set(["k2", "k3", "k5"]),
      budget: 0,
    });
    expect(withGap.transitionBand).toBe(false);
    expect(withGap.inBand).toContain("k5");
    expect(withGap.later).toEqual(["k3", "k2"]);

    // Top uncovered (k4 not drawn) or bottom uncovered (k7 not drawn) -> deferInView is false.
    expect(pace({ drawn: new Set(["k5", "k6", "k7"]), arriving: new Set(["k3", "k4"]), budget: 0 }).inBand).toContain("k4");
    expect(pace({ drawn: new Set(["k4", "k5", "k6"]), arriving: new Set(["k7", "k8"]), budget: 0 }).inBand).toContain("k7");

    // 1px gap tolerance in contiguous coverage (starts[5]=501 vs covered=500 -> still contiguous).
    const onePxStarts = [...starts];
    onePxStarts[5] = 501;
    expect(pace({ budget: 0, starts: onePxStarts }).transitionBand).toBe(true);
    const twoPxStarts = [...starts];
    twoPxStarts[5] = 502;
    expect(pace({ budget: 0, starts: twoPxStarts }).transitionBand).toBe(false);

    // Overlapping arrivals below the first drawn row come first, then those above it, then offscreen rows.
    const overlapStarts = [0, 100, 450, 460, 400, 500, 600, 700, 520, 540, 900, 1000];
    const overlap = pace({
      starts: overlapStarts,
      drawn: new Set(["k4", "k5", "k6", "k7"]),
      arriving: new Set(["k0", "k2", "k3", "k8", "k9", "k10"]),
      budget: 0,
    });
    expect(overlap.transitionBand).toBe(true);
    expect(overlap.later).toEqual(["k8", "k9", "k3", "k2", "k10", "k0"]);
    // Rows inside a tall drawn row come before those above it, even in a band that starts partway through the list.
    const midStarts = [0, 100, 200, 300, 400, 450, 600, 700, 800, 900, 1000, 1100];
    const midExtents = [100, 100, 100, 100, 200, 100, 250, 50, 100, 100, 100, 100];
    const mid = pace({
      inBand: keys.slice(2),
      from: 2,
      starts: midStarts,
      extents: midExtents,
      drawn: new Set(["k3", "k4", "k6", "k7", "k8"]),
      arriving: new Set(["k2", "k5"]),
      budget: 0,
    });
    expect(mid.transitionBand).toBe(true);
    expect(mid.later).toEqual(["k5", "k2"]);
    expect(pace({ starts: midStarts, extents: midExtents, drawn: new Set(["k4", "k6", "k7"]), arriving: new Set(["k0", "k5", "k8"]), budget: 0 }).later).toEqual(["k5", "k8", "k0"]);
    // Drawn row ending at viewTop (k3) or starting at viewBottom (k8) does not count as covering the viewport; top starting at viewTop + 1 (401) leaves top uncovered.
    expect(pace({ drawn: new Set(["k3", "k5", "k6", "k7"]), arriving: new Set(["k4"]), budget: 0 }).transitionBand).toBe(false);
    expect(pace({ drawn: new Set(["k4", "k5", "k6", "k8"]), arriving: new Set(["k7"]), budget: 0 }).transitionBand).toBe(false);
    const topOffByOne = [...starts];
    topOffByOne[4] = 401;
    const withNeighbors = new Set(["k3", ...base.drawn, "k8"]);
    expect(pace({ drawn: withNeighbors, starts: topOffByOne, budget: 0 }).transitionBand).toBe(false);
    const bottomOffByOne = [...extents];
    bottomOffByOne[7] = 99;
    expect(pace({ drawn: withNeighbors, extents: bottomOffByOne, budget: 0 }).transitionBand).toBe(false);
    // Without a visible drawn row, previously deferred rows come in from the bottom.
    const noDrawn = pace({
      drawn: new Set(),
      arriving: new Set(["k4", "k5"]),
      everOut: new Set(["k4", "k5"]),
      budget: 0,
    });
    expect(noDrawn.later).toEqual(["k5", "k4"]);
    const atZero = pace({
      starts: [0, 100, 200, 300, 50, 60, 500, 600, 700, 800, 900, 1000],
      drawn: new Set(["k0", "k1", "k2", "k3"]),
      arriving: new Set(["k4", "k5"]),
      viewTop: 0,
      viewBottom: 400,
      budget: 0,
    });
    expect(atZero.later).toEqual(["k4", "k5"]);

    // Even one whole pixel exposed by a scroll must draw synchronously.
    expect(pace({ viewTop: 399, arriving: new Set(["k3"]), exposed: new Set(["k3"]), budget: 0 }).later).toEqual([]);
    expect(pace({ viewTop: 399.5, arriving: new Set(["k3"]), exposed: new Set(["k3"]), budget: 0 }).later).toEqual(["k3"]);
    const exposedInView = pace({
      starts: overlapStarts,
      drawn: new Set(["k4", "k5", "k6", "k7"]),
      arriving: new Set(["k8", "k0"]),
      exposed: new Set(["k8", "k0"]),
      budget: 0,
    });
    expect(exposedInView.inBand).toContain("k8");
    expect(exposedInView.later).toEqual(["k0"]);
  });

  it("applies widenSlice (320px), scroll-exposed (clientHeight), everOut, and full-band no-drip boundaries", () => {
    // widenSlice with 100px rows and clientHeight=400 caps at 320px -> 3 rows taken (k3, k8, k2), 3 deferred; smaller clientHeight (200px) caps at 200px -> 2 rows taken, 4 deferred.
    const widened = pace({
      exposed: new Set(["k0", "k1", "k2", "k3", "k8", "k9"]),
      widenSlice: true,
    });
    expect(widened.shouldDrip).toBe(true);
    expect(widened.later).toHaveLength(3);
    expect(pace({ exposed: new Set(["k0", "k1", "k2", "k3", "k8", "k9"]), widenSlice: true, clientHeight: 200 }).later).toHaveLength(4);
    // Older-page cap respects clientHeight < 160 (e.g. 90px with 80px rows takes 1 row instead of 2).
    const shortExtents = Array.from({ length: 12 }, () => 80);
    const shortStarts = Array.from({ length: 12 }, (_, i) => i * 80);
    expect(pace({ starts: shortStarts, extents: shortExtents, viewTop: 320, viewBottom: 640, clientHeight: 90 }).later).toHaveLength(5);

    // Scroll-exposed without widenSlice caps at clientHeight (400px) -> 4 rows taken, 2 deferred.
    const scrolled = pace({
      exposed: new Set(["k0", "k1", "k2", "k3", "k8", "k9"]),
      widenSlice: false,
    });
    expect(scrolled.shouldDrip).toBe(true);
    expect(scrolled.later).toHaveLength(2);

    // everOut keeps a previously out-of-view non-exposed row waiting even if it moved into view, unless exposed.
    const everOutRes = pace({
      drawn: new Set(["k5", "k6", "k7"]),
      arriving: new Set(["k4"]),
      everOut: new Set(["k4"]),
      budget: 0,
    });
    expect(everOutRes.later).toEqual(["k4"]);
    expect(everOutRes.inBand).not.toContain("k4");

    // Empty waiting list (already drawn), all-fit budget, and full-band waiting all return shouldDrip: false.
    expect(pace({ arriving: new Set(["k4"]), budget: 0 })).toMatchObject({ shouldDrip: false, later: [], transitionBand: false });
    const fitsAll = pace({
      arriving: new Set(["k3"]),
      budget: 20,
    });
    expect(fitsAll.shouldDrip).toBe(false);
    expect(fitsAll.later).toEqual([]);
    expect(fitsAll.inBand).toEqual(keys);

    const allWait = pace({
      inBand: ["k0", "k1"],
      drawn: new Set(),
      arriving: new Set(["k0", "k1"]),
      budget: 0,
    });
    expect(allWait.shouldDrip).toBe(false);
    expect(allWait.inBand).toEqual(["k0", "k1"]);
  });
});
