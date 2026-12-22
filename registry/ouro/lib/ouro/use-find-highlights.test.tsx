import { useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findInMessages } from "@/registry/ouro/lib/ouro/find-messages";
import { ALL_MATCHES, CURRENT_MATCH, useFindHighlights } from "@/registry/ouro/lib/ouro/use-find-highlights";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: Element[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
  vi.restoreAllMocks();
});

const rows = [
  { key: "a", text: "one fox and two foxes" },
  { key: "b", text: "no match here" },
  { key: "c", text: "a last fox" },
];

function Harness({ second = false, query, current, reduced = false, tall = false, roomy = false, none = false, stray = false, shortA = false, hideLast = false, fold, locale, scroll, reserveJumpRoom = () => {}, onSettled = () => {} }: { second?: boolean; hideLast?: boolean; stray?: boolean; shortA?: boolean; none?: boolean; fold?: "none" | "case" | "accents" | "all"; locale?: string; query: string; current: number; reduced?: boolean; tall?: boolean; roomy?: boolean; scroll?: boolean; reserveJumpRoom?: (room: boolean) => void; onSettled?: () => void }) {
  const first = useRef<HTMLDivElement>(null);
  const other = useRef<HTMLDivElement>(null);
  const scroller = second ? other : first;
  const content = useRef<HTMLDivElement>(null);
  const find = { query, ...(fold ? { fold } : {}), ...(locale ? { locale } : {}) };
  const result = findInMessages(rows, find);
  useFindHighlights({ scroller, content, slot: "data-key", find: none ? undefined : find, result, current, reduced, reserveJumpRoom, scroll, onSettled });
  return (
    <div key={second ? "other" : "first"} ref={scroller} data-testid="scroller" style={{ height: roomy ? 300 : 80, overflow: "auto" }}>
      <div ref={content}>
        {rows.filter((row) => !(hideLast && row.key === "c")).map((row, index) => (
          <p key={row.key} data-key={row.key} style={{ margin: 0, height: tall ? 400 : roomy ? 60 : undefined }}>
            <span data-ouro-message-content="" data-index={index}>
              {shortA && row.key === "a" ? "one fox" : row.text}
            </span>
          </p>
        ))}
        {stray ? (
          <p data-key="z">
            <span data-ouro-message-content="">a stray fox</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}

async function mount(props: Parameters<typeof Harness>[0]) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<Harness {...props} />));
  return { host, root };
}

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

const drawn = (name: string) => [...(CSS.highlights.get(name) ?? [])].map((range) => range.toString());

describe("useFindHighlights", () => {
  it("draws nothing for a list with no find, and takes the fold and locale a find names", async () => {
    await mount({ query: "fox", current: 0, none: true });
    expect(drawn(ALL_MATCHES)).toEqual([]);
    await mount({ query: "FOX", current: 0, fold: "none" });
    expect(drawn(CURRENT_MATCH)).toEqual([]);
    await mount({ query: "FOX", current: 0, fold: "case", locale: "en" });
    expect(drawn(CURRENT_MATCH)).toEqual(["fox"]);
  });

  it("draws the current match apart from the others, and clears both when the query empties or the list goes", async () => {
    const { root } = await mount({ query: "fox", current: 3 });
    expect(drawn(CURRENT_MATCH)).toEqual(["fox"]);
    expect(drawn(ALL_MATCHES)).toEqual(["fox", "fox"]);
    await act(async () => root.render(<Harness query="" current={0} />));
    expect(CSS.highlights.has(ALL_MATCHES)).toBe(false);
    expect(CSS.highlights.has(CURRENT_MATCH)).toBe(false);
    await act(async () => root.render(<Harness query="fox" current={0} />));
    expect(drawn(ALL_MATCHES)).toHaveLength(2);
    await act(async () => root.unmount());
    roots.length = 0;
    expect(CSS.highlights.has(ALL_MATCHES)).toBe(false);
    expect(CSS.highlights.has(CURRENT_MATCH)).toBe(false);
  });

  it("draws again when the text in the list changes, once per burst of changes, and stops when it unmounts", async () => {
    const cancel = vi.spyOn(window, "cancelAnimationFrame");
    const { host, root } = await mount({ query: "fox", current: 0 });
    expect(drawn(ALL_MATCHES)).toHaveLength(2);
    const text = host.querySelector("[data-key=a] [data-ouro-message-content]")!;
    text.textContent = "fox fox fox";
    text.textContent = "fox fox fox fox";
    await expect.poll(() => drawn(ALL_MATCHES).length + drawn(CURRENT_MATCH).length).toBe(5);
    expect(cancel).toHaveBeenCalled();
    cancel.mockClear();
    await act(async () => root.unmount());
    roots.length = 0;
    expect(cancel).toHaveBeenCalled();
    text.textContent = "fox";
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(CSS.highlights.has(ALL_MATCHES)).toBe(false);
  });

  it("draws again when only the characters of a text node change", async () => {
    const { host } = await mount({ query: "fox", current: 0 });
    expect(drawn(ALL_MATCHES)).toHaveLength(2);
    const node = host.querySelector("[data-key=a] [data-ouro-message-content]")!.firstChild as Text;
    node.data = "fox fox fox fox";
    await expect.poll(() => drawn(ALL_MATCHES).length + drawn(CURRENT_MATCH).length).toBe(5);
  });

  it("scrolls by exactly what brings a match back 48px inside the view, and not at all from that line inward", async () => {
    const scrollTo = vi.spyOn(HTMLElement.prototype, "scrollTo").mockImplementation(() => undefined);
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    const { root } = await mount({ query: "zzz", current: 0, roomy: true });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => rect(100, 300));
    const place = vi.spyOn(Range.prototype, "getBoundingClientRect");
    const moveFor = async (top: number, bottom: number) => {
      place.mockImplementation(() => rect(top, bottom));
      scrollTo.mockClear();
      await act(async () => root.render(<Harness query="zzz" current={0} roomy />));
      await act(async () => root.render(<Harness query="last" current={0} roomy />));
      return scrollTo.mock.calls.length === 0 ? 0 : (scrollTo.mock.calls[0]![0] as ScrollToOptions).top;
    };
    expect(await moveFor(140, 160)).toBe(-8);
    expect(await moveFor(148, 168)).toBe(0);
    expect(await moveFor(160, 200)).toBe(0);
    expect(await moveFor(240, 252)).toBe(0);
    expect(await moveFor(250, 270)).toBe(18);
    // Under a pixel off the line is where the last scroll put it; a whole pixel is not.
    expect(await moveFor(147.4, 167)).toBe(0);
    expect(await moveFor(147.4, 167.4)).toBe(0);
    expect(await moveFor(147, 167)).toBe(-1);
    expect(await moveFor(240, 252.6)).toBe(0);
    expect(await moveFor(240, 253)).toBe(1);
    expect(await moveFor(146.9, 166.9)).toBeCloseTo(-1.1);
  });

  it("leaves out an element the result has no matches for, even when its text matches", async () => {
    await mount({ query: "fox", current: 0, stray: true });
    expect(drawn(ALL_MATCHES)).toEqual(["fox", "fox"]);
    expect(drawn(CURRENT_MATCH)).toEqual(["fox"]);
  });

  it("falls back to the last drawn match of a message when the text drawn has fewer than the result counted", async () => {
    await mount({ query: "fox", current: 1, shortA: true });
    expect(drawn(CURRENT_MATCH)).toEqual(["fox"]);
    expect(drawn(ALL_MATCHES)).toEqual(["fox"]);
  });

  it("draws every match of a message other than the current one's as an ordinary match, the second included", async () => {
    await mount({ query: "fox", current: 2 });
    expect(drawn(CURRENT_MATCH)).toHaveLength(1);
    expect(drawn(ALL_MATCHES)).toHaveLength(2);
    await mount({ query: "fox", current: 0, roomy: true });
    expect(drawn(ALL_MATCHES)).toHaveLength(2);
  });

  it("puts the current highlight on the occurrence the index names", async () => {
    const { host } = await mount({ query: "fox", current: 1 });
    const current = [...CSS.highlights.get(CURRENT_MATCH)!][0]!;
    expect(current.startContainer.parentElement?.closest("[data-key]")?.getAttribute("data-key")).toBe("a");
    expect(current.startOffset).toBe(current.startContainer.textContent!.indexOf("fox", 5));
    expect(host.querySelectorAll("[data-key]")).toHaveLength(3);
  });

  it("scrolls a current match that is out of view to it, smoothly or at once under reduced motion, and leaves one in view", async () => {
    const scrollTo = vi.spyOn(HTMLElement.prototype, "scrollTo").mockImplementation(() => undefined);
    const { root } = await mount({ query: "last", current: 0, tall: true });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    const [options] = scrollTo.mock.calls[0] as unknown as [ScrollToOptions];
    expect(options.behavior).toBe("smooth");
    expect(options.top).toBeGreaterThan(700);
    await act(async () => root.render(<Harness query="last" current={0} tall reduced />));
    expect(scrollTo).toHaveBeenCalledTimes(1);
    scrollTo.mockClear();
    await act(async () => root.render(<Harness query="last" current={0} roomy reduced />));
    expect(scrollTo).not.toHaveBeenCalled();
    await act(async () => root.render(<Harness query="foxes" current={0} tall reduced />));
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: "instant" }));
  });

  it("leaves the scroll alone for a match already well inside the view", async () => {
    const scrollTo = vi.spyOn(HTMLElement.prototype, "scrollTo").mockImplementation(() => undefined);
    await mount({ query: "last", current: 0, roomy: true });
    expect(drawn(CURRENT_MATCH)).toEqual(["last"]);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("reserves the jump pill's room for the scroll to a match, the same as a reveal, and not where no scroll is needed", async () => {
    const scrollTo = vi.spyOn(HTMLElement.prototype, "scrollTo").mockImplementation(() => undefined);
    const reserveJumpRoom = vi.fn();
    await mount({ query: "last", current: 0, tall: true, reserveJumpRoom });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(reserveJumpRoom).toHaveBeenCalledExactlyOnceWith(true);
    reserveJumpRoom.mockClear();
    await mount({ query: "last", current: 0, roomy: true, reserveJumpRoom });
    expect(reserveJumpRoom).not.toHaveBeenCalled();
  });

  it("reserves the jump pill's room for a match already in view with more conversation below it, and scrolls nothing", async () => {
    const scrollTo = vi.spyOn(HTMLElement.prototype, "scrollTo").mockImplementation(() => undefined);
    const reserveJumpRoom = vi.fn();
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    const { root } = await mount({ query: "zzz", current: 0, roomy: true, reserveJumpRoom });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => rect(100, 300));
    vi.spyOn(Range.prototype, "getBoundingClientRect").mockImplementation(() => rect(160, 200));
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(1000);
    await act(async () => root.render(<Harness query="one" current={0} roomy reserveJumpRoom={reserveJumpRoom} />));
    expect(scrollTo).not.toHaveBeenCalled();
    expect(reserveJumpRoom).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("keeps owing the scroll to a match that was not drawn until it is in view, then stops owing it", async () => {
    const scrollTo = vi.spyOn(HTMLElement.prototype, "scrollTo").mockImplementation(() => undefined);
    const { root } = await mount({ query: "last", current: 0, tall: true, hideLast: true });
    expect(scrollTo).not.toHaveBeenCalled();
    await act(async () => root.render(<Harness query="last" current={0} tall />));
    await expect.poll(() => scrollTo.mock.calls.length).toBe(1);
    await act(async () => root.render(<Harness query="last" current={0} tall shortA />));
    await expect.poll(() => scrollTo.mock.calls.length).toBe(2);
    await act(async () => root.render(<Harness query="last" current={0} roomy />));
    await act(async () => root.render(<Harness query="last" current={0} roomy shortA={false} />));
    await frame();
    await frame();
    await expect.poll(() => scrollTo.mock.calls.length).toBe(2);
    scrollTo.mockClear();
    await act(async () => root.render(<Harness query="last" current={0} tall />));
    for (let i = 0; i < 12; i++) await frame();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("owes no scroll once the match was in view when it was drawn, so a later draw leaves where the reader went", async () => {
    const scrollTo = vi.spyOn(HTMLElement.prototype, "scrollTo").mockImplementation(() => undefined);
    for (const hidden of [false, true]) {
      scrollTo.mockClear();
      const { root } = await mount({ query: "last", current: 0, roomy: true, hideLast: hidden });
      await act(async () => root.render(<Harness query="last" current={0} roomy />));
      await frame();
      await frame();
      await act(async () => root.render(<Harness query="last" current={0} tall shortA />));
      await frame();
      await frame();
      expect(scrollTo).not.toHaveBeenCalled();
    }
  });

  it("scrolls up to a match above the view, leaving room above it", async () => {
    const { host, root } = await mount({ query: "last", current: 0, tall: true });
    const view = host.querySelector<HTMLElement>("[data-testid=scroller]")!;
    await act(async () => root.render(<Harness query="zzz" current={0} tall />));
    view.scrollTop = view.scrollHeight;
    const scrollTo = vi.spyOn(view, "scrollTo").mockImplementation(() => undefined);
    await act(async () => root.render(<Harness query="one" current={0} tall />));
    expect(scrollTo).toHaveBeenCalledTimes(1);
    const [options] = scrollTo.mock.calls[0] as unknown as [ScrollToOptions];
    const match = ([...CSS.highlights.get(CURRENT_MATCH)!][0] as Range).getBoundingClientRect();
    expect(options.top).toBeCloseTo(view.scrollTop + match.top - view.getBoundingClientRect().top - 48, 0);
  });

  describe("bringing the match back once the scroll comes to rest", () => {
    const frames: FrameRequestCallback[] = [];
    const step = (count = 1) => {
      for (let n = 0; n < count; n++) for (const run of frames.splice(0)) run(0);
    };
    const hold = async () => {
      vi.spyOn(window, "requestAnimationFrame").mockImplementation((run) => frames.push(run));
      vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
        const callback = frames[id - 1];
        if (callback) frames.splice(frames.indexOf(callback), 1);
      });
      const scrollTo = vi.spyOn(HTMLElement.prototype, "scrollTo").mockImplementation(() => undefined);
      const { host, root } = await mount({ query: "last", current: 0, tall: true });
      return { scrollTo, root, view: host.querySelector<HTMLElement>("[data-testid=scroller]")! };
    };
    afterEach(() => {
      frames.length = 0;
    });

    it("brings it back at once after exactly eight frames of standing still, and not a frame sooner", async () => {
      const { scrollTo } = await hold();
      scrollTo.mockClear();
      step(7);
      expect(scrollTo).not.toHaveBeenCalled();
      step();
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: "instant" }));
    });

    it("waits while the scroll still moves, counting the still frames again from each move", async () => {
      const { scrollTo, view } = await hold();
      scrollTo.mockClear();
      let top = 0;
      for (let n = 0; n < 20; n++) {
        view.scrollTop = ++top;
        step();
      }
      expect(scrollTo).not.toHaveBeenCalled();
      step(6);
      view.scrollTop = 21;
      step(8);
      expect(scrollTo).not.toHaveBeenCalled();
      step();
      expect(scrollTo).toHaveBeenCalledTimes(1);
    });

    it("gives up after four tries, until the reader's own gesture clears the count", async () => {
      const { scrollTo, view, root } = await hold();
      scrollTo.mockClear();
      step(8);
      step(8);
      step(8);
      step(8);
      expect(scrollTo).toHaveBeenCalledTimes(4);
      step(40);
      expect(scrollTo).toHaveBeenCalledTimes(4);
      scrollTo.mockClear();
      view.dispatchEvent(new Event("wheel"));
      await act(async () => root.render(<Harness query="foxes" current={0} tall />));
      scrollTo.mockClear();
      step(8);
      expect(scrollTo.mock.calls.length).toBeGreaterThanOrEqual(1);
    });

    it("stops watching the moment the reader's own gesture lands, and when the list goes", async () => {
      const { scrollTo, view } = await hold();
      scrollTo.mockClear();
      step(5);
      view.dispatchEvent(new Event("touchstart"));
      step(20);
      expect(scrollTo).not.toHaveBeenCalled();
      expect(frames).toHaveLength(0);
    });

    it("keeps watching for an overwriting scroll after an in-view redraw, and forgets that landing once a new scroll starts", async () => {
      const pending = new Map<number, FrameRequestCallback>();
      let nextId = 0;
      vi.spyOn(window, "requestAnimationFrame").mockImplementation((run) => {
        pending.set(++nextId, run);
        return nextId;
      });
      vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
        pending.delete(id);
      });
      const tick = (count = 1) => {
        for (let n = 0; n < count; n++) {
          const due = [...pending.entries()];
          pending.clear();
          for (const [, run] of due) run(0);
        }
      };
      const scrollTo = vi.spyOn(HTMLElement.prototype, "scrollTo").mockImplementation(() => undefined);
      const { host, root } = await mount({ query: "last", current: 0, roomy: true, tall: true, hideLast: true });
      const view = host.querySelector<HTMLElement>("[data-testid=scroller]")!;
      // Match enters the DOM out of view -> owed draw starts watch() and scrolls.
      await act(async () => root.render(<Harness query="last" current={0} roomy tall />));
      tick();
      expect(scrollTo).toHaveBeenCalledTimes(1);
      scrollTo.mockClear();
      // Match lands in view at scrollTop = 700 and a DOM mutation redraws while watch() is mid-rest.
      await act(async () => root.render(<Harness query="last" current={0} roomy tall shortA />));
      view.scrollTop = 700;
      tick(2);
      expect(scrollTo).not.toHaveBeenCalled();
      // Another scroll lands over find's own before REST frames finish, moving scrollTop away from 700 and out of view.
      view.scrollTop = 500;
      tick(9);
      expect(scrollTo).toHaveBeenCalledTimes(1);
      // The recovery scroll restarted watch(), clearing the old 700 landing: scrolling back to 700 while out of view still recovers.
      scrollTo.mockClear();
      await act(async () => root.render(<Harness query="last" current={0} tall shortA />));
      view.scrollTop = 700;
      tick(9);
      expect(scrollTo).toHaveBeenCalledTimes(1);
    });

    it("cancels an owed scroll and settles when a pointer gesture lands before the match is drawn", async () => {
      const scrollTo = vi.spyOn(HTMLElement.prototype, "scrollTo").mockImplementation(() => undefined);
      const onSettled = vi.fn();
      const { host, root } = await mount({ query: "last", current: 0, tall: true, hideLast: true, onSettled });
      expect(onSettled).not.toHaveBeenCalled();
      host.querySelector("[data-testid=scroller]")!.dispatchEvent(new Event("pointerdown"));
      expect(onSettled).toHaveBeenCalledTimes(1);
      await act(async () => root.render(<Harness query="last" current={0} tall onSettled={onSettled} />));
      await frame();
      await frame();
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it("draws highlights without scrolling when scroll is disabled, including clearing an owed scroll", async () => {
      const scrollTo = vi.spyOn(HTMLElement.prototype, "scrollTo").mockImplementation(() => undefined);
      await mount({ query: "last", current: 0, tall: true, scroll: false });
      expect(drawn(CURRENT_MATCH)).toEqual(["last"]);
      expect(scrollTo).not.toHaveBeenCalled();
      const owed = await mount({ query: "last", current: 0, tall: true, hideLast: true });
      await act(async () => owed.root.render(<Harness query="last" current={0} tall hideLast scroll={false} />));
      await act(async () => owed.root.render(<Harness query="last" current={0} tall scroll={false} />));
      await frame();
      await frame();
      expect(drawn(CURRENT_MATCH)).toEqual(["last"]);
      expect(scrollTo).not.toHaveBeenCalled();
    });
  });

  it("listens for the reader's own gestures passively, on whichever element the list scrolls in", async () => {
    const added: { target: EventTarget; type: string; options: unknown }[] = [];
    const add = HTMLElement.prototype.addEventListener;
    vi.spyOn(HTMLElement.prototype, "addEventListener").mockImplementation(function (this: HTMLElement, type: string, listener: never, options?: never) {
      added.push({ target: this, type, options });
      return add.call(this, type, listener, options);
    } as typeof add);
    const onSettled = vi.fn();
    const { host, root } = await mount({ query: "fox", current: 0, onSettled });
    const gestures = ["wheel", "touchstart", "pointerdown", "keydown"];
    const on = (view: Element) => added.filter((entry) => entry.target === view && gestures.includes(entry.type));
    const first = host.querySelector("[data-testid=scroller]")!;
    expect(on(first).map((entry) => entry.type).sort()).toEqual(["keydown", "pointerdown", "touchstart", "wheel"]);
    expect(on(first).every((entry) => (entry.options as AddEventListenerOptions).passive === true)).toBe(true);
    await act(async () => root.render(<Harness second none query="fox" current={0} onSettled={onSettled} />));
    const next = host.querySelector("[data-testid=scroller]")!;
    expect(next).not.toBe(first);
    expect(on(next)).toHaveLength(4);
    onSettled.mockClear();
    first.dispatchEvent(new Event("wheel"));
    expect(onSettled).not.toHaveBeenCalled();
  });

  it("does nothing where the browser has no highlight API", async () => {
    const highlights = Object.getOwnPropertyDescriptor(CSS, "highlights");
    Object.defineProperty(CSS, "highlights", { value: undefined, configurable: true });
    delete (CSS as unknown as Record<string, unknown>)["highlights"];
    try {
      await mount({ query: "fox", current: 0 });
    } finally {
      if (highlights) Object.defineProperty(CSS, "highlights", highlights);
    }
  });
});
