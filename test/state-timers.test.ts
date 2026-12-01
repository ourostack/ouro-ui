import { afterEach, expect, it, vi } from "vitest";
import { pauseStateTimers, settleStateTimers, startStateTimers, stopStateTimers } from "@/registry/ouro/check/state-timers";

afterEach(() => {
  stopStateTimers();
  vi.useRealTimers();
  document.querySelectorAll("[data-state-timer-test]").forEach((element) => element.remove());
  delete document.body.dataset.timerString;
});

function addButton(): HTMLButtonElement {
  const button = document.createElement("button");
  button.dataset.stateTimerTest = "";
  document.body.append(button);
  return button;
}

it("settles interaction timers, their arguments, strings and chained callbacks", async () => {
  const set = window.setTimeout;
  const clear = window.clearTimeout;
  const button = addButton();
  const calls: string[] = [];
  document.addEventListener("pointerover", () => {
    window.setTimeout(() => calls.push("document capture"), 5);
  }, { capture: true, once: true });
  button.addEventListener("pointerover", () => {
    window.setTimeout(function (this: Window, value: string) {
      expect(this).toBe(window);
      calls.push(value);
      window.setTimeout(() => calls.push("child"), 5);
    }, 5, "parent");
    window.setTimeout('document.body.dataset.timerString = "done"', 5);
    const cancelled = window.setTimeout(() => calls.push("cancelled"), 5);
    window.clearTimeout(cancelled);
    window.clearTimeout(undefined);
  });
  startStateTimers();
  expect(await settleStateTimers()).toBe(false);
  button.dispatchEvent(new Event("pointerover", { bubbles: true }));
  expect(await settleStateTimers()).toBe(true);
  expect(calls).toEqual(["document capture", "parent", "child"]);
  expect(document.body.dataset.timerString).toBe("done");
  expect(await settleStateTimers()).toBe(false);
  stopStateTimers();
  expect(window.setTimeout).toBe(set);
  expect(window.clearTimeout).toBe(clear);
});

it("converts an interaction timer's delay once, including a nested timer", async () => {
  const button = addButton();
  let conversions = 0;
  const fired: string[] = [];
  button.addEventListener("focus", () => {
    const delay = {
      valueOf() {
        conversions++;
        setTimeout(() => fired.push("nested"), 0);
        return 5;
      },
    };
    Reflect.apply(window.setTimeout, window, [() => fired.push("outer"), delay]);
  });
  startStateTimers();
  button.dispatchEvent(new Event("focus"));
  await settleStateTimers();
  expect(conversions).toBe(1);
  expect(fired).toEqual(["nested", "outer"]);
});

it("preserves numeric delays for a timer installed by the page", async () => {
  const nativeSet = window.setTimeout;
  const button = addButton();
  Object.defineProperty(window, "setTimeout", {
    configurable: true, writable: true,
    value: (handler: TimerHandler, timeout: unknown, ...args: unknown[]) => {
      if (timeout !== undefined && typeof timeout !== "number") throw new Error("expected a numeric delay");
      return Reflect.apply(nativeSet, window, [handler, timeout, ...args]);
    },
  });
  try {
    startStateTimers();
    button.dispatchEvent(new Event("focus"));
    let fired = false;
    window.setTimeout(() => { fired = true; }, 5);
    await settleStateTimers();
    expect(fired).toBe(true);
  } finally {
    stopStateTimers();
    window.setTimeout = nativeSet;
  }
});

it("preserves the identity of an object delay for a timer installed by the page", async () => {
  const nativeSet = window.setTimeout;
  const button = addButton();
  const delay = { valueOf: () => 5 };
  Object.defineProperty(window, "setTimeout", {
    configurable: true, writable: true,
    value: (handler: TimerHandler, timeout: unknown, ...args: unknown[]) => {
      if (typeof timeout === "object") expect(timeout).toBe(delay);
      return Reflect.apply(nativeSet, window, [handler, timeout, ...args]);
    },
  });
  try {
    startStateTimers();
    button.dispatchEvent(new Event("focus"));
    let fired = false;
    Reflect.apply(window.setTimeout, window, [() => { fired = true; }, delay]);
    await settleStateTimers();
    expect(fired).toBe(true);
  } finally {
    stopStateTimers();
    window.setTimeout = nativeSet;
  }
});

it("settles timers from a window capture listener installed before the watch", async () => {
  const button = addButton();
  let fired = false;
  let timer: number | undefined;
  const onFocus = () => { timer = window.setTimeout(() => { fired = true; }, 5); };
  window.addEventListener("focus", onFocus, true);
  try {
    startStateTimers();
    button.dispatchEvent(new Event("focus"));
    expect(await settleStateTimers()).toBe(true);
    expect(fired).toBe(true);
  } finally {
    window.removeEventListener("focus", onFocus, true);
    window.clearTimeout(timer);
  }
});

it("does not hold unrelated timers and handles a timer cancelled through a previously saved clearTimeout", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const clear = window.clearTimeout;
  const button = addButton();
  let called = false;
  button.addEventListener("focus", () => {
    const timer = window.setTimeout(() => { called = true; }, 25);
    clear(timer);
  });
  startStateTimers();
  const unrelated = window.setTimeout(() => {}, 30_000);
  expect(await settleStateTimers()).toBe(false);
  button.dispatchEvent(new Event("focus"));
  const settled = settleStateTimers();
  await vi.advanceTimersByTimeAsync(25);
  expect(await settled).toBe(true);
  expect(called).toBe(false);
  window.clearTimeout(unrelated);
});

it("keeps capturing until the state settles, then ignores unrelated timers", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const button = addButton();
  button.addEventListener("focus", () => { window.setTimeout(() => {}, 25); });
  startStateTimers();
  button.dispatchEvent(new Event("focus"));
  expect(pauseStateTimers()).toBe(false);
  const settled = settleStateTimers();
  await vi.advanceTimersByTimeAsync(25);
  expect(await settled).toBe(true);
  expect(pauseStateTimers()).toBe(true);
  const unrelated = window.setTimeout(() => {}, 30_000);
  expect(await settleStateTimers()).toBe(false);
  window.clearTimeout(unrelated);
});

it("releases a pending wait on cleanup without cancelling the page's timer", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const button = addButton();
  let called = false;
  button.addEventListener("focus", () => { window.setTimeout(() => { called = true; }, 25); });
  startStateTimers();
  button.dispatchEvent(new Event("focus"));
  const settled = settleStateTimers();
  stopStateTimers();
  expect(await settled).toBe(true);
  await vi.advanceTimersByTimeAsync(25);
  expect(called).toBe(true);
});

it("fails explicitly when a timer never settles or repeatedly starts another", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const button = addButton();
  const long = () => { window.setTimeout(() => {}, 30_000); };
  button.addEventListener("focus", long);
  startStateTimers();
  button.dispatchEvent(new Event("focus"));
  const timedOut = expect(settleStateTimers()).rejects.toThrow("interaction timers did not settle within 10 seconds");
  await vi.advanceTimersByTimeAsync(10_000);
  await timedOut;
  stopStateTimers();
  vi.clearAllTimers();
  button.removeEventListener("focus", long);
  button.addEventListener("focus", () => {
    const repeat = () => { window.setTimeout(repeat, 0); };
    repeat();
  });
  startStateTimers();
  button.dispatchEvent(new Event("focus"));
  const repeated = expect(settleStateTimers()).rejects.toThrow("state kept starting interaction timers");
  await vi.advanceTimersByTimeAsync(50);
  await repeated;
  vi.clearAllTimers();
});

it("reports a missing watcher, a duplicate watcher, or timers replaced during a walk", async () => {
  await expect(settleStateTimers()).rejects.toThrow("state timers are not being watched");
  expect(pauseStateTimers).toThrow("state timers are not being watched");
  const set = window.setTimeout;
  const clear = window.clearTimeout;
  startStateTimers();
  expect(startStateTimers).toThrow("state timers are already being watched");
  window.setTimeout = set;
  window.clearTimeout = clear;
  await expect(settleStateTimers()).rejects.toThrow("page replaced its timers");
  stopStateTimers();
  expect(window.setTimeout).toBe(set);
  expect(window.clearTimeout).toBe(clear);
});
