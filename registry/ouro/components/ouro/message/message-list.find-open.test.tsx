import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, type MessageListFind } from "@/registry/ouro/components/ouro/message/message-list";
import { findChunk, loadFind } from "@/registry/ouro/components/ouro/message/message-list-styles";
import { scrollOwed } from "@/registry/ouro/lib/ouro/scroll-thumb";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: Element[] = [];
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

// Each test starts without the find layer's code, however the tests before it left it, and loads it as a list does.
const loadChunk = findChunk.load;
beforeEach(() => {
  findChunk.load = loadChunk;
  findChunk.loading = undefined;
  findChunk.layer = undefined;
});

// A conversation with "lunch" in two messages, the first far above its newest and the second a little above it.
function Chat({ find, from = 0, initialAnchor }: { find?: MessageListFind; from?: number; initialAnchor?: string }) {
  return (
    <MessageList label="Chat" style={{ height: 240 }} find={find} initialAnchor={initialAnchor}>
      {Array.from({ length: 300 }, (_, at) => {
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
  it("holds its messages hidden from mount until its find has brought the match into view, never drawing its newest message first", async () => {
    const { root, scroller, content } = mount();
    // How the messages are drawn when the find says its scroll has come: they show from then on.
    let atSettle: string | undefined;
    const frames = await framesFrom(
      () => {
        flushSync(() => root.render(<Chat find={{ query: "lunch", current: 0 }} />));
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

  it("hides its messages at first while the find's code is held, and shows them once the cap has passed with the code still held", async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = () => resolve()));
    findChunk.load = () => held.then(loadChunk);
    const { root, content } = mount();
    flushSync(() => root.render(<Chat find={{ query: "lunch", current: 0 }} />));
    expect(getComputedStyle(content()).visibility).toBe("hidden");
    const firstFrame = await new Promise<string>((resolve) => requestAnimationFrame(() => resolve(getComputedStyle(content()).visibility)));
    expect(firstFrame).toBe("hidden");
    await expect.poll(() => getComputedStyle(content()).visibility).toBe("visible");
    expect(findChunk.layer).toBeUndefined();
    release();
  });

  it("shows its messages at the match from its first frame when the find's code is already here", async () => {
    await loadFind();
    const { root, scroller, content } = mount();
    const frames = await framesFrom(() => flushSync(() => root.render(<Chat find={{ query: "lunch", current: 0 }} />)), scroller, "m12", "m299");
    expect(getComputedStyle(content()).visibility).toBe("visible");
    expect(frames[0]).toEqual({ match: true, newest: false });
    expect(frames.filter((frame) => frame.newest)).toEqual([]);
  });

  it("opens at initialAnchor's message with find from its first frame, never drawing its newest message first", async () => {
    const { root, scroller } = mount();
    const frames = await framesFrom(() => flushSync(() => root.render(<Chat initialAnchor="m12" find={{ query: "lunch", current: 0 }} />)), scroller, "m12", "m299");
    expect(frames[0]).toEqual({ match: true, newest: false });
    expect(frames.filter((frame) => frame.newest)).toEqual([]);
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
});
