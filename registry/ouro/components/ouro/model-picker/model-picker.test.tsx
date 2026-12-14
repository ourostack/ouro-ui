import { Combobox as BaseCombobox } from "@base-ui/react/combobox";
import { Select as BaseSelect } from "@base-ui/react/select";
import { useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { ModelPicker, type ModelPickerModels, type ModelPickerProps } from "@/registry/ouro/components/ouro/model-picker/model-picker";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import { pressDuringScroll } from "@/registry/ouro/lib/ouro/testing/press";
import { settled } from "@/registry/ouro/lib/ouro/testing/settled";
import { itemFor } from "@/registry/ouro/components/ouro/inspector/inspector-styles";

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
    effort: () => host.querySelector<HTMLElement>('[data-ouro-part="effort"]'),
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
      { value: "sonnet-5", name: "Claude Sonnet 5", badge: "1x", efforts: ["low", "medium", "high"], defaultEffort: "medium" },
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

/** The open list, if any: a closed one can stay in the page. */
const popup = () => document.querySelector<HTMLElement>('[data-ouro="model-picker-popup"][data-open]');
const option = (name: string | RegExp) => page.getByRole("option", { name });
/** The model list's search. */
const search = () => document.querySelector<HTMLInputElement>('[data-ouro-part="search"]');
/** The names of the rows the open list shows, in order. */
const shown = () => [...popup()!.querySelectorAll('[role="option"] [data-slot="model-picker-name"]')].map((name) => name.textContent);
/** The open list's headings, in order. */
const headings = () => [...popup()!.querySelectorAll('[data-slot="model-picker-label"]')].map((heading) => heading.textContent);

/**
 * Opens a list and waits until it has stopped scaling in, so a click lands on a row at rest. Playwright
 * retries a click on a row that is still moving, waiting longer each time.
 */
async function open(trigger: HTMLElement) {
  await userEvent.click(trigger);
  await settled(popup);
}

async function closed() {
  await expect.poll(() => popup()).toBeNull();
  await expect.poll(() => document.querySelector('[data-ouro="model-picker-popup"][data-ending-style]')).toBeNull();
}

/** A ModelPicker that keeps its own choice in state, as an app does. */
function Kept(props: Omit<ModelPickerProps, "value" | "onValueChange" | "effort" | "onEffortChange" | "label"> & { start?: string; startEffort?: string; onPick?: (value: string, effort: string | null) => void; onEffort?: (effort: string) => void }) {
  const { start = "gpt-6-mini", startEffort = null, onPick, onEffort, ...rest } = props;
  const [model, setModel] = useState(start);
  const [effort, setEffort] = useState<string | null>(startEffort);
  return (
    <ModelPicker
      label="Model"
      {...rest}
      value={model}
      effort={effort}
      onValueChange={(value, next) => {
        setModel(value);
        setEffort(next);
        onPick?.(value, next);
      }}
      onEffortChange={(next) => {
        setEffort(next);
        onEffort?.(next);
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
  it("is a combobox named by its label that shows the chosen model's name", async () => {
    const { trigger, picker } = await render(<ModelPicker label="Model" models={models} value="haiku-5" />);
    expect(trigger().getAttribute("role")).toBe("combobox");
    await expect.element(page.getByRole("combobox", { name: "Model" })).toHaveTextContent("Claude Haiku 5");
    expect(picker().getAttribute("data-ouro")).toBe("model-picker");
    expect(trigger().getAttribute("data-ouro-control")).toBe("model-picker");
  });

  it("lists the models under their headings, each with its line and badge, and checks the chosen one", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} value="haiku-5" />);
    await open(trigger());
    // Read from the open list at rest, in the page, rather than a query each from the test runner.
    const list = popup()!;
    const named = (group: Element) => document.getElementById(group.getAttribute("aria-labelledby")!)?.textContent;
    expect([...list.querySelectorAll('[role="group"]')].filter((group) => group.checkVisibility()).map(named)).toEqual(["Standard", "Premium"]);
    const rows = [...list.querySelectorAll<HTMLElement>('[role="option"]')];
    const row = (name: RegExp) => rows.find((candidate) => name.test(candidate.textContent!))!;
    expect(row(/^GPT-6 mini/).textContent).toBe("GPT-6 mini0xFast for everyday tasks");
    expect(row(/^Claude Haiku 5/).getAttribute("aria-selected")).toBe("true");
    expect(row(/^GPT-6 mini/).getAttribute("aria-selected")).not.toBe("true");
    const sonnet = row(/^Claude Sonnet 5/);
    expect(sonnet.querySelector('[data-ouro="badge"]')!.textContent).toBe("1x");
    // The badge sits at the end of the name's line.
    expect(sonnet.querySelector('[data-ouro="badge"]')!.getBoundingClientRect().left).toBeGreaterThan(sonnet.querySelector('[data-slot="model-picker-name"]')!.getBoundingClientRect().right);
  });

  it("opens its list above the button, as a composer sits at the bottom of a chat", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} value="haiku-5" />);
    await open(trigger());
    await expect.poll(() => popup()!.getBoundingClientRect().bottom).toBeLessThanOrEqual(trigger().getBoundingClientRect().top);
    // At the button's start, as wide as its widest row, up to a cap; a sheet has none.
    expect(Math.abs(popup()!.getBoundingClientRect().left - trigger().getBoundingClientRect().left)).toBeLessThan(1);
    expect(getComputedStyle(popup()!).maxWidth).not.toBe("none");
  });

  it("chooses a model with a click, calls onValueChange with its value, shows its name and closes", async () => {
    const onPick = vi.fn();
    const { trigger } = await render(<Kept onPick={onPick} models={models} />);
    await open(trigger());
    await userEvent.click(option(/^Claude Haiku 5/));
    expect(onPick).toHaveBeenCalledWith("haiku-5", null);
    await expect.element(page.getByRole("combobox", { name: "Model" })).toHaveTextContent("Claude Haiku 5");
    await closed();
  });

  it("chooses from a short list with the keyboard: arrows, a name's first letter, Enter, and Escape", async () => {
    const onPick = vi.fn();
    const { trigger } = await render(<Kept onPick={onPick} models={models} />);
    trigger().focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => popup()).not.toBeNull();
    // No search: focus is on the list, at the chosen row.
    expect(search()).toBeNull();
    await expect.poll(() => option(/^GPT-6 mini/).element().hasAttribute("data-highlighted")).toBe(true);
    // A first letter moves to the next model whose name starts with it, after the chosen one.
    await userEvent.keyboard("c");
    await expect.poll(() => option(/^Claude Haiku 5/).element().hasAttribute("data-highlighted")).toBe(true);
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => option(/^Claude Sonnet 5/).element().hasAttribute("data-highlighted")).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(onPick).toHaveBeenLastCalledWith("sonnet-5", "medium");
    await closed();
    expect(document.activeElement).toBe(trigger());
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => popup()).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await closed();
    expect(document.activeElement).toBe(trigger());
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  it("chooses with the keyboard: an arrow opens the list, typing searches, the arrows move and Enter picks", async () => {
    const onPick = vi.fn();
    const { trigger } = await render(<Kept onPick={onPick} models={models} searchFrom={0} />);
    trigger().focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => document.activeElement).toBe(search());
    await userEvent.keyboard("claude");
    await expect.poll(() => shown()).toEqual(["Claude Haiku 5", "Claude Sonnet 5", "Claude Opus 5"]);
    // Typing highlights the first match; the arrows move on from the search, which keeps focus.
    await expect.poll(() => option(/^Claude Haiku 5/).element().hasAttribute("data-highlighted")).toBe(true);
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => option(/^Claude Sonnet 5/).element().hasAttribute("data-highlighted")).toBe(true);
    expect(document.activeElement).toBe(search());
    await userEvent.keyboard("{Enter}");
    expect(onPick).toHaveBeenLastCalledWith("sonnet-5", "medium");
    await closed();
    expect(document.activeElement).toBe(trigger());
  });

  it("stays open for the second press of a double click, which lands while the list opens, and Escape still closes it", async () => {
    // Opening takes ten seconds here, so the second press lands while the list still opens, however slow the runner.
    document.documentElement.style.setProperty("--ouro-duration-base", "10s");
    try {
      const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" searchFrom={0} />);
      await userEvent.click(trigger());
      await expect.poll(() => popup()).not.toBeNull();
      await userEvent.click(trigger());
      // The press asks to close a frame later (Base UI's useClick), so let two frames pass before reading.
      await act(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      expect(popup()).not.toBeNull();
      expect(trigger().getAttribute("aria-expanded")).toBe("true");
      await userEvent.keyboard("{Escape}");
      await expect.poll(() => popup()).toBeNull();
    } finally {
      document.documentElement.style.removeProperty("--ouro-duration-base");
    }
  });

  it("closes at a press of its button once the list has opened", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" searchFrom={0} />);
    await open(trigger());
    await userEvent.click(trigger());
    await closed();
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
  });

  it.each([
    ["a short list", 8],
    ["a list with a search", 0],
  ])("picks a model by its name's first letter on the closed button of %s, as Select does", async (_list, searchFrom) => {
    const onPick = vi.fn();
    const { trigger } = await render(<Kept onPick={onPick} models={models} searchFrom={searchFrom} />);
    trigger().focus();
    // Base UI readies a closed list's labels for typeahead one timer turn after its button takes focus (#5692).
    await act(async () => {
      await new Promise((done) => setTimeout(done, 0));
    });
    await userEvent.keyboard("c");
    await expect.poll(() => onPick.mock.lastCall).toEqual(["haiku-5", null]);
    await expect.element(page.getByRole("combobox", { name: "Model" })).toHaveTextContent("Claude Haiku 5");
    expect(popup()).toBeNull();
  });

  const onBareValue = vi.fn();
  // A key in the focus's own task comes before Base UI has its labels (mui/base-ui#6479).
  const keyOnFocus = (button: HTMLElement, init: KeyboardEventInit) => {
    button.focus();
    return button.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  };

  it.each([
    ["a short list", 8],
    ["a list with a search", 0],
  ])("picks from a first letter typed as the closed button of %s takes focus, which Base UI alone would drop", async (_list, searchFrom) => {
    const onPick = vi.fn();
    const { trigger } = await render(<Kept onPick={onPick} models={models} searchFrom={searchFrom} />);
    expect(keyOnFocus(trigger(), { key: "c" })).toBe(false);
    await expect.poll(() => onPick.mock.lastCall).toEqual(["haiku-5", null]);
    expect(popup()).toBeNull();
  });

  // The hold exists for mui/base-ui#6479. When an upgrade of Base UI keeps a letter typed as the button takes focus, this
  // fails: then delete useEarlyLetters from model-picker.tsx, and this test with it.
  it.each([
    ["Select", () => (
      <BaseSelect.Root<string> defaultValue="apple" onValueChange={onBareValue}>
        <BaseSelect.Trigger data-test-harness="">
          <BaseSelect.Value />
        </BaseSelect.Trigger>
        <BaseSelect.Portal>
          <BaseSelect.Positioner>
            <BaseSelect.Popup>
              {["apple", "cherry"].map((fruit) => (
                <BaseSelect.Item key={fruit} value={fruit}>
                  <BaseSelect.ItemText>{fruit}</BaseSelect.ItemText>
                </BaseSelect.Item>
              ))}
            </BaseSelect.Popup>
          </BaseSelect.Positioner>
        </BaseSelect.Portal>
      </BaseSelect.Root>
    )],
    ["Combobox", () => (
      <BaseCombobox.Root<string> items={["apple", "cherry"]} filter={null} defaultValue="apple" onValueChange={onBareValue}>
        <BaseCombobox.Trigger data-test-harness="">
          <BaseCombobox.Value />
        </BaseCombobox.Trigger>
        <BaseCombobox.Portal>
          <BaseCombobox.Positioner>
            <BaseCombobox.Popup>
              <BaseCombobox.Input aria-label="Search" />
              <BaseCombobox.List>
                {(fruit: string) => (
                  <BaseCombobox.Item key={fruit} value={fruit}>
                    {fruit}
                  </BaseCombobox.Item>
                )}
              </BaseCombobox.List>
            </BaseCombobox.Popup>
          </BaseCombobox.Positioner>
        </BaseCombobox.Portal>
      </BaseCombobox.Root>
    )],
  ])("Base UI's own %s still drops a letter typed as its closed button takes focus, which the hold is for", async (_kind, Bare) => {
    onBareValue.mockClear();
    const { host } = await render(<Bare />);
    const button = host.querySelector<HTMLElement>('[data-test-harness]')!;
    keyOnFocus(button, { key: "c" });
    await act(async () => {
      await new Promise((done) => setTimeout(() => setTimeout(() => setTimeout(done))));
    });
    expect(onBareValue).not.toHaveBeenCalled();
    // A moment later the same letter picks, so the drop is the timing alone.
    button.dispatchEvent(new KeyboardEvent("keydown", { key: "c", bubbles: true, cancelable: true }));
    await expect.poll(() => onBareValue.mock.lastCall?.[0]).toBe("cherry");
  });

  it("drops a letter held for the closed button when focus leaves it first", async () => {
    const onPick = vi.fn();
    const { trigger } = await render(<Kept onPick={onPick} models={models} />);
    keyOnFocus(trigger(), { key: "c" });
    trigger().blur();
    await act(async () => {
      await new Promise((done) => setTimeout(() => setTimeout(() => setTimeout(done))));
    });
    expect(onPick).not.toHaveBeenCalled();
  });

  it("acts on a key at once when the closed button has had focus a moment", async () => {
    const { trigger } = await render(<Kept onPick={vi.fn()} models={models} />);
    trigger().focus();
    await act(async () => {
      await new Promise((done) => setTimeout(() => setTimeout(() => setTimeout(done))));
    });
    expect(trigger().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }))).toBe(false);
    await act(async () => {});
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
  });

  it("lets the page see a held letter once, when it is typed again, not as it is held", async () => {
    const onPick = vi.fn();
    const { trigger } = await render(<Kept onPick={onPick} models={models} />);
    const seen: string[] = [];
    const count = (event: KeyboardEvent) => void seen.push(event.key);
    document.body.addEventListener("keydown", count);
    try {
      trigger().focus();
      trigger().dispatchEvent(new KeyboardEvent("keydown", { key: "c", bubbles: true, cancelable: true }));
      expect(seen).toEqual([]);
      await expect.poll(() => onPick.mock.lastCall).toEqual(["haiku-5", null]);
      expect(seen).toEqual(["c"]);
    } finally {
      document.body.removeEventListener("keydown", count);
    }
  });

  it("opens at an arrow key as the closed button takes focus, holding nothing back", async () => {
    const { trigger } = await render(<Kept onPick={vi.fn()} models={models} />);
    keyOnFocus(trigger(), { key: "ArrowDown" });
    await act(async () => {});
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
  });

  it.each([{ ctrlKey: true }, { metaKey: true }, { altKey: true }])("leaves a letter with %o to the page as the closed button takes focus", async (modifier) => {
    const onPick = vi.fn();
    const { trigger } = await render(<Kept onPick={onPick} models={models} />);
    expect(keyOnFocus(trigger(), { key: "c", ...modifier })).toBe(true);
    await act(async () => {
      await new Promise((done) => setTimeout(() => setTimeout(() => setTimeout(done))));
    });
    expect(onPick).not.toHaveBeenCalled();
  });

  it("shows why a model is off on its row, which can't be chosen", async () => {
    const onPick = vi.fn();
    const { trigger } = await render(<Kept onPick={onPick} models={models} />);
    await open(trigger());
    const off = option(/^Claude Opus 5/);
    await expect.element(off).toHaveTextContent("Claude Opus 5PreviewNeeds a Pro plan");
    await expect.element(off).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(off, { force: true });
    expect(onPick).not.toHaveBeenCalled();
    await expect.element(page.getByRole("combobox", { name: "Model" })).toHaveTextContent("GPT-6 mini");
  });

  it("keeps its own choice from defaultValue when the app does not", async () => {
    const onValueChange = vi.fn();
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="gpt-6-mini" onValueChange={onValueChange} />);
    await open(trigger());
    await userEvent.click(option(/^Claude Sonnet 5/));
    expect(onValueChange).toHaveBeenCalledWith("sonnet-5", "medium");
    await expect.element(page.getByRole("combobox", { name: "Model" })).toHaveTextContent("Claude Sonnet 5");
  });

  it("stays on the app's model when the app keeps value and turns the choice down", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} value="gpt-6-mini" onValueChange={() => {}} />);
    await open(trigger());
    await userEvent.click(option(/^Claude Haiku 5/));
    await closed();
    await expect.element(page.getByRole("combobox", { name: "Model" })).toHaveTextContent("GPT-6 mini");
  });

  it("shows its label while no model is chosen", async () => {
    await render(<ModelPicker label="Model" models={models} />);
    await expect.element(page.getByRole("combobox", { name: "Model" })).toHaveTextContent("Model");
  });

  it("takes plain models without headings, and models before a group", async () => {
    const { trigger } = await render(
      <ModelPicker label="Model" value="a" models={[{ value: "a", name: "Auto" }, { value: "b", name: "Best" }, { label: "More", models: [{ value: "c", name: "Cheap" }] }]} />,
    );
    await open(trigger());
    await expect.element(option("Auto")).toBeVisible();
    await expect.element(option("Best")).toBeVisible();
    expect(page.getByRole("group").elements()).toHaveLength(1);
    await expect.element(page.getByRole("group", { name: "More" })).toBeVisible();
  });

  it("shows the reasoning effort of a model that has efforts, as a second button that changes it", async () => {
    const onEffort = vi.fn();
    const { trigger, effort } = await render(<Kept start="sonnet-5" models={models} onEffort={onEffort} />);
    // The model's defaultEffort, until the person picks one.
    await expect.element(page.getByRole("combobox", { name: "Reasoning effort" })).toHaveTextContent("Medium");
    await open(effort()!);
    await userEvent.click(option("High"));
    expect(onEffort).toHaveBeenCalledWith("high");
    await expect.element(page.getByRole("combobox", { name: "Reasoning effort" })).toHaveTextContent("High");
    await closed();
    // A model without efforts has no effort button.
    await open(trigger());
    await userEvent.click(option(/^GPT-6 mini/));
    await expect.poll(() => effort()).toBeNull();
  });

  it("gives onValueChange the effort the new model runs at: the one chosen when it offers it, else its default, else its first", async () => {
    const onPick = vi.fn();
    const { trigger } = await render(<Kept start="sonnet-5" startEffort="medium" models={models} onPick={onPick} />);
    await open(trigger());
    await userEvent.click(option(/^GPT-6\s?1x/));
    expect(onPick).toHaveBeenLastCalledWith("gpt-6", "medium");
    await closed();
    await open(page.getByRole("combobox", { name: "Reasoning effort" }).element() as HTMLElement);
    await userEvent.click(option("Extra high"));
    await closed();
    await open(trigger());
    await userEvent.click(option(/^Claude Sonnet 5/));
    // Sonnet has no xhigh, so it runs at its own default.
    expect(onPick).toHaveBeenLastCalledWith("sonnet-5", "medium");
    await closed();
    await open(trigger());
    await userEvent.click(option(/^Claude Haiku 5/));
    expect(onPick).toHaveBeenLastCalledWith("haiku-5", null);
    await closed();
    // From a model with no efforts, the new model runs at its own default.
    await open(trigger());
    await userEvent.click(option(/^Claude Sonnet 5/));
    expect(onPick).toHaveBeenLastCalledWith("sonnet-5", "medium");
  });

  it("keeps its own effort when the app keeps neither, carrying it across models that offer it", async () => {
    const { trigger, effort } = await render(<ModelPicker label="Model" models={models} defaultValue="sonnet-5" />);
    const effortButton = () => page.getByRole("combobox", { name: "Reasoning effort" });
    await open(effort()!);
    await userEvent.click(option("Low"));
    await expect.element(effortButton()).toHaveTextContent("Low");
    await closed();
    await open(effort()!);
    await userEvent.click(option("High"));
    await expect.element(effortButton()).toHaveTextContent("High");
    await closed();
    // GPT-6 has no High, so it runs at its first, Low; back on Sonnet, Low carries over.
    await open(trigger());
    await userEvent.click(option(/^GPT-6\s?1x/));
    await expect.element(effortButton()).toHaveTextContent("Low");
    await closed();
    await open(trigger());
    await userEvent.click(option(/^Claude Sonnet 5/));
    await expect.element(effortButton()).toHaveTextContent("Low");
  });

  it("names a runtime's effort values in words, and an effort with a name of its own by it", async () => {
    const { effort } = await render(<ModelPicker label="Model" models={models} defaultValue="gpt-6" />);
    await open(effort()!);
    await expect.element(option("Medium")).toBeVisible();
    await expect.element(option("Extra high")).toBeVisible();
    expect(option("Extra high").element().getAttribute("data-ouro-part")).toBe("effort-option");
    await expect.element(option("Turbo")).toBeVisible();
    // GPT-6 has no defaultEffort, so it starts on its first.
    await expect.element(option("Low")).toHaveAttribute("aria-selected", "true");
    // Beside its button, the effort list is as wide as its rows, with no backdrop, heading or search: only the model list searches.
    expect(getComputedStyle(popup()!).maxWidth).not.toBe("none");
    expect([popup()!.querySelector('[data-slot="model-picker-title"]'), search(), document.querySelector('[data-slot="model-picker-backdrop"]')]).toEqual([null, null, null]);
  });

  it("words every effort a runtime names, and capitalizes one it doesn't", async () => {
    const { effort } = await render(<ModelPicker label="Model" defaultValue="r" models={[{ value: "r", name: "Reasoner", efforts: ["low", "medium", "high", "xhigh", "max", "minimal"] }]} />);
    await open(effort()!);
    expect(page.getByRole("option").elements().map((row) => row.textContent)).toEqual(["Low", "Medium", "High", "Extra high", "Max", "Minimal"]);
  });

  it.each([
    ["a short list", 8],
    ["a list with a search", 0],
  ])("marks the parts of %s by name: the buttons, their chevrons, the chosen row's check and the hidden input", async (_list, searchFrom) => {
    const { trigger, effort, picker } = await render(<ModelPicker label="Model" models={models} defaultValue="sonnet-5" searchFrom={searchFrom} />);
    expect(trigger().getAttribute("data-slot")).toBe("model-picker-trigger");
    expect(effort()!.getAttribute("data-slot")).toBe("model-picker-effort");
    expect(trigger().querySelector('svg[data-slot="model-picker-icon"]')).not.toBeNull();
    const input = picker().querySelector("input")!;
    expect([input.getAttribute("data-ouro-control"), input.getAttribute("data-ouro-part")]).toEqual(["model-picker", "hidden-input"]);
    await open(trigger());
    expect(option(/^Claude Sonnet 5/).element().querySelector('[data-slot="model-picker-check"] svg')).not.toBeNull();
    expect(option(/^GPT-6 mini/).element().querySelector('[data-slot="model-picker-check"]')).toBeNull();
    expect(option(/^GPT-6 mini/).element().getAttribute("data-ouro-part")).toBe("option");
    // A model with no line has no line's element.
    expect(option(/^Claude Haiku 5/).element().querySelector('[data-slot="model-picker-description"]')).toBeNull();
    // A list beside its button has no backdrop or heading: only a phone's sheet does.
    expect(document.querySelector('[data-slot="model-picker-backdrop"]')).toBeNull();
    expect(popup()!.querySelector('[data-slot="model-picker-title"]')).toBeNull();
    expect(popup()!.closest('[data-ouro="model-picker-portal"]')?.getAttribute("data-slot")).toBe("model-picker-portal");
    // Only a list with a search has one, marked as the search.
    expect(search() && [search()!.getAttribute("data-ouro-control"), search()!.getAttribute("data-ouro-part"), search()!.closest('[data-slot="model-picker-search"]')!.querySelector("svg")!.getAttribute("aria-hidden")]).toEqual(
      searchFrom === 0 ? ["model-picker", "search", "true"] : null,
    );
  });

  it("shows the effort the app keeps", async () => {
    await render(<ModelPicker label="Model" models={models} value="sonnet-5" effort="high" />);
    await expect.element(page.getByRole("combobox", { name: "Reasoning effort" })).toHaveTextContent("High");
  });

  it("names the effort button with effortLabel, and shows the model's default for an effort it does not offer", async () => {
    await render(<ModelPicker label="Model" effortLabel="Thinking" models={models} value="sonnet-5" effort="max" />);
    await expect.element(page.getByRole("combobox", { name: "Thinking" })).toHaveTextContent("Medium");
  });

  it("says why it is off before the models load: focusable, described by the reason, opening nothing", async () => {
    // The app may already know the model it saved, before the list arrives.
    const { trigger, effort } = await render(<ModelPicker label="Model" models={[]} value="sonnet-5" disabledReason="Models appear once you're signed in" />);
    const button = page.getByRole("combobox", { name: "Model" });
    await expect.element(button).toHaveTextContent("Model");
    await expect.element(button).toHaveAttribute("aria-disabled", "true");
    expect(trigger().getAttribute("data-disabled")).toBe("");
    await expect.element(button).toHaveAccessibleDescription("Models appear once you're signed in");
    trigger().focus();
    expect(document.activeElement).toBe(trigger());
    await commands.pointerPress({ selector: '[data-ouro-part="trigger"]', action: "click" });
    trigger().focus();
    await userEvent.keyboard("{ArrowDown}");
    await act(async () => {});
    expect(popup()).toBeNull();
    expect(effort()).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["a short list", 8],
    ["a list with a search", 0],
  ])("chooses nothing from %s when a person types on its button while it says why it is off", async (_list, searchFrom) => {
    const onValueChange = vi.fn();
    const { trigger } = await render(<ModelPicker label="Model" models={models} value="gpt-6-mini" onValueChange={onValueChange} disabledReason="Wait for the reply to finish" searchFrom={searchFrom} />);
    trigger().focus();
    // Ready as the button would be without its reason, so the letter is refused, not dropped.
    // Base UI readies a closed list's labels for typeahead one timer turn after its button takes focus (#5692).
    await act(async () => {
      await new Promise((done) => setTimeout(done, 0));
    });
    await userEvent.keyboard("c");
    await act(async () => {});
    expect(onValueChange).not.toHaveBeenCalled();
    await expect.element(page.getByRole("combobox", { name: "Model" })).toHaveTextContent("GPT-6 mini");
    expect(popup()).toBeNull();
  });

  it("keeps a reasoned picker in the Tab order", async () => {
    const { trigger } = await render(
      <>
        <button type="button" data-test-harness="">
          Before
        </button>
        <ModelPicker label="Model" models={[]} disabledReason="Loading models" />
      </>,
    );
    page.getByRole("button", { name: "Before" }).element().focus();
    await pressTab();
    expect(document.activeElement).toBe(trigger());
  });

  it("turns on once the models arrive, in the same place, keeping focus", async () => {
    const { trigger, rerender } = await render(<ModelPicker label="Model" models={[]} disabledReason="Loading models" />);
    trigger().focus();
    await rerender(<ModelPicker label="Model" models={models} value="haiku-5" disabledReason={undefined} />);
    expect(document.activeElement).toBe(trigger());
    expect(trigger().hasAttribute("aria-disabled")).toBe(false);
    await open(trigger());
    await expect.element(option(/^Claude Haiku 5/)).toHaveAttribute("aria-selected", "true");
  });

  it("is off while disabled: neither button opens", async () => {
    const { trigger, effort } = await render(<ModelPicker label="Model" models={models} value="sonnet-5" disabled />);
    expect(trigger().hasAttribute("data-disabled")).toBe(true);
    expect(effort()!.hasAttribute("data-disabled")).toBe(true);
    await userEvent.click(trigger(), { force: true });
    expect(popup()).toBeNull();
  });

  it.each([
    ["a short list", 8],
    ["a list with a search", 0],
  ])("puts focus back in the Composer's text, caret where it was, after a pick from %s made from the text", async (_list, searchFrom) => {
    const onPick = vi.fn();
    await render(<Composer label="Ask your agent" defaultValue="Fix the build" onSend={() => {}} actions={<Kept onPick={onPick} models={models} searchFrom={searchFrom} />} />);
    const text = page.getByRole("textbox", { name: "Ask your agent" }).element() as HTMLTextAreaElement;
    text.focus();
    text.setSelectionRange(4, 4);
    await open(page.getByRole("combobox", { name: "Model" }).element() as HTMLElement);
    await userEvent.click(option(/^Claude Haiku 5/));
    await closed();
    await expect.poll(() => document.activeElement).toBe(text);
    expect([text.selectionStart, text.selectionEnd]).toEqual([4, 4]);
    expect(onPick).toHaveBeenCalledWith("haiku-5", null);
  });

  it("puts focus back in the Composer's text after an effort picked from the text", async () => {
    const onEffort = vi.fn();
    await render(<Composer label="Ask your agent" defaultValue="Fix" onSend={() => {}} actions={<Kept start="sonnet-5" models={models} onEffort={onEffort} />} />);
    const text = page.getByRole("textbox", { name: "Ask your agent" }).element() as HTMLTextAreaElement;
    text.focus();
    await open(page.getByRole("combobox", { name: "Reasoning effort" }).element() as HTMLElement);
    await userEvent.click(option("High"));
    await closed();
    await expect.poll(() => document.activeElement).toBe(text);
    expect(onEffort).toHaveBeenCalledWith("high");
  });

  it("puts focus back in the Composer's text after a keyboard pick reached from the text with Tab", async () => {
    await render(<Composer label="Ask your agent" defaultValue="Fix" onSend={() => {}} actions={<Kept models={models} />} />);
    const text = page.getByRole("textbox", { name: "Ask your agent" }).element() as HTMLTextAreaElement;
    text.focus();
    await pressTab();
    expect(document.activeElement).toBe(page.getByRole("combobox", { name: "Model" }).element());
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => popup()).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await closed();
    await expect.poll(() => document.activeElement).toBe(text);
  });

  it("gives focus back to its button when Escape closes a list opened from the button", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" />);
    trigger().focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => popup()).not.toBeNull();
    await expect.poll(() => popup()!.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard("{Escape}");
    await closed();
    await expect.poll(() => document.activeElement).toBe(trigger());
  });

  it("is named ModelPicker in its development message for a list outside every landmark, and X-ray names its list for it", async () => {
    const main = document.body.appendChild(document.createElement("main"));
    try {
      const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="haiku-5" />);
      await open(trigger());
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[ouro-ui\] ModelPicker: the open popup renders outside every landmark/));
      expect(itemFor(popup()!.getAttribute("data-ouro")!)).toBe("model-picker");
    } finally {
      main.remove();
    }
  });

  it("stays open and stops the page where it is, pressed as a smooth scroll begins", async () => {
    await render(
      <div style={{ height: 5000 }}>
        <header style={{ position: "sticky", top: 0, height: 100, paddingTop: 320 }}>
          <ModelPicker label="Model" models={models} defaultValue="haiku-5" />
        </header>
      </div>,
    );
    const { behaviorAtPress } = await pressDuringScroll('[data-ouro-control="model-picker"][data-ouro-part="trigger"]', { from: 2000, to: 4000, scroll: "begins" });
    await expect.poll(() => Boolean(popup() && !popup()!.hasAttribute("data-starting-style") && popup()!.getAnimations().length === 0)).toBe(true);
    expect(behaviorAtPress).toBe("auto");
    expect(window.scrollY).toBe(2000);
  });

  it("keeps focus on its button when it was opened from the button itself, in a Composer too", async () => {
    await render(<Composer label="Ask your agent" onSend={() => {}} actions={<Kept models={models} />} />);
    const trigger = page.getByRole("combobox", { name: "Model" }).element() as HTMLElement;
    trigger.focus();
    await open(trigger);
    await userEvent.click(option(/^Claude Haiku 5/));
    await closed();
    await expect.poll(() => document.activeElement).toBe(trigger);
  });

  it("sits in a Composer's actions row at the height of its other actions", async () => {
    await render(<Composer label="Ask your agent" onSend={() => {}} actions={<Kept models={models} />} />);
    const trigger = page.getByRole("combobox", { name: "Model" }).element();
    const send = page.getByRole("button", { name: "Send" }).element();
    expect(trigger.getBoundingClientRect().height).toBeCloseTo(send.getBoundingClientRect().height, 0);
    expect(Math.abs(trigger.getBoundingClientRect().top - send.getBoundingClientRect().top)).toBeLessThan(1);
  });

  it("forwards a ref to its button, and its className is layout on the root", async () => {
    let element: HTMLDivElement | null = null;
    const { picker, trigger } = await render(<ModelPicker label="Model" models={models} className="ms-6" ref={(node) => void (element = node)} />);
    expect(element).toBe(trigger());
    expect(getComputedStyle(picker()).marginInlineStart).toBe("24px");
    expect(warn).not.toHaveBeenCalled();
  });
});

/** Models to count to the search's threshold: `n` of them, the first plain, the rest under two headings, the last off. */
const counted = (n: number): ModelPickerModels => {
  const list = Array.from({ length: n }, (_, index) => ({ value: `m${index}`, name: `Model ${index}`, ...(index === n - 1 ? { disabledReason: "Needs a Pro plan" } : {}) }));
  const half = Math.ceil((n - 1) / 2);
  return [list[0]!, { label: "Standard", models: list.slice(1, 1 + half) }, { label: "Premium", models: list.slice(1 + half) }];
};

describe("ModelPicker search", () => {
  it("shows the search from eight models, counting every group and the models that can't be chosen", async () => {
    const { trigger, rerender } = await render(<ModelPicker label="Model" models={counted(7)} defaultValue="m0" />);
    await open(trigger());
    expect(search()).toBeNull();
    await userEvent.keyboard("{Escape}");
    await closed();
    await rerender(<ModelPicker label="Model" models={counted(8)} defaultValue="m0" />);
    await open(trigger());
    expect(search()).not.toBeNull();
    // The list keeps one width as its search filters it: 22rem, or the room there is.
    expect(popup()!.getBoundingClientRect().width).toBeCloseTo(352, 0);
  });

  it("shows the search from the searchFrom it is given, and never with Infinity", async () => {
    const shows = async (models: ModelPickerModels, searchFrom: number) => {
      const { trigger } = await render(<ModelPicker label="Model" models={models} defaultValue="m0" searchFrom={searchFrom} />);
      await open(trigger());
      const found = search() !== null;
      await userEvent.keyboard("{Escape}");
      await closed();
      await act(async () => roots.splice(0).forEach((root) => root.unmount()));
      return found;
    };
    expect([await shows(counted(3), 3), await shows(counted(2), 3), await shows(counted(1), 0), await shows(providers, Infinity)]).toEqual([true, false, true, false]);
  });

  it("takes focus only when its button had it: not as it mounts, nor when models arrive to bring the search", async () => {
    (document.activeElement as HTMLElement | null)?.blur();
    const { trigger, rerender } = await render(<ModelPicker label="Model" models={[]} disabledReason="Loading models" />);
    expect(document.activeElement).toBe(document.body);
    await rerender(<ModelPicker label="Model" models={providers} defaultValue="sonnet" disabledReason={undefined} />);
    expect(trigger().getAttribute("aria-haspopup")).toBe("dialog");
    expect(document.activeElement).toBe(document.body);
  });

  it("keeps focus on its button when enough models arrive to bring the search", async () => {
    const picker = (models: ModelPickerModels, effortLabel?: string) => (
      <>
        <button type="button" data-test-harness="">
          Elsewhere
        </button>
        <ModelPicker label="Model" models={models} defaultValue="sonnet" effortLabel={effortLabel} disabledReason={models.length > 0 ? undefined : "Loading models"} />
      </>
    );
    const { trigger, rerender } = await render(picker([]));
    trigger().focus();
    await rerender(picker(providers));
    expect(document.activeElement).toBe(trigger());
    // Handed over once: focus moved on later stays where it went, however the picker draws again.
    const elsewhere = page.getByRole("button", { name: "Elsewhere" }).element() as HTMLElement;
    elsewhere.focus();
    await rerender(picker(providers, "Effort"));
    expect(document.activeElement).toBe(elsewhere);
  });

  it("puts focus in the search as the list opens, and starts it empty each time", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={providers} defaultValue="sonnet" />);
    await open(trigger());
    await expect.poll(() => document.activeElement).toBe(search());
    await expect.element(page.getByRole("combobox", { name: "Search" })).toHaveAttribute("placeholder", "Search");
    // At the top of the list, over the rows.
    expect(search()!.getBoundingClientRect().bottom).toBeLessThanOrEqual(page.getByRole("option").elements()[0]!.getBoundingClientRect().top);
    await userEvent.fill(search()!, "luna");
    await expect.poll(() => shown()).toEqual(["GPT-6 Luna"]);
    await userEvent.keyboard("{Escape}");
    await closed();
    await open(trigger());
    expect(search()!.value).toBe("");
    expect(shown()).toHaveLength(9);
  });

  it("leaves the button the only combobox its label finds while the list is open", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={providers} defaultValue="sonnet" />);
    await open(trigger());
    await expect.poll(() => document.activeElement).toBe(search());
    expect(page.getByRole("combobox", { name: "Model" }).elements()).toEqual([trigger()]);
  });

  it("finds models by each word of their name, provider or description, ignoring case and accents", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={providers} defaultValue="sonnet" />);
    await open(trigger());
    const find = async (query: string, names: string[]) => {
      await userEvent.fill(search()!, query);
      await expect.poll(() => shown()).toEqual(names);
    };
    await find("GPT-6.2", ["GPT-6.2 Sol"]);
    await find("openai", ["GPT-6.2 Sol", "GPT-6 Luna"]);
    await find("DEEP", ["GPT-6.2 Sol"]);
    await find("medium", ["Mistral Médium"]);
    await find("clàude hard", ["Claude Opus 5"]);
    await find("claude nothing", []);
    await find("", ["Claude Opus 5", "Claude Sonnet 5", "GPT-6.2 Sol", "GPT-6 Luna", "Gemini 4", "Grok 4.7", "MAI Code 2", "Auto", "Mistral Médium"]);
  });

  it("hides a heading with no match left, and says when nothing matches", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={[{ value: "first", name: "First" }, ...providers]} defaultValue="sonnet" />);
    await open(trigger());
    const empty = () => popup()!.querySelector('[data-slot="model-picker-empty"]')!;
    expect(empty().textContent).toBe("");
    await userEvent.fill(search()!, "g");
    await expect.poll(() => headings()).toEqual(["OpenAI", "More"]);
    await userEvent.fill(search()!, "first");
    await expect.poll(() => shown()).toEqual(["First"]);
    expect(headings()).toEqual([]);
    await userEvent.fill(search()!, "zzz");
    await expect.poll(() => empty().textContent).toBe("No models match");
    expect(empty().getAttribute("role")).toBe("status");
    expect(page.getByRole("option").elements()).toHaveLength(0);
  });

  it("names its search and its empty line in the app's words", async () => {
    const { trigger } = await render(<ModelPicker label="Modell" models={providers} defaultValue="sonnet" searchPlaceholder="Suchen" emptyLabel="Keine Modelle" />);
    await open(trigger());
    await expect.element(page.getByRole("combobox", { name: "Suchen" })).toHaveAttribute("placeholder", "Suchen");
    await userEvent.fill(search()!, "zzz");
    await expect.poll(() => popup()!.querySelector('[data-slot="model-picker-empty"]')!.textContent).toBe("Keine Modelle");
  });

  it("keeps its size as the search filters, so the search stays where it is", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={providers} defaultValue="sonnet" />);
    await open(trigger());
    const [box, top] = [popup()!.getBoundingClientRect(), search()!.getBoundingClientRect().top];
    await userEvent.fill(search()!, "luna");
    await expect.poll(() => shown()).toEqual(["GPT-6 Luna"]);
    expect([popup()!.getBoundingClientRect().width, popup()!.getBoundingClientRect().height, search()!.getBoundingClientRect().top]).toEqual([box.width, box.height, top]);
  });

  it("carries the effort over to a model found by a search, as a click does", async () => {
    const onPick = vi.fn();
    const { trigger } = await render(<Kept start="sonnet-5" startEffort="high" models={models} onPick={onPick} searchFrom={0} />);
    await open(trigger());
    await userEvent.fill(search()!, "gpt-6");
    await expect.poll(() => shown()).toEqual(["GPT-6 mini", "GPT-6"]);
    await userEvent.click(option(/^GPT-6\s?1x/));
    // GPT-6 has no High, so it runs at its first, Low.
    expect(onPick).toHaveBeenLastCalledWith("gpt-6", "low");
    await closed();
    await open(trigger());
    await expect.poll(() => document.activeElement).toBe(search());
    await userEvent.keyboard("sonnet");
    await expect.poll(() => option(/^Claude Sonnet 5/).element().hasAttribute("data-highlighted")).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(onPick).toHaveBeenLastCalledWith("sonnet-5", "low");
  });
});

describe("ModelPicker marks", () => {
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
    // The provider is read before the name, so the mark adds nothing a screen reader misses.
    await expect.element(option(/^OpenAI,\s*GPT-6\.2 Sol/)).toHaveAttribute("aria-selected", "true");
    // A model with no provider has no mark and reads its name alone.
    expect(option(/^Plain$/).element().querySelector('[data-slot="model-picker-mark"]')).toBeNull();
    // The button keeps to the name, so its width does not change.
    expect(trigger().querySelector('[data-slot="model-picker-mark"]')).toBeNull();
    expect(trigger().querySelector('[data-slot="model-picker-value"]')!.textContent).toBe("GPT-6.2 Sol");
  });

  it("draws the mark as a small circle from the theme, or the app's own image in it", async () => {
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
    await open(trigger());
    const [ours, gemini] = [...popup()!.querySelectorAll<HTMLElement>('[data-slot="model-picker-mark"]')];
    expect(ours!.querySelector("svg[data-test-logo]")).not.toBeNull();
    expect([ours!.textContent, ours!.getAttribute("data-provider")]).toEqual(["", "Acme"]);
    const probe = document.body.appendChild(document.createElement("div"));
    probe.style.background = "var(--muted)";
    const muted = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const style = getComputedStyle(gemini!);
    expect([gemini!.getBoundingClientRect().width, gemini!.getBoundingClientRect().height, style.backgroundColor]).toEqual([20, 20, muted]);
    expect(style.borderTopLeftRadius).not.toBe("0px");
    // The mark sits on the name's line, and the row's line starts under the name.
    const row = option(/^Acme,\s*Ours/).element();
    const [mark, name, note] = ["mark", "name", "description"].map((slot) => row.querySelector(`[data-slot="model-picker-${slot}"]`)!.getBoundingClientRect());
    expect(Math.abs(mark!.top + mark!.height / 2 - (name!.top + name!.height / 2))).toBeLessThan(1);
    expect(note!.left).toBe(name!.left);
    expect(mark!.right).toBeLessThan(name!.left);
  });
});

/** Long names with short forms, efforts with long words, a long name with no short one, and a model without efforts. */
const fitting: ModelPickerModels = [
  { value: "sonnet-4-5", name: "Claude Sonnet 4.5", shortName: "Sonnet", efforts: ["low", "medium", "high", "xhigh"], defaultEffort: "medium" },
  { value: "sol", name: "GPT-6.2 Sol", shortName: "GPT-6.2", efforts: ["low", "medium", "high", "xhigh"], defaultEffort: "xhigh" },
  { value: "haiku-4-5", name: "Claude Haiku 4.5", efforts: ["low", "medium", "high"], defaultEffort: "high" },
  { value: "opus-4-1", name: "Claude Opus 4.1", shortName: "Opus" },
];

/** The elements a screen reader reads in an element: neither hidden from it nor out of the page. */
function heard(element: Element): string {
  if (element.getAttribute("aria-hidden") === "true" || getComputedStyle(element).display === "none") return "";
  return [...element.childNodes].map((node) => (node.nodeType === Node.TEXT_NODE ? node.textContent : node instanceof Element ? heard(node) : "")).join("");
}

/**
 * What a width shows and what it hides: every drawn box in the picker that is narrower than its own content, and the forms
 * on show, and any that reaches out of the picker's box. Out of it are the boxes no one sees: absolutely placed ones
 * (screen-reader text, a finger's hit area), Base UI's hidden form input, the picker's invisible copies of its buttons,
 * and the rows and rooms that judge its steps, which draw nothing and let the buttons run past them.
 */
function look(picker: HTMLElement) {
  const box = picker.getBoundingClientRect();
  const drawn = [...picker.querySelectorAll<HTMLElement>("*")].filter(
    (element) =>
      element.getClientRects().length > 0 &&
      getComputedStyle(element).position !== "absolute" &&
      !(element instanceof SVGElement) &&
      !(element instanceof HTMLInputElement) &&
      !element.closest('[data-slot^="model-picker-sizer"]') &&
      !element.getAttribute("data-slot")?.startsWith("model-picker-fit"),
  );
  const outside = (element: Element) => {
    const edge = element.getBoundingClientRect();
    return edge.right > box.right + 0.5 || edge.left < box.left - 0.5 || edge.bottom > box.bottom + 0.5;
  };
  return {
    width: box.width,
    clipped: [picker, ...drawn].filter((element) => element.scrollWidth > element.clientWidth || outside(element)).map((element) => element.getAttribute("data-slot") ?? element.tagName),
    ellipsis: [picker, ...picker.querySelectorAll("*")].some((element) => getComputedStyle(element).textOverflow === "ellipsis") || (picker.textContent ?? "").includes("\u2026"),
    // The forms on show, in order: one out of its widths is not drawn, or is screen-reader text.
    forms: [...picker.querySelectorAll<Element>('[data-slot="model-picker-value"], [data-slot="model-picker-name-short"], [data-slot="model-picker-effort-word"], [data-slot="model-picker-meter"]')]
      .filter((form) => form.getClientRects().length > 0 && getComputedStyle(form).position !== "absolute")
      .map((form) => (form.getAttribute("data-slot") === "model-picker-meter" ? `meter ${form.getAttribute("data-level")}/${form.getAttribute("data-bars")}` : (form.getAttribute("data-short") ?? form.textContent))),
  };
}

const widths = Array.from({ length: 22 }, (_, step) => 180 + step * 20);

describe("ModelPicker fitting", () => {
  it.each([
    ["Claude Sonnet 4.5 at Medium", "sonnet-4-5", "Claude Sonnet 4.5", "Medium"],
    ["GPT-6.2 Sol at Extra high", "sol", "GPT-6.2 Sol", "Extra high"],
    ["Claude Haiku 4.5 at High, which has no short name", "haiku-4-5", "Claude Haiku 4.5", "High"],
    ["Claude Opus 4.1, which has no efforts", "opus-4-1", "Claude Opus 4.1", null],
  ])("keeps every word of %s whole from 180 to 600 px, reading the same at every width", async (_case, value, name, effort) => {
    const { host, picker, trigger } = await render(
      <div data-test-harness="" style={{ width: 180 }}>
        <ModelPicker label="Model" models={fitting} defaultValue={value} />
      </div>,
    );
    const frame = host.firstElementChild as HTMLElement;
    const effortButton = () => picker().querySelector<HTMLElement>('[data-ouro-part="effort"]');
    for (const width of widths) {
      frame.style.width = `${width}px`;
      const seen = look(picker());
      expect({ width, clipped: seen.clipped, ellipsis: seen.ellipsis }).toEqual({ width, clipped: [], ellipsis: false });
      expect(seen.width).toBeLessThanOrEqual(width + 0.5);
      expect(heard(trigger())).toBe(name);
      expect(effortButton() && heard(effortButton()!)).toBe(effort);
      await expect.element(trigger()).toHaveAccessibleName("Model");
      await expect.element(trigger()).not.toHaveAccessibleDescription();
      if (effort) await expect.element(effortButton()!).toHaveAccessibleName("Reasoning effort");
    }
  });

  it("steps down through its forms as it narrows, and shows each at the widths it fits", async () => {
    const ladders: Array<[string, string[][]]> = [
      ["sol", [["GPT-6.2 Sol", "Extra high"], ["GPT-6.2", "Extra high"], ["GPT-6.2", "X-high"], ["GPT-6.2", "meter 4/4"]]],
      // An effort whose one word is its name keeps it until the meter takes over.
      ["sonnet-4-5", [["Claude Sonnet 4.5", "Medium"], ["Sonnet", "Medium"], ["Sonnet", "meter 2/4"]]],
      ["haiku-4-5", [["Claude Haiku 4.5", "High"], ["Claude Haiku 4.5", "meter 3/3"]]],
      ["opus-4-1", [["Claude Opus 4.1"], ["Opus"]]],
    ];
    for (const [value, steps] of ladders) {
      const { host, picker } = await render(
        <div data-test-harness="" style={{ width: 420 }}>
          <ModelPicker label="Model" models={fitting} defaultValue={value} />
        </div>,
      );
      const frame = host.firstElementChild as HTMLElement;
      // The width each step's buttons drew, from the widest room down, to show that the step before never fits where a
      // smaller one shows, and that each one shown fits; the smallest may wrap the effort button under the model's.
      const drew: number[] = [];
      const shown: number[] = [];
      for (let width = 420; width >= 100; width -= 2) {
        frame.style.width = `${width}px`;
        const step = steps.findIndex((forms) => JSON.stringify(forms) === JSON.stringify(look(picker()).forms));
        const buttons = [...picker().querySelectorAll('[data-ouro-part="trigger"], [data-ouro-part="effort"]')].map((button) => button.getBoundingClientRect());
        const oneLine = buttons.every((button) => Math.abs(button.top - buttons[0]!.top) < 1);
        const extent = buttons.at(-1)!.right - buttons[0]!.left;
        expect({ value, width, step: step >= 0 }).toEqual({ value, width, step: true });
        if (shown.at(-1) !== step) shown.push(step);
        if (step < steps.length - 1) expect({ value, width, fits: oneLine && extent <= width + 0.5 }).toEqual({ value, width, fits: true });
        if (step > 0) expect({ value, width, before: drew[step - 1]! > width - 0.5 }).toEqual({ value, width, before: true });
        if (oneLine) drew[step] = extent;
      }
      expect({ value, shown }).toEqual({ value, shown: steps.map((_, step) => step) });
    }
  });

  it("asks a parent that sizes to its content for its smallest form at least, and its whole forms at most", async () => {
    const opus = [{ value: "opus", name: "Claude Opus 4.1", shortName: "Opus", efforts: ["low", "high"] }];
    const { host } = await render(
      <>
        <div data-test-harness="" style={{ width: "min-content" }}>
          <ModelPicker label="Model for this chat" models={opus} defaultValue="opus" />
        </div>
        <div data-test-harness="" style={{ width: "max-content" }}>
          <ModelPicker label="Model for this chat" models={opus} defaultValue="opus" />
        </div>
      </>,
    );
    const [least, most] = [...host.querySelectorAll<HTMLElement>('[data-ouro="model-picker"]')];
    const drawn = (picker: HTMLElement) => picker.querySelector('[data-ouro-part="effort"]')!.getBoundingClientRect().right - picker.querySelector('[data-ouro-part="trigger"]')!.getBoundingClientRect().left;
    expect([look(least!).forms, look(least!).clipped]).toEqual([["Opus", "meter 1/2"], []]);
    expect(least!.getBoundingClientRect().width).toBeCloseTo(drawn(least!), 0);
    expect([look(most!).forms, look(most!).clipped]).toEqual([["Claude Opus 4.1", "Low"], []]);
    expect(most!.getBoundingClientRect().width).toBeCloseTo(drawn(most!), 0);
    // Without efforts: the short name's button at least, the whole name's at most.
    const { host: plainHost } = await render(
      <>
        <div data-test-harness="" style={{ width: "min-content" }}>
          <ModelPicker label="Model for this chat" models={fitting} defaultValue="opus-4-1" />
        </div>
        <div data-test-harness="" style={{ width: "max-content" }}>
          <ModelPicker label="Model for this chat" models={fitting} defaultValue="opus-4-1" />
        </div>
      </>,
    );
    const [plainLeast, plainMost] = [...plainHost.querySelectorAll<HTMLElement>('[data-ouro="model-picker"]')];
    const button = (picker: HTMLElement) => picker.querySelector('[data-ouro-part="trigger"]')!.getBoundingClientRect().width;
    expect([look(plainLeast!).forms, look(plainLeast!).clipped]).toEqual([["Opus"], []]);
    expect(plainLeast!.getBoundingClientRect().width).toBeCloseTo(button(plainLeast!), 0);
    expect([look(plainMost!).forms, look(plainMost!).clipped]).toEqual([["Claude Opus 4.1"], []]);
    expect(plainMost!.getBoundingClientRect().width).toBeCloseTo(button(plainMost!), 0);
  });

  it("fills the slot it sits in, with its buttons at the start", async () => {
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
    for (const slot of [inRow!, inBlock!]) {
      expect(slot.querySelector('[data-ouro-part="trigger"]')!.getBoundingClientRect().left).toBeCloseTo(slot.getBoundingClientRect().left, 0);
      expect(look(slot).clipped).toEqual([]);
    }
    expect(picker()).toBe(inRow);
  });

  it("shares a Composer's row with the text, stepping down there, and wraps under it only when its smallest form can't fit", async () => {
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
        return { beside: slot.getBoundingClientRect().top < text.bottom, seen: look(slot) };
      };
      const wide = at(1248);
      expect([wide.beside, wide.seen.forms, wide.seen.clipped]).toEqual([true, ["Claude Sonnet 4.5", "Medium"], []]);
      // Its buttons sit at the end of the room they ask for, beside the send button, as before it could step down.
      const effort = host.querySelector('[data-ouro-part="effort"]')!.getBoundingClientRect();
      expect(host.querySelector('[data-ouro-part="send"]')!.getBoundingClientRect().left - effort.right).toBeLessThan(16);
      const narrower = at(480);
      expect([narrower.beside, narrower.seen.forms[0], narrower.seen.clipped]).toEqual([true, "Sonnet", []]);
      const phone = at(358);
      expect([phone.beside, phone.seen.forms, phone.seen.clipped]).toEqual([false, ["Claude Sonnet 4.5", "Medium"], []]);
    } finally {
      await page.viewport(414, 896);
    }
  });

  // A Composer with a ModelPicker and its send button measured 54 px tall at 1280 px and 122 px at 390 px, empty and with
  // a one-line draft, in Chromium and WebKit, before the picker could step down (#5717).
  it.each([
    [1280, "", 54],
    [1280, "Fix the flaky test", 54],
    [390, "", 122],
    [390, "Fix the flaky test", 122],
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

  // Before the picker could step down, a Composer's actions were as wide as the picker's buttons drew. A stand-in that
  // wide in the actions is that layout, under any theme: main measured the text 984 px wide in Chromium and 986.55 px in
  // WebKit, and a 96-word draft three lines and 94 px tall, with the story's model at High (#5717).
  const storyModels: ModelPickerModels = [{ value: "claude-sonnet-5", name: "Claude Sonnet 5", efforts: ["low", "medium", "high"], defaultEffort: "medium" }];
  const draftWords = "Fix the flaky test in the composer and check that the layout holds at every width we ship".split(" ");
  const sideBySide = async (draft: string) => {
    await page.viewport(1280, 800);
    const { host } = await render(
      <div data-test-harness="" style={{ width: 1248 }}>
        <Composer label="Ask Copilot" defaultValue={draft} onSend={() => {}} actions={<ModelPicker label="Model" models={storyModels} defaultValue="claude-sonnet-5" effort="high" />} />
      </div>,
    );
    const buttons = [...host.querySelectorAll('[data-ouro-part="trigger"], [data-ouro-part="effort"]')].map((button) => button.getBoundingClientRect());
    const drew = buttons.at(-1)!.right - buttons[0]!.left;
    const { host: before } = await render(
      <div data-test-harness="" style={{ width: 1248 }}>
        <Composer label="Ask Copilot" defaultValue={draft} onSend={() => {}} actions={<span data-test-harness="" style={{ display: "inline-block", width: drew, height: 1 }} />} />
      </div>,
    );
    const measure = (root: HTMLElement) => ({
      text: root.querySelector("textarea")!.getBoundingClientRect().width,
      height: root.querySelector<HTMLElement>('[data-ouro="composer"]')!.getBoundingClientRect().height,
    });
    return { now: measure(host), before: measure(before) };
  };

  it("leaves a Composer's text as wide as before at 1280 px, taking only the room its whole forms need", async () => {
    try {
      const { now, before } = await sideBySide("");
      expect(Math.abs(now.text - before.text)).toBeLessThanOrEqual(1);
    } finally {
      await page.viewport(414, 896);
    }
  });

  it("keeps a Composer with a three-line draft as tall as before at 1280 px", async () => {
    try {
      const { now, before } = await sideBySide(Array.from({ length: 96 }, (_, index) => draftWords[index % draftWords.length]).join(" "));
      expect(Math.round(now.height)).toBe(Math.round(before.height));
    } finally {
      await page.viewport(414, 896);
    }
  });

  it("shows a short form only where it differs, and uses an effort's own one word or its name's first", async () => {
    const { host, picker } = await render(
      <div data-test-harness="" style={{ width: 160 }}>
        <ModelPicker
          label="Model"
          models={[{ value: "auto", name: "Auto", shortName: "Auto", efforts: ["medium", { value: "deep", name: "Deep thought" }, { value: "q", name: "Quick pass", shortName: "Fast" }] }]}
          defaultValue="auto"
          effort="deep"
        />
      </div>,
    );
    expect(picker().querySelector('[data-slot="model-picker-name-short"]')).toBeNull();
    expect(picker().querySelector('[data-ouro-part="trigger"]')!.textContent).toBe("Auto");
    expect(picker().querySelector('[data-ouro-part="effort"]')!.textContent).toBe("Deep thought");
    expect(look(picker()).forms).toEqual(["Auto", "Deep"]);
    const { picker: other } = await render(
      <div data-test-harness="" style={{ width: 160 }}>
        <ModelPicker label="Model" models={[{ value: "auto", name: "Auto", efforts: [{ value: "q", name: "Quick pass", shortName: "Fast" }] }]} defaultValue="auto" />
      </div>,
    );
    expect(look(other()).forms).toEqual(["Auto", "Fast"]);
    void host;
  });

  it("draws the effort as a meter filled to the chosen effort, one bar per effort, while screen readers hear its name", async () => {
    const { picker } = await render(
      <div data-test-harness="" style={{ width: 100 }}>
        <ModelPicker label="Model" models={fitting} defaultValue="sonnet-4-5" effort="low" />
      </div>,
    );
    const meter = picker().querySelector<SVGElement>('[data-slot="model-picker-meter"]')!;
    expect(look(picker()).forms).toEqual(["Sonnet", "meter 1/4"]);
    expect([...meter.querySelectorAll("rect")].map((bar) => bar.getAttribute("opacity"))).toEqual(["1", "0.3", "0.3", "0.3"]);
    // Bars rise from 5 to 14 units, evenly spaced across the 16-unit box, all standing on one line.
    expect([...meter.querySelectorAll("rect")].map((bar) => ["x", "y", "height"].map((name) => Number(Number(bar.getAttribute(name)).toFixed(2))))).toEqual([
      [0, 9.5, 5],
      [4.67, 6.5, 8],
      [9.33, 3.5, 11],
      [14, 0.5, 14],
    ]);
    expect(meter.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(heard(picker().querySelector('[data-ouro-part="effort"]')!)).toBe("Low");
  });

  it("lists every model by its whole name, whatever its short one", async () => {
    const { trigger } = await render(<ModelPicker label="Model" models={fitting} defaultValue="sol" />);
    await open(trigger());
    expect(shown()).toEqual(["Claude Sonnet 4.5", "GPT-6.2 Sol", "Claude Haiku 4.5", "Claude Opus 4.1"]);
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
    expect(picked).toHaveBeenCalledWith("haiku-5", null);
    expect(document.activeElement).toBe(trigger());
  });

  it("follows the footer the app passes while the list is open, and draws nothing for an empty one", async () => {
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
    const { effort } = await render(<ModelPicker label="Model" models={models} defaultValue="sonnet-5" footer="Context: 4%" />);
    await open(effort()!);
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

  it.each([
    ["options", '<ModelPicker models={[{ value: "gpt-6", name: "GPT-6" }]} />'],
    ["items", '<ModelPicker models={[{ value: "gpt-6", name: "GPT-6" }]} />'],
    ["model", "<ModelPicker value={model} onValueChange={setModel} />"],
    ["selected", "<ModelPicker value={model} onValueChange={setModel} />"],
    ["onChange", "<ModelPicker onValueChange={(value) => setModel(value)} />"],
    ["reasoningEffort", "<ModelPicker effort={effort} onEffortChange={setEffort} />"],
    ["searchable", "<ModelPicker searchFrom={0} />"],
    ["showSearch", "<ModelPicker searchFrom={0} />"],
  ])("names the fix for the guessed prop %s", async (prop, fix) => {
    await render(<ModelPicker label="Model" models={models} {...({ [prop]: "x" } as object)} />);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`[ouro-ui] ModelPicker: ${prop} is not a prop`));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`Fix: ${fix}.`));
  });

  it.each(["short", "abbreviation"])("names the fix for a model's guessed field %s", async (field) => {
    await render(<ModelPicker label="Model" models={[{ value: "sonnet", name: "Claude Sonnet 5", ...({ [field]: "Sonnet" } as object) }]} defaultValue="sonnet" />);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('[ouro-ui] ModelPicker: a model\'s short form is shortName, so the button showed its name. Fix: <ModelPicker models={[{ value: "claude-sonnet-5", name: "Claude Sonnet 5", shortName: "Sonnet" }]} />.'),
    );
  });

  it("names the fix for an appearance class", async () => {
    await render(<ModelPicker label="Model" models={models} className="bg-red-500" />);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[ouro-ui] ModelPicker: '));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('remove "bg-red-500"; ModelPicker sets its own look from the theme'));
  });

  it("applies font-metric centering padding to the search input", async () => {
    const prev = document.body.style.fontFamily;
    document.body.style.fontFamily = '"OuroModelPickerCenterTest"';
    vi.spyOn(CanvasRenderingContext2D.prototype, "measureText").mockReturnValue({
      fontBoundingBoxAscent: 15,
      fontBoundingBoxDescent: 3,
      actualBoundingBoxAscent: 10,
    } as TextMetrics);
    try {
      await render(<ModelPicker label="Model" models={models} searchFrom={0} />);
      await userEvent.click(document.querySelector<HTMLButtonElement>('[data-ouro-control="model-picker"][data-ouro-part="trigger"]')!);
      await expect.poll(() => document.querySelector<HTMLInputElement>('input[data-ouro-part="search"]')).not.toBeNull();
      const input = document.querySelector<HTMLInputElement>('input[data-ouro-part="search"]')!;
      expect(input.style.getPropertyValue("--ouro-input-pb")).toBe("2px");
    } finally {
      document.body.style.fontFamily = prev;
    }
  });
});
