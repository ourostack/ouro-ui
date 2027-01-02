import { createContext, useContext, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import source from "@/test/fixtures/a2ui/screen/screens.cases.json?raw";
import { Dialog } from "@/registry/ouro/components/ouro/dialog/dialog";
import { OuroScreen, type OuroScreenPartProps, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

type Message = Parameters<OuroScreenProps["onEvent"]>[0];
interface EventCase { why: string; screen: string; drawn?: string; event: Message; problems: { path: string; message: string }[] }
const cases: { screens: Record<string, ComposedNode>; events: EventCase[]; parts: NonNullable<Parameters<typeof screenCatalog>[0]> } = JSON.parse(source);
const screens = cases.screens;
const events = cases.events.filter((item) => screens[item.screen]!.component === "Screen.TabView" && ["select", "press"].includes(item.event.event));
const catalog = screenCatalog({ "App.Sheet": cases.parts["App.Sheet"]! });
const hosts: HTMLElement[] = [];
const roots: Root[] = [];
const TopSheet = createContext<string | undefined>(undefined);

function Question({ node, children, emit }: OuroScreenPartProps) {
  const top = useContext(TopSheet);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const open = ready && top === node.id;
  return <Dialog title={node.props.title as string} open={open} onOpenChange={(open) => { if (!open) emit("close"); }}>{children}</Dialog>;
}

const nodes = (tree: ComposedNode): ComposedNode[] => [tree, ...tree.children.flatMap(nodes)];
const components = { "App.Sheet": Question };

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
});

describe("OuroScreen's released native tab cases", () => {
  it.each(events)("$why", async (item) => {
    const drawn = screens[item.drawn ?? item.screen]!;
    const latest = screens[item.screen]!;
    const current = drawn.props.current;
    const requested = item.event.event === "select" ? item.event.value?.tab : undefined;
    const goingBack = item.event.event === "select" && requested === current && item.problems.length === 0;
    let release!: (tree: ComposedNode) => void;
    let seed = goingBack;
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => {
      if (!seed) return latest;
      seed = false;
      return new Promise<ComposedNode>((resolve) => { release = resolve; });
    });
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const publish = (tree: ComposedNode) => {
      const current = tree.children.find((tab) => tab.id === tree.props.current)!;
      const top = nodes(current).filter((node) => node.component === "App.Sheet").at(-1)?.id;
      root.render(<TopSheet value={top}><OuroScreen catalog={catalog} components={components} tree={tree} onEvent={onEvent} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} /></TopSheet>);
    };
    await act(async () => publish(drawn));

    const shown = drawn.children.find((tab) => tab.id === current)!;
    const top = nodes(shown).filter((node) => node.component === "App.Sheet").at(-1);
    if (top) {
      await expect.element(page.getByRole("dialog", { name: top.props.title as string })).toBeVisible();
    }
    if (goingBack) {
      const other = drawn.children.find((tab) => tab.id !== current && tab.children.length > 0)!;
      await userEvent.click(host.querySelector<HTMLButtonElement>(`[data-tab="${CSS.escape(other.id)}"]`)!);
      expect(onEvent).toHaveBeenCalledTimes(1);
    }

    let button: HTMLElement;
    if (item.event.event === "select") {
      if (typeof requested !== "string") throw new Error("The released tab case needs a requested tab.");
      const target = host.querySelector<HTMLButtonElement>(`[data-tab="${CSS.escape(requested)}"]`);
      if (!target) {
        expect(item.problems.length).toBeGreaterThan(0);
        expect(onEvent).not.toHaveBeenCalled();
        return;
      }
      button = target;
    } else {
      const target = nodes(drawn).find((node) => node.id === item.event.id)!;
      const element = page.getByRole("button", { name: target.props.label as string, exact: true }).element();
      if (!(element instanceof HTMLButtonElement)) throw new Error("The released press case needs a native button.");
      button = element;
    }
    await act(async () => {
      button.click();
      flushSync(() => publish(latest));
    });
    if (goingBack) await act(async () => release(latest));
    const sent = onEvent.mock.calls.slice(goingBack ? 1 : 0);
    if (item.problems.length) expect(sent).toEqual([]);
    else {
      expect(sent).toHaveLength(1);
      expect(sent[0]![0]).toMatchObject(item.event);
    }
  });
});
