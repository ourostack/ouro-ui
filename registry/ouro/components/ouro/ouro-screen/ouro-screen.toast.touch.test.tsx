import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { commands, page } from "vitest/browser";
import { OuroScreen } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode, type ScreenEventMessage } from "@/registry/ouro/lib/ouro/a2ui-core";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

let root: Root | undefined;
let host: HTMLElement;
afterEach(async () => {
  await commands.touchStep({ type: "touchEnd" });
  await act(async () => root?.unmount());
  root = undefined;
  host?.remove();
});

it("Screen.Toast touch action and localized dismiss send their own terminal event", async () => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  const heard: ScreenEventMessage[] = [];
  const tree = (closeLabel: string): ComposedNode => ({
    id: "page", component: "Screen.Page", props: { title: "Recipes" }, children: [
      { id: "notice", component: "Screen.Toast", props: { message: "Recette supprimée", actionLabel: "Annuler", closeLabel }, children: [] },
    ],
  });
  let newest = tree("Fermer");
  const render = () => act(async () => root!.render(<OuroScreen catalog={screenCatalog({})} tree={newest} onEvent={(message) => { heard.push(message); return newest; }} onProblems={(found) => { throw new Error(JSON.stringify(found)); }} />));
  const tap = async (name: string) => {
    const control = page.getByRole("button", { name, exact: true });
    await expect.element(control).toBeVisible();
    await expect.poll(() => document.querySelector<HTMLElement>('[data-ouro="toast"]')!.getAnimations().length).toBe(0);
    const box = control.element().getBoundingClientRect();
    try {
      await commands.touchStep({ type: "touchStart", x: box.left + box.width / 2, y: box.top + box.height / 2 });
    } finally {
      await commands.touchStep({ type: "touchEnd" });
    }
  };
  await render();
  await tap("Annuler");
  await expect.poll(() => heard).toEqual([{ id: "notice", event: "action" }]);
  await render();
  expect(document.querySelector('[data-ouro="toast"]:not([data-ending-style])')).toBeNull();
  newest = tree("Dismiss");
  await render();
  await tap("Dismiss");
  await expect.poll(() => heard).toEqual([{ id: "notice", event: "action" }, { id: "notice", event: "close" }]);
});
