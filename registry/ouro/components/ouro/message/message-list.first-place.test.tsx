import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

it("takes its first Tab stop without reading the layout in the commit that mounts it, and settles it in the frame", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const placed: string[] = [];
  const read = Element.prototype.getBoundingClientRect;
  const spy = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const stack = new Error().stack ?? "";
    if (this.hasAttribute("data-ouro-message-list-scroller") && /at place /.test(stack)) placed.push(stack);
    return read.call(this);
  });
  flushSync(() =>
    root.render(
      <MessageList label="Conversation" estimatedItemHeight={40} style={{ height: 400, width: 360 }}>
        {Array.from({ length: 5 }, (_, id) => (
          <Message key={id} id={`m${id}`} role="assistant" name="Ouro">{`Message ${id}`}</Message>
        ))}
      </MessageList>,
    ),
  );
  const stops = () => [...host.querySelectorAll<HTMLElement>("[data-ouro-part=item]")].filter((m) => m.tabIndex === 0);
  expect(placed.map((s) => s.split("\n").slice(0, 5).join(" / "))).toEqual([]);
  expect(stops()).toHaveLength(1);
  spy.mockRestore();
  await frame();
  await frame();
  expect(stops()).toHaveLength(1);
  root.unmount();
  host.remove();
});
