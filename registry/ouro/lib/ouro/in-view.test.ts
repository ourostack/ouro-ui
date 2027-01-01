import { afterEach, describe, expect, it, vi } from "vitest";
import { whenInView } from "@/registry/ouro/lib/ouro/in-view";

afterEach(() => vi.unstubAllGlobals());

/** Waits on an element with an observer the test speaks for. */
function wait() {
  let report!: IntersectionObserverCallback;
  let options!: IntersectionObserverInit;
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe = observe;
      disconnect = disconnect;
      constructor(callback: IntersectionObserverCallback, given: IntersectionObserverInit) {
        report = callback;
        options = given;
      }
    },
  );
  const element = document.createElement("p");
  const seen = vi.fn();
  const stop = whenInView(element, seen);
  /** What the observer says: how much of the element is on the screen, how tall that part is, and the screen's height. */
  const say = (...changes: [ratio: number, height: number, screen: number | null][]) =>
    report(
      changes.map(([intersectionRatio, height, screen]) => ({ intersectionRatio, intersectionRect: { height }, boundingClientRect: { height: intersectionRatio > 0 ? height / intersectionRatio : 0 }, rootBounds: screen === null ? null : { height: screen } }) as IntersectionObserverEntry),
      undefined as unknown as IntersectionObserver,
    );
  return { element, seen, stop, say, observe, disconnect, options };
}

describe("whenInView", () => {
  it("waits until half of the element is on the screen, then says so and stops looking", () => {
    const { element, seen, say, observe, disconnect } = wait();
    expect(observe.mock.calls).toEqual([[element]]);
    say([0, 0, 800]);
    say([0.45, 90, 800]);
    expect(seen).not.toHaveBeenCalled();
    expect(disconnect).not.toHaveBeenCalled();
    say([0.5, 100, 800]);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it("goes by the latest when several changes come at once", () => {
    const { seen, say } = wait();
    say([1, 100, 800], [0, 0, 800]);
    expect(seen).not.toHaveBeenCalled();
    say([0, 0, 800], [1, 100, 800]);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("counts an element much taller than the screen once it takes up half of it", () => {
    const { seen, say } = wait();
    say([0.1, 399, 800]);
    expect(seen).not.toHaveBeenCalled();
    say([0.1, 400, 800]);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("disconnects the original observer when replacing its threshold, and the replacement when stopped", () => {
    const { say, stop, seen, disconnect } = wait();
    say([0.01, 240, 800]);
    expect(disconnect).toHaveBeenCalledTimes(1);
    stop();
    expect(disconnect).toHaveBeenCalledTimes(2);
    expect(seen).not.toHaveBeenCalled();
  });

  it("counts a thirty-screen element after incremental scrolling covers half the viewport", async () => {
    const host = document.createElement("div");
    const element = document.createElement("div");
    const height = window.innerHeight;
    host.style.paddingTop = `${height * 2}px`;
    element.style.height = `${height * 30}px`;
    host.append(element);
    document.body.append(host);
    const seen = vi.fn();
    const stop = whenInView(element, seen);
    const placed = () => new Promise<void>((resolve) => {
      new IntersectionObserver((_, observer) => {
        observer.disconnect();
        resolve();
      }).observe(element);
    });
    const { scrollX, scrollY } = window;
    try {
      await placed();
      const top = element.getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, top - height * 0.75);
      await placed();
      expect(seen).not.toHaveBeenCalled();
      window.scrollTo(0, top - height * 0.5 + 1);
      await expect.poll(() => seen.mock.calls.length).toBe(1);
    } finally {
      stop();
      host.remove();
      window.scrollTo(scrollX, scrollY);
    }
  });

  it("goes by the element alone in a frame that isn't told the screen's size", () => {
    const { seen, say } = wait();
    say([0.4, 4000, null]);
    expect(seen).not.toHaveBeenCalled();
    say([0.6, 6000, null]);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("stops looking when it's told to", () => {
    const { seen, stop, disconnect } = wait();
    stop();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(seen).not.toHaveBeenCalled();
  });

  it("says so at once in a browser that can't tell", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const seen = vi.fn();
    whenInView(document.createElement("p"), seen)();
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
