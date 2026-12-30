import { Suspense, createContext, startTransition, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { OuroScreen, type OuroScreenPartProps, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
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
    expect(getComputedStyle(text[0]!).color).not.toBe(getComputedStyle(text[1]!).color);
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
    await act(async () => { control.click(); control.click(); });
    await expect.poll(() => control.getAttribute("aria-disabled")).toBe("true");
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

  it.each(["the same tree", "a copy"] as const)("keeps a press only an earlier tree accepts until the app publishes it in a slow transition: %s", async (kind) => {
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
    await expect.poll(() => events.mock.calls.length).toBe(2);
    expect(host.textContent).toContain("Home");
  });

  it.each(["another tree", "another event"] as const)("drops a press that waits for an earlier tree once %s comes first", async (what) => {
    const tree = (label: string, disabled: boolean) => node("root", "Stack", {}, [
      node("first", "Screen.Button", { label }), button({ disabled }), node("other", "Screen.Button", { label: "Other" }),
    ]);
    const home = tree("Home", false);
    let current = home;
    let finish!: (tree: ComposedNode) => void;
    const events = vi.fn<OuroScreenProps["onEvent"]>()
      .mockImplementationOnce(() => new Promise<ComposedNode>((resolve) => { finish = resolve; }))
      .mockImplementation(() => current);
    const { host, root } = await mount(<OuroScreen {...props(home, events)} />);
    const publish = (next: ComposedNode) => { current = next; return act(async () => root.render(<OuroScreen {...props(next, events)} />)); };
    const press = (id: string) => find(host, `[data-ouro-screen-node="${id}"]`).click();
    await act(async () => { press("first"); press("delete"); });
    await publish(tree("Loading", true));
    await act(async () => finish(home));
    if (what === "another tree") await publish(tree("Still loading", true));
    else await act(async () => press("other"));
    await publish(home);
    await act(async () => press("first"));
    const expected = what === "another tree" ? ["first", "first"] : ["first", "other", "first"];
    await expect.poll(() => events.mock.calls.length).toBe(expected.length);
    expect(events.mock.calls.map(([event]) => event.id)).toEqual(expected);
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
    expect(events.mock.calls.map(([event]) => event)).toEqual([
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
    // In this order: the browser scrolls a field into view as it takes focus.
    inputs.inner.focus();
    find(host, '[data-scroller="outer"]').scrollTo({ top: 70, behavior: "instant" });
    for (const tree of [noteIn("right", "Stack", nested), noteIn("right", "Stack", swapped), noteIn("left", "Stack", nested)]) {
      await act(async () => root.render(<OuroScreen {...partProps(tree)} />));
      expect(find(host, '[aria-label="outer"]')).toBe(inputs.outer);
      expect(find(host, '[aria-label="inner"]')).toBe(inputs.inner);
      expect(find(host, '[data-count="outer"]').textContent).toBe("Count 1");
      expect(find(host, '[data-count="inner"]').textContent).toBe("Count 1");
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
    const Dialog = ({ children }: OuroScreenPartProps) => <div role="dialog" aria-label="Question">{children}<p>Text</p></div>;
    const tree = (open: boolean) => node("root", "Stack", {}, [
      node("behind", "Screen.Button", { label: "Behind" }),
      ...(open || then === "stays" ? [part("panel", "App.Panel", open ? [button()] : [])] : []),
    ]);
    const draw = (open: boolean) => <OuroScreen {...partProps(tree(open))} components={{ ...partComponents, "App.Panel": Dialog }} />;
    const { host, root } = await mount(draw(true));
    find(host, '[data-ouro-screen-node="delete"]').focus({ preventScroll: true });
    await act(async () => root.render(draw(false)));
    expect(document.activeElement).toBe(find(host, then === "stays" ? '[role="dialog"]' : '[data-ouro-screen-node="behind"]'));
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
      return where === "in the part" ? drawn : createPortal(drawn, where === "in a portal" ? layer : document.body);
    }
    const tree = part("panel", "App.Panel", ["one", "two", "three"].map((id) => part(id, "App.Note", [node(`${id}-text`, "Text", { text: `Words of ${id}` })])));
    await mount(<OuroScreen {...partProps(tree)} components={{ ...partComponents, "App.Panel": Sorted }} />);
    const notes = ["one", "two", "three"].map((id) => find(document.body, `[data-note="${id}"]`));
    const order = () => [...document.querySelectorAll("[data-note]")].map((note) => note.getAttribute("data-note"));
    const scrollers = notes.map((note) => find(note, "[data-scroller]"));
    for (const [index, scroller] of scrollers.entries()) {
      const scrolled = new Promise((resolve) => scroller.addEventListener("scroll", resolve, { once: true }));
      scroller.scrollTo({ top: 50 * (index + 1), behavior: "instant" });
      await scrolled;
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
      const heard = new Promise((resolve) => document.addEventListener("selectionchange", resolve, { once: true }));
      document.getSelection()!.setBaseAndExtent(text, 1, text, 7);
      await heard;
      await act(async () => reverse(index % 2 !== 0));
      expect(document.getSelection()!.toString()).toBe("ords o");
      expect(document.getSelection()!.anchorNode).toBe(text);
      expect(offsets()).toEqual([50, 100, 150]);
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
    await act(async () => { root = hydrateRoot(host, screen); });
    roots.push(root);
    const name = find<HTMLInputElement>(host, '[aria-label="Name"]');
    await expect.poll(() => find(host, "output").textContent).toBe("Ada true large");
    expect(name.value).toBe("Ada");
    expect(document.activeElement).toBe(name);
    expect([name.selectionStart, name.selectionEnd]).toEqual([1, 2]);
    expect(find<HTMLTextAreaElement>(host, "textarea").value).toBe("As sent");
    expect(changed.mock.calls.flat().sort()).toEqual(["name", "ready", "size"]);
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
