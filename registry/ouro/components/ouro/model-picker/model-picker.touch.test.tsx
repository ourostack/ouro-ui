import { lastInput } from "@/registry/ouro/lib/ouro/last-input";
import { useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { ModelPicker, type ModelPickerModels } from "@/registry/ouro/components/ouro/model-picker/model-picker";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { settled } from "@/registry/ouro/lib/ouro/testing/settled";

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

/** Eight models: enough for the search. */
const eight: ModelPickerModels = [...models, ...["Auto", "GPT-6", "Claude Opus 5", "Gemini 4", "Grok 4", "MAI Code 2"].map((name) => ({ value: name.toLowerCase(), name }))];

function Kept({ list = models }: { list?: ModelPickerModels }) {
  const [model, setModel] = useState("mini");
  return <ModelPicker label="Model" models={list} value={model} onValueChange={(next) => setModel(next)} />;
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
  const row = page.getByRole("menuitemradio", { name: /^Claude Sonnet 5/ }).element();
  expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  await expect.poll(() => sheet()!.hasAttribute("data-starting-style")).toBe(false);
  await commands.tap('[data-ouro-part="option"] >> nth=1');
  await expect.poll(() => document.querySelector('[data-ouro="model-picker-popup"][data-open]')).toBeNull();
  await expect.element(page.getByRole("button", { name: /^Model, Claude Sonnet 5/ })).toBeVisible();
});

it("has no search row in the sheet of a list of seven models", async () => {
  await render(<Kept list={eight.slice(0, 7)} />);
  await commands.tap('[data-ouro-part="trigger"]');
  const sheet = () => document.querySelector<HTMLElement>('[data-ouro="model-picker-popup"][data-open][data-ouro-presentation="sheet"]');
  await expect.poll(() => sheet()).not.toBeNull();
  expect(page.getByRole("menuitemradio").elements()).toHaveLength(7);
  expect(sheet()!.querySelector('[data-slot="model-picker-search"]')).toBeNull();
});

it("puts the search at the top of the sheet, 44px tall with 16px text, and leaves the keyboard down until it is tapped", async () => {
  await render(<Kept list={eight} />);
  const trail: string[] = [];
  document.addEventListener("focusin", (e) => trail.push(`${(e.target as Element).tagName}.${(e.target as Element).getAttribute("data-ouro-part")} hasFocus=${document.hasFocus()} t=${Math.round(performance.now())} ${new Error().stack?.split("\n").slice(2, 9).join(" | ")}`), true);
  await commands.tap('[data-ouro-part="trigger"]');
  const sheet = () => document.querySelector<HTMLElement>('[data-ouro="model-picker-popup"][data-open][data-ouro-presentation="sheet"]');
  const search = () => document.querySelector<HTMLInputElement>('[data-ouro-part="search"]')!;
  await expect.poll(() => sheet()).not.toBeNull();
  await settled(sheet);
  await new Promise((r) => setTimeout(r, 1500));
  if (document.activeElement !== sheet()) throw new Error(`DIAG last=${lastInput()} ${trail.join(" ;; ")}`);
  // The sheet takes focus, not the search, so the keyboard does not cover the list.
  await expect.poll(() => document.activeElement).toBe(sheet());
  const box = search().closest('[data-slot="model-picker-search"]')!.getBoundingClientRect();
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(getComputedStyle(search()).fontSize).toBe("16px");
  // Dimmed behind, as the short list's sheet is.
  expect(document.querySelector('[data-slot="model-picker-backdrop"]')).not.toBeNull();
  // Under the sheet's heading, over the rows.
  expect(box.top).toBeGreaterThanOrEqual(sheet()!.querySelector('[data-slot="model-picker-title"]')!.getBoundingClientRect().bottom);
  expect(box.bottom).toBeLessThanOrEqual(page.getByRole("menuitemradio").elements()[0]!.getBoundingClientRect().top);
  await commands.tap('[data-ouro-part="search"]');
  await expect.poll(() => document.activeElement).toBe(search());
  await userEvent.keyboard("sonnet");
  await expect.poll(() => page.getByRole("menuitemradio").elements().length).toBe(1);
  await commands.tap('[data-ouro-part="option"]');
  await expect.poll(() => document.querySelector('[data-ouro="model-picker-popup"][data-open]')).toBeNull();
  await expect.element(page.getByRole("button", { name: /^Model, Claude Sonnet 5/ })).toBeVisible();
});

it("opens the effort list as a bottom sheet from its row, headed by its label, with a Back row and no search", async () => {
  const efforts: ModelPickerModels = [{ value: "sonnet", name: "Claude Sonnet 5", efforts: ["low", "high"] }];
  await render(<ModelPicker label="Model" models={efforts} defaultValue="sonnet" />);
  await commands.tap('[data-ouro-part="trigger"]');
  await expect.poll(() => document.querySelector('[data-ouro-part="effort"]')).not.toBeNull();
  await commands.tap('[data-ouro-part="effort"]');
  const sheet = () => [...document.querySelectorAll<HTMLElement>('[data-ouro="model-picker-popup"][data-open][data-ouro-presentation="sheet"]')].at(-1) ?? null;
  await expect.poll(() => sheet()?.querySelector('[data-ouro-part="effort-option"]')).not.toBeNull();
  await expect.poll(() => Math.round(sheet()!.getBoundingClientRect().bottom)).toBe(innerHeight);
  expect(sheet()!.querySelector('[data-slot="model-picker-title"]')!.textContent).toBe("Effort");
  expect(getComputedStyle(sheet()!).maxWidth).toBe("none");
  expect(sheet()!.querySelector('[data-ouro-part="search"]')).toBeNull();
  const back = sheet()!.querySelector<HTMLElement>('[data-ouro-part="back"]')!;
  expect(back.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  await expect.poll(() => sheet()!.hasAttribute("data-starting-style")).toBe(false);
  await commands.tap('[data-ouro-part="back"]');
  await expect.poll(() => sheet()!.querySelector('[data-ouro-part="effort-option"]')).toBeNull();
  await commands.tap('[data-ouro-part="effort"]');
  await expect.poll(() => sheet()?.querySelector('[data-ouro-part="effort-option"]')).not.toBeNull();
  await settled(sheet);
  await commands.tap('[data-ouro-part="effort-option"] >> nth=1');
  await expect.poll(() => document.querySelector('[data-ouro="model-picker-popup"][data-open]')).toBeNull();
  await expect.element(page.getByRole("button", { name: "Model, Claude Sonnet 5, High" })).toBeVisible();
});

it("draws the footer at the foot of the sheet, under the rows and inside the screen, in the short list and the one with a search", async () => {
  for (const list of [models, eight]) {
    await render(<ModelPicker label="Model" models={list} defaultValue="mini" footer="~12k of ~200k tokens, estimated" />);
    await commands.tap('[data-ouro-part="trigger"]');
    const sheet = () => document.querySelector<HTMLElement>('[data-ouro="model-picker-popup"][data-open][data-ouro-presentation="sheet"]');
    await expect.poll(() => sheet()).not.toBeNull();
    await expect.poll(() => Math.round(sheet()!.getBoundingClientRect().bottom)).toBe(innerHeight);
    const line = sheet()!.querySelector<HTMLElement>('[data-slot="model-picker-footer"]')!;
    expect(line.textContent).toBe("~12k of ~200k tokens, estimated");
    expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(sheet()!.querySelector('[data-slot="model-picker-list"]')!.getBoundingClientRect().bottom - 0.5);
    expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => document.querySelector('[data-ouro="model-picker-popup"][data-open]')).toBeNull();
    await act(async () => root!.unmount());
  }
});
