import { useEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { OuroScreen, type OuroScreenPartProps, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import caseText from "@/test/fixtures/a2ui/screen/screens.cases.json?raw";

interface Step { do: { screen?: string; reducedMotion?: boolean; ends?: boolean }; pages: string[]; current: string; focus?: string | null; uses: string[] }

// As text: Vite's own JSON reader stops at the depth of one of its trees.
const cases = JSON.parse(caseText) as { fades: { why: string; steps: Step[] }[]; screens: Record<string, ComposedNode> };

/** Cases that need a part the web doesn't draw yet, and what they need. Take one out when it does. */
const notYet = new Map([
  ["A page that shows something in it: focus goes there and skips the title", "show"],
  ["From the last question to the tabs", "Screen.Tabs"],
  ["A second page during a fade fades in over both", "Screen.Tabs"],
  ["A third page after going back: the one fading out stays as it is, and doesn't come up again", "Screen.Tabs"],
  ["A page that comes back before it has gone keeps what was typed, and afterwards it starts afresh", "Screen.TextField"],
  ["A page with no bar: focus goes to the page itself, and its footer can be used from the first moment", "hideTitle and footer"],
  ["A page with no bar and a heading of its own: focus goes to the heading", "hideTitle and footer"],
]);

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

const catalog = screenCatalog({ "App.Field": { description: "A field.", props: {} }, "App.Tall": { description: "Something tall.", props: {} } });
const components = { "App.Field": Field, "App.Tall": () => <div style={{ height: 3000 }} /> };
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

/** Stops every fade at a part of its time, so a slow machine can't end it while a test looks. */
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
  await act(async () => root?.unmount());
  root = undefined;
  host?.remove();
  onEvent.mockReset();
  left.mockReset();
  window.scrollTo(0, 0);
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

describe("core's fades", () => {
  it("has every case here or in the list of those to come", () => {
    const names = cases.fades.map(({ why }) => why);
    expect([...notYet.keys()].filter((why) => !names.includes(why))).toEqual([]);
  });

  it.each(cases.fades.filter(({ why }) => !notYet.has(why)))("$why", async ({ steps }) => {
    const focused = vi.fn((event: FocusEvent) => (event.target as HTMLElement).textContent);
    document.addEventListener("focusin", focused);
    try {
      let current: ComposedNode | undefined;
      for (const step of steps) {
        focused.mockClear();
        if (step.do.screen) {
          current = cases.screens[step.do.screen]!;
          await show(current);
          hold();
        } else if (step.do.ends) await end();
        else await act(() => commands.emulateMedia({ reducedMotion: "reduce" }));
        await expect.poll(() => pages().length).toBe(step.pages.length);
        const now = pages()[step.pages.indexOf(step.current)]!;
        expect(titleOf(now).textContent).toBe(current!.props.title);
        expect(pages().filter((element) => !element.inert)).toEqual([now]);
        expect([...now.querySelectorAll("[data-ouro-screen-node]")].map((element) => element.getAttribute("data-ouro-screen-node"))).toEqual(step.uses);
        if (step.focus !== undefined) expect(focused.mock.results.map(({ value }) => value as string)).toEqual(step.focus === null ? [] : [current!.props.title]);
        if (step.focus) expect(document.activeElement).toBe(titleOf(now));
        const at = document.activeElement as HTMLElement;
        expect([...host!.querySelectorAll("button")].filter((button) => {
          button.focus();
          return document.activeElement === button;
        }).map((button) => now.contains(button))).toEqual(step.uses.map(() => true));
        if (at === document.body) (document.activeElement as HTMLElement).blur();
        else at.focus();
      }
    } finally {
      document.removeEventListener("focusin", focused);
    }
  });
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

  it("starts each page afresh with reduced motion, and takes a screen reader to each one's title", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    await show(screen("One"));
    for (const title of ["Two", "Three"]) {
      const before = pages()[0];
      await show(screen(title));
      expect(pages()).toHaveLength(1);
      expect(pages()[0]).not.toBe(before);
      expect(document.activeElement).toBe(titleOf(pageOf(title)));
      expect(fades()).toEqual([]);
    }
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
