import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { topItems } from "@/registry/ouro/components/ouro/message/message-list-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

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

  it("walks wide slots and small wrappers, but searches a larger wrapper without counting nested messages", () => {
    const row = () => make("article", { "data-ouro-message-list-item": "" }, make("article", { "data-ouro": "message" }));
    const messages = Array.from({ length: 9 }, row);
    const small = make("section", {}, ...messages.slice(0, 4));
    const large = make("section", {}, ...messages.slice(4));
    const slot = make("div", { "data-ouro-message-list-slot": "a" }, small, large, make("hr"), make("hr"), make("hr"));
    const content = make("div", { "data-ouro-message-list-content": "" }, slot);
    const inSlot = vi.spyOn(slot, "querySelectorAll");
    const inSmall = vi.spyOn(small, "querySelectorAll");
    const inLarge = vi.spyOn(large, "querySelectorAll");
    expect(topItems(content)).toEqual(messages);
    expect(inSlot).not.toHaveBeenCalled();
    expect(inSmall).not.toHaveBeenCalled();
    expect(inLarge).toHaveBeenCalledOnce();
  });

  it("still searches an ordinary container, and leaves out a message inside another", () => {
    const nested = make("article", { "data-ouro": "message" });
    const outer = make("article", { "data-ouro": "message" }, nested);
    const container = make("div", {}, make("section", {}, outer));
    const search = vi.spyOn(container, "querySelectorAll");
    expect(topItems(container)).toEqual([outer]);
    expect(search).toHaveBeenCalledOnce();
    nested.remove();
    expect(topItems(container)).toEqual([outer]);
    outer.remove();
    expect(topItems(container)).toEqual([]);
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
    await act(async () => content.append(guard, make("span"), "text"));
    await expect.poll(() => guard.getAttribute("tabindex")).toBe("-1");
    expect(search.mock.calls.filter(([selector]) => String(selector).includes("focus-guard"))).toEqual([]);
  });

  it("removes descendant guards at mount and in an added subtree without touching an existing row or a real Tab stop", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () =>
      root.render(
        <MessageList label="Conversation" style={{ height: 300 }}>
          <Message role="assistant" name="Ouro">
            <span data-floating-ui-focus-guard="" tabIndex={0} />
          </Message>
        </MessageList>,
      ),
    );
    const content = host.querySelector<HTMLElement>("[data-ouro-message-list-content]")!;
    expect(content.querySelector("[data-floating-ui-focus-guard]")!.getAttribute("tabindex")).toBe("-1");
    const scan = vi.spyOn(content, "querySelectorAll");
    const first = make("span", { "data-base-ui-focus-guard": "", tabindex: "0" });
    const second = make("span", { "data-floating-ui-focus-guard": "", tabindex: "0" });
    const button = make("button", { tabindex: "0" });
    const added = make("div", {}, make("section", {}, first, button), second);
    await act(async () => content.append(added));
    expect([first, button, second].map((node) => node.getAttribute("tabindex"))).toEqual(["-1", "0", "-1"]);
    expect(added.hasAttribute("tabindex")).toBe(false);
    expect(scan).not.toHaveBeenCalledWith(expect.stringContaining("focus-guard"));
  });
});
