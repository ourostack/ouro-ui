import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import { OuroScreen, type OuroScreenPartProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";

const catalog = screenCatalog({ "App.Hand": { description: "A waving hand.", props: {} } });
const components = { "App.Hand": ({ node: { id } }: OuroScreenPartProps) => <span data-part={id} role="img" aria-label="A waving hand">👋</span> };
const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const text = (id: string, words = id) => node(id, "Text", { text: words });

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

async function mount(tree: ComposedNode) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const show = (next: ComposedNode) => act(async () => root.render(<OuroScreen catalog={catalog} tree={next} components={components} onEvent={() => next} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />));
  await show(tree);
  return { host, show };
}

const middleOf = ({ left, right }: { left: number; right: number }) => (left + right) / 2;

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
  document.documentElement.style.removeProperty("font-size");
  document.documentElement.style.removeProperty("overflow-anchor");
});

describe("OuroScreen's centred group", () => {
  it("puts a picture, an app's part, its words and a row of buttons in the middle, and leaves a card's words at the start", async () => {
    await page.viewport(390, 800);
    const { host } = await mount(node("intro", "Screen.Centered", {}, [
      node("drawing", "Screen.Picture", { label: "A drawing from Sam", file: "pictures/face.png", emoji: "👀" }),
      node("hand", "App.Hand"),
      node("title", "Heading", { text: "How would you like to be reminded to cook dinner?" }),
      text("words"),
      node("actions", "Stack", { direction: "horizontal" }, [node("now", "Screen.Button", { label: "Now" }), node("later", "Screen.Button", { label: "Later" })]),
      node("card", "Card", {}, [text("inside")]),
    ]));
    const box = (element: Element) => element.getBoundingClientRect();
    const words = (said: string) => [...host.querySelectorAll('[data-slot="ouro-screen-text"]')].find((element) => element.textContent === said)!;
    const [now, later] = [...host.querySelectorAll("button")].map(box);
    for (const shown of [box(host.querySelector('[data-slot="picture"]')!), box(host.querySelector('[data-part="hand"]')!), box(host.querySelector("h2")!), box(words("words")), { left: now!.left, right: later!.right }]) expect(Math.abs(middleOf(shown) - 195)).toBeLessThanOrEqual(1);
    expect(now!.top).toBe(later!.top);
    expect([host.querySelector("h2")!, words("words")].map((element) => getComputedStyle(element).textAlign)).toEqual(["center", "center"]);
    expect(box(host.querySelector('[data-slot="card"]')!).width).toBe(390);
    expect(getComputedStyle(words("inside")).textAlign).toBe("start");
  });

  it("stops its words at 560px until text is past one and a half times its usual size", async () => {
    await page.viewport(1024, 800);
    const { host } = await mount(node("intro", "Screen.Centered", {}, [text("words", "Every week has a dinner for every evening. ".repeat(8)), node("title", "Heading", { text: "Every week has a dinner for every evening. ".repeat(8) })]));
    const widths = () => ["text", "heading"].map((slot) => host.querySelector(`[data-slot="ouro-screen-${slot}"]`)!.getBoundingClientRect().width);
    expect(widths()).toEqual([560, 560]);
    document.documentElement.style.fontSize = "150%";
    expect(widths()).toEqual([560, 560]);
    document.documentElement.style.fontSize = "200%";
    expect(widths()).toEqual([1024, 1024]);
  });

  it("keeps a word too long for the window inside it", async () => {
    await page.viewport(320, 800);
    const { host } = await mount(node("intro", "Screen.Centered", {}, [text("words", "a".repeat(200))]));
    const { left, right } = host.querySelector('[data-slot="ouro-screen-text"]')!.getBoundingClientRect();
    expect([left, right]).toEqual([0, 320]);
  });

  it("puts a badge in the middle, and lets what fills a column fill it", async () => {
    await page.viewport(390, 800);
    const { host } = await mount(node("intro", "Screen.Centered", {}, [
      node("new", "Badge", { text: "New" }),
      node("line", "Separator"),
      node("list", "List", { items: ["Salt", "Oil"] }),
      node("row", "Screen.Item", { title: "Salt" }),
      node("close", "Screen.Centered", {}, [text("words", "Hello")]),
    ]));
    const box = (selector: string) => host.querySelector(selector)!.getBoundingClientRect();
    expect(box('[data-slot="badge"]').width).toBeLessThan(100);
    expect(middleOf(box('[data-slot="badge"]'))).toBeCloseTo(195, 0);
    for (const slot of ["separator", "ouro-screen-list", "item"]) expect(box(`[data-slot="${slot}"]`).width, slot).toBe(390);
    expect(getComputedStyle(host.querySelector('[data-slot="ouro-screen-list"]')!).textAlign).toBe("start");
  });

  it("spaces what it holds as a Stack does", async () => {
    const gaps: Record<string, number> = { none: 0, small: 8, medium: 16, large: 24 };
    const held = (props: ComposedNode["props"]) => node("intro", "Screen.Centered", props, [text("one"), text("two")]);
    const { host, show } = await mount(held({}));
    const gap = () => {
      const [one, two] = [...host.querySelectorAll('[data-slot="ouro-screen-text"]')].map((element) => element.getBoundingClientRect());
      return two!.top - one!.bottom;
    };
    expect(gap()).toBe(16);
    for (const [name, pixels] of Object.entries(gaps)) {
      await show(held({ gap: name }));
      expect(gap(), name).toBe(pixels);
    }
  });

  it("takes no space and no gap while it holds nothing, or only groups that hold nothing", async () => {
    const around = (group: ComposedNode) => node("page", "Stack", {}, [text("above"), group, text("below")]);
    const { host, show } = await mount(around(node("intro", "Screen.Centered")));
    const gap = () => {
      const [above, below] = ["above", "below"].map((words) => [...host.querySelectorAll('[data-slot="ouro-screen-text"]')].find((element) => element.textContent === words)!.getBoundingClientRect());
      return below!.top - above!.bottom;
    };
    expect(gap()).toBe(16);
    await show(around(node("intro", "Screen.Centered", {}, [node("close", "Screen.Centered")])));
    expect(gap()).toBe(16);
    await show(around(node("intro", "Screen.Centered", {}, [node("close", "Screen.Centered"), text("words")])));
    expect(gap()).toBeGreaterThan(40);
  });

  it("adds no stop, role or name of its own, and reads what it holds in order", async () => {
    const { host } = await mount(node("intro", "Screen.Centered", {}, [node("hand", "App.Hand"), node("title", "Heading", { text: "Reminders" }), text("words"), node("later", "Screen.Button", { label: "Not now" })]));
    const group = host.querySelector("h2")!.parentElement!;
    expect(["role", "tabindex", "aria-label", "aria-labelledby"].filter((name) => group.hasAttribute(name))).toEqual([]);
    expect(group.tagName).toBe("DIV");
    expect([...group.querySelectorAll('[role="img"], h2, p, button')].map((element) => element.getAttribute("aria-label") ?? element.textContent)).toEqual(["A waving hand", "Reminders", "words", "Not now"]);
    await pressTab();
    expect(document.activeElement).toBe(host.querySelector("button"));
  });

  it("keeps the row a person is on in place when rows come in above it in the group", async () => {
    await page.viewport(390, 600);
    document.documentElement.style.setProperty("overflow-anchor", "none");
    const held = (from: number) => node("page", "Screen.Page", { title: "Orders" }, [node("empty", "Screen.Centered"), node("rows", "Screen.Centered", {}, Array.from({ length: 60 - from }, (_, index) => text(`Row ${from + index}`)))]);
    const { host, show } = await mount(held(20));
    window.scrollTo(0, 500);
    const row = () => [...host.querySelectorAll('[data-slot="ouro-screen-text"]')].find((element) => element.textContent === "Row 40")!.getBoundingClientRect().top;
    const before = row();
    await show(held(0));
    expect(row()).toBeCloseTo(before, 0);
  });
});
