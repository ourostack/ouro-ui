import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Badge } from "@/registry/ouro/components/ouro/badge/badge";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Menu, MenuItem } from "@/registry/ouro/components/ouro/menu/menu";
import { TabsList, TabsPanel, TabsRoot, TabsTab } from "@/registry/ouro/components/ouro/tabs/tabs-parts";
import { oneText } from "@/registry/ouro/lib/ouro/one-text";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Repository-only: it spans several items. NVDA reads the text nodes of a flex box one by one, with no
// space between them, though the accessible name keeps it ("Back torecipes, button" for the name
// "Back to recipes"), so this reads the text nodes a screen reader would walk, not the name.

const roots: Root[] = [];
const hosts: Element[] = [];
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
});
async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return host;
}

const title = "Recipes";
function spoken(element: Element): string[] {
  return Array.from(element.childNodes)
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? "");
}

describe("a label written as words and a value", () => {
  const cases: [string, () => ReactNode, () => Element | null][] = [
    ["Button", () => <Button>Back to {title}</Button>, () => document.querySelector("[data-ouro-label]")],
    ["Badge, static", () => <Badge>Back to {title}</Badge>, () => document.querySelector("[data-ouro=badge]")],
    ["Badge, pressable", () => <Badge onClick={() => {}}>Back to {title}</Badge>, () => document.querySelector("[data-ouro=badge]")],
    [
      "MenuItem",
      () => (
        <Menu open onOpenChange={() => {}} trigger={<Button>Actions</Button>}>
          <MenuItem onClick={() => {}}>Back to {title}</MenuItem>
        </Menu>
      ),
      () => document.querySelector("[data-ouro-menu-label]"),
    ],
    [
      "TabsTab",
      () => (
        <TabsRoot defaultValue="a">
          <TabsList aria-label="Pages">
            <TabsTab value="a">Back to {title}</TabsTab>
          </TabsList>
          <TabsPanel value="a">Body</TabsPanel>
        </TabsRoot>
      ),
      () => document.querySelector("[data-slot=tabs-face]"),
    ],
  ];

  it.each(cases)("%s leaves one text node, so NVDA keeps the space", async (_name, node, find) => {
    await render(node());
    await expect.poll(find).not.toBeNull();
    expect(spoken(find()!)).toEqual(["Back to Recipes"]);
  });

  it("keeps an element beside the words in place, and joins numbers", () => {
    const icon = <b key="b">!</b>;
    expect(oneText(["Back to ", "x", 2])).toEqual(["Back to x2"]);
    expect(oneText(["a", icon, "b", "c"])).toEqual(["a", expect.objectContaining({ type: "b" }), "bc"]);
    expect(oneText("one")).toBe("one");
  });
});
