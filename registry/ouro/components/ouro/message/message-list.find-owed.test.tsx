import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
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

// A long conversation that opens at its end, with the one match far above it.
const list = (find?: MessageListFind) => (
  <MessageList label="Chat" style={{ height: 240 }} find={find}>
    {Array.from({ length: 120 }, (_, index) => (
      <Message key={index} id={`m${index}`} variant="chat" role={index % 2 ? "user" : "assistant"} name={index % 2 ? "You" : "Ana"}>
        {index === 12 ? "Lunch at noon?" : `Message ${index}`}
      </Message>
    ))}
  </MessageList>
);

function mount(): { root: Root; scroller: () => HTMLElement } {
  const host = document.createElement("div");
  host.style.width = "480px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  return { root, scroller: () => host.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")! };
}

// The current match, as the find draws it, lies wholly inside the scroller.
const matchInView = (scroller: HTMLElement) => {
  const [range] = [...(CSS.highlights.get("ouro-find-current") ?? [])] as Range[];
  if (!range) return false;
  const at = range.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  return at.top >= view.top && at.bottom <= view.bottom;
};

describe("MessageList find, and its scroll thumb", () => {
  it("marks its scroller as owing its first scroll from its first render until the match is in view, so its thumb waits", async () => {
    const { root, scroller } = mount();
    flushSync(() => root.render(list({ query: "lunch", current: 0 })));
    // Whether or not the find layer's code is here yet, its scroll takes frames, so the mark is there after the render.
    expect(scroller().hasAttribute(scrollOwed)).toBe(true);
    await expect.poll(() => scroller().hasAttribute(scrollOwed)).toBe(false);
    expect(matchInView(scroller())).toBe(true);
  });

  it("drops the mark when its find has no match, and when its find goes before its scroll comes, and never marks a list without one", async () => {
    const plain = mount();
    await act(async () => plain.root.render(list()));
    expect(plain.scroller().hasAttribute(scrollOwed)).toBe(false);
    const none = mount();
    await act(async () => none.root.render(list({ query: "zebra", current: 0 })));
    await expect.poll(() => none.scroller().hasAttribute(scrollOwed)).toBe(false);
    const gone = mount();
    flushSync(() => gone.root.render(list({ query: "lunch", current: 0 })));
    expect(gone.scroller().hasAttribute(scrollOwed)).toBe(true);
    flushSync(() => gone.root.render(list()));
    expect(gone.scroller().hasAttribute(scrollOwed)).toBe(false);
  });
});
