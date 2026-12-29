import { useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { ModelPicker, type ModelPickerModels, type ModelPickerProps } from "@/registry/ouro/components/ouro/model-picker/model-picker";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { mockInputMetrics } from "@/registry/ouro/lib/ouro/testing/fonts";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import { settled } from "@/registry/ouro/lib/ouro/testing/settled";
import { effortsOf } from "@/registry/ouro/components/ouro/model-picker/model-picker-styles";
import { itemFor } from "@/registry/ouro/components/ouro/inspector/inspector-styles";
import { holdPageAtPress } from "@/registry/ouro/lib/ouro/page-scroll-hold";

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.padding = "440px 24px 24px";
  host.style.maxWidth = "520px";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return {
    host,
    rerender: (next: ReactNode) => act(async () => root.render(next)),
    picker: () => host.querySelector<HTMLElement>('[data-ouro="model-picker"]')!,
    trigger: () => host.querySelector<HTMLElement>('[data-ouro-part="trigger"]')!,
  };
}

const models: ModelPickerModels = [
  {
    label: "Standard",
    models: [
      { value: "gpt-6-mini", name: "GPT-6 mini", description: "Fast for everyday tasks", badge: "0x" },
      { value: "haiku-5", name: "Claude Haiku 5", badge: "0.33x" },
    ],
  },
  {
    label: "Premium",
    models: [
      { value: "sonnet-5", name: "Claude Sonnet 5", badge: "1x", efforts: ["low", "medium", "high"], defaultEffort: "medium", contextWindows: ["200K", { value: "1m", name: "1M" }], defaultContextWindow: "200K" },
      { value: "gpt-6", name: "GPT-6", badge: "1x", efforts: ["low", "medium", "xhigh", { value: "t", name: "Turbo" }] },
      { value: "opus-5", name: "Claude Opus 5", badge: "Preview", disabledReason: "Needs a Pro plan" },
    ],
  },
];

/** Models from several providers, under headings. */
const providers: ModelPickerModels = [
  {
    label: "Anthropic",
    models: [
      { value: "opus", name: "Claude Opus 5", provider: "Anthropic", description: "Hard problems" },
      { value: "sonnet", name: "Claude Sonnet 5", provider: "Anthropic" },
    ],
  },
  {
    label: "OpenAI",
    models: [
      { value: "sol", name: "GPT-6.2 Sol", provider: "OpenAI", description: "Deep reasoning" },
      { value: "luna", name: "GPT-6 Luna", provider: "OpenAI" },
    ],
  },
  {
    label: "More",
    models: [
      { value: "gemini", name: "Gemini 4", provider: "Google" },
      { value: "grok", name: "Grok 4.7", provider: "xAI" },
      { value: "mai", name: "MAI Code 2", provider: "Microsoft" },
      { value: "auto", name: "Auto", provider: "Copilot" },
      { value: "medium", name: "Mistral Médium", provider: "Mistral" },
    ],
  },
];

/** The open menus, outermost first: a closed one can stay in the page. */
const popups = () => [...document.querySelectorAll<HTMLElement>('[data-ouro="model-picker-popup"][data-open]')];
const popup = () => popups().at(-1) ?? null;
const option = (name: string | RegExp) => page.getByRole("menuitemradio", { name });
const rowFor = (part: string) => document.querySelector<HTMLElement>(`[data-ouro-part="${part}"]`);
const search = () => document.querySelector<HTMLInputElement>('[data-ouro-part="search"]');
const shown = () => [...popup()!.querySelectorAll('[role="menuitemradio"] [data-slot="model-picker-name"]')].map((name) => name.textContent);
const headings = () => [...popup()!.querySelectorAll('[data-slot="model-picker-label"]')].map((heading) => heading.textContent);

/** Opens the picker's menu and waits until it has stopped scaling in, so a click lands on a row at rest. */
async function open(trigger: HTMLElement) {
  await userEvent.click(trigger);
  await settled(popup);
}

/** Opens a submenu from the menu's row. */
async function openRow(part: string) {
  await userEvent.click(rowFor(part)!);
  await expect.poll(() => popups().length).toBeGreaterThan(1);
  await settled(popup);
}

async function closed() {
  await expect.poll(() => popup()).toBeNull();
  await expect.poll(() => document.querySelector('[data-ouro="model-picker-popup"][data-ending-style]')).toBeNull();
}

/** A ModelPicker that keeps its own choice in state, as an app does. */
function Kept(props: Omit<ModelPickerProps, "value" | "onValueChange" | "label"> & { start?: string; onPick?: (value: string, effort: string | null, context: string | null) => void }) {
  const { start = "gpt-6-mini", onPick, ...rest } = props;
  const [model, setModel] = useState(start);
  return (
    <ModelPicker
      label="Model"
      {...rest}
      value={model}
      onValueChange={(value, effort, context) => {
        setModel(value);
        onPick?.(value, effort, context);
      }}
    />
  );
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
  vi.restoreAllMocks();
});

describe("ModelPicker", () => {
  it("is one button named by its label, the model and its effort, that shows the model's name and effort", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="sonnet-5" />);
    await expect.element(trigger()).toHaveAccessibleName("Model, Claude Sonnet 5, Medium");
    expect(trigger().querySelector('[data-slot="model-picker-value"]')!.textContent).toBe("Claude Sonnet 5");
    expect(trigger().querySelector('[data-slot="model-picker-effort"]')!.textContent).toBe("Medium");
    expect(trigger().querySelector('svg[data-slot="model-picker-chevron"]')).toBeNull();
    expect(Math.round(trigger().getBoundingClientRect().height)).toBe(matchMedia("(min-width: 640px) and (pointer: fine)").matches ? 28 : 44);
  });

  it("lists the models under their headings, each with its line and badge, and checks the chosen one", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" />);
    await open(trigger());
    expect(headings()).toEqual(["Standard", "Premium"]);
    expect(shown()).toEqual(["GPT-6 mini", "Claude Haiku 5", "Claude Sonnet 5", "GPT-6", "Claude Opus 5"]);
    const mini = option(/^GPT-6 mini/).element().textContent;
    expect(mini).toContain("Fast for everyday tasks");
    expect(mini).toContain("0x");
    await expect.element(option(/^Claude Haiku 5/)).toHaveAttribute("aria-checked", "true");
    await expect.element(option(/^GPT-6 mini/)).toHaveAttribute("aria-checked", "false");
  });

  it("opens its menu above the button, as a composer sits at the bottom of a chat", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" />);
    await open(trigger());
    expect(popup()!.getBoundingClientRect().bottom).toBeLessThanOrEqual(trigger().getBoundingClientRect().top + 1);
  });

  it("chooses a model with a click, calls onValueChange with its value, shows its name and closes", async () => {
    const picked = vi.fn();
    const { trigger } = await render(<Kept models={models} start="gpt-6-mini" onPick={picked} />);
    await open(trigger());
    await userEvent.click(option(/^Claude Haiku 5/).element());
    await closed();
    expect(picked).toHaveBeenCalledWith("haiku-5", null, null);
    expect(trigger().querySelector('[data-slot="model-picker-value"]')!.textContent).toBe("Claude Haiku 5");
    expect(document.activeElement).toBe(trigger());
  });

  it("chooses with the keyboard: an arrow opens the menu, the arrows move and Enter picks, and Escape closes", async () => {
    const picked = vi.fn();
    const { trigger } = await render(<Kept models={models} start="gpt-6-mini" onPick={picked} />);
    trigger().focus();
    await userEvent.keyboard("{ArrowDown}");
    await settled(popup);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await closed();
    expect(picked).toHaveBeenCalledTimes(1);
    await userEvent.keyboard("{ArrowDown}");
    await settled(popup);
    await userEvent.keyboard("{Escape}");
    await closed();
    expect(document.activeElement).toBe(trigger());
  });

  it.each(["Enter", " ", "ArrowDown", "ArrowUp"])("holds the page on a trigger's %s keydown", async (key) => {
    const hold = vi.spyOn(holdPageAtPress.listButton, "onKeyDown");
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" />);
    trigger().focus();
    await userEvent.keyboard(key === " " ? " " : `{${key}}`);
    expect(hold).toHaveBeenCalledOnce();
  });

  describe("Space on the button", () => {
    /** One key event on the button; `repeat` is what a key still held sends. */
    const key = (type: "keydown" | "keyup", target: HTMLElement, init: KeyboardEventInit = {}) =>
      act(async () => {
        target.dispatchEvent(new KeyboardEvent(type, { key: " ", code: "Space", bubbles: true, cancelable: true, ...init }));
      });
    const expanded = (trigger: HTMLElement) => trigger.getAttribute("aria-expanded");

    it("opens the menu when Space goes down and up on it, held or not", async () => {
      const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" />);
      trigger().focus();
      await key("keydown", trigger());
      await key("keydown", trigger(), { repeat: true });
      expect(expanded(trigger())).toBe("false");
      await key("keyup", trigger());
      expect(expanded(trigger())).toBe("true");
    });

    it("stays closed when a Space that chose a model is released on it", async () => {
      const { trigger } = await render(<Kept models={models} start="gpt-6-mini" />);
      await open(trigger());
      await key("keydown", option(/^Claude Haiku 5/).element() as HTMLElement);
      await closed();
      expect(trigger().querySelector('[data-slot="model-picker-value"]')!.textContent).toBe("Claude Haiku 5");
      expect(document.activeElement).toBe(trigger());
      await key("keyup", trigger());
      expect(expanded(trigger())).toBe("false");
    });

    it("does not count a repeated Space as a press that began on it", async () => {
      const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" />);
      trigger().focus();
      await key("keydown", trigger(), { repeat: true });
      await key("keyup", trigger());
      expect(expanded(trigger())).toBe("false");
    });

    it("forgets a press once focus leaves", async () => {
      const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" />);
      trigger().focus();
      await key("keydown", trigger());
      await act(async () => trigger().blur());
      await act(async () => trigger().focus());
      await key("keyup", trigger());
      expect(expanded(trigger())).toBe("false");
    });

    it("forgets a press once it is released, before focus has left", async () => {
      const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" />);
      // Focus moves into the menu a moment after it opens; keeping that from the button tests the release alone.
      const keep = (event: Event) => event.stopImmediatePropagation();
      window.addEventListener("focusout", keep, true);
      try {
        trigger().focus();
        await key("keydown", trigger());
        await key("keyup", trigger());
        expect(expanded(trigger())).toBe("true");
        await act(async () => trigger().click());
        await closed();
        await key("keyup", trigger());
        expect(expanded(trigger())).toBe("false");
      } finally {
        window.removeEventListener("focusout", keep, true);
      }
    });

    it("keeps a press through another key's events", async () => {
      const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" />);
      trigger().focus();
      await key("keydown", trigger());
      await key("keydown", trigger(), { key: "Shift", code: "ShiftLeft" });
      await key("keyup", trigger(), { key: "Shift", code: "ShiftLeft" });
      await key("keyup", trigger());
      expect(expanded(trigger())).toBe("true");
    });

    it("does not count another key as a Space press that began on it", async () => {
      const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" />);
      trigger().focus();
      await key("keydown", trigger(), { key: "Shift", code: "ShiftLeft" });
      await key("keyup", trigger(), { key: "Shift", code: "ShiftLeft" });
      await key("keyup", trigger());
      expect(expanded(trigger())).toBe("false");
    });
  });

  it("shows why a model is off on its row, which can't be chosen", async () => {
    const picked = vi.fn();
    const { trigger } = await render(<Kept models={models} start="haiku-5" onPick={picked} />);
    await open(trigger());
    const row = option(/^Claude Opus 5/).element();
    expect(row.textContent).toContain("Needs a Pro plan");
    expect(row.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(row, { force: true });
    expect(picked).not.toHaveBeenCalled();
    expect(popup()).not.toBeNull();
  });

  it("keeps its own choice from defaultValue when the app does not, and follows the app's value", async () => {
    const { trigger, rerender } = await render(<ModelPicker label="Model" models={models} defaultValue="gpt-6-mini" />);
    await open(trigger());
    await userEvent.click(option(/^Claude Haiku 5/).element());
    await closed();
    expect(trigger().querySelector('[data-slot="model-picker-value"]')!.textContent).toBe("Claude Haiku 5");
    await rerender(<ModelPicker label="Model" models={models} value="gpt-6-mini" onValueChange={() => {}} />);
    expect(trigger().querySelector('[data-slot="model-picker-value"]')!.textContent).toBe("GPT-6 mini");
  });

  it("shows its label while no model is chosen", async () => {
    const { trigger } = await render(<ModelPicker label="Pick a model" models={models} />);
    expect(trigger().textContent).toBe("Pick a model");
    await expect.element(trigger()).toHaveAccessibleName("Pick a model");
  });

  it("takes plain models without headings, and models before a group", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={[{ value: "a", name: "Alpha" }, ...models]} defaultValue="a" />);
    await open(trigger());
    expect(shown()).toEqual(["Alpha", "GPT-6 mini", "Claude Haiku 5", "Claude Sonnet 5", "GPT-6", "Claude Opus 5"]);
    expect(headings()).toEqual(["Standard", "Premium"]);
  });

  it("opens the model list at once for a model with no effort or context window, and a menu of rows for one with", async () => {
    const { trigger, rerender } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" />);
    await open(trigger());
    expect(rowFor("model")).toBeNull();
    expect(popup()!.className).not.toContain("min-w-60");
    await userEvent.keyboard("{Escape}");
    await closed();
    await rerender(<ModelPicker key="sonnet" label="Model" models={models} defaultValue="sonnet-5" />);
    await open(trigger());
    expect(["model", "effort", "context-window"].map((part) => rowFor(part)?.textContent)).toEqual(["ModelClaude Sonnet 5", "EffortMedium", "Context window200K"]);
    expect(["model", "effort", "context-window"].map((part) => rowFor(part)!.getAttribute("data-ouro-control"))).toEqual(["model-picker", "model-picker", "model-picker"]);
    expect(popup()!.className).toContain("min-w-60");
  });

  it("chooses an effort and a context window from their rows, telling the app of each", async () => {
    const effortChanged = vi.fn();
    const contextChanged = vi.fn();
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="sonnet-5" onEffortChange={effortChanged} onContextWindowChange={contextChanged} />);
    await open(trigger());
    await openRow("effort");
    expect([...popup()!.querySelectorAll('[data-ouro-part="effort-option"]')].map((row) => row.textContent)).toEqual(["Low", "Medium", "High"]);
    await userEvent.click(page.getByRole("menuitemradio", { name: "High" }).element());
    await closed();
    expect(effortChanged).toHaveBeenCalledWith("high");
    await expect.element(trigger()).toHaveAccessibleName("Model, Claude Sonnet 5, High");
    await open(trigger());
    await openRow("context-window");
    expect([...popup()!.querySelectorAll('[data-ouro-part="context-window-option"]')].map((row) => [row.textContent, row.getAttribute("data-ouro-control")])).toEqual([["200K", "model-picker"], ["1M", "model-picker"]]);
    await userEvent.click(page.getByRole("menuitemradio", { name: "1M" }).element());
    await closed();
    expect(contextChanged).toHaveBeenCalledWith("1m");
    await open(trigger());
    expect(rowFor("context-window")!.textContent).toBe("Context window1M");
  });

  it("moves its own effort and context window to the new model's when the app keeps neither", async () => {
    const own: ModelPickerModels = [
      { value: "a", name: "A", efforts: ["low", "high"], defaultEffort: "high", contextWindows: ["8K", "64K"] },
      { value: "c", name: "C", efforts: ["medium"], contextWindows: ["1M"] },
    ];
    const { trigger } = await render(<Kept models={own} start="c" />);
    await open(trigger());
    await openRow("model");
    await userEvent.click(option(/^A/).element());
    await closed();
    await open(trigger());
    expect([rowFor("effort")!.textContent, rowFor("context-window")!.textContent]).toEqual(["EffortHigh", "Context window8K"]);
  });

  it("resets its own effort and context window when the model changes, so coming back shows the default", async () => {
    const own: ModelPickerModels = [
      { value: "a", name: "A", efforts: ["low", "high"], defaultEffort: "high", contextWindows: ["8K", "64K"] },
      { value: "c", name: "C", efforts: ["medium"], contextWindows: ["1M"] },
    ];
    const { trigger } = await render(<Kept models={own} start="a" />);
    await open(trigger());
    await openRow("effort");
    await userEvent.click(page.getByRole("menuitemradio", { name: "Low" }).element());
    await closed();
    await open(trigger());
    await openRow("context-window");
    await userEvent.click(page.getByRole("menuitemradio", { name: "64K" }).element());
    await closed();
    for (const name of [/^C/, /^A/]) {
      await open(trigger());
      await openRow("model");
      await userEvent.click(option(name).element());
      await closed();
    }
    await open(trigger());
    expect([rowFor("effort")!.textContent, rowFor("context-window")!.textContent]).toEqual(["EffortHigh", "Context window8K"]);
  });

  it("chooses a context window with no handler to tell", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="sonnet-5" />);
    await open(trigger());
    await openRow("context-window");
    await userEvent.click(page.getByRole("menuitemradio", { name: "1M" }).element());
    await closed();
    await open(trigger());
    expect(rowFor("context-window")!.textContent).toBe("Context window1M");
  });

  it("sizes a menu with only an effort row as a menu, and names every effort level", async () => {
    const only: ModelPickerModels = [{ value: "e", name: "E", efforts: ["low", "medium", "high", "xhigh", "max"] }];
    const { trigger } = await render(<ModelPicker label="Model" models={only} defaultValue="e" />);
    await open(trigger());
    expect(rowFor("context-window")).toBeNull();
    expect(popup()!.className).toContain("min-w-60");
    await openRow("effort");
    const options = [...popup()!.querySelectorAll('[data-ouro-part="effort-option"]')];
    expect(options.map((row) => row.textContent)).toEqual(["Low", "Medium", "High", "Extra High", "Max"]);
    expect(options.map((row) => row.getAttribute("data-ouro-control"))).toEqual(Array(5).fill("model-picker"));
  });

  it("names the effort and context window rows with effortLabel and contextWindowLabel", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="sonnet-5" effortLabel="Thinking" contextWindowLabel="Memory" />);
    await open(trigger());
    expect([rowFor("effort")!.textContent, rowFor("context-window")!.textContent]).toEqual(["ThinkingMedium", "Memory200K"]);
  });

  it("opens a model's list from the Model row, choosing a model there", async () => {
    const picked = vi.fn();
    const { trigger } = await render(<Kept models={models} start="sonnet-5" onPick={picked} />);
    await open(trigger());
    await openRow("model");
    await userEvent.click(option(/^GPT-6 mini/).element());
    await closed();
    expect(picked).toHaveBeenCalledWith("gpt-6-mini", null, null);
  });

  it("gives onValueChange the effort and context window the new model runs at: the one chosen when it offers it, else its default, else its first", async () => {
    const picked = vi.fn();
    const both: ModelPickerModels = [
      { value: "a", name: "A", efforts: ["low", "high"], defaultEffort: "high", contextWindows: ["8K", "64K"] },
      { value: "b", name: "B", efforts: ["low", "high"], defaultEffort: "high", contextWindows: ["8K", "64K"], defaultContextWindow: "64K" },
      { value: "c", name: "C", efforts: ["medium", "high"], defaultEffort: "high", contextWindows: ["1M"] },
    ];
    const { trigger } = await render(<Kept models={both} start="a" effort="low" contextWindow="64K" onPick={picked} />);
    await open(trigger());
    await openRow("model");
    await userEvent.click(option(/^B/).element());
    await closed();
    expect(picked).toHaveBeenLastCalledWith("b", "low", "64K");
    await open(trigger());
    await openRow("model");
    await userEvent.click(option(/^C/).element());
    await closed();
    expect(picked).toHaveBeenLastCalledWith("c", "high", "1M");
  });

  it("gives onValueChange null for effort or context window when the new model does not offer it", async () => {
    const picked = vi.fn();
    const both: ModelPickerModels = [
      { value: "a", name: "A", efforts: ["low", "high"], defaultEffort: "high", contextWindows: ["8K", "64K"] },
      { value: "d", name: "D" },
      { value: "e", name: "E", contextWindows: ["8K", "64K"] },
    ];
    const { trigger } = await render(<Kept models={both} start="a" effort="low" contextWindow="64K" onPick={picked} />);
    await open(trigger());
    await openRow("model");
    await userEvent.click(option(/^E/).element());
    await closed();
    expect(picked).toHaveBeenLastCalledWith("e", null, "64K");
    await open(trigger());
    await openRow("model");
    await userEvent.click(option(/^D/).element());
    await closed();
    expect(picked).toHaveBeenLastCalledWith("d", null, null);
  });

  it("starts a model's effort and context window at its defaults, else its first", async () => {
    const picked = vi.fn();
    const both: ModelPickerModels = [
      { value: "a", name: "A" },
      { value: "b", name: "B", efforts: ["low", "high"], defaultEffort: "high", contextWindows: ["8K", "64K"], defaultContextWindow: "64K" },
      { value: "c", name: "C", efforts: ["medium", "high"], contextWindows: ["1M", "2M"] },
    ];
    const { trigger } = await render(<Kept models={both} start="a" onPick={picked} />);
    await open(trigger());
    await userEvent.click(option(/^C/).element());
    await closed();
    expect(picked).toHaveBeenLastCalledWith("c", "medium", "1M");
    await open(trigger());
    await openRow("model");
    await userEvent.click(option(/^B/).element());
    await closed();
    expect(picked).toHaveBeenLastCalledWith("b", "high", "64K");
  });

  it("names a runtime's effort values in words, and an effort with a name of its own by it", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="gpt-6" effort="xhigh" />);
    expect(trigger().querySelector('[data-slot="model-picker-effort"]')!.textContent).toBe("Extra High");
    await open(trigger());
    await openRow("effort");
    expect([...popup()!.querySelectorAll('[data-ouro-part="effort-option"]')].map((row) => row.textContent)).toEqual(["Low", "Medium", "Extra High", "Turbo"]);
  });

  it("shows the model's default for an effort it does not offer", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="sonnet-5" effort="nope" />);
    expect(trigger().querySelector('[data-slot="model-picker-effort"]')!.textContent).toBe("Medium");
  });

  it("keeps its own effort and context window when the app keeps neither, carrying them across models that offer them", async () => {
    const both: ModelPickerModels = [
      { value: "a", name: "A", efforts: ["low", "high"], contextWindows: ["8K", "64K"] },
      { value: "b", name: "B", efforts: ["low", "high"], contextWindows: ["8K", "64K"] },
    ];
    const { trigger } = await render(<ModelPicker label="Model" models={both} defaultValue="a" />);
    await open(trigger());
    await openRow("effort");
    await userEvent.click(page.getByRole("menuitemradio", { name: "High" }).element());
    await closed();
    await open(trigger());
    await openRow("model");
    await userEvent.click(option(/^B/).element());
    await closed();
    await expect.element(trigger()).toHaveAccessibleName("Model, B, High");
  });

  it("says why it is off before the models load: focusable, described by the reason, opening nothing", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={[]} disabledReason="Models appear once you're signed in" />);
    expect(trigger().getAttribute("aria-disabled")).toBe("true");
    expect(trigger().getAttribute("data-disabled")).toBe("");
    trigger().focus();
    expect(document.activeElement).toBe(trigger());
    await expect.element(trigger()).toHaveAccessibleDescription("Models appear once you're signed in");
    await userEvent.click(trigger(), { force: true });
    await userEvent.keyboard("{ArrowDown}");
    expect(popup()).toBeNull();
  });

  it("turns on once the models arrive, in the same place, keeping focus", async () => {
    const { trigger, rerender } = await render(<ModelPicker label="Model" models={[]} disabledReason="Loading" />);
    trigger().focus();
    const before = trigger().getBoundingClientRect().left;
    await rerender(<ModelPicker label="Model" models={models} defaultValue="haiku-5" disabledReason={undefined} />);
    expect(trigger().getAttribute("aria-disabled")).toBeNull();
    expect(trigger().getBoundingClientRect().left).toBe(before);
    expect(document.activeElement).toBe(trigger());
  });

  it("is off while disabled: it opens nothing", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" disabled />);
    await userEvent.click(trigger(), { force: true });
    expect(popup()).toBeNull();
  });

  it("puts focus back in the Composer's text after a model is picked from the text's Composer", async () => {
    const { host, trigger } = await render(<Composer label="Ask" onSend={() => {}} actions={<Kept models={models} start="haiku-5" />} />);
    const text = host.querySelector("textarea")!;
    text.focus();
    await pressTab();
    expect(document.activeElement).toBe(trigger());
    await userEvent.keyboard("{ArrowDown}");
    await settled(popup);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await closed();
    await expect.poll(() => document.activeElement).toBe(text);
  });

  it("gives focus back to its button when Escape closes a menu opened from the button", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" />);
    await open(trigger());
    await userEvent.keyboard("{Escape}");
    await closed();
    expect(document.activeElement).toBe(trigger());
  });

  it("puts focus back in the Composer's text when the menu was opened from the text", async () => {
    const { host, trigger } = await render(<Composer label="Ask" onSend={() => {}} actions={<Kept models={models} start="haiku-5" />} />);
    const text = host.querySelector("textarea")!;
    text.focus();
    await userEvent.click(trigger());
    await settled(popup);
    await userEvent.click(option(/^GPT-6 mini/).element());
    await closed();
    expect([document.activeElement === text, document.activeElement === trigger()].includes(true)).toBe(true);
  });

  it("is named ModelPicker in its development message for a menu outside every landmark, and X-ray names its menu for it", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" />);
    await open(trigger());
    expect(itemFor(popup()!.getAttribute("data-ouro")!)).toBe("model-picker");
  });

  it("keeps focus on its button when it was opened from the button itself, in a Composer too", async () => {
    const { trigger } = await render(<Composer label="Ask" onSend={() => {}} actions={<Kept models={models} start="haiku-5" />} />);
    trigger().focus();
    await userEvent.keyboard("{ArrowDown}");
    await settled(popup);
    await userEvent.keyboard("{Escape}");
    await closed();
    expect(document.activeElement).toBe(trigger());
  });

  it("sits in a Composer's actions row at the height of its other actions", async () => {
    const { host } = await render(<Composer label="Ask" onSend={() => {}} actions={<ModelPicker label="Model" models={models} defaultValue="haiku-5" />} />);
    const send = host.querySelector('[data-ouro-part="send"]')!.getBoundingClientRect();
    const pill = host.querySelector('[data-ouro-part="trigger"]')!.getBoundingClientRect();
    expect(Math.abs(send.top + send.height / 2 - (pill.top + pill.height / 2))).toBeLessThan(2);
  });

  it("forwards a ref to its root, and its className is layout on the root", async () => {
    const ref = { current: null as HTMLDivElement | null };
    const { picker, trigger } = await render(<ModelPicker ref={ref} label="Model" models={models} defaultValue="haiku-5" className="w-40" />);
    expect(ref.current).toBe(trigger());
    expect(picker().className).toContain("w-40");
  });

  it("lets go of its button as it goes, emptying the app's ref", async () => {
    const ref = { current: null as HTMLDivElement | null };
    const { trigger } = await render(<ModelPicker ref={ref} label="Model" models={models} defaultValue="haiku-5" />);
    await open(trigger());
    await act(async () => roots.pop()!.unmount());
    expect(ref.current).toBeNull();
    expect(popup()).toBeNull();
  });
});

describe("ModelPicker search", () => {
  it("shows the search from eight models, counting every group and the models that can't be chosen", async () => {
    const seven = await render(<ModelPicker label="Model" models={providers.slice(0, 2)} defaultValue="sol" />);
    await open(seven.trigger());
    expect(search()).toBeNull();
    await userEvent.keyboard("{Escape}");
    await closed();
    const eight = await render(<ModelPicker label="Model" models={providers} defaultValue="sol" />);
    await open(eight.trigger());
    expect(search()).not.toBeNull();
  });

  it("keeps the list the height it opened at while typing filters it", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={providers} defaultValue="sol" />);
    await open(trigger());
    const opened = getComputedStyle(popup()!).height;
    await userEvent.type(search()!, "zzzz");
    expect(popup()!.style.minHeight).toBe(opened);
    await expect.poll(() => popup()!.querySelector("[data-highlighted]")).not.toBeNull();
  });

  it("shows the search from the searchFrom it is given, and never with Infinity", async () => {
    const early = await render(<ModelPicker label="Model" models={providers.slice(0, 1)} defaultValue="opus" searchFrom={2} />);
    await open(early.trigger());
    expect(search()).not.toBeNull();
    expect(search()!.placeholder).toBe("Search");
    await userEvent.keyboard("{Escape}");
    await closed();
    const never = await render(<ModelPicker label="Model" models={providers} defaultValue="sol" searchFrom={Infinity} />);
    await open(never.trigger());
    expect(search()).toBeNull();
  });

  it("opens above its button from the start edge, in a panel only a script can focus", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={providers} defaultValue="sol" />);
    await open(trigger());
    expect(popup()!.getAttribute("tabindex")).toBe("-1");
    const positioner = popup()!.closest<HTMLElement>('[data-slot="model-picker-positioner"]')!;
    expect(positioner.dataset.side).toBe("top");
    expect(positioner.dataset.align).toBe("start");
  });
  it("puts focus in the search of the Model list after a press on its row, and not after the pointer only passed over it", async () => {
    const many: ModelPickerModels = Array.from({ length: 8 }, (_, n) => ({ value: `m${n}`, name: `Model ${n}`, efforts: ["low", "high"] }));
    const { trigger } = await render(<ModelPicker label="Model" models={many} defaultValue="m0" />);
    const hoverOnly = async () => {
      await open(trigger());
      await userEvent.hover(rowFor("model")!);
      await expect.poll(() => search()).not.toBeNull();
      await settled(popup);
      expect(document.activeElement).not.toBe(search());
      await userEvent.keyboard("{Escape}{Escape}");
      await closed();
    };
    await hoverOnly();
    await open(trigger());
    await openRow("model");
    await expect.poll(() => document.activeElement).toBe(search());
    await userEvent.keyboard("{Escape}{Escape}");
    await closed();
    await hoverOnly();
  });
  it("goes away cleanly while the search holds the focus a press gave it", async () => {
    const many: ModelPickerModels = Array.from({ length: 8 }, (_, n) => ({ value: `m${n}`, name: `Model ${n}`, efforts: ["low", "high"] }));
    const { trigger, rerender } = await render(<ModelPicker label="Model" models={many} defaultValue="m0" />);
    await open(trigger());
    await openRow("model");
    await expect.poll(() => document.activeElement).toBe(search());
    await rerender(<div />);
    expect(search()).toBeNull();
  });
  it("opens a row's list toward the side of the window with room, whichever side its button is on", async () => {
    const many: ModelPickerModels = Array.from({ length: 2 }, (_, n) => ({ value: `m${n}`, name: `Model ${n}`, efforts: ["low", "high"] }));
    const sideOf = async (near: "start" | "end") => {
      const { trigger } = await render(<ModelPicker label="Model" models={many} defaultValue="m0" />);
      await open(trigger());
      const row = rowFor("model")!;
      const width = document.documentElement.clientWidth;
      const [left, right] = near === "start" ? [10, 60] : [width - 60, width - 10];
      row.getBoundingClientRect = () => new DOMRect(left, 0, right - left, 40);
      await openRow("model");
      const side = popups()[1]!.closest<HTMLElement>('[data-slot="model-picker-positioner"]')!.dataset.side;
      await userEvent.keyboard("{Escape}{Escape}");
      await closed();
      return side === "inline-end" ? "right" : side === "inline-start" ? "left" : side;
    };
    expect(await sideOf("start")).toBe("right");
    expect(await sideOf("end")).toBe("left");
  });
  it("opens a row's list toward the side of a wide window with more room, whichever side of the middle its row is on, by the arrow key", async () => {
    const many: ModelPickerModels = Array.from({ length: 2 }, (_, n) => ({ value: `m${n}`, name: `Model ${n}`, efforts: ["low", "high"] }));
    const { innerWidth, innerHeight } = window;
    await page.viewport(1280, 800);
    try {
      const placed = async (rowLeft: number) => {
        const { trigger } = await render(<ModelPicker label="Model" models={many} defaultValue="m0" />);
        await open(trigger());
        const row = rowFor("model")!;
        const width = document.documentElement.clientWidth;
        const rect = new DOMRect(rowLeft, 0, 160, 40);
        row.getBoundingClientRect = () => rect;
        // The arrow key opens the list through the menu's own report of the open, which measures the row; a press opens it directly with no measure.
        row.focus();
        await userEvent.keyboard("{ArrowRight}");
        await expect.poll(() => popups().length).toBeGreaterThan(1);
        await settled(popup);
        const positioner = popups()[1]!.closest<HTMLElement>('[data-slot="model-picker-positioner"]')!;
        const box = popups()[1]!.getBoundingClientRect();
        // 4px off its row, and 8px from the window's edge: the list fits on either side of a row in the middle third.
        const need = box.width + 4 + 8;
        const side = positioner.dataset.side === "inline-start" ? "left" : positioner.dataset.side === "inline-end" ? "right" : positioner.dataset.side;
        const beside = side === "left" ? [box.right <= rect.left, box.left >= 8] : [box.left >= rect.right, box.right <= width - 8];
        await userEvent.keyboard("{Escape}{Escape}");
        await closed();
        return { side, roomLeft: rect.left >= need, roomRight: width - rect.right >= need, beside };
      };
      const before = await placed(480);
      const after = await placed(680);
      for (const found of [before, after]) {
        expect(found.roomLeft && found.roomRight).toBe(true);
        expect(found.beside).toEqual([true, true]);
      }
      expect([before.side, after.side]).toEqual(["right", "left"]);
    } finally {
      await page.viewport(innerWidth, innerHeight);
    }
  });
  it("hides the focus guards beside a row's list from screen readers when they are given a role, now or later", async () => {
    const two: ModelPickerModels = Array.from({ length: 2 }, (_, n) => ({ value: `m${n}`, name: `Model ${n}`, efforts: ["low", "high"] }));
    const { trigger } = await render(<ModelPicker label="Model" models={two} defaultValue="m0" />);
    await open(trigger());
    await openRow("model");
    const guards = () => [...document.querySelectorAll<HTMLElement>('[data-slot="model-picker-guards"] [data-base-ui-focus-guard]')];
    expect(guards().length).toBeGreaterThan(0);
    for (const guard of guards()) guard.setAttribute("role", "button");
    await expect.poll(() => guards().map((guard) => [guard.getAttribute("role"), guard.getAttribute("aria-hidden")])).toEqual(guards().map(() => [null, "true"]));
  });
  it("names an effort the kit has no words for with its first letter capitalized", () => {
    expect(effortsOf({ value: "m", name: "M", efforts: ["turbo", { value: "x", name: "Extra" }] })).toEqual([{ value: "turbo", name: "Turbo" }, { value: "x", name: "Extra" }]);
  });

  it("draws a badge only on a model that has one", async () => {
    const models: ModelPickerModels = [{ value: "a", name: "Alpha", badge: "New" }, { value: "b", name: "Beta" }];
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="b" />);
    await open(trigger());
    const badges = [...document.querySelectorAll('[data-slot="model-picker-badge"]')];
    expect(badges.map((badge) => badge.textContent)).toEqual(["New"]);
  });
  it("puts focus in the search as the menu opens, and starts it empty each time", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={providers} defaultValue="sol" />);
    await open(trigger());
    await expect.poll(() => document.activeElement).toBe(search());
    await userEvent.keyboard("grok");
    await expect.poll(() => shown()).toEqual(["Grok 4.7"]);
    await userEvent.keyboard("{Escape}");
    await closed();
    await open(trigger());
    expect(search()!.value).toBe("");
    expect(shown().length).toBe(9);
  });

  it("finds models by each word of their name, provider or description, ignoring case and accents", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={providers} defaultValue="sol" />);
    await open(trigger());
    for (const [query, found] of [
      ["MEDIUM", ["Mistral Médium"]],
      ["medium mistral", ["Mistral Médium"]],
      ["openai deep", ["GPT-6.2 Sol"]],
      ["hard", ["Claude Opus 5"]],
      ["  gpt  ", ["GPT-6.2 Sol", "GPT-6 Luna"]],
    ] as const) {
      await userEvent.fill(search()!, query);
      await expect.poll(() => shown()).toEqual(found);
    }
  });

  it("hides a heading with no match left, and says when nothing matches", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={providers} defaultValue="sol" />);
    await open(trigger());
    await userEvent.fill(search()!, "gemini");
    await expect.poll(() => headings()).toEqual(["More"]);
    await userEvent.fill(search()!, "zzz");
    await expect.poll(() => popup()!.querySelector('[data-slot="model-picker-empty"]')?.textContent).toBe("No models match");
    expect(headings()).toEqual([]);
  });

  it("names its search and its empty line in the app's words", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={providers} defaultValue="sol" searchPlaceholder="Find a model" emptyLabel="Nothing found" />);
    await open(trigger());
    await expect.element(page.getByRole("searchbox", { name: "Find a model" })).toBeVisible();
    await userEvent.fill(search()!, "zzz");
    await expect.poll(() => popup()!.querySelector('[data-slot="model-picker-empty"]')?.textContent).toBe("Nothing found");
  });

  it("carries the effort over to a model found by a search, as a click does", async () => {
    const picked = vi.fn();
    const many: ModelPickerModels = [
      ...providers,
      { value: "e1", name: "Effort one", efforts: ["low", "high"], defaultEffort: "low" },
    ];
    const { trigger } = await render(<Kept models={many} start="e1" effort="high" onPick={picked} />);
    await open(trigger());
    await openRow("model");
    await userEvent.fill(search()!, "effort");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await closed();
    expect(picked).toHaveBeenCalledWith("e1", "high", null);
  });
});

describe("ModelPicker more models", () => {
  const list: ModelPickerModels = [
    { value: "a", name: "Alpha" },
    { value: "b", name: "Beta" },
    { value: "z", name: "Zed (rarely)", more: true },
    { value: "y", name: "Yak (rarely)", more: true },
  ];

  it("sets the More models row in from the models' edge", async () => {
    const { trigger } = await render(<Kept models={list} start="a" onPick={vi.fn()} />);
    await open(trigger());
    const row = parseFloat(getComputedStyle(rowFor("more-models")!).paddingInlineStart);
    const first = parseFloat(getComputedStyle(popup()!.querySelector('[role="menuitemradio"]')!).paddingInlineStart);
    expect(row).toBeGreaterThan(first);
  });

  it("keeps the models marked more under a More models row, and lists them once the chosen one is among them", async () => {
    const picked = vi.fn();
    const { trigger } = await render(<Kept models={list} start="a" onPick={picked} />);
    await open(trigger());
    expect(shown()).toEqual(["Alpha", "Beta"]);
    expect(rowFor("more-models")!.textContent).toContain("More models");
    expect(rowFor("more-models")!.getAttribute("data-ouro-control")).toBe("model-picker");
    await openRow("more-models");
    expect(shown()).toEqual(["Zed (rarely)", "Yak (rarely)"]);
    await userEvent.click(option(/^Yak/).element());
    await closed();
    expect(picked).toHaveBeenCalledWith("y", null, null);
    await open(trigger());
    expect(shown()).toEqual(["Alpha", "Beta", "Yak (rarely)"]);
  });

  it("shows every model, more ones too, while searching", async () => {
    const many: ModelPickerModels = [...providers, { value: "z", name: "Zed", more: true }];
    const { trigger } = await render(<ModelPicker label="Model" models={many} defaultValue="sol" moreLabel="Others" />);
    await open(trigger());
    expect(rowFor("more-models")!.textContent).toBe("Others");
    await userEvent.fill(search()!, "zed");
    await expect.poll(() => shown()).toEqual(["Zed"]);
  });
});

describe("ModelPicker marks", () => {
  it("names the button by its label, model and effort, leaving out what it has none of, and shrinks to the mark only when the model has one", async () => {
    const withMark: ModelPickerModels = [
      { value: "a", name: "Alpha", mark: "A", efforts: ["low", "high"], defaultEffort: "high" },
      { value: "b", name: "Beta" },
    ];
    const { trigger, rerender, picker } = await render(<ModelPicker label="Model" models={withMark} defaultValue="a" />);
    expect(trigger().getAttribute("aria-label")).toBe("Model, Alpha, High");
    expect(picker().querySelector('[data-slot="model-picker-forms"]')!.className).toContain("sr-only");
    expect(picker().querySelector('[data-slot="model-picker-sizer-mark"]')).not.toBeNull();
    await rerender(<ModelPicker label="Model" key="b" models={withMark} defaultValue="b" />);
    expect(trigger().getAttribute("aria-label")).toBe("Model, Beta");
    expect(picker().querySelector('[data-slot="model-picker-forms"]')!.className).not.toContain("sr-only");
    expect(picker().querySelector('[data-slot="model-picker-sizer-mark"]')).toBeNull();
    await rerender(<ModelPicker label="Model" key="none" models={withMark} />);
    expect(trigger().getAttribute("aria-label")).toBe("Model");
  });

  it("marks each model with its provider's letter, hidden from screen readers, and reads the provider with the row", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={[...providers, { value: "plain", name: "Plain" }]} defaultValue="sol" />);
    await open(trigger());
    const marks = [...popup()!.querySelectorAll<HTMLElement>('[data-slot="model-picker-mark"]')];
    expect(marks.map((mark) => [mark.getAttribute("data-provider"), mark.textContent, mark.getAttribute("aria-hidden")])).toEqual(
      [
        ["Anthropic", "A"],
        ["Anthropic", "A"],
        ["OpenAI", "O"],
        ["OpenAI", "O"],
        ["Google", "G"],
        ["xAI", "X"],
        ["Microsoft", "M"],
        ["Copilot", "C"],
        ["Mistral", "M"],
      ].map((entry) => [...entry, "true"]),
    );
    await expect.element(option(/^OpenAI,\s*GPT-6\.2 Sol/)).toHaveAttribute("aria-checked", "true");
    expect(option(/^Plain$/).element().querySelector('[data-slot="model-picker-mark"]')).toBeNull();
  });

  it("draws the mark as a small circle from the theme, or the app's own image in it, bare in the button", async () => {
    const logo = (
      <svg data-test-logo="" viewBox="0 0 16 16">
        <circle cx="8" cy="8" r="6" />
      </svg>
    );
    const { trigger } = await render(
      <ModelPicker
        label="Model"
        defaultValue="ours"
        models={[
          { value: "ours", name: "Ours", provider: "Acme", mark: logo, description: "Our own model" },
          { value: "gemini", name: "Gemini 4", provider: "Google" },
        ]}
      />,
    );
    expect(trigger().querySelector("svg[data-test-logo]")).not.toBeNull();
    await open(trigger());
    const [ours, gemini] = [...popup()!.querySelectorAll<HTMLElement>('[data-slot="model-picker-mark"]')];
    expect(ours!.querySelector("svg[data-test-logo]")).not.toBeNull();
    expect([ours!.textContent, ours!.getAttribute("data-provider")]).toEqual(["", "Acme"]);
    const probe = document.body.appendChild(document.createElement("div"));
    probe.style.background = "var(--muted)";
    const muted = getComputedStyle(probe).backgroundColor;
    probe.remove();
    expect(getComputedStyle(gemini!).backgroundColor).toBe(muted);
    expect(getComputedStyle(gemini!).borderTopLeftRadius).not.toBe("0px");
  });
});

/** Long names with short forms, efforts with long words, a long name with no short one, and a model without efforts. */
const fitting: ModelPickerModels = [
  { value: "sonnet-4-5", name: "Claude Sonnet 4.5", shortName: "Sonnet", efforts: ["low", "medium", "high", "xhigh"], defaultEffort: "medium" },
  { value: "sol", name: "GPT-6.2 Sol", shortName: "GPT-6.2", efforts: ["low", "medium", "high", "xhigh"], defaultEffort: "xhigh" },
  { value: "opus-4-1", name: "Claude Opus 4.1", shortName: "Opus" },
];

describe("ModelPicker fitting", () => {
  it.each([
    ["Claude Sonnet 4.5 at Medium", "sonnet-4-5"],
    ["GPT-6.2 Sol at Extra high", "sol"],
    ["Claude Opus 4.1, which has no efforts", "opus-4-1"],
  ])("keeps %s inside its slot from 120 to 600 px, with no ellipsis", async (_case, value) => {
    const { host, picker, trigger } = await render(
      <div data-test-harness="" style={{ width: 120 }}>
        <ModelPicker label="Model" models={fitting} defaultValue={value} />
      </div>,
    );
    const frame = host.firstElementChild as HTMLElement;
    for (let width = 120; width <= 600; width += 20) {
      frame.style.width = `${width}px`;
      const box = picker().getBoundingClientRect();
      expect(box.width).toBeLessThanOrEqual(width + 0.5);
      expect(trigger().scrollWidth).toBeLessThanOrEqual(trigger().clientWidth + 1);
      expect([...picker().querySelectorAll("*")].some((element) => getComputedStyle(element).textOverflow === "ellipsis")).toBe(false);
    }
  });

  it("steps down through its forms as it narrows: the name and effort, the name, then the short name", async () => {
    const { host, trigger } = await render(
      <div data-test-harness="" style={{ width: 420 }}>
        <ModelPicker label="Model" models={fitting} defaultValue="sonnet-4-5" />
      </div>,
    );
    const frame = host.firstElementChild as HTMLElement;
    const forms = () =>
      [...trigger().querySelectorAll<HTMLElement>('[data-slot="model-picker-value"], [data-slot="model-picker-name-short"], [data-slot="model-picker-effort"]')]
        .filter((form) => form.getClientRects().length > 0 && getComputedStyle(form).position !== "absolute")
        .map((form) => form.getAttribute("data-short") ?? form.textContent);
    expect(forms()).toEqual(["Claude Sonnet 4.5", "Medium"]);
    const seen: string[] = [];
    for (let width = 420; width >= 60; width -= 4) {
      frame.style.width = `${width}px`;
      const now = JSON.stringify(forms());
      if (seen.at(-1) !== now) seen.push(now);
    }
    expect(seen.map((form) => JSON.parse(form).length)).toEqual([2, 1, 1]);
    expect(JSON.parse(seen.at(-1)!)).toEqual(["Sonnet"]);
  });

  it("asks a parent that sizes to its content for its smallest form at least, and its whole forms at most", async () => {
    const { host } = await render(
      <>
        <div data-test-harness="" style={{ width: "min-content" }}>
          <ModelPicker label="Model for this chat" models={fitting} defaultValue="opus-4-1" />
        </div>
        <div data-test-harness="" style={{ width: "max-content" }}>
          <ModelPicker label="Model for this chat" models={fitting} defaultValue="opus-4-1" />
        </div>
      </>,
    );
    const [least, most] = [...host.querySelectorAll<HTMLElement>('[data-ouro="model-picker"]')];
    expect(least!.textContent).toContain("Opus");
    expect(most!.getBoundingClientRect().width).toBeGreaterThan(least!.getBoundingClientRect().width);
    expect(least!.getBoundingClientRect().width).toBeCloseTo(least!.querySelector('[data-ouro-part="trigger"]')!.getBoundingClientRect().width, 0);
    expect(most!.getBoundingClientRect().width).toBeCloseTo(most!.querySelector('[data-ouro-part="trigger"]')!.getBoundingClientRect().width, 0);
  });

  it("fills the slot it sits in, with its button at the start", async () => {
    const { host, picker } = await render(
      <>
        <div data-test-harness="" style={{ display: "flex", width: 520 }}>
          <ModelPicker label="Model" models={fitting} defaultValue="sonnet-4-5" />
          <button type="button" data-test-harness="">
            Send
          </button>
        </div>
        <div data-test-harness="" style={{ width: 400 }}>
          <ModelPicker label="Model" models={fitting} defaultValue="opus-4-1" />
        </div>
      </>,
    );
    const [inRow, inBlock] = [...host.querySelectorAll<HTMLElement>('[data-ouro="model-picker"]')];
    const row = (host.firstElementChild as HTMLElement).getBoundingClientRect();
    const send = host.querySelector("button")!.getBoundingClientRect();
    expect(inRow!.getBoundingClientRect().width).toBeCloseTo(row.width - send.width, 0);
    expect(inBlock!.getBoundingClientRect().width).toBeCloseTo(400, 0);
    for (const slot of [inRow!, inBlock!]) expect(slot.querySelector('[data-ouro-part="trigger"]')!.getBoundingClientRect().left).toBeCloseTo(slot.getBoundingClientRect().left, 0);
    expect(picker()).toBe(inRow);
  });

  it("shares a Composer's row with the text, stepping down there as it narrows", async () => {
    await page.viewport(1280, 800);
    try {
      const { host } = await render(
        <div data-test-harness="" style={{ width: 1248 }}>
          <Composer label="Ask" onSend={() => {}} actions={<ModelPicker label="Model" models={fitting} defaultValue="sonnet-4-5" />} />
        </div>,
      );
      const frame = host.firstElementChild as HTMLElement;
      const at = (width: number) => {
        frame.style.width = `${width}px`;
        const slot = host.querySelector<HTMLElement>('[data-ouro="model-picker"]')!;
        const text = host.querySelector("textarea")!.getBoundingClientRect();
        return { beside: slot.getBoundingClientRect().top < text.bottom, name: slot.querySelector('[data-slot="model-picker-value"]')!.getBoundingClientRect().width > 0 };
      };
      expect(at(1248).beside).toBe(true);
      expect(at(480).beside).toBe(true);
      expect(at(358).beside).toBe(true);
    } finally {
      await page.viewport(414, 896);
    }
  });

  // A Composer with a ModelPicker and its send button measured 54 px tall at 1280 px and 62 px at 390 px, empty and with
  // a one-line draft, in Chromium and WebKit, with the picker stepping down beside the text.
  it.each([
    [1280, "", 54],
    [1280, "Fix the flaky test", 54],
    [390, "", 62],
    [390, "Fix the flaky test", 62],
  ])("keeps a Composer with a ModelPicker as tall as before at %i px, with draft %j", async (width, draft, height) => {
    await page.viewport(width, 800);
    try {
      const { host } = await render(
        <div data-test-harness="" style={{ width: width - 32 }}>
          <Composer label="Ask" defaultValue={draft} onSend={() => {}} actions={<ModelPicker label="Model" models={fitting} defaultValue="sonnet-4-5" />} />
        </div>,
      );
      expect(Math.round(host.querySelector<HTMLElement>('[data-ouro="composer"]')!.getBoundingClientRect().height)).toBe(height);
    } finally {
      await page.viewport(414, 896);
    }
  });

  it("shows a short form only where it differs", async () => {
    const { picker } = await render(
      <div data-test-harness="" style={{ width: 160 }}>
        <ModelPicker label="Model" models={[{ value: "auto", name: "Auto", shortName: "Auto" }]} defaultValue="auto" />
      </div>,
    );
    expect(picker().querySelector('[data-slot="model-picker-name-short"]')).toBeNull();
    expect(picker().querySelector('[data-ouro-part="trigger"]')!.textContent).toBe("Auto");
  });

  it("lists every model by its whole name, whatever its short one", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={fitting} defaultValue="sol" />);
    await open(trigger());
    await openRow("model");
    expect(shown()).toEqual(["Claude Sonnet 4.5", "GPT-6.2 Sol", "Claude Opus 4.1"]);
  });
});

describe("ModelPicker placement", () => {
  /** Enough models that the list is taller than the room beside its button, so the menu is as tall as that room. */
  const long: ModelPickerModels = Array.from({ length: 30 }, (_, n) => ({ value: `m${n}`, name: `Model ${n}` }));
  const frames = async (count: number) => {
    for (let n = 0; n < count; n += 1) await new Promise(requestAnimationFrame);
  };
  const scaleOf = (element: HTMLElement) => parseFloat(getComputedStyle(element).scale) || 1;
  const positioner = () => popup()!.closest<HTMLElement>('[data-slot="model-picker-positioner"]')!;
  /** Where the menu is and the room it was given, to the hundredth of a pixel. */
  const place = () => {
    const box = positioner().getBoundingClientRect();
    return [box.left, box.top, box.height, parseFloat(positioner().style.getPropertyValue("--available-height"))].map((value) => Math.round(value * 100) / 100);
  };

  it("places its menu against its button's laid-out box, so the press's scale moves neither the menu nor its room, and no resize report loops", async () => {
    const loops: string[] = [];
    const record = (event: ErrorEvent) => void (/ResizeObserver loop/.test(event.message) && loops.push(event.message));
    window.addEventListener("error", record);
    try {
      const { trigger } = await render(<ModelPicker label="Model" models={long} defaultValue="m0" />);
      const press = parseFloat(getComputedStyle(trigger()).getPropertyValue("--ouro-press-scale"));
      await commands.pointerPress({ selector: '[data-ouro-part="trigger"]', action: "down" });
      let held: number[];
      try {
        // The press opens the menu and draws the button smaller.
        await expect.poll(() => popup()).not.toBeNull();
        await expect.poll(() => trigger().getAnimations().length === 0 && scaleOf(trigger())).toBe(press);
        await settled(popup);
        expect(popup()!.getBoundingClientRect().height).toBeCloseTo(parseFloat(positioner().style.getPropertyValue("--available-height")), 1);
        // Base UI places the menu again as the window resizes; here, with the button still pressed.
        window.dispatchEvent(new Event("resize"));
        await frames(2);
        held = place();
      } finally {
        await commands.pointerPress({ action: "up" });
      }
      await expect.poll(() => trigger().getAnimations().length === 0 && scaleOf(trigger())).toBe(1);
      await frames(2);
      // Base UI measured the menu again inside resize reports as it opened, with the scale running.
      expect(loops).toEqual([]);
      window.dispatchEvent(new Event("resize"));
      await frames(2);
      expect(place()).toEqual(held);
    } finally {
      window.removeEventListener("error", record);
    }
  });

  it("keeps its menu with its button as the button moves while the menu is open", async () => {
    const { host, trigger } = await render(<ModelPicker label="Model" models={long} defaultValue="m0" />);
    await open(trigger());
    const from = positioner().getBoundingClientRect().left - trigger().getBoundingClientRect().left;
    host.style.paddingLeft = "64px";
    // Math.round gives -0 for an offset just under zero, which toBe (Object.is) tells apart from 0, so both sides add 0.
    await expect.poll(() => Math.round(positioner().getBoundingClientRect().left - trigger().getBoundingClientRect().left) + 0).toBe(Math.round(from) + 0);
  });
});

describe("ModelPicker searchable list edge", () => {
  it("draws a line where a searchable list's rows meet the search, so a row scrolled under it is not cut off unframed", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={providers} defaultValue="sonnet" />);
    await open(trigger());
    const list = popup()!.querySelector<HTMLElement>('[data-slot="model-picker-list"]')!;
    const style = getComputedStyle(list);
    expect(style.borderTopStyle).toBe("solid");
    expect(parseFloat(style.borderTopWidth)).toBeGreaterThan(0);
  });

  it("draws a line under the rows when no footer does, so a row scrolled under the popup's edge is not cut off unframed", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={providers} defaultValue="sonnet" />);
    await open(trigger());
    const list = popup()!.querySelector<HTMLElement>('[data-slot="model-picker-list"]')!;
    expect(getComputedStyle(list).borderBottomStyle).toBe("solid");
    expect(parseFloat(getComputedStyle(list).borderBottomWidth)).toBeGreaterThan(0);
  });

  it("leaves the line under the rows to the footer when there is one", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={providers} defaultValue="sonnet" footer="~12k of ~200k tokens" />);
    await open(trigger());
    const list = popup()!.querySelector<HTMLElement>('[data-slot="model-picker-list"]')!;
    expect(parseFloat(getComputedStyle(list).borderBottomWidth)).toBe(0);
  });
});

describe("ModelPicker footer", () => {
  const note = () => popup()!.querySelector<HTMLElement>('[data-slot="model-picker-footer"]');

  it.each([
    ["a short list", models],
    ["a list with a search", providers],
  ])("draws the footer under the rows of %s, outside the scrolling list and out of the tab order", async (_name, list) => {
    const { trigger } = await render(<ModelPicker label="Model" models={list} defaultValue={list === models ? "haiku-5" : "sonnet"} footer="~12k of ~200k tokens, estimated" />);
    await open(trigger());
    const line = note()!;
    const rows = popup()!.querySelector<HTMLElement>('[data-slot="model-picker-list"]')!;
    expect(line.textContent).toBe("~12k of ~200k tokens, estimated");
    expect(rows.contains(line)).toBe(false);
    expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(rows.getBoundingClientRect().bottom - 0.5);
    expect(line.getBoundingClientRect().bottom).toBeLessThanOrEqual(popup()!.getBoundingClientRect().bottom + 0.5);
    expect(line.querySelector("[tabindex], button, a, input")).toBeNull();
    expect(line.tabIndex).toBe(-1);
  });

  it("keeps the keys on the rows: the arrows and Enter choose as they do without a footer", async () => {
    const picked = vi.fn();
    const { trigger } = await render(<Kept models={models} start="gpt-6-mini" footer={<span>Context: 4%</span>} onPick={picked} />);
    await open(trigger());
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await closed();
    expect(picked).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(trigger());
  });

  it("follows the footer the app passes while the menu is open, and draws nothing for an empty one", async () => {
    const { trigger, rerender } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" footer="One" />);
    await open(trigger());
    expect(note()!.textContent).toBe("One");
    await rerender(<ModelPicker label="Model" models={models} defaultValue="haiku-5" footer="Two" />);
    expect(note()!.textContent).toBe("Two");
    for (const empty of [undefined, null, false, ""]) {
      await rerender(<ModelPicker label="Model" models={models} defaultValue="haiku-5" footer={empty} />);
      expect(note()).toBeNull();
    }
  });

  it("draws a footer of 0, a number the app computed", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" footer={0} />);
    await open(trigger());
    expect(note()!.textContent).toBe("0");
  });

  it("leaves the effort's list without it", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="sonnet-5" footer="Context: 4%" />);
    await open(trigger());
    await openRow("effort");
    expect(note()).toBeNull();
  });
});

describe("ModelPicker dev messages", () => {
  it("names the fix for a value no model has", async () => {
    await render(<ModelPicker label="Model" models={models} value="gpt-4" />);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[ouro-ui] ModelPicker: value "gpt-4" is not one of the models, so the button shows none. Fix: <ModelPicker value="gpt-6-mini" models={models} />.'));
  });

  it("names the fix for an empty list with no reason", async () => {
    await render(<ModelPicker label="Model" models={[]} />);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(`[ouro-ui] ModelPicker: there are no models to choose from; while they load, say why. Fix: <ModelPicker label="Model" models={[]} disabledReason="Models appear once you're signed in" />.`),
    );
  });

  it.each(["options", "items", "model", "selected", "onChange", "reasoningEffort", "searchable", "showSearch"])("names the fix for the guessed prop %s", async (prop) => {
    await render(<ModelPicker label="Model" models={models} {...({ [prop]: "x" } as object)} />);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`[ouro-ui] ModelPicker: ${prop} is not a prop`));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Fix: <ModelPicker"));
  });

  it.each(["short", "abbreviation"])("names the fix for a model's guessed field %s", async (field) => {
    await render(<ModelPicker label="Model" models={[{ value: "sonnet", name: "Claude Sonnet 5", ...({ [field]: "Sonnet" } as object) }]} defaultValue="sonnet" />);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("a model's short form is shortName, so the button showed its name"));
  });

  it("names the fix for an appearance class", async () => {
    await render(<ModelPicker label="Model" models={models} className="bg-red-500" />);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('remove "bg-red-500"; ModelPicker sets its own look from the theme'));
  });

  it("applies font-metric centering padding to the search input", async () => {
    mockInputMetrics();
    await render(<ModelPicker label="Model" models={models} searchFrom={0} />);
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-ouro-control="model-picker"][data-ouro-part="trigger"]')!);
    await expect.poll(() => document.querySelector<HTMLInputElement>('input[data-ouro-part="search"]')).not.toBeNull();
    const input = document.querySelector<HTMLInputElement>('input[data-ouro-part="search"]')!;
    expect(getComputedStyle(input).paddingBlockEnd).toBe("2px");
  });
});
