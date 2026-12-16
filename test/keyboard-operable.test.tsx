import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Checkbox } from "@/registry/ouro/components/ouro/checkbox/checkbox";
import { ReactionBar } from "@/registry/ouro/components/ouro/reaction-bar/reaction-bar";
import { SegmentedControl } from "@/registry/ouro/components/ouro/segmented-control/segmented-control";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { SyncStatus } from "@/registry/ouro/components/ouro/sync-status/sync-status";
import { Tabs } from "@/registry/ouro/components/ouro/tabs/tabs";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

// keyboard.operable: what a pointer does, the keys in each spec's accessibility.keyboard do too.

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

const items = [
  { value: "a", label: "Alpha", content: <p>one</p> },
  { value: "b", label: "Beta", content: <p>two</p> },
  { value: "c", label: "Gamma", content: <p>three</p> },
];

describe("keyboard.operable", () => {
  it("checkbox: Space toggles it, from one tab stop", async () => {
    const onCheckedChange = vi.fn();
    await render(<Checkbox label="Remember me" onCheckedChange={onCheckedChange} />);
    await pressTab();
    await userEvent.keyboard(" ");
    expect(onCheckedChange).toHaveBeenLastCalledWith(true);
    await userEvent.keyboard(" ");
    expect(onCheckedChange).toHaveBeenLastCalledWith(false);
  });

  it("switch: Space toggles it", async () => {
    const onCheckedChange = vi.fn();
    await render(<Switch label="Wi-Fi" onCheckedChange={onCheckedChange} />);
    await pressTab();
    await userEvent.keyboard(" ");
    expect(onCheckedChange).toHaveBeenLastCalledWith(true);
    await userEvent.keyboard(" ");
    expect(onCheckedChange).toHaveBeenLastCalledWith(false);
  });

  it("segmented control: the arrow keys press the next segment", async () => {
    const onValueChange = vi.fn();
    await render(
      <SegmentedControl
        label="View"
        defaultValue="list"
        onValueChange={onValueChange}
        items={[
          { value: "list", label: "List" },
          { value: "grid", label: "Grid" },
          { value: "map", label: "Map" },
        ]}
      />,
    );
    await pressTab();
    await userEvent.keyboard("{ArrowRight}");
    expect(onValueChange).toHaveBeenLastCalledWith("grid");
    await userEvent.keyboard("{ArrowRight}");
    expect(onValueChange).toHaveBeenLastCalledWith("map");
    await userEvent.keyboard("{ArrowLeft}");
    expect(onValueChange).toHaveBeenLastCalledWith("grid");
  });

  it("tabs: the arrows, Home and End move to a tab and select it", async () => {
    const onValueChange = vi.fn();
    await render(<Tabs label="Recipe" items={items} onValueChange={onValueChange} />);
    await pressTab();
    await userEvent.keyboard("{ArrowRight}");
    expect(onValueChange).toHaveBeenLastCalledWith("b");
    await userEvent.keyboard("{End}");
    expect(onValueChange).toHaveBeenLastCalledWith("c");
    await userEvent.keyboard("{Home}");
    expect(onValueChange).toHaveBeenLastCalledWith("a");
    expect(document.activeElement).toBe(page.getByRole("tab", { name: "Alpha" }).element());
  });

  it("sync status: Enter and Space press Retry", async () => {
    const onRetry = vi.fn();
    await render(<SyncStatus status="error" onRetry={onRetry} />);
    await pressTab();
    expect(document.activeElement).toBe(page.getByRole("button", { name: "Retry" }).element());
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it("reaction bar: Enter and Space press a reaction", async () => {
    const onReact = vi.fn();
    await render(<ReactionBar reactions={[{ key: "like", label: "Like", emoji: "👍", count: 2, mine: false }]} onReact={onReact} />);
    await pressTab();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    expect(onReact).toHaveBeenCalledTimes(2);
    expect(onReact.mock.calls[0]![0]).toBe("like");
  });
});
