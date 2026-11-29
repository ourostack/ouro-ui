import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands } from "vitest/browser";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { expectGestureSettle, expectMotion } from "@/registry/ouro/lib/ouro/testing/motion";

// How far the messages slide before they resist, in px: the time column's width.
const SLIDE = 72;

const roots: Root[] = [];
const nodes: Element[] = [];
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of nodes.splice(0)) node.remove();
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

async function render(node: ReactNode, created?: () => void) {
  const host = document.createElement("div");
  document.body.append(host);
  nodes.push(host);
  const root = createRoot(host);
  roots.push(root);
  // React listens for every event on the root as it is created; what the list adds comes after.
  created?.();
  await act(async () => root.render(node));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
  // The slide loads in the list's lazy chunk, and the list picks it up when it arrives.
  await import("@/registry/ouro/components/ouro/message/message-parts");
  await act(async () => {});
  return { host, scroller, content };
}

const times = (host: Element) => [...host.querySelectorAll<HTMLElement>('[data-slot="message-list-time"]')];
const bubbles = (host: Element) => [...host.querySelectorAll<HTMLElement>('[data-ouro-part="bubble"]')];
// How far the content is slid along x, from its computed transform.
const slid = (content: HTMLElement) => new DOMMatrix(getComputedStyle(content).transform === "none" ? undefined : getComputedStyle(content).transform).m41;

function Chat({ dir, count = 6 }: { dir?: "rtl"; count?: number }) {
  return (
    <div dir={dir} style={{ width: 480 }}>
      <MessageList label="Conversation" style={{ height: 420 }} springy={false}>
        {Array.from({ length: count }, (_, index) => (
          <Message key={index} variant="chat" role={index % 2 ? "assistant" : "user"} name={index % 2 ? "Mara Quill" : "You"} time={`9:${10 + index} AM`} dateTime={`2026-05-04T09:${10 + index}`}>
            {`Message ${index}`}
          </Message>
        ))}
      </MessageList>
    </div>
  );
}

// A point in the list's empty space, beside a bubble: a mouse drags the list only away from text it could select.
function gap(scroller: HTMLElement): [number, number] {
  const bubble = bubbles(scroller).at(-1)!.getBoundingClientRect();
  const box = scroller.getBoundingClientRect();
  return [Math.round((box.left + box.right) / 2), Math.round(bubble.top + bubble.height / 2)];
}

async function wheelX(scroller: HTMLElement, deltaX: number, deltaY = 0) {
  const [x, y] = gap(scroller);
  await act(async () => {
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaX, deltaY, clientX: x, clientY: y, bubbles: true }));
  });
}

describe("MessageList slide to see times", () => {
  it("adds no listener and draws no time until the reader slides", async () => {
    const spy = () => vi.spyOn(EventTarget.prototype, "addEventListener");
    let added: ReturnType<typeof spy> | undefined;
    const { host, content } = await render(<Chat />, () => (added = spy()));
    // React's own listeners go on its roots and portals, passive where they can be; a drag's would go on the window, and a finger's held moves need a listener that is not passive.
    const calls = added!.mock.calls.map(([type, , options], index) => ({ type, on: added!.mock.contexts[index], passive: typeof options === "object" ? options.passive : undefined }));
    expect(calls.filter((call) => call.on === window).map((call) => call.type)).toEqual([]);
    expect(calls.filter((call) => call.passive === false).map((call) => call.type)).toEqual([]);
    expect(times(host)).toEqual([]);
    expect(content.style.transform).toBe("");
  });

  it("leaves a finger's vertical scroll and pinch to the browser, and its horizontal drag to the slide", async () => {
    const { scroller } = await render(<Chat />);
    expect(getComputedStyle(scroller).touchAction).toBe("pan-y pinch-zoom");
  });

  it("slides every bubble aside with a drag to show its time in the trailing margin, resists past its width, and springs back", async () => {
    const { host, scroller, content } = await render(<Chat />);
    const [x, y] = gap(scroller);
    const before = bubbles(host).map((bubble) => bubble.getBoundingClientRect().left);
    await commands.drag({ from: [x, y], to: [x - 40, y], steps: 8, durationMs: 400, hold: true });
    // Followed one to one inside its width: every bubble moves together.
    await expect.poll(() => slid(content)).toBeCloseTo(-40, 0);
    bubbles(host).forEach((bubble, index) => expect(bubble.getBoundingClientRect().left).toBeCloseTo(before[index]! - 40, 0));
    // Each message in view shows its own time, hidden from screen readers, which hear each message's time already.
    const shown = times(host);
    expect(shown.length).toBeGreaterThan(0);
    for (const time of shown) {
      expect(time.closest('[aria-hidden="true"]')).not.toBeNull();
      expect(time.textContent).toMatch(/^9:1\d AM$/);
    }
    // Each drag is one press and one release: pressing a held button again is input no person makes,
    // and WebKit then believes the button stays down for the files that run after this one.
    await commands.pointerPress({ action: "up" });
    await expectGestureSettle(content, { stem: "message", gesture: "slide-times" });
    await commands.drag({ from: [x, y], to: [x - 240, y], steps: 10, durationMs: 400, hold: true });
    // Past its width it resists: it follows less than the pointer did, and still a little more than its width.
    await expect.poll(() => -slid(content)).toBeGreaterThan(SLIDE);
    expect(-slid(content)).toBeLessThan(200);
    // Fully slid, each time sits in the margin the bubbles left, beside its own bubble and inside the list.
    const box = scroller.getBoundingClientRect();
    const tops = bubbles(host).filter((bubble) => bubble.getBoundingClientRect().bottom > box.top);
    for (const time of times(host)) {
      const at = time.getBoundingClientRect();
      expect(at.right).toBeLessThanOrEqual(box.right);
      expect(at.left).toBeGreaterThan(Math.max(...tops.map((bubble) => bubble.getBoundingClientRect().right)));
      expect(tops.some((bubble) => Math.abs(bubble.getBoundingClientRect().top + bubble.getBoundingClientRect().height / 2 - (at.top + at.height / 2)) < 1)).toBe(true);
    }
    await commands.pointerPress({ action: "up" });
    await expectGestureSettle(content, { stem: "message", gesture: "slide-times" });
    expect(slid(content)).toBe(0);
    await expect.poll(() => times(host)).toEqual([]);
    expect(content.style.transform).toBe("");
  });

  it("leaves a mouse's drag on a bubble to the text, and a drag toward the start does nothing", async () => {
    const { host, scroller, content } = await render(<Chat />);
    const bubble = bubbles(host).at(-1)!.getBoundingClientRect();
    const y = Math.round(bubble.top + bubble.height / 2);
    await commands.drag({ from: [Math.round(bubble.left + 4), y], to: [Math.round(bubble.left - 60), y], steps: 8, durationMs: 300 });
    expect(slid(content)).toBe(0);
    expect(times(host)).toEqual([]);
    // That drag selected text. A press on a selection and a move start dragging the text out, a drag and drop
    // that WebKit keeps going after this file, so its next files see a hover nothing made.
    getSelection()?.removeAllRanges();
    const [x] = gap(scroller);
    await commands.drag({ from: [x, y], to: [x + 80, y], steps: 8, durationMs: 300 });
    expect(slid(content)).toBe(0);
    expect(times(host)).toEqual([]);
    getSelection()?.removeAllRanges();
  });

  it("slides with a horizontal two-finger swipe, never with a vertical one, and springs back once the swipe rests", async () => {
    const { host, scroller, content } = await render(<Chat count={20} />);
    // The swipe's rest is a timer: held, so the times show until the test lets it run.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const top = scroller.scrollTop;
    await wheelX(scroller, 4, 30);
    expect(slid(content)).toBe(0);
    expect(times(host)).toEqual([]);
    await wheelX(scroller, 30, 2);
    // The times fade in as they show.
    await expectMotion(host.querySelector('[data-slot="message-list-times"]')!, { stem: "message", state: "data-open", properties: ["opacity"], reduced: false });
    await wheelX(scroller, 20, 0);
    await expect.poll(() => slid(content)).toBeCloseTo(-50, 0);
    expect(times(host).length).toBeGreaterThan(0);
    expect(scroller.scrollTop).toBe(top);
    // A moment short of resting, it holds; once the swipe has rested, the bubbles spring back.
    await act(async () => vi.advanceTimersByTime(100));
    expect(content.hasAttribute("data-ouro-settling")).toBe(false);
    await wheelX(scroller, 1);
    await act(async () => vi.advanceTimersByTime(100));
    expect(content.hasAttribute("data-ouro-settling")).toBe(false);
    await act(async () => vi.advanceTimersByTime(100));
    await expectGestureSettle(content, { stem: "message", gesture: "slide-times" });
    expect(slid(content)).toBe(0);
    await expect.poll(() => times(host)).toEqual([]);
  });

  it("slides toward the start in a right-to-left list, its times in the left margin", async () => {
    const { host, scroller, content } = await render(<Chat dir="rtl" />);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await wheelX(scroller, -50);
    await expect.poll(() => slid(content)).toBeCloseTo(50, 0);
    await wheelX(scroller, -22);
    await expect.poll(() => slid(content)).toBeCloseTo(SLIDE, 0);
    const box = scroller.getBoundingClientRect();
    const start = Math.min(...bubbles(host).map((bubble) => bubble.getBoundingClientRect().left));
    for (const time of times(host)) {
      expect(time.getBoundingClientRect().left).toBeGreaterThanOrEqual(box.left);
      expect(time.getBoundingClientRect().right).toBeLessThan(start);
    }
    await act(async () => vi.advanceTimersByTime(200));
    await expectGestureSettle(content, { stem: "message", gesture: "slide-times" });
  });

  it("with reduced motion fades the times in beside their bubbles and slides nothing", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const { host, scroller, content } = await render(<Chat />);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const before = bubbles(host).map((bubble) => bubble.getBoundingClientRect().left);
    await wheelX(scroller, 60);
    const layer = host.querySelector<HTMLElement>('[data-slot="message-list-times"]')!;
    await expectMotion(layer, { stem: "message", state: "data-open", properties: ["opacity"], reduced: true });
    expect(getComputedStyle(layer).opacity).toBe("1");
    bubbles(host).forEach((bubble, index) => expect(bubble.getBoundingClientRect().left).toBe(before[index]));
    expect(content.hasAttribute("data-ouro-settling")).toBe(false);
    // Each time sits beside its own bubble, on the side away from the list's edge, clear of every bubble.
    for (const time of times(host)) {
      const at = time.getBoundingClientRect();
      for (const bubble of bubbles(host)) {
        const box = bubble.getBoundingClientRect();
        expect(at.right <= box.left || at.left >= box.right || at.bottom <= box.top || at.top >= box.bottom).toBe(true);
      }
    }
    // Once the swipe rests the times fade out, then go.
    await act(async () => vi.advanceTimersByTime(200));
    expect(layer.hasAttribute("data-open")).toBe(false);
    expect(layer.getAnimations().map((animation) => (animation as CSSTransition).transitionProperty)).toEqual(["opacity"]);
    await expect.poll(() => times(host)).toEqual([]);
  });

  it("with reduced motion lets go of a flick released before its times are drawn", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const { host, scroller } = await render(<Chat />);
    const [x, y] = gap(scroller);
    const pointer = (type: string, clientX: number) =>
      scroller.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: "mouse", isPrimary: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX, clientY: y }));
    const errors: unknown[] = [];
    const caught = (event: ErrorEvent) => {
      errors.push(event.error);
      event.preventDefault();
    };
    window.addEventListener("error", caught);
    // Pressed, moved and let go before React draws the times the move showed.
    await act(async () => {
      pointer("pointerdown", x);
      pointer("pointermove", x - 20);
      pointer("pointermove", x - 40);
      pointer("pointerup", x - 40);
    });
    window.removeEventListener("error", caught);
    expect(errors).toEqual([]);
    await expect.poll(() => times(host)).toEqual([]);
  });
});
