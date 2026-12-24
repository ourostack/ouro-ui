import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Its own file, so no list has rendered in the page: only MessageList's own code can have asked for its bar layer's.
describe("MessageList's bar layer code", () => {
  it("is fetched as the list's own code loads, before any list renders, so a first list draws the layer on its first frame", async () => {
    expect(MessageList).toBeTypeOf("function");
    const fetched = () => performance.getEntriesByType("resource").some((entry) => /\/components\/ouro\/message\/message-parts\.tsx/.test(entry.name));
    await expect.poll(fetched).toBe(true);
  });

  it("defers the bar for a cold list without actions but mounts a warm list's portal before its first hover", async () => {
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    const parts = await import("@/registry/ouro/components/ouro/message/message-parts");
    const path = "./message-list.tsx?cold-portal";
    const copy = import(/* @vite-ignore */ path);
    const runner = Reflect.get(window, "__vitest_browser_runner__");
    let release!: (module: typeof parts) => void;
    const held = new Promise<typeof parts>((resolve) => { release = resolve; });
    const load = vi.spyOn(runner, "wrapDynamicImport").mockReturnValue(held);
    // React adds a wheel listener to the detached bar portal as soon as a list mounts it.
    const added = vi.spyOn(EventTarget.prototype, "addEventListener");
    const mountedBar = () => added.mock.contexts.some((target, index) =>
      added.mock.calls[index]![0] === "wheel" && target instanceof HTMLSpanElement && !target.isConnected,
    );
    try {
      const { MessageList: List }: typeof import("./message-list") = await copy;
      const list = (key: string) => (
        <List key={key} label="Chat" style={{ height: 240 }}>
          <Message role="assistant" name="Ana" variant="chat" time="9:00">Hello</Message>
        </List>
      );
      await act(async () => root.render(list("cold")));
      expect(load).toHaveBeenCalled();
      load.mockRestore();
      await act(async () => release(parts));
      const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaX: 40, bubbles: true }));
      expect(host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!.style.transform).not.toBe("");
      expect(mountedBar()).toBe(false);
      added.mockClear();
      flushSync(() => root.render(list("warm")));
      expect(mountedBar()).toBe(true);
    } finally {
      added.mockRestore();
      load.mockRestore();
      release(parts);
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it.each([false, true])("restores the shared bar and time slide after an interrupted load, actions initially %s", async (actions) => {
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    const copy = import(/* @vite-ignore */ `./message-list.tsx?retry=${actions}`);
    const runner = Reflect.get(window, "__vitest_browser_runner__");
    const load = vi.spyOn(runner, "wrapDynamicImport").mockRejectedValue(new TypeError("Importing a module script failed."));
    try {
      const { MessageList: List }: typeof import("./message-list") = await copy;
      const list = (menu: boolean) => (
        <List label="Chat" style={{ height: 240 }}>
          <Message role="assistant" name="Ana" variant="chat" time="9:00" menu={menu ? [{ label: "Copy", onClick: () => {} }] : undefined}>Hello</Message>
        </List>
      );
      await act(async () => root.render(list(actions)));
      expect(load).toHaveBeenCalled();
      load.mockRestore();
      await act(async () => root.render(list(true)));
      const row = host.querySelector<HTMLElement>("[data-ouro=message]")!;
      await expect.poll(() => {
        row.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
        return host.querySelector('[role="toolbar"]');
      }).not.toBeNull();
      const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
      scroller.dispatchEvent(new WheelEvent("wheel", { deltaX: 40, bubbles: true }));
      expect(host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!.style.transform).not.toBe("");
    } finally {
      load.mockRestore();
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
