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
      changes.map(([intersectionRatio, height, screen]) => ({ intersectionRatio, intersectionRect: { height }, rootBounds: screen === null ? null : { height: screen } }) as IntersectionObserverEntry),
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
    const { seen, say, options } = wait();
    say([0.1, 399, 800]);
    expect(seen).not.toHaveBeenCalled();
    say([0.1, 400, 800]);
    expect(seen).toHaveBeenCalledTimes(1);
    // It's told at every twentieth, so ten screens of one element can't pass by unheard.
    expect(options.threshold).toEqual(expect.arrayContaining([0, 0.05, 0.1, 0.5, 1]));
    expect(options.threshold).toHaveLength(21);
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
