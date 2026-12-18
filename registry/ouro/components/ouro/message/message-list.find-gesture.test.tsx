import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, type MessageListFind, type MessageListFindReport } from "@/registry/ouro/components/ouro/message/message-list";
import { scrollOwed } from "@/registry/ouro/lib/ouro/scroll-thumb";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const chunk = vi.hoisted(() => {
  const gate: { release: () => void; released: Promise<void> | undefined } = { release: () => {}, released: undefined };
  gate.released = new Promise<void>((resolve) => (gate.release = () => resolve()));
  return gate;
});
vi.mock("./message-list-parts", async (importOriginal) => {
  await chunk.released;
  return importOriginal();
});

const roots: Root[] = [];
const hosts: Element[] = [];
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
  vi.restoreAllMocks();
});

function mount() {
  const host = document.createElement("div");
  host.style.width = "480px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  return {
    root,
    host,
    scroller: () => host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!,
    content: () => host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!,
  };
}

function Chat({ find, onFindMatches }: { find?: MessageListFind; onFindMatches?: (report: MessageListFindReport) => void }) {
  return (
    <MessageList label="Chat" style={{ height: 240 }} find={find} onFindMatches={onFindMatches}>
      {Array.from({ length: 300 }, (_, index) => (
        <Message key={index} id={`m${index}`} variant="chat" role={index % 2 ? "user" : "assistant"} name={index % 2 ? "You" : "Ana"}>
          {index === 12 || index === 250 ? `Lunch at ${index}?` : index === 30 ? "Supper at 30?" : `Message ${index}`}
        </Message>
      ))}
    </MessageList>
  );
}

describe("MessageList find, when a reader gestures before the find layer arrives", () => {
  it("yields the initial jump to a reader gesture, keeps in-view messages mounted when the layer arrives, and resumes jumping on a new query or match", async () => {
    const added: { target: EventTarget; type: string; listener: unknown; options: unknown }[] = [];
    const removed: { target: EventTarget; type: string; listener: unknown }[] = [];
    const add = HTMLElement.prototype.addEventListener;
    const remove = HTMLElement.prototype.removeEventListener;
    vi.spyOn(HTMLElement.prototype, "addEventListener").mockImplementation(function (this: HTMLElement, type: string, listener: never, options?: never) {
      added.push({ target: this, type, listener, options });
      return add.call(this, type, listener, options);
    } as typeof add);
    vi.spyOn(HTMLElement.prototype, "removeEventListener").mockImplementation(function (this: HTMLElement, type: string, listener: never, options?: never) {
      removed.push({ target: this, type, listener });
      return remove.call(this, type, listener, options);
    } as typeof remove);

    try {
      const gestureTypes = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
      const cases = gestureTypes.map((type) => {
        const mounted = mount();
        const reports: MessageListFindReport[] = [];
        flushSync(() => mounted.root.render(<Chat find={{ query: "lunch", current: 0 }} onFindMatches={(report) => reports.push(report)} />));
        return { type, ...mounted, reports };
      });

      const first = cases[0]!;
      // Wait past the hold cap so the match the list opened on is showing while the find layer is still held.
      await expect.poll(() => cases.every((item) => getComputedStyle(item.content()).visibility === "visible" && item.host.querySelector("#m12") !== null)).toBe(true);

      const before = cases.map((item) => {
        const scroller = item.scroller();
        const row = item.host.querySelector<HTMLElement>("#m12")!;
        expect(scroller.hasAttribute(scrollOwed)).toBe(true);
        expect(row).not.toBeNull();
        return { top: scroller.scrollTop, row };
      });

      // Each reader gesture drops scrollOwed and detaches the pre-load listeners before the layer arrives.
      for (const item of cases) {
        const scroller = item.scroller();
        const event =
          item.type === "touchstart"
            ? Object.assign(new Event(item.type, { bubbles: true }), { touches: [{ clientX: 0, clientY: 0 }] })
            : new Event(item.type, { bubbles: true });
        await act(async () => scroller.dispatchEvent(event));
        expect(scroller.hasAttribute(scrollOwed)).toBe(false);
      }
      const removedOnFirst = removed.filter((entry) => entry.target === first.scroller() && gestureTypes.includes(entry.type as (typeof gestureTypes)[number]));
      expect(removedOnFirst.map((entry) => entry.type).sort()).toEqual(["keydown", "pointerdown", "touchstart", "wheel"]);
      const removedListeners = new Set(removedOnFirst.map((entry) => entry.listener));
      const addedTake = added.filter((entry) => entry.target === first.scroller() && removedListeners.has(entry.listener));
      expect(addedTake.map((entry) => entry.type).sort()).toEqual(["keydown", "pointerdown", "touchstart", "wheel"]);
      expect(addedTake.every((entry) => (entry.options as AddEventListenerOptions)?.passive === true)).toBe(true);

      // Release the find layer now: it counts matches without unmounting m12 or yanking the viewport away from it.
      chunk.release();
      for (const [index, item] of cases.entries()) {
        await expect.poll(() => item.reports.at(-1)).toEqual({ count: 2, current: 0, partial: false });
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        expect(before[index]!.row.isConnected).toBe(true);
        expect(Math.abs(item.scroller().scrollTop - before[index]!.top)).toBeLessThan(100);
        expect(item.host.querySelector("#m298")).toBeNull();
      }

      // Asking for another match index or another query afterwards scrolls there normally, including back to the first match.
      await act(async () => cases[0]!.root.render(<Chat find={{ query: "lunch", current: 1 }} onFindMatches={(report) => cases[0]!.reports.push(report)} />));
      await expect.poll(() => cases[0]!.host.querySelector("#m250") !== null).toBe(true);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await act(async () => cases[0]!.root.render(<Chat find={{ query: "lunch", current: 0 }} onFindMatches={(report) => cases[0]!.reports.push(report)} />));
      await expect.poll(() => cases[0]!.host.querySelector("#m12") !== null).toBe(true);

      await act(async () => cases[1]!.root.render(<Chat find={{ query: "supper", current: 0 }} onFindMatches={(report) => cases[1]!.reports.push(report)} />));
      await expect.poll(() => cases[1]!.host.querySelector("#m30") !== null).toBe(true);
    } finally {
      chunk.release();
    }
  });
});
