import { StrictMode, Suspense, createContext, createRef, startTransition, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { OuroScreen, type OuroScreenActions, type OuroScreenPartProps, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode, type ScreenEventMessage } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const catalog = screenCatalog();
const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const button = (props: ComposedNode["props"] = {}) => node("delete", "Screen.Button", { label: "Delete 3 photos", ...props });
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

const props = (tree: ComposedNode, onEvent: OuroScreenProps["onEvent"] = () => tree): OuroScreenProps => ({ catalog, tree, onEvent, onProblems: () => {} });

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
});

describe("OuroScreen", () => {
  it("draws an item with independent content and action presses in reading order", async () => {
    const tree = node("row", "Screen.Item", { title: "Maya", description: "6 minutes ago", pressable: true, media: "face", mediaSize: "icon", actions: ["react"] }, [
      node("like", "Screen.Button", { label: "Like" }),
      node("face", "Text", { text: "🙂" }),
      node("react", "Screen.Button", { label: "React" }),
      node("badge", "Badge", { text: "New" }),
    ]);
    const events = vi.fn<OuroScreenProps["onEvent"]>(() => tree);
    const { host } = await mount(<OuroScreen {...props(tree, events)} />);
    const buttons = [...host.querySelectorAll("button")];
    expect(buttons.map((button) => button.textContent)).toEqual(["Maya", "Like", "React"]);
    for (const button of buttons) {
      await act(async () => button.click());
      await expect.poll(() => events.mock.calls.length).toBe(buttons.indexOf(button) + 1);
    }
    expect(events.mock.calls.map(([event]) => event.id)).toEqual(["row", "like", "react"]);
    expect(host.querySelector('[data-slot="item-content"]')?.textContent).toBe("LikeNew");
    expect(host.querySelector('[data-slot="item-media"]')?.textContent).toContain("🙂");
  });

  it("draws a row's content in the tree's order, and speaks the row by its @label", async () => {
    const row = (props: Record<string, unknown>) => node("row", "Screen.Item", { title: "Maya", "@label": "Maya, 6 minutes ago", ...props }, [
      node("one", "Badge", { text: "One" }),
      node("two", "Badge", { text: "Two" }),
    ]);
    const { host, root } = await mount(<OuroScreen {...props(row({}))} />);
    expect(page.getByRole("group", { name: "Maya, 6 minutes ago", exact: true }).elements()).toHaveLength(1);
    expect(host.querySelector("button")).toBeNull();
    const [one, two] = ["One", "Two"].map((text) => page.getByText(text, { exact: true }).element().closest('[data-slot="badge"]')!.getBoundingClientRect());
    expect(Math.round(two!.top - one!.bottom)).toBe(8);
    expect(two!.left).toBe(one!.left);
    // Each badge is as wide as its words, not as the row.
    expect(one!.width).toBeLessThan(host.querySelector('[data-slot="item-content"]')!.getBoundingClientRect().width / 2);
    await act(async () => root.render(<OuroScreen {...props(row({ pressable: true }))} />));
    expect(page.getByRole("button", { name: "Maya, 6 minutes ago", exact: true }).elements()).toHaveLength(1);
  });

  it("draws a button and a badge as wide as their words in a column, and a card as wide as the column", async () => {
    const parts = (id: string) => [node(`${id}-button`, "Screen.Button", { label: "Back", variant: "plain" }), node(`${id}-badge`, "Badge", { text: "On" })];
    const { host } = await mount(<OuroScreen {...props(node("root", "Stack", {}, [...parts("root"), node("card", "Card", {}, parts("card"))]))} />);
    host.style.width = "360px";
    const card = host.querySelector('[data-slot="card"]')!;
    await expect.poll(() => card.getBoundingClientRect().width).toBe(360);
    const columns = [host.querySelector("button")!.parentElement!, card.querySelector("button")!.parentElement!];
    for (const column of columns) {
      const { left, width } = column.getBoundingClientRect();
      for (const slot of ["button", "badge"]) {
        const part = column.querySelector(`:scope > [data-slot="${slot}"]`)!.getBoundingClientRect();
        expect(part.left, slot).toBe(left);
        expect(part.width, slot).toBeLessThan(width / 2);
      }
    }
  });

  it("draws a row of words alone with no empty places", async () => {
    const { host } = await mount(<OuroScreen {...props(node("row", "Screen.Item", { title: "Maya", variant: "outline", size: "sm" }))} />);
    expect([...host.querySelectorAll('[data-slot^="item"]')].map((part) => part.getAttribute("data-slot"))).toEqual(["item", "item-body", "item-title"]);
    const style = getComputedStyle(host.querySelector('[data-slot="item"]')!);
    expect(style.borderTopWidth).toBe("1px");
    expect(style.paddingTop).toBe("8px");
  });

  it("draws a static row as a group named by its title or @label, so its action says whose it is", async () => {
    for (const [name, label] of [["Leo", {}], ["Leo, 2 hours ago", { "@label": "Leo, 2 hours ago" }]] as const) {
      const { host } = await mount(<OuroScreen {...props(node("leo", "Screen.Item", { title: "Leo", actions: ["cheer"], ...label }, [node("cheer", "Screen.Button", { label: "Cheer" })]))} />);
      const group = page.getByRole("group", { name, exact: true });
      expect(group.element()).toBe(host.querySelector('[data-slot="item"]'));
      expect(group.getByRole("button", { name: "Cheer" }).elements()).toHaveLength(1);
    }
  });

  it("fits a row with content in a narrow column of nested stacks", async () => {
    const { host } = await mount(<OuroScreen {...props(node("across", "Stack", { direction: "horizontal" }, [
      node("down", "Stack", {}, [node("row", "Screen.Item", { title: "Maya" }, [node("words", "Text", { text: "Words" })])]),
    ]))} />);
    host.style.width = "280px";
    await expect.poll(() => host.querySelector('[data-slot="item"]')!.getBoundingClientRect().width).toBeLessThanOrEqual(280);
    expect(host.scrollWidth).toBe(host.clientWidth);
  });

  it("keeps focus on a row when the screen moves it", async () => {
    const tree = (move: boolean) => node("root", "Stack", {}, [
      node("left", "Stack", {}, move ? [] : [node("row", "Screen.Item", { title: "Maya", pressable: true })]),
      node("right", "Stack", {}, move ? [node("row", "Screen.Item", { title: "Maya", pressable: true })] : []),
    ]);
    const { host, root } = await mount(<OuroScreen {...props(tree(false))} />);
    host.querySelector("button")!.focus();
    await act(async () => root.render(<OuroScreen {...props(tree(true))} />));
    expect(document.activeElement).toBe(host.querySelector("button"));
  });

  it("renders success and warning statuses with their theme colours", async () => {
    const tree = node("root", "Stack", {}, ["success", "warning"].flatMap((tone) => [
      node(`${tone}-badge`, "Badge", { text: tone, tone }),
      node(`${tone}-alert`, "Alert", { title: tone, tone }),
    ]));
    const { host } = await mount(<OuroScreen {...props(tree)} />);
    const reference = document.createElement("span");
    host.append(reference);
    for (const [index, tone] of ["success", "warning"].entries()) {
      reference.style.backgroundColor = `var(--${tone})`;
      expect(getComputedStyle(host.querySelectorAll<HTMLElement>('[data-slot="badge"]')[index]!).backgroundColor)
        .toBe(getComputedStyle(reference).backgroundColor);
      expect(host.querySelectorAll('[data-slot="alert"]')[index]!.getAttribute("data-tone")).toBe(tone);
    }
  });

  it("gives an appearance class the screen's own actionable development message", async () => {
    const report = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { root } = await mount(<OuroScreen {...props(button())} className="bg-primary" />);
      expect(report).toHaveBeenCalledWith('[ouro-ui] OuroScreen: "bg-primary" sets appearance, and className is for layout only. Fix: <OuroScreen className="max-w-md" />.');
      await act(async () => root.render(<OuroScreen {...props(button())} className="bg-primary" />));
      expect(report).toHaveBeenCalledOnce();
    } finally {
      report.mockRestore();
    }
  });

  it.each(["inherited", "undefined"] as const)("rejects an %s app renderer instead of invoking it", async (kind) => {
    const appCatalog = screenCatalog({ "App.Wheel": { description: "A wheel.", props: {} } });
    const renderer = vi.fn(() => <span>Untrusted renderer</span>);
    const components = (kind === "inherited" ? Object.create({ "App.Wheel": renderer }) : { "App.Wheel": undefined }) as NonNullable<OuroScreenProps["components"]>;
    const report = vi.fn();
    const { host } = await mount(<OuroScreen {...props(node("wheel", "App.Wheel"))} catalog={appCatalog} components={components} onProblems={report} />);
    expect(renderer).not.toHaveBeenCalled();
    expect(host.textContent).toBe("");
    expect(report).toHaveBeenCalledWith([{ path: "/component", message: "App.Wheel needs a component in OuroScreen's components map." }]);
  });

  it("reports a catalog component without a web renderer before drawing any of its tree", async () => {
    const extended = { ...catalog, components: { ...catalog.components, Custom: { description: "A custom display.", props: {} } } };
    const tree = node("root", "Stack", {}, [node("custom", "Custom")]);
    const report = vi.fn();
    const { host } = await mount(<OuroScreen {...props(tree)} catalog={extended} onProblems={report} />);
    expect(host.textContent).toBe("");
    expect(report).toHaveBeenCalledWith([{ path: "/children/0/component", message: "Custom has no OuroScreen renderer." }]);
  });

  it("updates an app renderer when only the components map changes", async () => {
    const appCatalog = screenCatalog({ "App.Wheel": { description: "A wheel.", props: {} } });
    const tree = node("wheel", "App.Wheel");
    const { host, root } = await mount(<OuroScreen {...props(tree)} catalog={appCatalog} components={{ "App.Wheel": () => <span>Old wheel</span> }} />);
    await act(async () => root.render(<OuroScreen {...props(tree)} catalog={appCatalog} components={{ "App.Wheel": () => <span>New wheel</span> }} />));
    expect(host.textContent).toBe("New wheel");
  });

  it("does not restore a removed outside control into a screen with the same node id", async () => {
    const tree = (move: boolean) => node("root", "Stack", {}, [
      node("left", "Stack", {}, move ? [] : [button()]),
      node("right", "Stack", {}, move ? [button()] : []),
    ]);
    const { host, root } = await mount(<><button data-test-harness data-ouro-screen-node="delete">Outside</button><OuroScreen {...props(tree(false))} /></>);
    host.querySelector("button")!.focus();
    await act(async () => root.render(<>{null}<OuroScreen {...props(tree(true))} /></>));
    expect(document.activeElement).toBe(document.body);
  });

  it("does not steal focus assigned during a commit that moves the screen control", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    function FocusOutside() {
      useLayoutEffect(() => outside.focus(), []);
      return null;
    }
    const tree = (move: boolean) => node("root", "Stack", {}, [
      node("left", "Stack", {}, move ? [] : [button()]),
      node("right", "Stack", {}, move ? [button()] : []),
    ]);
    try {
      const { host, root } = await mount(<>{null}<OuroScreen {...props(tree(false))} /></>);
      host.querySelector("button")!.focus();
      await act(async () => root.render(<><FocusOutside /><OuroScreen {...props(tree(true))} /></>));
      expect(document.activeElement).toBe(outside);
    } finally {
      outside.remove();
    }
  });

  it("sends the queued presses after a catalog that rejects the tree comes and goes", async () => {
    const tree = button();
    let finish!: (tree: ComposedNode) => void;
    const events = vi.fn<OuroScreenProps["onEvent"]>()
      .mockImplementationOnce(() => new Promise<ComposedNode>((resolve) => { finish = resolve; }))
      .mockReturnValue(tree);
    const report = vi.fn();
    const { host, root } = await mount(<OuroScreen {...props(tree, events)} onProblems={report} />);
    await act(async () => { host.querySelector("button")!.click(); host.querySelector("button")!.click(); });
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => root.render(<OuroScreen {...props(tree, events)} catalog={{ ...catalog, components: {} }} onProblems={report} />));
    await act(async () => root.render(<OuroScreen {...props(tree, events)} onProblems={report} />));
    expect(report).toHaveBeenCalledOnce();
    await act(async () => finish(button({ unexpected: true })));
    await expect.poll(() => events.mock.calls.length).toBe(2);
    expect(report).toHaveBeenCalledTimes(2);
  });

  it("checks a queued press against the answer before the app publishes it", async () => {
    let finish!: (tree: ComposedNode) => void;
    const done = button({ label: "Done" });
    const events = vi.fn<OuroScreenProps["onEvent"]>()
      .mockImplementationOnce(() => new Promise<ComposedNode>((resolve) => { finish = resolve; }))
      .mockReturnValue(done);
    const { host, root } = await mount(<OuroScreen {...props(button(), events)} />);
    await act(async () => { host.querySelector("button")!.click(); host.querySelector("button")!.click(); });
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => root.render(<OuroScreen {...props(button({ busy: true, disabled: true }), events)} />));
    await act(async () => finish(done));
    await expect.poll(() => events.mock.calls.length).toBe(2);
  });

  it("drops the answer and the queued presses once the screen has gone", async () => {
    let finish!: (tree: ComposedNode) => void;
    const events = vi.fn<OuroScreenProps["onEvent"]>(() => new Promise<ComposedNode>((resolve) => { finish = resolve; }));
    const report = vi.fn();
    const { host, root } = await mount(<OuroScreen {...props(button(), events)} onProblems={report} />);
    await act(async () => { host.querySelector("button")!.click(); host.querySelector("button")!.click(); });
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => root.unmount());
    roots.splice(roots.indexOf(root), 1);
    await act(async () => finish(button({ unexpected: true })));
    expect(report).not.toHaveBeenCalled();
    expect(events).toHaveBeenCalledOnce();
  });

  it("goes on with the queued presses while a Suspense boundary hides the screen", async () => {
    let finish!: (tree: ComposedNode) => void;
    const tree = button();
    const events = vi.fn<OuroScreenProps["onEvent"]>()
      .mockImplementationOnce(() => new Promise<ComposedNode>((resolve) => { finish = resolve; }))
      .mockReturnValue(tree);
    const { draw, release } = hiding(<OuroScreen {...props(tree, events)} />);
    const { host, root } = await mount(draw(false));
    await act(async () => { host.querySelector("button")!.click(); host.querySelector("button")!.click(); });
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => root.render(draw(true)));
    expect(getComputedStyle(find(host, '[data-ouro="ouro-screen"]')).display).toBe("none");
    await act(async () => finish(tree));
    await expect.poll(() => events.mock.calls.length).toBe(2);
    await act(async () => release());
  });

  it("draws the complete display catalog and applies defaults", async () => {
    const tree = node("root", "Card", {}, [
      node("heading", "Heading", { text: "Dinner" }),
      node("text", "Text", { text: "Ready tonight" }),
      node("image", "Image", { url: "https://example.com/image.png", description: "A meal" }),
      node("row", "Stack", { direction: "horizontal" }, [node("badge", "Badge", { text: "New" })]),
      node("list", "List", { items: ["One", "Two"], ordered: true }),
      node("other-list", "List", { items: ["Three"], ordered: false }),
      node("facts", "DescriptionList", { items: [{ term: "Time", detail: "25 min" }] }),
      node("line", "Separator"),
      node("alert", "Alert", { title: "Ready" }),
      button({ "@label": "Delete 3 photos from album" }),
    ]);
    const { host } = await mount(<OuroScreen {...props(tree)} />);
    expect(host.querySelector("h2")?.textContent).toBe("Dinner");
    expect(host.querySelector("img")?.alt).toBe("A meal");
    expect(host.querySelectorAll("ol li")).toHaveLength(2);
    expect(host.querySelector("h2")?.dataset.slot).toBe("ouro-screen-heading");
    expect(host.querySelector('[data-slot="ouro-screen-text"]')?.textContent).toBe("Ready tonight");
    expect(host.querySelector("ol")?.dataset.slot).toBe("ouro-screen-list");
    expect(host.querySelector("ul")?.dataset.slot).toBe("ouro-screen-list");
    expect(host.querySelector("dd")?.textContent).toContain("25 min");
    expect(page.getByRole("button", { name: "Delete 3 photos from album" }).element()).toBeTruthy();
    expect(host.querySelectorAll('[role="separator"]')).toHaveLength(1);
    expect(host.querySelector("[hidden]")).toBeNull();
  });

  it("places a card's first image in its media slot and keeps later images in the body", async () => {
    const image = (id: string, aspect?: string) => node(id, "Image", { url: `https://example.com/${id}.png`, description: id, ...(aspect ? { aspect } : {}) });
    const tree = node("root", "Stack", {}, [
      node("cover-card", "Card", {}, [image("cover", "portrait"), node("title", "Text", { text: "Cover story" }), image("inside", "wide")]),
      node("body-card", "Card", {}, [node("body", "Text", { text: "Body first" }), image("later", "landscape")]),
      node("empty-card", "Card"),
    ]);
    const { host } = await mount(<OuroScreen {...props(tree)} />);
    const cards = host.querySelectorAll('[data-slot="card"]');
    expect(cards[0]!.querySelector('[data-slot="card-media"] img')?.getAttribute("alt")).toBe("cover");
    expect(cards[0]!.querySelector('[data-slot="card-content"] img')?.getAttribute("alt")).toBe("inside");
    expect(cards[0]!.querySelectorAll("img")).toHaveLength(2);
    expect(cards[1]!.querySelector('[data-slot="card-media"]')).toBeNull();
    expect(cards[1]!.querySelector('[data-slot="card-content"] img')?.getAttribute("alt")).toBe("later");
    expect(cards[2]!.querySelector("img")).toBeNull();
    const frames = host.querySelectorAll<HTMLElement>('[data-slot="aspect-ratio"]');
    const ratio = (frame: HTMLElement) => {
      const [width, height = "1"] = getComputedStyle(frame).aspectRatio.split("/");
      return Number(width) / Number(height);
    };
    expect(frames).toHaveLength(3);
    expect(ratio(frames[0]!)).toBeCloseTo(3 / 4, 4);
    expect(ratio(frames[1]!)).toBeCloseTo(16 / 9, 4);
    expect(ratio(frames[2]!)).toBeCloseTo(4 / 3, 4);
  });

  it("draws horizontal and vertical stacks with their requested spacing", async () => {
    const tree = node("root", "Stack", { "@label": "Layouts" }, [
      node("row", "Stack", { "@label": "Horizontal", direction: "horizontal", gap: "large" }),
      node("column", "Stack", { "@label": "Vertical", direction: "vertical", gap: "small" }),
      node("default-row", "Stack", { "@label": "Default horizontal", direction: "horizontal" }),
      node("none", "Stack", { "@label": "No gap", gap: "none" }),
    ]);
    const { host } = await mount(<OuroScreen {...props(tree)} />);
    const style = (label: string) => getComputedStyle(host.querySelector<HTMLElement>(`[aria-label="${label}"]`)!);
    const spacing = (steps: number) => {
      const measure = document.createElement("div");
      measure.style.width = `calc(var(--spacing) * ${steps})`;
      host.append(measure);
      const width = getComputedStyle(measure).width;
      measure.remove();
      return width;
    };
    expect(style("Horizontal").flexDirection).toBe("row");
    expect(style("Horizontal").gap).toBe(spacing(6));
    expect(style("Vertical").flexDirection).toBe("column");
    expect(style("Vertical").gap).toBe(spacing(2));
    expect(style("Default horizontal").gap).toBe(spacing(4));
    expect(style("Layouts").gap).toBe(spacing(4));
    expect(style("No gap").gap).toBe("0px");
    host.style.setProperty("--spacing", "0.375rem");
    expect(style("Horizontal").gap).toBe(spacing(6));
    expect(style("Vertical").gap).toBe(spacing(2));
    expect(style("Layouts").gap).toBe(spacing(4));
  });

  it("applies text, badge and alert tones without changing their content", async () => {
    const tree = node("root", "Stack", {}, [
      node("plain", "Text", { text: "Plain text" }),
      node("muted", "Text", { text: "Muted text", tone: "muted" }),
      node("default-badge", "Badge", { text: "Neutral" }),
      node("status", "Badge", { text: "Danger", tone: "danger" }),
      node("default-alert", "Alert", { title: "Information" }),
      node("danger-alert", "Alert", { title: "Problem", tone: "danger" }),
    ]);
    const { host } = await mount(<OuroScreen {...props(tree)} />);
    const text = host.querySelectorAll<HTMLElement>('[data-slot="ouro-screen-text"]');
    const reference = document.createElement("span");
    reference.style.color = "var(--muted-foreground)";
    host.append(reference);
    expect(getComputedStyle(text[0]!).color).not.toBe(getComputedStyle(text[1]!).color);
    expect(getComputedStyle(text[1]!).color).toBe(getComputedStyle(reference).color);
    const badges = host.querySelectorAll<HTMLElement>('[data-slot="badge"]');
    expect(badges[0]!.textContent).toContain("Neutral");
    expect(badges[1]!.textContent).toContain("Danger");
    expect(getComputedStyle(badges[0]!).color).not.toBe(getComputedStyle(badges[1]!).color);
    const alerts = host.querySelectorAll<HTMLElement>('[data-slot="alert"]');
    expect(alerts[0]!.textContent).toContain("Information");
    expect(alerts[1]!.textContent).toContain("Problem");
    expect(alerts[0]!.getAttribute("data-tone")).toBe("primary");
    expect(alerts[0]!.getAttribute("role")).toBe("status");
    expect(alerts[1]!.getAttribute("role")).toBe("alert");
  });

  it("sends the same press from pointer, keyboard and a virtual click with their origins", async () => {
    const events: ScreenEventMessage[] = [];
    const tree = button();
    const { host } = await mount(<OuroScreen {...props(tree, (event) => { events.push(event); return tree; })} />);
    const control = host.querySelector("button")!;
    await userEvent.click(control);
    await expect.poll(() => events.length).toBe(1);
    control.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => events.length).toBe(2);
    await act(async () => control.click());
    await expect.poll(() => events.length).toBe(3);
    expect(events).toEqual(["pointer", "keyboard", "assistive-technology"].map((origin) => ({ id: "delete", event: "press", origin })));
  });

  it("keeps the last good tree and reports an invalid or incompletely rendered tree", async () => {
    const report = vi.fn();
    const { host, root } = await mount(<OuroScreen {...props(button())} onProblems={report} />);
    await act(async () => root.render(<OuroScreen {...props(button({ unexpected: true }))} onProblems={report} />));
    expect(host.querySelector("button")?.textContent).toContain("Delete 3 photos");
    expect(report.mock.calls[0]![0][0].path).toBe("/props/unexpected");
    const localCatalog = screenCatalog({ "App.Wheel": { description: "A wheel.", props: {} } });
    await act(async () => root.render(<OuroScreen {...props(node("wheel", "App.Wheel"))} catalog={localCatalog} onProblems={report} />));
    expect(host.querySelector("button")?.textContent).toContain("Delete 3 photos");
    expect(report.mock.calls.at(-1)![0][0].path).toBe("/component");
  });

  it("still presses the screen it shows while the published tree has problems", async () => {
    const tree = button();
    const events = vi.fn(() => tree);
    const { host, root } = await mount(<OuroScreen {...props(tree, events)} />);
    await act(async () => root.render(<OuroScreen {...props(button({ unexpected: true }), events)} />));
    await act(async () => host.querySelector("button")!.click());
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => root.render(<OuroScreen {...props(tree, events)} />));
    await act(async () => host.querySelector("button")!.click());
    await expect.poll(() => events.mock.calls.length).toBe(2);
  });

  it("reports a tree's problems once, however often the app draws it, and again after a good tree", async () => {
    const report = vi.fn();
    const bad = button({ unexpected: true });
    const draw = (tree: ComposedNode) => <OuroScreen {...props(tree)} catalog={screenCatalog()} components={{}} onProblems={report} />;
    const { root } = await mount(draw(bad));
    await act(async () => root.render(draw(bad)));
    expect(report).toHaveBeenCalledOnce();
    await act(async () => root.render(draw(button({ alsoUnexpected: true }))));
    expect(report).toHaveBeenCalledTimes(2);
    await act(async () => root.render(draw(button())));
    await act(async () => root.render(draw(bad)));
    expect(report).toHaveBeenCalledTimes(3);
  });

  it("rejects a second queued press after the first disables the button", async () => {
    const events = vi.fn();
    function App() {
      const [disabled, setDisabled] = useState(false);
      return <OuroScreen {...props(button({ disabled }), (event) => { events(event); setDisabled(true); return button({ disabled: true }); })} />;
    }
    const { host } = await mount(<App />);
    const control = host.querySelector("button")!;
    expect(control.hasAttribute("data-disabled")).toBe(false);
    await act(async () => { control.click(); control.click(); });
    await expect.poll(() => control.getAttribute("aria-disabled")).toBe("true");
    expect(control.getAttribute("data-disabled")).toBe("true");
    await act(async () => control.click());
    expect(events).toHaveBeenCalledOnce();
  });

  it("draws the answer until the app publishes another tree, and checks the next press against it", async () => {
    const events = vi.fn<OuroScreenProps["onEvent"]>()
      .mockReturnValueOnce(button({ label: "Delete 5 photos", exact: true }))
      .mockReturnValue(button({ label: "Deleted" }));
    const tree = button({ exact: true });
    const { host, root } = await mount(<OuroScreen {...props(tree, events)} />);
    await act(async () => find(host, "button").click());
    await expect.poll(() => host.textContent).toContain("Delete 5 photos");
    await act(async () => root.render(<OuroScreen {...props(tree, events)} />));
    expect(host.textContent).toContain("Delete 5 photos");
    await act(async () => find(host, "button").click());
    await expect.poll(() => host.textContent).toContain("Deleted");
    expect(events).toHaveBeenCalledTimes(2);
    await act(async () => root.render(<OuroScreen {...props(button({ label: "Published" }), events)} />));
    expect(host.textContent).toContain("Published");
    await act(async () => root.render(<OuroScreen {...props(tree, events)} />));
    expect(host.textContent).toContain("Delete 3 photos");
  });

  it("goes back to a screen the app published before when the handler publishes and returns it", async () => {
    const home = button({ label: "Home" });
    const away = button({ label: "Away" });
    const events = vi.fn();
    function App() {
      const [tree, setTree] = useState(home);
      return <OuroScreen {...props(tree, (event) => { events(event); const next = tree === home ? away : home; setTree(next); return next; })} />;
    }
    const { host } = await mount(<App />);
    for (const label of ["Away", "Home", "Away"]) {
      await act(async () => find(host, "button").click());
      await expect.poll(() => host.textContent).toContain(label);
    }
    expect(events).toHaveBeenCalledTimes(3);
  });

  it.each(["changed", "with changed words around it", "covered", "gone"] as const)("refuses a queued press when what is exact, %s, and came back before its turn", async (how) => {
    const tree = (away: boolean) => node("root", "Stack", {}, [
      node("first", "Screen.Button", { label: "Update" }),
      ...(how === "with changed words around it" ? [node("group", "App.Exact", {}, [node("text", "Text", { text: away ? "Five" : "Three" }), button()])]
        : away && how === "gone" ? [] : [button({ label: away && how === "changed" ? "Five" : "Three", exact: true })]),
      ...(away && how === "covered" ? [node("cover", "App.Cover", { label: "Question" })] : []),
    ]);
    const exactCatalog = screenCatalog({
      "App.Exact": { description: "A question.", exact: true, props: { children: { description: "Content.", type: { kind: "children" } } } },
      "App.Cover": { description: "A dialog.", namedBy: "label", covers: true, props: { label: { description: "Name.", required: true, type: { kind: "string" } } } },
    });
    let finish!: (tree: ComposedNode) => void;
    const events = vi.fn<OuroScreenProps["onEvent"]>()
      .mockImplementationOnce(() => new Promise<ComposedNode>((resolve) => { finish = resolve; }))
      .mockImplementation(() => tree(false));
    const problems = vi.fn();
    const draw = (away: boolean) => <OuroScreen {...props(tree(away), events)} catalog={exactCatalog} components={{ "App.Exact": ({ children }) => <div>{children}</div>, "App.Cover": () => null }} onProblems={problems} />;
    const { host, root } = await mount(draw(false));
    const press = (id: string) => find(host, `[data-ouro-screen-node="${id}"]`).click();
    await act(async () => { press("first"); press("delete"); press("first"); });
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => root.render(draw(true)));
    await act(async () => root.render(draw(false)));
    await act(async () => finish(tree(false)));
    await expect.poll(() => events.mock.calls.length).toBe(2);
    expect(events.mock.calls.map(([event]) => event.id)).toEqual(["first", "first"]);
    await act(async () => press("delete"));
    await expect.poll(() => events.mock.calls.length).toBe(3);
    expect(problems).not.toHaveBeenCalled();
  });

  it("tells an app once that draws a new, equal tree with problems each time it is told", async () => {
    const report = vi.fn();
    function App() {
      const [times, setTimes] = useState(0);
      return <OuroScreen {...props(button({ unexpected: true }))} onProblems={() => { report(); if (times < 5) setTimes(times + 1); }} />;
    }
    await mount(<App />);
    expect(report).toHaveBeenCalledOnce();
  });

  it("keeps focus on a button its own press disables, dimmed and silent", async () => {
    const events = vi.fn(() => button({ disabled: true }));
    const { host } = await mount(<OuroScreen {...props(button(), events)} />);
    const control = find(host, "button");
    control.focus();
    await act(async () => userEvent.keyboard(" "));
    await expect.poll(() => control.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(control);
    await expect.poll(() => getComputedStyle(control).opacity).toBe("0.5");
    await act(async () => userEvent.keyboard("{Enter}"));
    expect(events).toHaveBeenCalledOnce();
  });

  it.each<{ tone?: "destructive"; variant?: "soft" }>([{}, { variant: "soft" }, { tone: "destructive" }])("dims a disabled button as Button does, whatever the theme sets: %o", async (look) => {
    const { host } = await mount(<div style={{ "--ouro-action-disabled-opacity": "0.3" } as CSSProperties}>
      <Button data-plain disabled {...look}>Plain</Button>
      <OuroScreen {...props(button({ disabled: true, ...look }))} />
    </div>);
    const opacity = (selector: string) => getComputedStyle(find(host, selector)).opacity;
    expect(opacity("[data-ouro-screen-node]")).toBe(opacity("[data-plain]"));
    expect(opacity("[data-plain]")).toBe(Object.keys(look).length ? "0.5" : "0.3");
  });

  it.each(["the same tree", "a copy"] as const)("drops a press only an earlier tree accepts while the app publishes it in a slow transition: %s", async (kind) => {
    let finish!: () => void;
    let release!: () => void;
    let ready = true;
    const gate = new Promise<void>((resolve) => { release = () => { ready = true; resolve(); }; });
    const events = vi.fn();
    const home = button({ label: "Home" });
    const again = kind === "a copy" ? structuredClone(home) : home;
    function App() {
      const [tree, setTree] = useState(home);
      if (tree === again && !ready) throw gate;
      return <OuroScreen {...props(tree, async () => {
        events();
        if (events.mock.calls.length > 1) return again;
        setTree(button({ label: "Loading", busy: true }));
        await new Promise<void>((resolve) => { finish = resolve; });
        startTransition(() => setTree(again));
        return kind === "a copy" ? structuredClone(home) : home;
      })} />;
    }
    const { host } = await mount(<Suspense fallback={null}><App /></Suspense>);
    const control = find(host, "button");
    await act(async () => { control.click(); control.click(); });
    await expect.poll(() => host.textContent).toContain("Loading");
    ready = false;
    await act(async () => finish());
    expect(host.textContent).toContain("Loading");
    expect(events).toHaveBeenCalledOnce();
    await act(async () => release());
    await expect.poll(() => host.textContent).toContain("Home");
    await act(async () => control.click());
    await expect.poll(() => events.mock.calls.length).toBe(2);
  });

  it("never sends a refused press later, when the app comes back to the screen it was made on", async () => {
    const inbox = node("root", "Stack", {}, [node("open", "Screen.Button", { label: "Open" }), button()]);
    const message = node("message", "Screen.Button", { label: "Back" });
    let current = inbox;
    let finish!: () => void;
    const events = vi.fn<OuroScreenProps["onEvent"]>()
      .mockImplementationOnce(() => new Promise<ComposedNode>((resolve) => { finish = () => resolve(inbox); }))
      .mockImplementation(() => current);
    const { host, root } = await mount(<OuroScreen {...props(inbox, events)} />);
    const publish = (next: ComposedNode) => { current = next; return act(async () => root.render(<OuroScreen {...props(next, events)} />)); };
    const press = (id: string) => find(host, `[data-ouro-screen-node="${id}"]`).click();
    await act(async () => { press("open"); press("delete"); });
    await publish(message);
    await act(async () => finish());
    await publish(inbox);
    await act(async () => press("open"));
    await expect.poll(() => events.mock.calls.length).toBe(2);
    expect(events.mock.calls.map(([event]) => event.id)).toEqual(["open", "open"]);
  });

  it("sends the next press while the app has an unrelated transition open", async () => {
    const home = button({ label: "Home" });
    const next = node("next", "Screen.Button", { label: "Next" });
    const events = vi.fn();
    function App() {
      const [tree, setTree] = useState(home);
      return <OuroScreen {...props(tree, (event) => { events(event.id); setTree(next); return event.id === "next" ? next : home; })} />;
    }
    const { host } = await mount(<App />);
    let end!: () => void;
    startTransition(() => new Promise<void>((resolve) => { end = resolve; }));
    await act(async () => find(host, "button").click());
    await expect.poll(() => host.textContent).toContain("Next");
    await act(async () => find(host, "button").click());
    await expect.poll(() => events.mock.calls.flat()).toEqual(["delete", "next"]);
    await act(async () => end());
  });

  it("keeps the newer published tree when the handler answers with a copy of the one it started from", async () => {
    const tree = (photos: number, cancel: boolean) => node("root", "Stack", {}, [
      node("first", "Screen.Button", { label: "Update" }),
      button({ label: `Delete ${photos} photos`, exact: true }),
      ...(cancel ? [node("cancel", "Screen.Button", { label: "Cancel" })] : []),
    ]);
    let finish!: (tree: ComposedNode) => void;
    const newer = tree(5, true);
    const events = vi.fn<OuroScreenProps["onEvent"]>()
      .mockImplementationOnce(() => new Promise<ComposedNode>((resolve) => { finish = resolve; }))
      .mockReturnValue(newer);
    const { host, root } = await mount(<OuroScreen {...props(tree(3, false), events)} />);
    await act(async () => { find(host, '[data-ouro-screen-node="first"]').click(); find(host, '[data-ouro-screen-node="delete"]').click(); });
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => root.render(<OuroScreen {...props(newer, events)} />));
    await act(async () => finish(tree(3, false)));
    expect(host.textContent).toContain("Delete 5 photos");
    await act(async () => find(host, '[data-ouro-screen-node="cancel"]').click());
    await expect.poll(() => events.mock.calls.length).toBe(2);
    expect(events.mock.calls.map(([event]) => event.id)).toEqual(["first", "cancel"]);
  });

  it.each(["a new tree", "the tree published before"] as const)("draws %s a handler answers with while it publishes one with problems", async (kind) => {
    const report = vi.fn();
    const events = vi.fn();
    const home = button({ label: "Home" });
    const answer = kind === "a new tree" ? node("more", "Screen.Button", { label: "More" }) : home;
    let finish!: () => void;
    function App() {
      const [tree, setTree] = useState(home);
      return <OuroScreen {...props(tree, async (event) => {
        events(event.id);
        if (kind === "the tree published before" && events.mock.calls.length === 1) return node("away", "Screen.Button", { label: "Away" });
        if (events.mock.calls.length > 2) return answer;
        await new Promise<void>((resolve) => { finish = resolve; });
        setTree(button({ unexpected: true }));
        return answer;
      })} onProblems={report} />;
    }
    const { host } = await mount(<App />);
    if (kind === "the tree published before") {
      await act(async () => find(host, "button").click());
      await expect.poll(() => host.textContent).toContain("Away");
    } else events("start");
    await act(async () => find(host, "button").click());
    await act(async () => finish());
    await expect.poll(() => report.mock.calls.length).toBe(1);
    await expect.poll(() => host.textContent).toContain(answer.props.label);
    await act(async () => find(host, "button").click());
    await expect.poll(() => events.mock.calls.length).toBe(3);
    expect(events.mock.lastCall).toEqual([answer.id]);
    expect(report).toHaveBeenCalledOnce();
  });

  it("goes back to the published tree the app gives again after one with problems", async () => {
    const tree = button({ label: "Home" });
    const events = () => button({ label: "Answer" });
    const { host, root } = await mount(<OuroScreen {...props(tree, events)} />);
    await act(async () => find(host, "button").click());
    await expect.poll(() => host.textContent).toContain("Answer");
    await act(async () => root.render(<OuroScreen {...props(button({ unexpected: true }), events)} />));
    expect(host.textContent).toContain("Answer");
    await act(async () => root.render(<OuroScreen {...props(tree, events)} />));
    expect(host.textContent).toContain("Home");
  });

  it.each([["the next control", true], ["the screen", false]] as const)("hands focus to %s when a button leaves with everything around it", async (_, next) => {
    const after = node("after", "Screen.Button", { label: "After" });
    const tree = (there: boolean) => node("root", "Stack", {}, [
      ...(there ? [node("card", "Card", {}, [node("row", "Stack", {}, [button()])])] : []),
      ...(next ? [after] : [node("text", "Text", { text: "Nothing left" })]),
    ]);
    const { host, root } = await mount(<OuroScreen {...props(tree(true))} />);
    find(host, "button").focus();
    await act(async () => root.render(<OuroScreen {...props(tree(false))} />));
    expect(document.activeElement).toBe(find(host, next ? '[data-ouro-screen-node="after"]' : '[data-ouro="ouro-screen"]'));
    if (!next) expect(document.activeElement!.getAttribute("tabindex")).toBe("-1");
  });

  it("checks a queued exact press against the newest raw tree after the previous answer", async () => {
    const original = node("root", "Stack", {}, [node("first", "Screen.Button", { label: "Update" }), button({ exact: true })]);
    const changed = node("root", "Stack", {}, [node("first", "Screen.Button", { label: "Update" }), button({ label: "Delete 5 photos", exact: true })]);
    let finish!: (tree: ComposedNode) => void;
    const events = vi.fn<(event: ScreenEventMessage) => Promise<ComposedNode>>()
      .mockImplementationOnce(() => new Promise<ComposedNode>((resolve) => { finish = resolve; }))
      .mockResolvedValue(changed);
    const { host, root } = await mount(<OuroScreen {...props(original, events)} />);
    const controls = host.querySelectorAll("button");
    await act(async () => { controls[0]!.click(); controls[1]!.click(); controls[0]!.click(); });
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => { root.render(<OuroScreen {...props(changed, events)} />); });
    await act(async () => finish(changed));
    await expect.poll(() => host.textContent).toContain("Delete 5 photos");
    await expect.poll(() => events.mock.calls.length).toBe(2);
    expect(events.mock.calls.map(([event]) => event.id)).toEqual(["first", "first"]);
  });

  it("preserves a focused button when siblings reorder and maps busy to loading", async () => {
    const tree = (reverse: boolean, busy = false) => node("root", "Stack", {}, (reverse ? [button({ busy }), node("other", "Screen.Button", { label: "Other" })] : [node("other", "Screen.Button", { label: "Other" }), button({ busy })]));
    const { host, root } = await mount(<OuroScreen {...props(tree(false))} />);
    const control = page.getByRole("button", { name: "Delete 3 photos" }).element();
    control.focus();
    await act(async () => root.render(<OuroScreen {...props(tree(true, true))} />));
    expect(host.querySelectorAll("button")[0]).toBe(control);
    expect(document.activeElement).toBe(control);
    expect(control.getAttribute("aria-busy")).toBe("true");
  });

  it("restores focus to a button moved between parents", async () => {
    const tree = (move: boolean) => node("root", "Stack", {}, [
      node("left", "Stack", {}, move ? [] : [button()]),
      node("right", "Stack", {}, move ? [button()] : []),
    ]);
    const { host, root } = await mount(<OuroScreen {...props(tree(false))} />);
    host.querySelector("button")!.focus();
    await act(async () => root.render(<OuroScreen {...props(tree(true))} />));
    expect(document.activeElement).toBe(host.querySelector("button"));
  });

  it("restores only the matching moved control and never takes focus from outside the screen", async () => {
    const tree = (move: boolean, include = true) => node("root", "Stack", {}, [
      node("left", "Stack", {}, move ? [] : [button()]),
      node("right", "Stack", {}, move ? [node("other", "Screen.Button", { label: "Other" }), ...(include ? [button()] : [])] : []),
    ]);
    const { host, root } = await mount(<OuroScreen {...props(tree(false))} />);
    host.querySelector("button")!.focus();
    await act(async () => root.render(<OuroScreen {...props(tree(true))} />));
    expect(document.activeElement?.textContent).toContain("Delete 3 photos");
    const outside = document.createElement("button");
    document.body.append(outside);
    try {
      outside.focus();
      await act(async () => root.render(<OuroScreen {...props(tree(false))} />));
      expect(document.activeElement).toBe(outside);
      host.querySelector("button")!.focus();
      await act(async () => root.render(<OuroScreen {...props(tree(true, false))} />));
      expect(document.activeElement?.textContent).toContain("Other");
    } finally {
      outside.remove();
    }
  });

  it("reports missing nested app renderers at their own paths", async () => {
    const localCatalog = screenCatalog({ "App.Wheel": { description: "A wheel.", props: {} } });
    const tree = node("root", "Stack", {}, [node("inner", "Stack", {}, [node("wheel", "App.Wheel")])]);
    const report = vi.fn();
    await mount(<OuroScreen {...props(tree)} catalog={localCatalog} onProblems={report} />);
    expect(report).toHaveBeenCalledWith([{ path: "/children/0/children/0/component", message: "App.Wheel needs a component in OuroScreen's components map." }]);
  });

  it("checks a second press against the async answer without waiting for React to commit", async () => {
    let finish!: () => void;
    const tree = (disabled: boolean) => node("root", "Stack", {}, [button({ disabled }), node("other", "Screen.Button", { label: "Other" })]);
    const events = vi.fn();
    function App() {
      const [current, setCurrent] = useState(() => tree(false));
      return <OuroScreen {...props(current, async (event) => {
        events(event);
        if (event.id === "other") return tree(true);
        await new Promise<void>((resolve) => { finish = resolve; });
        const next = tree(true);
        setCurrent(next);
        return next;
      })} />;
    }
    const { host } = await mount(<App />);
    const controls = host.querySelectorAll("button");
    await act(async () => { controls[0]!.click(); controls[0]!.click(); controls[1]!.click(); });
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => finish());
    await expect.poll(() => events.mock.calls.length).toBe(2);
    expect(events.mock.calls.map(([event]) => event.id)).toEqual(["delete", "other"]);
  });

  it("waits for an answer before checking the next event", async () => {
    let finish!: (tree: ComposedNode) => void;
    const tree = node("root", "Stack", {}, [node("first", "Screen.Button", { label: "First" }), node("second", "Screen.Button", { label: "Second" })]);
    const events = vi.fn<(event: ScreenEventMessage) => Promise<ComposedNode>>()
      .mockImplementationOnce(() => new Promise<ComposedNode>((resolve) => { finish = resolve; }))
      .mockImplementation(async () => tree);
    const { host } = await mount(<OuroScreen {...props(tree, events)} />);
    const controls = host.querySelectorAll("button");
    await act(async () => { controls[0]!.click(); controls[1]!.click(); });
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => finish(tree));
    await expect.poll(() => events.mock.calls.length).toBe(2);
    expect(events.mock.calls.map(([event]) => event.id)).toEqual(["first", "second"]);
  });

  it("sends the presses after an answer with problems and after a rejected one", async () => {
    const report = vi.fn();
    const error = vi.fn();
    const tree = button();
    const events = vi.fn<() => Promise<ComposedNode>>()
      .mockResolvedValueOnce(button({ disabled: "not a boolean" }))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(tree);
    const { host } = await mount(<OuroScreen {...props(tree, events)} onProblems={report} onError={error} />);
    await act(async () => { for (let press = 0; press < 3; press++) host.querySelector("button")!.click(); });
    await expect.poll(() => events.mock.calls.length).toBe(3);
    expect(report).toHaveBeenCalledOnce();
    expect(error.mock.calls).toEqual([[new Error("offline")]]);
  });

  it.each(["no onError", "an onError that rejects", "an onError that throws"] as const)("gives the page the handler's error with %s, and goes on", async (kind) => {
    const uncaught = vi.spyOn(window, "reportError").mockImplementation(() => {});
    const failed = new Error("reporter failed");
    const onError = kind === "no onError" ? undefined : kind === "an onError that rejects" ? async () => { throw failed; } : () => { throw failed; };
    const tree = button();
    const events = vi.fn<OuroScreenProps["onEvent"]>()
      .mockImplementationOnce(() => { throw new Error("offline"); })
      .mockReturnValue(tree);
    try {
      const { host } = await mount(<OuroScreen {...props(tree, events)} onError={onError} />);
      await act(async () => { host.querySelector("button")!.click(); host.querySelector("button")!.click(); });
      await expect.poll(() => events.mock.calls.length).toBe(2);
      expect(uncaught.mock.calls).toEqual([[onError ? failed : new Error("offline")]]);
    } finally {
      uncaught.mockRestore();
    }
  });

  it("reports a rejection that arrives after the screen has gone", async () => {
    let reject!: (error: Error) => void;
    const events = vi.fn<OuroScreenProps["onEvent"]>(() => new Promise<ComposedNode>((_resolve, fail) => { reject = fail; }));
    const report = vi.fn();
    const { host, root } = await mount(<OuroScreen {...props(button(), events)} onError={report} />);
    await act(async () => host.querySelector("button")!.click());
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => root.unmount());
    roots.splice(roots.indexOf(root), 1);
    await act(async () => reject(new Error("offline")));
    expect(report.mock.calls).toEqual([[new Error("offline")]]);
  });

  it("takes a pending answer after the app publishes and withdraws a tree with problems", async () => {
    let finish!: (tree: ComposedNode) => void;
    const tree = button();
    const report = vi.fn();
    const events = vi.fn<() => Promise<ComposedNode>>()
      .mockImplementationOnce(() => new Promise<ComposedNode>((resolve) => { finish = resolve; }))
      .mockResolvedValue(tree);
    const { host, root } = await mount(<OuroScreen {...props(tree, events)} onProblems={report} />);
    await act(async () => host.querySelector("button")!.click());
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => root.render(<OuroScreen {...props(button({ unexpected: true }), events)} onProblems={report} />));
    await act(async () => root.render(<OuroScreen {...props(tree, events)} onProblems={report} />));
    await act(async () => finish(tree));
    await act(async () => host.querySelector("button")!.click());
    await expect.poll(() => events.mock.calls.length).toBe(2);
    expect(report).toHaveBeenCalledTimes(1);
  });

  it("keeps the tree published while the handler ran when the handler returns the one it started from", async () => {
    let finish!: (tree: ComposedNode) => void;
    const initial = button();
    const events = vi.fn<OuroScreenProps["onEvent"]>()
      .mockImplementationOnce(() => new Promise<ComposedNode>((resolve) => { finish = resolve; }))
      .mockReturnValue(initial);
    const { host, root } = await mount(<OuroScreen {...props(initial, events)} />);
    await act(async () => { host.querySelector("button")!.click(); host.querySelector("button")!.click(); });
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => root.render(<OuroScreen {...props(button({ disabled: true }), events)} />));
    await act(async () => finish(initial));
    expect(events).toHaveBeenCalledOnce();
    await act(async () => root.render(<OuroScreen {...props(button({ label: "Delete 4 photos" }), events)} />));
    await act(async () => host.querySelector("button")!.click());
    await expect.poll(() => events.mock.calls.length).toBe(2);
  });

  it("keeps the newer answer when the catalog or components change identity", async () => {
    const tree = button();
    const events = vi.fn(async () => button({ disabled: true }));
    const report = vi.fn();
    const { host, root } = await mount(<OuroScreen {...props(tree, events)} onProblems={report} />);
    await act(async () => host.querySelector("button")!.click());
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => root.render(<OuroScreen {...props(tree, events)} catalog={screenCatalog()} components={{}} onProblems={report} />));
    await act(async () => host.querySelector("button")!.click());
    expect(events).toHaveBeenCalledOnce();
    expect(report).not.toHaveBeenCalled();
  });

  it("accepts a pending answer after the catalog and components change identity", async () => {
    const tree = button();
    let answer!: (tree: ComposedNode) => void;
    const events = vi.fn<OuroScreenProps["onEvent"]>(() => new Promise<ComposedNode>((resolve) => { answer = resolve; }));
    const report = vi.fn();
    const { host, root } = await mount(<OuroScreen {...props(tree, events)} onProblems={report} />);
    await act(async () => host.querySelector("button")!.click());
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => root.render(<OuroScreen {...props(tree, events)} catalog={screenCatalog()} components={{}} onProblems={report} />));
    await act(async () => answer(button({ disabled: true })));
    await act(async () => root.render(<OuroScreen {...props(tree, events)} onProblems={report} />));
    await act(async () => host.querySelector("button")!.click());
    expect(report).not.toHaveBeenCalled();
    expect(events).toHaveBeenCalledOnce();
  });

  it("goes back to the published tree when a changed catalog rejects the answer", async () => {
    const wide = screenCatalog({ "App.Wheel": { description: "A wheel.", props: {} } });
    const tree = button();
    const answered = node("delete", "App.Wheel");
    const events = vi.fn<OuroScreenProps["onEvent"]>().mockReturnValueOnce(answered).mockReturnValue(tree);
    const report = vi.fn();
    const components = { "App.Wheel": () => null };
    const { host, root } = await mount(<OuroScreen {...props(tree, events)} catalog={wide} components={components} onProblems={report} />);
    await act(async () => host.querySelector("button")!.click());
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => root.render(<OuroScreen {...props(tree, events)} components={components} onProblems={report} />));
    expect(report).toHaveBeenCalledOnce();
    await act(async () => host.querySelector("button")!.click());
    await expect.poll(() => events.mock.calls.length).toBe(2);
    expect(report).toHaveBeenCalledOnce();
  });

  it("accepts a published answer that has not committed yet and keeps the queued press", async () => {
    let finish!: () => void;
    const events = vi.fn();
    const report = vi.fn();
    function App() {
      const [tree, setTree] = useState(button);
      const onEvent = async () => {
        events();
        if (events.mock.calls.length > 1) return tree;
        setTree(button({ busy: true }));
        await new Promise<void>((resolve) => { finish = resolve; });
        const done = button();
        setTree(done);
        return done;
      };
      return <OuroScreen {...props(tree, onEvent)} onProblems={report} />;
    }
    const { host } = await mount(<App />);
    host.querySelector("button")!.click();
    host.querySelector("button")!.click();
    await expect.poll(() => host.querySelector("button")!.getAttribute("aria-busy")).toBe("true");
    finish();
    await expect.poll(() => events.mock.calls.length).toBe(2);
    expect(report).not.toHaveBeenCalled();
  });

  it("checks the queued press against a transitioned answer before React commits it", async () => {
    let finish!: () => void;
    let release!: () => void;
    let ready = false;
    const gate = new Promise<void>((resolve) => { release = () => { ready = true; resolve(); }; });
    const events = vi.fn();
    const report = vi.fn();
    const done = button({ label: "Done" });
    function App() {
      const [tree, setTree] = useState(button);
      if (tree === done && !ready) throw gate;
      return <OuroScreen {...props(tree, async () => {
        events();
        if (events.mock.calls.length > 1) return done;
        setTree(button({ busy: true }));
        await new Promise<void>((resolve) => { finish = resolve; });
        startTransition(() => setTree(done));
        return done;
      })} onProblems={report} />;
    }
    const { host } = await mount(<Suspense fallback={null}><App /></Suspense>);
    const control = host.querySelector("button")!;
    await act(async () => { control.click(); control.click(); });
    await expect.poll(() => control.getAttribute("aria-busy")).toBe("true");
    await act(async () => finish());
    await expect.poll(() => events.mock.calls.length).toBe(2);
    await act(async () => release());
    expect(report).not.toHaveBeenCalled();
  });

  it("checks queued events against the transitioned answer after a different tree committed", async () => {
    let finish!: () => void;
    let release!: () => void;
    let ready = false;
    const gate = new Promise<void>((resolve) => { release = () => { ready = true; resolve(); }; });
    const events = vi.fn();
    const report = vi.fn();
    const tree = (disabled: boolean, busy = false) => node("root", "Stack", {}, [
      node("first", "Screen.Button", { label: "Update", busy }),
      button({ disabled }),
      node("other", "Screen.Button", { label: "Other" }),
    ]);
    const done = tree(true);
    function App() {
      const [current, setCurrent] = useState(() => tree(false));
      if (current === done && !ready) throw gate;
      return <OuroScreen {...props(current, async (event) => {
        events(event);
        if (event.id !== "first") return done;
        setCurrent(tree(false, true));
        await new Promise<void>((resolve) => { finish = resolve; });
        startTransition(() => setCurrent(done));
        return done;
      })} onProblems={report} />;
    }
    const { host } = await mount(<Suspense fallback={null}><App /></Suspense>);
    const controls = host.querySelectorAll("button");
    await act(async () => { controls[0]!.click(); controls[1]!.click(); controls[2]!.click(); });
    await expect.poll(() => controls[0]!.getAttribute("aria-busy")).toBe("true");
    await act(async () => finish());
    await expect.poll(() => events.mock.calls.length).toBe(2);
    expect(events.mock.calls.map(([event]) => event.id)).toEqual(["first", "other"]);
    await act(async () => release());
    expect(report).not.toHaveBeenCalled();
  });

  it("draws an app part with children and checks its events", async () => {
    const appCatalog = screenCatalog({ "App.Wheel": {
      description: "A wheel.", namedBy: "label",
      props: { label: { description: "Name.", required: true, type: { kind: "string" } }, children: { description: "Content.", type: { kind: "children" } } },
      events: { spin: { description: "Spin." } },
    } });
    const tree = node("wheel", "App.Wheel", { label: "Wheel" }, [node("child", "Text", { text: "Inside" })]);
    const events = vi.fn(() => tree);
    function Wheel({ node: part, children, emit }: OuroScreenPartProps) {
      return <div>{children}<button data-test-harness data-ouro-screen-node={part.id} onClick={() => emit("spin")}>Spin</button><button data-test-harness onClick={() => emit("unknown")}>Wrong</button></div>;
    }
    const { host } = await mount(<OuroScreen catalog={appCatalog} tree={tree} components={{ "App.Wheel": Wheel }} onEvent={events} onProblems={() => {}} />);
    expect(host.textContent).toContain("Inside");
    const controls = host.querySelectorAll("button");
    await act(async () => { controls[1]!.click(); controls[0]!.click(); });
    await expect.poll(() => events.mock.calls.length).toBe(1);
    expect(events).toHaveBeenCalledWith({ id: "wheel", event: "spin" });
  });

  it("sends an event a part emits from its first layout effect", async () => {
    const appCatalog = screenCatalog({ "App.Wheel": { description: "A wheel.", namedBy: "label", props: { label: { description: "Name.", required: true, type: { kind: "string" } } }, events: { ready: { description: "Ready." } } } });
    const tree = node("wheel", "App.Wheel", { label: "Wheel" });
    const events = vi.fn(() => tree);
    function Wheel({ emit }: OuroScreenPartProps) {
      const first = useRef(emit);
      useLayoutEffect(() => first.current("ready"), []);
      return null;
    }
    await mount(<OuroScreen {...props(tree, events)} catalog={appCatalog} components={{ "App.Wheel": Wheel }} />);
    await expect.poll(() => events.mock.calls.length).toBe(1);
  });

  it("forwards an app part's declared event value and origin, omitting absent fields", async () => {
    const appCatalog = screenCatalog({ "App.Wheel": {
      description: "A wheel.", namedBy: "label",
      props: { label: { description: "Name.", required: true, type: { kind: "string" } } },
      events: {
        spin: { description: "Spin." },
        choose: { description: "Choose.", value: { choice: { description: "Choice.", type: "string" } } },
      },
    } });
    const tree = node("wheel", "App.Wheel", { label: "Wheel" });
    const events = vi.fn<OuroScreenProps["onEvent"]>(() => tree);
    function Wheel({ emit }: OuroScreenPartProps) {
      return <div>
        <button data-test-harness onClick={() => emit("spin", undefined, "keyboard")}>Spin</button>
        <button data-test-harness onClick={() => emit("choose", { choice: "blue" })}>Choose</button>
        <button data-test-harness onClick={() => emit("choose", { choice: "red" }, "pointer")}>Choose red</button>
      </div>;
    }
    const { host } = await mount(<OuroScreen catalog={appCatalog} tree={tree} components={{ "App.Wheel": Wheel }} onEvent={events} onProblems={() => {}} />);
    await act(async () => { host.querySelectorAll("button").forEach((control) => control.click()); });
    await expect.poll(() => events.mock.calls.length).toBe(3);
    expect(events.mock.calls.map(([event]) => event)).toStrictEqual([
      { id: "wheel", event: "spin", origin: "keyboard" },
      { id: "wheel", event: "choose", value: { choice: "blue" } },
      { id: "wheel", event: "choose", value: { choice: "red" }, origin: "pointer" },
    ]);
  });
});

/** Draws a screen inside a Suspense boundary that a sibling can suspend, which hides the screen. */
function hiding(screen: ReactNode) {
  let release!: () => void;
  let ready = false;
  const gate = new Promise<void>((resolve) => { release = () => { ready = true; resolve(); }; });
  function Waiting({ wait }: { wait: boolean }) {
    if (wait && !ready) throw gate;
    return null;
  }
  return { draw: (wait: boolean) => <Suspense fallback={null}><Waiting wait={wait} />{screen}</Suspense>, release: () => release() };
}

/** The page a server sends: here, where there is a document, the screen leaves its part's HTML out, so this puts it in. */
function serverHtml(screen: ReactNode, inPart: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  host.innerHTML = renderToString(screen);
  find(host, "[data-ouro-screen-slot]").innerHTML = `<div>${renderToString(inPart)}</div>`;
  return host;
}

const partCatalog = screenCatalog(Object.fromEntries(["App.Panel", "App.Note"].map((name) => [name, {
  description: "A part.", namedBy: "label",
  props: { label: { description: "Name.", required: true, type: { kind: "string" } }, children: { description: "Content.", type: { kind: "children" } } },
}])));
const part = (id: string, component: "App.Panel" | "App.Note", children: ComposedNode[] = []) => node(id, component, { label: id }, children);

function Panel({ node: { id }, children }: OuroScreenPartProps) {
  const [open, setOpen] = useState(true);
  return <section data-panel={id}><button data-test-harness data-toggle={id} onClick={() => setOpen(!open)}>Toggle {id}</button>{open && children}</section>;
}

function Note({ node: { id }, children }: OuroScreenPartProps) {
  const [count, setCount] = useState(0);
  return <section data-note={id}>
    <button data-test-harness data-count={id} onClick={() => setCount(count + 1)}>Count {count}</button>
    <input data-test-harness aria-label={id} />
    <div data-scroller={id} style={{ height: 40, overflow: "auto", scrollBehavior: "smooth" }}><div style={{ height: 400 }}>{children}</div></div>
  </section>;
}

const partComponents = { "App.Panel": Panel, "App.Note": Note };
const partProps = (tree: ComposedNode): OuroScreenProps => ({ ...props(tree), catalog: partCatalog, components: partComponents });
const find = <E extends HTMLElement = HTMLElement>(host: HTMLElement, selector: string) => host.querySelector<E>(selector)!;

/** The note under one of two parents: plain layout, or the app's own parts. */
const noteIn = (side: "left" | "right", parents: "Stack" | "App.Panel" = "Stack", note = part("note", "App.Note")) => node("root", "Stack", {}, (["left", "right"] as const).map((id) =>
  parents === "Stack" ? node(id, "Stack", {}, id === side ? [note] : []) : part(id, "App.Panel", id === side ? [note] : [])));

describe("OuroScreen keeps an app part by its id", () => {
  it.each(["Stack", "App.Panel"] as const)("keeps a part's React state, text and elements when it moves between %s parents", async (parents) => {
    const { host, root } = await mount(<OuroScreen {...partProps(noteIn("left", parents))} />);
    const input = find<HTMLInputElement>(host, "input");
    await act(async () => find(host, "[data-count]").click());
    input.value = "typed";
    for (const side of ["right", "left"] as const) {
      await act(async () => root.render(<OuroScreen {...partProps(noteIn(side, parents))} />));
      expect(find(host, "[data-count]").textContent).toBe("Count 1");
      expect(find(host, "input")).toBe(input);
      expect(input.value).toBe("typed");
      if (parents === "App.Panel") expect(input.closest("[data-panel]")?.getAttribute("data-panel")).toBe(side);
    }
  });

  it("keeps focus, the selected text and the scroll offset when a part moves", async () => {
    const { host, root } = await mount(<OuroScreen {...partProps(noteIn("left"))} />);
    const input = find<HTMLInputElement>(host, "input");
    const scroller = find(host, "[data-scroller]");
    input.value = "typed text";
    input.focus();
    input.setSelectionRange(2, 5, "backward");
    scroller.scrollTo({ top: 120, behavior: "instant" });
    await act(async () => root.render(<OuroScreen {...partProps(noteIn("right"))} />));
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([2, 5, "backward"]);
    expect(scroller.scrollTop).toBe(120);
  });

  it("keeps the caret in an editable element when its part moves", async () => {
    const Editor = () => <div data-test-harness contentEditable suppressContentEditableWarning role="textbox" aria-label="Editor">Some words</div>;
    const draw = (side: "left" | "right") => <OuroScreen {...partProps(noteIn(side))} components={{ ...partComponents, "App.Note": Editor }} />;
    const { host, root } = await mount(draw("left"));
    const editor = find(host, "[contenteditable]");
    editor.focus();
    getSelection()!.setBaseAndExtent(editor.firstChild!, 7, editor.firstChild!, 2);
    await act(async () => root.render(draw("right")));
    const selection = getSelection()!;
    expect(document.activeElement).toBe(editor);
    expect([selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset]).toEqual([editor.firstChild, 7, editor.firstChild, 2]);
  });

  it.each(["button", "number", "editable"] as const)("keeps focus on a moved part's %s with no text selected", async (kind) => {
    const Control = () => kind === "button" ? <button data-test-harness data-control>Press</button>
      : kind === "number" ? <input data-test-harness data-control type="number" aria-label="Amount" />
        : <div data-test-harness data-control contentEditable role="textbox" aria-label="Editor" />;
    const draw = (side: "left" | "right") => <OuroScreen {...partProps(noteIn(side))} components={{ ...partComponents, "App.Note": Control }} />;
    const { host, root } = await mount(draw("left"));
    const control = find(host, "[data-control]");
    control.focus();
    if (kind === "editable") getSelection()!.removeAllRanges();
    await act(async () => root.render(draw("right")));
    expect(find(host, "[data-control]")).toBe(control);
    expect(document.activeElement).toBe(control);
  });

  it("never takes focus from outside the screen when a part moves", async () => {
    const { host, root } = await mount(<><button data-test-harness data-outside>Outside</button><OuroScreen {...partProps(noteIn("left"))} /></>);
    find(host, "[data-outside]").focus();
    await act(async () => root.render(<><button data-test-harness data-outside>Outside</button><OuroScreen {...partProps(noteIn("right"))} /></>));
    expect(document.activeElement).toBe(find(host, "[data-outside]"));
  });

  it("leaves a smooth scroll and the selection alone when the tree changes but no part moves", async () => {
    const tree = (label: string) => node("root", "Stack", {}, [node("title", "Text", { text: label }), part("note", "App.Note")]);
    const { host, root } = await mount(<OuroScreen {...partProps(tree("Before"))} />);
    const restored = vi.spyOn(find(host, "[data-scroller]"), "scrollTo");
    find(host, "[data-scroller]").scrollTo({ top: 50, behavior: "instant" });
    restored.mockClear();
    await act(async () => root.render(<OuroScreen {...partProps(tree("After"))} />));
    expect(host.textContent).toContain("After");
    expect(restored).not.toHaveBeenCalled();
  });

  it("keeps every part's scroll offset when siblings change order", async () => {
    const tree = (ids: string[]) => node("root", "Stack", {}, ids.map((id) => part(id, "App.Note")));
    const { host, root } = await mount(<OuroScreen {...partProps(tree(["a", "b", "c"]))} />);
    for (const scroller of host.querySelectorAll("[data-scroller]")) scroller.scrollTo({ top: 90, behavior: "instant" });
    await act(async () => root.render(<OuroScreen {...partProps(tree(["c", "b", "a"]))} />));
    const scrollers = [...host.querySelectorAll("[data-scroller]")];
    expect(scrollers.map((scroller) => scroller.getAttribute("data-scroller"))).toEqual(["c", "b", "a"]);
    expect(scrollers.map((scroller) => scroller.scrollTop)).toEqual([90, 90, 90]);
  });

  it("lets a part's own effect choose the scroll offset and focus after a move", async () => {
    function Jumper({ node: { props: { label } } }: OuroScreenPartProps) {
      const scroller = useRef<HTMLDivElement>(null);
      const control = useRef<HTMLButtonElement>(null);
      useLayoutEffect(() => {
        if (label !== "moved") return;
        scroller.current!.scrollTop = 200;
        control.current!.focus();
      }, [label]);
      return <><input data-test-harness aria-label="Text" /><button data-test-harness ref={control}>Next</button><div ref={scroller} data-scroller style={{ height: 40, overflow: "auto" }}><div style={{ height: 400 }} /></div></>;
    }
    const draw = (side: "left" | "right", label: string) => <OuroScreen {...partProps(noteIn(side, "Stack", node("note", "App.Note", { label })))} components={{ ...partComponents, "App.Note": Jumper }} />;
    const { host, root } = await mount(draw("left", "still"));
    find(host, "input").focus();
    find(host, "[data-scroller]").scrollTop = 60;
    await act(async () => root.render(draw("right", "moved")));
    expect(find(host, "[data-scroller]").scrollTop).toBe(200);
    expect(document.activeElement).toBe(find(host, "button"));
  });

  it("keeps a part nested in a part that moves, and both when they swap places", async () => {
    const swapped = part("inner", "App.Note", [part("outer", "App.Note")]);
    const nested = part("outer", "App.Note", [part("inner", "App.Note")]);
    const { host, root } = await mount(<OuroScreen {...partProps(noteIn("left", "Stack", nested))} />);
    const inputs = { outer: find(host, '[aria-label="outer"]'), inner: find(host, '[aria-label="inner"]') };
    await act(async () => { find(host, '[data-count="outer"]').click(); find(host, '[data-count="inner"]').click(); });
    inputs.inner.focus({ preventScroll: true });
    find(host, '[data-scroller="outer"]').scrollTo({ top: 70, behavior: "instant" });
    for (const tree of [noteIn("right", "Stack", nested), noteIn("right", "Stack", swapped), noteIn("left", "Stack", nested)]) {
      await act(async () => root.render(<OuroScreen {...partProps(tree)} />));
      expect(find(host, '[aria-label="outer"]')).toBe(inputs.outer);
      expect(find(host, '[aria-label="inner"]')).toBe(inputs.inner);
      expect(find(host, '[data-count="outer"]').textContent).toBe("Count 1");
      expect(find(host, '[data-count="inner"]').textContent).toBe("Count 1");
      // WebKit can scroll to the caret some frames after a focus.
      for (let count = 0; count < 4; count++) await frame();
      expect(find(host, '[data-scroller="outer"]').scrollTop).toBe(70);
      expect(document.activeElement).toBe(inputs.inner);
    }
    expect(inputs.inner.closest('[data-note="outer"]')).not.toBeNull();
  });

  it("keeps a part while its parent part hides and shows it", async () => {
    const tree = () => part("panel", "App.Panel", [part("note", "App.Note")]);
    const { host, root } = await mount(<OuroScreen {...partProps(tree())} />);
    const input = find(host, "input");
    await act(async () => find(host, "[data-count]").click());
    find(host, "[data-scroller]").scrollTo({ top: 80, behavior: "instant" });
    await act(async () => find(host, "[data-toggle]").click());
    expect(host.querySelector("input")).toBeNull();
    await act(async () => root.render(<OuroScreen {...partProps(tree())} />));
    expect(host.querySelector("input")).toBeNull();
    await act(async () => find(host, "[data-toggle]").click());
    expect(find(host, "input")).toBe(input);
    expect(find(host, "[data-count]").textContent).toBe("Count 1");
    expect(find(host, "[data-scroller]").scrollTop).toBe(80);
  });

  it("keeps a part's focus, text and scroll offset when its parent part draws it in another element", async () => {
    let wrap!: (tag: "section" | "article") => void;
    function Frame({ children }: OuroScreenPartProps) {
      const [Tag, setTag] = useState<"section" | "article">("section");
      useEffect(() => { wrap = setTag; }, []);
      return <Tag>{children}</Tag>;
    }
    const tree = part("panel", "App.Panel", [part("note", "App.Note")]);
    const { host } = await mount(<OuroScreen {...partProps(tree)} components={{ ...partComponents, "App.Panel": Frame }} />);
    const input = find<HTMLInputElement>(host, "input");
    input.value = "typed text";
    input.focus();
    input.setSelectionRange(2, 5);
    find(host, "[data-scroller]").scrollTo({ top: 120, behavior: "instant" });
    await act(async () => wrap("article"));
    expect(input.closest("article")).not.toBeNull();
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([2, 5]);
    expect(find(host, "[data-scroller]").scrollTop).toBe(120);
  });

  it("keeps the scroll offset through a Suspense boundary that hides the screen, and a move while it is hidden", async () => {
    let move!: (side: "left" | "right") => void;
    function App() {
      const [side, setSide] = useState<"left" | "right">("left");
      useEffect(() => { move = setSide; }, []);
      return <OuroScreen {...partProps(noteIn(side))} />;
    }
    const { draw, release } = hiding(<App />);
    const { host, root } = await mount(draw(false));
    const scroller = find(host, "[data-scroller]");
    scroller.scrollTo({ top: 110, behavior: "instant" });
    await act(async () => root.render(draw(true)));
    await act(async () => move("right"));
    await act(async () => release());
    await expect.poll(() => scroller.getClientRects().length).toBe(1);
    expect(scroller.scrollTop).toBe(110);
  });

  it("does not stop a smooth scroll in a part that stays when another part moves", async () => {
    const tree = (side: "left" | "right") => node("page", "Stack", {}, [part("still", "App.Note"), noteIn(side)]);
    const { host, root } = await mount(<OuroScreen {...partProps(tree("left"))} />);
    const still = find(host, '[data-scroller="still"]');
    still.scrollTo({ top: 50, behavior: "instant" });
    const restored = vi.spyOn(still, "scrollTo");
    await act(async () => root.render(<OuroScreen {...partProps(tree("right"))} />));
    expect(still.scrollTop).toBe(50);
    expect(restored).not.toHaveBeenCalled();
  });

  it.each([["inside the part", "in", "in"], ["from the part to outside it", "in", "out"], ["from outside the part into it", "out", "in"]] as const)("keeps text selected %s when the part moves", async (_where, from, to) => {
    const Words = () => <p data-words="in">Some words here</p>;
    const tree = (side: "left" | "right") => node("page", "Stack", {}, [node("title", "Text", { text: "A title to select" }), noteIn(side)]);
    const draw = (side: "left" | "right") => <OuroScreen {...partProps(tree(side))} components={{ ...partComponents, "App.Note": Words }} />;
    const { host, root } = await mount(draw("left"));
    const text = { in: find(host, "[data-words]").firstChild!, out: find(host, '[data-slot="ouro-screen-text"]').firstChild! };
    getSelection()!.setBaseAndExtent(text[from], 2, text[to], 6);
    await act(async () => root.render(draw("right")));
    const selection = getSelection()!;
    expect([selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset]).toEqual([text[from], 2, text[to], 6]);
  });

  it.each([["inside the part", "in", "in"], ["from the part to outside it", "in", "out"], ["from outside the part into it", "out", "in"]] as const)("keeps text selected %s when the part moves into another part's portal", async (_where, from, to) => {
    const layer = document.createElement("div");
    document.body.append(layer);
    hosts.push(layer);
    const Words = () => <p data-words="in">Some words here</p>;
    const Away = ({ children }: OuroScreenPartProps) => createPortal(children, layer);
    const draw = (away: boolean) => {
      const note = [part("note", "App.Note")];
      const tree = node("page", "Stack", {}, [node("title", "Text", { text: "A title to select" }), node("here", "Stack", {}, away ? [] : note), part("away", "App.Panel", away ? note : [])]);
      return <OuroScreen {...partProps(tree)} components={{ "App.Panel": Away, "App.Note": Words }} />;
    };
    const { host, root } = await mount(draw(false));
    const text = { in: find(host, "[data-words]").firstChild!, out: find(host, '[data-slot="ouro-screen-text"]').firstChild! };
    getSelection()!.setBaseAndExtent(text[from], 2, text[to], 6);
    await act(async () => root.render(draw(true)));
    expect(layer.contains(text.in)).toBe(true);
    const selection = getSelection()!;
    expect([selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset]).toEqual([text[from], 2, text[to], 6]);
  });

  it("selects what is left when a moved part's selected text gets shorter", async () => {
    const Words = ({ node: { props: { label } } }: OuroScreenPartProps) => <p data-words>{label as string}</p>;
    const draw = (side: "left" | "right", label: string) => <OuroScreen {...partProps(noteIn(side, "Stack", node("note", "App.Note", { label })))} components={{ ...partComponents, "App.Note": Words }} />;
    const { host, root } = await mount(draw("left", "Some words here"));
    const text = find(host, "[data-words]").firstChild!;
    getSelection()!.setBaseAndExtent(text, 5, text, 10);
    await act(async () => root.render(draw("right", "Some")));
    expect(find(host, "[data-words]").textContent).toBe("Some");
    const { anchorNode, anchorOffset, focusNode, focusOffset } = getSelection()!;
    expect([anchorNode, anchorOffset, focusNode, focusOffset]).toEqual([text, 4, text, 4]);
  });

  it("hands focus to a control nearby when the focused part leaves the tree", async () => {
    const { host, root } = await mount(<><OuroScreen {...partProps(noteIn("left", "Stack", part("a", "App.Note")))} /><button data-test-harness>Outside</button></>);
    const tree = (ids: string[]) => node("root", "Stack", {}, ids.map((id) => part(id, "App.Note")));
    const draw = (ids: string[]) => <><OuroScreen {...partProps(tree(ids))} /><button data-test-harness>Outside</button></>;
    await act(async () => root.render(draw(["a", "b", "c"])));
    find(host, '[aria-label="b"]').focus();
    await act(async () => root.render(draw(["a", "c"])));
    expect(document.activeElement).toBe(find(host, '[data-count="c"]'));
    await act(async () => root.render(draw([])));
    expect(document.activeElement).toBe(find(host, '[data-ouro="ouro-screen"]'));
  });

  it("keeps focus on a button that moves inside a part's portal, without scrolling", async () => {
    const layer = document.createElement("div");
    Object.assign(layer.style, { position: "fixed", inset: "0 auto auto 0", width: "200px", height: "80px", overflow: "auto" });
    document.body.append(layer);
    hosts.push(layer);
    const Layer = ({ children }: OuroScreenPartProps) => createPortal(<>{children}<div style={{ height: 500 }} /></>, layer);
    const tree = (move: boolean) => part("panel", "App.Panel", [
      node("left", "Stack", {}, move ? [] : [button()]),
      node("space", "Stack", {}, Array.from({ length: 12 }, (_, index) => node(`line-${index}`, "Text", { text: "Line" }))),
      node("right", "Stack", {}, move ? [button()] : []),
    ]);
    const draw = (move: boolean) => <OuroScreen {...partProps(tree(move))} components={{ ...partComponents, "App.Panel": Layer }} />;
    const { root } = await mount(draw(false));
    const before = find(layer, "button");
    // A plain focus() scrolls a moment later in WebKit, to whatever has focus by then.
    before.focus({ preventScroll: true });
    await act(async () => root.render(draw(true)));
    expect(find(layer, "button")).not.toBe(before);
    expect(document.activeElement).toBe(find(layer, "button"));
    expect(layer.scrollTop).toBe(0);
  });

  it.each([
    ["the sheet's Close button, when the card around it goes", "card", true, "dialog"],
    ["the sheet's Close button, when it goes alone", "button", true, "dialog"],
    ["the layer's Close button, in a portal that is no dialog", "card", true, undefined],
    ["the sheet, when nothing in it takes focus", "card", false, "dialog"],
    ["the layer, when nothing in it takes focus and it is no dialog", "card", false, undefined],
  ] as const)("keeps focus in a part's portal when the button that has it goes: on %s", async (_, goes, close, role) => {
    const layer = document.createElement("div");
    document.body.append(layer);
    hosts.push(layer);
    const Sheet = ({ children }: OuroScreenPartProps) => createPortal(<div role={role} aria-label="Sheet">{children}<p>Text</p>{close && <button data-test-harness data-close>Close</button>}</div>, layer);
    const tree = (there: boolean) => part("panel", "App.Panel", [
      ...(goes === "button" || there ? [node("card", "Card", {}, [node("row", "Stack", {}, there ? [button()] : [])])] : []),
    ]);
    const draw = (there: boolean) => <><button data-test-harness>Outside</button><OuroScreen {...partProps(tree(there))} components={{ ...partComponents, "App.Panel": Sheet }} /></>;
    const { root } = await mount(draw(true));
    find(layer, "[data-ouro-screen-node]").focus({ preventScroll: true });
    await act(async () => root.render(draw(false)));
    expect(document.activeElement).toBe(close ? find(layer, "[data-close]") : role ? find(layer, '[role="dialog"]') : layer);
  });

  it("keeps focus beside a focused card that goes when its part draws straight into the page", async () => {
    const Loose = ({ children }: OuroScreenPartProps) => createPortal(<>{children}<button data-test-harness data-close>Close</button></>, document.body);
    const draw = (there: boolean) => <><button data-test-harness>Outside</button><OuroScreen {...partProps(part("panel", "App.Panel", there ? [node("card", "Card", {}, [button()])] : []))} components={{ ...partComponents, "App.Panel": Loose }} /></>;
    const { root } = await mount(draw(true));
    find(document.body, '[data-ouro-screen-node="delete"]').focus({ preventScroll: true });
    await act(async () => root.render(draw(false)));
    expect(document.activeElement).toBe(find(document.body, "[data-close]"));
  });

  it.each(["stays", "goes too"] as const)("keeps focus in an open dialog whose last control goes, while the dialog %s", async (then) => {
    const Dialog = ({ children }: OuroScreenPartProps) => <div role="dialog" tabIndex={0} aria-label="Question">{children}<p>Text</p></div>;
    const tree = (open: boolean) => node("root", "Stack", {}, [
      node("behind", "Screen.Button", { label: "Behind" }),
      ...(open || then === "stays" ? [part("panel", "App.Panel", open ? [button()] : [])] : []),
    ]);
    const draw = (open: boolean) => <OuroScreen {...partProps(tree(open))} components={{ ...partComponents, "App.Panel": Dialog }} />;
    const { host, root } = await mount(draw(true));
    find(host, '[data-ouro-screen-node="delete"]').focus({ preventScroll: true });
    await act(async () => root.render(draw(false)));
    expect(document.activeElement).toBe(find(host, then === "stays" ? '[role="dialog"]' : '[data-ouro-screen-node="behind"]'));
    if (then === "stays") expect(document.activeElement!.getAttribute("tabindex")).toBe("0");
  });

  it.each(["in the part", "in a portal", "in a portal straight into the page"] as const)("keeps a child part's scroll offset, focus and text when its parent part reorders its children from its own state, %s", async (where) => {
    const layer = document.createElement("div");
    document.body.append(layer);
    hosts.push(layer);
    let reverse!: (reversed: boolean) => void;
    function Sorted({ children }: OuroScreenPartProps) {
      const [reversed, setReversed] = useState(false);
      useEffect(() => { reverse = setReversed; }, []);
      const list = (children as ReactElement[]).map((child) => <article key={child.key}>{child}</article>);
      const drawn = reversed ? list.reverse() : list;
      return where === "in the part" ? <div>{drawn}</div> : createPortal(drawn, where === "in a portal" ? layer : document.body);
    }
    const tree = part("panel", "App.Panel", ["one", "two", "three"].map((id) => part(id, "App.Note", [node(`${id}-text`, "Text", { text: `Words of ${id}` })])));
    await mount(<OuroScreen {...partProps(tree)} components={{ ...partComponents, "App.Panel": Sorted }} />);
    const notes = ["one", "two", "three"].map((id) => find(document.body, `[data-note="${id}"]`));
    const order = () => [...document.querySelectorAll("[data-note]")].map((note) => note.getAttribute("data-note"));
    const scrollers = notes.map((note) => find(note, "[data-scroller]"));
    for (const [index, scroller] of scrollers.entries()) {
      scroller.scrollTo({ top: 50 * (index + 1), behavior: "instant" });
    }
    const offsets = () => scrollers.map((scroller) => scroller.scrollTop);

    const inputs = notes.map((note) => find<HTMLInputElement>(note, "input"));
    for (const [index, input] of inputs.entries()) {
      input.value = "typed text";
      input.focus({ preventScroll: true });
      input.setSelectionRange(2, 5);
      await act(async () => reverse(index % 2 === 0));
      expect(document.activeElement).toBe(input);
      expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(["typed text", 2, 5]);
      expect(offsets()).toEqual([50, 100, 150]);
    }
    expect(order()).toEqual(["three", "two", "one"]);

    inputs[2]!.blur();
    const texts = notes.map((note) => find(note, '[data-slot="ouro-screen-text"]').firstChild!);
    for (const [index, text] of texts.entries()) {
      await act(async () => {
        document.getSelection()!.setBaseAndExtent(text, 1, text, 7);
        scrollers[index]!.scrollTo({ top: 200 + index * 50, behavior: "instant" });
        reverse(index % 2 !== 0);
      });
      expect(document.getSelection()!.toString()).toBe("ords o");
      expect(document.getSelection()!.anchorNode).toBe(text);
      expect(offsets()).toEqual([200, index >= 1 ? 250 : 100, index >= 2 ? 300 : 150]);
    }
    expect(order()).toEqual(["one", "two", "three"]);
  });

  it("keeps the place and the selection a parent part chooses as it reorders its children", async () => {
    let reverse!: (reversed: boolean) => void;
    const choose = () => {
      find(document.body, '[data-scroller="one"]').scrollTo({ top: 120, behavior: "instant" });
      const text = find(document.body, '[data-note="one"] [data-slot="ouro-screen-text"]').firstChild!;
      document.getSelection()!.setBaseAndExtent(text, 0, text, 5);
    };
    function Sorted({ children }: OuroScreenPartProps) {
      const [reversed, setReversed] = useState(false);
      useEffect(() => { reverse = setReversed; }, []);
      useLayoutEffect(() => { if (reversed) choose(); }, [reversed]);
      const list = (children as ReactElement[]).map((child) => <article key={child.key}>{child}</article>);
      return reversed ? list.reverse() : list;
    }
    const tree = part("panel", "App.Panel", ["one", "two"].map((id) => part(id, "App.Note", [node(`${id}-text`, "Text", { text: `Words of ${id}` })])));
    const { host } = await mount(<OuroScreen {...partProps(tree)} components={{ ...partComponents, "App.Panel": Sorted }} />);
    const scroller = find(host, '[data-scroller="one"]');
    const text = find(host, '[data-note="one"] [data-slot="ouro-screen-text"]').firstChild!;
    const scrolled = new Promise((resolve) => scroller.addEventListener("scroll", resolve, { once: true }));
    const heard = new Promise((resolve) => document.addEventListener("selectionchange", resolve, { once: true }));
    scroller.scrollTo({ top: 50, behavior: "instant" });
    document.getSelection()!.setBaseAndExtent(text, 6, text, 8);
    await Promise.all([scrolled, heard]);
    await act(async () => reverse(true));
    expect([...host.querySelectorAll("[data-note]")].map((note) => note.getAttribute("data-note"))).toEqual(["two", "one"]);
    expect(scroller.scrollTop).toBe(120);
    expect(document.getSelection()!.toString()).toBe("Words");
  });

  it("leaves a scroll offset, a smooth scroll and the selection alone when a parent part adds something beside its children", async () => {
    let add!: (added: boolean) => void;
    function Growing({ children }: OuroScreenPartProps) {
      const [added, setAdded] = useState(false);
      useEffect(() => { add = setAdded; }, []);
      return <>{added && <p>More</p>}{children}</>;
    }
    const { host } = await mount(<OuroScreen {...partProps(part("panel", "App.Panel", [part("note", "App.Note", [node("text", "Text", { text: "Some words" })])]))} components={{ ...partComponents, "App.Panel": Growing }} />);
    const scroller = find(host, "[data-scroller]");
    const started = new Promise((resolve) => scroller.addEventListener("scroll", resolve, { once: true }));
    const text = find(host, '[data-slot="ouro-screen-text"]').firstChild!;
    document.getSelection()!.setBaseAndExtent(text, 0, text, 4);
    scroller.scrollTo({ top: 300 });
    await started;
    document.getSelection()!.setBaseAndExtent(text, 5, text, 10);
    await act(async () => add(true));
    expect(document.getSelection()!.toString()).toBe("words");
    await expect.poll(() => scroller.scrollTop).toBe(300);
  });

  it("does not put back the scroll offset of a hidden list once the person has scrolled it", async () => {
    let show!: (shown: boolean) => void;
    const List = ({ node: { props: { label } } }: OuroScreenPartProps) => {
      const [shown, setShown] = useState(true);
      useEffect(() => { show = setShown; }, []);
      return <div data-list hidden={label === "hidden" && !shown} style={{ height: 40, overflow: "auto" }}><div style={{ height: 600 }} /></div>;
    };
    const draw = (side: "left" | "right", label: string) => <OuroScreen {...partProps(noteIn(side, "Stack", node("note", "App.Note", { label })))} components={{ ...partComponents, "App.Note": List }} />;
    const { host, root } = await mount(draw("left", "shown"));
    const list = find(host, "[data-list]");
    const scrollTo = async (top: number) => {
      const scrolled = new Promise((resolve) => list.addEventListener("scroll", resolve, { once: true }));
      list.scrollTo({ top });
      await scrolled;
    };
    await act(async () => show(false));
    await scrollTo(150);
    await act(async () => root.render(draw("right", "hidden")));
    await act(async () => show(true));
    await scrollTo(300);
    await act(async () => root.render(draw("right", "hidden")));
    expect(list.scrollTop).toBe(300);
  });

  it("draws a part whose parent part puts its children in a portal", async () => {
    const layer = document.createElement("div");
    document.body.append(layer);
    hosts.push(layer);
    const Layer = ({ children }: OuroScreenPartProps) => createPortal(children, layer);
    const { host } = await mount(<OuroScreen {...partProps(part("panel", "App.Panel", [part("note", "App.Note")]))} components={{ ...partComponents, "App.Panel": Layer }} />);
    expect(layer.querySelectorAll("input")).toHaveLength(1);
    expect(host.querySelector("input")).toBeNull();
  });

  it("unmounts a part that leaves the tree and starts afresh when its id returns", async () => {
    const left = vi.fn();
    function Leaving(given: OuroScreenPartProps) {
      useEffect(() => left, []);
      return <Note {...given} />;
    }
    const draw = (tree: ComposedNode) => <OuroScreen {...partProps(tree)} components={{ ...partComponents, "App.Note": Leaving }} />;
    const { host, root } = await mount(draw(noteIn("left", "App.Panel")));
    await act(async () => find(host, "[data-count]").click());
    await act(async () => root.render(draw(part("left", "App.Panel"))));
    expect(left).toHaveBeenCalledOnce();
    expect(host.querySelector("input")).toBeNull();
    await act(async () => root.render(draw(noteIn("left", "App.Panel"))));
    expect(find(host, "[data-count]").textContent).toBe("Count 0");
  });

  it("has every part in the page, in its place, before the part's layout effects run", async () => {
    const seen: string[] = [];
    function Measured({ node: { id }, children }: OuroScreenPartProps) {
      const box = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => { seen.push(`${id} ${box.current!.isConnected} ${box.current!.offsetHeight}`); }, [id]);
      return <div ref={box}><div style={{ height: 20 }} />{children}</div>;
    }
    const tree = part("outer", "App.Note", [node("between", "Stack", {}, [part("inner", "App.Note")])]);
    await mount(<OuroScreen {...partProps(tree)} components={{ ...partComponents, "App.Note": Measured }} />);
    expect(seen.sort()).toEqual(["inner true 20", "outer true 40"]);
  });

  it("focuses a new part's autoFocus control", async () => {
    const { host } = await mount(<OuroScreen {...partProps(noteIn("left"))} components={{ ...partComponents, "App.Note": () => <input data-test-harness autoFocus aria-label="First" /> }} />);
    expect(document.activeElement).toBe(find(host, "input"));
  });

  it("gives a part the app's context, and tells handlers around the screen of a nested part's click once", async () => {
    const Name = createContext("none");
    const Named = ({ children }: OuroScreenPartProps) => <div><span data-name>{useContext(Name)}</span>{children}<button data-test-harness>Press</button></div>;
    const clicked = vi.fn();
    const tree = part("outer", "App.Note", [part("inner", "App.Note")]);
    const { host } = await mount(<Name.Provider value="Ada"><div onClick={clicked}><OuroScreen {...partProps(tree)} components={{ ...partComponents, "App.Note": Named }} /></div></Name.Provider>);
    expect([...host.querySelectorAll("[data-name]")].map((name) => name.textContent)).toEqual(["Ada", "Ada"]);
    await act(async () => find(host, "button").click());
    expect(clicked).toHaveBeenCalledOnce();
  });

  it("keeps the parts of a screen inside another screen's part apart when they share ids", async () => {
    const Outer = () => <OuroScreen {...partProps(noteIn("left"))} />;
    const draw = (side: "left" | "right") => <OuroScreen {...partProps(noteIn(side))} components={{ ...partComponents, "App.Note": Outer }} />;
    const { host, root } = await mount(draw("left"));
    const input = find(host, "input");
    await act(async () => root.render(draw("right")));
    expect(host.querySelectorAll("input")).toHaveLength(1);
    expect(find(host, "input")).toBe(input);
    expect(host.querySelectorAll('[data-ouro="ouro-screen"] [data-ouro="ouro-screen"]')).toHaveLength(1);
  });

  it("hydrates server HTML without an error and then keeps its parts", async () => {
    const report = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    host.innerHTML = renderToString(<OuroScreen {...partProps(noteIn("left"))} />);
    let root!: Root;
    await act(async () => { root = hydrateRoot(host, <OuroScreen {...partProps(noteIn("left"))} />, { onRecoverableError: report }); });
    roots.push(root);
    const input = find(host, "input");
    await act(async () => root.render(<OuroScreen {...partProps(noteIn("right"))} />));
    expect(find(host, "input")).toBe(input);
    expect(report).not.toHaveBeenCalled();
  });

  it("keeps what a person typed, chose and focused in the server's HTML before React hydrated it", async () => {
    const changed = vi.fn();
    const failed = vi.fn();
    function Form() {
      const [text, setText] = useState("");
      const [ready, setReady] = useState(false);
      const [size, setSize] = useState("small");
      return <form>
        <input data-test-harness aria-label="Name" value={text} onChange={(event) => { changed("name"); setText(event.target.value); }} />
        <input data-test-harness type="checkbox" aria-label="Ready" checked={ready} onChange={(event) => { changed("ready"); setReady(event.target.checked); }} />
        <select data-test-harness aria-label="Size" value={size} onChange={(event) => { changed("size"); setSize(event.target.value); }}><option value="small">Small</option><option value="large">Large</option></select>
        <textarea data-test-harness aria-label="Untouched" defaultValue="As sent" />
        <output>{`${text} ${ready} ${size}`}</output>
      </form>;
    }
    const screen = <OuroScreen {...partProps(part("outer", "App.Panel", [part("note", "App.Note")]))} components={{ ...partComponents, "App.Note": Form }} />;
    const host = serverHtml(screen, <section><button>Toggle outer</button><Form /></section>);
    const typed = find<HTMLInputElement>(host, '[aria-label="Name"]');
    typed.value = "Ada";
    typed.focus();
    typed.setSelectionRange(1, 2);
    find<HTMLInputElement>(host, '[aria-label="Ready"]').checked = true;
    find<HTMLSelectElement>(host, "select").value = "large";
    let root!: Root;
    await act(async () => { root = hydrateRoot(host, screen, { onRecoverableError: failed }); });
    roots.push(root);
    const name = find<HTMLInputElement>(host, '[aria-label="Name"]');
    await expect.poll(() => find(host, "output").textContent).toBe("Ada true large");
    expect(name.value).toBe("Ada");
    expect(document.activeElement).toBe(name);
    expect([name.selectionStart, name.selectionEnd]).toEqual([1, 2]);
    expect(find<HTMLTextAreaElement>(host, "textarea").value).toBe("As sent");
    expect(changed.mock.calls.flat().sort()).toEqual(["name", "ready", "size"]);
    expect(failed).not.toHaveBeenCalled();
  });

  it("does not scroll to the field a person typed in and scrolled away from as React hydrates", async () => {
    const Form = () => <div data-list style={{ height: 80, overflow: "auto" }}><input data-test-harness aria-label="Name" defaultValue="" /><div style={{ height: 900 }} /></div>;
    const screen = <div data-around style={{ height: 100, overflow: "auto" }}><OuroScreen {...partProps(noteIn("left"))} components={{ ...partComponents, "App.Note": Form }} /><div style={{ height: 900 }} /></div>;
    const host = serverHtml(screen, <Form />);
    const typed = find<HTMLInputElement>(host, "input");
    typed.value = "Ada";
    typed.focus({ preventScroll: true });
    typed.setSelectionRange(1, 2);
    find(host, "[data-around]").scrollTop = 400;
    let root!: Root;
    await act(async () => { root = hydrateRoot(host, screen); });
    roots.push(root);
    for (let count = 0; count < 4; count++) await frame();
    const name = find<HTMLInputElement>(host, "input");
    expect(name).not.toBe(typed);
    expect(document.activeElement).toBe(name);
    expect([name.value, name.selectionStart, name.selectionEnd]).toEqual(["Ada", 1, 2]);
    expect(find(host, "[data-around]").scrollTop).toBe(400);
  });

  it.each(["in the browser", "from the server's HTML"] as const)("sets no HTML as a string, which a page that enforces Trusted Types refuses, when it starts %s", async (where) => {
    const draw = (side: "left" | "right", more: boolean) => <OuroScreen {...partProps(node("page", "Stack", {}, [noteIn(side), ...(more ? [part("more", "App.Panel")] : [])]))} />;
    const failed = vi.fn();
    const host = where === "in the browser" ? document.createElement("div") : serverHtml(draw("left", false), <p>From the server</p>);
    document.body.append(host);
    hosts.push(host);
    const html = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML")!;
    Object.defineProperty(Element.prototype, "innerHTML", { ...html, set() { throw new TypeError("This document requires 'TrustedHTML' assignment."); } });
    try {
      let root!: Root;
      await act(async () => {
        if (where === "in the browser") (root = createRoot(host)).render(draw("left", false));
        else root = hydrateRoot(host, draw("left", false), { onRecoverableError: failed });
      });
      roots.push(root);
      const input = find(host, "input");
      await act(async () => root.render(draw("right", true)));
      expect(find(host, "input")).toBe(input);
      expect(host.querySelector('[data-panel="more"]')).not.toBeNull();
      expect(failed).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(Element.prototype, "innerHTML", html);
    }
  });

  it("leaves a part's controls alone when the browser draws others than the server did", async () => {
    const Form = () => <input data-test-harness type="search" aria-label="Find" defaultValue="" />;
    const screen = <OuroScreen {...partProps(noteIn("left"))} components={{ ...partComponents, "App.Note": Form }} />;
    const host = serverHtml(screen, <input aria-label="Name" defaultValue="" />);
    find<HTMLInputElement>(host, "input").value = "Ada";
    let root!: Root;
    await act(async () => { root = hydrateRoot(host, screen); });
    roots.push(root);
    expect(find<HTMLInputElement>(host, "input").type).toBe("search");
    expect(find<HTMLInputElement>(host, "input").value).toBe("");
  });

  it("keeps the scroll offset of a part whose height comes from a part that moves inside it", async () => {
    const Box = ({ node: { id }, children }: OuroScreenPartProps) => <div data-box={id} style={{ height: 60, width: 60, overflow: "auto" }}>{children}</div>;
    const Tall = () => <div style={{ height: 500, width: 400 }} />;
    const draw = (side: "left" | "right") => <OuroScreen {...partProps(part("box", "App.Panel", [noteIn(side)]))} components={{ "App.Panel": Box, "App.Note": Tall }} />;
    const { host, root } = await mount(draw("left"));
    find(host, "[data-box]").scrollTo({ top: 150, left: 40, behavior: "instant" });
    await act(async () => root.render(draw("right")));
    expect([find(host, "[data-box]").scrollTop, find(host, "[data-box]").scrollLeft]).toEqual([150, 40]);
  });

  it("keeps the offset of the scroller around the screen when two parts swap", async () => {
    const Tall = () => <div style={{ height: 500, width: 400 }}><div data-inner style={{ height: 40, overflow: "auto" }}><div style={{ height: 400 }} /></div></div>;
    const tree = (ids: string[]) => node("root", "Stack", {}, ids.map((id, index) => node(`side-${index}`, "Stack", {}, [part(id, "App.Note")])));
    const draw = (ids: string[]) => <div data-around style={{ height: 80, width: 80, overflow: "auto" }}><OuroScreen {...partProps(tree(ids))} components={{ ...partComponents, "App.Note": Tall }} /></div>;
    const { host, root } = await mount(draw(["a", "b"]));
    for (const inner of host.querySelectorAll("[data-inner]")) inner.scrollTo({ top: 70 });
    find(host, "[data-around]").scrollTo({ top: 700, left: 60 });
    await act(async () => root.render(draw(["b", "a"])));
    expect([find(host, "[data-around]").scrollTop, find(host, "[data-around]").scrollLeft]).toEqual([700, 60]);
    expect([...host.querySelectorAll("[data-inner]")].map((inner) => inner.scrollTop)).toEqual([70, 70]);
  });

  it.each(["for", "around"] as const)("puts what a person typed back by the field's label (%s the field), whatever else the browser draws", async (how) => {
    const Form = ({ names }: { names: string[] }) => <form>{names.map((name) => how === "for"
      ? <div key={name}><label htmlFor={`field-${name}`}>{name}</label><input data-test-harness id={`field-${name}`} data-name={name} defaultValue="" /></div>
      : <label key={name}>{name}<input data-test-harness data-name={name} defaultValue="" /></label>)}</form>;
    const screen = <OuroScreen {...partProps(noteIn("left"))} components={{ ...partComponents, "App.Note": () => <Form names={["New", "Last", "First"]} /> }} />;
    const host = serverHtml(screen, <Form names={["First", "Last"]} />);
    find<HTMLInputElement>(host, '[data-name="First"]').value = "Ada";
    find<HTMLInputElement>(host, '[data-name="Last"]').value = "Lovelace";
    let root!: Root;
    await act(async () => { root = hydrateRoot(host, screen); });
    roots.push(root);
    const typed = () => [...host.querySelectorAll<HTMLInputElement>("input")].map((input) => [input.getAttribute("data-name"), input.value]);
    await expect.poll(typed).toEqual([["New", ""], ["Last", "Lovelace"], ["First", "Ada"]]);
  });

  it("matches the server's controls by name and value, not by order alone, and keeps every choice of a list", async () => {
    const Form = ({ late }: { late: boolean }) => {
      const name = useId();
      return <form>
        {late && <input data-test-harness aria-label="New" />}
        <input data-test-harness aria-label="City" defaultValue="" />
        {["a", "b"].map((value) => <input data-test-harness key={value} type="radio" name={name} value={value} aria-label={value} defaultChecked={value === "a"} />)}
        <select data-test-harness multiple aria-label="Days" defaultValue={["mon"]}>{["mon", "tue", "wed"].map((day) => <option key={day}>{day}</option>)}</select>
        <select data-test-harness aria-label="Gone" defaultValue="x">{(late ? ["x", "y"] : ["x", "y", "z"]).map((value) => <option key={value}>{value}</option>)}</select>
        <label>Size <select data-test-harness data-size defaultValue="s">{["s", "m", late ? "xl" : "l"].map((value) => <option key={value}>{value}</option>)}</select></label>
        {["1", "2", ...(late ? ["3"] : [])].map((key) => <input data-test-harness key={key} aria-label="Line" defaultValue="" />)}
      </form>;
    };
    const screen = <OuroScreen {...partProps(noteIn("left"))} components={{ ...partComponents, "App.Note": () => <Form late /> }} />;
    const host = serverHtml(screen, <Form late={false} />);
    find<HTMLInputElement>(host, '[aria-label="City"]').value = "Oslo";
    find<HTMLInputElement>(host, '[value="b"]').checked = true;
    for (const option of find<HTMLSelectElement>(host, '[aria-label="Days"]').options) option.selected = option.value !== "mon";
    find<HTMLSelectElement>(host, '[aria-label="Gone"]').value = "z";
    find<HTMLSelectElement>(host, "[data-size]").value = "m";
    find<HTMLInputElement>(host, '[aria-label="Line"]').value = "Which one?";
    let root!: Root;
    await act(async () => { root = hydrateRoot(host, screen); });
    roots.push(root);
    await expect.poll(() => find<HTMLInputElement>(host, '[aria-label="City"]').value).toBe("Oslo");
    expect(find<HTMLInputElement>(host, '[aria-label="New"]').value).toBe("");
    expect(find<HTMLInputElement>(host, '[value="b"]').checked).toBe(true);
    expect([...find<HTMLSelectElement>(host, '[aria-label="Days"]').selectedOptions].map((option) => option.value)).toEqual(["tue", "wed"]);
    expect(find<HTMLSelectElement>(host, '[aria-label="Gone"]').value).toBe("x");
    expect(find<HTMLSelectElement>(host, "[data-size]").value).toBe("m");
    expect([...host.querySelectorAll<HTMLInputElement>('[aria-label="Line"]')].map((line) => line.value)).toEqual(["", "", ""]);
  });
});

/** Scrolls at once, and waits until the browser has said so. */
async function scrolled(element: Element, to: ScrollToOptions) {
  const heard = new Promise((resolve) => element.addEventListener("scroll", resolve, { once: true }));
  element.scrollTo({ ...to, behavior: "instant" });
  await heard;
}

async function selected(anchor: Node, from: number, end: Node, to: number) {
  const heard = new Promise((resolve) => document.addEventListener("selectionchange", resolve, { once: true }));
  document.getSelection()!.setBaseAndExtent(anchor, from, end, to);
  await heard;
}

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** A part that is one scroller, with a height of its own when its label is a number. */
const Box = ({ node: { id, props: { label } }, children }: OuroScreenPartProps) => <div data-box={id} style={{ height: 40, width: 40, overflow: "auto" }}><div style={{ height: Number(label) || 0, width: 400 }} />{children}</div>;
const Tall = ({ node: { props: { label } } }: OuroScreenPartProps) => <div style={{ height: Number(label) || 500 }} />;

/** A parent part that reverses its children, wraps the one named, or both, from its own state. */
function sorting(chosen?: () => void) {
  const control: { sort: (to: { reversed?: boolean; wrap?: string }) => void } = { sort: () => {} };
  function Sorted({ children }: OuroScreenPartProps) {
    const [{ reversed, wrap }, setSort] = useState<{ reversed?: boolean; wrap?: string }>({});
    useEffect(() => { control.sort = setSort; }, []);
    useLayoutEffect(() => { if (reversed || wrap) chosen?.(); }, [reversed, wrap]);
    const list = (children as ReactElement[]).map((child) => <article key={child.key}>{child.key === wrap ? <section>{child}</section> : child}</article>);
    return <div>{reversed ? list.reverse() : list}</div>;
  }
  return { control, components: { ...partComponents, "App.Panel": Sorted } };
}

const sorted = (ids: string[]) => part("panel", "App.Panel", ids.map((id) => part(id, "App.Note", [node(`${id}-text`, "Text", { text: `Words of ${id}` })])));

describe("OuroScreen's places in less common moves", () => {
  it.each(["the parent's own methods", "an override installed later"] as const)("leaves %s in place when the screen unmounts", async (which) => {
    const layer = document.createElement("div");
    document.body.append(layer);
    hosts.push(layer);
    const appended = vi.fn();
    const inserted = vi.fn();
    function append<T extends Node>(this: Element, child: T): T {
      appended();
      return Node.prototype.appendChild.call(this, child) as T;
    }
    function insert<T extends Node>(this: Element, child: T, before: Node | null): T {
      inserted();
      return Node.prototype.insertBefore.call(this, child, before) as T;
    }
    if (which === "the parent's own methods") {
      layer.appendChild = append;
      layer.insertBefore = insert;
    }
    const Portal = ({ children }: OuroScreenPartProps) => createPortal(children, layer);
    const { root } = await mount(<OuroScreen {...partProps(sorted(["one", "two"]))} components={{ ...partComponents, "App.Panel": Portal }} />);
    if (which === "an override installed later") {
      layer.appendChild = append;
      layer.insertBefore = insert;
    }
    await act(async () => root.unmount());
    roots.splice(roots.indexOf(root), 1);
    expect(layer.appendChild).toBe(append);
    expect(layer.insertBefore).toBe(insert);
    const added = document.createElement("p");
    layer.appendChild(added);
    layer.insertBefore(document.createElement("p"), added);
    expect(appended).toHaveBeenCalled();
    expect(inserted).toHaveBeenCalled();
  });

  it("keeps a second screen's newest offset when their shared portal loses the first screen", async () => {
    const append = document.body.appendChild;
    const insert = document.body.insertBefore;
    const portal = () => {
      let reverse!: () => void;
      function Portal({ children }: OuroScreenPartProps) {
        const [reversed, setReversed] = useState(false);
        useLayoutEffect(() => { reverse = () => setReversed(true); }, []);
        const items = (children as ReactElement[]).map((child) => <article key={child.key}>{child}</article>);
        return createPortal(reversed ? items.reverse() : items, document.body);
      }
      return { Portal, reverse: () => reverse() };
    };
    const first = portal();
    const second = portal();
    const one = await mount(<OuroScreen {...partProps(sorted(["first-one", "first-two"]))} components={{ ...partComponents, "App.Panel": first.Portal }} />);
    const two = await mount(<OuroScreen {...partProps(sorted(["second-one", "second-two"]))} components={{ ...partComponents, "App.Panel": second.Portal }} />);
    await act(async () => one.root.unmount());
    roots.splice(roots.indexOf(one.root), 1);
    const list = find(document.body, '[data-scroller="second-one"]');
    await act(async () => {
      list.scrollTo({ top: 200, behavior: "instant" });
      second.reverse();
    });
    expect(list.scrollTop).toBe(200);
    expect([...document.querySelectorAll("[data-note]")].map((note) => note.getAttribute("data-note"))).toEqual(["second-two", "second-one"]);
    await act(async () => two.root.unmount());
    roots.splice(roots.indexOf(two.root), 1);
    expect(document.body.appendChild).toBe(append);
    expect(document.body.insertBefore).toBe(insert);
    await mount(<OuroScreen {...partProps(sorted(["third-one", "third-two"]))} components={{ ...partComponents, "App.Panel": first.Portal }} />);
    const third = find(document.body, '[data-scroller="third-one"]');
    await act(async () => {
      third.scrollTo({ top: 200, behavior: "instant" });
      first.reverse();
    });
    expect(third.scrollTop).toBe(200);
  });

  it.each(["connected", "detached"] as const)("releases a %s retired portal and watches it again when the part returns", async (where) => {
    const layers = ["left", "right"].map(() => {
      const layer = document.createElement("div");
      document.body.append(layer);
      hosts.push(layer);
      return layer;
    });
    const Portal = ({ node: { props: { label } }, children }: OuroScreenPartProps) => createPortal(children, layers[label === "right" ? 1 : 0]!);
    const draw = (label: string) => <OuroScreen {...partProps(node("panel", "App.Panel", { label }, sorted(["one", "two"]).children))} components={{ ...partComponents, "App.Panel": Portal }} />;
    const { root } = await mount(draw("left"));
    const left = layers[0]!;
    expect(Object.hasOwn(left, "appendChild")).toBe(true);
    if (where === "detached") left.remove();
    await act(async () => root.render(draw("right")));
    expect(Object.hasOwn(left, "appendChild")).toBe(false);
    expect(Object.hasOwn(left, "insertBefore")).toBe(false);
    document.body.append(left);
    await act(async () => root.render(draw("left")));
    expect(Object.hasOwn(left, "appendChild")).toBe(true);
    const list = find(left, '[data-scroller="one"]');
    const article = list.closest("div[data-slot='ouro-screen-part']")!.parentElement!;
    await act(async () => {
      list.scrollTo({ top: 120, behavior: "instant" });
      left.appendChild(article);
    });
    expect(list.scrollTop).toBe(120);
  });

  it("keeps the newest places through a partial insert-before reorder", async () => {
    const append = document.body.appendChild;
    const insert = document.body.insertBefore;
    let order!: (ids: string[]) => void;
    function Ordered({ children }: OuroScreenPartProps) {
      const [ids, setIds] = useState(["one", "two", "three"]);
      useLayoutEffect(() => { order = setIds; }, []);
      const items = children as ReactElement[];
      return <div>{ids.map((id) => <article key={id}>{items.find((child) => child.key === id)}</article>)}</div>;
    }
    const { host } = await mount(<OuroScreen {...partProps(sorted(["one", "two", "three"]))} components={{ ...partComponents, "App.Panel": Ordered }} />);
    expect(document.body.appendChild).toBe(append);
    expect(document.body.insertBefore).toBe(insert);
    const lists = ["one", "two", "three"].map((id) => find(host, `[data-scroller="${id}"]`));
    const text = find(host, '[data-note="two"] [data-slot="ouro-screen-text"]').firstChild!;
    await act(async () => {
      lists.forEach((list, index) => { list.scrollTo({ top: 100 + 50 * index, behavior: "instant" }); });
      document.getSelection()!.setBaseAndExtent(text, 1, text, 7);
      order(["two", "one", "three"]);
    });
    expect([...host.querySelectorAll("[data-note]")].map((note) => note.getAttribute("data-note"))).toEqual(["two", "one", "three"]);
    expect(lists.map((list) => list.scrollTop)).toEqual([100, 150, 200]);
    expect(document.getSelection()!.toString()).toBe("ords o");
    expect(document.getSelection()!.anchorNode).toBe(text);
  });

  it("keeps immediate places after StrictMode restarts the screen's effects", async () => {
    const { control, components } = sorting();
    const { host } = await mount(<StrictMode><OuroScreen {...partProps(sorted(["one", "two"]))} components={components} /></StrictMode>);
    const list = find(host, '[data-scroller="one"]');
    await act(async () => {
      list.scrollTo({ top: 150, behavior: "instant" });
      control.sort({ reversed: true });
    });
    expect([...host.querySelectorAll("[data-note]")].map((note) => note.getAttribute("data-note"))).toEqual(["two", "one"]);
    expect(list.scrollTop).toBe(150);
  });

  it("reads a fresh place after a detached child returns and moves again", async () => {
    const { components } = sorting();
    const { host } = await mount(<OuroScreen {...partProps(sorted(["one", "two"]))} components={components} />);
    const list = find(host, '[data-scroller="one"]');
    await scrolled(list, { top: 30 });
    const article = list.closest("article")!;
    const parent = article.parentElement!;
    await act(async () => {
      article.remove();
      parent.appendChild(article);
      list.scrollTo({ top: 150, behavior: "instant" });
      parent.insertBefore(article, parent.firstElementChild);
    });
    expect(list.scrollTop).toBe(150);
    expect([...host.querySelectorAll("[data-note]")].map((note) => note.getAttribute("data-note"))).toEqual(["one", "two"]);
  });

  it("restores an ancestor clamped by an app's two-step DOM move", async () => {
    const around = document.createElement("div");
    Object.assign(around.style, { height: "80px", overflow: "auto", overflowAnchor: "none" });
    const layer = document.createElement("div");
    around.append(layer);
    document.body.append(around);
    hosts.push(around);
    layer.appendChild = function <T extends Node>(this: Element, child: T): T {
      if (child.parentNode === this) {
        this.removeChild(child);
        // Lay out the shorter content before putting the child back.
        void around.scrollTop;
      }
      return Node.prototype.appendChild.call(this, child) as T;
    };
    const Portal = ({ children }: OuroScreenPartProps) => createPortal((children as ReactElement[]).map((child) => <article key={child.key}>{child}</article>), layer);
    const Sized = ({ node: { id } }: OuroScreenPartProps) => <div data-note={id} style={{ height: id === "one" ? 600 : 20 }} />;
    await mount(<OuroScreen {...partProps(sorted(["one", "two"]))} components={{ ...partComponents, "App.Panel": Portal, "App.Note": Sized }} />);
    await scrolled(around, { top: 200 });
    await act(async () => layer.appendChild(find(around, '[data-note="one"]').closest("article")!));
    expect([...around.querySelectorAll("[data-note]")].map((note) => note.getAttribute("data-note"))).toEqual(["two", "one"]);
    expect(around.scrollTop).toBe(200);
  });

  it("keeps an ancestor's layout-effect scroll choice after a parent's own reorder", async () => {
    const { control, components } = sorting(() => { find(document.body, "[data-around]").scrollTop = 50; });
    const { host } = await mount(<div data-around style={{ height: 80, overflow: "auto", overflowAnchor: "none" }}>
      <OuroScreen {...partProps(sorted(["one", "two", "three"]))} components={components} />
    </div>);
    const around = find(host, "[data-around]");
    await scrolled(around, { top: 200 });
    await act(async () => control.sort({ reversed: true }));
    expect(around.scrollTop).toBe(50);
  });

  it.each(["appendChild", "insertBefore"] as const)("keeps an ancestor's immediate choice after an %s move and a later reorder", async (method) => {
    const { components } = sorting();
    const draw = () => <div data-around style={{ height: 80, overflow: "auto", overflowAnchor: "none" }}>
      <OuroScreen {...partProps(sorted(["one", "two", "three"]))} components={components} />
    </div>;
    const { host, root } = await mount(draw());
    const around = find(host, "[data-around]");
    await scrolled(around, { top: 200 });
    const list = find(host, `[data-scroller="${method === "appendChild" ? "one" : "three"}"]`);
    const article = list.closest("article")!;
    const parent = article.parentElement!;
    await act(async () => {
      if (method === "appendChild") parent.appendChild(article);
      else parent.insertBefore(article, parent.firstElementChild);
      around.scrollTo({ top: 50, behavior: "instant" });
      flushSync(() => root.render(draw()));
      expect(around.scrollTop).toBe(50);
      const next = find(host, `[data-scroller="${method === "appendChild" ? "two" : "one"}"]`).closest("article")!;
      parent.appendChild(next);
      flushSync(() => root.render(draw()));
    });
    expect([...host.querySelectorAll("[data-note]")].map((note) => note.getAttribute("data-note"))).toEqual(method === "appendChild" ? ["three", "one", "two"] : ["three", "two", "one"]);
    expect(around.scrollTop).toBe(50);
  });

  it("keeps recorded scroll and selection through a native append reorder", async () => {
    const { components } = sorting();
    const { host } = await mount(<OuroScreen {...partProps(sorted(["one", "two"]))} components={components} />);
    const list = find(host, '[data-scroller="one"]');
    const text = find(host, '[data-note="one"] [data-slot="ouro-screen-text"]').firstChild!;
    await scrolled(list, { top: 150 });
    await selected(text, 1, text, 7);
    const article = list.closest("article")!;
    await act(async () => article.parentElement!.append(article));
    expect([...host.querySelectorAll("[data-note]")].map((note) => note.getAttribute("data-note"))).toEqual(["two", "one"]);
    expect(list.scrollTop).toBe(150);
    expect(document.getSelection()!.toString()).toBe("ords o");
    expect(document.getSelection()!.anchorNode).toBe(text);
  });

  it("caches the immediate place for a native child reorder after its whole parent moves", async () => {
    const { components } = sorting();
    const draw = (side: "left" | "right") => <OuroScreen {...partProps(noteIn(side, "Stack", sorted(["one", "two"])))} components={components} />;
    const { host, root } = await mount(draw("left"));
    const list = find(host, '[data-scroller="one"]');
    await scrolled(list, { top: 30 });
    await act(async () => {
      list.scrollTo({ top: 150, behavior: "instant" });
      flushSync(() => root.render(draw("right")));
      expect(list.scrollTop).toBe(150);
      const article = list.closest("article")!;
      article.parentElement!.append(article);
    });
    expect([...host.querySelectorAll("[data-note]")].map((note) => note.getAttribute("data-note"))).toEqual(["two", "one"]);
    expect(list.scrollTop).toBe(150);
  });

  it.each(["hidden", "style", "class"] as const)("restores a list its own %s state hides and shows without moving the tree", async (how) => {
    let show!: (shown: boolean) => void;
    const List = () => {
      const [shown, setShown] = useState(true);
      useLayoutEffect(() => { show = setShown; }, []);
      return <section hidden={how === "hidden" && !shown} className={how === "class" && !shown ? "hidden" : ""} style={how === "style" && !shown ? { display: "none" } : undefined}>
        <div data-list style={{ height: 40, overflow: "auto" }}><div style={{ height: 600 }} /></div>
      </section>;
    };
    const { host } = await mount(<OuroScreen {...partProps(part("note", "App.Note"))} components={{ ...partComponents, "App.Note": List }} />);
    const list = find(host, "[data-list]");
    await scrolled(list, { top: 150 });
    await act(async () => show(false));
    expect(list.getClientRects()).toHaveLength(0);
    await act(async () => show(true));
    expect(list.scrollTop).toBe(150);
    await act(async () => {
      flushSync(() => show(false));
      flushSync(() => show(true));
      list.scrollTop = 30;
    });
    expect(list.scrollTop).toBe(30);
    await act(async () => show(false));
    await act(async () => show(true));
    expect(list.scrollTop).toBe(30);
  });

  it("keeps the scroll and selection a click chooses immediately before a parent's reorder", async () => {
    const { control, components } = sorting();
    const choose = () => {
      find(document.body, '[data-scroller="one"]').scrollTo({ top: 500, behavior: "instant" });
      const text = find(document.body, '[data-note="one"] [data-slot="ouro-screen-text"]').firstChild!;
      document.getSelection()!.setBaseAndExtent(text, 5, text, 10);
      control.sort({ reversed: true });
    };
    const { host } = await mount(<><button data-test-harness data-reorder onClick={choose}>Reorder</button><OuroScreen {...partProps(sorted(["one", "two"]))} components={components} /></>);
    const list = find(host, '[data-scroller="one"]');
    (list.firstElementChild as HTMLElement).style.height = "1000px";
    const text = find(host, '[data-note="one"] [data-slot="ouro-screen-text"]').firstChild!;
    await scrolled(list, { top: 80 });
    await selected(text, 0, text, 3);
    await act(async () => find(host, "[data-reorder]").click());
    expect([...host.querySelectorAll("[data-note]")].map((note) => note.getAttribute("data-note"))).toEqual(["two", "one"]);
    expect(list.scrollTop).toBe(500);
    const selection = document.getSelection()!;
    expect([selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset]).toEqual([text, 5, text, 10]);
  });

  it.each(["before the move", "with the move", "before the move with style", "with the move with style", "before the move with class", "with the move with class"] as const)("keeps a list hidden by its own part's state %s, as soon as it shows", async (when) => {
    let show!: (shown: boolean) => void;
    const List = () => {
      const [shown, setShown] = useState(true);
      useLayoutEffect(() => { show = setShown; }, []);
      const how = when.endsWith("style") ? "style" : when.endsWith("class") ? "class" : "hidden";
      return <div data-list hidden={how === "hidden" && !shown} className={how === "class" && !shown ? "hidden" : ""} style={{ height: 40, overflow: "auto", ...(how === "style" && !shown && { display: "none" }) }}><div style={{ height: 600 }} /></div>;
    };
    const draw = (side: "left" | "right", text = "Before") => <OuroScreen {...partProps(node("screen", "Stack", {}, [noteIn(side), node("text", "Text", { text })]))} components={{ ...partComponents, "App.Note": List }} />;
    const { host, root } = await mount(draw("left"));
    const list = find(host, "[data-list]");
    await scrolled(list, { top: 150 });
    if (when.startsWith("before")) await act(async () => show(false));
    await act(async () => {
      show(false);
      root.render(draw("right"));
    });
    await act(async () => root.render(draw("left")));
    await act(async () => show(true));
    expect(list.scrollTop).toBe(150);
    await act(async () => root.render(draw("left", "After")));
    expect(list.scrollTop).toBe(150);
    await act(async () => {
      show(false);
      root.render(draw("right"));
    });
    await act(async () => {
      flushSync(() => show(true));
      list.scrollTop = 300;
    });
    await act(async () => root.render(draw("right", "Chosen")));
    expect(list.scrollTop).toBe(300);
  });

  it("moves an initially hidden list before it has a recorded place", async () => {
    const List = ({ node: { props: { label } } }: OuroScreenPartProps) => <div data-list hidden={label === "hidden"} style={{ height: 40, overflow: "auto" }}><div style={{ height: 600 }} /></div>;
    const draw = (side: "left" | "right", label: string) => <OuroScreen {...partProps(noteIn(side, "Stack", node("note", "App.Note", { label })))} components={{ ...partComponents, "App.Note": List }} />;
    const { host, root } = await mount(draw("left", "hidden"));
    const list = find(host, "[data-list]");
    await act(async () => root.render(draw("right", "hidden")));
    await act(async () => root.render(draw("left", "shown")));
    expect(list.getClientRects().length).toBeGreaterThan(0);
    expect(list.scrollTop).toBe(0);
    await scrolled(list, { top: 150 });
    await act(async () => root.render(draw("right", "shown")));
    expect(list.scrollTop).toBe(150);
  });

  it.each([true, false])("keeps a deeply nested list's chosen place after a move, with an effect: %s", async (chooses) => {
    const Choosing = (given: OuroScreenPartProps) => {
      const list = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        if (chooses && given.node.props.label === "moved") list.current!.scrollTop = 30;
      }, [given.node.props.label]);
      return <div ref={list} data-list style={{ height: 40, overflow: "auto", overflowAnchor: "none" }}><div style={{ height: 100 }} />{given.children}</div>;
    };
    const tree = (moved: boolean) => {
      const panel = part("panel", "App.Panel", [
        node("tall-before", "Stack", {}, moved ? [] : [part("tall", "App.Note")]),
        node("tall-after", "Stack", {}, moved ? [part("tall", "App.Note")] : []),
      ]);
      return noteIn(moved ? "right" : "left", "Stack", node("note", "App.Note", { label: moved ? "moved" : "still" }, [
        node("panel-before", "Stack", {}, moved ? [] : [panel]),
        node("panel-after", "Stack", {}, moved ? [panel] : []),
      ]));
    };
    const Either = (given: OuroScreenPartProps) => given.node.id === "tall" ? <Tall {...given} /> : <Choosing {...given} />;
    const draw = (moved: boolean) => <OuroScreen {...partProps(tree(moved))} components={{ ...partComponents, "App.Note": Either }} />;
    const { host, root } = await mount(draw(false));
    await scrolled(find(host, "[data-list]"), { top: 150 });
    await act(async () => root.render(draw(true)));
    expect(find(host, "[data-list]").scrollTop).toBe(chooses ? 30 : 150);
  });

  it.each([true, false])("keeps the outer place while tall content arrives in a later panel, with an effect: %s", async (chooses) => {
    const Choosing = ({ node: { props: { label } } }: OuroScreenPartProps) => {
      const own = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        if (chooses && label === "moved") own.current!.closest("[data-around]")!.scrollTop = 50;
      }, [label]);
      return <div ref={own} style={{ height: 100 }} />;
    };
    const tree = (moved: boolean) => {
      const inner = part("inner", "App.Panel", [
        node("tall-before", "Stack", {}, moved ? [] : [node("tall", "App.Note", { label: "1000" })]),
        node("tall-after", "Stack", {}, moved ? [node("tall", "App.Note", { label: "1000" })] : []),
      ]);
      const panel = part("panel", "App.Panel", [
        node("inner-before", "Stack", {}, moved ? [] : [inner]),
        node("inner-after", "Stack", {}, moved ? [inner] : []),
      ]);
      return node("screen", "Stack", {}, [
        noteIn(moved ? "right" : "left", "Stack", node("note", "App.Note", { label: moved ? "moved" : "still" })),
        node("late-before", "Stack", {}, moved ? [] : [panel]),
        node("late-after", "Stack", {}, moved ? [panel] : []),
      ]);
    };
    const Either = (given: OuroScreenPartProps) => given.node.id === "tall" ? <Tall {...given} /> : <Choosing {...given} />;
    const draw = (moved: boolean) => <div data-around style={{ height: 80, overflow: "auto", overflowAnchor: "none" }}><OuroScreen {...partProps(tree(moved))} components={{ ...partComponents, "App.Note": Either }} /></div>;
    const { host, root } = await mount(draw(false));
    await scrolled(find(host, "[data-around]"), { top: 700 });
    await act(async () => root.render(draw(true)));
    expect(find(host, "[data-around]").scrollTop).toBe(chooses ? 50 : 700);
  });

  it("keeps the offset of a list that only scrolls sideways", async () => {
    const draw = (side: "left" | "right") => <OuroScreen {...partProps(noteIn(side))} components={{ ...partComponents, "App.Note": Box }} />;
    const { host, root } = await mount(draw("left"));
    const box = find(host, "[data-box]");
    box.scrollTo({ left: 70 });
    await act(async () => root.render(draw("right")));
    expect([box.scrollLeft, box.scrollTop]).toEqual([70, 0]);
  });

  it("keeps the offset of a list hidden just after it was scrolled, through two moves, until it shows again", async () => {
    const List = ({ node: { props: { label } } }: OuroScreenPartProps) => <div data-list hidden={label === "hidden"} style={{ height: 40, overflow: "auto" }}><div style={{ height: 600 }} /></div>;
    const draw = (side: "left" | "right", label: string) => <OuroScreen {...partProps(noteIn(side, "Stack", node("note", "App.Note", { label })))} components={{ ...partComponents, "App.Note": List }} />;
    const { host, root } = await mount(draw("left", "shown"));
    const list = find(host, "[data-list]");
    list.scrollTo({ top: 150 });
    const restoring = vi.spyOn(list, "scrollTo");
    try {
      await act(async () => root.render(draw("right", "hidden")));
      // The scroll's own event comes with the next frame.
      await frame();
      await frame();
      await act(async () => root.render(draw("left", "hidden")));
      expect(restoring).not.toHaveBeenCalled();
    } finally {
      restoring.mockRestore();
    }
    await act(async () => root.render(draw("left", "shown")));
    await expect.poll(() => list.scrollTop).toBe(150);
  });

  it.each(["the part's own list", "the scroller around the screen"] as const)("forgets an offset that no longer fits: %s", async (where) => {
    const draw = (side: "left" | "right", height: number) => {
      const screen = <OuroScreen {...partProps(noteIn(side, "Stack", node("note", "App.Note", { label: String(height) })))} components={{ ...partComponents, "App.Note": where === "the part's own list" ? Box : Tall }} />;
      // Chrome's scroll anchoring would go back to 300 by itself once there is room.
      return <div data-around style={{ height: 40, overflowAnchor: "none", ...(where !== "the part's own list" && { overflow: "auto" }) }}>{screen}</div>;
    };
    const { host, root } = await mount(draw("left", 600));
    const scroller = find(host, where === "the part's own list" ? "[data-box]" : "[data-around]");
    await scrolled(scroller, { top: 300 });
    await act(async () => root.render(draw("right", 100)));
    const end = scroller.scrollTop;
    expect(end).toBe(scroller.scrollHeight - scroller.clientHeight);
    await act(async () => root.render(draw("right", 600)));
    expect(scroller.scrollTop).toBe(end);
    await scrolled(scroller, { top: 110 });
    await act(async () => root.render(draw("left", 600)));
    expect(scroller.scrollTop).toBe(110);
  });

  it("keeps the offset of a part whose content leaves before the part itself moves", async () => {
    const outer = (inner: "first" | "second") => node("outer", "App.Note", { label: "100" }, [
      node("one", "Stack", {}, inner === "first" ? [part("inner", "App.Note")] : []),
      node("two", "Stack", {}, inner === "second" ? [part("inner", "App.Note")] : []),
    ]);
    const Either = (given: OuroScreenPartProps) => given.node.id === "outer" ? <Box {...given} /> : <Tall {...given} />;
    const draw = (tree: ComposedNode) => <OuroScreen {...partProps(tree)} components={{ ...partComponents, "App.Note": Either }} />;
    const { host, root } = await mount(draw(node("root", "Stack", {}, [part("panel", "App.Panel", [outer("first")])])));
    const box = find(host, "[data-box]");
    await scrolled(box, { top: 300 });
    await act(async () => root.render(draw(node("root", "Stack", {}, [outer("second"), part("panel", "App.Panel")]))));
    expect(box.closest("[data-panel]")).toBeNull();
    expect(box.scrollTop).toBe(300);
  });

  it("keeps the offset of a part that its own layout effect moves again straight away", async () => {
    let go!: (step: number) => void;
    const Hopping = (given: OuroScreenPartProps) => {
      const { label } = given.node.props;
      useLayoutEffect(() => { if (label === "601") go(602); }, [label]);
      return <Box {...given} />;
    };
    const components = { ...partComponents, "App.Note": Hopping };
    function App() {
      const [step, setStep] = useState(600);
      useLayoutEffect(() => { go = setStep; }, []);
      return <OuroScreen {...partProps(noteIn(step === 601 ? "right" : "left", "Stack", node("note", "App.Note", { label: String(step) })))} components={components} />;
    }
    const { host } = await mount(<App />);
    const box = find(host, "[data-box]");
    await scrolled(box, { top: 120 });
    await act(async () => go(601));
    expect(box.firstElementChild!.getBoundingClientRect().height).toBe(602);
    expect(box.scrollTop).toBe(120);
  });

  it("leaves the places a moved part's effect chooses, in its list and around the screen, while another part arrives", async () => {
    const Choosing = ({ node: { props: { label } } }: OuroScreenPartProps) => {
      const list = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        if (label !== "moved") return;
        list.current!.scrollTo({ top: 30, left: 10 });
        list.current!.closest("[data-around]")!.scrollTop = 50;
      }, [label]);
      return <div style={{ height: 500 }}><div ref={list} data-list style={{ height: 40, width: 40, overflow: "auto" }}><div style={{ height: 400, width: 400 }} /></div></div>;
    };
    const Either = (given: OuroScreenPartProps) => given.node.id === "late" ? <p>Late</p> : <Choosing {...given} />;
    const draw = (moved: boolean) => {
      const note = node("note", "App.Note", { label: moved ? "moved" : "still" });
      const tree = node("screen", "Stack", {}, [noteIn(moved ? "right" : "left", "Stack", note), part("panel", "App.Panel", moved ? [part("late", "App.Note")] : [])]);
      return <div data-around style={{ height: 80, overflow: "auto" }}><OuroScreen {...partProps(tree)} components={{ ...partComponents, "App.Note": Either }} /></div>;
    };
    const { host, root } = await mount(draw(false));
    await scrolled(find(host, "[data-list]"), { top: 90, left: 25 });
    await scrolled(find(host, "[data-around]"), { top: 200 });
    await act(async () => root.render(draw(true)));
    expect(host.textContent).toContain("Late");
    expect([find(host, "[data-list]").scrollTop, find(host, "[data-list]").scrollLeft, find(host, "[data-around]").scrollTop]).toEqual([30, 10, 50]);
  });

  it("keeps the sideways offset of the scroller around the screen when its only wide part swaps with another", async () => {
    const Wide = ({ node: { id } }: OuroScreenPartProps) => <div style={{ height: 20, width: id === "wide" ? 400 : 20 }} />;
    const tree = (ids: string[]) => node("root", "Stack", {}, ids.map((id, index) => node(`side-${index}`, "Stack", {}, [part(id, "App.Note")])));
    const draw = (ids: string[]) => <div data-around style={{ width: 80, overflow: "auto" }}><OuroScreen {...partProps(tree(ids))} components={{ ...partComponents, "App.Note": Wide }} /></div>;
    const { host, root } = await mount(draw(["wide", "small"]));
    await scrolled(find(host, "[data-around]"), { left: 60 });
    await act(async () => root.render(draw(["small", "wide"])));
    expect(find(host, "[data-around]").scrollLeft).toBe(60);
  });

  it("keeps an offset the first of two moves in one go has no room for", async () => {
    const draw = (side: "left" | "right", height: number) => <OuroScreen {...partProps(noteIn(side, "Stack", node("note", "App.Note", { label: String(height) })))} components={{ ...partComponents, "App.Note": Box }} />;
    const { host, root } = await mount(draw("left", 600));
    const box = find(host, "[data-box]");
    await scrolled(box, { top: 300 });
    await act(async () => {
      flushSync(() => root.render(draw("right", 100)));
      flushSync(() => root.render(draw("left", 600)));
    });
    expect(box.scrollTop).toBe(300);
  });

  it.each(["unchanged", "start", "chosen"] as const)("keeps an %s clamped place through a parent reorder before content returns", async (place) => {
    const { control, components } = sorting();
    const draw = (inside: boolean, extent: number) => {
      const one = node("one", "App.Note", { label: String(extent) });
      const tree = node("root", "Stack", {}, [
        node("before", "Stack", {}, inside ? [] : [one]),
        part("panel", "App.Panel", [...(inside ? [one] : []), node("two", "App.Note", { label: "600" })]),
      ]);
      return <OuroScreen {...partProps(tree)} components={{ ...components, "App.Note": Box }} />;
    };
    const { host, root } = await mount(draw(false, 600));
    const box = find(host, '[data-box="one"]');
    await scrolled(box, { top: 300 });
    await act(async () => {
      flushSync(() => root.render(draw(true, 100)));
      expect(box.scrollTop).toBe(60);
      flushSync(() => control.sort({ reversed: true }));
      box.scrollTo({ top: place === "unchanged" ? 60 : place === "start" ? 0 : 30, behavior: "instant" });
      flushSync(() => root.render(draw(true, 600)));
      if (place === "chosen") {
        expect(box.scrollTop).toBe(30);
        box.scrollTo({ top: 60, behavior: "instant" });
        flushSync(() => root.render(draw(true, 600)));
      }
    });
    expect(box.scrollTop).toBe(place === "unchanged" ? 300 : place === "start" ? 0 : 60);
  });

  it.each([
    ["vertical", "ltr"],
    ["horizontal", "ltr"],
    ["horizontal", "rtl"],
  ] as const)("keeps a %s place in %s across repeated browser clamps while content returns", async (axis, direction) => {
    const List = ({ node: { props: { label } } }: OuroScreenPartProps) => <div data-list dir={direction} style={{ height: 40, width: 40, overflow: "auto", overflowAnchor: "none" }}>
      <div style={{ height: Number(label), width: Number(label) }} />
    </div>;
    const draw = (side: "left" | "right", extent: number) => <OuroScreen {...partProps(noteIn(side, "Stack", node("note", "App.Note", { label: String(extent) })))} components={{ ...partComponents, "App.Note": List }} />;
    const { host, root } = await mount(draw("left", 600));
    const list = find(host, "[data-list]");
    const sign = direction === "rtl" ? -1 : 1;
    const read = () => axis === "vertical" ? list.scrollTop : list.scrollLeft;
    await scrolled(list, axis === "vertical" ? { top: 300 } : { left: sign * 300 });
    await act(async () => {
      flushSync(() => root.render(draw("right", 100)));
      expect(read()).toBe(sign * 60);
      flushSync(() => root.render(draw("right", 80)));
      expect(read()).toBe(sign * 40);
      flushSync(() => root.render(draw("right", 600)));
    });
    expect(read()).toBe(sign * 300);
  });

  it.each([
    ["vertical", "ltr"],
    ["horizontal", "ltr"],
    ["horizontal", "rtl"],
  ] as const)("keeps a %s choice in %s after a clamped restoration while content returns", async (axis, direction) => {
    const Box = ({ node: { props: { label } } }: OuroScreenPartProps) => <div data-list dir={direction} style={{ height: 40, width: 40, overflow: "auto", overflowAnchor: "none" }}>
      <div style={{ height: Number(label), width: Number(label) }} />
    </div>;
    const draw = (side: "left" | "right", extent: number) => <OuroScreen {...partProps(noteIn(side, "Stack", node("note", "App.Note", { label: String(extent) })))} components={{ ...partComponents, "App.Note": Box }} />;
    const { host, root } = await mount(draw("left", 600));
    const list = find(host, "[data-list]");
    const sign = direction === "rtl" ? -1 : 1;
    const read = () => axis === "vertical" ? list.scrollTop : list.scrollLeft;
    const choose = (offset: number) => {
      if (axis === "vertical") list.scrollTop = offset;
      else list.scrollLeft = sign * offset;
    };
    await scrolled(list, axis === "vertical" ? { top: 300 } : { left: sign * 300 });
    await act(async () => {
      flushSync(() => root.render(draw("right", 100)));
      expect(read()).toBe(sign * 60);
      choose(30);
      flushSync(() => root.render(draw("right", 600)));
    });
    expect(read()).toBe(sign * 30);
    await act(async () => root.render(draw("left", 600)));
    expect(read()).toBe(sign * 30);
  });

  it("leaves a list at the start that was set there just before its part moves between the app's parts", async () => {
    const draw = (side: "left" | "right") => {
      const tree = node("root", "Stack", {}, (["left", "right"] as const).map((id) => part(id, "App.Panel", [part(`${id}-stays`, "App.Note"), ...(id === side ? [node("note", "App.Note", { label: "600" })] : [])])));
      return <OuroScreen {...partProps(tree)} components={{ ...partComponents, "App.Note": Box }} />;
    };
    const { host, root } = await mount(draw("left"));
    const box = find(host, '[data-box="note"]');
    await scrolled(box, { top: 90 });
    await act(async () => {
      box.scrollTop = 0;
      flushSync(() => root.render(draw("right")));
    });
    expect(box.closest("[data-panel]")!.getAttribute("data-panel")).toBe("right");
    expect(box.scrollTop).toBe(0);
  });

  it("forgets an offset that no longer fits when a parent part reorders its children", async () => {
    const { control, components } = sorting();
    const draw = () => <OuroScreen {...partProps(part("panel", "App.Panel", ["one", "two"].map((id) => node(id, "App.Note", { label: "600" }))))} components={{ ...components, "App.Note": Box }} />;
    const { host, root } = await mount(draw());
    const box = find(host, '[data-box="one"]');
    const content = box.firstElementChild as HTMLElement;
    await scrolled(box, { top: 300 });
    await act(async () => {
      flushSync(() => control.sort({ reversed: true }));
      content.style.height = "100px";
    });
    const end = box.scrollTop;
    expect(end).toBe(box.scrollHeight - box.clientHeight);
    content.style.height = "600px";
    await act(async () => root.render(draw()));
    expect(box.scrollTop).toBe(end);
  });

  it("keeps a selection in one of two lists that a parent part reverses together", async () => {
    let reverse!: (reversed: boolean) => void;
    function Lists({ children }: OuroScreenPartProps) {
      const [reversed, setReversed] = useState(false);
      useEffect(() => { reverse = setReversed; }, []);
      const all = (children as ReactElement[]).map((child) => <article key={child.key}>{child}</article>);
      const lists = [all.slice(0, 2), all.slice(2)];
      return <>{lists.map((list, index) => <div key={index}>{reversed ? list.reverse() : list}</div>)}</>;
    }
    const { host } = await mount(<OuroScreen {...partProps(sorted(["one", "two", "three", "four"]))} components={{ ...partComponents, "App.Panel": Lists }} />);
    const text = find(host, '[data-note="one"] [data-slot="ouro-screen-text"]').firstChild!;
    await selected(text, 1, text, 7);
    await act(async () => reverse(true));
    expect([...host.querySelectorAll("[data-note]")].map((note) => note.getAttribute("data-note"))).toEqual(["two", "one", "four", "three"]);
    const now = document.getSelection()!;
    expect([now.anchorNode, now.anchorOffset, now.focusNode, now.focusOffset]).toEqual([text, 1, text, 7]);
  });

  it("leaves a selection the app makes from around a child to another text as a parent part reorders its children", async () => {
    const text = (id: "title" | "other" | "one") => find(document.body, id === "one" ? '[data-note="one"] [data-slot="ouro-screen-text"]' : `[data-text="${id}"]`).firstChild!;
    const { control, components } = sorting(() => document.getSelection()!.setBaseAndExtent(find(document.body, '[data-note="one"]').closest("article")!, 0, text("other"), 3));
    const { host } = await mount(<><p data-text="title">A title to select</p><p data-text="other">Another text</p><OuroScreen {...partProps(sorted(["one", "two"]))} components={components} /></>);
    await selected(text("one"), 2, text("title"), 6);
    await act(async () => control.sort({ reversed: true }));
    const now = document.getSelection()!;
    expect([now.anchorNode, now.anchorOffset, now.focusNode, now.focusOffset]).toEqual([find(host, '[data-note="one"]').closest("article"), 0, text("other"), 3]);
  });

  it("does not stop a smooth scroll of the scroller around the screen when a part moves", async () => {
    const draw = (side: "left" | "right") => <div data-around style={{ height: 80, width: 80, overflow: "auto" }}><div style={{ height: 900, width: 900 }} /><OuroScreen {...partProps(noteIn(side))} /></div>;
    const { host, root } = await mount(draw("left"));
    await scrolled(find(host, "[data-around]"), { top: 60, left: 20 });
    const restored = vi.spyOn(find(host, "[data-around]"), "scrollTo");
    await act(async () => root.render(draw("right")));
    expect(restored).not.toHaveBeenCalled();
    expect(find(host, "[data-around]").scrollTop).toBe(60);
  });

  it("does not jump when something tall arrives after a parent part has hidden its child", async () => {
    const draw = (more: boolean) => <div data-around style={{ height: 40, overflow: "auto" }}>
      <OuroScreen {...partProps(node("root", "Stack", {}, [part("panel", "App.Panel", [part("note", "App.Note")]), ...(more ? [part("more", "App.Note")] : [])]))} components={{ ...partComponents, "App.Note": Tall }} />
    </div>;
    const { host, root } = await mount(draw(false));
    const around = find(host, "[data-around]");
    await scrolled(around, { top: 300 });
    await act(async () => find(host, "[data-toggle]").click());
    const end = around.scrollTop;
    expect(end).toBeLessThan(300);
    await act(async () => root.render(draw(true)));
    expect(around.scrollHeight).toBeGreaterThan(400);
    expect(around.scrollTop).toBe(end);
  });

  it("does not scroll to a focused field below the fold when its part moves", async () => {
    const draw = (side: "left" | "right") => <div data-around style={{ height: 80, overflow: "auto" }}><div style={{ height: 900 }} /><OuroScreen {...partProps(noteIn(side))} /></div>;
    const { host, root } = await mount(draw("left"));
    const input = find(host, "input");
    input.focus({ preventScroll: true });
    await act(async () => root.render(draw("right")));
    await frame();
    expect(document.activeElement).toBe(input);
    expect(find(host, "[data-around]").scrollTop).toBe(0);
  });

  it("types at the caret in a field that has moved", async () => {
    const { host, root } = await mount(<OuroScreen {...partProps(noteIn("left"))} />);
    const input = find<HTMLInputElement>(host, "input");
    input.value = "typed text";
    input.focus();
    input.setSelectionRange(5, 5);
    await act(async () => root.render(<OuroScreen {...partProps(noteIn("right"))} />));
    await userEvent.keyboard("!");
    expect(input.value).toBe("typed! text");
  });

  it.each(["with a new tree", "with one of them in a new element"] as const)("keeps every child's offset when a parent part reorders them in one go %s", async (how) => {
    const { control, components } = sorting();
    const draw = () => <OuroScreen {...partProps(sorted(["one", "two", "three"]))} components={components} />;
    const { host, root } = await mount(draw());
    const scrollers = ["one", "two", "three"].map((id) => find(host, `[data-scroller="${id}"]`));
    for (const [index, scroller] of scrollers.entries()) await scrolled(scroller, { top: 50 * (index + 1) });
    await act(async () => {
      control.sort(how === "with a new tree" ? { reversed: true } : { reversed: true, wrap: "two" });
      if (how === "with a new tree") root.render(draw());
    });
    expect([...host.querySelectorAll("[data-note]")].map((note) => note.getAttribute("data-note"))).toEqual(["three", "two", "one"]);
    if (how !== "with a new tree") expect(scrollers[1]!.closest("article > section [data-note]")).not.toBeNull();
    expect(scrollers.map((scroller) => scroller.scrollTop)).toEqual([50, 100, 150]);
  });

  it("leaves a list its parent part sets to the start: a child that stays as others move, and one put in a new element", async () => {
    let id = "three";
    const { control, components } = sorting(() => { find(document.body, `[data-scroller="${id}"]`).scrollTo({ top: 0, behavior: "instant" }); });
    const { host } = await mount(<OuroScreen {...partProps(sorted(["one", "two", "three"]))} components={components} />);
    const offsets = () => ["one", "two", "three"].map((name) => find(host, `[data-scroller="${name}"]`).scrollTop);
    for (const name of ["one", "two", "three"]) await scrolled(find(host, `[data-scroller="${name}"]`), { top: 60 });
    await act(async () => control.sort({ reversed: true }));
    expect(offsets()).toEqual([60, 60, 0]);
    id = "two";
    await act(async () => control.sort({ reversed: true, wrap: "two" }));
    expect(offsets()).toEqual([60, 0, 0]);
  });

  it("leaves a list a moved part's own effect sets to the start, between the app's parts", async () => {
    const Starting = (given: OuroScreenPartProps) => {
      const { label } = given.node.props;
      useLayoutEffect(() => { if (label === "601") find(document.body, "[data-box]").scrollTop = 0; }, [label]);
      return <Box {...given} />;
    };
    const draw = (side: "left" | "right", label: string) => <OuroScreen {...partProps(noteIn(side, "App.Panel", node("note", "App.Note", { label })))} components={{ ...partComponents, "App.Note": Starting }} />;
    const { host, root } = await mount(draw("left", "600"));
    await scrolled(find(host, "[data-box]"), { top: 90 });
    await act(async () => root.render(draw("right", "601")));
    expect(find(host, "[data-box]").closest("[data-panel]")!.getAttribute("data-panel")).toBe("right");
    expect(find(host, "[data-box]").scrollTop).toBe(0);
  });

  it.each([
    ["keeps a selection that runs from outside into a child", "into", undefined],
    ["keeps a selection that runs from a child to outside", "out of", undefined],
    ["leaves a selection outside alone", "outside", undefined],
    ["leaves the end the app chooses since", "into", "end"],
    ["leaves the start the app chooses since", "out of", "start"],
  ] as const)("%s when a parent part reorders its children", async (_, where, chosen) => {
    const text = (id: string) => find(document.body, id === "title" ? '[data-slot="ouro-screen-text"]' : `[data-note="${id}"] [data-slot="ouro-screen-text"]`).firstChild!;
    const { control, components } = sorting(() => {
      if (chosen === "end") document.getSelection()!.setBaseAndExtent(text("title"), 2, text("title"), 7);
      if (chosen === "start") document.getSelection()!.setBaseAndExtent(text("title"), 1, text("title"), 6);
    });
    const { host } = await mount(<OuroScreen {...partProps(node("root", "Stack", {}, [node("title", "Text", { text: "A title to select" }), sorted(["one", "two"])]))} components={components} />);
    const from = where === "out of" ? text("one") : text("title");
    const end = where === "into" ? text("one") : text("title");
    await selected(from, 2, end, 6);
    const set = vi.spyOn(document.getSelection()!, "setBaseAndExtent");
    try {
      await act(async () => control.sort({ reversed: true }));
      expect([...host.querySelectorAll("[data-note]")].map((note) => note.getAttribute("data-note"))).toEqual(["two", "one"]);
      const now = document.getSelection()!;
      const expected = chosen === "end" ? [text("title"), 2, text("title"), 7] : chosen === "start" ? [text("title"), 1, text("title"), 6] : [from, 2, end, 6];
      expect([now.anchorNode, now.anchorOffset, now.focusNode, now.focusOffset]).toEqual(expected);
      expect(set).toHaveBeenCalledTimes(where === "outside" ? 0 : 1);
    } finally {
      set.mockRestore();
    }
  });
});

describe("OuroScreen hands on focus and cleans up", () => {
  it("leaves focus to the app when the whole screen goes", async () => {
    const draw = (there: boolean) => <><button data-test-harness>Outside</button>{there && <OuroScreen {...props(node("root", "Stack", {}, [button()]))} />}</>;
    const { host, root } = await mount(draw(true));
    find(host, "[data-ouro-screen-node]").focus();
    await act(async () => root.render(draw(false)));
    expect(document.activeElement).toBe(document.body);
  });

  it("never makes the page's body focusable, when a part draws straight into it and nothing is left", async () => {
    const Loose = ({ children }: OuroScreenPartProps) => createPortal(children, document.body);
    const draw = (there: boolean) => <OuroScreen {...partProps(part("panel", "App.Panel", there ? [node("card", "Card", {}, [button()])] : []))} components={{ ...partComponents, "App.Panel": Loose }} />;
    const { root } = await mount(draw(true));
    find(document.body, '[data-ouro-screen-node="delete"]').focus({ preventScroll: true });
    await act(async () => root.render(draw(false)));
    expect(document.body.hasAttribute("tabindex")).toBe(false);
  });

  it("focuses the screen without scrolling to it", async () => {
    const draw = (there: boolean) => <div data-around style={{ height: 80, overflow: "auto" }}><div style={{ height: 900 }} /><OuroScreen {...props(node("root", "Stack", {}, [node("text", "Text", { text: "Text" }), ...(there ? [button()] : [])]))} /></div>;
    const { host, root } = await mount(draw(true));
    find(host, "button").focus({ preventScroll: true });
    await act(async () => root.render(draw(false)));
    await frame();
    expect(document.activeElement).toBe(find(host, '[data-ouro="ouro-screen"]'));
    expect(find(host, "[data-around]").scrollTop).toBe(0);
  });

  it("does not give focus to a button that left with it once its id comes back later", async () => {
    const draw = (there: boolean) => <OuroScreen {...props(node("root", "Stack", {}, there ? [button()] : []))} />;
    const { host, root } = await mount(draw(true));
    find(host, "button").focus();
    await act(async () => root.render(draw(false)));
    (document.activeElement as HTMLElement).blur();
    await act(async () => root.render(draw(true)));
    expect(host.querySelector("button")).not.toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("stops watching and releases moved parents once the screen has gone", async () => {
    const disconnected = vi.spyOn(MutationObserver.prototype, "disconnect");
    try {
      const { host, root } = await mount(<OuroScreen {...partProps(noteIn("left", "App.Panel"))} />);
      const parent = find(host, '[data-panel="left"]');
      expect(Object.hasOwn(parent, "appendChild")).toBe(true);
      disconnected.mockClear();
      await act(async () => root.render(null));
      expect(disconnected).toHaveBeenCalledOnce();
      expect(Object.hasOwn(parent, "appendChild")).toBe(false);
      expect(Object.hasOwn(parent, "insertBefore")).toBe(false);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("leaves a part's own HTML to the browser where the server has a document", () => {
    const html = renderToString(<OuroScreen {...partProps(noteIn("left"))} />);
    expect(html).toContain("data-ouro-screen-slot");
    expect(html).not.toContain("<input");
  });

  it.each(["nothing", "the list"] as const)("carries over only what a person changed in the server's HTML, with %s focused", async (focused) => {
    const changed = vi.fn();
    function Form({ late }: { late: boolean }) {
      const name = useId();
      const on = (what: string) => () => changed(what);
      const options = (values: string[]) => values.map((value) => <option key={value}>{value}</option>);
      return <form>
        <div style={{ height: 3000 }} />
        <select data-test-harness aria-label="Untouched list" defaultValue={late ? "m" : "s"} onChange={on("untouched list")}>{options(["s", "m"])}</select>
        <a data-test-harness href="#there">Link</a>
        <div data-test-harness tabIndex={0} role="group" aria-label="Group" />
        <button data-test-harness type="button" value="one">Press</button>
        <input data-test-harness type="file" aria-label="File" onChange={on("file")} />
        <input data-test-harness type="checkbox" aria-label="Untouched box" defaultChecked={!late} onChange={on("untouched box")} />
        <input data-test-harness type="checkbox" aria-label="Same box" defaultChecked={late} onChange={on("same box")} />
        <select data-test-harness aria-label="Same list" defaultValue={late ? "m" : "s"} onChange={on("same list")}>{options(["s", "m"])}</select>
        <select data-test-harness multiple aria-label="Shorter list" defaultValue={["mon"]} onChange={on("shorter list")}>{options(late ? ["mon", "tue"] : ["mon", "tue", "wed"])}</select>
        <input data-test-harness aria-label="Untouched text" defaultValue={late ? "New" : "Old"} onChange={on("untouched text")} />
        {[...(late ? ["a"] : []), "b", "c"].map((value) => <input data-test-harness key={value} type="radio" name={name} aria-label="Pick" value={value} onChange={on(`pick ${value}`)} />)}
        <input data-test-harness aria-label="Text" defaultValue="" onChange={on("text")} />
      </form>;
    }
    const failed = vi.fn();
    const screen = <OuroScreen {...partProps(noteIn("left"))} components={{ ...partComponents, "App.Note": () => <Form late /> }} />;
    const host = serverHtml(screen, <Form late={false} />);
    const control = <E extends HTMLElement = HTMLInputElement>(label: string) => find<E>(host, `[aria-label="${label}"]`);
    const files = new DataTransfer();
    files.items.add(new File(["words"], "note.txt"));
    control("File").files = files.files;
    control("Same box").checked = true;
    control<HTMLSelectElement>("Same list").value = "m";
    for (const option of control<HTMLSelectElement>("Shorter list").options) option.selected = option.value !== "mon";
    find<HTMLInputElement>(host, '[value="c"]').checked = true;
    control("Text").value = "Ada";
    if (focused === "the list") control("Untouched list").focus({ preventScroll: true });
    else (document.activeElement as HTMLElement).blur();
    let root!: Root;
    await act(async () => { root = hydrateRoot(host, screen, { onRecoverableError: failed }); });
    roots.push(root);
    await expect.poll(() => control("Text").value).toBe("Ada");
    expect(changed.mock.calls.flat()).toEqual(["pick c", "text"]);
    expect(find<HTMLInputElement>(host, '[value="c"]').checked).toBe(true);
    expect([control("Untouched box").checked, control("Same box").checked]).toEqual([false, true]);
    expect([control("Untouched list").value, control("Same list").value, control("Shorter list").value, control("Untouched text").value]).toEqual(["m", "m", "mon", "New"]);
    expect(document.activeElement).toBe(focused === "nothing" ? document.body : control("Untouched list"));
    expect(document.scrollingElement!.scrollTop).toBe(0);
    expect(failed).not.toHaveBeenCalled();
  });
});

describe("OuroScreen checks events against what is in use now", () => {
  const spinning = (events: string[]) => screenCatalog({ "App.Wheel": { description: "A wheel.", namedBy: "label", props: { label: { description: "Name.", required: true, type: { kind: "string" } } }, events: Object.fromEntries(events.map((name) => [name, { description: "Spin." }])) } });

  it("refuses an event that a new catalog no longer declares", async () => {
    const tree = node("root", "Stack", {}, [node("wheel", "App.Wheel", { label: "Wheel" }), button()]);
    const events = vi.fn<OuroScreenProps["onEvent"]>(() => tree);
    const components = { "App.Wheel": ({ emit }: OuroScreenPartProps) => <button data-test-harness data-spin onClick={() => emit("spin")}>Spin</button> };
    const draw = (names: string[]) => <OuroScreen {...props(tree, events)} catalog={spinning(names)} components={components} />;
    const { host, root } = await mount(draw(["spin"]));
    const press = () => act(async () => { find(host, "[data-spin]").click(); find(host, "[data-ouro-screen-node]").click(); });
    await press();
    await expect.poll(() => events.mock.calls.map(([event]) => event.id)).toEqual(["wheel", "delete"]);
    await act(async () => root.render(draw(["stop"])));
    await press();
    await expect.poll(() => events.mock.calls.map(([event]) => event.id)).toEqual(["wheel", "delete", "delete"]);
  });

  it("tells the app of an event it refused, and only of that one", async () => {
    const tree = node("root", "Stack", {}, [node("wheel", "App.Wheel", { label: "Wheel" }), button()]);
    const [events, refused] = [vi.fn<OuroScreenProps["onEvent"]>(() => tree), vi.fn()];
    const components = { "App.Wheel": ({ emit }: OuroScreenPartProps) => <button data-test-harness data-spin onClick={() => emit("spin")}>Spin</button> };
    const { host } = await mount(<OuroScreen {...props(tree, events)} catalog={spinning(["stop"])} components={components} onRefused={refused} />);
    await act(async () => { find(host, "[data-spin]").click(); find(host, "[data-ouro-screen-node]").click(); });
    await expect.poll(() => events.mock.calls.map(([event]) => event.id)).toEqual(["delete"]);
    expect(refused.mock.calls).toEqual([[{ id: "wheel", event: "spin" }]]);
  });

  it("sends what is typed when the app asks, before the pause is over", async () => {
    const tree = node("root", "Stack", {}, [node("email", "Screen.TextField", { label: "Email" })]);
    const events = vi.fn<OuroScreenProps["onEvent"]>(() => tree);
    const actions = createRef<OuroScreenActions>();
    const { host } = await mount(<OuroScreen {...props(tree, events)} actionsRef={actions} />);
    await userEvent.fill(find(host, "input"), "ana");
    await act(async () => actions.current!.sendTyped());
    expect(events.mock.calls.map(([event]) => event)).toEqual([{ id: "email", event: "change", value: { text: "ana", edit: 1 } }]);
  });

  it("has every node's id in the page, so an app can find the one it means", async () => {
    const all = [
      node("card", "Card", {}, [node("heading", "Heading", { text: "Title" })]), node("row", "Stack", { direction: "horizontal" }, [button()]),
      node("text", "Text", { text: "Words" }), node("image", "Image", { url: "data:,", description: "Lemon" }), node("badge", "Badge", { text: "New" }),
      node("list", "List", { items: ["One"] }), node("steps", "List", { items: ["One"], ordered: true }), node("details", "DescriptionList", { items: [{ term: "Time", detail: "Noon" }] }),
      node("line", "Separator"), node("alert", "Alert", { title: "Saved" }), node("wheel", "App.Wheel", { label: "Wheel" }),
      node("maya", "Screen.Item", { title: "Maya", pressable: true }), node("leo", "Screen.Item", { title: "Leo" }),
      node("email", "Screen.TextField", { label: "Email" }), node("code", "Screen.OtpField", { label: "Code" }), node("fire", "Screen.Reaction", { label: "Fire", emoji: "🔥" }),
    ];
    const { host } = await mount(<OuroScreen {...props(node("root", "Screen.Page", { title: "All" }, all))} catalog={spinning([])} components={{ "App.Wheel": () => <span>Wheel</span> }} />);
    expect([...host.querySelectorAll("[data-ouro-screen-id]")].map((element) => element.getAttribute("data-ouro-screen-id")).sort())
      .toEqual(["root", "delete", "heading", ...all.map(({ id }) => id)].sort());
  });

  it("draws a good tree after a first one with problems", async () => {
    const report = vi.fn();
    const { host, root } = await mount(<OuroScreen {...props(button({ unexpected: true }))} onProblems={report} />);
    expect(host.textContent).toBe("");
    expect(report).toHaveBeenCalledOnce();
    await act(async () => root.render(<OuroScreen {...props(button())} onProblems={report} />));
    expect(host.textContent).toContain("Delete 3 photos");
    expect(report).toHaveBeenCalledOnce();
  });

  it("draws an answer with new components while the published tree has problems", async () => {
    const wheel = spinning(["spin"]);
    const answer = node("wheel", "App.Wheel", { label: "Wheel" });
    const draw = (tree: ComposedNode, words: string) => <OuroScreen {...props(tree, () => answer)} catalog={wheel} components={{ "App.Wheel": () => <span>{words}</span> }} />;
    const { host, root } = await mount(draw(button(), "Old wheel"));
    await act(async () => find(host, "button").click());
    await expect.poll(() => host.textContent).toBe("Old wheel");
    const broken = button({ unexpected: true });
    await act(async () => root.render(draw(broken, "Old wheel")));
    await act(async () => root.render(draw(broken, "New wheel")));
    expect(host.textContent).toBe("New wheel");
  });

  it("keeps the tree published while the handler ran when the handler returns one from before", async () => {
    let finish!: (tree: ComposedNode) => void;
    const events = vi.fn<OuroScreenProps["onEvent"]>(() => new Promise<ComposedNode>((resolve) => { finish = resolve; }));
    const [first, second, third] = ["First", "Second", "Third"].map((label) => button({ label })) as [ComposedNode, ComposedNode, ComposedNode];
    const { host, root } = await mount(<OuroScreen {...props(first, events)} />);
    await act(async () => root.render(<OuroScreen {...props(second, events)} />));
    await act(async () => find(host, "button").click());
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => root.render(<OuroScreen {...props(third, events)} />));
    await act(async () => finish(first));
    await act(async () => find(host, "button").click());
    await expect.poll(() => events.mock.calls.length).toBe(2);
    expect(host.textContent).toContain("Third");
  });

  it("sends a waiting press on something exact when only what is around it changed, and one that isn't exact when it changed and came back", async () => {
    const tree = (away: boolean) => node("root", "Stack", {}, [
      node("first", "Screen.Button", { label: "Update" }),
      node("text", "Text", { text: away ? "Later" : "Now" }),
      button({ exact: true }),
      node("plain", "Screen.Button", { label: "Plain", disabled: away }),
    ]);
    let finish!: (tree: ComposedNode) => void;
    const events = vi.fn<OuroScreenProps["onEvent"]>()
      .mockImplementationOnce(() => new Promise<ComposedNode>((resolve) => { finish = resolve; }))
      .mockImplementation(() => tree(false));
    const { host, root } = await mount(<OuroScreen {...props(tree(false), events)} />);
    const press = (id: string) => find(host, `[data-ouro-screen-node="${id}"]`).click();
    await act(async () => { press("first"); press("delete"); press("plain"); });
    await expect.poll(() => events.mock.calls.length).toBe(1);
    await act(async () => root.render(<OuroScreen {...props(tree(true), events)} />));
    await act(async () => root.render(<OuroScreen {...props(tree(false), events)} />));
    await act(async () => finish(tree(false)));
    await expect.poll(() => events.mock.calls.map(([event]) => event.id)).toEqual(["first", "delete", "plain"]);
  });
});

describe("OuroScreen's text field", () => {
  const field = (props: ComposedNode["props"] = {}, id = "to") => node(id, "Screen.TextField", { label: "Email or phone", ...props });
  const send = node("send", "Screen.Button", { label: "Send code" });
  const form = (props: ComposedNode["props"] = {}) => node("root", "Stack", {}, [field(props), send]);
  const inputIn = (host: HTMLElement) => host.querySelector("input")!;
  const said = (onEvent: { mock: { calls: ScreenEventMessage[][] } }) => onEvent.mock.calls.map(([event]) => event!.event === "change" ? event!.value : event!.event);
  const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 0)); });
  const pause = () => act(async () => { await new Promise((done) => setTimeout(done, 600)); });
  /** Sets the text the way a browser does for each key, without its keyboard. */
  const typeInto = (input: HTMLInputElement, text: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });

  it("draws the field with its words, state and kind of text", async () => {
    const { host } = await mount(<OuroScreen {...props(form({ text: "sam@", type: "email", description: "We send a code.", error: "That isn't an address.", placeholder: "you@example.com", required: true, size: "lg" }))} />);
    const input = inputIn(host);
    expect(input.value).toBe("sam@");
    expect([input.type, input.placeholder, input.required, input.getAttribute("aria-invalid")]).toEqual(["email", "you@example.com", true, "true"]);
    expect(input.labels![0]!.textContent).toContain("Email or phone");
    expect(host.textContent).toContain("We send a code.");
    expect(host.textContent).toContain("That isn't an address.");
  });

  it("tells the app what was typed after a pause, once, with a number that counts on from the tree's", async () => {
    let tree = form({ text: "sam", edit: "4" });
    const onEvent = vi.fn((event: ScreenEventMessage) => (tree = form({ text: event.value!.text as string, edit: String(event.value!.edit) })));
    const { host } = await mount(<OuroScreen {...props(tree, onEvent)} />);
    await typeInto(inputIn(host), "sam@");
    await typeInto(inputIn(host), "sam@e");
    await settle();
    expect(onEvent).not.toHaveBeenCalled();
    await pause();
    expect(said(onEvent)).toEqual([{ text: "sam@e", edit: 6 }]);
    await pause();
    expect(onEvent).toHaveBeenCalledOnce();
  });

  it("loses nothing typed while slow answers to older typing arrive", async () => {
    const tree = form();
    const answers: (() => void)[] = [];
    const onEvent = vi.fn((event: ScreenEventMessage) => new Promise<ComposedNode>((done) => answers.push(() => done(form({ text: String(event.value!.text).toUpperCase(), edit: String(event.value!.edit) })))));
    const { host } = await mount(<OuroScreen {...props(tree, onEvent)} />);
    await typeInto(inputIn(host), "sa");
    await pause();
    await typeInto(inputIn(host), "sam");
    await act(async () => answers[0]!());
    expect(inputIn(host).value).toBe("sam");
    await pause();
    await act(async () => answers[1]!());
    // An answer to the newest typing is the app's to change.
    expect(inputIn(host).value).toBe("SAM");
    expect(said(onEvent)).toEqual([{ text: "sa", edit: 1 }, { text: "sam", edit: 2 }]);
  });

  it("sends what was typed before a press and before Return, and again until the tree has it", async () => {
    const tree = form();
    let latest = tree;
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => latest);
    const { host, root } = await mount(<OuroScreen {...props(tree, onEvent)} />);
    await typeInto(inputIn(host), "sam");
    await userEvent.click(host.querySelector<HTMLElement>("[data-ouro-screen-node=send]")!);
    await settle();
    expect(said(onEvent)).toEqual([{ text: "sam", edit: 1 }, "press"]);
    await act(async () => { inputIn(host).focus(); });
    await userEvent.keyboard("{Enter}");
    await settle();
    expect(said(onEvent).slice(2)).toEqual([{ text: "sam", edit: 1 }, "submit"]);
    latest = form({ text: "sam", edit: "1" });
    await act(async () => root.render(<OuroScreen {...props(latest, onEvent)} />));
    await userEvent.keyboard("{Enter}");
    await settle();
    expect(said(onEvent).slice(4)).toEqual(["submit"]);
  });

  it("leaves a form around the screen alone when Return is pressed, and sends one submit while it is held", async () => {
    const submitted = vi.fn((event: Event) => event.preventDefault());
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => form());
    const { host } = await mount(<form><OuroScreen {...props(form(), onEvent)} /></form>);
    host.addEventListener("submit", submitted);
    const press = (init: KeyboardEventInit) => act(async () => { inputIn(host).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init })); });
    await press({});
    await press({ repeat: true });
    await press({ isComposing: true });
    await press({ keyCode: 229 });
    await press({ key: "a" });
    await act(async () => { inputIn(host).focus(); });
    await userEvent.keyboard("{Enter}");
    expect(submitted).not.toHaveBeenCalled();
    expect(said(onEvent)).toEqual(["submit", "submit"]);
  });

  it("sends the last words once when the tree drops the field before they went", async () => {
    const without = node("root", "Stack", {}, [send]);
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => without);
    const { host, root } = await mount(<OuroScreen {...props(form(), onEvent)} />);
    await typeInto(inputIn(host), "sam");
    await act(async () => root.render(<OuroScreen {...props(without, onEvent)} />));
    expect(host.querySelector("input")).toBeNull();
    await pause();
    expect(said(onEvent)).toEqual([{ text: "sam", edit: 1 }]);
  });

  it("sends the last words when the whole screen goes, and nothing when none were typed", async () => {
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => form());
    const first = await mount(<OuroScreen {...props(form(), onEvent)} />);
    await typeInto(inputIn(first.host), "sam");
    await act(async () => first.root.render(null));
    await settle();
    expect(said(onEvent)).toEqual([{ text: "sam", edit: 1 }]);
    const second = await mount(<OuroScreen {...props(form({ text: "sam", edit: "3" }), onEvent)} />);
    await act(async () => second.root.render(null));
    await settle();
    expect(onEvent).toHaveBeenCalledOnce();
  });

  it.each(["changed", "went"])("sends what was typed inside something exact that %s while the words waited their turn", async (how) => {
    let answer!: (tree: ComposedNode) => void;
    const first = new Promise<ComposedNode>((done) => { answer = done; });
    const exact = (label: string) => node("root", "Stack", {}, [node("box", "App.Exact", { label }, [field()]), send]);
    const exactCatalog = screenCatalog({ "App.Exact": { description: "A box.", namedBy: "label", exact: true, props: { label: { description: "Its name.", required: true, type: { kind: "string" } }, children: { description: "What it holds.", type: { kind: "children" } } } } });
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => exact("Two")).mockReturnValueOnce(first);
    const screen = (tree: ComposedNode) => <OuroScreen {...props(tree, onEvent)} catalog={exactCatalog} components={{ "App.Exact": ({ children }) => <div>{children}</div> }} />;
    const { host, root } = await mount(screen(exact("One")));
    await userEvent.click(host.querySelector<HTMLElement>("[data-ouro-screen-node=send]")!);
    await typeInto(inputIn(host), "sam");
    await pause();
    const next = how === "changed" ? exact("Two") : node("root", "Stack", {}, [send]);
    onEvent.mockReturnValue(next);
    await act(async () => root.render(screen(next)));
    await act(async () => answer(next));
    await settle();
    expect(said(onEvent)).toEqual(["press", { text: "sam", edit: 1 }]);
  });

  it("says nothing twice when a slow press answers with a screen that has no field", async () => {
    const sent = node("root", "Text", { text: "Check your messages" });
    let answer!: (tree: ComposedNode) => void;
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>((event) => event.event === "change" ? form({ text: "sam", edit: "1" }) : new Promise<ComposedNode>((done) => { answer = done; }));
    const { host } = await mount(<OuroScreen {...props(form(), onEvent)} />);
    await typeInto(inputIn(host), "sam");
    const press = () => act(async () => host.querySelector<HTMLElement>("[data-ouro-screen-node=send]")!.click());
    await press();
    await settle();
    await press();
    await act(async () => answer(sent));
    await settle();
    expect(host.textContent).toContain("Check your messages");
    expect(said(onEvent)).toEqual([{ text: "sam", edit: 1 }, "press"]);
  });

  it("lets a field's id move on to another part and back", async () => {
    const title = (part: ComposedNode) => node("root", "Stack", {}, [part, send]);
    const button = title(node("to", "Screen.Button", { label: "Rename" }));
    const words = title(node("to", "Text", { text: "sam" }));
    let latest = title(field({ type: "text" }));
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => latest);
    const { host, root } = await mount(<OuroScreen {...props(latest, onEvent)} />);
    const show = (tree: ComposedNode) => { latest = tree; return act(async () => root.render(<OuroScreen {...props(tree, onEvent)} />)); };
    await act(async () => inputIn(host).focus());
    await typeInto(inputIn(host), "sam");
    await show(button);
    await settle();
    expect(said(onEvent)).toEqual([{ text: "sam", edit: 1 }]);
    expect(document.activeElement).toBe(host.querySelector("[data-ouro-screen-node=to]"));
    await show(title(field({ text: "Maya" })));
    expect(inputIn(host).value).toBe("Maya");
    expect(document.activeElement).toBe(inputIn(host));
    // The button had no caret to hand on.
    expect(inputIn(host).selectionStart).toBe(4);
    await show(title(field({ text: "Maya", disabled: true })));
    await act(async () => { await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); });
    await show(title(field({ text: "Maya" })));
    expect(document.activeElement).toBe(inputIn(host));
    await typeInto(inputIn(host), "Maya B");
    await show(words);
    await settle();
    expect(said(onEvent).slice(1)).toEqual([{ text: "Maya B", edit: 1 }]);
  });

  it("sends the last words when the screen goes as an answer waits to be drawn", async () => {
    const start = form();
    const working = form({ description: "Working" });
    let answer!: (tree: ComposedNode) => void;
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => working)
      .mockReturnValueOnce(working)
      .mockImplementationOnce(() => new Promise<ComposedNode>((done) => { answer = done; }));
    const { host, root } = await mount(<OuroScreen {...props(start, onEvent)} />);
    const press = () => act(async () => host.querySelector<HTMLElement>("[data-ouro-screen-node=send]")!.click());
    await press();
    await settle();
    await press();
    await typeInto(inputIn(host), "sam");
    await act(async () => {
      answer(working);
      // Until the handler's answer has been looked at, with nothing drawn yet.
      for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
      root.render(null);
    });
    await settle();
    expect(said(onEvent)).toEqual(["press", "press", { text: "sam", edit: 1 }]);
  });

  it("sends the words when the page is hidden", async () => {
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => form({ text: "sam", edit: "1" }));
    const { host } = await mount(<OuroScreen {...props(form(), onEvent)} />);
    await typeInto(inputIn(host), "sam");
    const visibility = vi.spyOn(document, "visibilityState", "get");
    try {
      visibility.mockReturnValue("visible");
      await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
      expect(onEvent).not.toHaveBeenCalled();
      visibility.mockReturnValue("hidden");
      await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
      expect(said(onEvent)).toEqual([{ text: "sam", edit: 1 }]);
    } finally {
      visibility.mockRestore();
    }
  });

  it("keeps a half-composed word whole while a tree arrives, and looks at that tree when the word is finished", async () => {
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => form({ text: "x", edit: "0" }));
    const { host, root } = await mount(<OuroScreen {...props(form(), onEvent)} />);
    const compose = (kind: string) => act(async () => { inputIn(host).dispatchEvent(new CompositionEvent(kind, { bubbles: true })); });
    await compose("compositionstart");
    await act(async () => root.render(<OuroScreen {...props(form({ text: "draft" }), onEvent)} />));
    expect(inputIn(host).value).toBe("");
    // Nothing was composed after all.
    await compose("compositionend");
    expect(inputIn(host).value).toBe("draft");
    await compose("compositionstart");
    await typeInto(inputIn(host), "に");
    await pause();
    expect(onEvent).not.toHaveBeenCalled();
    await typeInto(inputIn(host), "日本");
    await compose("compositionend");
    expect(inputIn(host).value).toBe("日本");
    await pause();
    expect(said(onEvent)).toEqual([{ text: "日本", edit: 2 }]);
  });

  it("keeps a word the browser finishes before it says what the word became, as Firefox does", async () => {
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => form());
    const { host } = await mount(<OuroScreen {...props(form(), onEvent)} />);
    const input = inputIn(host);
    await act(async () => { input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })); });
    await typeInto(input, "´");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "é");
      input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    });
    await act(async () => { input.dispatchEvent(new InputEvent("input", { bubbles: true })); });
    expect(input.value).toBe("é");
    await pause();
    expect(onEvent.mock.calls.map(([{ value }]) => value!.text)).toEqual(["é"]);
  });

  it("finishes a half-composed word before a press that didn't move focus", async () => {
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => form());
    const { host } = await mount(<OuroScreen {...props(form(), onEvent)} />);
    const input = inputIn(host);
    await act(async () => { input.focus(); input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })); });
    await typeInto(input, "にほ");
    // A browser puts in the word's last characters as the field loses focus.
    input.addEventListener("blur", () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "日本");
      input.dispatchEvent(new InputEvent("input", { bubbles: true }));
      input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    }, { once: true });
    host.style.paddingBottom = "3000px";
    window.scrollTo(0, 1500);
    await act(async () => host.querySelector<HTMLElement>("[data-ouro-screen-node=send]")!.click());
    await settle();
    expect(said(onEvent)).toEqual([{ text: "日本", edit: 2 }, "press"]);
    expect(document.activeElement).toBe(input);
    expect(window.scrollY).toBe(1500);
    // Typing goes on as usual.
    await typeInto(input, "日本語");
    await pause();
    expect(said(onEvent).at(-1)).toEqual({ text: "日本語", edit: 3 });
  });

  it("sends a half-composed word after a pause when the tree moved the field, which ended it", async () => {
    const moved = node("root", "Stack", {}, [node("card", "Card", {}, [field()]), send]);
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => moved);
    const { host, root } = await mount(<OuroScreen {...props(form(), onEvent)} />);
    await act(async () => { inputIn(host).dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })); });
    await typeInto(inputIn(host), "日本");
    await act(async () => root.render(<OuroScreen {...props(moved, onEvent)} />));
    await pause();
    expect(inputIn(host).value).toBe("日本");
    expect(said(onEvent)).toEqual([{ text: "日本", edit: 1 }]);
  });

  it("keeps the text, focus and caret when the tree moves the field", async () => {
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => moved);
    const moved = node("root", "Stack", {}, [node("card", "Card", {}, [field()]), send]);
    const { host, root } = await mount(<OuroScreen {...props(form(), onEvent)} />);
    const before = inputIn(host);
    await act(async () => before.focus());
    await typeInto(before, "maya");
    before.setSelectionRange(1, 2);
    await act(async () => root.render(<OuroScreen {...props(moved, onEvent)} />));
    const after = inputIn(host);
    expect(after).not.toBe(before);
    expect([after.value, document.activeElement, after.selectionStart, after.selectionEnd]).toEqual(["maya", after, 1, 2]);
    await pause();
    expect(said(onEvent)).toEqual([{ text: "maya", edit: 1 }]);
  });

  it("gives focus back to a field the app disabled while it checked it", async () => {
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => form());
    const { host, root } = await mount(<OuroScreen {...props(form(), onEvent)} />);
    await act(async () => inputIn(host).focus());
    await act(async () => root.render(<OuroScreen {...props(form({ disabled: true }), onEvent)} />));
    expect(inputIn(host).disabled).toBe(true);
    await act(async () => { await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); });
    await act(async () => root.render(<OuroScreen {...props(form({ error: "Try again." }), onEvent)} />));
    expect(document.activeElement).toBe(inputIn(host));
    await act(async () => inputIn(host).blur());
    await act(async () => root.render(<OuroScreen {...props(form(), onEvent)} />));
    expect(document.activeElement).toBe(document.body);
  });

  it("empties with its Clear button as an edit of its own", async () => {
    const onEvent = vi.fn((event: ScreenEventMessage) => form({ clearable: true, text: event.value!.text as string, edit: String(event.value!.edit) }));
    const { host } = await mount(<OuroScreen {...props(form({ clearable: true, text: "sam", edit: "2" }), onEvent)} />);
    await userEvent.click(page.elementLocator(host).getByRole("button", { name: "Clear" }));
    await pause();
    expect(inputIn(host).value).toBe("");
    expect(said(onEvent)).toEqual([{ text: "", edit: 3 }]);
  });

  it("hides its label, marks itself required and offers to clear only when the tree says so", async () => {
    const look = (host: HTMLElement) => {
      const input = inputIn(host);
      return [[...host.querySelectorAll(".sr-only")].some((hidden) => hidden.textContent.startsWith("Email or phone")), input.required, !!host.querySelector("[data-slot=text-field-clear-label]")];
    };
    const plain = await mount(<OuroScreen {...props(form({ text: "sam" }))} />);
    expect(look(plain.host)).toEqual([false, false, false]);
    const told = await mount(<OuroScreen {...props(form({ text: "sam", hideLabel: true, required: true, clearable: true }))} />);
    expect(look(told.host)).toEqual([true, true, true]);
  });

  it("waits for typing to rest since the last key", async () => {
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => form());
    const { host } = await mount(<OuroScreen {...props(form(), onEvent)} />);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const wait = (time: number) => act(async () => { vi.advanceTimersByTime(time); });
      await typeInto(inputIn(host), "sa");
      await wait(300);
      await typeInto(inputIn(host), "sam");
      await wait(300);
      expect(onEvent).not.toHaveBeenCalled();
      await wait(100);
      expect(said(onEvent)).toEqual([{ text: "sam", edit: 2 }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says nothing for a field nobody typed in here, though it was typed in elsewhere", async () => {
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => form({ text: "sam", edit: "1" }));
    const { host, root } = await mount(<OuroScreen {...props(form(), onEvent)} />);
    await act(async () => root.render(<OuroScreen {...props(form({ text: "sam", edit: "1" }), onEvent)} />));
    await userEvent.click(host.querySelector<HTMLElement>("[data-ouro-screen-node=send]")!);
    expect(said(onEvent)).toEqual(["press"]);
  });

  it("says typing a press sent, and a word composed and dropped, no second time", async () => {
    // An app that never takes the text, so nothing but the screen keeps it from being said again.
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => form());
    const { host } = await mount(<OuroScreen {...props(form(), onEvent)} />);
    await typeInto(inputIn(host), "sam");
    const button = host.querySelector<HTMLElement>("[data-ouro-screen-node=send]")!;
    button.focus();
    await userEvent.keyboard("{Enter}");
    // Only a half-composed word needs its field focused again.
    expect(document.activeElement).toBe(button);
    await pause();
    expect(said(onEvent)).toEqual([{ text: "sam", edit: 1 }, "press"]);
    for (const kind of ["compositionstart", "compositionend"]) await act(async () => { inputIn(host).dispatchEvent(new CompositionEvent(kind, { bubbles: true })); });
    await pause();
    expect(onEvent).toHaveBeenCalledTimes(2);
  });

  it("keeps words the app has heard out of a field that comes back empty", async () => {
    const without = node("root", "Stack", {}, [send]);
    let answer!: (tree: ComposedNode) => void;
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>((event) => event.event === "change" ? form({ text: "sam", edit: "1" }) : new Promise<ComposedNode>((done) => { answer = done; }));
    const { host, root } = await mount(<OuroScreen {...props(form(), onEvent)} />);
    await typeInto(inputIn(host), "sam");
    await act(async () => host.querySelector<HTMLElement>("[data-ouro-screen-node=send]")!.click());
    await settle();
    const again = form({ description: "We send a code." });
    await act(async () => root.render(<OuroScreen {...props(without, onEvent)} />));
    await act(async () => root.render(<OuroScreen {...props(again, onEvent)} />));
    await act(async () => answer(again));
    await settle();
    expect(inputIn(host).value).toBe("");
    expect(said(onEvent)).toEqual([{ text: "sam", edit: 1 }, "press"]);
  });

  it("keeps two fields' words apart", async () => {
    const two = node("root", "Stack", {}, [field({ label: "Name" }, "name"), field({ label: "Handle" }, "handle"), send]);
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => two);
    const { host } = await mount(<OuroScreen {...props(two, onEvent)} />);
    const [name, handle] = [...host.querySelectorAll("input")] as [HTMLInputElement, HTMLInputElement];
    await typeInto(name, "Sam");
    await typeInto(handle, "sam_b");
    expect([name.value, handle.value]).toEqual(["Sam", "sam_b"]);
    await pause();
    expect(onEvent.mock.calls.map(([{ id, value }]) => [id, value])).toEqual([["name", { text: "Sam", edit: 1 }], ["handle", { text: "sam_b", edit: 1 }]]);
  });

  it("keeps the app's own correction when the app starts again without it", async () => {
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => form({ text: "SAM", edit: "1" }));
    const { host, root } = await mount(<OuroScreen {...props(form(), onEvent)} />);
    await typeInto(inputIn(host), "sam");
    await pause();
    expect(inputIn(host).value).toBe("SAM");
    await act(async () => root.render(<OuroScreen {...props(form({ description: "Started again." }), onEvent)} />));
    expect(inputIn(host).value).toBe("SAM");
    await act(async () => host.querySelector<HTMLElement>("[data-ouro-screen-node=send]")!.click());
    await settle();
    expect(said(onEvent).slice(1)).toEqual([{ text: "SAM", edit: 1 }, "press"]);
  });

  it("takes no focus nobody gave it, and doesn't scroll to take back its own", async () => {
    const { host, root } = await mount(<OuroScreen {...props(form())} />);
    const show = (more: ComposedNode["props"]) => act(async () => root.render(<OuroScreen {...props(form(more))} />));
    await show({ description: "We send a code." });
    expect(document.activeElement).toBe(document.body);
    await act(async () => inputIn(host).focus());
    host.style.paddingBottom = "3000px";
    window.scrollTo(0, 1500);
    await show({ disabled: true });
    await act(async () => { await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); });
    await show({});
    expect(document.activeElement).toBe(inputIn(host));
    expect(window.scrollY).toBe(1500);
  });

  it("leaves the caret at the end when an email field moves and becomes a plain one", async () => {
    const { host, root } = await mount(<OuroScreen {...props(form({ type: "email", text: "sam" }))} />);
    await act(async () => inputIn(host).focus());
    await act(async () => root.render(<OuroScreen {...props(node("root", "Stack", {}, [node("card", "Card", {}, [field({ type: "text", text: "sam" })]), send]))} />));
    expect([document.activeElement, inputIn(host).selectionStart]).toEqual([inputIn(host), 3]);
  });

  it("says nothing of a server's page nobody typed in", async () => {
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => form({ text: "sam" }));
    const tree = form({ text: "sam" });
    const host = document.createElement("div");
    host.innerHTML = renderToString(<OuroScreen {...props(tree, onEvent)} />);
    document.body.append(host);
    hosts.push(host);
    await act(async () => { roots.push(hydrateRoot(host, <OuroScreen {...props(tree, onEvent)} />)); });
    await pause();
    expect(onEvent).not.toHaveBeenCalled();
  });

  it("keeps what was typed in the server's page before it started", async () => {
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => form());
    const host = document.createElement("div");
    host.innerHTML = renderToString(<OuroScreen {...props(form(), onEvent)} />);
    document.body.append(host);
    hosts.push(host);
    inputIn(host).value = "sam";
    await act(async () => { roots.push(hydrateRoot(host, <OuroScreen {...props(form(), onEvent)} />)); });
    expect(inputIn(host).value).toBe("sam");
    await pause();
    expect(said(onEvent)).toEqual([{ text: "sam", edit: 1 }]);
  });
});

describe("OuroScreen's code field", () => {
  const field = (props: ComposedNode["props"] = {}) => node("code", "Screen.OtpField", { label: "Six-digit code", ...props });
  const form = (props: ComposedNode["props"] = {}) => node("root", "Stack", {}, [field(props)]);
  const boxes = (host: HTMLElement) => [...host.querySelectorAll<HTMLInputElement>("[data-ouro-otp-slot]")];
  const codeOf = (host: HTMLElement) => boxes(host).map((box) => box.value).join("");
  const said = (onEvent: { mock: { calls: ScreenEventMessage[][] } }) => onEvent.mock.calls.map(([event]) => event!.value);
  const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 0)); });
  const pause = () => act(async () => { await new Promise((done) => setTimeout(done, 600)); });

  it("draws the field with its digits, state and words", async () => {
    const { host } = await mount(<OuroScreen {...props(form({ "@label": "Six-digit code for Maya", text: "123", description: "We texted it.", error: "That code has expired.", required: true, disabled: true }))} />);
    expect(codeOf(host)).toBe("123");
    expect(boxes(host)).toHaveLength(6);
    expect(boxes(host).every((box) => box.disabled && box.required && box.getAttribute("aria-invalid") === "true")).toBe(true);
    expect(host.querySelector("[data-ouro-screen-node=code]")!.matches('[role=group][aria-label="Six-digit code for Maya"]')).toBe(true);
    for (const words of ["Six-digit code", "We texted it.", "That code has expired."]) expect(host.textContent).toContain(words);
  });

  it("hides its label, and marks itself required or off, only when the tree says so", async () => {
    const look = (host: HTMLElement) => [[...host.querySelectorAll(".sr-only")].some((hidden) => hidden.textContent.startsWith("Six-digit code")), boxes(host)[0]!.required, boxes(host)[0]!.disabled];
    const plain = await mount(<OuroScreen {...props(form())} />);
    expect(look(plain.host)).toEqual([false, false, false]);
    expect(plain.host.querySelector("[data-ouro-screen-node=code]")!.hasAttribute("role")).toBe(false);
    const told = await mount(<OuroScreen {...props(form({ hideLabel: true, required: true, disabled: true }))} />);
    expect(look(told.host)).toEqual([true, true, true]);
  });

  it("tells the app part of a code after a pause and a full one at once, and takes another after a wrong one", async () => {
    const onEvent = vi.fn((event: ScreenEventMessage) => {
      const { text, edit } = event.value as { text: string; edit: number };
      return text.length < 6 ? form({ text, edit: String(edit) }) : form({ text: "", edit: String(edit), error: "Wrong code." });
    });
    const { host } = await mount(<OuroScreen {...props(form(), onEvent)} />);
    await act(async () => boxes(host)[0]!.focus());
    await userEvent.keyboard("12");
    await settle();
    expect(onEvent).not.toHaveBeenCalled();
    await pause();
    expect(said(onEvent)).toEqual([{ text: "12", edit: 2 }]);
    await userEvent.keyboard("3456");
    await settle();
    expect(said(onEvent).slice(1)).toEqual([{ text: "123456", edit: 6 }]);
    expect(codeOf(host)).toBe("");
    expect(document.activeElement).toBe(boxes(host)[0]);
    await userEvent.keyboard("654321");
    await settle();
    expect(said(onEvent).slice(2)).toEqual([{ text: "654321", edit: 12 }]);
    await pause();
    expect(onEvent).toHaveBeenCalledTimes(3);
  });

  it("keeps the digits and focus when the tree moves the field, and gives focus back once it is enabled again", async () => {
    const card = (props: ComposedNode["props"] = {}) => node("root", "Stack", {}, [node("card", "Card", {}, [field(props)])]);
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => card());
    const { host, root } = await mount(<OuroScreen {...props(form(), onEvent)} />);
    const show = (tree: ComposedNode) => act(async () => root.render(<OuroScreen {...props(tree, onEvent)} />));
    await act(async () => boxes(host)[0]!.focus());
    await userEvent.keyboard("12");
    const before = boxes(host)[2];
    expect(document.activeElement).toBe(before);
    await show(card());
    expect(codeOf(host)).toBe("12");
    expect(document.activeElement).toBe(boxes(host)[2]);
    expect(document.activeElement).not.toBe(before);
    await show(card({ disabled: true }));
    await act(async () => { await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); });
    await show(card({ text: "", edit: "2", error: "Try again." }));
    expect(codeOf(host)).toBe("");
    expect(document.activeElement).toBe(boxes(host)[0]);
  });

  it("goes back to the box someone was correcting when the tree moves the field or turns it off for a moment", async () => {
    const card = (props: ComposedNode["props"] = {}) => node("root", "Stack", {}, [node("card", "Card", {}, [field({ text: "12345", ...props })])]);
    const { host, root } = await mount(<OuroScreen {...props(form({ text: "12345" }))} />);
    const show = (tree: ComposedNode) => act(async () => root.render(<OuroScreen {...props(tree)} />));
    await act(async () => boxes(host)[2]!.focus());
    await show(card());
    expect(document.activeElement).toBe(boxes(host)[2]);
    await show(card({ disabled: true }));
    await act(async () => { await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); });
    await show(card());
    expect(document.activeElement).toBe(boxes(host)[2]);
  });

  it.each([["", 0], ["123", 3], ["123456", 5]])("takes focus from a text field whose id it takes over, in the box to type in next: code %j", async (text, box) => {
    const { host, root } = await mount(<OuroScreen {...props(node("root", "Stack", {}, [node("code", "Screen.TextField", { label: "Phone number", text: "555" })]))} />);
    await act(async () => host.querySelector<HTMLInputElement>("input[data-ouro-screen-node=code]")!.focus());
    await act(async () => root.render(<OuroScreen {...props(form({ text }))} />));
    expect(document.activeElement).toBe(boxes(host)[box]);
  });

  it("keeps Return from sending a form around the screen", async () => {
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    const { host } = await mount(<form onSubmit={onSubmit}><OuroScreen {...props(form({ text: "123456" }))} /><button>Save</button></form>);
    await act(async () => boxes(host)[5]!.focus());
    // With a full code, because the browser doesn't submit a form while its code is unfinished.
    await userEvent.keyboard("{Enter}");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it.each(["123456", "123 456 7"])("keeps a code put in the server's page before it started: %s", async (put) => {
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => form());
    const host = document.createElement("div");
    host.innerHTML = renderToString(<OuroScreen {...props(form(), onEvent)} />);
    document.body.append(host);
    hosts.push(host);
    boxes(host)[0]!.value = put;
    await act(async () => { roots.push(hydrateRoot(host, <OuroScreen {...props(form(), onEvent)} />)); });
    await settle();
    expect(codeOf(host)).toBe("123456");
    expect(said(onEvent)).toEqual([{ text: "123456", edit: 1 }]);
  });
});
