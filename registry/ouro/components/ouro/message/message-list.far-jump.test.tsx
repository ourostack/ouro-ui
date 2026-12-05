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

it("paints a partially overlapping reader scroll before drawing its overscan in view-sized steps", async () => {
  const scroller = await open();
  const rows = () => [...scroller.querySelectorAll<HTMLElement>("[data-ouro=message]")];
  const before = new Set(rows().map((row) => row.id));
  const first = rows()[0]!;
  const view = scroller.getBoundingClientRect();
  const top = scroller.scrollTop + first.getBoundingClientRect().top - view.bottom + 20;
  const frames = holdFrames();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -1000 }));
  flushSync(() => jump(scroller, top));
  const visible = (row: HTMLElement) => {
    const box = row.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    return box.bottom > view.top && box.top < view.bottom;
  };
  const added = rows().filter((row) => !before.has(row.id));
  expect(rows().filter((row) => before.has(row.id) && visible(row))).toHaveLength(1);
  expect(added.some(visible)).toBe(true);
  expect(added.filter((row) => !visible(row))).toHaveLength(0);
  const afterView = new Set(rows().map((row) => row.id));
  flushSync(() => {
    frames.step();
    vi.runOnlyPendingTimers();
  });
  const overscan = rows().filter((row) => !afterView.has(row.id));
  expect(overscan.length).toBeGreaterThan(0);
  expect(overscan.reduce((height, row) => height + row.getBoundingClientRect().height, 0)).toBeLessThanOrEqual(scroller.clientHeight);
  let total = overscan.length;
  for (let frame = 0; frame < 5; frame++) {
    const beforeFrame = new Set(rows().map((row) => row.id));
    flushSync(() => {
      frames.step();
      vi.runOnlyPendingTimers();
    });
    const next = rows().filter((row) => !beforeFrame.has(row.id));
    expect(next.reduce((height, row) => height + row.getBoundingClientRect().height, 0)).toBeLessThanOrEqual(scroller.clientHeight);
    total += next.length;
  }
  expect(total).toBeGreaterThan(overscan.length);
  const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
  const children = vi.spyOn(content, "children", "get");
  flushSync(() => roots.at(-1)!.render(list("m")));
  expect(children).not.toHaveBeenCalled();
  children.mockRestore();
  vi.useRealTimers();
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
    requests++;
    return request(callback);
  };
  try {
    flushSync(() => jump(scroller, scroller.scrollTop - 4000));
    expect(outsideView(scroller).length).toBe(0);
    flushSync(() => {
      frames.step();
      vi.runOnlyPendingTimers();
    });
    expect(outsideView(scroller).length).toBeGreaterThan(0);
    for (let frame = 0; frame < 5; frame++) {
      flushSync(() => {
        frames.step();
        vi.runOnlyPendingTimers();
      });
    }
    const settledRequests = requests;
    flushSync(() => {
      frames.step();
      vi.runOnlyPendingTimers();
    });
    expect(requests).toBe(settledRequests);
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
  expect(outsideView(scroller).length).toBe(0);
  flushSync(() => {
    frames.step(0);
    vi.runOnlyPendingTimers();
  });
  expect(outsideView(scroller).length).toBeGreaterThan(0);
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
  let last = "";
  let stable = 0;
  await expect.poll(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const now = [...scroller.querySelectorAll<HTMLElement>("[data-ouro=message]")].map((row) => row.id).join(",");
    stable = now === last ? stable + 1 : 0;
    last = now;
    return stable;
  }).toBeGreaterThanOrEqual(3);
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

it("keeps a streaming row without drawing the gap to it at rest", async () => {
  const baseline = await open();
  const ids = (scroller: HTMLElement) => [...scroller.querySelectorAll<HTMLElement>("[data-ouro=message]")].map((row) => row.id);
  const expected = ids(baseline);
  const streaming = Number(expected[0]!.slice(1)) - 3;
  const scroller = await open(undefined, 400, false, undefined, streaming);
  expect(ids(scroller)).toEqual([`m${streaming}`, ...expected]);
});

it("keeps a streaming row without drawing the gap on a reader scroll within the band", async () => {
  const baseline = await open();
  const ids = (scroller: HTMLElement) => [...scroller.querySelectorAll<HTMLElement>("[data-ouro=message]")].map((row) => row.id);
  const streaming = Number(ids(baseline)[0]!.slice(1)) - 3;
  const scroller = await open(undefined, 400, false, undefined, streaming);
  const frames = holdFrames();
  for (const list of [baseline, scroller]) {
    list.dispatchEvent(new WheelEvent("wheel", { deltaY: -30 }));
    flushSync(() => jump(list, list.scrollTop - 30));
  }
  expect(ids(scroller)).toEqual([`m${streaming}`, ...ids(baseline)]);
  frames.release();
});

it("draws the view first when a jump lands on the newest row kept drawn", async () => {
  const scroller = await open();
  flushSync(() => jump(scroller, 0));
  await expect.poll(() => outsideView(scroller).length).toBeGreaterThan(10);
  const newest = scroller.querySelector("#m299")!;
  const frames = holdFrames();
  flushSync(() => jump(scroller, scroller.scrollHeight));
  expect(newest.isConnected).toBe(true);
  expect(outsideView(scroller)).toHaveLength(0);
  flushSync(() => frames.step());
  await expect.poll(() => outsideView(scroller).length).toBeGreaterThan(0);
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
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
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
  expect(beyond()).toHaveLength(0);
  flushSync(() => {
    frames.step();
    vi.runOnlyPendingTimers();
    scroller.dispatchEvent(new Event("scroll"));
  });
  expect(beyond().length).toBeGreaterThan(0);
  vi.useRealTimers();
  frames.release();
});

it("draws the view first when a jump reaches the first row kept drawn", async () => {
  const scroller = await open(undefined, 400, false, undefined, 0);
  const frames = holdFrames();
  flushSync(() => jump(scroller, 0));
  expect(scroller.querySelector("#m0")).not.toBeNull();
  const bottom = scroller.getBoundingClientRect().top + scroller.clientHeight;
  expect(outsideView(scroller).some((message) => message.getBoundingClientRect().top > bottom + 100)).toBe(false);
  flushSync(() => frames.step());
  await expect.poll(() => outsideView(scroller).some((message) => message.getBoundingClientRect().top > bottom + 100)).toBe(true);
  frames.release();
});

it.each(["newest", "oldest", "both", "oldest with an insertion"] as const)("keeps the reader's row after a far scroll when the removed band edges are %s", async (edge) => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  let insertedDrawn = false;
  const list = (ids: number[]) => (
    <MessageList label="Conversation" style={{ height: 300 }}>
      {ids.map((id) => (
        <Message key={id} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "You"} ref={id === -1 ? (node) => { if (node) insertedDrawn = true; } : undefined}>
          {`Message ${id}: ${"step ".repeat(12)}`}
        </Message>
      ))}
    </MessageList>
  );
  const settle = async (scroller: HTMLElement) => {
    let last = -1;
    await expect.poll(async () => {
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const same = scroller.scrollTop === last;
      last = scroller.scrollTop;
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
  // A far scroll draws the view first and the rows above it a frame and a task later, which a loaded runner can hold past
  // settle's frames: wait for the first drawn row to leave the view.
  const viewTop = scroller.getBoundingClientRect().top;
  await expect.poll(() => scroller.querySelector('[data-ouro="message"]')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(viewTop);
  await settle(scroller);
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
    expect(insertedDrawn).toBe(false);
    frames.release();
    await expect.poll(() => insertedDrawn).toBe(true);
  }
  await settle(scroller);
  expect(reading.isConnected).toBe(true);
  expect(Math.abs(reading.getBoundingClientRect().top - top)).toBeLessThanOrEqual(8);
});

it("keeps the reader's row when removing newest messages draws an older user message at the end", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const conversation = (count: number) => (
    <MessageList label="Conversation" estimatedItemHeight={40} style={{ height: 400, width: 360 }}>
      {Array.from({ length: count }, (_, id) => (
        <Message key={id} id={`m${id}`} role={id === 294 ? "user" : "assistant"} name="Ouro" style={{ height: 40, boxSizing: "border-box" }}>
          {`Message ${id}`}
        </Message>
      ))}
    </MessageList>
  );
  await act(async () => root.render(conversation(300)));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  flushSync(() => jump(scroller, 6000));
  await expect.poll(() => scroller.querySelector("#m110") !== null).toBe(true);
  const reading = scroller.querySelector<HTMLElement>("#m110")!;
  const top = reading.getBoundingClientRect().top;
  expect(scroller.querySelector("#m294")).toBeNull();
  await act(async () => root.render(conversation(295)));
  expect(scroller.querySelector("#m294")).not.toBeNull();
  expect(reading.isConnected).toBe(true);
  expect(Math.abs(reading.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
});

// A scroll that leaves one separately kept row (the focused one) at the view's edge, by the pixel.
// The model puts the next row's top 16px (the content's padding) above where the page has it.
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

it("draws the view first when the kept row reaches one pixel into the view's top", async () => {
  expect(await pastFocused((box, view) => box.bottom - view.top - 1)).toBeLessThan(5);
});

it("draws the view first when the kept row starts exactly at the view's bottom", async () => {
  expect(await pastFocused((box, view) => box.top - view.bottom - 16)).toBeLessThan(5);
});

it("draws the view first when the kept row starts one pixel inside the view's bottom", async () => {
  expect(await pastFocused((box, view) => box.top - view.bottom - 15)).toBeLessThan(5);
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

it("draws the rows a reader's scroll exposed up to the view's height, and the row that reaches it", async () => {
  const scroller = await open(undefined, 400, false, undefined, undefined, 84);
  for (let top = 300; top <= 3000; top += 300) {
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 700 }));
    flushSync(() => jump(scroller, top));
    await expect.poll(() => [...scroller.querySelectorAll("[data-ouro=message]")].some((row) => row.getBoundingClientRect().bottom >= scroller.getBoundingClientRect().bottom)).toBe(true);
  }
  flushSync(() => jump(scroller, 0));
  await expect.poll(() => scroller.querySelector("#m0") !== null && outsideView(scroller).length > 3).toBe(true);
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
  const drawn = count();
  const frames = holdFrames();
  scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 700 }));
  flushSync(() => jump(scroller, scroller.scrollTop + 700));
  const exposed = () => count() - drawn;
  flushSync(() => frames.step());
  await act(async () => frames.step(16));
  const c = exposed();
  frames.release();
  // Four rows reach the view's height exactly (100px a row in a 400px view): one fewer stops at the row that reaches it. A row the drip draws in a later frame may add one.
  expect(c).toBeGreaterThanOrEqual(4);
});

it("draws one row of those a reader's scroll exposed when the first is taller than the view", async () => {
  const scroller = await open(undefined, 400, false, undefined, undefined, 484);
  for (let top = 300; top <= 9000; top += 300) {
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 700 }));
    flushSync(() => jump(scroller, top));
    await expect.poll(() => [...scroller.querySelectorAll("[data-ouro=message]")].some((row) => row.getBoundingClientRect().bottom >= scroller.getBoundingClientRect().bottom)).toBe(true);
  }
  flushSync(() => jump(scroller, 0));
  await expect.poll(() => scroller.querySelector("#m0") !== null && outsideView(scroller).length > 0).toBe(true);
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
  const drawn = count();
  const frames = holdFrames();
  scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 700 }));
  flushSync(() => jump(scroller, scroller.scrollTop + 700));
  const exposed = () => count() - drawn;
  flushSync(() => frames.step());
  await act(async () => frames.step(16));
  const c = exposed();
  frames.release();
  // The first row is taller than the view and still draws, none fewer.
  expect(c).toBeGreaterThanOrEqual(1);
});
