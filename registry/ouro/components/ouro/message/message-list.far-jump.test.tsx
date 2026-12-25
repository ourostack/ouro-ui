import { createRef, useLayoutEffect, type Ref } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, type MessageListActions } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { holdFrames } from "@/registry/ouro/lib/ouro/testing/frames";

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

function list(prefix: string, onMount?: (id: number) => void, height = 400, timed = false, actionsRef?: Ref<MessageListActions>, streaming?: number, rowHeight = 40) {
  return (
    <MessageList label="Conversation" conversation={prefix} actionsRef={actionsRef} estimatedItemHeight={rowHeight} style={{ height, width: 360 }}>
      {Array.from({ length: 300 }, (_, id) => (
        <Message key={`${prefix}${id}`} id={`${prefix}${id}`} ref={(node) => { if (node) onMount?.(id); }} role="assistant" name="Ouro" dateTime={timed ? new Date(Date.UTC(2026, 0, 1, id)).toISOString() : undefined} streaming={id === streaming || undefined} style={{ height: rowHeight, boxSizing: "border-box" }}>
          {`Message ${id}`}
        </Message>
      ))}
    </MessageList>
  );
}

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

async function open(onMount?: (id: number) => void, height = 400, timed = false, actionsRef?: Ref<MessageListActions>, streaming?: number, rowHeight = 40) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(list("m", onMount, height, timed, actionsRef, streaming, rowHeight)));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  let last = "";
  await expect.poll(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const now = `${scroller.scrollTop}|${scroller.scrollHeight}|${scroller.querySelectorAll("[data-ouro=message]").length}`;
    const same = now === last;
    last = now;
    return same;
  }).toBe(true);
  return scroller;
}

function outsideView(scroller: HTMLElement) {
  const view = scroller.getBoundingClientRect();
  return [...scroller.querySelectorAll<HTMLElement>("[data-ouro=message]")]
    .filter((message) => message.id !== "m299")
    .filter((message) => {
      const box = message.getBoundingClientRect();
      return box.bottom <= view.top || box.top >= view.bottom;
    });
}

function jump(scroller: HTMLElement, top: number) {
  scroller.scrollTop = top;
  scroller.dispatchEvent(new Event("scroll"));
}

it("draws the view before the overscan after a jump past every drawn row", async () => {
  const scroller = await open();
  const frames = holdFrames();
  flushSync(() => jump(scroller, scroller.scrollTop - 4000));
  expect(scroller.querySelectorAll("[data-ouro=message]").length).toBeGreaterThan(1);
  expect(outsideView(scroller).length).toBe(0);
  flushSync(() => frames.step());
  expect(outsideView(scroller).length).toBe(0);
  await expect.poll(() => outsideView(scroller).length).toBeGreaterThan(0);
  frames.release();
});

it("keeps time dividers with the visible rows after a far jump", async () => {
  const scroller = await open(undefined, 400, true);
  const frames = holdFrames();
  const outside = () => {
    const view = scroller.getBoundingClientRect();
    return [...scroller.querySelectorAll<HTMLElement>("[data-ouro=message]")]
      .filter((message) => message.id !== "m299")
      .filter((message) => {
        const divider = message.previousElementSibling;
        expect(divider?.getAttribute("data-slot")).toBe("message-list-divider");
        const top = divider!.getBoundingClientRect().top;
        return message.getBoundingClientRect().bottom <= view.top || top >= view.bottom;
      });
  };
  flushSync(() => jump(scroller, scroller.scrollTop - 4000));
  expect(scroller.querySelectorAll("[data-ouro=message]").length).toBeGreaterThan(1);
  expect(outside()).toHaveLength(0);
  flushSync(() => frames.step());
  expect(outside()).toHaveLength(0);
  await expect.poll(() => outside().length).toBeGreaterThan(0);
  frames.release();
});

it("draws the view first when a reader scrolls past every drawn row", async () => {
  const scroller = await open();
  const frames = holdFrames();
  scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -4000 }));
  flushSync(() => jump(scroller, scroller.scrollTop - 4000));
  expect(outsideView(scroller).length).toBe(0);
  flushSync(() => frames.step());
  expect(outsideView(scroller).length).toBe(0);
  await expect.poll(() => outsideView(scroller).length).toBeGreaterThan(0);
  frames.release();
});

it("draws the view before the overscan after a far jump toward newer messages", async () => {
  const scroller = await open();
  flushSync(() => jump(scroller, 0));
  await expect.poll(() => outsideView(scroller).length).toBeGreaterThan(10);
  const frames = holdFrames();
  flushSync(() => jump(scroller, 4000));
  expect(outsideView(scroller).length).toBe(0);
  flushSync(() => frames.step());
  expect(outsideView(scroller).length).toBe(0);
  await expect.poll(() => outsideView(scroller).length).toBeGreaterThan(0);
  frames.release();
});

it("waits for the newest far jump's frame before widening", async () => {
  const scroller = await open();
  const frames = holdFrames();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  flushSync(() => jump(scroller, scroller.scrollTop - 4000));
  expect(outsideView(scroller).length).toBe(0);
  flushSync(() => frames.step());
  flushSync(() => jump(scroller, scroller.scrollTop - 4000));
  expect(outsideView(scroller).length).toBe(0);
  flushSync(() => vi.runOnlyPendingTimers());
  expect(outsideView(scroller).length).toBe(0);
  flushSync(() => {
    frames.step();
    vi.runOnlyPendingTimers();
  });
  expect(outsideView(scroller).length).toBeGreaterThan(0);
  vi.useRealTimers();
  frames.release();
});

it("waits for the newest far-jump band to commit and paint before widening", async () => {
  const scroller = await open();
  const frames = holdFrames();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  flushSync(() => jump(scroller, scroller.scrollTop - 4000));
  expect(outsideView(scroller).length).toBe(0);
  flushSync(() => {
    jump(scroller, scroller.scrollTop - 4000);
    frames.step();
    vi.runOnlyPendingTimers();
  });
  expect(outsideView(scroller).length).toBe(0);
  flushSync(() => {
    frames.step(0);
    vi.runOnlyPendingTimers();
  });
  expect(outsideView(scroller).length).toBe(0);
  flushSync(() => {
    frames.step();
    vi.runOnlyPendingTimers();
  });
  expect(outsideView(scroller).length).toBeGreaterThan(0);
  vi.useRealTimers();
  frames.release();
});

it("keeps the current view when a second jump returns before the first band commits", async () => {
  const mounted: number[] = [];
  const scroller = await open((id) => mounted.push(id));
  const frames = holdFrames();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  flushSync(() => jump(scroller, scroller.scrollTop - 4000));
  const chosen = scroller.scrollTop;
  const drawn = new Set([...scroller.querySelectorAll<HTMLElement>("[data-ouro=message]")].map((node) => Number(node.id.slice(1))));
  mounted.length = 0;
  flushSync(() => {
    jump(scroller, chosen - 4000);
    jump(scroller, chosen);
  });
  expect(mounted.filter((id) => !drawn.has(id))).toEqual([]);
  expect(outsideView(scroller).length).toBe(0);
  flushSync(() => {
    frames.step();
    vi.runOnlyPendingTimers();
  });
  expect(outsideView(scroller).length).toBeGreaterThan(0);
  vi.useRealTimers();
  frames.release();
});

it("waits for a returned band's pending commit before widening it", async () => {
  const scroller = await open();
  const frames = holdFrames();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  flushSync(() => jump(scroller, scroller.scrollTop - 4000));
  const chosen = scroller.scrollTop;
  expect(outsideView(scroller).length).toBe(0);
  flushSync(() => {
    jump(scroller, chosen - 4000);
    jump(scroller, chosen);
    scroller.dispatchEvent(new Event("scroll"));
    frames.step();
    vi.runOnlyPendingTimers();
  });
  expect(outsideView(scroller).length).toBe(0);
  flushSync(() => {
    frames.step();
    vi.runOnlyPendingTimers();
  });
  expect(outsideView(scroller).length).toBeGreaterThan(0);
  vi.useRealTimers();
  frames.release();
});

it("does not ask for another widening frame after the far-jump band widens", async () => {
  const scroller = await open();
  const frames = holdFrames();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const request = window.requestAnimationFrame;
  let requests = 0;
  window.requestAnimationFrame = (callback) => {
    // Only the list's own: the scroll thumbs beside it ask for frames of theirs as it scrolls.
    if (!new Error().stack?.includes("scroll-thumb")) requests++;
    return request(callback);
  };
  try {
    flushSync(() => jump(scroller, scroller.scrollTop - 4000));
    expect(outsideView(scroller).length).toBe(0);
    // Drain the bounded 320 px widening slices until the full overscan band has landed.
    for (let step = 0; step < 10; step++) {
      const before = requests;
      flushSync(() => {
        frames.step();
        vi.runOnlyPendingTimers();
      });
      if (requests === before) break;
    }
    expect(outsideView(scroller).length).toBeGreaterThan(0);
    // Once widened, no further widening or drip frames are requested.
    const settled = requests;
    flushSync(() => {
      frames.step();
      vi.runOnlyPendingTimers();
    });
    expect(requests).toBe(settled);
  } finally {
    window.requestAnimationFrame = request;
    vi.useRealTimers();
    frames.release();
  }
});

it("opens another conversation without inheriting a far jump's frame delay", async () => {
  const scroller = await open();
  const frames = holdFrames();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  flushSync(() => {
    jump(scroller, scroller.scrollTop - 4000);
    roots.at(-1)!.render(list("next"));
  });
  const initialOutside = outsideView(scroller).length;
  flushSync(() => {
    frames.step(0);
    vi.runOnlyPendingTimers();
  });
  expect(outsideView(scroller).length).toBeGreaterThan(initialOutside);
  vi.useRealTimers();
  frames.release();
});

it("widens again after scrolling inside an empty view at the end", async () => {
  const scroller = await open(undefined, 8);
  flushSync(() => jump(scroller, scroller.scrollTop - 4000));
  await expect.poll(() => outsideView(scroller).length).toBeGreaterThan(0);
  const frames = holdFrames();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  flushSync(() => jump(scroller, scroller.scrollHeight));
  expect(outsideView(scroller).length).toBe(0);
  flushSync(() => jump(scroller, scroller.scrollTop - 2));
  expect(outsideView(scroller).length).toBe(0);
  flushSync(() => {
    frames.step();
    vi.runOnlyPendingTimers();
  });
  expect(outsideView(scroller).length).toBeGreaterThan(0);
  vi.useRealTimers();
  frames.release();
});

it("does not treat the list's own scroll confirmation as another far jump", async () => {
  const actions = createRef<MessageListActions>();
  const scroller = await open(undefined, 8, false, actions);
  flushSync(() => jump(scroller, 0));
  await expect.poll(() => outsideView(scroller).length).toBeGreaterThan(10);
  const frames = holdFrames();
  flushSync(() => {
    actions.current!.jumpToNewest();
    scroller.dispatchEvent(new Event("scroll"));
  });
  expect(outsideView(scroller).length).toBeGreaterThan(0);
  frames.release();
});

it("does not read the far-jump clock while opening a conversation", () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const now = performance.now.bind(performance);
  const reads: string[] = [];
  const clock = vi.spyOn(performance, "now").mockImplementation(() => {
    const stack = new Error().stack;
    if (stack === undefined) throw new Error("The browser must expose a stack to check MessageList's own clock reads");
    // React reads the clock too; only a direct call from MessageList counts.
    const callers = stack.split("\n").slice(0, 4);
    if (callers.some((line) => /\/message-list\.tsx[?:#]/.test(line))) reads.push(callers.join("\n"));
    return now();
  });
  try {
    flushSync(() => root.render(list("m")));
    expect(reads).toEqual([]);
  } finally {
    clock.mockRestore();
  }
});

it("keeps the opening schedule when a scroll arrives before the first band commits", () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  let initialTop = 0;
  function EarlyScroll() {
    useLayoutEffect(() => {
      const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
      initialTop = scroller.scrollTop;
      jump(scroller, 0);
    }, []);
    return list("m");
  }
  const frames = holdFrames();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  flushSync(() => root.render(<EarlyScroll />));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  expect(initialTop).toBeGreaterThan(0);
  const openingOutside = outsideView(scroller).length;
  flushSync(() => {
    frames.step(0);
    vi.runOnlyPendingTimers();
  });
  expect(outsideView(scroller).length).toBeGreaterThan(openingOutside);
  vi.useRealTimers();
  frames.release();
});

it("keeps the overscan on a scroll that still meets the drawn band", async () => {
  const scroller = await open();
  const frames = holdFrames();
  flushSync(() => jump(scroller, scroller.scrollTop - 100));
  expect(outsideView(scroller).length).toBeGreaterThan(0);
  frames.release();
});

it("keeps the overscan when a jump lands on the newest row kept drawn", async () => {
  const scroller = await open();
  flushSync(() => jump(scroller, 0));
  await expect.poll(() => outsideView(scroller).length).toBeGreaterThan(10);
  const newest = scroller.querySelector("#m299")!;
  const frames = holdFrames();
  flushSync(() => jump(scroller, scroller.scrollHeight));
  expect(newest.isConnected).toBe(true);
  expect(outsideView(scroller).length).toBeGreaterThan(0);
  frames.release();
});

it.each(["above", "below", "inside"] as const)("checks a separately kept row %s the view before widening a far jump", async (position) => {
  const scroller = await open(undefined, 400, false, undefined, 150);
  const retained = scroller.querySelector<HTMLElement>("#m150")!;
  const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
  const gap = parseFloat(getComputedStyle(content).rowGap);
  const top = scroller.getBoundingClientRect().top;
  const bottom = top + scroller.clientHeight;
  const box = retained.getBoundingClientRect();
  const delta = position === "below" ? box.top - gap - bottom : box.bottom - top - (position === "inside" ? 2 : 0);
  const frames = holdFrames();
  flushSync(() => jump(scroller, scroller.scrollTop + delta));
  const after = retained.getBoundingClientRect();
  if (position === "below") expect(after.top - gap - bottom).toBeCloseTo(0, 0);
  else expect(after.bottom - top).toBeCloseTo(position === "inside" ? 2 : 0, 0);
  const beyond = () =>
    [...scroller.querySelectorAll<HTMLElement>("[data-ouro=message]")]
      .filter((message) => message.id !== "m150" && message.id !== "m299")
      .filter((message) => {
        const row = message.getBoundingClientRect();
        return row.bottom < top - gap || row.top > bottom + gap;
      });
  if (position === "inside") {
    expect(beyond().length).toBeGreaterThan(0);
  } else {
    expect(beyond()).toHaveLength(0);
    flushSync(() => frames.step());
    await expect.poll(() => beyond().length).toBeGreaterThan(0);
  }
  frames.release();
});

it("keeps the overscan when a jump reaches the first row kept drawn", async () => {
  const scroller = await open(undefined, 400, false, undefined, 0);
  const frames = holdFrames();
  flushSync(() => jump(scroller, 0));
  expect(scroller.querySelector("#m0")).not.toBeNull();
  const bottom = scroller.getBoundingClientRect().top + scroller.clientHeight;
  expect(outsideView(scroller).some((message) => message.getBoundingClientRect().top > bottom + 100)).toBe(true);
  frames.release();
});

it.each(["newest", "oldest", "both", "oldest with an insertion"] as const)("keeps the reader's row after a far scroll when the removed band edges are %s", async (edge) => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  let insertedDrawn = false;
  let drawnAt = "";
  const list = (ids: number[]) => (
    <MessageList label="Conversation" style={{ height: 300 }}>
      {ids.map((id) => (
        <Message key={id} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "You"} ref={id === -1 ? (node) => { if (node) { insertedDrawn = true; drawnAt = `${new Error().stack}`; } } : undefined}>
          {`Message ${id}: ${"step ".repeat(12)}`}
        </Message>
      ))}
    </MessageList>
  );
  const settle = async (scroller: HTMLElement) => {
    let last = "";
    await expect.poll(async () => {
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const now = `${scroller.scrollTop}|${scroller.scrollHeight}|${scroller.querySelectorAll("[data-ouro-message-list-slot]").length}`;
      const same = now === last;
      last = now;
      return same;
    }, { interval: 0 }).toBe(true);
    await expect.poll(() => scroller.querySelector("[data-ouro-settling]"), { interval: 16 }).toBeNull();
  };
  const ids = Array.from({ length: 200 }, (_, id) => id);
  await act(async () => root.render(list(ids)));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  await settle(scroller);
  scroller.scrollTop -= 1200;
  scroller.dispatchEvent(new Event("scroll"));
  // A far scroll widens overscan across frames: wait until at least four drawn rows sit above the view so
  // inserting -1 after first + 1 stays well above viewTop even on a loaded runner.
  const viewTop = scroller.getBoundingClientRect().top;
  await expect
    .poll(() => scroller.querySelectorAll('[data-ouro="message"]')[3]?.getBoundingClientRect().bottom ?? Infinity)
    .toBeLessThanOrEqual(viewTop);
  await settle(scroller);
  if (edge === "oldest with an insertion") {
    // A draw the list asked for in its last frame runs in the task after it, which the held frames do not reach: let it finish, so only the held frames can draw the insertion, and so the oldest row read next is the band's own edge, not one a later draw has put above it.
    await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    await settle(scroller);
    // The far scroll's band has committed once the rows it left far below the view, past what stays drawn, have unmounted: a list still waiting for its band would draw the insertion with its first commit.
    const below = scroller.getBoundingClientRect().bottom + 2200;
    await expect.poll(() => [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].filter((message) => message.id !== "m199" && message.getBoundingClientRect().top > below).length).toBe(0);
  }
  const drawn = [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
  const first = drawn[0]!;
  expect(first.getBoundingClientRect().bottom).toBeLessThanOrEqual(viewTop);
  const reading = drawn.find((message) => message.getBoundingClientRect().top >= viewTop)!;
  const top = reading.getBoundingClientRect().top;
  const removeNewest = edge === "newest" || edge === "both";
  const remaining = ids.filter((id) => (edge === "newest" || `m${id}` !== first.id) && (!removeNewest || id < 195));
  const frames = edge === "oldest with an insertion" ? holdFrames() : null;
  if (frames !== null) {
    const after = remaining.indexOf(Number(first.id.slice(1)) + 1);
    expect(after).toBeGreaterThanOrEqual(0);
    remaining.splice(after + 1, 0, -1);
  }
  flushSync(() => root.render(list(remaining)));
  if (frames !== null) {
    expect(insertedDrawn, `the inserted row drew inside the commit, at:${drawnAt}`).toBe(false);
    frames.release();
    await expect.poll(() => insertedDrawn).toBe(true);
  }
  await settle(scroller);
  expect(reading.isConnected).toBe(true);
  expect(Math.abs(reading.getBoundingClientRect().top - top)).toBeLessThanOrEqual(8);
});

// A scroll that leaves one separately kept row (the focused one) at the view's edge, by the pixel: the view is drawn first
// only when that row is not in it. The model puts the next row's top 16px (the content's padding) above where the page has it.
async function pastFocused(edge: (box: DOMRect, view: DOMRect) => number) {
  const scroller = await open();
  flushSync(() => jump(scroller, 6000));
  await expect.poll(() => scroller.querySelectorAll("[data-ouro=message]").length).toBeGreaterThan(3);
  const row = scroller.querySelectorAll<HTMLElement>("[data-ouro=message]")[2]!;
  row.tabIndex = -1;
  await act(async () => row.focus());
  flushSync(() => jump(scroller, 0));
  await expect.poll(() => scroller.querySelector(`#${row.id}`) !== null && outsideView(scroller).length).toBeGreaterThan(10);
  const frames = holdFrames();
  const kept = scroller.querySelector<HTMLElement>(`#${row.id}`)!;
  flushSync(() => jump(scroller, scroller.scrollTop + edge(kept.getBoundingClientRect(), scroller.getBoundingClientRect())));
  const drawn = outsideView(scroller).filter((message) => message.id !== row.id).length;
  frames.release();
  return drawn;
}

it("draws the view first when the kept row ends exactly at the view's top", async () => {
  expect(await pastFocused((box, view) => box.bottom - view.top)).toBeLessThan(5);
});

it("keeps the drawn band when the kept row reaches one pixel into the view's top", async () => {
  expect(await pastFocused((box, view) => box.bottom - view.top - 1)).toBeGreaterThan(10);
});

it("draws the view first when the kept row starts exactly at the view's bottom", async () => {
  expect(await pastFocused((box, view) => box.top - view.bottom - 16)).toBeLessThan(5);
});

it("keeps the drawn band when the kept row starts one pixel inside the view's bottom", async () => {
  expect(await pastFocused((box, view) => box.top - view.bottom - 15)).toBeGreaterThan(10);
});

it("draws a reader's scroll that leaves a drawn row in view as the view first, then the overscan", async () => {
  const scroller = await open();
  // Walk down a view at a time so every row on the way is measured, then come back to the top.
  for (let top = 300; top <= 1800; top += 300) {
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 700 }));
    flushSync(() => jump(scroller, top));
    await expect.poll(() => [...scroller.querySelectorAll("[data-ouro=message]")].some((row) => row.getBoundingClientRect().bottom >= scroller.getBoundingClientRect().bottom)).toBe(true);
  }
  flushSync(() => jump(scroller, 0));
  await expect.poll(() => scroller.querySelector("#m0") !== null && outsideView(scroller).length > 10).toBe(true);
  const count = () => scroller.querySelectorAll("[data-ouro=message]").length;
  const drawn = count();
  const frames = holdFrames();
  scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 700 }));
  flushSync(() => jump(scroller, scroller.scrollTop + 700));
  // The view is ten 40px rows: the overscan below and above it draws a view's height a frame.
  const exposed = () => count() - drawn;
  expect(exposed()).toBeLessThanOrEqual(6);
  flushSync(() => frames.step());
  // The first frame draws no more than a view's height of the rows the scroll exposed (7 of the 12), the next the rest.
  await act(async () => frames.step(16));
  expect(exposed()).toBeLessThanOrEqual(10);
  frames.release();
  await expect.poll(exposed).toBeGreaterThanOrEqual(12);
});

async function firstScrollSlice(rowHeight: number, walkTo: number, outside: number) {
  const scroller = await open(undefined, 400, false, undefined, undefined, rowHeight);
  for (let top = 300; top <= walkTo; top += 300) {
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 700 }));
    flushSync(() => jump(scroller, top));
    await expect.poll(() => [...scroller.querySelectorAll("[data-ouro=message]")].some((row) => row.getBoundingClientRect().bottom >= scroller.getBoundingClientRect().bottom)).toBe(true);
  }
  flushSync(() => jump(scroller, 0));
  await expect.poll(() => scroller.querySelector("#m0") !== null && outsideView(scroller).length > outside).toBe(true);
  const count = () => scroller.querySelectorAll("[data-ouro=message]").length;
  // The rows the walk back left drawing settle before the count is taken, so the count is the scroll's alone.
  let steady = 0;
  let last = -1;
  await expect.poll(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    steady = count() === last ? steady + 1 : 0;
    last = count();
    return steady >= 5;
  }).toBe(true);
  const ids = () => [...scroller.querySelectorAll("[data-ouro=message]")].map((row) => row.id);
  const drawn = ids();
  const frames = holdFrames();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 700 }));
    flushSync(() => jump(scroller, scroller.scrollTop + 700));
    // The frame queues the draw as a task. A second frame can run before that task in WebKit (#7074).
    flushSync(() => frames.step());
    expect(ids()).toEqual(drawn);
    await act(() => vi.advanceTimersByTime(0));
    const after = ids();
    return { added: after.length - drawn.length, mounted: after.filter((id) => !drawn.includes(id)) };
  } finally {
    vi.useRealTimers();
    frames.release();
  }
}

it("draws the rows a reader's scroll exposed up to the view's height, and the row that reaches it", async () => {
  // Four rows reach the view's height exactly (100px a row in a 400px view).
  expect(await firstScrollSlice(84, 3000, 3)).toEqual({ added: 4, mounted: ["m12", "m13", "m14", "m15"] });
});

async function checkRoundedFirstRow(round: (box: DOMRect) => void) {
  const read = Element.prototype.getBoundingClientRect;
  const spy = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const box = read.call(this);
    if (this.id === "m0") round(box);
    return box;
  });
  try {
    expect(await firstScrollSlice(84, 3000, 3)).toEqual({ added: 4, mounted: ["m12", "m13", "m14", "m15"] });
    expect(document.getElementById("m19")).toBeNull();
  } finally {
    spy.mockRestore();
  }
}

it("keeps spring rounding from drawing an extra row at the overscan edge", async () => {
  // The first row places the whole band. Its transformed box can round in opposite directions before and after the scroll.
  await checkRoundedFirstRow((box) => {
    box.y += box.bottom < 0 ? -0.001 : 0.001;
  });
});

it("keeps the first scroll slice contiguous when a spring rounds a row's height down", async () => {
  await checkRoundedFirstRow((box) => {
    // Chromium reported this height for the same 84px row after it scrolled above the view (#7150).
    if (box.bottom < 0) box.height = 83.99993896484375;
  });
});

it("draws one row of those a reader's scroll exposed when the first is taller than the view", async () => {
  expect(await firstScrollSlice(484, 9000, 0)).toEqual({ added: 1, mounted: ["m3"] });
});

it("keeps the reader's place when deleting trailing rows reveals an existing unmounted user message, while still following newly sent user messages", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const renderList = (ids: number[]) => (
    <MessageList label="Conversation" style={{ height: 300 }}>
      {ids.map((id) => (
        <Message key={id} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "You"}>
          {`Message ${id}: ${"step ".repeat(12)}`}
        </Message>
      ))}
    </MessageList>
  );
  const frames = holdFrames();
  try {
    const initial = Array.from({ length: 200 }, (_, id) => id);
    await act(async () => root.render(renderList(initial)));
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    // Jump up before any widen frame fires moves(), so only open()'s key set knows m194 already existed.
    flushSync(() => jump(scroller, 0));
    expect(scroller.querySelector("#m194")).toBeNull();
    await act(async () => root.render(renderList(initial.slice(0, 195))));
    expect(scroller.querySelector("#m194")).not.toBeNull();
    expect(scroller.scrollTop).toBeLessThan(100);
  } finally {
    frames.release();
  }
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  // Append a later user+assistant pair with keys absent at open() so only moves() records them, then scroll far up and remove the assistant.
  flushSync(() => jump(scroller, scroller.scrollHeight));
  const withPair = [...Array.from({ length: 195 }, (_, id) => id), 200, 201];
  await act(async () => root.render(renderList(withPair)));
  flushSync(() => jump(scroller, 0));
  await expect.poll(() => scroller.querySelector("#m200")).toBeNull();
  await act(async () => root.render(renderList(withPair.slice(0, -1))));
  expect(scroller.querySelector("#m200")).not.toBeNull();
  expect(scroller.scrollTop).toBeLessThan(100);
  // A brand-new user message appended while scrolled up still follows to the end.
  await act(async () => root.render(renderList([...withPair.slice(0, -1), 202])));
  await expect.poll(() => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeLessThanOrEqual(4);
});

it("follows a user message appended inside an already-mounted last slot while scrolled up", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const ids = Array.from({ length: 199 }, (_, id) => id);
  const renderList = (withReply: boolean) => (
    <MessageList label="Conversation" style={{ height: 300 }}>
      {ids.map((id) => (
        <Message key={id} id={`m${id}`} role="assistant" name="Ouro">
          {`Message ${id}: ${"step ".repeat(12)}`}
        </Message>
      ))}
      <div key="tail">
        <Message id="t0" role="assistant" name="Ouro">
          Opening reply
        </Message>
        {withReply && (
          <Message id="t1" role="user" name="You">
            Follow-up inside the same slot
          </Message>
        )}
      </div>
    </MessageList>
  );
  await act(async () => root.render(renderList(false)));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  flushSync(() => jump(scroller, 0));
  await expect.poll(() => scroller.querySelector("#m0")).not.toBeNull();
  await act(async () => root.render(renderList(true)));
  await expect.poll(() => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeLessThanOrEqual(4);
});
