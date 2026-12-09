import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Command } from "@/registry/ouro/components/ouro/command/command";
import { loadSheet } from "@/registry/ouro/components/ouro/sheet/sheet-loader";

// Runs in the `touch` project. In a file of its own, so the sheet's code is held until this test lets it arrive.

let root: Root | undefined;
const host = document.createElement("div");
afterEach(async () => {
  await act(() => root?.unmount());
  host.remove();
});

it("shows a Command trigger busy and pressed while a tap waits for the sheet's code, then opens as a sheet", async () => {
  let arrive!: () => void;
  const held = new Promise<void>((resolve) => (arrive = resolve));
  const loading = loadSheet(async () => {
    await held;
    return import("@/registry/ouro/components/ouro/sheet/sheet-lazy");
  });
  document.body.append(host);
  root = createRoot(host);
  await act(() => root!.render(<Command title="Command palette" trigger={<Button>Search</Button>} items={[{ label: "Recipes", items: [{ label: "Soup", onSelect: () => {} }] }]} />));
  const trigger = () => host.querySelector<HTMLElement>('[data-ouro="button"]')!;
  await commands.tap('[data-ouro="button"]');
  await expect.poll(() => trigger().getAttribute("aria-busy")).toBe("true");
  expect(document.querySelector("[data-ouro-presentation]")).toBeNull();
  // The wash fades over a set time; drawing it with no transition reads the value the state rule sets.
  (trigger() as HTMLElement).style.transition = "none";
  await expect.poll(() => getComputedStyle(trigger()).getPropertyValue("--ouro-state")).toBe("14%");
  arrive();
  await act(() => loading);
  await expect.poll(() => document.querySelector("[data-ouro-presentation]")?.getAttribute("data-ouro-presentation")).toBe("sheet");
  expect(trigger().hasAttribute("aria-busy")).toBe(false);
});
