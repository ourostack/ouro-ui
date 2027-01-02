import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { OuroScreen, type OuroScreenPartProps, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const left = vi.fn();

/** A field that sends what was typed as focus leaves it. */
function Field({ node: { id } }: OuroScreenPartProps) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const field = input.current!;
    const change = () => left(field.value);
    field.addEventListener("change", change);
    return () => field.removeEventListener("change", change);
  }, []);
  return <input ref={input} aria-label={id} />;
}

/** A part with a dialog that stays open until the part goes. */
function Asks({ node: { props } }: OuroScreenPartProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return props.portal === true ? createPortal(<div role="dialog" aria-label="Sure?" style={{ position: "fixed", inset: 0 }}><button>OK</button></div>, document.body) : <dialog ref={dialog} aria-label="Sure?"><button>OK</button></dialog>;
}

const catalog = screenCatalog({ "App.Asks": { description: "A dialog.", props: { portal: { description: "Drawn outside the screen.", type: { kind: "boolean", default: false } } } }, "App.Field": { description: "A field.", props: {} }, "App.Own": { description: "A part that can be the root.", props: { fadesIn: { description: "Its own.", type: { kind: "boolean", default: false } } } }, "App.Tall": { description: "Something tall.", props: {} } });
const components = { "App.Asks": Asks, "App.Field": Field, "App.Own": () => <p>Mine</p>, "App.Tall": () => <div style={{ height: 3000 }} /> };
const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const screen = (id: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = [node(`${id}-button`, "Screen.Button", { label: `Press ${id}` })]) => node(id, "Screen.Page", { title: id, fadesIn: true, ...props }, children);
const tall = (id: string, props?: ComposedNode["props"]) => screen(id, props, [node(`${id}-tall`, "App.Tall")]);

let root: Root | undefined;
let host: HTMLElement | undefined;
const onEvent = vi.fn<OuroScreenProps["onEvent"]>();

async function show(tree: ComposedNode) {
  if (!root) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  onEvent.mockImplementation(() => tree);
  await act(async () => root!.render(<OuroScreen catalog={catalog} tree={tree} components={components} onEvent={onEvent} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />));
}

const pages = () => [...host!.querySelectorAll<HTMLElement>('[data-slot="ouro-screen-page"]')];
const titleOf = (element: HTMLElement) => element.querySelector<HTMLElement>("h1")!;
const pageOf = (title: string) => pages().find((element) => titleOf(element).textContent === title)!;
const opacity = (title: string) => Number(getComputedStyle(pageOf(title)).opacity);
const fades = () => pages().flatMap((element) => element.getAnimations());

/** Stops a fade in its first frame, so a slow machine can't end it before a test holds it. */
const stop = ({ target }: Event) => (target as Element).matches('[data-slot="ouro-screen-page"]') && (target as Element).getAnimations().forEach((fade) => fade.pause());
beforeEach(() => document.addEventListener("transitionrun", stop));

/** Puts every fade at a part of its time. */
const hold = (at = 0.5) => fades().forEach((fade) => {
  fade.pause();
  fade.currentTime = Number(fade.effect!.getComputedTiming().duration) * at;
});

async function end() {
  await act(async () => {
    fades().forEach((fade) => fade.finish());
    await Promise.allSettled(fades().map((fade) => fade.finished));
  });
  await expect.poll(() => pages().length).toBe(1);
}

afterEach(async () => {
  document.removeEventListener("transitionrun", stop);
  await act(async () => root?.unmount());
  root = undefined;
  host?.remove();
  onEvent.mockReset();
  left.mockReset();
  window.scrollTo(0, 0);
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

describe("OuroScreen's fade between pages", () => {
  it("takes the new page from clear to full over the one before, which stays as it is, in the platform's time and curve", async () => {
    await show(screen("One"));
    await show(screen("Two"));
    hold(0);
    expect([opacity("One"), opacity("Two")]).toEqual([1, 0]);
    hold(0.5);
    expect(opacity("Two")).toBeGreaterThan(0.3);
    expect(opacity("Two")).toBeLessThan(0.7);
    expect(opacity("One")).toBe(1);
    const style = getComputedStyle(document.documentElement);
    const token = document.createElement("i");
    token.style.cssText = "transition: opacity var(--ouro-duration-slow) var(--ouro-ease-in-out)";
    host!.append(token);
    expect(style.getPropertyValue("--ouro-duration-slow")).not.toBe("");
    const expected = getComputedStyle(token);
    const now = getComputedStyle(pageOf("Two"));
    expect([now.transitionDuration, now.transitionTimingFunction]).toEqual([expected.transitionDuration, expected.transitionTimingFunction]);
    token.remove();
    await end();
    expect(opacity("Two")).toBe(1);
  });

  it("goes back from where it is, and a third page leaves those behind it as they are", async () => {
    await show(screen("One"));
    await show(screen("Two"));
    hold(0.5);
    const half = opacity("Two");
    await show(screen("One"));
    hold(0);
    expect(opacity("Two")).toBeCloseTo(half, 2);
    hold(0.5);
    const less = opacity("Two");
    expect(less).toBeGreaterThan(0);
    expect(less).toBeLessThan(half);
    await show(screen("Three"));
    expect([pageOf("One"), pageOf("Two")].flatMap((element) => element.getAnimations())).toEqual([]);
    hold(0.5);
    expect(pages().map((element) => titleOf(element).textContent)).toEqual(["One", "Two", "Three"]);
    expect(opacity("One")).toBe(1);
    expect(opacity("Two")).toBeCloseTo(less, 2);
    await show(screen("Two"));
    hold(0);
    expect(opacity("Two")).toBeCloseTo(less, 2);
    expect(pageOf("Three").getAnimations()).toHaveLength(1);
    await end();
    expect(pages()).toEqual([pageOf("Two")]);
    expect(opacity("Two")).toBe(1);
  });

  it("ends by itself", async () => {
    document.removeEventListener("transitionrun", stop);
    await show(screen("One"));
    await show(screen("Two"));
    await expect.poll(() => pages().map((element) => titleOf(element).textContent)).toEqual(["Two"]);
  });

  it("gives a press to the new page, also where the one before is drawn in front", async () => {
    await show(screen("One"));
    await show(screen("Two"));
    hold();
    const press = async (title: string) => {
      const { left: x, top: y, width, height } = pageOf(title).querySelector("button")!.getBoundingClientRect();
      const at = document.elementFromPoint(x + width / 2, y + height / 2)!;
      expect(pageOf(title).contains(at)).toBe(true);
      await userEvent.click(at);
    };
    await press("Two");
    expect(onEvent.mock.calls.map(([event]) => event.id)).toEqual(["Two-button"]);
    await show(screen("One"));
    hold();
    await press("One");
    expect(onEvent.mock.calls.map(([event]) => event.id)).toEqual(["Two-button", "One-button"]);
    expect(pages()).toHaveLength(2);
  });

  it("sends a field's last change as its page goes, and keeps what was typed until the page is gone", async () => {
    const form = screen("Form", {}, [node("name", "App.Field")]);
    const field = () => pageOf("Form").querySelector("input")!;
    await show(screen("One"));
    await show(form);
    hold();
    await userEvent.type(field(), "Kip");
    await show(screen("One"));
    hold();
    expect(left.mock.calls).toEqual([["Kip"]]);
    await show(form);
    hold();
    expect(field().value).toBe("Kip");
    await show(screen("One"));
    await end();
    await show(form);
    hold();
    expect(field().value).toBe("");
  });

  it.each(["no-preference", "reduce"] as const)("tells the app what was typed before a press on the next page, also where both have a field of that name: motion %s", async (reducedMotion) => {
    await commands.emulateMedia({ reducedMotion });
    const form = (id: string) => screen(id, {}, [node("name", "Screen.TextField", { label: "Name", text: "" }), node(`${id}-button`, "Screen.Button", { label: "Next" })]);
    const field = (id: string) => pageOf(id).querySelector("input")!;
    const change = { id: "name", event: "change", value: { text: "Kip", edit: 1 } };
    const press = { id: "Two-button", event: "press", origin: "keyboard" };
    await show(form("One"));
    await act(() => userEvent.fill(field("One"), "Kip"));
    await show(form("Two"));
    hold();
    expect(field("Two").value).toBe("");
    pageOf("Two").querySelector("button")!.focus();
    await act(() => userEvent.keyboard("{Enter}"));
    await expect.poll(() => onEvent.mock.calls.length).toBe(2);
    expect(onEvent.mock.calls).toEqual([[change], [press]]);
    await act(() => userEvent.keyboard("{Enter}"));
    await expect.poll(() => onEvent.mock.calls.length).toBe(3);
    expect(onEvent.mock.calls[2]).toEqual([press]);
  });

  it("doesn't tell the app again what it heard before the page went", async () => {
    const form = (id: string) => screen(id, {}, [node("name", "Screen.TextField", { label: "Name", text: "" }), node(`${id}-button`, "Screen.Button", { label: "Next" })]);
    await show(form("One"));
    await act(() => userEvent.fill(pageOf("One").querySelector("input")!, "Kip"));
    await expect.poll(() => onEvent.mock.calls.length).toBe(1);
    await show(form("Two"));
    hold();
    pageOf("Two").querySelector("button")!.focus();
    await act(() => userEvent.keyboard("{Enter}"));
    await expect.poll(() => onEvent.mock.calls.map(([{ event }]) => event)).toContain("press");
    expect(onEvent.mock.calls.map(([{ event }]) => event)).toEqual(["change", "press"]);
  });

  it("keeps the text of a field whose page comes back before it has gone", async () => {
    const form = screen("Form", {}, [node("name", "Screen.TextField", { label: "Name", text: "" })]);
    const field = () => pageOf("Form").querySelector("input")!;
    await show(form);
    await act(() => userEvent.fill(field(), "Kip"));
    await show(screen("One"));
    hold();
    await show(form);
    hold();
    expect(field().value).toBe("Kip");
    await show(screen("One"));
    await end();
    await show(form);
    hold();
    expect(field().value).toBe("");
  });

  it("leaves a page where it was scrolled to, starts the new one at its top, and brings the first back to its place", async () => {
    await show(tall("One"));
    window.scrollTo(0, 700);
    await show(tall("Two"));
    hold();
    expect(window.scrollY).toBe(0);
    const one = pageOf("One");
    expect(one.scrollTop).toBe(700);
    expect(one.getBoundingClientRect()).toMatchObject({ top: 0, left: pageOf("Two").getBoundingClientRect().left, width: pageOf("Two").getBoundingClientRect().width });
    expect(one.querySelector("header")!.getBoundingClientRect().top).toBe(0);
    window.scrollTo(0, 300);
    await show(tall("One"));
    hold();
    expect(window.scrollY).toBe(700);
    expect(pageOf("Two").scrollTop).toBe(300);
    await end();
    expect(window.scrollY).toBe(700);
  });

  it("leaves the page before where it stood when the new one stands elsewhere, as when a scrollbar goes", async () => {
    await show(screen("One"));
    host!.style.margin = "0 40px";
    const { left: x, width } = pageOf("One").getBoundingClientRect();
    await show(screen("Two"));
    hold();
    host!.style.margin = "0 55px";
    expect(pageOf("Two").getBoundingClientRect().left).toBe(x + 15);
    expect(pageOf("One").getBoundingClientRect()).toMatchObject({ left: x, width });
  });

  it("gives the window the colour of the current page's bar, also when the first one comes back", async () => {
    const color = () => document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content;
    const [one, two] = [screen("One", { fill: "#6b3f1d" }), screen("Two", { fill: "#ffe14d" })];
    await show(one);
    expect(color()).toBe("#6b3f1d");
    await show(two);
    hold();
    expect(color()).toBe("#ffe14d");
    await show(screen("Two", { fill: "#123456" }));
    expect(color()).toBe("#123456");
    await show(one);
    hold();
    expect(color()).toBe("#6b3f1d");
    await end();
    expect(color()).toBe("#6b3f1d");
  });

  it("gives a page that ends the fade by coming back without one its place again", async () => {
    await show(tall("One"));
    window.scrollTo(0, 700);
    await show(tall("Two"));
    hold();
    await show(tall("One", { fadesIn: false }));
    expect(pages()).toHaveLength(1);
    expect(window.scrollY).toBe(700);
    expect(pages()[0]!.getAttribute("style") ?? "").toBe("");
  });

  it("leaves a page's footer where it was as the page goes, and keeps room in the window only for the new page's", async () => {
    const padding = () => document.documentElement.style.getPropertyValue("scroll-padding-bottom");
    const footed = (id: string) => screen(id, { footer: [`${id}-button`] }, [node(`${id}-tall`, "App.Tall"), node(`${id}-button`, "Screen.Button", { label: id })]);
    const footer = (id: string) => pageOf(id).querySelector<HTMLElement>('[data-slot="ouro-screen-page-footer"]')!;
    await show(footed("One"));
    window.scrollTo(0, 700);
    await expect.poll(padding).toBe(`${footer("One").offsetHeight}px`);
    await expect.poll(() => footer("One").hasAttribute("data-parted")).toBe(true);
    const stood = footer("One").getBoundingClientRect();
    await show(tall("Two"));
    hold();
    expect(padding()).toBe("");
    expect(footer("One").getBoundingClientRect()).toEqual(stood);
    expect(footer("One")).toHaveAttribute("data-parted");
    await show(footed("One"));
    hold();
    await expect.poll(padding).toBe(`${footer("One").offsetHeight}px`);
    expect(footer("One").getBoundingClientRect()).toEqual(stood);
    await end();
    expect(footer("One").getBoundingClientRect()).toEqual(stood);
  });

  it("goes to a page's own heading, or to the page by its name, without a ring and without moving it", async () => {
    const heading = node("head", "Heading", { text: "Head", level: 1 });
    const bare = (id: string, children: ComposedNode[] = []) => screen(id, { hideTitle: true }, [...children, node(`${id}-tall`, "App.Tall")]);
    await show(bare("One", [heading]));
    await show(bare("Two"));
    hold();
    const main = document.activeElement as HTMLElement;
    expect([main.tagName, main.getAttribute("aria-label"), getComputedStyle(main).outlineStyle]).toEqual(["MAIN", "Two", "none"]);
    await show(bare("One", [heading]));
    hold();
    const head = document.activeElement as HTMLElement;
    expect([head.textContent, getComputedStyle(head).outlineStyle]).toEqual(["Head", "none"]);
    await end();
    // Half of the heading is above the window.
    window.scrollTo(0, head.getBoundingClientRect().top + head.offsetHeight / 2);
    const at = window.scrollY;
    expect(at).toBeGreaterThan(0);
    await show(bare("Two"));
    hold();
    await userEvent.keyboard("{Shift}");
    await show(bare("One", [heading]));
    hold();
    expect(document.activeElement).toBe(head);
    expect(window.scrollY).toBe(at);
  });

  it("gives the document the new page's title at once, and the first one's when it comes back", async () => {
    await show(screen("One"));
    expect(document.title).toBe("One");
    await show(screen("Two"));
    hold();
    expect(document.title).toBe("Two");
    await show(screen("One"));
    hold();
    expect(document.title).toBe("One");
    await end();
    expect(document.title).toBe("One");
  });

  it.each([["a modal one", false], ["one in a portal", true]])("has a page's open dialog go with it at once, and takes focus to the new title: %s", async (_, portal) => {
    await show(screen("One", {}, [node("asks", "App.Asks", { portal })]));
    expect(document.querySelectorAll('dialog[open], [role="dialog"]')).toHaveLength(1);
    await show(screen("Two"));
    expect(pages()).toEqual([pageOf("Two")]);
    expect(document.querySelectorAll('dialog, [role="dialog"]')).toHaveLength(0);
    expect(document.activeElement).toBe(titleOf(pageOf("Two")));
  });

  it("goes on through an update of the new page, also with that page's own dialog open, and leaves focus where a person put it", async () => {
    await show(screen("One"));
    await show(screen("Two"));
    hold();
    const button = pageOf("Two").querySelector("button")!;
    button.focus();
    await show(screen("Two", {}, [node("Two-button", "Screen.Button", { label: "New words" })]));
    expect(pages()).toHaveLength(2);
    expect(button.textContent).toBe("New words");
    await end();
    expect(document.activeElement).toBe(button);
    await show(screen("Three"));
    hold();
    await show(screen("Three", {}, [node("asks", "App.Asks")]));
    await show(screen("Three", { refreshing: true }, [node("asks", "App.Asks")]));
    expect(pages()).toHaveLength(2);
  });

  it("ends at once when a person asks for reduced motion", async () => {
    await show(screen("One"));
    await show(screen("Two"));
    hold();
    await act(() => commands.emulateMedia({ reducedMotion: "reduce" }));
    // The browser tells the page a moment later. The fade is paused, so it can't have ended by itself.
    await expect.poll(() => pages().map((element) => titleOf(element).textContent)).toEqual(["Two"]);
  });

  it("gives the document the room of the current page's bar, also when the first one comes back", async () => {
    const one = screen("One", { title: "One ".repeat(400) });
    const room = () => document.documentElement.style.scrollPaddingTop;
    const bar = (index: number) => `${pages()[index]!.querySelector<HTMLElement>("header")!.offsetHeight}px`;
    await show(one);
    await show(screen("Two"));
    hold();
    expect(bar(0)).not.toBe(bar(1));
    await expect.poll(room).toBe(bar(1));
    await show(one);
    hold();
    await expect.poll(room).toBe(bar(0));
    // The page that leaves no longer has a say, also when its bar changes.
    pages()[1]!.querySelector<HTMLElement>("header")!.style.height = "321px";
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(room()).toBe(bar(0));
  });

  it("does not scroll a page that comes back as focus goes to its title, also where the app keeps room at the top", async () => {
    await show(tall("One"));
    window.scrollTo(0, 700);
    await show(tall("Two"));
    hold();
    const room = document.createElement("style");
    room.textContent = "html { scroll-padding-top: 200px !important; }";
    document.head.append(room);
    try {
      await show(tall("One"));
      expect(document.activeElement).toBe(titleOf(pageOf("One")));
      expect(window.scrollY).toBe(700);
    } finally {
      room.remove();
    }
  });

  it("puts the refresh symbol away when a page leaves in the middle of a pull", async () => {
    await show(screen("One", { refreshable: true }));
    const target = pageOf("One").querySelector("main")!;
    // A plain event, because desktop WebKit can't construct a Touch.
    const send = (type: string, clientY: number) => target.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches: [{ clientX: 200, clientY }] }));
    send("touchstart", 300);
    send("touchmove", 500);
    const symbol = pageOf("One").querySelector<HTMLElement>('[data-slot="ouro-screen-page-pull"]')!;
    expect([symbol.style.visibility, symbol.hasAttribute("data-armed")]).toEqual(["visible", true]);
    await show(screen("Two"));
    hold();
    expect([symbol.isConnected, symbol.style.visibility, symbol.hasAttribute("data-armed")]).toEqual([true, "hidden", false]);
  });

  it("replaces a page at once with an app's own part, also one with a prop called fadesIn", async () => {
    await show(screen("One"));
    await show(node("own", "App.Own", { fadesIn: true }));
    expect(pages()).toEqual([]);
    expect(host!.textContent).toBe("Mine");
  });

  it("lets a smooth scroll on the new page go on as the fade ends", async () => {
    await show(tall("One"));
    await show(tall("Two"));
    hold();
    window.scrollTo({ top: 2000, behavior: "smooth" });
    await expect.poll(() => window.scrollY).toBeGreaterThan(0);
    await end();
    await expect.poll(() => window.scrollY).toBe(2000);
  });

  it("starts each page afresh with reduced motion, and takes a screen reader to each one's title", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    await show(screen("One"));
    for (const title of ["Two", "Three"]) {
      const before = pages()[0];
      await show(screen(title));
      expect(pages()).toHaveLength(1);
      expect(pages()[0]).not.toBe(before);
      expect(document.activeElement).toBe(titleOf(pageOf(title)));
      expect(titleOf(pageOf(title)).tabIndex).toBe(-1);
      expect(fades()).toEqual([]);
    }
  });

  it("hands a part that two pages share on to the next one in an ordinary change, and not in a fade", async () => {
    const shared = [node("name", "App.Field")];
    const field = () => pages().at(-1)!.querySelector("input")!;
    await show(screen("One", {}, shared));
    await userEvent.type(field(), "Kip");
    await show(screen("Two", { fadesIn: false }, shared));
    expect(field().value).toBe("Kip");
    await show(screen("Three", {}, shared));
    hold();
    expect(field().value).toBe("");
  });

  it("leaves an ordinary change of page as it was: the new one starts at its top, and no focus moves", async () => {
    await show(tall("One", { fadesIn: false }));
    window.scrollTo(0, 700);
    await show(tall("Two", { fadesIn: false }));
    expect(pages()).toHaveLength(1);
    expect(window.scrollY).toBe(0);
    expect(document.activeElement).toBe(document.body);
  });
});
