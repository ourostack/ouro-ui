import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { ConfirmDialog } from "@/registry/ouro/components/ouro/dialog/confirm-dialog";
import { Dialog } from "@/registry/ouro/components/ouro/dialog/dialog";
import { Item } from "@/registry/ouro/components/ouro/item/item";
import { Select } from "@/registry/ouro/components/ouro/select/select";
import { Sheet } from "@/registry/ouro/components/ouro/sheet/sheet";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

// keyboard.operable, continued: more spec cases pressed from the keyboard.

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

const popup = () => document.querySelector<HTMLElement>("[data-open][role=dialog], [data-open][role=alertdialog]");
const settled = async () => {
  await expect.poll(() => popup()?.getAnimations().length === 0).toBe(true);
};

const options = [
  { value: "a", label: "Alpha" },
  { value: "b", label: "Beta" },
  { value: "c", label: "Gamma" },
];

describe("keyboard.operable, more cases", () => {
  it("button: Enter and Space press it", async () => {
    const onClick = vi.fn();
    await render(<Button onClick={onClick}>Save</Button>);
    await pressTab();
    await userEvent.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledTimes(1);
    await userEvent.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("item: Enter presses a pressable row", async () => {
    const onClick = vi.fn();
    await render(<Item title="Ribs" href="#ribs" onClick={onClick} />);
    await pressTab();
    await userEvent.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("select: Enter opens the list, the arrows move, Enter chooses", async () => {
    const onValueChange = vi.fn();
    await render(<Select label="Course" options={options} onValueChange={onValueChange} />);
    await pressTab();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.querySelector("[role=listbox]")).not.toBeNull();
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => onValueChange.mock.calls.length).toBe(1);
    expect(onValueChange.mock.calls[0]![0]).toBe("b");
  });

  it("select: Escape closes the list without choosing", async () => {
    const onValueChange = vi.fn();
    await render(<Select label="Course" options={options} onValueChange={onValueChange} />);
    await pressTab();
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => document.querySelector("[role=listbox]")).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => document.querySelector("[data-open][role=listbox]")).toBeNull();
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("dialog: Escape closes it", async () => {
    await render(
      <Dialog title="Rename" trigger={<Button>Open</Button>}>
        <p>Body</p>
      </Dialog>,
    );
    await pressTab();
    await userEvent.keyboard("{Enter}");
    await expect.poll(popup).not.toBeNull();
    await settled();
    await userEvent.keyboard("{Escape}");
    await expect.poll(popup).toBeNull();
  });

  it("sheet: Escape closes it", async () => {
    await render(
      <Sheet title="Filters" trigger={<Button>Open</Button>}>
        <p>Body</p>
      </Sheet>,
    );
    await pressTab();
    await userEvent.keyboard("{Enter}");
    await expect.poll(popup).not.toBeNull();
    await settled();
    await userEvent.keyboard("{Escape}");
    await expect.poll(popup).toBeNull();
  });

  it("confirm dialog: Escape cancels", async () => {
    const onConfirm = vi.fn();
    await render(
      <ConfirmDialog title="Delete?" confirmLabel="Delete" cancelLabel="Keep" onConfirm={onConfirm} trigger={<Button>Open</Button>} />,
    );
    await pressTab();
    await userEvent.keyboard("{Enter}");
    await expect.poll(popup).not.toBeNull();
    await settled();
    await userEvent.keyboard("{Escape}");
    await expect.poll(popup).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("confirm dialog: Enter on Confirm confirms", async () => {
    const onConfirm = vi.fn();
    await render(
      <ConfirmDialog title="Delete?" confirmLabel="Delete" cancelLabel="Keep" onConfirm={onConfirm} trigger={<Button>Open</Button>} />,
    );
    await pressTab();
    await userEvent.keyboard("{Enter}");
    await expect.poll(popup).not.toBeNull();
    await settled();
    const confirm = [...popup()!.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === "Delete")!;
    confirm.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => onConfirm.mock.calls.length).toBe(1);
  });
});
