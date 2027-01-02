import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { commands } from "vitest/browser";
import { OuroScreen, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

it("confirms a screen question by touch once while busy and still accepts cancellation", async () => {
  const tree = (busy = false, open = true): ComposedNode => ({
    id: "recipes", component: "Screen.Page", props: { title: "Recipes" },
    children: open ? [{
      id: "sure", component: "Screen.ConfirmDialog",
      props: { title: "Delete recipe?", confirmLabel: "Delete", busy }, children: [],
    }] : [],
  });
  let answer!: (tree: ComposedNode) => void;
  const onEvent = vi.fn<OuroScreenProps["onEvent"]>((message) => message.event === "confirm"
    ? new Promise<ComposedNode>((resolve) => { answer = resolve; }) : tree(false, false));
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<OuroScreen catalog={screenCatalog()} components={{}} tree={tree()} onEvent={onEvent} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />));
    expect(matchMedia("(pointer: coarse)").matches).toBe(true);
    for (const part of ["confirm", "confirm-close"]) {
      const button = document.querySelector<HTMLButtonElement>(`[data-ouro-part="${part}"]`)!;
      const box = button.getBoundingClientRect();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await commands.tap('[data-ouro-part="confirm"]');
    await expect.poll(() => onEvent.mock.calls.length).toBe(1);
    const box = document.querySelector<HTMLButtonElement>('[data-ouro-part="confirm"]')!.getBoundingClientRect();
    try {
      await commands.touchStep({ type: "touchStart", x: box.x + box.width / 2, y: box.y + box.height / 2 });
    } finally {
      await commands.touchStep({ type: "touchEnd" });
    }
    expect(onEvent).toHaveBeenCalledTimes(1);
    await commands.tap('[data-ouro-part="confirm-close"]');
    await act(async () => answer(tree(true)));
    await expect.poll(() => onEvent.mock.calls.map(([message]) => message)).toEqual([
      { id: "sure", event: "confirm", origin: "pointer" },
      { id: "sure", event: "close", origin: "pointer" },
    ]);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
