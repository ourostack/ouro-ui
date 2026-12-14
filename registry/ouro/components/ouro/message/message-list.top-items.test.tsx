import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList, topItems } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Runs in Chromium and WebKit.

const roots: Root[] = [];
const mounted: Element[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted.splice(0)) node.remove();
});

const make = (tag: string, attributes: Record<string, string> = {}, ...children: Element[]) => {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children);
  return element;
};

describe("topItems", () => {
  it("finds the top messages of a windowed content without searching inside them", () => {
    const nested = make("article", { "data-ouro": "message" });
    const first = make("article", { "data-ouro": "message" }, nested);
    const second = make("div", { "data-ouro-message-list-item": "" });
    const content = make(
      "div",
      { "data-ouro-message-list-content": "" },
      make("div", { "aria-hidden": "true" }),
      make("div", { "data-ouro-message-list-slot": "a" }, first),
      make("div", { "data-ouro-message-list-slot": "b" }, make("div", {}, make("div", {}, make("span")), second)),
    );
    const search = vi.spyOn(Element.prototype, "querySelectorAll");
    expect(topItems(content)).toEqual([first, second]);
    expect(topItems(content.children[1]!)).toEqual([first]);
    expect(topItems(make("div"))).toEqual([]);
    expect(search).not.toHaveBeenCalled();
  });

  it("still searches an ordinary container, and leaves out a message inside another", () => {
    const nested = make("article", { "data-ouro": "message" });
    const outer = make("article", { "data-ouro": "message" }, nested);
    expect(topItems(make("div", {}, make("section", {}, outer)))).toEqual([outer]);
  });
});

describe("MessageList focus guards", () => {
  it("takes a guard added to the list out of the Tab order without searching the added node", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () =>
      root.render(
        <div style={{ height: 300 }}>
          <MessageList label="Conversation">
            <Message role="user" name="Ari">Hello</Message>
          </MessageList>
        </div>,
      ),
    );
    const content = host.querySelector("[data-ouro-message-list-content]")!;
    const guard = make("span", { "data-base-ui-focus-guard": "", tabindex: "0" });
    const search = vi.spyOn(Element.prototype, "querySelectorAll");
    await act(async () => content.append(guard));
    await expect.poll(() => guard.getAttribute("tabindex")).toBe("-1");
    expect(search.mock.calls.filter(([selector]) => String(selector).includes("focus-guard"))).toEqual([]);
  });
});
