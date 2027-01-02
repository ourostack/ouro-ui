import { useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { OuroScreen, type OuroScreenPartProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode, type ScreenEventMessage } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { plainPng } from "@/registry/ouro/lib/ouro/testing/pictures";

const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const reaction = (id: string, label: string, extra: ComposedNode["props"] = {}) => node(id, "Screen.Reaction", { label, emoji: "👍", ...extra });
const roots: Root[] = [];
const hosts: HTMLElement[] = [];

async function mount(element: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(element));
  return { host, root };
}

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
});

describe("OuroScreen reactions", () => {
  it("sends a standalone reaction press with its node id and origin", async () => {
    const tree = reaction("like", "Like", { mine: true });
    const events: ScreenEventMessage[] = [];
    const report = vi.fn();
    await mount(<OuroScreen catalog={screenCatalog()} tree={tree} onProblems={report} onEvent={(event) => { events.push(event); return tree; }} />);
    const button = page.getByRole("button", { name: "Like" }).element() as HTMLButtonElement;
    expect(button.getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(button);
    await expect.poll(() => events.length).toBe(1);
    button.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => events.length).toBe(2);
    await act(async () => button.click());
    await expect.poll(() => events.length).toBe(3);
    expect(events).toEqual(["pointer", "keyboard", "assistive-technology"].map((origin) => ({ id: "like", event: "press", origin })));
    expect(report).not.toHaveBeenCalled();
  });

  it("draws pictures from the files it is given, by the name the tree gives them", async () => {
    const bytes = await plainPng("red");
    const files = { read: async () => bytes, watch: () => () => {} };
    const tree = node("root", "Stack", {}, [
      node("face", "Screen.Picture", { label: "Face", file: "face", emoji: "👀", paper: "#f4e6d0" }),
      node("named", "Screen.Picture", { label: "Face", "@label": "Face, from Sam", file: "face", emoji: "👀" }),
      reaction("like", "Like", { picture: "face" }),
    ]);
    const report = vi.fn();
    const { host } = await mount(<OuroScreen catalog={screenCatalog()} tree={tree} files={files} onProblems={report} onEvent={() => tree} />);
    await expect.poll(() => host.querySelectorAll("img").length).toBe(3);
    expect([...host.querySelectorAll('[role="img"]')].map((drawn) => drawn.getAttribute("aria-label"))).toEqual(["Face", "Face, from Sam"]);
    expect(getComputedStyle(host.querySelector('[data-slot="picture-drawing"]')!).backgroundColor).toBe("rgb(244, 230, 208)");
    expect(report).not.toHaveBeenCalled();
  });

  it("draws a standalone reaction as not theirs and unavailable when the tree says so, by the name the tree gives it", async () => {
    const tree = node("root", "Stack", {}, [
      reaction("like", "Like", { "@label": "Like Maya's photo" }),
      reaction("love", "Love", { disabled: true }),
      node("ring", "Screen.ReactionRing", { label: "React", "@label": "React to Maya", open: true }, [reaction("wow", "Wow", { "@label": "Wow, Maya" })]),
    ]);
    const report = vi.fn();
    const events = vi.fn(() => tree);
    const { host } = await mount(<OuroScreen catalog={screenCatalog()} tree={tree} onProblems={report} onEvent={events} />);
    const drawn = [...host.querySelectorAll<HTMLButtonElement>("button")].map((button) => [button.getAttribute("aria-label"), button.getAttribute("aria-pressed"), button.disabled]);
    expect(drawn).toEqual([["Like Maya's photo", "false", false], ["Love", "false", true], ["React to Maya", null, false]]);
    await expect.element(page.getByRole("button", { name: "Wow, Maya" })).toHaveFocus();
    expect(report).not.toHaveBeenCalled();
  });

  it("keeps focus on a standalone reaction when the tree moves it", async () => {
    const tree = (move: boolean) => node("root", "Stack", {}, [
      node("left", "Stack", {}, move ? [] : [reaction("like", "Like")]),
      node("right", "Stack", {}, move ? [reaction("like", "Like")] : []),
    ]);
    const report = vi.fn();
    const catalog = screenCatalog();
    const { root } = await mount(<OuroScreen catalog={catalog} tree={tree(false)} onProblems={report} onEvent={() => tree(false)} />);
    page.getByRole("button", { name: "Like" }).element().focus();
    await act(async () => root.render(<OuroScreen catalog={catalog} tree={tree(true)} onProblems={report} onEvent={() => tree(true)} />));
    expect(document.activeElement).toBe(page.getByRole("button", { name: "Like" }).element());
    expect(report).not.toHaveBeenCalled();
  });

  it("opens the ring and presses a reaction once by pointer, by keyboard and as a screen reader does", async () => {
    const tree = node("ring", "Screen.ReactionRing", { label: "React" }, [reaction("like", "Like")]);
    const events: ScreenEventMessage[] = [];
    const report = vi.fn();
    await mount(<OuroScreen catalog={screenCatalog()} tree={tree} onProblems={report} onEvent={(event) => { events.push(event); return tree; }} />);
    const ring = page.getByRole("button", { name: "React" });
    const like = page.getByRole("button", { name: "Like" });
    const shut = async () => {
      await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
      await expect.element(ring).toHaveFocus();
    };
    await userEvent.click(ring);
    await userEvent.click(like);
    await shut();
    await userEvent.keyboard("{Enter}");
    await expect.element(like).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await shut();
    // A screen reader's press is a click with no pointer and no key before it.
    await act(async () => (ring.element() as HTMLButtonElement).click());
    await expect.element(like).toHaveFocus();
    await act(async () => (like.element() as HTMLButtonElement).click());
    await shut();
    expect(events).toEqual(["pointer", "keyboard", "assistive-technology"].map((origin) => ({ id: "like", event: "press", origin })));
    expect(report).not.toHaveBeenCalled();
  });

  it("shows the named art in the middle, and each reaction as the tree gives it", async () => {
    await page.viewport(900, 700);
    try {
      const tree = node("ring", "Screen.ReactionRing", { label: "React", centre: "pals", open: true }, [
        node("pals", "Text", { text: "Two pals" }),
        reaction("like", "Like", { mine: true }),
        reaction("love", "Love", { disabled: true }),
      ]);
      const report = vi.fn();
      await mount(<OuroScreen catalog={screenCatalog()} tree={tree} onProblems={report} onEvent={() => tree} />);
      await expect.poll(() => document.querySelector('[data-slot="reaction-ring-centre"]')?.textContent).toBe("Two pals");
      const shown = [...document.querySelectorAll<HTMLButtonElement>('[data-ouro="reaction"]')];
      expect(shown.map((button) => [button.getAttribute("aria-label"), button.getAttribute("aria-pressed"), button.disabled])).toEqual([
        ["Like", "true", false],
        ["Love", "false", true],
      ]);
      expect(report).not.toHaveBeenCalled();
    } finally {
      await page.viewport(414, 896);
    }
  });

  it("sends only the chosen reaction, and a new tree does not reopen the ring", async () => {
    const tree = (mine = false) => node("ring", "Screen.ReactionRing", { label: "React", closeLabel: "Done", open: true }, [
      reaction("like", "Like", { mine }),
      reaction("love", "Love", { disabled: true }),
    ]);
    const events = vi.fn((event: ScreenEventMessage) => tree(event.id === "like"));
    const report = vi.fn();
    const { root } = await mount(<OuroScreen catalog={screenCatalog()} tree={tree()} onProblems={report} onEvent={events} />);
    expect(page.getByRole("dialog", { name: "React" }).element()).toBeTruthy();
    await userEvent.click(page.getByRole("button", { name: "Done" }));
    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
    expect(events).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole("button", { name: "React" }));
    expect(events).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole("button", { name: "Like" }));
    await expect.poll(() => events.mock.calls.length).toBe(1);
    expect(events).toHaveBeenCalledWith({ id: "like", event: "press", origin: "pointer" });
    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => root.render(<OuroScreen catalog={screenCatalog()} tree={tree(true)} onProblems={report} onEvent={events} />));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await userEvent.click(page.getByRole("button", { name: "React" }));
    expect(page.getByRole("button", { name: "Like" }).element().getAttribute("aria-pressed")).toBe("true");
    await act(async () => (page.getByRole("button", { name: "Love" }).element() as HTMLButtonElement).click());
    expect(events).toHaveBeenCalledOnce();
    expect(report).not.toHaveBeenCalled();
  });

  it("does not open a disabled ring and takes initial open from a new node", async () => {
    const tree = (id: string, disabled: boolean) => node(id, "Screen.ReactionRing", { label: "React", open: true, disabled }, [reaction("like", "Like")]);
    const report = vi.fn();
    const events = vi.fn(() => tree("other", false));
    const catalog = screenCatalog();
    const { root } = await mount(<OuroScreen catalog={catalog} tree={tree("first", true)} onProblems={report} onEvent={events} />);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => (page.getByRole("button", { name: "React" }).element() as HTMLButtonElement).click());
    expect(events).not.toHaveBeenCalled();
    await act(async () => root.render(<OuroScreen catalog={catalog} tree={tree("other", false)} onProblems={report} onEvent={events} />));
    expect(page.getByRole("dialog", { name: "React" }).element()).toBeTruthy();
    expect(report).not.toHaveBeenCalled();
  });

  it("keeps the focused trigger when a closed ring moves", async () => {
    const tree = (move: boolean) => {
      const ring = node("ring", "Screen.ReactionRing", { label: "React" }, [reaction("like", "Like")]);
      return node("root", "Stack", {}, [node("left", "Stack", {}, move ? [] : [ring]), node("right", "Stack", {}, move ? [ring] : [])]);
    };
    const catalog = screenCatalog();
    const report = vi.fn();
    const { root } = await mount(<OuroScreen catalog={catalog} tree={tree(false)} onProblems={report} onEvent={() => tree(false)} />);
    const trigger = page.getByRole("button", { name: "React" }).element();
    trigger.focus();
    await act(async () => root.render(<OuroScreen catalog={catalog} tree={tree(true)} onProblems={report} onEvent={() => tree(true)} />));
    expect(document.activeElement).toBe(trigger);
    expect(report).not.toHaveBeenCalled();
  });

  it("keeps an open ring and its app centre when the tree moves it", async () => {
    const catalog = screenCatalog({ "App.Centre": { description: "A decorative centre.", props: { children: { description: "Its content.", type: { kind: "children" } } } } });
    const mounts = vi.fn();
    function Centre({ children }: OuroScreenPartProps) {
      useState(() => { mounts(); return null; });
      return <span>{children}</span>;
    }
    const tree = (move: boolean) => {
      const ring = node("ring", "Screen.ReactionRing", { label: "React", centre: "centre", open: true }, [
        node("centre", "App.Centre", {}, [node("text", "Text", { text: "Hello" })]),
        reaction("like", "Like"),
      ]);
      return node("root", "Stack", {}, [node("left", "Stack", {}, move ? [] : [ring]), node("right", "Stack", {}, move ? [ring] : [])]);
    };
    const report = vi.fn();
    const events = vi.fn(() => tree(true));
    const components = { "App.Centre": Centre };
    const { root } = await mount(<OuroScreen catalog={catalog} tree={tree(false)} components={components} onProblems={report} onEvent={events} />);
    expect(page.getByText("Hello").element()).toBeTruthy();
    const like = page.getByRole("button", { name: "Like" }).element();
    like.focus();
    await act(async () => root.render(<OuroScreen catalog={catalog} tree={tree(true)} components={components} onProblems={report} onEvent={events} />));
    expect(page.getByRole("dialog", { name: "React" }).element()).toBeTruthy();
    expect(document.activeElement).toBe(like);
    expect(mounts).toHaveBeenCalledOnce();
    expect(events).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });
});
