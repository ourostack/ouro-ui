import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { MessageListRow } from "@/registry/ouro/components/ouro/message/message-list-row";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const mounted: Element[] = [];

async function render(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return {
    host,
    rerender: (next: React.ReactNode) => act(async () => root.render(next)),
    get live() {
      return document.querySelector<HTMLElement>("[data-ouro-message-list-live]")!;
    },
  };
}

afterEach(() => {
  for (const root of roots.splice(0)) act(async () => root.unmount());
  for (const host of mounted.splice(0)) host.remove();
});

/** Each text the live region gained, in order, collected from its mutations. */
function recordAnnouncements(live: HTMLElement): { spoken: string[]; stop: () => void } {
  const spoken: string[] = [];
  const observer = new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) spoken.push(node.textContent ?? "");
  });
  observer.observe(live, { childList: true, subtree: true });
  return { spoken, stop: () => observer.disconnect() };
}

describe("MessageListRow", () => {
  it("marks its root for MessageList, with the reader's own role and a streaming item busy", async () => {
    const { host } = await render(
      <MessageList label="Conversation" style={{ height: 300 }}>
        <MessageListRow id="sent" role="user">
          On my way.
        </MessageListRow>
        <MessageListRow id="thinking" role="assistant" streaming>
          Looking that up…
        </MessageListRow>
      </MessageList>,
    );
    const sent = host.querySelector("#sent")!;
    expect(sent.getAttribute("data-ouro-message-list-item")).toBe("");
    expect(sent.getAttribute("data-role")).toBe("user");
    expect(sent.hasAttribute("aria-busy")).toBe(false);
    expect(sent.getAttribute("data-ouro-control")).toBe("message-list");
    expect(sent.getAttribute("data-ouro-part")).toBe("item");
    expect(sent.getAttribute("aria-posinset")).toBe("1");
    expect(sent.getAttribute("aria-setsize")).toBe("2");
    expect(sent.getAttribute("tabindex")).toBe("-1");
    // Keyboard focus needs a visible ring; a class list missing it is a silent accessibility regression.
    expect(sent.className).toMatch(/\bfocus-visible:outline-2\b/);
    expect(sent.className).toMatch(/\boutline-offset-2\b/);
    const thinking = host.querySelector("#thinking")!;
    expect(thinking.getAttribute("data-role")).toBe("assistant");
    expect(thinking.getAttribute("aria-busy")).toBe("true");
    expect(thinking.getAttribute("aria-posinset")).toBe("2");
  });

  it("carries no data-ouro-message-author when author is omitted, so MessageList tracks it without announcing it", async () => {
    const { host } = await render(
      <MessageList label="Conversation" style={{ height: 300 }}>
        <MessageListRow id="reply" role="assistant" author="Ouro">
          See you at six.
        </MessageListRow>
        <MessageListRow id="tool" role="assistant">
          Checked the calendar.
        </MessageListRow>
      </MessageList>,
    );
    expect(host.querySelector("#reply [data-ouro-message-author]")?.textContent).toBe("Ouro");
    expect(host.querySelector("#tool [data-ouro-message-author]")).toBeNull();
    expect(host.querySelector("#tool [data-ouro-message-content]")?.textContent).toBe("Checked the calendar.");
  });

  it("is announced once, by its author and text, only after streaming clears; an item with no author never is", async () => {
    const Turn = ({ thinkingDone, replyDone }: { thinkingDone: boolean; replyDone: boolean }) => (
      <MessageList label="Conversation" style={{ height: 300 }}>
        <MessageListRow id="thinking" role="assistant" streaming={!thinkingDone}>
          Looking that up…
        </MessageListRow>
        <MessageListRow id="reply" role="assistant" author="Ouro" streaming={!replyDone}>
          See you at six.
        </MessageListRow>
      </MessageList>
    );
    const { live, rerender } = await render(<Turn thinkingDone={false} replyDone={false} />);
    const { spoken, stop } = recordAnnouncements(live);
    await rerender(<Turn thinkingDone={true} replyDone={false} />);
    await rerender(<Turn thinkingDone={true} replyDone={true} />);
    await expect.poll(() => spoken.length).toBe(1);
    stop();
    expect(spoken).toEqual(["Ouro: See you at six."]);
  });
});
