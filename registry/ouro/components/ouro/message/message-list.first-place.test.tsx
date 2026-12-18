import { createRef, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, type MessageListActions } from "@/registry/ouro/components/ouro/message/message-list";

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

const roots: Root[] = [];
const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) flushSync(() => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

const mountHost = () => {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  return { host, root };
};

const listOf = (ids: number[], initialAnchor?: string, height = 200) => (
  <MessageList label="Conversation" estimatedItemHeight={40} initialAnchor={initialAnchor} style={{ height, width: 360 }}>
    {ids.map((id) => (
      <Message key={id} id={`m${id}`} role="assistant" name="Ouro">{`Message ${id}`}</Message>
    ))}
  </MessageList>
);

const spyPlaceReads = () => {
  const placed: string[] = [];
  const read = Element.prototype.getBoundingClientRect;
  const spy = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const stack = new Error().stack ?? "";
    if (this.hasAttribute("data-ouro-message-list-scroller") && /(?:at place |\bplace@)/.test(stack)) placed.push(stack);
    return read.call(this);
  });
  return { placed, restore: () => spy.mockRestore() };
};

const openingList = (windowing: boolean, count = 40, actionsRef?: React.RefObject<MessageListActions | null>) => (
  <MessageList label="Conversation" actionsRef={actionsRef} windowing={windowing} springy={false} style={{ height: 300, width: 360 }}>
    {Array.from({ length: count }, (_, id) => (
      <Message key={id} id={`m${id}`} role="assistant" name="Ana" style={{ height: 80 }}>
        {`Message ${id}`}
      </Message>
    ))}
  </MessageList>
);

it.each([false, true])("reuses the anchor boxes already read for the opening scroll, windowing %s", async (windowing) => {
  const { root, host } = mountHost();
  const reads = new Map<Event, string[]>();
  const observe = (event: Event) => {
    if (event.isTrusted && event.target instanceof Element && host.contains(event.target) && event.target.hasAttribute("data-ouro-message-list-scroller")) reads.set(event, []);
  };
  const read = Element.prototype.getBoundingClientRect;
  const spy = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const active = window.event && reads.get(window.event);
    if (active && host.contains(this)) {
      const stack = new Error().stack ?? "";
      const owner = stack.includes("keepAnchor") ? "anchor" : /(?:at place |\bplace@)/.test(stack) ? "place" : stack.includes("windowSync") ? "band" : "other";
      active.push(`${owner}:${this.id || this.getAttribute("data-ouro-part") || this.tagName}`);
    }
    return read.call(this);
  });
  window.addEventListener("scroll", observe, true);
  try {
    flushSync(() => root.render(openingList(windowing)));
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await expect.poll(() => reads.size).toBeGreaterThan(0);
    const opening = [...reads.values()][0]!;
    const scrolled = new Promise<void>((done) => scroller.addEventListener("scroll", () => done(), { once: true }));
    reads.clear();
    scroller.scrollTop = 0;
    await scrolled;
    const reader = [...reads.values()][0]!;
    const sample = JSON.stringify({ windowing, opening, reader });
    expect(reader.length, sample).toBeGreaterThan(0);
    expect(opening.filter((id) => id.startsWith("anchor:")), sample).toEqual([]);
    expect(opening.length, sample).toBeLessThan(reader.length / 2);
  } finally {
    window.removeEventListener("scroll", observe, true);
    spy.mockRestore();
  }
});

it("handles a reader move coalesced with the opening scroll before the first frame", async () => {
  const { root, host } = mountHost();
  flushSync(() => root.render(openingList(false)));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  expect(scroller.scrollTop).toBeGreaterThan(800);
  const seen = new Promise<void>((done) => scroller.addEventListener("scroll", () => done(), { once: true }));
  scroller.scrollTop = 800;
  await seen;
  await frame();
  expect(scroller.scrollTop).toBe(800);
  const stop = scroller.querySelector<HTMLElement>('article[tabindex="0"]')!;
  const before = stop.getBoundingClientRect().top;
  expect(before).toBeGreaterThanOrEqual(scroller.getBoundingClientRect().top);
  expect(stop.getBoundingClientRect().bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().bottom);
  flushSync(() => root.render(openingList(false, 41)));
  await frame();
  expect(scroller.scrollTop).toBe(800);
  expect(stop.getBoundingClientRect().top).toBe(before);
});

it.each(["wheel", "move", "jump", "return", "later write"])("takes fresh anchors for a %s instead of reusing the opening snapshot", async (change) => {
  const { root, host } = mountHost();
  const actions = createRef<MessageListActions>();
  flushSync(() => root.render(openingList(false, 40, actions)));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  const read = scroller.getClientRects.bind(scroller);
  let samples = 0;
  const spy = vi.spyOn(scroller, "getClientRects").mockImplementation(() => {
    if (window.event?.type === "scroll" && new Error().stack?.includes("keepAnchor")) samples++;
    return read();
  });
  try {
    if (change === "later write") {
      await frame();
      await frame();
      samples = 0;
    }
    const event = new Promise<void>((done) => scroller.addEventListener("scroll", () => done(), { once: true }));
    if (change === "wheel") scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    else if (change === "later write") {
      host.querySelector<HTMLElement>("#m39")!.style.height = "180px";
      actions.current!.holdPlace();
    } else {
      const bottom = scroller.scrollTop;
      scroller.scrollTop = 800;
      actions.current!.holdPlace();
      if (change === "jump") actions.current!.jumpToNewest();
      if (change === "return") {
        // Return to the original write before the browser reports the intermediate place we held.
        scroller.scrollTop = bottom;
        scroller.dispatchEvent(new Event("scroll"));
      }
    }
    await event;
    expect(samples).toBeGreaterThan(0);
  } finally {
    spy.mockRestore();
  }
});

it.each(["scrollTo", "scrollBy", "keydown", "pointerdown", "touchstart", "no input", "stay after delivery"])("keeps a same-position %s before the opening event from using stale row heights", async (input) => {
  const { root, host } = mountHost();
  const actions = createRef<MessageListActions>();
  flushSync(() => root.render(openingList(false, 40, actions)));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  const newest = host.querySelector<HTMLElement>("#m39")!;
  const top = scroller.scrollTop;
  const range = scroller.scrollHeight;
  if (input !== "stay after delivery") actions.current!.stay();
  if (input === "scrollTo") scroller.scrollTo(0, top);
  else if (input === "scrollBy") scroller.scrollBy(0, 0);
  else if (input !== "no input" && input !== "stay after delivery") scroller.dispatchEvent(new Event(input, { bubbles: true }));
  // Two rows changed height in opposite directions. Neither the scroll range nor the
  // reported position distinguishes this frame from the one the list opened at.
  host.querySelector<HTMLElement>("#m0")!.style.height = "40px";
  newest.style.height = "120px";
  expect(scroller.scrollHeight).toBe(range);
  expect(scroller.scrollTop).toBe(top);
  const before = newest.getBoundingClientRect().top;
  scroller.dispatchEvent(new Event("scroll"));
  if (input === "stay after delivery") actions.current!.stay();
  actions.current!.holdPlace();
  expect(newest.getBoundingClientRect().top).toBe(before);
  expect(scroller.scrollTop).toBe(top);
});

it("takes fresh anchors after a jump to the newest message, even though the list wrote the scroll", async () => {
  const { root, host } = mountHost();
  const actions = createRef<MessageListActions>();
  flushSync(() => root.render(openingList(false, 40, actions)));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  const nextScroll = () => new Promise<void>((done) => scroller.addEventListener("scroll", () => done(), { once: true }));
  await frame();
  await frame();
  const up = nextScroll();
  scroller.scrollTop = 400;
  await up;
  const back = nextScroll();
  actions.current!.jumpToNewest();
  await back;
  actions.current!.stay();
  const newest = host.querySelector<HTMLElement>("#m39")!;
  const before = newest.getBoundingClientRect().top;
  host.querySelector<HTMLElement>("#m32")!.style.height = "180px";
  actions.current!.holdPlace();
  expect(newest.getBoundingClientRect().top).toBe(before);
});

it("takes its first Tab stop without reading the layout in the commit that mounts it, and settles it in the frame", async () => {
  const { host, root } = mountHost();
  const { placed, restore } = spyPlaceReads();
  const ids = Array.from({ length: 20 }, (_, i) => i);
  try {
    flushSync(() => root.render(listOf(ids, "m0")));
    const stops = () => [...host.querySelectorAll<HTMLElement>("[data-ouro-part=item]")].filter((m) => m.tabIndex === 0);
    expect(placed).toEqual([]);
    expect(stops().map((m) => m.id)).toEqual(["m19"]);
    restore();
    await frame();
    await frame();
    // Once the frame runs place(tops), the Tab stop moves from the newest item to a visible message near initialAnchor.
    expect(stops()).toHaveLength(1);
    expect(stops()[0]!.id).not.toBe("m19");
    // Removing the current Tab stop after mount runs else place(list) via MutationObserver rather than jumping back to the newest item.
    const currentId = Number(stops()[0]!.id.slice(1));
    flushSync(() => root.render(listOf(ids.filter((id) => id !== currentId), "m0")));
    await expect.poll(() => stops().map((m) => m.id)).toHaveLength(1);
    expect(stops()[0]!.id).not.toBe("m19");
  } finally {
    restore();
  }
});

it("waits for the first non-empty message commit before marking the list mounted", async () => {
  const { host, root } = mountHost();
  const { placed, restore } = spyPlaceReads();
  try {
    flushSync(() => root.render(listOf([], undefined, 400)));
    flushSync(() => root.render(listOf([0, 1, 2], undefined, 400)));
    // MutationObserver invokes sync() in the microtask after the first non-empty commit, before the next animation frame.
    await Promise.resolve();
    const stops = () => [...host.querySelectorAll<HTMLElement>("[data-ouro-part=item]")].filter((m) => m.tabIndex === 0);
    expect(placed).toEqual([]);
    expect(stops().map((m) => m.id)).toEqual(["m2"]);
    // Once the animation frame fires on a non-overflowing list (no scroll event), place(tops) settles the Tab stop.
    await frame();
    await frame();
    expect(placed.length).toBeGreaterThanOrEqual(1);
  } finally {
    restore();
  }
});

it("runs the scheduled first-frame placement on a non-overflowing initial mount", async () => {
  const { root } = mountHost();
  const { placed, restore } = spyPlaceReads();
  try {
    flushSync(() => root.render(listOf([0, 1, 2], undefined, 400)));
    expect(placed).toEqual([]);
    await frame();
    await frame();
    expect(placed.length).toBeGreaterThanOrEqual(1);
  } finally {
    restore();
  }
});

it("cancels the scheduled first-frame placement if unmounted before the frame", async () => {
  const { root } = mountHost();
  const { placed, restore } = spyPlaceReads();
  try {
    flushSync(() => root.render(listOf([0, 1, 2], undefined, 400)));
    expect(placed).toEqual([]);
    flushSync(() => root.unmount());
    await frame();
    await frame();
    expect(placed).toEqual([]);
  } finally {
    restore();
  }
});

it("skips a display:none newest message on mount and falls back to the last item if every item is hidden", () => {
  const { host, root } = mountHost();
  const { placed, restore } = spyPlaceReads();
  try {
    flushSync(() =>
      root.render(
        <MessageList label="Conversation" estimatedItemHeight={40} style={{ height: 400, width: 360 }}>
          <Message key={0} id="m0" role="assistant" name="Ouro">Message 0</Message>
          <Message key={1} id="m1" role="assistant" name="Ouro">Message 1</Message>
          <Message key={2} id="m2" role="assistant" name="Ouro" style={{ display: "none" }}>Message 2</Message>
        </MessageList>,
      ),
    );
    const stops = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>("[data-ouro-part=item]")].filter((m) => m.tabIndex === 0);
    expect(placed).toEqual([]);
    expect(stops(host).map((m) => m.id)).toEqual(["m1"]);

    const second = mountHost();
    flushSync(() =>
      second.root.render(
        <MessageList label="Conversation" estimatedItemHeight={40} style={{ height: 400, width: 360 }}>
          <Message key={0} id="h0" role="assistant" name="Ouro" style={{ display: "none" }}>Hidden 0</Message>
          <Message key={1} id="h1" role="assistant" name="Ouro" style={{ display: "none" }}>Hidden 1</Message>
          <Message key={2} id="h2" role="assistant" name="Ouro" style={{ display: "none" }}>Hidden 2</Message>
        </MessageList>,
      ),
    );
    expect(placed).toEqual([]);
    expect(stops(second.host).map((m) => m.id)).toEqual(["h2"]);
  } finally {
    restore();
  }
});

it("cancels first-frame placement when children update or a nested group appends before the frame", async () => {
  const { host, root } = mountHost();
  const list = (hide: boolean) => (
    <MessageList label="Conversation" style={{ height: 300, width: 360 }}>
      <Message key={0} id="c0" role="assistant" name="Ouro">Message 0</Message>
      <Message key={1} id="c1" role="assistant" name="Ouro" style={hide ? { display: "none" } : undefined}>Message 1</Message>
    </MessageList>
  );
  flushSync(() => root.render(list(false)));
  expect(host.querySelector("#c1")!.getAttribute("tabindex")).toBe("0");
  flushSync(() => root.render(list(true)));
  await frame();
  await frame();
  expect(host.querySelector("#c1")!.getAttribute("tabindex")).toBe("0");

  let append!: () => void;
  const bindAppend = (fn: () => void) => {
    append = fn;
  };
  function Group({ onReady }: { onReady: (fn: () => void) => void }) {
    const [count, setCount] = useState(2);
    useLayoutEffect(() => onReady(() => setCount(3)), [onReady]);
    return (
      <section aria-label="Today">
        {Array.from({ length: count }, (_, i) => (
          <Message key={i} id={`g${i}`} role="assistant" name="Ouro">{`Group ${i}`}</Message>
        ))}
      </section>
    );
  }
  const second = mountHost();
  const stableGroup = <Group onReady={bindAppend} />;
  flushSync(() =>
    second.root.render(
      <MessageList label="Conversation" style={{ height: 300, width: 360 }}>
        {stableGroup}
      </MessageList>,
    ),
  );
  flushSync(() => append());
  await frame();
  await frame();
  expect(second.host.querySelector("#g1")!.getAttribute("tabindex")).toBe("0");
  expect(second.host.querySelector("#g2")!.getAttribute("tabindex")).toBe("-1");
});
