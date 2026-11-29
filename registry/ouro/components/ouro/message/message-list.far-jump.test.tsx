import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { holdFrames } from "@/registry/ouro/lib/ouro/testing/frames";

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

async function open() {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(
    <MessageList label="Conversation" estimatedItemHeight={40} style={{ height: 400, width: 360 }}>
      {Array.from({ length: 300 }, (_, id) => (
        <Message key={id} id={`m${id}`} role="assistant" name="Ouro" style={{ height: 40, boxSizing: "border-box" }}>
          {`Message ${id}`}
        </Message>
      ))}
    </MessageList>,
  ));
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
