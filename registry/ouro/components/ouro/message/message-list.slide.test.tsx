import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands } from "vitest/browser";
import { Attachment } from "@/registry/ouro/components/ouro/message/attachment";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { holdFrames } from "@/registry/ouro/lib/ouro/testing/frames";
import { rubberband } from "@/registry/ouro/lib/ouro/spring";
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
const bubbles = (host: Element) => [...host.querySelectorAll<HTMLElement>("[data-ouro-message-content]")];
// How far the content is slid along x, from its computed transform.
const slid = (content: HTMLElement) => new DOMMatrix(getComputedStyle(content).transform === "none" ? undefined : getComputedStyle(content).transform).m41;

function Chat({ dir, count = 6, maxWidth, wide, untimed }: { dir?: "rtl"; count?: number; maxWidth?: number; wide?: boolean; untimed?: number }) {
  return (
    <div dir={dir} style={{ width: 480 }}>
      <MessageList label="Conversation" style={{ height: 420 }} springy={false} maxWidth={maxWidth}>
        {Array.from({ length: count }, (_, index) => (
          <Message key={index} variant="chat" role={index % 2 ? "assistant" : "user"} name={index % 2 ? "Mara Quill" : "You"} time={index === untimed ? undefined : `9:${10 + index} AM`} dateTime={index === untimed ? undefined : `2026-05-04T09:${10 + index}`}>
            {`Message ${index}`}
          </Message>
        ))}
        {wide && (
          <Message variant="chat" role="assistant" name="Mara Quill" time="9:40 AM" dateTime="2026-05-04T09:40">
            <div data-testid="wide" style={{ width: 200, overflowX: "auto" }}>
              <div style={{ width: 600 }}>A table wider than its bubble</div>
            </div>
            <div data-testid="fits" style={{ overflowX: "auto" }}>
              A short line
            </div>
          </Message>
        )}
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

async function wheelX(scroller: HTMLElement, deltaX: number, deltaY = 0, on: Element = scroller) {
  const [x, y] = gap(scroller);
  await act(async () => {
    on.dispatchEvent(new WheelEvent("wheel", { deltaX, deltaY, clientX: x, clientY: y, bubbles: true }));
  });
}

// Proves the times' fade in, checked the moment they open, in the task that opens them: the fade lasts only the fast
// duration, and on a loaded runner the swipe's act can hand back after it has ended. Await it after the swipe.
function fadeIn(host: Element, reduced: boolean): Promise<void> {
  const fading = new Promise<void>((resolve, reject) => {
    const watch = new MutationObserver(() => {
      const layer = host.querySelector<HTMLElement>('[data-slot="message-list-times"][data-open]');
      if (!layer) return;
      watch.disconnect();
      expectMotion(layer, { stem: "message", state: "data-open", properties: ["opacity"], reduced }).then(resolve, reject);
    });
    watch.observe(host, { subtree: true, attributes: true, attributeFilter: ["data-open"] });
  });
  // Awaited after the swipe: a failure found meanwhile is not an unhandled rejection.
  fading.catch(() => {});
  return fading;
}

// Releases a held drag and proves the bubbles spring back. The frames are held from before the release, so the spring
// is still running when it is checked, however long the release takes to come back from the browser on a loaded runner,
// and it is stepped to its rest rather than waited for on real frames.
async function releaseDrag(content: HTMLElement) {
  const frames = holdFrames();
  await commands.pointerPress({ action: "up" });
  frames.step(16);
  const settled = expectGestureSettle(content, { stem: "message", gesture: "slide-times" });
  frames.until(() => !content.hasAttribute("data-ouro-settling"));
  frames.release();
  await settled;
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
    // While it slides, the drag selects no text, and the scroller never scrolls sideways to the times past its edge.
    expect(getComputedStyle(content).userSelect).toBe("none");
    expect(getComputedStyle(scroller).overflowX).toBe("hidden");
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
    await releaseDrag(content);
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
    await releaseDrag(content);
    expect(slid(content)).toBe(0);
    await expect.poll(() => times(host)).toEqual([]);
    expect(content.style.transform).toBe("");
    expect(getComputedStyle(content).userSelect).not.toBe("none");
    expect(getComputedStyle(scroller).overflowX).not.toBe("hidden");
  });

  it("slides toward the end with a drag in a right-to-left list", async () => {
    const { scroller, content } = await render(<Chat dir="rtl" />);
    const [x, y] = gap(scroller);
    await commands.drag({ from: [x, y], to: [x + 40, y], steps: 8, durationMs: 400, hold: true });
    await expect.poll(() => slid(content)).toBeCloseTo(40, 0);
    await releaseDrag(content);
    expect(slid(content)).toBe(0);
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
    await commands.drag({ from: [x, y], to: [x + 80, y], steps: 8, durationMs: 300, hold: true });
    // Refused at its start, the drag never takes the list, even to hold it where it is.
    expect(content.style.transform).toBe("");
    expect(times(host)).toEqual([]);
    await commands.pointerPress({ action: "up" });
    expect(slid(content)).toBe(0);
    getSelection()?.removeAllRanges();
  });

  it("slides with a horizontal two-finger swipe, never with a vertical one, and springs back once the swipe rests", async () => {
    const { host, scroller, content } = await render(<Chat count={20} />);
    // The swipe's rest is a timer: held, so the times show until the test lets it run.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const top = scroller.scrollTop;
    await wheelX(scroller, 4, 30);
    // As far down as across is the scroll's too.
    await wheelX(scroller, 30, 30);
    expect(slid(content)).toBe(0);
    expect(times(host)).toEqual([]);
    // The times fade in as they show.
    const opening = fadeIn(host, false);
    await wheelX(scroller, 30, 2);
    await opening;
    await wheelX(scroller, 20, 0);
    await expect.poll(() => slid(content)).toBeCloseTo(-50, 0);
    expect(times(host).length).toBeGreaterThan(0);
    expect(scroller.scrollTop).toBe(top);
    // Past the times' column it resists by only as much as the swipe went past it.
    await wheelX(scroller, 50, 0);
    await expect.poll(() => -slid(content)).toBeCloseTo(SLIDE + rubberband(100 - SLIDE, scroller.clientWidth), 0);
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

  it("shows a time beside each message in view that has one, and none beside the messages drawn above and below the view", async () => {
    const { host, scroller, content } = await render(<Chat count={20} untimed={11} />);
    const bubble = (text: string) => bubbles(host).find((each) => each.textContent === text)!;
    // The times a slide should show: each drawn message with a time whose bubble reaches inside the view.
    const expected = () => {
      const view = scroller.getBoundingClientRect();
      return [...host.querySelectorAll<HTMLElement>('[data-ouro="message"]')].flatMap((message) => {
        const box = message.querySelector("[data-ouro-message-content]")!.getBoundingClientRect();
        const time = message.querySelector("[data-ouro-message-header] time");
        return time && box.bottom > view.top && box.top < view.bottom ? [time.textContent] : [];
      });
    };
    const slideAndRead = async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      await wheelX(scroller, 40);
      await expect.poll(() => times(host).length).toBeGreaterThan(0);
      const read = times(host).map((time) => time.textContent);
      await act(async () => vi.advanceTimersByTime(200));
      await expectGestureSettle(content, { stem: "message", gesture: "slide-times" });
      await expect.poll(() => times(host)).toEqual([]);
      vi.useRealTimers();
      return read;
    };
    const scrollBy = async (delta: number) => {
      await act(async () => {
        scroller.scrollTop += delta;
      });
      await new Promise((done) => requestAnimationFrame(() => done(undefined)));
    };
    // Message 8's bubble ends just above the view: drawn, but out of sight.
    await scrollBy(bubble("Message 8").getBoundingClientRect().bottom - scroller.getBoundingClientRect().top + 4);
    expect(bubble("Message 8").getBoundingClientRect().bottom).toBeLessThan(scroller.getBoundingClientRect().top);
    expect(bubble("Message 11").getBoundingClientRect().top).toBeLessThan(scroller.getBoundingClientRect().bottom);
    const top = expected();
    expect(top).not.toContain("9:18 AM");
    expect(top).toContain("9:19 AM");
    // Message 11, in view, has no time, so it shows none.
    expect(top).not.toContain("9:21 AM");
    expect(await slideAndRead()).toEqual(top);
    // Message 12's bubble starts just below the view, with more drawn below it.
    await scrollBy(bubble("Message 12").getBoundingClientRect().top - scroller.getBoundingClientRect().bottom - 4);
    expect(bubble("Message 12").getBoundingClientRect().top).toBeGreaterThan(scroller.getBoundingClientRect().bottom);
    const bottom = expected();
    expect(bottom).not.toContain("9:22 AM");
    expect(bottom).toContain("9:20 AM");
    expect(await slideAndRead()).toEqual(bottom);
  });

  it("follows a swipe that turns back before it rests, and counts a wheel's lines as lines", async () => {
    const { host, scroller, content } = await render(<Chat />);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    // Begun toward the list's start, a swipe is not this gesture.
    await wheelX(scroller, -50);
    expect(content.style.transform).toBe("");
    expect(times(host)).toEqual([]);
    await wheelX(scroller, 50);
    await expect.poll(() => slid(content)).toBeCloseTo(-50, 0);
    // The same swipe, turning back: the bubbles come back with it.
    await wheelX(scroller, -20);
    await expect.poll(() => slid(content)).toBeCloseTo(-30, 0);
    // A mouse wheel that counts in lines moves 16px a line.
    const [x, y] = gap(scroller);
    await act(async () => {
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaX: 2, deltaMode: WheelEvent.DOM_DELTA_LINE, clientX: x, clientY: y, bubbles: true }));
    });
    await expect.poll(() => slid(content)).toBeCloseTo(-62, 0);
    await act(async () => vi.advanceTimersByTime(200));
    await expectGestureSettle(content, { stem: "message", gesture: "slide-times" });
  });

  it("catches the bubbles where they are with a new swipe while they spring back, and holds them", async () => {
    const { host, scroller, content } = await render(<Chat />);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const frames = holdFrames();
    await wheelX(scroller, 60);
    await act(async () => vi.advanceTimersByTime(200));
    await act(async () => frames.step(50));
    const caught = -slid(content);
    expect(caught).toBeGreaterThan(0);
    expect(caught).toBeLessThan(60);
    await wheelX(scroller, 1);
    expect(content.hasAttribute("data-ouro-settling")).toBe(false);
    // The spring it caught never runs again: the bubbles stay where the swipe has them, their times showing.
    await act(async () => frames.step(2000));
    expect(-slid(content)).toBeCloseTo(caught + 1, 0);
    expect(times(host).length).toBeGreaterThan(0);
    frames.release();
    await act(async () => vi.advanceTimersByTime(200));
    await expectGestureSettle(content, { stem: "message", gesture: "slide-times" });
  });

  it("catches the bubbles with a drag toward the end while they spring back, though with nothing showing such a drag does nothing", async () => {
    const { host, scroller, content } = await render(<Chat />);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const frames = holdFrames();
    await wheelX(scroller, 60);
    await act(async () => vi.advanceTimersByTime(200));
    await act(async () => frames.step(50));
    const caught = -slid(content);
    expect(caught).toBeGreaterThan(20);
    const [x, y] = gap(scroller);
    await commands.drag({ from: [x, y], to: [x + 10, y], steps: 4, durationMs: 100, hold: true });
    // The drag holds them, toward where they rest by what it moved: the spring it caught never runs again.
    await act(async () => frames.step(2000));
    expect(-slid(content)).toBeGreaterThan(0);
    expect(-slid(content)).toBeLessThan(caught);
    expect(times(host).length).toBeGreaterThan(0);
    await commands.pointerPress({ action: "up" });
    frames.release();
    await expectGestureSettle(content, { stem: "message", gesture: "slide-times" });
  });

  it("leaves a swipe inside something that scrolls sideways to it, and slides on one that could but fits, inside a page that scrolls sideways", async () => {
    const { host, scroller, content } = await render(
      <div style={{ width: 480, overflowX: "auto" }}>
        <div style={{ width: 900 }}>
          <Chat wide />
        </div>
      </div>,
    );
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await wheelX(scroller, 40, 0, host.querySelector('[data-testid="wide"]')!);
    expect(slid(content)).toBe(0);
    expect(times(host)).toEqual([]);
    const fits = host.querySelector<HTMLElement>('[data-testid="fits"]')!;
    expect(fits.scrollWidth).toBe(fits.clientWidth);
    await wheelX(scroller, 40, 0, fits);
    await expect.poll(() => slid(content)).toBeCloseTo(-40, 0);
    await act(async () => vi.advanceTimersByTime(200));
    await expectGestureSettle(content, { stem: "message", gesture: "slide-times" });
  });

  it("slides with a swipe on a message of files alone, and shows its time too", async () => {
    const { host, scroller, content } = await render(
      <div style={{ width: 480 }}>
        <MessageList label="Conversation" style={{ height: 420 }} springy={false}>
          <Message variant="chat" role="user" name="You" time="9:10 AM" dateTime="2026-05-04T09:10">
            Send the agenda?
          </Message>
          <Message variant="chat" role="assistant" name="Mara Quill" time="9:11 AM" dateTime="2026-05-04T09:11" attachments={<Attachment name="agenda.pdf" />} />
        </MessageList>
      </div>,
    );
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await wheelX(scroller, 40, 0, host.querySelector('[data-ouro="attachment"]')!);
    await expect.poll(() => slid(content)).toBeCloseTo(-40, 0);
    expect(times(host).map((time) => time.textContent)).toEqual(["9:10 AM", "9:11 AM"]);
    // Level with the files, not with the hidden bubble above them.
    const files = host.querySelector('[data-ouro="attachment"]')!.getBoundingClientRect();
    const at = times(host)[1]!.getBoundingClientRect();
    expect(at.top).toBeGreaterThanOrEqual(files.top - at.height);
    expect(at.bottom).toBeLessThanOrEqual(files.bottom + at.height);
    await act(async () => vi.advanceTimersByTime(200));
    await expectGestureSettle(content, { stem: "message", gesture: "slide-times" });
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
    // Narrower than its scroller, so the list's own box, which holds the times, is not the scroller's.
    const { host, scroller, content } = await render(<Chat maxWidth={400} />);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const before = bubbles(host).map((bubble) => bubble.getBoundingClientRect().left);
    const opening = fadeIn(host, true);
    await wheelX(scroller, 60);
    const layer = host.querySelector<HTMLElement>('[data-slot="message-list-times"]')!;
    // A loaded runner can stall the page for the whole fade before the swipe's act hands back: let it run its course here.
    while (layer.getAnimations().some((animation) => animation.playState === "running")) await new Promise((resolve) => requestAnimationFrame(resolve));
    await opening;
    expect(getComputedStyle(layer).opacity).toBe("1");
    bubbles(host).forEach((bubble, index) => expect(bubble.getBoundingClientRect().left).toBe(before[index]));
    expect(content.hasAttribute("data-ouro-settling")).toBe(false);
    // Each time sits beside its own bubble, 8px off it on the side away from the list's edge, inside the list and clear of every bubble.
    const list = content.getBoundingClientRect();
    expect(times(host).length).toBeGreaterThan(0);
    for (const time of times(host)) {
      const at = time.getBoundingClientRect();
      expect(at.left).toBeGreaterThanOrEqual(list.left);
      expect(at.right).toBeLessThanOrEqual(list.right);
      const own = bubbles(host).find((bubble) => Math.abs(bubble.getBoundingClientRect().top + bubble.getBoundingClientRect().height / 2 - (at.top + at.height / 2)) < 1)!.getBoundingClientRect();
      if ((own.left + own.right) / 2 < (list.left + list.right) / 2) expect(at.left - own.right).toBeCloseTo(8, 0);
      else expect(own.left - at.right).toBeCloseTo(8, 0);
      for (const bubble of bubbles(host)) {
        const box = bubble.getBoundingClientRect();
        expect(at.right <= box.left || at.left >= box.right || at.bottom <= box.top || at.top >= box.bottom).toBe(true);
      }
    }
    // Once the swipe rests the times fade out, then go.
    // Read as the release lands: the fade is 150ms of real time, and a slow frame after it would find it done and the layer gone.
    let fading: string[] = [];
    await act(async () => {
      vi.advanceTimersByTime(200);
      fading = layer.getAnimations().map((animation) => (animation as CSSTransition).transitionProperty);
    });
    expect(layer.hasAttribute("data-open")).toBe(false);
    expect(fading).toEqual(["opacity"]);
    await expect.poll(() => times(host)).toEqual([]);
  });

  it("with reduced motion keeps the times a new swipe shows while they fade out", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const { host, scroller } = await render(<Chat />);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await wheelX(scroller, 60);
    const layer = host.querySelector<HTMLElement>('[data-slot="message-list-times"]')!;
    await expect.poll(() => getComputedStyle(layer).opacity).toBe("1");
    let fading = 0;
    await act(async () => {
      vi.advanceTimersByTime(200);
      fading = layer.getAnimations().length;
    });
    expect(fading).toBe(1);
    await wheelX(scroller, 10);
    await expect.poll(() => getComputedStyle(layer).opacity).toBe("1");
    expect(layer.hasAttribute("data-open")).toBe(true);
    expect(times(host).length).toBeGreaterThan(0);
  });

  it("with reduced motion goes quietly when the list leaves mid-fade", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const { host, scroller } = await render(<Chat />);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await wheelX(scroller, 60);
    const layer = host.querySelector<HTMLElement>('[data-slot="message-list-times"]')!;
    await expect.poll(() => getComputedStyle(layer).opacity).toBe("1");
    await act(async () => vi.advanceTimersByTime(200));
    const fade = layer.getAnimations()[0]!.finished;
    await act(async () => roots.splice(0).forEach((root) => root.unmount()));
    // Gone with the list, the fade is cancelled, so nothing reaches for the list after it.
    await expect(fade).rejects.toMatchObject({ name: "AbortError" });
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
