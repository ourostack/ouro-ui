import { useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { OuroScreen, type OuroScreenPartProps, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode, type ScreenCatalog, type ScreenEventMessage } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import coreCases from "../../../../../test/fixtures/a2ui/screen/screens.cases.json?raw";

const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const button = (id: string, label: string) => node(id, "Screen.Button", { label });

const roots: Root[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  document.body.replaceChildren();
});

async function mount(element: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(element));
  return { host, render: (next: ReactNode) => act(async () => root.render(next)), unmount: () => act(async () => root.unmount()) };
}

const catalog = screenCatalog({});
const opener = button("open", "Draw your own");
const sheetNode = (props: ComposedNode["props"] = {}, children: ComposedNode[] = [button("pick", "Choose")]) => node("sheet", "Screen.Sheet", { title: "Draw a reaction", ...props }, children);
const screen = (...children: ComposedNode[]) => node("root", "Stack", {}, [opener, ...children]);

/** An app with one sheet, which it opens and closes as it is told. */
function App({ sheet = sheetNode(), answer, open: first = false, told, ...rest }: {
  sheet?: ComposedNode;
  open?: boolean;
  told?: (event: ScreenEventMessage) => void;
  /** Holds up the answer, or refuses it. */
  answer?: (event: ScreenEventMessage) => Promise<void> | void;
} & Partial<OuroScreenProps>) {
  const [open, setOpen] = useState(first);
  return (
    <OuroScreen
      catalog={catalog}
      tree={open ? screen(sheet) : screen()}
      onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }}
      onEvent={async (event) => {
        told?.(event);
        await answer?.(event);
        const next = event.event === "close" || event.event === "done" ? false : event.id === "open" ? true : open;
        setOpen(next);
        return next ? screen(sheet) : screen();
      }}
      {...rest}
    />
  );
}

const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
const named = (name: string) => page.getByRole("button", { name, exact: true }).element() as HTMLButtonElement;
const press = (name: string) => act(async () => named(name).click());
const isOpen = () => !!dialog()?.hasAttribute("data-open");
const settled = () => expect.poll(() => dialog()!.getAnimations({ subtree: true }).length).toBe(0);
const gone = () => expect.poll(dialog).toBe(null);

const partCatalog = screenCatalog({
  "App.Note": { description: "A note.", namedBy: "label", props: { label: { description: "Name.", required: true, type: { kind: "string" } } } },
  "App.Box": { description: "A box.", namedBy: "label", props: { children: { description: "What it holds.", type: { kind: "children" } }, label: { description: "Name.", required: true, type: { kind: "string" } } } },
});
function Note({ node: { id } }: OuroScreenPartProps) {
  const [count, setCount] = useState(0);
  return <Button data-note={id} onClick={() => setCount(count + 1)}>{`${id} ${count}`}</Button>;
}
const Box = ({ children }: OuroScreenPartProps) => <div data-box="">{children}</div>;
const note = (id: string) => node(id, "App.Note", { label: id });
const box = (...children: ComposedNode[]) => node("box", "App.Box", { label: "Box" }, children);

describe("OuroScreen's sheet", () => {
  it("opens over the screen, named and described by the tree, and takes no space in it", async () => {
    const { host } = await mount(<App sheet={sheetNode({ description: "For this recipe.", closeLabel: "Not now" })} />);
    const before = host.offsetHeight;
    await press("Draw your own");
    await expect.poll(isOpen).toBe(true);
    expect(page.getByRole("dialog", { name: "Draw a reaction" }).element()).toBe(dialog());
    expect(document.getElementById(dialog()!.getAttribute("aria-describedby")!)!.textContent).toBe("For this recipe.");
    expect(named("Not now")).toBeTruthy();
    expect(host.offsetHeight).toBe(before);
    expect(host.querySelector("[data-ouro=ouro-screen]")!.textContent).toBe("Draw your own");
    expect(host.querySelector("[data-ouro-screen-slot]")).toBe(null);
    expect(document.querySelector("[data-slot=sheet-footer]")).toBe(null);
  });

  it.each([[true, 1], [false, 20]])("with hideTitle %s shows its title %spx tall or so, and is named by it", async (hideTitle, height) => {
    await mount(<App open sheet={sheetNode({ hideTitle })} />);
    await settled();
    await expect.element(page.getByRole("dialog", { name: "Draw a reaction", exact: true })).toBeInTheDocument();
    expect(Math.abs(document.querySelector<HTMLElement>("[data-slot=sheet-title]")!.offsetHeight - height)).toBeLessThan(height / 2);
  });

  it("is spoken as its @label where it shows its title", async () => {
    await mount(<App open sheet={sheetNode({ "@label": "Draw a reaction to Soup" })} />);
    await expect.element(page.getByRole("dialog", { name: "Draw a reaction to Soup", exact: true })).toBeInTheDocument();
  });

  it.each([
    ["Escape", () => userEvent.keyboard("{Escape}")],
    ["the close button", () => press("Close")],
    ["a press outside", () => userEvent.click(document.elementFromPoint(5, 5)!, { position: { x: 5, y: 5 } })],
  ])("closes at once on %s, tells the app once and gives focus back to what opened it", async (_, close) => {
    const told = vi.fn();
    await mount(<App told={told} />);
    named("Draw your own").focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(isOpen).toBe(true);
    await settled();
    told.mockClear();
    await close();
    expect(isOpen()).toBe(false);
    await gone();
    expect(told.mock.calls).toEqual([[{ id: "sheet", event: "close" }]]);
    expect(document.activeElement).toBe(named("Draw your own"));
  });

  it("gives focus to the screen when it was there from the start, so nothing had opened it", async () => {
    await mount(<App open />);
    await expect.poll(isOpen).toBe(true);
    await settled();
    await press("Close");
    await gone();
    await expect.poll(() => document.activeElement).toBe(document.querySelector('[data-ouro="ouro-screen"]'));
  });

  it("keeps what a person reads in its place as the page behind it changes", async () => {
    const row = (id: string) => node(id, "Text", { text: id });
    const rows = Array.from({ length: 80 }, (_, index) => row(`row ${index}`));
    const pageOf = (...children: ComposedNode[]) => node("page", "Screen.Page", { title: "Week" }, children);
    const draw = (tree: ComposedNode) => <OuroScreen catalog={catalog} tree={tree} onEvent={() => tree} onProblems={vi.fn()} />;
    const top = () => [...document.querySelectorAll('[data-slot="ouro-screen-text"]')].find(({ textContent }) => textContent === "row 40")!.getBoundingClientRect().top;
    // First, so that it would put every row after it off by one.
    const { render } = await mount(draw(pageOf(sheetNode(), ...rows)));
    await settled();
    window.scrollTo({ top: 600, behavior: "instant" });
    const before = top();
    await render(draw(pageOf(sheetNode(), row("new"), ...rows)));
    expect(top()).toBeCloseTo(before, 0);
    await render(draw(pageOf(...rows, sheetNode())));
    await render(draw(pageOf(row("new"), ...rows)));
    expect(top()).toBeCloseTo(before, 0);
  });

  it("leaves no gap where a centred group holds nothing else", async () => {
    const around = (...held: ComposedNode[]) => <OuroScreen catalog={catalog} tree={node("root", "Stack", {}, [button("above", "Above"), node("group", "Screen.Centered", {}, held), button("below", "Below")])} onEvent={vi.fn()} onProblems={vi.fn()} />;
    const { render } = await mount(around());
    const top = () => [...document.querySelectorAll("button")].find(({ textContent }) => textContent === "Below")!.getBoundingClientRect().top;
    const before = top();
    await render(around(sheetNode()));
    await expect.poll(isOpen).toBe(true);
    expect(top()).toBe(before);
  });

  it("slides away with what it held when the tree leaves it out", async () => {
    await mount(<App open sheet={sheetNode({}, [node("words", "Text", { text: "Pick one" }), button("pick", "Choose")])} answer={() => {}} />);
    await settled();
    await press("Close");
    await expect.poll(() => dialog()?.hasAttribute("data-closed") || dialog()?.hasAttribute("data-ending-style")).toBe(true);
    expect(dialog()!.textContent).toContain("Pick one");
    await gone();
  });

  it("stays closed until the app answers, whatever trees arrive, and comes back if the answer still holds it", async () => {
    let answer!: () => void;
    const tree = screen(sheetNode());
    const shown = (next: ComposedNode) => <OuroScreen catalog={catalog} tree={next} onProblems={() => {}} onEvent={() => new Promise((resolve) => (answer = () => resolve(next)))} />;
    const { render } = await mount(shown(tree));
    await settled();
    await press("Close");
    await gone();
    await render(shown(screen(sheetNode({ description: "Newer" }))));
    expect(dialog()).toBe(null);
    await act(async () => answer());
    await expect.poll(isOpen).toBe(true);
  });

  it("comes back when the app fails to take the close", async () => {
    const onError = vi.fn();
    await mount(<App open onError={onError} answer={() => Promise.reject(new Error("offline"))} />);
    await settled();
    await press("Close");
    await expect.poll(isOpen).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("covers nothing once the person has closed it, also before the app answers", async () => {
    let answer!: () => void;
    const told = vi.fn();
    await mount(<App open told={told} answer={({ event }) => (event === "close" ? new Promise<void>((resolve) => (answer = resolve)) : undefined)} />);
    await settled();
    await press("Close");
    await gone();
    await press("Draw your own");
    await act(async () => answer());
    await expect.poll(() => told.mock.calls.map(([{ id, event }]) => `${id} ${event}`)).toEqual(["sheet close", "open press"]);
  });

  it("hears nothing more from a person who has closed it, until it is back", async () => {
    const told = vi.fn();
    const tree = screen(sheetNode());
    await mount(<OuroScreen catalog={catalog} tree={tree} onProblems={() => {}} onEvent={(event) => { told(event.id, event.event); return tree; }} />);
    await settled();
    const [close, choose] = [named("Close"), named("Choose")];
    close.click();
    close.click();
    choose.click();
    await expect.poll(isOpen).toBe(true);
    await settled();
    expect(told.mock.calls).toEqual([["sheet", "close"]]);
    await press("Choose");
    await expect.poll(() => told.mock.calls.at(-1)).toEqual(["pick", "press"]);
  });

  it("comes back at the height the answer gives it, and keeps that one until it closes again", async () => {
    let answer!: () => void;
    const shown = (height: string) => <OuroScreen catalog={catalog} tree={screen(sheetNode({ height }))} onProblems={() => {}} onEvent={() => new Promise((resolve) => (answer = () => resolve(screen(sheetNode({ height: "full" })))))} />;
    const { render } = await mount(shown("content"));
    await settled();
    await press("Close");
    await gone();
    await act(async () => answer());
    const top = () => dialog()!.getBoundingClientRect().top;
    await expect.poll(isOpen).toBe(true);
    await render(shown("partial"));
    await expect.poll(top).toBeLessThan(0.12 * innerHeight);
    await settled();
    expect(top()).toBeLessThan(0.12 * innerHeight);
  });

  it("slides away by itself, also after another sheet has gone", async () => {
    const two = (id: string) => node(id, "Screen.Sheet", { title: id }, [button(`pick-${id}`, `Choose ${id}`)]);
    const shown = (...sheets: ComposedNode[]) => <OuroScreen catalog={catalog} tree={screen(...sheets)} onProblems={() => {}} onEvent={() => screen()} />;
    const { render } = await mount(shown(two("one"), two("two")));
    await settled();
    expect(document.querySelectorAll("[role=dialog]")).toHaveLength(2);
    await render(shown(two("one")));
    await expect.poll(() => document.querySelectorAll("[role=dialog]").length).toBe(1);
    await render(shown());
    expect(dialog()!.textContent).toContain("Choose one");
    await gone();
  });

  it("opens to each height, and takes a new one only when it opens again", async () => {
    const shown = (height: string, held = true) => <OuroScreen catalog={catalog} tree={held ? screen(sheetNode({ height })) : screen()} onProblems={() => {}} onEvent={() => screen()} />;
    const top = () => Math.round(dialog()!.getBoundingClientRect().top) / innerHeight;
    const { render } = await mount(shown("content"));
    await settled();
    const content = top();
    expect(content).toBeGreaterThan(0.5);
    await render(shown("full"));
    await settled();
    expect(top()).toBe(content);

    for (const [height, share] of [["full", 0], ["partial", 0.3]] as const) {
      await render(shown(height, false));
      await gone();
      await render(shown(height));
      await settled();
      expect(Math.abs(top() - share)).toBeLessThan(0.12);
    }
  });

  it("keeps its actions in a row under its content, in the tree's order for them", async () => {
    const told = vi.fn();
    await mount(<App open told={told} sheet={sheetNode({ footer: ["skip", "save"] }, [button("save", "Save"), node("words", "Text", { text: "Pick one" }), button("skip", "Skip")])} />);
    await settled();
    const footer = document.querySelector("[data-slot=sheet-footer]")!;
    expect([...footer.querySelectorAll("button")].map((each) => each.textContent)).toEqual(["Skip", "Save"]);
    expect(document.querySelector("[data-slot=sheet-scroller]")!.textContent).toBe("Pick one");
    await press("Save");
    expect(told).toHaveBeenCalledWith(expect.objectContaining({ id: "save", event: "press" }));
  });

  it("holds an app's own parts, which hear presses once, keep their state as they move in it, and go with it", async () => {
    const around = vi.fn();
    const shown = (...children: ComposedNode[]) => (
      <div onClick={around}>
        <OuroScreen catalog={partCatalog} components={{ "App.Note": Note, "App.Box": Box }} tree={screen(note("page"), ...children)} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} onEvent={() => screen()} />
      </div>
    );
    const { host, render } = await mount(shown(sheetNode({}, [note("inner"), box()])));
    await settled();
    expect(dialog()!.contains(named("inner 0"))).toBe(true);
    await press("inner 0");
    expect(named("inner 1")).toBeTruthy();
    expect(around).toHaveBeenCalledTimes(1);
    await render(shown(sheetNode({}, [box(note("inner"))])));
    expect(document.querySelector("[data-box]")!.contains(named("inner 1"))).toBe(true);

    await render(shown());
    expect(dialog()!.textContent).toContain("inner 1");
    await gone();
    expect(document.querySelectorAll("[data-note]")).toHaveLength(1);
    await press("page 0");
    expect(host.contains(named("page 1"))).toBe(true);

    // One that moves out of a sheet is drawn where it is now, and no longer in the sheet that slides away.
    await render(shown(sheetNode({}, [note("inner")])));
    await settled();
    await render(shown(note("inner")));
    expect(document.querySelectorAll("[data-note=inner]")).toHaveLength(1);
    expect(host.contains(document.querySelector("[data-note=inner]"))).toBe(true);
    await gone();
  });

  it("slides away without the footer's button that the tree now has on the page", async () => {
    const shown = (tree: ComposedNode) => <OuroScreen catalog={catalog} tree={tree} onProblems={() => {}} onEvent={() => tree} />;
    const { host, render } = await mount(shown(screen(sheetNode({ footer: ["pick"] }, [button("other", "Other"), button("pick", "Choose")]))));
    await settled();
    await render(shown(screen(button("pick", "Choose"))));
    expect(dialog()!.textContent).toContain("Other");
    expect(dialog()!.textContent).not.toContain("Choose");
    expect(host.textContent).toContain("Choose");
    await gone();
  });

  it("slides away without a part the app has stopped having", async () => {
    const shown = (sheet: boolean) => <OuroScreen catalog={sheet ? partCatalog : catalog} components={sheet ? { "App.Note": Note } : {}} tree={sheet ? screen(sheetNode({}, [button("pick", "Choose"), note("inner")])) : screen()} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} onEvent={() => screen()} />;
    const { render } = await mount(shown(true));
    await settled();
    await render(shown(false));
    expect(dialog()!.textContent).toContain("Choose");
    expect(document.querySelector("[data-note]")).toBe(null);
    await gone();
  });

  it("leaves the page's own parts watched once its parts have gone", async () => {
    const shown = (...sheets: ComposedNode[]) => <OuroScreen catalog={partCatalog} components={{ "App.Note": Note, "App.Box": Box }} tree={screen(box(note("page")), ...sheets)} onProblems={() => {}} onEvent={() => screen()} />;
    const { render } = await mount(shown(sheetNode({}, [note("inner")])));
    await settled();
    await render(shown());
    await gone();
    // Its own method is how the screen hears that the box moves what it holds.
    expect(Object.hasOwn(document.querySelector("[data-box]")!, "appendChild")).toBe(true);
  });
});

describe("a field in OuroScreen's sheet", () => {
  const field = (text = "", edit = "0") => sheetNode({}, [node("name", "Screen.TextField", { label: "Name", text, edit })]);
  const input = () => page.getByRole("textbox", { name: "Name" });

  it("sends its last words before the sheet closes, and starts again from the tree the next time it opens", async () => {
    const told = vi.fn();
    await mount(<App open sheet={field()} told={told} />);
    await settled();
    await userEvent.fill(input(), "Maya");
    await press("Close");
    await gone();
    expect(told.mock.calls.map(([{ id, event, value }]) => [id, event, value?.text])).toEqual([["name", "change", "Maya"], ["sheet", "close", undefined]]);
    await press("Draw your own");
    await settled();
    await expect.element(input()).toHaveValue("");
  });

  it("takes no more words while the sheet slides away, and hands over its focus", async () => {
    const onEvent = vi.fn(() => screen());
    const shown = (...sheets: ComposedNode[]) => <OuroScreen catalog={catalog} tree={screen(...sheets)} onProblems={() => {}} onEvent={onEvent} />;
    const { render } = await mount(shown(field("Maya", "1")));
    await settled();
    const control = input().element() as HTMLInputElement;
    control.focus();
    const failed = vi.fn((event: ErrorEvent) => event.preventDefault());
    window.addEventListener("error", failed);
    try {
      await render(shown());
      expect(control.isConnected).toBe(true);
      await act(async () => {
        control.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
        control.dispatchEvent(new InputEvent("input", { bubbles: true }));
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(control, "Late");
        control.dispatchEvent(new InputEvent("input", { bubbles: true }));
        control.blur();
      });
      await gone();
      expect(failed).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("error", failed);
    }
    expect(onEvent).not.toHaveBeenCalled();
    await render(shown(field("Ana", "1")));
    await expect.element(input()).toHaveValue("Ana");
  });

  it("takes no more words while it slides away, also when the app draws again", async () => {
    const onEvent = vi.fn(() => screen());
    const without = screen();
    const shown = (tree: ComposedNode) => <OuroScreen catalog={catalog} tree={tree} onProblems={() => {}} onEvent={onEvent} />;
    const { render } = await mount(shown(screen(field("Maya", "1"))));
    await settled();
    const control = input().element() as HTMLInputElement;
    await render(shown(without));
    await render(shown(without));
    expect(control.isConnected).toBe(true);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(control, "Late");
      control.dispatchEvent(new InputEvent("input", { bubbles: true }));
    });
    await gone();
    // Longer than the pause after which words are sent.
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(onEvent).not.toHaveBeenCalled();
    await render(shown(screen(field("Ana", "1"))));
    await expect.element(input()).toHaveValue("Ana");
  });
});

describe("OuroScreen's drawing pad", () => {
  const padSheet = (props: ComposedNode["props"] = {}, id = "drawing-1", height = "full") => sheetNode({ height }, [node(id, "Screen.DrawingPad", { label: "Draw a reaction", doneLabel: "Send", ...props })]);
  const paper = () => document.querySelector<HTMLCanvasElement>("canvas")!;
  const count = () => paper().getAttribute("aria-label");

  async function draw(y = 0.5) {
    const box = paper().getBoundingClientRect();
    await act(async () => {
      for (const [type, x] of [["pointerdown", 0.2], ["pointermove", 0.8], ["pointerup", 0.8]] as const) {
        paper().dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 77, clientX: box.left + x * box.width, clientY: box.top + y * box.height }));
      }
    });
  }

  it("fills its full-height sheet with paper, pens and buttons, with nothing to scroll", async () => {
    await mount(<App open sheet={padSheet()} />);
    await settled();
    const scroller = document.querySelector<HTMLElement>("[data-slot=sheet-scroller]")!;
    expect(scroller.scrollHeight).toBe(scroller.clientHeight);
    expect(paper().offsetWidth).toBe(paper().offsetHeight);
    const pad = document.querySelector<HTMLElement>("[data-ouro=drawing-pad]")!;
    expect(paper().offsetWidth === pad.offsetWidth || Math.abs(pad.getBoundingClientRect().bottom - named("Send").getBoundingClientRect().bottom) < 1).toBe(true);
    expect(paper().offsetWidth).toBeGreaterThan(200);
  });

  it("scrolls its sheet when the smallest paper doesn't fit", async () => {
    const before = [innerWidth, innerHeight] as const;
    await page.viewport(390, 360);
    try {
      await mount(<App open sheet={padSheet()} />);
      await settled();
      const scroller = document.querySelector<HTMLElement>("[data-slot=sheet-scroller]")!;
      expect(paper().offsetWidth).toBe(200);
      expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    } finally {
      await page.viewport(...before);
    }
  });

  it("has its own size in a sheet that isn't full height", async () => {
    const before = [innerWidth, innerHeight] as const;
    await page.viewport(390, 600);
    try {
      await mount(<App open sheet={padSheet({}, "drawing-1", "partial")} />);
      await settled();
      const pad = document.querySelector<HTMLElement>("[data-ouro=drawing-pad]")!;
      expect(paper().offsetWidth).toBe(pad.offsetWidth);
      expect(paper().offsetWidth).toBeGreaterThan(300);
    } finally {
      await page.viewport(...before);
    }
  });

  it("sends the picture once, waits for the answer, and then for as long as the tree says", async () => {
    const own = screenCatalog({});
    let answer!: (tree: ComposedNode) => void;
    const onEvent = vi.fn<(event: ScreenEventMessage) => Promise<ComposedNode>>(() => new Promise<ComposedNode>((resolve) => (answer = resolve)));
    const shown = (tree: ComposedNode) => <OuroScreen catalog={own} tree={tree} onProblems={() => {}} onEvent={onEvent} />;
    await mount(shown(screen(padSheet())));
    await settled();
    await draw();
    await act(async () => {
      named("Send").click();
      named("Send").click();
    });
    await press("Send");
    expect(onEvent).toHaveBeenCalledTimes(1);
    const [{ id, event, value }] = onEvent.mock.calls[0]! as [ScreenEventMessage];
    expect([id, event]).toEqual(["drawing-1", "done"]);
    expect((value as { picture: string }).picture).toMatch(/^data:image\/png;base64,/);
    expect(named("Send").getAttribute("aria-busy")).toBe("true");

    await act(async () => answer(screen(padSheet({ busy: true }))));
    expect(named("Send").getAttribute("aria-busy")).toBe("true");
    expect(count()).toBe("1 line");
  });

  it("can be sent again after a send that failed", async () => {
    const told = vi.fn();
    await mount(<App open catalog={screenCatalog({})} sheet={padSheet()} told={told} onError={() => {}} answer={() => Promise.reject(new Error("offline"))} />);
    await settled();
    await draw();
    await press("Send");
    await expect.poll(() => named("Send").hasAttribute("aria-busy")).toBe(false);
    expect(count()).toBe("1 line");
    await press("Send");
    await expect.poll(() => told.mock.calls.length).toBe(2);
  });

  it("keeps the lines and the pen under its id, also once the screen has gone", async () => {
    const own: ScreenCatalog = screenCatalog({});
    const { unmount } = await mount(<App open catalog={own} sheet={padSheet()} />);
    await settled();
    await press("Blue");
    await draw(0.3);
    await draw(0.6);
    await press("Close");
    await gone();
    await press("Draw your own");
    await settled();
    expect(count()).toBe("2 lines");
    expect(named("Blue").getAttribute("aria-pressed")).toBe("true");

    await unmount();
    const again = await mount(<App open catalog={own} sheet={padSheet()} />);
    await settled();
    await press("Undo");
    expect(count()).toBe("1 line");

    await again.render(<App key="new" open catalog={own} sheet={padSheet({}, "drawing-2")} />);
    await settled();
    expect(count()).toBe("No lines");
  });

  it("keeps the drawings of two apps on a page apart", async () => {
    await mount(<App open catalog={screenCatalog({})} sheet={padSheet()} />);
    await settled();
    await draw();
    await press("Close");
    await gone();
    await mount(<App open catalog={screenCatalog({})} sheet={padSheet()} />);
    await settled();
    expect(count()).toBe("No lines");
  });
});

describe("a reaction ring in a sheet", () => {
  it("opens over the sheet and sends its press, and keeps the sheet open", async () => {
    const told = vi.fn();
    const ring = node("ring", "Screen.ReactionRing", { label: "React" }, [node("like", "Screen.Reaction", { label: "Like", emoji: "👍" })]);
    await mount(<App open sheet={sheetNode({}, [ring])} told={told} />);
    await settled();
    expect(dialog()!.contains(named("React"))).toBe(true);
    await userEvent.click(named("React"));
    await userEvent.click(page.getByRole("button", { name: "Like", exact: true }));
    await expect.poll(() => told.mock.calls.map(([{ id, event }]) => ({ id, event }))).toEqual([{ id: "like", event: "press" }]);
    expect(isOpen()).toBe(true);
  });
});

type Problem = { path: string; message: string };
// Parsed here: one of its trees is nested deeper than Vite reads JSON.
const core = JSON.parse(coreCases) as {
  parts: Parameters<typeof screenCatalog>[0];
  screens: Record<string, ComposedNode>;
  trees: { why: string; tree: ComposedNode; problems: Problem[] }[];
  events: { why: string; screen: string; drawn?: string; event: ScreenEventMessage; problems: Problem[] }[];
};
// From its text, as some of the trees aren't well formed.
const componentsIn = (tree: ComposedNode): string[] => [...JSON.stringify(tree).matchAll(/"component":"([^"]*)"/g)].map(([, name]) => name!);
/** The parts these cases hold that OuroScreen draws by itself. */
const drawn = new Set(["Screen.Page", "Screen.Centered", "Screen.Sheet", "Screen.DrawingPad", "Screen.ReactionRing", "Screen.Reaction", "Screen.Button", "Screen.TextField", "Heading", "Text"]);
const isOurs = (tree: ComposedNode) => {
  const parts = componentsIn(tree);
  return parts.some((part) => part === "Screen.Sheet" || part === "Screen.DrawingPad") && parts.every((part) => drawn.has(part));
};

describe("core's cases with a sheet or a drawing pad", () => {
  const trees = core.trees.filter(({ tree }) => isOurs(tree));
  const allIn = (tree: ComposedNode): ComposedNode[] => [tree, ...tree.children.flatMap(allIn)];

  it.each(trees.filter(({ problems }) => !problems.length))("draws: $why", async ({ tree }) => {
    const onProblems = vi.fn();
    await mount(<OuroScreen catalog={screenCatalog(core.parts)} tree={tree} onEvent={() => tree} onProblems={onProblems} />);
    await settled();
    expect(onProblems).not.toHaveBeenCalled();
    for (const { component, props: p } of allIn(tree)) {
      if (component === "Screen.Sheet") await expect.element(page.getByRole("dialog", { name: p.title as string, exact: true })).toBeInTheDocument();
      if (component === "Screen.DrawingPad") expect(page.getByRole("group", { name: p.label as string, exact: true }).element().querySelector("canvas")).not.toBe(null);
    }
  });

  it.each(trees.filter(({ problems }) => problems.length))("refuses: $why", async ({ tree, problems }) => {
    const onProblems = vi.fn();
    await mount(<OuroScreen catalog={screenCatalog(core.parts)} tree={tree} onEvent={() => tree} onProblems={onProblems} />);
    expect(onProblems.mock.calls).toEqual([[problems]]);
    expect(dialog()).toBe(null);
  });

  // The kit always sends a picture, so the case without one is core's alone.
  const events = core.events.filter(({ screen: newest, drawn: seen = newest, event, problems }) => isOurs(core.screens[seen]!) && componentsIn(core.screens[newest]!).every((part) => drawn.has(part)) && ["press", "close", "done"].includes(event.event) && problems[0]?.path !== "/value/picture");

  it.each(events)("$why", async ({ screen: newest, drawn: seen = newest, event, problems }) => {
    const own = screenCatalog(core.parts);
    const onEvent = vi.fn<(event: ScreenEventMessage) => ComposedNode>(() => core.screens[newest]!);
    const shown = (name: string) => <OuroScreen catalog={own} tree={core.screens[name]!} onProblems={() => {}} onEvent={onEvent} />;
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(shown(seen)));
    await settled();
    const label = allIn(core.screens[seen]!).find(({ id }) => id === event.id)!.props.label as string;
    if (event.event === "done") {
      const canvas = document.querySelector("canvas")!;
      const box = canvas.getBoundingClientRect();
      await act(async () => {
        for (const type of ["pointerdown", "pointerup"]) canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 78, clientX: box.left + 50, clientY: box.top + 50 }));
      });
    }
    await act(async () => {
      named(event.event === "press" ? label : event.event === "close" ? "Close" : "Done").click();
      // The app publishes the newest screen before the event's turn.
      flushSync(() => root.render(shown(newest)));
    });
    const sent = onEvent.mock.calls.map(([{ id, event: name }]) => ({ id, event: name }));
    expect(sent).toEqual(problems.length ? [] : [{ id: event.id, event: event.event }]);
  });
});
