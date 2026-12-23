import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// One test, in a file of its own: nothing here has loaded the find's code, so what shows is the list's own opening.
let root: Root | undefined;
const host = document.createElement("div");
afterEach(async () => {
  await act(async () => root?.unmount());
  host.remove();
});

it("MessageList opens at initialAnchor's message, not the find's match in another one, while the find's code is still to come", () => {
  document.body.append(host);
  root = createRoot(host);
  flushSync(() =>
    root!.render(
      <MessageList label="Chat" style={{ height: 240 }} initialAnchor="m100" find={{ query: "lunch", current: 0 }}>
        {Array.from({ length: 300 }, (_, index) => (
          <Message key={index} id={`m${index}`} variant="chat" role="assistant" name="Ana">
            {index === 12 ? "Lunch?" : `Message ${index}`}
          </Message>
        ))}
      </MessageList>,
    ),
  );
  const view = host.querySelector("[data-ouro-message-list-scroller]")!.getBoundingClientRect();
  const showing = [...host.querySelectorAll('[id^="m"]')].filter((message) => {
    const box = message.getBoundingClientRect();
    return message.checkVisibility({ visibilityProperty: true }) && box.top >= view.top && box.bottom <= view.bottom;
  });
  expect(showing.map((message) => message.id)).toContain("m100");
});
