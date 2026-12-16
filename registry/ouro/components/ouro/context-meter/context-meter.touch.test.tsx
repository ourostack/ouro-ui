import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { commands, page } from "vitest/browser";
import { ContextMeter } from "@/registry/ouro/components/ouro/context-meter/context-meter";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Runs in the `touch` project: Chromium as a 390x844 phone with a coarse pointer.

let root: Root | undefined;
const nodes: Element[] = [];
afterEach(async () => {
  await act(async () => root?.unmount());
  for (const node of nodes.splice(0)) node.remove();
});

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.padding = "240px 24px 24px";
  document.body.append(host);
  nodes.push(host);
  root = createRoot(host);
  await act(async () => root!.render(node));
  return host;
}

it("gives a finger a 44px target, and a tap opens the details a tooltip could not", async () => {
  expect(matchMedia("(pointer: coarse)").matches).toBe(true);
  const host = await render(<ContextMeter used={48000} limit={200000} breakdown={[{ label: "Tools", tokens: 9000 }]} />);
  const button = host.querySelector<HTMLElement>('[data-ouro-part="trigger"]')!;
  const box = button.getBoundingClientRect();
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  await commands.tap('[data-ouro-part="trigger"]');
  await expect.element(page.getByRole("dialog", { name: "Context window" })).toBeVisible();
  expect(page.getByRole("dialog", { name: "Context window" }).element().querySelector("p")!.textContent).toBe("48K of 200K tokens (24%)");
});
