import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, page } from "vitest/browser";
import { OuroScreen, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const base = () => node("recipe", "Screen.Page", { title: "Recipe" }, [node("edit", "Screen.Button", { label: "Edit" })]);
const opened = (height = "content", extra: ComposedNode[] = []) => ({
  ...base(),
  children: [...base().children, node("sheet", "Screen.Sheet", { title: "Edit recipe", height }, [
    ...extra, node("save", "Screen.Button", { label: "Save" }),
  ])],
});
const catalog = screenCatalog({});
let root: Root | undefined;
let host: HTMLElement | undefined;

async function mount(tree: ComposedNode, onEvent: OuroScreenProps["onEvent"]) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const render = (tree: ComposedNode) => act(async () => root!.render(<OuroScreen catalog={catalog} tree={tree} onEvent={onEvent} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />));
  await render(tree);
  return { render };
}

async function settled(popup: HTMLElement) {
  await expect.poll(() => !popup.hasAttribute("data-starting-style") && popup.getAnimations().length === 0).toBe(true);
}

function grip(popup: HTMLElement): [number, number] {
  const rect = popup.getBoundingClientRect();
  return [rect.left + rect.width / 2, rect.top + 12];
}

afterEach(async () => {
  await commands.touchStep({ type: "touchEnd" });
  await act(async () => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe("OuroScreen native sheets with touch", () => {
  it("dismisses by a real finger drag, reports one native close and reopens only after its answer", async () => {
    const tree = opened();
    let answer!: (tree: ComposedNode) => void;
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => new Promise((resolve) => { answer = resolve; }));
    await mount(tree, onEvent);
    const dialog = page.getByRole("dialog", { name: "Edit recipe" });
    await expect.element(dialog).toBeVisible();
    const popup = dialog.element() as HTMLElement;
    await settled(popup);
    const from = grip(popup);
    try {
      await commands.touchStep({ type: "touchStart", x: from[0], y: from[1] });
      await commands.touchStep({ type: "touchMove", x: from[0], y: from[1] + 20 });
      await commands.touchStep({ type: "touchMove", x: from[0], y: innerHeight - 4 });
      await expect.poll(() => popup.hasAttribute("data-swiping")).toBe(true);
      await expect.poll(() => popup.getBoundingClientRect().top - (from[1] - 12)).toBeGreaterThan(popup.offsetHeight / 2);
    } finally {
      await commands.touchStep({ type: "touchEnd" });
    }
    await expect.poll(() => onEvent.mock.calls.length).toBe(1);
    expect(onEvent.mock.calls[0]![0]).toEqual({ id: "sheet", event: "close" });
    await expect.poll(() => page.getByRole("dialog").elements().length).toBe(0);
    await act(async () => answer(tree));
    await expect.element(dialog).toBeVisible();
    expect(onEvent).toHaveBeenCalledTimes(1);
  });

  it("drags a partial sheet to its full stop and keeps that stop when height and content update", async () => {
    const tree = opened("partial");
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => tree);
    const { render } = await mount(tree, onEvent);
    const popup = page.getByRole("dialog", { name: "Edit recipe" }).element() as HTMLElement;
    await settled(popup);
    expect(Math.abs(innerHeight - popup.getBoundingClientRect().top - innerHeight * 0.7)).toBeLessThanOrEqual(2);
    const from = grip(popup);
    try {
      await commands.touchStep({ type: "touchStart", x: from[0], y: from[1] });
      await commands.touchStep({ type: "touchMove", x: from[0], y: from[1] - 20 });
      await commands.touchStep({ type: "touchMove", x: from[0], y: 12 });
      await expect.poll(() => popup.hasAttribute("data-swiping")).toBe(true);
      await expect.poll(() => popup.getBoundingClientRect().top).toBeLessThan(innerHeight * 0.1);
    } finally {
      await commands.touchStep({ type: "touchEnd" });
    }
    await settled(popup);
    await expect.poll(() => innerHeight - popup.getBoundingClientRect().top).toBeGreaterThan(innerHeight * 0.9);
    const top = popup.getBoundingClientRect().top;
    await render(opened("content", [node("more", "Text", { text: "The updated ingredients remain in this sheet." })]));
    await settled(popup);
    expect(page.getByRole("dialog", { name: "Edit recipe" }).element()).toBe(popup);
    expect(Math.abs(popup.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
    await expect.element(page.getByText("The updated ingredients remain in this sheet.")).toBeVisible();
    expect(onEvent).not.toHaveBeenCalled();
  });
});
