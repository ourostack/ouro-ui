import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const transitions = vi.hoisted(() => ({ count: 0 }));
vi.mock("react", async (original) => {
  const actual = await original<typeof import("react")>();
  return {
    ...actual,
    startTransition: (scope: Parameters<typeof actual.startTransition>[0]) => {
      transitions.count += 1;
      actual.startTransition(scope);
    },
  };
});

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
});

describe("MessageList overscan", () => {
  it("draws the rows past the view's edges in a transition, once the rows in view are drawn", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    transitions.count = 0;
    await act(async () =>
      root.render(
        <MessageList label="Conversation" style={{ height: 400, width: 360 }}>
          {Array.from({ length: 200 }, (_, id) => (
            <Message key={id} id={`m${id}`} role={id % 2 ? "assistant" : "user"} name={id % 2 ? "Ouro" : "Ana"}>
              {`Message ${id}`}
            </Message>
          ))}
        </MessageList>,
      ),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(transitions.count).toBeGreaterThan(0);
    await act(async () => root.unmount());
  });
});
