import { createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, type MessageListActions } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

async function settle(scroller: HTMLElement) {
  let last = -1;
  await expect.poll(async () => {
    await frame();
    const same = scroller.scrollTop === last;
    last = scroller.scrollTop;
    return same;
  }).toBe(true);
}

async function open(hidden = false, initialAnchor?: string, count = 10) {
  const host = document.createElement("div");
  if (hidden) host.style.display = "none";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  const actions = createRef<MessageListActions>();
  roots.push(root);
  const render = (items: number) => (
    <MessageList label="Conversation" actionsRef={actions} initialAnchor={initialAnchor} springy={false} windowing={false} style={{ height: 400, width: 360 }}>
      {items === 0 && <div style={{ height: 1200 }} />}
      {Array.from({ length: items }, (_, id) => (
        <Message key={id} id={`write-${id}`} role="assistant" name="Ouro" style={{ height: 60, boxSizing: "border-box" }}>
          {`Message ${id}`}
        </Message>
      ))}
    </MessageList>
  );
  await act(async () => root.render(render(count)));
  const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
  await settle(scroller);
  const messages = [...host.querySelectorAll<HTMLElement>("[data-ouro=message]")];
  const update = async (items: number) => act(async () => root.render(render(items)));
  return { host, root, scroller, messages, actions, update };
}

type Write = "setter" | "scrollTo" | "scrollBy" | "native";
function scroll(scroller: HTMLElement, top: number, kind: Write) {
  if (kind === "native") Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!.set!.call(scroller, top);
  else if (kind === "setter") scroller.scrollTop = top;
  else if (kind === "scrollTo") scroller.scrollTo({ top, behavior: "instant" });
  else scroller.scrollBy({ top: top - scroller.scrollTop, behavior: "instant" });
}

function grow(message: HTMLElement) {
  message.style.height = "160px";
  message.append(document.createElement("span"));
}

function resize(message: HTMLElement) {
  message.style.height = "160px";
}

describe("MessageList scroll writes", () => {
  it.each(["scrollTo", "scrollBy"] as const)("lets code replace and restore %s on the scroller", async (name) => {
    const { scroller } = await open();
    const original = scroller[name];
    const replacement = () => {};
    scroller[name] = replacement;
    expect(scroller[name]).toBe(replacement);
    Object.defineProperty(scroller, name, { value: original, configurable: true });
    scroller[name] = original;
  });

  it.each(["setter", "scrollTo", "scrollBy", "native"] as const)("stays at the start when an earlier row grows before the %s scroll event", async (kind) => {
    const { scroller, messages } = await open();
    expect(scroller.scrollTop).toBeGreaterThan(0);
    expect(scroller.scrollTop).toBeLessThan(scroller.clientHeight);
    // One task: growth is observed before the browser delivers the asynchronous scroll event.
    await act(async () => {
      scroll(scroller, 0, kind);
      grow(messages[0]!);
    });
    await settle(scroller);
    expect(scroller.scrollTop).toBe(0);
    expect(messages[0]!.getBoundingClientRect().top).toBeGreaterThanOrEqual(scroller.getBoundingClientRect().top);
  });

  it.each(["setter", "scrollTo", "scrollBy"] as const)("refreshes the visible anchors when %s chooses a place before a row grows", async (kind) => {
    const { scroller, messages } = await open();
    const message = messages[2]!;
    const chosen = scroller.scrollTop + message.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 20;
    expect(chosen).toBeGreaterThan(0);
    expect(chosen).toBeLessThan(scroller.scrollTop);
    await act(async () => {
      scroll(scroller, chosen, kind);
      grow(message);
    });
    await settle(scroller);
    expect(scroller.scrollTop).toBe(chosen);
    expect(message.getBoundingClientRect().top - scroller.getBoundingClientRect().top).toBe(20);
  });

  it("does not retake anchors for a scroll that leaves the place unchanged", async () => {
    const { scroller, messages } = await open();
    await act(async () => { scroller.scrollTop = 100; });
    await settle(scroller);
    let reads = 0;
    for (const message of messages) {
      const rect = message.getBoundingClientRect.bind(message);
      message.getBoundingClientRect = () => {
        reads++;
        return rect();
      };
    }
    await act(async () => {
      const top = scroller.scrollTop;
      scroller.scrollTop = top;
      scroller.scrollTo({ top, behavior: "instant" });
      scroller.scrollBy({ top: 0, behavior: "instant" });
      expect(reads).toBe(0);
    });
  });

  it("does not retake anchors when the scroll event follows a synchronized write", async () => {
    const { host, scroller } = await open();
    await act(async () => { scroller.scrollTop = 100; });
    await settle(scroller);
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const queries = vi.spyOn(content, "querySelectorAll");
    await act(async () => {
      scroller.scrollTop = 150;
      queries.mockClear();
      scroller.dispatchEvent(new Event("scroll"));
      expect(queries).not.toHaveBeenCalledWith('[data-ouro="message"], [data-ouro-message-list-item]');
    });
    queries.mockRestore();
  });

  it("follows growth after code moves an initially anchored list to its end", async () => {
    const { scroller, messages } = await open(false, "write-3");
    expect(scroller.scrollTop).toBeLessThan(scroller.scrollHeight - scroller.clientHeight);
    let reads = 0;
    for (const message of messages) {
      const rect = message.getBoundingClientRect.bind(message);
      message.getBoundingClientRect = () => {
        reads++;
        return rect();
      };
    }
    await act(async () => {
      scroller.scrollTop = scroller.scrollHeight;
      expect(reads).toBe(0);
      grow(messages[0]!);
    });
    await settle(scroller);
    expect(scroller.scrollTop).toBe(scroller.scrollHeight - scroller.clientHeight);
  });

  it.each(["setter", "scrollTo", "scrollBy"] as const)("keeps the reader's place when %s returns to a held end before a message grows", async (kind) => {
    const { scroller, messages, actions } = await open();
    const top = scroller.scrollTop;
    expect(top).toBe(scroller.scrollHeight - scroller.clientHeight);
    const last = messages.at(-1)!;
    const before = last.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    await act(async () => {
      actions.current!.stay();
      // The browser's scroll has not yet dispatched its event when code returns to the held place.
      scroll(scroller, top - 30, "native");
      scroll(scroller, top, kind);
      grow(last);
    });
    await settle(scroller);
    expect(scroller.scrollTop).toBe(top);
    expect(last.getBoundingClientRect().top - scroller.getBoundingClientRect().top).toBe(before);
  });

  it("does not retake anchors inside its own correction, and still accepts a later code scroll", async () => {
    const { scroller, messages } = await open();
    await act(async () => { scroller.scrollTop = 100; });
    await settle(scroller);
    const property = Object.getOwnPropertyDescriptor(scroller, "scrollTop")!;
    let writing = false;
    let writes = 0;
    let readsDuringWrite = 0;
    for (const message of messages) {
      const rect = message.getBoundingClientRect.bind(message);
      message.getBoundingClientRect = () => {
        if (writing) readsDuringWrite++;
        return rect();
      };
    }
    Object.defineProperty(scroller, "scrollTop", {
      ...property,
      set(top: number) {
        writing = true;
        try {
          property.set!.call(scroller, top);
          writes++;
        } finally {
          writing = false;
        }
      },
    });
    await act(async () => { grow(messages[0]!); });
    await expect.poll(() => scroller.scrollTop).toBe(200);
    expect(writes).toBeGreaterThan(0);
    expect(readsDuringWrite).toBe(0);
    await act(async () => {
      scroller.scrollTop = 50;
      grow(messages[1]!);
    });
    await settle(scroller);
    expect(scroller.scrollTop).toBe(50);
  });

  it("accepts a code scroll when first shown after opening hidden", async () => {
    const { host, scroller, messages } = await open(true);
    await act(async () => {
      host.style.display = "";
      scroller.scrollTop = 100;
      grow(messages[0]!);
    });
    await settle(scroller);
    expect(scroller.scrollTop).toBe(200);
  });

  it("opens and follows new messages after a pre-open scroll write", async () => {
    const { scroller, update } = await open(false, undefined, 0);
    expect(scroller.scrollTop).toBeGreaterThan(500);
    await act(async () => { scroller.scrollTop = 500; });
    expect(scroller.scrollTop).toBe(500);
    await update(10);
    await settle(scroller);
    await update(11);
    await settle(scroller);
    expect(scroller.scrollTop).toBe(scroller.scrollHeight - scroller.clientHeight);
  });

  it("holds the reading row after a code scroll while the scroller is hidden", async () => {
    const { scroller, messages } = await open(false, "write-3");
    expect(scroller.scrollTop).toBeGreaterThan(0);
    scroller.style.display = "none";
    expect(scroller.getClientRects()).toHaveLength(0);
    await act(async () => { scroller.scrollTop = 0; });
    expect(scroller.scrollTop).toBe(0);
    scroller.style.display = "";
    await settle(scroller);
    const reading = messages[3]!;
    const view = scroller.getBoundingClientRect();
    const before = reading.getBoundingClientRect().top - view.top;
    grow(messages[0]!);
    await settle(scroller);
    expect(reading.getBoundingClientRect().top - scroller.getBoundingClientRect().top).toBe(before);
  });

  it("holds the reading row when geometry changes before the native scroll event", async () => {
    const { scroller, messages } = await open();
    await act(async () => { scroller.scrollTop = 100; });
    await settle(scroller);
    const reading = messages[2]!;
    const before = reading.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    const holdScroll = (event: Event) => event.stopImmediatePropagation();
    scroller.addEventListener("scroll", holdScroll, true);
    try {
      await act(async () => {
        scroll(scroller, 150, "native");
        resize(messages[0]!);
        // The size change queues resize observation, not a child-list mutation; deliver the queued scroll before that frame.
        await Promise.resolve();
        scroller.removeEventListener("scroll", holdScroll, true);
        scroller.dispatchEvent(new Event("scroll"));
        scroller.addEventListener("scroll", holdScroll, true);
      });
    } finally {
      scroller.removeEventListener("scroll", holdScroll, true);
    }
    await settle(scroller);
    expect(reading.getBoundingClientRect().top - scroller.getBoundingClientRect().top).toBe(before - 50);
  });

  it("holds the reading row at the start when a hidden first message appears above it", async () => {
    const { scroller, messages, actions } = await open();
    await act(async () => {
      scroller.scrollTop = 0;
      messages[0]!.style.display = "none";
    });
    await settle(scroller);
    expect(scroller.scrollTop).toBe(0);
    const reading = messages[1]!;
    const before = reading.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    await act(async () => {
      actions.current!.stay();
      messages[0]!.style.display = "";
    });
    await settle(scroller);
    expect(reading.getBoundingClientRect().top - scroller.getBoundingClientRect().top).toBe(before);
  });

  it("holds the first message when it remains an anchor at the start", async () => {
    const { host, scroller, messages } = await open();
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const first = messages[0]!;
    const spacer = document.createElement("div");
    spacer.style.height = "120px";
    const child = [...content.children].find((item) => item.contains(first))!;
    await act(async () => { content.insertBefore(spacer, child); });
    await settle(scroller);
    await act(async () => { scroller.scrollTop = 100; });
    await settle(scroller);
    expect(scroller.scrollTop).toBe(100);
    expect(first.getBoundingClientRect().top).toBeGreaterThan(scroller.getBoundingClientRect().top);
    expect(messages[1]!.getBoundingClientRect().top).toBeLessThan(scroller.getBoundingClientRect().bottom);
    let before = 0;
    await act(async () => {
      scroll(scroller, 0, "native");
      before = first.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      spacer.style.height = "220px";
    });
    await settle(scroller);
    expect(first.getBoundingClientRect().top - scroller.getBoundingClientRect().top).toBe(before);
    spacer.remove();
  });

  it("holds a bare child at the start when no messages remain", async () => {
    const { host, scroller, update } = await open();
    await update(0);
    await settle(scroller);
    await act(async () => { scroller.scrollTop = 100; });
    await settle(scroller);
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const reading = [...content.querySelectorAll<HTMLElement>("div")].find((item) => item.style.height === "1200px")!;
    const child = [...content.children].find((item) => item.contains(reading))!;
    const spacer = document.createElement("div");
    spacer.style.height = "100px";
    let before = 0;
    await act(async () => {
      scroll(scroller, 0, "native");
      before = reading.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      content.insertBefore(spacer, child);
    });
    await settle(scroller);
    expect(reading.getBoundingClientRect().top - scroller.getBoundingClientRect().top).toBe(before);
    spacer.remove();
  });

  it("cancels the pending held-place frame when unmounted", async () => {
    const { root, scroller, messages } = await open();
    const cancel = vi.spyOn(window, "cancelAnimationFrame");
    await act(async () => {
      scroll(scroller, 100, "native");
      resize(messages[0]!);
    });
    await frame();
    cancel.mockClear();
    roots.splice(roots.indexOf(root), 1);
    try {
      await act(async () => root.unmount());
      expect(cancel.mock.calls.some(([id]) => id !== 0)).toBe(true);
    } finally {
      cancel.mockRestore();
    }
  });

  it("cleans up listeners and disables stale scroll setters when unmounted", async () => {
    const scrollListeners: EventListenerOrEventListenerObject[] = [];
    const scrollEndListeners: EventListenerOrEventListenerObject[] = [];
    const inputListeners = new Map<string, EventListenerOrEventListenerObject>();
    const add = Element.prototype.addEventListener;
    const addSpy = vi.spyOn(Element.prototype, "addEventListener").mockImplementation(function (
      this: Element,
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions,
    ) {
      if (type === "scroll" && listener && this.matches?.("[data-ouro-message-list-scroller]")) scrollListeners.push(listener);
      if (type === "scrollend" && listener && this.matches?.("[data-ouro-message-list-scroller]")) scrollEndListeners.push(listener);
      if (["pointerdown", "keydown", "touchstart"].includes(type) && listener && typeof options === "object" && options.capture && options.passive && this.matches?.("[data-ouro-message-list-scroller]")) inputListeners.set(type, listener);
      return add.call(this, type, listener!, options);
    });
    const { host, root, scroller } = await open();
    addSpy.mockRestore();
    const layoutChecks = vi.spyOn(scroller, "getClientRects");
    await act(async () => { scroller.scrollTop = 100; });
    await settle(scroller);
    expect(layoutChecks).toHaveBeenCalled();
    layoutChecks.mockClear();
    const removeSpy = vi.spyOn(scroller, "removeEventListener");
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    const queries = vi.spyOn(content, "querySelectorAll");
    content.style.translate = "0 30px";
    const top = scroller.scrollTop;
    expect(scroller.scrollHeight - scroller.clientHeight).toBeGreaterThan(50);
    const retainedSetter = Object.getOwnPropertyDescriptor(scroller, "scrollTop")!.set!;
    expect(retainedSetter.name).toBe("setTop");
    expect(Object.hasOwn(scroller, "scrollTo")).toBe(true);
    expect(Object.hasOwn(scroller, "scrollBy")).toBe(true);
    roots.splice(roots.indexOf(root), 1);
    await act(async () => root.unmount());
    expect(Object.hasOwn(scroller, "scrollTo")).toBe(false);
    expect(Object.hasOwn(scroller, "scrollBy")).toBe(false);
    const removed = removeSpy.mock.calls.map(([type, listener]) => [type, listener]);
    for (const listener of scrollListeners) expect(removed).toContainEqual(["scroll", listener]);
    expect(scrollEndListeners.length).toBeGreaterThan(0);
    for (const listener of scrollEndListeners) expect(removed).toContainEqual(["scrollend", listener]);
    for (const type of ["pointerdown", "keydown", "touchstart"]) {
      const listener = inputListeners.get(type);
      expect(listener).toBeDefined();
      expect(removeSpy).toHaveBeenCalledWith(type, listener, { capture: true });
    }
    host.append(scroller);
    scroller.style.height = "400px";
    scroller.style.width = "360px";
    expect(getComputedStyle(content).translate).toBe("none");
    expect(scroller.scrollHeight - scroller.clientHeight).toBeGreaterThan(50);
    retainedSetter.call(scroller, top + 1);
    expect(layoutChecks).not.toHaveBeenCalled();
    expect(queries).not.toHaveBeenCalled();
    layoutChecks.mockRestore();
    queries.mockRestore();
    removeSpy.mockRestore();
  });
});
