import { useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { commands, page } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { ModelPicker, type ModelPickerModels } from "@/registry/ouro/components/ouro/model-picker/model-picker";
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
  host.style.padding = "24px";
  document.body.append(host);
  nodes.push(host);
  root = createRoot(host);
  await act(async () => root!.render(node));
  return host;
}

const models: ModelPickerModels = [
  { value: "mini", name: "GPT-6 mini", badge: "0x" },
  { value: "sonnet", name: "Claude Sonnet 5", description: "Best for code", badge: "1x" },
];

function Kept() {
  const [model, setModel] = useState("mini");
  return <ModelPicker label="Model" models={models} value={model} onValueChange={setModel} />;
}

it("gives its button a 44px target to a finger, and is 44px tall in a Composer", async () => {
  expect(matchMedia("(pointer: coarse)").matches).toBe(true);
  const host = await render(
    <>
      <Kept />
      <Composer label="Ask your agent" onSend={() => {}} actions={<Kept />} />
    </>,
  );
  const [alone, inComposer] = [...host.querySelectorAll<HTMLElement>('[data-ouro-part="trigger"]')];
  const target = alone!.querySelector("[data-ouro-touch-target]")!.getBoundingClientRect();
  expect(target.height).toBeGreaterThanOrEqual(44);
  expect(target.width).toBeGreaterThanOrEqual(44);
  expect(inComposer!.getBoundingClientRect().height).toBeCloseTo(44, 0);
});

it("opens as a bottom sheet headed by its label, with 44px rows, and a tap chooses and closes", async () => {
  const host = await render(<Kept />);
  expect(host.querySelector('[data-ouro-part="trigger"]')).not.toBeNull();
  await commands.tap('[data-ouro-part="trigger"]');
  const sheet = () => document.querySelector<HTMLElement>('[data-ouro="model-picker-popup"][data-open][data-ouro-presentation="sheet"]');
  await expect.poll(() => sheet()).not.toBeNull();
  await expect.poll(() => Math.round(sheet()!.getBoundingClientRect().bottom)).toBe(innerHeight);
  expect(sheet()!.textContent).toMatch(/^Model/);
  // A sheet takes no width of its own: the screen's.
  expect(getComputedStyle(sheet()!).maxWidth).toBe("none");
  expect(document.querySelector('[data-slot="model-picker-backdrop"]')).not.toBeNull();
  const row = page.getByRole("option", { name: /^Claude Sonnet 5/ }).element();
  expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  await expect.poll(() => sheet()!.hasAttribute("data-starting-style")).toBe(false);
  await commands.tap('[data-ouro-part="option"] >> nth=1');
  await expect.poll(() => document.querySelector('[data-ouro="model-picker-popup"][data-open]')).toBeNull();
  await expect.element(page.getByRole("combobox", { name: "Model" })).toHaveTextContent("Claude Sonnet 5");
});
