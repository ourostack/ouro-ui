import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Command } from "@/registry/ouro/components/ouro/command/command";
import { canSkipOverflowFit, shouldSkipSelfCutFit } from "@/registry/ouro/components/ouro/command/command-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Runs in Chromium and WebKit.

const roots: Root[] = [];
const mounted: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
}

const listbox = () => document.querySelector<HTMLElement>('[role="listbox"]')!;
const edges = () => [...listbox().querySelectorAll<HTMLElement>("[data-ouro-command-value],[data-ouro-command-group-label]")];

/**
 * Counts the layout reads Ouro's own code makes for a key, from its keydown to the end of its input event, by when React
 * has committed what it typed: each read of a box, size or scroll position, which lays the page out to answer when a
 * change waits to be laid out. Base UI's own reads (its input's keydown, its check of whether the list scrolls) are its
 * own. Returns what was read, each with where, and a function that puts the page's own getters back.
 */
function countKeyLayoutReads(): { reads: string[]; restore: () => void } {
  const reads: string[] = [];
  let counting = false;
  const restores: (() => void)[] = [];
  const read = (name: string) => {
    const ours = (new Error().stack ?? "").split("\n").find((line) => line.includes("/registry/ouro/") && !line.includes(".test."));
    if (ours) reads.push(`${name} at ${ours.trim()}`);
  };
  const watch = (proto: object, name: string) => {
    const own = Object.getOwnPropertyDescriptor(proto, name)!;
    if (own.get) Object.defineProperty(proto, name, { ...own, get(this: Element) { if (counting) read(name); return own.get!.call(this); } });
    else Object.defineProperty(proto, name, { ...own, value(this: Element, ...args: unknown[]) { if (counting) read(name); return (own.value as (...a: unknown[]) => unknown).apply(this, args); } });
    restores.push(() => Object.defineProperty(proto, name, own));
  };
  for (const name of ["scrollHeight", "scrollWidth", "scrollTop", "clientHeight", "clientWidth", "getBoundingClientRect", "getClientRects"]) watch(Element.prototype, name);
  for (const name of ["offsetHeight", "offsetWidth", "offsetTop", "offsetLeft"]) watch(HTMLElement.prototype, name);
  const start = () => (counting = true);
  const stop = () => (counting = false);
  window.addEventListener("keydown", start, { capture: true });
  window.addEventListener("input", stop);
  restores.push(() => {
    window.removeEventListener("keydown", start, { capture: true });
    window.removeEventListener("input", stop);
  });
  return { reads, restore: () => restores.splice(0).forEach((undo) => undo()) };
}

beforeEach(async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted.splice(0)) node.remove();
});

describe("Command rows", () => {
  const show = (count: number, grouped: boolean) => {
    const rows = Array.from({ length: count }, (_, index) => ({ label: `Place ${index}`, onSelect: () => {} }));
    const items = grouped ? Array.from({ length: count / 4 }, (_, index) => ({ label: `Group ${index}`, items: rows.slice(index * 4, index * 4 + 4) })) : rows;
    return render(<Command title="Go to" open onOpenChange={() => {}} items={items} />);
  };

  it("does not read the list's own height to fit a short list that has room to spare", async () => {
    await page.viewport(1280, 900);
    const style = document.createElement("style");
    style.textContent = "[data-ouro-command-list] { height: auto !important; max-height: 400px; } [data-ouro-command-list] > [role=listbox] { height: auto !important; }";
    document.head.append(style);
    try {
      await show(3, false);
      const box = listbox();
      const parent = box.parentElement!;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      let heights = 0;
      Object.defineProperty(box, "offsetHeight", { configurable: true, get: () => (heights++, 100) });
      const original = window.getComputedStyle;
      let fits = 0;
      vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
        if (element === parent) fits++;
        return original(element, pseudo);
      });
      window.dispatchEvent(new Event("resize"));
      await expect.poll(() => fits).toBeGreaterThan(0);
      delete (box as { offsetHeight?: number }).offsetHeight;
      expect(heights).toBe(0);
    } finally {
      style.remove();
    }
  });

  it("reads the list's own height to fit when something else beside it holds content", async () => {
    await page.viewport(1280, 900);
    const style = document.createElement("style");
    style.textContent = "[data-ouro-command-list] { height: auto !important; max-height: 400px; } [data-ouro-command-list] > [role=listbox] { height: auto !important; }";
    document.head.append(style);
    try {
      const rows = Array.from({ length: 1 }, (_, index) => ({ label: `Place ${index}`, alwaysShown: true, onSelect: () => {} }));
      await render(<Command title="Go to" open onOpenChange={() => {}} items={rows} empty={<div style={{ height: 20 }} />} />);
      await userEvent.type(page.getByRole("combobox"), "zzz");
      const box = listbox();
      const parent = box.parentElement!;
      await expect.poll(() => parent.querySelector("[data-ouro-command-no-match]")!.childNodes.length).toBeGreaterThan(0);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      let heights = 0;
      Object.defineProperty(box, "offsetHeight", { configurable: true, get: () => (heights++, 100) });
      const original = window.getComputedStyle;
      let fits = 0;
      vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
        if (element === parent) fits++;
        return original(element, pseudo);
      });
      window.dispatchEvent(new Event("resize"));
      await expect.poll(() => fits).toBeGreaterThan(0);
      delete (box as { offsetHeight?: number }).offsetHeight;
      expect(heights).toBeGreaterThan(0);
    } finally {
      style.remove();
    }
  });

  it("reads the list's own height to fit when its own max height is about to cut it", async () => {
    await page.viewport(1280, 900);
    const style = document.createElement("style");
    style.textContent = "[data-ouro-command-list] { height: auto !important; max-height: 600px; } [data-ouro-command-list] > [role=listbox] { height: auto !important; max-height: 120px; }";
    document.head.append(style);
    try {
      await show(40, false);
      const box = listbox();
      const parent = box.parentElement!;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      let heights = 0;
      Object.defineProperty(box, "offsetHeight", { configurable: true, get: () => (heights++, 100) });
      const original = window.getComputedStyle;
      let fits = 0;
      vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
        if (element === parent) fits++;
        return original(element, pseudo);
      });
      window.dispatchEvent(new Event("resize"));
      await expect.poll(() => fits).toBeGreaterThan(0);
      delete (box as { offsetHeight?: number }).offsetHeight;
      expect(heights).toBeGreaterThan(0);
    } finally {
      style.remove();
    }
  });

  it("fits a box once for a change in its rows, not again for the report of the cut it wrote", async () => {
    await page.viewport(1280, 900);
    const style = document.createElement("style");
    style.textContent = "[data-ouro-command-list] { height: auto !important; max-height: 300px; border: 10px solid transparent; } [data-ouro-command-list] > [role=listbox] { height: auto !important; }";
    document.head.append(style);
    try {
      const original = window.getComputedStyle;
      let fits = 0;
      vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
        if (element.matches?.("[data-ouro-command-list]")) fits++;
        return original(element, pseudo);
      });
      await show(40, false);
      const box = listbox();
      await expect.poll(() => box.style.maxHeight).not.toBe("");
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(fits).toBe(1);
    } finally {
      style.remove();
    }
  });

  it("lifts the cut when fewer rows leave the list room to spare in an auto-height box", async () => {
    await page.viewport(1280, 900);
    const style = document.createElement("style");
    style.textContent = "[data-ouro-command-list] { height: auto !important; max-height: 300px; } [data-ouro-command-list] > [role=listbox] { height: auto !important; }";
    document.head.append(style);
    try {
      await show(40, false);
      const box = listbox();
      await expect.poll(() => box.style.maxHeight).not.toBe("");
      await userEvent.type(page.getByRole("combobox"), "Place 39");
      await expect.poll(() => box.style.maxHeight).toBe("");
    } finally {
      style.remove();
    }
  });

  it("refits a box whose size stays the same when new rows put the last whole edge elsewhere", async () => {
    await page.viewport(1280, 600);
    const rows = Array.from({ length: 40 }, (_, index) => ({ label: `Place ${index}`, onSelect: () => {} }));
    const tall = document.createElement("style");
    tall.textContent = "[data-ouro-command-value] { height: 110px !important; }";
    await render(<Command title="Go to" open onOpenChange={() => {}} items={rows} />);
    const box = listbox();
    await expect.poll(() => box.style.maxHeight).not.toBe("");
    const first = box.style.maxHeight;
    document.head.append(tall);
    try {
      await act(async () => roots[roots.length - 1]!.render(<Command title="Go to" open onOpenChange={() => {}} items={rows.map((row) => ({ ...row, label: `Tall ${row.label}` }))} />));
      await expect.poll(() => box.style.maxHeight).not.toBe(first);
    } finally {
      tall.remove();
    }
  });

  it("cuts the list to the room the box has left beside what else it holds", async () => {
    await page.viewport(1280, 900);
    const style = document.createElement("style");
    style.textContent = "[data-ouro-command-list] { height: auto !important; max-height: 400px; } [data-ouro-command-list] > [role=listbox] { height: auto !important; }";
    document.head.append(style);
    try {
      const rows = Array.from({ length: 40 }, (_, index) => ({ label: `Place ${index}`, alwaysShown: true, onSelect: () => {} }));
      await render(<Command title="Go to" open onOpenChange={() => {}} items={rows} empty={<div style={{ height: 200 }} />} />);
      await userEvent.type(page.getByRole("combobox"), "zzz");
      const box = listbox();
      const parent = box.parentElement!;
      await expect.poll(() => parent.querySelector("[data-ouro-command-no-match]")!.childNodes.length).toBeGreaterThan(0);
      const beside = [...parent.children].filter((other) => other !== box).reduce((sum, other) => sum + (other as HTMLElement).offsetHeight, 0);
      expect(beside).toBeGreaterThan(100);
      await expect.poll(() => parseFloat(box.style.maxHeight)).toBeLessThanOrEqual(400 - beside);
    } finally {
      style.remove();
    }
  });

  it("cuts the list again when what is beside it grows and the box keeps its height", async () => {
    await page.viewport(1280, 900);
    const style = document.createElement("style");
    style.textContent = "[data-ouro-command-list] { height: 400px !important; } [data-ouro-command-list] > [role=listbox] { height: auto !important; }";
    document.head.append(style);
    try {
      await show(40, true);
      const box = listbox();
      const parent = box.parentElement!;
      await expect.poll(() => parseFloat(box.style.maxHeight)).toBeGreaterThan(200);
      const height = parent.offsetHeight;
      const beside = parent.querySelector("[data-ouro-command-no-match]")!;
      const block = document.createElement("div");
      block.style.height = "200px";
      beside.append(block);
      await expect.poll(() => parseFloat(box.style.maxHeight)).toBeLessThanOrEqual(200);
      block.remove();
      await expect.poll(() => parseFloat(box.style.maxHeight)).toBeGreaterThan(200);
      expect(parent.offsetHeight).toBe(height);
    } finally {
      style.remove();
    }
  });

  it("cuts the list again when a key brings the no-match note in the same frame as the first cut", async () => {
    await page.viewport(1280, 900);
    const style = document.createElement("style");
    style.textContent = "[data-ouro-command-list] { height: auto !important; max-height: 400px; } [data-ouro-command-list] > [role=listbox] { height: auto !important; }";
    document.head.append(style);
    let first = 0;
    const sizes: number[] = [];
    const reported = new ResizeObserver(([entry]) => void sizes.push(entry!.borderBoxSize[0]!.blockSize));
    // The cut shrinks the box and the note fills it again before the browser reports either, so the box's own size never changes (#6899).
    const written = new MutationObserver(() => {
      if (first || !listbox()?.style.maxHeight) return;
      first = parseFloat(listbox().style.maxHeight);
      const input = document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "z");
      input.dispatchEvent(new InputEvent("input", { bubbles: true, data: "z", inputType: "insertText" }));
      reported.observe(listbox().parentElement!);
    });
    written.observe(document.body, { subtree: true, attributeFilter: ["style"] });
    try {
      const rows = Array.from({ length: 40 }, (_, index) => ({ label: `Place ${index}`, alwaysShown: true, onSelect: () => {} }));
      await render(<Command title="Go to" open onOpenChange={() => {}} items={rows} empty={<div style={{ height: 200 }} />} />);
      await expect.poll(() => first).toBeGreaterThan(200);
      const note = document.querySelector<HTMLElement>("[data-ouro-command-no-match]")!;
      await expect.poll(() => note.offsetHeight).toBeGreaterThan(200);
      await expect.poll(() => parseFloat(listbox().style.maxHeight)).toBeLessThanOrEqual(400 - note.offsetHeight);
      await expect.poll(() => sizes.length).toBeGreaterThan(0);
      expect(sizes, "the note filled the box before its cut size was reported").not.toContain(first);
    } finally {
      written.disconnect();
      reported.disconnect();
      style.remove();
    }
  });

  it("gives the list its room back when what is beside it goes in the same frame as the list's cut", async () => {
    await page.viewport(1280, 900);
    const style = document.createElement("style");
    style.textContent = "[data-ouro-command-list] { height: auto !important; max-height: 400px; } [data-ouro-command-list] > [role=listbox] { height: auto !important; }";
    document.head.append(style);
    const block = document.createElement("div");
    block.style.height = "200px";
    const cuts: number[] = [];
    // The cut's own write is heard before the browser reports the size it gave the box, so both changes come in one report.
    const written = new MutationObserver(() => {
      const cut = parseFloat(listbox().style.maxHeight);
      cuts.push(cut);
      if (cut <= 200) block.remove();
    });
    try {
      await show(40, true);
      const box = listbox();
      await expect.poll(() => parseFloat(box.style.maxHeight)).toBeGreaterThan(200);
      written.observe(box, { attributeFilter: ["style"] });
      box.parentElement!.querySelector("[data-ouro-command-no-match]")!.append(block);
      await expect.poll(() => cuts.some((cut) => cut <= 200)).toBe(true);
      await expect.poll(() => parseFloat(box.style.maxHeight)).toBeGreaterThan(200);
    } finally {
      written.disconnect();
      style.remove();
    }
  });

  it("fits a window resize after the page has laid out, not inside the listener", async () => {
    await page.viewport(1280, 520);
    await show(40, true);
    const box = listbox();
    await expect.poll(() => box.style.maxHeight).not.toBe("");
    const boxStyle = box.parentElement!;
    const original = window.getComputedStyle;
    let reads = 0;
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
      if (element === boxStyle) reads++;
      return original(element, pseudo);
    });
    window.dispatchEvent(new Event("resize"));
    window.dispatchEvent(new Event("resize"));
    expect(reads).toBe(0);
    await expect.poll(() => reads).toBeGreaterThan(0);
  });

  it("waits on one observer for any number of resizes before the page lays out", async () => {
    await page.viewport(1280, 520);
    await show(40, true);
    await expect.poll(() => listbox().style.maxHeight).not.toBe("");
    const Real = ResizeObserver;
    let made = 0;
    vi.stubGlobal(
      "ResizeObserver",
      class extends Real {
        constructor(callback: ResizeObserverCallback) {
          super(callback);
          made++;
        }
      },
    );
    window.dispatchEvent(new Event("resize"));
    window.dispatchEvent(new Event("resize"));
    window.dispatchEvent(new Event("resize"));
    vi.unstubAllGlobals();
    expect(made).toBe(1);
  });

  it("fits a window resize inside the listener where there is no ResizeObserver", async () => {
    await page.viewport(1280, 520);
    await show(40, true);
    const box = listbox();
    await expect.poll(() => box.style.maxHeight).not.toBe("");
    const original = window.getComputedStyle;
    let reads = 0;
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
      if (element === box.parentElement) reads++;
      return original(element, pseudo);
    });
    vi.stubGlobal("ResizeObserver", undefined);
    window.dispatchEvent(new Event("resize"));
    vi.unstubAllGlobals();
    expect(reads).toBe(1);
  });

  it("lets the list grow back to its content when the window gets taller", async () => {
    await page.viewport(1280, 520);
    await show(12, false);
    const box = listbox();
    await expect.poll(() => box.style.maxHeight).not.toBe("");
    const short = parseFloat(box.style.maxHeight);
    await page.viewport(1280, 1600);
    await expect.poll(() => parseFloat(box.style.maxHeight)).toBeGreaterThan(short);
  });

  it("holds the list's height while results are on their way, and lets it go once they arrive", async () => {
    await page.viewport(1280, 900);
    const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ label: `Place ${index}`, onSelect: () => {} }));
    const draw = (count: number, loading: boolean) => <Command title="Go to" open onOpenChange={() => {}} items={rows(count)} loading={loading} />;
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(draw(8, false)));
    const box = listbox();
    await expect.poll(() => box.offsetHeight).toBeGreaterThan(200);
    const before = box.offsetHeight;
    // The fit that records the height runs after the browser's next layout.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await act(async () => root.render(draw(3, true)));
    expect(box.offsetHeight, "the list does not draw shorter while loading").toBeGreaterThanOrEqual(before);
    await act(async () => root.render(draw(3, false)));
    await expect.poll(() => box.style.minHeight).toBe("");
    expect(box.offsetHeight).toBeLessThan(before);
  });

  it("holds the list's height from the start of loading, and shows the loading rows only after loadingDelay", async () => {
    await page.viewport(1280, 900);
    const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ label: `Place ${index}`, onSelect: () => {} }));
    const draw = (count: number, loading: boolean) => <Command title="Go to" open onOpenChange={() => {}} items={rows(count)} loading={loading} loadingDelay={300} />;
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(draw(8, false)));
    const box = listbox();
    await expect.poll(() => box.offsetHeight).toBeGreaterThan(200);
    const before = box.offsetHeight;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await act(async () => root.render(draw(3, true)));
      expect(box.offsetHeight, "held before the loading line shows").toBeGreaterThanOrEqual(before);
      expect(document.querySelector("[data-ouro-command-loading]"), "no loading line before loadingDelay").toBeNull();
      expect(box.querySelector("[data-ouro-command-loading-rows]")).toBeNull();
      await act(async () => void vi.advanceTimersByTime(299));
      expect(document.querySelector("[data-ouro-command-loading]"), "still hidden just before loadingDelay").toBeNull();
      await act(async () => void vi.advanceTimersByTime(1));
      expect(document.querySelector("[data-ouro-command-loading]")).not.toBeNull();
      expect(box.querySelector("[data-ouro-command-loading-rows]")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits out loadingDelay afresh each time loading starts, however long it was off before", async () => {
    await page.viewport(1280, 900);
    const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ label: `Place ${index}`, onSelect: () => {} }));
    const draw = (loading: boolean) => <Command title="Go to" open onOpenChange={() => {}} items={rows(3)} loading={loading} loadingDelay={100} />;
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const line = () => document.querySelector("[data-ouro-command-loading]");
    // Whether the loading line was drawn at all while loading started, even for a commit React then replaced.
    const drawnWhile = async (start: () => Promise<void>) => {
      let drawn = false;
      // The records, not the page: by the time the observer is called React may have taken the line away again.
      const watch = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof Element && (node.matches("[data-ouro-command-loading]") || node.querySelector("[data-ouro-command-loading]"))) drawn = true;
          }
        }
      });
      watch.observe(document.body, { childList: true, subtree: true });
      await start();
      watch.disconnect();
      return drawn || line() !== null;
    };
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await act(async () => root.render(draw(false)));
      await act(async () => void vi.advanceTimersByTime(250));
      expect(await drawnWhile(() => act(async () => root.render(draw(true)))), "no loading line at once after a long while not loading").toBe(false);
      await act(async () => void vi.advanceTimersByTime(100));
      expect(line()).not.toBeNull();
      await act(async () => root.render(draw(false)));
      expect(await drawnWhile(() => act(async () => root.render(draw(true)))), "no loading line at once when loading starts again").toBe(false);
      await act(async () => void vi.advanceTimersByTime(100));
      expect(line()).not.toBeNull();
      // A loading that ends before its delay leaves no timer behind to draw the line the next one starts with.
      await act(async () => root.render(draw(false)));
      await act(async () => root.render(draw(true)));
      await act(async () => root.render(draw(false)));
      await act(async () => void vi.advanceTimersByTime(250));
      expect(await drawnWhile(() => act(async () => root.render(draw(true)))), "no loading line at once after a loading cut short").toBe(false);
      await act(async () => void vi.advanceTimersByTime(100));
      expect(line()).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves the list to overflow, uncut, when the window is too short for even one whole row", async () => {
    await page.viewport(1280, 50);
    await show(12, false);
    const box = listbox();
    await expect.poll(() => box.scrollHeight > box.clientHeight).toBe(true);
    await expect.poll(() => edges().some((edge) => edge.getBoundingClientRect().height > box.clientHeight)).toBe(true);
    expect(box.style.maxHeight).toBe("");
  });

  it("reads no layout while a typed key commits, and fits the list once the browser has laid it out", async () => {
    await page.viewport(1280, 700);
    await show(40, true);
    const box = listbox();
    await expect.poll(() => box.style.maxHeight).not.toBe("");
    const keys = countKeyLayoutReads();
    try {
      await userEvent.type(page.getByRole("combobox"), "Place 39");
    } finally {
      keys.restore();
    }
    expect(keys.reads, "what Ouro's code read for the keys").toEqual([]);
    // One row matches, so the list is no longer cut: fitted after the browser laid out what the last key drew.
    await expect.poll(() => edges().length).toBe(2);
    await expect.poll(() => box.style.maxHeight).toBe("");
  });

  it("ends the list on a whole row or heading at rest, never through one, at any height and with or without groups", async () => {
    for (const height of [520, 600, 700, 800]) {
      for (const grouped of [false, true]) {
        await page.viewport(1280, height);
        await show(40, grouped);
        await expect.poll(() => edges().length).toBeGreaterThan(0);
        const box = listbox();
        await expect.poll(() => box.scrollHeight > box.clientHeight).toBe(true);
        // At rest: cut once the browser has laid the rows out.
        await expect.poll(() => box.style.maxHeight).not.toBe("");
        const bottom = box.getBoundingClientRect().bottom - parseFloat(getComputedStyle(box).paddingBottom);
        const cut = edges().filter((edge) => {
          const rect = edge.getBoundingClientRect();
          return rect.top < bottom - 0.5 && rect.bottom > bottom + 0.5;
        });
        expect(cut, `${height}px, grouped ${grouped}`).toEqual([]);
        // The cut is flush with the last whole edge that fits: the next one would not have fitted.
        const top = box.getBoundingClientRect().top - box.scrollTop;
        const end = parseFloat(getComputedStyle(box).paddingBottom);
        const bottoms = edges().map((edge) => edge.getBoundingClientRect().bottom - top + end);
        expect(Math.max(...bottoms.filter((value) => value <= box.clientHeight + 0.5))).toBeCloseTo(box.clientHeight, 0);
        expect(Math.min(...bottoms.filter((value) => value > box.clientHeight + 0.5))).toBeGreaterThan(box.clientHeight);
        await act(async () => roots.splice(0).forEach((root) => root.unmount()));
        for (const node of mounted.splice(0)) node.remove();
      }
    }
  });

  it("ends the list on a whole row in layout terms when an ancestor is scaled, as under a dialog's entrance", async () => {
    await page.viewport(1280, 800);
    document.body.style.transform = "scale(0.96)";
    document.body.style.transformOrigin = "0 0";
    try {
      await show(40, false);
      const box = listbox();
      await expect.poll(() => box.style.maxHeight).not.toBe("");
      const scale = box.getBoundingClientRect().height / box.offsetHeight;
      expect(scale).toBeLessThan(0.99);
      const end = parseFloat(getComputedStyle(box).paddingBottom);
      const bottoms = edges().map((edge) => (edge.getBoundingClientRect().bottom - box.getBoundingClientRect().top) / scale + box.scrollTop + end);
      expect(Math.max(...bottoms.filter((value) => value <= box.clientHeight + 0.5))).toBeCloseTo(box.clientHeight, 0);
    } finally {
      document.body.style.transform = "";
      document.body.style.transformOrigin = "";
    }
  });

  // Under border-box the max-height holds the padding, so the room is 300 - 8; under content-box it holds none of it, so the room is all 300.
  it.each([
    ["border-box", 8, 292],
    ["content-box", 100, 300],
  ])("keeps a %s auto-height box's room from its CSS max-height as results change, cut to whole pixels", async (sizing, padding, roomy) => {
    await page.viewport(1280, 900);
    // An app that lets the palette be as tall as what it holds: the box follows its content up to a max-height.
    const style = document.createElement("style");
    style.textContent = `[data-ouro-command-list] { height: auto !important; max-height: 300px; padding-bottom: ${padding}px; box-sizing: ${sizing} !important; } [data-ouro-command-list] > [role=listbox] { height: auto !important; }`;
    document.head.append(style);
    const rows = Array.from({ length: 40 }, (_, index) => ({ label: `Place ${index}`, onSelect: () => {} }));
    const tall = document.createElement("style");
    tall.textContent = "[data-ouro-command-value] { height: 110px !important; }";
    const showItems = (items: typeof rows) =>
      act(async () => roots[roots.length - 1]!.render(<Command title="Go to" open onOpenChange={() => {}} items={items} />));
    try {
      await render(<Command title="Go to" open onOpenChange={() => {}} items={rows} />);
      const box = listbox();
      await expect.poll(() => box.style.maxHeight).not.toBe("");
      const first = parseFloat(box.style.maxHeight);
      expect(Number.isInteger(first)).toBe(true);
      expect(first).toBeLessThanOrEqual(roomy);
      expect(first).toBeGreaterThan(roomy - 60);
      // Taller rows put the last whole edge higher, so this cut is shorter, and the box shrinks to it.
      document.head.append(tall);
      await showItems(rows.map((row) => ({ ...row, label: `Tall ${row.label}` })));
      await expect.poll(() => parseFloat(box.style.maxHeight)).toBeLessThan(first);
      expect(Number.isInteger(parseFloat(box.style.maxHeight))).toBe(true);
      tall.remove();
      // The plain rows again get the room the box's max-height allows, not the shorter cut the box last held.
      await showItems(rows);
      await expect.poll(() => parseFloat(box.style.maxHeight)).toBe(first);
    } finally {
      style.remove();
      tall.remove();
    }
  });

  it("never ends the list on a group heading with none of its rows, at any height", async () => {
    const items = Array.from({ length: 20 }, (_, index) => ({
      label: `Group ${index}`,
      items: [0, 1].map((row) => ({ label: `Place ${index}.${row}`, onSelect: () => {} })),
    }));
    await page.viewport(1280, 800);
    await render(<Command title="Go to" open onOpenChange={() => {}} items={items} />);
    const box = listbox();
    await expect.poll(() => box.scrollHeight > box.clientHeight).toBe(true);
    for (let height = 300; height <= 800; height += 10) {
      await page.viewport(1280, height);
      // Every 10px, under the height of a heading, so no height where the list could end on one is skipped. The cut
      // follows the resize over as many frames as the observer needs to converge, so wait for the list to rest on a
      // row rather than for a count of frames.
      await expect
        .poll(() => {
          const bottom = box.getBoundingClientRect().bottom - parseFloat(getComputedStyle(box).paddingBottom);
          const whole = edges().filter((edge) => edge.getBoundingClientRect().bottom <= bottom + 0.5);
          return whole.at(-1)?.hasAttribute("data-ouro-command-group-label");
        }, { message: `${height}px` })
        .toBe(false);
    }
  });

  it("refits the cut when a heading grows after it, as when a font arrives", async () => {
    await page.viewport(1280, 600);
    await show(40, true);
    const box = listbox();
    await expect.poll(() => box.style.maxHeight).not.toBe("");
    const before = box.style.maxHeight;
    for (const heading of box.querySelectorAll<HTMLElement>("[data-ouro-command-group-label]")) heading.style.paddingBlock = "14px";
    await expect.poll(() => box.style.maxHeight).not.toBe(before);
    await expect
      .poll(() => {
        const bottom = box.getBoundingClientRect().bottom - parseFloat(getComputedStyle(box).paddingBottom);
        return edges().filter((edge) => {
          const rect = edge.getBoundingClientRect();
          return rect.top < bottom - 0.5 && rect.bottom > bottom + 0.5;
        }).length;
      })
      .toBe(0);
  });
});

describe("Command fit shortcuts", () => {
  const cut = { cut: "200px", winH: 800, boxWidth: 400 };

  it("skips a box report that only answers the cut just written, and fits anything else", () => {
    expect(shouldSkipSelfCutFit(true, cut, "200px", 800, 400)).toBe(true);
    expect(shouldSkipSelfCutFit(true, cut, "200px", 800, undefined)).toBe(true);
    expect(shouldSkipSelfCutFit(true, cut, "200px", 800, 400.4)).toBe(true);
    expect(shouldSkipSelfCutFit(false, cut, "200px", 800, 400)).toBe(false);
    expect(shouldSkipSelfCutFit(true, null, "200px", 800, 400)).toBe(false);
    expect(shouldSkipSelfCutFit(true, cut, "180px", 800, 400)).toBe(false);
    expect(shouldSkipSelfCutFit(true, cut, "200px", 700, 400)).toBe(false);
    expect(shouldSkipSelfCutFit(true, cut, "200px", 800, 401)).toBe(false);
    expect(shouldSkipSelfCutFit(true, cut, "200px", 800, 399)).toBe(false);
  });

  it("skips the overflow reads only for an uncut list with nothing beside it that sits well inside its room", () => {
    expect(shouldSkipSelfCutFit(true, { cut: "", winH: 900, boxWidth: 100 }, "", 900, 100.5)).toBe(false);
    expect(canSkipOverflowFit(100, "", 300, 400, false)).toBe(true);
    expect(canSkipOverflowFit(100, "90px", 300, 400, false)).toBe(false);
    expect(canSkipOverflowFit(100, "", 300, 400, true)).toBe(false);
    expect(canSkipOverflowFit(Number.NaN, "", 300, 400, false)).toBe(false);
    expect(canSkipOverflowFit(0, "", 300, 400, false)).toBe(false);
    expect(canSkipOverflowFit(undefined, "", 300, 400, false)).toBe(false);
    expect(canSkipOverflowFit(100, "", 300, Infinity, false)).toBe(true);
    expect(canSkipOverflowFit(100, "", Infinity, 400, false)).toBe(false);
    expect(canSkipOverflowFit(100, "", NaN, 400, false)).toBe(false);
    expect(canSkipOverflowFit(100, "", 300, 100, false)).toBe(false);
    expect(canSkipOverflowFit(100, "", 100.5, 400, false)).toBe(false);
    expect(canSkipOverflowFit(100, "", 101, 400, false)).toBe(false);
    expect(canSkipOverflowFit(100, "", 101.5, 400, false)).toBe(true);
    expect(canSkipOverflowFit(100, "", 300, 100.5, false)).toBe(false);
  });
});
