import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

function Chat() {
  return (
    <div style={{ width: 480 }}>
      <MessageList label="Conversation" style={{ height: 420 }} springy={false}>
        {Array.from({ length: 6 }, (_, index) => (
          <Message key={index} variant="chat" role={index % 2 ? "assistant" : "user"} name={index % 2 ? "Mara Quill" : "You"} time={`9:${10 + index} AM`} dateTime={`2026-05-04T09:${10 + index}`}>
            {`Message ${index}`}
          </Message>
        ))}
      </MessageList>
    </div>
  );
}

// Drawn, pressed and wheeled while this file's code first runs: the slide's code, asked for as the list's code loaded,
// arrives in a promise, and no promise settles before the code running now has finished.
const host = document.createElement("div");
document.body.append(host);
const errors: unknown[] = [];
const heard = (event: ErrorEvent) => void errors.push(event.error);
addEventListener("error", heard);
const root = createRoot(host);
// React adds a wheel listener to the detached bar portal when the list first mounts it.
const added = vi.spyOn(EventTarget.prototype, "addEventListener");
const mountedBar = () => added.mock.contexts.some((target, index) =>
  added.mock.calls[index]![0] === "wheel" && target instanceof HTMLSpanElement && !target.isConnected,
);
flushSync(() => root.render(<Chat />));
const scroller = host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
const box = scroller.getBoundingClientRect();
const at = { clientX: Math.round((box.left + box.right) / 2), clientY: Math.round(box.bottom - 40), bubbles: true };
scroller.dispatchEvent(new PointerEvent("pointerdown", { ...at, pointerType: "touch", pointerId: 1 }));
scroller.dispatchEvent(new WheelEvent("wheel", { ...at, deltaX: 40 }));
removeEventListener("error", heard);
// With the slide there, that wheel would have set the content's transform at once.
const transformBefore = content.style.transform;

afterAll(async () => {
  added.mockRestore();
  await act(async () => root.unmount());
  host.remove();
});

describe("MessageList slide drawn before its code arrives", () => {
  it("ignores a press and a sideways wheel without an error, then slides once its code is there", async () => {
    expect(transformBefore).toBe("");
    expect(errors).toEqual([]);
    await import("@/registry/ouro/components/ouro/message/message-parts");
    await act(async () => {});
    await act(async () => {
      scroller.dispatchEvent(new WheelEvent("wheel", { ...at, deltaX: 40 }));
    });
    expect(content.style.transform).not.toBe("");
    expect(host.querySelectorAll('[data-slot="message-list-time"]').length).toBeGreaterThan(0);
  });

  it("defers the bar for a cold list without actions but mounts a warm list's portal before its first hover", async () => {
    await import("@/registry/ouro/components/ouro/message/message-parts");
    await act(async () => {});
    expect(mountedBar()).toBe(false);
    added.mockClear();
    flushSync(() => root.render(<Chat key="next" />));
    expect(mountedBar()).toBe(true);
  });
});
