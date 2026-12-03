import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { useMessageListItem } from "@/registry/ouro/lib/ouro/message-list-item";

const firstTabIndex: Record<string, unknown> = {};

function Post({ id }: { id: string }) {
  const item = useMessageListItem();
  firstTabIndex[id] ??= item?.tabIndex;
  return (
    <article {...item} id={id} data-role="user">
      <p data-ouro-message-content="">Post {id}</p>
    </article>
  );
}

it("gives a wrapper row its list attributes in its first render, so nothing writes them after it mounts", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const written: string[] = [];
  const watch = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "attributes" && (record.target as Element).closest("[data-ouro-message-list-item]")) written.push(`${(record.target as Element).id}:${record.attributeName}`);
    }
  });
  watch.observe(host, { attributes: true, subtree: true });
  flushSync(() =>
    root.render(
      <MessageList label="Channel" style={{ height: 300 }}>
        {["a", "b", "c"].map((id) => (
          <Post key={id} id={id} />
        ))}
      </MessageList>,
    ),
  );
  const first = host.querySelector("#b")!;
  expect(first.getAttribute("aria-posinset")).toBe("2");
  expect(first.getAttribute("aria-setsize")).toBe("3");
  expect(first.getAttribute("data-ouro-control")).toBe("message-list");
  expect(first.getAttribute("data-ouro-part")).toBe("item");
  expect(first.getAttribute("data-ouro-message-list-item")).toBe("");
  expect(firstTabIndex).toEqual({ a: -1, b: -1, c: -1 });
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  // The newest takes the keyboard's one tab stop; every other attribute stays as first rendered.
  expect(written.filter((name) => !name.endsWith(":tabindex"))).toEqual([]);
  watch.disconnect();
  flushSync(() => root.unmount());
  host.remove();
});

it("returns nothing outside a MessageList, so spreading it adds nothing", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  flushSync(() => root.render(<Post id="alone" />));
  expect(host.querySelector("#alone")!.getAttributeNames().sort()).toEqual(["data-role", "id"]);
  flushSync(() => root.unmount());
  host.remove();
});
