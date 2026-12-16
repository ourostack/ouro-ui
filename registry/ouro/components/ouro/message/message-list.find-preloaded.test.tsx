import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Its own file, so the find layer's code loads here, before the list under test mounts, and nowhere earlier.
const roots: Root[] = [];
const hosts: Element[] = [];
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

const chat = (length: number) => (
  <MessageList label="Chat" style={{ height: 240 }} find={{ query: "lunch", current: 0 }}>
    {Array.from({ length }, (_, index) => (
      <Message key={index} id={`m${index}`} variant="chat" role={index % 2 ? "user" : "assistant"} name={index % 2 ? "You" : "Ana"}>
        {index === 12 ? "Lunch at noon?" : `Message ${index}`}
      </Message>
    ))}
  </MessageList>
);

function mount(): { root: Root; host: HTMLElement } {
  const host = document.createElement("div");
  host.style.width = "480px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  return { root, host };
}

// Whether the message shows wholly in the scroller (`whole`) or at all (`any`): drawn there, and not hidden.
function showing(host: HTMLElement, id: string): { any: boolean; whole: boolean } {
  const element = host.querySelector(`#${id}`);
  if (!element?.checkVisibility({ visibilityProperty: true })) return { any: false, whole: false };
  const box = element.getBoundingClientRect();
  const view = host.querySelector("[data-ouro-message-list-scroller]")!.getBoundingClientRect();
  return { any: box.bottom > view.top && box.top < view.bottom, whole: box.top >= view.top && box.bottom <= view.bottom };
}

describe("MessageList find, at the list's opening", () => {
  it("shows its messages at the match from its first frame when the find's code is already here", async () => {
    // A first list with find loads the code, and draws its match once it has.
    const first = mount();
    await act(async () => first.root.render(chat(30)));
    await expect.poll(() => CSS.highlights.get("ouro-find-current")?.size).toBe(1);
    await act(async () => first.root.unmount());
    const { root, host } = mount();
    flushSync(() => root.render(chat(300)));
    expect(getComputedStyle(host.querySelector("[data-ouro-message-list-content]")!).visibility).toBe("visible");
    const frames = [{ match: showing(host, "m12").whole, newest: showing(host, "m299").any }];
    await new Promise<void>((resolve) => {
      const tick = () => {
        frames.push({ match: showing(host, "m12").whole, newest: showing(host, "m299").any });
        if (frames.length >= 5) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    expect(frames.filter((frame) => !frame.match || frame.newest)).toEqual([]);
  });
});
