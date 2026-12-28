import { Fragment, Profiler, createRef, startTransition, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Message, type MessageProps } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, type MessageListActions } from "@/registry/ouro/components/ouro/message/message-list";
import { OLDER_CHUNK } from "@/registry/ouro/components/ouro/message/message-list-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { holdFrames } from "@/registry/ouro/lib/ouro/testing/frames";
import { pageCss } from "@/registry/ouro/lib/ouro/testing/page-css";

const roots: Root[] = [];
let mounted: Element[] = [];

afterEach(async ({ task }) => {
  // A failed or timed-out test names the page's own state, so a stalled CI renderer (#4451) is attributable to its cause.
  if (task.result?.state === "fail") {
    const scroller = document.querySelector<HTMLElement>("[data-ouro-message-list-scroller]");
    console.error(
      `windowing-diag: "${task.name}" visibility=${document.visibilityState} focus=${document.hasFocus()} ` +
        `rafCallbacks=${rafFired} msSinceLastRaf=${Math.round(performance.now() - lastRafAt)} frameBails=${frameBails} ` +
        `scroller=${scroller ? `${scroller.scrollTop}|${scroller.scrollHeight}|${scroller.clientHeight}` : "none"}`,
    );
  }
  frameBails = 0;
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

interface Item {
  id: number;
  text: string;
  streaming?: boolean;
  quote?: number;
  /** Content of exactly this height, in pixels, instead of the text. */
  tall?: number;
}

/** Messages `from` to `from + count - 1`; with `varied`, of five lengths, else all one line. */
const conversation = (count: number, from = 0, varied = false): Item[] =>
  Array.from({ length: count }, (_, offset) => {
    const id = from + offset;
    const lines = varied ? ((id % 5) + 5) % 5 : 0;
    return { id, text: `Message ${id}${" more words in this message".repeat(lines * 4)}` };
  });

function Chat({
  items,
  actionsRef,
  first,
  onQuote,
  before,
  ...rest
}: {
  items: Item[];
  actionsRef?: Ref<MessageListActions>;
  first?: ReactNode;
  onQuote?: (id: number) => void;
  initialAnchor?: string;
  conversation?: string;
  hasOlder?: boolean;
  windowing?: boolean | number;
  springy?: boolean;
  /** What to put before the message with this id, such as a day's heading. */
  before?: (id: number) => ReactNode;
  style?: CSSProperties;
}) {
  return (
    <MessageList label="Conversation" style={{ height: 400, width: 360 }} actionsRef={actionsRef} {...rest}>
      {first}
      {items.flatMap((item) => [
        before?.(item.id),
        <Message
          key={item.id}
          id={`m${item.id}`}
          role={item.id % 2 ? "assistant" : "user"}
          name={item.id % 2 ? "Ouro" : "Ana"}
          streaming={item.streaming}
          quote={item.quote === undefined ? undefined : { author: "Ana", excerpt: `Message ${item.quote}`, onActivate: () => onQuote?.(item.quote!) }}
        >
          {item.tall === undefined ? item.text : <div style={{ height: item.tall }} />}
        </Message>,
      ])}
    </MessageList>
  );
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
    live: document.querySelector<HTMLElement>("[data-ouro-message-list-live]")!,
  };
}

const messages = (scroller: HTMLElement) => [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
const ids = (scroller: HTMLElement) => messages(scroller).map((message) => Number(message.id.slice(1)));
const distanceFromBottom = (scroller: HTMLElement) => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
// Counts the times frame()'s own bail fires, so a test can prove the path ran rather than inferring it from timing alone.
let frameBails = 0;
let rafFired = 0;
let lastRafAt = 0;
/**
 * Waits two frames, as the reader's wheel and the list's own repaint do. Bounded: a renderer that stops compositing (seen in CI as
 * a sibling Chromium project's load wedges this one, #3314) must fail this one call fast, with its own clear error, instead of
 * hanging forever and dragging every later test in the file into the same unresolved wait.
 */
const rafs = <T = void,>(count: number, read?: () => T) =>
  new Promise<T>((resolve, reject) => {
    const bail = setTimeout(() => {
      frameBails++;
      reject(new Error("frame(): requestAnimationFrame did not fire within 5000ms; the renderer looks stalled"));
    }, 5000);
    const next = (left: number) =>
      requestAnimationFrame(() => {
        rafFired++;
        lastRafAt = performance.now();
        if (left > 1) next(left - 1);
        else {
          clearTimeout(bail);
          resolve(read?.() as T);
        }
      });
    next(count);
  });
const frame = () => rafs(2);

// Counts the times viewport()'s own bail fires, so a test can prove the path ran rather than inferring it from timing alone.
let viewportBails = 0;
/**
 * Resizes the browser's real viewport, as a reader rotating their device or window does. Bounded: the browser provider's own
 * resize round trip is a protocol call to the browser process, which can itself go unanswered when a sibling browser project
 * starves this one's host process (the same install-job contention #3730 bounded frame() against, #3785/#3788) — this fails
 * fast with its own clear error instead of hanging past the test's own timeout and dragging later tests into the same wait.
 */
const viewport = (width: number, height: number) =>
  new Promise<void>((resolve, reject) => {
    const bail = setTimeout(() => {
      viewportBails++;
      reject(new Error("viewport(): page.viewport did not settle within 5000ms; the renderer looks stalled"));
    }, 5000);
    page.viewport(width, height).then(
      () => {
        clearTimeout(bail);
        resolve();
      },
      (error: unknown) => {
        clearTimeout(bail);
        reject(error);
      },
    );
  });

/** A post the app's own component draws, its variant set by the component's own state, not by the list's render. */
function OwnPost({ expose, ...own }: { expose: (set: (variant: "post" | "chat") => void) => void } & Pick<MessageProps, "pending" | "actions">) {
  const [variant, setVariant] = useState<"post" | "chat">("post");
  useLayoutEffect(() => expose(setVariant), [expose]);
  return (
    <Message id="m1" variant={variant} role="assistant" name="Mara Quill" {...own}>
      Message 1
    </Message>
  );
}

/**
 * Waits until the list has settled: the scroll position, its height, the messages drawn, and the content's own carried offset
 * (its `translate` and `margin-block-start`, which hold()'s carry()/pay() path writes when a wheel's momentum correction
 * cannot land on scroller.scrollTop in full, #3785) read the same across two frames. A fingerprint of scrollTop, scrollHeight
 * and the ids alone goes stable one beat before such a carried write lands, since none of those three change when content
 * moves by its own translate instead of the scroller's own scroll position.
 */
async function settle(scroller: HTMLElement) {
  const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]");
  let last = "";
  await expect
    .poll(async () => {
      await frame();
      // A test that mocks performance.now() far ahead of the frame clock leaves every frame earlier than the list's wait, so the mark could not clear.
      const skewed = vi.isMockFunction(performance.now) && performance.now() - Number(document.timeline.currentTime) > 1000;
      if (!skewed && scroller.hasAttribute("data-ouro-message-list-drawing")) {
        last = "";
        return false;
      }
      const slots = [...scroller.querySelectorAll("[data-ouro-message-list-slot]")].map((slot) => slot.getAttribute("data-ouro-message-list-slot")).join(",");
      const now = `${scroller.scrollTop}|${scroller.scrollHeight}|${slots}|${ids(scroller).join(",")}|${content?.style.translate}|${content?.style.marginBlockStart}`;
      const same = now === last;
      last = now;
      return same;
    })
    .toBe(true);
}

/**
 * Scrolls the list as the reader would by dragging its scrollbar, and waits for it to settle. The pointer stays down until the
 * list has taken the scroll, as a drag holds it across frames: the scroll event lands while the press holds it, however late.
 */
async function scrollTo(scroller: HTMLElement, top: number) {
  await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
  const before = scroller.scrollTop;
  const taken = new Promise<void>((resolve) => scroller.addEventListener("scroll", () => resolve(), { once: true }));
  await act(async () => void (scroller.scrollTop = top));
  if (scroller.scrollTop !== before) await taken;
  await act(async () => void document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" })));
  await settle(scroller);
}

/**
 * Runs `land` in a task of its own, as an app's fetch callback does, and `ended` at that task's end: in the first frame
 * callback after it, or the next task, whichever comes first, so before anything the task left for later runs.
 */
function landInATask(land: () => void, ended: () => void) {
  return new Promise<void>((resolve) => {
    const start = new MessageChannel();
    start.port1.onmessage = () => {
      start.port1.close();
      const after = new MessageChannel();
      let frame = 0;
      let over = false;
      const end = () => {
        if (over) return;
        over = true;
        after.port1.close();
        cancelAnimationFrame(frame);
        ended();
        resolve();
      };
      after.port1.onmessage = end;
      after.port2.postMessage(null);
      frame = requestAnimationFrame(end);
      land();
    };
    start.port2.postMessage(null);
  });
}

/** The numbers from `from`, `count` of them. */
const span = (from: number, count: number) => Array.from({ length: count }, (_, at) => from + at);

/** A list of rows 8 to 16px tall, so the overscan around its 400px view reaches more rows than a chunk. */
function ShortRows({ ids, keyOf = String, hasOlder, conversation, timed = false }: { ids: number[]; keyOf?: (id: number) => string; hasOlder?: boolean; conversation?: string; timed?: boolean }) {
  return (
    <MessageList label="Conversation" style={{ height: 400, width: 360 }} hasOlder={hasOlder} conversation={conversation}>
      {ids.map((id) => (
        <Message key={keyOf(id)} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} dateTime={timed ? new Date(Date.UTC(2026, 0, 1, id)).toISOString() : undefined} style={{ height: 8 + ((((id * 37) % 9) + 9) % 9), boxSizing: "border-box" }}>
          {`Message ${id}`}
        </Message>
      ))}
    </MessageList>
  );
}

/** Scrolls the list in code alone, as find in page, a screen reader or a test tool does, and waits for it to settle. */
async function codeScrollTo(scroller: HTMLElement, top: number) {
  await act(async () => void (scroller.scrollTop = top));
  await settle(scroller);
}

/** The first message whose top is in the list's view, and where that top is. */
function firstVisible(scroller: HTMLElement): { message: HTMLElement; top: number } {
  const viewTop = scroller.getBoundingClientRect().top;
  const message = messages(scroller).find((node) => node.getBoundingClientRect().top >= viewTop)!;
  return { message, top: message.getBoundingClientRect().top };
}

/**
 * How far a message brought into view may land from where it was asked to go: WebKit scrolls by whole pixels, and the list
 * leaves a move of under half a pixel alone.
 */
const ROUNDING = 2;

/** Where a message sits in the view: its middle, from the view's middle. */
function offCentre(scroller: HTMLElement, id: string) {
  const box = document.getElementById(id)!.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  return (box.top + box.bottom) / 2 - (view.top + view.bottom) / 2;
}

/** Whether a message shows whole in the list's view. */
function inView(scroller: HTMLElement, id: string) {
  const box = document.getElementById(id)!.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  return box.top >= view.top - 0.5 && box.bottom <= view.bottom + 0.5;
}

/**
 * Checks that the messages drawn, besides those kept, are the band and what is still drawn of the one before it: one run, from
 * a message that ends below 1600px above the view, and no later than the first that ends below 800px, to the last that starts
 * above 800px below it, or later within 1600px.
 */
function expectBand(scroller: HTMLElement, kept: readonly number[]) {
  const drawn = ids(scroller).filter((id) => !kept.includes(id));
  expect(drawn).toEqual(drawn.map((_, index) => drawn[0]! + index));
  const view = scroller.getBoundingClientRect();
  const first = document.getElementById(`m${drawn[0]}`)!.getBoundingClientRect();
  const last = document.getElementById(`m${drawn.at(-1)}`)!.getBoundingClientRect();
  expect(first.bottom).toBeGreaterThan(view.top - 1600);
  expect(first.top - 16).toBeLessThanOrEqual(view.top - 800 + 1);
  expect(last.top).toBeLessThan(view.bottom + 1600);
  expect(last.bottom + 16).toBeGreaterThanOrEqual(view.bottom + 800 - 1);
}

/** Each text the live region gained, in order. */
function recordAnnouncements(live: HTMLElement): string[] {
  const spoken: string[] = [];
  const observer = new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) spoken.push(node.textContent ?? "");
  });
  observer.observe(live, { childList: true, subtree: true });
  return spoken;
}

describe("MessageList windowing", () => {
  it("fails frame() fast, with its own error, when the renderer stops producing frames instead of hanging past the test's own timeout (#3314)", async () => {
    frameBails = 0;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      // A renderer that never composites a frame again: requestAnimationFrame is called but its callback never runs, as CI's
      // two concurrent Chromium browsers (ouro-chromium and ouro-touch, #3314) were seen to wedge one another's compositor.
      vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);
      const waiting = frame().then(
        () => "resolved" as const,
        () => "rejected" as const,
      );
      // Advance past frame()'s own bail, then give its rejection a turn to settle the race before reading it.
      await vi.advanceTimersByTimeAsync(5000);
      await vi.advanceTimersByTimeAsync(0);
      expect(await waiting).toBe("rejected");
      expect(frameBails).toBe(1);
    } finally {
      frameBails = 0;
      vi.useRealTimers();
    }
  });

  it("fails viewport() fast, with its own error, when the browser provider's resize round trip does not answer, instead of hanging past the test's own timeout (#3785, #3788)", async () => {
    viewportBails = 0;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      // A browser process too starved by a concurrent sibling (chromium + webkit on the same install-job runner, #3785/#3788)
      // to answer page.viewport's protocol call at all: it never settles.
      const unresolved = new Promise<void>(() => {});
      vi.spyOn(page, "viewport").mockReturnValue(unresolved);
      const waiting = viewport(800, 600).then(
        () => "resolved" as const,
        () => "rejected" as const,
      );
      // Advance past viewport()'s own bail, then give its rejection a turn to settle the race before reading it.
      await vi.advanceTimersByTimeAsync(5000);
      await vi.advanceTimersByTimeAsync(0);
      expect(await waiting).toBe("rejected");
      expect(viewportBails).toBe(1);
    } finally {
      viewportBails = 0;
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it("waits for content's own carried offset to stop moving too, not only for scrollTop, scrollHeight and the ids drawn (#3785)", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const scroller = document.createElement("div");
    const content = document.createElement("div");
    content.setAttribute("data-ouro-message-list-content", "");
    const message = document.createElement("div");
    message.dataset.ouro = "message";
    message.id = "m1";
    content.append(message);
    scroller.append(content);
    host.append(scroller);
    try {
      // scrollTop, scrollHeight and the ids drawn never change across this whole test: a fingerprint of those three alone
      // goes stable from the very first poll. hold()'s pay() path, though, keeps landing a correction on content's own
      // translate for several more frames, the way it carries a wheel's momentum across frames rather than all at once.
      const landingFrames = 9;
      let frame_ = 0;
      let landing = true;
      let counting = true;
      const drive = () => {
        frame_++;
        if (landing) {
          content.style.translate = `0 -${frame_ * 8}px`;
          if (frame_ >= landingFrames) landing = false;
        }
        if (counting) requestAnimationFrame(drive);
      };
      requestAnimationFrame(drive);
      onTestFinished(() => void (counting = false));
      const settling = settle(scroller);
      let translateAtResolve = "";
      void settling.then(() => (translateAtResolve = content.style.translate));
      await settling;
      counting = false;
      expect(translateAtResolve).toBe(`0px -${landingFrames * 8}px`);
    } finally {
      host.remove();
    }
  });

  it("draws only the messages near the view of a long conversation, in a list as tall as all of them", async () => {
    const items = conversation(500);
    const { scroller } = await render(<Chat items={items} />);
    const whole = await render(<Chat items={items} windowing={false} />);
    // The newest shows at the bottom, as in a whole list, and only a few screens' worth are drawn.
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(inView(scroller, "m499")).toBe(true);
    expect(messages(scroller).length).toBeLessThan(50);
    expect(messages(whole.scroller)).toHaveLength(500);
    // The drawn messages are the newest ones, in order.
    const drawn = ids(scroller);
    expect(drawn).toEqual(drawn.map((_, index) => drawn[0]! + index));
    expect(drawn.at(-1)).toBe(499);
    // As tall as the whole list, within 1%: the space for messages not drawn is the average height of those measured.
    expect(Math.abs(scroller.scrollHeight - whole.scroller.scrollHeight)).toBeLessThan(whole.scroller.scrollHeight / 100);
    // Screen readers hear where a message is among all of them.
    expect(document.getElementById("m499")!.getAttribute("aria-posinset")).toBe("500");
    expect(document.getElementById("m499")!.getAttribute("aria-setsize")).toBe("500");
    // The space for the others hides from screen readers.
    for (const space of scroller.querySelectorAll("[data-ouro-message-list-space]")) expect(space.getAttribute("aria-hidden")).toBe("true");
  });

  it("keeps the reader's place over rows not drawn yet without a :has() selector over the whole conversation, which reads every element against every message", async () => {
    // Messages, some wrapped in an element of the app's, and a day's heading before every tenth.
    const children = conversation(400).flatMap((item) => [
      item.id % 10 === 0 ? <h3 key={`day-${item.id}`} style={{ margin: 0 }}>{`Day ${item.id / 10}`}</h3> : null,
      item.id % 3 === 0 ? (
        <div key={item.id}>
          <Message id={`m${item.id}`} role="assistant" name="Ouro">{item.text}</Message>
        </div>
      ) : (
        <Message key={item.id} id={`m${item.id}`} role="assistant" name="Ouro">{item.text}</Message>
      ),
    ]);
    const { scroller } = await render(<MessageList label="Conversation" style={{ height: 400, width: 360 }}>{children}</MessageList>);
    const selectors: string[] = [];
    const all = Element.prototype.querySelectorAll;
    vi.spyOn(Element.prototype, "querySelectorAll").mockImplementation(function (this: Element, selector: string) {
      selectors.push(selector);
      return all.call(this, selector);
    } as typeof Element.prototype.querySelectorAll);
    // The reader's wheel, far up, where nothing is drawn yet: the list holds its place by what shows, which is no message.
    for (const top of [scroller.scrollTop / 2, scroller.scrollTop / 4]) {
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -4000 }));
      scroller.scrollTop = top;
      scroller.dispatchEvent(new Event("scroll"));
      await settle(scroller);
    }
    expect(selectors.length).toBeGreaterThan(0);
    expect(selectors.filter((selector) => selector.includes(":has("))).toEqual([]);
    // It still lands on messages.
    expect(firstVisible(scroller).message).toBeDefined();
  });

  it("puts each child in a slot that draws no box, keeping a continued message's spacing, in a list of any length", async () => {
    for (const count of [10, 200]) {
      const items = conversation(count);
      const { scroller } = await render(
        <MessageList label="Conversation" style={{ height: 400, width: 360 }}>
          {items.map((item, index) => (
            <Message key={item.id} id={`m${item.id}`} role="assistant" name="Ouro" continued={index === count - 1}>
              {item.text}
            </Message>
          ))}
        </MessageList>,
      );
      const content = scroller.querySelector("[data-ouro-message-list-content]")!;
      // Elements only: no stray text among them.
      expect([...content.childNodes].every((node) => node.nodeType === Node.ELEMENT_NODE)).toBe(true);
      const slots = [...content.querySelectorAll(":scope > [data-ouro-message-list-slot]")];
      expect(slots.length).toBe(messages(scroller).length);
      for (const slot of slots) {
        expect(getComputedStyle(slot).display).toBe("contents");
        expect(slot.children).toHaveLength(1);
        expect(slot.firstElementChild!.matches('[data-ouro="message"]')).toBe(true);
      }
      // A continued message sits closer to the one before it: 16px apart, less 8.
      const last = document.getElementById(`m${count - 1}`)!;
      const before = document.getElementById(`m${count - 2}`)!;
      expect(last.getBoundingClientRect().top - before.getBoundingClientRect().bottom).toBeCloseTo(8, 0);
    }
  });

  it("draws a post's hairline after the post before it, each in its own slot, long list or short", async () => {
    for (const count of [3, 100]) {
      const { scroller } = await render(
        <MessageList label="Channel" style={{ height: 400, width: 360 }}>
          {conversation(count).map((item) => (
            <Message key={item.id} id={`m${item.id}`} variant="post" role="assistant" name="Mara Quill">
              {item.text}
            </Message>
          ))}
        </MessageList>,
      );
      const line = (id: string) => getComputedStyle(document.getElementById(id)!.querySelector("[data-ouro-message-body]")!, "::before");
      expect(line(`m${count - 1}`).content).not.toBe("none");
      expect(line(`m${count - 1}`).borderTopStyle).toBe("solid");
      expect(line(`m${count - 2}`).borderTopWidth).toBe("1px");
      // Across the text, from its start to the end, midway between the posts, in the theme's border colour, and only on top.
      const hairline = line(`m${count - 1}`);
      const body = document.getElementById(`m${count - 1}`)!.querySelector("[data-ouro-message-body]")!.getBoundingClientRect();
      expect(hairline.position).toBe("absolute");
      expect(parseFloat(hairline.width)).toBeCloseTo(body.width, 0);
      expect(hairline.top).toBe("-12px");
      expect(hairline.borderLeftWidth).toBe("0px");
      const probe = document.createElement("span");
      probe.style.color = "var(--border)";
      scroller.append(probe);
      expect(hairline.borderTopColor).toBe(getComputedStyle(probe).color);
      probe.remove();
      // The first post drawn after space kept for others has none until the one before it draws.
      const first = messages(scroller)[0]!;
      if (count === 3) expect(line(first.id).content).toBe("none");
      await act(async () => roots.splice(0).forEach((root) => root.unmount()));
    }
  });

  it("draws a hairline between posts the app wraps in its own component, from the DOM and not the props", async () => {
    function Post({ id }: { id: string }) {
      return (
        <Message id={id} variant="post" role="assistant" name="Mara Quill">
          {`Message ${id}`}
        </Message>
      );
    }
    await render(
      <MessageList label="Channel" style={{ height: 400, width: 360 }}>
        {[0, 1, 2].map((id) => (
          <Post key={id} id={`m${id}`} />
        ))}
      </MessageList>,
    );
    const line = (id: string) => getComputedStyle(document.getElementById(id)!.querySelector("[data-ouro-message-body]")!, "::before");
    expect(line("m0").content).toBe("none");
    expect(line("m1").content).not.toBe("none");
    expect(line("m1").borderTopWidth).toBe("1px");
    expect(line("m2").content).not.toBe("none");
  });

  it("takes a post's hairline away when the post before it stops being a post, and draws it back when it is one", async () => {
    const list = (middle: "post" | "chat") => (
      <MessageList label="Channel" style={{ height: 400, width: 360 }}>
        {[0, 1, 2].map((id) => (
          <Message key={id} id={`m${id}`} variant={id === 1 ? middle : "post"} role="assistant" name="Mara Quill">
            {`Message ${id}`}
          </Message>
        ))}
      </MessageList>
    );
    const { rerender } = await render(list("post"));
    const line = (id: string) => getComputedStyle(document.getElementById(id)!.querySelector("[data-ouro-message-body]")!, "::before");
    expect(line("m2").content).not.toBe("none");
    await rerender(list("chat"));
    expect(line("m2").content).toBe("none");
    await rerender(list("post"));
    expect(line("m2").content).not.toBe("none");
  });

  it.each([
    ["plain", {}],
    ["pending", { pending: true }],
    // Keeps every element as it changes variant, so only its data-variant tells the list.
    ["given an empty actions list", { actions: [] }],
  ])("takes a post's hairline away when the post before it, %s, changes variant with no render of the list", async (_, own) => {
    let setOwn!: (variant: "post" | "chat") => void;
    const { host } = await render(
      <MessageList label="Channel" style={{ height: 400, width: 360 }}>
        <Message key={0} id="m0" variant="post" role="assistant" name="Mara Quill">
          Message 0
        </Message>
        <OwnPost key={1} {...own} expose={(set) => (setOwn = set)} />
        <Message key={2} id="m2" variant="post" role="assistant" name="Mara Quill">
          Message 2
        </Message>
      </MessageList>,
    );
    const line = () => getComputedStyle(host.querySelector("#m2 [data-ouro-message-body]")!, "::before");
    expect(line().content).not.toBe("none");
    await act(async () => setOwn("chat"));
    await expect.poll(() => line().content).toBe("none");
    await act(async () => setOwn("post"));
    await expect.poll(() => line().content).not.toBe("none");
  });

  it("draws the hairline between posts in a list with no :has() or sibling rule over its slots, which WebKit restyles for", async () => {
    await render(
      <MessageList label="Channel" style={{ height: 400, width: 360 }}>
        {conversation(3).map((item) => (
          <Message key={item.id} id={`m${item.id}`} variant="post" role="assistant" name="Mara Quill">
            {item.text}
          </Message>
        ))}
      </MessageList>,
    );
    const css = pageCss();
    expect(css).toContain("data-ouro-message-list-after-post");
    // Each rule of the page, by its selector: none may relate the list's slots by :has() or as siblings.
    expect(css.split("}").filter((rule) => rule.includes("data-ouro-message-list-slot") && (rule.includes(":has(") || rule.includes("+[data-ouro-message-list-slot]")))).toEqual([]);
    const body = document.getElementById("m2")!.querySelector("[data-ouro-message-body]")!;
    expect(getComputedStyle(body, "::before").content).not.toBe("none");
  });

  it("keeps the reader's place when a short conversation that took a long one's place grows long", async () => {
    const { scroller, rerender } = await render(<Chat items={conversation(500, 0, true)} />);
    // Another conversation, short, in the same list; the reader scrolls up in it, and older history loads above.
    await rerender(<Chat items={conversation(40, 2000, true)} />);
    await scrollTo(scroller, 400);
    const reading = firstVisible(scroller);
    await rerender(<Chat items={conversation(140, 1900, true)} />);
    expect(reading.message.isConnected).toBe(true);
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(ROUNDING);
  });

  it("measures each child by what it draws, its margins too, so once scrolled through it is exactly as tall as the whole list", async () => {
    // Messages that follow on (a negative margin), an app's own items with a margin below, children with a hidden part,
    // and, last, a child that draws nothing.
    function Typing() {
      return null;
    }
    const children = conversation(80, 0, true).map((item) => {
      const message = (
        <Message id={`m${item.id}`} role="assistant" name="Ouro" continued={item.id % 3 !== 0}>
          {item.text}
        </Message>
      );
      if (item.id % 7 === 0)
        return (
          <Fragment key={item.id}>
            <span hidden />
            {message}
          </Fragment>
        );
      if (item.id === 40)
        return (
          <Fragment key={item.id}>
            <Typing />
          </Fragment>
        );
      if (item.id % 11 === 0)
        return (
          <article key={item.id} id={`m${item.id}`} data-ouro-message-list-item="" data-role="assistant" style={{ marginBottom: 10 }}>
            <span data-ouro-message-author="">Ouro</span>
            <p data-ouro-message-content="">{item.text}</p>
          </article>
        );
      return <Fragment key={item.id}>{message}</Fragment>;
    });
    const list = (windowing: boolean) => (
      <MessageList label="Conversation" style={{ height: 400, width: 360 }} windowing={windowing}>
        {[...children, <Typing key="typing" />]}
      </MessageList>
    );
    const whole = await render(list(false));
    const { scroller } = await render(list(true));
    expect(messages(scroller).length).toBeLessThan(60);
    for (let top = 0; top < scroller.scrollHeight; top += 900) await scrollTo(scroller, top);
    await scrollTo(scroller, scroller.scrollHeight);
    expect(Math.abs(scroller.scrollHeight - whole.scroller.scrollHeight)).toBeLessThanOrEqual(1);
    expect(messages(scroller).length).toBeLessThan(60);
  });

  it("springs no message as it reveals one, though the reader's wheel just turned", async () => {
    const actions = createRef<MessageListActions>();
    const { scroller } = await render(<Chat items={conversation(300, 0, true)} actionsRef={actions} />);
    // Near the top, measured, a little way down.
    await scrollTo(scroller, 0);
    await scrollTo(scroller, 100);
    expect(scroller.scrollTop).toBe(100);
    const below = messages(scroller).find((message) => message.getBoundingClientRect().top > scroller.getBoundingClientRect().bottom)!;
    let sprung = false;
    const watch = new MutationObserver(() => (sprung ||= scroller.querySelector("[data-ouro-settling]") !== null));
    watch.observe(scroller, { attributes: true, subtree: true, attributeFilter: ["data-ouro-settling"] });
    await act(async () => {
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 0, clientY: scroller.getBoundingClientRect().top + 10 }));
      void actions.current!.reveal(below.id);
    });
    await settle(scroller);
    watch.disconnect();
    expect(scroller.scrollTop).toBeGreaterThan(100);
    expect(sprung).toBe(false);
  });

  it("holds growth above the reader without writing the scroll position while the wheel turns, a page's worth too, and pays it once the wheel rests", async () => {
    const { scroller, rerender } = await render(<Chat items={conversation(500)} />);
    await scrollTo(scroller, 3000);
    await settle(scroller);
    const reading = firstVisible(scroller);
    const above = Number(reading.message.id.slice(1)) - 1;
    const grow = (words: number) =>
      conversation(500).map((item) => (item.id === above ? { ...item, text: item.text + " more words".repeat(words) } : item));
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    // The reader's clock, so a loaded machine's slow render cannot let the wheel rest early.
    let now = 1_000_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const turn = () => scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    for (const words of [6, 120]) {
      now += 1000;
      const before = scroller.scrollTop;
      turn();
      await rerender(<Chat items={grow(words)} />);
      // Held by drawing the content up, never by writing the scroll position, which would stop the wheel's own scroll.
      expect(scroller.scrollTop).toBe(before);
      expect(content.style.translate).not.toBe("");
      expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(ROUNDING);
      // Neither the wheel turning on nor a scroll away from either end pays it.
      turn();
      scroller.dispatchEvent(new Event("scroll"));
      expect(content.style.translate).not.toBe("");
      expect(scroller.scrollTop).toBe(before);
      // Written to the scroll position in one move once the wheel has rested.
      now += 100;
      await expect.poll(() => content.style.translate).toBe("");
      expect(scroller.scrollTop).toBeGreaterThan(before);
      await settle(scroller);
      expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(ROUNDING);
    }
  });

  it.each([
    { begins: 0, from: 3000, grows: true, when: "after its last event, as WebKit animates it" },
    { begins: 200, from: 3000, grows: true, when: "after a scroll that began past the wheel's rest, as a loaded machine begins it" },
    // Drawn down, the content leaves no space at the end it starts near, which the wheel turns away from.
    { begins: 0, from: Infinity, grows: false, when: "upward from the end, near which it starts, as a message above shrinks" },
  ])("holds a message above the reader that changes size while the scroll a wheel started goes on $when, and pays it once that scroll ends", async ({ begins, from, grows }) => {
    // Shrinking, 60px messages, one of which goes 21px shorter: as a row drawn in place of the space kept for it, shorter than the estimate.
    const items = grows ? conversation(500) : conversation(500).map((item) => ({ ...item, tall: 60 }));
    const { scroller, root } = await render(<Chat items={items} />);
    await scrollTo(scroller, Math.min(from, scroller.scrollHeight));
    await settle(scroller);
    const reading = firstVisible(scroller);
    // The nearest message whose bottom is farther above the view than the whole 300px scroll goes, so the scroll never brings it into
    // view: on a loaded machine the scroll's first event comes a hundred pixels or more into it, and a nearer message would be in view
    // by then, holding the place itself (#1646). The list keeps 800px above the view drawn, so it is there.
    const viewTop = scroller.getBoundingClientRect().top;
    let above = Number(reading.message.id.slice(1)) - 1;
    while (document.getElementById(`m${above}`)!.getBoundingClientRect().bottom > viewTop - 340) above--;
    // Whether the message was still above the view as it changed, as the test means it to be.
    let aboveView: boolean | undefined;
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    let now = 1_000_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    // The list's own writes to the scroll position, which would stop the browser's scroll.
    let writes = 0;
    // The trace a failure prints (#1646): each scroll, `translate` change, write to the scroll position and `scrollend`, in real ms.
    const log: string[] = [];
    const real = () => Math.round(Date.now() - window.performance.timeOrigin);
    const own = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    const top = () => Math.round(own.get!.call(scroller));
    Object.defineProperty(scroller, "scrollTop", { configurable: true, get: () => own.get!.call(scroller), set: (value: number) => (writes++, log.push(`w${real()} ${top()}->${Math.round(value)}`), own.set!.call(scroller, value)) });
    scroller.addEventListener("scroll", (event) => log.push(`s${real()} ${top()} ${content.style.translate || "-"} ${event.isTrusted ? "T" : "u"}`));
    scroller.addEventListener("scrollend", () => log.push(`e${real()} ${top()} ${content.style.translate || "-"}`));
    const translates = new MutationObserver(() => log.push(`t${real()} ${content.style.translate || "-"} ${top()}`));
    translates.observe(content, { attributes: true, attributeFilter: ["style"] });
    onTestFinished(() => translates.disconnect());
    // In the browser's own scroll, past the wheel's rest, before it ends: a message above grows, or shrinks.
    const grow = () => {
      // Once the scroll has left the end, which the list follows while it is there, by more than a message shrinks: the browser
      // itself moves a scroll position past the new end. Still within a quarter of the view of it.
      if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= (grows ? 2 : 30)) return scroller.addEventListener("scroll", grow, { once: true });
      now += 200;
      aboveView = document.getElementById(`m${above}`)!.getBoundingClientRect().bottom <= scroller.getBoundingClientRect().top;
      // What the list measures as it holds the change (#1646): every box it reads of a message or the content over the next two
      // frames, as `r<ms> <id>:<top>` (the content as `c`), so a failure shows which message held the place and how far it moved.
      const box = Element.prototype.getBoundingClientRect;
      const reads: string[] = [];
      Element.prototype.getBoundingClientRect = function (this: Element) {
        const rect = box.call(this);
        const name = this === content ? "c" : /^m\d+$/.test(this.id) ? this.id : "";
        if (name && reads.length < 80) reads.push(`${name}:${Math.round(rect.top)}`);
        return rect;
      };
      const restore = () => {
        Element.prototype.getBoundingClientRect = box;
        log.push(`r${real()} grew ${above} reads ${reads.join(" ") || "none"}`);
      };
      onTestFinished(() => void (Element.prototype.getBoundingClientRect = box));
      requestAnimationFrame(() => requestAnimationFrame(restore));
      flushSync(() => root.render(<Chat items={items.map((item) => (item.id === above ? (grows ? { ...item, text: item.text + " more words".repeat(40) } : { ...item, tall: 39 }) : item))} />));
    };
    scroller.addEventListener("scroll", grow, { once: true });
    const ended = new Promise<{ writes: number; translate: string }>((resolve) =>
      scroller.addEventListener("scrollend", () => resolve({ writes, translate: content.style.translate }), { once: true }),
    );
    let atEnd = { writes: -1, translate: "" };
    // The wheel's rest is held while the browser's scroll goes on: on a loaded runner its frames stall past the real rest, which
    // would then pay the held change before the scroll ended.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    await act(async () => {
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
      now += begins;
      // A scroll the browser animates over frames, as WebKit does a wheel's.
      scroller.scrollBy({ top: -300, behavior: "smooth" });
      atEnd = await ended;
    });
    log.push(`end writes=${atEnd.writes} translate=${atEnd.translate || "-"}`);
    // Held by drawing the content up, never by writing the scroll position, until the scroll ended.
    expect(atEnd.writes).toBe(0);
    expect(atEnd.translate).not.toBe("");
    // Once the scroll has ended, written to the scroll position.
    now += 100;
    vi.advanceTimersByTime(1000);
    vi.useRealTimers();
    await expect.poll(() => content.style.translate).toBe("");
    await settle(scroller);
    // The scroll can settle while the row's spring still shifts its bounding box.
    await expect.poll(() => reading.message.hasAttribute("data-ouro-settling")).toBe(false);
    delete (scroller as { scrollTop?: number }).scrollTop;
    log.push(`final top=${Math.round(reading.message.getBoundingClientRect().top)} want=${Math.round(reading.top + 300)} scrollTop=${Math.round(scroller.scrollTop)}`);
    expect(aboveView, `m${above} was above the view as it changed`).toBe(true);
    // Where the reader's scroll took it, the growth above taken out.
    expect(Math.abs(reading.message.getBoundingClientRect().top - (reading.top + 300)), log.join(" | ")).toBeLessThanOrEqual(ROUNDING);
  });

  it("clears a prior scroll's pending scrollend timer when a new wheel turn starts, so a slow frame mid-scroll never pays early (#6536)", async () => {
    const items = conversation(500);
    const { scroller, root } = await render(<Chat items={items} />);
    await scrollTo(scroller, 3000);
    await settle(scroller);
    const reading = firstVisible(scroller);
    const viewTop = scroller.getBoundingClientRect().top;
    let above = Number(reading.message.id.slice(1)) - 1;
    while (document.getElementById(`m${above}`)!.getBoundingClientRect().bottom > viewTop - 340) above--;
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    let now = 1_000_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    let writes = 0;
    const own = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    Object.defineProperty(scroller, "scrollTop", {
      configurable: true,
      get: () => own.get!.call(scroller),
      set: (value: number) => (writes++, own.set!.call(scroller, value)),
    });
    onTestFinished(() => void delete (scroller as { scrollTop?: number }).scrollTop);
    // A previous scroll just fired scrollend, leaving its WHEEL_REST grace timer armed as the next wheel turn starts.
    scroller.dispatchEvent(new Event("scrollend"));
    const grow = () => {
      now += 200;
      flushSync(() =>
        root.render(
          <Chat items={items.map((item) => (item.id === above ? { ...item, text: item.text + " more words".repeat(40) } : item))} />,
        ),
      );
      // A frame gap at WHEEL_REST mid-scroll must not fire the superseded scrollend timer (whether uncancelled or re-armed by onScroll).
      vi.advanceTimersByTime(80);
    };
    scroller.addEventListener("scroll", grow, { once: true });
    const ended = new Promise<{ writes: number; translate: string }>((resolve) =>
      scroller.addEventListener("scrollend", () => resolve({ writes, translate: content.style.translate }), { once: true }),
    );
    let atEnd = { writes: -1, translate: "" };
    await act(async () => {
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
      now += 200;
      scroller.scrollBy({ top: -300, behavior: "smooth" });
      atEnd = await ended;
    });
    expect(atEnd.writes).toBe(0);
    expect(atEnd.translate).not.toBe("");
    now += 100;
    vi.advanceTimersByTime(80);
    await expect.poll(() => content.style.translate).toBe("");
    await settle(scroller);
    delete (scroller as { scrollTop?: number }).scrollTop;
    expect(Math.abs(reading.message.getBoundingClientRect().top - (reading.top + 300))).toBeLessThanOrEqual(ROUNDING);
  });

  it.each([
    { when: "near the bottom, turning up, the end it turns toward being the top", from: -50, by: -50, initial: 60, tall: 39, pays: false },
    { when: "near the bottom, turning down toward it", from: -50, by: 50, initial: 60, tall: 39, pays: true },
    { when: "near the top, turning down, a message above shrinking past the scroll position, which would show space above the first", from: 110, by: 50, initial: 200, tall: 20, pays: true },
    { when: "near the top, turning down, a small shrink above that leaves content above the view", from: 110, by: 50, initial: 60, tall: 39, pays: false },
    { when: "at the top, turning down, a message above growing, which shows no space", from: 20, by: 20, initial: 60, tall: 100, pays: false },
  ])("while the wheel turns, $when, pays a change above at once only when it says so ($pays)", async ({ from, by, initial, tall, pays }) => {
    // Messages where one above the view changes size: a row drawn in place of the space kept for it, unlike the estimate.
    let items = conversation(500).map((item) => ({ ...item, tall: item.id === 0 ? initial : 60 }));
    const { scroller, root } = await render(<Chat items={items} springy={false} />);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    // Where the wheel's scroll ends: from the bottom, below 0. It starts `by` before that.
    const start = (from < 0 ? scroller.scrollHeight - scroller.clientHeight + from : from) - by;
    await scrollTo(scroller, start);
    vi.spyOn(performance, "now").mockReturnValue(1_000_000);
    const own = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    let writes = 0;
    Object.defineProperty(scroller, "scrollTop", { configurable: true, get: () => own.get!.call(scroller), set: (value: number) => (writes++, own.set!.call(scroller, value)) });
    onTestFinished(() => void delete (scroller as { scrollTop?: number }).scrollTop);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: Math.sign(by) * 20 }));
    // The wheel's scroll: within a quarter of the view of the end it starts near, where the list pays what it carries toward that end.
    const scrolled = new Promise((resolve) => scroller.addEventListener("scroll", resolve, { once: true }));
    own.set!.call(scroller, start + by);
    await scrolled;
    const reading = firstVisible(scroller);
    const above = Math.max(0, Number(reading.message.id.slice(1)) - 3);
    items = items.map((item) => (item.id === above ? { ...item, tall } : item));
    await act(async () => root.render(<Chat items={items} springy={false} />));
    await rafs(1);
    // Paid, by writing the scroll position once; or held, by drawing the content, with no write that would stop the wheel.
    expect(writes).toBe(pays ? 1 : 0);
    expect(content.style.translate === "").toBe(pays);
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(ROUNDING);
  });

  it.each([
    { start: "following the end", leave: 0, row: "a row above" },
    { start: "near the end, having left it", leave: 10, row: "a row above" },
    { start: "following the end", leave: 0, row: "the last message, below the reader," },
  ])("keeps the scroll range while the wheel turns, $start, so $row that comes in shorter never pulls the scroll position, which ends WebKit's wheel", async ({ leave, row }) => {
    const below = row.startsWith("the last");
    // 60px messages, one of which comes in 39px shorter: a row drawn in place of the space kept for it, shorter than the estimate.
    let items = conversation(500).map((item) => ({ ...item, tall: 60 }));
    const { scroller, root } = await render(<Chat items={items} springy={false} />);
    if (leave > 0) {
      await scrollTo(scroller, scroller.scrollTop - leave);
      // A change while the wheel is at rest: the list lets its hold on the end go.
      items = [...items.slice(0, -1), { ...items.at(-1)!, tall: 61 }];
      await act(async () => root.render(<Chat items={items} springy={false} />));
      await settle(scroller);
    }
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    vi.spyOn(performance, "now").mockReturnValue(1_000_000);
    const own = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    // The wheel's scroll, 20px up: closer to the end than the row will shrink.
    const scrolled = new Promise((resolve) => scroller.addEventListener("scroll", resolve, { once: true }));
    own.set!.call(scroller, own.get!.call(scroller) - 20);
    await scrolled;
    const at = scroller.scrollTop;
    const reading = firstVisible(scroller);
    // Any scroll from here is the browser's, pulling the position into a shorter range: no one else scrolls.
    let pulled = 0;
    scroller.addEventListener("scroll", () => pulled++);
    const shrinks = below ? items.at(-1)!.id : Number(reading.message.id.slice(1)) - 3;
    items = items.map((item) => (item.id === shrinks ? { ...item, tall: 21 } : item));
    await act(async () => root.render(<Chat items={items} springy={false} />));
    await rafs(2);
    // The wheel turns again: the range it holds stays, though the content is now shorter.
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    await rafs(2);
    expect(pulled).toBe(0);
    expect(scroller.scrollTop).toBe(at);
    // Above, held by drawing the content down; below, nothing the reader sees moved.
    expect(content.style.translate === "").toBe(below);
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(ROUNDING);
    // Once the wheel rests, what was carried goes into the scroll position and the hold on the range goes, so the end is
    // the last message's, with no room past it.
    vi.spyOn(performance, "now").mockReturnValue(1_010_000);
    await expect.poll(() => content.style.translate).toBe("");
    await settle(scroller);
    // A row above that came in shorter left the reader's place where it was; a shorter last message ends the range sooner, and
    // a reader that near the end comes down with it, the wheel at rest.
    if (!below) expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(ROUNDING);
    expect(scroller.querySelector<HTMLElement>("[data-ouro-message-list-floor]")!.getAttribute("data-ouro-message-list-floor")).toBe("");
    own.set!.call(scroller, scroller.scrollHeight);
    await settle(scroller);
    // The content's 16px padding below the last message, and not the 39px the shorter row left.
    expect(scroller.getBoundingClientRect().bottom - messages(scroller).at(-1)!.getBoundingClientRect().bottom).toBeLessThanOrEqual(16 + ROUNDING);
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

  it("counts as the wheel's only the first scroll a turn starts, or any while it turns, never the list's own, as WebKit sends no scrollend after either, though it lands in the frame the wheel turned in", async () => {
    // As in WebKit: no scrollend from the browser, so a scroll wrongly counted as the wheel's would hold the reader's place by
    // drawing the content up, for good.
    const browsers = (event: Event) => void (event.isTrusted && event.stopImmediatePropagation());
    window.addEventListener("scrollend", browsers, { capture: true });
    onTestFinished(() => window.removeEventListener("scrollend", browsers, { capture: true }));
    // No springs: this clock holds them still, drawn away from where the place is held.
    let items = conversation(500);
    const { scroller, root } = await render(<Chat items={items} springy={false} />);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    let now = 1_000_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    // Each turn's frame lasts until the next scroll has been handled, as on a runner too loaded to draw a frame between them:
    // only the time since the turn says whose that scroll is.
    const frame = Object.getOwnPropertyDescriptor(AnimationTimeline.prototype, "currentTime")!;
    const turn = (deltaY: number) => {
      const held = frame.get!.call(document.timeline);
      Object.defineProperty(document.timeline, "currentTime", { configurable: true, get: () => held });
      scroller.addEventListener("scroll", () => void delete (document.timeline as { currentTime?: unknown }).currentTime, { once: true });
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY }));
    };
    onTestFinished(() => void delete (document.timeline as { currentTime?: unknown }).currentTime);
    const scrolled = () => new Promise((resolve) => scroller.addEventListener("scroll", resolve, { once: true }));
    // A message above the reader grows: held by writing the scroll position, the wheel at rest, so nothing is drawn up.
    const heldByScrolling = async () => {
      const reading = firstVisible(scroller);
      const above = Number(reading.message.id.slice(1)) - 1;
      items = items.map((item) => (item.id === above ? { ...item, text: item.text + " more words".repeat(40) } : item));
      await act(async () => root.render(<Chat items={items} springy={false} />));
      await settle(scroller);
      expect(content.style.translate).toBe("");
      expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(ROUNDING);
    };
    // At the end, a turn down scrolls nothing, and the list follows a new message there: its own scroll, not the wheel's.
    turn(20);
    const followed = scrolled();
    items = [...items, { id: 500, text: "Message 500" }];
    await act(async () => root.render(<Chat items={items} springy={false} />));
    await followed;
    now += 10_000;
    await scrollTo(scroller, 3000);
    await heldByScrolling();
    // Back at the end, turning up, the list leaves another new message where it is, then the wheel's scroll begins, late: that
    // scroll is the wheel's, and a message above that grows once the turn's rest has passed is held by drawing, the scroll
    // position unwritten.
    await scrollTo(scroller, scroller.scrollHeight);
    now += 10_000;
    turn(-20);
    items = [...items, { id: 501, text: "Message 501" }];
    await act(async () => root.render(<Chat items={items} springy={false} />));
    now += 100;
    const late = scrolled();
    scroller.scrollTop -= 600;
    await late;
    now += 200;
    await settle(scroller);
    const reading = firstVisible(scroller);
    const before = scroller.scrollTop;
    items = items.map((item) => (item.id === Number(reading.message.id.slice(1)) - 1 ? { ...item, text: item.text + " more words".repeat(40) } : item));
    await act(async () => root.render(<Chat items={items} springy={false} />));
    expect(scroller.scrollTop).toBe(before);
    expect(content.style.translate).not.toBe("");
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(ROUNDING);
    // A loaded machine sends scrollend between the parts of one wheel scroll: a scroll after it holds the carry for the rest again.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    const frameLater = () => rafs(1);
    scroller.dispatchEvent(new Event("scrollend"));
    vi.advanceTimersByTime(79);
    const more = scrolled();
    scroller.scrollTop -= 5;
    await more;
    now += 100;
    for (let elapsed = 0; elapsed < 78; elapsed += 6) {
      vi.advanceTimersByTime(6);
      await frameLater();
      expect(content.style.translate).not.toBe("");
    }
    vi.advanceTimersByTime(200);
    await frameLater();
    await expect.poll(() => content.style.translate).toBe("");
    vi.useRealTimers();
    // The browser says the wheel's scroll ended, and once it rests the scroll position takes what was held.
    scroller.dispatchEvent(new Event("scrollend"));
    now += 10_000;
    await expect.poll(() => content.style.translate).toBe("");
    await scrollTo(scroller, 3000);
    // A turn's scroll is the wheel's until it ends; a scrollbar's 200ms after that is not.
    turn(-20);
    const wheels = scrolled();
    scroller.scrollTop -= 50;
    await wheels;
    scroller.dispatchEvent(new Event("scrollend"));
    now += 200;
    await scrollTo(scroller, 2500);
    await heldByScrolling();
    // The first scroll a whole second after a turn is not the turn's.
    now += 10_000;
    turn(-20);
    now += 1000;
    await scrollTo(scroller, 2000);
    await heldByScrolling();
    // Without a scrollend from the browser, a wheel scroll has ended once the list has not scrolled for a while, after the rest.
    now += 10_000;
    turn(-20);
    const unended = scrolled();
    scroller.scrollTop -= 50;
    await unended;
    now += 10_000;
    await expect.poll(async () => (await rafs(1), now += 10_000, true)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await rafs(2);
    await scrollTo(scroller, 1500);
    await heldByScrolling();
  });

  it("pays what it holds as the reader nears either end, so what went in above is in reach while the wheel still turns", async () => {
    const actions = createRef<MessageListActions>();
    let from = 100;
    const chat = () => <Chat items={conversation(300 - from, from)} windowing={false} actionsRef={actions} />;
    const { scroller, root, rerender } = await render(chat());
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    let now = 1_000_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const turn = () => scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    // Where a message is laid out, less its spring: this clock holds the springs still.
    const laid = (message: HTMLElement) => message.getBoundingClientRect().top - Number(/translateY\((-?[\d.]+)px\)/.exec(message.style.transform)?.[1] ?? 0);
    const reader = () => {
      const { message } = firstVisible(scroller);
      return { message, top: laid(message) };
    };
    // Twenty older messages go in above while the wheel turns: held by the content drawn up, away from either end.
    const older = async () => {
      from -= 20;
      await rerender(chat());
    };
    await scrollTo(scroller, 300);
    let reading = reader();
    turn();
    await older();
    expect(scroller.scrollTop).toBe(300);
    expect(content.style.translate).not.toBe("");
    // The reader scrolls past the top margin toward the top while the wheel turns: positive carries stay on translate
    // mid-flick instead of writing scrollTop, and pay once the scroll reaches the top.
    await act(async () => void (scroller.scrollTop = 40));
    await frame();
    expect(content.style.translate).not.toBe("");
    expect(scroller.scrollTop).toBe(40);
    await act(async () => void (scroller.scrollTop = 0));
    await expect.poll(() => content.style.translate).toBe("");
    expect(scroller.scrollTop).toBeGreaterThan(1000);
    expect(Math.abs(laid(reading.message) - reading.top - 300)).toBeLessThanOrEqual(ROUNDING);
    // A wheel that reaches the top pays before its scroll is reported (a wheel at the top scrolls nothing, so reports none), and
    // what goes in above in the same task, before that report, is held from where the list scrolled itself to.
    await scrollTo(scroller, 400);
    reading = reader();
    turn();
    await older();
    expect(content.style.translate).not.toBe("");
    from -= 20;
    await act(async () => {
      scroller.scrollTop = 0;
      turn();
      expect(content.style.translate).toBe("");
      root.render(chat());
    });
    expect(scroller.scrollTop).toBeGreaterThan(1000);
    expect(content.style.translate).not.toBe("");
    expect(Math.abs(laid(reading.message) - reading.top - 400)).toBeLessThanOrEqual(ROUNDING);
    // The wheel rests; near the bottom, turning up away from the end keeps what went in above carried while content still
    // reaches past the view's bottom, and turning down toward the end pays at once so the bottom never shows empty space.
    now += 10_000;
    await expect.poll(() => content.style.translate).toBe("");
    await scrollTo(scroller, scroller.scrollHeight - scroller.clientHeight - 60);
    const nearBottom = scroller.scrollTop;
    turn();
    await older();
    expect(content.style.translate).not.toBe("");
    expect(scroller.scrollTop).toBe(nearBottom);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 20 }));
    await older();
    expect(content.style.translate).toBe("");
    expect(scroller.scrollTop).toBeGreaterThan(nearBottom + 1000);
    // Going to the newest drops what is held: the end is where it goes.
    await scrollTo(scroller, 300);
    turn();
    await older();
    expect(content.style.translate).not.toBe("");
    await act(async () => actions.current!.jumpToNewest());
    expect(content.style.translate).toBe("");
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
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
    // The wheel has rested, but what it carried is not paid yet: the next change above joins it.
    now += 10_000;
    await frame();
    await act(async () => root.render(<Chat items={grown(12)} />));
    expect(content.style.translate).toBe("");
    expect(writes).toBe(1);
    vi.useRealTimers();
    await settle(scroller);
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(ROUNDING);
  });
  it("draws the content down for a shrink above of any size while the wheel turns, never writing the scroll position, and writes it once the wheel rests", async () => {
    let above = 1;
    const base = (shrink: number) => conversation(500).map((item) => (item.id === 0 ? item : { ...item, tall: item.id === above ? 120 - shrink : 20 }));
    let now = 1_000_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const { scroller, rerender } = await render(<Chat items={base(0)} />);
    await scrollTo(scroller, 3000);
    await settle(scroller);
    above = Number(firstVisible(scroller).message.id.slice(1)) - 1;
    await rerender(<Chat items={base(0)} />);
    await settle(scroller);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    // How far the content is drawn down, holding the reader's place, in px.
    const drawnDown = () => Number(/(-?[\d.]+)px$/.exec(content.style.translate)?.[1] ?? 0);
    const read = async (shrink: number, rest: number) => {
      const before = scroller.scrollTop;
      const reading = firstVisible(scroller);
      now += 10_000;
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
      now += rest;
      // Two frames, so only the time decides whether the wheel has rested.
      await frame();
      await rerender(<Chat items={base(shrink)} />);
      const result = { written: before - scroller.scrollTop, down: drawnDown(), moved: reading.message.getBoundingClientRect().top - reading.top };
      now += 10_000;
      await rerender(<Chat items={base(0)} />);
      await settle(scroller);
      await expect.poll(() => content.style.translate).toBe("");
      return result;
    };
    // While the wheel turns, the scroll position is never written, which would stop WebKit's own scroll: the reader's place holds.
    for (const shrink of [3, 20, 90]) {
      const turning = await read(shrink, 79);
      expect(turning.written).toBe(0);
      expect(Math.abs(turning.down - shrink)).toBeLessThanOrEqual(ROUNDING);
      expect(Math.abs(turning.moved)).toBeLessThanOrEqual(ROUNDING);
    }
    // Once the wheel has rested, the scroll position takes the shrink at once.
    const rested = await read(20, 80);
    expect(rested.down).toBe(0);
    expect(Math.abs(rested.written - 20)).toBeLessThanOrEqual(ROUNDING);
  });

  /**
   * Turns the wheel up from the end of a conversation whose 60 newest rows are tall and whose 120 older ones are short, 300px a
   * step, as a slowed page hands a wheel's scroll over, with the wheel never resting: the rows above come in far shorter than the
   * estimate the tall ones set, and what that moves is carried, never paid, until the reader nears the top. The step that brings
   * them within reach of it lands 100px short of what is carried, whatever the rows' heights and the runner's timing: past what the
   * scroll position can take when the list pays it. With trackRows, returns how far the reader's row moved, beyond their own
   * scroll, in the worst step; also returns what was carried as that step began.
   */
  async function wheelToTheTop({ height = 400, trackRows = false } = {}) {
    const items = conversation(180).map((item) => ({ ...item, tall: item.id >= 120 ? 160 : 20 }));
    const style = { height, width: 360 };
    const { scroller, root, rerender } = await render(<Chat items={items} springy={false} style={style} />);
    const clock = { now: 1_000_000 };
    vi.spyOn(performance, "now").mockImplementation(() => clock.now);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const middle = () => {
      const view = scroller.getBoundingClientRect();
      const centre = (view.top + view.bottom) / 2;
      return messages(scroller).find((node) => node.getBoundingClientRect().bottom > centre)!;
    };
    // How far the content is drawn down, holding the reader's place, in px: what is carried.
    const carried = () => Number(/(-?[\d.]+)px$/.exec(content.style.translate)?.[1] ?? 0);
    let worst = 0;
    let past = 0;
    // About 55 steps reach the top; a list that never lets the reader get there fails here, not at the test's timeout.
    for (let step = 0; step < 150 && scroller.scrollTop > 0; step++) {
      const row = trackRows ? middle() : null;
      const before = row?.getBoundingClientRect().top;
      const top = scroller.scrollTop;
      // The list pays what it carries once the reader is within a quarter of the view of it, past the top.
      const within = top - 300 < carried() + scroller.clientHeight / 4;
      if (within && past === 0) past = carried();
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -300 }));
      scroller.scrollTop = within ? Math.max(0, Math.min(top - 300, carried() - 100)) : top - 300;
      const reader = top - scroller.scrollTop;
      // The next task runs after this frame paints, without waiting for a second frame on every step.
      await rafs(1);
      await new Promise<void>((resolve) => setTimeout(resolve));
      if (row && before !== undefined) worst = Math.max(worst, Math.abs(row.getBoundingClientRect().top - (before + reader)));
    }
    expect(scroller.scrollTop).toBe(0);
    return { scroller, content, clock, worst, past, items, root, style, rerender };
  }

  // At 80px the space is taller than the view, so the wheel's scroll is a view's height or more from where the anchors were taken.
  it.each([120, 80])("holds the reader's place for a message deleted above them in the frame the space above the first message goes, before the list's own scroll is reported, in a view of %ipx", async (height) => {
    // A short view, so the space is more than half of it.
    const { scroller, content, clock, items, root, style } = await wheelToTheTop({ height });
    await frame();
    const space = content.offsetTop;
    expect(space).toBeGreaterThan(60);
    // The wheel turns on, down past the space.
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 300 }));
    scroller.scrollTop = space + 100;
    await frame();
    await settle(scroller);
    // Rows above can come in shorter than the room kept for them, which the list draws as a translate and takes out of the scroll
    // position once the wheel rests. That can leave the reader in the space, which then rightly stays (#3881), so the wheel turns on
    // until they are past it with that taken out.
    const owed = () => Number(/(-?[\d.]+)px$/.exec(content.style.translate)?.[1] ?? 0);
    for (let turn = 0; turn < 5 && scroller.scrollTop - owed() < content.offsetTop + 100; turn++) {
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 300 }));
      scroller.scrollTop = content.offsetTop + 100 + owed();
      await frame();
      await settle(scroller);
    }
    expect(scroller.scrollTop - owed()).toBeGreaterThanOrEqual(content.offsetTop);
    const reading = firstVisible(scroller);
    // Each frame's state, so a failure names where the place went (scroll, space above, the reader's own top) rather than only how far.
    const trace: string[] = [];
    let tracing = true;
    const trail = () => {
      trace.push(`${Math.round(performance.now())}ms top=${scroller.scrollTop} space=${content.offsetTop} reader=${Math.round(reading.message.getBoundingClientRect().top)}`);
      if (tracing && trace.length < 60) requestAnimationFrame(trail);
    };
    requestAnimationFrame(trail);
    const gone = Number(reading.message.id.slice(1)) - 1;
    expect(document.getElementById(`m${gone}`)).not.toBeNull();
    // As the space goes, once the wheel rests, the message just above the reader is deleted, in the same task.
    let went = false;
    const deleted = new MutationObserver(() => {
      if (content.offsetTop !== 0) return;
      went = true;
      deleted.disconnect();
      flushSync(() => root.render(<Chat items={items.filter((item) => item.id !== gone)} springy={false} style={style} />));
    });
    deleted.observe(content, { attributes: true, attributeFilter: ["style"] });
    clock.now += 10_000;
    await expect.poll(() => went).toBe(true);
    await settle(scroller);
    expect(document.getElementById(`m${gone}`)).toBeNull();
    tracing = false;
    const drift = Math.abs(reading.message.getBoundingClientRect().top - reading.top);
    expect(drift, `reader started at ${reading.top}; space ${space}; frames: ${trace.join(" | ")}`).toBeLessThanOrEqual(1);
  });

  it("holds the reader's place at once when something above the view that is no message changes size, as an animation frame's callbacks read it (#702)", async () => {
    const items = conversation(60).map((item) => ({ ...item, tall: 100 }));
    const { scroller } = await render(<Chat items={items} springy={false} style={{ height: 400, width: 360 }} />);
    await scrollTo(scroller, 3000);
    const reading = firstVisible(scroller);
    const above = document.getElementById(`m${Number(reading.message.id.slice(1)) - 2}`)!;
    const placeholder = document.createElement("div");
    placeholder.style.height = "20px";
    above.append(placeholder);
    await settle(scroller);
    const read = new Promise<number>((resolve, reject) => {
      // A picture's placeholder gives way to the picture, in a task of its own; the frame's callbacks come before the resize observer.
      setTimeout(() => {
        const picture = document.createElement("div");
        picture.style.height = "140px";
        placeholder.replaceWith(picture);
        rafs(1, () => Math.abs(reading.message.getBoundingClientRect().top - reading.top)).then(resolve, reject);
      });
    });
    expect(await read).toBeLessThanOrEqual(1);
  });

  it("holds the reader's place once a row above the view grows with nothing in the list mutated at all, as a font load finishing would (#2863)", async () => {
    const items = conversation(60).map((item) => ({ ...item, tall: 100 }));
    const { scroller } = await render(<Chat items={items} springy={false} style={{ height: 400, width: 360 }} />);
    await scrollTo(scroller, 3000);
    const reading = firstVisible(scroller);
    const aboveId = `m${Number(reading.message.id.slice(1)) - 2}`;
    // A stylesheet alone grows one row above the view, as a font swap or an image settling its size would: nothing under
    // content is touched, so none of the list's own mutation observers see anything happen.
    const style = document.createElement("style");
    style.textContent = `#${aboveId} { min-height: 240px; }`;
    document.head.append(style);
    onTestFinished(() => style.remove());
    await expect.poll(() => Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(1);
  });

  it("reads a row's box again only once a resize observer reports it changed, leaving one beside it unresized at its cached size, over a scroll that shifts the window (#2863)", async () => {
    const { scroller } = await render(<Chat items={conversation(200)} />);
    await scrollTo(scroller, 1200);
    const untouched = messages(scroller)[Math.floor(messages(scroller).length / 2)]!;
    const real = Element.prototype.getBoundingClientRect;
    let reads = 0;
    const spy = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      // extentOf is the only call windowSync's row-by-row measurement makes; keepAnchor also reads boxes to find where the
      // reader is, for a wholly different reason, so only a read from extentOf's own stack counts here.
      if (this === untouched && new Error().stack?.includes("extentOf")) reads++;
      return real.call(this);
    });
    onTestFinished(() => spy.mockRestore());
    // A scroll that shifts the drawn window, as a long scroll through short rows does often, with nothing resized.
    await scrollTo(scroller, scroller.scrollTop + 160);
    expect(document.contains(untouched)).toBe(true);
    expect(reads).toBe(0);
  });

  it("stops watching a message's children for a resize once it is gone from a windowed conversation, so the observer holds no row it no longer draws (#2863)", async () => {
    const items = conversation(200);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await scrollTo(scroller, 0);
    const early = messages(scroller)[0]!;
    const slot = early.closest(`[data-ouro-message-list-slot]`)!;
    const children = [...slot.children];
    const real = ResizeObserver.prototype.unobserve;
    const unobserved: Element[] = [];
    const spy = vi.spyOn(ResizeObserver.prototype, "unobserve").mockImplementation(function (this: ResizeObserver, target: Element) {
      unobserved.push(target);
      return real.call(this, target);
    });
    onTestFinished(() => spy.mockRestore());
    // The message gone from the conversation (not merely windowed out) leaves the sync that follows nothing to watch it by.
    await rerender(<Chat items={items.slice(1)} />);
    expect(children.some((child) => unobserved.includes(child))).toBe(true);
  });

  /** Lets the wheel rest at the top, and waits until the list has taken it: the mark that held the scroll range while it turned goes. */
  async function restWheel(scroller: HTMLElement, clock: { now: number }) {
    const floor = scroller.querySelector<HTMLElement>("[data-ouro-message-list-floor]")!;
    expect(floor.getAttribute("data-ouro-message-list-floor")).toBe("held");
    // The wheel's scroll ends, as the browser says it does; the reader pushes the wheel up once more at the top, and lets it rest.
    scroller.dispatchEvent(new Event("scrollend"));
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 }));
    clock.now += 10_000;
    await expect.poll(() => floor.getAttribute("data-ouro-message-list-floor")).toBe("");
    await settle(scroller);
  }

  it("holds the reader's row to the pixel as a wheel takes them past the top before the shorter rows above were paid, keeping the rest as space above the first message", async () => {
    const { content, worst, past } = await wheelToTheTop({ trackRows: true });
    // The premise: what was carried as the reader came within reach of the top, which their step took them 100px past.
    expect(past).toBeGreaterThan(100);
    expect(document.getElementById("m0")).not.toBeNull();
    expect(worst).toBeLessThanOrEqual(1);
    // What the top stopped is space above the first message.
    expect(content.offsetTop).toBeGreaterThanOrEqual(100);
    // About 90 wheel steps of a frame each reach the top, about 9 s in WebKit on CI: past half the default 15 s.
  }, 30_000);

  /**
   * A wheel takes the reader from the end to the top, past rows already measured, 300px a step. With `late`, the list hears of that
   * step's scroll only with the next one's, as when a loaded machine is slow to report it.
   */
  async function wheelPastMeasured(late = -1) {
    // Older rows far shorter than the estimate the newest set, as in wheelToTheTop, fewer of them.
    const items = conversation(60).map((item) => ({ ...item, tall: item.id >= 40 ? 160 : 20 }));
    const { scroller } = await render(<Chat items={items} springy={false} />);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    // Every row measured first, by the scrollbar up to the top, and back to the end.
    while (scroller.scrollTop > 0) await scrollTo(scroller, scroller.scrollTop - 300);
    await scrollTo(scroller, scroller.scrollHeight);
    // The wheel never rests: the clock stands still. It stands at the present, not ahead of it, as rows waiting to draw past the
    // view's edges wait for a frame later than the clock's time: ahead of every frame, they would never draw (#5482).
    const present = performance.now();
    vi.spyOn(performance, "now").mockImplementation(() => present);
    let step = 0;
    let heldBack = 0;
    const holdBack = (event: Event) => {
      if (step !== late) return;
      event.stopImmediatePropagation();
      heldBack++;
    };
    window.addEventListener("scroll", holdBack, true);
    onTestFinished(() => window.removeEventListener("scroll", holdBack, true));
    let worst = 0;
    let seen = "";
    for (; step < 150 && scroller.scrollTop > 0; step++) {
      const row = firstVisible(scroller).message;
      const before = row.getBoundingClientRect().top;
      const top = scroller.scrollTop;
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -300 }));
      scroller.scrollTop = top - 300;
      const reader = top - scroller.scrollTop;
      await frame();
      // However late the browser sends the scroll event, the late step ends only once it was held back.
      if (step === late) await expect.poll(() => heldBack).toBeGreaterThan(0);
      const at = `step ${step}: ${row.id}, top before ${before}, moved ${reader}, scrollTop ${scroller.scrollTop}, scrollHeight ${scroller.scrollHeight}`;
      // A row gone from the page has no place: its box reads as 0, which looks like a jump.
      expect(row.isConnected, `the reader's row left the page, ${at}`).toBe(true);
      const off = Math.abs(row.getBoundingClientRect().top - (before + reader));
      if (off > worst) {
        worst = off;
        seen = at;
      }
    }
    expect(scroller.scrollTop).toBe(0);
    expect(worst, seen).toBeLessThanOrEqual(1);
    // Nothing was carried to the top, so nothing is kept above the first message.
    expect(content.offsetTop).toBe(0);
  }

  it("holds the reader's row to the pixel and keeps no space above the first message as a wheel takes them to the top past rows already measured", async () => {
    await wheelPastMeasured();
  });

  // With the clock ahead of every frame, and rows of these heights, the row that step 4 brings into view was still waiting to draw. The
  // list then took the row below it out of the page, which read as a 584px jump though no row on screen had moved.
  it("holds the reader's row to the pixel past rows already measured when the list hears of one step of the wheel a step late (#5482)", async () => {
    await wheelPastMeasured(4);
  });

  it("leaves a pixel carried near the top for the rest while the wheel's own scroll goes on, as writing it would stop that scroll short", async () => {
    const items = (first: number) => conversation(30).map((item) => ({ ...item, tall: item.id === 0 ? first : 150 }));
    const { scroller, rerender } = await render(<Chat items={items(150)} springy={false} windowing={false} />);
    await scrollTo(scroller, 80);
    const clock = { now: 1_000_000 };
    vi.spyOn(performance, "now").mockImplementation(() => clock.now);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    // The wheel turns up, and the browser scrolls for it: the wheel's own scroll goes on, near the top.
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    scroller.scrollTop = 60;
    await frame();
    const reading = firstVisible(scroller);
    // The first message, above the reader, comes in a pixel taller, as a row drawn rounds.
    await rerender(<Chat items={items(151)} springy={false} windowing={false} />);
    // Held by drawing, the scroll position unwritten.
    expect(scroller.scrollTop).toBe(60);
    expect(content.style.translate).not.toBe("");
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(1);
    // Once the scroll has ended and the wheel rests, it is paid.
    scroller.dispatchEvent(new Event("scrollend"));
    clock.now += 10_000;
    await expect.poll(() => content.style.translate).toBe("");
    expect(scroller.scrollTop).toBe(61);
  });

  it("keeps the space above the first message while the wheel turns, and lets it go without moving anything once the reader is past it and the wheel rests", async () => {
    const { scroller, content, clock } = await wheelToTheTop();
    await frame();
    const space = content.offsetTop;
    expect(space).toBeGreaterThan(1);
    // The wheel turns on, down past the space: the space stays, as writing the scroll position would end the wheel's scroll.
    const reading = firstVisible(scroller);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 300 }));
    scroller.scrollTop = space + 200;
    const scrolled = scroller.scrollTop;
    await frame();
    expect(content.offsetTop).toBe(space);
    expect(Math.abs(reading.message.getBoundingClientRect().top - (reading.top - scrolled))).toBeLessThanOrEqual(1);
    // Once it rests, the space goes, and the scroll position with it: nothing on screen moves.
    const resting = firstVisible(scroller);
    clock.now += 10_000;
    await expect.poll(() => content.offsetTop).toBe(0);
    await settle(scroller);
    expect(Math.abs(resting.message.getBoundingClientRect().top - resting.top)).toBeLessThanOrEqual(1);
  });

  it("lets the space above the first message go once the wheel rests at the top, with no need to scroll past it, so the first message sits right under the list's padding (#3733)", async () => {
    const { scroller, content, clock } = await wheelToTheTop();
    await frame();
    const space = content.offsetTop;
    expect(space).toBeGreaterThan(1);
    await restWheel(scroller, clock);
    // At the top, nothing on screen needs holding: the step that reached it replaced the view, so the space goes at once.
    expect(scroller.scrollTop).toBe(0);
    expect(content.offsetTop).toBe(0);
  });

  it("lets the space above the first message and the held scroll range go once a wheel that stopped at the top rests, with no further turn of the wheel", async () => {
    const { scroller, content, clock } = await wheelToTheTop();
    await frame();
    expect(content.offsetTop).toBeGreaterThan(1);
    const floor = scroller.querySelector<HTMLElement>("[data-ouro-message-list-floor]")!;
    expect(floor.getAttribute("data-ouro-message-list-floor")).toBe("held");
    // The step that reached the top was the wheel's last: its scroll ends, as the browser says, and nothing more comes from the reader.
    scroller.dispatchEvent(new Event("scrollend"));
    clock.now += 10_000;
    await expect.poll(() => content.offsetTop).toBe(0);
    await expect.poll(() => floor.getAttribute("data-ouro-message-list-floor")).toBe("");
    expect(scroller.scrollTop).toBe(0);
    // At rest, the list asks for no more frames: a rest armed again once the wheel has rested would pay nothing, frame after frame.
    const asked = vi.spyOn(window, "requestAnimationFrame");
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(asked).not.toHaveBeenCalled();
  });

  it("does not start another frame when scrollend reaches a wheel that already rested at the top", async () => {
    const { scroller, content, clock } = await wheelToTheTop();
    await frame();
    const floor = scroller.querySelector<HTMLElement>("[data-ouro-message-list-floor]")!;
    expect(content.offsetTop).toBeGreaterThan(1);
    expect(floor.getAttribute("data-ouro-message-list-floor")).toBe("held");
    clock.now += 10_000;
    await expect.poll(() => content.offsetTop).toBe(0);
    await expect.poll(() => floor.getAttribute("data-ouro-message-list-floor")).toBe("");

    // The wheel timer got there first. Run the later scrollend timer without giving it another wheel turn.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      scroller.dispatchEvent(new Event("scrollend"));
      // The event itself draws the scroll thumb. Only its delayed timer must leave the list idle.
      const asked = vi.spyOn(window, "requestAnimationFrame");
      vi.advanceTimersByTime(400);
      expect(asked).not.toHaveBeenCalled();
      expect(scroller.scrollTop).toBe(0);
      expect(content.offsetTop).toBe(0);
      expect(floor.getAttribute("data-ouro-message-list-floor")).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  /**
   * A header over twelve messages, each drawn in a box of its own while it is the first, as an app that draws the conversation's
   * first message with what goes above it: one no longer first is drawn anew, bare. `older` messages go in before the first.
   */
  function UnderHeader({ header, older = 0 }: { header: number; older?: number }) {
    const items = [...conversation(older, -older), ...conversation(12)];
    return (
      <MessageList label="Conversation" style={{ height: 400, width: 360 }} springy={false} windowing={false}>
        <div style={{ height: header }} />
        {items.map((item, index) => {
          const message = (
            <Message key={item.id} id={`m${item.id}`} role="user" name="Ana">
              <div style={{ height: 150 }} />
            </Message>
          );
          return index === 0 ? <div key={item.id}>{message}</div> : message;
        })}
      </MessageList>
    );
  }

  /**
   * The first message 350px down the view, the only one whose top is in it; the header above shrinks from 600px to 20px while the
   * wheel turns, by more than the scroll position can take, so what the top stops is space above the first message, and the
   * first message is all it leaves in view.
   */
  async function spaceOverFirst() {
    const { scroller, rerender } = await render(<UnderHeader header={600} />);
    const first = document.getElementById("m0")!;
    await scrollTo(scroller, scroller.scrollTop + first.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 350);
    const clock = { now: 1_000_000 };
    vi.spyOn(performance, "now").mockImplementation(() => clock.now);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    await rerender(<UnderHeader header={20} />);
    expect(scroller.scrollTop).toBe(0);
    expect(Math.abs(first.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 350)).toBeLessThanOrEqual(1);
    expect(content.offsetTop).toBeGreaterThan(200);
    expect(document.getElementById("m1")!.getBoundingClientRect().top).toBeGreaterThanOrEqual(scroller.getBoundingClientRect().bottom);
    return { scroller, content, clock, rerender };
  }

  it("keeps the space above the first message at the top while a slow wheel is still turning, and lets it go once its turn window ends", async () => {
    const { scroller, content, clock } = await spaceOverFirst();
    const space = content.offsetTop;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    // A slow frame mid-burst: 120 ms between wheel events gives a 240 ms turning window (> WHEEL_REST = 80 ms).
    clock.now += 120;
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 }));
    scroller.dispatchEvent(new Event("scrollend"));
    // 105 ms later, endSoon's 80 ms timer has fired while turning() is still true: top slack stays held.
    clock.now += 105;
    vi.advanceTimersByTime(105);
    await frame();
    expect(content.offsetTop).toBe(space);
    // Once past twice the wheel gap (turning() becomes false), rest() releases the top slack cleanly.
    clock.now += 200;
    await expect
      .poll(() => {
        vi.advanceTimersByTime(100);
        return content.offsetTop;
      })
      .toBe(0);
    expect(scroller.scrollTop).toBe(0);
  });

  it("holds the reader's place by the messages the view shows once the space at the top goes, when older messages go in above and the first is drawn anew", async () => {
    const { scroller, content, clock, rerender } = await spaceOverFirst();
    await restWheel(scroller, clock);
    expect(content.offsetTop).toBe(0);
    const reading = document.getElementById("m1")!;
    const top = reading.getBoundingClientRect().top;
    expect(top).toBeLessThan(scroller.getBoundingClientRect().bottom);
    await rerender(<UnderHeader header={20} older={3} />);
    expect(document.getElementById("m-3")).not.toBeNull();
    expect(document.getElementById("m1")).toBe(reading);
    expect(Math.abs(reading.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  });

  /**
   * Twenty messages, drawn whole, the reader 60px down: the first, partly above the view, shrinks while the wheel turns, more than
   * the scroll position can take, so what the top stops is space above the first message. The wheel has not rested.
   */
  async function spaceAboveWhole() {
    const items = (first: number, changed?: number, tall = 150) => conversation(20).map((item) => ({ ...item, tall: item.id === 0 ? first : item.id === changed ? tall : 150 }));
    const { scroller, rerender } = await render(<Chat items={items(150)} springy={false} />);
    await scrollTo(scroller, 60);
    const clock = { now: 1_000_000 };
    vi.spyOn(performance, "now").mockImplementation(() => clock.now);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const reading = firstVisible(scroller);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    await rerender(<Chat items={items(20)} springy={false} />);
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(1);
    const space = content.offsetTop;
    expect(space).toBeGreaterThan(1);
    return { scroller, content, clock, space, rerender, change: (changed: number, tall: number) => rerender(<Chat items={items(20, changed, tall)} springy={false} />) };
  }

  it("lets the space above the first message go at the end, following it, once the wheel that took the reader there rests", async () => {
    const { scroller, content, clock, rerender } = await spaceAboveWhole();
    // The wheel rests at the top, so the hold on the range goes, and turns again, down to the end.
    await restWheel(scroller, clock);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 300 }));
    scroller.scrollTop = scroller.scrollHeight;
    await frame();
    // The wheel's scroll ends at the end, and the wheel rests.
    scroller.dispatchEvent(new Event("scrollend"));
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 100 }));
    clock.now += 10_000;
    await expect.poll(() => content.offsetTop).toBe(0);
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    // In one task, the last message shrinks, something reads the layout, and it grows back, as a placeholder swapped for its
    // picture: the hold on the range, which came up with the content, keeps the list at its end.
    const picture = document.getElementById("m19")!.querySelector<HTMLElement>('div[style*="height: 150px"]')!;
    picture.style.height = "0px";
    void scroller.scrollHeight;
    picture.style.height = "150px";
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    // The next message is followed.
    await rerender(<Chat items={[...conversation(20).map((item) => ({ ...item, tall: item.id === 0 ? 20 : 150 })), { id: 20, text: "Message 20" }]} springy={false} />);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(document.getElementById("m20")!.getBoundingClientRect().bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().bottom);
  });

  it("drops the space above the first message as another conversation opens, which opens at its end, following it", async () => {
    const { scroller, content, rerender } = await spaceAboveWhole();
    await rerender(<Chat conversation="b" items={conversation(20, 100).map((item) => ({ ...item, tall: 150 }))} springy={false} />);
    expect(content.offsetTop).toBe(0);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
  });

  it("resets following the end, the room for older history and a carried translate when another conversation opens, as a fresh list would", async () => {
    const { scroller, rerender } = await render(<Chat conversation="a" items={conversation(500)} hasOlder />);
    await scrollTo(scroller, 3000);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const reading = firstVisible(scroller);
    const above = Number(reading.message.id.slice(1)) - 1;
    // The reader's clock, so the wheel still turns when the list opens: what it carries is not yet written to the scroll position.
    const now = 1_000_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    await rerender(
      <Chat conversation="a" hasOlder items={conversation(500).map((item) => (item.id === above ? { ...item, text: item.text + " more words".repeat(120) } : item))} />,
    );
    expect(content.style.translate).not.toBe("");
    expect(scroller.querySelector("[data-ouro-message-list-older-room]")).not.toBeNull();
    await rerender(<Chat conversation="b" items={conversation(300, 1000)} />);
    expect(content.style.translate).toBe("");
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    await expect.poll(() => scroller.querySelector("[data-ouro-message-list-older-room]")).toBeNull();
    expect(inView(scroller, "m1299")).toBe(true);
  });

  it("holds the reader's place as a message above them grows, after the space above the first message went and they scrolled on, in a conversation drawn whole", async () => {
    const { scroller, content, clock, space, change } = await spaceAboveWhole();
    await restWheel(scroller, clock);
    await scrollTo(scroller, space + 100);
    expect(content.offsetTop).toBe(0);
    // On, a screen and more at a time, with the scrollbar.
    await scrollTo(scroller, scroller.scrollTop + 500);
    await scrollTo(scroller, scroller.scrollTop + 500);
    const now = firstVisible(scroller);
    await change(Number(now.message.id.slice(1)) - 1, 400);
    expect(Math.abs(now.message.getBoundingClientRect().top - now.top)).toBeLessThanOrEqual(1);
  });

  it("keeps the scroll range to the content's end, below the space above the first message, while the wheel turns, so a row above that comes in shorter never pulls the scroll position", async () => {
    const { scroller, content, clock, space, change } = await spaceAboveWhole();
    // The reader scrolls partway into the space, short of its very top: letting it go there would move what they can see.
    await scrollTo(scroller, Math.floor(space / 2));
    // The wheel rests, so the hold on the range goes, and turns again.
    await restWheel(scroller, clock);
    expect(content.offsetTop).toBe(space);
    // Down to the end and 20px back up, without resting: the space stays.
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 300 }));
    scroller.scrollTop = scroller.scrollHeight;
    await frame();
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -20 }));
    scroller.scrollTop -= 20;
    await frame();
    const at = scroller.scrollTop;
    const reading = firstVisible(scroller);
    let pulled = 0;
    scroller.addEventListener("scroll", () => pulled++);
    // A row above comes in shorter by less than the space: without the space, the hold on the range would not reach the end.
    const shrink = Math.min(39, space - 1);
    await change(Number(reading.message.id.slice(1)) - 2, 150 - shrink);
    await frame();
    expect(pulled).toBe(0);
    expect(scroller.scrollTop).toBe(at);
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(ROUNDING);
  });

  it("keeps a conversation of 20 messages whole, and windows it once it grows past 20, leaving the view where it is", async () => {
    const { scroller, rerender } = await render(<Chat items={conversation(20, 80, true)} />);
    expect(messages(scroller)).toHaveLength(20);
    expect(scroller.querySelector("[data-ouro-message-list-space]")).toBeNull();
    await scrollTo(scroller, 600);
    const reading = firstVisible(scroller);
    // Older history loads above, and the list grows long: the reader's message stays where it was.
    await rerender(<Chat items={conversation(100, 0, true)} />);
    expect(reading.message.isConnected).toBe(true);
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(1);
    expect(messages(scroller).length).toBeLessThan(100);
    expect(scroller.querySelector("[data-ouro-message-list-space]")).not.toBeNull();
    // A conversation of 60 that comes at once, as an app's cached newest page does, draws only what is near the view.
    const page = await render(<Chat items={conversation(60, 0, true)} />);
    expect(messages(page.scroller).length).toBeLessThan(40);
  });

  it("keeps the reader's place far up a list that grows long, though code scrolled it there before the browser reported the scroll", async () => {
    // A short conversation, then a long one, which opens at its newest, not at the rows the short one drew whole; then another,
    // short one, which draws whole.
    const { scroller, root, rerender } = await render(<Chat items={conversation(20, 2000)} />);
    const drawnIds: number[] = [];
    const watch = new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) if (node instanceof HTMLElement) for (const message of node.querySelectorAll<HTMLElement>('[data-ouro="message"]')) drawnIds.push(Number(message.id.slice(1)));
    });
    watch.observe(scroller, { childList: true, subtree: true });
    await act(async () => void flushSync(() => root.render(<Chat items={conversation(300, 1000)} />)));
    watch.disconnect();
    expect(drawnIds.length).toBeGreaterThan(0);
    expect(drawnIds.every((id) => id >= 1250)).toBe(true);
    await settle(scroller);
    const items = Array.from({ length: 20 }, (_, id) => ({ id, text: `Message ${id}`, tall: 200 }));
    await rerender(<Chat items={items} />);
    expect(messages(scroller)).toHaveLength(20);
    let reading = firstVisible(scroller);
    await act(async () => {
      // Far above what a first draw from the end reaches, and another's message arrives before the scroll event: the
      // reader's own instead follows to the end, which is not this test's race to cover.
      scroller.scrollTop -= 3000;
      reading = firstVisible(scroller);
      flushSync(() => root.render(<Chat items={[...items, { id: 21, text: "A new reply." }]} />));
    });
    await settle(scroller);
    expect(reading.message.isConnected).toBe(true);
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(ROUNDING);
  });

  it("keeps every message in the page with windowing={false}", async () => {
    const items = conversation(200, 0, true);
    const { scroller, rerender } = await render(<Chat items={items} windowing={false} />);
    expect(messages(scroller)).toHaveLength(200);
    expect(scroller.querySelector("[data-ouro-message-list-space]")).toBeNull();
    expect(document.getElementById("m0")!.getAttribute("aria-posinset")).toBe("1");
    // Turned on and off again, the view stays where it is.
    await scrollTo(scroller, 3000);
    const reading = firstVisible(scroller);
    await rerender(<Chat items={items} />);
    expect(messages(scroller).length).toBeLessThan(60);
    await rerender(<Chat items={items} windowing={false} />);
    expect(messages(scroller)).toHaveLength(200);
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(1);
  });

  it("draws the messages a scroll reaches, in order, and drops the ones it leaves", async () => {
    // With a child that draws nothing among them, as a typing indicator does while no one types.
    function Typing() {
      return null;
    }
    const { scroller } = await render(<Chat items={conversation(1000, 0, true)} before={(id) => (id === 500 ? <Typing key="typing" /> : null)} />);
    await scrollTo(scroller, scroller.scrollHeight / 2);
    const drawn = ids(scroller).filter((id) => id !== 999);
    expect(drawn).toEqual(drawn.map((_, index) => drawn[0]! + index));
    expect(drawn.length).toBeLessThan(60);
    // What is drawn reaches past the view both ways, and every message the view shows is drawn.
    const view = scroller.getBoundingClientRect();
    const first = document.getElementById(`m${drawn[0]}`)!.getBoundingClientRect();
    const last = document.getElementById(`m${drawn.at(-1)}`)!.getBoundingClientRect();
    expect(first.top).toBeLessThan(view.top - 400);
    expect(last.bottom).toBeGreaterThan(view.bottom + 400);
    // The band, and what is still drawn of the one before it within twice that: the first drawn ends past 1600px above the view,
    // the next one down would start 800px or more below it (each message 16px after the last), and the last starts within 1600px.
    expect(first.bottom).toBeGreaterThan(view.top - 1600);
    expect(last.bottom + 16).toBeGreaterThanOrEqual(view.bottom + 800 - 1);
    expect(last.top).toBeLessThan(view.bottom + 1600);
    // The newest stays drawn, for what arrives next.
    expect(document.getElementById("m999")).not.toBeNull();
    // Far up, the first messages draw, and those the scroll left go.
    await scrollTo(scroller, 0);
    expect(ids(scroller)[0]).toBe(0);
    expect(ids(scroller)).not.toContain(drawn[0]);
  });

  it("keeps a message drawn while code brings the messages after it into view, until it is twice the overscan from the view", async () => {
    const { scroller } = await render(<Chat items={conversation(1000, 0, true)} />);
    await scrollTo(scroller, scroller.scrollHeight / 2);
    const keep = 2 * Math.max(800, scroller.clientHeight);
    // The list places messages by their slots, each with the gap before it: the edge is good to a gap.
    const slack = 16;
    // The first message drawn while the reader goes down, then the last while they go up (not the newest, which always draws).
    const newest = messages(scroller).at(-1)!;
    for (const down of [true, false]) {
      const edge = down ? messages(scroller)[0]! : messages(scroller).filter((message) => message !== newest).at(-1)!;
      // How far the message is past the view's edge on its side.
      const past = () => {
        const view = scroller.getBoundingClientRect();
        const box = edge.getBoundingClientRect();
        return down ? view.top - box.bottom : box.top - view.bottom;
      };
      // Most of the way in one move the band still overlaps, then a step at a time, as a scan measuring each message does.
      await scrollTo(scroller, scroller.scrollTop + (down ? 1 : -1) * (keep - past() - 120));
      let distance = past();
      expect(distance).toBeGreaterThan(keep / 2);
      for (let step = 0; edge.isConnected; step++) {
        expect(step).toBeLessThan(40);
        expect(distance).toBeLessThan(keep + slack);
        const before = scroller.scrollTop;
        await scrollTo(scroller, before + (down ? 10 : -10));
        distance = edge.isConnected ? past() : distance + Math.abs(scroller.scrollTop - before);
      }
      // It goes once it is twice the overscan away, not before.
      expect(distance).toBeGreaterThan(keep - slack);
    }
  });

  it.each([
    ["from the moment the list opens", codeScrollTo],
    ["once the reader has dragged the scrollbar and let go", scrollTo],
  ])("keeps every message drawn while code brings one after another into view, %s, and lets the far ones go at the reader's next scroll", async (_, first) => {
    const { scroller } = await render(<Chat items={conversation(1000, 0, true)} />);
    await first(scroller, scroller.scrollHeight / 2);
    // Code moves the list up a long way, drawing more above, then walks down through the messages drawn, as a contrast
    // check measuring each does (not on to the newest, which always draws, far below them).
    await codeScrollTo(scroller, scroller.scrollTop - 1200);
    const walked = messages(scroller).slice(0, -1);
    for (const message of walked) {
      await act(async () => message.scrollIntoView({ block: "nearest", behavior: "instant" }));
      await settle(scroller);
    }
    expect(walked.filter((message) => !message.isConnected).map((message) => message.id)).toEqual([]);
    // The reader's own scroll lets the ones far from the view go.
    await scrollTo(scroller, scroller.scrollTop + 10);
    expect(walked[0]!.isConnected).toBe(false);
  });

  for (const { by, app } of [
    { by: "the list", app: false },
    { by: "the app's code", app: true },
  ]) {
    it(`keeps no more messages drawn than the reader's scroll would, while ${by} keeps a live conversation at its end through 200 new messages`, async () => {
      let items = conversation(100, 0, true);
      const { scroller, root } = await render(<Chat items={items} />);
      let most = 0;
      // One act() around the loop: flushSync still runs the layout effects that sync the window on every append, so
      // the count read each time reflects it, and the per-append act() overhead drops out.
      await act(() => {
        for (let next = 100; next < 300; next++) {
          items = [...items, { id: next, text: `Message ${next}${" and more".repeat(next % 7)}` }];
          flushSync(() => root.render(<Chat items={items} />));
          // A chat that sticks to the bottom itself, on top of the list's own following.
          if (app) scroller.scrollTop = scroller.scrollHeight;
          most = Math.max(most, messages(scroller).length);
        }
      });
      await settle(scroller);
      expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
      expect(most).toBeLessThan(40);
    });
  }

  it("lets the far messages go while the reader holds the scrollbar, through pauses in the drag", async () => {
    const { scroller } = await render(<Chat items={conversation(1000, 0, true)} />);
    const start = messages(scroller).filter((message) => message.id !== "m999");
    await act(async () => void scroller.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
    // Up in steps, each one ended before the next, as a drag that stops and goes on does.
    for (let step = 0; step < 8; step++) await codeScrollTo(scroller, scroller.scrollTop - 400);
    // The drag ends as the browser takes the pointer (a cancel), and code's scrolls after it keep what is drawn again.
    await act(async () => void document.dispatchEvent(new PointerEvent("pointercancel", { pointerType: "mouse" })));
    expect(start.filter((message) => message.isConnected)).toEqual([]);
    const drawn = messages(scroller)[0]!;
    for (let step = 0; step < 4; step++) await codeScrollTo(scroller, scroller.scrollTop + 500);
    expect(drawn.isConnected).toBe(true);
  });

  it("lets the far messages go as the reader turns the wheel up through them", async () => {
    const { scroller } = await render(<Chat items={conversation(1000, 0, true)} />);
    const start = messages(scroller).filter((message) => message.id !== "m999");
    let now = 1_000_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    for (let step = 0; step < 8; step++) {
      const scrolled = new Promise<void>((resolve) => scroller.addEventListener("scroll", () => resolve(), { once: true }));
      await act(async () => {
        scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -400 }));
        scroller.scrollTop -= 400;
        await scrolled;
      });
      now += 400;
      await settle(scroller);
    }
    await expect.poll(() => start.filter((message) => message.isConnected)).toEqual([]);
  });

  it("draws only the window around a far message that code jumps to, and none of the messages between", async () => {
    const { scroller } = await render(<Chat items={conversation(1000, 0, true)} />);
    // A jump past the messages drawn, up or back down, though nearer than code's keep distance, lets them go too.
    const near = messages(scroller).map((message) => message.id);
    await codeScrollTo(scroller, scroller.scrollTop - 4000);
    expect(messages(scroller).filter((message) => near.includes(message.id) && message.id !== "m999")).toEqual([]);
    const above = messages(scroller).filter((message) => message.id !== "m999");
    await codeScrollTo(scroller, scroller.scrollTop + 3000);
    expect(above.filter((message) => message.isConnected)).toEqual([]);
    const before = messages(scroller).map((message) => message.id);
    await codeScrollTo(scroller, 0);
    const drawn = messages(scroller).map((message) => Number(message.id.slice(1)));
    // The start of the conversation, and the newest message, which always draws; nothing from where the list was.
    expect(drawn.filter((id) => id >= 100 && id !== 999)).toEqual([]);
    expect(before.some((id) => drawn.includes(Number(id.slice(1))) && id !== "m999")).toBe(false);
  });

  it("keeps the reader's place while messages above are measured, scrolling up through them", async () => {
    const { scroller } = await render(<Chat items={conversation(1000, 0, true)} />);
    // Up a screen at a time: each step draws messages the list had only estimated, above the reader.
    for (let step = 0; step < 6; step++) {
      const top = scroller.scrollTop;
      await act(async () => void (scroller.scrollTop = top - 380));
      const reading = firstVisible(scroller);
      await settle(scroller);
      expect(reading.message.isConnected).toBe(true);
      expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(1);
    }
  });

  it("keeps the reader's place when a page of older messages loads above, putting it in at once", async () => {
    let items = conversation(500, 0, true);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await scrollTo(scroller, 400);
    const reading = firstVisible(scroller);
    let moved = 0;
    let watching = true;
    const watch = () => {
      moved = Math.max(moved, Math.abs(reading.message.getBoundingClientRect().top - reading.top));
      if (watching) requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
    for (let page = 1; page <= 3; page++) {
      items = [...conversation(100, -100 * page, true), ...items];
      await rerender(<Chat items={items} />);
    }
    watching = false;
    // Held in every frame, to within WebKit's whole-pixel scrolling of space whose height has fractions.
    expect(moved).toBeLessThanOrEqual(ROUNDING);
    // Put in at once, as space: a page draws no more messages than the view needs.
    expect(messages(scroller).length).toBeLessThan(60);
    expect(document.getElementById("m-300")).toBeNull();
  });

  it("commits once in the task a page of older messages lands in, holding the reader's row, and draws the page's rows the overscan reaches in later frames, a chunk at most a frame", async () => {
    let commits = 0;
    const list = (from: number, count: number) => (
      <Profiler id="list" onRender={() => void commits++}>
        <ShortRows ids={span(from, count)} />
      </Profiler>
    );
    const { root, scroller } = await render(list(0, 200));
    await scrollTo(scroller, 0);
    const reading = firstVisible(scroller);
    const older = () => ids(scroller).filter((id) => id < 0);
    let moved = 0;
    const watch = () => (moved = Math.max(moved, Math.abs(reading.message.getBoundingClientRect().top - reading.top)));
    // The older rows drawn by the end of each frame, from the end of the task the page lands in, and whether each frame's are
    // those nearest the reader.
    const drawnByFrame: number[] = [];
    let nearestFirst = true;
    let watching = true;
    const tick = () => {
      watch();
      const drawn = older();
      drawnByFrame.push(drawn.length);
      nearestFirst &&= drawn.every((id, at) => id === at - drawn.length);
      if (watching) requestAnimationFrame(tick);
    };
    commits = 0;
    let landing = { commits: 0, older: -1 };
    await landInATask(
      () => flushSync(() => root.render(list(-200, 400))),
      () => {
        landing = { commits, older: older().length };
        watch();
        requestAnimationFrame(tick);
      },
    );
    // Two frames can show the same rows while the last older-page slice still waits for its task.
    await expect.poll(() => scroller.hasAttribute("data-ouro-message-list-drawing")).toBe(false);
    await settle(scroller);
    watching = false;
    watch();
    expect(landing).toEqual({ commits: 1, older: 0 });
    // Every row of the page the overscan reaches is drawn in the end, more than a chunk of them, in frames after the one it landed in.
    expectBand(scroller, [199]);
    expect(older().length).toBeGreaterThan(OLDER_CHUNK);
    const added = drawnByFrame.map((count, frame) => count - (drawnByFrame[frame - 1] ?? 0));
    expect(Math.max(...added)).toBeLessThanOrEqual(OLDER_CHUNK);
    expect(nearestFirst).toBe(true);
    expect(moved).toBeLessThanOrEqual(1);
  });

  it("does not read the older-row clock while opening a conversation", () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const now = performance.now.bind(performance);
    const reads: string[] = [];
    const clock = vi.spyOn(performance, "now").mockImplementation(() => {
      const stack = new Error().stack;
      if (stack === undefined) throw new Error("The browser must expose a stack to check MessageList's own clock reads");
      const callers = stack.split("\n").slice(0, 4);
      if (callers.some((line) => /\/message-list\.tsx[?:#]/.test(line))) reads.push(callers.join("\n"));
      return now();
    });
    try {
      flushSync(() => root.render(<ShortRows ids={span(0, 200)} />));
      expect(reads).toEqual([]);
    } finally {
      clock.mockRestore();
    }
  });

  it("yields a frame and a task before each chunk of older rows enters a drawn window", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 200)} />);
    await scrollTo(scroller, 0);
    const older = () => ids(scroller).filter((id) => id < 0).length;
    const frames = holdFrames();
    await landInATask(
      () => flushSync(() => root.render(<ShortRows ids={span(-200, 400)} />)),
      () => {},
    );
    expect(older()).toBe(0);
    for (let chunk = 0; chunk < 2; chunk++) {
      const before = older();
      flushSync(() => {
        frames.step();
        frames.step();
      });
      expect(older()).toBe(before);
      await expect.poll(older).toBeGreaterThan(before);
      expect(older() - before).toBeLessThanOrEqual(OLDER_CHUNK);
    }
    frames.release();
    await settle(scroller);
    expectBand(scroller, [199]);
  });

  it("yields older rows with time dividers until after a frame and a task", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 200)} timed />);
    await scrollTo(scroller, 0);
    const older = () => messages(scroller).filter((message) => Number(message.id.slice(1)) < 0);
    const frames = holdFrames();
    await landInATask(
      () => flushSync(() => root.render(<ShortRows ids={span(-200, 400)} timed />)),
      () => {},
    );
    expect(older()).toHaveLength(0);
    flushSync(() => {
      frames.step();
      frames.step();
    });
    expect(older()).toHaveLength(0);
    await expect.poll(() => older().length).toBeGreaterThan(0);
    expect(older().length).toBeLessThanOrEqual(OLDER_CHUNK);
    for (const message of older()) expect(message.previousElementSibling?.getAttribute("data-slot")).toBe("message-list-divider");
    frames.release();
    await settle(scroller);
  });

  it("keeps one older-row task when the window syncs repeatedly before its frame", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 200)} />);
    await scrollTo(scroller, 0);
    const frames = holdFrames();
    await landInATask(
      () => flushSync(() => root.render(<ShortRows ids={span(-200, 400)} />)),
      () => {},
    );
    const scheduled = vi.spyOn(window, "setTimeout");
    flushSync(() => {
      scroller.dispatchEvent(new Event("scroll"));
      scroller.dispatchEvent(new Event("scroll"));
      scheduled.mockClear();
      frames.step();
    });
    expect(scheduled).toHaveBeenCalledTimes(1);
    scheduled.mockRestore();
    frames.release();
    await settle(scroller);
  });

  it("keeps one older-row frame when a different band commits before it runs", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 200)} />);
    await scrollTo(scroller, 0);
    const frames = holdFrames();
    await landInATask(
      () => flushSync(() => root.render(<ShortRows ids={span(-200, 400)} />)),
      () => {},
    );
    const before = ids(scroller);
    const scheduled = vi.spyOn(window, "setTimeout");
    flushSync(() => {
      scroller.scrollTop -= 200;
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(ids(scroller)).not.toEqual(before);
    scheduled.mockClear();
    flushSync(() => frames.step());
    expect(scheduled).toHaveBeenCalledTimes(1);
    scheduled.mockRestore();
    frames.release();
    await settle(scroller);
  });

  it("does not request another older-row frame before the current chunk commits", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 200)} />);
    await scrollTo(scroller, 0);
    const frames = holdFrames();
    await landInATask(
      () => flushSync(() => root.render(<ShortRows ids={span(-200, 400)} />)),
      () => {},
    );
    const tasks: Array<() => void> = [];
    const timeout = globalThis.setTimeout.bind(globalThis);
    const handles: Array<ReturnType<typeof setTimeout>> = [];
    onTestFinished(() => handles.forEach((handle) => clearTimeout(handle)));
    const scheduled = vi.spyOn(window, "setTimeout").mockImplementation((handler, delay) => {
      if (delay === undefined) {
        tasks.push(() => handler());
        const handle = timeout(() => {}, 60_000);
        handles.push(handle);
        return handle;
      }
      return timeout(handler, delay);
    });
    const request = window.requestAnimationFrame;
    let asked = 0;
    window.requestAnimationFrame = (callback) => {
      // Only the list's own: the scroll thumbs beside it ask for frames of theirs as it scrolls.
      if (!new Error().stack?.includes("scroll-thumb")) asked++;
      return request(callback);
    };
    try {
      flushSync(() => {
        frames.step();
        expect(tasks).toHaveLength(1);
        asked = 0;
        tasks.shift()!();
        scroller.dispatchEvent(new Event("scroll"));
        expect(asked).toBe(0);
      });
    } finally {
      window.requestAnimationFrame = request;
      scheduled.mockRestore();
      frames.release();
    }
    await settle(scroller);
  });

  it("waits for the latest band when an earlier band commits first", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 200)} />);
    await scrollTo(scroller, 0);
    const frames = holdFrames();
    await landInATask(
      () => flushSync(() => root.render(<ShortRows ids={span(-200, 400)} />)),
      () => {},
    );
    const tasks: Array<() => void> = [];
    const timeout = globalThis.setTimeout.bind(globalThis);
    const handles: Array<ReturnType<typeof setTimeout>> = [];
    onTestFinished(() => handles.forEach((handle) => clearTimeout(handle)));
    const scheduled = vi.spyOn(window, "setTimeout").mockImplementation((handler, delay) => {
      if (delay === undefined) {
        tasks.push(() => handler());
        const handle = timeout(() => {}, 60_000);
        handles.push(handle);
        return handle;
      }
      return timeout(handler, delay);
    });
    const request = window.requestAnimationFrame;
    let asked = 0;
    window.requestAnimationFrame = (callback) => {
      // Only the list's own: the scroll thumbs beside it ask for frames of theirs as it scrolls.
      if (!new Error().stack?.includes("scroll-thumb")) asked++;
      return request(callback);
    };
    try {
      flushSync(() => {
        frames.step();
        expect(tasks).toHaveLength(1);
        tasks.shift()!();
        // The later band waits in a transition while this chunk's band commits.
        startTransition(() => {
          scroller.scrollTop -= 200;
          scroller.dispatchEvent(new Event("scroll"));
        });
        // Keep that commit from syncing the visible layout before the next assertion.
        scroller.style.display = "none";
      });
      scroller.style.display = "";
      asked = 0;
      flushSync(() => {
        scroller.dispatchEvent(new Event("scroll"));
        expect(asked).toBe(0);
      });
    } finally {
      scroller.style.display = "";
      window.requestAnimationFrame = request;
      scheduled.mockRestore();
      frames.release();
    }
    await settle(scroller);
  });

  it("resumes older rows when the list is shown after their task found it hidden", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 200)} />);
    await scrollTo(scroller, 0);
    const older = () => ids(scroller).filter((id) => id < 0).length;
    const frames = holdFrames();
    await landInATask(
      () => flushSync(() => root.render(<ShortRows ids={span(-200, 400)} />)),
      () => {},
    );
    const tasks: Array<() => void> = [];
    const timeout = globalThis.setTimeout.bind(globalThis);
    const handles: Array<ReturnType<typeof setTimeout>> = [];
    onTestFinished(() => handles.forEach((handle) => clearTimeout(handle)));
    const scheduled = vi.spyOn(window, "setTimeout").mockImplementation((handler, delay) => {
      if (delay === undefined) {
        tasks.push(() => handler());
        const handle = timeout(() => {}, 60_000);
        handles.push(handle);
        return handle;
      }
      return timeout(handler, delay);
    });
    flushSync(() => {
      frames.step();
      expect(tasks).toHaveLength(1);
      scroller.style.display = "none";
      tasks.shift()!();
      scroller.style.display = "";
      scroller.dispatchEvent(new Event("scroll"));
      frames.step();
      expect(tasks).toHaveLength(1);
      tasks.shift()!();
    });
    expect(older()).toBeGreaterThan(0);
    scheduled.mockRestore();
    frames.release();
    await settle(scroller);
  });

  it("does not schedule an older-row task while another band awaits its commit", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 200)} />);
    await scrollTo(scroller, 0);
    const frames = holdFrames();
    await landInATask(
      () => flushSync(() => root.render(<ShortRows ids={span(-200, 400)} />)),
      () => {},
    );
    const before = ids(scroller);
    const scheduled = vi.spyOn(window, "setTimeout");
    flushSync(() => {
      scroller.scrollTop = scroller.scrollHeight;
      scroller.dispatchEvent(new Event("scroll"));
      scheduled.mockClear();
      frames.step();
      expect(scheduled).not.toHaveBeenCalled();
    });
    expect(ids(scroller)).not.toEqual(before);
    scheduled.mockRestore();
    frames.release();
    await settle(scroller);
  });

  it("does not measure an older-row chunk if another band is set between its frame and task", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 200)} />);
    await scrollTo(scroller, 0);
    const frames = holdFrames();
    await landInATask(
      () => flushSync(() => root.render(<ShortRows ids={span(-200, 400)} />)),
      () => {},
    );
    const tasks: Array<() => void> = [];
    const timeout = globalThis.setTimeout.bind(globalThis);
    const handles: Array<ReturnType<typeof setTimeout>> = [];
    onTestFinished(() => handles.forEach((handle) => clearTimeout(handle)));
    const scheduled = vi.spyOn(window, "setTimeout").mockImplementation((handler, delay) => {
      if (delay === undefined) {
        tasks.push(() => handler());
        const handle = timeout(() => {}, 60_000);
        handles.push(handle);
        return handle;
      }
      return timeout(handler, delay);
    });
    const measured = vi.spyOn(scroller, "getBoundingClientRect");
    const before = ids(scroller);
    flushSync(() => {
      frames.step();
      expect(tasks).toHaveLength(1);
      scroller.scrollTop = scroller.scrollHeight;
      scroller.dispatchEvent(new Event("scroll"));
      measured.mockClear();
      tasks.shift()!();
      expect(measured).not.toHaveBeenCalled();
    });
    expect(ids(scroller)).not.toEqual(before);
    scheduled.mockRestore();
    frames.release();
    await settle(scroller);
  });

  it("cancels the waiting older-row frame when the list unmounts", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 200)} />);
    await scrollTo(scroller, 0);
    const frames = holdFrames();
    await landInATask(
      () => flushSync(() => root.render(<ShortRows ids={span(-200, 400)} />)),
      () => {},
    );
    const scheduled = vi.spyOn(window, "setTimeout");
    flushSync(() => root.unmount());
    roots.splice(roots.indexOf(root), 1);
    scheduled.mockClear();
    frames.step();
    expect(scheduled).not.toHaveBeenCalled();
    frames.release();
  });

  it("cancels the waiting older-row task when the list unmounts", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 200)} />);
    await scrollTo(scroller, 0);
    const frames = holdFrames();
    await landInATask(
      () => flushSync(() => root.render(<ShortRows ids={span(-200, 400)} />)),
      () => {},
    );
    const scheduled = vi.spyOn(window, "setTimeout");
    const cleared = vi.spyOn(window, "clearTimeout");
    flushSync(() => frames.step());
    expect(scheduled).toHaveBeenCalledTimes(1);
    const task = scheduled.mock.results[0]!.value;
    flushSync(() => root.unmount());
    roots.splice(roots.indexOf(root), 1);
    expect(cleared).toHaveBeenCalledWith(task);
    frames.release();
  });

  it("waits for a frame that begins after an older page lands before drawing its first chunk", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 200)} />);
    await scrollTo(scroller, 0);
    const older = () => ids(scroller).filter((id) => id < 0).length;
    const frames = holdFrames();
    await landInATask(
      () => flushSync(() => root.render(<ShortRows ids={span(-200, 400)} />)),
      () => {},
    );
    const tasks: Array<() => void> = [];
    const timeout = globalThis.setTimeout.bind(globalThis);
    const handles: Array<ReturnType<typeof setTimeout>> = [];
    onTestFinished(() => handles.forEach((handle) => clearTimeout(handle)));
    const scheduled = vi.spyOn(window, "setTimeout").mockImplementation((handler, delay) => {
      if (delay === undefined) {
        tasks.push(() => handler());
        const handle = timeout(() => {}, 60_000);
        handles.push(handle);
        return handle;
      }
      return timeout(handler, delay);
    });
    flushSync(() => {
      frames.step(0);
      tasks.splice(0).forEach((task) => task());
    });
    expect(older()).toBe(0);
    flushSync(() => {
      frames.step();
      tasks.splice(0).forEach((task) => task());
    });
    expect(older()).toBeGreaterThan(0);
    scheduled.mockRestore();
    frames.release();
  });

  it("does not schedule the next older-row task until a frame after the previous chunk commits", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 200)} />);
    await scrollTo(scroller, 0);
    const older = () => ids(scroller).filter((id) => id < 0).length;
    const frames = holdFrames();
    await landInATask(
      () => flushSync(() => root.render(<ShortRows ids={span(-200, 400)} />)),
      () => {},
    );
    const tasks: Array<() => void> = [];
    const timeout = globalThis.setTimeout.bind(globalThis);
    const handles: Array<ReturnType<typeof setTimeout>> = [];
    onTestFinished(() => handles.forEach((handle) => clearTimeout(handle)));
    const scheduled = vi.spyOn(window, "setTimeout").mockImplementation((handler, delay) => {
      if (delay === undefined) {
        tasks.push(() => handler());
        const handle = timeout(() => {}, 60_000);
        handles.push(handle);
        return handle;
      }
      return timeout(handler, delay);
    });
    flushSync(() => {
      frames.step();
      expect(tasks).toHaveLength(1);
      tasks.shift()!();
      frames.step();
    });
    const firstChunk = older();
    expect(firstChunk).toBe(2);
    flushSync(() => tasks.splice(0).forEach((task) => task()));
    expect(older()).toBe(firstChunk);
    flushSync(() => {
      frames.step(0);
      tasks.splice(0).forEach((task) => task());
    });
    expect(older()).toBe(firstChunk);
    flushSync(() => {
      frames.step();
      tasks.splice(0).forEach((task) => task());
    });
    expect(older()).toBeGreaterThan(firstChunk);
    scheduled.mockRestore();
    frames.release();
    await settle(scroller);
    expect(older()).toBeGreaterThan(OLDER_CHUNK);
  });

  it("does not commit unchanged observer state after an older-row chunk", async () => {
    let commits = 0;
    const list = (from: number, count: number) => (
      <Profiler id="list" onRender={() => void commits++}>
        <MessageList label="Conversation" springy={false} style={{ height: 400, width: 360 }}>
          {span(from, count).map((id) => (
            <article key={id} id={`m${id}`} data-ouro-message-list-item="" data-role="assistant" style={{ height: 12 }}>
              <span data-ouro-message-author="">Ouro</span>
              <span data-ouro-message-content="">{`Message ${id}`}</span>
            </article>
          ))}
        </MessageList>
      </Profiler>
    );
    // The move observer is first; the keyboard is the other child-list observer (it watches data-continued too), and announcements watch aria-busy.
    const Mutation = window.MutationObserver;
    type ObserverKind = "moves" | "keyboard" | "announcement";
    const pending: Array<{ kind: ObserverKind; run: () => void }> = [];
    let childObservers = 0;
    let holdObservers = false;
    window.MutationObserver = class extends Mutation {
      private readonly state: { kind?: ObserverKind };
      constructor(callback: MutationCallback) {
        const state: { kind?: ObserverKind } = {};
        super((records, observer) => {
          if (holdObservers && (state.kind === "keyboard" || state.kind === "announcement")) {
            pending.push({ kind: state.kind, run: () => callback(records, observer) });
          } else callback(records, observer);
        });
        this.state = state;
      }
      override observe(target: Node, options?: MutationObserverInit) {
        if (target instanceof Element && target.hasAttribute("data-ouro-message-list-content")) {
          this.state.kind = options?.attributeFilter?.includes("aria-busy") ? "announcement" : ++childObservers === 1 ? "moves" : "keyboard";
        }
        super.observe(target, options);
      }
    };
    const Resize = window.ResizeObserver;
    let holdResize = false;
    window.ResizeObserver = class extends Resize {
      constructor(callback: ResizeObserverCallback) {
        super((entries, observer) => {
          if (!holdResize) callback(entries, observer);
        });
      }
    };
    try {
      const { root, scroller } = await render(list(0, 200));
      await scrollTo(scroller, 0);
      await expect.poll(() => scroller.querySelectorAll("[data-ouro-message-list-item]").length).toBeGreaterThan(25);
      await settle(scroller);
      expect(childObservers).toBe(2);
      const older = () => [...scroller.querySelectorAll<HTMLElement>("[data-ouro-message-list-item]")].filter((message) => Number(message.id.slice(1)) < 0).length;
      const frames = holdFrames();
      await landInATask(() => flushSync(() => root.render(list(-200, 400))), () => {});
      await act(async () => {});
      // Isolate the child-list observers from the scroll and resize notifications the chunk also triggers.
      // Stopped on the way down, at the window: the list hears its scroller's scroll in the capture phase, ahead of any listener added on the scroller after it.
      const stopScroll = (event: Event) => {
        if (event.target === scroller) event.stopPropagation();
      };
      window.addEventListener("scroll", stopScroll, true);
      holdResize = true;
      const tasks: Array<() => void> = [];
      const timeout = globalThis.setTimeout.bind(globalThis);
      const handles: Array<ReturnType<typeof setTimeout>> = [];
      const scheduled = vi.spyOn(window, "setTimeout").mockImplementation((handler, delay) => {
        if (delay === undefined) {
          tasks.push(() => handler());
          const handle = timeout(() => {}, 60_000);
          handles.push(handle);
          return handle;
        }
        return timeout(handler, delay);
      });
      try {
        const before = older();
        const drawChunk = () => act(async () => {
          frames.step();
          expect(tasks).toHaveLength(1);
          tasks.shift()!();
        });
        // Let the first chunk settle before isolating the next one's observer updates.
        await drawChunk();
        expect(older()).toBeGreaterThan(before);
        const afterFirst = older();
        holdObservers = true;
        await drawChunk();
        expect(older()).toBeGreaterThan(afterFirst);
        expect(new Set(pending.map(({ kind }) => kind))).toEqual(new Set(["keyboard", "announcement"]));
        // Band and measurement commits have finished; count only the observers' own updates.
        const beforeObservers = commits;
        holdObservers = false;
        await act(async () => pending.forEach(({ run }) => run()));
        expect(commits - beforeObservers).toBe(0);
      } finally {
        scheduled.mockRestore();
        handles.forEach((handle) => clearTimeout(handle));
        holdResize = false;
        holdObservers = false;
        window.removeEventListener("scroll", stopScroll, true);
        frames.release();
      }
    } finally {
      window.ResizeObserver = Resize;
      window.MutationObserver = Mutation;
    }
  });

  it("restores the scrollable list's Tab stop as messages come and go", async () => {
    const list = (message: boolean) => (
      <MessageList label="Conversation" style={{ height: 100, width: 360 }}>
        <p key="start" style={{ height: 300 }}>The start of the conversation</p>
        {message && <Message key="message" role="assistant" name="Ouro">A reply</Message>}
      </MessageList>
    );
    const { scroller, rerender } = await render(list(false));
    await expect.poll(() => scroller.getAttribute("tabindex")).toBe("0");
    await rerender(list(true));
    expect(scroller.getAttribute("tabindex")).toBeNull();
    await rerender(list(false));
    await expect.poll(() => scroller.getAttribute("tabindex")).toBe("0");
  });

  async function olderPageCommits(scroller: HTMLElement, older: () => number, commits: () => number) {
    const perFrame: number[] = [];
    let seen = commits();
    let last = -1;
    let quiet = 0;
    for (let frames = 0; frames < 200; frames++) {
      await rafs(1);
      const current = commits();
      perFrame.push(current - seen);
      seen = current;
      // A slice can wait for its task or React commit across several frames. Count those frames, but not as rest.
      const count = older();
      if (count !== last) quiet = 0;
      last = count;
      quiet = scroller.hasAttribute("data-ouro-message-list-drawing") ? 0 : quiet + 1;
      if (perFrame.length >= 7 && quiet >= 6) return perFrame;
    }
    throw new Error(`Older page did not settle in ${perFrame.length} frames: ${last} older rows, peak ${Math.max(...perFrame)} commits`);
  }

  it("counts commits through a pause between older-row tasks, including the frame that resumes drawing", async () => {
    const scroller = document.createElement("div");
    const frames = holdFrames();
    try {
      let drawn = OLDER_CHUNK;
      let commits = 0;
      const advance = async (count: number) => {
        for (let i = 0; i < count; i++) {
          frames.step();
          await Promise.resolve();
        }
      };
      scroller.setAttribute("data-ouro-message-list-drawing", "");
      const recording = olderPageCommits(scroller, () => drawn, () => commits);
      await advance(7);
      drawn += 2;
      commits += 3;
      await advance(6);
      scroller.removeAttribute("data-ouro-message-list-drawing");
      await advance(6);
      const perFrame = await recording;
      expect(perFrame).toHaveLength(19);
      expect(perFrame[7]).toBe(3);
    } finally {
      frames.release();
    }
  });

  it("commits at most twice a frame as a page of older messages draws in after it lands", async () => {
    let commits = 0;
    const list = (from: number, count: number) => (
      <Profiler id="list" onRender={() => void commits++}>
        <ShortRows ids={span(from, count)} />
      </Profiler>
    );
    const { root, scroller } = await render(list(0, 200));
    await scrollTo(scroller, 0);
    const older = () => ids(scroller).filter((id) => id < 0).length;
    await landInATask(
      () => flushSync(() => root.render(list(-200, 400))),
      () => {},
    );
    // Commits in each frame, counted from one frame's callback to the next, and the older rows drawn by each frame. One is the
    // chunk's render; the other re-renders the avatars at scroll priority with no state change asking for it.
    const perFrame = await olderPageCommits(scroller, older, () => commits);
    expect(older()).toBeGreaterThan(OLDER_CHUNK);
    expect(Math.max(...perFrame)).toBeLessThanOrEqual(2);
  });

  it("marks the messages a commit brings in, in that commit, before the observer that follows it runs", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 5)} />);
    flushSync(() => root.render(<ShortRows ids={span(-3, 8)} />));
    // Read at once: the marks of the new messages are written by the commit, not by the mutation observer after it.
    const added = document.getElementById("m-3")!;
    expect(added.getAttribute("data-ouro-control")).toBe("message-list");
    expect(added.getAttribute("tabindex")).toBe("-1");
    await settle(scroller);
  });

  it("sizes the rows not drawn at the average of the rows drawn, so equal rows are as tall before the reader scrolls through them", async () => {
    let commits = 0;
    const Equal = ({ ids }: { ids: number[] }) => (
      <Profiler id="equal" onRender={() => void commits++}>
        <MessageList label="Conversation" style={{ height: 400, width: 360 }}>
          {ids.map((id) => (
            <Message key={String(id)} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: 20, boxSizing: "border-box" }}>
              {`Message ${id}`}
            </Message>
          ))}
        </MessageList>
      </Profiler>
    );
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    flushSync(() => root.render(<Equal ids={span(0, 300)} />));
    // The mount and the measure of the rows drawn render four times in the task, the measure's render among them.
    expect(commits).toBe(4);
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await settle(scroller);
    const opened = scroller.scrollHeight;
    while (scroller.scrollTop > 0) await scrollTo(scroller, Math.max(0, scroller.scrollTop - 400));
    await settle(scroller);
    expect(opened).toBe(scroller.scrollHeight);
  });

  it("does not spend a second chunk on rows the first chunk has not drawn yet, when a frame runs before React commits it", async () => {
    let commits = 0;
    const list = (from: number, count: number) => (
      <Profiler id="list" onRender={() => void commits++}>
        <ShortRows ids={span(from, count)} />
      </Profiler>
    );
    const { root, scroller } = await render(list(0, 200));
    await scrollTo(scroller, 0);
    const older = () => ids(scroller).filter((id) => id < 0);
    // The frames are held, so the test runs the drip frames itself: two in a row, with no task between them for React to commit the first chunk in.
    const frames = holdFrames();
    let landing = { commits: 0, older: -1 };
    commits = 0;
    await landInATask(
      () => flushSync(() => root.render(list(-200, 400))),
      () => void (landing = { commits, older: older().length }),
    );
    expect(landing).toEqual({ commits: 1, older: 0 });
    frames.step();
    frames.step();
    await expect.poll(() => older().length).toBeGreaterThan(0);
    expect(older().length).toBeLessThanOrEqual(OLDER_CHUNK);
    frames.release();
    await settle(scroller);
    // The drip draws a chunk a frame, so a runner whose frames stall can read as settled before the band has filled.
    await expect
      .poll(() => {
        try {
          expectBand(scroller, [199]);
          return true;
        } catch {
          return false;
        }
      })
      .toBe(true);
    expectBand(scroller, [199]);
    expect(older().length).toBeGreaterThan(OLDER_CHUNK);
  });

  it("holds settle() while data-ouro-message-list-drawing is set on the scroller", async () => {
    const { scroller } = await render(<ShortRows ids={span(0, 20)} />);
    await settle(scroller);
    scroller.setAttribute("data-ouro-message-list-drawing", "");
    let settled = false;
    const waiting = settle(scroller).then(() => {
      settled = true;
    });
    await rafs(6);
    expect(settled).toBe(false);
    scroller.removeAttribute("data-ouro-message-list-drawing");
    await waiting;
    expect(settled).toBe(true);
  });

  it("holds settle() on the drawing mark while performance.now is a spy that passes native time through", async () => {
    const { scroller } = await render(<ShortRows ids={span(0, 20)} />);
    await settle(scroller);
    const spy = vi.spyOn(performance, "now");
    try {
      scroller.setAttribute("data-ouro-message-list-drawing", "");
      let settled = false;
      const waiting = settle(scroller).then(() => {
        settled = true;
      });
      await rafs(6);
      expect(settled).toBe(false);
      scroller.removeAttribute("data-ouro-message-list-drawing");
      await waiting;
    } finally {
      spy.mockRestore();
    }
  });

  it("draws, in the task a page of older messages lands in, the rows of it the view shows, so no space kept for a row shows", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 200)} hasOlder />);
    // At the top, the view shows the room kept above the first message, where the page's newest rows land.
    await scrollTo(scroller, 0);
    const reading = firstVisible(scroller);
    let landing = { older: 0, spaceShown: true, moved: Infinity };
    await landInATask(
      () => flushSync(() => root.render(<ShortRows ids={span(-200, 400)} hasOlder />)),
      () => {
        const view = scroller.getBoundingClientRect();
        const shown = (space: Element) => {
          const box = space.getBoundingClientRect();
          return box.bottom > view.top + 1 && box.top < view.bottom - 1;
        };
        landing = {
          older: ids(scroller).filter((id) => id < 0).length,
          spaceShown: [...scroller.querySelectorAll("[data-ouro-message-list-space]")].some(shown),
          moved: Math.abs(reading.message.getBoundingClientRect().top - reading.top),
        };
      },
    );
    expect(landing.older).toBeGreaterThan(0);
    expect(landing.spaceShown).toBe(false);
    expect(landing.moved).toBeLessThanOrEqual(1);
  });

  it("commits at most twice in the task a page of older messages lands in, when its rows measure shorter than the estimate (ourostack/ouro-ui#3753)", async () => {
    let commits = 0;
    const list = (older: number[]) => (
      <Profiler id="list" onRender={() => void commits++}>
        <MessageList label="Conversation" style={{ height: 400, width: 360 }} hasOlder>
          {older.map((id) => (
            <Message key={String(id)} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: 1, boxSizing: "border-box" }}>
              {`Message ${id}`}
            </Message>
          ))}
          {span(0, 200).map((id) => (
            <Message key={String(id)} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: 8 + ((((id * 37) % 9) + 9) % 9), boxSizing: "border-box" }}>
              {`Message ${id}`}
            </Message>
          ))}
        </MessageList>
      </Profiler>
    );
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    flushSync(() => root.render(list([])));
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await settle(scroller);
    await scrollTo(scroller, 0);
    commits = 0;
    let landing = { commits: 0 };
    await landInATask(
      () => flushSync(() => root.render(list(span(-1500, 1500)))),
      () => void (landing = { commits }),
    );
    // One commit draws the rows the view shows; a render the estimate corrects by may follow, but not a chain of them, each
    // reaching further as rows measured shorter than estimated free more of the overscan's reach (ourostack/ouro-ui#3753).
    expect(landing.commits).toBeLessThanOrEqual(2);
  });

  it("keeps a message whose key changes in place out of view drawn through the task it changes in", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 200)} />);
    await scrollTo(scroller, scroller.scrollHeight / 2);
    const top = scroller.getBoundingClientRect().top;
    // One between the band's edges: a key that changes at an edge leaves the band to find itself again.
    const above = ids(scroller).filter((each) => document.getElementById(`m${each}`)!.getBoundingClientRect().bottom < top - 100);
    const id = above[Math.floor(above.length / 2)]!;
    let drawn = false;
    await landInATask(
      // A temporary id swapped for the server's, as a sent message's is.
      () => flushSync(() => root.render(<ShortRows ids={span(0, 200)} keyOf={(each) => (each === id ? `server-${each}` : String(each))} />)),
      () => (drawn = document.getElementById(`m${id}`) !== null),
    );
    expect(drawn).toBe(true);
  });

  it("draws, in the task messages in view are deleted, the rows already in the list that the overscan then reaches, holding none for later frames", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 300)} />);
    await scrollTo(scroller, scroller.scrollHeight / 2);
    const reading = firstVisible(scroller);
    // Twenty messages from the one at the view's top: the rows below move up, and the band reaches rows it had not drawn.
    const gone = new Set(span(Number(reading.message.id.slice(1)), 20));
    let atEnd: number[] = [];
    await landInATask(
      () => flushSync(() => root.render(<ShortRows ids={span(0, 300).filter((id) => !gone.has(id))} />)),
      () => (atEnd = ids(scroller)),
    );
    await settle(scroller);
    // No message that was in the list waits for a later frame: the rows after the task are the rows at its end.
    expect(ids(scroller).filter((id) => !atEnd.includes(id))).toEqual([]);
  });

  it("draws the rows past the view's edges of another conversation it opens in bounded per-frame slices after its first frame", async () => {
    const { root, scroller } = await render(<ShortRows ids={span(0, 300)} conversation="ana" keyOf={(id) => `ana-${id}`} />);
    // The messages added in each frame after the commit that opens the other conversation. The watch starts before
    // that commit, which lands in one task, so a frame that follows it on a slow runner is never missed (#2203).
    let added = 0;
    const observer = new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) if (node instanceof Element) added += node.querySelectorAll('[data-ouro="message"]').length + Number(node.matches('[data-ouro="message"]'));
    });
    observer.observe(scroller, { childList: true, subtree: true });
    const perFrame: number[] = [];
    let watching = true;
    const tick = () => {
      perFrame.push(added);
      added = 0;
      if (watching) requestAnimationFrame(tick);
    };
    await landInATask(
      () => flushSync(() => root.render(<ShortRows ids={span(0, 300)} conversation="theo" keyOf={(id) => `theo-${id}`} />)),
      () => {
        // The commit's own rows, the ones in view, are not a frame's.
        added = 0;
        requestAnimationFrame(tick);
      },
    );
    await expect.poll(() => messages(scroller).length).toBeGreaterThan(35);
    await settle(scroller);
    watching = false;
    observer.disconnect();
    // Each widen frame stays bounded by OLDER_CHUNK and the 320 px slice cap, while the full overscan band lands once settled.
    expect(Math.max(...perFrame)).toBeGreaterThan(0);
    expect(Math.max(...perFrame)).toBeLessThanOrEqual(OLDER_CHUNK);
    expect(messages(scroller).length).toBeGreaterThan(OLDER_CHUNK);
  });

  it("moves no row the reader looks at by a pixel in any frame, scrolling up through 100 rows never drawn whose heights differ from the estimate by up to 40px", async () => {
    // Heights from 60 to 140px: the estimate, the average of those first drawn, is wrong by up to 40px for each row.
    const heightOf = (id: number) => 60 + ((id * 37) % 81);
    const rows = Array.from({ length: 600 }, (_, id) => (
      <Message key={id} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: heightOf(id), boxSizing: "border-box" }}>
        {`Message ${id}`}
      </Message>
    ));
    const { scroller } = await render(
      <MessageList label="Conversation" style={{ height: 400, width: 360 }}>
        {rows}
      </MessageList>,
    );
    const middle = () => {
      const view = scroller.getBoundingClientRect();
      const centre = (view.top + view.bottom) / 2;
      return messages(scroller).find((node) => node.getBoundingClientRect().bottom > centre)!;
    };
    let worst = 0;
    let jumps = 0;
    const seen = new Set<number>();
    for (let step = 0; step < 225; step++) {
      const row = middle();
      const before = row.getBoundingClientRect().top;
      const scrolled = scroller.scrollTop;
      scroller.scrollTop = scrolled - 48;
      const reader = scrolled - scroller.scrollTop;
      await frame();
      const moved = row.isConnected ? Math.abs(row.getBoundingClientRect().top - (before + reader)) : 0;
      worst = Math.max(worst, moved);
      if (moved >= 1) jumps++;
      for (const id of ids(scroller)) seen.add(id);
    }
    await settle(scroller);
    // About 100 rows, none of which was drawn when the reader began.
    expect(seen.size).toBeGreaterThan(100);
    expect(jumps).toBe(0);
    expect(worst).toBeLessThan(1);
  }, 60_000);

  it("opens a conversation of 300 rows of varied heights at its end, moving the row at the view's top by no more than a pixel in any frame", async () => {
    const rows = Array.from({ length: 300 }, (_, id) => (
      <Message key={id} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: 60 + ((id * 37) % 81), boxSizing: "border-box" }}>
        {`Message ${id}`}
      </Message>
    ));
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    let worst = 0;
    // The scroll position may change as the rows past the view draw after the first paint, their heights replacing the
    // estimate in the space above: what the reader sees, the row at the view's top, stays.
    let last: { node: HTMLElement; row: number } | null = null;
    const watch = () => {
      const list = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]");
      const view = list?.getBoundingClientRect();
      const first = list === null ? undefined : messages(list).find((node) => node.getBoundingClientRect().bottom > view!.top);
      if (list !== null && first !== undefined) {
        const now = { node: first, row: first.getBoundingClientRect().top - view!.top };
        if (last !== null) worst = Math.max(worst, now.node === last.node ? Math.abs(now.row - last.row) : Infinity);
        last = now;
      }
    };
    let watching = true;
    const tick = () => {
      watch();
      if (watching) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    await act(async () => root.render(<MessageList label="Conversation" style={{ height: 400, width: 360 }}>{rows}</MessageList>));
    const start = performance.now();
    while (performance.now() - start < 1000) await frame();
    watching = false;
    const list = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    expect(distanceFromBottom(list)).toBeLessThanOrEqual(1);
    expect(last).not.toBeNull();
    expect(worst).toBeLessThanOrEqual(1);
  });

  it("opens with no more rows than fill the window, and draws the rows past the view's edges only after the first paint", async () => {
    const { innerWidth: width, innerHeight: height } = window;
    await viewport(800, 600);
    try {
      // A list taller than the window measured last: the next one still draws no more than the window holds.
      await render(<Chat items={conversation(100)} style={{ height: 1000, width: 360 }} />);
      const renders = new Set<number>();
      function Counted({ id }: { id: number }) {
        renders.add(id);
        return (
          <Message id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: 80, boxSizing: "border-box" }}>
            {`Message ${id}`}
          </Message>
        );
      }
      const host = document.createElement("div");
      document.body.append(host);
      mounted.push(host);
      const root = createRoot(host);
      roots.push(root);
      let opened = new Set<number>();
      await act(async () => {
        // The commit that opens the list, with the renders its layout effects ask for, before any frame.
        flushSync(() =>
          root.render(
            <MessageList label="Conversation" style={{ height: 400, width: 360 }}>
              {Array.from({ length: 300 }, (_, id) => (
                <Counted key={id} id={id} />
              ))}
            </MessageList>,
          ),
        );
        opened = new Set(renders);
      });
      // A row is 80px and the gap 16px: the commit that opens the list draws what fills the window, and no more.
      expect(opened.size).toBeLessThanOrEqual(Math.ceil(window.innerHeight / 96) + 1);
      expect(opened.has(299)).toBe(true);
      const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
      await settle(scroller);
      // Then the overscan: 800px above the view.
      expect(messages(scroller).length).toBeGreaterThanOrEqual(Math.floor((400 + 800) / 96));
      expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    } finally {
      await viewport(width, height);
    }
  });

  it("remembers no view from a list given no height, so the next list's first render still fills its view, with no second render to fill it", async () => {
    await render(<Chat items={conversation(100)} style={{ height: 400, width: 360 }} />);
    // A list laid out with no height (a pane collapsed to nothing): it windows, and has no view to remember.
    const { scroller: empty } = await render(<Chat items={conversation(100)} style={{ height: 0, width: 360 }} />);
    expect(empty.clientHeight).toBe(0);
    // The messages in the page as the newest one's layout effect runs: the first render's, before the list's own effects.
    let first = 0;
    function Newest() {
      const ref = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        first = ref.current!.closest("[data-ouro-message-list-content]")!.querySelectorAll('[data-ouro="message"]').length;
      }, []);
      return (
        <Message id="m299" role="assistant" name="Ouro" style={{ height: 80, boxSizing: "border-box" }}>
          <div ref={ref}>Message 299</div>
        </Message>
      );
    }
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () =>
      root.render(
        <MessageList label="Conversation" style={{ height: 400, width: 360 }}>
          {Array.from({ length: 299 }, (_, id) => (
            <Message key={id} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: 80, boxSizing: "border-box" }}>
              {`Message ${id}`}
            </Message>
          ))}
          <Newest key={299} />
        </MessageList>,
      ),
    );
    // A row is 80px and the gap 16px: the 400px view the first list measured, filled.
    expect(first).toBeGreaterThanOrEqual(Math.floor(400 / 96));
  });

  /**
   * 300 rows of exactly `height` px each, the newest of which reports how many messages are in the page as its layout effect runs,
   * in the first commit, with the list's content.
   */
  function shortRows(height: number, onFirst: (count: number, content: HTMLElement) => void) {
    function Newest() {
      const ref = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        const content = ref.current!.closest<HTMLElement>("[data-ouro-message-list-content]")!;
        onFirst(content.querySelectorAll('[data-ouro="message"]').length, content);
      }, []);
      return (
        <Message id="m299" role="assistant" name="Ouro" style={{ height, boxSizing: "border-box" }}>
          <div ref={ref} />
        </Message>
      );
    }
    return [
      ...Array.from({ length: 299 }, (_, id) => <Message key={id} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height, boxSizing: "border-box" }} />),
      <Newest key={299} />,
    ];
  }

  it("draws as many short rows as fill the view in the first commit, given their estimatedItemHeight", async () => {
    // A 400px view, measured, for the next list to take as its own.
    await render(<Chat items={conversation(100)} />);
    let first = 0;
    await render(
      <MessageList label="Conversation" estimatedItemHeight={24} style={{ height: 400, width: 360 }}>
        {shortRows(24, (count) => (first = count))}
      </MessageList>,
    );
    // A row is 24px and the gap 16px: the 400px view, filled. The list's own first guess, 96px, would draw five.
    expect(first).toBeGreaterThanOrEqual(Math.floor(400 / 40));
  });

  it("draws only the rows that fill the view in the first commit, given their estimatedItemHeight, where the built-in estimate would draw more", async () => {
    const { innerWidth: width, innerHeight: height } = window;
    await viewport(800, 900);
    try {
      // A 600px view, measured, for the next list to take as its own.
      await render(<Chat items={conversation(100)} style={{ height: 600, width: 360 }} />);
      let first = 0;
      await render(
        <MessageList label="Conversation" estimatedItemHeight={130} style={{ height: 600, width: 360 }}>
          {shortRows(130, (count) => (first = count))}
        </MessageList>,
      );
      // Five 130px rows fill 600px; at 96px a row, the list would draw seven.
      expect(first).toBe(5);
    } finally {
      await viewport(width, height);
    }
  });

  it("keeps a row that later grows in place when the list opened on a heightCache every row drew as it had", async () => {
    const heightCache = new Map<string, number>();
    const list = (grown: number, onRender: () => void) => (
      <Profiler id="list" onRender={onRender}>
        <MessageList label="Conversation" heightCache={heightCache} style={{ height: 400, width: 360 }}>
          {Array.from({ length: 300 }, (_, id) => (
            <Message key={id} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: id === 299 ? grown : 24, boxSizing: "border-box" }}>
              {`Message ${id}`}
            </Message>
          ))}
        </MessageList>
      </Profiler>
    );
    const { root } = await render(list(24, () => {}));
    await act(async () => root.unmount());
    let commits = 0;
    const { rerender } = await render(list(24, () => void commits++));
    commits = 0;
    await rerender(list(40, () => void commits++));
    // Only the app's own commit: the row that grew is placed in place (3 when the open had not fixed the estimate and the correction rendered).
    expect(commits).toBe(1);
  }, 60_000);

  it("opens with the estimate a heightCache kept from the list before it, for the rows neither measured", async () => {
    const heightCache = new Map<string, number>();
    // In the first commit, before the list measures anything: the space kept above the rows drawn, and how many rows it stands for.
    let first = { drawn: 0, space: 0 };
    const rows = (count: number) =>
      shortRows(24, (_, content) => {
        const drawn = Number(content.querySelector<HTMLElement>('[data-ouro="message"]')!.id.slice(1));
        first = { drawn, space: content.querySelector<HTMLElement>("[data-ouro-message-list-space]")!.getBoundingClientRect().height };
      }).slice(300 - count);
    const { root } = await render(
      <MessageList label="Conversation" heightCache={heightCache} style={{ height: 400, width: 360 }}>
        {rows(100)}
      </MessageList>,
    );
    await act(async () => root.unmount());
    // The same conversation, with 200 older rows that no list has measured: they are 24px each, as the rows measured were.
    await render(
      <MessageList label="Conversation" heightCache={heightCache} style={{ height: 400, width: 360 }}>
        {rows(300)}
      </MessageList>,
    );
    expect(first.drawn).toBeGreaterThan(200);
    // The rows 0 to 199 at the estimate kept, 24px; those after them, measured by the list before.
    expect(first.space).toBeCloseTo(24 * first.drawn + 16 * (first.drawn - 1), 0);
  });

  it("keeps the space for the rows not drawn at estimatedItemHeight each, not the average of the rows measured", async () => {
    const { scroller } = await render(
      <MessageList label="Conversation" estimatedItemHeight={57} style={{ height: 400, width: 360 }}>
        {shortRows(24, () => {})}
      </MessageList>,
    );
    const drawn = ids(scroller)[0]!;
    expect(drawn).toBeGreaterThan(0);
    // The rows above the first drawn, 57px each, with the 16px gap between them; the measured rows are 24px.
    const space = scroller.querySelector<HTMLElement>("[data-ouro-message-list-space]")!;
    expect(space.getBoundingClientRect().height).toBeCloseTo(57 * drawn + 16 * (drawn - 1), 0);
  });

  it("reads each cached height once a render at most, and none on a scroll, so a long conversation's window costs little to find", async () => {
    const count = 1000;
    let reads = 0;
    let renders = 0;
    class Counted extends Map<string, number> {
      override get(key: string) {
        reads++;
        return super.get(key);
      }
    }
    const cache = new Counted();
    const { scroller } = await render(
      <Profiler id="list" onRender={() => void renders++}>
        <MessageList label="Conversation" style={{ height: 400, width: 360 }} heightCache={cache}>
          {conversation(count).map((item) => (
            <Message key={item.id} id={`m${item.id}`} role={item.id % 2 ? "assistant" : "user"} name={item.id % 2 ? "Ouro" : "Ana"}>
              {item.text}
            </Message>
          ))}
        </MessageList>
      </Profiler>,
    );
    reads = 0;
    renders = 0;
    for (let step = 1; step <= 5; step++) await scrollTo(scroller, scroller.scrollTop - 4);
    expect(reads).toBeLessThanOrEqual(renders * count);
  });

  it("keeps the height of every row in a heightCache the app hands in, so a list that mounts again with it is as tall, in its first commit, as it was", async () => {
    const heightOf = (id: number) => 60 + ((id * 37) % 81);
    // The scroll height as the newest row's layout effect finds it: in the commit that draws it, before the list's own effects run.
    const firstCommit: number[] = [];
    function Newest() {
      const ref = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        firstCommit.push(ref.current!.closest<HTMLElement>("[data-ouro-message-list-scroller]")!.scrollHeight);
      }, []);
      return <div ref={ref} style={{ height: 80 }} />;
    }
    const list = (cache: Map<string, number>, width = 360) => (
      <MessageList label="Conversation" style={{ height: 400, width }} heightCache={cache}>
        {Array.from({ length: 400 }, (_, id) => (
          <Message key={id} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: heightOf(id), boxSizing: "border-box" }}>
            {`Message ${id}`}
          </Message>
        ))}
        <Newest key="newest" />
      </MessageList>
    );
    const cache = new Map<string, number>();
    const first = await render(list(cache));
    // Scrolled through, so every row has been drawn and measured once.
    for (let top = first.scroller.scrollHeight; top > 0; top -= 1200) await scrollTo(first.scroller, top);
    await scrollTo(first.scroller, 0);
    const known = first.scroller.scrollHeight;
    expect(cache.size).toBeGreaterThan(300);
    // Handed another map, the list writes to it from then on.
    const other = new Map<string, number>();
    await first.rerender(list(other));
    await scrollTo(first.scroller, 1200);
    expect(other.size).toBeGreaterThan(0);
    await act(async () => roots.splice(0).forEach((root) => root.unmount()));
    for (const node of mounted) node.remove();
    mounted = [];
    firstCommit.length = 0;
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    // A few pixels wider: the same width to the nearest 8, so the same heights.
    await act(async () => root.render(list(cache, 363)));
    expect(firstCommit).toHaveLength(1);
    expect(Math.abs(firstCommit[0]! - known)).toBeLessThanOrEqual(1);
  }, 60_000);

  it("reads the heightCache that comes with another conversation from its first commit, as tall as that conversation's list was, and writes only to its own", async () => {
    // Rows of one conversation are 60 to 140px tall, the other's 30px: the estimate each list takes for the rows it has not measured differs.
    const heightOf = (name: string, id: number) => (name === "b" ? 60 + ((id * 37) % 81) : 30);
    // The scroll height as the newest row's layout effect finds it, in the commit that draws it, before the list's own effects run.
    const firstCommit: number[] = [];
    function Newest({ name }: { name: string }) {
      const ref = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        firstCommit.push(ref.current!.closest<HTMLElement>("[data-ouro-message-list-scroller]")!.scrollHeight);
      }, [name]);
      return <div ref={ref} style={{ height: 80 }} />;
    }
    const list = (name: string, cache: Map<string, number>) => (
      <MessageList conversation={name} label="Conversation" style={{ height: 400, width: 360 }} heightCache={cache}>
        {Array.from({ length: 400 }, (_, id) => (
          <Message key={`${name}${id}`} id={`m${name}${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: heightOf(name, id), boxSizing: "border-box" }}>
            {`Message ${id}`}
          </Message>
        ))}
        <Newest key={`newest-${name}`} name={name} />
      </MessageList>
    );
    const cacheB = new Map<string, number>();
    const earlier = await render(list("b", cacheB));
    const known = earlier.scroller.scrollHeight;
    await act(async () => earlier.root.unmount());
    earlier.host.remove();
    const cacheA = new Map<string, number>();
    const { scroller, rerender } = await render(list("a", cacheA));
    const before = cacheB.size;
    firstCommit.length = 0;
    await rerender(list("b", cacheB));
    expect(firstCommit).toHaveLength(1);
    expect(Math.abs(firstCommit[0]! - known)).toBeLessThanOrEqual(1);
    // Rows it has not drawn before are measured into the map it was handed, and none of its rows into the one before.
    await scrollTo(scroller, 1200);
    expect(cacheB.size).toBeGreaterThan(before);
    expect([...cacheA.keys()].filter((key) => key.startsWith("b"))).toEqual([]);
  }, 60_000);

  it("opens a switch to a conversation whose heightCache is still empty as a list that mounts with an empty one does, not with the estimate of the one before", async () => {
    // Rows of one conversation are 30px, the other's 60 to 140px: the list learns an estimate from the first that the second's must not take.
    const heightOf = (name: string, id: number) => (name === "b" ? 60 + ((id * 37) % 81) : 30);
    const firstCommit: number[] = [];
    function Newest({ name }: { name: string }) {
      const ref = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        firstCommit.push(ref.current!.closest<HTMLElement>("[data-ouro-message-list-scroller]")!.scrollHeight);
      }, [name]);
      return <div ref={ref} style={{ height: 80 }} />;
    }
    const list = (name: string, cache: Map<string, number>) => (
      <MessageList conversation={name} label="Conversation" style={{ height: 400, width: 360 }} heightCache={cache}>
        {Array.from({ length: 400 }, (_, id) => (
          <Message key={`${name}${id}`} id={`m${name}${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: heightOf(name, id), boxSizing: "border-box" }}>
            {`Message ${id}`}
          </Message>
        ))}
        <Newest key={`newest-${name}`} name={name} />
      </MessageList>
    );
    firstCommit.length = 0;
    const fresh = await render(list("b", new Map()));
    const mounted = firstCommit[0]!;
    await act(async () => fresh.root.unmount());
    fresh.host.remove();
    const cacheA = new Map<string, number>();
    const { rerender } = await render(list("a", cacheA));
    expect(cacheA.size).toBeGreaterThan(0);
    firstCommit.length = 0;
    await rerender(list("b", new Map()));
    expect(firstCommit).toHaveLength(1);
    // The two draw a different number of the newest rows in that commit, so they differ by part of a view; the estimate of the
    // conversation before, 30px for rows the default takes at 96, would put the switch thousands of pixels short.
    expect(Math.abs(firstCommit[0]! - mounted)).toBeLessThan(400);
  }, 60_000);

  describe("a switch back to a conversation its heightCache has the heights of", () => {
    const heightOf = (name: string, id: number) => (name === "b" ? 60 + ((id * 37) % 81) : 30);
    const list = (name: string, cache: Map<string, number> | undefined, actual = heightOf) => (
      <MessageList conversation={name} label="Conversation" style={{ height: 400, width: 360 }} heightCache={cache}>
        {Array.from({ length: 400 }, (_, id) => (
          <Message key={`${name}${id}`} id={`m${name}${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: actual(name, id), boxSizing: "border-box" }}>
            {`Message ${id}`}
          </Message>
        ))}
      </MessageList>
    );

    it("commits no more than the view and its widening once the rows draw as the cache had them", async () => {
      let commits = 0;
      const profiled = (name: string, cache: Map<string, number>) => (
        <Profiler id="list" onRender={() => void commits++}>
          {list(name, cache)}
        </Profiler>
      );
      const cacheA = new Map<string, number>();
      const cacheB = new Map<string, number>();
      const { scroller, rerender } = await render(profiled("b", cacheB));
      await rerender(profiled("a", cacheA));
      await rerender(profiled("b", cacheB));
      await rerender(profiled("a", cacheA));
      commits = 0;
      await rerender(profiled("b", cacheB));
      // The app's own commit, the switch, the view's rows and the bounded 320 px widen slices; none to re-measure cached rows.
      expect(commits).toBeLessThanOrEqual(7);
      expect(Math.abs(distanceFromBottom(scroller))).toBeLessThanOrEqual(ROUNDING);
    }, 60_000);

    it("corrects a row the cache had wrong, without moving the reader at the bottom", async () => {
      const cache = new Map<string, number>();
      const other = new Map<string, number>();
      const { scroller, rerender } = await render(list("b", cache));
      await rerender(list("a", other));
      // The cache is wrong for the newest rows now: they come back 40px taller.
      const taller = (name: string, id: number) => heightOf(name, id) + (id >= 380 ? 40 : 0);
      await rerender(list("b", cache, taller));
      expect(Math.abs(distanceFromBottom(scroller))).toBeLessThanOrEqual(ROUNDING);
      const newest = scroller.querySelector<HTMLElement>("#mb399")!;
      expect(Math.abs(newest.getBoundingClientRect().height - taller("b", 399))).toBeLessThanOrEqual(ROUNDING);
    }, 60_000);

    it("keeps the rows undrawn the size they have at the width the list has now, not at one it had", async () => {
      const cache = new Map<string, number>();
      const other = new Map<string, number>();
      const { scroller, rerender } = await render(list("b", cache));
      await rerender(list("a", other));
      await rerender(
        <MessageList conversation="b" label="Conversation" style={{ height: 400, width: 440 }} heightCache={cache}>
          {Array.from({ length: 400 }, (_, id) => (
            <Message key={`b${id}`} id={`mb${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: heightOf("b", id) + 20, boxSizing: "border-box" }}>
              {`Message ${id}`}
            </Message>
          ))}
        </MessageList>,
      );
      expect(Math.abs(distanceFromBottom(scroller))).toBeLessThanOrEqual(ROUNDING);
      await scrollTo(scroller, 0);
      const first = scroller.querySelector<HTMLElement>("#mb0")!;
      expect(Math.abs(first.getBoundingClientRect().height - (heightOf("b", 0) + 20))).toBeLessThanOrEqual(ROUNDING);
    }, 60_000);

    it("opens the next conversation from its own heights when the list has no heightCache, not from those measured for the one before", async () => {
      const { scroller, rerender } = await render(list("b", undefined));
      await rerender(list("a", undefined));
      expect(scroller.scrollHeight).toBeLessThan(400 * 60);
      await rerender(list("b", undefined));
      expect(Math.abs(distanceFromBottom(scroller))).toBeLessThanOrEqual(ROUNDING);
      expect(Math.abs(scroller.querySelector<HTMLElement>("#mb399")!.getBoundingClientRect().height - heightOf("b", 399))).toBeLessThanOrEqual(ROUNDING);
    }, 60_000);
  });

  it("moves nothing when a heightCache comes with the same conversation mid-conversation: the heights measured stay, and so does the reader's place", async () => {
    // Rows of 140px from 300 on, of 60 to 78px before: the estimate the list takes is that of the newest rows, far from theirs.
    const heightOf = (id: number) => (id >= 300 ? 140 : 60 + ((id * 7) % 7) * 3);
    // The newest row's key changes in place with its height, so the list looks at its messages without a switch.
    const list = (cache: Map<string, number>, newest: string) => (
      <MessageList conversation="a" label="Conversation" style={{ height: 400, width: 360 }} heightCache={cache}>
        {Array.from({ length: 400 }, (_, id) => (
          <Message key={id === 399 ? newest : id} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: heightOf(id), boxSizing: "border-box" }}>
            {`Message ${id}`}
          </Message>
        ))}
      </MessageList>
    );
    const { scroller, rerender } = await render(list(new Map(), "399"));
    // Every row measured, then the reader scrolled up through the middle.
    for (let top = scroller.scrollHeight; top > 0; top -= 1200) await scrollTo(scroller, top);
    await scrollTo(scroller, 4000);
    const reading = firstVisible(scroller);
    const height = scroller.scrollHeight;
    const top = scroller.scrollTop;
    await rerender(list(new Map(), "newest"));
    expect(scroller.scrollHeight).toBe(height);
    expect(scroller.scrollTop).toBe(top);
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(ROUNDING);
  }, 60_000);

  it("keeps a switch to a conversation of the same heights as tall as the one before, under the heightCache it keeps, after a resize", async () => {
    const heightOf = (id: number) => (id >= 300 ? 140 : 60 + ((id * 7) % 7) * 3);
    const cache = new Map<string, number>();
    // The newest three rows of the second conversation have keys of their own, so it is a switch; the rest share the first's keys.
    const list = (name: string, width: number) => (
      <MessageList conversation={name} label="Conversation" style={{ height: 400, width }} heightCache={cache}>
        {Array.from({ length: 400 }, (_, id) => (
          <Message key={id < 397 ? `k${id}` : `${name}${id}`} id={`${name}${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: heightOf(id), boxSizing: "border-box" }}>
            {`Message ${id}`}
          </Message>
        ))}
      </MessageList>
    );
    const { scroller, rerender } = await render(list("a", 360));
    // Every row measured at the first width, then the list is resized: the rows not drawn keep the heights they were measured at.
    for (let top = scroller.scrollHeight; top > 0; top -= 1200) await scrollTo(scroller, top);
    await rerender(list("a", 440));
    const first = scroller.scrollHeight;
    await rerender(list("b", 440));
    expect(Math.abs(scroller.scrollHeight - first)).toBeLessThanOrEqual(1);
  }, 60_000);

  it("estimates the rows not drawn from the heightCache at the width the list has now, once it is resized", async () => {
    const cache = new Map<string, number>();
    for (let id = 0; id < 400; id++) cache.set(`.$${id}\0${440}`, 50);
    const rows = Array.from({ length: 400 }, (_, id) => (
      <Message key={id} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"} style={{ height: 100, boxSizing: "border-box" }}>
        {`Message ${id}`}
      </Message>
    ));
    const { scroller, rerender } = await render(
      <MessageList label="Conversation" style={{ height: 400, width: 360 }} heightCache={cache}>
        {rows}
      </MessageList>,
    );
    const narrow = scroller.scrollHeight;
    await rerender(
      <MessageList label="Conversation" style={{ height: 400, width: 440 }} heightCache={cache}>
        {rows}
      </MessageList>,
    );
    // The rows not drawn, nearly all of them, are 50px at this width and were 100px at the other.
    expect(narrow - scroller.scrollHeight).toBeGreaterThan(10_000);
  });

  it("draws, in the commit a short list the reader scrolled up in takes 200 older rows and 360 newer, no more rows than the 60 it drew and the 20 newest", async () => {
    const renders = new Set<number>();
    function Counted({ id }: { id: number }) {
      renders.add(id);
      return (
        <Message id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"}>
          {`Message ${id}`}
        </Message>
      );
    }
    const list = (from: number, count: number) => (
      <MessageList label="Conversation" style={{ height: 400, width: 360 }}>
        {Array.from({ length: count }, (_, offset) => (
          <Counted key={from + offset} id={from + offset} />
        ))}
      </MessageList>
    );
    const { scroller, rerender } = await render(list(0, 40));
    await scrollTo(scroller, 200);
    renders.clear();
    await rerender(list(-200, 600));
    // Those, and the band the window then finds for the view.
    expect(renders.size).toBeLessThanOrEqual(120);
    expect(renders.size).toBeGreaterThan(20);
  });

  it("follows new messages and streaming text at the bottom, and shows Jump to latest once the reader scrolls up", async () => {
    let items = conversation(300, 0, true);
    const { scroller, rerender } = await render(<Chat items={items} />);
    for (let next = 300; next < 305; next++) {
      items = [...items, { id: next, text: `Message ${next}` }];
      await rerender(<Chat items={items} />);
      expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    }
    items = [...items, { id: 305, text: "Thinking", streaming: true }];
    await rerender(<Chat items={items} />);
    items = [...items.slice(0, -1), { id: 305, text: "Thinking it through, ".repeat(30), streaming: true }];
    await rerender(<Chat items={items} />);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    await scrollTo(scroller, 2000);
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
    // Up the conversation, another's message moves nothing (the reader's own instead
    // follows to the end, which is not this test's race to cover).
    const reading = firstVisible(scroller);
    await rerender(<Chat items={[...items, { id: 307, text: "Message 307" }]} />);
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(1);
  });

  it("jumps to the newest message from far up, and follows new messages again", async () => {
    const actions = createRef<MessageListActions>();
    let items = conversation(1000, 0, true);
    const { scroller, rerender } = await render(<Chat items={items} actionsRef={actions} />);
    await scrollTo(scroller, 0);
    await act(async () => actions.current!.jumpToNewest());
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    const newest = document.getElementById("m999")!.getBoundingClientRect();
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    expect(newest.bottom).toBeCloseTo(scroller.getBoundingClientRect().bottom - parseFloat(getComputedStyle(content).paddingBottom), 0);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    items = [...items, { id: 1000, text: "Message 1000" }];
    await rerender(<Chat items={items} actionsRef={actions} />);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    // From far up again, with a message arriving before the browser reports the jump's scroll: followed too.
    await scrollTo(scroller, 0);
    items = [...items, { id: 1001, text: "Message 1001" }];
    await act(async () => {
      actions.current!.jumpToNewest();
      roots.at(-1)!.render(<Chat items={items} actionsRef={actions} />);
    });
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    items = items.slice(0, -1);
    await rerender(<Chat items={items} actionsRef={actions} />);
    // The button does the same, and gives the newest message focus.
    await scrollTo(scroller, 0);
    await userEvent.click(page.getByRole("button", { name: "Jump to latest" }));
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(document.activeElement).toBe(document.getElementById("m1000"));
  });

  it("reveals a message that is not drawn, by its id, in the middle of the view, and focuses it when asked", async () => {
    const actions = createRef<MessageListActions>();
    const { scroller } = await render(<Chat items={conversation(1000, 0, true)} actionsRef={actions} />);
    expect(document.getElementById("m120")).toBeNull();
    let found = Promise.resolve(false);
    await act(async () => void (found = actions.current!.reveal("m120")));
    expect(await found).toBe(true);
    await settle(scroller);
    expect(Math.abs(offCentre(scroller, "m120"))).toBeLessThanOrEqual(ROUNDING);
    expect(document.activeElement).toBe(document.body);
    // The list stops following new messages there.
    expect(distanceFromBottom(scroller)).toBeGreaterThan(1000);
    await act(async () => void actions.current!.reveal("m700", { focus: true, block: "start" }));
    await settle(scroller);
    expect(document.activeElement).toBe(document.getElementById("m700"));
    expect(Math.abs(document.getElementById("m700")!.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8)).toBeLessThanOrEqual(ROUNDING);
    // In a whole list too.
    const whole = createRef<MessageListActions>();
    const other = await render(<Chat items={conversation(30)} actionsRef={whole} windowing={false} />);
    await act(async () => void whole.current!.reveal("m3", { focus: true }));
    await settle(other.scroller);
    expect(Math.abs(offCentre(other.scroller, "m3"))).toBeLessThanOrEqual(ROUNDING);
    expect(document.activeElement).toBe(document.getElementById("m3"));
  });

  it("reveals a row component that takes no id by its key, and opens at one by its key, resolving once it is in place", async () => {
    // An app's row: memoized, keyed by the message's id, taking no id prop itself; the id it gives Message is its own.
    function Row({ item }: { item: Item }) {
      return (
        <Message id={`row-${item.id}`} role={item.id % 2 ? "assistant" : "user"} name="Ana">
          {item.text}
        </Message>
      );
    }
    const actions = createRef<MessageListActions>();
    const rows = (anchor?: string) => (
      <MessageList label="Conversation" style={{ height: 400, width: 360 }} actionsRef={actions} initialAnchor={anchor}>
        {[<p key="older=1">Older messages load above.</p>, ...conversation(1000, 0, true).map((item) => <Row key={`m:${item.id}`} item={item} />)]}
      </MessageList>
    );
    const { scroller } = await render(rows("m:300"));
    expect(Math.abs(offCentre(scroller, "row-300"))).toBeLessThanOrEqual(ROUNDING);
    // By key, though the row takes no id and is not drawn; resolved once it is drawn, in place and focused.
    expect(document.getElementById("row-700")).toBeNull();
    let found = Promise.resolve(false);
    await act(async () => void (found = actions.current!.reveal("m:700", { focus: true })));
    expect(await found).toBe(true);
    expect(document.activeElement?.id).toBe("row-700");
    expect(inView(scroller, "row-700")).toBe(true);
    // By the id its row gives Message, once drawn.
    await act(async () => void (found = actions.current!.reveal("row-701", { block: "start" })));
    expect(await found).toBe(true);
    // A child that holds no message, by its key: shown itself.
    await act(async () => void (found = actions.current!.reveal("older=1", { block: "start" })));
    expect(await found).toBe(true);
    await settle(scroller);
    const older = [...scroller.querySelectorAll("p")].find((node) => node.textContent === "Older messages load above.")!;
    expect(Math.abs(older.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8)).toBeLessThanOrEqual(ROUNDING);
    // A reveal another takes the place of says so.
    let first = Promise.resolve(true);
    await act(async () => {
      first = actions.current!.reveal("m:500");
      found = actions.current!.reveal("m:900");
    });
    expect(await first).toBe(false);
    expect(await found).toBe(true);
    await settle(scroller);
    expect(inView(scroller, "row-900")).toBe(true);
  });

  it("keeps a heading revealed far below the messages drawn in place while the messages around it are measured", async () => {
    const actions = createRef<MessageListActions>();
    const { scroller } = await render(
      <Chat items={conversation(600, 0, true)} actionsRef={actions} before={(id) => (id === 400 ? <p key="day" id="day-400">Tuesday</p> : null)} />,
    );
    // From the top, where the messages drawn are all above where the heading goes.
    await scrollTo(scroller, 0);
    await act(async () => void actions.current!.reveal("day-400"));
    await settle(scroller);
    expect(Math.abs(offCentre(scroller, "day-400"))).toBeLessThanOrEqual(ROUNDING);
  });

  it("holds the reader's place by the messages when a heading that stays put in the view comes with them, as one fixed there would", async () => {
    // One message taller than the view fills it, with the next just below. A heading that does not move with the content shows too.
    const tall = "A long message. ".repeat(60);
    const items = (above: string): Item[] => conversation(600).map((item) => (item.id === 300 ? { ...item, text: tall } : item.id === 299 ? { ...item, text: above } : item));
    const actions = createRef<MessageListActions>();
    const chat = (above: string, headingTop: number) => (
      <Chat items={items(above)} actionsRef={actions} before={(id) => (id === 300 ? <p key="day" id="day-300" style={{ position: "fixed", top: headingTop }}>Tuesday</p> : null)} />
    );
    const { scroller, rerender } = await render(chat("Short.", 0));
    const view = scroller.getBoundingClientRect();
    await rerender(chat("Short.", view.top + 20));
    await act(async () => void actions.current!.reveal("m300"));
    await settle(scroller);
    const filler = () => document.getElementById("m300")!.getBoundingClientRect();
    await scrollTo(scroller, scroller.scrollTop + (filler().top - view.top) + 100);
    expect(filler().top).toBeLessThan(view.top);
    expect(filler().bottom).toBeGreaterThan(view.bottom);
    expect(document.getElementById("day-300")!.getBoundingClientRect().top).toBeGreaterThan(view.top);
    const top = filler().top;
    const height = scroller.scrollHeight;
    // The message above grows: the filler goes down with everything below it, and the list scrolls to hold it where it was.
    await rerender(chat("A message that grows. ".repeat(40), view.top + 20));
    expect(scroller.scrollHeight).toBeGreaterThan(height + 100);
    expect(Math.abs(filler().top - top)).toBeLessThanOrEqual(ROUNDING);
  });

  it("holds a heading that shows alone in the view, not the messages below it, when the heading grows", async () => {
    const actions = createRef<MessageListActions>();
    const chat = (height: number) => (
      <Chat items={conversation(600)} actionsRef={actions} before={(id) => (id === 300 ? <p key="day" id="day-300" style={{ margin: 0, height }}>Tuesday</p> : null)} />
    );
    const { scroller, rerender } = await render(chat(900));
    await act(async () => void actions.current!.reveal("m300"));
    await settle(scroller);
    const view = scroller.getBoundingClientRect();
    const heading = () => document.getElementById("day-300")!.getBoundingClientRect();
    // The view sits inside the heading, with the next message a little below it: the only message drawn near is not in view.
    await scrollTo(scroller, scroller.scrollTop + (heading().top - view.top) + 200);
    expect(heading().top).toBeLessThan(view.top);
    expect(heading().bottom).toBeGreaterThan(view.bottom);
    const before = scroller.scrollTop;
    await rerender(chat(1200));
    await settle(scroller);
    // The heading is what the reader is reading: its growth below them moves them nowhere.
    expect(Math.abs(scroller.scrollTop - before)).toBeLessThanOrEqual(ROUNDING);
  });

  it("reveals nothing, and says so, for an id no message has", async () => {
    const actions = createRef<MessageListActions>();
    const { scroller } = await render(<Chat items={conversation(200)} actionsRef={actions} />);
    const top = scroller.scrollTop;
    expect(await actions.current!.reveal("nowhere")).toBe(false);
    await settle(scroller);
    expect(scroller.scrollTop).toBe(top);
    // Nor does it take the place of a reveal on its way.
    let pending = Promise.resolve(false);
    await act(async () => {
      pending = actions.current!.reveal("m50");
      void actions.current!.reveal("nowhere");
    });
    expect(await pending).toBe(true);
  });

  it("reveals a message once it goes in, and gives up on one deleted before it shows", async () => {
    const actions = createRef<MessageListActions>();
    let items = conversation(40, 100);
    const { scroller } = await render(<Chat items={items} actionsRef={actions} windowing={false} />);
    // Deleted in the same render it was asked for: the list stays at its end, following, and the reveal says it found nothing.
    let gone = Promise.resolve(true);
    await act(async () => {
      gone = actions.current!.reveal("m110");
      roots.at(-1)!.render(<Chat items={items.filter((item) => item.id !== 110)} actionsRef={actions} windowing={false} />);
    });
    expect(await gone).toBe(false);
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    // A page of older messages goes into a whole list a few at a time: the oldest shows once it is in.
    // Frames are held while the page goes in, so the oldest has not gone in yet however slow the runner (#789).
    items = [...conversation(100), ...items];
    const frames = holdFrames();
    await act(async () => roots.at(-1)!.render(<Chat items={items} actionsRef={actions} windowing={false} />));
    expect(document.getElementById("m0")).toBeNull();
    await act(async () => void actions.current!.reveal("m0", { focus: true }));
    expect(document.getElementById("m0")).toBeNull();
    frames.release();
    await expect.poll(() => document.activeElement?.id).toBe("m0");
    await settle(scroller);
    expect(inView(scroller, "m0")).toBe(true);
  });

  it("reveals a message by an id inside it, or what starts the conversation, and leaves one in view where it is with block nearest", async () => {
    const actions = createRef<MessageListActions>();
    const items = conversation(600, 0, true).map((item) => (item.id === 50 ? { ...item, text: "See the recipe" } : item));
    // Takes an id, and puts it on no element.
    function Pinned(props: { id: string }) {
      return <p data-pinned={props.id.length}>Pinned: the recipe.</p>;
    }
    const { scroller } = await render(
      <Chat
        items={items}
        actionsRef={actions}
        first={<p id="start">The start of your conversation with Ouro.</p>}
        before={(id) =>
          id === 50 ? (
            <Pinned key="pinned" id="pinned" />
          ) : id === 51 ? (
            <p key="code" id="code-51">
              Code from Message 51
            </p>
          ) : id === 598 ? (
            <p key="note">
              <span id="note-598">A note</span> on Message 598
            </p>
          ) : null
        }
      />,
    );
    // An id deep inside what a child draws, found while it is drawn, as the newest messages are.
    await act(async () => void actions.current!.reveal("note-598"));
    await settle(scroller);
    expect(Math.abs(offCentre(scroller, "note-598"))).toBeLessThanOrEqual(ROUNDING);
    // Not drawn, and on an element the child draws: shown at the top of the view, clear of its edge.
    await act(async () => void actions.current!.reveal("start", { block: "start" }));
    await settle(scroller);
    expect(Math.abs(document.getElementById("start")!.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8)).toBeLessThanOrEqual(ROUNDING);
    // Below the view, with block nearest: scrolled up only as far as it takes.
    await act(async () => void actions.current!.reveal("m300", { block: "nearest" }));
    await settle(scroller);
    const bottom = document.getElementById("m300")!.getBoundingClientRect().bottom;
    expect(Math.abs(bottom - (scroller.getBoundingClientRect().bottom - 8))).toBeLessThanOrEqual(ROUNDING);
    // In view already: nothing moves.
    await act(async () => void actions.current!.reveal("m300"));
    await settle(scroller);
    const top = scroller.scrollTop;
    await act(async () => void actions.current!.reveal("m300", { block: "nearest" }));
    await settle(scroller);
    expect(Math.abs(scroller.scrollTop - top)).toBeLessThanOrEqual(ROUNDING);
    // An id inside what a child draws, found while it is drawn.
    await act(async () => void actions.current!.reveal("code-51"));
    await settle(scroller);
    expect(Math.abs(offCentre(scroller, "code-51"))).toBeLessThanOrEqual(ROUNDING);
    // A child that takes an id and draws no element with it: the list finds no element to show, moves nothing, and says so.
    const still = scroller.scrollTop;
    let found = Promise.resolve(true);
    await act(async () => void (found = actions.current!.reveal("pinned")));
    expect(await found).toBe(false);
    await settle(scroller);
    expect(scroller.scrollTop).toBe(still);
  });

  it("shows the quoted message far up the conversation when the reader presses its quote", async () => {
    const actions = createRef<MessageListActions>();
    const items = [...conversation(800, 0, true), { id: 800, text: "Yes, that one.", quote: 42 }];
    const { scroller } = await render(<Chat items={items} actionsRef={actions} onQuote={(id) => actions.current!.reveal(`m${id}`, { focus: true })} />);
    await userEvent.click(page.getByRole("button", { name: /Reply to Ana/ }));
    await settle(scroller);
    expect(document.activeElement).toBe(document.getElementById("m42"));
    expect(Math.abs(offCentre(scroller, "m42"))).toBeLessThanOrEqual(ROUNDING);
  });

  it("finds a message by its text among the app's messages, which the page does not hold, and reveals it", async () => {
    const actions = createRef<MessageListActions>();
    const items = conversation(1500, 0, true).map((item) => (item.id === 77 ? { ...item, text: "The ferry leaves at noon." } : item));
    const { scroller } = await render(<Chat items={items} actionsRef={actions} />);
    // The page holds only what is drawn, so the app searches its own messages.
    expect(scroller.textContent).not.toContain("ferry");
    const match = items.find((item) => item.text.includes("ferry"))!;
    await act(async () => void actions.current!.reveal(`m${match.id}`));
    await settle(scroller);
    expect(inView(scroller, "m77")).toBe(true);
    expect(scroller.textContent).toContain("ferry");
  });

  it("opens at an initialAnchor far up the conversation, never drawing the newest first", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    // What the first draw shows: the anchor, in the list's view, before the browser paints.
    let first = Number.NaN;
    let around = false;
    const observer = new MutationObserver(() => {
      const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]");
      if (!scroller || !Number.isNaN(first) || !document.getElementById("m200")) return;
      first = Math.abs(offCentre(scroller, "m200"));
      // The messages either side are drawn with it, filling the view.
      const view = scroller.getBoundingClientRect();
      const drawn = messages(scroller).map((node) => node.getBoundingClientRect());
      around = drawn[0]!.top <= view.top && drawn.filter((box) => box.top < view.bottom).at(-1)!.bottom >= view.bottom;
    });
    observer.observe(host, { childList: true, subtree: true });
    await act(async () => root.render(<Chat items={conversation(2000, 0, true)} initialAnchor="m200" />));
    observer.disconnect();
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await settle(scroller);
    expect(first).toBeLessThanOrEqual(ROUNDING);
    expect(around).toBe(true);
    expect(Math.abs(offCentre(scroller, "m200"))).toBeLessThanOrEqual(ROUNDING);
    expect(distanceFromBottom(scroller)).toBeGreaterThan(10_000);
  });

  it("opens at its first message when initialAnchor names it", async () => {
    const { scroller } = await render(<Chat items={conversation(2000, 0, true)} initialAnchor="m0" />);
    expect(inView(scroller, "m0")).toBe(true);
    expect(scroller.scrollTop).toBeLessThanOrEqual(ROUNDING);
  });

  it("re-opens at the initialAnchor that comes with another conversation, with no remount, and at its newest without one", async () => {
    const { host, scroller, rerender } = await render(<Chat conversation="a" items={conversation(2000, 0, true)} />);
    await scrollTo(scroller, 8000);
    // What the switch's first draw shows: the anchor, in the list's view, before the browser paints.
    let first = Number.NaN;
    let around = false;
    const observer = new MutationObserver(() => {
      if (!Number.isNaN(first) || !document.getElementById("m2200")) return;
      first = Math.abs(offCentre(scroller, "m2200"));
      const view = scroller.getBoundingClientRect();
      const drawn = messages(scroller).map((node) => node.getBoundingClientRect());
      around = drawn[0]!.top <= view.top && drawn.filter((box) => box.top < view.bottom).at(-1)!.bottom >= view.bottom;
    });
    observer.observe(host, { childList: true, subtree: true });
    await rerender(<Chat conversation="b" items={conversation(2000, 2000, true)} initialAnchor="m2200" />);
    observer.disconnect();
    expect(host.querySelector("[data-ouro-message-list-scroller]")).toBe(scroller);
    expect(first).toBeLessThanOrEqual(ROUNDING);
    expect(around).toBe(true);
    expect(Math.abs(offCentre(scroller, "m2200"))).toBeLessThanOrEqual(ROUNDING);
    expect(distanceFromBottom(scroller)).toBeGreaterThan(10_000);
    await rerender(<Chat conversation="c" items={conversation(300, 4000)} />);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(inView(scroller, "m4299")).toBe(true);
  });

  it("moves focus to the first message with Home and back to the newest with End, drawing the message it reaches", async () => {
    const { scroller } = await render(<Chat items={conversation(1000, 0, true)} first={<p>The start of your conversation with Ouro.</p>} />);
    await act(async () => document.getElementById("m999")!.focus());
    await userEvent.keyboard("{Home}");
    await settle(scroller);
    expect(document.activeElement).toBe(document.getElementById("m0"));
    expect(inView(scroller, "m0")).toBe(true);
    // What starts the conversation is no message: the count leaves it out once it is drawn.
    expect(document.getElementById("m0")!.getAttribute("aria-posinset")).toBe("1");
    expect(document.getElementById("m0")!.getAttribute("aria-setsize")).toBe("1000");
    await userEvent.keyboard("{End}");
    await settle(scroller);
    expect(document.activeElement).toBe(document.getElementById("m999"));
    expect(inView(scroller, "m999")).toBe(true);
    expect(document.getElementById("m999")!.getAttribute("aria-posinset")).toBe("1000");
    // Past the newest, a page down goes nowhere.
    await userEvent.keyboard("{PageDown}");
    expect(document.activeElement).toBe(document.getElementById("m999"));
    // Known now to hold no message, what starts the conversation is passed over at once.
    await userEvent.keyboard("{Home}");
    await settle(scroller);
    expect(document.activeElement).toBe(document.getElementById("m0"));
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(document.getElementById("m0"));
  });

  it("walks up past the messages first drawn with the Up arrow, each one drawn and shown as focus reaches it", async () => {
    const { scroller } = await render(<Chat items={conversation(400, 0, true)} />);
    await act(async () => document.getElementById("m399")!.focus());
    for (let step = 1; step <= 40; step++) {
      await userEvent.keyboard("{ArrowUp}");
      await expect.poll(() => document.activeElement?.id).toBe(`m${399 - step}`);
    }
    await settle(scroller);
    expect(inView(scroller, "m359")).toBe(true);
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => document.activeElement?.id).toBe("m360");
  });

  it("keeps the message with focus drawn, and focus on it, as the reader scrolls far away", async () => {
    const { scroller } = await render(<Chat items={conversation(1000, 0, true)} />);
    await act(async () => document.getElementById("m995")!.focus());
    await scrollTo(scroller, 0);
    expect(document.getElementById("m995")).not.toBeNull();
    expect(document.activeElement).toBe(document.getElementById("m995"));
    expect(scroller.scrollTop).toBe(0);
  });

  it("announces a new message once, and never a message drawn again as the reader scrolls", async () => {
    let items = conversation(500, 0, true);
    const { scroller, rerender, live } = await render(<Chat items={items} />);
    const spoken = recordAnnouncements(live);
    await scrollTo(scroller, 0);
    await scrollTo(scroller, scroller.scrollHeight);
    expect(spoken).toEqual([]);
    items = [...items, { id: 501, text: "Preheat the oven." }];
    await rerender(<Chat items={items} />);
    await expect.poll(() => spoken.length).toBe(1);
    expect(spoken).toEqual(["Ouro: Preheat the oven."]);
    // Scrolled far up, two arrive at once: both are heard, and drawing the end again later says nothing more.
    await scrollTo(scroller, 0);
    items = [...items, { id: 503, text: "Then the tray." }, { id: 505, text: "Then the timer." }];
    await rerender(<Chat items={items} />);
    await expect.poll(() => spoken.length).toBe(3);
    expect(spoken).toEqual(["Ouro: Preheat the oven.", "Ouro: Then the tray.", "Ouro: Then the timer."]);
    await scrollTo(scroller, scroller.scrollHeight);
    expect(spoken).toHaveLength(3);
    // The newest going, far up the conversation, draws the one before it again, which is not new.
    await scrollTo(scroller, 0);
    await rerender(<Chat items={items.slice(0, -1)} />);
    expect(document.getElementById("m503")).not.toBeNull();
    expect(spoken).toHaveLength(3);
  });

  it("moves past day headings with the arrow keys, drawing the message it reaches, and counts only messages", async () => {
    const items = conversation(1000, 0, true);
    const day = (id: number) => (id % 10 === 0 ? <p key={`day-${id}`}>Day {id / 10}</p> : null);
    function Typing() {
      return null;
    }
    const { scroller } = await render(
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
    // Opened far up, the newest is drawn alone at the end; focus on it, from code that does not scroll to it.
    expect(document.getElementById("m998")).toBeNull();
    await act(async () => document.getElementById("m999")!.focus({ preventScroll: true }));
    // Up: past what draws nothing, to the message before, drawn and shown as it takes focus.
    await userEvent.keyboard("{ArrowUp}");
    await expect.poll(() => document.activeElement?.id).toBe("m998");
    await settle(scroller);
    expect(inView(scroller, "m998")).toBe(true);
    // Up across a day's heading.
    for (let step = 0; step < 9; step++) await userEvent.keyboard("{ArrowUp}");
    await expect.poll(() => document.activeElement?.id).toBe("m989");
    await userEvent.keyboard("{ArrowUp}");
    await expect.poll(() => document.activeElement?.id).toBe("m988");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    await expect.poll(() => document.activeElement?.id).toBe("m990");
    // The headings drawn so far are counted out: the count reaches 1,000 once every one has been drawn.
    expect(Number(document.getElementById("m990")!.getAttribute("aria-setsize"))).toBeLessThan(1100);
    expect(Number(document.getElementById("m990")!.getAttribute("aria-setsize"))).toBeGreaterThanOrEqual(1000);
  });

  it("counts each message of a child that holds two, and moves between them", async () => {
    const items = conversation(200);
    const actions = createRef<MessageListActions>();
    const { scroller } = await render(
      <MessageList label="Conversation" style={{ height: 400, width: 360 }} actionsRef={actions}>
        {items.map((item) =>
          item.id === 198 ? (
            <div key="pair" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <Message id="m198" role="user" name="Ana">
                {item.text}
              </Message>
              <Message id="m198b" role="user" name="Ana">
                And another thing.
              </Message>
            </div>
          ) : (
            <Message key={item.id} id={`m${item.id}`} role={item.id % 2 ? "assistant" : "user"} name="Ana">
              {item.text}
            </Message>
          ),
        )}
      </MessageList>,
    );
    expect(document.getElementById("m198b")!.getAttribute("aria-posinset")).toBe("200");
    expect(document.getElementById("m199")!.getAttribute("aria-posinset")).toBe("201");
    expect(document.getElementById("m199")!.getAttribute("aria-setsize")).toBe("201");
    await act(async () => document.getElementById("m199")!.focus());
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement?.id).toBe("m198b");
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement?.id).toBe("m198");
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement?.id).toBe("m198b");
    await settle(scroller);
    // Revealed by the second's id, that one; by the child's key, its first.
    await act(async () => void actions.current!.reveal("m198b", { focus: true }));
    await expect.poll(() => document.activeElement?.id).toBe("m198b");
    await act(async () => void actions.current!.reveal("pair", { focus: true }));
    await expect.poll(() => document.activeElement?.id).toBe("m198");
  });

  it("keeps drawing what is near the view when the messages it drew are deleted", async () => {
    const items = conversation(400, 0, true);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await scrollTo(scroller, 0);
    await rerender(<Chat items={items.slice(30)} />);
    await scrollTo(scroller, 0);
    expect(ids(scroller)[0]).toBe(30);
    expect(inView(scroller, "m30")).toBe(true);
  });

  it("waits to measure while inside a hidden panel, and windows once it shows", async () => {
    const panel = document.createElement("div");
    panel.hidden = true;
    document.body.append(panel);
    mounted.push(panel);
    const root = createRoot(panel);
    roots.push(root);
    await act(async () => root.render(<Chat items={conversation(500, 0, true)} />));
    const scroller = panel.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await act(async () => void scroller.dispatchEvent(new Event("scroll")));
    expect(messages(scroller).length).toBeLessThan(40);
    await act(async () => void (panel.hidden = false));
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(inView(scroller, "m499")).toBe(true);
    expect(messages(scroller).length).toBeLessThan(60);
  });

  it("still windows a long list with stray text among its messages", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { scroller } = await render(
      <MessageList label="Conversation" style={{ height: 400, width: 360 }}>
        {"Older messages"}
        {conversation(100).map((item) => (
          <Message key={item.id} id={`m${item.id}`} role="user" name="Ana">
            {item.text}
          </Message>
        ))}
      </MessageList>,
    );
    expect(warn).toHaveBeenCalled();
    expect(messages(scroller).length).toBeLessThan(60);
    expect(inView(scroller, "m99")).toBe(true);
  });

  it("keeps a button before the messages drawn, and focus on it, as older messages load below it", async () => {
    let items = conversation(200, 0, true);
    const loadOlder = <button key="older">Load older messages</button>;
    const { scroller, rerender } = await render(<Chat items={items} first={loadOlder} />);
    await scrollTo(scroller, 0);
    await act(async () => page.getByRole("button", { name: "Load older messages" }).element().focus());
    // Older history goes in between the button and the messages, and the reader's place holds: the button is far above.
    items = [...conversation(300, -300, true), ...items];
    await rerender(<Chat items={items} first={loadOlder} />);
    expect(document.activeElement?.textContent).toBe("Load older messages");
    expect(scroller.scrollTop).toBeGreaterThan(10_000);
  });

  it("draws only the window of a page of older messages that goes in after a first child that is no message, above a reader at the top", async () => {
    const renders = new Set<number>();
    function Counted({ id }: { id: number }) {
      renders.add(id);
      return (
        <Message id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"}>
          {`Message ${id}`}
        </Message>
      );
    }
    const list = (from: number, count: number) => (
      <MessageList label="Conversation" style={{ height: 400, width: 360 }}>
        <p key="start">The start of the conversation</p>
        {Array.from({ length: count }, (_, offset) => (
          <Counted key={from + offset} id={from + offset} />
        ))}
      </MessageList>
    );
    const { scroller, rerender } = await render(list(0, 100));
    await scrollTo(scroller, 0);
    const reading = firstVisible(scroller);
    renders.clear();
    await rerender(list(-60, 160));
    // The page goes in as space: of its 60 rows, only those the view and its overscan reach draw.
    expect([...renders].filter((id) => id < 0).length).toBeLessThan(30);
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(ROUNDING);
  });

  it("announces a reply that finishes streaming out of view, though a newer message came after it", async () => {
    let items = [...conversation(300, 0, true), { id: 301, text: "Thinking", streaming: true }];
    const { scroller, rerender, live } = await render(<Chat items={items} />);
    const spoken = recordAnnouncements(live);
    items = [...items, { id: 302, text: "Never mind." }];
    await rerender(<Chat items={items} />);
    await scrollTo(scroller, 0);
    expect(document.getElementById("m301")).not.toBeNull();
    items = items.map((item) => (item.id === 301 ? { id: 301, text: "Done thinking." } : item));
    await rerender(<Chat items={items} />);
    await expect.poll(() => spoken.length).toBe(1);
    expect(spoken).toEqual(["Ouro: Done thinking."]);
    // Heard, it is drawn no longer.
    await expect.poll(() => document.getElementById("m301")).toBeNull();
  });

  it("scrolls through a message taller than the list with the arrow keys before moving on", async () => {
    const items = conversation(300, 0, true).map((item) => (item.id === 150 ? { ...item, text: "A long reply. ".repeat(400) } : item));
    const actions = createRef<MessageListActions>();
    const { scroller } = await render(<Chat items={items} actionsRef={actions} />);
    await act(async () => void actions.current!.reveal("m150", { focus: true, block: "start" }));
    await settle(scroller);
    const top = scroller.scrollTop;
    await userEvent.keyboard("{ArrowDown}");
    await settle(scroller);
    expect(document.activeElement?.id).toBe("m150");
    expect(scroller.scrollTop - top).toBeCloseTo(40, 0);
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    await settle(scroller);
    expect(document.activeElement?.id).toBe("m149");
  });

  it("opens a conversation that fills a list holding only a greeting at its end, drawing only the newest", async () => {
    const greeting = <p key="greeting">Ask Ouro anything.</p>;
    const { scroller, host, rerender } = await render(<Chat items={[]} first={greeting} />);
    let added = 0;
    const counting = new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) if (node instanceof Element) added += node.querySelectorAll('[data-ouro="message"]').length;
    });
    counting.observe(host, { childList: true, subtree: true });
    await rerender(<Chat items={conversation(2000, 0, true)} first={greeting} />);
    counting.disconnect();
    expect(added).toBeLessThan(60);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
  });

  it("moves focus to the message now in the place of a focused message that is deleted, wherever the window has gone", async () => {
    let items = conversation(1000, 0, true);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await act(async () => document.getElementById("m999")!.focus());
    for (let step = 0; step < 5; step++) await userEvent.keyboard("{ArrowUp}");
    await expect.poll(() => document.activeElement?.id).toBe("m994");
    await settle(scroller);
    items = items.filter((item) => item.id !== 994);
    await rerender(<Chat items={items} />);
    expect(document.activeElement?.id).toBe("m995");
    // And again, focus where the list put it.
    items = items.filter((item) => item.id !== 995);
    await rerender(<Chat items={items} />);
    await expect.poll(() => document.activeElement?.id).toBe("m996");
    items = [...items.slice(0, -4), { id: 995, text: "Message 995" }, ...items.slice(-4)];
    await rerender(<Chat items={items} />);
    // Scrolled far from it, the message in its place is drawn first.
    await act(async () => void document.getElementById("m995")!.focus());
    await scrollTo(scroller, 0);
    items = items.filter((item) => item.id !== 995);
    await rerender(<Chat items={items} />);
    await expect.poll(() => document.activeElement?.id).toBe("m996");
    expect(inView(scroller, "m996")).toBe(true);
    // Messages not drawn deleted far above, then the focused one: focus goes to the one after it.
    items = items.filter((item) => item.id > 20);
    await rerender(<Chat items={items} />);
    items = items.filter((item) => item.id !== 996);
    await rerender(<Chat items={items} />);
    await expect.poll(() => document.activeElement?.id).toBe("m997");
    // The newest deleted while focused: focus goes to the newest left.
    await act(async () => document.getElementById("m999")!.focus());
    items = items.filter((item) => item.id !== 999);
    await rerender(<Chat items={items} />);
    await expect.poll(() => document.activeElement?.id).toBe("m998");
  });

  it("follows the message the reader sends after code took the list to its end in the same moment", async () => {
    let items = conversation(500, 0, true);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await scrollTo(scroller, 0);
    items = [...items, { id: 500, text: "Sent from far up." }];
    await act(async () => {
      scroller.scrollTop = scroller.scrollHeight;
      roots.at(-1)!.render(<Chat items={items} />);
    });
    await rerender(<Chat items={items} />);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(inView(scroller, "m500")).toBe(true);
  });

  it("announces a reply far up the conversation that streams again, once it finishes", async () => {
    let items = conversation(300, 0, true);
    const { scroller, rerender, live } = await render(<Chat items={items} />);
    const spoken = recordAnnouncements(live);
    await scrollTo(scroller, 0);
    expect(document.getElementById("m151")).toBeNull();
    // Regenerated where the reader is not: it streams, then finishes.
    items = items.map((item) => (item.id === 151 ? { id: 151, text: "Thinking", streaming: true } : item));
    await rerender(<Chat items={items} />);
    items = items.map((item) => (item.id === 151 ? { id: 151, text: "A better answer." } : item));
    await rerender(<Chat items={items} />);
    await expect.poll(() => spoken.length).toBe(1);
    expect(spoken).toEqual(["Ouro: A better answer."]);
  });

  it("announces both of two replies that finish streaming out of view", async () => {
    let items = [...conversation(300, 0, true), { id: 301, text: "One", streaming: true }, { id: 303, text: "Two", streaming: true }];
    const { scroller, rerender, live } = await render(<Chat items={items} />);
    const spoken = recordAnnouncements(live);
    items = [...items, { id: 304, text: "Never mind." }];
    await rerender(<Chat items={items} />);
    await scrollTo(scroller, 0);
    items = items.map((item) => (item.id === 301 || item.id === 303 ? { id: item.id, text: `Done ${item.id}.` } : item));
    await rerender(<Chat items={items} />);
    await expect.poll(() => spoken.length).toBe(2);
    expect(spoken).toEqual(["Ouro: Done 301.", "Ouro: Done 303."]);
  });

  it("hears both of two messages that are the first to arrive, far up the conversation", async () => {
    // Opened far up, at a message found by search: nothing has come or gone since it opened.
    let items = conversation(300, 0, true);
    const { rerender, live } = await render(<Chat items={items} initialAnchor="m40" />);
    const spoken = recordAnnouncements(live);
    items = [...items, { id: 301, text: "Then the tray." }, { id: 303, text: "Then the timer." }];
    await rerender(<Chat items={items} initialAnchor="m40" />);
    await expect.poll(() => spoken.length).toBe(2);
    expect(spoken).toEqual(["Ouro: Then the tray.", "Ouro: Then the timer."]);
  });

  it("draws what a taller view reaches as the list grows taller, scrolled up", async () => {
    const { scroller, host } = await render(<Chat items={conversation(1000, 0, true)} />);
    await scrollTo(scroller, scroller.scrollHeight / 2);
    const list = host.querySelector<HTMLElement>('[data-ouro="message-list"]')!;
    await act(async () => void (list.style.height = "2400px"));
    await settle(scroller);
    const view = scroller.getBoundingClientRect();
    const drawn = messages(scroller).filter((message) => message.id !== "m999");
    expect(drawn.at(-1)!.getBoundingClientRect().bottom).toBeGreaterThan(view.bottom + 800 - 16 - 1);
  });

  it("draws exactly the band, though the messages far from the end are much longer than the first guess", async () => {
    // Long messages early in the conversation, short ones late: the first guess, from the end, is far too short for the start.
    const items = conversation(1000).map((item) => (item.id < 700 ? { ...item, text: `Message ${item.id}${" a long early message".repeat(20)}` } : item));
    const { scroller } = await render(<Chat items={items} />);
    for (const top of [scroller.scrollHeight / 3, scroller.scrollHeight / 2]) {
      await scrollTo(scroller, top);
      expectBand(scroller, [999]);
    }
  });

  it("scrolls only as far as it takes for a message revealed nearest, at either edge, and to the top of a tall one, in a list down the page", async () => {
    const actions = createRef<MessageListActions>();
    const items = conversation(400, 0, true).map((item) => (item.id === 150 ? { ...item, text: "A long reply. ".repeat(400) } : item));
    const { scroller } = await render(
      <div style={{ paddingTop: 37 }}>
        <Chat items={items} actionsRef={actions} />
      </div>,
    );
    const view = () => scroller.getBoundingClientRect();
    const box = (id: string) => document.getElementById(id)!.getBoundingClientRect();
    const reveal = async (id: string, block: "start" | "nearest") => {
      await act(async () => void actions.current!.reveal(id, { block }));
      await settle(scroller);
    };
    // At its top, clear of the edge; then nudged up past it, back to it.
    await reveal("m300", "start");
    expect(Math.abs(box("m300").top - view().top - 8)).toBeLessThanOrEqual(ROUNDING);
    await scrollTo(scroller, scroller.scrollTop + 4);
    await reveal("m300", "nearest");
    expect(Math.abs(box("m300").top - view().top - 8)).toBeLessThanOrEqual(ROUNDING);
    // From above, to its bottom, clear of the edge; then nudged down past it, back to it.
    await reveal("m306", "nearest");
    expect(Math.abs(box("m306").bottom - view().bottom + 8)).toBeLessThanOrEqual(ROUNDING);
    await scrollTo(scroller, scroller.scrollTop - 4);
    await reveal("m306", "nearest");
    expect(Math.abs(box("m306").bottom - view().bottom + 8)).toBeLessThanOrEqual(ROUNDING);
    // Taller than the list: its top, from below as from above.
    await reveal("m120", "start");
    await reveal("m150", "nearest");
    expect(Math.abs(box("m150").top - view().top - 8)).toBeLessThanOrEqual(ROUNDING);
  });

  it("reveals a message nearly as tall as the list from its top, from below, so its start shows clear of the edge", async () => {
    const actions = createRef<MessageListActions>();
    const { scroller } = await render(<Chat items={conversation(400, 0, true)} actionsRef={actions} />);
    await act(async () => void actions.current!.reveal("m300", { block: "start" }));
    await settle(scroller);
    // Taller than the view less its two margins, but not taller than the view.
    const room = scroller.clientHeight;
    const message = document.getElementById("m300")!;
    message.style.height = `${room - 4}px`;
    await settle(scroller);
    // Up a screen and a bit, so it lies below the view, still drawn.
    await scrollTo(scroller, scroller.scrollTop - room - 100);
    expect(message.getBoundingClientRect().top).toBeGreaterThan(scroller.getBoundingClientRect().bottom);
    await act(async () => void actions.current!.reveal("m300", { block: "nearest" }));
    await settle(scroller);
    expect(Math.abs(message.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8)).toBeLessThanOrEqual(ROUNDING);
  });

  it("places the band by a child that draws a box, not by one first in the list that draws nothing, in a list down the page", async () => {
    function Nothing() {
      return null;
    }
    const { scroller } = await render(
      <div style={{ paddingTop: 300 }}>
        <Chat items={conversation(400, 0, true)} first={<Nothing key="intro" />} />
      </div>,
    );
    await scrollTo(scroller, 0);
    const drawn = ids(scroller).filter((id) => id !== 399);
    expect(drawn[0]).toBe(0);
    expect(drawn).toEqual(drawn.map((_, index) => index));
    const view = scroller.getBoundingClientRect();
    const last = document.getElementById(`m${drawn.at(-1)}`)!.getBoundingClientRect();
    // Within a gap of the overscan's edge: the list counts a gap before the first message, which the empty child leaves out.
    expect(last.top).toBeLessThan(view.bottom + 800 + 16);
    expect(last.bottom + 16).toBeGreaterThanOrEqual(view.bottom + 800 - 1);
  });

  it("leaves Jump to latest hidden when jumpToNewest runs at the end", async () => {
    const actions = createRef<MessageListActions>();
    const { scroller } = await render(<Chat items={conversation(300, 0, true)} actionsRef={actions} />);
    await act(async () => actions.current!.jumpToNewest());
    await settle(scroller);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
  });

  it("keeps a child that says it is busy drawn far from the view, by aria-busy as a boolean or a string", async () => {
    const before = (id: number) =>
      id === 300 ? (
        <p key="busy-boolean" id="busy-boolean" aria-busy={true}>
          Loading earlier replies
        </p>
      ) : id === 320 ? (
        <p key="busy-string" id="busy-string" aria-busy="true">
          Loading a file
        </p>
      ) : id === 340 ? (
        <p key="idle" id="idle" aria-busy={false}>
          Loaded
        </p>
      ) : null;
    const { scroller } = await render(<Chat items={conversation(400, 0, true)} initialAnchor="m50" before={before} />);
    expect(ids(scroller)).toContain(50);
    expect(document.getElementById("busy-boolean")).not.toBeNull();
    expect(document.getElementById("busy-string")).not.toBeNull();
    expect(document.getElementById("idle")).toBeNull();
    expect(document.getElementById("m300")).toBeNull();
  });

  it("draws none of the newest messages it opened with, not for a moment, when it opens far up at an anchor", async () => {
    // Which messages go into the page, from before the list's first drawing.
    const added = new Set<string>();
    const watch = new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes) if (node instanceof Element) for (const message of node.querySelectorAll('[data-ouro="message"]')) added.add(message.id);
    });
    watch.observe(document.body, { childList: true, subtree: true });
    const { scroller } = await render(<Chat items={conversation(400, 0, true)} initialAnchor="m100" />);
    watch.disconnect();
    expect(ids(scroller)).toContain(100);
    expect(added.has("m399")).toBe(true);
    expect([...added].filter((id) => Number(id.slice(1)) >= 380 && id !== "m399")).toEqual([]);
  });

  it("draws the newest 20 of many messages that arrive at once far up, so those are heard", async () => {
    let items = conversation(300, 0, true);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await scrollTo(scroller, 0);
    // Which messages go into the page as they arrive: they stay until they are heard.
    const added = new Set<string>();
    const watch = new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) if (node instanceof Element) for (const message of node.querySelectorAll('[data-ouro="message"]')) added.add(message.id);
    });
    watch.observe(scroller, { childList: true, subtree: true });
    items = [...items, ...Array.from({ length: 30 }, (_, offset) => ({ id: 301 + 2 * offset, text: `Arrived ${offset}.` }))];
    await rerender(<Chat items={items} />);
    watch.disconnect();
    expect(added.has("m319")).toBe(false);
    expect(added.has("m321")).toBe(true);
    expect(added.has("m359")).toBe(true);
    expect(document.getElementById("m321")).toBeNull();
    expect(document.getElementById("m359")).not.toBeNull();
  });

  it("reveals a message in a list that does not spring", async () => {
    const actions = createRef<MessageListActions>();
    const { scroller } = await render(
      <MessageList label="Conversation" style={{ height: 400, width: 360 }} actionsRef={actions} springy={false}>
        {conversation(300, 0, true).map((item) => (
          <Message key={item.id} id={`m${item.id}`} role="assistant" name="Ouro">
            {item.text}
          </Message>
        ))}
      </MessageList>,
    );
    let found = Promise.resolve(false);
    await act(async () => void (found = actions.current!.reveal("m40")));
    expect(await found).toBe(true);
    await settle(scroller);
    expect(Math.abs(offCentre(scroller, "m40"))).toBeLessThanOrEqual(ROUNDING);
  });

  it("hands focus on to the next message past a day's heading, or to the first of a child with two, when the focused one is deleted", async () => {
    function Day({ messages }: { messages: Item[] }) {
      return (
        <MessageList label="Conversation" style={{ height: 400, width: 360 }}>
          {messages.flatMap((item) => [
            item.id === 193 ? <p key="day">Wednesday</p> : null,
            item.id === 195 ? (
              <div key="pair" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <Message id="m195" role="assistant" name="Ouro">
                  {item.text}
                </Message>
                <Message id="m195b" role="assistant" name="Ouro">
                  And another thing.
                </Message>
              </div>
            ) : (
              <Message key={item.id} id={`m${item.id}`} role="assistant" name="Ouro">
                {item.text}
              </Message>
            ),
          ])}
        </MessageList>
      );
    }
    let items = conversation(200);
    const { rerender } = await render(<Day messages={items} />);
    await act(async () => document.getElementById("m192")!.focus());
    items = items.filter((item) => item.id !== 192);
    await rerender(<Day messages={items} />);
    await expect.poll(() => document.activeElement?.id).toBe("m193");
    await act(async () => document.getElementById("m194")!.focus());
    items = items.filter((item) => item.id !== 194);
    await rerender(<Day messages={items} />);
    await expect.poll(() => document.activeElement?.id).toBe("m195");
  });

  it("hands focus on when the focused message is deleted, after focus left the list and came straight back", async () => {
    let items = conversation(30);
    const { rerender, host } = await render(
      <>
        <button type="button">Outside</button>
        <Chat items={items} />
      </>,
    );
    const outside = host.querySelector("button")!;
    // Out to a control of the app's and back at once, as a menu that closes hands focus back.
    await act(async () => {
      document.getElementById("m28")!.focus();
      outside.focus();
      document.getElementById("m27")!.focus();
    });
    // The list's own timer for focus leaving it, queued first, runs before this one.
    await new Promise((resolve) => setTimeout(resolve));
    items = items.filter((item) => item.id !== 27);
    await rerender(
      <>
        <button type="button">Outside</button>
        <Chat items={items} />
      </>,
    );
    await expect.poll(() => document.activeElement?.id).toBe("m28");
  });

  it("draws the newest screenful in server HTML and hydrates it without a warning", async () => {
    const items = conversation(2000);
    const html = renderToString(<Chat items={items} />);
    const drawn = html.match(/data-ouro="message"/g)!.length;
    expect(drawn).toBeGreaterThan(5);
    // From the end, 1600px of the first guess at a message's height, 96px: the newest 17.
    expect(drawn).toBe(17);
    // Opened at a message far up: it and 800px of messages either side, and the newest.
    const anchored = renderToString(<Chat items={items} initialAnchor="m200" />);
    expect(anchored.match(/data-ouro="message"/g)!.length).toBe(20);
    expect(anchored).toContain('id="m191"');
    expect(anchored).toContain('id="m209"');
    expect(drawn).toBeLessThan(40);
    expect(html).toContain('id="m1999"');
    expect(html).not.toContain('id="m0"');
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    mounted.push(host);
    const recoverable: unknown[] = [];
    await act(async () => void roots.push(hydrateRoot(host, <Chat items={items} />, { onRecoverableError: (error) => recoverable.push(error) })));
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await settle(scroller);
    expect(recoverable).toEqual([]);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
  });

  it.each([300, 600])("lets go of only a few drawn rows in a frame when scrolls of %s px, ten of them, take the view past twice the overscan from them", async (by) => {
    const { scroller } = await render(<Chat items={conversation(500)} />);
    const counts: number[] = [messages(scroller).length];
    const watch = new MutationObserver(() => counts.push(messages(scroller).length));
    watch.observe(scroller, { childList: true, subtree: true });
    for (let step = 0; step < 10; step++) await scrollTo(scroller, scroller.scrollTop - by);
    watch.disconnect();
    const drops = counts.map((count, index) => (index ? counts[index - 1]! - count : 0));
    expect(Math.max(...drops)).toBeLessThanOrEqual(4);
  });

  it("draws no row a far jump never reached, as a drawn band far from the new one is not kept", async () => {
    const { scroller } = await render(<Chat items={conversation(500)} />);
    await scrollTo(scroller, 0);
    const drawn = ids(scroller);
    expect(drawn[0]).toBe(0);
    expect(drawn.filter((id) => id > 60 && id < 490)).toEqual([]);
  });

  it("reuses off-screen height fallbacks across in-place measurements and still spaces evicted rows by their measured heights", async () => {
    const items = conversation(200);
    const cache = new Map<string, number>();
    const list = (extra?: { id: number; height: number }) => (
      <MessageList label="Conversation" style={{ height: 400, width: 360 }} heightCache={cache}>
        {items.map((item) => (
          <Message key={item.id} id={`m${item.id}`} role={item.id % 2 ? "assistant" : "user"} name={item.id % 2 ? "Ouro" : "Ana"}>
            {extra && item.id === extra.id ? <div style={{ height: extra.height }}>{item.text}</div> : item.text}
          </Message>
        ))}
      </MessageList>
    );
    // Seed heightCache with the opening estimate and opening row heights so remounting runs with estimated = true.
    const seed = await render(list());
    await settle(seed.scroller);
    await act(async () => roots.pop()!.unmount());
    // Clear one older key's cache entry so scrolling up to m150 measures it in place (without calling setMeasured).
    for (const key of [...cache.keys()]) if (key.startsWith(".$150\0")) cache.delete(key);
    const second = await render(list({ id: 150, height: 600 }));
    await settle(second.scroller);
    const getSpy = vi.spyOn(cache, "get");
    // Scroll up into m150 so it mounts and is measured in place, then scroll far away so m150 leaves the window into a spacer.
    await scrollTo(second.scroller, second.scroller.scrollTop - 4000);
    await settle(second.scroller);
    const m150 = document.getElementById("m150");
    expect(m150).not.toBeNull();
    const measured150 = m150!.getBoundingClientRect().height;
    expect(measured150).toBeGreaterThanOrEqual(600);
    // Count how many times off-screen key .$0 was looked up in heightCache while band renders occurred after in-place measurements.
    const offscreenLookups = getSpy.mock.calls.filter(([k]) => typeof k === "string" && k.startsWith(".$0\0")).length;
    expect(offscreenLookups).toBe(0);
    // Scroll to the top so m150 is evicted into the bottom spacer; its in-place measured height must still be included in scrollHeight.
    const heightWith150 = second.scroller.scrollHeight;
    await scrollTo(second.scroller, 0);
    await settle(second.scroller);
    expect(document.getElementById("m150")).toBeNull();
    expect(Math.abs(second.scroller.scrollHeight - heightWith150)).toBeLessThanOrEqual(200);
  });

  it("announces arriving messages in the live region without committing MessageList again", async () => {
    let commits = 0;
    const base = conversation(20);
    const trackCommits = (actions: MessageListActions | null) => {
      if (actions) commits++;
    };
    const list = (items: Item[]) => <Chat items={items} windowing={false} actionsRef={trackCommits} />;
    const { scroller, rerender } = await render(list(base));
    await settle(scroller);
    const live = document.querySelector<HTMLElement>("[data-ouro-message-list-live]")!;
    expect(live.children.length).toBe(0);
    // Append a new assistant message (odd id) synchronously, then record commits before the post-paint speech flush runs.
    flushSync(() => roots.at(-1)!.render(list([...base, { id: 21, text: "Fresh spoken reply" }])));
    await act(async () => {});
    const beforeSpeech = commits;
    await expect.poll(() => live.textContent ?? "").toContain("Fresh spoken reply");
    expect(commits).toBe(beforeSpeech);
    await rerender(list([...base, { id: 21, text: "Fresh spoken reply" }]));
  });

  it("preserves already-mounted pre-widen rows within overscan on frame 1 and widens overscan in bounded 320px per-frame slices", async () => {
    // 1) Pre-widen preservation: prime lastView at 600 px, then mount a 300 px list whose initial guess draws 8 rows
    // (~768 px, well within the 800 px overscan). None of those pre-mounted rows should be evicted on frame 1 only to
    // remount on widen().
    await render(<Chat items={conversation(100)} style={{ height: 600, width: 360 }} />);
    const removedBeforeWiden: string[] = [];
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const evictObserver = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.removedNodes) {
          if (node instanceof Element) {
            for (const msg of node.matches('[data-ouro="message"]') ? [node] : [...node.querySelectorAll('[data-ouro="message"]')]) removedBeforeWiden.push(msg.id);
          }
        }
      }
    });
    evictObserver.observe(host, { childList: true, subtree: true });
    try {
      flushSync(() =>
        root.render(
          <MessageList label="Pre-widen" springy={false} style={{ height: 300, width: 360 }}>
            {Array.from({ length: 200 }, (_, id) => (
              <Message key={id} id={`pw-${id}`} role="assistant" name="Ouro" style={{ height: 80, boxSizing: "border-box" }}>
                {`Row ${id}`}
              </Message>
            ))}
          </MessageList>,
        ),
      );
      await Promise.resolve();
      expect(removedBeforeWiden).toEqual([]);
    } finally {
      evictObserver.disconnect();
    }
    const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);

    // 2) Bounded 320 px per-frame widening: each post-open widen frame adds at most floor(320 / 96) = 3 rows (<= 320 px)
    // instead of dumping the full 800 px overscan (~9 rows) in one frame.
    const host2 = document.createElement("div");
    document.body.append(host2);
    mounted.push(host2);
    const root2 = createRoot(host2);
    roots.push(root2);
    // Prime lastView at 400 px so initial render draws only the ~5 rows that fit in 400 px.
    await render(<Chat items={conversation(100)} style={{ height: 400, width: 360 }} />);
    const frames = holdFrames();
    try {
      flushSync(() =>
        root2.render(
          <MessageList label="Bounded widen" springy={false} style={{ height: 400, width: 360 }}>
            {Array.from({ length: 200 }, (_, id) => (
              <Message key={id} id={`bw-${id}`} role="assistant" name="Ouro" style={{ height: 80, boxSizing: "border-box" }}>
                {`Row ${id}`}
              </Message>
            ))}
          </MessageList>,
        ),
      );
      const scroller2 = host2.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
      const initialCount = messages(scroller2).length;
      // Step one animation frame + task inside act() so widen()'s setBand commits its first bounded slice.
      await act(async () => {
        frames.step(16);
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      const afterFirstSlice = messages(scroller2).length;
      expect(afterFirstSlice - initialCount).toBeGreaterThanOrEqual(1);
      expect(afterFirstSlice - initialCount).toBeLessThanOrEqual(3);
      // Full overscan still lands once subsequent slices complete.
      frames.release();
      await settle(scroller2);
      expect(messages(scroller2).length).toBeGreaterThanOrEqual(Math.floor((400 + 800) / 96));
    } finally {
      frames.release();
    }
  });

  it("reuses mounted message queries across scroll frames and invalidates them on DOM and attribute changes", async () => {
    const base = conversation(200);
    const actions = createRef<MessageListActions>();
    const { scroller } = await render(
      <Chat
        items={base}
        actionsRef={actions}
        before={(id) =>
          id === 190 ? (
            <div key="probe" id="attr-probe">
              Marker
            </div>
          ) : null
        }
      />,
    );
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    await scrollTo(scroller, Math.max(0, scroller.scrollTop - 500));
    await settle(scroller);
    // The mounted messages are read by walking the content's children from the first.
    const spy = vi.spyOn(content, "firstElementChild", "get");
    const itemQueries = () => spy.mock.calls.length;
    // First small scroll ensures scrollItems is populated; the next small scroll reuses it without querying DOM.
    scroller.scrollTop -= 1;
    scroller.dispatchEvent(new Event("scroll"));
    spy.mockClear();
    scroller.scrollTop -= 1;
    scroller.dispatchEvent(new Event("scroll"));
    expect(itemQueries()).toBe(0);
    // Changing data-ouro-message-list-item invalidates scrollItems via moves(), so the next scroll re-queries.
    // Drain the async native scroll event queued by scrollTop -= 1 above, then flush only microtasks after the
    // attribute mutation so no delayed native scroll event can repopulate scrollItems before spy.mockClear().
    await settle(scroller);
    const probe = scroller.querySelector<HTMLElement>("#attr-probe")!;
    probe.setAttribute("data-ouro-message-list-item", "");
    await Promise.resolve();
    await Promise.resolve();
    spy.mockClear();
    scroller.scrollTop -= 1;
    scroller.dispatchEvent(new Event("scroll"));
    expect(itemQueries()).toBeGreaterThanOrEqual(1);
    // Changing data-ouro also invalidates scrollItems via moves().
    await settle(scroller);
    probe.setAttribute("data-ouro", "badge");
    await Promise.resolve();
    await Promise.resolve();
    spy.mockClear();
    scroller.scrollTop -= 1;
    scroller.dispatchEvent(new Event("scroll"));
    expect(itemQueries()).toBeGreaterThanOrEqual(1);
    // A synchronous non-scroll hold() before moves() fires must not reuse stale scrollItems.
    spy.mockClear();
    actions.current!.holdPlace();
    expect(itemQueries()).toBeGreaterThanOrEqual(1);
  });

  it("updates ResizeObserver slot subscriptions only when a slot's children change, and refreshes cached window geometry on in-place measurements", async () => {
    const observed: Element[] = [];
    const unobserved: Element[] = [];
    const origObserve = ResizeObserver.prototype.observe;
    const origUnobserve = ResizeObserver.prototype.unobserve;
    vi.spyOn(ResizeObserver.prototype, "observe").mockImplementation(function (this: ResizeObserver, target: Element, options?: ResizeObserverOptions) {
      observed.push(target);
      return origObserve.call(this, target, options);
    });
    vi.spyOn(ResizeObserver.prototype, "unobserve").mockImplementation(function (this: ResizeObserver, target: Element) {
      unobserved.push(target);
      return origUnobserve.call(this, target);
    });
    const base = conversation(200);
    const list = (variant: "single" | "swapped" | "pair") => (
      <MessageList label="Conversation" style={{ height: 400, width: 360 }}>
        {base.map((item) =>
          item.id === 198 ? (
            <Fragment key={item.id}>
              {variant === "swapped" ? (
                <section id="m198-swap" data-ouro-message-list-item="">
                  Swapped slot child
                </section>
              ) : (
                <Message id="m198" role="user" name="Ana">
                  {item.text}
                </Message>
              )}
              {variant === "pair" && (
                <div id="m198-extra" style={{ height: 24 }}>
                  Extra sibling
                </div>
              )}
            </Fragment>
          ) : (
            <Message key={item.id} id={`m${item.id}`} role={item.id % 2 ? "assistant" : "user"} name={item.id % 2 ? "Ouro" : "Ana"}>
              {item.text}
            </Message>
          ),
        )}
      </MessageList>
    );
    const { scroller, rerender } = await render(list("single"));
    await settle(scroller);
    const m198 = scroller.querySelector<HTMLElement>("#m198")!;
    // Opening rows measured before the observer effect still got subscribed once the observer mounted.
    expect(observed).toContain(m198);
    // Resizing another row triggers windowSync(false) without reobserving unchanged slot children.
    observed.length = 0;
    unobserved.length = 0;
    const m199 = scroller.querySelector<HTMLElement>("#m199")!;
    m199.style.minHeight = "120px";
    await expect.poll(() => m199.getBoundingClientRect().height).toBeGreaterThanOrEqual(120);
    await settle(scroller);
    expect(observed).not.toContain(m198);
    // Adding a second child inside the same slot observes only the new child and keeps the existing one subscribed.
    observed.length = 0;
    unobserved.length = 0;
    await rerender(list("pair"));
    const extra = scroller.querySelector<HTMLElement>("#m198-extra")!;
    expect(observed).toContain(extra);
    expect(observed).not.toContain(m198);
    expect(unobserved).not.toContain(m198);
    // Removing that extra child unobserves only the removed child.
    observed.length = 0;
    unobserved.length = 0;
    await rerender(list("single"));
    expect(unobserved).toContain(extra);
    expect(unobserved).not.toContain(m198);
    // Swapping the single child under the same key unobserves the old element and observes the new one.
    observed.length = 0;
    unobserved.length = 0;
    await rerender(list("swapped"));
    const swapped = scroller.querySelector<HTMLElement>("#m198-swap")!;
    expect(unobserved).toContain(m198);
    expect(observed).toContain(swapped);
    // In-place row growth (heightCache sets estimated=true so ResizeObserver updates measured.heights without a commit)
    // invalidates cached scroll geometry so subsequent scrolling draws rows at the updated offset.
    const cache = new Map<string, number>();
    const cached = (
      <MessageList label="Conversation" style={{ height: 400, width: 360 }} heightCache={cache}>
        {base.map((item) => (
          <Message key={item.id} id={`c${item.id}`} role={item.id % 2 ? "assistant" : "user"} name={item.id % 2 ? "Ouro" : "Ana"}>
            {item.text}
          </Message>
        ))}
      </MessageList>
    );
    const seed = await render(cached);
    await settle(seed.scroller);
    await act(async () => roots.pop()!.unmount());
    const second = await render(cached);
    await settle(second.scroller);
    second.scroller.scrollTop -= 40;
    second.scroller.dispatchEvent(new Event("scroll"));
    const c195 = second.scroller.querySelector<HTMLElement>("#c195")!;
    // First growth puts c195 into measured.heights so cached !== undefined; the second growth depends solely on dirty.add(key).
    c195.style.minHeight = "200px";
    await expect.poll(() => [...cache.entries()].find(([k]) => k.startsWith(".$195\0"))?.[1] ?? 0).toBeGreaterThanOrEqual(200);
    c195.style.minHeight = "2400px";
    await expect.poll(() => c195.getBoundingClientRect().height).toBeGreaterThanOrEqual(2400);
    await expect.poll(() => [...cache.entries()].find(([k]) => k.startsWith(".$195\0"))?.[1] ?? 0).toBeGreaterThanOrEqual(2400);
    await settle(second.scroller);
    const viewTop = second.scroller.getBoundingClientRect().top;
    const targetTop = second.scroller.scrollTop + (c195.getBoundingClientRect().top - viewTop) - 200;
    flushSync(() => {
      second.scroller.scrollTop = targetTop;
      second.scroller.dispatchEvent(new Event("scroll"));
    });
    expect(second.scroller.querySelector("#c195")).not.toBeNull();
    expect(second.scroller.querySelector("#c194")).not.toBeNull();
  });

  it("uses estimateItemHeight per unmeasured child key with unescaped keys and falls back to measured, cached, or scalar estimate", async () => {
    const heightCache = new Map<string, number>();
    const bucket = Math.round(360 / 8) * 8;
    // Key "msg=a:2" is escaped by Children.toArray to ".$msg=0a=22". Pre-seed its cached height (123 px) so cache wins over estimateItemHeight.
    heightCache.set(`.$msg=0a=22\0${bucket}`, 123);
    const seenKeys = new Set<string>();
    const estimateItemHeight = (key: string): number | undefined => {
      seenKeys.add(key);
      if (key === "msg=a:0") return 200;
      if (key === "msg=a:1") return 0;
      if (key === "msg=a:3") return -10;
      if (key === "msg=a:4") return Number.NaN;
      if (key === "msg=a:5") return Number.POSITIVE_INFINITY;
      if (key === "msg=a:6") return undefined;
      if (key.startsWith("msg=a:")) return 140;
      return undefined;
    };
    // Unkeyed child hits rawKey()'s no-"$" fallback (".0").
    const unkeyed = (
      <Message id="m-unkeyed" role="assistant" name="Ouro" style={{ height: 24, boxSizing: "border-box" }}>
        Unkeyed
      </Message>
    );
    const rows = [
      unkeyed,
      ...Array.from({ length: 200 }, (_, index) => (
        <Message key={`msg=a:${index}`} id={`mk-${index}`} role={index % 2 ? "assistant" : "user"} name={index % 2 ? "Ouro" : "Ana"} style={{ height: 24, boxSizing: "border-box" }}>
          {`Keyed ${index}`}
        </Message>
      )),
    ];
    const { scroller } = await render(
      <MessageList label="Conversation" heightCache={heightCache} estimatedItemHeight={57} estimateItemHeight={estimateItemHeight} style={{ height: 400, width: 360 }}>
        {rows}
      </MessageList>,
    );
    // Unescaped keys with literal "=" and ":" plus unkeyed ".0" were passed to estimateItemHeight.
    expect(seenKeys.has("msg=a:0")).toBe(true);
    expect(seenKeys.has("msg=a:1")).toBe(true);
    expect(seenKeys.has(".0")).toBe(true);
    // Space above drawn rows reflects exact per-key estimates: unkeyed (57) + msg=a:0 (200) + msg=a:1/3/4/5/6 (5 * 57) + cached msg=a:2 (123) + remaining unmeasured (140 each).
    const firstDrawnKey = scroller.querySelector<HTMLElement>('[data-ouro="message"]')!.id;
    const firstDrawnIndex = Number(firstDrawnKey.slice(3));
    expect(firstDrawnIndex).toBeGreaterThan(20);
    const space = scroller.querySelector<HTMLElement>("[data-ouro-message-list-space]")!;
    const expectedSum = 57 + 200 + 57 + 123 + 57 * 4 + (firstDrawnIndex - 7) * 140 + firstDrawnIndex * 16;
    expect(space.getBoundingClientRect().height).toBeCloseTo(expectedSum, 0);
    // Scrolling to the top measures msg=a:0 at its real 24 px height, superseding its 200 px estimate.
    await scrollTo(scroller, 0);
    const measuredRow = document.getElementById("mk-0")!;
    expect(measuredRow.getBoundingClientRect().height).toBeCloseTo(24, 0);
    // Without scalar estimatedItemHeight, returning undefined falls back to measured.estimate.
    const fallback = await render(
      <MessageList label="Fallback" estimateItemHeight={(key) => (key === "only-0" ? 180 : undefined)} style={{ height: 400, width: 360 }}>
        {Array.from({ length: 200 }, (_, index) => (
          <Message key={`only-${index}`} id={`fb-${index}`} role="assistant" name="Ouro" style={{ height: 24, boxSizing: "border-box" }}>
            {`Fallback ${index}`}
          </Message>
        ))}
      </MessageList>,
    );
    expect(fallback.scroller.scrollHeight).toBeGreaterThan(200 * 24);
  });

  it("keeps the drawn band stable across small scrolls within the 60px overscan hysteresis margin and skips nested messages in topItems without calling closest", async () => {
    let commits = 0;
    const actions = createRef<MessageListActions>();
    const list = (count = 400) => (
      <Profiler id="hysteresis" onRender={() => void commits++}>
        <MessageList actionsRef={actions} label="Conversation" springy={false} style={{ height: 400, width: 360 }}>
          {Array.from({ length: count }, (_, id) => (
            <Message key={id} id={`h${id}`} role="assistant" name="Ouro" style={{ height: 32, boxSizing: "border-box" }}>
              {`Message ${id}`}
            </Message>
          ))}
        </MessageList>
      </Profiler>
    );
    const { scroller, root } = await render(list());
    await scrollTo(scroller, 10_000);
    // Wait for far-jump widening (wide.current = true, overscan 800 px) before measuring hysteresis.
    await expect.poll(() => scroller.querySelectorAll('[data-ouro="message"]').length).toBeGreaterThan(20);
    await settle(scroller);
    const beforeIds = [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].map((node) => node.id);
    // Each row + gap is 48 px (< 55 px < 60 px hysteresis): scrolling +55 px down or -55 px up crosses a row edge
    // without hysteresis, yet stays inside the over - 60 (740 px) margin with hysteresis for zero band re-renders.
    commits = 0;
    scroller.scrollTop += 55;
    scroller.dispatchEvent(new Event("scroll"));
    await frame();
    expect(commits).toBe(0);
    expect([...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].map((node) => node.id)).toEqual(beforeIds);
    scroller.scrollTop -= 110;
    scroller.dispatchEvent(new Event("scroll"));
    await frame();
    expect(commits).toBe(0);
    expect([...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].map((node) => node.id)).toEqual(beforeIds);
    // Appending a tail message while scrolled up keeps the top edge's hysteresis intact instead of mounting rows above.
    const firstBeforeAppend = beforeIds[0];
    await act(async () => root.render(list(401)));
    expect(scroller.querySelector<HTMLElement>('[data-ouro="message"]')!.id).toBe(firstBeforeAppend);
    // Scrolling past the 60 px margin (by 250 px) advances the band cleanly.
    scroller.scrollTop += 250;
    scroller.dispatchEvent(new Event("scroll"));
    await frame();
    expect([...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].map((node) => node.id)).not.toEqual(beforeIds);
    // jumpToNewest clears showJumpRef so scrolling away again still raises the Jump button.
    await act(async () => actions.current!.jumpToNewest());
    await settle(scroller);
    expect(scroller.closest('[data-ouro="message-list"]')!.querySelector("[data-ouro-message-list-jump]")).toBeNull();
    await scrollTo(scroller, 10_000);
    expect(scroller.closest('[data-ouro="message-list"]')!.querySelector("[data-ouro-message-list-jump]")).not.toBeNull();
    // A tall outer message fills the view. Its nested reply is neither another row nor a separate anchor.
    const closestSpy = vi.spyOn(Element.prototype, "closest");
    const nested = await render(
      <MessageList label="Nested" windowing={false} style={{ height: 300, width: 360 }}>
        <article key="a" id="top-a" data-ouro-message-list-item="" data-role="assistant" style={{ minHeight: 800 }}>
          <span data-ouro-message-author="">Ouro</span>
          <p data-ouro-message-content="">Outer A</p>
          <article id="inner-a" data-ouro-message-list-item="" data-role="assistant">
            <p data-ouro-message-content="">Inner A</p>
          </article>
        </article>
        <article key="b" id="top-b" data-ouro-message-list-item="" data-role="assistant">
          <span data-ouro-message-author="">Ouro</span>
          <p data-ouro-message-content="">Outer B</p>
        </article>
      </MessageList>,
    );
    await scrollTo(nested.scroller, 120);
    const outer = document.getElementById("top-a")!;
    const view = nested.scroller.getBoundingClientRect();
    expect(outer.getBoundingClientRect().top).toBeLessThan(view.top);
    expect(outer.getBoundingClientRect().bottom).toBeGreaterThan(view.bottom);
    expect(outer.getAttribute("aria-posinset")).toBe("1");
    expect(document.getElementById("top-b")!.getAttribute("aria-posinset")).toBe("2");
    expect(document.getElementById("inner-a")!.getAttribute("aria-posinset")).toBeNull();
    expect(nested.scroller.querySelectorAll('[aria-posinset]').length).toBe(2);
    expect(closestSpy.mock.calls.some(([selector]) => selector.includes("[data-ouro-message-list-item]"))).toBe(false);
    closestSpy.mockRestore();
  });

  it("windows a list shorter than the default threshold when windowing is a number of children", async () => {
    const items = conversation(12).map((item) => ({ ...item, tall: 400 }));
    const whole = await render(<Chat items={items} />);
    const windowed = await render(<Chat items={items} windowing={4} />);
    expect(messages(whole.scroller)).toHaveLength(12);
    expect(messages(windowed.scroller).length).toBeLessThan(12);
    expect(ids(windowed.scroller).at(-1)).toBe(11);
    // At exactly the numeric threshold, the list stays whole (not windowed).
    const exact = await render(<Chat items={items.slice(0, 4)} windowing={4} />);
    expect(exact.scroller.querySelector("[data-ouro-message-list-space]")).toBeNull();
    // Non-finite numbers fall back to the default threshold (20): 12 items stay whole, 25 items window.
    const nanShort = await render(<Chat items={items} windowing={Number.NaN} />);
    expect(nanShort.scroller.querySelector("[data-ouro-message-list-space]")).toBeNull();
    const nanLong = await render(<Chat items={conversation(25).map((item) => ({ ...item, tall: 400 }))} windowing={Number.NaN} />);
    expect(messages(nanLong.scroller).length).toBeLessThan(25);
    // Negative numbers clamp to 0 (never windowing an empty list and never shrinking range below from).
    const emptyNeg = await render(<Chat items={[]} windowing={-5} />);
    expect(emptyNeg.scroller.querySelector("[data-ouro-message-list-space]")).toBeNull();
    // A short list (<= windowAbove, not yet windowed) scrolled up that receives older + newer items in one commit caps its initial band by from + windowAbove.
    let drawnInCommit = 0;
    function Counted({ text }: { text: string }) {
      drawnInCommit++;
      return <div style={{ height: 400 }}>{text}</div>;
    }
    const countedList = (list: Item[]) => (
      <MessageList label="Conversation" style={{ height: 400, width: 360 }} windowing={4}>
        {list.map((item) => (
          <Message key={item.id} id={`c${item.id}`} role="assistant" name="Ouro">
            <Counted text={item.text} />
          </Message>
        ))}
      </MessageList>
    );
    const mid = await render(countedList(conversation(4, 100)));
    await scrollTo(mid.scroller, 400);
    drawnInCommit = 0;
    await mid.rerender(countedList([...conversation(10, 90), ...conversation(4, 100), ...conversation(40, 104)]));
    expect(drawnInCommit).toBeLessThan(35);
    const off = await render(<Chat items={items} windowing={false} />);
    expect(messages(off.scroller)).toHaveLength(12);
  });
});
