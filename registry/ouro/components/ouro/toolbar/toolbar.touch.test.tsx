import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Toolbar, type ToolbarEntry } from "@/registry/ouro/components/ouro/toolbar/toolbar";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { rotate } from "@/registry/ouro/lib/ouro/testing/rotate";

// Runs in the `touch` project: Chromium as a 390x844 phone with a coarse pointer.

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(async () => {
  await rotate(390, 844);
  await act(async () => root?.unmount());
  host?.remove();
});

// On a tablet Button steps down where Toggle keeps its touch height, so a bar that mixes them has two heights to settle.
it.each(["sm", "md", "lg"] as const)("Toolbar keeps the space even round a floating bar's ends on a touch tablet, with toggles between buttons, at %s", async (size) => {
  await rotate(820, 1180);
  const items: ToolbarEntry[] = [{ label: "Share" }, { type: "toggle", label: "Mute" }, { label: "Leave" }];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<Toolbar label="Call controls" className="w-fit" floating size={size} items={items} end={<div><Button>Join</Button></div>} />));
  const toolbar = host.querySelector('[role="toolbar"]')!;
  const buttons = [...toolbar.querySelectorAll("button")];
  const space = parseFloat(getComputedStyle(toolbar).paddingTop);
  expect(buttons.map((button) => button.getBoundingClientRect().height)).toEqual(buttons.map(() => ({ sm: 36, md: 44, lg: 48 })[size]));
  const [bar, first, last] = [toolbar, buttons[0]!, buttons.at(-1)!].map((el) => el.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect];
  for (const inset of [first.left - bar.left, first.top - bar.top, bar.right - last.right, last.top - bar.top]) expect(inset).toBeCloseTo(space, 1);
  const radius = (el: Element) => Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius), el.getBoundingClientRect().height / 2);
  for (const button of buttons) expect(radius(toolbar), button.textContent!).toBeCloseTo(radius(button) + space, 1);
});
