import { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { OuroScreen, type OuroScreenPartProps, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { lastPress } from "@/registry/ouro/lib/ouro/last-input";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

function NameField({ node: { id } }: OuroScreenPartProps) {
  const [name, setName] = useState("");
  return <input data-field={id} aria-label="Name" value={name} onChange={(event) => setName(event.target.value)} style={{ display: "block", height: 40, border: 0, padding: 0 }} />;
}
const catalog = screenCatalog({ "App.Name": { description: "A field.", props: {} } });
const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const button = (id: string, label: string, more: ComposedNode["props"] = {}) => node(id, "Screen.Button", { label, ...more });
const words = (id: string, text: string) => node(id, "Text", { text });
const rows = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => node(`Row ${from + index}`, "Screen.Item", { title: `Row ${from + index}`, description: "6 minutes ago" }));
const order = button("order", "Order");
const screen = (held: ComposedNode[], footer: ComposedNode[] = [order], props: ComposedNode["props"] = {}) =>
  node("page", "Screen.Page", { title: "Flavour of the week", footer: footer.map(({ id }) => id), ...props }, [...held, ...footer]);
const props = (tree: ComposedNode): OuroScreenProps => ({ catalog, tree, components: { "App.Name": NameField }, onEvent: () => tree, onProblems: (problems) => { throw new Error(JSON.stringify(problems)); } });
const part = (name: string) => document.querySelector<HTMLElement>(`[data-slot="ouro-screen-page-${name}"]`)!;
const box = (element: Element) => element.getBoundingClientRect();
const named = (label: string) => page.getByRole("button", { name: label, exact: true }).element() as HTMLElement;
const endPadding = () => document.documentElement.style.getPropertyValue("scroll-padding-bottom");
const roots: Root[] = [];
const hosts: HTMLElement[] = [];

async function mount(tree: ComposedNode, onEvent?: OuroScreenProps["onEvent"]) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const show = (next: ComposedNode) => act(async () => root.render(<OuroScreen {...props(next)} onEvent={onEvent ?? (() => next)} />));
  await show(tree);
  return { root, show };
}

/** Scrolls by this much, and waits until the page has heard of it. */
async function scroll(by: number) {
  const scrolled = new Promise((resolve) => window.addEventListener("scroll", resolve, { once: true }));
  window.scrollBy(0, by);
  await scrolled;
}

let covered = 0;
let moved = 0;
let scale = 1;
/** An on-screen keyboard covers this much of the window's end, and what shows of the window has moved down by `down`. */
function keyboard(height: number, down = 0) {
  covered = height;
  moved = down;
  window.visualViewport!.dispatchEvent(new Event(down ? "scroll" : "resize"));
}

beforeEach(() => {
  covered = moved = 0;
  scale = 1;
  const viewport = window.visualViewport!;
  vi.spyOn(viewport, "height", "get").mockImplementation(() => (window.innerHeight - covered) / scale);
  vi.spyOn(viewport, "offsetTop", "get").mockImplementation(() => moved);
  vi.spyOn(viewport, "scale", "get").mockImplementation(() => scale);
  // Chromium keeps what is in view in place by itself, and WebKit doesn't.
  document.documentElement.style.setProperty("overflow-anchor", "none");
});

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
  for (const name of ["overflow-anchor", "font-size"]) document.documentElement.style.removeProperty(name);
  vi.restoreAllMocks();
  await commands.emulateMedia({ forcedColors: "none" });
});

describe("the footer of OuroScreen's page", () => {
  // First in this file, as nothing may have been pressed yet.
  it("scrolls what takes focus behind the bar or the footer clear where the browser leaves it, before the first press and after a key", async () => {
    await page.viewport(390, 700);
    await mount(screen([...rows(0, 9), node("name", "App.Name"), ...rows(10, 40)]));
    await expect.poll(endPadding).toBe(`${part("footer").offsetHeight}px`);
    await expect.poll(() => document.documentElement.style.getPropertyValue("scroll-padding-top")).toBe("44px");
    const field = document.querySelector<HTMLInputElement>("[data-field]")!;
    for (const press of ["", "keyboard"]) {
      if (press) await userEvent.keyboard("{Shift}");
      expect(lastPress()).toBe(press);
      await scroll(box(field).bottom - 690);
      field.focus({ preventScroll: true });
      expect(box(field).bottom).toBe(box(part("footer")).top);
      field.blur();
      await scroll(box(field).top - 10);
      field.focus({ preventScroll: true });
      expect(box(field).top).toBe(box(part("bar")).bottom);
      field.blur();
    }
  });

  it("is at the bottom from margin to margin when everything fits, and doesn't move when what is above it grows", async () => {
    await page.viewport(390, 700);
    const { show } = await mount(screen(rows(0, 3)));
    const before = box(part("footer"));
    expect([before.left, before.right, before.bottom]).toEqual([0, 390, 700]);
    expect([box(named("Order")).left, box(named("Order")).right]).toEqual([16, 374]);
    expect([box(named("Order")).top - before.top, before.bottom - box(named("Order")).bottom]).toEqual([8, 8]);
    expect(part("main").lastElementChild).toBe(part("footer"));
    for (const count of [5, 30]) {
      await show(screen(rows(0, count)));
      expect(box(part("footer")).top).toBe(before.top);
    }
    expect(window.scrollY).toBe(0);
  });

  it("lets the last thing on a long page scroll clear of it, with a line between them until then", async () => {
    await page.viewport(390, 700);
    await mount(screen(rows(0, 30)));
    const line = () => getComputedStyle(part("footer"), "::before").borderTopWidth;
    await expect.poll(line).toBe("1px");
    expect(document.elementFromPoint(4, box(part("footer")).top + 20)).toBe(part("footer"));
    window.scrollTo(0, document.documentElement.scrollHeight);
    await expect.poll(line).toBe("0px");
    const last = [...document.querySelectorAll('[data-slot="item"]')].at(-1)!;
    expect(box(part("footer")).top - box(last).bottom).toBe(16);
    expect(box(part("footer")).bottom).toBe(700);
    window.scrollBy(0, -10);
    await expect.poll(line).toBe("1px");
  });

  it("keeps a long page's footer above its main tabs and gives document padding only to the current page", async () => {
    await page.viewport(390, 700);
    const other = node("other-page", "Screen.Page", { title: "Other page", footer: ["next"] }, [button("next", "Choose another cookbook for tomorrow's dinner and the day after")]);
    const tree = node("tabs", "Screen.TabView", { label: "Main", current: "feed" }, [
      node("feed", "Screen.Tab", { label: "Feed", icon: "chat" }, [screen(rows(0, 30))]),
      node("me", "Screen.Tab", { label: "Me", icon: "person" }, [other]),
    ]);
    const { show } = await mount(tree);
    const footer = () => document.querySelector<HTMLElement>('[data-tab-page="feed"] [data-slot="ouro-screen-page-footer"]')!;
    const nav = () => document.querySelector<HTMLElement>('[data-slot="ouro-screen-tab-bar"]')!;
    for (const size of ["100%", "200%"]) {
      document.documentElement.style.fontSize = size;
      for (const top of [0, 200]) {
        window.scrollTo({ top, behavior: "instant" });
        await expect.poll(() => box(footer()).bottom <= box(nav()).top).toBe(true);
      }
      await expect.poll(() => Number.parseFloat(endPadding())).toBe(footer().offsetHeight + Number.parseFloat(getComputedStyle(footer()).bottom));
    }
    await userEvent.click(page.getByRole("button", { name: "Me", exact: true }));
    await show({ ...tree, props: { ...tree.props, current: "me" } });
    await userEvent.click(page.getByRole("button", { name: "Feed", exact: true }));
    await show(tree);
    await expect.poll(() => Number.parseFloat(endPadding())).toBe(footer().offsetHeight + Number.parseFloat(getComputedStyle(footer()).bottom));
  });

  it("holds scroll padding in each native pane without giving another pane's footer to the document", async () => {
    await page.viewport(1000, 700);
    const tree = node("pages", "Screen.TwoPages", { main: "page" }, [
      screen(rows(0, 30)),
      node("other-page", "Screen.Page", { title: "Other page", footer: ["next"] }, [button("next", "Next")]),
    ]);
    const before = endPadding();
    await mount(tree);
    const panes = [...document.querySelectorAll<HTMLElement>("[data-two-page]")];
    expect(panes).toHaveLength(2);
    for (const pane of panes) {
      const footer = pane.querySelector<HTMLElement>('[data-slot="ouro-screen-page-footer"]')!;
      await expect.poll(() => Number.parseFloat(pane.style.scrollPaddingBottom)).toBe(footer.offsetHeight);
      expect(box(footer).bottom).toBe(box(pane).bottom);
    }
    expect(endPadding()).toBe(before);
  });

  it("removes a moved footer from its cached page without changing the saved tree", async () => {
    await page.viewport(390, 700);
    const order = button("order", "Order");
    const original = screen(rows(0, 1), [order]);
    const tree = node("tabs", "Screen.TabView", { label: "Main", current: "feed" }, [
      node("feed", "Screen.Tab", { label: "Feed", icon: "chat" }, [original]),
      node("me", "Screen.Tab", { label: "Me", icon: "person" }),
    ]);
    const { show } = await mount(tree, () => new Promise(() => {}));
    const moved = { ...tree, props: { ...tree.props, current: "me" }, children: [
      { ...tree.children[0]!, children: [] },
      { ...tree.children[1]!, children: [node("other-page", "Screen.Page", { title: "Other page", footer: ["order"] }, [order])] },
    ] };
    await show(moved);
    expect(page.getByRole("button", { name: "Order", exact: true }).elements()).toHaveLength(1);
    await userEvent.click(page.getByRole("button", { name: "Feed", exact: true }));
    expect(page.getByRole("button", { name: "Order", exact: true }).elements()).toHaveLength(0);
    expect(document.querySelector('[data-tab-page="feed"] [data-slot="ouro-screen-page-footer"]')).toBeNull();
    expect(original.props.footer).toEqual(["order"]);
    expect(original.children.at(-1)).toBe(order);
  });

  it("has no line while everything fits", async () => {
    await page.viewport(390, 700);
    await mount(screen(rows(0, 3)));
    await expect.poll(endPadding).toBe(`${part("footer").offsetHeight}px`);
    expect(getComputedStyle(part("footer"), "::before").borderTopWidth).toBe("0px");
  });

  it("holds its parts in the order the page names them, in a middle column with the words centred", async () => {
    await page.viewport(900, 700);
    const later = button("later", "Not now", { variant: "plain" });
    const line = words("line", "You can do it later in Settings");
    const tree = { ...screen(rows(0, 2), [later, line]), children: [line, ...rows(0, 2), later] };
    await mount(tree);
    const [first, second] = [...part("footer").firstElementChild!.children];
    expect(first).toBe(named("Not now"));
    expect(second!.textContent).toBe("You can do it later in Settings");
    expect([box(first!).left, box(first!).right]).toEqual([170, 730]);
    expect(box(second!).top - box(first!).bottom).toBe(8);
    expect(getComputedStyle(second!).textAlign).toBe("center");
    expect(part("content").textContent).not.toContain("Not now");
    expect(part("content").textContent).not.toContain("Settings");
  });

  it("goes edge to edge with a page that does, and the last row still ends at it", async () => {
    await page.viewport(390, 700);
    await mount(screen(rows(0, 30), [order], { layout: "edge" }));
    window.scrollTo(0, document.documentElement.scrollHeight);
    expect(box(part("footer")).top).toBe(box([...document.querySelectorAll('[data-slot="item"]')].at(-1)!).bottom);
    expect(box(named("Order")).left).toBe(16);
  });

  it("wraps a label too long for its line instead of cutting it short", async () => {
    await page.viewport(320, 700);
    await mount(screen(rows(0, 1), [button("order", "Order everything that is left in the market today")]));
    expect(box(named("Order everything that is left in the market today")).height).toBeGreaterThan(50);
    expect(named("Order everything that is left in the market today").scrollWidth).toBeLessThanOrEqual(288);
  });

  it("comes after what it follows in the tab order, and sends its press", async () => {
    await page.viewport(390, 700);
    const tree = screen([button("share", "Share")]);
    const onEvent = vi.fn(() => tree);
    const { root } = await mount(tree);
    await act(async () => root.render(<OuroScreen {...props(tree)} onEvent={onEvent} />));
    named("Share").focus();
    await pressTab();
    expect(document.activeElement).toBe(named("Order"));
    await userEvent.keyboard("{Enter}");
    expect(onEvent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "order", event: "press" }));
  });

  it("leaves the page where it is scrolled to when its button takes focus, and scrolls what is behind it clear", async () => {
    await page.viewport(390, 700);
    await mount(screen([...rows(0, 9), button("share", "Share"), node("name", "App.Name"), ...rows(10, 40)]));
    await expect.poll(endPadding).toBe(`${part("footer").offsetHeight}px`);
    await userEvent.keyboard("{Shift}");
    window.scrollTo(0, 300);
    await expect.poll(() => window.scrollY).toBe(300);
    named("Order").focus();
    expect(window.scrollY).toBe(300);
    for (const behind of [named("Share"), document.querySelector<HTMLInputElement>("[data-field]")!]) {
      window.scrollBy(0, box(behind).bottom - 690);
      behind.focus();
      expect(box(behind).bottom).toBeLessThanOrEqual(box(part("footer")).top);
      behind.blur();
      window.scrollBy(0, box(behind).top - 10);
      behind.focus();
      expect(box(behind).top).toBeGreaterThanOrEqual(box(part("bar")).bottom);
      behind.blur();
    }
  });

  it("leaves the page where it is when focus comes to something out of sight without asking for a scroll", async () => {
    await page.viewport(390, 700);
    await mount(screen([button("share", "Share"), ...rows(0, 40), button("last", "Last")]));
    await userEvent.keyboard("{Shift}");
    window.scrollTo(0, 500);
    for (const label of ["Share", "Last"]) {
      named(label).focus({ preventScroll: true });
      expect(window.scrollY).toBe(500);
    }
    for (const [label, edge, at] of [["Share", "bottom", 0], ["Last", "top", 700]] as const) {
      window.scrollBy(0, box(named(label))[edge] - at);
      expect(box(named(label))[edge]).toBe(at);
      named(label).focus({ preventScroll: true });
      expect(box(named(label))[edge]).toBe(at);
    }
  });

  it("leaves the page where it is when a person presses a field that is partly behind the bar", async () => {
    await page.viewport(390, 700);
    await mount(screen([node("name", "App.Name"), ...rows(0, 40)]));
    await expect.poll(() => document.documentElement.style.getPropertyValue("scroll-padding-top")).toBe("44px");
    const field = document.querySelector<HTMLInputElement>("[data-field]")!;
    window.scrollBy(0, box(field).top - box(part("bar")).bottom + 20);
    const at = window.scrollY;
    expect(at).toBeGreaterThan(0);
    await userEvent.click(field, { position: { x: 20, y: 32 } });
    expect(document.activeElement).toBe(field);
    expect(window.scrollY).toBe(at);
  });

  it("gives the window its own scroll padding back once the footer or the page goes", async () => {
    await page.viewport(390, 700);
    document.documentElement.style.setProperty("scroll-padding-bottom", "7px");
    try {
      const { show } = await mount(screen(rows(0, 3)));
      await expect.poll(endPadding).toBe(`${part("footer").offsetHeight}px`);
      await show(screen(rows(0, 3), []));
      expect(part("footer")).toBeNull();
      expect(endPadding()).toBe("7px");
      await show(screen(rows(0, 3)));
      await expect.poll(endPadding).toBe(`${part("footer").offsetHeight}px`);
      await show(words("words", "Done"));
      expect(endPadding()).toBe("7px");
    } finally {
      document.documentElement.style.removeProperty("scroll-padding-bottom");
    }
  });

  it("scrolls the field a person is in clear when a footer comes in over it", async () => {
    await page.viewport(390, 700);
    const held = [...rows(0, 9), node("name", "App.Name"), ...rows(10, 40)];
    const { show } = await mount(screen(held, []));
    const field = document.querySelector<HTMLInputElement>("[data-field]")!;
    field.focus({ preventScroll: true });
    await scroll(box(field).top - 655);
    await show(screen(held));
    await expect.poll(() => box(field).bottom).toBe(box(part("footer")).top);
    expect(document.activeElement).toBe(field);
  });

  it("keeps the row a person is on in place when rows come in above it, with the footer's parts anywhere in the tree", async () => {
    await page.viewport(390, 700);
    const tree = (from: number) => ({ ...screen(rows(from, 40)), children: [order, ...rows(from, 40)] });
    const { show } = await mount(tree(5));
    const item = () => [...document.querySelectorAll('[data-slot="item"]')].find((row) => row.textContent!.startsWith("Row 20"))!;
    window.scrollBy(0, box(item()).top - 100);
    const before = box(item()).top;
    await show(tree(0));
    expect(box(item()).top).toBeCloseTo(before, 0);
  });

  describe("with an on-screen keyboard", () => {
    it("sits on the keyboard, also while what shows of the window moves, and goes back down with it", async () => {
      await page.viewport(390, 700);
      await mount(screen([node("name", "App.Name"), ...rows(0, 30)]));
      const height = part("footer").offsetHeight;
      // Undoes the page's scroll padding for the footer's own button, so that focus there doesn't scroll the page.
      const undone = () => getComputedStyle(named("Order")).scrollMarginBottom;
      await expect.poll(() => box(part("footer")).bottom).toBe(700);
      keyboard(300);
      expect(box(part("footer")).bottom).toBe(400);
      expect(undone()).toBe(`-${height}px`);
      expect(part("footer").hasAttribute("data-keyboard")).toBe(true);
      expect(endPadding()).toBe(`${300 + height}px`);
      keyboard(300, 120);
      expect(box(part("footer")).bottom).toBe(520);
      expect(undone()).toBe(`-${height + 120}px`);
      keyboard(300, 320);
      expect(box(part("footer")).bottom).toBe(700);
      keyboard(0);
      expect(box(part("footer")).bottom).toBe(700);
      expect(part("footer").hasAttribute("data-keyboard")).toBe(false);
      expect(endPadding()).toBe(`${height}px`);
    });

    it("stays down for a browser's own toolbars and for a zoom", async () => {
      await page.viewport(390, 700);
      await mount(screen(rows(0, 30)));
      keyboard(150);
      expect(box(part("footer")).bottom).toBe(700);
      scale = 2;
      keyboard(0);
      expect(box(part("footer")).bottom).toBe(700);
      expect(part("footer").hasAttribute("data-keyboard")).toBe(false);
    });

    it("keeps the field a person types in above it, with focus and words", async () => {
      await page.viewport(390, 700);
      await mount(screen([...rows(0, 7), node("name", "App.Name"), ...rows(8, 30)]));
      const field = document.querySelector<HTMLInputElement>("[data-field]")!;
      window.scrollTo(0, 0);
      window.scrollBy(0, box(field).bottom - 600);
      await userEvent.type(field, "Ada");
      expect(box(field).bottom).toBeGreaterThan(400);
      keyboard(300);
      expect(box(field).bottom).toBeLessThanOrEqual(box(part("footer")).top);
      expect(box(field).top).toBeGreaterThanOrEqual(box(part("bar")).bottom);
      expect(document.activeElement).toBe(field);
      expect(field.value).toBe("Ada");
    });

    it("leaves somebody who has scrolled away from the field where they are", async () => {
      await page.viewport(390, 700);
      await mount(screen([node("name", "App.Name"), ...rows(0, 60)]));
      const field = document.querySelector<HTMLInputElement>("[data-field]")!;
      field.focus();
      keyboard(300);
      for (const [to, back] of [[1500, false], [10, true]] as const) {
        const scrolled = new Promise((resolve) => window.addEventListener("scroll", resolve, { once: true }));
        window.scrollTo(0, to);
        await scrolled;
        keyboard(0);
        keyboard(300);
        expect(window.scrollY === to).toBe(!back || box(field).top >= box(part("bar")).bottom);
      }
    });

    it("counts a field just under the keyboard or the bar as scrolled away from", async () => {
      await page.viewport(390, 700);
      await mount(screen([...rows(0, 9), node("name", "App.Name"), ...rows(10, 60)]));
      const field = document.querySelector<HTMLInputElement>("[data-field]")!;
      field.focus();
      keyboard(300);
      for (const [edge, at] of [["top", 400], ["bottom", 44]] as const) {
        await scroll(box(field)[edge] - at);
        expect(box(field)[edge]).toBe(at);
        keyboard(0);
        keyboard(300);
        expect(box(field)[edge]).toBe(at);
      }
    });

    it("leaves the page where a person scrolled it when the browser's toolbars go, and follows the field in a much lower window", async () => {
      await page.viewport(390, 700);
      await mount(screen([...rows(0, 7), node("name", "App.Name"), ...rows(8, 60)]));
      await expect.poll(endPadding).toBe(`${part("footer").offsetHeight}px`);
      await expect.poll(() => document.documentElement.style.getPropertyValue("scroll-padding-top")).toBe("44px");
      const field = document.querySelector<HTMLInputElement>("[data-field]")!;
      field.focus();
      await scroll(box(field).top - box(part("bar")).bottom + 20);
      const at = window.scrollY;
      const height = vi.spyOn(window, "innerHeight", "get");
      height.mockReturnValue(850);
      // Where a toolbar was, there is now the home bar.
      part("footer").style.paddingBottom = "42px";
      window.dispatchEvent(new Event("resize"));
      expect(window.scrollY).toBe(at);
      height.mockReturnValue(400);
      window.dispatchEvent(new Event("resize"));
      expect(box(field).top).toBe(box(part("bar")).bottom);
      height.mockRestore();
    });

    it("doesn't scroll to what has focus out of sight or outside the page", async () => {
      await page.viewport(390, 700);
      await mount(screen([button("share", "Share"), ...rows(0, 40)]));
      await expect.poll(endPadding).toBe(`${part("footer").offsetHeight}px`);
      const beside = document.createElement("button");
      beside.textContent = "Beside";
      hosts.at(-1)!.append(beside);
      for (const label of ["Share", "Beside"]) {
        window.scrollTo(0, 0);
        named("Share").focus();
        const scrolled = new Promise((resolve) => window.addEventListener("scroll", resolve, { once: true }));
        window.scrollTo(0, label === "Share" ? 500 : 5);
        await scrolled;
        named("Share").blur();
        named(label).focus({ preventScroll: true });
        const at = window.scrollY;
        keyboard(300);
        expect(window.scrollY).toBe(at);
        keyboard(0);
      }
    });

    it("comes after the rest on a phone on its side, at the bottom when little is there, and keeps a press in progress", async () => {
      await page.viewport(852, 393);
      const { show } = await mount(screen(rows(0, 12)));
      await expect.poll(() => box(part("footer")).bottom).toBe(393);
      const pressed = named("Order");
      const clicks = vi.fn();
      pressed.addEventListener("click", clicks);
      pressed.focus();
      const at = window.scrollY;
      keyboard(240);
      expect(part("footer").hasAttribute("data-scrolls")).toBe(true);
      expect(box(part("footer")).top).toBe(box(part("content")).bottom);
      // Its button has focus, so the page scrolls to it: here to its end, and where a keyboard is real the browser then moves what shows.
      expect(window.scrollY).toBeGreaterThan(at);
      expect(window.scrollY).toBe(document.documentElement.scrollHeight - 393);
      expect(named("Order")).toBe(pressed);
      expect(document.activeElement).toBe(pressed);
      expect(endPadding()).toBe("240px");
      expect(getComputedStyle(part("footer"), "::before").borderTopWidth).toBe("0px");
      keyboard(0);
      expect(part("footer").hasAttribute("data-scrolls")).toBe(false);
      expect(named("Order")).toBe(pressed);
      expect(document.activeElement).toBe(pressed);
      await show(screen([words("words", "Mint")]));
      keyboard(240);
      expect(part("footer").hasAttribute("data-scrolls")).toBe(true);
      expect(box(part("footer")).bottom).toBe(Math.max(393 - 240, box(part("content")).bottom + part("footer").offsetHeight));
      keyboard(0);
      expect(box(part("footer")).bottom).toBe(393);
    });

    it("leaves the page as tall as the window, and hears nothing more, once it goes", async () => {
      await page.viewport(852, 393);
      const held = [words("words", "Mint")];
      const { show } = await mount(screen(held));
      await expect.poll(() => box(part("footer")).bottom).toBe(393);
      const gone = part("footer");
      keyboard(240);
      expect(gone.style.getPropertyValue("--ouro-screen-keyboard")).toBe("240px");
      await show(screen(held, []));
      expect(box(document.querySelector('[data-slot="ouro-screen-page"]')!).height).toBe(393);
      keyboard(240, 100);
      expect(gone.style.getPropertyValue("--ouro-screen-keyboard")).toBe("240px");
    });
  });

  it("scrolls with the page at the largest text with a long line, and stays again at the usual size, with focus in view", async () => {
    await page.viewport(390, 700);
    await mount(screen(rows(0, 20), [order, words("line", "You can change what you ordered until the market opens on Saturday morning, and after that only at the stall.")]));
    await expect.poll(() => box(part("footer")).bottom).toBe(700);
    named("Order").focus();
    const pressed = named("Order");
    document.documentElement.style.fontSize = "300%";
    await expect.poll(() => part("footer").hasAttribute("data-scrolls")).toBe(true);
    expect(box(part("footer")).top).toBe(box(part("content")).bottom);
    expect(box(pressed).top).toBeGreaterThanOrEqual(box(part("bar")).bottom);
    expect(box(pressed).bottom).toBeLessThanOrEqual(700);
    document.documentElement.style.removeProperty("font-size");
    await expect.poll(() => part("footer").hasAttribute("data-scrolls")).toBe(false);
    expect(document.activeElement).toBe(pressed);
  });

  it("keeps its line in forced colours", async () => {
    await page.viewport(390, 700);
    await commands.emulateMedia({ forcedColors: "active" });
    await mount(screen(rows(0, 30)));
    await expect.poll(() => getComputedStyle(part("footer"), "::before").borderTopWidth).toBe("1px");
    expect(getComputedStyle(part("footer"), "::before").borderTopColor).not.toBe(getComputedStyle(part("footer")).backgroundColor);
  });
});

describe("OuroScreen's page with no bar", () => {
  const bare = (held: ComposedNode[], more: ComposedNode["props"] = {}) => screen(held, [order], { title: "Reminders", hideTitle: true, ...more });
  const heading = node("heading", "Heading", { text: "One last thing", level: 1 });

  it("draws no title, names the page by it, and leaves the one h1 to the page", async () => {
    await page.viewport(390, 700);
    const { show } = await mount(bare([heading]));
    expect(part("bar")).toBeNull();
    expect(page.getByRole("main", { name: "Reminders", exact: true }).element()).toBe(part("main"));
    expect([...document.querySelectorAll("h1")].map((title) => title.textContent)).toEqual(["One last thing"]);
    expect(document.title).toBe("Reminders");
    expect(box(part("content")).top).toBe(0);
    await show(bare([heading], { "@label": "Your reminders" }));
    expect(page.getByRole("main", { name: "Your reminders", exact: true }).element()).toBe(part("main"));
  });

  it("keeps the page's colour behind the clock while the page scrolls, and gives the browser's bar that colour", async () => {
    await page.viewport(390, 700);
    await mount(bare(rows(0, 40)));
    // No browser here has a clock over its page, so the space for one is set by hand.
    part("clock").style.height = "59px";
    await expect.poll(() => document.documentElement.style.getPropertyValue("scroll-padding-top")).toBe("59px");
    window.scrollTo(0, 500);
    expect(box(part("clock")).top).toBe(0);
    expect(document.elementFromPoint(200, 30)).toBe(part("clock"));
    expect(getComputedStyle(part("clock")).backgroundColor).toBe(getComputedStyle(part("footer")).backgroundColor);
    expect(document.head.querySelector('meta[name="theme-color"]')!.getAttribute("data-ouro-theme-color")).toBe("page");
  });

  it("keeps its place, its name and the browser's colour as the bar comes and goes", async () => {
    await page.viewport(390, 700);
    const { show } = await mount(screen(rows(0, 40), [order], { fill: "#6b3f1d" }));
    const color = () => document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content;
    expect(color()).toBe("#6b3f1d");
    await show(bare(rows(0, 40)));
    expect(color()).not.toBe("#6b3f1d");
    await expect.poll(() => document.documentElement.style.getPropertyValue("scroll-padding-top")).toBe("0px");
    const item = () => [...document.querySelectorAll('[data-slot="item"]')].find((row) => row.textContent!.startsWith("Row 20"))!;
    window.scrollBy(0, box(item()).top - 100);
    const before = box(item()).top;
    await show(bare(rows(4, 40)));
    expect(box(item()).top).toBeCloseTo(before, 0);
    await show(screen(rows(4, 40)));
    await expect.poll(() => document.documentElement.style.getPropertyValue("scroll-padding-top")).toBe("44px");
    expect(page.getByRole("main", { name: "Flavour of the week", exact: true }).element()).toBe(part("main"));
  });
});
