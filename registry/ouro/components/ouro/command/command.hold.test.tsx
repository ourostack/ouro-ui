import { useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Command, type CommandEntry } from "@/registry/ouro/components/ouro/command/command";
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
  return root;
}

const popup = () => document.querySelector<HTMLElement>("[data-ouro-presentation]");

/** Every ResizeObserver the page makes, with the element it watches; a muted one reports only when a test says so. */
type Watcher = { target: Element | null; report: ResizeObserverCallback; disconnects: number; muted: boolean };
const watchers: Watcher[] = [];
let muteNew = false;
const RealObserver = globalThis.ResizeObserver;

class SpyObserver extends RealObserver {
  info: Watcher;
  constructor(callback: ResizeObserverCallback) {
    const info: Watcher = { target: null, report: callback, disconnects: 0, muted: muteNew };
    super((entries, observer) => {
      if (!info.muted) callback(entries, observer);
    });
    this.info = info;
    watchers.push(info);
  }
  override observe(target: Element, options?: ResizeObserverOptions) {
    this.info.target ??= target;
    super.observe(target, options);
  }
  override disconnect() {
    this.info.disconnects += 1;
    super.disconnect();
  }
}

/** The observer that holds the open palette's width. */
let mark = 0;
const holder = () => watchers.slice(mark).find((watcher) => watcher.target === popup());
const report = (inlineSize: number | undefined, found = holder()!) =>
  act(async () => void found.report(inlineSize === undefined ? [{} as ResizeObserverEntry] : [{ borderBoxSize: [{ inlineSize, blockSize: 10 }] } as unknown as ResizeObserverEntry], {} as ResizeObserver));

const items: CommandEntry[] = [{ label: "New recipe", onSelect: () => {} }];

function Palette({ initial = false }: { initial?: boolean }) {
  const [open, setOpen] = useState(initial);
  return (
    <>
      <button type="button" data-test-harness data-testid="toggle" onClick={() => setOpen(!open)}>
        toggle
      </button>
      <Command title="Command palette" keepMounted items={items} open={open} onOpenChange={setOpen} />
    </>
  );
}
const toggle = async () => {
  mark = watchers.length;
  await act(async () => document.querySelector<HTMLElement>('[data-testid="toggle"]')!.click());
};

beforeEach(async () => {
  await page.viewport(1280, 800);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  globalThis.ResizeObserver = SpyObserver;
});
afterEach(async () => {
  globalThis.ResizeObserver = RealObserver;
  muteNew = false;
  watchers.length = 0;
  mark = 0;
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted.splice(0)) node.remove();
});

describe("Command kept mounted: the width an opening holds", () => {
  it("holds the width the opened palette draws at, and gives it up once closed", async () => {
    await render(<Palette />);
    await expect.poll(popup).not.toBeNull();
    expect(popup()!.style.width).toBe("");
    await toggle();
    await expect.poll(() => popup()!.style.width).toMatch(/^min\(100%, \d+(\.\d+)?px\)$/);
    expect(parseFloat(popup()!.style.width.slice("min(100%, ".length))).toBeCloseTo(popup()!.offsetWidth, 0);
    await toggle();
    await expect.poll(() => popup()!.style.width).toBe("");
  });

  it("stops watching once it has held the width", async () => {
    await render(<Palette />);
    await expect.poll(popup).not.toBeNull();
    await toggle();
    await expect.poll(() => holder()?.disconnects ?? 0).toBeGreaterThan(0);
  });

  it("holds nothing for a palette that is not open, and drops a stale width as it opens again", async () => {
    muteNew = true;
    await render(<Palette />);
    await expect.poll(popup).not.toBeNull();
    mark = watchers.length;
    expect(holder()).toBeUndefined();
    // Leave a stale width on the already-closed popup before opening, rather than closing right before reopening,
    // so Base UI's onOpenChangeComplete cannot clear it via emptyOnceClosed ahead of the opening layout effect.
    popup()!.style.width = "123px";
    await toggle();
    await expect.poll(() => holder()).toBeDefined();
    expect(popup()!.style.width).toBe("");
  });

  it("stops watching a palette that closes before its width was measured", async () => {
    muteNew = true;
    await render(<Palette />);
    await expect.poll(popup).not.toBeNull();
    await toggle();
    await expect.poll(() => holder()).toBeDefined();
    const found = holder()!;
    expect(found.disconnects).toBe(0);
    await toggle();
    expect(found.disconnects).toBe(1);
  });

  it("skips a report of no width, and measures one with no border box from the element", async () => {
    muteNew = true;
    await render(<Palette />);
    await expect.poll(popup).not.toBeNull();
    await toggle();
    await expect.poll(() => holder()).toBeDefined();
    await report(0);
    expect(popup()!.style.width).toBe("");
    expect(holder()!.disconnects).toBe(0);
    await report(undefined);
    expect(popup()!.style.width).toBe(`min(100%, ${popup()!.offsetWidth}px)`);
    expect(holder()!.disconnects).toBe(1);
    const found = holder()!;
    await act(async () => void found.report([], {} as ResizeObserver));
    await act(async () => void found.report([{ borderBoxSize: [] } as unknown as ResizeObserverEntry], {} as ResizeObserver));
    expect(popup()!.style.width).toBe(`min(100%, ${popup()!.offsetWidth}px)`);
    await report(popup()!.offsetWidth);
    expect(popup()!.style.width).toBe(`min(100%, ${popup()!.offsetWidth}px)`);
    await report(321);
    expect(popup()!.style.width).toBe("min(100%, 321px)");
  });

  it("stops watching when the palette is unmounted", async () => {
    muteNew = true;
    const root = await render(<Palette initial />);
    await expect.poll(() => holder()).toBeDefined();
    const found = holder()!;
    await act(async () => root.unmount());
    roots.splice(roots.indexOf(root), 1);
    expect(found.disconnects).toBeGreaterThan(0);
  });
});

describe("Command rows", () => {
  it("runs the select handler of the latest render, not the one a row was drawn with", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const root = await render(<Command title="Command palette" open onOpenChange={() => {}} items={[{ label: "New recipe", onSelect: first }]} />);
    await expect.poll(() => document.querySelector('[role="option"]')).not.toBeNull();
    await act(async () => root.render(<Command title="Command palette" open onOpenChange={() => {}} items={[{ label: "New recipe", onSelect: second }]} />));
    await userEvent.click(document.querySelector<HTMLElement>('[role="option"]')!);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
