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
  // First in the file, so the find layer's code is not here yet when the list first renders.
  it("marks its scroller as owing its first scroll from its first render until the match is in view, so its thumb waits", async () => {
    const { root, scroller } = mount();
    flushSync(() => root.render(list()));
    expect(scroller().hasAttribute(scrollOwed)).toBe(false);
    // Rendered with a find before the layer's code can be here: the list marks it itself, and drops it when the layer
    // arrives with no match to scroll to.
    flushSync(() => root.render(list({ query: "zebra", current: 0 })));
    expect(scroller().hasAttribute(scrollOwed)).toBe(true);
    await expect.poll(() => scroller().hasAttribute(scrollOwed)).toBe(false);
    // With a match, the layer marks it until it has scrolled the match into view.
    await act(async () => root.render(list({ query: "lunch", current: 0 })));
    expect(scroller().hasAttribute(scrollOwed)).toBe(true);
    await expect.poll(() => scroller().hasAttribute(scrollOwed)).toBe(false);
    expect(matchInView(scroller())).toBe(true);
  });

  it("drops the mark when its find no longer has a match, and when its find goes", async () => {
    const { root, scroller } = mount();
    await act(async () => root.render(list({ query: "lunch", current: 0 })));
    expect(scroller().hasAttribute(scrollOwed)).toBe(true);
    await act(async () => root.render(list({ query: "zebra", current: 0 })));
    expect(scroller().hasAttribute(scrollOwed)).toBe(false);
    await act(async () => root.render(list({ query: "lunch", current: 0 })));
    expect(scroller().hasAttribute(scrollOwed)).toBe(true);
    await act(async () => root.render(list()));
    expect(scroller().hasAttribute(scrollOwed)).toBe(false);
  });
});
