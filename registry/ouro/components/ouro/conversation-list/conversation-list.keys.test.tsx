import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConversationList, type ConversationListItem, type ConversationListSection } from "@/registry/ouro/components/ouro/conversation-list/conversation-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const mounted: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "360px";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return { host, rerender: (next: ReactNode) => act(async () => root.render(next)) };
}

afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted.splice(0)) node.remove();
});

const items: ConversationListItem[] = [
  { id: "fav", title: "Trail crew", preview: "Gate at eight.", time: "9:41", section: "favorites" },
  { id: "club", title: "Garden club", preview: "Seed swap.", time: "Mon", section: "club" },
  { id: "work", title: "Standup", preview: "Notes.", time: "Mon", section: "work" },
];
const sections: ConversationListSection[] = [
  { id: "favorites", title: "Favorites", reorderable: true },
  { id: "club", title: "Clubs", reorderable: true },
  { id: "work", title: "Work", reorderable: true },
];

const key = (target: Element, name: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }));

describe("ConversationList keys that arrive before a render", () => {
  it("compounds Space, ArrowUp and Space sent with no render between them, and reports the drop", async () => {
    const onSectionsReorder = vi.fn();
    const { host } = await render(<ConversationList label="Chats" items={items} onSelect={() => {}} sections={sections} onSectionsReorder={onSectionsReorder} />);
    const grip = host.querySelector<HTMLButtonElement>('[data-ouro-part="section-handle"][data-ouro-reorder="club"]')!;
    await act(async () => {
      key(grip, " ");
      key(grip, "ArrowUp");
      key(grip, " ");
    });
    expect(onSectionsReorder).toHaveBeenCalledExactlyOnceWith(["club", "favorites", "work"], { id: "club", from: 1, to: 0 });
  });

  it("puts a section back on Escape sent in the same task as the move", async () => {
    const onSectionsReorder = vi.fn();
    const { host } = await render(<ConversationList label="Chats" items={items} onSelect={() => {}} sections={sections} onSectionsReorder={onSectionsReorder} />);
    const grip = host.querySelector<HTMLButtonElement>('[data-ouro-part="section-handle"][data-ouro-reorder="club"]')!;
    await act(async () => {
      key(grip, " ");
      key(grip, "ArrowUp");
      key(grip, "Escape");
    });
    expect(onSectionsReorder).not.toHaveBeenCalled();
    const titles = [...host.querySelectorAll('[data-ouro-part="section"]')].map((header) => header.textContent);
    expect(titles).toEqual(["Favorites", "Clubs", "Work"]);
  });

  it("moves a section twice with two Alt+Arrow presses in one task", async () => {
    const onSectionsReorder = vi.fn();
    const { host } = await render(<ConversationList label="Chats" items={items} onSelect={() => {}} sections={sections} onSectionsReorder={onSectionsReorder} />);
    const header = [...host.querySelectorAll<HTMLButtonElement>('[data-ouro-part="section"]')].find((el) => el.textContent === "Work")!;
    await act(async () => {
      key(header, "ArrowUp", { altKey: true });
      key(header, "ArrowUp", { altKey: true });
    });
    expect(onSectionsReorder).toHaveBeenLastCalledWith(["work", "favorites", "club"], { id: "work", from: 1, to: 0 });
  });

  it("steps from the order the app passes after it changes the sections", async () => {
    const onSectionsReorder = vi.fn();
    const props = { label: "Chats", items, onSelect: () => {}, onSectionsReorder };
    const { host, rerender } = await render(<ConversationList {...props} sections={sections} />);
    await rerender(<ConversationList {...props} sections={[sections[2]!, sections[0]!, sections[1]!]} />);
    const grip = host.querySelector<HTMLButtonElement>('[data-ouro-part="section-handle"][data-ouro-reorder="club"]')!;
    await act(async () => {
      key(grip, " ");
      key(grip, "ArrowUp");
      key(grip, " ");
    });
    expect(onSectionsReorder).toHaveBeenLastCalledWith(["work", "club", "favorites"], { id: "club", from: 2, to: 1 });
  });
});
