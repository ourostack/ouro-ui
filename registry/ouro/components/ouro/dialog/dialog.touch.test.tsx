import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState, type ReactNode } from "react";
import { commands, userEvent } from "vitest/browser";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Sheet } from "@/registry/ouro/components/ouro/sheet/sheet";
import { Dialog } from "@/registry/ouro/components/ouro/dialog/dialog";
import { ConfirmDialog } from "@/registry/ouro/components/ouro/dialog/confirm-dialog";
import { pressTint } from "@/registry/ouro/lib/ouro/testing/press";
import { rotate } from "@/registry/ouro/lib/ouro/testing/rotate";

// Runs in the `touch` project: Chromium as a 390x844 phone with a coarse pointer.

let root: Root | undefined;
const nodes: Element[] = [];
afterEach(async () => {
  await act(() => root?.unmount());
  for (const node of nodes.splice(0)) node.remove();
  document.documentElement.style.fontSize = "";
  await rotate(390, 844);
});

const popup = () => document.querySelector<HTMLElement>('[data-ouro="dialog"]');
const anyPopup = () => document.querySelector<HTMLElement>("[data-ouro-presentation], [data-ouro='sheet']");
const TRIGGER = '[data-ouro="button"]';

async function mount(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  nodes.push(host);
  root = createRoot(host);
  await act(() => root!.render(node));
}

/** Waits for the open popup's entrance, then for Base UI's initial focus to land in it. */
async function opened() {
  await expect
    .poll(() => {
      const element = anyPopup();
      return Boolean(element && !element.hasAttribute("data-starting-style") && element.getAnimations().length === 0);
    })
    .toBe(true);
  await expect.poll(() => anyPopup()!.contains(document.activeElement)).toBe(true);
  return anyPopup()!;
}

const form = (
  <label>
    Name <input aria-label="Name" />
  </label>
);

describe("short centered dialogs with enlarged text", () => {
  it.each(["confirm", "dialog"] as const)("scrolls the %s question and actions by touch", async (kind) => {
    await rotate(800, 320);
    document.documentElement.style.fontSize = "200%";
    const action = vi.fn();
    const title = "Review this recipe and all of its associated notes, ingredients, instructions, revisions, and shared copies before continuing";
    await mount(kind === "confirm"
      ? <ConfirmDialog title={title} description="This action cannot be undone. Check every detail before continuing." confirmLabel="Continue" onConfirm={action} trigger={<Button>Open</Button>} />
      : <Dialog title={title} presentation="dialog" trigger={<Button>Open</Button>} footer={<div><p>Review the final notes and check the shared copies before saving your changes.</p><Button onClick={action}>Continue</Button></div>}><p>Read the complete recipe before continuing.</p></Dialog>);
    await commands.tap(TRIGGER);
    const element = await opened();
    const swipe = async (down: boolean) => {
      const bounds = element.getBoundingClientRect();
      const x = bounds.left + 20;
      const start = down ? bounds.top + 30 : bounds.bottom - 30;
      const end = down ? bounds.bottom - 30 : bounds.top + 30;
      await commands.touchStep({ type: "touchStart", x, y: start });
      try {
        await commands.touchStep({ type: "touchMove", x, y: end });
      } finally {
        await commands.touchStep({ type: "touchEnd" });
      }
    };
    for (let i = 0; i < 5; i++) await swipe(true);
    await expect.poll(() => element.scrollTop).toBe(0);
    expect(element.querySelector<HTMLElement>("[data-slot=dialog-title]")!.getBoundingClientRect().top).toBeGreaterThanOrEqual(element.getBoundingClientRect().top);
    for (let i = 0; i < 5; i++) await swipe(false);
    const button = element.querySelector<HTMLElement>('[data-ouro-part="confirm"]') ?? Array.from(element.querySelectorAll("button")).find((item) => item.textContent === "Continue")!;
    await expect.poll(() => button.getBoundingClientRect().bottom <= element.getBoundingClientRect().bottom).toBe(true);
    await commands.tap(kind === "confirm" ? '[data-ouro-part="confirm"]' : '[data-slot="dialog-footer"] button');
    expect(action).toHaveBeenCalledOnce();
    if (kind === "confirm") {
      await expect.poll(() => popup()).toBeNull();
      await commands.tap(TRIGGER);
      const reopened = await opened();
      const cancel = reopened.querySelector<HTMLElement>('[data-ouro-part="cancel"]')!;
      await expect.poll(() => cancel.getBoundingClientRect().bottom <= reopened.getBoundingClientRect().bottom).toBe(true);
      await commands.tap('[data-ouro-part="cancel"]');
      await expect.poll(() => popup()).toBeNull();
      expect(action).toHaveBeenCalledOnce();
    }
  });
});

/** What has focus, as a short label: "popup", "input", or the element's tag. */
function focusOf(popupElement: HTMLElement): string {
  const active = document.activeElement;
  if (active === popupElement) return "popup";
  if (active instanceof HTMLInputElement) return "input";
  return active?.tagName ?? "none";
}

describe("initial focus in the centered dialog (landscape phone, 844x390)", () => {
  it("focuses the popup, not the input, after a tap, so no keyboard pops up", async () => {
    await rotate(844, 390);
    await mount(<Dialog title="Edit recipe" trigger={<Button>Edit</Button>}>{form}</Dialog>);
    await commands.tap(TRIGGER);
    const element = await opened();
    expect(element.getAttribute("data-ouro-presentation")).toBe("dialog");
    expect(focusOf(element)).toBe("popup");
  });

  it("focuses the first tabbable element after a keyboard open (Enter on the trigger)", async () => {
    await rotate(844, 390);
    await mount(<Dialog title="Edit recipe" trigger={<Button>Edit</Button>}>{form}</Dialog>);
    document.querySelector<HTMLElement>(TRIGGER)!.focus();
    await userEvent.keyboard("{Enter}");
    const element = await opened();
    expect(element.getAttribute("data-ouro-presentation")).toBe("dialog");
    expect(focusOf(element)).toBe("input");
  });

  it("focuses the first tabbable element after a mouse click", async () => {
    await rotate(844, 390);
    await mount(<Dialog title="Edit recipe" trigger={<Button>Edit</Button>}>{form}</Dialog>);
    await userEvent.click(document.querySelector<HTMLElement>(TRIGGER)!);
    expect(focusOf(await opened())).toBe("input");
  });

  it("still runs the trigger's own onPointerDown", async () => {
    await rotate(844, 390);
    const types: string[] = [];
    await mount(
      <Dialog
        title="Edit recipe"
        trigger={<Button onPointerDown={(event) => types.push(event.pointerType)}>Edit</Button>}
      >
        {form}
      </Dialog>,
    );
    await commands.tap(TRIGGER);
    await opened();
    expect(types).toEqual(["touch"]);
  });
});

describe("initial focus in the sheet form: a tap keeps the keyboard down, as a plain Sheet does (390x844)", () => {
  async function focusAfter(open: "tap" | "keyboard", node: ReactNode) {
    await mount(node);
    if (open === "tap") await commands.tap(TRIGGER);
    else {
      document.querySelector<HTMLElement>(TRIGGER)!.focus();
      await userEvent.keyboard("{Enter}");
    }
    const focus = focusOf(await opened());
    await act(() => root!.unmount());
    for (const element of nodes.splice(0)) element.remove();
    return focus;
  }

  it.each(["tap", "keyboard"] as const)("after a %s open", async (open) => {
    const dialog = await focusAfter(open, <Dialog title="Edit recipe" trigger={<Button>Edit</Button>}>{form}</Dialog>);
    const sheet = await focusAfter(open, <Sheet title="Edit recipe" trigger={<Button>Edit</Button>}>{form}</Sheet>);
    expect(sheet).toBe("popup");
    expect(dialog).toBe(open === "tap" ? "popup" : "input");
  });
});

/** A controlled Dialog the app opens from its own button, as most apps do. */
function ControlledDialog({ presentation }: { presentation: "dialog" | "sheet" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-app-opener="" onClick={() => setOpen(true)}>
        Edit
      </button>
      <Dialog title="Edit recipe" presentation={presentation} open={open} onOpenChange={setOpen}>
        {form}
      </Dialog>
    </>
  );
}

const OPENER = "[data-app-opener]";

/** Opens with a real tap, or with Enter on the focused opener. */
async function openWith(open: "tap" | "keyboard") {
  if (open === "tap") await commands.tap(OPENER);
  else {
    document.querySelector<HTMLElement>(OPENER)!.focus();
    await userEvent.keyboard("{Enter}");
  }
  return opened();
}

describe("initial focus in a controlled dialog opened from the app's own button", () => {
  it("focuses the centered popup, not its first input, after a tap", async () => {
    await rotate(844, 390);
    await mount(<ControlledDialog presentation="dialog" />);
    const element = await openWith("tap");
    expect(element.getAttribute("data-ouro-presentation")).toBe("dialog");
    expect(focusOf(element)).toBe("popup");
  });

  it("focuses the centered popup's first input after a keyboard open", async () => {
    await rotate(844, 390);
    await mount(<ControlledDialog presentation="dialog" />);
    const element = await openWith("keyboard");
    expect(element.getAttribute("data-ouro-presentation")).toBe("dialog");
    expect(focusOf(element)).toBe("input");
  });

  it("focuses the centered popup's first input when a keyboard open follows a tap", async () => {
    await rotate(844, 390);
    await mount(<ControlledDialog presentation="dialog" />);
    await openWith("tap");
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => anyPopup()).toBeNull();
    const element = await openWith("keyboard");
    expect(focusOf(element)).toBe("input");
  });

  it.each(["tap", "keyboard"] as const)("focuses the sheet's %s", async (open) => {
    await mount(<ControlledDialog presentation="sheet" />);
    const element = await openWith(open);
    expect(element.getAttribute("data-ouro-presentation")).toBe("sheet");
    expect(focusOf(element)).toBe(open === "tap" ? "popup" : "input");
  });
});

describe("initial focus in a controlled sheet follows the last press's pointer type", () => {
  it.each([
    ["touch", "popup"],
    ["pen", "popup"],
    ["mouse", "input"],
  ] as const)("after a %s press, then a click that opens it, focuses the %s", async (pointerType, expected) => {
    await mount(<ControlledDialog presentation="sheet" />);
    document.dispatchEvent(new PointerEvent("pointerdown", { pointerType, bubbles: true }));
    document.querySelector<HTMLElement>(OPENER)!.click();
    const element = await opened();
    expect(element.getAttribute("data-ouro-presentation")).toBe("sheet");
    expect(focusOf(element)).toBe(expected);
  });

  it("focuses a triggered sheet's first input when a click opens it after an unrelated touch", async () => {
    await mount(
      <Dialog title="Edit recipe" trigger={<Button>Edit</Button>}>
        {form}
      </Dialog>,
    );
    document.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "touch", bubbles: true }));
    document.querySelector<HTMLElement>(TRIGGER)!.click();
    const element = await opened();
    expect(element.getAttribute("data-ouro-presentation")).toBe("sheet");
    expect(focusOf(element)).toBe("input");
  });
});

it("gives the centered dialog's close button a 44px hit area on a coarse pointer", async () => {
  expect(matchMedia("(pointer: coarse)").matches).toBe(true);
  const host = document.createElement("div");
  document.body.append(host);
  nodes.push(host);
  root = createRoot(host);
  await act(() =>
    root!.render(
      <Dialog title="Edit recipe" presentation="dialog" trigger={<Button>Edit</Button>}>
        Body
      </Dialog>,
    ),
  );
  await userEvent.click(host.querySelector<HTMLElement>('[data-ouro="button"]')!);
  await expect
    .poll(() => {
      const element = popup();
      return Boolean(element && !element.hasAttribute("data-starting-style") && element.getAnimations().length === 0);
    })
    .toBe(true);

  const close = popup()!.querySelector<HTMLElement>("[data-ouro-dialog-close]")!;
  const rect = close.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const hits = (x: number, y: number) => document.elementFromPoint(x, y)?.closest("[data-ouro-dialog-close]") === close;

  // The visible button is smaller than 44px, so the probes below land outside it.
  expect(rect.width).toBeLessThan(44);
  expect(rect.height).toBeLessThan(44);
  // 2px outside the visible box on every side, still inside the 44px target.
  expect(hits(cx, rect.top - 2)).toBe(true);
  expect(hits(cx, rect.bottom + 2)).toBe(true);
  expect(hits(rect.left - 2, cy)).toBe(true);
  expect(hits(rect.right + 2, cy)).toBe(true);
  // Outside 44px it does not reach.
  expect(hits(cx - 23, cy)).toBe(false);
});

describe("Dialog close button pressed (landscape phone, 844x390)", () => {
  it.each(["no-preference", "reduce"] as const)("tints on pointer-down from the press alone, with motion %s", async (motion) => {
    await commands.emulateMedia({ reducedMotion: motion });
    await rotate(844, 390);
    await mount(
      <Dialog title="Edit recipe" presentation="dialog" trigger={<Button>Edit</Button>}>
        Body
      </Dialog>,
    );
    await commands.tap(TRIGGER);
    await opened();
    const { rest, pressed, active } = await pressTint(popup()!.querySelector<HTMLElement>("[data-ouro-dialog-close]")!);
    expect(active).toBe(true);
    expect(pressed).not.toBe(rest);
    await commands.emulateMedia({ reducedMotion: "no-preference" });
  });
});
