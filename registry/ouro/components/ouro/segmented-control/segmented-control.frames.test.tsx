import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands } from "vitest/browser";
import { SegmentedControl } from "@/registry/ouro/components/ouro/segmented-control/segmented-control";
import { springAt } from "@/registry/ouro/lib/ouro/spring";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

let root: Root;
let host: HTMLDivElement;
const pendingFrames = new Set<number>();

beforeEach(() => {
  // Advance the spring by displayed frames, not by runner stalls between them.
  const raf = window.requestAnimationFrame.bind(window);
  let time = 0;
  let last = -1;
  vi.spyOn(performance, "now").mockImplementation(() => time);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    const id = raf((timestamp) => {
      pendingFrames.delete(id);
      if (timestamp !== last) {
        time += 1000 / 60;
        last = timestamp;
      }
      callback(time);
    });
    pendingFrames.add(id);
    return id;
  });
});

afterEach(async () => {
  await act(() => root?.unmount());
  host?.remove();
  for (const id of pendingFrames) cancelAnimationFrame(id);
  pendingFrames.clear();
  root = undefined!;
  host = undefined!;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

const items = [
  { value: "places", label: "Places", icon: <svg width="16" height="16" />, count: 14 },
  { value: "people", label: "People nearby", icon: <svg width="16" height="16" />, count: 123 },
  { value: "dates", label: "Dates", icon: <svg width="16" height="16" /> },
];

async function mount(glass: boolean, dir: "ltr" | "rtl", fullWidth = false) {
  host = document.createElement("div");
  host.dir = dir;
  host.style.width = glass ? "360px" : "540px";
  document.body.append(host);
  root = createRoot(host);
  await act(() => root.render(<SegmentedControl label="Browse" hideLabel glass={glass} fullWidth={fullWidth} items={items} />));
  const group = host.querySelector<HTMLElement>('[role="radiogroup"]')!;
  const thumb = group.querySelector<HTMLElement>("[data-ouro-segment-thumb]")!;
  const segments = [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  const box = (element: Element) => {
    const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
    return { left, right, top, bottom, width, height };
  };
  const read = () => ({
    group: box(group),
    thumb: box(thumb),
    segments: segments.map(box),
    content: segments.map((segment) => [...segment.querySelectorAll<HTMLElement>("[data-slot]")].filter((child) =>
      !child.classList.contains("sr-only")).map(box)),
  });
  return { group, thumb, segments, read };
}

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

describe.each(["ltr", "rtl"] as const)("SegmentedControl coupled frames in %s", (dir) => {
  it.each([false, true])("keeps the capsule around its content and on one spring with glass=%s", async (glass) => {
    const { group, segments, read } = await mount(glass, dir);
    expect(group.hasAttribute("data-ouro-settling")).toBe(false);
    expect(Math.abs(read().thumb.left - read().segments[0]!.left)).toBeLessThan(1);
    const before = read();
    const samples = [before];
    let recording = true;
    const record = () => {
      samples.push(read());
      if (recording) requestAnimationFrame(record);
    };
    requestAnimationFrame(record);
    try {
      await act(() => segments[1]!.click());
      await expect.poll(() => {
        const now = read();
        return !group.hasAttribute("data-ouro-settling") &&
          group.getAnimations({ subtree: true }).length === 0 &&
          Math.abs(now.thumb.left - now.segments[1]!.left) < 1;
      }).toBe(true);
      const after = read();
      expect(samples.some((sample) => Math.abs(sample.thumb.left - before.thumb.left) > 1 &&
        Math.abs(sample.thumb.left - after.thumb.left) > 1)).toBe(true);
      for (const sample of samples) {
        for (const segment of sample.segments) {
          expect(segment.left).toBeGreaterThanOrEqual(sample.group.left - 1);
          expect(segment.right).toBeLessThanOrEqual(sample.group.right + 1);
        }
        for (const content of sample.content.flat()) {
          expect(content.left).toBeGreaterThanOrEqual(sample.group.left - 1);
          expect(content.right).toBeLessThanOrEqual(sample.group.right + 1);
        }
        // The capsule width and the selection's travel must describe the same frame.
        if (glass) {
          expect(Math.abs(after.group.width - before.group.width)).toBeGreaterThan(10);
          const progress = (sample.group.width - before.group.width) / (after.group.width - before.group.width);
          const expected = before.thumb.left + (after.thumb.left - before.thumb.left) * progress;
          expect(Math.abs(sample.thumb.left - expected)).toBeLessThan(2);
        }
      }
      for (let i = 0; i < 4; i++) {
        await frame();
        expect(read()).toEqual(after);
      }
      const checked = segments[1]!;
      for (const child of checked.querySelectorAll<HTMLElement>("[data-slot]")) {
        const box = child.getBoundingClientRect();
        expect(box.left).toBeGreaterThanOrEqual(after.group.left);
        expect(box.right).toBeLessThanOrEqual(after.group.right);
        expect(child.scrollWidth).toBeLessThanOrEqual(child.clientWidth + 1);
      }
    } finally {
      recording = false;
    }
  });

  it("cancels a moving spring on keyboard selection, including a key that keeps the value", async () => {
    const { group, segments, read } = await mount(true, dir);
    await act(() => segments[1]!.click());
    await frame();
    await act(() => {
      segments[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    });
    expect(segments[0]!.getAttribute("aria-checked")).toBe("true");
    const immediate = read();
    expect(Math.abs(immediate.thumb.left - immediate.segments[0]!.left)).toBeLessThan(1);
    expect(group.hasAttribute("data-ouro-settling")).toBe(false);
    await frame();
    expect(read()).toEqual(immediate);
  });

  it("redirects an interrupted selection and releases sizing at rest for responsive layout", async () => {
    const { group, segments, read } = await mount(true, dir, true);
    await act(() => segments[1]!.click());
    for (let i = 0; i < 3; i++) await frame();
    const interrupted = read();
    await act(() => segments[2]!.click());
    expect(Math.abs(read().thumb.left - interrupted.thumb.left)).toBeLessThan(1);
    expect(Math.abs(read().thumb.width - interrupted.thumb.width)).toBeLessThan(1);
    expect(Math.abs(read().group.width - interrupted.group.width)).toBeLessThan(1);
    expect(group.hasAttribute("data-ouro-settling")).toBe(true);
    let lastMoving = read();
    for (let i = 0; i < 600 && group.hasAttribute("data-ouro-settling"); i++) {
      await frame();
      if (group.hasAttribute("data-ouro-settling")) lastMoving = read();
    }
    expect(group.hasAttribute("data-ouro-settling")).toBe(false);
    await expect.poll(() => Math.abs(read().thumb.left - read().segments[2]!.left)).toBeLessThan(1);
    expect(Math.abs(read().thumb.width - read().segments[2]!.width)).toBeLessThan(1);
    expect(Math.abs(lastMoving.thumb.left - read().thumb.left)).toBeLessThan(1);
    expect(Math.abs(lastMoving.thumb.width - read().thumb.width)).toBeLessThan(1);
    host.style.width = "420px";
    await frame();
    expect(Math.round(read().group.width)).toBe(420);
    expect(Math.abs(read().thumb.left - read().segments[2]!.left)).toBeLessThan(1);
  });

  it("commits geometry immediately with reduced motion", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const { group, segments, read } = await mount(true, dir);
    await act(() => segments[1]!.click());
    expect(group.hasAttribute("data-ouro-settling")).toBe(false);
    expect(Math.abs(read().thumb.left - read().segments[1]!.left)).toBeLessThan(1);
    expect(group.getAnimations({ subtree: true })).toHaveLength(0);
    const immediate = read();
    for (let i = 0; i < 4; i++) {
      await frame();
      expect(read()).toEqual(immediate);
    }
  });
});

it("starts from the group's edge even when the control is offset on the page", async () => {
  const { group, segments, read } = await mount(true, "ltr");
  host.style.marginInlineStart = "100px";
  await frame();
  const before = read();
  expect(before.group.left).toBeGreaterThanOrEqual(100);
  await act(() => segments[1]!.click());
  expect(Math.abs(read().thumb.left - before.thumb.left)).toBeLessThan(1);
  await expect.poll(() => group.hasAttribute("data-ouro-settling")).toBe(false);
  expect(Math.abs(read().thumb.left - read().segments[1]!.left)).toBeLessThan(1);
});

it("uses the duration token in seconds or milliseconds, falling back for zero", async () => {
  async function progress(duration: string) {
    const { group, segments, read } = await mount(true, "ltr");
    group.style.setProperty("--ouro-duration-base", duration);
    await act(() => segments[1]!.click());
    for (let i = 0; i < 3; i++) await frame();
    let frames = 3;
    while (group.hasAttribute("data-ouro-settling") && frames < 600) {
      await frame();
      frames++;
    }
    expect(group.hasAttribute("data-ouro-settling")).toBe(false);
    expect(Math.abs(read().thumb.left - read().segments[1]!.left)).toBeLessThan(1);
    await act(() => root.unmount());
    host.remove();
    return frames;
  }
  const milliseconds = await progress("200ms");
  const seconds = await progress("0.2s");
  const fallback = await progress("0s");
  const slow = await progress("1s");
  expect(milliseconds).toBeGreaterThan(3);
  expect(Math.abs(seconds - milliseconds)).toBeLessThanOrEqual(2);
  expect(Math.abs(fallback - milliseconds)).toBeLessThanOrEqual(2);
  expect(slow).toBeGreaterThan(milliseconds * 2);
});

it("stops a spring and releases its inline geometry when the container resizes", async () => {
  const { group, thumb, segments, read } = await mount(true, "ltr", true);
  await frame();
  await act(() => segments[1]!.click());
  expect(group.hasAttribute("data-ouro-settling")).toBe(true);
  host.style.width = "420px";
  await expect.poll(() => group.hasAttribute("data-ouro-settling")).toBe(false);
  expect(group.style.gridTemplateColumns).toBe("");
  expect(thumb.style.insetInlineStart).toBe("");
  expect(thumb.style.insetInlineEnd).toBe("");
  expect(thumb.style.width).toBe("");
  expect(Math.abs(read().thumb.left - read().segments[1]!.left)).toBeLessThan(1);
});

it("disconnects the observer and listeners and stops a spring on unmount", async () => {
  const disconnect = vi.spyOn(ResizeObserver.prototype, "disconnect");
  const { group, segments } = await mount(true, "ltr");
  await act(() => segments[1]!.click());
  expect(group.hasAttribute("data-ouro-settling")).toBe(true);
  const remove = vi.spyOn(group, "removeEventListener");
  disconnect.mockClear();
  await act(() => root.unmount());
  expect(group.hasAttribute("data-ouro-settling")).toBe(false);
  expect(disconnect).toHaveBeenCalled();
  expect(remove).toHaveBeenCalledWith("keydown", expect.any(Function), true);
  expect(remove).toHaveBeenCalledWith("click", expect.any(Function), true);
});

it("keeps a selection moving through the first root measurement and a group-only observation", async () => {
  const observers: { callback: ResizeObserverCallback; targets: Element[] }[] = [];
  vi.stubGlobal("ResizeObserver", class {
    private entry: { callback: ResizeObserverCallback; targets: Element[] };
    constructor(callback: ResizeObserverCallback) {
      this.entry = { callback, targets: [] };
      observers.push(this.entry);
    }
    observe(target: Element) { this.entry.targets.push(target); }
    disconnect() {}
  });
  host = document.createElement("div");
  host.style.width = "360px";
  document.body.append(host);
  root = createRoot(host);
  const render = (value: string) => root.render(
    <SegmentedControl label="Browse" hideLabel glass value={value} onValueChange={() => {}} items={items} />,
  );
  await act(() => render("places"));
  const group = host.querySelector<HTMLElement>('[role="radiogroup"]')!;
  const control = group.closest<HTMLElement>('[data-ouro="segmented-control"]')!;
  const thumb = group.querySelector<HTMLElement>("[data-ouro-segment-thumb]")!;
  const segments = [...group.querySelectorAll<HTMLElement>('[role="radio"]')];
  const notify = (target: Element, width: number) => {
    const observer = observers.findLast((entry) => entry.targets.includes(group) && entry.targets.includes(control))!;
    observer.callback([{ target, contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver);
  };
  const firstObserver = observers.findLast((entry) => entry.targets.includes(group) && entry.targets.includes(control))!;
  await document.fonts.ready;
  await frame();
  expect(segments[0]!.getAttribute("aria-checked")).toBe("true");
  let start!: DOMRect;
  await act(() => {
    notify(group, group.clientWidth);
    start = thumb.getBoundingClientRect();
    flushSync(() => render("people"));
    expect(group.hasAttribute("data-ouro-settling")).toBe(true);
    expect(Math.abs(thumb.getBoundingClientRect().left - start.left)).toBeLessThan(1);
  });
  for (let i = 0; i < 3; i++) await frame();
  const middle = thumb.getBoundingClientRect();
  expect(middle.left).toBeGreaterThan(start.left + 1);
  expect(middle.width).toBeGreaterThan(start.width + 1);
  await act(() => notify(control, control.clientWidth));
  expect(group.hasAttribute("data-ouro-settling")).toBe(true);
  await act(() => notify(group, group.clientWidth));
  expect(group.hasAttribute("data-ouro-settling")).toBe(true);
  await act(() => firstObserver.callback(
    [{ target: group, contentRect: { width: group.clientWidth } } as unknown as ResizeObserverEntry], {} as ResizeObserver,
  ));
  await act(() => render("places"));
  expect(group.hasAttribute("data-ouro-settling")).toBe(true);
  await act(() => render("people"));
  await expect.poll(() => group.hasAttribute("data-ouro-settling")).toBe(false);
  const end = thumb.getBoundingClientRect();
  const selected = segments[1]!.getBoundingClientRect();
  expect(segments[1]!.getAttribute("aria-checked")).toBe("true");
  expect(Math.abs(end.left - selected.left)).toBeLessThan(1);
  expect(Math.abs(end.width - selected.width)).toBeLessThan(1);
  expect(Math.abs(end.width - start.width)).toBeGreaterThan(10);
  await act(() => render("places"));
  expect(group.hasAttribute("data-ouro-settling")).toBe(true);
  host.style.width = "420px";
  await act(() => notify(control, control.clientWidth));
  expect(group.hasAttribute("data-ouro-settling")).toBe(false);
  expect(group.style.gridTemplateColumns).toBe("");
  expect(Math.abs(thumb.getBoundingClientRect().left - segments[0]!.getBoundingClientRect().left)).toBeLessThan(1);
});

it("stops a moving selection when a key leaves its checked value unchanged", async () => {
  const { group, segments, read } = await mount(true, "ltr");
  await act(() => segments[1]!.click());
  expect(group.hasAttribute("data-ouro-settling")).toBe(true);
  let movingAtTarget = true;
  segments[1]!.addEventListener("keydown", () => { movingAtTarget = group.hasAttribute("data-ouro-settling"); }, { once: true });
  await act(() => segments[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true })));
  expect(movingAtTarget).toBe(false);
  expect(segments[1]!.getAttribute("aria-checked")).toBe("true");
  expect(group.hasAttribute("data-ouro-settling")).toBe(false);
  expect(Math.abs(read().thumb.left - read().segments[1]!.left)).toBeLessThan(1);
});

it("captures the checked segment before a click changes the surrounding layout", async () => {
  const { group, segments, read } = await mount(true, "ltr");
  await frame();
  const before = read();
  segments[1]!.addEventListener("click", () => { group.style.paddingInlineStart = "24px"; }, { once: true });
  await act(() => segments[1]!.click());
  expect(group.hasAttribute("data-ouro-settling")).toBe(true);
  expect(Math.abs(read().thumb.left - before.thumb.left)).toBeLessThan(1);
});

it("does not animate a selection that has no checked segment", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const { group, segments } = await mount(true, "ltr");
  await frame();
  expect(segments[0]!.getAttribute("aria-checked")).toBe("true");
  await act(() => segments[0]!.click());
  await act(() => root.render(
    <SegmentedControl label="Browse" hideLabel glass value="missing" onValueChange={() => {}} items={items} />,
  ));
  expect(warn).toHaveBeenCalledWith(
    '[ouro-ui] SegmentedControl: value="missing" matches no item. Fix: <SegmentedControl value="places">.',
  );
  expect(segments.every((segment) => segment.getAttribute("aria-checked") === "false")).toBe(true);
  expect(group.hasAttribute("data-ouro-settling")).toBe(false);
  expect(group.style.gridTemplateColumns).toBe("");
});

it("does not animate an unchanged selection or a selection after segments are added", async () => {
  const { group, segments } = await mount(true, "ltr");
  await act(() => segments[0]!.click());
  await act(() => root.render(
    <SegmentedControl label="Browse" hideLabel glass value="places" onValueChange={() => {}} items={items} />,
  ));
  expect(group.hasAttribute("data-ouro-settling")).toBe(false);
  expect(segments[0]!.getAttribute("aria-checked")).toBe("true");
  const expanded = [...items, { value: "events", label: "Events" }];
  await act(() => root.render(
    <SegmentedControl label="Browse" hideLabel glass value="people" onValueChange={() => {}} items={expanded} />,
  ));
  expect(group.querySelectorAll('[role="radio"]')).toHaveLength(4);
  expect(segments[1]!.getAttribute("aria-checked")).toBe("true");
  expect(group.hasAttribute("data-ouro-settling")).toBe(false);
  expect(group.style.gridTemplateColumns).toBe("");
});

it.each([false, true])("settles a move from a checked middle segment using the actual geometry with glass=%s", async (glass) => {
  const { group, segments, read } = await mount(glass, "ltr");
  await act(() => segments[1]!.click());
  await expect.poll(() => group.hasAttribute("data-ouro-settling")).toBe(false);
  const before = read();
  expect(segments[1]!.getAttribute("aria-checked")).toBe("true");
  group.style.setProperty("--ouro-duration-base", "1s");
  const start = performance.now();
  await act(() => segments[2]!.click());
  for (let i = 0; i < 600 && group.hasAttribute("data-ouro-settling"); i++) await frame();
  expect(group.hasAttribute("data-ouro-settling")).toBe(false);
  const elapsed = performance.now() - start;
  const after = read();
  expect(Math.abs(after.thumb.left - after.segments[2]!.left)).toBeLessThan(1);
  expect(Math.abs(after.thumb.width - after.segments[2]!.width)).toBeLessThan(1);
  const distance = Math.max(
    1,
    Math.abs((after.thumb.left - after.group.left) - (before.thumb.left - before.group.left)),
    ...after.segments.map((segment, i) => Math.abs(segment.width - before.segments[i]!.width)),
  );
  const previous = springAt(0, distance, 0, elapsed - 1000 / 60, { response: 1 });
  const settled = springAt(0, distance, 0, elapsed, { response: 1 });
  expect(Math.abs(previous.value - distance) >= 0.5 || Math.abs(previous.velocity) >= 0.01).toBe(true);
  expect(Math.abs(settled.value - distance)).toBeLessThan(0.5);
  expect(Math.abs(settled.velocity)).toBeLessThan(0.01);
});
