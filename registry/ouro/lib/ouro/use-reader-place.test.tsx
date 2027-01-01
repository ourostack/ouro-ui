import { useLayoutEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { useReaderPlace } from "@/registry/ouro/lib/ouro/use-reader-place";
import { readerLine, readerLineRect } from "@/registry/ouro/lib/ouro/reader-place";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import vector from "@/registry/ouro/lib/ouro/testing/reader-place.cases.json";

type Layout = "single" | "split" | "fit";
type Expectation = { text?: string; rows?: string; single?: string; layout?: string; page?: string };

function View({ layout, step, page = "reader", width = 520, rowsReady = true, textReady = true, keepViews = false, alias, behavior = "auto" }: { layout: Layout; step: number; page?: string; width?: number; rowsReady?: boolean; textReady?: boolean; keepViews?: boolean; alias?: "text" | "rows" | undefined; behavior?: "auto" | "smooth" }) {
  const singleViewport = useRef<HTMLDivElement>(null);
  const textViewport = useRef<HTMLDivElement>(null);
  const rowsViewport = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  useReaderPlace({ page, step: String(step), layout: layout === "single" ? "single" : "split", singleViewport,
    textViewport: layout === "single" && alias === "text" ? singleViewport : textViewport,
    rowsViewport: layout === "single" && alias === "rows" ? singleViewport : rowsViewport, text, rows });
  useLayoutEffect(() => {
    const views = layout === "single" ? [singleViewport.current] : [textViewport.current, rowsViewport.current];
    for (const view of views) if (view) view.dataset.layoutScroll = String(view.scrollTop);
  }, [layout, page]);
  const story = `${step === 0 ? "The reader follows the river through the valley. " : "Another journey starts beside the mountain. "}`.repeat(150);
  const textContent = <div ref={text} data-text style={{ font: "16px/24px monospace" }}>{textReady ? <>{story.slice(0, 500)}<em>{story.slice(500, 1100)}</em>{story.slice(1100)}</> : story.slice(0, 600)}</div>;
  const rowContent = <div ref={rows} data-rows>{rowsReady && Array.from({ length: 60 }, (_, index) => <div key={index} data-reader-row={`row-${index + 1}`} style={{ height: 40 }}>Step {step}, row {index + 1}</div>)}</div>;
  const scroller = { overflow: "auto", overflowAnchor: "none", scrollBehavior: behavior, height: 192, border: "2px solid transparent" } as const;
  const single = <div key="single" ref={singleViewport} data-view="single" hidden={layout !== "single"} tabIndex={0} style={{ ...scroller, width }}>{layout === "single" && <>{textContent}{rowContent}</>}</div>;
  const split = <div key="split" style={{ display: layout === "single" ? "none" : "flex", alignItems: "start" }}>
      <div ref={textViewport} data-view="text" tabIndex={0} style={{ ...scroller, width: width - 170, height: layout === "fit" ? "auto" : 64 }}>{layout !== "single" && textContent}</div>
      <div ref={rowsViewport} data-view="rows" tabIndex={0} style={{ ...scroller, width: 160 }}>{layout !== "single" && rowContent}</div>
    </div>;
  return keepViews ? <>{single}{split}</> : layout === "single" ? single : split;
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
  vi.restoreAllMocks();
});

async function render(layout: Layout, step = 0, width?: number, rowsReady = true, textReady = true, page = "reader", keepViews = false, alias?: "text" | "rows", behavior: "auto" | "smooth" = "auto") {
  if (!host) {
    host = document.createElement("div");
    host.style.paddingTop = "80px";
    document.body.append(host);
    root = createRoot(host);
  }
  await act(() => root.render(<View layout={layout} step={step} width={width ?? 520} rowsReady={rowsReady} textReady={textReady} page={page} keepViews={keepViews} alias={alias} behavior={behavior} />));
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
  return host.querySelector<HTMLElement>('[data-view="single"]:not([hidden])') ?? element(`[data-view="${pane}"]`);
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
        const character = lineStart(target === "top" ? 0 : target === "near-end" ? length - 80 : Math.floor(length * (target === "middle" ? 0.42 : 0.65)));
        const view = viewport("text");
        const rect = readerLineRect(content, character)!;
        marks.set(target!, character);
        await scrollTo(view, view.scrollTop + rect.top - top(view));
        if (target === "near-end") expect(content.getBoundingClientRect().bottom).toBeLessThanOrEqual(top(view) + view.clientHeight);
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
    await act(() => vi.advanceTimersByTime(200));
    await scrollTo(view, rowTop("row-40", view), false);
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
    Object.assign(element("[data-rows]").style, { display: "flex", flexDirection: "column", gap: `${viewport("rows").clientHeight + 8}px` });
    await frames();
    const view = viewport("rows");
    await scrollTo(view, rowTop("row-20", view));
    await scrollTo(view, view.scrollTop + 48);
    await render("single");
    await check({ single: "row-20" }, new Map(), "single", false);
  });

  it("restores a pending nested row without a change in content size", async () => {
    host = undefined!;
    await render("split");
    await scrollTo(viewport("rows"), rowTop("row-30", viewport("rows")));
    await render("single", 0, 520, false);
    const rows = element("[data-rows]");
    Object.assign(rows.style, { height: "2400px", position: "relative" });
    const holder = document.createElement("div");
    rows.append(holder);
    await frames();
    const row = document.createElement("div");
    row.dataset.readerRow = "row-30";
    Object.assign(row.style, { position: "absolute", top: "1160px", height: "40px" });
    holder.append(row);
    await check({ single: "row-30" }, new Map(), "single", false);
  });

  it.each(["data", "node"])("restores a pending text line when reserved text fills in by %s", async (update) => {
    host = undefined!;
    await render("split");
    const content = element("[data-text]");
    const story = content.textContent!;
    const height = content.getBoundingClientRect().height;
    const character = lineStart(1600);
    await scrollTo(viewport("text"), readerLineRect(content, character)!.top - top(viewport("text")));
    await render("split", 0, 520, true, false);
    content.style.height = `${height}px`;
    await frames();
    if (update === "data") (content.firstChild as Text).data = story;
    else content.replaceChildren(document.createTextNode(story));
    await check({ text: "middle" }, new Map([["middle", character]]), "split", false);
  });

  it("releases input listeners, observers and scheduled work when leaving the page", async () => {
    host = undefined!;
    const add = vi.spyOn(EventTarget.prototype, "addEventListener");
    const remove = vi.spyOn(EventTarget.prototype, "removeEventListener");
    const resize = vi.spyOn(ResizeObserver.prototype, "disconnect");
    const mutation = vi.spyOn(MutationObserver.prototype, "disconnect");
    const addWindow = vi.spyOn(window, "addEventListener");
    const removeWindow = vi.spyOn(window, "removeEventListener");
    const raf = vi.spyOn(window, "requestAnimationFrame");
    const cancel = vi.spyOn(window, "cancelAnimationFrame");
    await render("split");
    const targets = new Set<EventTarget>([window, document, viewport("text"), viewport("rows")]);
    const listeners = add.mock.calls.map((args, index) => ({ args, target: add.mock.contexts[index]! }))
      .filter(({ args, target }) => target instanceof EventTarget && targets.has(target) && args[0] !== "selectionchange");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    viewport("rows").dispatchEvent(new WheelEvent("wheel", { deltaY: 1 }));
    element('[data-reader-row="row-30"]').append(" Updated");
    await Promise.resolve();
    const frame = raf.mock.results.at(-1)!.value;
    element('[data-reader-row="row-30"]').append(" Again");
    await Promise.resolve();
    expect(cancel).toHaveBeenCalledWith(frame);
    const lastFrame = raf.mock.results.at(-1)!.value;
    await act(() => root.render(null));
    expect(vi.getTimerCount()).toBe(0);
    expect(cancel).toHaveBeenCalledWith(lastFrame);
    expect(resize).toHaveBeenCalled();
    expect(mutation).toHaveBeenCalled();
    for (const { args, target } of listeners) {
      expect(remove.mock.calls.some((removed, index) => remove.mock.contexts[index] === target && removed[0] === args[0] && removed[1] === args[1])).toBe(true);
    }
    for (const [type, listener] of addWindow.mock.calls) {
      expect(removeWindow.mock.calls.some((removed) => removed[0] === type && removed[1] === listener)).toBe(true);
    }
    vi.useRealTimers();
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

  it("keeps the text line when an offset rows pane is interrupted", async () => {
    host = undefined!;
    await render("single");
    const character = lineStart(1600);
    await scrollTo(viewport("text"), readerLineRect(element("[data-text]"), character)!.top - top(viewport("text")));
    await render("split");
    const view = viewport("rows");
    view.style.marginTop = "72px";
    view.dispatchEvent(new PointerEvent("pointerdown"));
    view.scrollTop = rowTop("row-30", view);
    view.dispatchEvent(new Event("scroll"));
    await render("single");
    await check({ single: "row-30" }, new Map(), "single", false);
    document.dispatchEvent(new PointerEvent("pointerup"));
    await render("split");
    await check({ text: "middle", rows: "row-30" }, new Map([["middle", character]]), "split", false);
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

  it.each(["text", "rows"] as const)("does not interrupt a reader for a resize or content mutation during input in the %s pane", async (pane) => {
    host = undefined!;
    const NativeResizeObserver = window.ResizeObserver;
    let observedView: HTMLElement | undefined = undefined;
    let resizes = 0;
    const notification: { run?: () => void } = {};
    vi.spyOn(window, "ResizeObserver").mockImplementation(function (callback) {
      const observer = new NativeResizeObserver((entries, instance) => {
        callback(entries, instance);
        if (entries.some((entry) => entry.target === observedView)) resizes++;
      });
      const observe = observer.observe.bind(observer);
      vi.spyOn(observer, "observe").mockImplementation((target, options) => {
        if (target.getAttribute("data-view") === pane) notification.run = () => callback([], observer);
        observe(target, options);
      });
      return observer;
    });
    await render("split");
    const view = viewport(pane);
    const content = element("[data-text]");
    const character = lineStart(2400);
    observedView = view;
    await scrollTo(view, pane === "rows" ? rowTop("row-20", view) : readerLineRect(content, lineStart(1600))!.top - top(view));
    view.dispatchEvent(new PointerEvent("pointerdown"));
    view.scrollTop = pane === "rows" ? rowTop("row-30", view) : view.scrollTop + readerLineRect(content, character)!.top - top(view);
    view.dispatchEvent(new Event("scroll"));
    const beforeResize = resizes;
    view.style.height = `${view.offsetHeight + 16}px`;
    element('[data-reader-row="row-30"]').append(" Updated");
    const offset = () => pane === "rows"
      ? element('[data-reader-row="row-30"]').getBoundingClientRect().top - top(view)
      : readerLineRect(content, character)!.top - top(view);
    if (!notification.run) throw new Error("Missing reader resize callback");
    notification.run();
    expect(Math.abs(offset())).toBeLessThanOrEqual(1);
    await expect.poll(() => resizes).toBeGreaterThan(beforeResize);
    expect(Math.abs(offset())).toBeLessThanOrEqual(1);
    document.dispatchEvent(new PointerEvent("pointerup"));
    view.dispatchEvent(new Event("scrollend"));
    await render("single");
    await check(pane === "rows" ? { single: "row-30" } : { text: "moved" }, new Map([["moved", character]]), "single", false);
  });

  it("samples native row movement when focus leaves before its scroll event", async () => {
    host = undefined!;
    await render("split");
    const view = viewport("rows");
    view.dispatchEvent(new PointerEvent("pointerdown"));
    view.scrollTop = rowTop("row-30", view);
    window.dispatchEvent(new Event("blur"));
    await render("single");
    await check({ single: "row-30" }, new Map(), "single", false);
  });

  it.each([
    { id: "rows without movement", pane: "rows", moved: false, ending: "release" },
    { id: "rows with movement", pane: "rows", moved: true, ending: "release" },
    { id: "interrupted rows", pane: "rows", moved: true, ending: "layout" },
    { id: "text with movement", pane: "text", moved: true, ending: "release" },
    { id: "interrupted text without movement", pane: "text", moved: false, ending: "layout" },
    { id: "rows that become scrollable again", pane: "rows", moved: true, ending: "resize-back" },
    { id: "rows released before the clamp event", pane: "rows", moved: true, ending: "immediate" },
  ] as const)("$id keeps actual input when the pane fits during a held press", async ({ pane, moved, ending }) => {
    host = undefined!;
    await render("split");
    const view = viewport(pane);
    const other = viewport(pane === "rows" ? "text" : "rows");
    const character = lineStart(1600);
    const next = lineStart(2400);
    await scrollTo(view, pane === "rows" ? rowTop("row-20", view) : readerLineRect(element("[data-text]"), character)!.top - top(view));
    await scrollTo(other, pane === "rows" ? readerLineRect(element("[data-text]"), character)!.top - top(other) : rowTop("row-20", other));
    view.dispatchEvent(new PointerEvent("pointerdown"));
    view.dispatchEvent(new Event("scroll"));
    if (moved) {
      view.scrollTop = pane === "rows" ? rowTop("row-30", view) : view.scrollTop + readerLineRect(element("[data-text]"), next)!.top - top(view);
      view.dispatchEvent(new Event("scroll"));
    }
    view.style.height = "auto";
    if (ending !== "immediate") await frames();
    expect(view.scrollHeight).toBeLessThanOrEqual(view.clientHeight);
    expect(view.scrollTop).toBe(0);
    if (ending === "resize-back") {
      view.style.height = "192px";
      await frames();
      expect(view.scrollHeight).toBeGreaterThan(view.clientHeight);
    }
    if (ending !== "layout") {
      document.dispatchEvent(new PointerEvent("pointerup"));
      view.dispatchEvent(new Event("scrollend"));
    }
    await render("single");
    document.dispatchEvent(new PointerEvent("pointerup"));
    await check(moved
      ? pane === "rows" ? { single: "row-30" } : { text: "moved" }
      : pane === "rows" ? { text: "middle" } : { single: "row-20" },
    new Map([["middle", character], ["moved", next]]), "single", false);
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

  it.each(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "])("tracks scrolling started by %j", async (key) => {
    host = undefined!;
    await render("split");
    const view = viewport("rows");
    view.dispatchEvent(new KeyboardEvent("keydown", { key }));
    await scrollTo(view, rowTop("row-30", view), false);
    await render("single");
    await check({ single: "row-30" }, new Map(), "single", false);
  });

  it("keeps places when inactive viewports remain mounted", async () => {
    host = undefined!;
    await render("single", 0, 520, true, true, "reader", true);
    const character = lineStart(1600);
    await scrollTo(viewport("text"), readerLineRect(element("[data-text]"), character)!.top - top(viewport("text")));
    await render("split", 0, 520, true, true, "reader", true);
    await check({ text: "middle" }, new Map([["middle", character]]), "split", false);
    await scrollTo(viewport("rows"), rowTop("row-30", viewport("rows")));
    await render("single", 0, 520, true, true, "reader", true);
    await check({ single: "row-30" }, new Map(), "single", false);
  });

  it.each(["page", "step"])("starts a new %s at the top and then keeps its own place", async (changed) => {
    host = undefined!;
    await render("split");
    await scrollTo(viewport("rows"), rowTop("row-30", viewport("rows")));
    const step = changed === "step" ? 1 : 0;
    const page = changed === "page" ? "another-reader" : "reader";
    await render("split", step, 520, true, true, page);
    await check({ text: "top", rows: "row-1" }, new Map(), "split", false);
    const character = lineStart(1600);
    await scrollTo(viewport("text"), readerLineRect(element("[data-text]"), character)!.top - top(viewport("text")));
    await render("single", step, 520, true, true, page);
    await check({ text: "middle" }, new Map([["middle", character]]), "single", false);
  });

  it.each(["pause", "switch"])("keeps the previous winner after a nonzero bounce ending by %s", async (ending) => {
    host = undefined!;
    await render("split");
    const rows = viewport("rows");
    await scrollTo(rows, rowTop("row-30", rows));
    const character = lineStart(1600);
    await scrollTo(viewport("text"), readerLineRect(element("[data-text]"), character)!.top - top(viewport("text")));
    const start = rows.scrollTop;
    rows.dispatchEvent(new WheelEvent("wheel", { deltaY: 80 }));
    rows.scrollTop = start + 80;
    rows.dispatchEvent(new Event("scroll"));
    rows.scrollTop = start;
    rows.dispatchEvent(new Event("scroll"));
    if (ending === "pause") rows.dispatchEvent(new Event("scrollend"));
    await render("single");
    await check({ text: "middle" }, new Map([["middle", character]]), "single", false);
  });

  it.each(["pause", "switch"])("does not erase a fitting text place when rows finish by %s", async (ending) => {
    host = undefined!;
    await render("split");
    const character = lineStart(1600);
    await scrollTo(viewport("text"), readerLineRect(element("[data-text]"), character)!.top - top(viewport("text")));
    await render("fit");
    const view = viewport("rows");
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: 500 }));
    view.scrollTop = rowTop("row-30", view);
    view.dispatchEvent(new Event("scroll"));
    if (ending === "pause") view.dispatchEvent(new Event("scrollend"));
    await render("split");
    await check({ text: "middle", rows: "row-30" }, new Map([["middle", character]]), "split", false);
  });

  it("keeps a text place through elastic input in a fitting pane", async () => {
    host = undefined!;
    await render("split");
    const character = lineStart(1600);
    await scrollTo(viewport("text"), readerLineRect(element("[data-text]"), character)!.top - top(viewport("text")));
    await render("fit");
    const view = viewport("text");
    let elastic = 0;
    const reading = vi.spyOn(view, "scrollTop", "get").mockImplementation(() => elastic);
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    elastic = -20;
    view.dispatchEvent(new Event("scroll"));
    view.dispatchEvent(new Event("scrollend"));
    reading.mockRestore();
    await render("split");
    await check({ text: "middle" }, new Map([["middle", character]]), "split", false);
  });

  it("captures the text pane when a layout interrupts it after rows were read", async () => {
    host = undefined!;
    await render("split");
    await scrollTo(viewport("rows"), rowTop("row-30", viewport("rows")));
    const view = viewport("text");
    const character = lineStart(1600);
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: 500 }));
    view.scrollTop += readerLineRect(element("[data-text]"), character)!.top - top(view);
    view.dispatchEvent(new Event("scroll"));
    await render("single");
    await check({ text: "middle" }, new Map([["middle", character]]), "single", false);
  });

  it("keeps the unfinished text place when input moves to the rows pane", async () => {
    host = undefined!;
    await render("split");
    const view = viewport("text");
    const character = lineStart(1600);
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: 500 }));
    view.scrollTop += readerLineRect(element("[data-text]"), character)!.top - top(view);
    view.dispatchEvent(new Event("scroll"));
    await scrollTo(viewport("rows"), rowTop("row-30", viewport("rows")));
    await render("single");
    await render("split");
    await check({ text: "middle", rows: "row-30" }, new Map([["middle", character]]), "split", false);
  });

  it("does not turn consecutive wheel inputs into intermediate reading pauses", async () => {
    host = undefined!;
    await render("single");
    const view = viewport("text");
    const character = lineStart(1000);
    await scrollTo(view, readerLineRect(element("[data-text]"), character)!.top - top(view));
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: 500 }));
    view.scrollTop += 500;
    view.dispatchEvent(new Event("scroll"));
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: 500 }));
    view.scrollTop = rowTop("row-30", view);
    view.dispatchEvent(new Event("scroll"));
    view.dispatchEvent(new Event("scrollend"));
    await render("split");
    await check({ text: "middle", rows: "row-30" }, new Map([["middle", character]]), "split", false);
  });

  it("ignores another pane's scrollend while momentum is still active", async () => {
    host = undefined!;
    await render("split");
    const view = viewport("text");
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: 500 }));
    view.scrollTop = 500;
    view.dispatchEvent(new Event("scroll"));
    viewport("rows").dispatchEvent(new Event("scrollend"));
    const character = lineStart(2000);
    await scrollTo(view, view.scrollTop + readerLineRect(element("[data-text]"), character)!.top - top(view), false);
    await render("single");
    await check({ text: "late" }, new Map([["late", character]]), "single", false);
  });

  it("lets a quiet wheel session finish despite another pane's programmatic scroll", async () => {
    host = undefined!;
    await render("split");
    const view = viewport("text");
    const character = lineStart(1600);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: 500 }));
    view.scrollTop += readerLineRect(element("[data-text]"), character)!.top - top(view);
    view.dispatchEvent(new Event("scroll"));
    await act(() => vi.advanceTimersByTime(100));
    viewport("rows").dispatchEvent(new Event("scroll"));
    await act(() => vi.advanceTimersByTime(60));
    await scrollTo(view, view.scrollTop + 500, false);
    vi.useRealTimers();
    await render("single");
    await check({ text: "middle" }, new Map([["middle", character]]), "single", false);
  });

  it("keeps a partially visible line but advances past a fully hidden one", async () => {
    host = undefined!;
    await render("single");
    const view = viewport("text");
    const character = lineStart(1600);
    const rect = readerLineRect(element("[data-text]"), character)!;
    await scrollTo(view, rect.bottom - top(view) - 1);
    await render("split");
    await check({ text: "middle" }, new Map([["middle", character]]), "split", false);
    const split = viewport("text");
    const first = readerLineRect(element("[data-text]"), character)!;
    let next = character;
    while (readerLineRect(element("[data-text]"), next)!.top === first.top) next++;
    await scrollTo(split, split.scrollTop + first.bottom - top(split));
    await render("single");
    await check({ text: "next" }, new Map([["next", next]]), "single", false);
  });

  it("anchors a visible row rather than the row whose bottom meets the viewport", async () => {
    host = undefined!;
    await render("split");
    await scrollTo(viewport("rows"), rowTop("row-30", viewport("rows")));
    await render("single");
    element('[data-reader-row="row-29"]').style.height = "80px";
    await frames();
    await check({ single: "row-30" }, new Map(), "single", false);
  });

  it("keeps text as the winner while the first rows are below its visible line", async () => {
    host = undefined!;
    await render("single");
    const view = viewport("text");
    await scrollTo(view, rowTop("row-1", view) - 100);
    const character = readerLine(element("[data-text]"), view)!;
    expect(character).toBeGreaterThan(0);
    await render("split");
    await render("single");
    await check({ text: "end" }, new Map([["end", character]]), "single", false);
  });

  it("keeps the first row when a reader returns its pane to the top", async () => {
    host = undefined!;
    await render("split");
    await scrollTo(viewport("rows"), rowTop("row-30", viewport("rows")));
    await scrollTo(viewport("text"), 500);
    await scrollTo(viewport("rows"), 0);
    await render("single");
    await check({ single: "row-1" }, new Map(), "single", false);
  });

  it("does not restore over active input in the single viewport", async () => {
    host = undefined!;
    await render("single");
    const view = viewport("rows");
    await scrollTo(view, rowTop("row-20", view));
    view.dispatchEvent(new PointerEvent("pointerdown"));
    view.scrollTop = rowTop("row-30", view);
    view.dispatchEvent(new Event("scroll"));
    view.style.height = "176px";
    element('[data-reader-row="row-30"]').append(" Updated");
    await frames();
    expect(Math.abs(element('[data-reader-row="row-30"]').getBoundingClientRect().top - top(view))).toBeLessThanOrEqual(1);
    document.dispatchEvent(new PointerEvent("pointerup"));
    view.dispatchEvent(new Event("scrollend"));
    await render("split");
    await check({ rows: "row-30" }, new Map(), "split", false);
  });

  it.each(["text", "rows"] as const)("supports a single viewport reused by the %s pane", async (alias) => {
    host = undefined!;
    await render("single", 0, 520, true, true, "reader", false, alias);
    const character = lineStart(1600);
    const view = viewport("text");
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: 500 }));
    view.scrollTop += readerLineRect(element("[data-text]"), character)!.top - top(view);
    view.dispatchEvent(new Event("scroll"));
    await render("split", 0, 520, true, true, "reader", false, alias);
    await check({ text: "middle" }, new Map([["middle", character]]), "split", false);
    await render("single", 0, 520, true, true, "reader", false, alias);
    const single = viewport("rows");
    single.dispatchEvent(new WheelEvent("wheel", { deltaY: 500 }));
    single.scrollTop = rowTop("row-30", single);
    single.dispatchEvent(new Event("scroll"));
    await render("split", 0, 520, true, true, "reader", false, alias);
    await check({ text: "middle", rows: "row-30" }, new Map([["middle", character]]), "split", false);
    await render("single", 0, 520, true, true, "reader", false, alias);
    await scrollTo(viewport("text"), 500);
    const later = readerLine(element("[data-text]"), viewport("text"))!;
    await scrollTo(viewport("rows"), rowTop("row-20", viewport("rows")));
    await render("split", 0, 520, true, true, "reader", false, alias);
    await check({ text: "later", rows: "row-20" }, new Map([["later", later]]), "split", false);
  });

  it("does not choose a text line whose top meets the viewport's bottom", async () => {
    host = undefined!;
    await render("split");
    const view = viewport("text");
    const content = element("[data-text]");
    const offset = readerLineRect(content, 0)!.top - top(view);
    content.style.paddingTop = `${view.clientHeight - offset}px`;
    expect(readerLine(content, view)).toBeUndefined();
  });

  it("keeps one fallback per input session and none after its scrollend", async () => {
    host = undefined!;
    await render("split");
    const view = viewport("rows");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: 0 }));
    vi.advanceTimersByTime(100);
    view.dispatchEvent(new WheelEvent("wheel", { deltaY: 0 }));
    expect(vi.getTimerCount()).toBe(1);
    view.dispatchEvent(new Event("scrollend"));
    expect(vi.getTimerCount()).toBe(0);
    view.dispatchEvent(new Event("pointerdown"));
    vi.advanceTimersByTime(100);
    document.dispatchEvent(new Event("pointerup"));
    expect(vi.getTimerCount()).toBe(1);
    view.dispatchEvent(new Event("scrollend"));
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
    await render("single");
    await check({ text: "top" }, new Map(), "single", false);
  });

  it.each(["auto", "smooth"] as const)("restores %s scrolling during the layout commit rather than its later resize notification", async (behavior) => {
    host = undefined!;
    await render("single");
    await scrollTo(viewport("text"), 500);
    await render("split", 0, 520, true, true, "reader", false, undefined, behavior);
    const view = viewport("text");
    expect(Number(view.dataset.layoutScroll)).toBe(view.scrollTop);
    expect(view.scrollTop).toBeGreaterThan(0);
    await render("split");
    await scrollTo(viewport("rows"), rowTop("row-30", viewport("rows")));
    await render("single", 0, 520, true, true, "reader", false, undefined, behavior);
    const single = viewport("rows");
    expect(Number(single.dataset.layoutScroll)).toBe(single.scrollTop);
    await check({ single: "row-30" }, new Map(), "single", false);
    await render("split", 0, 520, true, true, "reader", false, undefined, behavior);
    await render("split", 0, 520, true, true, "another-reader", false, undefined, behavior);
    expect(Number(viewport("rows").dataset.layoutScroll)).toBe(0);
    expect(viewport("rows").scrollTop).toBe(0);
  });
});
