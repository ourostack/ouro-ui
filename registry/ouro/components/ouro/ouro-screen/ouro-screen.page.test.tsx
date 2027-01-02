import { StrictMode, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, server, userEvent } from "vitest/browser";
import { OuroScreen, type OuroScreenPartProps, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { fillColors, screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const catalog = screenCatalog({ "App.Photo": { description: "A photo.", props: { tall: { description: "Its height.", required: true, type: { kind: "string" } } } } });
const components = { "App.Photo": ({ node: { id, props } }: OuroScreenPartProps) => props.tall !== "0px" && <div data-photo={id} style={{ height: props.tall as string }} /> };
const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const screen = (props: ComposedNode["props"] = {}, children: ComposedNode[] = [node("words", "Text", { text: "Dark at night" })], id = "page") => node(id, "Screen.Page", { title: "Orders", ...props }, children);
const row = (id: string) => node(id, "Screen.Item", { title: id, description: "6 minutes ago" });
const rows = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => row(`Row ${from + index}`));
const props = (tree: ComposedNode, onEvent: OuroScreenProps["onEvent"] = () => tree): OuroScreenProps => ({ catalog, tree, components, onEvent, onProblems: (problems) => { throw new Error(JSON.stringify(problems)); } });
const part = (host: Element, name: string) => host.querySelector<HTMLElement>(`[data-slot="ouro-screen-page-${name}"]`)!;
const refreshButton = (host: Element) => host.querySelector<HTMLButtonElement>('[data-ouro-part="refresh"]')!;
const themeColor = () => document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
const rootStyle = (name: string) => document.documentElement.style.getPropertyValue(name);
const roots: Root[] = [];
const hosts: HTMLElement[] = [];

async function mount(element: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(element));
  return { host, root, show: (tree: ComposedNode, onEvent?: OuroScreenProps["onEvent"]) => act(async () => root.render(<OuroScreen {...props(tree, onEvent)} />)) };
}

/** An app that answers when the test says so. */
function slowApp(tree: ComposedNode) {
  const answers: (() => void)[] = [];
  const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => new Promise((resolve) => answers.push(() => resolve(tree))));
  return { onEvent, answer: () => act(async () => answers.shift()!()) };
}

// Chromium keeps what is in view in place by itself, and WebKit doesn't: without it, what keeps the place is the page.
beforeEach(() => document.documentElement.style.setProperty("overflow-anchor", "none"));

afterEach(async () => {
  document.documentElement.style.removeProperty("overflow-anchor");
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
  await commands.emulateMedia({ forcedColors: "none", contrast: "no-preference" });
});

describe("OuroScreen's page", () => {
  it("is a bar with the page's one h1 in its middle, over a main named by it, and fills the window", async () => {
    await page.viewport(800, 600);
    const { host, show } = await mount(<OuroScreen {...props(screen())} />);
    expect(page.getByRole("main", { name: "Orders", exact: true }).element()).toBe(part(host, "main"));
    expect(page.getByRole("heading", { level: 1, name: "Orders", exact: true }).elements()).toHaveLength(1);
    expect(part(host, "bar").tagName).toBe("HEADER");
    expect(host.querySelector('[data-slot="ouro-screen-page"]')!.getBoundingClientRect().height).toBe(600);
    expect(host.querySelector("button")).toBeNull();
    const middle = () => {
      const words = document.createRange();
      words.selectNodeContents(part(host, "title"));
      const { left, right } = words.getBoundingClientRect();
      const bar = part(host, "bar").getBoundingClientRect();
      return Math.abs((left + right) / 2 - (bar.left + bar.right) / 2);
    };
    expect(middle()).toBeLessThan(1);
    expect(part(host, "bar").getBoundingClientRect().height).toBe(44);
    await show(screen({ refreshable: true, "@label": "Your orders" }));
    expect(middle()).toBeLessThan(1);
    expect(part(host, "bar").getBoundingClientRect().height).toBe(44);
    expect(refreshButton(host).getBoundingClientRect().left).toBeGreaterThan(740);
    expect(page.getByRole("heading", { level: 1, name: "Your orders", exact: true }).elements()).toHaveLength(1);
  });

  it("wraps a title too long for its line, and its bar grows", async () => {
    await page.viewport(390, 700);
    const { host } = await mount(<OuroScreen {...props(screen({ title: "Everything you have ordered from the market since the summer", refreshable: true }))} />);
    expect(part(host, "bar").getBoundingClientRect().height).toBeGreaterThan(60);
    expect(part(host, "title").scrollWidth).toBeLessThanOrEqual(part(host, "title").clientWidth);
    await expect.poll(() => rootStyle("scroll-padding-top")).toBe(`${part(host, "bar").offsetHeight}px`);
  });

  it("stays where a person has scrolled to when its button takes focus", async () => {
    await page.viewport(390, 700);
    const { host } = await mount(<OuroScreen {...props(screen({ refreshable: true }, rows(0, 40)))} />);
    await expect.poll(() => rootStyle("scroll-padding-top")).toBe("44px");
    window.scrollTo(0, 500);
    refreshButton(host).focus();
    expect(window.scrollY).toBe(500);
  });

  it("puts the theme's margins and gaps around what an inset page holds, and neither on an edge page", async () => {
    await page.viewport(800, 600);
    const held = [row("one"), node("badge", "Badge", { text: "New" }), node("save", "Screen.Button", { label: "Save" }), node("more", "Stack", {}, [row("two")]), node("card", "Card", {}, [row("three")])];
    const { host, show } = await mount(<OuroScreen {...props(screen({}, held))} />);
    const box = (selector: string, index = 0) => host.querySelectorAll(selector)[index]!.getBoundingClientRect();
    const bar = part(host, "bar").getBoundingClientRect().bottom;
    expect(box('[data-slot="item"]').left).toBe(16);
    expect(box('[data-slot="item"]').right).toBe(784);
    expect(box('[data-slot="item"]').top).toBe(bar + 16);
    expect(box('[data-slot="badge"]').top - box('[data-slot="item"]').bottom).toBe(16);
    expect(box('[data-slot="badge"]').width).toBeLessThan(100);
    expect(box('[data-slot="button"]').width).toBeLessThan(200);
    const starts = () => [...host.querySelectorAll('[data-slot="item"]')].map((item) => getComputedStyle(item).paddingLeft);
    expect(starts()).toEqual(["0px", "0px", "0px"]);
    await show(screen({ layout: "edge" }, held));
    expect(box('[data-slot="item"]').left).toBe(0);
    expect(box('[data-slot="item"]').right).toBe(800);
    expect(box('[data-slot="item"]').top).toBe(bar);
    expect(box('[data-slot="badge"]').top).toBe(box('[data-slot="item"]').bottom);
    // The rows' words stand in from the window's edge; a card has its own margin.
    expect(starts()).toEqual(["16px", "16px", "0px"]);
  });

  it("stays at the top while the document scrolls, and adds no scroller of its own", async () => {
    await page.viewport(390, 600);
    const { host } = await mount(<OuroScreen {...props(screen({}, rows(0, 40)))} />);
    window.scrollTo(0, 500);
    expect(window.scrollY).toBe(500);
    expect(part(host, "bar").getBoundingClientRect().top).toBe(0);
    expect([...host.querySelectorAll("*")].filter((element) => ["auto", "scroll"].includes(getComputedStyle(element).overflowY))).toEqual([]);
  });

  it("gives the window the page's title, colour and pull while it shows, and gives back what was there", async () => {
    const before = { title: document.title, color: themeColor() };
    const theirs = document.createElement("meta");
    theirs.name = "theme-color";
    theirs.content = "#123456";
    document.head.append(theirs);
    document.documentElement.style.setProperty("overscroll-behavior-y", "none");
    try {
      const { root, show } = await mount(<StrictMode><OuroScreen {...props(screen({ fill: "#6b3f1d", refreshable: true }))} /></StrictMode>);
      expect(document.title).toBe("Orders");
      expect(themeColor()!.content).toBe("#6b3f1d");
      expect(rootStyle("overscroll-behavior-y")).toBe("contain");
      await expect.poll(() => rootStyle("scroll-padding-top")).toBe("44px");
      await show(screen({ title: "Settings" }));
      expect(document.title).toBe("Settings");
      expect(rootStyle("overscroll-behavior-y")).toBe("none");
      const light = themeColor()!.content;
      expect(light).toMatch(/^#[0-9a-f]{6}$/);
      document.documentElement.classList.add("dark");
      await expect.poll(() => themeColor()!.content).not.toBe(light);
      document.documentElement.classList.remove("dark");
      await expect.poll(() => themeColor()!.content).toBe(light);
      await show(screen({ title: "Later", fill: "#6b3f1d", refreshable: true }));
      expect(document.title).toBe("Later");
      expect(themeColor()!.content).toBe("#6b3f1d");
      expect(rootStyle("overscroll-behavior-y")).toBe("contain");
      await show(screen({ title: "Later", fill: "#ffe14d", refreshable: true }));
      expect(themeColor()!.content).toBe("#ffe14d");
      await act(async () => root.render(null));
      expect(document.title).toBe(before.title);
      expect(themeColor()).toBe(before.color ?? theirs);
      expect(rootStyle("scroll-padding-top")).toBe("");
    } finally {
      theirs.remove();
      document.documentElement.classList.remove("dark");
      document.documentElement.style.removeProperty("overscroll-behavior-y");
    }
  });

  it("leaves the window its next title and styles when it goes, and lets the newest page have its way while two show", async () => {
    const before = document.title;
    try {
      const first = await mount(<OuroScreen {...props(screen({ title: "Two  words", refreshable: true }))} />);
      const next = await mount(<OuroScreen {...props(screen({ title: "Newest", refreshable: true }))} />);
      await expect.poll(() => part(next.host, "bar").style.getPropertyValue("--ouro-screen-bar-height")).toBe("44px");
      await act(async () => first.root.render(null));
      expect(document.title).toBe("Newest");
      expect(rootStyle("overscroll-behavior-y")).toBe("contain");
      expect(rootStyle("scroll-padding-top")).toBe("44px");
      const over = await mount(<OuroScreen {...props(screen({ title: "Over it" }))} />);
      expect(document.title).toBe("Over it");
      await act(async () => over.root.render(null));
      expect(document.title).toBe("Newest");
      await act(async () => next.root.render(null));
      expect(document.title).toBe(before);
      expect(rootStyle("overscroll-behavior-y")).toBe("");
      expect(rootStyle("scroll-padding-top")).toBe("");
      // What comes after the page has set its own title before the page is gone.
      const last = await mount(<OuroScreen {...props(screen())} />);
      document.title = "What came after";
      await act(async () => last.root.render(null));
      expect(document.title).toBe("What came after");
      const spaced = await mount(<OuroScreen {...props(screen({ title: "Two  words" }))} />);
      await act(async () => spaced.root.render(null));
      expect(document.title).toBe("What came after");
    } finally {
      document.title = before;
    }
  });

  it("gives the browser's bar the colour its own bar is drawn in when more contrast is asked for", async () => {
    await commands.emulateMedia({ contrast: "more" });
    await mount(<OuroScreen {...props(screen({ fill: "#808080" }))} />);
    expect(fillColors("#808080", true).fill).not.toBe("#808080");
    await expect.poll(() => themeColor()!.content).toBe(fillColors("#808080", true).fill);
  });

  it("draws the bar in the app's own colour with words that read on it, and no line under it", async () => {
    const { host, show } = await mount(<OuroScreen {...props(screen({ refreshable: true }))} />);
    const look = (element: Element) => getComputedStyle(element);
    expect(look(part(host, "bar")).borderBottomColor).not.toBe("rgba(0, 0, 0, 0)");
    for (const fill of ["#6b3f1d", "#ffe14d"]) {
      await show(screen({ fill, refreshable: true }));
      const probe = document.createElement("i");
      probe.style.color = fillColors(fill, false).words;
      document.body.append(probe);
      const words = look(probe).color;
      probe.style.color = fillColors(fill, false).fill;
      expect(look(part(host, "bar")).backgroundColor).toBe(look(probe).color);
      probe.remove();
      expect(look(part(host, "title")).color).toBe(words);
      expect(look(refreshButton(host)).color).toBe(words);
      expect(look(part(host, "bar")).borderBottomColor).toBe("rgba(0, 0, 0, 0)");
      expect(look(refreshButton(host)).outlineColor).toBe(words);
    }
  });

  it("follows a person who asks for more contrast, and gives way to forced colours", async () => {
    const fill = "#808080";
    const { host } = await mount(<OuroScreen {...props(screen({ fill }))} />);
    const colour = (value: string) => {
      const probe = document.createElement("i");
      probe.style.cssText = `color: ${value}; forced-color-adjust: none`;
      document.body.append(probe);
      const { color } = getComputedStyle(probe);
      probe.remove();
      return color;
    };
    expect(getComputedStyle(part(host, "bar")).backgroundColor).toBe(colour(fillColors(fill, false).fill));
    await commands.emulateMedia({ contrast: "more" });
    await expect.poll(() => getComputedStyle(part(host, "bar")).backgroundColor).toBe(colour(fillColors(fill, true).fill));
    // Only Chromium draws forced colours.
    if (server.browser !== "chromium") return;
    await commands.emulateMedia({ contrast: "no-preference", forcedColors: "active" });
    await expect.poll(() => getComputedStyle(part(host, "bar")).backgroundColor).toBe(colour("Canvas"));
    expect(getComputedStyle(part(host, "bar")).borderBottomColor).toBe(colour("CanvasText"));
  });

  it("refreshes once by keyboard, and its button keeps focus and is busy until the app has answered and nothing is on its way", async () => {
    const quiet = screen({ refreshable: true });
    const { onEvent, answer } = slowApp(quiet);
    const { host, show } = await mount(<OuroScreen {...props(quiet, onEvent)} />);
    const status = page.getByRole("status");
    const button = refreshButton(host);
    expect(button.getAttribute("aria-label")).toBe("Refresh");
    expect(status.element().textContent).toBe("");
    expect(button.getAttribute("aria-busy")).toBeNull();
    expect(button.querySelector("svg")).not.toBeNull();
    await pressTab();
    expect(document.activeElement).toBe(button);
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("{Enter} ");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(part(host, "spinner")).not.toBeNull();
    expect(status.element().textContent).toBe("Refreshing");
    expect(onEvent.mock.calls.map(([event]) => event)).toEqual([{ id: "page", event: "refresh", origin: "keyboard" }]);
    // What's new is on its way when the app answers, so it goes on being busy.
    await show(screen({ refreshable: true, refreshing: true }), onEvent);
    await answer();
    expect(button.getAttribute("aria-disabled")).toBe("true");
    await show(quiet, onEvent);
    expect(button.getAttribute("aria-disabled")).toBeNull();
    expect(part(host, "spinner")).toBeNull();
    expect(status.element().textContent).toBe("");
    expect(document.activeElement).toBe(button);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => onEvent.mock.calls.length).toBe(2);
    await answer();
    expect(button.getAttribute("aria-disabled")).toBeNull();
  });

  it("sends pending typing before a page refresh and stays busy until both answers arrive", async () => {
    const tree = (text = "", edit = "0") => screen({ refreshable: true }, [node("note", "Screen.TextField", { label: "Order note", text, edit })]);
    let newest = tree();
    const answers: (() => void)[] = [];
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>((event) => {
      if (event.event === "change") newest = tree(event.value!.text as string, String(event.value!.edit));
      return new Promise((resolve) => answers.push(() => resolve(newest)));
    });
    const { host } = await mount(<OuroScreen {...props(newest, onEvent)} />);
    const input = host.querySelector("input")!;
    const button = refreshButton(host);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Leave at the door");
      input.dispatchEvent(new InputEvent("input", { bubbles: true }));
      button.click();
    });
    await expect.poll(() => onEvent.mock.calls.length).toBe(1);
    expect(onEvent.mock.calls[0]![0]).toEqual({ id: "note", event: "change", value: { text: "Leave at the door", edit: 1 } });
    expect(button.getAttribute("aria-busy")).toBe("true");
    await act(async () => answers.shift()!());
    await expect.poll(() => onEvent.mock.calls.length).toBe(2);
    expect(onEvent.mock.calls[1]![0].event).toBe("refresh");
    expect(button.getAttribute("aria-busy")).toBe("true");
    await act(async () => answers.shift()!());
    await expect.poll(() => button.getAttribute("aria-busy")).toBeNull();
    expect(input.value).toBe("Leave at the door");
    expect(onEvent).toHaveBeenCalledTimes(2);
  });

  it("sends one refresh for two presses in the same moment, and can be asked again when the app fails", async () => {
    const tree = screen({ refreshable: true, refreshLabel: "Look for new ones", refreshingLabel: "Looking" });
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => Promise.reject(new Error("offline")));
    const onError = vi.fn();
    const { host } = await mount(<OuroScreen {...props(tree, onEvent)} onError={onError} />);
    const button = page.getByRole("button", { name: "Look for new ones", exact: true }).element() as HTMLButtonElement;
    const said: string[] = [];
    const heard = new MutationObserver(() => said.push(part(host, "status").textContent!));
    heard.observe(part(host, "status"), { childList: true, characterData: true, subtree: true });
    await act(async () => {
      button.click();
      button.click();
    });
    await expect.poll(() => onError.mock.calls.length).toBe(1);
    await expect.poll(() => button.getAttribute("aria-disabled")).toBeNull();
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(said).toEqual(["Looking", ""]);
    heard.disconnect();
    await act(async () => button.click());
    await expect.poll(() => onEvent.mock.calls.length).toBe(2);
  });

  it("keeps the row a person is on in place when rows come in above it or go", async () => {
    await page.viewport(390, 600);
    const held = (from: number, without?: string) => [node("intro", "Stack", {}, [node("hello", "Text", { text: "Hello" })]), node("list", "Stack", { gap: "none" }, rows(from, 60).filter(({ id }) => id !== without)), node("across", "Stack", { direction: "horizontal" }, rows(60, 62))];
    const { host, show } = await mount(<OuroScreen {...props(screen({}, held(20)))} />);
    const at = (title: string) => [...host.querySelectorAll('[data-slot="item-title"]')].find((element) => element.textContent === title)!.getBoundingClientRect().top;
    window.scrollTo(0, 900);
    const first = [...host.querySelectorAll('[data-slot="item"]')].find((element) => element.getBoundingClientRect().bottom > 44)!.querySelector('[data-slot="item-title"]')!.textContent!;
    const second = `Row ${Number(first.slice(4)) + 1}`;
    const before = at(first);
    await show(screen({}, held(0)));
    expect(at(first)).toBeCloseTo(before, 0);
    expect(window.scrollY).toBeGreaterThan(1500);
    await show(screen({}, held(10)));
    expect(at(first)).toBeCloseTo(before, 0);
    // The row itself goes: the next one still there keeps its place.
    const next = at(second);
    await show(screen({}, held(10, first)));
    expect(at(second)).toBeCloseTo(next, 0);
  });

  it("keeps an app's own part in place by what it draws", async () => {
    await page.viewport(390, 600);
    const photos = (from: number) => Array.from({ length: 10 - from }, (_, index) => node(`photo-${from + index}`, "App.Photo", { tall: "400px" }));
    const { host, show } = await mount(<OuroScreen {...props(screen({ layout: "edge" }, photos(3)))} />);
    window.scrollTo(0, 1000);
    const at = () => host.querySelector('[data-photo="photo-6"]')!.getBoundingClientRect().top;
    const before = at();
    await show(screen({ layout: "edge" }, photos(0)));
    expect(at()).toBeCloseTo(before, 0);
    expect(window.scrollY).toBe(2200);
  });

  it("keeps the next row in place when an app's own part stops drawing anything", async () => {
    await page.viewport(390, 600);
    const parts = (drawn: boolean) => [...rows(0, 10), node("photo", "App.Photo", { tall: drawn ? "200px" : "0px" }), ...rows(10, 40)];
    const { host, show } = await mount(<OuroScreen {...props(screen({ layout: "edge" }, parts(true)))} />);
    const at = (title: string) => page.getByText(title, { exact: true }).element().getBoundingClientRect().top;
    window.scrollTo(0, host.querySelector('[data-photo="photo"]')!.getBoundingClientRect().top + window.scrollY - 40);
    const before = at("Row 10");
    await show(screen({ layout: "edge" }, parts(false)));
    expect(at("Row 10")).toBeCloseTo(before, 0);
  });

  it("keeps a row whose parts stand side by side in place when those are others", async () => {
    await page.viewport(390, 600);
    const held = (from: number, photo: string) => [...rows(from, 30), node("across", "Stack", { direction: "horizontal" }, [node(photo, "App.Photo", { tall: "900px" })]), ...rows(30, 60)];
    const { host, show } = await mount(<OuroScreen {...props(screen({ layout: "edge" }, held(10, "old")))} />);
    const at = (photo: string) => host.querySelector(`[data-photo="${photo}"]`)!.getBoundingClientRect().top;
    window.scrollBy(0, at("old") + 100);
    expect(at("old")).toBeCloseTo(-100, 0);
    await show(screen({ layout: "edge" }, held(0, "new")));
    expect(at("new")).toBeCloseTo(-100, 0);
  });

  it("stays where it is scrolled to when no row in view is left, also with the next row right under the window", async () => {
    await page.viewport(390, 600);
    const photo = (id: string, tall: string) => node(id, "App.Photo", { tall });
    const below = [photo("below", "100px"), photo("last", "2000px")];
    const { host, show } = await mount(<OuroScreen {...props(screen({ layout: "edge" }, [photo("old", "1000px"), ...below]))} />);
    const at = () => host.querySelector('[data-photo="below"]')!.getBoundingClientRect().top;
    window.scrollTo(0, 444);
    expect(at()).toBe(600);
    await show(screen({ layout: "edge" }, [photo("new", "1200px"), ...below]));
    expect(window.scrollY).toBe(444);
    expect(at()).toBe(800);
  });

  it("keeps the first row a person can see in place when the one right behind the bar grows", async () => {
    await page.viewport(390, 600);
    const photos = (tall: string) => [node("behind", "App.Photo", { tall }), ...["seen", "last"].map((id) => node(id, "App.Photo", { tall: "1000px" }))];
    const { host, show } = await mount(<OuroScreen {...props(screen({ layout: "edge" }, photos("400px")))} />);
    const box = (id: string) => host.querySelector(`[data-photo="${id}"]`)!.getBoundingClientRect();
    window.scrollTo(0, 400);
    expect(box("behind").bottom).toBe(part(host, "bar").getBoundingClientRect().bottom);
    const before = box("seen").top;
    await show(screen({ layout: "edge" }, photos("500px")));
    expect(box("seen").top).toBe(before);
  });

  it("leaves the window where it is scrolled to when the same page is drawn again", async () => {
    await page.viewport(390, 600);
    const tree = screen({}, rows(0, 60));
    const { show } = await mount(<OuroScreen {...props(tree)} />);
    window.scrollTo(0, 700);
    await show(tree, () => tree);
    expect(window.scrollY).toBe(700);
  });

  it("leaves the window where it is scrolled to when one tree that isn't a page replaces another", async () => {
    await page.viewport(390, 600);
    const list = (id: string) => node(id, "Stack", {}, rows(0, 60));
    const { show } = await mount(<OuroScreen {...props(list("list"))} />);
    window.scrollTo(0, 700);
    await show(list("another"));
    expect(window.scrollY).toBe(700);
  });

  it("gives way to a tree that isn't a page, and back, while the window is scrolled", async () => {
    await page.viewport(390, 600);
    const list = (from: number) => node("list", "Stack", {}, rows(from, 60));
    const { host, show } = await mount(<OuroScreen {...props(screen({}, rows(0, 60)))} />);
    window.scrollTo(0, 700);
    await show(list(0));
    expect(part(host, "bar")).toBeNull();
    window.scrollTo(0, 700);
    await show(list(1));
    expect(host.querySelectorAll('[data-slot="item"]')).toHaveLength(59);
    await show(screen({}, rows(0, 60)));
    expect(window.scrollY).toBe(0);
  });

  it("shows new rows to somebody at the very top, and starts another page at its top", async () => {
    await page.viewport(390, 600);
    const { host, show } = await mount(<OuroScreen {...props(screen({}, rows(20, 60)))} />);
    await show(screen({}, rows(0, 60)));
    expect(window.scrollY).toBe(0);
    expect(host.querySelector('[data-slot="item-title"]')!.getBoundingClientRect().top).toBeLessThan(100);
    window.scrollTo(0, 700);
    await show(screen({ title: "Renamed" }, rows(0, 60)));
    expect(window.scrollY).toBe(700);
    await show(screen({}, rows(0, 60), "another"));
    expect(window.scrollY).toBe(0);
  });
});
