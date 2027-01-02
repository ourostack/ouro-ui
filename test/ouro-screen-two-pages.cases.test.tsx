import { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { OuroScreen, type OuroScreenPartProps, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { screenCatalog, screenTreeProblems, twoPagesLayout, type ComposedNode, type PagesRoom, type ScreenPart } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import spec from "./fixtures/hx-components/two-pages.spec.json";
import casesSource from "./fixtures/a2ui/screen/screens.cases.json?raw";

const cases = JSON.parse(casesSource) as {
  parts: Record<string, ScreenPart>;
  trees: { why: string; tree: ComposedNode; problems: ReturnType<typeof screenTreeProblems> }[];
  layouts: { why: string; pages: { first: string; second: string; main: string; top?: string }; room: PagesRoom; places: ReturnType<typeof twoPagesLayout> }[];
  changes: { why: string; screen: string; steps: { do: { room?: PagesRoom; props?: ComposedNode["props"]; type?: { id: string; text: string } }; reads: string[]; typed: Record<string, string>; focus: string | null }[] }[];
};

const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const catalog = screenCatalog(cases.parts as unknown as Record<string, ScreenPart>);
const hosts: HTMLElement[] = [];
const roots: Root[] = [];
const book: PagesRoom = { width: 951, height: 669, fold: { runs: "upright", from: 475, to: 476, bent: false } };
const tabletop: PagesRoom = { width: 669, height: 951, fold: { runs: "across", from: 475, to: 476, bent: true } };

function reported(room: PagesRoom): OuroScreenProps["fold"] {
  const fold = room.fold;
  if (!fold) return undefined;
  return {
    hinge: fold.bent ? { kind: "partiallyOpen", angleDegrees: 90 } : { kind: "fullyOpen" },
    regions: [{ isActive: fold.bent, frame: fold.runs === "upright"
      ? { x: fold.from, y: 0, width: fold.to - fold.from, height: room.height }
      : { x: 0, y: fold.from, width: room.width, height: fold.to - fold.from } }],
  };
}

function Note({ node: { props } }: OuroScreenPartProps) {
  const [value, setValue] = useState("");
  return <TextField label={props.label as string} value={value} onValueChange={setValue} />;
}

function tree(props: ComposedNode["props"], notes = false): ComposedNode {
  return node("both", "Screen.TwoPages", props, [
    node("wheel", "Screen.Page", { title: "Drop" }, [notes ? node("note", "App.Note", { label: "Note" }) : node("drop", "Screen.Button", { label: "Drop it" })]),
    node("feed", "Screen.Page", { title: "The Toilet" }, [notes ? node("find", "App.Note", { label: "Find" }) : node("share", "Screen.Button", { label: "Share" })]),
  ]);
}

async function mount(initial: ComposedNode, initialRoom: PagesRoom) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const render = async (next: ComposedNode, room = initialRoom) => {
    await page.viewport(room.width, room.height);
    await act(async () => root.render(<OuroScreen catalog={catalog} components={{ "App.Note": Note }} tree={next} fold={reported(room)} onEvent={() => next} onProblems={(found) => { throw new Error(JSON.stringify(found)); }} />));
    await expect.poll(() => host.querySelector<HTMLElement>('[data-slot="ouro-screen-two-pages"]')?.offsetHeight).toBe(room.height);
  };
  await render(initial);
  return { host, render };
}

const visible = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-two-page]")].filter((pane) => !pane.hidden).map((pane) => pane.dataset.twoPage);

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
  document.documentElement.classList.remove("dark");
});

describe("OuroScreen TwoPages core replay", () => {
  for (const appearance of ["light", "dark"]) {
    for (const sample of spec.cases) {
      it(`${sample.id} in ${appearance} replays the released name and keyboard order`, async () => {
        document.documentElement.classList.toggle("dark", appearance === "dark");
        const room = sample.id === "one-page" ? { width: 390, height: 844 } : sample.id === "above-and-below" ? tabletop : book;
        const { host } = await mount(tree(sample.props), room);
        expect(host.querySelector('[role="group"]')?.getAttribute("aria-label")).toBeNull();
        expect(page.getByRole("main", { name: sample.props.main === "feed" ? "The Toilet" : "Drop" }).elements()).toHaveLength(1);
        expect([...host.querySelectorAll<HTMLElement>("[data-two-page]")][0]!.dataset.twoPage).toBe(sample.props.main);
        for (const child of sample.agent.children) expect(page.getByRole(child.role as "button" | "heading", { name: child.name, exact: true }).elements()).toHaveLength(1);
        const stops = sample.focusOrder;
        page.getByRole("button", { name: stops[0]!.name, exact: true }).element().focus();
        for (const stop of stops.slice(1)) {
          await pressTab();
          expect(document.activeElement).toBe(page.getByRole("button", { name: stop.name, exact: true }).element());
        }
        if (sample.id === "one-page") expect(page.getByRole("button", { name: "Share" }).elements()).toHaveLength(0);
      });
    }
  }

  for (const sample of cases.trees.filter((sample) => JSON.stringify(sample.tree).includes("Screen.TwoPages"))) {
    it(`tree: ${sample.why}`, () => {
      expect(screenTreeProblems(catalog, sample.tree)).toEqual(sample.problems);
    });
  }

  for (const sample of cases.layouts) {
    it(`layout: ${sample.why}`, async () => {
      expect(twoPagesLayout(sample.pages, sample.room as PagesRoom)).toEqual(sample.places);
      // The tab column is platform-sized; arbitrary core column widths are replayed above.
      if ("tabs" in sample.room) return;
      const { host } = await mount(tree({ main: sample.pages.main, ...("top" in sample.pages && { top: sample.pages.top }) }), sample.room as PagesRoom);
      await expect.poll(() => visible(host)).toEqual(sample.places.map((place) => place.page));
      for (const place of sample.places) {
        const pane = host.querySelector<HTMLElement>(`[data-two-page="${place.page}"]`)!;
        expect(parseFloat(pane.style.insetInlineStart)).toBe(place.start);
        expect(parseFloat(pane.style.top)).toBe(place.top);
        expect(parseFloat(pane.style.width)).toBe(place.width);
        expect(parseFloat(pane.style.height)).toBe(place.height);
      }
    });
  }

  for (const sample of cases.changes.filter((sample) => sample.screen === "two pages")) {
    it(`real TextField changes: ${sample.why}`, async () => {
      let room: PagesRoom = book;
      let props: ComposedNode["props"] = { main: "wheel" };
      const mounted = await mount(tree(props, true), room);
      for (const step of sample.steps) {
        const change = step.do as { room?: PagesRoom; props?: ComposedNode["props"]; type?: { id: string; text: string } };
        if (change.room) room = change.room;
        if (change.props) props = change.props;
        if (change.room || change.props) await mounted.render(tree(props, true), room);
        if (change.type) await userEvent.fill(page.getByRole("textbox", { name: change.type.id === "note" ? "Note" : "Find", exact: true }), change.type.text);
        await expect.poll(() => visible(mounted.host)).toEqual(step.reads);
        for (const [id, value] of Object.entries(step.typed)) {
          expect(mounted.host.querySelector<HTMLInputElement>(`[data-two-page="${id === "note" ? "wheel" : "feed"}"] input`)!.value).toBe(value);
        }
        const expectedFocus = step.focus === "note" ? "Note" : step.focus === "find" ? "Find" : step.focus === "wheel" ? "Drop" : step.focus === "feed" ? "The Toilet" : null;
        if (expectedFocus) await expect.poll(() => document.activeElement).toBe(page.getByRole(step.focus === "note" || step.focus === "find" ? "textbox" : "heading", { name: expectedFocus, exact: true }).element());
      }
    });
  }
});
