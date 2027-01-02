import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { OuroScreen, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const like = () => node("like", "Screen.Button", { label: "Like" });
const question = (props: ComposedNode["props"] = {}) => node("sure", "Screen.ConfirmDialog", { title: "Delete recipe?", confirmLabel: "Delete", description: "This cannot be undone.", ...props });
const recipes = (children = [like(), question()]) => node("recipes", "Screen.Page", { title: "Recipes" }, children);
const catalog = screenCatalog({});
const hosts: HTMLElement[] = [];
const roots: Root[] = [];

function nativeButton(name: string): HTMLButtonElement {
  const element = page.getByRole("button", { name, exact: true }).element();
  if (!(element instanceof HTMLButtonElement)) throw new Error(`${name} is not a native button.`);
  return element;
}

async function mount(tree: ComposedNode, onEvent: OuroScreenProps["onEvent"] = () => tree) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const publish = (tree: ComposedNode) => root.render(<OuroScreen catalog={catalog} components={{}} tree={tree} onEvent={onEvent} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />);
  const render = (tree: ComposedNode) => act(async () => publish(tree));
  await render(tree);
  return { render, publish };
}

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
});

describe("OuroScreen confirmations", () => {
  it("keeps cancel and confirmation open until an answering tree removes the question", async () => {
    const tree = recipes();
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => tree);
    const { render } = await mount(tree, onEvent);
    const dialog = page.getByRole("alertdialog", { name: "Delete recipe?" });
    await expect.element(dialog).toBeVisible();
    expect(document.activeElement).toBe(page.getByRole("button", { name: "Cancel" }).element());
    await userEvent.click(page.getByRole("button", { name: "Cancel" }));
    await expect.element(dialog).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Delete", exact: true }));
    await expect.element(dialog).toBeVisible();
    expect(onEvent.mock.calls.map(([message]) => message.event)).toEqual(["close", "confirm"]);
    await render(recipes([like()]));
    expect(page.getByRole("alertdialog").elements()).toEqual([]);
  });

  it("adds no gap to the page and returns focus to the control that opened it", async () => {
    const base = recipes([like()]);
    const opened = recipes();
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>((event) => event.id === "like" ? opened : base);
    await mount(base, onEvent);
    const button = page.getByRole("button", { name: "Like" }).element();
    const column = button.parentElement!;
    const height = column.getBoundingClientRect().height;
    await userEvent.click(page.getByRole("button", { name: "Like" }));
    await expect.element(page.getByRole("alertdialog")).toBeVisible();
    expect(column.getBoundingClientRect().height).toBe(height);
    await userEvent.click(page.getByRole("button", { name: "Cancel" }));
    await expect.poll(() => document.activeElement).toBe(button);
  });

  it("keeps a busy confirmation's width and focus, refusing another yes while cancel still works", async () => {
    const tree = recipes();
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => recipes([like()]));
    const { render } = await mount(tree, onEvent);
    const button = page.getByRole("button", { name: "Delete", exact: true });
    const element = nativeButton("Delete");
    element.focus();
    const width = element.getBoundingClientRect().width;
    await render(recipes([like(), question({ busy: true })]));
    expect(button.element()).toBe(element);
    expect(document.activeElement).toBe(element);
    await expect.element(button).toHaveAttribute("aria-busy", "true");
    expect(Math.abs(element.getBoundingClientRect().width - width)).toBeLessThanOrEqual(1);
    await userEvent.keyboard("{Enter}");
    await act(async () => element.click());
    expect(onEvent).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole("button", { name: "Cancel" }));
    expect(onEvent.mock.calls[0]![0].event).toBe("close");
    expect(page.getByRole("alertdialog").elements()).toEqual([]);
  });

  it("sends keyboard cancellation while busy and leaves outside presses alone", async () => {
    const tree = recipes([like(), question({ busy: true })]);
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => tree);
    await mount(tree, onEvent);
    await userEvent.click(document.body, { position: { x: 2, y: 2 } });
    expect(onEvent).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    expect(onEvent.mock.calls[0]![0]).toMatchObject({ id: "sure", event: "close", origin: "keyboard" });
    await expect.element(page.getByRole("alertdialog")).toBeVisible();
  });

  it("suppresses a second confirmation in the same turn and still queues cancellation", async () => {
    let answer!: (tree: ComposedNode) => void;
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>((event) => event.event === "confirm"
      ? new Promise<ComposedNode>((resolve) => { answer = resolve; }) : recipes([like()]));
    await mount(recipes(), onEvent);
    const button = nativeButton("Delete");
    await act(async () => { button.click(); button.click(); });
    expect(onEvent).toHaveBeenCalledTimes(1);
    await expect.element(page.getByRole("button", { name: "Delete", exact: true })).toHaveAttribute("aria-busy", "true");
    await userEvent.click(page.getByRole("button", { name: "Cancel" }));
    await expect.element(page.getByRole("alertdialog")).toBeVisible();
    await act(async () => answer(recipes([like(), question({ busy: true })])));
    expect(onEvent.mock.calls.map(([message]) => message.event)).toEqual(["confirm", "close"]);
    expect(page.getByRole("alertdialog").elements()).toEqual([]);
  });

  it("exposes a changed description for another announcement without replacing the question", async () => {
    const { render } = await mount(recipes());
    const dialog = page.getByRole("alertdialog").element();
    const description = dialog.querySelector('[data-slot="dialog-description"]')!;
    expect(description.getAttribute("aria-live")).toBe("polite");
    await render(recipes([like(), question({ description: "The recipe was not deleted. Try again." })]));
    expect(page.getByRole("alertdialog").element()).toBe(dialog);
    expect(description.textContent).toBe("The recipe was not deleted. Try again.");
  });

  it("refuses a yes whose exact question changed after the press, but accepts no", async () => {
    const tree = recipes();
    const changed = recipes([like(), question({ title: "Delete 5 recipes?" })]);
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => changed);
    const { publish } = await mount(tree, onEvent);
    const button = nativeButton("Delete");
    await act(async () => {
      button.click();
      flushSync(() => publish(changed));
    });
    expect(onEvent).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole("button", { name: "Cancel" }));
    expect(onEvent.mock.calls[0]![0].event).toBe("close");
  });

  it("keeps the last question on top and the one beneath it out of reach", async () => {
    const second = node("leave", "Screen.ConfirmDialog", { title: "Leave the group?", confirmLabel: "Leave" });
    const tree = recipes([like(), question(), second]);
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => tree);
    await mount(tree, onEvent);
    await expect.element(page.getByRole("alertdialog", { name: "Leave the group?" })).toBeVisible();
    expect(page.getByRole("alertdialog", { name: "Delete recipe?" }).elements()).toEqual([]);
    expect(page.getByRole("button", { name: "Delete", exact: true }).elements()).toEqual([]);
    expect(onEvent).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole("button", { name: "Leave", exact: true }));
    expect(onEvent.mock.calls[0]![0]).toMatchObject({ id: "leave", event: "confirm" });
  });

  it("keeps a hidden tab's question out of reach and hands focus back to the current navigation", async () => {
    const tree = (current: string) => node("main", "Screen.TabView", { label: "Main", current }, [
      node("a", "Screen.Tab", { label: "Recipes" }, [recipes()]),
      node("b", "Screen.Tab", { label: "Me" }, [node("me", "Screen.Page", { title: "Me" })]),
    ]);
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => tree("b"));
    const { render } = await mount(tree("b"), onEvent);
    expect(page.getByRole("alertdialog").elements()).toEqual([]);
    await render(tree("a"));
    await expect.element(page.getByRole("alertdialog")).toBeVisible();
    await render(tree("b"));
    await expect.poll(() => page.getByRole("alertdialog").elements()).toEqual([]);
    await expect.poll(() => document.activeElement).toBe(page.getByRole("button", { name: "Me", exact: true }).element());
    expect(onEvent).not.toHaveBeenCalled();
  });
});
