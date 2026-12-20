import { createRef, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { commands, server, userEvent } from "vitest/browser";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, type MessageListActions } from "@/registry/ouro/components/ouro/message/message-list";
import { isFlingKick } from "@/registry/ouro/components/ouro/message/message-list-styles";
import { springAt } from "@/registry/ouro/lib/ouro/spring";
import { OuroProvider } from "@/registry/ouro/lib/ouro/ouro-provider";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { holdFrames } from "@/registry/ouro/lib/ouro/testing/frames";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

/**
 * Spies on the frames asked for from now on, leaving out the scroll thumbs' own: they draw beside the list as it scrolls,
 * and these tests count the list's. `mockRestore()` gives the frame function back.
 */
function askedFrames() {
  const request = window.requestAnimationFrame;
  const asked = vi.fn((callback: FrameRequestCallback) => callback);
  const spy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    if (!new Error().stack?.includes("scroll-thumb")) asked(callback);
    return request.call(window, callback);
  });
  return Object.assign(asked, { mockRestore: () => void spy.mockRestore() });
}

// The feel the docs give: a message trails LAG of each scroll once REACH px from where the reader
// scrolls, at most SPREAD px, follows STRETCH of a push past an end, and settles on SPRING.
const LAG = 0.14;
const REACH = 400;
const SPREAD = 20;
const STRETCH = 0.25;
const SPRING = { response: 0.42, damping: 0.72 };

const roots: Root[] = [];
const nodes: Element[] = [];
afterEach(async () => {
  // Each test's requestAnimationFrame spy comes down here, so the next test counts only its own calls.
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of nodes.splice(0)) node.remove();
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  nodes.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  // Every message in: a long conversation puts its older messages in above the newest, a few a frame.
  return {
    scroller,
    root,
    messages: () => [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')],
    rerender: (next: ReactNode) => act(async () => root.render(next)),
  };
}

// Whole, unless a test asks for windowing: the springs move what is drawn, and these conversations are short.
function Chat({ count, from = 0, height = 300, springy, windowing = false, words = 3 }: { count: number; from?: number; height?: number; springy?: boolean; windowing?: boolean; words?: number }) {
  return (
    <div>
      <button type="button">Before</button>
      <MessageList label="Conversation" style={{ height }} springy={springy} windowing={windowing}>
        {Array.from({ length: count }, (_, index) => (
          <Message key={from + index} id={`m-${from + index}`} role={(from + index) % 2 ? "assistant" : "user"} name={(from + index) % 2 ? "Ouro" : "Ana"}>
            {`Message ${from + index}: ${"rest the dough ".repeat(words)}`}
          </Message>
        ))}
      </MessageList>
    </div>
  );
}

/** How far the springs draw a message from its place, in px: 0 with no transform. */
function shiftOf(element: HTMLElement): number {
  const transform = element.style.transform;
  return transform === "" ? 0 : Number(/^translateY\((.+)px\)$/.exec(transform)![1]);
}

/** Where a message is laid out, its spring left out. */
function laidOut(element: HTMLElement): { top: number; bottom: number; middle: number } {
  const box = element.getBoundingClientRect();
  const shift = shiftOf(element);
  return { top: box.top - shift, bottom: box.bottom - shift, middle: (box.top + box.bottom) / 2 - shift };
}

/** The reader's wheel over the list at `y`, `delta` px, and the scroll it makes and its end, as the browser would send them. */
function wheel(scroller: HTMLElement, delta: number, y: number) {
  scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: delta, clientY: y, bubbles: true }));
  scroller.scrollTop += delta;
  scroller.dispatchEvent(new Event("scroll"));
  scroller.dispatchEvent(new Event("scrollend"));
}

/** The browser's next scroll event on the list: after `wheel`, its own, which it sends at the next frame. */
const nextScroll = (scroller: HTMLElement) => new Promise((resolve) => scroller.addEventListener("scroll", resolve, { once: true }));

/** A finger at `y` over the list: the touch event the list reads, in any browser (WebKit on a desktop makes no TouchEvent). */
function finger(scroller: HTMLElement, type: "touchstart" | "touchmove", y: number) {
  scroller.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { touches: [{ clientY: y }] }));
}

/** Scrolls the list in code and waits for the browser's scroll event. */
async function scrollInCode(scroller: HTMLElement, top: number) {
  const scrolled = new Promise((resolve) => scroller.addEventListener("scroll", resolve, { once: true }));
  scroller.scrollTop = top;
  await scrolled;
}

/** Where a message stands `ms` into a spring that a scroll of `kick` px and a push of `push` px started. */
function springFor(reach: number, kick: number, push: number, ms: number) {
  return springAt(SPREAD * Math.tanh((kick * LAG * reach - push * (1 - LAG * reach)) / SPREAD), 0, 0, ms, SPRING);
}

/**
 * Checks each message against its spring `ms` (the first frame's 16ms) after it began, from where it is laid out
 * relative to `from`: the pointer's height, or the box of the message the keys focused.
 */
function expectFirstFrame(messages: HTMLElement[], from: number | { top: number; bottom: number }, kick: number, push = 0, ms = 16) {
  const span = typeof from === "number" ? { top: from, bottom: from } : from;
  let moved = 0;
  for (const message of messages) {
    // From the message's nearer edge: the message the pointer is in has no reach.
    const box = laidOut(message);
    const reach = Math.min(Math.max(span.top - box.bottom, box.top - span.bottom, 0) / REACH, 1);
    const want = springFor(reach, kick, push, ms);
    if (Math.abs(want.value) < 0.25 && Math.abs(want.velocity) < 0.01) expect(message.style.transform).toBe("");
    else {
      expect(shiftOf(message)).toBeCloseTo(want.value, 4);
      moved++;
    }
  }
  return moved;
}

/** Whether a message is within half the list's height of its view, where the springs move messages. */
function near(scroller: HTMLElement, message: HTMLElement) {
  const view = scroller.getBoundingClientRect();
  const box = laidOut(message);
  return box.bottom > view.top - view.height / 2 && box.top < view.bottom + view.height / 2;
}

/** Sets the reduced motion preference and waits until the page's media query reads it. */
async function reduceMotion(reduce: boolean) {
  await commands.emulateMedia({ reducedMotion: reduce ? "reduce" : "no-preference" });
  await expect.poll(() => matchMedia("(prefers-reduced-motion: reduce)").matches).toBe(reduce);
}

function expectAtRest(messages: HTMLElement[]) {
  for (const message of messages) {
    expect(message.hasAttribute("style")).toBe(false);
    expect(message.hasAttribute("data-ouro-settling")).toBe(false);
    expect(getComputedStyle(message).transform).toBe("none");
    expect(getComputedStyle(message).willChange).toBe("auto");
  }
}

describe("MessageList springs", () => {
  it("follows OuroProvider's motion over the device: reduced moves nothing, full springs", async () => {
    const still = await render(
      <OuroProvider motion="reduced">
        <Chat count={40} />
      </OuroProvider>,
    );
    await scrollInCode(still.scroller, 600);
    const frames = holdFrames();
    const asked = askedFrames();
    wheel(still.scroller, 30, still.scroller.getBoundingClientRect().top);
    expect(asked).not.toHaveBeenCalled();
    frames.step(16);
    expectAtRest(still.messages());

    await reduceMotion(true);
    const moving = await render(
      <OuroProvider motion="full">
        <Chat count={40} />
      </OuroProvider>,
    );
    await scrollInCode(moving.scroller, 600);
    wheel(moving.scroller, 30, moving.scroller.getBoundingClientRect().top);
    frames.step(16);
    expect(moving.scroller.querySelector("[data-ouro-settling]")).not.toBeNull();
    frames.step(1000);
    await reduceMotion(false);
  });

  it("trails the wheel the more the farther a message is from the pointer, and settles back to no transform", async () => {
    const { scroller, messages } = await render(<Chat count={40} />);
    await scrollInCode(scroller, 600);
    const frames = holdFrames();
    const view = scroller.getBoundingClientRect();
    const pointer = view.top + 20;
    wheel(scroller, 30, pointer);
    const top = scroller.scrollTop;
    frames.step(16);
    const band = messages().filter((message) => near(scroller, message));
    expect(expectFirstFrame(band, pointer, 30)).toBeGreaterThan(3);
    for (const message of messages()) if (!band.includes(message)) expect(message.style.transform).toBe("");
    // A message the pointer's reader focuses keeps trailing: only the keys' focus lands it at once.
    const clicked = band.findLast((message) => message.style.transform !== "")!;
    clicked.focus({ preventScroll: true });
    expect(clicked.style.transform).not.toBe("");
    // A frame later, with no more scrolling, each has run 32ms of the same spring.
    frames.step(16);
    expect(expectFirstFrame(band, pointer, 30, 0, 32)).toBeGreaterThan(3);
    // Scrolling down, the messages trail below their places, and drawn with a layer of their own.
    const moving = band.filter((message) => message.style.transform !== "");
    for (const message of moving) {
      expect(shiftOf(message)).toBeGreaterThan(0);
      expect(message.style.willChange).toBe("transform");
      expect(message.hasAttribute("data-ouro-settling")).toBe(true);
    }
    // Scrolled on, then let go, they close in with a hint of overshoot, less than a pixel, and come to rest with no transform at all.
    const farthest = moving.at(-1)!;
    for (let frame = 0; frame < 6; frame++) {
      wheel(scroller, 30, pointer);
      frames.step(16);
    }
    let least = shiftOf(farthest);
    frames.until(() => {
      least = Math.min(least, shiftOf(farthest));
      return scroller.querySelector("[data-ouro-settling]") === null;
    });
    expect(least).toBeLessThan(0);
    expect(least).toBeGreaterThan(-1);
    expect(scroller.scrollTop).toBe(top + 180);
    expectAtRest(messages());
  });

  it("moves the whole conversation on a push past either end, each message trailing it a little, and draws it back", async () => {
    const { scroller, messages } = await render(<Chat count={30} />);
    const frames = holdFrames();
    const view = scroller.getBoundingClientRect();
    const pointer = view.top + view.height * 0.75;
    // At the bottom, a wheel down has nowhere to scroll: every message rises, those near the pointer most.
    const bottom = scroller.scrollTop;
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 80, clientY: pointer, bubbles: true }));
    frames.step(16);
    const band = messages().filter((message) => near(scroller, message));
    expect(expectFirstFrame(band, pointer, 0, 80 * STRETCH)).toBeGreaterThan(3);
    for (const message of band.filter((each) => each.style.transform !== "")) expect(shiftOf(message)).toBeLessThan(0);
    frames.step(16);
    expect(expectFirstFrame(band, pointer, 0, 80 * STRETCH, 32)).toBeGreaterThan(3);
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    expect(scroller.scrollTop).toBe(bottom);
    expectAtRest(messages());
  });

  it("moves a conversation shorter than the list as one on a push, so no message runs into the next", async () => {
    // A short conversation has no scroll range, so every turn of the wheel either way pushes past an end.
    const { scroller, messages } = await render(<Chat count={10} height={900} />);
    expect(scroller.scrollHeight).toBe(scroller.clientHeight);
    const frames = holdFrames();
    const all = messages();
    const pointer = laidOut(all.at(-1)!).middle;
    expect(pointer - laidOut(all[0]!).bottom).toBeGreaterThan(REACH);
    // Where neighbours are drawn, less where they are laid out: how far each gap has closed.
    const closed = () => all.slice(1).map((message, index) => shiftOf(all[index]!) - shiftOf(message));
    let most = 0;
    let farthest = 0;
    for (const delta of [40, 40, 40, 40, -40, -40, -40, -40]) {
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: delta, clientY: pointer, bubbles: true }));
      frames.step(16);
      most = Math.max(most, ...closed());
      farthest = Math.max(farthest, Math.abs(shiftOf(all[0]!)));
    }
    // The message farthest from the pointer moves with the rest, and each trails by its share of the push alone (LAG
    // of each 10px push, 1.4px, at most): no gap closes by more.
    expect(farthest).toBeGreaterThan(SPREAD / 2);
    expect(most).toBeLessThan(LAG * 10);
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    expectAtRest(all);
  });

  it("pushes the messages down at the top, counting a wheel's lines as 40px each", async () => {
    const { scroller, messages } = await render(<Chat count={30} />);
    await scrollInCode(scroller, 0);
    const frames = holdFrames();
    const view = scroller.getBoundingClientRect();
    const pointer = view.top + view.height * 0.25;
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -2, deltaMode: 1, clientY: pointer, bubbles: true }));
    frames.step(16);
    const band = messages().filter((message) => near(scroller, message));
    expect(expectFirstFrame(band, pointer, 0, -80 * STRETCH)).toBeGreaterThan(3);
    for (const message of band.filter((each) => each.style.transform !== "")) expect(shiftOf(message)).toBeGreaterThan(0);
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    expect(scroller.scrollTop).toBe(0);
    expectAtRest(messages());
  });

  it("pushes nothing for a wheel away from an end, or one that scrolls", async () => {
    const { scroller, messages } = await render(<Chat count={30} />);
    await scrollInCode(scroller, 400);
    const frames = holdFrames();
    const pointer = scroller.getBoundingClientRect().top + 10;
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 60, clientY: pointer, bubbles: true }));
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -60, clientY: pointer, bubbles: true }));
    frames.step(16);
    expectAtRest(messages());
  });

  it("never changes the scroll position, and keeps the reader's place by where messages are laid out", async () => {
    const { scroller, messages, rerender } = await render(<Chat count={30} from={20} />);
    await scrollInCode(scroller, 300);
    const frames = holdFrames();
    const view = scroller.getBoundingClientRect();
    const pointer = view.bottom - 10;
    // The browser's own scroll event comes first, so the frame that loads the history is the springs' next.
    wheel(scroller, -40, pointer);
    await nextScroll(scroller);
    const reading = messages().find((message) => laidOut(message).top >= view.top)!;
    const place = laidOut(reading).top;
    // Older messages load above in the same frame: the list keeps the reader's place by drawing the content up, without
    // writing the scroll position while the wheel turns, and no message trails it, only the reader's 40px.
    const before = scroller.scrollTop;
    await rerender(<Chat count={50} from={0} />);
    expect(scroller.scrollTop).toBe(before);
    frames.step(16);
    expect(expectFirstFrame(messages().filter((message) => near(scroller, message)), pointer, -40)).toBeGreaterThan(3);
    expect(laidOut(reading).top).toBeCloseTo(place, 0);
    // More history while they spring: the one being read stays where it is laid out.
    await rerender(<Chat count={70} from={-20} />);
    expect(scroller.scrollTop).toBe(before);
    expect(laidOut(reading).top).toBeCloseTo(place, 0);
    // The wheel rests: the scroll position takes what went in above in one move, in a frame, which no message trails either.
    frames.step(100);
    await expect
      .poll(() => {
        frames.step(16);
        return scroller.scrollTop;
      })
      .toBeGreaterThan(before + 200);
    expect(scroller.scrollTop).toBeGreaterThan(before + 200);
    expect(laidOut(reading).top).toBeCloseTo(place, 0);
    const kept = scroller.scrollTop;
    scroller.dispatchEvent(new Event("scrollend"));
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    expect(scroller.scrollTop).toBe(kept);
    expect(laidOut(reading).top).toBeCloseTo(place, 0);
  });

  it("moves only the messages in or near view, reading as few in a thousand as in fifty, on one frame loop", async () => {
    const reads: number[] = [];
    for (const count of [50, 1000]) {
      // The whole list, so a thousand messages are in the page.
      const { scroller, messages } = await render(<Chat count={count} windowing={false} />);
      await scrollInCode(scroller, scroller.scrollHeight / 2);
      const frames = holdFrames();
      const asked = askedFrames();
      const pointer = scroller.getBoundingClientRect().top;
      wheel(scroller, 20, pointer);
      wheel(scroller, 20, pointer);
      // Two scrolls in one frame ask for one frame.
      expect(asked).toHaveBeenCalledTimes(1);
      const measured = vi.spyOn(Element.prototype, "getBoundingClientRect");
      frames.step(16);
      reads.push(measured.mock.calls.length);
      measured.mockRestore();
      expect(asked).toHaveBeenCalledTimes(2);
      const moving = messages().filter((message) => message.style.transform !== "");
      expect(moving.length).toBeGreaterThan(3);
      expect(moving.length).toBeLessThan(20);
      for (const message of moving) expect(near(scroller, message)).toBe(true);
      frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
      // At rest the loop stops: no frame is asked for.
      const settled = asked.mock.calls.length;
      frames.step(16);
      expect(asked).toHaveBeenCalledTimes(settled);
      asked.mockRestore();
      frames.release();
      await act(async () => roots.pop()!.unmount());
    }
    // Halving finds the messages near view: twenty times the messages takes a handful more reads.
    expect(reads[1]! - reads[0]!).toBeLessThanOrEqual(8);
  });

  it("starts a message that comes near mid-scroll where its nearest moving neighbour is, so no gap opens", async () => {
    // Well down the page, so every message's place on screen is far from 0.
    const { scroller, messages } = await render(
      <div style={{ paddingTop: 2000 }}>
        <Chat count={60} height={400} />
      </div>,
    );
    await scrollInCode(scroller, 800);
    const frames = holdFrames();
    const view = scroller.getBoundingClientRect();
    // The first scroll leaves the messages trailing by different amounts; the next, from far above, moves all
    // those near the band's bottom alike, so a message that arrives there matches the one it started from.
    wheel(scroller, 30, view.top + 150);
    frames.step(16);
    const before = new Set(messages().filter((message) => message.style.transform !== ""));
    wheel(scroller, 150, view.top - 500);
    frames.step(16);
    const last = [...before].at(-1)!;
    const arrived = messages().slice(messages().indexOf(last) + 1).filter((message) => message.style.transform !== "");
    expect(arrived.length).toBeGreaterThan(0);
    for (const message of arrived) expect(shiftOf(message)).toBeCloseTo(shiftOf(last), 3);
    // The messages that left the band at the top rest at once.
    for (const message of messages().filter((each) => each.style.transform !== "")) expect(near(scroller, message)).toBe(true);
    expect([...before].some((message) => !near(scroller, message))).toBe(true);
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);

    // Scrolling up, messages come near at the top and start where the topmost moving one is.
    wheel(scroller, -30, view.bottom - 150);
    frames.step(16);
    const moving = new Set(messages().filter((message) => message.style.transform !== ""));
    wheel(scroller, -150, view.bottom + 500);
    frames.step(16);
    const first = [...moving][0]!;
    const above = messages().slice(0, messages().indexOf(first)).filter((message) => message.style.transform !== "");
    expect(above.length).toBeGreaterThan(0);
    for (const message of above) expect(shiftOf(message)).toBeCloseTo(shiftOf(first), 3);
  });

  it("leaves the message under the pointer where it is while the others trail, wherever in it the pointer is", async () => {
    const { scroller, messages } = await render(<Chat count={40} />);
    await scrollInCode(scroller, 600);
    const frames = holdFrames();
    const view = scroller.getBoundingClientRect();
    const under = messages().find((message) => laidOut(message).top > view.top + view.height / 3)!;
    // Near its top and bottom too, not only at its middle (ourostack/ouro-ui#2648).
    for (const at of [(box: ReturnType<typeof laidOut>) => box.middle, (box: ReturnType<typeof laidOut>) => box.top + 2, (box: ReturnType<typeof laidOut>) => box.bottom - 2]) {
      for (let frame = 0; frame < 3; frame++) {
        // Where the message will be once the step has scrolled it up.
        wheel(scroller, 120, at(laidOut(under)) - 120);
        frames.step(16);
        expect(under.style.transform).toBe("");
        expect(messages().some((message) => shiftOf(message) > 0)).toBe(true);
      }
    }
  });

  it("springs the messages as the arrow keys scroll the list to the next one", async () => {
    const { scroller, messages } = await render(<Chat count={30} />);
    (document.querySelector("button") as HTMLElement).focus();
    await pressTab();
    const frames = holdFrames();
    // Up, message by message, until a key scrolls the list.
    let top = scroller.scrollTop;
    for (let step = 0; step < 12 && scroller.scrollTop === top; step++) {
      top = scroller.scrollTop;
      await userEvent.keyboard("{ArrowUp}");
    }
    expect(scroller.scrollTop).toBeLessThan(top);
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    expect(messages().some((message) => message !== document.activeElement && message.style.transform !== "")).toBe(true);
    scroller.dispatchEvent(new Event("scrollend"));
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    frames.release();
  });

  it("follows the keys, with the focused message where the scroll starts, and its focus ring moves with it", async () => {
    const { scroller, messages } = await render(<Chat count={30} words={24} height={500} />);
    (document.querySelector("button") as HTMLElement).focus();
    await pressTab();
    const frames = holdFrames();
    const newest = document.activeElement as HTMLElement;
    expect(newest).toBe(messages().at(-1));
    // After a wheel, the keys scroll from the focused message, not from where the pointer was. The wheel leaves the
    // focused message wholly in view (it is less than the list's 16px padding): a browser may reveal the focused
    // message before a key (WebKit does when the page is busy), which would scroll the list without the reader.
    wheel(scroller, -10, scroller.getBoundingClientRect().top);
    frames.step(16);
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    // Past the wheel's 250ms, so only the key makes the scroll the reader's.
    frames.step(300);
    // Page Up: the focused message lands exactly where the key puts it, and the others trail above.
    const top = scroller.scrollTop;
    newest.scrollIntoView({ block: "nearest" });
    expect(scroller.scrollTop).toBe(top);
    await userEvent.keyboard("{PageUp}");
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    const paged = document.activeElement as HTMLElement;
    const nearby = messages().filter((message) => near(scroller, message));
    expect(expectFirstFrame(nearby, laidOut(paged), scroller.scrollTop - top)).toBeGreaterThan(2);
    expect(paged).not.toBe(newest);
    expect(paged.style.transform).toBe("");
    // Within a pixel: scrolling lands on whole pixels, layout on fractions.
    expect(Math.abs(laidOut(paged).top - scroller.getBoundingClientRect().top - 8)).toBeLessThanOrEqual(1);
    const others = messages().filter((message) => message.style.transform !== "");
    expect(others.length).toBeGreaterThan(0);
    for (const message of others) expect(shiftOf(message)).toBeLessThan(0);
    // The up arrow at once: the message above, still trailing, stops where the key puts it.
    const above = messages()[messages().indexOf(paged) - 1]!;
    expect(shiftOf(above)).toBeLessThan(0);
    await userEvent.keyboard("{ArrowUp}");
    // As focus arrives, before the next frame.
    expect(above.style.transform).toBe("");
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    expect(document.activeElement).toBe(above);
    expect(above.style.transform).toBe("");
    // Within a pixel: scrolling lands on whole pixels, layout on fractions.
    expect(Math.abs(laidOut(above).top - scroller.getBoundingClientRect().top - 8)).toBeLessThanOrEqual(1);
    // Then a wheel far from it scrolls: the focused message trails too, its ring drawn with it.
    wheel(scroller, -20, scroller.getBoundingClientRect().bottom + 200);
    frames.step(16);
    expect(shiftOf(above)).toBeLessThan(0);
    expect(document.activeElement).toBe(above);
    expect(getComputedStyle(above).outlineStyle).toBe("solid");
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    expectAtRest(messages());
    // The arrow keys still move between messages.
    const index = messages().indexOf(above);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(messages()[index + 1]);
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(messages().at(-1));
  });

  it("keeps a trailing message springing on pointer or programmatic focus even after keyboard navigation", async () => {
    const { scroller, messages } = await render(<Chat count={30} words={24} height={500} />);
    (document.querySelector("button") as HTMLElement).focus();
    await pressTab();
    const frames = holdFrames();
    await userEvent.keyboard("{PageUp}");
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    const trailing = messages().find((message) => message !== document.activeElement && message.style.transform !== "")!;
    expect(trailing).toBeTruthy();
    // Programmatic focus in a later task (after the key press ended) keeps the message springing.
    await new Promise((resolve) => setTimeout(resolve, 0));
    trailing.focus({ preventScroll: true });
    expect(trailing.style.transform).not.toBe("");
    // A pointer press in the same task as a key clears keyboard-focus snapping too.
    const next = messages().find((message) => message !== trailing && message.style.transform !== "")!;
    expect(next).toBeTruthy();
    scroller.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    next.addEventListener("pointerdown", () => next.focus({ preventScroll: true }), { once: true });
    next.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(next.style.transform).not.toBe("");
    scroller.dispatchEvent(new Event("scrollend"));
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    expectAtRest(messages());
  });

  it("never springs for scrolling the reader did not do: new messages it follows, or scrollTop set in code", async () => {
    const { scroller, messages } = await render(<Chat count={20} />);
    const frames = holdFrames();
    const asked = askedFrames();
    scroller.scrollTop = 200;
    scroller.dispatchEvent(new Event("scroll"));
    scroller.scrollTop = 260;
    scroller.dispatchEvent(new Event("scroll"));
    expect(asked).not.toHaveBeenCalled();
    frames.step(16);
    expectAtRest(messages());
    asked.mockRestore();
  });

  it("follows only the reader's part of a scroll the list adds to as it follows a new message", async () => {
    const { scroller, messages, rerender } = await render(<Chat count={20} />);
    await scrollInCode(scroller, scroller.scrollHeight - scroller.clientHeight - 30);
    const frames = holdFrames();
    const pointer = scroller.getBoundingClientRect().top;
    // The reader scrolls back to the bottom, and in the same frame a message arrives that the list follows.
    wheel(scroller, 30, pointer);
    const before = scroller.scrollTop;
    await rerender(<Chat count={21} />);
    await expect.poll(() => scroller.scrollTop).toBeGreaterThan(before + 20);
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    expect(expectFirstFrame(messages().filter((message) => near(scroller, message)), pointer, 30)).toBeGreaterThan(3);
  });

  it("springs nothing with springy={false}, while the list still follows new messages and keeps the reader's place", async () => {
    const { scroller, messages, rerender } = await render(<Chat count={20} from={10} springy={false} />);
    const frames = holdFrames();
    await rerender(<Chat count={21} from={10} springy={false} />);
    await expect.poll(() => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight).toBeLessThan(2);
    wheel(scroller, -60, scroller.getBoundingClientRect().top);
    await nextScroll(scroller);
    const reading = messages().find((message) => laidOut(message).top >= scroller.getBoundingClientRect().top)!;
    const place = laidOut(reading).top;
    await rerender(<Chat count={31} from={0} springy={false} />);
    await expect.poll(() => laidOut(reading).top).toBeCloseTo(place, 0);
    frames.step(16);
    expectAtRest(messages());
  });

  it("treats a move of the list's height or more as a jump, not a scroll, and a scroll as the reader's for 250ms after their input", async () => {
    const { scroller, messages } = await render(<Chat count={60} />);
    await scrollInCode(scroller, 400);
    const frames = holdFrames();
    const pointer = scroller.getBoundingClientRect().top;
    wheel(scroller, scroller.clientHeight, pointer);
    frames.step(16);
    expectAtRest(messages());
    wheel(scroller, scroller.clientHeight - 1, pointer);
    frames.step(16);
    expect(messages().some((message) => shiftOf(message) > 0)).toBe(true);
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);

    // 250ms after the wheel, a scroll still counts; a moment later it no longer does.
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 0, clientY: pointer, bubbles: true }));
    frames.step(250);
    scroller.scrollTop -= 30;
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    expect(messages().some((message) => shiftOf(message) < 0)).toBe(true);
    // The browser says each scroll ended (the scrollend these held frames keep from coming), as it does after a scroll and its momentum.
    scroller.dispatchEvent(new Event("scrollend"));
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    frames.step(251);
    scroller.scrollTop -= 30;
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    expectAtRest(messages());

    // Each scroll of the reader's keeps the next 250ms theirs, as momentum scrolls on after the input.
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 0, clientY: pointer, bubbles: true }));
    frames.step(200);
    scroller.scrollTop -= 1;
    scroller.dispatchEvent(new Event("scroll"));
    scroller.dispatchEvent(new Event("scrollend"));
    frames.step(16);
    frames.step(150);
    expectAtRest(messages());
    scroller.scrollTop -= 30;
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    expect(messages().some((message) => shiftOf(message) < 0)).toBe(true);
  });

  it("keeps a scroll the reader's through a long frame until the browser says it ended", async () => {
    const { scroller, messages } = await render(<Chat count={60} />);
    await scrollInCode(scroller, 400);
    const frames = holdFrames();
    const asked = askedFrames();
    const pointer = scroller.getBoundingClientRect().top;
    const still = () => messages().every((message) => shiftOf(message) === 0);
    const settling = () => scroller.querySelectorAll("[data-ouro-settling]").length;
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 0, clientY: pointer, bubbles: true }));
    frames.step(16);
    scroller.scrollTop -= 30;
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    expect(messages().some((message) => shiftOf(message) < 0)).toBe(true);
    // Back at their places while the scroll goes on, the messages wait there, still settling, and ask for no frames.
    frames.until(still);
    expect(settling()).toBeGreaterThan(0);
    const calls = asked.mock.calls.length;
    frames.step(16);
    expect(asked.mock.calls.length).toBe(calls);
    // A frame of 400ms, as on a busy page while a fling goes on off the main thread: its next scroll is still the reader's,
    // even one that the long frame made more than the list's height.
    frames.step(400);
    scroller.scrollTop -= scroller.clientHeight + 10;
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    expect(messages().some((message) => shiftOf(message) < 0)).toBe(true);
    frames.until(still);
    expect(settling()).toBeGreaterThan(0);
    // The browser says it ended: they rest in the next frame.
    scroller.dispatchEvent(new Event("scrollend"));
    frames.step(16);
    expectAtRest(messages());
    // Once it ended, a scroll more than 250ms after the last is not the reader's, and a new scroll of the list's height is a jump again.
    frames.step(251);
    scroller.scrollTop += 30;
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    expectAtRest(messages());
    wheel(scroller, scroller.clientHeight, pointer);
    frames.step(16);
    expectAtRest(messages());
  });

  it("treats a jump of the list's height or more as a jump while the keys lead, though the reader's scroll goes on", async () => {
    const { scroller, messages } = await render(<Chat count={60} />);
    await scrollInCode(scroller, scroller.scrollHeight / 2);
    const frames = holdFrames();
    const still = () => messages().every((message) => shiftOf(message) === 0);
    scroller.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    scroller.scrollTop += 30;
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    expect(messages().some((message) => shiftOf(message) > 0)).toBe(true);
    frames.until(still);
    // Back at their places while the scroll the key began goes on, the messages wait there, still settling.
    expect(scroller.querySelector("[data-ouro-settling]")).not.toBeNull();
    // Code jumps the list, as a link to an old message does, while the scroll the key began has not ended: the keys scroll in
    // steps under the list's height, so the jump is no fling and spreads no message.
    scroller.scrollTop -= scroller.clientHeight + 10;
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    expect(still()).toBe(true);
  });

  it("leaves no scroll the reader's once its scrollend has come, though WebKit sends the scroll event after it", async () => {
    const { scroller, messages } = await render(<Chat count={60} />);
    await scrollInCode(scroller, scroller.scrollHeight / 2);
    const frames = holdFrames();
    scroller.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    scroller.scrollTop += 30;
    scroller.dispatchEvent(new Event("scrollend"));
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    expect(messages().some((message) => shiftOf(message) > 0)).toBe(true);
    // The scroll has ended, so the messages rest, and a scroll in code once the key no longer arms the list moves none.
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    frames.step(251);
    scroller.scrollTop += 30;
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    expectAtRest(messages());
  });

  it("keeps a wheel's scroll the reader's though its scrollend came first, as a fling's late scroll may", async () => {
    const { scroller, messages } = await render(<Chat count={60} />);
    await scrollInCode(scroller, scroller.scrollHeight / 2);
    const frames = holdFrames();
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 0, clientY: scroller.getBoundingClientRect().top, bubbles: true }));
    scroller.scrollTop -= 30;
    scroller.dispatchEvent(new Event("scrollend"));
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    frames.until(() => messages().every((message) => shiftOf(message) === 0));
    expect(scroller.querySelector("[data-ouro-settling]")).not.toBeNull();
  });

  it("keeps newly visible messages settling through a long fling frame until scrollend", async () => {
    const { scroller, messages } = await render(<Chat count={100} />);
    await scrollInCode(scroller, scroller.scrollHeight / 2);
    const frames = holdFrames();
    const pointer = scroller.getBoundingClientRect().top + 120;
    finger(scroller, "touchstart", pointer);
    scroller.scrollTop -= 30;
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    const previous = messages().filter((message) => message.hasAttribute("data-ouro-settling"));
    expect(previous.length).toBeGreaterThan(0);

    const untouched = messages()[10]!;
    scroller.scrollTop += laidOut(untouched).middle - pointer;
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(600);
    expect(previous.every((message) => !message.hasAttribute("data-ouro-settling"))).toBe(true);
    expect(scroller.querySelector("[data-ouro-settling]")).not.toBeNull();
    expect(messages().every((message) => shiftOf(message) === 0)).toBe(true);
    expectAtRest([untouched]);

    scroller.dispatchEvent(new Event("scrollend"));
    frames.step(16);
    expectAtRest(messages());
  });

  it("rests once the reader's scroll has ended, though the list then scrolls itself, after which WebKit sends no scrollend", async () => {
    const { scroller, messages } = await render(<Chat count={60} />);
    await scrollInCode(scroller, scroller.scrollHeight - scroller.clientHeight - 180);
    // Only the scrollend this test sends reaches the list: as in WebKit, none comes after the list's own scroll.
    const browsers = (event: Event) => void (event.isTrusted && event.stopImmediatePropagation());
    window.addEventListener("scrollend", browsers, { capture: true });
    onTestFinished(() => window.removeEventListener("scrollend", browsers, { capture: true }));
    const frames = holdFrames();
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -30, clientY: scroller.getBoundingClientRect().top, bubbles: true }));
    const scrolled = nextScroll(scroller);
    scroller.scrollTop -= 30;
    await scrolled;
    frames.step(16);
    expect(messages().some((message) => shiftOf(message) < 0)).toBe(true);
    // The reader's scroll ends, and at once the list goes back to its newest message.
    scroller.dispatchEvent(new Event("scrollend"));
    // The button comes from the scroll's update, which React commits in a task of its own after the scroll event, later
    // on a busy runner than the click below would otherwise be (#1599).
    const jump = () => [...document.querySelectorAll("button")].find((button) => button.textContent === "Jump to latest");
    await expect.poll(jump).toBeDefined();
    const jumped = nextScroll(scroller);
    await act(async () => jump()!.click());
    await jumped;
    for (let frame = 0; frame < 120; frame++) frames.step(16);
    expectAtRest(messages());
  });

  it("rests after a scroll made in code within 250ms of the reader's input, where WebKit sends no scrollend after it", async () => {
    const { scroller, messages } = await render(<Chat count={60} />);
    await scrollInCode(scroller, 400);
    const browsers = (event: Event) => void (event.isTrusted && event.stopImmediatePropagation());
    window.addEventListener("scrollend", browsers, { capture: true });
    onTestFinished(() => window.removeEventListener("scrollend", browsers, { capture: true }));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    const frames = holdFrames();
    const pointer = scroller.getBoundingClientRect().top;
    wheel(scroller, -30, pointer);
    frames.step(16);
    // The list's own write to the scroll position, not through its springs, while the input still arms them.
    scroller.scrollTop -= 20;
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    expect(scroller.querySelector("[data-ouro-settling]")).not.toBeNull();
    vi.advanceTimersByTime(1000);
    for (let frame = 0; frame < 120; frame++) frames.step(16);
    expect(scroller.querySelector("[data-ouro-settling]")).toBeNull();
    expectAtRest(messages());
  });

  it("waits for a full quiet second after the last scroll before resting", async () => {
    const { scroller, messages } = await render(<Chat count={60} />);
    await scrollInCode(scroller, 400);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    const frames = holdFrames();
    const still = () => messages().every((message) => shiftOf(message) === 0);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 0, clientY: scroller.getBoundingClientRect().top, bubbles: true }));
    scroller.scrollTop -= 30;
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    frames.until(still);
    expect(scroller.querySelector("[data-ouro-settling]")).not.toBeNull();

    vi.advanceTimersByTime(900);
    scroller.scrollTop -= 30;
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    frames.until(still);
    vi.advanceTimersByTime(100);
    frames.step(16);
    expect(scroller.querySelector("[data-ouro-settling]")).not.toBeNull();

    vi.advanceTimersByTime(900);
    frames.step(16);
    expectAtRest(messages());
  });

  it("cancels the quiet fallback when the browser sends scrollend", async () => {
    const { scroller } = await render(<Chat count={60} />);
    await scrollInCode(scroller, 400);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    const frames = holdFrames();
    wheel(scroller, -30, scroller.getBoundingClientRect().top);
    frames.step(16);
    vi.advanceTimersByTime(900);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not start a quiet fallback for the list's own scroll after input", async () => {
    const actions = createRef<MessageListActions>();
    const { scroller } = await render(
      <MessageList label="Conversation" style={{ height: 300 }} windowing={false} actionsRef={actions}>
        {Array.from({ length: 60 }, (_, index) => (
          <Message key={index} role="assistant" name="Ouro">
            {`Message ${index}: ${"rest the dough ".repeat(3)}`}
          </Message>
        ))}
      </MessageList>,
    );
    await scrollInCode(scroller, 400);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    holdFrames();
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 0, clientY: scroller.getBoundingClientRect().top, bubbles: true }));
    const timers = vi.getTimerCount();
    actions.current!.jumpToNewest();
    scroller.dispatchEvent(new Event("scroll"));
    expect(vi.getTimerCount()).toBe(timers);
  });

  it("springs messages that arrive after it mounts, inside a group already there too", async () => {
    const grouped = (count: number) => (
      <MessageList label="Conversation" style={{ height: 300 }}>
        <div>
          {count > 4 && <p>Today</p>}
          {Array.from({ length: count }, (_, index) => (
            <Message key={index} role="assistant" name="Ouro">
              {`Message ${index} of ${count}: ${"rest the dough ".repeat(3)}`}
            </Message>
          ))}
        </div>
      </MessageList>
    );
    const { scroller, messages, rerender } = await render(grouped(4));
    await rerender(grouped(40));
    await expect.poll(() => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight).toBeLessThan(2);
    const frames = holdFrames();
    wheel(scroller, -30, scroller.getBoundingClientRect().top);
    frames.step(16);
    expect(shiftOf(messages().at(-1)!)).toBeLessThan(0);
  });

  it("leaves an app's own inline style on a message once it rests", async () => {
    const { scroller } = await render(
      <MessageList label="Conversation" style={{ height: 200 }}>
        {Array.from({ length: 20 }, (_, index) => (
          <Message key={index} role="assistant" name="Ouro" style={{ scrollMarginTop: 4 }}>
            {`Message ${index}: ${"rest the dough ".repeat(3)}`}
          </Message>
        ))}
      </MessageList>,
    );
    const frames = holdFrames();
    wheel(scroller, -30, scroller.getBoundingClientRect().top);
    frames.step(16);
    const moved = [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].filter((message) => message.style.transform !== "");
    expect(moved.length).toBeGreaterThan(0);
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    for (const message of moved) expect(message.getAttribute("style")).toBe("scroll-margin-top: 4px;");
  });

  it("moves nothing with reduced motion, or with springy={false}", async () => {
    const { scroller, messages, rerender } = await render(<Chat count={40} />);
    await scrollInCode(scroller, 600);
    await reduceMotion(true);
    const frames = holdFrames();
    const asked = askedFrames();
    const pointer = scroller.getBoundingClientRect().top;
    wheel(scroller, 30, pointer);
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -80, clientY: pointer, bubbles: true }));
    scroller.dispatchEvent(new Event("scroll"));
    expect(asked).not.toHaveBeenCalled();
    frames.step(16);
    expectAtRest(messages());

    // Reduced motion turned on mid-spring stops every message where it belongs, at once.
    await reduceMotion(false);
    frames.step(300);
    await scrollInCode(scroller, 600);
    wheel(scroller, 30, pointer);
    frames.step(16);
    expect(scroller.querySelector("[data-ouro-settling]")).not.toBeNull();
    await reduceMotion(true);
    frames.step(16);
    expectAtRest(messages());

    // springy={false} lets go of messages mid-spring, and springs none after.
    await reduceMotion(false);
    wheel(scroller, 30, pointer);
    frames.step(16);
    expect(scroller.querySelector("[data-ouro-settling]")).not.toBeNull();
    await rerender(<Chat count={40} springy={false} />);
    expectAtRest(messages());
    // A spring asks for its frame as the wheel turns, so each check reads only a span with no wait in it: across a real
    // scroll, the wheel's rest timer and the window's next rows may ask for frames that move no message (#1631).
    asked.mockClear();
    wheel(scroller, 30, pointer);
    frames.step(16);
    expect(asked).not.toHaveBeenCalled();
    expectAtRest(messages());
    await scrollInCode(scroller, 0);
    asked.mockClear();
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -80, clientY: pointer, bubbles: true }));
    frames.step(16);
    expect(asked).not.toHaveBeenCalled();
    expectAtRest(messages());
    asked.mockRestore();
  });
  it("spreads the messages when a finger pulls past the end, and not when the list itself bounces", async () => {
    const { scroller, messages } = await render(<Chat count={30} />);
    const frames = holdFrames();
    const y = scroller.getBoundingClientRect().top + 200;
    // At the bottom, a finger moving up has nowhere to scroll: the conversation rises with it.
    finger(scroller, "touchstart", y);
    finger(scroller, "touchmove", y - 40);
    frames.step(16);
    const band = messages().filter((message) => near(scroller, message));
    expect(expectFirstFrame(band, y - 40, 0, 40 * STRETCH)).toBeGreaterThan(2);
    for (const message of band.filter((each) => each.style.transform !== "")) expect(shiftOf(message)).toBeLessThan(0);
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    // Where the browser bounced the list itself (its scroll position moved), the springs leave the push to it,
    // and take it up again on the next move if the list then holds still.
    finger(scroller, "touchstart", y);
    scroller.scrollTop -= 1;
    finger(scroller, "touchmove", y - 40);
    frames.step(16);
    expect(scroller.querySelector("[data-ouro-settling]")).toBeNull();
    finger(scroller, "touchmove", y - 60);
    frames.step(16);
    expect(scroller.querySelector("[data-ouro-settling]")).not.toBeNull();
  });

  it("counts the scroll of a finger that rests before it moves as the reader's, from where the finger is", async () => {
    const { scroller, messages } = await render(<Chat count={30} />);
    await scrollInCode(scroller, 400);
    const frames = holdFrames();
    const y = scroller.getBoundingClientRect().top + 20;
    finger(scroller, "touchstart", y);
    frames.step(400);
    finger(scroller, "touchmove", y - 20);
    scroller.scrollTop += 20;
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    expect(expectFirstFrame(messages().filter((message) => near(scroller, message)), y - 20, 20)).toBeGreaterThan(2);
  });

  it("picks the Tab stop by where messages are laid out while they spring", async () => {
    const { scroller, messages } = await render(<Chat count={40} />);
    // Scroll so that, after the reader's 60px, a message ends 2px inside the list's bottom edge.
    const view = scroller.getBoundingClientRect();
    const edge = messages().find((message) => message.getBoundingClientRect().bottom - view.top + scroller.scrollTop > 900)!;
    const bottom = edge.getBoundingClientRect().bottom - view.top + scroller.scrollTop;
    await scrollInCode(scroller, bottom - scroller.clientHeight + 2 - 60);
    const frames = holdFrames();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    wheel(scroller, 60, view.top);
    frames.step(16);
    // Drawn, it trails past the edge; laid out, it is wholly in view, so it is the newest message wholly in view.
    expect(edge.getBoundingClientRect().bottom).toBeGreaterThan(view.bottom);
    scroller.dispatchEvent(new Event("scroll"));
    expect(edge.getAttribute("tabindex")).toBe("-1");
    vi.advanceTimersByTime(320);
    expect(edge.getAttribute("tabindex")).toBe("0");
  });

  it("reads where messages are with no more work than before once they rest", async () => {
    const { scroller, messages } = await render(<Chat count={30} />);
    await scrollInCode(scroller, 400);
    const frames = holdFrames();
    wheel(scroller, 30, scroller.getBoundingClientRect().top);
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    const closest = vi.spyOn(Element.prototype, "closest");
    // The list keeps the reader's place on each scroll, reading every message's box.
    scroller.dispatchEvent(new Event("scroll"));
    expect(closest.mock.contexts.filter((element) => messages().includes(element as HTMLElement))).toEqual([]);
    closest.mockRestore();
  });

  it("leaves a finger pulling past the end alone once springy turns off", async () => {
    const { scroller, messages, rerender } = await render(<Chat count={30} />);
    await rerender(<Chat count={30} springy={false} />);
    const frames = holdFrames();
    const y = scroller.getBoundingClientRect().top + 200;
    finger(scroller, "touchstart", y);
    finger(scroller, "touchmove", y - 40);
    finger(scroller, "touchmove", y - 60);
    frames.step(16);
    expectAtRest(messages());
  });
  it("keeps a tall focused message where the keys put it as they scroll through it", async () => {
    const { scroller } = await render(
      <MessageList label="Conversation" style={{ height: 240 }}>
        <Message role="assistant" name="Ouro" id="long">
          {"A long reply that runs on. ".repeat(60)}
        </Message>
        <Message role="user" name="Ana">
          Thanks
        </Message>
      </MessageList>,
    );
    const long = document.getElementById("long")!;
    await scrollInCode(scroller, 200);
    long.focus({ preventScroll: true });
    const frames = holdFrames();
    // A wheel far from it, above its top: the tall message trails.
    wheel(scroller, 20, scroller.getBoundingClientRect().top - 800);
    frames.step(16);
    expect(shiftOf(long)).toBeGreaterThan(0);
    // The down arrow scrolls through it without moving focus: it stops trailing at once.
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(long);
    scroller.dispatchEvent(new Event("scroll"));
    frames.step(16);
    expect(long.style.transform).toBe("");
  });
});

const variants = ["default", "chat", "post", "reply"] as const;

/** A conversation whose messages have every part a Message draws: avatars with presence, times, quotes, actions, a menu, one not sent and one streaming. */
function RichChat({ count }: { count: number }) {
  return (
    <MessageList label="Conversation" style={{ height: 600 }}>
      {Array.from({ length: count }, (_, index) => (
        <Message
          key={index}
          id={`rich-${index}`}
          role={index % 2 ? "assistant" : "user"}
          name={index % 2 ? "Ouro" : "Ana Lind"}
          variant={variants[index % variants.length]}
          bubble={index % 3 ? "filled" : "raised"}
          presence="available"
          presenceLabel="Available"
          time="9:41 AM"
          quote={index % 5 === 1 ? { author: "Ana Lind", excerpt: "How long should the dough rest?" } : undefined}
          actions={[{ key: "reply", label: "Reply", icon: "↩", onClick: () => {} }]}
          menu={[{ label: "Copy", onClick: () => {} }]}
          failed={index === count - 2 ? { onRetry: () => {} } : undefined}
          streaming={index === count - 1}
        >
          {`Message ${index}: ${"rest the dough ".repeat(3)}`}
        </Message>
      ))}
    </MessageList>
  );
}

/** Every drawn element in `root` that has `will-change` or a transform, with what it has. */
function layered(root: Element) {
  return [...root.querySelectorAll("*")].flatMap((element) => {
    // Nothing drawn (a hidden touch target), nothing to composite.
    if (element.getClientRects().length === 0) return [];
    const style = getComputedStyle(element);
    const has = [
      style.willChange !== "auto" && `will-change: ${style.willChange}`,
      ...(["transform", "translate", "scale", "rotate"] as const).map((name) => style[name] !== "none" && `${name}: ${style[name]}`),
    ].filter(Boolean);
    return has.length > 0 ? [`${element.closest("[data-ouro]")!.getAttribute("data-ouro")} ${element.tagName}: ${has.join("; ")}`] : [];
  });
}

/** The wheel the reader turns over the list, a frame apart: six notches up. */
async function fling(scroller: HTMLElement, frame: () => Promise<unknown>) {
  for (let notch = 0; notch < 6; notch++) {
    wheel(scroller, -60, scroller.getBoundingClientRect().top + 20);
    await frame();
  }
}

describe("MessageList springs at rest", () => {
  it("leaves no will-change and no transform on anything in the list once its springs settle", async () => {
    const { scroller, messages } = await render(<RichChat count={40} />);
    const list = scroller.closest('[data-ouro="message-list"]')!;
    expect(messages().filter((message) => message.querySelector('[data-ouro-part="action"], [data-ouro-message-failed]'))).not.toEqual([]);
    expect(layered(list)).toEqual([]);
    const frames = holdFrames();
    await fling(scroller, async () => frames.step(16));
    expect(scroller.querySelectorAll("[data-ouro-settling]").length).toBeGreaterThan(3);
    expect(layered(list)).not.toEqual([]);
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    expect(layered(list)).toEqual([]);
  });

  it.skipIf(server.browser !== "chromium")("gives messages composited layers only while they spring, and none once they rest", async () => {
    const { scroller } = await render(<RichChat count={40} />);
    const messageLayers = (layers: { element: string | null }[]) => layers.filter((layer) => layer.element?.startsWith('ARTICLE[data-ouro="message"]'));
    const before = await commands.compositedLayers();
    expect(messageLayers(before)).toEqual([]);
    // The springs settle in about half a second of real time, less than reading the layers can take on a slow runner, so with
    // real frames the read could find them already at rest (#733). Held frames keep them mid-spring, however long it takes.
    const frames = holdFrames();
    await fling(scroller, async () => frames.step(16));
    expect(scroller.querySelectorAll("[data-ouro-settling]").length).toBeGreaterThan(3);
    const moving = await commands.compositedLayers();
    expect(messageLayers(moving).length).toBeGreaterThan(3);
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    frames.release();
    // Off the list's end, the jump button fades in, on a layer of its own until its fade ends: wait for that, not for a frame.
    const jump = scroller.closest('[data-ouro="message-list"]')!.querySelector<HTMLElement>('[data-ouro-part="jump"]')!;
    await Promise.all(jump.getAnimations().map((animation) => animation.finished));
    // The pill floats over the scroller, which Chromium on macOS gives a layer of its own for good: it is no spring's, so it is
    // left out. And which elements have layers is compared, not their sizes: the content's height changes as rows replace
    // their estimates, by how the platform's fonts measure.
    // compositedLayers reads a tree Chromium draws after the call, so the hidden pill is out of it.
    jump.parentElement!.style.display = "none";
    const after = await commands.compositedLayers();
    expect(messageLayers(after)).toEqual([]);
    const elements = (layers: { element: string | null }[]) => layers.map((layer) => layer.element);
    // In the real frames the first layer read runs, the list holds the reader's place by what the fling's wheel carries, which
    // draws the content on a layer of its own, with the 1px marks painted over it, until the wheel rests (#3785): no spring's.
    // The held frames keep that wheel turning here, so those two are left out while the content is carried.
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const carried = content.style.translate !== "";
    const carryLayer = (layer: { element: string | null; width: number; height: number }) =>
      carried && ((layer.element === "DIV" && Math.abs(layer.height - content.offsetHeight) <= 1) || (layer.element === "SPAN" && layer.width === 1));
    expect(elements(after.filter((layer) => !carryLayer(layer)))).toEqual(elements(before));
  });

  it("springs non-item siblings alongside messages so adjacent rows never overlap, skips internal spacers and hidden rows, and refreshes when siblings arrive", async () => {
    const view = (lateNotice: boolean) => (
      <MessageList label="Mixed rows" hasOlder windowing={false} style={{ height: 300, width: 360, marginTop: 100 }}>
        {Array.from({ length: 6 }, (_, index) => (
          <Message key={`top-${index}`} id={`top-${index}`} role={index % 2 ? "assistant" : "user"} name={index % 2 ? "Ouro" : "Ana"} style={{ height: 48, boxSizing: "border-box" }}>
            {index === 5 ? <span id="nested-in-msg" data-ouro-message-list-item="">Nested quote</span> : `Top message ${index}`}
          </Message>
        ))}
        <p key="caption" id="caption" style={{ height: 28, margin: 0 }}>
          Section caption
        </p>
        <div key="card" id="card" style={{ height: 48 }}>
          <button id="card-btn" type="button">
            Inspect card
          </button>
        </div>
        <div key="hidden-note" id="hidden-note" style={{ display: "none" }}>
          Hidden notice
        </div>
        {lateNotice && (
          <div key="late-notice" id="late-notice" style={{ height: 32 }}>
            Late arrival notice
          </div>
        )}
        <div key="group">
          <div id="group-notice" style={{ height: 28 }}>
            Grouped notice
          </div>
          {Array.from({ length: 6 }, (_, index) => (
            <Message key={`bot-${index}`} id={`bot-${index}`} role={index % 2 ? "assistant" : "user"} name={index % 2 ? "Ouro" : "Ana"} style={{ height: 48, boxSizing: "border-box" }}>
              {`Bottom message ${index}`}
            </Message>
          ))}
        </div>
      </MessageList>
    );
    const { scroller, rerender } = await render(view(false));
    await scrollInCode(scroller, 300);
    const frames = holdFrames();
    const pointer = scroller.getBoundingClientRect().top;
    const caption = document.getElementById("caption")!;
    const card = document.getElementById("card")!;
    const hiddenNote = document.getElementById("hidden-note")!;
    const groupNotice = document.getElementById("group-notice")!;
    const olderRoom = scroller.querySelector<HTMLElement>("[data-ouro-message-list-older-room]")!;
    const topLast = document.getElementById("top-5")!;
    const botFirst = document.getElementById("bot-0")!;
    wheel(scroller, -60, pointer);
    frames.step(16);
    // Non-item siblings (flat and inside a message group) move on the same spring wave as messages, with no visual overlap.
    expect(expectFirstFrame([topLast, caption, card, groupNotice, botFirst], pointer, -60)).toBe(5);
    const ordered = [topLast, caption, card, groupNotice, botFirst];
    for (let i = 1; i < ordered.length; i++) {
      expect(ordered[i - 1]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(ordered[i]!.getBoundingClientRect().top + 1);
    }
    // Hidden siblings, nested items inside a message, and the list's own chrome spacers stay untransformed.
    expect(hiddenNote.style.transform).toBe("");
    expect(document.getElementById("nested-in-msg")!.style.transform).toBe("");
    expect(olderRoom.style.transform).toBe("");
    // Moving keyboard focus onto a control inside a non-item card rests that card immediately.
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true }));
    document.getElementById("card-btn")!.focus({ preventScroll: true });
    expect(document.activeElement).toBe(document.getElementById("card-btn"));
    expect(card.style.transform).toBe("");
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    // While #card-btn stays focused, start #card springing via wheel, then scroll by keyboard: held walks up from
    // #card-btn to #card and rests #card immediately while sibling rows keep springing.
    wheel(scroller, -60, pointer);
    frames.step(16);
    expect(shiftOf(card)).toBeLessThan(0);
    scroller.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true }));
    scroller.scrollTop += 60;
    scroller.dispatchEvent(new Event("scroll"));
    scroller.dispatchEvent(new Event("scrollend"));
    frames.step(16);
    expect(card.style.transform).toBe("");
    frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    expect(caption.style.transform).toBe("");
    expect(groupNotice.style.transform).toBe("");
    expect(caption.hasAttribute("data-ouro-settling")).toBe(false);
    // Adding a pure non-item sibling (no new Message) refreshes spring targets so it springs too.
    frames.release();
    await rerender(view(true));
    const lateNotice = document.getElementById("late-notice")!;
    const frames2 = holdFrames();
    wheel(scroller, -60, pointer);
    frames2.step(16);
    expect(shiftOf(lateNotice)).toBeLessThan(0);
    frames2.until(() => scroller.querySelector("[data-ouro-settling]") === null);
    expect(lateNotice.style.transform).toBe("");
  });

  it("ignores fractional Retina/WebKit scrollTop rounding within 1px on programmatic auto-follow without latching scrolling or firing springs", async () => {
    const { scroller, root, messages } = await render(<Chat count={20} windowing={false} />);
    const protoTop = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    let clampOffset = 0;
    let clampOnWrite = false;
    Object.defineProperty(scroller, "scrollTop", {
      configurable: true,
      get: () => Math.max(0, protoTop.get!.call(scroller) + clampOffset),
      set: (value: number) => {
        protoTop.set!.call(scroller, value);
        if (clampOnWrite) clampOffset = 0.75;
      },
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      delete (scroller as { scrollTop?: number }).scrollTop;
      vi.useRealTimers();
    });
    try {
      const frames = holdFrames();
      const asked = askedFrames();
      // User sends a message (arms springs for 250 ms) right before streaming growth begins.
      scroller.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      const timersBefore = vi.getTimerCount();
      // Simulate Retina/WebKit fractional scrollTop during toBottom(), then a -0.75 px clamp before the scroll event fires.
      frames.step(150);
      clampOnWrite = true;
      flushSync(() => root.render(<Chat count={21} windowing={false} />));
      for (let i = 0; i < 4; i++) await Promise.resolve();
      clampOnWrite = false;
      clampOffset = 0;
      asked.mockClear();
      scroller.dispatchEvent(new Event("scroll"));
      // Programmatic follow within 1 px rounding neither latches scrolling's quiet timer nor schedules a spring frame.
      expect(vi.getTimerCount()).toBe(timersBefore);
      expect(asked).not.toHaveBeenCalled();
      frames.step(16);
      expectAtRest(messages());
      // Programmatic follow also must not extend the 250 ms armed window: a code scroll at +300 ms stays at rest.
      frames.step(150);
      protoTop.set!.call(scroller, protoTop.get!.call(scroller) - 40);
      scroller.dispatchEvent(new Event("scroll"));
      expect(asked).not.toHaveBeenCalled();
      frames.step(16);
      expectAtRest(messages());
      // A genuine > 1 px reader scroll while armed (even with `own` still set from an immediately preceding follow) still springs.
      protoTop.set!.call(scroller, scroller.scrollHeight);
      scroller.dispatchEvent(new Event("scroll"));
      const pointer = scroller.getBoundingClientRect().top;
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 0, clientY: pointer, bubbles: true }));
      flushSync(() => root.render(<Chat count={22} windowing={false} />));
      for (let i = 0; i < 4; i++) await Promise.resolve();
      protoTop.set!.call(scroller, protoTop.get!.call(scroller) - 40);
      scroller.dispatchEvent(new Event("scroll"));
      scroller.dispatchEvent(new Event("scrollend"));
      frames.step(16);
      expect(messages().some((message) => shiftOf(message) < 0)).toBe(true);
      frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
      // Scrolling to scrollTop === 0 when own is null must still latch scrolling (own !== null guard).
      frames.step(300);
      protoTop.set!.call(scroller, 30);
      scroller.dispatchEvent(new Event("scroll"));
      scroller.dispatchEvent(new Event("scrollend"));
      frames.step(300);
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -30, clientY: pointer, bubbles: true }));
      const timersBeforeTop = vi.getTimerCount();
      protoTop.set!.call(scroller, 0);
      scroller.dispatchEvent(new Event("scroll"));
      expect(scroller.scrollTop).toBe(0);
      expect(vi.getTimerCount()).toBe(timersBeforeTop + 1);
      scroller.dispatchEvent(new Event("scrollend"));
      frames.step(16);
      expect(messages().some((message) => shiftOf(message) < 0)).toBe(true);
      frames.until(() => scroller.querySelector("[data-ouro-settling]") === null);
      asked.mockRestore();
      frames.release();
    } finally {
      delete (scroller as { scrollTop?: number }).scrollTop;
    }
  });
});

describe("isFlingKick", () => {
  // #3736: a long frame (a busy page mid-fling) can leave `going` stale, false, on the one frame that first sees a
  // jump-sized distance the reader's own still-latched scroll produced, which the un-gated `Math.abs(scrolled) < view.height`
  // check alone misreads as a jump (End from far up, a link to an old message) rather than a kick of the fling: the messages
  // it was carrying are rested at once, clearing their settling before the fling's own `scrollend`. `scrolling`, which only
  // `scrollend` clears, catches this where `going` cannot.
  it("treats a jump-sized distance as a kick of the fling once scrolling is latched, even with going stale", () => {
    expect(isFlingKick(false, true, 1000, 800)).toBe(true);
  });
  it("still treats a jump-sized distance with neither flag as a jump, not a kick", () => {
    expect(isFlingKick(false, false, 1000, 800)).toBe(false);
  });
  it("still treats a distance under the view's height as a kick, with neither flag", () => {
    expect(isFlingKick(false, false, 10, 800)).toBe(true);
  });
});
