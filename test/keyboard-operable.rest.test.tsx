import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { ConversationList } from "@/registry/ouro/components/ouro/conversation-list/conversation-list";
import { Reorderable } from "@/registry/ouro/components/ouro/reorderable/reorderable";
import { Sidebar } from "@/registry/ouro/components/ouro/sidebar/sidebar";
import { SwipeActions } from "@/registry/ouro/components/ouro/swipe-actions/swipe-actions";
import { TabBar } from "@/registry/ouro/components/ouro/tab-bar/tab-bar";
import { Table } from "@/registry/ouro/components/ouro/table/table";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

// keyboard.operable, the remaining spec cases: what a pointer does, the keys do too.

const roots: Root[] = [];
const hosts: Element[] = [];
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
}

const active = () => document.activeElement as HTMLElement;

describe("keyboard.operable, the rest", () => {
  it("composer: Enter sends", async () => {
    const onSend = vi.fn();
    await render(<Composer label="Message" onSend={onSend} />);
    await pressTab();
    await userEvent.keyboard("hello{Enter}");
    await expect.poll(() => onSend.mock.calls.length).toBe(1);
  });

  it("text field: one tab stop for the input", async () => {
    await render(<TextField label="Name" />);
    await pressTab();
    expect(active().tagName).toBe("INPUT");
    await userEvent.keyboard("Ari");
    expect((active() as HTMLInputElement).value).toBe("Ari");
    await pressTab();
    expect(active().tagName).toBe("BODY");
  });

  it("tab bar: each tab is a tab stop and Enter presses it", async () => {
    const item = (label: string) => ({ label, href: `#${label}`, icon: <span aria-hidden="true">•</span> });
    await render(<TabBar label="Main" items={[item("Home"), item("Search")]} />);
    await pressTab();
    expect(active().textContent).toContain("Home");
    await pressTab();
    expect(active().textContent).toContain("Search");
    await userEvent.keyboard("{Enter}");
    expect(location.hash).toBe("#Search");
  });

  it("sidebar: Enter and Space press an item", async () => {
    const { width, height } = { width: innerWidth, height: innerHeight };
    onTestFinished(() => page.viewport(width, height));
    await page.viewport(1280, 800);
    const onClick = vi.fn();
    await render(<Sidebar label="Main" collapsible={false} sections={[{ items: [{ label: "Inbox", onClick }] }]} />);
    await pressTab();
    expect(active().textContent).toContain("Inbox");
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("table: Enter presses a sortable header", async () => {
    await render(
      <Table
        caption="People"
        columns={[
          { key: "name", header: "Name", sortable: true },
          { key: "role", header: "Role" },
        ]}
        rows={[
          { name: "Bo", role: "a" },
          { name: "Al", role: "b" },
        ]}
        rowKey="name"
      />,
    );
    await pressTab();
    expect(active().textContent).toContain("Name");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.querySelector("th")?.getAttribute("aria-sort")).toBe("ascending");
    await userEvent.keyboard(" ");
    await expect.poll(() => document.querySelector("th")?.getAttribute("aria-sort")).toBe("descending");
  });

  it("table: Enter follows a linked row", async () => {
    await render(
      <Table
        caption="People"
        columns={[{ key: "name", header: "Name" }]}
        rows={[{ name: "Bo" }]}
        rowKey="name"
        rowHref={(row) => `#${row.name}`}
      />,
    );
    await pressTab();
    expect(active().tagName).toBe("A");
    await userEvent.keyboard("{Enter}");
    expect(location.hash).toBe("#Bo");
  });

  it("conversation list: one tab stop, the arrows and Home and End move, Enter opens", async () => {
    const onSelect = vi.fn();
    await render(
      <ConversationList
        label="Chats"
        selectedId="b"
        onSelect={onSelect}
        items={[
          { id: "a", title: "Alpha" },
          { id: "b", title: "Beta" },
          { id: "c", title: "Gamma" },
        ]}
      />,
    );
    await pressTab();
    expect(active().textContent).toContain("Beta");
    await userEvent.keyboard("{ArrowDown}");
    expect(active().textContent).toContain("Gamma");
    await userEvent.keyboard("{Home}");
    expect(active().textContent).toContain("Alpha");
    await userEvent.keyboard("{End}");
    expect(active().textContent).toContain("Gamma");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => onSelect.mock.calls.map((call) => call[0])).toEqual(["c"]);
  });

  it("reorderable: Space picks a row up, the arrows move it and Escape puts it back", async () => {
    const onReorder = vi.fn();
    await render(
      <Reorderable
        label="Steps"
        onReorder={onReorder}
        items={[
          { id: "a", label: "Alpha" },
          { id: "b", label: "Beta" },
        ]}
      />,
    );
    await pressTab();
    expect(active().getAttribute("aria-label") ?? active().textContent).toContain("Reorder");
    await userEvent.keyboard(" ");
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.keyboard("{Escape}");
    expect(onReorder).not.toHaveBeenCalled();
    await userEvent.keyboard(" ");
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.keyboard(" ");
    await expect.poll(() => onReorder.mock.calls.length).toBe(1);
  });

  it("swipe actions: Enter opens the menu, Enter chooses an action, focus returns", async () => {
    const onClick = vi.fn();
    await render(
      <SwipeActions label="Row" trailing={[{ label: "Archive", onClick }]}>
        <p>Content</p>
      </SwipeActions>,
    );
    await pressTab();
    const menuButton = active();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.querySelector("[role=menu]")).not.toBeNull();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => onClick.mock.calls.length).toBe(1);
    await expect.poll(() => active()).toBe(menuButton);
  });
});
