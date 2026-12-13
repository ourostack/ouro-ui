import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, createWheelPlaceGate } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: Element[] = [];

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () =>
    root.render(
      <MessageList label="Conversation" windowing={false} style={{ height: 300, width: 360 }}>
        {Array.from({ length: 60 }, (_, id) => (
          <Message key={id} id={`m${id}`} role="user" name="Ana">
            {`Message ${id}`}
          </Message>
        ))}
      </MessageList>,
    ),
  );
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  await wait(100);
  return scroller;
}

const stop = (scroller: HTMLElement) => scroller.querySelector<HTMLElement>('[id^="m"][tabindex="0"]')?.id;

const scrollTo = async (scroller: HTMLElement, top: number) => {
  const scrolled = new Promise((resolve) => scroller.addEventListener("scroll", resolve, { once: true }));
  scroller.scrollTop = top;
  await scrolled;
  await wait(50);
};

describe("MessageList wheel place", () => {
  it("leaves the Tab stop where it was while the wheel turns, and moves it to the view once the wheel rests", async () => {
    const scroller = await mount();
    const before = stop(scroller);
    expect(before).toBeDefined();
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, bubbles: true }));
    await scrollTo(scroller, 0);
    expect(stop(scroller)).toBe(before);
    await wait(450);
    expect(stop(scroller)).not.toBe(before);
  });

  it("places the Tab stop at once on a scroll that is not the wheel's", async () => {
    const scroller = await mount();
    const before = stop(scroller);
    await scrollTo(scroller, 0);
    expect(stop(scroller)).not.toBe(before);
  });

  it("places the Tab stop at once on a Tab, in the middle of a wheel scroll", async () => {
    const scroller = await mount();
    const before = stop(scroller);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, bubbles: true }));
    await scrollTo(scroller, 0);
    expect(stop(scroller)).toBe(before);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    await act(async () => {});
    expect(stop(scroller)).not.toBe(before);
  });
});

describe("createWheelPlaceGate", () => {
  const timers = () => {
    let now = 0;
    let next = 1;
    const pending = new Map<number, { at: number; fn: () => void }>();
    return {
      setTimer: (fn: () => void, ms: number) => {
        const id = next++;
        pending.set(id, { at: now + ms, fn });
        return id as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimer: (id: ReturnType<typeof setTimeout>) => void pending.delete(id as unknown as number),
      advance: (ms: number) => {
        now += ms;
        for (const [id, entry] of [...pending]) {
          if (entry.at <= now) {
            pending.delete(id);
            entry.fn();
          }
        }
      },
    };
  };

  it("places on every scroll with no wheel, and holds all of them while a wheel turns, placing once at rest", () => {
    const clock = timers();
    let placed = 0;
    const gate = createWheelPlaceGate(() => placed++, { restMs: 320, ...clock });
    gate.onScroll();
    expect(placed).toBe(1);
    gate.onWheel();
    for (let frame = 0; frame < 40; frame++) {
      clock.advance(16);
      gate.onScroll();
    }
    expect(placed).toBe(1);
    clock.advance(200);
    gate.onWheel();
    gate.onScroll();
    expect(placed).toBe(1);
    clock.advance(320);
    expect(placed).toBe(2);
    gate.onScroll();
    expect(placed).toBe(3);
  });

  it("flushes a held place at once, and only when one is held", () => {
    const clock = timers();
    let placed = 0;
    const gate = createWheelPlaceGate(() => placed++, { restMs: 320, ...clock });
    gate.flush();
    expect(placed).toBe(0);
    gate.onWheel();
    gate.onScroll();
    gate.flush();
    expect(placed).toBe(1);
    gate.flush();
    expect(placed).toBe(1);
  });

  it("places nothing after it is disposed", () => {
    const clock = timers();
    let placed = 0;
    const gate = createWheelPlaceGate(() => placed++, { restMs: 320, ...clock });
    gate.onWheel();
    gate.onScroll();
    gate.dispose();
    clock.advance(1000);
    expect(placed).toBe(0);
    gate.onScroll();
    expect(placed).toBe(1);
  });
});
