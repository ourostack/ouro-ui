import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { commands } from "vitest/browser";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { SwipeActions } from "@/registry/ouro/components/ouro/swipe-actions/swipe-actions";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { holdFrames } from "@/registry/ouro/lib/ouro/testing/frames";
import { expectGestureSettle } from "@/registry/ouro/lib/ouro/testing/motion";

// Runs in the `touch` project: Chromium as a 390x844 phone with a coarse pointer.

// Once for the file, so the first test isn't charged for a cold runner's setup: the list's lazy chunk, and the
// first touch, which opens the kit's CDP session and waits for its watcher in this frame.
beforeAll(async () => {
  await import("@/registry/ouro/components/ouro/message/message-parts");
  await commands.touchStep({ type: "touchStart", x: 1, y: 1 });
  await commands.touchStep({ type: "touchEnd" });
});

const roots: Root[] = [];
const nodes: Element[] = [];
afterEach(async () => {
  await commands.touchStep({ type: "touchEnd" });
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of nodes.splice(0)) node.remove();
});

async function render(swipe = false) {
  const host = document.createElement("div");
  document.body.append(host);
  nodes.push(host);
  const root = createRoot(host);
  roots.push(root);
  const messages = Array.from({ length: 24 }, (_, index) => (
    <Message key={index} variant="chat" role={index % 2 ? "assistant" : "user"} name={index % 2 ? "Mara Quill" : "You"} time={`9:${10 + index} AM`} dateTime={`2026-05-04T09:${10 + index}`}>
      {`Message ${index}`}
    </Message>
  ));
  await act(async () =>
    root.render(
      <MessageList label="Conversation" style={{ height: 600 }} springy={false}>
        {swipe ? [
          ...messages.slice(0, -1),
          <SwipeActions key="row" label="Last message" trailing={[{ label: "Delete", tone: "destructive", onClick: () => {} }]}>
            {messages.at(-1)}
          </SwipeActions>,
        ] : messages}
      </MessageList>,
    ),
  );
  // The slide loads in the list's lazy chunk, and the list picks it up when it arrives.
  await import("@/registry/ouro/components/ouro/message/message-parts");
  await act(async () => {});
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
  const bubble = [...host.querySelectorAll<HTMLElement>("[data-ouro-message-content]")].at(-1)!.getBoundingClientRect();
  return { host, scroller, content, at: [Math.round(bubble.left + bubble.width / 2), Math.round(bubble.top + bubble.height / 2)] as [number, number] };
}

const times = (host: Element) => host.querySelectorAll('[data-slot="message-list-time"]').length;
const slid = (content: HTMLElement) => new DOMMatrix(getComputedStyle(content).transform === "none" ? undefined : getComputedStyle(content).transform).m41;

describe("MessageList slide to see times, by touch", () => {
  it("slides the messages with a finger dragged sideways on a bubble, holding the moves once it has begun, and springs back", async () => {
    const { host, scroller, content, at } = await render();
    const [x, y] = at;
    const added = vi.spyOn(EventTarget.prototype, "addEventListener");
    const held = () => added.mock.calls.filter(([type, , options], index) => type === "touchmove" && typeof options === "object" && options.passive === false && added.mock.contexts[index] === scroller).length;
    await commands.touchStep({ type: "touchStart", x, y });
    // Each step is a round trip to the browser: one move to begin the drag, and one to slide.
    for (const dx of [16, 48]) await commands.touchStep({ type: "touchMove", x: x - dx, y });
    await expect.poll(() => slid(content)).toBeLessThan(-20);
    expect(times(host)).toBeGreaterThan(0);
    // A finger selects no text as it drags, so the slide leaves selection alone.
    expect(content.style.userSelect).toBe("");
    // The first press adds the listener that keeps a begun drag's moves from the browser.
    expect(held()).toBe(1);
    // Frames held from the release, so the spring back is still running when it is checked, however slow the machine,
    // and then stepped to its rest rather than waited for on a loaded runner's real frames.
    const frames = holdFrames();
    await commands.touchStep({ type: "touchEnd" });
    frames.step(16);
    expect(slid(content)).toBeLessThan(0);
    const settled = expectGestureSettle(content, { stem: "message", gesture: "slide-times" });
    frames.until(() => !content.hasAttribute("data-ouro-settling"));
    frames.release();
    await settled;
    expect(slid(content)).toBe(0);
    await expect.poll(() => times(host)).toBe(0);
    // No press after it adds another.
    await commands.touchStep({ type: "touchStart", x, y });
    await commands.touchStep({ type: "touchEnd" });
    expect(held()).toBe(1);
  });

  it("leaves an upward drag to the scroll", async () => {
    const { host, scroller, content, at } = await render();
    scroller.scrollTop = scroller.scrollHeight;
    const [x, y] = at;
    const top = scroller.scrollTop;
    await commands.touchDrag({ from: [x, y - 300], to: [x - 8, y], steps: 12, durationMs: 300 });
    await expect.poll(() => scroller.scrollTop).toBeLessThan(top);
    expect(slid(content)).toBe(0);
    expect(times(host)).toBe(0);
  });

  it("leaves a swipe on a swipe-actions row to the row", async () => {
    const { host, content, at } = await render(true);
    const [x, y] = at;
    // Command latency is not a held finger: a slow runner once took over half a second to send the first move, the
    // long press opened the actions menu, and the row never began to drag. Keep that clock still until the moves land.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await commands.touchStep({ type: "touchStart", x, y });
      // Each step is a round trip to the browser, so two: one to begin the drag and one to carry it on.
      for (const dx of [16, 48]) await commands.touchStep({ type: "touchMove", x: x - dx, y });
      await act(async () => vi.advanceTimersByTime(600));
    } finally {
      vi.useRealTimers();
    }
    expect(document.querySelector('[role="menu"]'), "a long press opened the actions menu").toBeNull();
    const row = host.querySelector<HTMLElement>('[data-ouro="swipe-actions"]')!;
    await expect.poll(() => row.hasAttribute("data-dragging")).toBe(true);
    expect(slid(content)).toBe(0);
    expect(times(host)).toBe(0);
  });
});
