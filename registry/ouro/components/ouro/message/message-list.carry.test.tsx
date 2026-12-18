import { createRef, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, type MessageListActions } from "@/registry/ouro/components/ouro/message/message-list";
import { holdFrames } from "@/registry/ouro/lib/ouro/testing/frames";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
let mounted: Element[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

interface Item {
  id: number;
  text: string;
  tall?: number;
}

const conversation = (count: number, from = 0): Item[] => Array.from({ length: count }, (_, offset) => ({ id: from + offset, text: `Message ${from + offset}` }));

function Chat({ items, actionsRef, windowing, springy }: { items: Item[]; actionsRef?: React.Ref<MessageListActions>; windowing?: boolean; springy?: boolean }) {
  return (
    <MessageList label="Conversation" style={{ height: 400, width: 360 }} actionsRef={actionsRef} windowing={windowing} springy={springy}>
      {items.map((item) => (
        <Message key={item.id} id={`m${item.id}`} role={item.id % 2 ? "assistant" : "user"} name={item.id % 2 ? "Ouro" : "Ana"}>
          {item.tall === undefined ? item.text : <div style={{ height: item.tall }} />}
        </Message>
      ))}
    </MessageList>
  );
}

const span = (from: number, count: number) => Array.from({ length: count }, (_, at) => from + at);

function ShortRows({ ids }: { ids: number[] }) {
  return (
    <MessageList label="Conversation" style={{ height: 400, width: 360 }}>
      {ids.map((id) => (
        <Message key={String(id)} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: 8 + ((((id * 37) % 9) + 9) % 9), boxSizing: "border-box" }}>
          {`Message ${id}`}
        </Message>
      ))}
    </MessageList>
  );
}

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
const messages = (scroller: HTMLElement) => [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
const ids = (scroller: HTMLElement) => messages(scroller).map((message) => Number(message.id.slice(1)));
const distanceFromBottom = (scroller: HTMLElement) => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
const ROUNDING = 2;

async function settle(scroller: HTMLElement) {
  const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]");
  let last = "";
  await expect
    .poll(async () => {
      await frame();
      const now = `${scroller.scrollTop}|${scroller.scrollHeight}|${ids(scroller).join(",")}|${content?.style.translate}|${content?.style.marginBlockStart}`;
      const same = now === last;
      last = now;
      return same;
    })
    .toBe(true);
}

async function scrollTo(scroller: HTMLElement, top: number) {
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  const before = scroller.scrollTop;
  const taken = new Promise<void>((resolve) => scroller.addEventListener("scroll", () => resolve(), { once: true }));
  await act(async () => void (scroller.scrollTop = top));
  if (scroller.scrollTop !== before) await taken;
  await act(async () => void document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" })));
  await settle(scroller);
}

function firstVisible(scroller: HTMLElement): { message: HTMLElement; top: number } {
  const viewTop = scroller.getBoundingClientRect().top;
  const message = messages(scroller).find((node) => node.getBoundingClientRect().top >= viewTop)!;
  return { message, top: message.getBoundingClientRect().top };
}

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  await settle(scroller);
  return {
    host,
    root,
    scroller,
    rerender: async (next: ReactNode) => {
      await act(async () => root.render(next));
      await settle(scroller);
    },
  };
}

describe("MessageList carry and reach", () => {
  it.each(["full", "partial", "slack"])("retakes the anchors after a %s payment and holds the next resize", async (kind) => {
    const chat = (first: number) => (
      <Chat items={conversation(40).map((item) => ({ ...item, tall: item.id ? 80 : first }))} windowing={false} springy={false} />
    );
    const { scroller, rerender } = await render(chat(300));
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    await scrollTo(scroller, kind === "slack" ? 100 : 600);
    let now = 1_000_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    const read = scroller.getClientRects.bind(scroller);
    const sampled: number[] = [];
    vi.spyOn(scroller, "getClientRects").mockImplementation(() => {
      if (window.event?.type === "scroll" && new Error().stack?.includes("keepAnchor")) sampled.push(scroller.scrollTop);
      return read();
    });
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    if (kind === "slack") {
      await rerender(chat(20));
      expect(content.style.marginBlockStart).toBe("180px");
      await scrollTo(scroller, 600);
    } else {
      await rerender(chat(900));
      expect(content.style.translate).not.toBe("");
      if (kind === "partial") {
        // Set the anchor at zero before the upward turn asks the browser to take the carry.
        scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 20 }));
        await scrollTo(scroller, 0);
      }
    }
    const anchor = firstVisible(scroller);
    const paid = new Promise<void>((done) => scroller.addEventListener("scroll", () => done(), { once: true }));
    sampled.length = 0;
    if (kind === "partial") {
      const own = Object.getOwnPropertyDescriptor(scroller, "scrollTop")!;
      Object.defineProperty(scroller, "scrollTop", {
        configurable: true,
        get: () => own.get!.call(scroller),
        set: (value: number) => own.set!.call(scroller, (scroller.scrollTop + value) / 2),
      });
      try {
        scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
      } finally {
        Object.defineProperty(scroller, "scrollTop", own);
      }
      expect(scroller.scrollTop).toBe(300);
      expect(content.style.translate).not.toBe("");
    } else {
      now += 10_000;
      vi.advanceTimersByTime(1000);
    }
    await paid;
    const top = scroller.scrollTop;
    expect(top).toBe(kind === "slack" ? 420 : kind === "partial" ? 300 : 1200);
    expect(anchor.message.getBoundingClientRect().top).toBe(anchor.top);
    const refreshed = sampled.includes(top);
    const reading = firstVisible(scroller);
    await rerender(chat(kind === "slack" ? 100 : 980));
    expect(reading.message.getBoundingClientRect().top).toBe(reading.top);
    expect(refreshed).toBe(true);
  });

  it("draws the content on a layer of its own only while the wheel carries it, so a carry repaints nothing, and gives the layer back once it is paid (#3785)", async () => {
    const { scroller, rerender } = await render(<Chat items={conversation(500)} />);
    await scrollTo(scroller, 3000);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const above = Number(firstVisible(scroller).message.id.slice(1)) - 1;
    expect(getComputedStyle(content).willChange).toBe("auto");
    const clock = { now: 1_000_000 };
    vi.spyOn(performance, "now").mockImplementation(() => clock.now);
    // The wheel turns as the message above the reader grows: the list holds their place by drawing the content up, not by a scroll.
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    await rerender(<Chat items={conversation(500).map((item) => (item.id === above ? { ...item, text: item.text + " more words".repeat(120) } : item))} />);
    expect(content.style.translate).not.toBe("");
    expect(getComputedStyle(content).willChange).toBe("translate");
    // The wheel rests, and the scroll position takes what was carried: the content is drawn where it is, on the scroller's layer.
    clock.now += 10_000;
    await expect.poll(() => content.style.translate).toBe("");
    expect(getComputedStyle(content).willChange).toBe("auto");
  });

  it("keeps what a write mid-wheel did not land drawn by the translate, until a later write lands it", async () => {
    let from = 100;
    const chat = () => <Chat items={conversation(300 - from, from)} windowing={false} />;
    const { scroller, rerender } = await render(chat());
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    let now = 1_000_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    await scrollTo(scroller, 300);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    from -= 20;
    await rerender(chat());
    const held = content.style.translate;
    expect(held).not.toBe("");
    const margin = content.style.marginBlockStart;
    const own = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    let lands = 0.5;
    Object.defineProperty(scroller, "scrollTop", {
      configurable: true,
      get: () => own.get!.call(scroller),
      set: (value: number) => {
        const at = own.get!.call(scroller);
        own.set!.call(scroller, at + (value - at) * (value === 0 ? 1 : lands));
      },
    });
    onTestFinished(() => void delete (scroller as { scrollTop?: number }).scrollTop);
    // The reader reaches the top while the wheel turns: the carry is paid, and the write lands in part.
    await act(async () => void (scroller.scrollTop = 0));
    await expect.poll(() => content.style.translate).not.toBe(held);
    const carriedPx = (value: string) => -Number(/(-?[\d.]+)px$/.exec(value)![1]);
    const landed = scroller.scrollTop;
    expect(landed).toBeGreaterThan(0);
    expect(content.style.marginBlockStart).toBe(margin);
    expect(carriedPx(content.style.translate)).toBeCloseTo(Math.round(carriedPx(held)) - landed, 3);
    // What goes in above meanwhile is still held, so the reader's place stays: the part landed moved the anchors with it.
    const kept = carriedPx(content.style.translate);
    from -= 20;
    await rerender(chat());
    expect(carriedPx(content.style.translate)).toBeGreaterThan(kept);
    // A later write lands in full, and the translate goes.
    lands = 1;
    now += 10_000;
    await expect.poll(() => content.style.translate).toBe("");
  });

  it("keeps the wheel turning through the frame it turned in, however long that frame takes", async () => {
    const { scroller, root } = await render(<Chat items={conversation(500)} />);
    await scrollTo(scroller, 3000);
    await settle(scroller);
    const reading = firstVisible(scroller);
    const above = Number(reading.message.id.slice(1)) - 1;
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    let now = 1_000_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const grown = conversation(500).map((item) => (item.id === above ? { ...item, text: item.text + " more words".repeat(120) } : item));
    const before = scroller.scrollTop;
    // The clock holds the rest timer, so the read below cannot race it: installed after the setup above, which needs real timers.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    // A frame far longer than the rest, in which the wheel turned: its next events would wait behind it, so the wheel still turns.
    await act(async () => {
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
      now += 10_000;
      root.render(<Chat items={grown} />);
    });
    expect(content.style.translate).not.toBe("");
    expect(scroller.scrollTop).toBe(before);
    // A later frame begins with no wheel: it has rested, and the scroll position takes what was held. The rest is a real 80 ms
    // timer the read above would otherwise race on a loaded runner, so the clock holds it until the test lets it run.
    await expect.poll(() => {
      vi.runOnlyPendingTimers();
      return content.style.translate;
    }).toBe("");
    vi.useRealTimers();
    expect(scroller.scrollTop).toBeGreaterThan(before);
    await settle(scroller);
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(ROUNDING);
  });


  it("pays what it carries together with a later change above in one write once the wheel has rested, never in two that each round to whole pixels (#1646)", async () => {
    const { scroller, root } = await render(<Chat items={conversation(500)} />);
    await scrollTo(scroller, 3000);
    await settle(scroller);
    const reading = firstVisible(scroller);
    const above = Number(reading.message.id.slice(1)) - 1;
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    let now = 1_000_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const grown = (words: number) => conversation(500).map((item) => (item.id === above ? { ...item, text: item.text + " more words".repeat(words) } : item));
    const own = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    let writes = 0;
    Object.defineProperty(scroller, "scrollTop", { configurable: true, get: () => own.get!.call(scroller), set: (value: number) => (writes++, own.set!.call(scroller, value)) });
    onTestFinished(() => void delete (scroller as { scrollTop?: number }).scrollTop);
    // The clock holds the rest timer, so only the reader's clock decides whether the wheel has rested.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    await act(async () => {
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
      root.render(<Chat items={grown(6)} />);
    });
    expect(content.style.translate).not.toBe("");
    expect(writes).toBe(0);
    // Advance past the wheel's frame while the clock still says the wheel is turning, so grown(6)'s ResizeObserver
    // settles without paying the carry before the next change above arrives (#6517).
    await frame();
    expect(writes).toBe(0);
    // The wheel has rested, but what it carried is not paid yet: the next change above joins it.
    now += 10_000;
    await act(async () => root.render(<Chat items={grown(12)} />));
    expect(content.style.translate).toBe("");
    expect(writes).toBe(1);
    vi.useRealTimers();
    await settle(scroller);
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(ROUNDING);
  });
  it("lets the hold on the end go at a change once the reader has left it with no wheel turning, so a last message that comes in shorter leaves no room past it", async () => {
    let items = conversation(500).map((item) => ({ ...item, tall: 60 }));
    const { scroller, root } = await render(<Chat items={items} springy={false} />);
    // Up by the scrollbar, well away from the end.
    await scrollTo(scroller, scroller.scrollTop - 1000);
    items = items.map((item, index) => (index === items.length - 1 ? { ...item, tall: 21 } : item));
    await act(async () => root.render(<Chat items={items} springy={false} />));
    await settle(scroller);
    expect(scroller.querySelector<HTMLElement>("[data-ouro-message-list-floor]")!.getAttribute("data-ouro-message-list-floor")).toBe("");
    await scrollTo(scroller, scroller.scrollHeight);
    // The content's 16px padding below the last message, and not the 39px it lost.
    expect(scroller.getBoundingClientRect().bottom - messages(scroller).at(-1)!.getBoundingClientRect().bottom).toBeLessThanOrEqual(16 + ROUNDING);
  });


  it("lets the space go once a shrink above past the top has been paid and the reader has scrolled beyond it", async () => {
    const items = (shrunk: boolean, last: number) =>
      conversation(300).map((item) => ({ ...item, tall: item.id === 0 ? (shrunk ? 20 : 300) : item.id === 299 ? last : 60 }));
    const { scroller, rerender } = await render(<Chat items={items(false, 60)} springy={false} windowing={false} />);
    await scrollTo(scroller, 100);
    let now = 1_000_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    await rerender(<Chat items={items(true, 60)} springy={false} windowing={false} />);
    now += 10_000;
    await frame();
    await settle(scroller);
    await scrollTo(scroller, 600);
    await rerender(<Chat items={items(true, 61)} springy={false} windowing={false} />);
    await settle(scroller);
    expect(scroller.scrollTop).toBeGreaterThan(0);
  });

  it("settles a reveal at a child that has the id as a prop but draws no element with it, saying nothing was shown", async () => {
    const actions = createRef<MessageListActions>();
    function Ghost({ id }: { id: string }) {
      return <p data-ghost={id}>Drawn without its id</p>;
    }
    await render(
      <MessageList label="Conversation" style={{ height: 400, width: 360 }} actionsRef={actions}>
        {[<Ghost key="ghost" id="ghost" />, ...conversation(5).map((item) => <Message key={item.id} id={`m${item.id}`} role="user" name="Ana">{item.text}</Message>)]}
      </MessageList>,
    );
    let found = Promise.resolve(true);
    await act(async () => void (found = actions.current!.reveal("ghost")));
    expect(await found).toBe(false);
  });

  it("drops what is held when the reader goes to the newest, so the end is where the scroll goes", async () => {
    const actions = createRef<MessageListActions>();
    let from = 100;
    const chat = () => <Chat items={conversation(300 - from, from)} windowing={false} actionsRef={actions} />;
    const { scroller, rerender } = await render(chat());
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    vi.spyOn(performance, "now").mockImplementation(() => 1_000_000);
    await scrollTo(scroller, 300);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    from -= 20;
    await rerender(chat());
    expect(content.style.translate).not.toBe("");
    await act(async () => actions.current!.jumpToNewest());
    expect(content.style.translate).toBe("");
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
  });

  it("moves past a day's heading with the arrow keys, drawing the message it reaches", async () => {
    const items = conversation(1000);
    const day = (id: number) => (id % 10 === 0 ? <p key={`day-${id}`}>Day {id / 10}</p> : null);
    function Typing() {
      return null;
    }
    await render(
      <MessageList label="Conversation" style={{ height: 400, width: 360 }} initialAnchor="m200">
        {items.flatMap((item) => [
          day(item.id),
          item.id === 999 ? <Typing key="typing" /> : null,
          <Message key={item.id} id={`m${item.id}`} role={item.id % 2 ? "assistant" : "user"} name={item.id % 2 ? "Ouro" : "Ana"}>
            {item.text}
          </Message>,
        ])}
      </MessageList>,
    );
    await act(async () => document.getElementById("m999")!.focus({ preventScroll: true }));
    await userEvent.keyboard("{ArrowUp}");
    await expect.poll(() => document.activeElement?.id).toBe("m998");
    for (let step = 0; step < 8; step++) await userEvent.keyboard("{ArrowUp}");
    await expect.poll(() => document.activeElement?.id).toBe("m990");
    await userEvent.keyboard("{ArrowUp}");
    await expect.poll(() => document.activeElement?.id).toBe("m989");
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => document.activeElement?.id).toBe("m990");
  });

  it("reveals a child by the key it was given, escaped as React writes it, and starts at an anchor named by one; an id nothing has says no", async () => {
    const actions = createRef<MessageListActions>();
    const rows = (anchor?: string) => (
      <MessageList label="Conversation" style={{ height: 400, width: 360 }} actionsRef={actions} initialAnchor={anchor}>
        {[<p key="older=1">Older messages load above.</p>, ...conversation(300).map((item) => <Message key={`m:${item.id}`} id={`row-${item.id}`} role="user" name="Ana">{item.text}</Message>)]}
      </MessageList>
    );
    const { scroller } = await render(rows("m:150"));
    expect(document.getElementById("row-150")).not.toBeNull();
    let found = Promise.resolve(false);
    await act(async () => void (found = actions.current!.reveal("m:250", { focus: true })));
    expect(await found).toBe(true);
    await settle(scroller);
    expect(document.activeElement?.id).toBe("row-250");
    await act(async () => void (found = actions.current!.reveal("row-251", { block: "start" })));
    expect(await found).toBe(true);
    await act(async () => void (found = actions.current!.reveal("older=1", { block: "start" })));
    expect(await found).toBe(true);
    await act(async () => void (found = actions.current!.reveal("nothing-here")));
    expect(await found).toBe(false);
  });

  it("draws a conversation that comes with another heightCache from that map, not from the heights measured for the one before", async () => {
    const list = (name: string, cache: Map<string, number>) => (
      <MessageList conversation={name} label="Conversation" style={{ height: 400, width: 360 }} heightCache={cache}>
        {Array.from({ length: 60 }, (_, id) => (
          <Message key={`${name}${id}`} id={`m${name}${id}`} role="user" name="Ana" style={{ height: name === "b" ? 100 : 40, boxSizing: "border-box" }}>
            {`Message ${id}`}
          </Message>
        ))}
      </MessageList>
    );
    const cacheA = new Map<string, number>();
    const cacheB = new Map<string, number>();
    const { scroller, rerender } = await render(list("a", cacheA));
    await rerender(list("b", cacheB));
    expect(document.getElementById("mb59")).not.toBeNull();
    expect([...cacheA.keys()].filter((key) => key.startsWith("b"))).toEqual([]);
    expect(scroller.scrollHeight).toBeGreaterThan(400);
  });

  it("pays what it carries when the wheel pushes at the top again, as no scroll event says the reader got there", async () => {
    let from = 100;
    const chat = () => <Chat items={conversation(300 - from, from)} windowing={false} />;
    const { scroller, rerender } = await render(chat());
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    let now = 1_000_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    await scrollTo(scroller, 300);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    from -= 20;
    await rerender(chat());
    const held = content.style.translate;
    expect(held).not.toBe("");
    // The reader is at the top by the time the next wheel event comes, with no scroll event between.
    Object.defineProperty(scroller, "scrollTop", { configurable: true, get: () => 0, set: () => {} });
    onTestFinished(() => void delete (scroller as { scrollTop?: number }).scrollTop);
    now += 10;
    await act(async () => void scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 })));
    await expect.poll(() => content.style.translate).not.toBe(held);
  });

  it("leaves focus where it is when a page key has no further message to go to", async () => {
    const { scroller } = await render(<Chat items={conversation(3)} windowing={false} />);
    await act(async () => document.getElementById("m2")!.focus());
    await userEvent.keyboard("{PageDown}");
    expect(document.activeElement?.id).toBe("m2");
    expect(scroller.contains(document.activeElement)).toBe(true);
  });

  it("opens in a list that measures no height, drawing what it can", async () => {
    const { host } = await render(
      <MessageList label="Conversation" style={{ height: 0, width: 360 }}>
        {conversation(40).map((item) => (
          <Message key={item.id} id={`m${item.id}`} role="user" name="Ana">
            {item.text}
          </Message>
        ))}
      </MessageList>,
    );
    expect(host.querySelector('[data-ouro="message"]')).not.toBeNull();
  });

  it("reveals a message once it goes in, and gives up on one deleted before it shows", async () => {
    const actions = createRef<MessageListActions>();
    let items = conversation(40, 100);
    const { scroller } = await render(<Chat items={items} actionsRef={actions} windowing={false} />);
    let gone = Promise.resolve(true);
    await act(async () => {
      gone = actions.current!.reveal("m110");
      roots.at(-1)!.render(<Chat items={items.filter((item) => item.id !== 110)} actionsRef={actions} windowing={false} />);
    });
    expect(await gone).toBe(false);
    await settle(scroller);
    items = [...conversation(100), ...items];
    const frames = holdFrames();
    await act(async () => roots.at(-1)!.render(<Chat items={items} actionsRef={actions} windowing={false} />));
    expect(document.getElementById("m0")).toBeNull();
    await act(async () => void actions.current!.reveal("m0", { focus: true }));
    expect(document.getElementById("m0")).toBeNull();
    frames.step();
    frames.step();
    frames.release();
    await expect.poll(() => document.activeElement?.id).toBe("m0");
    await settle(scroller);
  });

  it("does not spend a second chunk on rows the first has not drawn, when a frame runs before React commits it", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 200)} />);
    await scrollTo(scroller, 0);
    const older = () => ids(scroller).filter((id) => id < 0);
    const frames = holdFrames();
    flushSync(() => root.render(<ShortRows ids={span(-200, 400)} />));
    frames.step();
    frames.step();
    await expect.poll(() => older().length).toBeGreaterThan(0);
    frames.release();
    await settle(scroller);
  });

  it("defers positive carries past the top margin, drains carries within one viewport on translate at scrollTop 0 without stretching springs or writing scrollTop, and pays any remainder at rest", async () => {
    const items = (firstHeight: number) => conversation(60).map((item) => ({ ...item, tall: item.id === 0 ? firstHeight : 60 }));
    const { scroller, root } = await render(<Chat items={items(60)} windowing springy={false} />);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const carriedPx = () => {
      const match = /(-?[\d.]+)px$/.exec(content.style.translate);
      return match ? -Number(match[1]) : 0;
    };
    await scrollTo(scroller, 145);
    const clock = { now: 1_000_000 };
    vi.spyOn(performance, "now").mockImplementation(() => clock.now);
    const protoTop = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    const ownDesc = Object.getOwnPropertyDescriptor(scroller, "scrollTop")!;
    let writes = 0;
    let counting = true;
    Object.defineProperty(scroller, "scrollTop", {
      configurable: true,
      get: () => ownDesc.get!.call(scroller),
      set: (value: number) => {
        if (counting) writes++;
        ownDesc.set!.call(scroller, value);
      },
    });
    onTestFinished(() => void delete (scroller as { scrollTop?: number }).scrollTop);
    const stepWheel = (dy: number, nextTop: number | null, deltaMode = 0) => {
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: dy, deltaMode, bubbles: true }));
      if (nextTop !== null) {
        protoTop.set!.call(scroller, nextTop);
        scroller.dispatchEvent(new Event("scroll"));
      }
    };
    // Start an upward wheel burst and grow row 0 above the view by +100 px (<= clientHeight 400).
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -45, bubbles: true }));
    await act(async () => root.render(<Chat items={items(160)} windowing springy={false} />));
    await frame();
    const initialCarry = carriedPx();
    expect(Math.abs(initialCarry - 100)).toBeLessThanOrEqual(2);
    expect(writes).toBe(0);
    // Step down across edge() (100 px) to 0 without any mid-flick scrollTop writes.
    for (const pos of [100, 55, 10, 0]) {
      stepWheel(-45, pos);
      await frame();
    }
    expect(writes).toBe(0);
    expect(scroller.scrollTop).toBe(0);
    expect(carriedPx()).toBeCloseTo(initialCarry, 1);
    // First wheel at scrollTop 0 subtracts the 10 px the browser just scrolled to reach 0 (left = -45 + 10 = -35).
    stepWheel(-45, null);
    expect(carriedPx()).toBeCloseTo(initialCarry - 35, 1);
    // Line-mode wheel (deltaMode 1 -> 40 px) drains 40 px.
    stepWheel(-1, null, 1);
    expect(carriedPx()).toBeCloseTo(initialCarry - 75, 1);
    // Page-mode wheel (deltaMode 2 -> clientHeight 400 px) drains the remainder cleanly to 0 with no scrollTop writes.
    stepWheel(-1, null, 2);
    expect(content.style.translate).toBe("");
    expect(writes).toBe(0);
    expect(scroller.scrollTop).toBe(0);
    // With springy={true}, pushing up at scrollTop 0 does not stretch messages while positive carry > 0, and stretches once drained to 0.
    const springyList = await render(<Chat items={items(60)} windowing={false} springy />);
    await scrollTo(springyList.scroller, 120);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    const springContent = springyList.scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    springyList.scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
    await act(async () => springyList.root.render(<Chat items={items(160)} windowing={false} springy />));
    await expect.poll(() => springContent.style.translate).not.toBe("");
    const springFrames = holdFrames();
    protoTop.set!.call(springyList.scroller, 0);
    springyList.scroller.dispatchEvent(new Event("scroll"));
    springyList.scroller.dispatchEvent(new Event("scrollend"));
    springFrames.step(16);
    springFrames.until(() => springyList.scroller.querySelector("[data-ouro-settling]") === null);
    expect(springContent.style.translate).not.toBe("");
    expect(messages(springyList.scroller).every((m) => m.style.transform === "")).toBe(true);
    // Wheel up at scrollTop 0 while carried > 0: atEnd(-45) is false so springs stay at rest while translate drains.
    springyList.scroller.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    springyList.scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -45, bubbles: true }));
    springFrames.step(16);
    expect(messages(springyList.scroller).every((m) => m.style.transform === "")).toBe(true);
    // Drain the remaining carry to 0, then push up again: atEnd(-45) is now true so springs stretch.
    springyList.scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, deltaMode: 2, bubbles: true }));
    expect(springContent.style.translate).toBe("");
    springyList.scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -45, bubbles: true }));
    springFrames.step(16);
    expect(messages(springyList.scroller).some((m) => m.style.transform !== "")).toBe(true);
    springFrames.release();
    // A rest timer armed under the fake clock would never fire once real timers return, and the list would take it for pending.
    while (vi.getTimerCount() > 0) vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.spyOn(performance, "now").mockImplementation(() => clock.now);
    // Verify wheelTop subtraction skips drain when browser already scrolled more than delta (left >= 0),
    // pointerdown (onInput) resets wheelTop, negative overscroll does not over-drain, and drain calls windowSync.
    counting = false;
    delete (scroller as { scrollTop?: number }).scrollTop;
    // Scroll to 650 so band.to lands just below 1850 px (2150 px after row 0 grows +300), then step to 160 under
    // reader input so reader.code is false (keep = 2 * OVERSCAN = 1600): draining 200 -> 0 drops keepTo to 2000.
    await scrollTo(scroller, 650);
    clock.now += 10_000;
    await settle(scroller);
    scroller.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true }));
    protoTop.set!.call(scroller, 160);
    scroller.dispatchEvent(new Event("scroll"));
    await frame();
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -30, bubbles: true }));
    await act(async () => root.render(<Chat items={items(460)} windowing springy={false} />));
    await frame();
    expect(carriedPx()).toBeCloseTo(300, 0);
    // Move directly to 0 while wheelTop is still 160: delta -30 has left = -30 + 160 = +130 >= 0, so no drain.
    protoTop.set!.call(scroller, 0);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -30, bubbles: true }));
    expect(carriedPx()).toBeCloseTo(300, 0);
    // Move wheelTop back to 160, drop to 0, then fire pointerdown (onInput) which resets wheelTop to 0.
    protoTop.set!.call(scroller, 160);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -30, bubbles: true }));
    protoTop.set!.call(scroller, 0);
    scroller.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -50, bubbles: true }));
    expect(carriedPx()).toBeCloseTo(250, 0);
    // Negative rubber-band scrollTop (-10) clamped by Math.max(0, wheelTop) does not over-drain.
    let fakeTop: number | null = -10;
    Object.defineProperty(scroller, "scrollTop", {
      configurable: true,
      get: () => (fakeTop === null ? ownDesc.get!.call(scroller) : fakeTop),
      set: (value: number) => ownDesc.set!.call(scroller, value),
    });
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -10, bubbles: true }));
    expect(carriedPx()).toBeCloseTo(240, 0);
    fakeTop = 0;
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, bubbles: true }));
    expect(carriedPx()).toBeCloseTo(200, 0);
    fakeTop = null;
    delete (scroller as { scrollTop?: number }).scrollTop;
    // Flush the native scroll event queued by protoTop.set(0) before draining, so only onWheel's windowSync shrinks the band.
    await frame();
    expect(carriedPx()).toBeCloseTo(200, 0);
    // Drain the remaining 200 px at scrollTop 0: windowSync drops bottom rows now past keepTo.
    const countBefore = ids(scroller).length;
    await act(async () => scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -200, bubbles: true })));
    expect(content.style.translate).toBe("");
    await expect.poll(() => ids(scroller).length).toBeLessThan(countBefore);
    // Partial drain followed by rest pays the remaining carry into scrollTop without moving the visible anchor.
    await scrollTo(scroller, 145);
    clock.now += 10_000;
    await settle(scroller);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, bubbles: true }));
    await act(async () => root.render(<Chat items={items(600)} windowing springy={false} />));
    await frame();
    protoTop.set!.call(scroller, 0);
    scroller.dispatchEvent(new Event("scroll"));
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -30, bubbles: true }));
    await frame();
    // If the prior scroll's scrollend fired before a wheel turn at scrollTop 0 (which produces no new scrollend),
    // cancelling the pending scrollend grace timer also clears wheelScrolling so rest still pays the remainder.
    scroller.dispatchEvent(new Event("scrollend"));
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -30, bubbles: true }));
    await frame();
    const anchor = firstVisible(scroller);
    clock.now += 10_000;
    await expect.poll(() => content.style.translate).toBe("");
    expect(Math.abs(anchor.message.getBoundingClientRect().top - anchor.top)).toBeLessThanOrEqual(ROUNDING);
    expect(scroller.scrollTop).toBeGreaterThan(50);
  });

  it("checks nearEnd and passive wheel edges accurately for positive and negative carries at both ends", async () => {
    const items = (first: number, last: number) =>
      conversation(40).map((item) => ({ ...item, tall: item.id === 0 ? first : item.id === 39 ? last : 60 }));
    const { scroller, root } = await render(<Chat items={items(200, 200)} windowing={false} springy={false} />);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const floor = scroller.querySelector<HTMLElement>("[data-ouro-message-list-floor]")!;
    const clock = { now: 1_000_000 };
    vi.spyOn(performance, "now").mockImplementation(() => clock.now);
    // Scrolling away from the end with nothing carried leaves the floor mark held until a change (nearEnd returns false for 0).
    const max = scroller.scrollHeight - scroller.clientHeight;
    scroller.scrollTop = max - 300;
    scroller.dispatchEvent(new Event("scroll"));
    expect(floor.getAttribute("data-ouro-message-list-floor")).toBe("held");
    await settle(scroller);
    // Near bottom, heading UP: growing row 0 stays carried when top <= last; growing row 0 while shrinking row 39 so top > last pays via space.
    await scrollTo(scroller, scroller.scrollHeight - scroller.clientHeight - 40);
    const nearBottom = scroller.scrollTop;
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
    await act(async () => root.render(<Chat items={items(300, 200)} windowing={false} springy={false} />));
    await frame();
    expect(content.style.translate).not.toBe("");
    expect(scroller.scrollTop).toBe(nearBottom);
    await act(async () => root.render(<Chat items={items(380, 20)} windowing={false} springy={false} />));
    await frame();
    expect(content.style.translate).toBe("");
    clock.now += 10_000;
    await settle(scroller);
    // Bottom edge in onWheel: mid-range (farthest - 2) does not pay in passive wheel; at farthest - 1 wheel-down pays immediately.
    const bottom = scroller.scrollHeight - scroller.clientHeight;
    await scrollTo(scroller, bottom - 10);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
    await act(async () => root.render(<Chat items={items(480, 20)} windowing={false} springy={false} />));
    await frame();
    expect(content.style.translate).not.toBe("");
    const ownDesc = Object.getOwnPropertyDescriptor(scroller, "scrollTop")!;
    const currentMax = scroller.scrollHeight - scroller.clientHeight;
    let fakeTop: number | null = currentMax - 2;
    Object.defineProperty(scroller, "scrollTop", {
      configurable: true,
      get: () => (fakeTop === null ? ownDesc.get!.call(scroller) : fakeTop),
      set: (value: number) => {
        if (fakeTop !== null) fakeTop = value;
        ownDesc.set!.call(scroller, value);
      },
    });
    onTestFinished(() => void delete (scroller as { scrollTop?: number }).scrollTop);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 20, bubbles: true }));
    expect(content.style.translate).not.toBe("");
    // Wheeling UP at the bottom edge with space=true does not take the delta > 0 bottom-edge branch in passive onWheel.
    fakeTop = currentMax + 1;
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
    expect(content.style.translate).not.toBe("");
    fakeTop = currentMax - 1;
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 20, bubbles: true }));
    expect(content.style.translate).toBe("");
    fakeTop = null;
    delete (scroller as { scrollTop?: number }).scrollTop;
    clock.now += 10_000;
    await settle(scroller);
    // Near top (60 < edge), heading DOWN: small negative carry (-20, top >= 20) stays carried; deeper shrink (-120, top < 120) pays via space.
    await act(async () => root.render(<Chat items={items(200, 20)} windowing={false} springy={false} />));
    await settle(scroller);
    await scrollTo(scroller, 60);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 20, bubbles: true }));
    await act(async () => root.render(<Chat items={items(180, 20)} windowing={false} springy={false} />));
    await frame();
    expect(content.style.translate).not.toBe("");
    await act(async () => root.render(<Chat items={items(60, 20)} windowing={false} springy={false} />));
    await frame();
    expect(content.style.translate).toBe("");
    clock.now += 10_000;
    await settle(scroller);
    // Wheel DOWN at scrollTop 0 with negative carry does not pay inside passive onWheel (delta < 0 guard).
    await act(async () => root.render(<Chat items={items(200, 20)} windowing={false} springy={false} />));
    await settle(scroller);
    await scrollTo(scroller, 160);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
    await act(async () => root.render(<Chat items={items(140, 20)} windowing={false} springy={false} />));
    await frame();
    expect(content.style.translate).not.toBe("");
    fakeTop = 0;
    Object.defineProperty(scroller, "scrollTop", {
      configurable: true,
      get: () => (fakeTop === null ? ownDesc.get!.call(scroller) : fakeTop),
      set: (value: number) => ownDesc.set!.call(scroller, value),
    });
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 20, bubbles: true }));
    expect(content.style.translate).not.toBe("");
    // Wheel UP at scrollTop 0 with negative carry takes the else branch and calls pay() (creating top slack, not draining to 0).
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
    expect(content.style.translate).toBe("");
    expect(content.offsetTop).toBeGreaterThan(20);
    fakeTop = null;
    delete (scroller as { scrollTop?: number }).scrollTop;
    // Near top (50 < edge), heading UP with a small negative carry (-20, so top >= -carried and space is false): pays via nearTop.
    clock.now += 10_000;
    await settle(scroller);
    await act(async () => root.render(<Chat items={items(200, 20)} windowing={false} springy={false} />));
    await settle(scroller);
    await scrollTo(scroller, 150);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
    await act(async () => root.render(<Chat items={items(180, 20)} windowing={false} springy={false} />));
    await frame();
    expect(content.style.translate).not.toBe("");
    scroller.scrollTop = 50;
    // Mid-range passive wheel UP (top = 50 > 0) leaves pay() to onScroll even when nearEnd() is true (top <= 0 guard).
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
    expect(content.style.translate).not.toBe("");
    scroller.dispatchEvent(new Event("scroll"));
    expect(content.style.translate).toBe("");
    // Positive carry larger than one viewport (+500 > 400): stays carried at top 50, pays at top 0 via nearTop.
    clock.now += 10_000;
    await settle(scroller);
    await scrollTo(scroller, 150);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
    await act(async () => root.render(<Chat items={items(680, 20)} windowing={false} springy={false} />));
    await frame();
    expect(content.style.translate).not.toBe("");
    scroller.scrollTop = 50;
    scroller.dispatchEvent(new Event("scroll"));
    expect(content.style.translate).not.toBe("");
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new Event("scroll"));
    expect(content.style.translate).toBe("");
  });

  it("cancels pending restFrame on re-arm and pay, routes endSoon through rest after a late wheel scroll, and resets wheelTop on scrollOwn", async () => {
    const items = (first: number) => conversation(40).map((item) => ({ ...item, tall: item.id === 0 ? first : 60 }));
    const { scroller, root } = await render(<Chat items={items(260)} windowing={false} springy={false} />);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const clock = { now: 1_000_000 };
    vi.spyOn(performance, "now").mockImplementation(() => clock.now);
    await scrollTo(scroller, 300);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    let timeline = 1000;
    vi.spyOn(document.timeline, "currentTime", "get").mockImplementation(() => timeline);
    // 1) rest() cancels a pending restFrame when re-armed before the queued frame runs.
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
    await act(async () => root.render(<Chat items={items(360)} windowing={false} springy={false} />));
    await expect.poll(() => content.style.translate).not.toBe("");
    const frames = holdFrames();
    const cancelSpy = vi.spyOn(window, "cancelAnimationFrame");
    // 80 ms timer fires and queues restFrame; re-arm rest() via wheel before the frame paints.
    vi.advanceTimersByTime(80);
    cancelSpy.mockClear();
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
    expect(cancelSpy).toHaveBeenCalled();
    timeline += 16;
    frames.step(16);
    expect(content.style.translate).not.toBe("");
    // Past rest on a later timeline frame, the re-armed timer queues restFrame and pays cleanly.
    timeline += 200;
    frames.step(200);
    vi.advanceTimersByTime(80);
    timeline += 16;
    frames.step(16);
    expect(content.style.translate).toBe("");
    frames.release();
    // 2) pay() cancels a pending restFrame when called directly while turning() is false.
    clock.now += 10_000;
    timeline += 10_000;
    vi.spyOn(performance, "now").mockImplementation(() => clock.now);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
    await act(async () => root.render(<Chat items={items(420)} windowing={false} springy={false} />));
    await expect.poll(() => content.style.translate).not.toBe("");
    const payFrames = holdFrames();
    const payCancelSpy = vi.spyOn(window, "cancelAnimationFrame");
    vi.advanceTimersByTime(80);
    payCancelSpy.mockClear();
    // Advance clock past turning() without stepping payFrames so restFrame stays queued until pay() cancels it.
    clock.now += 10_000;
    timeline += 10_000;
    vi.spyOn(performance, "now").mockImplementation(() => clock.now);
    await act(async () => root.render(<Chat items={items(480)} windowing={false} springy={false} />));
    await expect.poll(() => content.style.translate).toBe("");
    expect(payCancelSpy).toHaveBeenCalled();
    payFrames.release();
    vi.useRealTimers();
    await settle(scroller);
    // 3) endSoon() pays once a late wheel scroll ends after an earlier rest finished, releasing top slack.
    await act(async () => root.render(<Chat items={items(260)} windowing={false} springy={false} />));
    await settle(scroller);
    await scrollTo(scroller, 100);
    timeline += 10_000;
    clock.now += 10_000;
    await settle(scroller);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
    await act(async () => root.render(<Chat items={items(20)} windowing={false} springy={false} />));
    await expect.poll(() => content.offsetTop).toBeGreaterThan(100);
    expect(scroller.scrollTop).toBe(0);
    const slack = content.offsetTop;
    // Move into (0, slack) and let the wheel rest: slack stays held and no rest timer remains.
    scroller.scrollTop = Math.floor(slack / 2);
    scroller.dispatchEvent(new Event("scroll"));
    timeline += 10_000;
    clock.now += 10_000;
    vi.advanceTimersByTime(200);
    await frame();
    expect(content.offsetTop).toBe(slack);
    // Start a wheel turn whose rest() fires before the browser's late scroll arrives within WHEEL_START.
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -60, bubbles: true }));
    timeline += 100;
    clock.now += 100;
    vi.advanceTimersByTime(80);
    await frame();
    expect(content.offsetTop).toBe(slack);
    // Late native scroll reaches 0 within WHEEL_START (sets wheelScrolling = true), then scrollend triggers endSoon() -> pay().
    const scrolled = new Promise<void>((resolve) => scroller.addEventListener("scroll", () => resolve(), { once: true }));
    scroller.scrollTop = 0;
    await scrolled;
    expect(content.offsetTop).toBe(slack);
    scroller.dispatchEvent(new Event("scrollend"));
    vi.advanceTimersByTime(80);
    await frame();
    expect(content.offsetTop).toBe(0);
    vi.useRealTimers();
    // 4) scrollOwn updates wheelTop: after a partial mid-wheel pay lands scrollTop at > 0 leaving <= clientHeight carried,
    // a subsequent browser scroll back to 0 subtracts that landed scrollTop instead of over-draining from stale wheelTop 0.
    let from = 100;
    const large = () => <Chat items={conversation(300 - from, from)} windowing={false} springy={false} />;
    const part = await render(large());
    const partContent = part.scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const partOwn = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    await scrollTo(part.scroller, 300);
    clock.now += 10_000;
    await settle(part.scroller);
    part.scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
    from -= 10;
    await part.rerender(large());
    const partialCarried = () => {
      const m = /(-?[\d.]+)px$/.exec(partContent.style.translate);
      return m ? -Number(m[1]) : 0;
    };
    const initial = partialCarried();
    expect(initial).toBeGreaterThan(part.scroller.clientHeight);
    Object.defineProperty(part.scroller, "scrollTop", {
      configurable: true,
      get: () => partOwn.get!.call(part.scroller),
      set: (value: number) => {
        const at = partOwn.get!.call(part.scroller);
        partOwn.set!.call(part.scroller, value === 0 ? 0 : at + Math.round((value - at) * 0.6));
      },
    });
    onTestFinished(() => void delete (part.scroller as { scrollTop?: number }).scrollTop);
    // Reset wheelTop to 0 via pointerdown at scrollTop 0, then let onScroll trigger pay() so ONLY scrollOwn updates wheelTop.
    partOwn.set!.call(part.scroller, 0);
    part.scroller.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    part.scroller.dispatchEvent(new Event("scroll"));
    const remaining = partialCarried();
    expect(remaining).toBeGreaterThan(0);
    expect(remaining).toBeLessThanOrEqual(part.scroller.clientHeight);
    expect(part.scroller.scrollTop).toBeGreaterThan(100);
    // Browser scrolls back to 0 and fires a -45 wheel: scrollOwn set wheelTop > 100 so left = -45 + wheelTop > 0 and nothing over-drains.
    partOwn.set!.call(part.scroller, 0);
    part.scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -45, bubbles: true }));
    expect(partialCarried()).toBeCloseTo(remaining, 0);
  });

  it("stops following the end as the reader wheels up from the bottom, before the scroll event reports leaving it, so what loads meanwhile does not overwrite the wheel's scroll", async () => {
    let count = 200;
    const chat = () => <Chat items={conversation(count).map((item, at) => (at === 0 ? { ...item, tall: 40.25 } : item))} windowing={false} />;
    const { scroller, rerender } = await render(chat());
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(ROUNDING);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    expect(content.style.paddingTop).not.toBe("");
    vi.spyOn(performance, "now").mockReturnValue(1_000_000);
    // A horizontal wheel (deltaY === 0) is not wheeling up and keeps the list pinned.
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 0, deltaX: 20 }));
    count += 2;
    await rerender(chat());
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(ROUNDING);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    // A scroll event still reporting the bottom while the wheel turns up unpins (releasing keepWhole's fraction) rather than re-pinning.
    scroller.dispatchEvent(new Event("scroll"));
    expect(content.style.paddingTop).toBe("");
    count += 2;
    await rerender(chat());
    expect(distanceFromBottom(scroller)).toBeGreaterThan(ROUNDING);
  });

  it("re-pins when a scroll moves down to the bottom even while a recent upward wheel turn is still active", async () => {
    let count = 30;
    const chat = () => <Chat items={conversation(count)} windowing={false} />;
    const { scroller, rerender } = await render(chat());
    vi.spyOn(performance, "now").mockReturnValue(1_000_000);
    await scrollTo(scroller, 0);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    await scrollTo(scroller, scroller.scrollHeight);
    count += 2;
    await rerender(chat());
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(ROUNDING);
  });

  it("forgets a wheel turn up once the list follows its end again, so the scroll that brings reads as the end, and what comes next is followed", async () => {
    const actions = createRef<MessageListActions>();
    let count = 200;
    const chat = () => <Chat items={conversation(count)} actionsRef={actions} windowing={false} />;
    const { scroller, rerender } = await render(chat());
    vi.spyOn(performance, "now").mockReturnValue(1_000_000);
    await scrollTo(scroller, 0);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    await act(async () => actions.current!.jumpToNewest());
    await settle(scroller);
    count += 2;
    await rerender(chat());
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(ROUNDING);
  });

  it("reads clearJump geometry before marking data-ouro-message-list-jump-guard and skips unchanged marks on repeat scrollend", async () => {
    const items = (first: number, count = 40) => conversation(count).map((item) => ({ ...item, tall: item.id === 0 ? first : 60 }));
    const list = (first: number, count = 40) => (
      <MessageList label="Conversation" style={{ height: 400, width: 360 }} windowing={false} springy={false}>
        {items(first, count).map((item) => (
          <Message key={item.id} id={`cj-${item.id}`} role="assistant" name="Ouro">
            <div style={{ height: item.tall }} />
          </Message>
        ))}
      </MessageList>
    );
    const { scroller, root } = await render(list(200));
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const clock = { now: 1_000_000 };
    vi.spyOn(performance, "now").mockImplementation(() => clock.now);
    let timeline = 1000;
    vi.spyOn(document.timeline, "currentTime", "get").mockImplementation(() => timeline);
    await scrollTo(scroller, scroller.scrollHeight - scroller.clientHeight - 200);
    // Append one message while scrolled up so jumpRoomRef is mounted for clearJump's read-before-mark path.
    await act(async () => root.render(list(200, 41)));
    clock.now += 10_000;
    timeline += 10_000;
    await settle(scroller);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
    await act(async () => root.render(list(320, 41)));
    await expect.poll(() => content.style.translate).not.toBe("");
    clock.now += 10_000;
    timeline += 10_000;
    const order: string[] = [];
    const setAttr = scroller.setAttribute.bind(scroller);
    const attrSpy = vi.spyOn(scroller, "setAttribute").mockImplementation((name, value) => {
      if (name === "data-ouro-message-list-jump-guard") order.push(`mark:${value}`);
      return setAttr(name, value);
    });
    const jumpBtn = scroller.closest('[data-ouro="message-list"]')!.querySelector<HTMLElement>("[data-ouro-message-list-jump]")!;
    const origRect = jumpBtn.getBoundingClientRect.bind(jumpBtn);
    const rectSpy = vi.spyOn(jumpBtn, "getBoundingClientRect").mockImplementation(() => {
      order.push("read");
      return origRect();
    });
    try {
      scroller.dispatchEvent(new Event("scrollend"));
      vi.advanceTimersByTime(80);
      expect(content.style.translate).toBe("");
      // clearJump read geometry before marking data-ouro-message-list-jump-guard, and a second scrollend skips unchanged marks.
      const readAt = order.indexOf("read");
      const markAt = order.indexOf("mark:ran");
      expect(readAt).toBeGreaterThanOrEqual(0);
      expect(markAt).toBeGreaterThan(readAt);
      order.length = 0;
      scroller.dispatchEvent(new Event("scrollend"));
      vi.advanceTimersByTime(80);
      expect(order.filter((entry) => entry.startsWith("mark:"))).toEqual([]);
    } finally {
      attrSpy.mockRestore();
      rectSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("keeps a slow wheel burst's longest gap through coalesced events, and resets it once the wheel rests", async () => {
    const clock = { now: 10_000 };
    let timeline = 10_000;
    vi.spyOn(performance, "now").mockImplementation(() => clock.now);
    vi.spyOn(document.timeline, "currentTime", "get").mockImplementation(() => timeline);
    const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const { scroller, rerender } = await render(<Chat items={conversation(200, 100)} windowing={false} springy={false} />);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    await scrollTo(scroller, 800);
    await settle(scroller);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      // Slow-frame burst: wheel 1 -> 70 ms -> wheel 2 -> 2 ms (coalesced) -> wheel 3.
      // Keeping the longest gap (70 ms) holds the burst open for 140 ms rather than shrinking to 80 ms.
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
      clock.now += 70;
      timeline += 70;
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
      clock.now += 2;
      timeline += 2;
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
      await rerender(<Chat items={conversation(205, 95)} windowing={false} springy={false} />);
      await expect.poll(() => content.style.translate).not.toBe("");
      // 100 ms past wheel 3: past the 80 ms base rest, still inside 2 * 70 = 140 ms.
      clock.now += 100;
      timeline += 100;
      vi.advanceTimersByTime(80);
      await frame();
      expect(content.style.translate).not.toBe("");
      // Past 140 ms: wheel rests, pays the carry, and resets wheelGap to 0.
      clock.now += 60;
      timeline += 60;
      vi.advanceTimersByTime(80);
      await frame();
      expect(content.style.translate).toBe("");
      // A fresh turn later starts with wheelGap 0, so a single wheel event rests in 80 ms rather than 2 * WHEEL_GAP (240 ms).
      clock.now += 200;
      timeline += 200;
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20, bubbles: true }));
      await rerender(<Chat items={conversation(210, 90)} windowing={false} springy={false} />);
      await expect.poll(() => content.style.translate).not.toBe("");
      clock.now += 100;
      timeline += 100;
      vi.advanceTimersByTime(80);
      await frame();
      expect(content.style.translate).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("MessageList paying into a stale scroll echo", () => {
  // The list pays what it carried (a message above the reader grew by `words`), then WebKit's scroll thread delivers the scroll
  // position from before the pay, before the wheel's own event: returns where the pay put the list, and where the list ends up.
  async function echo(words: number, more: number, step = 0, mode = 0, late = 0, base = 0) {
    const { scroller, root } = await render(<Chat items={conversation(500)} />);
    await scrollTo(scroller, 3000);
    const reading = firstVisible(scroller);
    const above = Number(reading.message.id.slice(1)) - 1;
    if (base > 0) {
      await act(async () => root.render(<Chat items={conversation(500).map((item) => (item.id === above ? { ...item, text: item.text + " more words".repeat(base) } : item))} />));
      await settle(scroller);
    }
    let now = 1_000_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const grown = (count: number) => conversation(500).map((item) => (item.id === above ? { ...item, text: item.text + " more words".repeat(count) } : item));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const from = scroller.scrollTop;
    await act(async () => {
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
      root.render(<Chat items={grown(words)} />);
    });
    // Wait for the ResizeObserver carry while the wheel clock is still turning, before advancing `now`.
    for (let step = 0; step < 10 && content.style.translate === ""; step++) await frame();
    expect(content.style.translate).not.toBe("");
    now += 10_000;
    await frame();
    // Wait for pay()'s own scroll event so Chromium cannot coalesce from -> to -> from into zero scroll events.
    const paid = new Promise<void>((resolve) => scroller.addEventListener("scroll", () => resolve(), { once: true }));
    await act(async () => root.render(<Chat items={grown(more)} />));
    for (let step = 0; step < 10 && content.style.translate !== ""; step++) await frame();
    expect(content.style.translate).toBe("");
    await paid;
    const to = scroller.scrollTop;
    // No wheel event has reached the main thread: the scroll lands where the list was before the pay.
    now += late;
    const deltaY = mode === 1 ? step / 40 : mode === 2 ? step / scroller.clientHeight : step;
    if (step !== 0) await act(async () => void scroller.dispatchEvent(new WheelEvent("wheel", { deltaY, deltaMode: mode })));
    const echoed = new Promise<number>((resolve) => scroller.addEventListener("scroll", () => resolve(scroller.scrollTop), { once: true }));
    Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, from + step);
    const after = await echoed;
    await frame();
    expect(scroller.scrollTop).toBe(after);
    return { from, to, after };
  }

  it("leaves a scroll that lands where the list was before a small pay, as it may be the wheel's step that came first", async () => {
    const { from, to, after } = await echo(6, 12);
    expect(to - from).toBeGreaterThan(4);
    expect(to - from).toBeLessThan(240);
    expect(after).toBe(from);
  });

  it("puts the list back where a large pay left it when the scroll thread delivers the position from before it", async () => {
    const { from, to, after } = await echo(100, 200);
    expect(to - from).toBeGreaterThanOrEqual(240);
    expect(Math.abs(after - to)).toBeLessThanOrEqual(ROUNDING);
  });

  it.each([
    ["pixels", 0, -30],
    ["lines", 1, -40],
    ["pages", 2, -200],
  ])("keeps a wheel step in %s that reached the main thread after the pay, as part of where the list goes back to", async (_, mode, step) => {
    const { to, after } = await echo(100, 200, step, mode);
    expect(Math.abs(after - (to + step))).toBeLessThanOrEqual(ROUNDING);
  });

  it("puts the list back after a smaller pay in the way the wheel turns, which a wheel moving back toward where the list was is not mistaken for", async () => {
    const { from, to, after } = await echo(195, 180, 0, 0, 0, 200);
    expect(from - to).toBeGreaterThanOrEqual(80);
    expect(from - to).toBeLessThan(240);
    expect(Math.abs(after - to)).toBeLessThanOrEqual(ROUNDING);
  });

  it("leaves a scroll alone after a pay in the way the wheel turns once the wheel turns back, as the reader's own step", async () => {
    const { from, after } = await echo(195, 180, 30, 0, 0, 200);
    expect(after).toBe(from + 30);
  });

  it("leaves a scroll alone once the pay is long past", async () => {
    const { from, after } = await echo(100, 200, -30, 0, 300);
    expect(after).toBe(from - 30);
  });

  // Unlike wrapped text, a fixed change above the reader puts the write exactly on a boundary.
  async function pay(by: number) {
    const chat = (height: number) => <Chat items={conversation(40).map((item) => ({ ...item, tall: item.id ? 60 : height }))} windowing={false} springy={false} />;
    const { scroller, root } = await render(chat(500));
    const from = 1800;
    await scrollTo(scroller, from);
    const anchor = firstVisible(scroller);
    let now = 1_000_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    const wheel = (deltaY: number, deltaMode = 0) => scroller.dispatchEvent(new WheelEvent("wheel", { deltaY, deltaMode }));
    wheel(-20);
    await act(async () => root.render(chat(500 + by)));
    await frame();
    expect(scroller.scrollTop).toBe(from);
    const paid = new Promise<void>((resolve) => scroller.addEventListener("scroll", () => resolve(), { once: true }));
    now += 1000;
    vi.advanceTimersByTime(1000);
    await paid;
    expect(scroller.scrollTop).toBe(from + by);
    expect(anchor.message.getBoundingClientRect().top).toBe(anchor.top);
    // Deliver the compositor's position without invoking the app's setter. Observe the reader's
    // message in that very scroll event, before another frame or a resize can repair a bad write.
    const deliver = (step: number, age = 0) => {
      now += age;
      Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, from + step);
      scroller.dispatchEvent(new Event("scroll"));
      return anchor.top - anchor.message.getBoundingClientRect().top;
    };
    return { scroller, from, wheel, deliver };
  }

  it.each([
    [-79, 1, 80],
    [-80, 0, 0],
    [239, -1, -240],
    [240, 0, 0],
  ] as const)("judges a %i px payment by the movement that landed, before the first paint", async (by, step, expected) => {
    const { deliver } = await pay(by);
    expect(deliver(step)).toBe(expected);
  });

  it("corrects successive echoes from the latest wheel position without extending the original deadline", async () => {
    const { deliver, wheel } = await pay(240);
    wheel(-1, 1);
    wheel(-20);
    expect(deliver(-60, 249)).toBe(-60);
    wheel(-0.5, 2);
    expect(deliver(-260, 1)).toBe(-260);
    expect(deliver(-260, 1)).toBe(-500);
  });

  it("keeps an early wheel turn in the same direction and stops correcting after a real step lands", async () => {
    const { wheel, deliver } = await pay(-80);
    wheel(-20);
    expect(deliver(-20)).toBe(-20);
    wheel(-20);
    expect(deliver(-120)).toBe(-40);
    expect(deliver(-40)).toBe(40);
  });

  it("leaves an intermediate frame alone while the wheel catches up to an echo", async () => {
    const { wheel, deliver } = await pay(240);
    expect(deliver(90)).toBe(-150);
    wheel(90);
    expect(deliver(90)).toBe(90);
  });

  it.each(["wheel", "pointerdown", "focusin", "write"])("honours a deliberate %s back to the pre-payment position", async (input) => {
    const { scroller, wheel, from, deliver } = await pay(-80);
    if (input === "wheel") wheel(20);
    else if (input === "write") scroller.scrollTop = from;
    else scroller.dispatchEvent(new Event(input));
    expect(deliver(20)).toBe(100);
  });
});

describe("MessageList paying at the top", () => {
  const rows = (from: number, to: number, tall = 100) => Array.from({ length: to - from }, (_, at) => ({ id: from + at, text: "", tall }));
  const resizeFirst = (first: number) => <Chat items={rows(0, 30).map((item) => (item.id === 0 ? { ...item, tall: first } : item))} windowing={false} springy={false} />;

  it("drains exactly one viewport on translate at the top without writing the scroll position", async () => {
    const { scroller, rerender } = await render(resizeFirst(100));
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    await scrollTo(scroller, 200);
    vi.spyOn(performance, "now").mockReturnValue(1_000_000);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    await rerender(resizeFirst(100 + scroller.clientHeight));
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new Event("scroll"));
    expect(scroller.scrollTop).toBe(0);
    expect(content.style.translate).not.toBe("");
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -600 }));
    expect(content.style.translate).toBe("");
    expect(scroller.scrollTop).toBe(0);
  });

  it("pays a carry of rows that came in above once the reader is within the margin of them, as it does at the bottom", async () => {
    const { scroller, rerender } = await render(resizeFirst(400));
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const shrunk = 300;
    await scrollTo(scroller, shrunk + scroller.clientHeight / 4 - 1);
    const anchor = firstVisible(scroller);
    vi.spyOn(performance, "now").mockReturnValue(1_000_000);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    await rerender(resizeFirst(100));
    expect(content.style.translate).toBe("");
    expect(scroller.scrollTop).toBe(99);
    expect(anchor.message.getBoundingClientRect().top).toBe(anchor.top);
  });

  it("pays shrinkage near the top on a horizontal wheel before a vertical direction is known", async () => {
    const { scroller, rerender } = await render(resizeFirst(200));
    await scrollTo(scroller, 150);
    vi.spyOn(performance, "now").mockReturnValue(1_000_000);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaX: 20 }));
    await rerender(resizeFirst(100));
    expect(scroller.scrollTop).toBe(50);
  });

  it("keeps the translate when a row meets the edge exactly and the wheel points away", async () => {
    const { scroller, rerender } = await render(resizeFirst(200));
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    await scrollTo(scroller, 100);
    const clock = vi.spyOn(performance, "now").mockReturnValue(1_000_000);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 20 }));
    await rerender(resizeFirst(100));
    expect(content.style.translate).not.toBe("");
    clock.mockReturnValue(1_010_000);
    await expect.poll(() => content.style.translate).toBe("");
    await scrollTo(scroller, content.offsetTop + content.offsetHeight - scroller.clientHeight);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    await rerender(resizeFirst(200));
    expect(content.style.translate).not.toBe("");
  });

  it("takes rows that came in above out of the space kept above the first message before it scrolls, so older pages do not pile it up", async () => {
    const chat = (from: number, shrunk: boolean) => (
      <Chat items={rows(from, 300).map((item) => (item.id === 100 ? { ...item, tall: shrunk ? 20 : 300 } : item))} windowing={false} springy={false} />
    );
    const { scroller, rerender } = await render(chat(100, false));
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    await scrollTo(scroller, 100);
    vi.spyOn(performance, "now").mockReturnValue(1_000_000);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    await rerender(chat(100, true));
    const kept = parseFloat(content.style.marginBlockStart);
    expect(kept).toBe(180);
    const anchor = firstVisible(scroller);
    const originalHeight = content.offsetHeight;
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    await rerender(chat(94, true));
    expect(content.style.marginBlockStart).toBe("0px");
    expect(scroller.scrollTop).toBe(content.offsetHeight - originalHeight - kept);
    expect(anchor.message.getBoundingClientRect().top).toBe(anchor.top);
  });
});
