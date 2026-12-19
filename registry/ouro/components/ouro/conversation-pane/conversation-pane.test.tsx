import { createRef, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { ConversationPane, type ConversationPaneProps } from "@/registry/ouro/components/ouro/conversation-pane/conversation-pane";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { PaneHeader } from "@/registry/ouro/components/ouro/pane-header/pane-header";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const mounted: { host: HTMLDivElement; root: Root }[] = [];

async function frame() {
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

async function settle(host: HTMLElement) {
  let last = "";
  await expect.poll(async () => {
    await frame();
    const scroll = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    const now = [scroll.scrollTop, scroll.clientHeight, scroll.scrollHeight, host.textContent, host.querySelector("[aria-expanded]")?.getAttribute("aria-expanded")].join("|");
    const same = now === last;
    last = now;
    return same;
  }).toBe(true);
}

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  const rerender = async (next: ReactNode) => {
    await act(async () => root.render(next));
    await settle(host);
  };
  await rerender(node);
  return {
    host,
    pane: host.querySelector<HTMLElement>('[data-ouro="conversation-pane"]')!,
    scroller: host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!,
    rerender,
  };
}

afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => mounted.splice(0).forEach(({ host, root }) => {
    root.unmount();
    host.remove();
  }));
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

function Chat({ height = 800, context, pinHeight = 32, withPin = true, ...rest }: {
  height?: number;
  context?: ReactNode;
  pinHeight?: number;
  withPin?: boolean;
} & Partial<ConversationPaneProps>) {
  return (
    <ConversationPane
      label="Crew conversation"
      header={<PaneHeader title={<span style={{ lineHeight: "24px" }}>Crew</span>} />}
      pinned={withPin ? { title: "Meeting in progress", children: <div style={{ minHeight: pinHeight }}><Button size="sm">Join meeting</Button></div> } : undefined}
      composer={<Composer label="Message" context={context} onSend={() => {}} />}
      messageList={{ springy: false, windowing: false }}
      style={{ height, width: 340 }}
      {...rest}
    >
      {Array.from({ length: 60 }, (_, index) => (
        <Message key={index} id={`chrome-message-${index}`} role="assistant" name="Ana" dateTime={`2026-01-${String(Math.floor(index / 10) + 1).padStart(2, "0")}T10:00:00Z`}>
          Message {index}: we can read the entire conversation without meeting cards in the way.
        </Message>
      ))}
    </ConversationPane>
  );
}

const bottom = (scroller: HTMLElement) => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
const pinToggle = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('[data-ouro-part="pinned-toggle"]')!;
const details = (host: HTMLElement) => host.querySelector<HTMLElement>('[data-slot="conversation-pane-pin-details"]')!;
const header = (host: HTMLElement) => host.querySelector<HTMLElement>('[data-slot="conversation-pane-header"]')!;
const composer = (host: HTMLElement) => host.querySelector<HTMLElement>('[data-slot="conversation-pane-composer"]')!;

describe("ConversationPane", () => {
  it("fits the compact header and pin target without a scrollbar", async () => {
    const { host } = await render(<Chat height={340} />);
    const viewport = header(host).querySelector<HTMLElement>("[data-scroll-viewport]")!;
    expect(viewport.scrollHeight).toBe(viewport.clientHeight);
    expect(pinToggle(host).getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(details(host).hidden).toBe(true);
    await act(async () => pinToggle(host).focus());
    expect(getComputedStyle(pinToggle(host)).outlineOffset).toBe("-2px");
  });

  it("opens a pin that fits in the first commit, before any frame", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    mounted.push({ host, root });
    const held = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);
    try {
      await act(async () => root.render(<Chat />));
      expect(pinToggle(host).getAttribute("aria-expanded")).toBe("true");
    } finally {
      held.mockRestore();
    }
  });

  it("bounds the header and compacts a pin on resize and content growth", async () => {
    const { host, rerender } = await render(<Chat />);
    expect(pinToggle(host).getAttribute("aria-expanded")).toBe("true");
    expect(header(host).getBoundingClientRect().height).toBeLessThanOrEqual(160);
    await rerender(<Chat height={400} />);
    expect(pinToggle(host).getAttribute("aria-expanded")).toBe("false");
    expect(details(host).hidden).toBe(true);
    expect(header(host).getBoundingClientRect().height).toBeLessThanOrEqual(80);
    await rerender(<Chat />);
    expect(pinToggle(host).getAttribute("aria-expanded")).toBe("true");
    await rerender(<Chat pinHeight={400} />);
    expect(pinToggle(host).getAttribute("aria-expanded")).toBe("false");
    await rerender(<Chat pinHeight={32} />);
    expect(pinToggle(host).getAttribute("aria-expanded")).toBe("true");
  });

  it("opens oversized pinned details inside the budget without hiding focused content on resize", async () => {
    const { host, rerender } = await render(<Chat pinHeight={400} />);
    expect(details(host).hidden).toBe(true);
    pinToggle(host).focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => details(host).hidden).toBe(false);
    expect(header(host).getBoundingClientRect().height).toBeLessThanOrEqual(160);
    const viewport = header(host).querySelector<HTMLElement>("[data-scroll-viewport]")!;
    expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight);
    expect(pinToggle(host).getAttribute("aria-controls")).toBe(details(host).id);
    await act(async () => host.querySelector<HTMLButtonElement>('[data-slot="conversation-pane-pin-details"] button')!.focus());
    const focused = document.activeElement;
    await rerender(<Chat height={260} pinHeight={400} />);
    expect(document.activeElement).toBe(focused);
    expect(details(host).hidden).toBe(false);
    expect(header(host).getBoundingClientRect().height).toBeLessThanOrEqual(52);
    await act(async () => pinToggle(host).click());
    expect(details(host).hidden).toBe(true);
    expect(document.activeElement).toBe(pinToggle(host));
  });

  it("defers automatic compaction until focus leaves the pinned card", async () => {
    const pinned = { title: "Meeting in progress", children: <><Button>Join meeting</Button><Button>Meeting details</Button></> };
    const { host, rerender } = await render(<Chat pinned={pinned} />);
    const join = host.querySelector<HTMLButtonElement>('[data-slot="conversation-pane-pin-details"] button')!;
    await act(async () => join.focus());
    await rerender(<Chat height={260} pinned={pinned} />);
    expect(document.activeElement).toBe(join);
    expect(details(host).hidden).toBe(false);
    const second = details(host).querySelectorAll<HTMLButtonElement>("button")[1]!;
    await pressTab();
    expect(document.activeElement).toBe(second);
    expect(details(host).hidden).toBe(false);
    await act(async () => host.querySelector<HTMLTextAreaElement>("textarea")!.focus({ preventScroll: true }));
    await expect.poll(() => details(host).hidden).toBe(true);
  });

  it("remeasures a closed pin when its own content changes without a new pane render", async () => {
    const { host } = await render(<Chat />);
    const card = details(host).firstElementChild as HTMLElement;
    await act(async () => { card.style.minHeight = "400px"; });
    await expect.poll(() => details(host).hidden).toBe(true);
    await act(async () => { card.style.minHeight = "32px"; });
    await expect.poll(() => details(host).hidden).toBe(false);
    const text = document.createTextNode("Meeting details ".repeat(100));
    await act(async () => { card.append(text); });
    await expect.poll(() => details(host).hidden).toBe(true);
    await act(async () => { text.nodeValue = "Meeting details"; });
    await expect.poll(() => details(host).hidden).toBe(false);
  });

  it("separates all chrome from messages and avatars at the start, middle and end", async () => {
    const { host, scroller } = await render(<Chat messageList={{ springy: false, windowing: false, hasOlder: true, loadingOlder: true }} />);
    for (const fraction of [0, 0.5, 1]) {
      await act(async () => { scroller.scrollTop = (scroller.scrollHeight - scroller.clientHeight) * fraction; });
      await settle(host);
      const view = scroller.getBoundingClientRect();
      expect(header(host).getBoundingClientRect().bottom).toBeLessThanOrEqual(view.top);
      expect(composer(host).getBoundingClientRect().top).toBeGreaterThanOrEqual(view.bottom);
      const chrome = [
        header(host),
        composer(host),
        ...host.querySelectorAll<HTMLElement>("[data-ouro-message-list-jump], [data-ouro-message-list-older]"),
      ].filter((node) => node.getBoundingClientRect().height > 0);
      for (const node of chrome) {
        const box = node.getBoundingClientRect();
        expect(box.bottom <= view.top || box.top >= view.bottom).toBe(true);
        for (const content of scroller.querySelectorAll<HTMLElement>('[data-ouro="message"], [data-ouro="avatar"]')) {
          const reading = content.getBoundingClientRect();
          const top = Math.max(reading.top, view.top);
          const end = Math.min(reading.bottom, view.bottom);
          if (end > top) expect(Math.min(box.bottom, end) - Math.max(box.top, top)).toBeLessThanOrEqual(0);
        }
      }
      for (const divider of scroller.querySelectorAll<HTMLElement>('[data-slot="message-list-divider"]')) {
        const box = divider.getBoundingClientRect();
        for (const text of scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')) {
          const message = text.getBoundingClientRect();
          expect(Math.min(box.bottom, message.bottom) - Math.max(box.top, message.top)).toBeLessThanOrEqual(1);
        }
      }
    }
    const jump = page.getByRole("button", { name: "Jump to latest" });
    await act(async () => { scroller.scrollTop = 0; });
    await expect.element(jump).toBeVisible();
    await jump.click();
    await expect.poll(() => bottom(scroller)).toBeLessThanOrEqual(1);
  });

  it("grows and shrinks composer context without moving a historical message", async () => {
    const { host, scroller, rerender } = await render(<Chat withPin={false} height={600} />);
    await act(async () => { scroller.scrollTop = scroller.scrollHeight / 2; });
    await settle(host);
    const view = scroller.getBoundingClientRect();
    const anchor = [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].find((node) => node.getBoundingClientRect().top > view.top + 10)!;
    const top = anchor.getBoundingClientRect().top;
    const scrollTop = scroller.scrollTop;
    for (const height of [64, 400, 0, 80, 0]) {
      await rerender(<Chat withPin={false} height={600} context={height ? <div style={{ height }}>Reply, attachments and agent context</div> : undefined} />);
      expect(Math.abs(anchor.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
      expect(Math.abs(scroller.scrollTop - scrollTop)).toBeLessThanOrEqual(1);
      expect(composer(host).getBoundingClientRect().height).toBeLessThanOrEqual(180);
      expect(composer(host).getBoundingClientRect().top).toBeGreaterThanOrEqual(scroller.getBoundingClientRect().bottom);
    }
  });

  it("keeps the newest message in view as composer context grows and shrinks", async () => {
    const { host, scroller, rerender } = await render(<Chat withPin={false} height={600} />);
    for (const height of [80, 500, 0]) {
      await rerender(<Chat withPin={false} height={600} context={height ? <div style={{ height }}>Context</div> : undefined} />);
      await expect.poll(() => bottom(scroller)).toBeLessThanOrEqual(1);
      const newest = host.querySelector("#chrome-message-59")!.getBoundingClientRect();
      expect(newest.bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().bottom);
    }
  });

  it("keeps long titles whole and details reachable with enlarged text, RTL and reduced motion", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const title = "Reunión en curso para preparar juntos el próximo viaje ".repeat(3);
    const { host, pane, scroller } = await render(
      <Chat dir="rtl" style={{ height: 480, width: 280, fontSize: 24 }} pinned={{ title, children: <Button>Join meeting</Button> }} />,
    );
    const toggle = pinToggle(host);
    expect(toggle.textContent).toBe(title);
    expect(toggle.scrollWidth).toBeLessThanOrEqual(toggle.clientWidth);
    expect(pane.scrollWidth).toBeLessThanOrEqual(pane.clientWidth);
    expect(header(host).getBoundingClientRect().height).toBeLessThanOrEqual(96);
    expect(scroller.clientHeight).toBeGreaterThan(200);
    await act(async () => toggle.focus());
    await userEvent.keyboard("{Enter}");
    expect(details(host).hidden).toBe(false);
    await expect.poll(() => pane.getAnimations({ subtree: true }).filter((animation) => animation.playState === "running")).toEqual([]);
  });

  it("forwards root attributes and a ref and passes message-list options without a pin", async () => {
    const ref = createRef<HTMLDivElement>();
    const { host, pane, scroller } = await render(<Chat withPin={false} ref={ref} id="crew-pane" className="mb-8" messageList={{ initialAnchor: "chrome-message-20", windowing: false, springy: false }} />);
    expect(ref.current).toBe(pane);
    expect(pane.id).toBe("crew-pane");
    expect(getComputedStyle(pane).marginBottom).toBe("32px");
    expect(host.querySelector('[data-slot="conversation-pane-pin"]')).toBeNull();
    expect(bottom(scroller)).toBeGreaterThan(100);
    expect(host.querySelector("#chrome-message-20")!.getBoundingClientRect().top).toBeGreaterThan(scroller.getBoundingClientRect().top);
  });

  it("names the fix for a guessed heading prop once per instance", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await render(<Chat {...({ heading: "Crew" } as object)} />);
    expect(warn).toHaveBeenCalledExactlyOnceWith('[ouro-ui] ConversationPane: heading is not a prop. Fix: <ConversationPane header={<PaneHeader title="Conversation" />} composer={composer} label="Conversation">.');
  });

  it("names a missing conversation label", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await render(<Chat {...({ label: undefined } as unknown as Partial<ConversationPaneProps>)} />);
    expect(warn).toHaveBeenCalledWith('[ouro-ui] ConversationPane: label is missing. Fix: <ConversationPane label="Crew" header={header} composer={composer}>.');
  });

  it("names the header and composer regions by default", async () => {
    const { host } = await render(<Chat />);
    expect(host.querySelector('[data-slot="conversation-pane-header"] [aria-label="Conversation header"]')).not.toBeNull();
    expect(host.querySelector('[data-slot="conversation-pane-composer"] [aria-label="Message composer"]')).not.toBeNull();
  });

  it("names an appearance class and the fix", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await render(<Chat className="bg-red-500" />);
    expect(warn).toHaveBeenCalledWith('[ouro-ui] ConversationPane: "bg-red-500" sets appearance, and className is for layout only. Fix: remove appearance classes; ConversationPane reads the theme.');
  });

  it("renders the pin closed on the server, so a pin that does not fit never flashes open", () => {
    const html = renderToString(<Chat />);
    expect(html).toMatch(/aria-expanded="false"/);
  });

  it("draws the chevron for the pin's state, up when open and down when closed", async () => {
    const { host, rerender } = await render(<Chat />);
    const chevron = () => host.querySelector('[data-slot="conversation-pane-pin-icon"] path')!.getAttribute("d");
    expect(pinToggle(host).getAttribute("aria-expanded")).toBe("true");
    expect(chevron()).toBe("m4 10 4-4 4 4");
    await rerender(<Chat height={400} />);
    expect(pinToggle(host).getAttribute("aria-expanded")).toBe("false");
    expect(chevron()).toBe("m4 6 4 4 4-4");
  });

  it("opens a pin whose header is exactly at its 160px budget and compacts one pixel over", async () => {
    const headerContent = (host: HTMLElement) => host.querySelector<HTMLElement>('[data-slot="conversation-pane-header-content"]')!;
    const first = await render(<Chat height={1000} pinHeight={40} />);
    expect(pinToggle(first.host).getAttribute("aria-expanded")).toBe("true");
    const natural = headerContent(first.host).scrollHeight;
    const exact = 40 + (160 - natural);
    await first.rerender(<Chat height={1000} pinHeight={exact} />);
    expect(headerContent(first.host).scrollHeight).toBe(160);
    expect(pinToggle(first.host).getAttribute("aria-expanded")).toBe("true");
    await first.rerender(<Chat height={1000} pinHeight={exact + 1} />);
    expect(pinToggle(first.host).getAttribute("aria-expanded")).toBe("false");
  });

  it("measures a pin that arrives after the pane first rendered", async () => {
    const { host, rerender } = await render(<Chat withPin={false} />);
    await rerender(<Chat />);
    expect(pinToggle(host).getAttribute("aria-expanded")).toBe("true");
  });

  it("watches the pane, header and card for size, and the header's content and attributes for changes, then lets go on unmount", async () => {
    const watched: Element[] = [];
    const resizeObserve = ResizeObserver.prototype.observe;
    vi.spyOn(ResizeObserver.prototype, "observe").mockImplementation(function (this: ResizeObserver, target, options) {
      watched.push(target);
      return resizeObserve.call(this, target, options);
    });
    const owners = new Map<MutationObserver, { target: Node; options: MutationObserverInit | undefined }>();
    const mutationObserve = MutationObserver.prototype.observe;
    vi.spyOn(MutationObserver.prototype, "observe").mockImplementation(function (this: MutationObserver, target, options) {
      owners.set(this, { target, options });
      return mutationObserve.call(this, target, options);
    });
    const disconnected = new Set<MutationObserver>();
    const mutationDisconnect = MutationObserver.prototype.disconnect;
    vi.spyOn(MutationObserver.prototype, "disconnect").mockImplementation(function (this: MutationObserver) {
      disconnected.add(this);
      return mutationDisconnect.call(this);
    });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(<Chat />));
      await frame();
      const content = host.querySelector('[data-slot="conversation-pane-header-content"]')!;
      expect(watched).toContain(host.querySelector('[data-ouro="conversation-pane"]'));
      expect(watched).toContain(content);
      expect(watched).toContain(details(host));
      const own = [...owners].find(([, value]) => value.target === content)!;
      expect(own[1].options).toEqual({ childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["style", "class"] });
      await act(async () => root.unmount());
      expect(disconnected.has(own[0])).toBe(true);
    } finally {
      host.remove();
    }
  });

  it("starts no watching when it unmounts before its first frame", async () => {
    const watched: Element[] = [];
    const resizeObserve = ResizeObserver.prototype.observe;
    vi.spyOn(ResizeObserver.prototype, "observe").mockImplementation(function (this: ResizeObserver, target, options) {
      watched.push(target);
      return resizeObserve.call(this, target, options);
    });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    flushSync(() => root.render(<Chat />));
    const pane = host.querySelector('[data-ouro="conversation-pane"]')!;
    flushSync(() => root.unmount());
    await frame();
    host.remove();
    expect(watched).not.toContain(pane);
  });

  it("hands focus to the pin's button without scrolling when it closes around the focused card", async () => {
    const pinned = { title: "Meeting in progress", children: <Button>Join meeting</Button> };
    const { host } = await render(<Chat pinned={pinned} />);
    const join = host.querySelector<HTMLButtonElement>('[data-slot="conversation-pane-pin-details"] button')!;
    await act(async () => join.focus());
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    await act(async () => pinToggle(host).click());
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(pinToggle(host));
    expect(pinToggle(host).getAttribute("aria-expanded")).toBe("false");
  });

  it("leaves focus where it is when the pin changes with focus outside its card", async () => {
    const { host } = await render(<Chat />);
    const field = host.querySelector<HTMLTextAreaElement>("textarea")!;
    await act(async () => field.focus({ preventScroll: true }));
    expect(pinToggle(host).getAttribute("aria-expanded")).toBe("true");
    await act(async () => pinToggle(host).click());
    expect(pinToggle(host).getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(field);
    await act(async () => pinToggle(host).click());
    expect(pinToggle(host).getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(field);
  });
});
