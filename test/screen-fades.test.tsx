import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { OuroScreen, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import caseText from "./fixtures/a2ui/screen/screens.cases.json?raw";

interface Step { do: { screen?: string; type?: { id: string; text: string }; reducedMotion?: boolean; ends?: boolean }; pages: string[]; current: string; focus?: string | null; uses: string[]; typed?: Record<string, string> }

// As text: Vite's own JSON reader stops at the depth of one of its trees.
const cases = JSON.parse(caseText) as { fades: { why: string; steps: Step[] }[]; screens: Record<string, ComposedNode> };

/** Cases that need a part the web doesn't draw yet, and what they need. Take one out when it does. */
const notYet = new Map([
  ["A page that shows something in it: focus goes there and skips the title", "show"],
  ["From the last question to the tabs", "Screen.Tabs"],
  ["A second page during a fade fades in over both", "Screen.Tabs"],
  ["A third page after going back: the one fading out stays as it is, and doesn't come up again", "Screen.Tabs"],
]);

const catalog = screenCatalog();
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
  await act(async () => root!.render(<OuroScreen catalog={catalog} tree={tree} onEvent={onEvent} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />));
}

const pages = () => [...host!.querySelectorAll<HTMLElement>('[data-slot="ouro-screen-page"]')];
const nodeOf = (id: string) => pages().map((element) => element.querySelector<HTMLElement>(`[data-ouro-screen-node="${id}"]`)).find(Boolean)!;
/** What a case calls the page itself: its title, or the page where it hides that. */
const startOf = (element: HTMLElement) => element.querySelector<HTMLElement>('[data-slot="ouro-screen-page-title"]') ?? element.querySelector<HTMLElement>("main")!;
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
  window.scrollTo(0, 0);
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

describe("core's fades", () => {
  it("has every case here or in the list of those to come", () => {
    const names = cases.fades.map(({ why }) => why);
    expect([...notYet.keys()].filter((why) => !names.includes(why))).toEqual([]);
  });

  it.each(cases.fades.filter(({ why }) => !notYet.has(why)))("$why", async ({ steps }) => {
    const focused = vi.fn((event: FocusEvent) => event.target);
    document.addEventListener("focusin", focused);
    try {
      let current: ComposedNode | undefined;
      for (const step of steps) {
        focused.mockClear();
        if (step.do.screen) {
          current = cases.screens[step.do.screen]!;
          await show(current);
          hold();
        } else if (step.do.type) {
          const { id, text } = step.do.type;
          await act(() => userEvent.fill(nodeOf(id), text));
        } else if (step.do.ends) await end();
        else await act(() => commands.emulateMedia({ reducedMotion: "reduce" }));
        await expect.poll(() => pages().length).toBe(step.pages.length);
        const now = pages()[step.pages.indexOf(step.current)]!;
        expect(document.title).toBe(current!.props.title);
        expect(pages().filter((element) => !element.inert)).toEqual([now]);
        expect([...now.querySelectorAll("[data-ouro-screen-node]")].map((element) => element.getAttribute("data-ouro-screen-node"))).toEqual(step.uses);
        for (const [id, text] of Object.entries(step.typed ?? {})) expect((nodeOf(id) as HTMLInputElement).value).toBe(text);
        const goal = step.focus && (step.focus === step.current ? startOf(now) : nodeOf(step.focus) ?? now.querySelector("h1"));
        if (step.focus !== undefined) expect(focused.mock.results.map(({ value }) => value as EventTarget)).toEqual(goal ? [goal] : []);
        if (goal) expect(document.activeElement).toBe(goal);
        const named = current!.children.find(({ id, component }) => id === step.focus && component === "Heading");
        if (named) expect(goal).toHaveTextContent(named.props.text as string);
        const at = document.activeElement as HTMLElement;
        expect([...host!.querySelectorAll<HTMLElement>("button, input")].filter((control) => {
          control.focus();
          return document.activeElement === control;
        }).map((control) => now.contains(control))).toEqual(step.uses.map(() => true));
        if (at === document.body) (document.activeElement as HTMLElement).blur();
        else at.focus();
      }
    } finally {
      document.removeEventListener("focusin", focused);
    }
  });
});
