import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { ConfirmDialog } from "@/registry/ouro/components/ouro/dialog/confirm-dialog";
import { Dialog } from "@/registry/ouro/components/ouro/dialog/dialog";
import { Sheet } from "@/registry/ouro/components/ouro/sheet/sheet";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import confirmDialogSpec from "./fixtures/hx-components/confirm-dialog.spec.json";
import dialogSpec from "./fixtures/hx-components/dialog.spec.json";
import sheetSpec from "./fixtures/hx-components/sheet.spec.json";

// focus.order for the overlays: opened from a trigger, Tab and Shift+Tab visit each stop core's spec declares, and stay inside.

interface Stop {
  role?: string;
  name?: string;
  slot?: string;
}
interface Case {
  id: string;
  props: Record<string, unknown>;
  slots?: Record<string, string> | null;
  focusOrder: Stop[];
}

const trigger = <Button>Open</Button>;

const overlays: Record<string, { cases: Case[]; render: (c: Case) => ReactNode }> = {
  dialog: {
    cases: dialogSpec.cases as Case[],
    render: (c) => (
      <Dialog
        title={String(c.props.title)}
        hideTitle={c.props.hideTitle === true}
        description={c.props.description as string | undefined}
        closeLabel={c.props.closeLabel as string | undefined}
        footer={c.slots?.footer ? <button data-slot="footer">{c.slots.footer}</button> : undefined}
        trigger={trigger}
      >
        {c.slots ? <button data-slot="content">{c.slots.content}</button> : null}
      </Dialog>
    ),
  },
  sheet: {
    cases: sheetSpec.cases as Case[],
    render: (c) => (
      <Sheet
        title={String(c.props.title)}
        side={c.props.side as "bottom"}
        modal={c.props.modal as boolean | undefined}
        footer={c.slots?.footer ? <button data-slot="footer">{c.slots.footer}</button> : undefined}
        trigger={trigger}
      >
        {c.slots ? <button data-slot="content">{c.slots.content}</button> : null}
      </Sheet>
    ),
  },
  "confirm-dialog": {
    cases: confirmDialogSpec.cases as Case[],
    render: (c) => (
      <ConfirmDialog
        title={String(c.props.title)}
        description={c.props.description as string | undefined}
        confirmLabel={String(c.props.confirmLabel)}
        tone={c.props.tone as "destructive" | undefined}
        onConfirm={() => {}}
        trigger={trigger}
      />
    ),
  },
};

const roots: Root[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  document.body.replaceChildren();
});

function describeStop(element: Element, expected: Stop): Stop {
  if (expected.slot) return { slot: element.closest("[data-slot]")?.getAttribute("data-slot") ?? "none" };
  return { role: element.getAttribute("role") ?? "button", name: (element.getAttribute("aria-label") ?? element.textContent ?? "").replace(/\s+/g, " ").trim() };
}

describe("core's HX overlay cases", () => {
  for (const [name, { cases, render }] of Object.entries(overlays)) {
    for (const c of cases) {
      it(`${name}/${c.id} takes focus in the order core declares, forwards and back, and holds it inside`, async () => {
        await page.viewport(1024, 800);
        const host = document.createElement("div");
        document.body.append(host);
        const root = createRoot(host);
        roots.push(root);
        await act(async () => root.render(render(c)));
        await userEvent.click(page.getByRole("button", { name: "Open" }));
        const popup = () => document.querySelector<HTMLElement>("[data-open][role=dialog], [data-open][role=alertdialog]")!;
        await expect.poll(() => popup()?.contains(document.activeElement)).toBe(true);
        await expect.poll(() => popup().getAnimations().length).toBe(0);

        const expected = c.focusOrder;
        const inPopup = () => popup().contains(document.activeElement);
        // Start from the popup itself so the walk covers every stop, whatever takes initial focus.
        popup().focus();
        const forward: Stop[] = [];
        for (const stop of expected) {
          await pressTab();
          expect(inPopup(), `a stop for ${JSON.stringify(stop)} inside the popup`).toBe(true);
          forward.push(describeStop(document.activeElement!, stop));
        }
        expect(forward).toEqual(expected.map((stop) => (stop.slot ? { slot: stop.slot } : stop)));
        if (name !== "sheet" || c.props.modal !== false) {
          await pressTab();
          // WebKit hands focus back through the focus guards a task later.
          await expect.poll(() => inPopup() && !document.activeElement!.hasAttribute("data-base-ui-focus-guard") && !document.activeElement!.hasAttribute("data-floating-ui-focus-guard"), { message: "Tab past the last stop stays inside the popup" }).toBe(true);
          await pressTab({ shift: true });
          const last = expected[expected.length - 1]!;
          await expect.poll(() => describeStop(document.activeElement!, last)).toEqual(last.slot ? { slot: last.slot } : last);
        }
        for (const stop of [...expected].reverse().slice(1)) {
          await pressTab({ shift: true });
          expect(describeStop(document.activeElement!, stop)).toEqual(stop.slot ? { slot: stop.slot } : stop);
        }
      });
    }
  }
});
