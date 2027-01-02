import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { OuroScreen, type OuroScreenPartProps, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props: component === "App.Draft" ? { label: "Draft", ...props } : props, children });
const button = (id = "open", label = "Edit") => node(id, "Screen.Button", { label });
const sheet = (children = [button("save", "Save")], props: ComposedNode["props"] = {}) => node("edit", "Screen.Sheet", { title: "Edit recipe", ...props }, children);
const recipe = (children = [button(), sheet()]) => node("recipe", "Screen.Page", { title: "Recipe" }, children);
const question = () => node("sure", "Screen.ConfirmDialog", { title: "Delete recipe?", confirmLabel: "Delete", cancelLabel: "Keep" });
const catalog = screenCatalog({
  "App.Draft": {
    description: "A typed draft.",
    namedBy: "label",
    props: { label: { description: "The field name.", required: true, type: { kind: "string" } }, children: { description: "Content.", type: { kind: "children" } } },
    events: { change: { description: "The draft changed.", value: { text: { description: "Typed text.", type: "string" } } } },
  },
});
const components = {
  "App.Draft": ({ children, emit }: OuroScreenPartProps) => <div><label>Draft<input data-test-harness="" onChange={(event) => emit("change", { text: event.target.value })} /></label>{children}</div>,
};
const roots: Root[] = [];
const hosts: HTMLElement[] = [];

async function mount(tree: ComposedNode, onEvent: OuroScreenProps["onEvent"] = () => tree) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const render = (tree: ComposedNode) => act(async () => root.render(<OuroScreen tree={tree} catalog={catalog} components={components} onEvent={onEvent} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />));
  await render(tree);
  return { render };
}

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

describe("OuroScreen native sheets", () => {
  it("takes no page space, fixes footer actions and restores the pointer opener", async () => {
    const base = recipe([button()]);
    const opened = recipe([button(), sheet([node("copy", "Text", { text: "Change the recipe." }), button("save", "Save")], { footer: ["save"] })]);
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>((event) => event.id === "open" ? opened : base);
    await mount(base, onEvent);
    const opener = page.getByRole("button", { name: "Edit", exact: true }).element();
    const column = opener.parentElement!;
    const height = column.getBoundingClientRect().height;
    await userEvent.click(opener);
    await expect.element(page.getByRole("dialog", { name: "Edit recipe" })).toBeVisible();
    expect(column.getBoundingClientRect().height).toBe(height);
    expect(page.getByRole("button", { name: "Save" }).element().closest('[data-slot="sheet-footer"]')).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => page.getByRole("dialog").elements().length).toBe(0);
    await expect.poll(() => document.activeElement).toBe(opener);
    expect(onEvent.mock.calls.map(([event]) => [event.id, event.event])).toEqual([["open", "press"], ["edit", "close"]]);
  });

  it("hears App fields in the portal and queues close after typing, staying closed until an unchanged answer reopens", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const tree = recipe([button(), sheet([node("draft", "App.Draft")])]);
    let finishField!: (tree: ComposedNode) => void;
    let finishClose!: (tree: ComposedNode) => void;
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>((event) => new Promise((resolve) => {
      if (event.event === "change") finishField = resolve;
      else finishClose = resolve;
    }));
    await mount(tree, onEvent);
    await userEvent.fill(page.getByLabelText("Draft"), "A");
    expect(onEvent.mock.calls[0]![0]).toMatchObject({ id: "draft", event: "change", value: { text: "A" } });
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => page.getByRole("dialog").elements().length).toBe(0);
    expect(onEvent).toHaveBeenCalledTimes(1);
    await act(async () => finishField(tree));
    await expect.poll(() => onEvent.mock.calls.length).toBe(2);
    expect(onEvent.mock.calls[1]![0]).toMatchObject({ id: "edit", event: "close" });
    expect(page.getByRole("dialog").elements()).toEqual([]);
    await act(async () => finishClose(tree));
    await expect.element(page.getByRole("dialog", { name: "Edit recipe" })).toBeVisible();
  });

  it("owns a native question inside an App child without hiding both modal roots", async () => {
    const tree = recipe([button(), sheet([node("draft", "App.Draft", {}, [question()])])]);
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => recipe([button(), sheet([node("draft", "App.Draft")])]));
    await mount(tree, onEvent);
    const popup = page.getByRole("alertdialog", { name: "Delete recipe?" });
    await expect.element(popup).toBeVisible();
    expect(popup.element().closest("[aria-hidden=true]")).toBeNull();
    expect(popup.element().closest('[data-base-ui-portal]')?.parentElement?.closest('[data-base-ui-portal]')).not.toBeNull();
    await userEvent.click(page.getByRole("button", { name: "Delete", exact: true }));
    expect(onEvent.mock.calls[0]![0]).toMatchObject({ id: "sure", event: "confirm" });
    await expect.element(page.getByRole("dialog", { name: "Edit recipe" })).toBeVisible();
    await userEvent.fill(page.getByLabelText("Draft"), "Still editable");
    expect(onEvent.mock.calls[1]![0].event).toBe("change");
  });

  it("keeps a reintroduced sheet closed after its original instance left until the queued close settles", async () => {
    const tree = recipe();
    let finish!: (tree: ComposedNode) => void;
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => new Promise((resolve) => { finish = resolve; }));
    const { render } = await mount(tree, onEvent);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => page.getByRole("dialog").elements().length).toBe(0);
    await render(recipe([button()]));
    await expect.poll(() => document.querySelector('[data-slot="sheet-portal"]')).toBeNull();
    await render(tree);
    expect(page.getByRole("dialog").elements()).toEqual([]);
    await act(async () => finish(tree));
    await expect.element(page.getByRole("dialog", { name: "Edit recipe" })).toBeVisible();
    expect(onEvent.mock.calls.map(([event]) => [event.id, event.event])).toEqual([["edit", "close"]]);
  });

  it("keeps an App draft while moving within a sheet but starts anew across its portal boundary", async () => {
    const draft = node("draft", "App.Draft");
    const { render } = await mount(recipe([button(), sheet([node("first", "Stack", {}, [draft]), node("second", "Stack")])]));
    const field = page.getByLabelText("Draft");
    await userEvent.fill(field, "Saved inside");
    const original = field.element();
    await render(recipe([button(), sheet([node("first", "Stack"), node("second", "Stack", {}, [draft])])]));
    expect(field.element()).toBe(original);
    expect((field.element() as HTMLInputElement).value).toBe("Saved inside");
    await render(recipe([button(), draft, sheet()]));
    await expect.poll(() => document.querySelectorAll('input[data-test-harness]').length).toBe(1);
    const outside = document.querySelector<HTMLInputElement>('input[data-test-harness]')!;
    expect(outside).not.toBe(original);
    expect(outside.value).toBe("");
    await render(recipe([button(), sheet([draft])]));
    expect(field.element()).not.toBe(outside);
    expect((field.element() as HTMLInputElement).value).toBe("");
  });

  it("excludes a dismissed sheet from the next press's drawing without invalidating earlier field events", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const tree = recipe([button(), sheet([node("draft", "App.Draft")])]);
    const base = recipe([button()]);
    let finishClose!: (tree: ComposedNode) => void;
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>((event) => event.event === "close"
      ? new Promise((resolve) => { finishClose = resolve; }) : event.event === "change" ? tree : base);
    await mount(tree, onEvent);
    await userEvent.fill(page.getByLabelText("Draft"), "A");
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => page.getByRole("dialog").elements().length).toBe(0);
    await userEvent.click(page.getByRole("button", { name: "Edit", exact: true }));
    expect(onEvent).toHaveBeenCalledTimes(2);
    await act(async () => finishClose(base));
    await expect.poll(() => onEvent.mock.calls.length).toBe(3);
    expect(onEvent.mock.calls.map(([event]) => [event.id, event.event])).toEqual([["draft", "change"], ["edit", "close"], ["open", "press"]]);
  });

  it("removes moved App ownership from a leaving sheet and releases the shared observer only after the final list", async () => {
    const draft = node("draft", "App.Draft");
    const tree = recipe([button(), sheet([draft])]);
    const base = recipe([button(), draft]);
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => base);
    const { render } = await mount(tree, onEvent);
    await render(base);
    await expect.poll(() => page.getByRole("dialog").elements().length).toBe(0);
    expect(page.getByLabelText("Draft").elements()).toHaveLength(1);
    await userEvent.fill(page.getByLabelText("Draft"), "Moved");
    expect(onEvent.mock.calls[0]![0]).toMatchObject({ id: "draft", event: "change", value: { text: "Moved" } });
  });

  it("draws a child sheet above its real parent and leaves that parent usable on close", async () => {
    const inner = node("child", "Screen.Sheet", { title: "Choose ingredients" }, [button("pick", "Pick")]);
    const tree = recipe([button(), sheet([button("save", "Save"), inner])]);
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => recipe());
    await mount(tree, onEvent);
    const dialog = page.getByRole("dialog", { name: "Choose ingredients" });
    await expect.element(dialog).toBeVisible();
    expect(dialog.element().closest("[aria-hidden=true]")).toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(onEvent.mock.calls[0]![0]).toMatchObject({ id: "child", event: "close" });
    await expect.element(page.getByRole("dialog", { name: "Edit recipe" })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Save" }));
    expect(onEvent.mock.calls[1]![0]).toMatchObject({ id: "save", event: "press" });
  });

  it("hides a cached sheet portal until its tab is chosen and refuses events absent from the newest tree", async () => {
    const tab = (id: string, children: ComposedNode[]) => node(id, "Screen.Tab", { label: id, icon: "list" }, children);
    const other = node("other", "Screen.Page", { title: "Other" }, [button("other-button", "Other action")]);
    const tabs = (current: string, first: ComposedNode[]) => node("main", "Screen.TabView", { label: "Main", current }, [tab("first", first), tab("second", [other])]);
    const initial = tabs("second", [recipe()]);
    const omitted = tabs("second", []);
    let answer!: (tree: ComposedNode) => void;
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => new Promise((resolve) => { answer = resolve; }));
    const { render } = await mount(initial, onEvent);
    expect(page.getByRole("dialog").elements()).toEqual([]);
    await render(omitted);
    await userEvent.click(page.getByRole("button", { name: "first", exact: true }));
    await expect.element(page.getByRole("dialog", { name: "Edit recipe" })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Save", exact: true }));
    await act(async () => answer(tabs("first", [recipe([button()])])));
    expect(onEvent.mock.calls.map(([event]) => [event.id, event.event])).toEqual([["main", "select"]]);
  });

  it("keeps an open sheet's stops when its height changes while content adapts", async () => {
    await page.viewport(390, 844);
    const { render } = await mount(recipe([button(), sheet([button("save", "Save")], { height: "partial" })]));
    const dialog = page.getByRole("dialog", { name: "Edit recipe" });
    await expect.element(dialog).toBeVisible();
    const popup = dialog.element();
    await expect.poll(() => popup.getAnimations().every((animation) => animation.playState === "finished")).toBe(true);
    const offset = getComputedStyle(popup).getPropertyValue("--drawer-snap-point-offset");
    await render(recipe([button(), sheet([node("more", "Text", { text: "More content" }), button("save", "Save")], { height: "full" })]));
    expect(dialog.element()).toBe(popup);
    expect(getComputedStyle(popup).getPropertyValue("--drawer-snap-point-offset")).toBe(offset);
    await expect.element(page.getByText("More content")).toBeVisible();
  });

  it.each(["content", "partial", "full"])("opens at its native %s height", async (height) => {
    await page.viewport(390, 844);
    await mount(recipe([button(), sheet([button("save", "Save")], { height })]));
    const popup = page.getByRole("dialog", { name: "Edit recipe" }).element() as HTMLElement;
    await expect.poll(() => !popup.hasAttribute("data-starting-style") && popup.getAnimations().length === 0).toBe(true);
    const visibleHeight = innerHeight - popup.getBoundingClientRect().top;
    if (height === "content") expect(visibleHeight).toBeLessThan(innerHeight * 0.5);
    else if (height === "partial") expect(Math.abs(visibleHeight - innerHeight * 0.7)).toBeLessThanOrEqual(2);
    else expect(visibleHeight).toBeGreaterThan(innerHeight * 0.9);
  });

  it("adapts content height to new text without replacing the open popup", async () => {
    await page.viewport(390, 844);
    const { render } = await mount(recipe([button(), sheet()]));
    const popup = page.getByRole("dialog", { name: "Edit recipe" }).element() as HTMLElement;
    await expect.poll(() => !popup.hasAttribute("data-starting-style") && popup.getAnimations().length === 0).toBe(true);
    const height = popup.getBoundingClientRect().height;
    await render(recipe([button(), sheet([node("ingredients", "List", { items: ["Flour", "Water", "Salt", "Yeast", "Olive oil"] }), button("save", "Save")])]));
    expect(page.getByRole("dialog", { name: "Edit recipe" }).element()).toBe(popup);
    await expect.poll(() => popup.getBoundingClientRect().height).toBeGreaterThan(height);
    await expect.element(page.getByText("Olive oil", { exact: true })).toBeVisible();
  });

  it("returns a formerly inactive sheet to the tab that opened it", async () => {
    const tab = (id: string, children: ComposedNode[]) => node(id, "Screen.Tab", { label: id, icon: "list" }, children);
    const tabs = (current: string, first: ComposedNode[]) => node("main", "Screen.TabView", { label: "Main", current }, [
      tab("first", first), tab("second", [node("other", "Screen.Page", { title: "Other" })]),
    ]);
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>((event) => event.event === "select" ? tabs("first", [recipe()]) : tabs("first", [recipe([button()])]));
    await mount(tabs("second", [recipe()]), onEvent);
    const opener = page.getByRole("button", { name: "first", exact: true });
    await userEvent.click(opener);
    await expect.element(page.getByRole("dialog", { name: "Edit recipe" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => page.getByRole("dialog").elements().length).toBe(0);
    await expect.poll(() => document.activeElement).toBe(opener.element());
  });

  it("does not resurrect a moved and then deleted sheet from another tab's cache", async () => {
    const tab = (id: string, children: ComposedNode[]) => node(id, "Screen.Tab", { label: id, icon: "list" }, children);
    const other = (children: ComposedNode[] = []) => node("other", "Screen.Page", { title: "Other" }, children);
    const tabs = (first: ComposedNode[], second: ComposedNode[]) => node("main", "Screen.TabView", { label: "Main", current: "second" }, [tab("first", first), tab("second", second)]);
    const initial = tabs([recipe()], [other()]);
    const gone = tabs([], [other()]);
    let answer!: (tree: ComposedNode) => void;
    const { render } = await mount(initial, () => new Promise((resolve) => { answer = resolve; }));
    await render(tabs([], [other([sheet()])]));
    await expect.element(page.getByRole("dialog", { name: "Edit recipe" })).toBeVisible();
    await render(gone);
    await expect.poll(() => page.getByRole("dialog").elements().length).toBe(0);
    await userEvent.click(page.getByRole("button", { name: "first", exact: true }));
    expect(page.getByRole("dialog").elements()).toEqual([]);
    await act(async () => answer(tabs([recipe([button()])], [other()])));
  });

  it("keeps a hidden pane's sheet and its native question out of the portal tree", async () => {
    await page.viewport(390, 844);
    const tree = node("pair", "Screen.TwoPages", { main: "front" }, [
      node("front", "Screen.Page", { title: "Front" }, [button()]),
      node("back", "Screen.Page", { title: "Back" }, [sheet([question()])]),
    ]);
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => tree);
    await mount(tree, onEvent);
    expect(page.getByRole("dialog").elements()).toEqual([]);
    expect(page.getByRole("alertdialog").elements()).toEqual([]);
    expect(document.querySelector('[data-slot="sheet-portal"]')).toBeNull();
    await userEvent.click(page.getByRole("button", { name: "Edit", exact: true }));
    // The raw tree still covers this press, even though its inactive native portal is absent.
    expect(onEvent).not.toHaveBeenCalled();
  });
});
