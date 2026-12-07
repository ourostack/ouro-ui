import { createElement, createRef, useLayoutEffect, useState, type ComponentType, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, server, userEvent } from "vitest/browser";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, type MessageListActions } from "@/registry/ouro/components/ouro/message/message-list";
import { TextArea } from "@/registry/ouro/components/ouro/text-field/text-area";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { expectHiddenSpinner } from "@/registry/ouro/lib/ouro/testing/hidden-spinner";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const roots: Root[] = [];
it("MessageList pauses its older-rows loading animation while hidden and resumes when shown", async () => {
  const { list } = await render(<div style={{ opacity: 0 }}><Chat items={history(2)} loadingOlder /></div>);
  await expectHiddenSpinner(list.querySelector("[data-ouro-spinner]")!, list.parentElement!);
});
let mounted: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return {
    host,
    rerender: (next: ReactNode) => act(async () => root.render(next)),
    get list() {
      return host.querySelector<HTMLElement>('[data-ouro="message-list"]')!;
    },
    get scroller() {
      return host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    },
    get live() {
      return host.querySelector<HTMLElement>("[data-ouro-message-list-live]")!;
    },
  };
}

interface Item {
  id: number | string;
  role: "user" | "assistant";
  text: string;
  streaming?: boolean;
  /** Hidden by the app with `display: none`, so it has no box. */
  hidden?: boolean;
}

const history = (count: number, from = 0): Item[] =>
  Array.from({ length: count }, (_, offset) => ({
    id: from + offset,
    role: (from + offset) % 2 ? "assistant" : "user",
    text: `Message ${from + offset}: ${"step ".repeat(12)}`,
  }));

/** The first message whose top is inside the list's view, and where that top is. */
function firstVisible(scroller: HTMLElement): { message: Element; top: number } {
  const viewTop = scroller.getBoundingClientRect().top;
  const message = [...scroller.querySelectorAll('[data-ouro="message"]')].find((node) => node.getBoundingClientRect().top >= viewTop)!;
  return { message, top: message.getBoundingClientRect().top };
}

function Chat({
  items,
  label = "Conversation",
  ...rest
}: {
  items: Item[];
  label?: string;
  jumpLabel?: string;
  initialAnchor?: string;
  newMessageLabel?: (author: string, text: string) => string;
  loadingOlder?: boolean;
  loadingOlderLabel?: string;
  hasOlder?: boolean;
  windowing?: boolean;
  ref?: ((node: HTMLDivElement | null) => void) | undefined;
}) {
  return (
    <MessageList label={label} style={{ height: 300 }} {...rest}>
      {items.map((item) => (
        <Message key={item.id} role={item.role} name={item.role === "user" ? "Ana" : "Ouro"} streaming={item.streaming} style={item.hidden ? { display: "none" } : undefined}>
          {item.text}
        </Message>
      ))}
    </MessageList>
  );
}

const distanceFromBottom = (scroller: HTMLElement) => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;

/** Each text the live region gained, in order, collected from its mutations. */
function recordAnnouncements(live: HTMLElement): { spoken: string[]; stop: () => void } {
  const spoken: string[] = [];
  const observer = new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) spoken.push(node.textContent ?? "");
  });
  observer.observe(live, { childList: true, subtree: true });
  return { spoken, stop: () => observer.disconnect() };
}

/** Scrolls with the real mouse wheel over the list, as a person would, and waits for the scroll to settle. */
async function wheel(scroller: HTMLElement, deltaY: number) {
  const before = scroller.scrollTop;
  await userEvent.wheel(scroller, { delta: { y: deltaY } });
  await expect.poll(() => scroller.scrollTop !== before).toBe(true);
  await settle(scroller);
}

/** Waits until the scroll position reads the same across two frames, no message springs, and no wheel carry is held in a translate. */
async function settle(scroller: HTMLElement) {
  let last = -1;
  await expect
    .poll(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const same = scroller.scrollTop === last;
      last = scroller.scrollTop;
      return same;
    })
    .toBe(true);
  // And the messages have come to rest from the springs, so where each is drawn is where it is laid out.
  await expect.poll(() => scroller.querySelector("[data-ouro-settling]")).toBeNull();
  // And the wheel has rested past a turn it may still be carrying, so the scroll position holds the pixel it will keep, not one still
  // held back in a translate pending the pay a later wheel rest would otherwise write on its own.
  await expect.poll(() => scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")?.style.translate ?? "").toBe("");
}

/** A message slot built with raw DOM, not React, so a test can shape exactly what one browser mutation adds: wrapped
 * in its own slot (as the list's own children are), so the list's other observers read it like a real message. */
function fakeSlot(key: string, role: string, text: string): HTMLElement {
  const slot = document.createElement("div");
  slot.setAttribute("data-ouro-message-list-slot", key);
  slot.className = "contents";
  const item = document.createElement("div");
  item.setAttribute("data-ouro-message-list-item", "");
  item.setAttribute("data-role", role);
  item.textContent = text;
  slot.append(item);
  return slot;
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  // armHeld freezes requestAnimationFrame for its own test; real frames are back before anything unmounts, so a cleanup that
  // schedules one (none does today, but a later change might) still runs on the browser's own frames, not an abandoned fake one.
  vi.useRealTimers();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

describe("MessageList", () => {
  it("draws the elements and attributes of its frame, its floor, end mark and scroller included, in the first frame as once settled", async () => {
    const shape = (scroller: HTMLElement) =>
      [scroller, ...scroller.querySelectorAll("[data-ouro-message-list-floor], [data-ouro-message-list-end-mark], [data-ouro-message-list-content]")]
        .map((el) => `${el.tagName} ${[...el.attributes].map((attribute) => attribute.name).sort().join(",")} ${el.getBoundingClientRect().width > 0 ? "drawn" : "not drawn"}`)
        .join("\n");
    const { scroller } = await render(<Chat items={history(40, 10)} />);
    const first = shape(scroller);
    await settle(scroller);
    scroller.scrollTop = 0;
    await settle(scroller);
    expect(shape(scroller)).toBe(first);
  });

  it("sits a short conversation at its bottom, by the composer under it, with the room above it empty", async () => {
    const { scroller } = await render(<Chat items={history(2)} />);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const messages = scroller.querySelectorAll('[data-ouro="message"]');
    const last = messages[messages.length - 1]!.getBoundingClientRect();
    const padding = parseFloat(getComputedStyle(content).paddingBottom);
    expect(scroller.getBoundingClientRect().bottom - last.bottom).toBeCloseTo(padding, 0);
    expect(messages[0]!.getBoundingClientRect().top - scroller.getBoundingClientRect().top).toBeGreaterThan(padding);
    expect(scroller.scrollHeight).toBe(scroller.clientHeight);
  });

  it("sits what starts a short conversation, its first child, right above the first message", async () => {
    const { scroller } = await render(
      <MessageList label="Conversation" style={{ height: 300 }}>
        <p data-start="" style={{ margin: 0 }}>
          The start of your conversation with Ana
        </p>
        <Message role="user" name="Ana">
          Hello
        </Message>
      </MessageList>,
    );
    const start = scroller.querySelector("[data-start]")!.getBoundingClientRect();
    const first = scroller.querySelector('[data-ouro="message"]')!.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(scroller.querySelector("[data-ouro-message-list-content]")!).rowGap);
    expect(first.top - start.bottom).toBeCloseTo(gap, 0);
    expect(start.top - scroller.getBoundingClientRect().top).toBeGreaterThan(gap);
  });

  it("outlines the scrollable region under forced colours, so a contrast theme shows where it ends", async () => {
    await commands.emulateMedia({ forcedColors: "active" });
    try {
      // Without messages the region itself is the Tab stop while it scrolls.
      const { scroller } = await render(
        <MessageList label="Notes" style={{ height: 300 }}>
          <p>{"A long note. ".repeat(300)}</p>
        </MessageList>,
      );
      await expect.poll(() => scroller.getAttribute("tabindex")).toBe("0");
      expect(getComputedStyle(scroller).outlineStyle).toBe("solid");
      expect(parseFloat(getComputedStyle(scroller).outlineWidth)).toBeGreaterThan(0);
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });

  it("draws its focus ring whole over content that sticks to an edge, and leaves the pointer to the content", async () => {
    // Without messages the region itself is the Tab stop while it scrolls.
    const { list, scroller } = await render(
      <>
        <button type="button">Before</button>
        <MessageList label="Notes" style={{ height: 300 }}>
          <div style={{ position: "sticky", top: 0, zIndex: 10, height: 40, background: "var(--background)" }}>Notes</div>
          <p>{"A long note. ".repeat(300)}</p>
        </MessageList>
      </>,
    );
    await expect.poll(() => scroller.getAttribute("tabindex")).toBe("0");
    // At rest nothing lies over the content, so a contrast check sees the text's own background.
    const overlay = list.querySelector<HTMLElement>("[data-ouro-message-list-focus-ring]")!;
    expect(getComputedStyle(overlay).display).toBe("none");
    page.getByRole("button", { name: "Before" }).element().focus();
    await pressTab();
    expect(document.activeElement).toBe(scroller);
    // Scrolled, the sticky header sits over the content at the region's top edge.
    await act(async () => void (scroller.scrollTop = 200));
    expect(getComputedStyle(overlay).display).toBe("block");
    await act(async () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    // The ring's colour as pixels, and the list's pixels as the screen shows them.
    const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    probe.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--ring");
    probe.fillRect(0, 0, 1, 1);
    const ring = [...probe.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    const image = new Image();
    image.src = `data:image/png;base64,${await page.screenshot({ save: false, element: list, animations: "disabled" })}`;
    await image.decode();
    const shot = document.createElement("canvas");
    shot.width = image.naturalWidth;
    shot.height = image.naturalHeight;
    const context = shot.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(image, 0, 0);
    const scale = image.naturalWidth / list.getBoundingClientRect().width;
    const { width, height } = list.getBoundingClientRect();
    // One pixel in from the middle of each edge, inside the 2px ring.
    const edges = { top: [width / 2, 1], bottom: [width / 2, height - 1], start: [1, height / 2], end: [width - 1, height / 2] };
    const shown = Object.fromEntries(
      Object.entries(edges).map(([edge, [x, y]]) => {
        const pixel = [...context.getImageData(Math.floor(x! * scale), Math.floor(y! * scale), 1, 1).data.slice(0, 3)];
        return [edge, pixel.every((value, index) => Math.abs(value - ring[index]!) <= 24)];
      }),
    );
    expect(shown).toEqual({ top: true, bottom: true, start: true, end: true });
    // The ring takes no pointer: a press on the sticky header lands on the header.
    const header = scroller.querySelector<HTMLElement>("[style*='sticky']")!;
    const box = header.getBoundingClientRect();
    expect(document.elementFromPoint(box.left + box.width / 2, box.top + 1)).toBe(header);
  });

  it("keeps its messages' parts inside its own scroll box, so focus and scrollIntoView never scroll a box around it", async () => {
    const { host, scroller } = await render(
      <div data-frame="" style={{ height: 400, overflow: "hidden" }}>
        <div style={{ height: 100 }} />
        <MessageList label="Channel" style={{ height: 300 }}>
          {posts(14)}
        </MessageList>
      </div>,
    );
    const frame = host.querySelector<HTMLElement>("[data-frame]")!;
    // Everything placed absolutely in the list, such as each message's screen-reader text, stays in the list's overflow.
    expect(frame.scrollHeight).toBe(frame.clientHeight);
    const first = document.getElementById("post-0")!;
    await act(async () => first.focus());
    first.scrollIntoView({ block: "start" });
    await settle(scroller);
    expect(scroller.scrollTop).toBeLessThan(scroller.scrollHeight - scroller.clientHeight);
    expect(frame.scrollTop).toBe(0);
    expect(document.scrollingElement!.scrollTop).toBe(0);
  });

  it("is a named region that opens at the newest message, which is its Tab stop", async () => {
    const { scroller } = await render(<Chat items={history(20)} />);
    await expect.element(page.getByRole("region", { name: "Conversation" })).toBeVisible();
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(scroller.hasAttribute("tabindex")).toBe(false);
    const messages = [...scroller.querySelectorAll('[data-ouro="message"]')];
    expect(messages.map((message) => message.getAttribute("tabindex"))).toEqual([...Array<string>(19).fill("-1"), "0"]);
  });

  it("follows new messages and streaming text while the reader is at the bottom", async () => {
    const items = history(20);
    const { scroller, rerender } = await render(<Chat items={items} />);
    const next = [...items, { id: 20, role: "assistant" as const, text: "Rest", streaming: true }];
    await rerender(<Chat items={next} />);
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    const grown = [...items, { id: 20, role: "assistant" as const, text: "Rest the dough. ".repeat(40), streaming: true }];
    await rerender(<Chat items={grown} />);
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
  });

  it("follows its end at the bottom when something in a message reaches past it, though no message changes size", async () => {
    const items = history(20);
    // Placed from the newest message's text, and reaching far below it, as a reply's action bar does beside a short last line.
    const Overhang = ({ late }: { late: boolean }) => (
      <MessageList label="Conversation" style={{ height: 300 }}>
        {items.map((item, index) => (
          <Message key={item.id} role={item.role} name="Ana">
            <span style={{ position: "relative", display: "block" }}>
              {item.text}
              {late && index === items.length - 1 && <span data-overhang="" style={{ position: "absolute", insetInlineStart: 0, top: 0, width: 8, height: 400 }} />}
            </span>
          </Message>
        ))}
      </MessageList>
    );
    const { scroller, rerender } = await render(<Overhang late={false} />);
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    await settle(scroller);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const height = content.getBoundingClientRect().height;
    const top = scroller.scrollTop;
    await rerender(<Overhang late />);
    // Nothing changed size: only the end moved.
    expect(content.getBoundingClientRect().height).toBe(height);
    expect(scroller.scrollHeight - scroller.clientHeight).toBeGreaterThan(top + 100);
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    await settle(scroller);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
  });

  it("stays at the end while the reader edits the newest message in place and it grows", async () => {
    const items = history(20);
    const { scroller } = await render(
      <MessageList label="Conversation" style={{ height: 300 }}>
        {items.map((item) => (
          <Message key={item.id} role={item.role} name="Ana">
            {item.text}
          </Message>
        ))}
        <Message role="user" name="Ana">
          <TextArea label="Edit your message" hideLabel variant="plain" autoGrow rows={1} maxRows={8} defaultValue={"Line one\nLine two\nLine three"} />
        </Message>
      </MessageList>,
    );
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    await settle(scroller);
    const editor = page.getByRole("textbox", { name: "Edit your message" });
    // A new line: the editor and the message grow, and the list follows to the end.
    await userEvent.type(editor, "{End}{Enter}Line four");
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    // More on the same line: the editor measures itself on each key and stays its height.
    await userEvent.type(editor, " and five");
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
  });

  it("never moves the view once the reader scrolls up, and offers a jump to the latest", async () => {
    const items = history(20);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    const top = scroller.scrollTop;
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();

    await rerender(<Chat items={[...items, { id: 20, role: "assistant", text: "A new reply" }]} />);
    await rerender(<Chat items={[...items, { id: 20, role: "assistant", text: "A new reply. ".repeat(40) }]} />);
    // Two frames, so a resize observer or scroll would have run.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(scroller.scrollTop).toBe(top);

    await userEvent.click(page.getByRole("button", { name: "Jump to latest" }));
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    await expect.poll(() => page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    // Focus moves to the newest message, not to <body>, when the button goes.
    expect(document.activeElement).toBe([...scroller.querySelectorAll('[data-ouro="message"]')].at(-1));

    // Back at the bottom, it follows again.
    await rerender(<Chat items={[...items, { id: 20, role: "assistant", text: "A new reply" }, { id: 21, role: "user", text: "Thanks" }]} />);
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
  });

  it("keeps the reader's place when older history loads in the same update that changes the key of the message they are on", async () => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat windowing={false} items={items} />);
    await wheel(scroller, -400);
    const before = firstVisible(scroller);
    const index = [...scroller.querySelectorAll('[data-ouro="message"]')].indexOf(before.message);
    const swapped = items.map((item, at) => (at === index ? { ...item, id: `server-${item.id}` } : item));
    await rerender(<Chat windowing={false} items={[...history(10), ...swapped]} />);
    await settle(scroller);
    const replacement = scroller.querySelectorAll('[data-ouro="message"]')[index + 10]!;
    expect(Math.abs(replacement.getBoundingClientRect().top - before.top)).toBeLessThanOrEqual(1);
  });

  it("follows again once the reader scrolls back down to the bottom", async () => {
    const items = history(20);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -200);
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
    await wheel(scroller, 10_000);
    await expect.poll(() => page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    await rerender(<Chat items={[...items, { id: 20, role: "assistant", text: "More" }]} />);
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
  });

  it("stays put when the reader scrolls up only a few pixels", async () => {
    const items = history(20);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -3);
    const top = scroller.scrollTop;
    await rerender(<Chat items={[...items, { id: 20, role: "assistant", text: "More" }]} />);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(scroller.scrollTop).toBe(top);
  });

  it("takes a translated jump label", async () => {
    const { scroller } = await render(<Chat items={history(20)} jumpLabel="Aller au dernier" />);
    await wheel(scroller, -400);
    await expect.element(page.getByRole("button", { name: "Aller au dernier" })).toBeVisible();
  });

  it("announces each new message once, politely, and never the history", async () => {
    const items = history(6);
    const { live, rerender } = await render(<Chat items={items} />);
    expect(live.getAttribute("aria-live")).toBe("polite");
    expect(live.textContent).toBe("");
    const { spoken, stop } = recordAnnouncements(live);

    await rerender(<Chat items={[...items, { id: 6, role: "assistant", text: "Preheat the oven." }]} />);
    // Re-rendering the same messages says nothing new.
    await rerender(<Chat items={[...items, { id: 6, role: "assistant", text: "Preheat the oven." }]} />);
    await rerender(<Chat label="Chat" items={[...items, { id: 6, role: "assistant", text: "Preheat the oven." }]} />);
    stop();
    expect(spoken).toEqual(["Ouro: Preheat the oven."]);
  });

  it("reads innerText only for a message it reads out, not for a user's message or a streamed token", async () => {
    const items = history(2);
    const { live, rerender } = await render(<Chat items={items} />);
    const { spoken, stop } = recordAnnouncements(live);
    const layout = vi.spyOn(HTMLElement.prototype, "innerText", "get");
    await rerender(<Chat items={[...items, { id: 2, role: "user", text: "Thanks" }]} />);
    await rerender(<Chat items={[...items, { id: 2, role: "user", text: "Thanks" }, { id: 3, role: "assistant", text: "Rest", streaming: true }]} />);
    await rerender(<Chat items={[...items, { id: 2, role: "user", text: "Thanks" }, { id: 3, role: "assistant", text: "Rest it", streaming: true }]} />);
    await act(async () => {});
    expect(layout).not.toHaveBeenCalled();
    await rerender(<Chat items={[...items, { id: 2, role: "user", text: "Thanks" }, { id: 3, role: "assistant", text: "Rest it." }]} />);
    await expect.poll(() => spoken.length).toBe(1);
    expect(layout).toHaveBeenCalled();
    stop();
    expect(spoken).toEqual(["Ouro: Rest it."]);
  });

  it("reads out nothing while it is in a closed panel, without laying out what the panel hides, and reads on once shown", async () => {
    const items = history(2);
    const panel = (node: ReactNode, open: boolean) => <div hidden={open ? undefined : ("until-found" as unknown as boolean)}>{node}</div>;
    const { live, rerender } = await render(panel(<Chat items={items} />, false));
    const { spoken, stop } = recordAnnouncements(live);
    const layout = vi.spyOn(HTMLElement.prototype, "innerText", "get");
    // A streaming reply that ends after the panel opens is still read.
    await rerender(panel(<Chat items={[...items, { id: 2, role: "assistant", text: "Hidden." }, { id: 3, role: "assistant", text: "Rest", streaming: true }]} />, false));
    await act(async () => {});
    expect(layout).not.toHaveBeenCalled();
    await rerender(panel(<Chat items={[...items, { id: 2, role: "assistant", text: "Hidden." }, { id: 3, role: "assistant", text: "Rest it." }]} />, true));
    await expect.poll(() => spoken.length).toBe(1);
    stop();
    expect(spoken).toEqual(["Ouro: Rest it."]);
  });

  it("does not read back the user's own message", async () => {
    const items = history(2);
    const { live, rerender } = await render(<Chat items={items} />);
    const { spoken, stop } = recordAnnouncements(live);
    await rerender(<Chat items={[...items, { id: 2, role: "user", text: "Thanks" }]} />);
    await act(async () => {});
    stop();
    expect(spoken).toEqual([]);
  });

  it("announces a streamed reply once, when it finishes, with its full text", async () => {
    const items = history(2);
    const { live, rerender } = await render(<Chat items={items} />);
    const { spoken, stop } = recordAnnouncements(live);
    await rerender(<Chat items={[...items, { id: 2, role: "assistant", text: "", streaming: true }]} />);
    await rerender(<Chat items={[...items, { id: 2, role: "assistant", text: "Rest it", streaming: true }]} />);
    await rerender(<Chat items={[...items, { id: 2, role: "assistant", text: "Rest it for an hour.", streaming: true }]} />);
    expect(spoken).toEqual([]);
    await rerender(<Chat items={[...items, { id: 2, role: "assistant", text: "Rest it for an hour." }]} />);
    await rerender(<Chat items={[...items, { id: 2, role: "assistant", text: "Rest it for an hour." }]} />);
    await expect.poll(() => spoken.length).toBe(1);
    stop();
    expect(spoken).toEqual(["Ouro: Rest it for an hour."]);
  });

  it("announces a reply that was streaming when the list mounted, once it finishes", async () => {
    const items = history(2);
    const { live, rerender } = await render(<Chat items={[...items, { id: 2, role: "assistant", text: "Rest", streaming: true }]} />);
    const { spoken, stop } = recordAnnouncements(live);
    await rerender(<Chat items={[...items, { id: 2, role: "assistant", text: "Rest it." }]} />);
    await expect.poll(() => spoken.length).toBe(1);
    stop();
    expect(spoken).toEqual(["Ouro: Rest it."]);
  });

  it("announces two messages that arrive together, each once, in order", async () => {
    const items = history(2);
    const { live, rerender } = await render(<Chat items={items} />);
    const { spoken, stop } = recordAnnouncements(live);
    await rerender(
      <Chat
        items={[
          ...items,
          { id: 2, role: "assistant", text: "First." },
          { id: 3, role: "assistant", text: "Second." },
        ]}
      />,
    );
    await expect.poll(() => spoken.length).toBe(2);
    stop();
    expect(spoken).toEqual(["Ouro: First.", "Ouro: Second."]);
  });

  it("announces nothing for the messages it mounts with", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const spoken: string[] = [];
    // Watch the live region from its creation, so a message announced on mount would be seen.
    const observer = new MutationObserver(() => {
      const live = host.querySelector("[data-ouro-message-list-live]");
      if (live?.textContent) spoken.push(live.textContent);
    });
    observer.observe(host, { childList: true, subtree: true, characterData: true });
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<Chat items={[...history(5), { id: 5, role: "assistant", text: "Rest it.", streaming: false }]} />));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    observer.disconnect();
    expect(spoken).toEqual([]);
  });

  it("announces a first reply that arrives in a list that mounted empty", async () => {
    const { live, rerender } = await render(<Chat items={[]} />);
    const { spoken, stop } = recordAnnouncements(live);
    await rerender(<Chat items={[{ id: 0, role: "assistant", text: "Hi, I'm Ouro." }]} />);
    await expect.poll(() => spoken.length).toBe(1);
    stop();
    expect(spoken).toEqual(["Ouro: Hi, I'm Ouro."]);
  });

  it("never announces the first messages that fill an empty list, such as history fetched after mount", async () => {
    const { live, rerender } = await render(<Chat items={[]} />);
    const { spoken, stop } = recordAnnouncements(live);
    await rerender(<Chat items={history(20)} />);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(spoken).toEqual([]);
    await rerender(<Chat items={[...history(20), { id: 20, role: "assistant", text: "Preheat the oven." }]} />);
    await expect.poll(() => spoken.length).toBe(1);
    stop();
    expect(spoken).toEqual(["Ouro: Preheat the oven."]);
  });

  it("draws the loading pill at once when the list mounts loading, and fades it in when loading starts later", async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      const pill = () => host.querySelector<HTMLElement>("[data-ouro-message-list-older] span")!;
      flushSync(() => root.render(<Chat items={history(3)} hasOlder loadingOlder />));
      expect(getComputedStyle(pill()).opacity).toBe("1");
      expect(pill().getAnimations()).toEqual([]);
      flushSync(() => root.render(<Chat items={history(3)} hasOlder />));
      flushSync(() => root.render(<Chat items={history(3)} hasOlder loadingOlder />));
      expect(pill().getAnimations().some((a) => a instanceof CSSTransition && a.transitionProperty === "opacity")).toBe(true);
    } finally {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      root.unmount();
      host.remove();
    }
  });

  it("never announces older history loaded above, and keeps the reader's place while it loads", async () => {
    const items = history(20, 10);
    const { scroller, live, rerender } = await render(<Chat items={items} />);
    const { spoken, stop } = recordAnnouncements(live);
    await wheel(scroller, -400);
    const before = firstVisible(scroller);
    await rerender(<Chat items={[...history(10), ...items]} />);
    await settle(scroller);
    expect(spoken).toEqual([]);
    // The message the reader was on has not moved.
    expect(Math.abs(before.message.getBoundingClientRect().top - before.top)).toBeLessThanOrEqual(1);
    expect(firstVisible(scroller).message).toBe(before.message);
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
    // A reply after that is still new.
    await rerender(<Chat items={[...history(10), ...items, { id: 30, role: "assistant", text: "Preheat the oven." }]} />);
    await expect.poll(() => spoken.length).toBe(1);
    stop();
    expect(spoken).toEqual(["Ouro: Preheat the oven."]);
  });

  it("keeps the reader's place exactly when they scroll and older history loads in the same frame", async () => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    const before = firstVisible(scroller);
    // The reader scrolls 30px up, and older messages arrive, before the browser draws again: the
    // browser sends the scroll event once the older messages are already in the page.
    scroller.scrollTop -= 30;
    await rerender(<Chat items={[...history(10), ...items]} />);
    await settle(scroller);
    // The message the reader was on moved only by their own 30px, not by the history above it.
    expect(Math.abs(before.message.getBoundingClientRect().top - (before.top + 30))).toBeLessThanOrEqual(1);
  });

  it("keeps the reader's place exactly when their scroll event comes after older history arrives, before the list has kept their place", async () => {
    const items = history(20, 10);
    const { scroller } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    const before = firstVisible(scroller);
    await act(async () => {
      scroller.scrollTop -= 30;
      // The older messages are in the page when the scroll event arrives, and the list has not yet kept the reader's place.
      flushSync(() => roots.at(-1)!.render(<Chat items={[...history(10), ...items]} />));
      scroller.dispatchEvent(new Event("scroll"));
    });
    await settle(scroller);
    expect(Math.abs(before.message.getBoundingClientRect().top - (before.top + 30))).toBeLessThanOrEqual(1);
  });

  it("keeps the first message whose top is in view in place when the one partly above it grows", async () => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    const view = scroller.getBoundingClientRect();
    const messages = [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    // Bring a message to sit partly above the view, so the next one is the first whose top is in view.
    const partly = messages.find((message) => message.getBoundingClientRect().bottom > view.top)!;
    scroller.scrollTop += partly.getBoundingClientRect().top - view.top + 10;
    await settle(scroller);
    const index = messages.indexOf(partly);
    const whole = messages[index + 1]!;
    const top = whole.getBoundingClientRect().top;
    await rerender(<Chat items={items.map((item, at) => (at === index ? { ...item, text: `${item.text} ${"more ".repeat(40)}` } : item))} />);
    await settle(scroller);
    expect(Math.abs(whole.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  });

  it("keeps the reader's place when a message between them and the newest grows", async () => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -800);
    const before = firstVisible(scroller);
    // The first message wholly below the reader's view grows; the newest messages, further down, move.
    const view = scroller.getBoundingClientRect();
    const grown = [...scroller.querySelectorAll('[data-ouro="message"]')].findIndex((message) => message.getBoundingClientRect().top >= view.bottom);
    await rerender(<Chat items={items.map((item, at) => (at === grown ? { ...item, text: `${item.text} ${"more ".repeat(40)}` } : item))} />);
    await settle(scroller);
    expect(Math.abs(before.message.getBoundingClientRect().top - before.top)).toBeLessThanOrEqual(1);
  });

  it("keeps the reader's place in a message that fills the view as it grows, and as a message above it grows", async () => {
    const items: Item[] = [...history(3, 10), { id: 13, role: "assistant", text: "A long reply that runs on. ".repeat(80) }, ...history(3, 14)];
    const { scroller, rerender } = await render(<Chat items={items} />);
    const long = [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')][3]!;
    // Into the middle of the long reply, whose top is above the view and bottom below it.
    scroller.scrollTop += long.getBoundingClientRect().top - scroller.getBoundingClientRect().top + 200;
    await settle(scroller);
    const top = long.getBoundingClientRect().top;
    const grown = items.map((item, at) => (at === 3 ? { ...item, text: `${item.text} ${"more ".repeat(80)}` } : item));
    await rerender(<Chat items={grown} />);
    await settle(scroller);
    expect(Math.abs(long.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
    // And a message above it grows.
    await rerender(<Chat items={grown.map((item, at) => (at === 0 ? { ...item, text: `${item.text} ${"more ".repeat(40)}` } : item))} />);
    await settle(scroller);
    expect(Math.abs(long.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  });

  it("leaves a scroll to the top in the same frame as a message above the reader grows where it put the list", async () => {
    const items = history(20, 10);
    const { scroller } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    await act(async () => {
      flushSync(() => roots.at(-1)!.render(<Chat items={items.map((item, at) => (at === 0 ? { ...item, text: `${item.text} ${"more ".repeat(40)}` } : item))} />));
      scroller.scrollTop = 0;
      // The scroll event comes before the list has kept the reader's place, as the browser sends it for a scroll by input.
      scroller.dispatchEvent(new Event("scroll"));
    });
    await settle(scroller);
    expect(scroller.scrollTop).toBe(0);
  });

  it("leaves the correction to the browser where it anchors the scroll itself, so the reader's place moves once, not twice", async () => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    // An app that turns the browser's own scroll anchoring back on, where the browser has it.
    scroller.style.overflowAnchor = "auto";
    await wheel(scroller, -400);
    const before = firstVisible(scroller);
    await rerender(<Chat items={[...history(10), ...items]} />);
    await settle(scroller);
    expect(Math.abs(before.message.getBoundingClientRect().top - before.top)).toBeLessThanOrEqual(1);
    expect(firstVisible(scroller).message).toBe(before.message);
  });

  it("leaves no room below the last message where an app turned the browser's anchoring on and the conversation then got shorter (#3892)", async () => {
    const { scroller, rerender } = await render(<Chat items={history(30)} />);
    await settle(scroller);
    // The list marked where the content ended before the app turned the browser's own scroll anchoring on.
    scroller.style.overflowAnchor = "auto";
    await rerender(<Chat items={history(5)} />);
    await settle(scroller);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    expect(scroller.scrollHeight).toBe(Math.max(scroller.clientHeight, content.offsetTop + content.offsetHeight));
  });

  it("keeps the reader's place when a message above them moves to the end and the list keeps its height", async () => {
    const items = history(20, 10);
    // The messages sit in a group, as under a day's heading, so the move happens inside it.
    const list = (order: Item[], note: string) => (
      <MessageList label="Conversation" style={{ height: 300 }}>
        <section aria-label="Today">
          {order.map((item) => (
            <Message key={item.id} role={item.role} name={item.role === "user" ? "Ana" : "Ouro"}>
              {item.text}
            </Message>
          ))}
        </section>
        <p key={note}>Seen</p>
      </MessageList>
    );
    const { scroller, rerender } = await render(list(items, "first"));
    await wheel(scroller, -400);
    const before = firstVisible(scroller);
    // A reply to the first message moves it to the end, as a channel orders posts by their latest activity, and a
    // note that is no message is replaced by another of its size.
    await rerender(list([...items.slice(1), items[0]!], "second"));
    await settle(scroller);
    expect(Math.abs(before.message.getBoundingClientRect().top - before.top)).toBeLessThanOrEqual(1);
  });

  it("keeps the reader's place once when a message above them moves to the end as older history loads", async () => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    const before = firstVisible(scroller);
    await rerender(<Chat items={[...history(10), ...items.slice(1), items[0]!]} />);
    await settle(scroller);
    expect(Math.abs(before.message.getBoundingClientRect().top - before.top)).toBeLessThanOrEqual(1);
  });

  /** A conversation whose messages carry ids, so it can open at one, as an app does at a message found by search. */
  function Found({ items, initialAnchor, windowing }: { items: Item[]; initialAnchor?: string; windowing?: boolean }) {
    return (
      <MessageList label="Conversation" style={{ height: 300, marginTop: 120 }} initialAnchor={initialAnchor} windowing={windowing}>
        {items.map((item) => (
          <Message key={item.id} id={`found-${item.id}`} role={item.role} name={item.role === "user" ? "Ana" : "Ouro"}>
            {item.text}
          </Message>
        ))}
      </MessageList>
    );
  }
  /** Whether the message with this id shows whole in the list's view. */
  const inView = (scroller: HTMLElement, id: string) => {
    const view = scroller.getBoundingClientRect();
    const box = document.getElementById(id)!.getBoundingClientRect();
    return box.top >= view.top - 1 && box.bottom <= view.bottom + 1;
  };
  /** Where the list is scrolled in the next frame, before the browser draws it. */
  const nextFrame = (scroller: HTMLElement) => new Promise<number>((resolve) => requestAnimationFrame(() => resolve(scroller.scrollTop)));

  // WebKit's mutation observer for a pure reorder (no resize) only delivers its records once the observer tears down at
  // unmount, long after this test's own assertion runs, so the hold this test checks for never arms in time there.
  const chromiumOnly = it.skipIf(server.browser !== "chromium");

  // When armHeld() last saw the write land (set inside it, read by the echo tests below): the hold's own ECHO_MS
  // window starts there, not after armHeld()'s own settle poll, which has no bound on how long it may run for real
  // on a loaded machine (see armHeld()'s own doc comment). A test that measured its offset from performance.now()
  // taken after that poll was adding however long the poll itself took, for real, to its own "+900ms" margin - on a
  // loaded runner that could already spend most or all of the 1000ms ECHO_MS window before the test's own write.
  let armedAt = Number.NEGATIVE_INFINITY;

  /** Arms the held place, as a message above the reader moving to the end does, and reads where it holds once the mutation
   * observer that applies the hold has run. That observer's own callback is real and load-sensitive, so a real poll (not a fixed
   * number of frames) waits for it, however long a loaded runner takes to reach it. Animation frames are frozen here, before the
   * write, so a caller can advance them under its own control afterward (to show the hold still arms, and stays armed, no matter
   * how many frames a loaded machine takes to reach it). The caller re-arms real frames once its own assertions against the
   * still-held place are done. */
  async function armHeld(scroller: HTMLElement, items: Item[], rerender: (next: ReactNode) => Promise<void>) {
    const before = scroller.scrollTop;
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    await rerender(<Chat items={[...items.slice(1), items[0]!]} />);
    await expect.poll(() => scroller.scrollTop !== before).toBe(true);
    // Taken as soon as the write is visible, not after the settle poll below, whose own real-time length is unbounded.
    armedAt = performance.now();
    // The first move can be one step of several (a late re-measure moves the list again by a few px, #4807), so the place
    // it holds is read once three reads, a timer apart (animation frames are frozen here), agree.
    let seen = scroller.scrollTop;
    let agreed = 0;
    while (agreed < 3) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (scroller.scrollTop === seen) agreed++;
      else {
        seen = scroller.scrollTop;
        agreed = 0;
      }
    }
    return seen;
  }

  chromiumOnly("extends the echo range below heldTop, not above it, when a chained write lands back past where the chain started (ourostack/ouro-ui#5247)", async () => {
    // heldFrom stays pinned to the chain's first write; heldTop takes the latest write's own result. The direction
    // the range's rounding tolerance (ECHO_ROUNDING) extends past heldTop must follow which side of heldFrom the
    // write actually landed on - not always the chain's usual direction (up, toward a smaller scrollTop at rest, a
    // bigger one here since this list measures scroll growth as a decrease): a second write within the chain that
    // overshoots past where it started (more messages above leaving than the first write put there) lands heldTop
    // below heldFrom, the opposite of the chain's first leg, and the tolerance must extend further below it, not
    // above.
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const before1 = scroller.scrollTop;
    await armHeld(scroller, items, rerender);
    // Two leading messages leaving at once (not armHeld's usual one), still within the same chain (no delay, no
    // scroll between the two writes): overshoots past the chain's own start, landing heldTop below heldFrom.
    const twice = [...items.slice(2), items[0]!, items[1]!];
    const heldAt2 = await armHeld(scroller, twice, rerender);
    expect(heldAt2).toBeLessThan(before1);
    // Just past the second write's own target, on the side the range must extend to (toward=-1): within the real
    // tolerance (ECHO_ROUNDING=2 below heldTop), recognized and put back. A mutant that always extended the range
    // above heldTop instead (forcing toward=1, whether by replacing the whole fallback with `true` or by reading the
    // chain's displacement with the wrong sign) would leave this stray exactly where it landed.
    await act(async () => {
      Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, heldAt2 - 1);
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(scroller.scrollTop).toBe(heldAt2);
  });

  chromiumOnly("does not arm a hold for a growth whose own write rounds away to nothing, before any hold exists to protect (ourostack/ouro-ui#5247)", async () => {
    // WebKit keeps scrollTop in whole pixels, so even a growth's own first write can round away to nothing
    // (applied === 0) if the underlying move is itself sub-pixel: the comment above this guard only names the
    // redundant-second-call case (characterData following childList for the same change, already held), but the
    // guard's condition is unconditional on that - and the same zero must not arm a hold when none is already armed,
    // either, or a later stray anywhere would be wrongly put back as if a real correction were in flight.
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const before = scroller.scrollTop;
    // Pins the scroller's own scrollTop so the growth's write rounds away to nothing (applied === 0), while the
    // reordered messages still move for real underneath (anchors measure that from layout, not from scrollTop), so
    // hold()'s own correction gate (moved >= 0.5px) still fires and still calls armHeld - with applied === 0.
    const native = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    Object.defineProperty(scroller, "scrollTop", { configurable: true, get: () => before, set: () => {} });
    try {
      await rerender(<Chat items={[...items.slice(1), items[0]!]} />);
      await new Promise((resolve) => setTimeout(resolve, 150));
    } finally {
      Object.defineProperty(scroller, "scrollTop", native);
    }
    // Within the range a wrongly-armed hold would still protect (heldFrom defaults to 0, so the range runs from
    // there to just past heldTop, set unconditionally above regardless of applied): if the zero-applied write
    // wrongly armed a hold anyway, this stray would be put back; the real gate leaves it alone since nothing is held.
    await act(async () => {
      Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, before - 10);
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(scroller.scrollTop).toBe(before - 10);
  });

  chromiumOnly("re-arms heldAt for a growth that lands after the chain it would extend has already ended, not just for a growth with no chain at all (ourostack/ouro-ui#5247)", async () => {
    // heldAt marks when the current chain's own ECHO_MS window started, re-armed whenever a growth either starts a
    // fresh chain (wasHeld false because nothing is held) or, held.current still true, finds its own window already
    // stale - two different reasons a chain is not validly still open, joined by `||`, either enough on its own. A
    // stray ending a chain clears held.current alone (ourostack/ouro-ui#5247's onScroll), leaving heldAt.current
    // pointing at that chain's own, now-irrelevant start: a mutant that required both reasons at once (`&&`), or
    // dropped the re-arm entirely (always false), would leave the next growth's own window measured from that
    // stale time instead of from when it itself landed.
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const clock = vi.spyOn(performance, "now");
    try {
      clock.mockReturnValue(1000);
      const heldAt1 = await armHeld(scroller, items, rerender);
      // Ends the chain via a stray clearly outside the echo range (held.current alone can't tell this apart from the
      // chain's own echo arriving split; this one is too far off to be read as anything else) - clearing
      // held.current, but not heldAt.current, exactly as onScroll's own `if (stray !== 0) held.current = false;` does.
      await act(async () => {
        Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, Math.max(0, heldAt1 - 50));
        scroller.dispatchEvent(new Event("scroll"));
      });
      // Shortly after (well within ECHO_MS of the chain that just ended): a second growth arrives with held.current
      // already false, so wasHeld is false regardless of heldAt.current's own age - the scenario this guard's `||`
      // exists for, not the one its other half (staleness) is needed for.
      clock.mockReturnValue(1050);
      const reordered = [...items.slice(1), items[0]!];
      const heldAt2 = await armHeld(scroller, reordered, rerender);
      // 1001ms past the first, now-ended chain's own arm time (1000), but only 951ms past this second growth's own
      // (1050): real code re-arms heldAt here to 1050, so a stray at this point still reads as within its window;
      // a mutant that left heldAt pointing at the first chain's now-stale 1000 (or never armed it at all) would
      // already read this as past ECHO_MS and let the stray through instead.
      clock.mockReturnValue(2001);
      await act(async () => {
        Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, heldAt2 + 4);
        scroller.dispatchEvent(new Event("scroll"));
      });
      expect(scroller.scrollTop).toBe(heldAt2);
    } finally {
      clock.mockRestore();
    }
  });

  chromiumOnly("keeps heldFrom pinned to the chain's first write when a growth lands within an already-held chain, not reset to that growth's own before (ourostack/ouro-ui#5247)", async () => {
    // heldFrom marks where the current chain's echo range starts from; only the chain's first growth may set it
    // (applied !== 0 && !wasHeld, above) - a second growth arriving while the chain is already held (wasHeld true)
    // must leave it alone, or the range a still-unarrived echo of the first growth is told apart by would narrow to
    // just the latest growth's own range: a mutant that always updated heldFrom (dropping the `&& !wasHeld` half)
    // would do exactly that.
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const before1 = scroller.scrollTop;
    const after1 = await armHeld(scroller, items, rerender);
    // A second growth, right behind the first, within the same still-armed chain (no stray or delay in between, so
    // held.current is still true and wasHeld reads true for it, same as the first write's own echo window).
    const reordered = [...items.slice(1), items[0]!];
    const after2 = await armHeld(scroller, reordered, rerender);
    expect(after2).toBeLessThan(after1);
    expect(before1).toBeGreaterThan(after1 + 1);
    // Just past after1 (the second growth's own before, not the chain's real start before1): within the real range
    // (heldFrom pinned to before1, extending down to just past after2), but outside a mutant's narrower one
    // (heldFrom reset to after1) - a mutant that always updates heldFrom would leave this stray exactly where it
    // landed instead of putting it back to after2.
    await act(async () => {
      Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, after1 + 1);
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(scroller.scrollTop).toBe(after2);
  });

  chromiumOnly("starts a fresh chain, heldFrom reset to its own before, for a growth that lands once the earlier hold has gone stale by the clock alone, not cleared by any stray (ourostack/ouro-ui#5247)", async () => {
    // wasHeld (hold()'s own local) is true only while held.current is set AND within ECHO_MS of heldAt - the clock
    // half of that pair, not just the flag half. A growth landing just past that window must read wasHeld false and
    // start a fresh chain of its own (heldFrom reset to its own before), even though held.current itself was never
    // cleared by a stray in between (the companion test above shows the opposite case, a growth still within the
    // window): a mutant that dropped the clock check (always "not stale" once held.current is true) would wrongly
    // read this growth as still part of the earlier chain and leave heldFrom pinned to it instead.
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const clock = vi.spyOn(performance, "now");
    try {
      clock.mockReturnValue(1000);
      const before1 = scroller.scrollTop;
      const after1 = await armHeld(scroller, items, rerender);
      // Past ECHO_MS of the first growth's own arm time (1000), with no stray in between to clear held.current
      // itself: only the clock makes this growth's own chain stale.
      clock.mockReturnValue(2001);
      const reordered = [...items.slice(1), items[0]!];
      const after2 = await armHeld(scroller, reordered, rerender);
      expect(after2).toBeLessThan(after1);
      expect(before1).toBeGreaterThan(after1 + 1);
      clock.mockReturnValue(2050);
      // Just past after1 (this second growth's own before, now reset as heldFrom for its own fresh chain): outside
      // the real, narrow range that reset gives (heldFrom = after1, extending down to just past after2), so this
      // stray is left where it landed; a mutant that left heldFrom at before1 (the first, now-stale chain's own
      // start, never reset) would give a far wider range this same stray falls inside of, and wrongly put it back.
      await act(async () => {
        Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, after1 + 1);
        scroller.dispatchEvent(new Event("scroll"));
      });
      expect(scroller.scrollTop).toBe(after1 + 1);
    } finally {
      clock.mockRestore();
    }
  });

  chromiumOnly("puts a stray back to the place a message moving to the end held, and keeps the hold armed for a later stray right behind it (ourostack/ouro-ui#5247)", async () => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    // Scrolled by a write, not a wheel: a stray within INPUT_MS of the reader's input is theirs and stays, and a fast runner
    // can reach the stray within that second of a wheel.
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const heldAt = await armHeld(scroller, items, rerender);
    // Short of the target, as a split delivery that has not yet arrived in full lands - not past it, which a later test
    // (below) shows is no longer put back.
    await act(async () => {
      Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, heldAt + 4);
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(scroller.scrollTop).toBe(heldAt);
    await act(async () => {
      Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, heldAt + 4);
      scroller.dispatchEvent(new Event("scroll"));
    });
    // Correcting a stray is the hold's own write still arriving, not the reader ending the hold, so a later stray close
    // behind it (standing in for a growth, or the rest of a write WebKit split across more than one event) is still
    // put back too, not left where a spent hold would leave it.
    expect(scroller.scrollTop).toBe(heldAt);
  });

  chromiumOnly("holds a stray that lands within ECHO_MS of the write, however many frames a loaded machine takes to dispatch it (ourostack/ouro-ui#5247)", async () => {
    // The hold used to give up after a fixed three-frame window; a loaded machine can still be delivering the stray
    // well past that, so ECHO_MS gives it a second of real time, not a frame count, to arrive.
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const heldAt = await armHeld(scroller, items, rerender);
    const clock = vi.spyOn(performance, "now");
    try {
      // Just inside ECHO_MS (1000ms) after the write armed the hold: still well within a loaded machine's allowance.
      // Measured from armedAt (when the write actually landed), not a fresh performance.now() here - this runs after
      // armHeld()'s own settle poll, whose real-time length is unbounded on a loaded machine (see its doc comment),
      // so a fresh call here could already be most or all of the way through the 1000ms window before this write.
      clock.mockReturnValue(armedAt + 900);
      await act(async () => {
        for (let frame = 0; frame < 50; frame++) vi.advanceTimersToNextFrame();
        Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, heldAt + 4);
        scroller.dispatchEvent(new Event("scroll"));
      });
      expect(scroller.scrollTop).toBe(heldAt);
    } finally {
      clock.mockRestore();
    }
  });

  chromiumOnly("leaves a native scroll inside the held range where it lands, once ECHO_MS has passed since the write armed it (ourostack/ouro-ui#5247)", async () => {
    // Past ECHO_MS, a scroll landing in the same range as the write's own echo is no longer presumed to be it: a
    // native scroll with no input of its own (find-in-page, VoiceOver, focus(), scrollIntoView) that happens to land
    // there later must not be fought.
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const heldAt = await armHeld(scroller, items, rerender);
    const clock = vi.spyOn(performance, "now");
    try {
      // Past ECHO_MS (1000ms) after the write armed the hold. Measured from armedAt, as above, for the same reason.
      clock.mockReturnValue(armedAt + 1200);
      await act(async () => {
        Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, heldAt + 4);
        scroller.dispatchEvent(new Event("scroll"));
      });
      expect(scroller.scrollTop).toBe(heldAt + 4);
    } finally {
      clock.mockRestore();
    }
  });

  chromiumOnly("leaves a native scroll past the held range's rounding tolerance where it lands, even within ECHO_MS of the write (ourostack/ouro-ui#5247)", async () => {
    // Within ECHO_MS, but farther past the target than a rounding pixel or two (ECHO_ROUNDING): a scroll this write
    // never made, not a split delivery of it still arriving.
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const heldAt = await armHeld(scroller, items, rerender);
    await act(async () => {
      Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, heldAt - 4);
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(scroller.scrollTop).toBe(heldAt - 4);
  });

  chromiumOnly("puts back a stray that lands exactly ECHO_ROUNDING past the held place, the range's own inclusive edge (ourostack/ouro-ui#5247)", async () => {
    // The write moved this list toward a smaller scrollTop, so the range's low edge is heldTop - ECHO_ROUNDING (2px):
    // a split delivery overshooting by exactly the rounding allowance is still the write's own echo. The companion test
    // above shows 4px past is not; this one pins the edge itself, which an exclusive `position > lo` would let through.
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const heldAt = await armHeld(scroller, items, rerender);
    await act(async () => {
      Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, heldAt - 2);
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(scroller.scrollTop).toBe(heldAt);
  });

  chromiumOnly("expires a chain ECHO_MS after its own write, not after an echo settling pushes its own clock forward (ourostack/ouro-ui#5247)", async () => {
    // Settling one echo must not re-arm the chain from the echo's own moment: that would let the window run
    // indefinitely (never expiring) as long as strays keep landing within it, one echo settle at a time.
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const heldAt = await armHeld(scroller, items, rerender);
    const clock = vi.spyOn(performance, "now");
    try {
      // An echo at +500ms (within ECHO_MS of the write): recognized and put back, as always.
      clock.mockReturnValue(armedAt + 500);
      await act(async () => {
        Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, heldAt + 4);
        scroller.dispatchEvent(new Event("scroll"));
      });
      expect(scroller.scrollTop).toBe(heldAt);
      // A second stray at +1200ms since the write (only 700ms after the first echo settled). A chain that
      // re-arms on every echo settle would read this as 700ms old, still within ECHO_MS, and wrongly put it
      // back too; the chain's own age is 1200ms, past ECHO_MS, so this one must be left alone.
      clock.mockReturnValue(armedAt + 1200);
      await act(async () => {
        Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, heldAt + 4);
        scroller.dispatchEvent(new Event("scroll"));
      });
      expect(scroller.scrollTop).toBe(heldAt + 4);
    } finally {
      clock.mockRestore();
    }
  });

  chromiumOnly("treats a second growth landing at exactly ECHO_MS as still part of the first's chain, not a fresh one of its own (ourostack/ouro-ui#5247)", async () => {
    // wasHeld's own allowance is inclusive of the boundary itself: a second growth arriving exactly ECHO_MS after
    // the first is still the same loaded-machine delivery, not a gap wide enough to call it a new chain. Telling
    // this apart from a fresh chain needs a second growth, since armHeld only reads heldAt back once per write: a
    // chain keeps the FIRST write's own heldAt (wasHeld true here holds it there), where a fresh one would take the
    // second write's own, later time instead - and only a stray timed between the two tells those apart.
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const clock = vi.spyOn(performance, "now");
    try {
      clock.mockReturnValue(1000);
      await armHeld(scroller, items, rerender);
      // Exactly ECHO_MS after the first write.
      clock.mockReturnValue(1000 + 1000);
      const reordered = [...items.slice(1), items[0]!];
      const heldAt2 = await armHeld(scroller, reordered, rerender);
      // Past ECHO_MS since the first write (1000 + 1500 = 2500, 1500ms since heldAt 1000), but still within ECHO_MS
      // of the second write's own time (2000): recognized only if the chain's heldAt stayed at the first write's,
      // not reset to the second's.
      clock.mockReturnValue(1000 + 1500);
      await act(async () => {
        Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, heldAt2 + 4);
        scroller.dispatchEvent(new Event("scroll"));
      });
      expect(scroller.scrollTop).toBe(heldAt2 + 4);
    } finally {
      clock.mockRestore();
    }
  });

  chromiumOnly("keeps the echo range pinned to a chain's first write, not narrowed to a second write chained right behind it (ourostack/ouro-ui#5247)", async () => {
    // A second growth within ECHO_MS of the first does not restart heldFrom at its own, later starting place: a
    // split echo of the FIRST write that has not yet arrived must still be told apart by the range the whole chain
    // opened with, not by whatever the second write's own before happened to be.
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const heldAt1 = await armHeld(scroller, items, rerender);
    const firstArmedAt = armedAt;
    const clock = vi.spyOn(performance, "now");
    try {
      // Well within ECHO_MS of the first write: the same chain, not a fresh one.
      clock.mockReturnValue(firstArmedAt + 500);
      const reordered = [...items.slice(1), items[0]!];
      const heldAt2 = await armHeld(scroller, reordered, rerender);
      clock.mockReturnValue(firstArmedAt + 600);
      // Just past the first write's own target (heldAt1, the second write's own before): still within the chain's
      // full range, from the FIRST write's own before down to the second write's own heldAt2, but past where a
      // chain narrowed to the second write's own before (heldAt1) would stop recognizing it.
      await act(async () => {
        Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, heldAt1 + 4);
        scroller.dispatchEvent(new Event("scroll"));
      });
      expect(scroller.scrollTop).toBe(heldAt2);
    } finally {
      clock.mockRestore();
    }
  });

  chromiumOnly("re-arms the echo window for a second growth landing more than ECHO_MS after the first, with no scroll between them, so its own split echo is still put back (ourostack/ouro-ui#5247)", async () => {
    // held.current can stay true long past ECHO_MS with nothing to clear it - an idle reader, no stray yet landed
    // outside its range. A second, later growth must start its own fresh window from where it lands, not inherit
    // the first one's already-expired heldAt; otherwise its own split echo reads as past ECHO_MS and jumps the place.
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    await armHeld(scroller, items, rerender);
    const firstArmedAt = armedAt;
    const clock = vi.spyOn(performance, "now");
    try {
      // Well past ECHO_MS since the first write, with no scroll of any kind between.
      clock.mockReturnValue(firstArmedAt + 1500);
      const reordered = [...items.slice(1), items[0]!];
      const heldAt2 = await armHeld(scroller, reordered, rerender);
      // Within ECHO_MS of the second write's own heldAt, but more than ECHO_MS past the first's: a chain that failed
      // to re-arm would already read this as expired and let the stray through.
      clock.mockReturnValue(firstArmedAt + 1500 + 900);
      await act(async () => {
        Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, heldAt2 + 4);
        scroller.dispatchEvent(new Event("scroll"));
      });
      expect(scroller.scrollTop).toBe(heldAt2);
    } finally {
      clock.mockRestore();
    }
  });

  chromiumOnly("falls back to the write's own direction when a chained growth lands back where the chain started, not to a zero-width range no rounding tolerance reaches (ourostack/ouro-ui#5247)", async () => {
    // heldFrom stays pinned to the chain's first write (above), while heldTop always takes the latest write's
    // own result. A second write within the chain that exactly reverts the first's move (as undoing its reorder
    // does, by the same symmetry that moved it) lands heldTop back on heldFrom: toward's sign is then 0, with
    // nothing left to say which side of heldTop the rounding tolerance (ECHO_ROUNDING) should extend to, unless
    // the fallback (`|| 1`) claims a direction so a stray just past the write's own target is still recognized.
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const before1 = scroller.scrollTop;
    await armHeld(scroller, items, rerender);
    // Reverts the first growth's own reorder: armHeld renders `[...items.slice(1), items[0]]`, so passing the
    // array rotated the other way round renders the original `items` back, the exact inverse move.
    const reverted = [items.at(-1)!, ...items.slice(0, -1)];
    const heldAt2 = await armHeld(scroller, reverted, rerender);
    // The round trip lands exactly where it started: heldTop (now at heldAt2) coincides with heldFrom (still
    // pinned to before1).
    expect(heldAt2).toBe(before1);
    // Just past the write's own target, within the rounding tolerance the real fallback (toward=1) extends past
    // it: recognized and put back. A mutant collapsing the range to exactly heldTop (toward=0, no fallback)
    // would leave this stray where it landed instead.
    await act(async () => {
      Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, heldAt2 + 2);
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(scroller.scrollTop).toBe(heldAt2);
  });

  it.each([2, 50])("lets an explicit scrollTop write of %i px end the hold, so a native move right after stays where it left the list", async (distance) => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const heldAt = await armHeld(scroller, items, rerender);
    await act(async () => {
      scroller.scrollTop = heldAt + distance;
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(scroller.scrollTop).toBe(heldAt + distance);
    await act(async () => {
      Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, heldAt - 4);
      scroller.dispatchEvent(new Event("scroll"));
    });
    // That move, as any other does, let the hold go: a near one measured against the place it held before is none of the hold's
    // business anymore, and stays where it left the list.
    expect(scroller.scrollTop).toBe(heldAt - 4);
  });

  it.each(["before", "after"])("chains a scrollTop observer installed %s the list, through holding and unmounting", async (when) => {
    let setter: ((top: number) => void) | undefined;
    const writes: number[] = [];
    const watch = (scroller: HTMLElement) => {
      const property = Object.getOwnPropertyDescriptor(scroller, "scrollTop") ?? Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
      setter = (top) => {
        property.set!.call(scroller, top);
        writes.push(property.get!.call(scroller));
      };
      Object.defineProperty(scroller, "scrollTop", { configurable: true, get: () => property.get!.call(scroller), set: setter });
    };
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} ref={when === "before" ? (node) => node && watch(node.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!) : undefined} />);
    if (when === "after") watch(scroller);
    scroller.scrollTop -= 400;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const heldAt = await armHeld(scroller, items, rerender);
    expect(writes.at(-1)).toBe(heldAt);
    await act(() => {
      scroller.scrollTop = heldAt + 2;
      scroller.dispatchEvent(new Event("scroll"));
    });
    expect(scroller.scrollTop).toBe(heldAt + 2);
    await rerender(<div />);
    expect(Object.getOwnPropertyDescriptor(scroller, "scrollTop")?.set).toBe(setter);
    scroller.scrollTop = 0;
    expect(writes.at(-1)).toBe(0);
  });

  it("restores native scrollTop access after unmount", async () => {
    const { scroller, rerender } = await render(<Chat items={history(20)} />);
    expect(Object.hasOwn(scroller, "scrollTop")).toBe(true);
    await rerender(<div />);
    expect(Object.hasOwn(scroller, "scrollTop")).toBe(false);
    const now = vi.spyOn(performance, "now");
    try {
      scroller.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      expect(now).not.toHaveBeenCalled();
    } finally {
      now.mockRestore();
    }
  });

  it("lets a stray near the place a message moving to the end held be, once Jump to latest has taken the reader past it", async () => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    const heldAt = await armHeld(scroller, items, rerender);
    // A plain click, not userEvent's: no pointerdown reaches the scroller, so no recent input masks whether the jump itself let
    // the hold go.
    await act(async () => (page.getByRole("button", { name: "Jump to latest" }).element() as HTMLElement).click());
    await act(async () => {
      scroller.scrollTop = heldAt + 2;
      scroller.dispatchEvent(new Event("scroll"));
    });
    // Jumping to the end let the hold go with it, as any other move does, so the stray near where it held before stays put.
    expect(scroller.scrollTop).toBe(heldAt + 2);
  });

  it("lets a stray the list is asked to scroll to near the place a message moving to the end held be", async () => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    const heldAt = await armHeld(scroller, items, rerender);
    await act(async () => {
      scroller.scrollTo({ top: heldAt + 2, behavior: "instant" });
      scroller.dispatchEvent(new Event("scroll"));
    });
    // Asked for by code (scrollTo), not the reader: it counts as input too, so the stray it lands within is none for the hold to
    // put back, the same as a key or a pointer would.
    expect(scroller.scrollTop).toBe(heldAt + 2);
  });

  it("lets a stray the list is asked to scroll by near the place a message moving to the end held be", async () => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    const heldAt = await armHeld(scroller, items, rerender);
    await act(async () => {
      scroller.scrollBy({ top: 2, behavior: "instant" });
      scroller.dispatchEvent(new Event("scroll"));
    });
    // Asked for by code (scrollBy), not the reader: it counts as input too, so the stray it lands within is none for the hold to
    // put back, the same as scrollTo does.
    expect(scroller.scrollTop).toBe(heldAt + 2);
  });

  it("scrolls the list when code asks it to, through scrollTo and scrollBy wrapped for that, not left unscrolled", async () => {
    const { scroller: own } = await render(<Chat items={history(30)} />);
    await settle(own);
    const before = own.scrollTop;
    own.scrollTo({ top: before - 50, behavior: "instant" });
    expect(own.scrollTop).toBe(before - 50);
    own.scrollBy({ top: 20, behavior: "instant" });
    expect(own.scrollTop).toBe(before - 30);
  });


  it("opens at the message initialAnchor names, never drawing the newest first, and stops following new messages", async () => {
    const items = history(30);
    const { scroller, rerender } = await render(<Found items={items} initialAnchor="found-5" />);
    const first = await nextFrame(scroller);
    // In the middle of the view, with no transform: it opens there at once, with no movement. Its gaps above and below differ by
    // what WebKit's whole-pixel scroll position and the fraction the list holds back leave, a little over 2px once its window measures.
    expect(inView(scroller, "found-5")).toBe(true);
    const view = scroller.getBoundingClientRect();
    const box = document.getElementById("found-5")!.getBoundingClientRect();
    expect(Math.abs(box.top - view.top - (view.bottom - box.bottom))).toBeLessThanOrEqual(3);
    expect(inView(scroller, "found-29")).toBe(false);
    expect([...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].every((message) => message.style.transform === "")).toBe(true);
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
    // Opening away from the end is not an arrival: it reserves no room for the pill to clear.
    expect(scroller.querySelector("[data-ouro-message-list-jump-room]")).toBeNull();
    // A new message leaves the reader where they are, and does not take them back to the message they opened at.
    await wheel(scroller, 200);
    const top = scroller.scrollTop;
    expect(top).toBeGreaterThan(first);
    await rerender(<Found items={[...items, { id: 30, role: "assistant", text: "A new reply." }]} initialAnchor="found-5" />);
    await settle(scroller);
    expect(scroller.scrollTop).toBe(top);
  });

  // An app opens a chat at its first unread message, which is often among the last: the list can't centre it, so it opens
  // at its end with the newest message in view. Nothing is below to jump to, so it offers no Jump to latest, which would
  // sit over the newest message; scrolled up more than a line, it does.
  it("offers no jump to the latest when it opens at a message with the newest in view, and does once the reader scrolls up", async () => {
    // Drawn whole: a windowed list opens at a message this near its end some rows up from it (ourostack/ouro-ui#3830).
    const { scroller } = await render(<Found windowing={false} items={history(30)} initialAnchor="found-28" />);
    await settle(scroller);
    expect(inView(scroller, "found-29")).toBe(true);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    await wheel(scroller, -400);
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
  });

  // A list opened at an anchor that lands at its end follows it (ourostack/ouro-ui#3873), so a reader who stopped following
  // within a line of the end stands in for one who isn't following: messages that arrive below them bring the pill.
  it("offers the jump when messages arrive below a reader within a line of the end who isn't following it, with no scroll", async () => {
    const { scroller, rerender } = await render(<Found windowing={false} items={history(30)} />);
    await settle(scroller);
    await wheel(scroller, -20);
    expect(distanceFromBottom(scroller)).toBeGreaterThan(2);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(40);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    await rerender(<Found windowing={false} items={history(34)} />);
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
  });

  it("opens at initialAnchor when it comes with the first messages, after the list mounted empty", async () => {
    const items = history(30);
    const { scroller, rerender } = await render(<Found windowing={false} items={[]} />);
    await rerender(<Found windowing={false} items={items} initialAnchor="found-5" />);
    await nextFrame(scroller);
    expect(inView(scroller, "found-5")).toBe(true);
    expect(inView(scroller, "found-29")).toBe(false);
    // Only the first messages open it: an anchor named later moves nothing.
    await rerender(<Found windowing={false} items={items} initialAnchor="found-20" />);
    await settle(scroller);
    expect(inView(scroller, "found-5")).toBe(true);
  });

  it("opens at the newest message when initialAnchor names no message in the list, or the newest itself", async () => {
    const { scroller } = await render(<Found items={history(30)} initialAnchor="gone" />);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    const { scroller: near } = await render(<Found items={history(30)} initialAnchor="found-29" />);
    expect(distanceFromBottom(near)).toBeLessThanOrEqual(1);
    // An empty name names no message, not one without an id.
    const { scroller: unnamed } = await render(<Chat items={history(30)} initialAnchor="" />);
    expect(distanceFromBottom(unnamed)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
  });

  it("keeps the reader's place when the message it opened at goes before the list re-centres on it", async () => {
    // The app drops the message in the commit right after the list opened at it, before any observer or frame re-centres.
    function Dropped() {
      const [items, setItems] = useState(() => history(30));
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the test needs the synchronous second commit before any frame
      useLayoutEffect(() => setItems((all) => all.filter((item) => item.id !== 10)), []);
      return <Found items={items} initialAnchor="found-10" windowing={false} />;
    }
    const { scroller } = await render(<Dropped />);
    await settle(scroller);
    const below = document.getElementById("found-11")!;
    const top = below.getBoundingClientRect().top;
    await settle(scroller);
    expect(Math.abs(below.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
    expect(inView(scroller, "found-11")).toBe(true);
  });

  it("opens with an initialAnchor near the end in view, not several rows above it", async () => {
    const { scroller } = await render(<Found items={history(30)} initialAnchor="found-28" />);
    await nextFrame(scroller);
    await settle(scroller);
    expect(inView(scroller, "found-28")).toBe(true);
  });

  it("opened at a message before the newest, with the content 1px taller than the view, stays there instead of following the end", async () => {
    const Rows = ({ height, last = 100 }: { height?: number; last?: number }) => (
      <MessageList label="Conversation" style={{ height }} initialAnchor="row-0">
        {[0, 1, 2].map((index) => (
          <Message key={index} id={`row-${index}`} role="assistant" name="Ouro" style={{ height: index === 2 ? last : 100 }}>
            Row {index}
          </Message>
        ))}
      </MessageList>
    );
    const { scroller: whole } = await render(<Rows />);
    const overflow = whole.scrollHeight;
    const { scroller, rerender } = await render(<Rows height={overflow - 1} />);
    expect(scroller.scrollHeight - scroller.clientHeight).toBeLessThanOrEqual(1);
    await nextFrame(scroller);
    await nextFrame(scroller);
    const opened = await nextFrame(scroller);
    const top = () => document.getElementById("row-0")!.getBoundingClientRect().top;
    const placed = top();
    await rerender(<Rows height={overflow - 1} last={101} />);
    await settle(scroller);
    expect(scroller.scrollTop).toBe(opened);
    expect(top()).toBe(placed);
  });

  it("opened at a message whose centring leaves the list at its end, is pinned there: no Jump to latest, and a new message is followed", async () => {
    const items = history(30);
    const { scroller, rerender } = await render(<Found windowing={false} items={items} initialAnchor="found-28" />);
    await nextFrame(scroller);
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    await rerender(<Found windowing={false} items={[...items, { id: 30, role: "assistant", text: "A new reply." }]} initialAnchor="found-28" />);
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(inView(scroller, "found-30")).toBe(true);
  });

  it("follows its end down when the content's padding shrinks, which changes its border box but not its content box", async () => {
    const { scroller } = await render(<Chat items={history(30)} />);
    await settle(scroller);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    content.style.paddingBottom = "190px";
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    content.style.paddingBottom = "0px";
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
  });

  it("holds the reader's place synchronously when its host changes the room below", async () => {
    const actions = createRef<MessageListActions>();
    const { scroller } = await render(
      <MessageList label="Conversation" style={{ height: 300 }} actionsRef={actions}>
        {history(30).map((item) => <Message key={item.id} role={item.role} name="Ana">{item.text}</Message>)}
      </MessageList>,
    );
    await settle(scroller);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    await act(async () => {
      content.style.paddingBottom = "190px";
      actions.current!.holdPlace();
      expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    });
    await act(async () => void (scroller.scrollTop -= 150));
    await settle(scroller);
    const top = scroller.scrollTop;
    const reading = firstVisible(scroller);
    await act(async () => {
      content.style.paddingBottom = "240px";
      actions.current!.holdPlace();
      expect(scroller.scrollTop).toBe(top);
      expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(1);
    });
    await act(async () => actions.current!.jumpToNewest());
    await settle(scroller);
    await act(async () => {
      content.style.paddingBottom = "0px";
      actions.current!.holdPlace();
      expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    });
  });

  it("stays where it is at its end, not following new messages, until the reader scrolls", async () => {
    const actions = createRef<MessageListActions>();
    const List = ({ items }: { items: Item[] }) => (
      <MessageList label="Conversation" style={{ height: 300 }} actionsRef={actions}>
        {items.map((item) => <Message key={item.id} role={item.role} name="Ana">{item.text}</Message>)}
      </MessageList>
    );
    const items = history(20);
    const { scroller, rerender } = await render(<List items={items} />);
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    await act(async () => actions.current!.stay());
    const top = scroller.scrollTop;
    await rerender(<List items={[...items, ...history(8, 20)]} />);
    await settle(scroller);
    expect(scroller.scrollTop).toBe(top);
    expect(distanceFromBottom(scroller)).toBeGreaterThan(100);
    await act(async () => actions.current!.jumpToNewest());
    await settle(scroller);
    await rerender(<List items={[...items, ...history(12, 20)]} />);
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
  });

  it("ignores stay() before it has opened, following the newest once its messages come", async () => {
    const actions = createRef<MessageListActions>();
    const List = ({ items }: { items: Item[] }) => (
      <MessageList label="Conversation" style={{ height: 300 }} actionsRef={actions}>
        {items.map((item) => <Message key={item.id} role={item.role} name="Ana">{item.text}</Message>)}
      </MessageList>
    );
    const { scroller, rerender } = await render(<List items={[]} />);
    await act(async () => actions.current!.stay());
    const items = history(20);
    await rerender(<List items={items} />);
    await settle(scroller);
    await rerender(<List items={[...items, ...history(8, 20)]} />);
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
  });

  it("ignores stay() while hidden, following the newest once shown again", async () => {
    const actions = createRef<MessageListActions>();
    const Wrap = ({ items, hidden }: { items: Item[]; hidden: boolean }) => (
      <div style={{ display: hidden ? "none" : "block" }}>
        <MessageList label="Conversation" style={{ height: 300 }} actionsRef={actions}>
          {items.map((item) => <Message key={item.id} role={item.role} name="Ana">{item.text}</Message>)}
        </MessageList>
      </div>
    );
    const items = history(20);
    const { scroller, rerender } = await render(<Wrap items={items} hidden={false} />);
    await settle(scroller);
    await rerender(<Wrap items={items} hidden={true} />);
    await act(async () => actions.current!.stay());
    await rerender(<Wrap items={items} hidden={false} />);
    await settle(scroller);
    await rerender(<Wrap items={[...items, ...history(8, 20)]} hidden={false} />);
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
  });

  it("keeps the message it opened at in place when older messages load before the browser reports the scroll", async () => {
    const items = history(30, 10);
    const { scroller } = await render(<Found windowing={false} items={[]} />);
    let top = 0;
    await act(async () => {
      flushSync(() => roots.at(-1)!.render(<Found windowing={false} items={items} initialAnchor="found-15" />));
      // The list opens as it sees the messages arrive, before the browser draws.
      await Promise.resolve();
      top = document.getElementById("found-15")!.getBoundingClientRect().top;
      flushSync(() => roots.at(-1)!.render(<Found windowing={false} items={[...history(10), ...items]} initialAnchor="found-15" />));
    });
    await settle(scroller);
    expect(Math.abs(document.getElementById("found-15")!.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  });

  it("puts pages of older messages in a few at a time, holding the reader's message in place in every frame", async () => {
    // The whole list: a windowed one puts a page in at once, as space above the messages drawn.
    let items = history(80);
    const { scroller, rerender } = await render(<Found items={items} windowing={false} />);
    await settle(scroller);
    scroller.scrollTop = 1000;
    await settle(scroller);
    const reading = firstVisible(scroller);
    // How many messages went into the list in each frame, how far the reader's message moved by any frame, and how much the
    // layout shifted (where the browser measures it).
    const added = [0];
    let moved = 0;
    const shifts: number[] = [];
    const counting = new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) if (node instanceof Element && node.matches('[data-ouro="message"]')) added.push(added.pop()! + 1);
    });
    counting.observe(scroller, { childList: true, subtree: true });
    const layout = new PerformanceObserver((list) => list.getEntries().forEach((entry) => shifts.push((entry as PerformanceEntry & { value: number }).value)));
    if (PerformanceObserver.supportedEntryTypes.includes("layout-shift")) layout.observe({ type: "layout-shift" });
    let watching = true;
    const frame = () => {
      moved = Math.max(moved, Math.abs(reading.message.getBoundingClientRect().top - reading.top));
      added.push(0);
      if (watching) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    for (let page = 1; page <= 3; page++) {
      // Three batches per page exercise incremental drawing without hundreds of unrelated rows.
      items = [...history(60, -60 * page), ...items];
      await rerender(<Found items={items} windowing={false} />);
      // The app drawing the list again for something else, in the same frame, puts no more in.
      await act(async () => {
        flushSync(() => roots.at(-1)!.render(<Found items={items} windowing={false} />));
        flushSync(() => roots.at(-1)!.render(<Found items={items} windowing={false} />));
      });
      await expect.poll(() => scroller.querySelectorAll('[data-ouro="message"]').length).toBe(80 + 60 * page);
    }
    await settle(scroller);
    watching = false;
    counting.disconnect();
    layout.disconnect();
    expect(moved).toBeLessThanOrEqual(1);
    expect(Math.max(...added)).toBeLessThanOrEqual(20);
    expect(shifts.reduce((sum, shift) => sum + shift, 0)).toBeLessThan(0.01);
  });

  it("holds older messages in a translate between the events of a wheel that turns slowly, and pays it once the wheel rests", async () => {
    let items = history(200);
    const { scroller, rerender } = await render(<Found items={items} windowing={false} />);
    await settle(scroller);
    scroller.scrollTop = 3000;
    await settle(scroller);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const reading = firstVisible(scroller);
    const top = scroller.scrollTop;
    // Wheel events 150 ms apart, as a page drawing slowly hands them over. The clock is held so each gap is exact: a gap under
    // 2 × 150 ms keeps the wheel turning, and 150 ms after an event is past the 80 ms rest.
    const clock = vi.spyOn(performance, "now");
    const turn = (at: number) => {
      clock.mockReturnValue(at);
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 40, bubbles: true }));
    };
    // Lets the rest timer and its frame run, with the clock where the test holds it.
    const frames = async (count = 10) => {
      for (let frame = 0; frame < count; frame++) await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    };
    try {
      // The first event has no gap before it to count, so the second is the first to tell the wheel turns slowly.
      turn(1000);
      for (let page = 1; page <= 3; page++) {
        const at = 1000 + 150 * page;
        turn(at);
        items = [...history(20, -20 * page), ...items];
        await rerender(<Found items={items} windowing={false} />);
        // The page goes in while the wheel turns: the content is drawn up by it, and the scroll position is not written.
        clock.mockReturnValue(at + 150);
        await frames();
        expect(content.style.translate).not.toBe("");
        expect(scroller.scrollTop).toBe(top);
        expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(1);
      }
      // The wheel rests, 400 ms on: the carried pages go into the scroll position in one move.
      clock.mockReturnValue(1450 + 400);
      await expect.poll(() => content.style.translate).toBe("");
    } finally {
      clock.mockRestore();
    }
    await settle(scroller);
    expect(scroller.scrollTop).toBeGreaterThan(top);
    expect(Math.abs(reading.message.getBoundingClientRect().top - reading.top)).toBeLessThanOrEqual(1);
  });

  it("takes a gap of exactly the bound between two wheel events as a new turn, which pays the carried pages once the wheel rests", async () => {
    const items = history(200);
    const { scroller, rerender } = await render(<Found items={items} windowing={false} />);
    await settle(scroller);
    scroller.scrollTop = 3000;
    await settle(scroller);
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    // The list reads the clock at the wheel's events and at each frame's check: held here, so the gap is exactly 320 ms (4 × the 80 ms rest).
    const clock = vi.spyOn(performance, "now");
    try {
      clock.mockReturnValue(1000);
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 40, bubbles: true }));
      clock.mockReturnValue(1320);
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 40, bubbles: true }));
      await rerender(<Found items={[...history(20, -20), ...items]} windowing={false} />);
      expect(content.style.translate).not.toBe("");
      // 100 ms after the last event: past the rest, and no turn still going on.
      clock.mockReturnValue(1420);
      await expect.poll(() => content.style.translate).toBe("");
    } finally {
      clock.mockRestore();
    }
  });

  it("keeps a burst of short gaps turning through one gap past the bound, so a page it slowed draws late without paying mid-wheel (ourostack/ouro-ui#2830)", async () => {
    const items = history(200);
    const { scroller, rerender } = await render(<Found items={items} windowing={false} />);
    await settle(scroller);
    scroller.scrollTop = 3000;
    await settle(scroller);
    const top = scroller.scrollTop;
    const content = scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const clock = vi.spyOn(performance, "now");
    const turn = (at: number) => {
      clock.mockReturnValue(at);
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 40, bubbles: true }));
    };
    // A later frame, for real, so a check right after does not pass only because it ran in the frame the last wheel event did.
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    try {
      // A burst of short gaps, as a fast wheel hands them over, so the bound's extension (twice the gap) is already in place.
      turn(1000);
      turn(1020);
      turn(1040);
      // One gap past the bound: the page itself drew this event late, slowed as 2830's evidence shows, not a reader who stopped.
      turn(1400);
      await frame();
      // The page draws 100 ms after that event, as slow as the evidence on 2830: within the burst's extended bound, not past the
      // bare rest, so what the draw moves stays carried, not paid mid-wheel against it.
      clock.mockReturnValue(1500);
      await rerender(<Found items={[...history(20, -20), ...items]} windowing={false} />);
      expect(content.style.translate).not.toBe("");
      expect(scroller.scrollTop).toBe(top);
      // The wheel rests, well past even the extended bound: the carried page pays in one move.
      clock.mockReturnValue(1500 + 1000);
      await expect.poll(() => content.style.translate).toBe("");
    } finally {
      clock.mockRestore();
    }
    await settle(scroller);
    expect(scroller.scrollTop).toBeGreaterThan(top);
  });

  it("leaves a stray alone after the wheel pays its carried pages, since paying does not itself arm a hold", async () => {
    const items = history(200);
    const { scroller, rerender } = await render(<Found items={items} windowing={false} />);
    await settle(scroller);
    scroller.scrollTop = 3000;
    await settle(scroller);
    const clock = vi.spyOn(performance, "now");
    try {
      clock.mockReturnValue(1000);
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 40, bubbles: true }));
      await rerender(<Found items={[...history(20, -20), ...items]} windowing={false} />);
      // Past the rest: pay() writes the carried move, which is the only hold-eligible write in this whole turn
      // (the growth itself only carried, never wrote, while the wheel was still turning).
      clock.mockReturnValue(1000 + 1000);
      await expect.poll(() => scroller.querySelector<HTMLElement>("[data-ouro-message-list-content]")!.style.translate).toBe("");
      const paidTop = scroller.scrollTop;
      // A stray right where pay() just wrote, delivered the way a native echo arrives: straight through the
      // underlying property, bypassing the list's own setter (which ends a hold on any write of its own). A real
      // hold would put this back; paying alone must not have armed one.
      Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, paidTop - 4);
      scroller.dispatchEvent(new Event("scroll"));
      await settle(scroller);
      expect(scroller.scrollTop).toBe(paidTop - 4);
    } finally {
      clock.mockRestore();
    }
  });

  it("puts a few older messages in at once", async () => {
    const items = history(30, 20);
    const { scroller, rerender } = await render(<Found windowing={false} items={items} />);
    await rerender(<Found windowing={false} items={[...history(20), ...items]} />);
    expect(scroller.querySelectorAll('[data-ouro="message"]')).toHaveLength(50);
  });

  it("keeps following the end, with no Jump to latest, when the newest message goes and the browser reports the scroll first", async () => {
    const items = history(20, 10);
    const { scroller } = await render(<Chat items={items} />);
    await settle(scroller);
    await act(async () => {
      flushSync(() => roots.at(-1)!.render(<Chat items={items.slice(0, -1)} />));
      // The list's end came up to meet it: the browser reports that scroll before the list sees itself shrink.
      scroller.dispatchEvent(new Event("scroll"));
    });
    // Not for a frame either: the list is at its end as it is now, though not as it was.
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
  });

  it("keeps the space held above the floor while a hidden pane is shown nothing, until it settles once shown again", async () => {
    function Wrap({ items, hidden }: { items: Item[]; hidden: boolean }) {
      return (
        <div style={{ display: hidden ? "none" : "block" }}>
          <Chat items={items} />
        </div>
      );
    }
    const items = history(20, 10);
    const { host, scroller, rerender } = await render(<Wrap items={items} hidden={false} />);
    await settle(scroller);
    const floorMark = host.querySelector<HTMLElement>("[data-ouro-message-list-floor]")!;
    expect(floorMark.getAttribute("data-ouro-message-list-floor")).toBe("held");
    await rerender(<Wrap items={items} hidden={true} />);
    expect(floorMark.getAttribute("data-ouro-message-list-floor")).toBe("held");
  });

  it("reaches the true end, with no Jump to latest, once an app shows the list again after a message arrived while it was display: none", async () => {
    // A pane an app puts away behind something else (a thread open over a narrow conversation) hides the list with
    // display: none, under which the scroller reads all zeros: a message arriving then must not be lost once it shows again.
    function Wrap({ items, hidden }: { items: Item[]; hidden: boolean }) {
      return (
        <div style={{ display: hidden ? "none" : "block" }}>
          <Chat items={items} />
        </div>
      );
    }
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Wrap items={items} hidden={false} />);
    await settle(scroller);
    await rerender(<Wrap items={items} hidden={true} />);
    await rerender(<Wrap items={[...items, { id: 999, role: "assistant", text: "A mention arrives" }]} hidden={true} />);
    await rerender(<Wrap items={[...items, { id: 999, role: "assistant", text: "A mention arrives" }]} hidden={false} />);
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
  });

  it("stays at a message an app scrolls to as the first messages arrive, instead of following to the newest", async () => {
    const items = history(30);
    const { scroller } = await render(<Found windowing={false} items={[]} />);
    await act(async () => {
      flushSync(() => roots.at(-1)!.render(<Found windowing={false} items={items} />));
      // The app scrolls to a found message itself, before the list has seen its messages arrive.
      document.getElementById("found-5")!.scrollIntoView({ block: "start" });
    });
    await settle(scroller);
    expect(inView(scroller, "found-5")).toBe(true);
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
  });

  /** A channel of an app's own posts, each `height` px tall, in the order given, so which of them start in the view is known. */
  function Tall({ order, height }: { order: number[]; height: number }) {
    return (
      <MessageList label="Channel" style={{ height: 300 }}>
        {order.map((n) => (
          <article key={n} id={`tall-${n}`} data-ouro-message-list-item="" data-role="user" style={{ height, margin: 0 }}>
            <p data-ouro-message-content="" style={{ margin: 0 }}>
              Post {n}
            </p>
          </article>
        ))}
      </MessageList>
    );
  }
  const tall = (n: number) => document.getElementById(`tall-${n}`)!.getBoundingClientRect().top;
  /** Renders posts 0 to 19 and scrolls post 10's top just inside the view. */
  async function scrolledTo10(height: number) {
    const order = Array.from({ length: 20 }, (_, n) => n);
    const { scroller, rerender } = await render(<Tall order={order} height={height} />);
    await settle(scroller);
    scroller.scrollTop += tall(10) - scroller.getBoundingClientRect().top - 1;
    await settle(scroller);
    return { order, scroller, rerender };
  }

  it("keeps the reader's place by the messages around the one they are on when it moves to the end", async () => {
    // Posts 90px tall, so several start in the view, and the first of them gets a reply and moves to the end.
    const { order, scroller, rerender } = await scrolledTo10(90);
    const before = tall(11);
    await rerender(<Tall order={[...order.filter((n) => n !== 10), 10]} height={90} />);
    await settle(scroller);
    expect(Math.abs(tall(11) - before)).toBeLessThanOrEqual(1);
  });

  it("holds the post that fills the view, not the reply above it, when replies sit inside the post", async () => {
    function Thread({ above }: { above: number }) {
      return (
        <MessageList label="Channel" style={{ height: 300 }}>
          <article id="parent" data-ouro-message-list-item="" data-role="user" style={{ margin: 0 }}>
            <div data-ouro-message-list-item="" id="reply-a" style={{ height: above }} />
            <div data-ouro-message-list-item="" id="reply-b" style={{ height: 3000 }} />
          </article>
        </MessageList>
      );
    }
    const { scroller, rerender } = await render(<Thread above={200} />);
    await settle(scroller);
    scroller.scrollTop = 1200;
    await settle(scroller);
    const parentTop = () => document.getElementById("parent")!.getBoundingClientRect().top;
    const before = parentTop();
    await rerender(<Thread above={400} />);
    await settle(scroller);
    // The post that fills the view holds the place, and it did not move, so the list does not correct for the reply's growth.
    expect(Math.abs(parentTop() - before)).toBeLessThanOrEqual(1);
    expect(scroller.scrollTop).toBe(1200);
  });

  it("keeps the reader's place by the other message in view when the one they are on moves to the end", async () => {
    // Posts 160px tall, so only two start in the view: the one that stayed tells the list where the reader is.
    const { order, scroller, rerender } = await scrolledTo10(160);
    const before = tall(11);
    await rerender(<Tall order={[...order.filter((n) => n !== 10), 10]} height={160} />);
    await settle(scroller);
    expect(Math.abs(tall(11) - before)).toBeLessThanOrEqual(1);
  });

  it("keeps the reader's place when the other message in view moves away to the start", async () => {
    // Two posts start in the view, and the second moves to the start of the list: it moved farther, so the place is held by the first.
    const { order, scroller, rerender } = await scrolledTo10(160);
    const before = tall(10);
    await rerender(<Tall order={[11, ...order.filter((n) => n !== 11)]} height={160} />);
    await settle(scroller);
    expect(Math.abs(tall(10) - before)).toBeLessThanOrEqual(1);
  });

  it("keeps the reader's place by the messages that moved together, when one in view moves above the others as older history loads", async () => {
    // Posts 120px tall, so 10, 11 and 12 start in the view. Older posts load above, and 12 moves above 10: it moved
    // least, but past the others, so the place is held by 10.
    const { order, scroller, rerender } = await scrolledTo10(120);
    const before = tall(10);
    const older = Array.from({ length: 4 }, (_, n) => 100 + n);
    await rerender(<Tall order={[...older, ...order.slice(0, 10), 12, 10, 11, ...order.slice(13)]} height={120} />);
    await settle(scroller);
    expect(Math.abs(tall(10) - before)).toBeLessThanOrEqual(1);
  });

  it("stops following the newest message once the list is scrolled up, even before the scroll event comes", async () => {
    const items = history(20, 10);
    const { scroller } = await render(<Chat items={items} />);
    await settle(scroller);
    let top = 0;
    await act(async () => {
      // Code scrolls the list up from its end (to a post's summary as a thread closes), and a message arrives before
      // the browser sends the scroll event.
      scroller.scrollTop -= 200;
      top = scroller.scrollTop;
      flushSync(() => roots.at(-1)!.render(<Chat items={[...items, { id: 30, role: "assistant", text: "A new reply." }]} />));
    });
    await settle(scroller);
    expect(scroller.scrollTop).toBe(top);
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
  });

  it("follows to the end when the reader's own message arrives, even scrolled up", async () => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await settle(scroller);
    await act(async () => void (scroller.scrollTop -= 200));
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeGreaterThan(1);
    await rerender(<Chat items={[...items, { id: 30, role: "user", text: "On my way." }]} />);
    // The jump pill is hidden with this render, before any scroll event the browser fires for the jump catches up: a
    // reader never sees even one frame of a bottom-pinned view that still offers a jump to where they already are.
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
  });

  it("follows to the end when the reader's own message arrives beside another added node in the same change, since any match counts", async () => {
    // One browser mutation can add several siblings at once (a batched insert): the reader's own message must still
    // be found and followed even when it sits beside a node that is not it, so the list reads any match, not every one.
    const items = history(20, 10);
    const { host, scroller } = await render(<Chat items={items} />);
    await settle(scroller);
    await act(async () => void (scroller.scrollTop -= 200));
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeGreaterThan(1);
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    // Each fake message is wrapped in its own slot, as the list's own children are (data-ouro-message-list-slot), so
    // the list's other observers (the Tab marks, the announcer) read it like any real message instead of throwing.
    const other = fakeSlot("zz-other", "user", "Not the reader's.");
    const mine = fakeSlot("zz-mine", "user", "On my way.");
    await act(async () => void content.append(other, mine));
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
  });

  it("follows the end in the same pass when a message's own text node grows in place, not only when nodes are added or removed", async () => {
    // A message can hold a single, growing text node (a loading placeholder shown before its real content loads, or any
    // plain-text child an app swaps piece by piece): React rewrites the Text node's own data instead of adding or
    // removing elements, so only a characterData mutation fires, never a childList one. The list must still follow it
    // without waiting for the slower resize-observer pass, or a reader at the bottom sees a frame where the newest
    // text has grown past the view before the list catches up.
    const items = history(20);
    const { host, scroller } = await render(<Chat items={items} />);
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    // Role "user" only: an "assistant" fakeSlot has no author element, which the live announcer (unrelated to this
    // follow fix) assumes every assistant message has.
    const slot = fakeSlot("zz-grow", "user", "Short");
    await act(async () => void content.append(slot));
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    const text = slot.querySelector("[data-ouro-message-list-item]")!.firstChild as Text;
    const before = scroller.scrollTop;
    // Mutating the text node's own data directly (not through childList) is exactly what a raw-text streaming
    // placeholder does; this must grow where this message was, not inside the action bar's own slot (barOnly must
    // never mistake a characterData record, whose addedNodes/removedNodes are always empty, for the bar moving).
    await act(async () => void (text.data = "Short step ".repeat(80)));
    // No extra animation frame: were the fix to regress (the observer stopped watching characterData, or barOnly
    // started treating every characterData record as the bar moving and so filtered it out), this would only grow
    // past the view, caught one frame later by the resize observer's own, separate pass - after this assertion.
    expect(scroller.scrollTop).toBeGreaterThan(before);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
  });

  it("disconnects the text-growth watcher on unmount, not leaving it live on a message node the list no longer owns (ourostack/ouro-ui#5247)", async () => {
    // A MutationObserver outlives the component unless its own cleanup disconnects it: it holds no reference to
    // React, so nothing else ever stops it watching. Left connected, it would keep calling back for every
    // characterData change in whatever subtree it was last scoped to, long after the list that created it is gone.
    // `characterData: true` is this file's only observe() call with that option, so finding which instance it was
    // passed to (not merely that "a" MutationObserver somewhere disconnected) identifies textGrowth precisely.
    const observeSpy = vi.spyOn(MutationObserver.prototype, "observe");
    const disconnectSpy = vi.spyOn(MutationObserver.prototype, "disconnect");
    const items = history(20);
    const { host, scroller, rerender } = await render(<Chat items={items} />);
    await settle(scroller);
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const slot = fakeSlot("zz-grow", "user", "Short");
    // A childList mutation (appending a message) is what scopes textGrowth to a target at all; it stays unscoped,
    // never observing anything, until the first one arrives.
    await act(async () => void content.append(slot));
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    const textGrowthCall = observeSpy.mock.calls.findIndex(([, options]) => (options as MutationObserverInit | undefined)?.characterData === true);
    expect(textGrowthCall).toBeGreaterThanOrEqual(0);
    const textGrowth = observeSpy.mock.instances[textGrowthCall];
    // rescopeTextGrowth itself disconnects unconditionally before every (re)observe, so disconnect has already run
    // once by the time it is first scoped above; what distinguishes unmount is a further call past that count.
    const disconnectsBeforeUnmount = disconnectSpy.mock.instances.filter((instance) => instance === textGrowth).length;
    await rerender(<div />);
    const disconnectsAfterUnmount = disconnectSpy.mock.instances.filter((instance) => instance === textGrowth).length;
    expect(disconnectsAfterUnmount).toBeGreaterThan(disconnectsBeforeUnmount);
  });

  it("disconnects the text-growth watcher from the message it leaves before observing the one it moves to, not watching both (ourostack/ouro-ui#5247)", async () => {
    // rescopeTextGrowth must disconnect from its old target before observing the new one - skip that disconnect and
    // the same observer instance accumulates targets, so a stale, already-retargeted-away message could still fire
    // hold() for text changes nothing on screen still cares about.
    const observeSpy = vi.spyOn(MutationObserver.prototype, "observe");
    const disconnectSpy = vi.spyOn(MutationObserver.prototype, "disconnect");
    const items = history(20);
    const { host, scroller } = await render(<Chat items={items} />);
    await settle(scroller);
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const first = fakeSlot("zz-grow-1", "user", "Short");
    await act(async () => void content.append(first));
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    const textGrowthCall = observeSpy.mock.calls.findIndex(([, options]) => (options as MutationObserverInit | undefined)?.characterData === true);
    expect(textGrowthCall).toBeGreaterThanOrEqual(0);
    const textGrowth = observeSpy.mock.instances[textGrowthCall];
    const disconnectsAfterFirstScope = disconnectSpy.mock.instances.filter((instance) => instance === textGrowth).length;
    const second = fakeSlot("zz-grow-2", "user", "Short");
    await act(async () => void content.append(second));
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    const disconnectsAfterSecondScope = disconnectSpy.mock.instances.filter((instance) => instance === textGrowth).length;
    expect(disconnectsAfterSecondScope).toBeGreaterThan(disconnectsAfterFirstScope);
  });

  it("follows to the end when the reader's own message is nested inside a newly added node, not added on its own", async () => {
    // An app may add a wrapper around its own message (a group, a thread) rather than the message node itself: the
    // list must still find it by what the wrapper contains, not only by the exact node a mutation adds.
    const items = history(20, 10);
    const { host, scroller } = await render(<Chat items={items} />);
    await settle(scroller);
    await act(async () => void (scroller.scrollTop -= 200));
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeGreaterThan(1);
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const wrapper = fakeSlot("zz-wrapper", "user", "On my way.");
    await act(async () => void content.append(wrapper));
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
  });

  it("follows the reader's own message to the end only once, not again were the very same node ever added back", async () => {
    // A node the list already read as the reader's own arriving must not pin again were a later browser mutation to
    // add that same node back (a reorder that takes it out and puts it back): once is enough, since its sender
    // already knows what it says.
    const items = history(20, 10);
    const { host, scroller } = await render(<Chat items={items} />);
    await settle(scroller);
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const mine = fakeSlot("zz-mine", "user", "On my way.");
    await act(async () => void content.append(mine));
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    await act(async () => void (scroller.scrollTop -= 200));
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeGreaterThan(1);
    await act(async () => {
      mine.remove();
      content.append(mine);
    });
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeGreaterThan(1);
  });

  it("does not follow to the end for the reader's own message only exposed as the newest by another one leaving, beside an unrelated change", async () => {
    // The reader's own message became the list's last one only because the message after it was removed, not because
    // it just arrived: an unrelated node added elsewhere in that same change must not be read as though it were this
    // message arriving.
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await settle(scroller);
    await rerender(<Chat items={[...items, { id: 30, role: "user", text: "On my way." }, { id: 31, role: "assistant", text: "Got it." }]} />);
    await settle(scroller);
    await act(async () => void (scroller.scrollTop -= 200));
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeGreaterThan(1);
    await rerender(<Chat items={[{ id: 9, role: "assistant", text: "Older." }, ...items, { id: 30, role: "user", text: "On my way." }]} />);
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeGreaterThan(1);
  });

  it("keeps following the end when the newest message goes, as the list's end comes up to meet it", async () => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await settle(scroller);
    await rerender(<Chat items={items.slice(0, -1)} />);
    await settle(scroller);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    await rerender(<Chat items={[...items.slice(0, -1), { id: 30, role: "assistant", text: "A new reply." }]} />);
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
  });

  it("keeps the jump pill off a message that arrives scrolled close to the end", async () => {
    // Stays under the windowing threshold throughout, so what is measured is the room the arrival
    // reserves, not a windowing transition's own remounts.
    const items = history(19);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    await rerender(<Chat items={[...items, { id: 19, role: "assistant", text: "A new reply." }]} />);
    await settle(scroller);
    const pill = page.getByRole("button", { name: "Jump to latest" });
    await expect.element(pill).toBeVisible();
    const room = scroller.querySelector<HTMLElement>("[data-ouro-message-list-jump-room]")!;
    const last = () => [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].at(-1)!;
    const clearOf = () => (pill.element() as HTMLElement).getBoundingClientRect().top - last().getBoundingClientRect().bottom;
    // The reader scrolls back down toward the new message, landing with it overlapping the pill by half the
    // reserve's own budget: on its own this would clip the pill, so only the list's settle-time correction, once
    // the browser says the scroll has ended, clears it.
    await act(async () => void (scroller.scrollTop += -room.offsetHeight / 2 - clearOf()));
    scroller.dispatchEvent(new Event("scroll"));
    scroller.dispatchEvent(new Event("scrollend"));
    // Sub-pixel rounding of the scroll position it corrects to may leave a fraction of a pixel of overlap, the same
    // tolerance "keeps following the end" (above) allows for at the bottom.
    await expect.poll(() => clearOf()).toBeGreaterThanOrEqual(-1);
  });

  it("leaves a deeper overlap than the reserve alone, since it is there for its own reason", async () => {
    // An overlap past the room's own height did not come from this arrival settling near the pill: a page up or
    // a jump elsewhere put the reader there on purpose, and correcting it would itself move the place they landed.
    const items = history(19);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    await rerender(<Chat items={[...items, { id: 19, role: "assistant", text: "A new reply." }]} />);
    await settle(scroller);
    const pill = page.getByRole("button", { name: "Jump to latest" });
    await expect.element(pill).toBeVisible();
    const room = scroller.querySelector<HTMLElement>("[data-ouro-message-list-jump-room]")!;
    const last = () => [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].at(-1)!;
    const clearOf = () => (pill.element() as HTMLElement).getBoundingClientRect().top - last().getBoundingClientRect().bottom;
    // Land an overlap twice the reserve's own height: far past what the reserve alone could have caused.
    await act(async () => void (scroller.scrollTop += -room.offsetHeight * 2 - clearOf()));
    // clearJump's own correction runs off a real setTimeout set at scrollend (WHEEL_REST, message-list.tsx).
    // Waiting out that timer on the real clock once needed 2000ms of margin for a loaded runner to be sure it
    // had fired if it were going to, and CI's own mutation harness runs this file's tests alongside many others
    // in parallel, which is loaded enough that even that margin left the correction's absence unproven: proving
    // it did not fire, rather than merely outlasting a real timer that might run late, means not depending on
    // the real clock for it at all. Faking just setTimeout/clearTimeout here, after scrollend schedules it,
    // and advancing straight past WHEEL_REST runs that exact callback deterministically, however loaded the
    // runner is.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    scroller.dispatchEvent(new Event("scroll"));
    scroller.dispatchEvent(new Event("scrollend"));
    await vi.advanceTimersByTimeAsync(100);
    // Still deeply overlapped: a correction would have pulled it back close to clearing, as the shallower
    // overlap above is pulled back to -1.
    expect(clearOf()).toBeLessThan(-room.offsetHeight);
  });

  it("leaves the jump pill where it already clears the newest message, with nothing to correct", async () => {
    const items = history(19);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    await rerender(<Chat items={[...items, { id: 19, role: "assistant", text: "A new reply." }]} />);
    await settle(scroller);
    const pill = page.getByRole("button", { name: "Jump to latest" });
    await expect.element(pill).toBeVisible();
    const last = () => [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].at(-1)!;
    const clearOf = () => (pill.element() as HTMLElement).getBoundingClientRect().top - last().getBoundingClientRect().bottom;
    // Land clear of the newest message but more than a line (40px) from the end, where the pill still shows: halfway
    // between that line and how far clear the pill is with the list at its end, so a few px of text rounding either way
    // (WebKit's whole-pixel scroll position) neither hides the pill nor puts it over the newest message.
    const end = scroller.scrollHeight - scroller.clientHeight;
    const clearAtEnd = clearOf() + end - scroller.scrollTop;
    expect(clearAtEnd).toBeGreaterThan(40);
    await act(async () => void (scroller.scrollTop = end - (40 + clearAtEnd) / 2));
    // The raw write above schedules the browser's own, real "scroll" event regardless of whether this test
    // dispatches one: settling here lets that genuine event (and whatever onScroll bookkeeping it runs) land
    // and finish before the baseline below is read, rather than leaving it free to fire asynchronously, at a
    // moment the browser engine alone decides, inside the fake-timer window further down. With the margin
    // above now well clear of onScroll's own AT_BOTTOM tolerance, letting that event land changes nothing it
    // decides, so settling here only removes an unresolved event from the window below, never substitutes a
    // wait for one that would still be free to land late enough to flip what this test reads.
    await settle(scroller);
    expect(clearOf()).toBeGreaterThan(0);
    const before = clearOf();
    // clearJump's own guard runs off scrollend alone (onScrollEnd === endSoon, message-list.tsx); dispatching a
    // "scroll" alongside it as the other tests here do also re-runs onScroll's own carry and anchor bookkeeping
    // (pay/release/keepAnchor), which can itself move the scroll position for reasons of its own once arrival
    // settles here, unrelated to clearJump: asserting raw scrollTop then could fail even on correct source, by
    // conflating that bookkeeping with what this guard alone decides. Dispatching scrollend alone, with no
    // further "scroll" to re-run that bookkeeping, isolates clearJump: faking just setTimeout/clearTimeout and
    // advancing straight past WHEEL_REST runs its callback deterministically, and checking the pill's own
    // computed clearance, not scrollTop, reads what the guard itself decided rather than any scroll position
    // another mechanism might also have moved. The settle above already let any real scroll event this test's
    // own write schedules land first, so none is left pending to surface here.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    scroller.dispatchEvent(new Event("scrollend"));
    await vi.advanceTimersByTimeAsync(100);
    expect(clearOf()).toBeCloseTo(before, 0);
  });

  it("corrects at the exact far edge of the reserve, where >= must still catch it", async () => {
    // The real DOM's own subpixel layout cannot promise landing a scroll on the exact pixel of a boundary;
    // clearJump reads only the pill's top and the newest message's bottom, so stubbing those two, and nothing
    // else, lands exactly on it deterministically: clear === -room.offsetHeight precisely, the one value `>=`
    // and `>` disagree on.
    const items = history(19);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    await rerender(<Chat items={[...items, { id: 19, role: "assistant", text: "A new reply." }]} />);
    await settle(scroller);
    const pill = page.getByRole("button", { name: "Jump to latest" });
    await expect.element(pill).toBeVisible();
    const room = scroller.querySelector<HTMLElement>("[data-ouro-message-list-jump-room]")!;
    const last = () => [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].at(-1)!;
    const pillElement = pill.element() as HTMLElement;
    const newest = last();
    pillElement.getBoundingClientRect = () => ({ top: 1000 }) as DOMRect;
    newest.getBoundingClientRect = () => ({ bottom: 1000 + room.offsetHeight }) as DOMRect;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    scroller.dispatchEvent(new Event("scrollend"));
    await vi.advanceTimersByTimeAsync(100);
    vi.useRealTimers();
    delete (pillElement as { getBoundingClientRect?: unknown }).getBoundingClientRect;
    delete (newest as { getBoundingClientRect?: unknown }).getBoundingClientRect;
    expect(room.dataset.ouroMessageListJumpClears).toBe("true");
    // Asserted alongside ouroMessageListJumpClears, not on its own: a run that passed the guard always sets
    // this to "ran" first, so only this value, not merely some truthy string, tells apart a mutant that
    // empties or renames it from real source.
    expect(scroller.dataset.ouroMessageListJumpGuard).toBe("ran");
  });

  it("leaves the pill alone at clear exactly 0, where < must not fire", async () => {
    // At clear === 0 the correction (scrollTop -= 0) is a no-op either way, so only the guard's own decision,
    // not scrollTop or the pill's rendered position, tells `<` and `<=` apart at the one value they disagree on.
    const items = history(19);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    await rerender(<Chat items={[...items, { id: 19, role: "assistant", text: "A new reply." }]} />);
    await settle(scroller);
    const pill = page.getByRole("button", { name: "Jump to latest" });
    await expect.element(pill).toBeVisible();
    const room = scroller.querySelector<HTMLElement>("[data-ouro-message-list-jump-room]")!;
    const last = () => [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].at(-1)!;
    const pillElement = pill.element() as HTMLElement;
    const newest = last();
    pillElement.getBoundingClientRect = () => ({ top: 1000 }) as DOMRect;
    newest.getBoundingClientRect = () => ({ bottom: 1000 }) as DOMRect;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    scroller.dispatchEvent(new Event("scrollend"));
    await vi.advanceTimersByTimeAsync(100);
    vi.useRealTimers();
    delete (pillElement as { getBoundingClientRect?: unknown }).getBoundingClientRect;
    delete (newest as { getBoundingClientRect?: unknown }).getBoundingClientRect;
    expect(room.dataset.ouroMessageListJumpClears).toBe("false");
  });

  it("still bails off the ref alone when pinned flips true in the very tick the correction's timer fires", async () => {
    // Reaching the very end sets the pinned ref true synchronously, in onScroll (message-list.tsx); React's own
    // commit for the setShowJump(false) that follows is scheduled for its own, later turn. Dispatching "scroll"
    // and "scrollend" and firing scrollend's own real setTimeout (WHEEL_REST) right here, with no await between
    // any of these three lines to let that later turn come, still finds the room and the button mounted: the
    // guard, reached in that exact window, has only the pinned ref to bail on, not room or the button.
    const items = history(19);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    await rerender(<Chat items={[...items, { id: 19, role: "assistant", text: "A new reply." }]} />);
    await settle(scroller);
    const pill = page.getByRole("button", { name: "Jump to latest" });
    await expect.element(pill).toBeVisible();
    const room = () => scroller.querySelector("[data-ouro-message-list-jump-room]");
    expect(room()).not.toBeNull();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    scroller.scrollTop = scroller.scrollHeight;
    scroller.dispatchEvent(new Event("scroll"));
    scroller.dispatchEvent(new Event("scrollend"));
    vi.advanceTimersByTime(100);
    // Caught the window intended: the commit that drops the room had not yet landed when the guard ran, so it
    // bailed off the ref alone, same as it would have had room already dropped too.
    expect(room()).not.toBeNull();
    expect(scroller.dataset.ouroMessageListJumpGuard).toBe("bailed");
    vi.useRealTimers();
    await settle(scroller);
  });

  it("reserves no room the first time the reader scrolls away, before any message has arrived", async () => {
    // A mount that starts with room already reserved would show it the moment the reader first
    // leaves the bottom, with nothing yet waiting to overlap the pill.
    const { scroller } = await render(<Chat items={history(19)} />);
    await wheel(scroller, -400);
    const pill = page.getByRole("button", { name: "Jump to latest" });
    await expect.element(pill).toBeVisible();
    expect(scroller.querySelector("[data-ouro-message-list-jump-room]")).toBeNull();
    // The settle that follows, with nothing reserved to clear against, must not read a reserve's height off
    // nothing: dispatched directly, rather than left to the browser's own timing, so the wait below reliably
    // spans the rest this settle schedules.
    const errors: unknown[] = [];
    const report = (event: ErrorEvent) => errors.push(event.error);
    window.addEventListener("error", report);
    scroller.dispatchEvent(new Event("scrollend"));
    await new Promise((resolve) => setTimeout(resolve, 150));
    window.removeEventListener("error", report);
    expect(errors).toEqual([]);
    await expect.element(pill).toBeVisible();
  });

  it("keeps the reserved room while still scrolled away, and drops it once back at the bottom with nothing new since", async () => {
    const items = history(19);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    await rerender(<Chat items={[...items, { id: 19, role: "assistant", text: "A new reply." }]} />);
    await settle(scroller);
    const room = () => scroller.querySelector("[data-ouro-message-list-jump-room]");
    expect(room()).not.toBeNull();
    // Scrolling further while still away from the bottom must not drop the room the arrival earned.
    await wheel(scroller, -100);
    expect(room()).not.toBeNull();
    // Reaching the very bottom pays off the room the arrival owed.
    await act(async () => void (scroller.scrollTop = scroller.scrollHeight));
    await settle(scroller);
    expect(room()).toBeNull();
    // Scrolling away again, with nothing new since, reserves no room: the earlier arrival is settled.
    await wheel(scroller, -400);
    expect(room()).toBeNull();
  });

  it("reserves no room for a message that arrives while still pinned to the end, seen there in real time", async () => {
    const items = history(19);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await settle(scroller);
    // Still pinned to the bottom: the arrival is read as it happens, nothing to clear later.
    await rerender(<Chat items={[...items, { id: 19, role: "assistant", text: "A new reply." }]} />);
    await expect.poll(() => distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    // Scrolling away now, with no further arrival since, must not find room reserved for the one already seen.
    await wheel(scroller, -400);
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
    expect(scroller.querySelector("[data-ouro-message-list-jump-room]")).toBeNull();
  });

  it("reserves room when a still-streaming reply is replaced by a new key with the same text", async () => {
    // Still pinned while it first streams in: the key swap below is the only thing this test means to
    // measure, not the first append's own (already-covered) room reservation.
    const items = history(19);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await settle(scroller);
    await rerender(<Chat items={[...items, { id: "a", role: "assistant", text: "Two", streaming: true }]} />);
    await settle(scroller);
    expect(scroller.querySelector("[data-ouro-message-list-jump-room]")).toBeNull();
    // Scrolled away now, the still-streaming reply is replaced under a new key, with the same text it already
    // had: still waiting to be read, it owes room whether or not its text happened to change meanwhile.
    await wheel(scroller, -400);
    await rerender(<Chat items={[...items, { id: "b", role: "assistant", text: "Two", streaming: true }]} />);
    await settle(scroller);
    expect(scroller.querySelector("[data-ouro-message-list-jump-room]")).not.toBeNull();
  });

  it("shows older messages loading over the top of the list, moving no message as it starts or ends", async () => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} />);
    await wheel(scroller, -400);
    const tops = () => [...scroller.querySelectorAll('[data-ouro="message"]')].map((message) => message.getBoundingClientRect().top);
    const before = tops();
    const height = scroller.scrollHeight;
    await rerender(<Chat items={items} loadingOlder />);
    const status = page.getByText("Loading older messages");
    await expect.element(status).toBeVisible();
    // Screen readers hear it once, politely, as it shows.
    expect(status.element().closest('[aria-live="polite"]')).not.toBeNull();
    // An app's own status stays the page's only one.
    expect(document.querySelectorAll('[role="status"]')).toHaveLength(0);
    // Over the list, not in it: no message moved, and the list grew by nothing.
    expect(tops()).toEqual(before);
    expect(scroller.scrollHeight).toBe(height);
    expect(scroller.contains(status.element())).toBe(false);
    await rerender(<Chat items={items} />);
    await expect.element(status).not.toBeInTheDocument();
    expect(tops()).toEqual(before);
  });

  it("keeps room above the first message while hasOlder, so loading older messages covers no message or focus ring and moves nothing", async () => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} hasOlder />);
    await act(async () => void (scroller.scrollTop = 0));
    await settle(scroller);
    // The first message, focused from the keyboard, so its focus ring shows.
    await pressTab();
    await userEvent.keyboard("{Home}");
    const first = scroller.querySelector<HTMLElement>('[data-ouro="message"]')!;
    expect(document.activeElement).toBe(first);
    expect(scroller.scrollTop).toBe(0);
    const style = getComputedStyle(first);
    expect(style.outlineStyle).not.toBe("none");
    const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    const tops = () => [...scroller.querySelectorAll('[data-ouro="message"]')].map((message) => message.getBoundingClientRect().top);
    const before = tops();
    const height = scroller.scrollHeight;
    await rerender(<Chat items={items} hasOlder loadingOlder />);
    const pill = page.getByText("Loading older messages").element();
    await expect.poll(() => pill.getBoundingClientRect().height).toBeGreaterThan(0);
    expect(pill.getBoundingClientRect().bottom).toBeLessThanOrEqual(first.getBoundingClientRect().top - ring);
    expect(tops()).toEqual(before);
    expect(scroller.scrollHeight).toBe(height);
    expect(scroller.scrollTop).toBe(0);
    await rerender(<Chat items={items} hasOlder />);
    await expect.element(page.getByText("Loading older messages")).not.toBeInTheDocument();
    expect(tops()).toEqual(before);
  });

  it("takes a text node put in a message for no move of the messages, and throws nothing", async () => {
    const { scroller } = await render(<Chat items={history(20, 10)} />);
    // Scrolled up, where the list holds the reader's place for a change that moves messages.
    await act(async () => void (scroller.scrollTop = 0));
    await settle(scroller);
    const errors: unknown[] = [];
    const report = (event: ErrorEvent) => errors.push(event.error);
    window.addEventListener("error", report);
    await act(async () => void scroller.querySelector('[data-ouro="message"]')!.append(document.createTextNode(" more")));
    await settle(scroller);
    window.removeEventListener("error", report);
    expect(errors).toEqual([]);
  });

  it("keeps the room once hasOlder ends while it shows, and drops it without moving a message once it leaves the view", async () => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} hasOlder />);
    await act(async () => void (scroller.scrollTop = 0));
    await settle(scroller);
    const tops = () => [...scroller.querySelectorAll('[data-ouro="message"]')].map((message) => message.getBoundingClientRect().top);
    const room = () => scroller.querySelector("[data-ouro-message-list-older-room]");
    const before = tops();
    // The start is reached at the top: the room stays, so nothing moves.
    await rerender(<Chat items={items} />);
    await settle(scroller);
    expect(room()).not.toBeNull();
    expect(tops()).toEqual(before);
    // A scroll that leaves part of it in view keeps it.
    await act(async () => void (scroller.scrollTop = 10));
    await settle(scroller);
    expect(room()).not.toBeNull();
    // Scrolled out of view, it goes, and the messages stay where the scroll put them.
    await act(async () => void (scroller.scrollTop = 200));
    const scrolled = tops();
    await expect.poll(room).toBeNull();
    await settle(scroller);
    tops().forEach((top, index) => near(top, scrolled[index]!));
  });

  it("holds the reader's message still in every frame as the last older page comes and the room above it goes", async () => {
    const items = history(20, 10);
    const { scroller, rerender } = await render(<Chat items={items} hasOlder />);
    await settle(scroller);
    // Scrolled back to the start, where the next page loads.
    await act(async () => void (scroller.scrollTop = 0));
    await settle(scroller);
    const reading = firstVisible(scroller);
    // Where the reader's message is in every frame, and how much the layout shifted (where the browser measures it).
    let moved = 0;
    let watching = true;
    const frame = () => {
      moved = Math.max(moved, Math.abs(reading.message.getBoundingClientRect().top - reading.top));
      if (watching) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    const shifts: number[] = [];
    const layout = new PerformanceObserver((list) => list.getEntries().forEach((entry) => shifts.push((entry as PerformanceEntry & { value: number }).value)));
    if (PerformanceObserver.supportedEntryTypes.includes("layout-shift")) layout.observe({ type: "layout-shift" });
    // The last page: nothing older, so the room goes once the list has kept the reader's place and it is out of view.
    await rerender(<Chat items={[...history(10), ...items]} />);
    await expect.poll(() => scroller.querySelector("[data-ouro-message-list-older-room]")).toBeNull();
    await settle(scroller);
    watching = false;
    layout.disconnect();
    expect(moved).toBeLessThanOrEqual(1);
    expect(shifts.reduce((sum, shift) => sum + shift, 0)).toBeLessThan(0.001);
  });

  it("drops the room at once when hasOlder ends at the list's end or with the room out of view, and adds it without moving a message", async () => {
    const items = history(20, 10);
    const room = () => scroller.querySelector("[data-ouro-message-list-older-room]");
    const tops = () => [...scroller.querySelectorAll('[data-ouro="message"]')].map((message) => message.getBoundingClientRect().top);
    const { scroller, rerender } = await render(<Chat items={items} />);
    expect(room()).toBeNull();
    // Added at the end: the list stays at its end.
    await rerender(<Chat items={items} hasOlder />);
    expect(room()).not.toBeNull();
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    // Ended at the end: it goes at once, and the list stays at its end.
    let before = tops();
    await rerender(<Chat items={items} />);
    expect(room()).toBeNull();
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    tops().forEach((top, index) => near(top, before[index]!));
    // So in a short conversation, where it shows at the end.
    const short = await render(<Chat items={history(2)} hasOlder />);
    const shortRoom = short.scroller.querySelector("[data-ouro-message-list-older-room]")!;
    expect(shortRoom.getBoundingClientRect().bottom).toBeGreaterThan(short.scroller.getBoundingClientRect().top);
    const shortTops = [...short.scroller.querySelectorAll('[data-ouro="message"]')].map((message) => message.getBoundingClientRect().top);
    await short.rerender(<Chat items={history(2)} />);
    expect(short.scroller.querySelector("[data-ouro-message-list-older-room]")).toBeNull();
    expect([...short.scroller.querySelectorAll('[data-ouro="message"]')].map((message) => message.getBoundingClientRect().top)).toEqual(shortTops);
    // Added mid-conversation: the reader's messages stay where they are.
    await wheel(scroller, -400);
    before = tops();
    await rerender(<Chat items={items} hasOlder />);
    await settle(scroller);
    expect(room()).not.toBeNull();
    tops().forEach((top, index) => near(top, before[index]!));
    // Ended out of view: it goes at once, with no scroll to wait for.
    await rerender(<Chat items={items} />);
    expect(room()).toBeNull();
    tops().forEach((top, index) => near(top, before[index]!));
  });

  it("keeps its fixed sizes at a compact --spacing: the loading spinner and the jump button's arrow", async () => {
    const items = history(20);
    const { host, scroller } = await render(<Chat items={items} hasOlder loadingOlder />);
    await wheel(scroller, -400);
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
    const sizes = () => [parseFloat(getComputedStyle(host.querySelector("[data-ouro-message-list-older] svg")!).width), host.querySelector("[data-ouro-message-list-jump] svg")!.getBoundingClientRect().width];
    expect(sizes()).toEqual([16, 16]);
    host.style.setProperty("--spacing", "0.2rem");
    expect(sizes()).toEqual([16, 16]);
  });

  it("takes a translated label for older messages loading", async () => {
    await render(<Chat items={history(3)} loadingOlder loadingOlderLabel="Cargando mensajes anteriores" />);
    await expect.element(page.getByText("Cargando mensajes anteriores")).toBeVisible();
  });

  it("keeps the reader's place among an app's own messages marked data-ouro-message-list-item, and announces them as it does Messages", async () => {
    /** An app's own message, not Ouro's Message, marked for the list. */
    function Post({ item }: { item: Item }) {
      return (
        <article data-ouro-message-list-item="" data-role={item.role} aria-busy={item.streaming || undefined} style={{ padding: 8 }}>
          <span data-ouro-message-author="">{item.role === "user" ? "Ana" : "Grace"}</span>
          <p data-ouro-message-content="">{item.text}</p>
        </article>
      );
    }
    const Posts = ({ items }: { items: Item[] }) => (
      <MessageList label="Team chat" style={{ height: 300 }}>
        {items.map((item) => (
          <Post key={item.id} item={item} />
        ))}
      </MessageList>
    );
    const items = history(20, 10);
    const { scroller, live, rerender } = await render(<Posts items={items} />);
    expect(scroller.querySelector('[data-ouro="message"]')).toBeNull();
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    const { spoken, stop } = recordAnnouncements(live);
    await wheel(scroller, -400);
    const viewTop = scroller.getBoundingClientRect().top;
    const before = [...scroller.querySelectorAll("[data-ouro-message-list-item]")].find((node) => node.getBoundingClientRect().top >= viewTop)!;
    const top = before.getBoundingClientRect().top;
    await rerender(<Posts items={[...history(10), ...items]} />);
    await settle(scroller);
    expect(Math.abs(before.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
    // The reader's own post is not read back; a reply is, once it finishes streaming.
    const sent = [...history(10), ...items, { id: 30, role: "user" as const, text: "On my way." }];
    await rerender(<Posts items={sent} />);
    await rerender(<Posts items={[...sent, { id: 31, role: "assistant", text: "See you", streaming: true }]} />);
    await rerender(<Posts items={[...sent, { id: 31, role: "assistant", text: "See you at six." }]} />);
    await expect.poll(() => spoken.length).toBe(1);
    stop();
    expect(spoken).toEqual(["Grace: See you at six."]);
  });

  it("looks for messages only when one comes, goes or stops streaming, not when a streamed reply gains a formatted word", async () => {
    const chat = (reply: ReactNode, streaming = true) => (
      <MessageList label="Conversation" style={{ height: 300 }}>
        <Message role="user" name="Ana">
          How long does the dough rest?
        </Message>
        <Message role="assistant" name="Ouro" streaming={streaming}>
          {reply}
        </Message>
      </MessageList>
    );
    const { list, live, rerender } = await render(chat("Rest"));
    const { spoken, stop } = recordAnnouncements(live);
    // Each look for messages asks whether the list is in a closed panel.
    const looks = vi.spyOn(list.querySelector<HTMLElement>("[data-ouro-message-list-content]")!, "closest");
    await rerender(chat(<>Rest <b>it</b></>));
    await act(async () => {});
    expect(looks).not.toHaveBeenCalled();
    await rerender(chat(<>Rest <b>it</b> an hour.</>, false));
    await expect.poll(() => spoken.length).toBe(1);
    expect(looks).toHaveBeenCalled();
    stop();
    expect(spoken).toEqual(["Ouro: Rest it an hour."]);
  });

  it("announces a reply that arrives inside a new group, such as the messages under a day's heading", async () => {
    const Days = ({ days }: { days: Item[][] }) => (
      <MessageList label="Conversation" style={{ height: 300 }}>
        {days.map((day, index) => (
          <section key={index} aria-label={`Day ${index + 1}`}>
            {day.map((item) => (
              <Message key={item.id} role={item.role} name={item.role === "user" ? "Ana" : "Ouro"}>
                {item.text}
              </Message>
            ))}
          </section>
        ))}
      </MessageList>
    );
    const { live, rerender } = await render(<Days days={[history(2)]} />);
    const { spoken, stop } = recordAnnouncements(live);
    await rerender(<Days days={[history(2), [{ id: 2, role: "assistant", text: "Good morning." }]]} />);
    await expect.poll(() => spoken.length).toBe(1);
    stop();
    expect(spoken).toEqual(["Ouro: Good morning."]);
  });

  it("announces an app's own message set as HTML, which arrives with the text around it in one change", async () => {
    const Feed = ({ html }: { html: string }) => (
      <MessageList label="Team chat" style={{ height: 300 }}>
        <div dangerouslySetInnerHTML={{ __html: html }} />
      </MessageList>
    );
    const { live, rerender } = await render(<Feed html="" />);
    const { spoken, stop } = recordAnnouncements(live);
    const post = '<article data-ouro-message-list-item="" data-role="assistant"><span data-ouro-message-author="">Grace</span><p data-ouro-message-content="">Standup moved to ten.</p></article>';
    await rerender(<Feed html={`\n${post}\n`} />);
    await expect.poll(() => spoken.length).toBe(1);
    stop();
    expect(spoken).toEqual(["Grace: Standup moved to ten."]);
  });

  it("says nothing when a message's key changes but it stays in place, as when a temporary id becomes the server's", async () => {
    const items = history(4);
    const { live, rerender } = await render(<Chat items={items} />);
    const { spoken, stop } = recordAnnouncements(live);
    const reply = { id: "temp", role: "assistant" as const, text: "Preheat the oven." };
    await rerender(<Chat items={[...items, reply]} />);
    await expect.poll(() => spoken.length).toBe(1);
    await rerender(<Chat items={[...items, { ...reply, id: "server-9" }]} />);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    // A swap and a new reply together: only the reply is new.
    await rerender(<Chat items={[...items, { ...reply, id: "server-10" }, { id: "temp-2", role: "assistant", text: "Then rest it." }]} />);
    await expect.poll(() => spoken.length).toBe(2);
    stop();
    expect(spoken).toEqual(["Ouro: Preheat the oven.", "Ouro: Then rest it."]);
  });

  it("stays silent on a key swap whose text differs only by surrounding whitespace, as a stream's own trailing newline might leave", async () => {
    const items = history(4);
    const { live, rerender } = await render(<Chat items={items} />);
    const { spoken, stop } = recordAnnouncements(live);
    const reply = { id: "temp", role: "assistant" as const, text: "Preheat the oven.\n" };
    await rerender(<Chat items={[...items, reply]} />);
    await expect.poll(() => spoken.length).toBe(1);
    // The server's id for the same reply, its surrounding whitespace gone: the same text, so still silent.
    await rerender(<Chat items={[...items, { id: "server-9", role: "assistant", text: "Preheat the oven." }]} />);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    stop();
    expect(spoken).toEqual(["Ouro: Preheat the oven."]);
  });

  it("announces a streaming reply once when its key changes mid-stream, when it finishes", async () => {
    const items = history(2);
    const { live, rerender } = await render(<Chat items={items} />);
    const { spoken, stop } = recordAnnouncements(live);
    await rerender(<Chat items={[...items, { id: "temp", role: "assistant", text: "Rest", streaming: true }]} />);
    await rerender(<Chat items={[...items, { id: "server-2", role: "assistant", text: "Rest it", streaming: true }]} />);
    expect(spoken).toEqual([]);
    await rerender(<Chat items={[...items, { id: "server-2", role: "assistant", text: "Rest it." }]} />);
    await expect.poll(() => spoken.length).toBe(1);
    stop();
    expect(spoken).toEqual(["Ouro: Rest it."]);
  });

  it("announces a reply still streaming in the first messages to fill an empty list, once it finishes", async () => {
    const { live, rerender } = await render(<Chat items={[]} />);
    const { spoken, stop } = recordAnnouncements(live);
    await rerender(<Chat items={[...history(4), { id: 4, role: "assistant", text: "Rest", streaming: true }]} />);
    await rerender(<Chat items={[...history(4), { id: 4, role: "assistant", text: "Rest it." }]} />);
    await expect.poll(() => spoken.length).toBe(1);
    stop();
    expect(spoken).toEqual(["Ouro: Rest it."]);
  });

  it("says nothing when the whole conversation is replaced, such as opening another one", async () => {
    const { scroller, live, rerender } = await render(<Chat items={history(20)} />);
    const { spoken, stop } = recordAnnouncements(live);
    await wheel(scroller, -400);
    await rerender(<Chat items={history(20, 100)} />);
    await settle(scroller);
    expect(spoken).toEqual([]);
    await rerender(<Chat items={[...history(20, 100), { id: 120, role: "assistant", text: "Preheat the oven." }]} />);
    await expect.poll(() => spoken.length).toBe(1);
    stop();
    expect(spoken).toEqual(["Ouro: Preheat the oven."]);
  });

  describe("a regenerated reply", () => {
    const asked: Item[] = [...history(4), { id: 4, role: "user", text: "How long?" }];
    const answered: Item[] = [...asked, { id: 5, role: "assistant", text: "An hour." }];

    it("is announced once it finishes, when it streams in under a new key", async () => {
      const { live, rerender } = await render(<Chat items={answered} />);
      const { spoken, stop } = recordAnnouncements(live);
      await rerender(<Chat items={[...asked, { id: 6, role: "assistant", text: "", streaming: true }]} />);
      await rerender(<Chat items={[...asked, { id: 6, role: "assistant", text: "Two hours", streaming: true }]} />);
      expect(spoken).toEqual([]);
      await rerender(<Chat items={[...asked, { id: 6, role: "assistant", text: "Two hours." }]} />);
      await expect.poll(() => spoken.length).toBe(1);
      stop();
      expect(spoken).toEqual(["Ouro: Two hours."]);
    });

    it("is not announced when the server's copy under a new key differs only by the space around its text", async () => {
      const { scroller, live, rerender } = await render(<Chat items={answered} />);
      const { spoken, stop } = recordAnnouncements(live);
      await rerender(<Chat items={[...asked, { id: 6, role: "assistant", text: " An hour.\n" }]} />);
      await settle(scroller);
      stop();
      expect(spoken).toEqual([]);
    });

    it("is announced when it replaces the last reply under a new key without streaming", async () => {
      const { live, rerender } = await render(<Chat items={answered} />);
      const { spoken, stop } = recordAnnouncements(live);
      await rerender(<Chat items={[...asked, { id: 6, role: "assistant", text: "Two hours." }]} />);
      await expect.poll(() => spoken.length).toBe(1);
      stop();
      expect(spoken).toEqual(["Ouro: Two hours."]);
    });

    it("is announced when it streams again in the same message, once it finishes", async () => {
      const { live, rerender } = await render(<Chat items={answered} />);
      const { spoken, stop } = recordAnnouncements(live);
      await rerender(<Chat items={[...asked, { id: 5, role: "assistant", text: "", streaming: true }]} />);
      await rerender(<Chat items={[...asked, { id: 5, role: "assistant", text: "Two", streaming: true }]} />);
      expect(spoken).toEqual([]);
      await rerender(<Chat items={[...asked, { id: 5, role: "assistant", text: "Two hours." }]} />);
      await expect.poll(() => spoken.length).toBe(1);
      stop();
      expect(spoken).toEqual(["Ouro: Two hours."]);
    });

    it("is announced when it replaces a placeholder that was not streaming", async () => {
      const { live, rerender } = await render(<Chat items={asked} />);
      const { spoken, stop } = recordAnnouncements(live);
      await rerender(<Chat items={[...asked, { id: "typing", role: "assistant", text: "…" }]} />);
      await rerender(<Chat items={[...asked, { id: 9, role: "assistant", text: "An hour." }]} />);
      await expect.poll(() => spoken.at(-1)).toBe("Ouro: An hour.");
      stop();
      expect(spoken).toEqual(["Ouro: …", "Ouro: An hour."]);
    });
  });

  it("takes a translated announcement", async () => {
    const items = history(2);
    const { live, rerender } = await render(<Chat items={items} newMessageLabel={(author, text) => `${author} a écrit : ${text}`} />);
    await rerender(
      <Chat items={[...items, { id: 2, role: "assistant", text: "Bonjour" }]} newMessageLabel={(author, text) => `${author} a écrit : ${text}`} />,
    );
    await expect.poll(() => live.textContent).toBe("Ouro a écrit : Bonjour");
  });

  it("never announces while the reader scrolls", async () => {
    const { scroller, live } = await render(<Chat items={history(20)} />);
    const { spoken, stop } = recordAnnouncements(live);
    await wheel(scroller, -400);
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
    await wheel(scroller, 10_000);
    await expect.poll(() => page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    stop();
    expect(spoken).toEqual([]);
    expect(live.textContent).toBe("");
  });

  it("keeps the live region outside the scrolling content", async () => {
    const { scroller, live } = await render(<Chat items={history(3)} />);
    expect(scroller.contains(live)).toBe(false);
  });

  it("renders in server HTML and hydrates without a warning", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const node = <Chat items={history(3)} />;
    const html = renderToString(node);
    expect(html).toContain('aria-label="Conversation"');
    expect(html).toContain("Message 2");
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    mounted.push(host);
    const recoverable = vi.fn();
    let root!: Root;
    await act(async () => {
      root = hydrateRoot(host, node, { onRecoverableError: recoverable });
    });
    roots.push(root);
    expect(recoverable).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("centres the conversation at maxWidth in a wider list, the user's own messages with it, and fills a narrower one", async () => {
    const list = (width: number, maxWidth?: number) => (
      <MessageList label="Conversation" style={{ width, height: 300 }} maxWidth={maxWidth}>
        <Message role="assistant" name="Ouro" id="theirs">
          Rest the dough for an hour.
        </Message>
        <Message role="user" name="Ana" id="mine">
          Covered?
        </Message>
      </MessageList>
    );
    const { host, rerender } = await render(list(1200, 600));
    const content = () => host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const scroller = () => host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
    const rect = (element: Element) => element.getBoundingClientRect();
    expect(rect(content()).width).toBeCloseTo(600, 0);
    const room = scroller().clientWidth - 600;
    expect(rect(content()).left - rect(scroller()).left).toBeCloseTo(room / 2, 0);
    // The user's own message ends at the column's edge, inside its 16px padding, not at the list's.
    expect(rect(document.getElementById("mine")!).right).toBeCloseTo(rect(content()).right - 16, 0);
    await rerender(list(400, 600));
    expect(rect(content()).width).toBeCloseTo(scroller().clientWidth, 0);
    await rerender(list(1200));
    expect(rect(content()).width).toBeCloseTo(scroller().clientWidth, 0);
    expect(content().style.cssText).toBe("");
  });

  it("forwards a ref to the root and lets app layout classes win", async () => {
    let element: HTMLElement | null = null;
    const { list } = await render(
      <MessageList label="Chat" className="mt-4" ref={(node) => void (element = node)}>
        <Message role="user" name="Ana">
          Hi
        </Message>
      </MessageList>,
    );
    expect(element).toBe(list);
    expect(getComputedStyle(list).marginTop).toBe("16px");
  });
});

/** Six posts by default, each `Post <n>: …` with whatever `extra` puts in it. */
const posts = (count = 6, extra: (index: number) => ReactNode = () => null) =>
  Array.from({ length: count }, (_, index) => (
    <Message key={index} role={index % 2 ? "assistant" : "user"} name={index % 2 ? "Grace" : "Ana"} id={`post-${index}`}>
      Post {index}: {"a short note ".repeat(6)}
      {extra(index)}
    </Message>
  ));

/** A list between two buttons, so Tab has somewhere to come from and go to. */
function Channel({
  children,
  height = 300,
  onMessageKeyDown,
  pageKeys,
}: {
  children: ReactNode;
  height?: number;
  onMessageKeyDown?: (message: HTMLElement, event: React.KeyboardEvent<HTMLElement>) => void;
  pageKeys?: boolean;
}) {
  return (
    <div>
      <button type="button">Before</button>
      <MessageList label="Channel" style={{ height }} onMessageKeyDown={onMessageKeyDown} pageKeys={pageKeys}>
        {children}
      </MessageList>
      <button type="button">After</button>
    </div>
  );
}

const focusedId = () => document.activeElement?.id ?? "";
/** The ids of the list's messages in the Tab order; every other message has `tabindex="-1"`. */
const tabStops = (scroller: HTMLElement) => {
  const messages = [...scroller.querySelectorAll<HTMLElement>('[data-ouro-part="item"]')];
  expect(messages.every((message) => ["0", "-1"].includes(message.getAttribute("tabindex")!))).toBe(true);
  return messages.filter((message) => message.getAttribute("tabindex") === "0").map((message) => message.id);
};
/** Within a pixel: layout lands on fractions at some zoom levels. */
const near = (value: number, expected: number) => expect(Math.abs(value - expected)).toBeLessThanOrEqual(1);
const nearSettled = (read: () => number, expected: number) => expect.poll(() => Math.abs(read() - expected)).toBeLessThanOrEqual(1);
const button = (name: string) => page.getByRole("button", { name, exact: true }).element() as HTMLElement;
/** Where an element's top and bottom sit in the list's view, in pixels from its top and its bottom. */
function inView(scroller: HTMLElement, element: Element): { top: number; bottom: number } {
  const view = scroller.getBoundingClientRect();
  const box = element.getBoundingClientRect();
  return { top: box.top - view.top, bottom: view.bottom - box.bottom };
}

describe("MessageList keyboard", () => {
  it("is one Tab stop: Tab lands on the newest message, goes through its controls, and leaves the list", async () => {
    const { scroller } = await render(<Channel>{posts(6, (index) => <a href={`#link-${index}`}>Link {index}</a>)}</Channel>);
    expect(scroller.hasAttribute("tabindex")).toBe(false);
    button("Before").focus();
    await pressTab();
    expect(focusedId()).toBe("post-5");
    // The browser looked at the first message's link on the way in; the list stays at the newest.
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(1);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    await pressTab();
    expect(document.activeElement!.textContent).toBe("Link 5");
    await pressTab();
    expect(document.activeElement).toBe(button("After"));
    // Back in, Shift+Tab lands on the message rather than its last control, then leaves the list.
    await pressTab({ shift: true });
    expect(focusedId()).toBe("post-5");
    await pressTab({ shift: true });
    expect(document.activeElement).toBe(button("Before"));
  });

  it("reads ⌘↑ and ⌘↓ as Home and End, and ⌥↑ and ⌥↓ as Page Up and Page Down, on a Mac", async () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    if ("userAgentData" in navigator) vi.spyOn(navigator as Navigator & { userAgentData: { platform: string } }, "userAgentData", "get").mockReturnValue({ platform: "macOS" } as never);
    const { scroller } = await render(<Channel>{posts(14)}</Channel>);
    button("Before").focus();
    await pressTab();
    expect(focusedId()).toBe("post-13");
    await userEvent.keyboard("{Meta>}{ArrowUp}{/Meta}");
    expect(focusedId()).toBe("post-0");
    await userEvent.keyboard("{Meta>}{ArrowDown}{/Meta}");
    expect(focusedId()).toBe("post-13");
    const messages = [...scroller.querySelectorAll<HTMLElement>("article")];
    const start = messages[13]!.getBoundingClientRect().top;
    const up = messages.findIndex((message, index) => index < 13 && start - message.getBoundingClientRect().top <= scroller.clientHeight);
    expect(up).toBeLessThan(12);
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    expect(focusedId()).toBe(`post-${up}`);
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(Number(focusedId().slice(5))).toBeGreaterThan(up + 1);
  });

  it("leaves Page Up and Page Down, and ⌥↑ and ⌥↓ on a Mac, to the app with pageKeys={false}, and moves with the other keys", async () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    if ("userAgentData" in navigator) vi.spyOn(navigator as Navigator & { userAgentData: { platform: string } }, "userAgentData", "get").mockReturnValue({ platform: "macOS" } as never);
    // An app's window shortcut, listening in the bubble phase, as most do.
    const heard: string[] = [];
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Alt" || event.key === "Meta") return;
      heard.push(`${event.altKey ? "Alt+" : ""}${event.metaKey ? "Meta+" : ""}${event.key}${event.defaultPrevented ? " prevented" : ""}`);
    };
    const { rerender } = await render(<Channel>{posts(14)}</Channel>);
    await rerender(<Channel pageKeys={false}>{posts(14)}</Channel>);
    button("Before").focus();
    await pressTab();
    expect(focusedId()).toBe("post-13");
    window.addEventListener("keydown", onKey);
    try {
      await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
      await userEvent.keyboard("{PageUp}");
      expect(focusedId()).toBe("post-13");
      await userEvent.keyboard("{ArrowUp}");
      expect(focusedId()).toBe("post-12");
      await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
      await userEvent.keyboard("{PageDown}");
      expect(focusedId()).toBe("post-12");
      // ⌘↑ is still Home.
      await userEvent.keyboard("{Meta>}{ArrowUp}{/Meta}");
      expect(focusedId()).toBe("post-0");
      expect(heard).toEqual(["Alt+ArrowUp", "PageUp", "ArrowUp prevented", "Alt+ArrowDown", "PageDown", "Meta+ArrowUp prevented"]);
    } finally {
      window.removeEventListener("keydown", onKey);
    }
  });

  it("leaves ⌘↑, ⌘↓, ⌥↑ and ⌥↓ alone on a Mac once an app's capture-phase shortcut prevented them", async () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    if ("userAgentData" in navigator) vi.spyOn(navigator as Navigator & { userAgentData: { platform: string } }, "userAgentData", "get").mockReturnValue({ platform: "macOS" } as never);
    const heard: string[] = [];
    const onKey = (event: KeyboardEvent) => {
      if (!event.key.startsWith("Arrow") || !(event.altKey || event.metaKey)) return;
      heard.push(`${event.metaKey ? "Meta" : "Alt"}+${event.key}`);
      event.preventDefault();
    };
    await render(<Channel>{posts(14)}</Channel>);
    button("Before").focus();
    await pressTab();
    window.addEventListener("keydown", onKey, { capture: true });
    try {
      for (const press of ["{Alt>}{ArrowUp}{/Alt}", "{Meta>}{ArrowUp}{/Meta}", "{Alt>}{ArrowDown}{/Alt}", "{Meta>}{ArrowDown}{/Meta}"]) {
        await userEvent.keyboard(press);
        expect(focusedId()).toBe("post-13");
      }
      expect(heard).toEqual(["Alt+ArrowUp", "Meta+ArrowUp", "Alt+ArrowDown", "Meta+ArrowDown"]);
    } finally {
      window.removeEventListener("keydown", onKey, { capture: true });
    }
  });

  it("moves between messages with the arrow keys, Home, End, Page Up and Page Down, with a focus ring", async () => {
    const { scroller } = await render(<Channel>{posts(14)}</Channel>);
    const messages = [...scroller.querySelectorAll<HTMLElement>("article")];
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("{ArrowUp}");
    expect(focusedId()).toBe("post-12");
    expect(messages.filter((message) => message.getAttribute("tabindex") === "0")).toEqual([messages[12]]);
    expect(getComputedStyle(messages[12]!).outlineStyle).toBe("solid");
    expect(getComputedStyle(messages[12]!).outlineWidth).toBe("2px");
    expect(getComputedStyle(messages[12]!).outlineOffset).toBe("2px");
    const ring = document.createElement("span");
    ring.style.color = "var(--ring)";
    document.body.append(ring);
    mounted.push(ring);
    expect(getComputedStyle(messages[12]!).outlineColor).toBe(getComputedStyle(ring).color);
    await userEvent.keyboard("{ArrowDown}");
    expect(focusedId()).toBe("post-13");
    // At either end the key does nothing, not even scroll.
    const top = scroller.scrollTop;
    await userEvent.keyboard("{ArrowDown}");
    expect(focusedId()).toBe("post-13");
    expect(scroller.scrollTop).toBe(top);

    // Page Up: the farthest message that starts within a list's height above, brought in at the top.
    const expectUp = (from: number) => {
      const start = messages[from]!.getBoundingClientRect().top;
      return messages.findIndex((message, index) => index < from && start - message.getBoundingClientRect().top <= scroller.clientHeight);
    };
    let goal = expectUp(13);
    expect(goal).toBeLessThan(12);
    await userEvent.keyboard("{PageUp}");
    expect(focusedId()).toBe(`post-${goal}`);
    await nearSettled(() => inView(scroller, messages[goal]!).top, 8);
    goal = expectUp(goal);
    await userEvent.keyboard("{PageUp}");
    expect(focusedId()).toBe(`post-${goal}`);

    await userEvent.keyboard("{Home}");
    expect(focusedId()).toBe("post-0");
    await nearSettled(() => inView(scroller, messages[0]!).top, 8);
    await userEvent.keyboard("{ArrowUp}");
    expect(focusedId()).toBe("post-0");

    // Page Down: the farthest message that starts within a list's height below, brought in at the bottom.
    const start = messages[0]!.getBoundingClientRect().top;
    const down = messages.findLastIndex((message, index) => index > 0 && message.getBoundingClientRect().top - start <= scroller.clientHeight);
    expect(down).toBeGreaterThan(1);
    await userEvent.keyboard("{PageDown}");
    expect(focusedId()).toBe(`post-${down}`);
    await nearSettled(() => inView(scroller, messages[down]!).bottom, 8);

    await userEvent.keyboard("{End}");
    expect(focusedId()).toBe("post-13");
    await nearSettled(() => inView(scroller, messages[13]!).bottom, 8);
  });

  it("keeps the newest message in place after End and the jump pill's scroll-end clearance", async () => {
    const { scroller } = await render(<Channel>{posts(14)}</Channel>);
    const messages = [...scroller.querySelectorAll<HTMLElement>("article")];
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("{Home}");
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
    await expect.poll(() => scroller.querySelector("[data-ouro-message-list-jump-room]")).not.toBeNull();
    await userEvent.keyboard("{End}");
    expect(focusedId()).toBe("post-13");
    delete scroller.dataset.ouroMessageListJumpGuard;
    scroller.dispatchEvent(new Event("scrollend"));
    await expect.poll(() => scroller.dataset.ouroMessageListJumpGuard).toBeDefined();
    await settle(scroller);
    near(inView(scroller, messages[13]!).bottom, 8);
    expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    await wheel(scroller, -300);
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
    expect(scroller.querySelector("[data-ouro-message-list-jump-room]")).toBeNull();
  });

  it("keeps the jump pill while a key moves to an older message", async () => {
    const { scroller } = await render(<Channel height={200}>{posts(6)}</Channel>);
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("{Home}");
    await expect.poll(() => scroller.querySelector("[data-ouro-message-list-jump-room]")).not.toBeNull();
    await userEvent.keyboard("{ArrowDown}");
    expect(focusedId()).toBe("post-1");
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
    expect(scroller.querySelector("[data-ouro-message-list-jump-room]")).not.toBeNull();
  });

  it("removes the jump pill in the same commit when End reaches the newest message", async () => {
    await render(<Channel height={200}>{posts(6)}</Channel>);
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("{Home}");
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
    const current = document.activeElement!;
    await act(() => {
      flushSync(() => current.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true })));
      expect(focusedId()).toBe("post-5");
      expect(page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    });
  });

  it.each(["ArrowDown", "PageDown"])("dismisses the jump pill when %s reaches the fully visible newest message", async (key) => {
    const { scroller } = await render(<Channel height={200}>{posts(6)}</Channel>);
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("{Home}");
    await expect.poll(() => scroller.querySelector("[data-ouro-message-list-jump-room]")).not.toBeNull();
    for (let step = 0; step < 6 && focusedId() !== "post-5"; step++) await userEvent.keyboard(`{${key}}`);
    expect(focusedId()).toBe("post-5");
    await expect.poll(() => page.getByRole("button", { name: "Jump to latest" }).query()).toBeNull();
    expect(inView(scroller, scroller.querySelector("#post-5")!).bottom).toBeGreaterThanOrEqual(0);
  });

  it.each([
    { height: 152, covered: 0, keepsJump: false, position: "meets" },
    { height: 160, covered: 8, keepsJump: true, position: "extends under" },
  ])("updates the jump pill immediately when the newest message $position the floating foot", async ({ height, covered, keepsJump }) => {
    const { scroller } = await render(
      <div style={{ display: "grid", gridTemplateRows: "32px 200px" }}>
        <button type="button">Before</button>
        <MessageList label="Channel" style={{ height: 200 }} foot={<div style={{ height: 40 }}>Draft</div>}>
          <Message role="user" name="Ana" id="older" style={{ height: 300 }}>
            An older message
          </Message>
          <Message role="assistant" name="Grace" id="foot-edge" style={{ height }}>
            The newest message
          </Message>
        </MessageList>
      </div>,
    );
    await expect.poll(() => getComputedStyle(scroller).scrollPaddingBottom).toBe("40px");
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("{Home}");
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
    await settle(scroller);
    const current = document.activeElement!;
    await act(() => {
      flushSync(() => current.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true })));
      expect(focusedId()).toBe("foot-edge");
      const bottom = scroller.querySelector("#foot-edge")!.getBoundingClientRect().bottom;
      expect(bottom - (scroller.getBoundingClientRect().bottom - 40)).toBe(covered);
      expect(page.getByRole("button", { name: "Jump to latest" }).query() !== null).toBe(keepsJump);
    });
  });

  it("keeps the jump pill when End reaches a newest message too tall to show in full", async () => {
    const { scroller } = await render(
      <Channel height={200}>
        {posts(6)}
        <Message role="assistant" name="Grace" id="longest">
          {"A long post that runs on. ".repeat(120)}
        </Message>
      </Channel>,
    );
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("{Home}");
    await expect.poll(() => scroller.querySelector("[data-ouro-message-list-jump-room]")).not.toBeNull();
    await userEvent.keyboard("{End}");
    expect(focusedId()).toBe("longest");
    expect(inView(scroller, scroller.querySelector("#longest")!).bottom).toBeLessThan(0);
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
  });

  it("moves a page at a time to the next message when the next starts more than a list's height away", async () => {
    const tall = (index: number) => (
      <Message key={index} role="assistant" name="Grace" id={`post-${index}`}>
        Post {index}: {"a long note ".repeat(index === 1 ? 90 : 4)}
      </Message>
    );
    const { scroller } = await render(<Channel height={200}>{[0, 1, 2].map(tall)}</Channel>);
    const messages = [...scroller.querySelectorAll<HTMLElement>("article")];
    expect(messages[1]!.getBoundingClientRect().height).toBeGreaterThan(400);
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("{Home}");
    expect(focusedId()).toBe("post-0");
    await userEvent.keyboard("{PageDown}");
    expect(focusedId()).toBe("post-1");
    // Taller than the list, it is brought in at its top, then paged through to its end.
    near(inView(scroller, messages[1]!).top, 8);
    for (let press = 0; press < 10 && focusedId() === "post-1"; press++) await userEvent.keyboard("{PageDown}");
    expect(focusedId()).toBe("post-2");
    await userEvent.keyboard("{PageUp}");
    expect(focusedId()).toBe("post-1");
  });

  it.each([
    ["Tab", false, "Link 0"],
    ["Shift+Tab", true, "Link 1"],
  ])("lands where the browser puts focus with %s when the current message cannot take it", async (_key, shift, landing) => {
    const list = (hide: boolean) => (
      <Channel>
        {posts(2, (index) => <a href={`#link-${index}`}>Link {index}</a>)}
        <Message role="user" name="Ana" id="hidden" style={hide ? { display: "none" } : undefined}>
          <a href="#hidden-link">Hidden link</a>
        </Message>
      </Channel>
    );
    const { rerender } = await render(list(false));
    expect(document.getElementById("hidden")!.getAttribute("tabindex")).toBe("0");
    await rerender(list(true));
    button(shift ? "After" : "Before").focus();
    await pressTab({ shift });
    expect(document.activeElement!.textContent).toBe(landing);
  });

  it("scrolls through a message taller than the list, a line or a page at a time, before moving on", async () => {
    const { scroller } = await render(
      <Channel height={240}>
        <Message role="assistant" name="Grace" id="long">
          {"A long post that runs on. ".repeat(120)}
        </Message>
        <Message role="user" name="Ana" id="short">
          Thanks
        </Message>
      </Channel>,
    );
    const long = scroller.querySelector<HTMLElement>("#long")!;
    button("Before").focus();
    await pressTab();
    expect(focusedId()).toBe("short");
    await userEvent.keyboard("{ArrowUp}");
    expect(focusedId()).toBe("long");
    near(inView(scroller, long).top, 8);
    let top = scroller.scrollTop;
    await userEvent.keyboard("{ArrowDown}");
    expect(focusedId()).toBe("long");
    near(scroller.scrollTop - top, 40);
    top = scroller.scrollTop;
    await userEvent.keyboard("{PageDown}");
    near(scroller.scrollTop - top, 240 - 40);
    top = scroller.scrollTop;
    await userEvent.keyboard("{PageUp}");
    near(top - scroller.scrollTop, 240 - 40);
    // Short of the edge it scrolls only the rest of the way.
    await userEvent.keyboard("{ArrowUp}");
    near(inView(scroller, long).top, 8);
    await userEvent.keyboard("{ArrowUp}");
    expect(focusedId()).toBe("long");
    near(inView(scroller, long).top, 8);
    // Scrolled to its end, the next press moves on.
    await userEvent.keyboard("{End}");
    expect(focusedId()).toBe("short");
    await act(async () => void (scroller.scrollTop = scroller.scrollHeight));
    await userEvent.keyboard("{ArrowUp}");
    await act(async () => void (scroller.scrollTop = scroller.scrollHeight));
    expect(inView(scroller, long).bottom).toBeGreaterThan(8);
    await userEvent.keyboard("{ArrowDown}");
    expect(focusedId()).toBe("short");
  });

  it("scrolls a message taller than the list to its end, with room for its ring, before the down arrow moves on", async () => {
    const { scroller } = await render(
      <Channel height={240}>
        <Message role="assistant" name="Grace" id="long">
          {"A long post that runs on. ".repeat(60)}
        </Message>
        <Message role="user" name="Ana" id="short">
          Thanks
        </Message>
      </Channel>,
    );
    const long = document.getElementById("long")!;
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("{ArrowUp}");
    let bottom = inView(scroller, long).bottom;
    for (let press = 0; press < 40 && focusedId() === "long"; press++) {
      bottom = inView(scroller, long).bottom;
      await userEvent.keyboard("{ArrowDown}");
    }
    expect(focusedId()).toBe("short");
    near(bottom, 8);
  });

  it("goes into the focused message's toolbar with the right arrow, else its first control, and the left arrow right to left", async () => {
    const thread = (
      <>
        <Message role="assistant" name="Grace" id="toolbar">
          With a toolbar <a href="#a">Link A</a>
          <span role="toolbar" aria-label="Message actions">
            <button type="button">Like</button>
          </span>
        </Message>
        <Message role="assistant" name="Grace" id="link">
          With a link <a href="#b">Link B</a>
        </Message>
        <Message role="user" name="Ana" id="plain">
          Plain
        </Message>
      </>
    );
    await render(
      <>
        <Channel>{thread}</Channel>
        <div dir="rtl">
          <MessageList label="Right to left" style={{ height: 300 }}>
            <Message role="assistant" name="Grace" id="rtl">
              <a href="#c">Link C</a>
            </Message>
          </MessageList>
        </div>
      </>,
    );
    button("Before").focus();
    await pressTab();
    expect(focusedId()).toBe("plain");
    await userEvent.keyboard("{ArrowRight}");
    expect(focusedId()).toBe("plain");
    await userEvent.keyboard("{ArrowUp}{ArrowRight}");
    expect(document.activeElement!.textContent).toBe("Link B");
    // A key in a control inside a message is the control's: the up arrow does not move from a link.
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement!.textContent).toBe("Link B");
    await pressTab({ shift: true });
    expect(focusedId()).toBe("link");
    await userEvent.keyboard("{ArrowUp}{ArrowRight}");
    expect(document.activeElement!.textContent).toBe("Like");

    const rtl = document.getElementById("rtl")!;
    await act(async () => rtl.focus());
    await userEvent.keyboard("{ArrowRight}");
    expect(focusedId()).toBe("rtl");
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement!.textContent).toBe("Link C");
  });

  it("hands the app a key pressed on the focused message, and not one pressed in a control inside it", async () => {
    const keys: string[] = [];
    const onMessageKeyDown = vi.fn((message: HTMLElement, event: React.KeyboardEvent<HTMLElement>) => {
      keys.push(`${message.id} ${event.key}`);
      if (event.key === "ArrowUp") event.preventDefault();
    });
    await render(<Channel onMessageKeyDown={onMessageKeyDown}>{posts(3, (index) => <a href={`#link-${index}`}>Link {index}</a>)}</Channel>);
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("1");
    // The app took the up arrow, so the list does not move.
    await userEvent.keyboard("{ArrowUp}");
    expect(focusedId()).toBe("post-2");
    await userEvent.keyboard("{ArrowRight}2");
    expect(keys).toEqual(["post-2 1", "post-2 ArrowUp", "post-2 ArrowRight"]);
  });

  it.each(["Alt", "Control", "Meta", "Shift"])("leaves the down arrow with %s to the browser and the app", async (modifier) => {
    // Elsewhere than a Mac, where ⌘ and ⌥ with an arrow are its missing Home, End and Page keys.
    vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
    if ("userAgentData" in navigator) vi.spyOn(navigator as Navigator & { userAgentData: { platform: string } }, "userAgentData", "get").mockReturnValue({ platform: "Windows" } as never);
    const { scroller } = await render(<Channel>{posts(3)}</Channel>);
    const first = scroller.querySelector<HTMLElement>("article")!;
    await act(async () => first.setAttribute("tabindex", "0"));
    await act(async () => first.focus());
    await userEvent.keyboard(`{${modifier}>}{ArrowDown}{/${modifier}}`);
    expect(focusedId()).toBe("post-0");
  });

  it("leaves a key a control inside a message already handled, Tab included", async () => {
    const hold = (event: React.KeyboardEvent) => event.preventDefault();
    await render(
      <Channel>
        {posts(2)}
        <Message role="user" name="Ana" id="editing">
          <button type="button" onKeyDown={hold}>
            Hold
          </button>
        </Message>
      </Channel>,
    );
    button("Before").focus();
    await pressTab();
    await pressTab();
    expect(document.activeElement).toBe(button("Hold"));
    await pressTab();
    expect(document.activeElement).toBe(button("Hold"));
  });

  it("reaches a control between messages in the Tab order, and passes over the other messages' controls", async () => {
    const { scroller } = await render(
      <Channel>
        {posts(4, (index) => <a href={`#link-${index}`}>Link {index}</a>)}
        <a href="#older">Older replies</a>
        {[0, 1].map((index) => (
          <Message key={`late-${index}`} role="user" name="Ana" id={`late-${index}`}>
            Late {index}
          </Message>
        ))}
      </Channel>,
    );
    expect(scroller.querySelectorAll("article")).toHaveLength(6);
    // Arriving lands on the first stop: the control between the messages, before the newest message.
    button("Before").focus();
    await pressTab();
    expect(document.activeElement!.textContent).toBe("Older replies");
    await pressTab();
    expect(focusedId()).toBe("late-1");
    // From a message above that control, Tab passes over the next message's link to reach it.
    await userEvent.keyboard("{Home}{ArrowDown}{ArrowDown}{ArrowDown}");
    expect(focusedId()).toBe("post-3");
    await userEvent.keyboard("{ArrowUp}");
    await pressTab();
    expect(document.activeElement!.textContent).toBe("Link 2");
    await pressTab();
    expect(document.activeElement!.textContent).toBe("Older replies");
    await pressTab({ shift: true });
    expect(document.activeElement!.textContent).toBe("Link 2");
  });

  it("keeps focus where it is when a message arrives, and the Tab stop on the message focused last while it shows", async () => {
    const { scroller, rerender } = await render(<Channel>{posts(12)}</Channel>);
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(focusedId()).toBe("post-9");
    await rerender(<Channel>{posts(13)}</Channel>);
    expect(focusedId()).toBe("post-9");
    expect(document.getElementById("post-9")!.getAttribute("tabindex")).toBe("0");
    await pressTab();
    expect(document.activeElement).toBe(button("After"));
    await new Promise((resolve) => setTimeout(resolve));
    await pressTab({ shift: true });
    expect(focusedId()).toBe("post-9");
    // Scrolled away while it has focus, it keeps the Tab stop.
    await wheel(scroller, -2000);
    expect(document.getElementById("post-9")!.getAttribute("tabindex")).toBe("0");
    await wheel(scroller, 2000);

    // Once it is out of view, arriving lands on the newest message in view instead, without scrolling.
    await pressTab();
    await wheel(scroller, -2000);
    const shown = [...scroller.querySelectorAll<HTMLElement>("article")].filter((message) => inView(scroller, message).top >= 0 && inView(scroller, message).bottom >= 0);
    const top = scroller.scrollTop;
    // Scrolled back, "Jump to latest" sits between the list and the next control.
    await expect.element(page.getByRole("button", { name: "Jump to latest" })).toBeVisible();
    button("Jump to latest").focus();
    await pressTab({ shift: true });
    expect(document.activeElement).toBe(shown.at(-1));
    expect(scroller.scrollTop).toBe(top);
  });

  it("puts the Tab stop on the message that shows, when none shows whole, and on the newest when none shows", async () => {
    const { scroller } = await render(
      <>
        <Channel height={200}>
          <Message role="assistant" name="Grace" id="long">
            {"A long post that runs on. ".repeat(120)}
          </Message>
          <Message role="user" name="Ana" id="short">
            Thanks
          </Message>
        </Channel>
        <div hidden>
          <MessageList label="Closed" style={{ height: 200 }}>
            {posts(3)}
          </MessageList>
        </div>
      </>,
    );
    await wheel(scroller, -400);
    await expect.poll(() => document.getElementById("long")!.getAttribute("tabindex")).toBe("0");
    expect(document.getElementById("short")!.getAttribute("tabindex")).toBe("-1");
    expect(document.getElementById("post-2")!.getAttribute("tabindex")).toBe("0");
  });

  it("moves focus to the message now in the place of a focused message that goes, and leaves a control that goes from a message to the app", async () => {
    const extra = (index: number) => (index === 1 ? <button type="button">Save</button> : null);
    const { rerender } = await render(<Channel>{posts(4, extra)}</Channel>);
    const without = (gone: number[], save = true) => (
      <Channel>{posts(4, save ? extra : () => null).filter((_, index) => !gone.includes(index))}</Channel>
    );
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("{ArrowUp}");
    expect(focusedId()).toBe("post-2");
    await rerender(without([2]));
    await expect.poll(focusedId).toBe("post-3");

    await userEvent.keyboard("{ArrowUp}{ArrowRight}");
    expect(document.activeElement).toBe(button("Save"));
    await rerender(without([2], false));
    await new Promise((resolve) => setTimeout(resolve));
    expect(document.activeElement).toBe(document.body);
    await act(async () => document.getElementById("post-1")!.focus());

    await rerender(without([0, 1, 2, 3]));
    expect(document.activeElement).toBe(document.body);
  });

  it("moves focus to the one message now in a focused message's place, not past it", async () => {
    const { rerender } = await render(<Channel>{posts(6)}</Channel>);
    await act(async () => document.getElementById("post-2")!.focus());
    await rerender(<Channel>{posts(6).filter((_, index) => index !== 2)}</Channel>);
    await expect.poll(focusedId).toBe("post-3");
  });

  it("moves focus to the message before when the focused newest message goes", async () => {
    const { rerender } = await render(<Channel>{posts(3)}</Channel>);
    button("Before").focus();
    await pressTab();
    expect(focusedId()).toBe("post-2");
    await rerender(<Channel>{posts(2)}</Channel>);
    await expect.poll(focusedId).toBe("post-1");
  });

  it("passes over a disabled, inert or hidden control in the current message", async () => {
    const extra = (index: number) =>
      index === 1 ? (
        <>
          <a href="#link-1">Link 1</a>
          <button type="button" disabled>
            Disabled
          </button>
          <span inert>
            <button type="button">Inert</button>
          </span>
          <button type="button" style={{ visibility: "hidden" }}>
            Hidden
          </button>
        </>
      ) : (
        <a href={`#link-${index}`}>Link {index}</a>
      );
    await render(<Channel>{posts(3, extra)}</Channel>);
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("{ArrowUp}{ArrowRight}");
    expect(document.activeElement!.textContent).toBe("Link 1");
    await pressTab();
    expect(document.activeElement).toBe(button("After"));
  });

  it("lets a click or code put focus in any message after a Tab press, and makes that message the Tab stop", async () => {
    const { scroller } = await render(<Channel>{posts(3, (index) => <a href={`#link-${index}`}>Link {index}</a>)}</Channel>);
    button("Before").focus();
    await pressTab();
    button("After").focus();
    await new Promise((resolve) => setTimeout(resolve));
    const first = scroller.querySelector<HTMLElement>('a[href="#link-0"]')!;
    await act(async () => first.focus());
    expect(document.activeElement).toBe(first);
    expect(focusedId()).toBe("");
    expect(document.getElementById("post-0")!.getAttribute("tabindex")).toBe("0");
    expect(document.getElementById("post-2")!.getAttribute("tabindex")).toBe("-1");
  });

  it("leaves keys pressed in a message's portal to the portal", async () => {
    function Popup() {
      return createPortal(
        <span>
          <button type="button">First in popup</button>
          <button type="button">Second in popup</button>
        </span>,
        document.body,
      );
    }
    await render(
      <Channel>
        {posts(2)}
        <Message role="user" name="Ana" id="with-popup">
          A popup
          <Popup />
        </Message>
      </Channel>,
    );
    button("First in popup").focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(button("First in popup"));
    await pressTab();
    expect(document.activeElement).toBe(button("Second in popup"));
  });

  it("finds a new Tab stop when the current message goes while the list sits partly above the page's top", async () => {
    const { scroller, rerender } = await render(
      <>
        <div style={{ height: 1500 }} />
        <Channel>{posts(6)}</Channel>
        <div style={{ height: 1500 }} />
      </>,
    );
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("{ArrowUp}");
    expect(focusedId()).toBe("post-4");
    await pressTab();
    expect(document.activeElement).toBe(button("After"));
    await new Promise((resolve) => setTimeout(resolve));
    window.scrollTo(0, window.scrollY + scroller.getBoundingClientRect().top + 100);
    expect(scroller.getBoundingClientRect().top).toBeLessThan(0);
    await rerender(
      <>
        <div style={{ height: 1500 }} />
        <Channel>{posts(6).filter((_, index) => index !== 4)}</Channel>
        <div style={{ height: 1500 }} />
      </>,
    );
    expect(scroller.querySelectorAll('article[tabindex="0"]')).toHaveLength(1);
    window.scrollTo(0, 0);
  });

  it("leaves focus where it went when a message goes after focus left the list", async () => {
    const { rerender } = await render(<Channel>{posts(3)}</Channel>);
    button("Before").focus();
    await pressTab();
    await pressTab();
    expect(document.activeElement).toBe(button("After"));
    await new Promise((resolve) => setTimeout(resolve));
    await rerender(<Channel>{posts(2)}</Channel>);
    expect(document.activeElement).toBe(button("After"));
  });

  it("gives each message its place among them for screen readers, and keeps an app's own", async () => {
    const list = (count: number, bold = false) => (
      <MessageList label="Channel" style={{ height: 300 }}>
        <article data-ouro-message-list-item="" data-role="assistant" aria-posinset={40} aria-setsize={200}>
          <span data-ouro-message-author="">Grace</span>
          <p data-ouro-message-content="">Loaded earlier {bold ? <b>today</b> : null}</p>
        </article>
        <div data-ouro-message-list-item="" data-role="assistant" id="plain-item">
          <span data-ouro-message-author="">Grace</span>
          <div data-ouro-message-content="">
            A message quoting another:
            <Message role="user" name="Ana" id="quoted">
              Quoted
            </Message>
          </div>
        </div>
        {posts(count)}
      </MessageList>
    );
    const { scroller, rerender } = await render(list(2));
    const positions = () => [...scroller.querySelectorAll("[data-ouro-message-list-item], article")].map((item) => `${item.getAttribute("aria-posinset")}/${item.getAttribute("aria-setsize")}`);
    // The quoted message inside another is not one of the list's own.
    expect(positions()).toEqual(["40/200", "null/null", "null/null", "3/4", "4/4"]);
    expect(document.getElementById("quoted")!.hasAttribute("data-ouro-part")).toBe(false);
    // A message that arrives in the same change as an edit inside another is counted too.
    await rerender(list(3, true));
    expect(positions()).toEqual(["40/200", "null/null", "null/null", "3/5", "4/5", "5/5"]);
    // Once the list has followed the new message, the scroll puts the Tab stop on it, the newest in view; until then
    // the stop stays where it was. Read it after the scroll, so the result never depends on when the scroll event lands.
    await settle(scroller);
    expect(tabStops(scroller)).toEqual(["post-2"]);
    expect(document.getElementById("plain-item")!.getAttribute("data-ouro-part")).toBe("item");
    expect(document.getElementById("plain-item")!.getAttribute("data-ouro-control")).toBe("message-list");
    // The focus ring rounds on Ouro's Message only; an app's message keeps its corners.
    expect(getComputedStyle(document.getElementById("post-0")!).borderTopLeftRadius).not.toBe("0px");
    expect(getComputedStyle(document.getElementById("plain-item")!).borderTopLeftRadius).toBe("0px");
  });

  it("tracks a plain item's aria-posinset once it starts equal to the list's own count, instead of freezing it there as an app's override", async () => {
    // Its own aria-posinset starts equal to its place among the others, so the list recognizes it as its own
    // count, not an app's override, and keeps it in step when an earlier message shifts its place.
    const plain = (posinset: number) => (
      <article key="plain" id="matches-own-count" data-ouro-message-list-item="" data-role="assistant" aria-posinset={posinset}>
        <span data-ouro-message-author="">Grace</span>
        <p data-ouro-message-content="">A plain item</p>
      </article>
    );
    const { rerender } = await render(<Channel>{[...posts(2), plain(3)]}</Channel>);
    expect(document.getElementById("matches-own-count")!.getAttribute("aria-posinset")).toBe("3");
    expect(document.getElementById("matches-own-count")!.getAttribute("aria-setsize")).toBe("3");
    // An earlier message arrives, shifting every later message's place, this one included.
    await rerender(<Channel>{[...posts(3), plain(3)]}</Channel>);
    expect(document.getElementById("matches-own-count")!.getAttribute("aria-posinset")).toBe("4");
    expect(document.getElementById("matches-own-count")!.getAttribute("aria-setsize")).toBe("4");
  });

  it("counts a message that arrives inside a group already there, such as today's messages, and takes it out of the Tab order", async () => {
    const day = (count: number) => (
      <MessageList label="Channel" style={{ height: 300 }}>
        <section aria-label="Today">{posts(count)}</section>
      </MessageList>
    );
    const { rerender } = await render(day(2));
    await rerender(day(3));
    expect(document.getElementById("post-2")!.getAttribute("aria-posinset")).toBe("3");
    expect(document.getElementById("post-0")!.getAttribute("aria-setsize")).toBe("3");
    expect(document.getElementById("post-2")!.getAttribute("tabindex")).toBe("-1");
  });

  it("gives a Message its control, part, position and size in its own first render, so none is written again once it mounts", async () => {
    const { scroller, rerender } = await render(<Channel>{posts(10)}</Channel>);
    const seen = new Set<Element>();
    const mutated: Element[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "childList") {
          for (const node of record.addedNodes) {
            if (!(node instanceof Element)) continue;
            if (node.matches('[data-ouro="message"]')) seen.add(node);
            for (const message of node.querySelectorAll('[data-ouro="message"]')) seen.add(message);
          }
        } else if (record.type === "attributes" && record.target instanceof Element && seen.has(record.target)) {
          mutated.push(record.target);
        }
      }
    });
    observer.observe(scroller, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-ouro-control", "data-ouro-part", "aria-posinset", "aria-setsize"],
    });
    // The newest always draws, so appending one scrolls the list to it: a row mounted during a scroll, as the issue reports.
    await rerender(<Channel>{posts(11)}</Channel>);
    await settle(scroller);
    observer.disconnect();
    const added = document.getElementById("post-10")!;
    expect(seen.has(added)).toBe(true);
    expect(added.getAttribute("data-ouro-control")).toBe("message-list");
    expect(added.getAttribute("data-ouro-part")).toBe("item");
    expect(added.getAttribute("aria-posinset")).toBe("11");
    expect(added.getAttribute("aria-setsize")).toBe("11");
    // The newest just sent becomes the Tab stop; tabindex itself is excluded from the attributes watched above,
    // since the roving Tab stop moving to it is its own, separate concern.
    expect(added.getAttribute("tabindex")).toBe("0");
    // No sync after its own render wrote any of these again.
    expect(mutated).toEqual([]);
  });

  it("keeps a Message's own aria-posinset and aria-setsize in its first render, instead of the list's computed ones", async () => {
    const { host } = await render(
      <Channel>
        {posts(2)}
        <Message role="user" name="Ana" id="own-position" aria-posinset={40} aria-setsize={200}>
          Already placed
        </Message>
      </Channel>,
    );
    const own = host.querySelector<HTMLElement>("#own-position")!;
    expect(own.getAttribute("aria-posinset")).toBe("40");
    expect(own.getAttribute("aria-setsize")).toBe("200");
  });

  it("gives a Server-Component-passed Message its control and part too, in its own first render, when its type is a lazy reference and not Message itself", async () => {
    // A Next.js build sends a client Message this way: the element itself, but with `type` a lazy
    // reference to the component, never `Message` directly, so it cannot be told apart by `type === Message`.
    const lazyMessage = (id: string) =>
      createElement(
        { $$typeof: Symbol.for("react.lazy"), _payload: Message, _init: (payload: unknown) => payload } as unknown as ComponentType,
        { role: "user", name: "Ana", id } as object,
        "A lazy post",
      );
    const { scroller, rerender } = await render(<Channel>{lazyMessage("lazy-post-0")}</Channel>);
    const mutated: Element[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes" && record.target instanceof Element && record.target.id === "lazy-post-1") mutated.push(record.target);
      }
    });
    observer.observe(scroller, { subtree: true, attributes: true, attributeFilter: ["data-ouro-control", "data-ouro-part", "aria-posinset", "aria-setsize"] });
    await rerender(
      <Channel>
        {lazyMessage("lazy-post-0")}
        {lazyMessage("lazy-post-1")}
      </Channel>,
    );
    await settle(scroller);
    observer.disconnect();
    const added = document.getElementById("lazy-post-1")!;
    expect(added.getAttribute("data-ouro-control")).toBe("message-list");
    expect(added.getAttribute("data-ouro-part")).toBe("item");
    expect(added.getAttribute("aria-posinset")).toBe("2");
    expect(added.getAttribute("aria-setsize")).toBe("2");
    // No sync after its own render wrote any of these again.
    expect(mutated).toEqual([]);
  });

  it("does not take a lazy-typed child for a Message when its role prop is not a string, so the legacy sync gives it its place instead", async () => {
    // Same lazy wrapper as a Server-Component-passed Message, but with a role no Message ever has: nothing
    // tells it apart from any other lazy-typed element, so its own first render must not treat it as one.
    const lazyMessage = (id: string, role: unknown) =>
      createElement(
        { $$typeof: Symbol.for("react.lazy"), _payload: Message, _init: (payload: unknown) => payload } as unknown as ComponentType,
        { role, name: "Ana", id } as object,
        "A lazy child",
      );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { scroller, rerender } = await render(<Channel>{lazyMessage("lazy-role-0", "user")}</Channel>);
    const mutated: Element[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes" && record.target instanceof Element && record.target.id === "lazy-role-1") mutated.push(record.target);
      }
    });
    observer.observe(scroller, { subtree: true, attributes: true, attributeFilter: ["data-ouro-control", "data-ouro-part", "aria-posinset", "aria-setsize"] });
    await rerender(
      <Channel>
        {lazyMessage("lazy-role-0", "user")}
        {lazyMessage("lazy-role-1", 42)}
      </Channel>,
    );
    await settle(scroller);
    observer.disconnect();
    const added = document.getElementById("lazy-role-1")!;
    // It still ends up with the list's place and size, and Message's own control and part, but only because
    // the legacy sync caught it after mount: its own first render left it undetected and untouched.
    expect(added.getAttribute("data-ouro-control")).toBe("message-list");
    expect(added.getAttribute("data-ouro-part")).toBe("item");
    expect(added.getAttribute("aria-posinset")).toBe("2");
    expect(added.getAttribute("aria-setsize")).toBe("2");
    expect(mutated.length).toBeGreaterThan(0);
    warn.mockRestore();
  });

  it("keeps a list inside a message to its own messages", async () => {
    const { host } = await render(
      <Channel>
        <Message role="assistant" name="Grace" id="outer">
          A thread:
          <MessageList label="Replies" style={{ height: 120 }}>
            <Message role="user" name="Ana" id="inner">
              A reply
            </Message>
          </MessageList>
        </Message>
        <Message role="user" name="Ana" id="newest">
          Newest
        </Message>
      </Channel>,
    );
    const [outer, inner] = [host.querySelector<HTMLElement>("#outer")!, host.querySelector<HTMLElement>("#inner")!];
    expect(outer.getAttribute("aria-posinset")).toBe("1");
    expect(inner.getAttribute("aria-posinset")).toBe("1");
    expect(inner.getAttribute("aria-setsize")).toBe("1");
    await act(async () => inner.focus());
    await userEvent.keyboard("{ArrowDown}");
    expect(focusedId()).toBe("inner");
  });

  it("goes into a message's bar with the right arrow, opens the list's menu from its button, and puts focus back on the message", async () => {
    await render(
      <Channel>
        {posts(2)}
        <Message variant="chat" role="assistant" name="Mara Quill" id="with-menu" menu={[{ label: "Copy link", onClick: () => {} }]}>
          I have one.
        </Message>
      </Channel>,
    );
    const more = () => document.querySelector<HTMLElement>('#with-menu [data-ouro-part="menu"]');
    button("Before").focus();
    await pressTab();
    expect(focusedId()).toBe("with-menu");
    // The bar's code loads with the first message that has one, then keyboard focus shows it.
    await expect.poll(async () => (await userEvent.keyboard("{ArrowRight}"), document.activeElement !== null && document.activeElement === more())).toBe(true);
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("menuitem", { name: "Copy link" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => focusedId()).toBe("with-menu");
  });

  it("takes a focus guard's own tabindex out of the Tab order, as Base UI and Floating UI leave it at 0", async () => {
    const { host } = await render(<Chat items={history(2)} />);
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const guard = document.createElement("span");
    guard.setAttribute("data-base-ui-focus-guard", "");
    guard.tabIndex = 0;
    await act(async () => void content.appendChild(guard));
    await expect.poll(() => guard.getAttribute("tabindex")).toBe("-1");
  });

  it("passes over the focus guards around an open menu's button, so Tab never bounces back to the message", async () => {
    await render(
      <Channel>
        {posts(2)}
        <Message
          variant="post"
          role="assistant"
          name="Mara Quill"
          id="with-thread"
          menu={[{ label: "Copy link", onClick: () => {} }]}
          footer={
            <button type="button" aria-label="2 replies">
              2 replies
            </button>
          }
        >
          Settings mockups.
        </Message>
      </Channel>,
    );
    const message = document.getElementById("with-thread")!;
    const more = () => message.querySelector<HTMLElement>('[data-ouro-part="menu"]');
    await expect.poll(async () => (await userEvent.hover(message.querySelector("[data-ouro-message-content]")!), more())).not.toBeNull();
    await userEvent.click(more()!);
    await expect.element(page.getByRole("menuitem", { name: "Copy link" })).toBeVisible();
    // The menu takes focus on the frame after it opens. In WebKit, where the click left focus on the page, that frame can
    // come after the menu shows, and would take focus from the message back into the menu: let it pass first.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await act(async () => message.focus());
    expect(document.activeElement).toBe(message);
    // Before the fix, the guard ahead of the menu's button took this Tab, closed the menu and dropped focus to the page.
    const reached: string[] = [];
    for (let press = 0; press < 3; press++) {
      await pressTab();
      reached.push(document.activeElement!.getAttribute("aria-label") || document.activeElement!.id || document.activeElement!.textContent);
    }
    // Focus on the message closed the menu; Tab shows the list's bar on it and goes through it and the message's controls, then on.
    expect(reached.slice(0, 2).toSorted()).toEqual(["2 replies", "More actions"]);
    expect(reached[2]).toBe("After");
    await pressTab({ shift: true });
    expect(focusedId()).toBe("with-thread");
  });

  it("leaves Tab into a radio group in a message to the browser, which enters it at the checked radio", async () => {
    await render(
      <Channel>
        {posts(1)}
        <Message role="assistant" name="Grace" id="poll">
          Lunch?
          <label>
            <input type="radio" name="lunch" value="soup" /> Soup
          </label>
          <label>
            <input type="radio" name="lunch" value="salad" defaultChecked /> Salad
          </label>
        </Message>
      </Channel>,
    );
    button("Before").focus();
    await pressTab();
    expect(focusedId()).toBe("poll");
    await pressTab();
    expect((document.activeElement as HTMLInputElement).value).toBe("salad");
  });

  it("leaves focus where a component puts it after removing the focused control", async () => {
    function Swap() {
      const [swapped, setSwapped] = useState(false);
      return (
        <Message role="user" name="Ana" id="swap">
          {swapped ? (
            <button type="button" key="after">
              After the swap
            </button>
          ) : (
            <button
              type="button"
              key="before"
              onClick={() => {
                setSwapped(true);
                setTimeout(() => document.getElementById("elsewhere")!.focus());
              }}
            >
              Swap
            </button>
          )}
        </Message>
      );
    }
    await render(
      <>
        <Channel>
          {posts(2)}
          <Swap />
        </Channel>
        <input id="elsewhere" aria-label="Elsewhere" />
      </>,
    );
    await act(async () => button("Swap").focus());
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.activeElement!.id).toBe("elsewhere");
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(document.activeElement!.id).toBe("elsewhere");
  });

  it("leaves focus on the page when it left the list before the message it was on goes", async () => {
    const { rerender } = await render(<Channel>{posts(3)}</Channel>);
    button("Before").focus();
    await pressTab();
    expect(focusedId()).toBe("post-2");
    await act(async () => (document.activeElement as HTMLElement).blur());
    await new Promise((resolve) => setTimeout(resolve));
    await rerender(<Channel>{posts(2)}</Channel>);
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves focus where the app put it when a message goes as focus leaves it", async () => {
    function Thread() {
      const [sent, setSent] = useState(false);
      return (
        <>
          <Channel>
            {posts(2)}
            {sent ? null : (
              <Message role="user" name="Ana" id="draft">
                <button
                  type="button"
                  onClick={() => {
                    document.getElementById("composer")!.focus();
                    setSent(true);
                  }}
                >
                  Send
                </button>
              </Message>
            )}
          </Channel>
          <input id="composer" aria-label="Composer" />
        </>
      );
    }
    await render(<Thread />);
    button("Before").focus();
    await pressTab();
    await pressTab();
    expect(document.activeElement).toBe(button("Send"));
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.getElementById("draft")).toBeNull();
    expect(document.activeElement!.id).toBe("composer");
  });

  it("lands on a control after the newest message when Shift+Tab arrives, and brings a stop out of view into view on Tab", async () => {
    const { scroller } = await render(
      <Channel>
        {posts(1, () => <a href="#link-0">Link 0</a>)}
        <a href="#between">Between</a>
        {posts(9).slice(1)}
        <a href="#bottom">Bottom of the channel</a>
      </Channel>,
    );
    button("After").focus();
    await pressTab({ shift: true });
    expect(document.activeElement!.textContent).toBe("Bottom of the channel");
    await pressTab({ shift: true });
    expect(focusedId()).toBe("post-8");
    // On the way in the browser looks at the first message's link; the first stop is the link after
    // that message, out of view above, and arriving brings it in.
    button("Before").focus();
    await pressTab();
    expect(document.activeElement!.textContent).toBe("Between");
    near(inView(scroller, document.activeElement!).top, 8);
  });

  it("brings a control between messages into view when Tab passes over the other messages to reach it", async () => {
    const { scroller } = await render(
      <Channel>
        {posts(9, (index) => <a href={`#link-${index}`}>Link {index}</a>)}
        <a href="#more">More below</a>
        <Message role="user" name="Ana" id="newest">
          Newest
        </Message>
      </Channel>,
    );
    button("Before").focus();
    await pressTab();
    await pressTab();
    expect(focusedId()).toBe("newest");
    await userEvent.keyboard("{Home}");
    await pressTab();
    expect(document.activeElement!.textContent).toBe("Link 0");
    await pressTab();
    expect(document.activeElement!.textContent).toBe("More below");
    near(inView(scroller, document.activeElement!).bottom, 8);
  });

  it("keeps the list where it is as Shift+Tab leaves it from a message", async () => {
    const { scroller } = await render(<Channel>{posts(10)}</Channel>);
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    const top = scroller.scrollTop;
    await pressTab({ shift: true });
    expect(document.activeElement).toBe(button("Before"));
    expect(scroller.scrollTop).toBe(top);
    await pressTab();
    await pressTab();
    const jump = scroller.closest('[data-ouro="message-list"]')!.querySelector<HTMLElement>("[data-ouro-message-list-jump]");
    if (jump) {
      expect(document.activeElement).toBe(jump);
      expect(scroller.scrollTop).toBe(top);
      await pressTab();
    }
    expect(document.activeElement).toBe(button("After"));
    expect(scroller.scrollTop).toBe(top);
  });

  it("moves the Tab stop when the message focused last scrolls out of view above, and keeps it while it shows", async () => {
    const { scroller } = await render(<Channel>{posts(14)}</Channel>);
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(focusedId()).toBe("post-11");
    button("After").focus();
    await new Promise((resolve) => setTimeout(resolve));
    await wheel(scroller, -60);
    expect(document.getElementById("post-11")!.getAttribute("tabindex")).toBe("0");

    await act(async () => document.getElementById("post-11")!.focus());
    await userEvent.keyboard("{Home}{ArrowDown}{ArrowDown}");
    expect(focusedId()).toBe("post-2");
    button("After").focus();
    await new Promise((resolve) => setTimeout(resolve));
    await wheel(scroller, 3000);
    expect(inView(scroller, document.getElementById("post-2")!).top).toBeLessThan(0);
    await pressTab({ shift: true });
    expect(focusedId()).toBe("post-13");
  });

  it("puts the Tab stop on the newest message when none shows, in a list with no height", async () => {
    const { scroller } = await render(
      <MessageList label="Folded" style={{ height: 0 }}>
        {posts(3)}
      </MessageList>,
    );
    expect(scroller.clientHeight).toBe(0);
    expect(document.getElementById("post-2")!.getAttribute("tabindex")).toBe("0");
  });

  it("puts the Tab stop on the lower of two messages that each show in part", async () => {
    const { scroller } = await render(
      <Channel height={200}>
        <Message role="assistant" name="Grace" id="upper">
          {"An upper post. ".repeat(40)}
        </Message>
        <Message role="assistant" name="Grace" id="lower">
          {"A lower post. ".repeat(40)}
        </Message>
        <Message role="assistant" name="Grace" id="last">
          {"The last post. ".repeat(40)}
        </Message>
      </Channel>,
    );
    const upper = document.getElementById("upper")!;
    const lower = document.getElementById("lower")!;
    expect(upper.getBoundingClientRect().height).toBeGreaterThan(200);
    // Scroll so the upper post's end and the lower post's start share the view.
    await act(async () => void (scroller.scrollTop += inView(scroller, lower).top - 100));
    await settle(scroller);
    expect(inView(scroller, upper).top).toBeLessThan(0);
    expect(inView(scroller, lower).bottom).toBeLessThan(0);
    expect(lower.getAttribute("tabindex")).toBe("0");
  });

  it("brings a message in with room for its ring, at the top, the bottom, or the top for one about the list's height", async () => {
    const { scroller, rerender } = await render(<Channel height={300}>{posts(10)}</Channel>);
    const messages = () => [...scroller.querySelectorAll<HTMLElement>("article")];
    button("Before").focus();
    await pressTab();
    // A message whose top is just inside the margin at the top.
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    const above = messages()[6]!;
    await act(async () => void (scroller.scrollTop += inView(scroller, above).top - 4));
    await settle(scroller);
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(above);
    near(inView(scroller, above).top, 8);
    // A message whose bottom is just inside the margin at the bottom.
    const below = messages()[7]!;
    await act(async () => void (scroller.scrollTop += 4 - inView(scroller, below).bottom));
    await settle(scroller);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(below);
    near(inView(scroller, below).bottom, 8);

    // A message 8px shorter than the list, below the one in focus, comes in at its top.
    await rerender(
      <Channel height={300}>
        <Message role="user" name="Ana" id="short">
          Short
        </Message>
        <Message role="assistant" name="Grace" id="sized">
          <div style={{ height: 0 }} id="sizer" />
        </Message>
        {posts(4)}
      </Channel>,
    );
    const sized = document.getElementById("sized")!;
    const bare = sized.getBoundingClientRect().height;
    await act(async () => void (document.getElementById("sizer")!.style.height = `${scroller.clientHeight - 8 - bare}px`));
    near(sized.getBoundingClientRect().height, scroller.clientHeight - 8);
    // The list keeps the reader's place as the message grows, in a frame before the scroll to the top below.
    await settle(scroller);
    await act(async () => document.getElementById("short")!.focus());
    await act(async () => void (scroller.scrollTop = 0));
    await settle(scroller);
    expect(inView(scroller, sized).bottom).toBeLessThan(0);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(sized);
    near(inView(scroller, sized).top, 8);
  });

  it("leaves Space to scroll the list", async () => {
    const { scroller } = await render(<Channel>{posts(10)}</Channel>);
    button("Before").focus();
    await pressTab();
    await userEvent.keyboard("{Home}");
    const top = scroller.scrollTop;
    await userEvent.keyboard(" ");
    await expect.poll(() => scroller.scrollTop).toBeGreaterThan(top);
  });

  it("marks a Tab press a control keeps from bubbling, and lets another key put focus in any message", async () => {
    await render(
      <div>
        <button
          type="button"
          onKeyDown={(event) => {
            if (event.key === "Enter") document.querySelector<HTMLElement>('a[href="#link-0"]')!.focus();
            if (event.key === "Tab") event.stopPropagation();
          }}
        >
          Go to the first link
        </button>
        <MessageList label="Channel" style={{ height: 300 }}>
          {posts(3, (index) => <a href={`#link-${index}`}>Link {index}</a>)}
        </MessageList>
      </div>,
    );
    button("Go to the first link").focus();
    await pressTab();
    expect(focusedId()).toBe("post-2");
    button("Go to the first link").focus();
    await new Promise((resolve) => setTimeout(resolve));
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement!.textContent).toBe("Link 0");
  });

  it("is the Tab stop itself without messages, and hands focus to the first message that arrives", async () => {
    const notes = (message: boolean) => (
      <Channel>
        <p>{"A long note. ".repeat(300)}</p>
        <button type="button">Inside</button>
        {message ? (
          <Message role="assistant" name="Grace" id="first">
            Hello
          </Message>
        ) : null}
      </Channel>
    );
    const { scroller, rerender } = await render(notes(false));
    await expect.poll(() => scroller.getAttribute("tabindex")).toBe("0");
    // Shift+Tab arrives on its last control, as without the list.
    button("After").focus();
    await pressTab({ shift: true });
    expect(document.activeElement).toBe(button("Inside"));
    // Scrolled back, "Jump to latest" focuses the list itself.
    await wheel(scroller, -400);
    await userEvent.click(page.getByRole("button", { name: "Jump to latest" }));
    expect(document.activeElement).toBe(scroller);
    await rerender(notes(true));
    expect(scroller.hasAttribute("tabindex")).toBe(false);
    expect(focusedId()).toBe("first");
  });

  it("leaves focus where it is when the first message arrives while focus is elsewhere", async () => {
    const notes = (message: boolean) => (
      <Channel>
        <p>{"A long note. ".repeat(300)}</p>
        {message ? (
          <Message role="assistant" name="Grace" id="first">
            Hello
          </Message>
        ) : null}
      </Channel>
    );
    const { rerender } = await render(notes(false));
    button("After").focus();
    await rerender(notes(true));
    expect(document.activeElement).toBe(button("After"));
  });

  it("moves focus from a focused message replaced under a new key to its replacement, not to its old index, as older messages go in above", async () => {
    const recent = history(15, 100);
    const { scroller, rerender } = await render(<Chat items={recent} />);
    await settle(scroller);
    const newest = [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].at(-1)!;
    newest.focus();
    await settle(scroller);
    // In one commit: older messages in above, and the newest swapped for the server's copy, a new key with the same text.
    await rerender(<Chat items={[...history(10, 0), ...recent.slice(0, -1), { ...recent.at(-1)!, id: "sent" }]} />);
    await settle(scroller);
    const replacement = [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')].at(-1)!;
    expect(replacement).not.toBe(newest);
    expect(document.activeElement).toBe(replacement);
    expect(distanceFromBottom(scroller)).toBeLessThanOrEqual(2);
  });
});

describe("MessageList development messages", () => {
  it.each([
    ["autoScroll", { autoScroll: true }, "autoScroll is not a prop; the list follows new messages while the reader is at the bottom", '<MessageList label="Conversation">'],
    ["stickToBottom", { stickToBottom: true }, "stickToBottom is not a prop; the list follows new messages while the reader is at the bottom", '<MessageList label="Conversation">'],
    ["estimateSize", { estimateSize: () => 56 }, "estimateSize is not a prop; the usual height of a row the list has not measured is estimatedItemHeight", "<MessageList estimatedItemHeight={56}>"],
    ["itemHeight", { itemHeight: 56 }, "itemHeight is not a prop; the usual height of a row the list has not measured is estimatedItemHeight", "<MessageList estimatedItemHeight={56}>"],
    ["defaultItemHeight", { defaultItemHeight: 56 }, "defaultItemHeight is not a prop; the usual height of a row the list has not measured is estimatedItemHeight", "<MessageList estimatedItemHeight={56}>"],
    ["an estimatedItemHeight of 0", { estimatedItemHeight: 0 }, "estimatedItemHeight is 0, not a positive number of pixels, so the list estimates its rows itself", "<MessageList estimatedItemHeight={56}>"],
    ["an estimatedItemHeight of Infinity", { estimatedItemHeight: Infinity }, "estimatedItemHeight is Infinity, not a positive number of pixels, so the list estimates its rows itself", "<MessageList estimatedItemHeight={56}>"],
    ["loose text", { children: "Hi" }, "MessageList holds Messages", '<MessageList label="Conversation"><Message role="user" name="Ana">Hi</Message></MessageList>'],
  ])("warns for %s with the fix", async (_name, extra, problem, fix) => {
    const props = { label: "Conversation", children: <Message role="user" name="Ana">Hi</Message>, ...extra } as unknown as Parameters<typeof MessageList>[0];
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { list } = await render(<MessageList {...props} />);
    expect(warn).toHaveBeenCalledWith(`[ouro-ui] MessageList: ${problem}. Fix: ${fix}.`);
    expect(list.hasAttribute("autoScroll")).toBe(false);
  });

  it("warns when label is missing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const props = { children: null } as unknown as Parameters<typeof MessageList>[0];
    await render(<MessageList {...props} />);
    expect(warn).toHaveBeenCalledWith('[ouro-ui] MessageList: label is missing, so the conversation has no name. Fix: <MessageList label="Conversation">.');
  });

  it("checks the className", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await render(
      <MessageList label="Chat" className="bg-muted">
        {null}
      </MessageList>,
    );
    expect(warn).toHaveBeenCalledWith('[ouro-ui] MessageList: "bg-muted" sets appearance, and className is for layout only. Fix: <div className="bg-muted"><MessageList /></div>.');
  });
});

describe("MessageList through a long conversation", () => {
  /** The boxes read for one scroll event, on average over `steps` scrolls up of `by` px, each reported as the browser would. */
  function readsPerScroll(scroller: HTMLElement, steps = 10, by = 40): number {
    const measured = vi.spyOn(Element.prototype, "getBoundingClientRect");
    for (let step = 0; step < steps; step++) {
      scroller.scrollTop -= by;
      scroller.dispatchEvent(new Event("scroll"));
    }
    const reads = measured.mock.calls.length / steps;
    measured.mockRestore();
    return reads;
  }
  /** Into the middle of the conversation, away from the newest, as a reader scrolling up through it. */
  async function scrolledUp(scroller: HTMLElement) {
    scroller.scrollTop = scroller.scrollHeight / 2;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
  }
  const inView = (scroller: HTMLElement, element: Element) => {
    const box = element.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    return box.top >= view.top && box.bottom <= view.bottom;
  };

  it("reads as few boxes on a scroll through a thousand messages as through fifty, and keeps the Tab stop on a message in view", async () => {
    const reads: number[] = [];
    for (const count of [50, 1000]) {
      const { scroller } = await render(<Chat items={history(count)} />);
      await scrolledUp(scroller);
      reads.push(readsPerScroll(scroller));
      // The Tab stop follows the scroll: the last message the view shows whole.
      const messages = [...scroller.querySelectorAll('[data-ouro="message"]')];
      expect(scroller.querySelector('[data-ouro="message"][tabindex="0"]')).toBe(messages.findLast((message) => inView(scroller, message)));
      await act(async () => roots.pop()!.unmount());
    }
    // Halving finds the messages in view: twenty times the messages takes a handful more reads, not twenty times as many.
    expect(reads[1]! - reads[0]!).toBeLessThanOrEqual(12);
  });

  it("keeps the reader's place as older history loads above, reading as few boxes in a thousand messages as in fifty", async () => {
    const reads: number[] = [];
    for (const count of [50, 1000]) {
      const { scroller, rerender } = await render(<Chat items={history(count, 1000)} />);
      await scrolledUp(scroller);
      const before = firstVisible(scroller);
      const measured = vi.spyOn(Element.prototype, "getBoundingClientRect");
      await rerender(<Chat items={[...history(50, 950), ...history(count, 1000)]} />);
      await settle(scroller);
      reads.push(measured.mock.calls.length);
      measured.mockRestore();
      expect(Math.abs(before.message.getBoundingClientRect().top - before.top)).toBeLessThanOrEqual(1);
      await act(async () => roots.pop()!.unmount());
    }
    expect(reads[1]! - reads[0]!).toBeLessThanOrEqual(120);
  });

  // A hidden message (display: none) has an all-zero box, wherever it sits: the halving must not take its top of 0 for its place.
  const hiding = (items: Item[], hidden: number[]) => items.map((item, at) => (hidden.includes(at) ? { ...item, hidden: true } : item));
  /** The first message with a box whose top is in the list's view, and where that top is. */
  const firstShown = (scroller: HTMLElement) => {
    const view = scroller.getBoundingClientRect();
    const message = [...scroller.querySelectorAll('[data-ouro="message"]')].find((node) => node.getClientRects().length > 0 && node.getBoundingClientRect().top >= view.top)!;
    return { message, top: message.getBoundingClientRect().top };
  };

  it("keeps the reader's place as they scroll and older history loads, under a header, with a hidden message in view and one below it", async () => {
    // 200 messages: the first halving step lands on the 101st, hidden below the view, and the 63rd, in view, is hidden too.
    const items = hiding(history(200, 1000), [62, 100]);
    const { scroller, rerender } = await render(
      <div style={{ paddingTop: 120 }}>
        <Chat windowing={false} items={items} />
      </div>,
    );
    await settle(scroller);
    const messages = [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    scroller.scrollTop += messages[60]!.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    scroller.scrollTop -= 20;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const before = firstShown(scroller);
    await rerender(
      <div style={{ paddingTop: 120 }}>
        <Chat windowing={false} items={[...history(50, 950), ...items]} />
      </div>,
    );
    await settle(scroller);
    expect(Math.abs(before.message.getBoundingClientRect().top - before.top)).toBeLessThanOrEqual(1);
  });

  it("never puts the Tab stop on a hidden message, the newest or one in view, as the view shows the messages around it", async () => {
    const items = hiding(history(60), [30, 59]);
    const { scroller } = await render(
      <div style={{ paddingTop: 120 }}>
        <Chat windowing={false} items={items} />
      </div>,
    );
    const messages = [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')];
    const lastWhole = () => messages.findLast((message) => message.getClientRects().length > 0 && inView(scroller, message));
    // At the newest, the newest is hidden: the Tab stop is the last message the view shows whole.
    expect(scroller.querySelector('[data-ouro="message"][tabindex="0"]')).toBe(lastWhole());
    // Up to where the hidden 31st would sit in the view.
    scroller.scrollTop += messages[29]!.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.dispatchEvent(new Event("scroll"));
    expect(scroller.querySelector('[data-ouro="message"][tabindex="0"]')).toBe(lastWhole());
  });

  it("holds a message that fills the view by it and the few after it, not by every message to the newest", async () => {
    const items: Item[] = [...history(500), { id: "long", role: "assistant", text: "A long reply that runs on. ".repeat(200) }, ...history(500, 500)];
    const { scroller, rerender } = await render(<Chat windowing={false} items={items} />);
    const long = [...scroller.querySelectorAll<HTMLElement>('[data-ouro="message"]')][500]!;
    // Into the middle of the long reply, whose top is above the view and bottom below it.
    scroller.scrollTop += long.getBoundingClientRect().top - scroller.getBoundingClientRect().top + 300;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    expect(readsPerScroll(scroller, 5, 10)).toBeLessThanOrEqual(40);
    // A message above it grows, and the reader's place in the long reply stays.
    const top = long.getBoundingClientRect().top;
    await rerender(<Chat windowing={false} items={items.map((item, at) => (at === 499 ? { ...item, text: `${item.text} ${"more ".repeat(60)}` } : item))} />);
    await settle(scroller);
    expect(Math.abs(long.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  });
});

describe("MessageList when no message starts in view", () => {
  const long = (id: number | string): Item => ({ id, role: "assistant", text: "A long reply that runs on. ".repeat(80) });
  const grow = (items: Item[], id: number | string) => items.map((item) => (item.id === id ? { ...item, text: `${item.text} ${"more ".repeat(80)}` } : item));
  /**
   * Scrolls into `node` until its bottom is 150px below the view's: it fills the view, and the next message starts
   * within a view's height below, so the list holds it too.
   */
  const into = async (scroller: HTMLElement, node: Element) => {
    const box = node.getBoundingClientRect();
    scroller.scrollTop += box.bottom - scroller.getBoundingClientRect().bottom - 150;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
  };

  it("keeps the reader's place in the first message as it grows, when it fills the view", async () => {
    const items = [long("first"), ...history(5)];
    const { scroller, rerender } = await render(<Chat items={items} />);
    const first = scroller.querySelector('[data-ouro="message"]')!;
    await into(scroller, first);
    const top = first.getBoundingClientRect().top;
    await rerender(<Chat items={grow(items, "first")} />);
    await settle(scroller);
    expect(Math.abs(first.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  });

  it("keeps the reader's place in a message that fills the view as it grows, under a header, with a hidden message after it", async () => {
    const items = [...history(5), long("long"), { ...history(1, 5)[0]!, hidden: true }, ...history(5, 6)];
    const list = (shown: Item[]) => (
      <div style={{ paddingTop: 120 }}>
        <Chat items={shown} />
      </div>
    );
    const { scroller, rerender } = await render(list(items));
    const filler = [...scroller.querySelectorAll('[data-ouro="message"]')][5]!;
    await into(scroller, filler);
    const top = filler.getBoundingClientRect().top;
    await rerender(list(grow(items, "long")));
    await settle(scroller);
    expect(Math.abs(filler.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  });

  it("keeps what the reader sees in something of the app's own between messages, when a message above it grows", async () => {
    const list = (more: string) => (
      <MessageList label="Conversation" style={{ height: 300 }}>
        <Message role="user" name="Ana">
          {`Above the timeline.${more}`}
        </Message>
        <div data-timeline="" style={{ height: 1500 }} />
        <Message role="assistant" name="Ouro">
          Below the timeline.
        </Message>
        <Message role="assistant" name="Ouro">
          The newest.
        </Message>
      </MessageList>
    );
    const { scroller, rerender } = await render(list(""));
    const timeline = scroller.querySelector("[data-timeline]")!;
    await into(scroller, timeline);
    const top = timeline.getBoundingClientRect().top;
    await rerender(list(` ${"more ".repeat(80)}`));
    await settle(scroller);
    expect(Math.abs(timeline.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  });

  it("keeps the reader's place in a post that fills the view as it grows, past a reply inside it above the view", async () => {
    const list = (more: string) => (
      <MessageList label="Channel" style={{ height: 300 }}>
        <Message role="user" name="Ana">
          Morning.
        </Message>
        <article data-ouro-message-list-item="" data-role="user" data-post="">
          <p data-ouro-message-content="" style={{ margin: 0 }}>
            {"A post that runs on. ".repeat(20)}
          </p>
          <article data-ouro-message-list-item="" data-role="assistant">
            <span data-ouro-message-content="">A reply, near the top of the post.</span>
          </article>
          <p style={{ margin: 0 }}>{`${"The post runs on below its reply. ".repeat(80)}${more}`}</p>
        </article>
        <Message role="assistant" name="Ouro">
          Under the post.
        </Message>
        <Message role="assistant" name="Ouro">
          The newest.
        </Message>
      </MessageList>
    );
    const { scroller, rerender } = await render(list(""));
    const post = scroller.querySelector("[data-post]")!;
    const reply = post.querySelector("[data-ouro-message-list-item]")!;
    await into(scroller, post);
    expect(reply.getBoundingClientRect().bottom).toBeLessThan(scroller.getBoundingClientRect().top);
    const top = post.getBoundingClientRect().top;
    await rerender(list(` ${"more ".repeat(80)}`));
    await settle(scroller);
    expect(Math.abs(post.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  });

  it("keeps the next message where it was when the message that fills the view goes", async () => {
    const items = [...history(30), long("long"), ...history(20, 30)];
    const { scroller, rerender } = await render(<Chat windowing={false} items={items} />);
    const messages = [...scroller.querySelectorAll('[data-ouro="message"]')];
    await into(scroller, messages[30]!);
    const next = messages[31]!;
    const top = next.getBoundingClientRect().top;
    await rerender(<Chat windowing={false} items={items.filter((item) => item.id !== "long")} />);
    await settle(scroller);
    expect(Math.abs(next.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  });
});

describe("MessageList's place, to the pixel", () => {
  // A row with a fractional height, as text, pictures and zoom make them, and the content the list reads.
  const row = (id: number) => (
    <article key={id} data-ouro-message-list-item="" data-role="assistant">
      <span data-ouro-message-author="">Ouro</span>
      <p data-ouro-message-content="" style={{ margin: 0, height: "30.3px" }}>{`Post ${id}`}</p>
    </article>
  );
  const page = (from: number, count: number) => Array.from({ length: count }, (_, index) => row(from + index));

  it("keeps the reader's place to a pixel while older posts go in above a row at a time, where the scroll position is in whole pixels", async () => {
    const posts = page(1000, 80);
    const { scroller, rerender } = await render(<MessageList label="Channel" style={{ height: 300 }}>{posts}</MessageList>);
    scroller.scrollTop = scroller.scrollHeight / 2;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const reader = [...scroller.querySelectorAll<HTMLElement>("[data-ouro-message-list-item]")].find((post) => post.getBoundingClientRect().top >= scroller.getBoundingClientRect().top)!;
    const top = reader.getBoundingClientRect().top;
    // Forty rows, one per update, as an app draws an older page over later frames.
    for (let drawn = 1; drawn <= 40; drawn++) {
      await rerender(
        <MessageList label="Channel" style={{ height: 300 }}>
          {[...page(1000 - drawn, drawn), ...posts]}
        </MessageList>,
      );
    }
    await settle(scroller);
    expect(Math.abs(reader.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  });

  it("does not carry a move the browser took later, as smooth scrolling does, so the list does not overshoot", async () => {
    const posts = page(1000, 80);
    const { scroller, rerender } = await render(<MessageList label="Channel" style={{ height: 300 }}>{posts}</MessageList>);
    scroller.scrollTop = scroller.scrollHeight / 2;
    scroller.dispatchEvent(new Event("scroll"));
    await settle(scroller);
    const reader = [...scroller.querySelectorAll<HTMLElement>("[data-ouro-message-list-item]")].find((post) => post.getBoundingClientRect().top >= scroller.getBoundingClientRect().top)!;
    const top = reader.getBoundingClientRect().top;
    const own = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    // A write that reads back unchanged and lands a moment later, as an animated scroll does.
    Object.defineProperty(scroller, "scrollTop", {
      configurable: true,
      get: () => own.get!.call(scroller),
      set: (value: number) => {
        setTimeout(() => own.set!.call(scroller, value), 60);
      },
    });
    for (let drawn = 1; drawn <= 3; drawn++) {
      await rerender(
        <MessageList label="Channel" style={{ height: 300 }}>
          {[...page(1000 - drawn, drawn), ...posts]}
        </MessageList>,
      );
      await new Promise((resolve) => setTimeout(resolve, 120));
      scroller.dispatchEvent(new Event("scroll"));
    }
    delete (scroller as { scrollTop?: number }).scrollTop;
    await settle(scroller);
    expect(Math.abs(reader.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  });

  // What a correction the list's start stopped could not make is no debt: the next correction starts from the place the reader is at.
  // The scroll position it is at, from the height of the first post that goes.
  for (const [at, title] of [
    [() => 3, "well short of the move"],
    [(first: number) => first - 1, "a pixel short of the move"],
  ] as const) {
    it(`does not carry a move the start of the list stopped, ${title}, into the next correction`, async () => {
      const first = (
        <article key="first" data-ouro-message-list-item="" data-role="assistant">
          <p data-ouro-message-content="" style={{ margin: 0, height: 2 }}>First</p>
        </article>
      );
      const rest = page(1, 40);
      const list = (posts: ReactNode[]) => (
        <MessageList label="Channel" style={{ height: 300 }} windowing={false}>
          {posts}
        </MessageList>
      );
      const { scroller, rerender } = await render(list([first, ...rest]));
      const [before, reader] = scroller.querySelectorAll<HTMLElement>("[data-ouro-message-list-item]") as unknown as [HTMLElement, HTMLElement];
      // How far the reader's post moves up when the first goes.
      const moves = reader.getBoundingClientRect().top - before.getBoundingClientRect().top;
      scroller.scrollTop = at(moves);
      scroller.dispatchEvent(new Event("scroll"));
      await settle(scroller);
      // The first goes: the reader's post moves up by its height, and the scroll position can go up only by what it is at.
      await rerender(list(rest));
      await expect.poll(() => scroller.scrollTop).toBe(0);
      const top = reader.getBoundingClientRect().top;
      await rerender(list([first, ...rest]));
      await settle(scroller);
      // It comes back as the first does, so the reader's post is where it was, not short of it by what the first move missed.
      expect(Math.abs(reader.getBoundingClientRect().top - top)).toBeLessThan(0.5);
    });
  }
});

describe("MessageList jump pill hover", () => {
  it("fills a hovered Jump to latest pill with --ouro-jump-hover, and with the accent colour where the theme sets none", async () => {
    const { host, scroller } = await render(<Chat items={history(20)} />);
    await wheel(scroller, -400);
    const pill = page.getByRole("button", { name: "Jump to latest" });
    await expect.element(pill).toBeVisible();
    const element = pill.element() as HTMLElement;
    const probe = document.createElement("span");
    probe.style.backgroundColor = "var(--accent)";
    document.body.append(probe);
    try {
      const accent = getComputedStyle(probe).backgroundColor;
      await userEvent.hover(element);
      await expect.poll(() => element.matches(":hover")).toBe(true);
      await expect.poll(() => getComputedStyle(element).backgroundColor).toBe(accent);

      host.style.setProperty("--ouro-jump-hover", "rgb(12, 34, 56)");
      await expect.poll(() => getComputedStyle(element).backgroundColor).toBe("rgb(12, 34, 56)");
    } finally {
      probe.remove();
    }
  });
});
