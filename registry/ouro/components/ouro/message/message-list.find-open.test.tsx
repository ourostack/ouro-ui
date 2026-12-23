import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, type MessageListFind } from "@/registry/ouro/components/ouro/message/message-list";
import { scrollOwed } from "@/registry/ouro/lib/ouro/scroll-thumb";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: Element[] = [];
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

// A conversation with "lunch" in two messages, the first far above its newest and the second a little above it.
function Chat({ conversation, count = 300, find, from = 0, initialAnchor }: { conversation?: string; count?: number; find?: MessageListFind; from?: number; initialAnchor?: string }) {
  return (
    <MessageList label="Chat" style={{ height: 240 }} conversation={conversation} find={find} initialAnchor={initialAnchor}>
      {Array.from({ length: count }, (_, at) => {
        const index = from + at;
        return (
          <Message key={index} id={`m${index}`} variant="chat" role={index % 2 ? "user" : "assistant"} name={index % 2 ? "You" : "Ana"}>
            {at === 12 || at === 250 ? `Lunch at ${index}?` : `Message ${index}`}
          </Message>
        );
      })}
    </MessageList>
  );
}

function mount(): { root: Root; scroller: () => HTMLElement; content: () => HTMLElement } {
  const host = document.createElement("div");
  host.style.width = "480px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  return {
    root,
    scroller: () => host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!,
    content: () => host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!,
  };
}

// Whether any of the message shows in the scroller, and whether all of it does: drawn there, and not hidden.
function showing(scroller: HTMLElement, id: string): { any: boolean; whole: boolean } {
  const element = document.getElementById(id);
  if (!element?.checkVisibility({ visibilityProperty: true })) return { any: false, whole: false };
  const box = element.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  return { any: box.bottom > view.top && box.top < view.bottom, whole: box.top >= view.top && box.bottom <= view.bottom };
}

// What the first commit shows, then each frame, read in each frame's animation callbacks, until the match has shown for five frames.
async function framesFrom(render: () => void, scroller: () => HTMLElement, match: string, newest: string) {
  render();
  // The first commit, before any frame or the find layer's code can come: what the first paint shows unless a frame moves it.
  const frames = [{ match: showing(scroller(), match).whole, newest: showing(scroller(), newest).any }];
  await new Promise<void>((resolve) => {
    const tick = () => {
      frames.push({ match: showing(scroller(), match).whole, newest: showing(scroller(), newest).any });
      if (frames.filter((frame) => frame.match).length >= 5) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return frames;
}

describe("MessageList find, at the list's opening", () => {
  // First in the file, so the find layer's code has not loaded when it mounts.
  it("holds its messages hidden from mount until its find has brought the match into view, never drawing its newest message first", async () => {
    const { root, scroller, content } = mount();
    // How the messages are drawn when the find says its scroll has come: they show from then on.
    let atSettle: string | undefined;
    const frames = await framesFrom(
      () => {
        // The hold's cap is a timer of the held clock, so on a loaded runner, where the find's code can take longer than the cap to
        // come, the list still waits for the find rather than showing its end, as it would by design once the cap passes.
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          flushSync(() => root.render(<Chat find={{ query: "lunch", current: 0 }} />));
        } finally {
          vi.useRealTimers();
        }
        const view = scroller();
        if (!view.hasAttribute(scrollOwed)) atSettle = getComputedStyle(content()).visibility;
        new MutationObserver((_, observer) => {
          if (view.hasAttribute(scrollOwed)) return;
          atSettle = getComputedStyle(content()).visibility;
          observer.disconnect();
        }).observe(view, { attributes: true, attributeFilter: [scrollOwed] });
      },
      scroller,
      "m12",
      "m299",
    );
    expect(frames.filter((frame) => frame.newest)).toEqual([]);
    expect(atSettle).toBe("visible");
  });

  it("opens at initialAnchor's message with find from its first frame, never drawing its newest message first", async () => {
    const { root, scroller } = mount();
    const frames = await framesFrom(() => flushSync(() => root.render(<Chat initialAnchor="m12" find={{ query: "lunch", current: 0 }} />)), scroller, "m12", "m299");
    expect(frames[0]).toEqual({ match: true, newest: false });
    expect(frames.filter((frame) => frame.newest)).toEqual([]);
  });

  it("opens at the second matching message, with Jump to latest drawn, in the tab order and clear of the match, on the first visible frame and once it settles", async () => {
    const { root, scroller, content } = mount();
    flushSync(() => root.render(<Chat find={{ query: "lunch", current: 1 }} />));
    while (getComputedStyle(content()).visibility !== "visible") await new Promise((resolve) => requestAnimationFrame(resolve));
    const check = () => {
      expect(showing(scroller(), "m250").whole).toBe(true);
      expect(showing(scroller(), "m12").any).toBe(false);
      const jump = scroller().closest('[data-ouro="message-list"]')!.querySelector<HTMLElement>('[data-ouro-part="jump"]')!;
      expect(jump.checkVisibility({ visibilityProperty: true, opacityProperty: true })).toBe(true);
      expect(jump.tabIndex).toBeGreaterThanOrEqual(0);
      expect(jump.closest("[inert], [aria-hidden=true]")).toBeNull();
      const text = document.createTreeWalker(document.getElementById("m250")!, NodeFilter.SHOW_TEXT);
      while (!text.nextNode()!.textContent!.startsWith("Lunch"));
      const range = document.createRange();
      range.setStart(text.currentNode, 0);
      range.setEnd(text.currentNode, "Lunch".length);
      const match = range.getBoundingClientRect();
      const pill = jump.getBoundingClientRect();
      // A box with no size would pass the distance below wherever it was.
      for (const box of [pill, match]) expect(Math.min(box.width, box.height)).toBeGreaterThan(0);
      expect(Math.max(pill.top - match.bottom, match.top - pill.bottom, pill.left - match.right, match.left - pill.right)).toBeGreaterThanOrEqual(8);
    };
    check();
    // Settled: the find's scroll is no longer owed, and the list has stayed in one place for ten frames.
    let [still, last] = [0, NaN];
    while (still < 10) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      still = !scroller().hasAttribute(scrollOwed) && scroller().scrollTop === last ? still + 1 : 0;
      last = scroller().scrollTop;
    }
    check();
  });

  it.each([
    ["long, so it draws only its newest", 280],
    ["short, so it draws every message", 18],
  ])("opens the next conversation at its newest message when it reuses the key of the message a find opened at, and is %s", async (_, count) => {
    const { root, scroller, content } = mount();
    flushSync(() => root.render(<Chat conversation="mara" find={{ query: "lunch", current: 0 }} />));
    while (getComputedStyle(content()).visibility !== "visible") await new Promise((resolve) => requestAnimationFrame(resolve));
    await expect.poll(() => showing(scroller(), "m12").whole).toBe(true);
    flushSync(() => root.render(<Chat conversation="theo" count={count} />));
    const newest = `m${count - 1}`;
    expect(showing(scroller(), newest).whole).toBe(true);
    for (let frame = 0; frame < 5; frame += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(showing(scroller(), newest).whole).toBe(true);
    expect(showing(scroller(), "m12").any).toBe(false);
  });

  it("never hides the messages of a list without find, or of one with initialAnchor", async () => {
    const plain = mount();
    flushSync(() => plain.root.render(<Chat />));
    expect(getComputedStyle(plain.content()).visibility).toBe("visible");
    const anchored = mount();
    flushSync(() => anchored.root.render(<Chat from={1000} initialAnchor="m1012" find={{ query: "lunch" }} />));
    expect(getComputedStyle(anchored.content()).visibility).toBe("visible");
  });

  it("draws Jump to latest at full opacity when it opens away from its end, and fades it in when it comes later", async () => {
    const opened = mount();
    flushSync(() => opened.root.render(<Chat initialAnchor="m12" find={{ query: "lunch", current: 0 }} />));
    const jumpIn = (scroller: HTMLElement) => scroller.closest('[data-ouro="message-list"]')!.querySelector<HTMLElement>('[data-ouro-part="jump"]');
    expect(Number(getComputedStyle(jumpIn(opened.scroller())!).opacity)).toBe(1);
    // A list at its end, past its first frame, that the reader scrolls up in: the pill comes in at opacity 0.
    const later = mount();
    await act(async () => later.root.render(<Chat from={1000} />));
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const scroller = later.scroller();
    expect(jumpIn(scroller)).toBeNull();
    const opacities: number[] = [];
    const observer = new MutationObserver(() => {
      const jump = jumpIn(scroller);
      if (jump && opacities.length === 0) opacities.push(Number(getComputedStyle(jump).opacity));
    });
    observer.observe(scroller.closest('[data-ouro="message-list"]')!, { childList: true, subtree: true });
    scroller.scrollTop = 0;
    await expect.poll(() => opacities.length).toBe(1);
    observer.disconnect();
    expect(opacities[0]).toBeLessThan(1);
  });

  it("shows Jump to latest, at full opacity and in the tab order, once find alone has opened the list on its match", async () => {
    const opened = mount();
    flushSync(() => opened.root.render(<Chat find={{ query: "lunch", current: 0 }} />));
    await expect.poll(() => getComputedStyle(opened.content()).visibility).toBe("visible");
    const jump = opened.scroller().closest('[data-ouro="message-list"]')!.querySelector<HTMLElement>('[data-ouro-part="jump"]');
    expect(jump).not.toBeNull();
    expect(Number(getComputedStyle(jump!).opacity)).toBe(1);
    expect(jump!.tabIndex).toBeGreaterThanOrEqual(0);
    expect(jump!.closest("[inert], [aria-hidden=true]")).toBeNull();
  });

  it("draws Jump to latest on the first commit when a short non-windowed list opens at initialAnchor away from its end", () => {
    const opened = mount();
    flushSync(() =>
      opened.root.render(
        <MessageList label="Lunch plans" initialAnchor="f2" style={{ height: 300 }} find={{ query: "lunch", current: 1 }}>
          {Array.from({ length: 11 }, (_, index) => (
            <Message key={index} id={`f${index}`} variant="chat" role="assistant" name="Ana">
              {index === 2 ? "Café for lunch, or LUNCH at the market." : `Message ${index}`}
            </Message>
          ))}
        </MessageList>,
      ),
    );
    const jump = opened.scroller().closest('[data-ouro="message-list"]')!.querySelector<HTMLElement>('[data-ouro-part="jump"]');
    expect(jump).not.toBeNull();
    expect(Number(getComputedStyle(jump!).opacity)).toBe(1);
  });
});
