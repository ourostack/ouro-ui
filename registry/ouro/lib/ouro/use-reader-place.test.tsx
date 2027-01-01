import { useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { useReaderPlace } from "@/registry/ouro/lib/ouro/use-reader-place";
import { readerLineRect } from "@/registry/ouro/lib/ouro/reader-place";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import vector from "@/registry/ouro/lib/ouro/testing/reader-place.cases.json";

type Layout = "single" | "split" | "fit";
type Expectation = { text?: string; rows?: string; single?: string; layout?: string; page?: string };

function View({ layout, step, width = 520, rowsReady = true, textReady = true }: { layout: Layout; step: number; width?: number; rowsReady?: boolean; textReady?: boolean }) {
  const singleViewport = useRef<HTMLDivElement>(null);
  const textViewport = useRef<HTMLDivElement>(null);
  const rowsViewport = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  useReaderPlace({ page: "reader", step: String(step), layout: layout === "single" ? "single" : "split", singleViewport, textViewport, rowsViewport, text, rows });
  const story = `${step === 0 ? "The reader follows the river through the valley. " : "Another journey starts beside the mountain. "}`.repeat(150);
  const textContent = <div ref={text} data-text style={{ font: "16px/24px monospace" }}>{textReady ? <>{story.slice(0, 500)}<em>{story.slice(500, 1100)}</em>{story.slice(1100)}</> : story.slice(0, 600)}</div>;
  const rowContent = <div ref={rows} data-rows>{rowsReady && Array.from({ length: 60 }, (_, index) => <div key={index} data-reader-row={`row-${index + 1}`} style={{ height: 40 }}>Step {step}, row {index + 1}</div>)}</div>;
  const scroller = { overflow: "auto", overflowAnchor: "none", scrollBehavior: "auto", height: 192 } as const;
  return layout === "single"
    ? <div ref={singleViewport} data-view="single" tabIndex={0} style={{ ...scroller, width }}>{textContent}{rowContent}</div>
    : <div style={{ display: "flex", alignItems: "start" }}>
      <div ref={textViewport} data-view="text" tabIndex={0} style={{ ...scroller, width: width - 170, height: layout === "fit" ? "auto" : 192 }}>{textContent}</div>
      <div ref={rowsViewport} data-view="rows" tabIndex={0} style={{ ...scroller, width: 160 }}>{rowContent}</div>
    </div>;
}

function PendingView({ missing }: { missing: "single" | "text-viewport" | "rows-viewport" | "text" | "rows" }) {
  const singleViewport = useRef<HTMLDivElement>(null);
  const textViewport = useRef<HTMLDivElement>(null);
  const rowsViewport = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  useReaderPlace({ page: "pending", step: "0", layout: missing === "single" ? "single" : "split", singleViewport, textViewport, rowsViewport, text, rows });
  return <div>
    {missing !== "text-viewport" && missing !== "single" && <div ref={textViewport} />}
    {missing !== "rows-viewport" && missing !== "single" && <div ref={rowsViewport} />}
    {missing !== "text" && <div ref={text}>Still mounting</div>}
    {missing !== "rows" && <div ref={rows} />}
  </div>;
}

let root: Root;
let host: HTMLDivElement;

afterEach(async () => {
  vi.useRealTimers();
  if (root) await act(() => root.unmount());
  host?.remove();
});

async function render(layout: Layout, step = 0, width?: number, rowsReady = true, textReady = true) {
  if (!host) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  await act(() => root.render(<View layout={layout} step={step} width={width ?? 520} rowsReady={rowsReady} textReady={textReady} />));
  await frames();
}

async function frames() {
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

function element(selector: string): HTMLElement {
  const found = host.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`Missing reader fixture element: ${selector}`);
  return found;
}

function viewport(pane: "text" | "rows"): HTMLElement {
  return host.querySelector<HTMLElement>('[data-view="single"]') ?? element(`[data-view="${pane}"]`);
}

function top(view: HTMLElement) {
  return view.getBoundingClientRect().top + view.clientTop;
}

function lineStart(character: number): number {
  const content = element("[data-text]");
  const lineTop = readerLineRect(content, character)!.top;
  while (character > 0 && readerLineRect(content, character - 1)!.top === lineTop) character--;
  return character;
}

// The interaction driver sends a scroll input and changes the real browser's resting
// position in one movement. It never visits or pauses at intermediate text lines.
async function scrollTo(view: HTMLElement, position: number, input = true) {
  if (input) view.dispatchEvent(new WheelEvent("wheel", { deltaY: position - view.scrollTop }));
  view.scrollTop = position;
  await frames();
  view.dispatchEvent(new Event("scrollend"));
}

function rowTop(id: string, view: HTMLElement) {
  return element(`[data-reader-row="${id}"]`).getBoundingClientRect().top - top(view) + view.scrollTop;
}

async function check(expected: Expectation, marks: Map<string, number>, layout: Layout, closed: boolean) {
  if (expected.page) expect(closed).toBe(true);
  if (expected.layout) expect(layout).toBe(expected.layout);
  if (expected.text === "all") {
    const view = viewport("text");
    expect(view.scrollTop).toBe(0);
    expect(view.scrollHeight).toBeLessThanOrEqual(view.clientHeight);
    expect(element("[data-text]").getBoundingClientRect().bottom).toBeLessThanOrEqual(top(view) + view.clientHeight + 1);
  } else if (expected.text) {
    const character = expected.text === "top" ? 0 : marks.get(expected.text);
    expect(character, `recorded ${expected.text}`).toBeDefined();
    await expect.poll(() => {
      const rect = readerLineRect(element("[data-text]"), character!);
      return rect ? Math.abs(rect.top - top(viewport("text"))) : Infinity;
    }).toBeLessThanOrEqual(1);
  }
  const row = expected.rows ?? expected.single;
  if (row) await expect.poll(() => Math.abs(element(`[data-reader-row="${row}"]`).getBoundingClientRect().top - top(viewport("rows")))).toBeLessThanOrEqual(1);
}

describe("reader place shared views", () => {
  it.each(vector.cases)("$id", async (scenario) => {
    host = undefined!;
    let layout: Layout = "single";
    let step = 0;
    let closed = false;
    const marks = new Map<string, number>();
    await render(layout);
    for (const action of scenario.steps) {
      const target = "target" in action ? action.target : undefined;
      if (action.do === "layout") {
        layout = target as Layout;
        await render(layout, step);
      } else if (action.do === "scroll-text") {
        const content = element("[data-text]");
        const length = content.textContent!.length;
        const character = lineStart(target === "top" ? 0 : Math.floor(length * (target === "middle" ? 0.42 : target === "late" ? 0.65 : 0.82)));
        const view = viewport("text");
        const rect = readerLineRect(content, character)!;
        marks.set(target!, character);
        await scrollTo(view, view.scrollTop + rect.top - top(view));
      } else if (action.do === "scroll-rows") {
        const view = viewport("rows");
        await scrollTo(view, rowTop(target!, view));
      } else if (action.do === "bounce") {
        const view = viewport("text");
        await scrollTo(view, view.scrollTop - 100);
      } else if (action.do === "next") {
        step++;
        await render(layout, step);
      } else if (action.do === "leave") {
        await act(() => root.render(null));
        closed = true;
      } else if (action.do === "open") {
        closed = false;
        await render(layout, step);
      } else throw new Error(`Unknown shared reader action: ${action.do}`);
      await check(action.expect, marks, layout, closed);
    }
  });

  it("does not treat a programmatic scroll as the last pane", async () => {
    host = undefined!;
    await render("split");
    const textView = viewport("text");
    const content = element("[data-text]");
    const middle = lineStart(1600);
    await scrollTo(textView, readerLineRect(content, middle)!.top - top(textView));
    viewport("rows").dispatchEvent(new KeyboardEvent("keydown", { key: "x" }));
    await scrollTo(viewport("rows"), rowTop("row-30", viewport("rows")), false);
    await render("single");
    await check({ text: "middle" }, new Map([["middle", middle]]), "single", false);
  });

  it.each(["pointerup", "pointercancel", "touchend", "touchcancel", "blur"])("keeps a held scrollbar gesture armed through a pause until %s", async (release) => {
    host = undefined!;
    await render("split");
    await scrollTo(viewport("text"), 500);
    const view = viewport("rows");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    view.dispatchEvent(new Event("pointerdown"));
    if (release.startsWith("touch")) {
      view.dispatchEvent(new Event("touchstart"));
      document.dispatchEvent(new Event("pointercancel"));
    }
    await act(() => vi.advanceTimersByTime(200));
    await scrollTo(view, rowTop("row-30", view), false);
    await act(() => vi.advanceTimersByTime(200));
    (release === "blur" ? window : document).dispatchEvent(new Event(release));
    vi.useRealTimers();
    await render("single");
    await check({ single: "row-30" }, new Map(), "single", false);
  });

  it("restores the first visible row when the reader pauses in a gap", async () => {
    host = undefined!;
    await render("split");
    const rows = element("[data-rows]");
    Object.assign(rows.style, { display: "flex", flexDirection: "column", gap: "16px" });
    await frames();
    await scrollTo(viewport("text"), 500);
    const view = viewport("rows");
    await scrollTo(view, rowTop("row-20", view) - 8);
    await render("single");
    await expect.poll(() => element('[data-reader-row="row-20"]').getBoundingClientRect().top - top(viewport("rows"))).toBeCloseTo(8, 0);
  });

  it("keeps tracking momentum after a touch is released", async () => {
    host = undefined!;
    await render("split");
    const view = viewport("rows");
    view.dispatchEvent(new Event("touchstart"));
    await scrollTo(view, rowTop("row-20", view), false);
    document.dispatchEvent(new Event("touchend"));
    await scrollTo(view, rowTop("row-30", view), false);
    await render("single");
    await check({ single: "row-30" }, new Map(), "single", false);
  });

  it("keeps the saved row when a gap leaves no row visible", async () => {
    host = undefined!;
    await render("split");
    Object.assign(element("[data-rows]").style, { display: "flex", flexDirection: "column", gap: "256px" });
    await frames();
    const view = viewport("rows");
    await scrollTo(view, rowTop("row-20", view));
    await scrollTo(view, view.scrollTop + 48);
    await render("single");
    await check({ single: "row-20" }, new Map(), "single", false);
  });

  it("preserves a character when the same panes resize and rewrap", async () => {
    host = undefined!;
    await render("split");
    const view = viewport("text");
    const character = lineStart(1600);
    const content = element("[data-text]");
    await scrollTo(view, readerLineRect(content, character)!.top - top(view));
    await render("split", 0, 440);
    await check({ text: "middle" }, new Map([["middle", character]]), "split", false);
  });

  it("keeps keyboard scrolling back to the top across splitting", async () => {
    host = undefined!;
    await render("single");
    const view = viewport("text");
    await scrollTo(view, 500);
    view.focus();
    await userEvent.keyboard("{Home}");
    await expect.poll(() => view.scrollTop).toBe(0);
    await frames();
    view.dispatchEvent(new Event("scrollend"));
    await render("split");
    await check({ text: "top" }, new Map(), "split", false);
  });

  it("captures the visible line when a layout interrupts a scroll", async () => {
    host = undefined!;
    await render("single");
    const view = viewport("text");
    const character = lineStart(1600);
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: 500 }));
    view.scrollTop += readerLineRect(element("[data-text]"), character)!.top - top(view);
    view.dispatchEvent(new Event("scroll"));
    await render("split");
    await check({ text: "middle" }, new Map([["middle", character]]), "split", false);
  });

  it("retains a row while it is temporarily absent during restoration", async () => {
    host = undefined!;
    await render("split");
    const view = viewport("rows");
    await scrollTo(view, rowTop("row-30", view));
    await render("single", 0, 520, false);
    await render("single");
    await check({ single: "row-30" }, new Map(), "single", false);
  });

  it("keeps the saved line while only an initial text fragment is mounted", async () => {
    host = undefined!;
    await render("single");
    const view = viewport("text");
    const character = lineStart(1600);
    await scrollTo(view, readerLineRect(element("[data-text]"), character)!.top - top(view));
    await render("split", 0, 520, true, false);
    await render("split");
    await check({ text: "middle" }, new Map([["middle", character]]), "split", false);
  });

  it("captures rows when a layout interrupts their scroll", async () => {
    host = undefined!;
    await render("split");
    const view = viewport("rows");
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: 500 }));
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: 500 }));
    view.scrollTop = rowTop("row-30", view);
    view.dispatchEvent(new Event("scroll"));
    await render("single");
    await check({ single: "row-30" }, new Map(), "single", false);
  });

  it("does not interrupt a reader for a resize or content mutation during input", async () => {
    host = undefined!;
    await render("split");
    const view = viewport("rows");
    await scrollTo(view, rowTop("row-20", view));
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: 1 }));
    view.style.width = "150px";
    element('[data-reader-row="row-30"]').append(" Updated");
    await frames();
    expect(Math.abs(element('[data-reader-row="row-20"]').getBoundingClientRect().top - top(view))).toBeLessThanOrEqual(1);
    view.dispatchEvent(new Event("scrollend"));
    await render("single");
    await check({ single: "row-20" }, new Map(), "single", false);
  });

  it("leaves pending views alone before the reader mounts", async () => {
    host = undefined!;
    await render("single");
    for (const missing of ["single", "text-viewport", "rows-viewport", "text", "rows"] as const) {
      await act(() => root.render(<PendingView key={missing} missing={missing} />));
      await frames();
    }
    await render("split");
    await check({ text: "top", rows: "row-1" }, new Map(), "split", false);
  });
});
