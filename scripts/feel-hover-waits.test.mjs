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
      Object.assign(this, { name, parentElement });
    }
    get localName() { return this.name; }
    getAttribute() { return null; }
    contains(other) {
      for (let at = other; at; at = at.parentElement) if (at === this) return true;
      return false;
    }
  }
  const setTimer = (handler, delay = 0, ...args) => (due.push({ id: ++id, at: now + delay, handler, args }), id);
  const clearTimer = (gone) => void (due = due.filter((timer) => timer.id !== gone));
  const window = { addEventListener: (type, listener) => void (listeners[type] = listener) };
  const globals = { window, Element, Node: Element, document: { timeline: { get currentTime() { return now; } }, getAnimations: () => page.animations } };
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
    /** Runs `then` in `ms`, as the browser itself would: no timer of the page's. */
    later: (then, ms) => setTimer(then, ms),
    clear: (timer) => window.clearTimeout(timer),
    send: (type, event = {}) => listeners[type]?.({ isTrusted: true, ...event }),
    /** Moves the pointer to `to`. As React does, the page's own handlers for both controls run on the first one's `pointerout`. */
    hover(to, { leave, enter } = {}) {
      const from = page.over;
      page.over = to;
      if (from) page.send("pointerout", { target: from, relatedTarget: to ?? null });
      else page.send("pointerover", { target: to });
      leave?.();
      enter?.();
      if (from && to) page.send("pointerover", { target: to });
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
    cut: () => waits.cut(),
    settled: () => waits.settled(),
    look: () => waits.looked(),
  };
  waits.start();
  await run(page);
}
const nothing = () => {};

test("a control is noted when the pointer leaves before its timer runs, and no more once the page was looked at after it ran", async (t) => {
  await onPage(t, async (page) => {
    const row = page.element("row");
    let timer;
    const enter = () => { timer = page.set(nothing, 1400); };
    page.hover(row, { enter });
    await page.wait(100);
    page.look();
    page.hover(undefined, { leave: () => page.clear(timer) });
    assert.deepEqual(page.cut(), ["row"]);
    page.hover(row, { enter });
    await page.wait(1500);
    page.look();
    page.hover(undefined);
    assert.deepEqual(page.cut(), []);
  });
});

test("a second timer an effect sets once the first has run is still to come", async (t) => {
  await onPage(t, async (page) => {
    page.hover(page.element("row"), { enter: () => page.set(() => void Promise.resolve().then(() => page.set(nothing, 1000)), 200) });
    await page.wait(400);
    page.look();
    page.hover(undefined);
    assert.deepEqual(page.cut(), ["row"]);
  });
});

test("a timer the page clears with the pointer still there, or one longer than 1.5 s, leaves nothing to come", async (t) => {
  await onPage(t, async (page) => {
    page.hover(page.element("row"), { enter: () => { page.clear(page.set(nothing, 1400)); page.set(nothing, 1600); } });
    await page.wait(100);
    page.hover(undefined);
    assert.deepEqual(page.cut(), []);
  });
});

test("a delayed fade is still to come when the pointer leaves, or a press lands a frame after the hover", async (t) => {
  await onPage(t, async (page) => {
    const [row, other] = [page.element("row"), page.element("other")];
    page.hover(row, { enter: () => page.transition(row, 1300, 300) });
    await page.wait(100);
    page.hover(undefined);
    assert.deepEqual(page.cut(), ["row"]);
    page.animations.length = 0;
    page.hover(other, { enter: () => page.transition(other, 1300, 300) });
    await page.wait(16);
    page.send("pointerdown");
    assert.deepEqual(page.cut(), ["row", "other"]);
  });
});

test("the pointer stays on a row when it goes to a button inside it", async (t) => {
  await onPage(t, async (page) => {
    const row = page.element("row");
    page.hover(row, { enter: () => page.set(nothing, 1000) });
    await page.wait(100);
    page.hover(page.element("button", row));
    assert.deepEqual(page.cut(), []);
    await page.wait(1100);
    page.look();
    page.hover(undefined);
    assert.deepEqual(page.cut(), []);
  });
});

test("a pointer that goes straight to a button notes the row's own timer as the row's, and still notes the button's", async (t) => {
  await onPage(t, async (page) => {
    const row = page.element("row");
    const [reply, edit] = [page.element("reply", row), page.element("edit", row)];
    const rowSets = () => page.set(nothing, 1000);
    page.hover(row, { enter: rowSets });
    await page.wait(100);
    page.hover(undefined);
    page.hover(reply, { enter: rowSets });
    await page.wait(100);
    page.hover(undefined);
    assert.deepEqual(page.cut(), ["row"]);
    page.hover(edit, { enter: () => { rowSets(); page.set(nothing, 600); } });
    await page.wait(100);
    page.hover(undefined);
    assert.deepEqual(page.cut(), ["row", "edit"]);
  });
});

test("a comment and the reply it holds, which set the same timer, are each noted, whichever the pointer came into first", async (t) => {
  await onPage(t, async (page) => {
    const comment = page.element("comment");
    const reply = page.element("reply", comment);
    const enters = () => page.set(nothing, 1000);
    page.hover(comment, { enter: enters });
    await page.wait(100);
    page.hover(undefined);
    page.hover(reply, { enter: () => { enters(); enters(); } });
    await page.wait(100);
    page.hover(undefined);
    assert.deepEqual(page.cut(), ["comment", "reply"]);
  });
});

test("a delayed fade that follows a timer is still to come once the timer ran and the page was looked at", async (t) => {
  await onPage(t, async (page) => {
    const row = page.element("row");
    page.hover(row, { enter: () => page.set(() => page.transition(row, 1200), 200) });
    await page.wait(400);
    page.look();
    page.hover(undefined);
    assert.deepEqual(page.cut(), ["row"]);
  });
});

test("a rest is over once what the hover set has run, though a story's ticking goes on", async (t) => {
  await onPage(t, async (page) => {
    const tick = () => page.set(tick, 50);
    tick();
    page.hover(page.element("row"), { enter: () => page.set(nothing, 1000) });
    await page.wait(500);
    assert.equal(page.settled(), false);
    await page.wait(600);
    assert.equal(page.settled(), true);
  });
});

test("a rest goes on while a second timer like the first is still to come", async (t) => {
  await onPage(t, async (page) => {
    page.hover(page.element("row"), { enter: () => { const stage = () => page.set(nothing, 700); page.set(stage, 700); page.set(nothing, 700); } });
    await page.wait(800);
    assert.equal(page.settled(), false);
    await page.wait(700);
    assert.equal(page.settled(), true);
  });
});

test("a reply is noted beside its comment when both set the same timer twice in a row and the pointer left the comment as its first ran", async (t) => {
  await onPage(t, async (page) => {
    const comment = page.element("comment");
    const reply = page.element("reply", comment);
    const enters = () => { let left = 2; const stage = () => { if (--left > 0) page.set(stage, 300); }; page.set(stage, 300); };
    page.hover(comment, { enter: enters });
    await page.wait(310);
    page.hover(undefined);
    page.hover(reply, { enter: () => { enters(); enters(); } });
    await page.wait(100);
    page.hover(undefined);
    assert.deepEqual(page.cut(), ["comment", "reply"]);
  });
});

test("a stage that starts late, after the hover, an animation or a timer, is still to come though the page was looked at before", async (t) => {
  const stages = {
    "a delay that starts 60 ms in": [(page, row) => page.set(() => page.transition(row, 1200), 60), 160, 160],
    "a delayed animation after another": [(page, row) => { page.transition(row, 300); page.set(() => page.transition(row, 1000), 301); }, 400, 400],
    "a timer set 60 ms after one ran": [(page) => page.set(() => page.later(() => page.set(nothing, 1000), 60), 200), 240, 320],
  };
  for (const [stage, [enter, look, leave]] of Object.entries(stages)) {
    await t.test(stage, async (t) => {
      await onPage(t, async (page) => {
        const row = page.element("row");
        page.hover(row, { enter: () => enter({ ...page, set: stage.startsWith("a timer") ? page.set : page.later }, row) });
        await page.wait(look);
        page.look();
        await page.wait(leave - look);
        page.hover(undefined);
        assert.deepEqual(page.cut(), ["row"]);
      });
    });
  }
});

test("a hover's interrupted timer does not turn its next stage into the story's own ticking", async (t) => {
  await onPage(t, async (page) => {
    const row = page.element("row");
    let left = 2;
    const stage = () => { if (--left > 0) void Promise.resolve().then(() => page.set(stage, 300)); };
    page.hover(row, { enter: () => page.set(stage, 300) });
    page.send("pointerdown");
    await page.wait(350);
    page.hover(row, { enter: () => { left = 2; page.set(stage, 300); } });
    await page.wait(350);
    assert.equal(page.settled(), false);
    await page.wait(350);
    assert.equal(page.settled(), true);
  });
});

test("a reply's two completed timers still name it when the pointer leaves before the next look", async (t) => {
  await onPage(t, async (page) => {
    const comment = page.element("comment");
    const reply = page.element("reply", comment);
    const enter = () => page.set(nothing, 300);
    page.hover(comment, { enter });
    await page.wait(100);
    page.hover(undefined);
    page.hover(reply, { enter: () => { enter(); enter(); } });
    await page.wait(350);
    page.hover(undefined);
    assert.deepEqual(page.cut(), ["comment", "reply"]);
  });
});

test("sequential stages of the comment's timer do not count as an extra timer of its reply", async (t) => {
  await onPage(t, async (page) => {
    const comment = page.element("comment");
    const reply = page.element("reply", comment);
    let timer;
    const enter = () => {
      let left = 2;
      const stage = () => { if (--left > 0) timer = page.set(stage, 300); };
      timer = page.set(stage, 300);
    };
    page.hover(comment, { enter });
    await page.wait(100);
    page.hover(undefined, { leave: () => page.clear(timer) });
    page.hover(reply, { enter });
    await page.wait(650);
    page.hover(undefined);
    assert.deepEqual(page.cut(), ["comment"]);
  });
});

test("an animation starting after the first two frames is read before a leave or a press cancels it", async (t) => {
  await onPage(t, async (page) => {
    const row = page.element("row");
    for (const interrupt of ["leave", "press"]) {
      page.hover(row);
      await page.wait(60);
      page.transition(row, 1200);
      await page.wait(16);
      if (interrupt === "leave") page.hover(undefined);
      else page.send("pointerdown");
      page.animations.length = 0;
      assert.deepEqual(page.cut(), ["row"], interrupt);
    }
  });
});

test("a look between stages does not excuse an unseen stage or a later short hover", async (t) => {
  await onPage(t, async (page) => {
    const row = page.element("row");
    page.hover(row, { enter: () => page.transition(row, 100) });
    await page.wait(150);
    page.look();
    await page.wait(60);
    page.transition(row, 1000);
    page.hover(undefined);
    assert.deepEqual(page.cut(), ["row"]);
    page.hover(row, { enter: () => page.transition(row, 100) });
    await page.wait(150);
    page.look();
    page.hover(undefined);
    assert.deepEqual(page.cut(), []);
    page.hover(row, { enter: () => page.transition(row, 100) });
    page.hover(undefined);
    assert.deepEqual(page.cut(), ["row"]);
  });
});

test("a page without late work settles at once and a completed hover needs no extra rest", async (t) => {
  await onPage(t, async (page) => {
    const row = page.element("row");
    page.hover(row);
    assert.equal(page.settled(), true);
    await page.wait(32);
    page.look();
    page.hover(undefined);
    assert.deepEqual(page.cut(), []);
    page.hover(row, { enter: () => page.set(nothing, 100) });
    await page.wait(150);
    page.look();
    assert.equal(page.settled(), true);
    page.hover(undefined);
    assert.deepEqual(page.cut(), []);
  });
});
