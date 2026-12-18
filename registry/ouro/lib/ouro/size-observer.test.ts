import { afterEach, describe, expect, it, vi } from "vitest";
import { observeSize } from "@/registry/ouro/lib/ouro/size-observer";

let mounted: Element[] = [];
const stops: Array<() => void> = [];

function mount(resizing: boolean) {
  const group = document.createElement("div");
  if (resizing) group.setAttribute("data-ouro-resizing", "");
  const box = document.createElement("div");
  box.style.cssText = "width:100px;height:40px";
  group.append(box);
  document.body.append(group);
  mounted.push(group);
  return { group, box };
}

const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
const watch = (targets: Element | Element[], callback: (entries: ResizeObserverEntry[]) => void) => {
  const stop = observeSize(targets, callback);
  stops.push(stop);
  return stop;
};

afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  for (const node of mounted) node.remove();
  mounted = [];
});

describe("observeSize", () => {
  it("runs on the first notification and on each later size change", async () => {
    const { box } = mount(false);
    const callback = vi.fn();
    watch(box, callback);
    await expect.poll(() => callback.mock.calls.length).toBe(1);
    box.style.width = "120px";
    await expect.poll(() => callback.mock.calls.length).toBe(2);
  });

  it("holds every change while a Resizable around it is being dragged, then runs once when the drag ends", async () => {
    const { group, box } = mount(true);
    const callback = vi.fn();
    watch(box, callback);
    await frame();
    for (const width of [110, 120, 130]) {
      box.style.width = `${width}px`;
      await frame();
    }
    expect(callback).not.toHaveBeenCalled();
    group.removeAttribute("data-ouro-resizing");
    await expect.poll(() => callback.mock.calls.length).toBe(1);
    await frame();
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("hands the callback the latest entry of each target it held", async () => {
    const { group, box } = mount(true);
    const second = document.createElement("div");
    second.style.cssText = "width:60px;height:20px";
    group.append(second);
    const sizes: number[][] = [];
    watch([box, second], (entries) => void sizes.push(entries.map((entry) => Math.round(entry.contentRect.width)).sort((a, b) => a - b)));
    await frame();
    box.style.width = "110px";
    await frame();
    box.style.width = "140px";
    await frame();
    // Both targets change in each of two notifications: only the later pair is handed over.
    box.style.width = "150px";
    second.style.width = "70px";
    await frame();
    box.style.width = "160px";
    second.style.width = "80px";
    await frame();
    group.removeAttribute("data-ouro-resizing");
    await expect.poll(() => sizes.length).toBe(1);
    expect(sizes[0]).toEqual([80, 160]);
  });

  it("replaces both held entries when two targets change together", async () => {
    const { group, box } = mount(true);
    const second = document.createElement("div");
    second.style.cssText = "width:60px;height:20px";
    group.append(second);
    const sizes: number[][] = [];
    watch([box, second], (entries) => void sizes.push(entries.map((entry) => Math.round(entry.contentRect.width)).sort((a, b) => a - b)));
    await frame();
    box.style.width = "110px";
    second.style.width = "70px";
    await frame();
    group.removeAttribute("data-ouro-resizing");
    await expect.poll(() => sizes.length).toBe(1);
    expect(sizes[0]).toEqual([70, 110]);
  });

  it("keeps a held entry of one target when only another target changes later", async () => {
    const { group, box } = mount(true);
    const second = document.createElement("div");
    second.style.cssText = "width:60px;height:20px";
    group.append(second);
    const sizes: number[][] = [];
    watch([box, second], (entries) => void sizes.push(entries.map((entry) => Math.round(entry.contentRect.width)).sort((a, b) => a - b)));
    await frame();
    box.style.width = "110px";
    await frame();
    second.style.width = "70px";
    await frame();
    box.style.width = "140px";
    await frame();
    group.removeAttribute("data-ouro-resizing");
    await expect.poll(() => sizes.length).toBe(1);
    expect(sizes[0]).toEqual([70, 140]);
  });

  it("stops cleanly when called twice", () => {
    const { box } = mount(false);
    const stop = observeSize(box, () => {});
    stop();
    expect(() => stop()).not.toThrow();
  });

  it("holds when any of several targets sits in a drag", async () => {
    const dragged = mount(true);
    const still = mount(false);
    const callback = vi.fn();
    watch([still.box, dragged.box], callback);
    await frame();
    expect(callback).not.toHaveBeenCalled();
    dragged.group.removeAttribute("data-ouro-resizing");
    await expect.poll(() => callback.mock.calls.length).toBe(1);
  });

  it("does not run at the end of a drag that changed nothing", async () => {
    const { group, box } = mount(false);
    const callback = vi.fn();
    watch(box, callback);
    await expect.poll(() => callback.mock.calls.length).toBe(1);
    group.setAttribute("data-ouro-resizing", "");
    await frame();
    group.removeAttribute("data-ouro-resizing");
    await frame();
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("stays held while another drag around it goes on", async () => {
    const { group, box } = mount(true);
    const outer = document.createElement("section");
    outer.setAttribute("data-ouro-resizing", "");
    group.replaceWith(outer);
    outer.append(group);
    const callback = vi.fn();
    watch(box, callback);
    await frame();
    group.removeAttribute("data-ouro-resizing");
    await frame();
    expect(callback).not.toHaveBeenCalled();
    outer.removeAttribute("data-ouro-resizing");
    await expect.poll(() => callback.mock.calls.length).toBe(1);
  });

  it("runs nothing once stopped, and watches for drags again after the last one stops", async () => {
    const { group, box } = mount(true);
    const callback = vi.fn();
    const stop = watch(box, callback);
    await frame();
    stop();
    group.removeAttribute("data-ouro-resizing");
    box.style.width = "150px";
    await frame();
    expect(callback).not.toHaveBeenCalled();

    const next = mount(true);
    const later = vi.fn();
    watch(next.box, later);
    await frame();
    next.group.removeAttribute("data-ouro-resizing");
    await expect.poll(() => later.mock.calls.length).toBe(1);
  });

  it("stops watching the page for drags once the last observer stops", () => {
    const disconnect = vi.spyOn(MutationObserver.prototype, "disconnect");
    const { box } = mount(false);
    const one = observeSize(box, () => {});
    const two = observeSize(box, () => {});
    disconnect.mockClear();
    one();
    expect(disconnect.mock.instances.filter((i) => i instanceof MutationObserver)).toHaveLength(0);
    two();
    expect(disconnect.mock.instances.filter((i) => i instanceof MutationObserver)).toHaveLength(1);
    disconnect.mockRestore();
  });

  it("keeps the latest entry of many targets across a burst of reports and delivers once", async () => {
    const { group } = mount(true);
    const boxes = Array.from({ length: 30 }, () => {
      const box = document.createElement("div");
      box.style.cssText = "width:10px;height:10px";
      group.append(box);
      return box;
    });
    const delivered: ResizeObserverEntry[][] = [];
    watch(boxes, (entries) => void delivered.push(entries));
    await frame();
    for (const width of [20, 30, 40]) {
      for (const box of boxes) box.style.width = `${width}px`;
      await frame();
    }
    group.removeAttribute("data-ouro-resizing");
    await expect.poll(() => delivered.length).toBe(1);
    await frame();
    expect(delivered).toHaveLength(1);
    const first = delivered[0] ?? [];
    expect(first).toHaveLength(boxes.length);
    expect(new Set(first.map((entry) => entry.target)).size).toBe(boxes.length);
    expect(first.every((entry) => Math.round(entry.contentRect.width) === 40)).toBe(true);
  });

  it("delivers a held report once: a later drag that ends without a resize delivers nothing", async () => {
    const { group, box } = mount(true);
    const callback = vi.fn();
    watch(box, callback);
    await frame();
    box.style.width = "150px";
    await frame();
    group.removeAttribute("data-ouro-resizing");
    await expect.poll(() => callback.mock.calls.length).toBe(1);
    group.setAttribute("data-ouro-resizing", "");
    await frame();
    group.removeAttribute("data-ouro-resizing");
    await frame();
    await frame();
    expect(callback).toHaveBeenCalledTimes(1);
  });
});
