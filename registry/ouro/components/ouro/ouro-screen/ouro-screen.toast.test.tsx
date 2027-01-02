import { StrictMode, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { ScreenToasts } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen-parts";
import { type ComposedNode, type ScreenEventMessage } from "@/registry/ouro/lib/ouro/a2ui-core";
import { toast } from "@/registry/ouro/lib/ouro/toast";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

let root: Root | undefined;
let host: HTMLElement;
const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const notice = (props: ComposedNode["props"] = {}) => node("notice", "Screen.Toast", { message: "Recipe deleted", ...props });
const tree = (children = [notice()]) => node("recipes", "Screen.Page", { title: "Recipes" }, children);
const shown = () => document.querySelector<HTMLElement>('[data-ouro="toast"]:not([data-ending-style])');
const advance = (ms: number) => act(async () => void vi.advanceTimersByTimeAsync(ms));

async function mount(initial: ComposedNode, strict = false) {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  const heard: ScreenEventMessage[] = [];
  const emit = (message: ScreenEventMessage) => { heard.push(message); };
  const render = async (next: ComposedNode, extra?: ReactNode, nextEmit = emit) => {
    const content = <><button>Page action</button>{extra}<ScreenToasts tree={next} emit={nextEmit} /></>;
    await act(async () => root!.render(strict ? <StrictMode>{content}</StrictMode> : content));
  };
  await render(initial);
  await advance(150);
  await expect.poll(() => {
    document.getAnimations().forEach((animation) => animation.finish());
    return document.querySelector('[data-ouro="toaster"]')?.getAttribute("data-edge");
  }).toBe("bottom");
  return { heard, render };
}

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  await act(async () => toast.dismiss());
  host?.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ScreenToasts lifetime", () => {
  it("leaves the window toast host to a screen that actually shows a toast", async () => {
    const { render } = await mount(tree());
    await render(tree(), <ScreenToasts tree={node("empty", "Stack")} emit={() => {}} />);
    expect(document.querySelectorAll('[data-ouro="toaster"]')).toHaveLength(1);
    expect(shown()).not.toBeNull();
    await render(tree([]));
    expect(document.querySelectorAll('[data-ouro="toaster"]')).toHaveLength(1);
  });

  it("expires on the original clock across a copied tree and a move to another page", async () => {
    const { render, heard } = await mount(tree());
    const first = shown()!;
    const id = first.dataset.ouroToastId;
    await advance(3000);
    await render(node("other", "Screen.Page", { title: "Other" }, [notice()]));
    expect(shown()).toBe(first);
    expect(shown()!.dataset.ouroToastId).toBe(id);
    await advance(1850);
    expect(shown()).toBeNull();
    expect(heard).toEqual([{ id: "notice", event: "close" }]);
    await render(tree());
    await advance(10000);
    expect(shown()).toBeNull();
    expect(heard).toHaveLength(1);
  });

  it("restarts and reannounces in place when only the tone changes", async () => {
    const announcements = watchAnnouncements();
    try {
      const { render, heard } = await mount(tree());
      await expect.poll(() => announcements.count("Recipe deleted")).toBe(1);
      const first = shown();
      await advance(3000);
      await render(tree([notice({ tone: "success" })]));
      expect(shown()).toBe(first);
      await expect.poll(() => announcements.count("Recipe deleted")).toBe(2);
      await advance(4999);
      expect(shown()).not.toBeNull();
      await advance(1);
      expect(shown()).toBeNull();
      expect(heard).toEqual([{ id: "notice", event: "close" }]);
    } finally {
      announcements.stop();
    }
  });

  it("does not restart for reordered prop keys and uses the newest callback", async () => {
    const initial = tree([notice({ description: "Try again" })]);
    const { render, heard } = await mount(initial);
    const latest: ScreenEventMessage[] = [];
    await advance(3000);
    await render(tree([node("notice", "Screen.Toast", { description: "Try again", message: "Recipe deleted" })]), undefined, (message) => { latest.push(message); });
    await advance(1850);
    expect(shown()).toBeNull();
    expect(heard).toEqual([]);
    expect(latest).toEqual([{ id: "notice", event: "close" }]);
  });

  it("removes an omitted node silently and treats its return as a new showing", async () => {
    const { render, heard } = await mount(tree());
    const id = shown()!.dataset.ouroToastId;
    await render(tree([]));
    expect(shown()).toBeNull();
    expect(heard).toEqual([]);
    await render(tree());
    expect(shown()!.dataset.ouroToastId).toBe(id);
    await advance(5000);
    expect(shown()).toBeNull();
    expect(heard).toEqual([{ id: "notice", event: "close" }]);
  });

  it("keeps an action toast, sends action only, and never resurrects the unchanged node", async () => {
    const initial = tree([notice({ actionLabel: "Undo", closeLabel: "Fermer" })]);
    const { render, heard } = await mount(initial);
    await advance(60000);
    expect(shown()).not.toBeNull();
    await userEvent.click(page.getByRole("button", { name: "Undo", exact: true }));
    expect(heard).toEqual([{ id: "notice", event: "action" }]);
    expect(shown()).toBeNull();
    await render(initial);
    expect(shown()).toBeNull();
    await render(tree([notice({ actionLabel: "Undo", closeLabel: "Dismiss" })]));
    expect(shown()).not.toBeNull();
  });

  it("announces a returning ID again after action or omission even with unchanged words and clock", async () => {
    const announcements = watchAnnouncements();
    try {
      const initial = tree([notice({ actionLabel: "Undo" })]);
      const { render, heard } = await mount(initial);
      await expect.poll(() => announcements.count("Recipe deleted")).toBe(1);
      await userEvent.click(page.getByRole("button", { name: "Undo", exact: true }));
      const changed = tree([notice({ actionLabel: "Undo", closeLabel: "Fermer" })]);
      await render(changed);
      await expect.poll(() => announcements.count("Recipe deleted")).toBe(2);
      await render(tree([]));
      await render(changed);
      await expect.poll(() => announcements.count("Recipe deleted")).toBe(3);
      expect(heard).toEqual([{ id: "notice", event: "action" }]);
    } finally {
      announcements.stop();
    }
  });

  it("localizes dismiss, leaves only buttons in Tab order and preserves F6 access", async () => {
    const { heard } = await mount(tree([notice({ actionLabel: "Annuler", closeLabel: "Fermer" })]));
    const first = shown()!;
    expect(first.tabIndex).toBe(-1);
    expect(first.getAttribute("role")).toBe("group");
    page.getByRole("button", { name: "Page action", exact: true }).element().focus();
    await pressTab();
    expect(document.activeElement).toBe(page.getByRole("button", { name: "Annuler" }).element());
    await pressTab();
    expect(document.activeElement).toBe(page.getByRole("button", { name: "Fermer" }).element());
    page.getByRole("button", { name: "Page action", exact: true }).element().focus();
    await userEvent.keyboard("{F6}");
    expect(first.closest('[data-ouro="toaster"]')!.contains(document.activeElement)).toBe(true);
    await pressTab();
    expect(first.contains(document.activeElement)).toBe(true);
    page.getByRole("button", { name: "Fermer" }).element().focus();
    await userEvent.keyboard("{Enter}");
    expect(heard).toEqual([{ id: "notice", event: "close" }]);
  });

  it("survives StrictMode replay with one showing and one terminal event", async () => {
    const { heard } = await mount(tree(), true);
    expect(document.querySelectorAll('[data-ouro="toast"]')).toHaveLength(1);
    await advance(4850);
    expect(shown()).toBeNull();
    expect(heard).toEqual([{ id: "notice", event: "close" }]);
  });
});
