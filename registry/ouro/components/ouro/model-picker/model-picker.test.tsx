<ModelPicker label="Model" models={many} defaultValue="m0" />);
    await open(trigger());
    await openRow("model");
    await expect.poll(() => document.activeElement).toBe(search());
    await userEvent.keyboard("{Escape}{Escape}");
    await closed();
    await open(trigger());
    await userEvent.hover(rowFor("model")!);
    await expect.poll(() => popups().length).toBeGreaterThan(1);
    await settled(popup);
    expect(document.activeElement).not.toBe(search());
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

  it("keeps the models marked more under a More models row, and lists them once the chosen one is among them", async () => {
    const picked = vi.fn();
    const { trigger } = await render(<Kept models={list} start="a" onPick={picked} />);
    await open(trigger());
    expect(shown()).toEqual(["Alpha", "Beta"]);
    expect(rowFor("more-models")!.textContent).toContain("More models");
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
    const many: ModelPickerModels = Array.from({ length: 8 }, (_, n) => ({ value: `m${n}`, name: `Model ${n}`, efforts: ["low", "high"] }));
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
});
