import assert from "node:assert/strict";
import { test } from "node:test";
import { followHoverWaits } from "../feel/fixture/hover-waits.ts";

/** A page with a held clock and nested elements, for `followHoverWaits` to follow. */
async function onPage(t, run) {
  const listeners = {};
  let now = 0;
  let id = 0;
  let due = [];
  class Element {
    constructor(name, parentElement = null) {
      Object.assign(this, { name, parentElement, isConnected: true, animations: [] });
    }
    contains(other) {
      for (let at = other; at; at = at.parentElement) if (at === this) return true;
      return false;
    }
    matches() {
      return !!page.over && this.contains(page.over);
    }
    getAnimations() {
      return page.animations.filter((animation) => this.contains(animation.effect.target));
    }
  }
  const setTimer = (handler, delay = 0, ...args) => (due.push({ id: ++id, at: now + delay, handler, args }), id);
  const clearTimer = (gone) => void (due = due.filter((timer) => timer.id !== gone));
  const window = { addEventListener: (type, listener) => void (listeners[type] = listener) };
  const globals = { window, Element, Node: Element, document: { timeline: { get currentTime() { return now; } } } };
  const before = Object.fromEntries(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  t.after(() => {
    for (const [key, value] of Object.entries(before)) {
      if (value) Object.defineProperty(globalThis, key, value);
      else delete globalThis[key];
    }
  });
  const waits = followHoverWaits({ nameOf: (element) => element.name, setTimer, clearTimer, frame: () => new Promise((done) => setTimer(done, 16)) });
  const page = {
    over: undefined,
    animations: [],
    element: (name, parent) => new Element(name, parent),
    set: (handler, delay) => window.setTimeout(handler, delay),
    clear: (timer) => window.clearTimeout(timer),
    send: (type, event = {}) => listeners[type]?.({ isTrusted: true, ...event }),
    /** Runs a page's handler as the browser does, with `window.event` set. */
    handle(type, handler) {
      window.event = { type };
      handler?.();
      window.event = undefined;
    },
    /**
     * Moves the pointer to `to`, with what the page does as it leaves and comes in. As React does, it comes into a control
     * from another on the first one's `pointerout`; `native` pages wait for `pointerenter`.
     */
    hover(to, { leave, enter, native = false } = {}) {
      const from = page.over;
      if (from) page.send("pointerout", { target: from, relatedTarget: to ?? null });
      page.over = to;
      page.handle(native ? "pointerleave" : "pointerout", leave);
      if (from && !native) page.handle("pointerout", enter);
      if (to) page.send("pointerover", { target: to });
      if (!from || native) page.handle(native ? "pointerenter" : "pointerover", enter);
    },
    /** A transition that starts now: `delay` ms, then `duration`. */
    transition(target, delay, duration = 0) {
      const start = now;
      const animation = { transitionProperty: "opacity", playState: "running", startTime: start, get currentTime() { return now - start; }, effect: { target, getComputedTiming: () => ({ delay, endTime: delay + duration, iterations: 1 }) } };
      page.animations.push(animation);
      return animation;
    },
    async wait(ms) {
      for (const until = now + ms; ;) {
        await new Promise((resolve) => process.nextTick(resolve));
        due.sort((a, b) => a.at - b.at || a.id - b.id);
        if (!due.length || due[0].at > until) {
          now = until;
          return;
        }
        const next = due.shift();
        now = Math.max(now, next.at);
        next.handler(...next.args);
      }
    },
    cut: () => waits.cut().map(({ name }) => name),
    look: () => waits.looked(),
    waiting: () => waits.waiting(),
  };
  waits.start();
  await run(page);
}
const nothing = () => {};

test("a hover's timer is cut short when the pointer leaves first, and answered once it ran under the pointer and the page was looked at", async (t) => {
  await onPage(t, async (page) => {
    const row = page.element("row");
    let timer;
    const enter = () => { timer = page.set(nothing, 1400); };
    page.hover(row, { enter });
    await page.wait(100);
    page.hover(undefined, { leave: () => page.clear(timer) });
    await page.wait(100);
    assert.deepEqual(page.cut(), ["row"]);
    page.hover(row, { enter });
    await page.wait(1000);
    assert.equal(page.waiting(), true);
    await page.wait(500);
    assert.equal(page.waiting(), false);
    page.look();
    assert.deepEqual(page.cut(), []);
  });
});

test("a hover's second timer, set by an effect once its first has run, is followed", async (t) => {
  await onPage(t, async (page) => {
    const row = page.element("row");
    // The effect runs in a task of its own, after the first timer's callback has returned.
    const enter = () => page.set(() => void Promise.resolve().then(() => page.set(nothing, 1000)), 200);
    page.hover(row, { enter });
    await page.wait(400);
    page.look();
    assert.equal(page.waiting(), true);
    page.hover(undefined);
    assert.deepEqual(page.cut(), ["row"]);
  });
});

test("an effect run twice leaves one wait, and clearing one of two equal timers leaves the other", async (t) => {
  await onPage(t, async (page) => {
    const [row, other] = [page.element("row"), page.element("other")];
    page.hover(row, { enter: () => { page.clear(page.set(nothing, 1400)); page.set(nothing, 1400); } });
    await page.wait(1500);
    page.look();
    assert.deepEqual(page.cut(), []);
    page.hover(other, { enter: () => { page.set(nothing, 1400); page.clear(page.set(nothing, 1400)); } });
    await page.wait(100);
    page.hover(undefined);
    assert.deepEqual(page.cut(), ["other"]);
  });
});

test("a delayed fade is followed when it starts within 1.5 s though it ends later, and when a press comes a frame after the hover", async (t) => {
  await onPage(t, async (page) => {
    const [row, other] = [page.element("row"), page.element("other")];
    const bar = page.element(undefined, row);
    const pressed = page.element(undefined, other);
    page.hover(row, { enter: () => page.transition(bar, 1300, 300) });
    await page.wait(100);
    page.hover(undefined);
    assert.deepEqual(page.cut(), ["row"]);
    page.animations.length = 0;
    page.hover(other, { enter: () => page.transition(pressed, 1300, 300) });
    await page.wait(16);
    page.send("pointerdown");
    assert.deepEqual(page.cut(), ["row", "other"]);
  });
});

test("a button's own wait is followed when its row's equal one was answered", async (t) => {
  await onPage(t, async (page) => {
    const row = page.element("row");
    const button = page.element("button", row);
    page.hover(row, { enter: () => page.set(nothing, 1200) });
    await page.wait(1300);
    page.look();
    page.hover(button, { enter: () => page.set(nothing, 1200) });
    await page.wait(100);
    page.hover(undefined);
    assert.deepEqual(page.cut(), ["button"]);
  });
});

test("the story's own timers and the animations of the row the pointer left are not the hover's", async (t) => {
  await onPage(t, async (page) => {
    const list = page.element();
    const [row, next] = [page.element("row", list), page.element("next", list)];
    const tick = () => page.set(tick, 350);
    const tock = () => page.set(() => void Promise.resolve().then(tock), 90);
    tick();
    tock();
    await page.wait(1000);
    page.transition(row, 900);
    await page.wait(50);
    page.hover(row);
    await page.wait(1000);
    page.hover(next, { leave: () => page.transition(page.element(undefined, row), 900) });
    await page.wait(1000);
    page.hover(undefined);
    assert.deepEqual(page.cut(), []);
  });
});

test("a hover from one row to the next is followed though React runs it as the pointer leaves the first", async (t) => {
  await onPage(t, async (page) => {
    // One timer for the whole list, as a message list's bar has: each row's hover clears the last row's.
    const rows = ["row:0", "row:1", "row:2"].map((name) => page.element(name));
    let timer;
    for (const row of rows) {
      page.hover(row, { enter: () => { page.clear(timer); timer = page.set(nothing, 1400); } });
      await page.wait(100);
    }
    page.hover(undefined);
    assert.deepEqual(page.cut(), ["row:0", "row:1", "row:2"]);
  });
});

test("what a hover's first timer sets is followed on a later hover, once that first timer was answered", async (t) => {
  await onPage(t, async (page) => {
    const row = page.element("row");
    const enter = () => page.set(() => void Promise.resolve().then(() => page.set(nothing, 1200)), 200);
    page.hover(row, { enter });
    await page.wait(400);
    page.look();
    page.hover(undefined);
    page.hover(row, { enter });
    await page.wait(400);
    page.look();
    assert.equal(page.waiting(), true);
    await page.wait(1200);
    page.look();
    assert.equal(page.waiting(), false);
    page.hover(undefined);
    assert.deepEqual(page.cut(), []);
  });
});

test("a timer a row sets as the pointer leaves it is not the next row's, unless rows set one alike as it comes in", async (t) => {
  await onPage(t, async (page) => {
    const [row, next] = [page.element("row:0"), page.element("row:1")];
    const leave = () => page.set(nothing, 300);
    page.hover(row, { leave, native: true });
    await page.wait(100);
    page.hover(next, { leave, native: true });
    await page.wait(100);
    page.hover(undefined, { native: true });
    assert.deepEqual(page.cut(), [], "native handlers");
    page.hover(row);
    await page.wait(100);
    page.hover(next, { leave });
    await page.wait(100);
    page.hover(undefined, { leave });
    assert.deepEqual(page.cut(), [], "React's");
    page.hover(row, { enter: leave });
    await page.wait(100);
    page.hover(next, { leave, enter: leave });
    await page.wait(100);
    page.hover(undefined, { leave });
    assert.deepEqual(page.cut().sort(), ["row:0", "row:1"], "the same delay both ways");
  });
});
