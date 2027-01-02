import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState, type ReactNode } from "react";
import { commands } from "vitest/browser";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { ConfirmDialog } from "@/registry/ouro/components/ouro/dialog/confirm-dialog";
import { rotate } from "@/registry/ouro/lib/ouro/testing/rotate";

// Runs in the `touch` project: Chromium as a 390x844 phone with a coarse pointer.

let root: Root | undefined;
const nodes: Element[] = [];
afterEach(async () => {
  await act(() => root?.unmount());
  for (const node of nodes.splice(0)) node.remove();
  document.documentElement.style.fontSize = "";
});

async function mount(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  nodes.push(host);
  root = createRoot(host);
  await act(() => root!.render(node));
}

/** Waits for the open popup's entrance, then for the focus it moves to Cancel. */
async function cancelFocused() {
  await expect
    .poll(() => {
      const element = document.querySelector<HTMLElement>('[data-ouro="dialog"]');
      return Boolean(element && !element.hasAttribute("data-starting-style") && element.getAnimations().length === 0);
    })
    .toBe(true);
  await expect.poll(() => document.activeElement?.textContent).toBe("Cancel");
}

/** A controlled ConfirmDialog the app opens from its own button. */
function ControlledConfirm() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-app-opener="" onClick={() => setOpen(true)}>
        Delete
      </button>
      <ConfirmDialog title="Delete recipe?" confirmLabel="Delete" onConfirm={() => {}} open={open} onOpenChange={setOpen} />
    </>
  );
}

describe("ConfirmDialog initial focus after a tap", () => {
  it("focuses Cancel when its trigger is tapped", async () => {
    await mount(<ConfirmDialog title="Delete recipe?" confirmLabel="Delete" onConfirm={() => {}} trigger={<Button>Delete</Button>} />);
    await commands.tap('[data-ouro="button"]');
    await cancelFocused();
  });

  describe("ConfirmDialog in a short window with enlarged text", () => {
    it("scrolls the question and actions by touch, then confirms or cancels", async () => {
      await rotate(800, 320);
      document.documentElement.style.fontSize = "200%";
      const action = vi.fn();
      const title = "Review this recipe and all of its associated notes, ingredients, instructions, revisions, and shared copies before continuing";
      try {
        await mount(
          <ConfirmDialog
            title={title}
            description="This action cannot be undone. Check every detail before continuing."
            confirmLabel="Continue"
            onConfirm={action}
            trigger={<Button>Open</Button>}
          />,
        );
        await commands.tap('[data-ouro="button"]');
        const element = document.querySelector<HTMLElement>('[data-ouro="dialog"]')!;
        await cancelFocused();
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
        const confirm = element.querySelector<HTMLElement>('[data-ouro-part="confirm"]')!;
        await expect.poll(() => confirm.getBoundingClientRect().bottom <= element.getBoundingClientRect().bottom).toBe(true);
        await commands.tap('[data-ouro-part="confirm"]');
        expect(action).toHaveBeenCalledOnce();
        await expect.poll(() => document.querySelector('[data-ouro="dialog"]')).toBeNull();
        await commands.tap('[data-ouro="button"]');
        await cancelFocused();
        await commands.tap('[data-ouro-part="cancel"]');
        await expect.poll(() => document.querySelector('[data-ouro="dialog"]')).toBeNull();
        expect(action).toHaveBeenCalledOnce();
      } finally {
        document.documentElement.style.fontSize = "";
        await rotate(390, 844);
      }
    });
  });

  it("focuses Cancel when the app's own button is tapped, as with its trigger", async () => {
    await mount(<ControlledConfirm />);
    await commands.tap("[data-app-opener]");
    await cancelFocused();
  });
});
