import { memo } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { canDeferWheelMarks, createWheelPlaceGate } from "@/registry/ouro/components/ouro/message/message-list-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: Element[] = [];

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const list = (count: number, guarded = false) => (
  <MessageList label="Conversation" windowing={false} style={{ height: 300, width: 360 }}>
    {Array.from({ length: count }, (_, id) => (
      <Message key={id} id={`m${id}`} role="assistant" name="Ana">
        {`Message ${id}`}
        {guarded && id === count - 1 ? <span data-base-ui-focus-guard="" tabIndex={0} /> : null}
      </Message>
    ))}
  </MessageList>
);

let current: Root;

async function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  current = root;
  roots.push(root);
  await act(async () => root.render(list(60)));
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

describe("MessageList wheel marks", () => {
  it("takes a focus guard that arrives out of the Tab order while the wheel turns, and focus is outside the list, only once the wheel rests", async () => {
    const scroller = await mount();
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, bubbles: true }));
    await scrollTo(scroller, 200);
    await act(async () => current.render(list(61, true)));
    const guard = scroller.querySelector("[data-base-ui-focus-guard]")!;
    expect(guard.getAttribute("tabindex")).toBe("0");
    await wait(450);
    expect(guard.getAttribute("tabindex")).toBe("-1");
    // Once flushed, a later scroll-only wheel rest does not re-run sync() when no new messages arrived.
    guard.setAttribute("tabindex", "0");
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, bubbles: true }));
    await scrollTo(scroller, 100);
    await wait(450);
    expect(guard.getAttribute("tabindex")).toBe("0");
  });

  it("takes an arrived focus guard out of the Tab order at once on a Tab, in the middle of a wheel scroll", async () => {
    const scroller = await mount();
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, bubbles: true }));
    await scrollTo(scroller, 200);
    await act(async () => current.render(list(61, true)));
    const guard = scroller.querySelector("[data-base-ui-focus-guard]")!;
    expect(guard.getAttribute("tabindex")).toBe("0");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    await act(async () => {});
    expect(guard.getAttribute("tabindex")).toBe("-1");
  });

  it("flushes deferred aria-setsize marks after the wheel rests when an off-band message arrives with no scroll event", async () => {
    const Row = memo(function Row({ id }: { id: string }) {
      return (
        <Message id={id} role="assistant" name="Ana">
          {`Message ${id}`}
        </Message>
      );
    });
    const windowed = (ids: string[]) => (
      <MessageList label="Conversation" style={{ height: 300, width: 360 }}>
        {ids.map((id) => (
          <Row key={id} id={id} />
        ))}
      </MessageList>
    );
    const base = Array.from({ length: 80 }, (_, id) => `w${id}`);
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(windowed(base)));
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await scrollTo(scroller, 0);
    await expect.poll(() => scroller.querySelector<HTMLElement>("#w0")?.getAttribute("aria-setsize")).toBe("80");
    await expect.poll(() => scroller.querySelector("#w60")).toBeNull();
    const first = scroller.querySelector<HTMLElement>("#w0")!;
    first.focus();
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, bubbles: true }));
    const next = [...base.slice(0, 60), "w60b", ...base.slice(60)];
    await act(async () => root.render(windowed(next)));
    expect(first.getAttribute("aria-setsize")).toBe("80");
    await expect.poll(() => first.getAttribute("aria-setsize")).toBe("81");
  });
});

describe("MessageList open scroll", () => {
  it("reads far fewer message boxes in the scroll event its own scroll to the newest message brings than a reader's scroll does", async () => {
    const reads = new Map<Event, number>();
    const original = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const event = window.event;
      if (event?.type === "scroll" && this.closest("[data-ouro-message-list-scroller]")) {
        reads.set(event, (reads.get(event) ?? 0) + 1);
      }
      return original.call(this);
    });
    const order: Event[] = [];
    const onScroll = (event: Event) => order.push(event);
    window.addEventListener("scroll", onScroll, { capture: true });
    onTestFinished(() => window.removeEventListener("scroll", onScroll, { capture: true }));
    const scroller = await mount();
    await wait(200);
    await scrollTo(scroller, 0);
    const [opening, ...later] = order;
    const reader = Math.max(0, ...later.map((event) => reads.get(event) ?? 0));
    expect(reader).toBeGreaterThan(0);
    expect(reads.get(opening!) ?? 0).toBeLessThan(reader / 2);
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

  it("reports a wheel in progress, and places once for any number of held marks at rest", () => {
    const clock = timers();
    let placed = 0;
    const gate = createWheelPlaceGate(() => placed++, { restMs: 320, ...clock });
    expect(gate.isWheeling()).toBe(false);
    gate.onWheel();
    expect(gate.isWheeling()).toBe(true);
    for (let mark = 0; mark < 20; mark++) gate.markStale();
    clock.advance(320);
    expect(gate.isWheeling()).toBe(false);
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

describe("canDeferWheelMarks", () => {
  it("defers marks while the wheel turns and a focused message stays in the page, and not once it leaves, or on a switch or a wait", () => {
    const state = { wheeling: true, waiting: false, switched: false, focusedConnected: true };
    expect(canDeferWheelMarks(state)).toBe(true);
    expect(canDeferWheelMarks({ ...state, wheeling: false })).toBe(false);
    expect(canDeferWheelMarks({ ...state, focusedConnected: false })).toBe(false);
    expect(canDeferWheelMarks({ ...state, waiting: true })).toBe(false);
    expect(canDeferWheelMarks({ ...state, switched: true })).toBe(false);
  });
});
