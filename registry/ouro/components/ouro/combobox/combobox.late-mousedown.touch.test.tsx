import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { Combobox } from "@/registry/ouro/components/ouro/combobox/combobox";
import { loadSheet } from "@/registry/ouro/components/ouro/sheet/sheet-loader";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Runs in the `touch` project. The sheet's code is held back for the whole file, so the field stays inline.

let root: Root | undefined;
let input: HTMLInputElement;
const host = document.createElement("div");
const listbox = () => document.querySelector('[role="listbox"]');
const press = (type: string, init: PointerEventInit & MouseEventInit = {}) =>
  act(async () => {
    const Event = type.startsWith("pointer") ? PointerEvent : MouseEvent;
    input.dispatchEvent(new Event(type, { bubbles: true, cancelable: true, button: 0, ...init }));
  });

beforeEach(async () => {
  loadSheet(() => new Promise(() => {}));
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<Combobox label="Herb" items={["Basil", "Chives", "Dill"]} />));
  input = host.querySelector('input[data-ouro-part="input"]')!;
  await commands.tap('input[data-ouro-part="input"]');
  await userEvent.type(input, "Ba");
  await expect.poll(listbox).not.toBeNull();
});
afterEach(async () => {
  await act(async () => root?.unmount());
  host.remove();
});

it("keeps a list closed that Escape closed when a touch press's compatibility mousedown arrives late", async () => {
  await press("pointerdown", { pointerType: "touch" });
  await userEvent.keyboard("{Escape}");
  await expect.poll(listbox).toBeNull();
  await press("mousedown");
  await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));
  expect(listbox()).toBeNull();
});

it("opens the list again for a real mouse press after a touch on a hybrid device", async () => {
  await press("pointerdown", { pointerType: "touch" });
  await userEvent.keyboard("{Escape}");
  await expect.poll(listbox).toBeNull();
  await press("pointerdown", { pointerType: "mouse" });
  await press("mousedown");
  await expect.poll(listbox).not.toBeNull();
});

it("opens the list again for a touch press that follows the dismissal", async () => {
  await userEvent.keyboard("{Escape}");
  await expect.poll(listbox).toBeNull();
  await press("pointerdown", { pointerType: "touch" });
  await press("mousedown");
  await expect.poll(listbox).not.toBeNull();
});

it("opens the list for a mousedown after a touch press when moving focus on, not Escape, closed it", async () => {
  await press("pointerdown", { pointerType: "touch" });
  await pressTab();
  await expect.poll(listbox).toBeNull();
  await press("mousedown");
  await expect.poll(listbox).not.toBeNull();
});
