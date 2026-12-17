import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { ConfirmDialog } from "@/registry/ouro/components/ouro/dialog/confirm-dialog";
import { Dialog } from "@/registry/ouro/components/ouro/dialog/dialog";
import { Menu, MenuItem } from "@/registry/ouro/components/ouro/menu/menu";
import { Select } from "@/registry/ouro/components/ouro/select/select";
import { Sheet } from "@/registry/ouro/components/ouro/sheet/sheet";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// focus.returns: focus goes back to the control that opened a dialog, a sheet, a confirm dialog, a menu or a select's list, however it closes.

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
}

beforeEach(async () => {
  await page.viewport(1280, 800);
});
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

const opener = () => document.querySelector<HTMLElement>("[data-opener]")!;
const popup = () => document.querySelector<HTMLElement>("[data-open][role=dialog], [data-open][role=alertdialog], [data-open][role=menu], [data-open][role=listbox]");

async function opened() {
  await expect
    .poll(() => {
      const element = popup();
      return Boolean(element && !element.hasAttribute("data-starting-style") && element.getAnimations().length === 0);
    })
    .toBe(true);
}

async function closedWith(close: () => Promise<void>) {
  await close();
  await expect.poll(popup).toBeNull();
  await expect.poll(() => document.activeElement).toBe(opener());
}

const outside = () => userEvent.click(document.body, { position: { x: 5, y: 5 } });
const press = (name: string) => () => userEvent.click(page.getByRole("button", { name }));
const item = (name: string) => () => userEvent.click(page.getByRole("menuitem", { name }));

const surfaces: {
  name: string;
  node: ReactNode;
  open: () => Promise<void>;
  closes: Record<string, () => Promise<void>>;
}[] = [
  {
    name: "Dialog",
    node: (
      <Dialog title="Edit recipe" trigger={<Button data-opener="">Edit</Button>}>
        <input aria-label="Name" />
      </Dialog>
    ),
    open: () => userEvent.click(opener()),
    closes: { Escape: () => userEvent.keyboard("{Escape}"), "the close button": press("Close"), "an outside press": outside },
  },
  {
    name: "Sheet",
    node: (
      <Sheet title="Save to cookbook" trigger={<Button data-opener="">Save</Button>}>
        <input aria-label="Name" />
      </Sheet>
    ),
    open: () => userEvent.click(opener()),
    closes: { Escape: () => userEvent.keyboard("{Escape}"), "the close button": press("Close"), "an outside press": outside },
  },
  {
    name: "ConfirmDialog",
    node: <ConfirmDialog title="Delete recipe?" description="Gone for good." confirmLabel="Delete" onConfirm={() => {}} trigger={<Button data-opener="">Remove</Button>} />,
    open: () => userEvent.click(opener()),
    closes: { Escape: () => userEvent.keyboard("{Escape}"), Cancel: press("Cancel"), Confirm: press("Delete") },
  },
  {
    name: "Menu",
    node: (
      <Menu trigger={<Button data-opener="">Actions</Button>}>
        <MenuItem>Edit</MenuItem>
        <MenuItem>Share</MenuItem>
      </Menu>
    ),
    open: () => userEvent.click(opener()),
    closes: { Escape: () => userEvent.keyboard("{Escape}"), "choosing an item": item("Edit"), "an outside press": outside },
  },
];

describe("focus.returns", () => {
  for (const surface of surfaces) {
    for (const [how, close] of Object.entries(surface.closes)) {
      it(`${surface.name}: closing with ${how} puts focus back on its trigger`, async () => {
        await render(surface.node);
        await surface.open();
        await opened();
        await closedWith(close);
      });
    }
  }

  const options = [
    { value: "starter", label: "Starter" },
    { value: "main", label: "Main" },
  ];
  for (const [how, close] of Object.entries({
    Escape: () => userEvent.keyboard("{Escape}"),
    "choosing an option": () => userEvent.keyboard("{ArrowDown}{Enter}"),
  })) {
    it(`Select: closing the list with ${how} puts focus back on its button`, async () => {
      await render(<Select label="Course" options={options} />);
      const button = page.getByRole("combobox", { name: "Course" }).element() as HTMLElement;
      button.setAttribute("data-opener", "");
      button.focus();
      await userEvent.keyboard("{ArrowDown}");
      await expect.poll(() => document.querySelector("[role=listbox]")?.contains(document.activeElement)).toBe(true);
      await close();
      await expect.poll(() => document.activeElement).toBe(button);
    });
  }
});
