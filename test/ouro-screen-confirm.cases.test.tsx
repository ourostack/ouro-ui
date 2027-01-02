import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import source from "./fixtures/a2ui/screen/screens.cases.json?raw";
import { OuroScreen, type OuroScreenPartProps, type OuroScreenProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

type Message = Parameters<OuroScreenProps["onEvent"]>[0];
interface EventCase { why: string; screen: string; drawn?: string; event: Message; problems: { path: string; message: string }[] }
const cases: { screens: Record<string, ComposedNode>; events: EventCase[]; parts: NonNullable<Parameters<typeof screenCatalog>[0]> } = JSON.parse(source);
const nodes = (tree: ComposedNode): ComposedNode[] => [tree, ...tree.children.flatMap(nodes)];
const events = cases.events.filter((item) => nodes(cases.screens[item.drawn ?? item.screen]!).some((node) => node.id === item.event.id && node.component === "Screen.ConfirmDialog"));
const catalog = screenCatalog(cases.parts);
const components = { "App.Panel": ({ node, children }: OuroScreenPartProps) => <section aria-label={node.props.title as string}>{children}</section> };
const hosts: HTMLElement[] = [];
const roots: Root[] = [];

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
});

describe("OuroScreen's released native confirmation cases", () => {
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
    const publish = (tree: ComposedNode) => root.render(<OuroScreen catalog={catalog} components={components} tree={tree} onEvent={onEvent} onProblems={(problems) => { throw new Error(JSON.stringify(problems)); }} />);
    await act(async () => publish(drawn));
    const dialog = page.getByRole("alertdialog", { name: target.props.title as string });
    if (page.getByRole("alertdialog").elements().length && dialog.elements().length === 0) {
      expect(item.problems.length).toBeGreaterThan(0);
      expect(onEvent).not.toHaveBeenCalled();
      return;
    }
    await expect.element(dialog).toBeVisible();
    const label = item.event.event === "confirm" ? target.props.confirmLabel : target.props.cancelLabel ?? "Cancel";
    const button = page.getByRole("button", { name: label as string, exact: true }).element();
    if (!(button instanceof HTMLButtonElement)) throw new Error("The released confirmation case needs a native button.");
    await act(async () => {
      button.click();
      flushSync(() => publish(latest));
    });
    if (item.problems.length) expect(onEvent).not.toHaveBeenCalled();
    else {
      expect(onEvent).toHaveBeenCalledTimes(1);
      expect(onEvent.mock.calls[0]![0]).toMatchObject(item.event);
    }
  });
});
