import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import source from "./fixtures/a2ui/screen/screens.cases.json?raw";
import { OuroScreen, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

interface EventCase { why: string; screen: string; drawn?: string; event: Parameters<OuroScreenProps["onEvent"]>[0]; problems: { path: string; message: string }[] }
const cases: { screens: Record<string, ComposedNode>; events: EventCase[] } = JSON.parse(source);
const nodes = (tree: ComposedNode): ComposedNode[] => [tree, ...tree.children.flatMap(nodes)];
const events = cases.events.filter((item) => {
  const drawn = nodes(cases.screens[item.drawn ?? item.screen]!);
  return drawn.some((node) => node.id === item.event.id && node.component === "Screen.Sheet")
    && !drawn.some((node) => node.component === "Screen.EmojiPicker");
});
const catalog = screenCatalog();
const hosts: HTMLElement[] = [];
const roots: Root[] = [];

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
});

describe("OuroScreen's released native sheet cases", () => {
  it.each(events)("$why", async (item) => {
    const drawn = cases.screens[item.drawn ?? item.screen]!;
    const latest = cases.screens[item.screen]!;
    const target = nodes(drawn).find((node) => node.id === item.event.id)!;
    const onEvent = vi.fn<OuroScreenProps["onEvent"]>(() => latest);
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const publish = (tree: ComposedNode) => root.render(<OuroScreen catalog={catalog} tree={tree} onEvent={onEvent} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />);
    await act(async () => publish(drawn));
    const dialog = page.getByRole("dialog", { name: target.props.title as string });
    await expect.element(dialog).toBeVisible();
    const close = dialog.getByRole("button", { name: (target.props.closeLabel ?? "Close") as string, exact: true }).element();
    if (!(close instanceof HTMLButtonElement)) throw new Error("The released sheet case needs a native close button.");
    await act(async () => {
      close.click();
      flushSync(() => publish(latest));
    });
    if (item.problems.length) expect(onEvent).not.toHaveBeenCalled();
    else {
      expect(onEvent).toHaveBeenCalledTimes(1);
      expect(onEvent.mock.calls[0]![0]).toMatchObject(item.event);
    }
  });
});
