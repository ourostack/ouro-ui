import { createRoot } from "react-dom/client";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

async function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    vi.useRealTimers();
    host.remove();
  });
  await act(async () => root.render(
    <>
      <button type="button">Before</button>
      <MessageList label="Conversation" windowing={false} springy={false} style={{ height: 300, width: 360 }}>
        {Array.from({ length: 40 }, (_, id) => (
          <Message key={id} id={`m${id}`} role="assistant" name="Ana" style={{ height: 80 }}>
            {`Message ${id}`}
          </Message>
        ))}
      </MessageList>
    </>,
  ));
  await frame();
  await frame();
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  const stop = () => scroller.querySelector<HTMLElement>('article[tabindex="0"]');
  const visible = () => {
    const view = scroller.getBoundingClientRect();
    return [...scroller.querySelectorAll<HTMLElement>("article")].findLast((row) => {
      const box = row.getBoundingClientRect();
      return box.top >= view.top && box.bottom <= view.bottom;
    });
  };
  const scroll = (top: number) => {
    scroller.scrollTop = top;
    scroller.dispatchEvent(new Event("scroll"));
  };
  const wheel = () => scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, bubbles: true }));
  return { root, scroller, before: host.querySelector("button")!, stop, visible, wheel, scroll };
}

describe("MessageList wheel place", () => {
  it("leaves the Tab stop where it was while the wheel turns, and moves it to the view once the wheel rests", async () => {
    const { stop, visible, wheel, scroll } = await mount();
    const original = stop();
    expect(original).toBe(visible());
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    wheel();
    scroll(900);
    expect(stop()).toBe(original);
    vi.advanceTimersByTime(250);
    scroll(350);
    vi.advanceTimersByTime(319);
    expect(stop()).toBe(original);
    expect(visible()).not.toBe(original);
    vi.advanceTimersByTime(1);
    expect(stop()).toBe(visible());
    scroll(0);
    expect(stop()).toBe(visible());
  });

  it("moves the Tab stop before the browser enters the list during a wheel scroll", async () => {
    const { before, scroller, wheel, scroll, visible, stop } = await mount();
    before.focus();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    wheel();
    scroll(0);
    const target = visible();
    expect(stop()).not.toBe(target);
    await pressTab();
    expect(document.activeElement).toBe(target);
    expect(scroller.scrollTop).toBe(0);
  });

  it("does not measure the view again when a wheel turns at an edge without scrolling", async () => {
    const { scroller, wheel, scroll } = await mount();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const reads = vi.spyOn(scroller, "getBoundingClientRect");
    wheel();
    reads.mockClear();
    vi.advanceTimersByTime(320);
    expect(reads).not.toHaveBeenCalled();
    wheel();
    scroll(0);
    reads.mockClear();
    vi.advanceTimersByTime(320);
    expect(reads).toHaveBeenCalledTimes(1);
    wheel();
    reads.mockClear();
    vi.advanceTimersByTime(320);
    expect(reads).not.toHaveBeenCalled();
  });

  it("leaves a new guard out of the Tab order and respects focus before the next scroll", async () => {
    const { scroller, wheel, scroll, visible, stop, before } = await mount();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    wheel();
    scroll(0);
    const guard = document.createElement("span");
    guard.setAttribute("data-base-ui-focus-guard", "");
    guard.tabIndex = 0;
    const target = visible()!;
    target.append(guard);
    await Promise.resolve();
    expect(guard.tabIndex).toBe(-1);
    target.focus({ preventScroll: true });
    expect(stop()).toBe(target);
    before.focus();
    scroll(1200);
    expect(stop()).toBe(visible());
    vi.advanceTimersByTime(200);
    wheel();
    const pending = stop();
    scroll(0);
    vi.advanceTimersByTime(120);
    expect(stop()).toBe(pending);
  });

  it("does not place a Tab stop on a detached list after a wheel scroll", async () => {
    const { root, scroller, scroll, wheel } = await mount();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    wheel();
    scroll(0);
    await act(async () => root.render(null));
    const reads = vi.spyOn(scroller, "getBoundingClientRect");
    scroller.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(1000);
    expect(reads).not.toHaveBeenCalled();
  });
});
