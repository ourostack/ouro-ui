import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { ContextMeter } from "@/registry/ouro/components/ouro/context-meter/context-meter";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.padding = "240px 24px 24px";
  host.style.maxWidth = "520px";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return {
    host,
    rerender: (next: ReactNode) => act(async () => root.render(next)),
    root: () => host.querySelector<HTMLElement>('[data-ouro="context-meter"]'),
    meter: () => host.querySelector<HTMLElement>('[role="meter"]')!,
    button: () => host.querySelector<HTMLElement>('[data-ouro-part="trigger"]')!,
    arc: () => host.querySelector<SVGCircleElement>("[data-ouro-context-meter-arc]"),
    percent: () => host.querySelector<HTMLElement>('[data-slot="context-meter-percent"]'),
    glyph: () => host.querySelector<HTMLElement>('[data-slot="context-meter-glyph"]')!,
  };
}

/** The colour a theme variable, or a colour built from them, computes to, read from an element that paints it. */
function themeColor(variable: string): string {
  const probe = document.createElement("span");
  probe.style.color = variable.startsWith("--") ? `var(${variable})` : variable;
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

const details = () => page.getByRole("dialog", { name: "Context window" });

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

describe("ContextMeter", () => {
  it("is a meter named by its label, from 0 to the limit, with the tokens and the share as its value text", async () => {
    const { meter } = await render(<ContextMeter used={48000} limit={200000} />);
    await expect.element(page.getByRole("meter", { name: "Context window" })).toBeInTheDocument();
    expect(meter().getAttribute("aria-valuenow")).toBe("48000");
    expect(meter().getAttribute("aria-valuemin")).toBe("0");
    expect(meter().getAttribute("aria-valuemax")).toBe("200000");
    expect(meter().getAttribute("aria-valuetext")).toBe("48K of 200K tokens (24%)");
  });

  it("is a quiet ring with no number while the window is under 80% full, drawn to the share used", async () => {
    const { button, arc, percent, root } = await render(<ContextMeter used={48000} limit={200000} />);
    expect(root()!.dataset["level"]).toBe("calm");
    expect(percent()).toBeNull();
    expect(button().textContent).toBe("");
    expect(arc()!.getAttribute("stroke-dasharray")).toBe("24 100");
    expect(getComputedStyle(arc()!).stroke).toBe(themeColor("--muted-foreground"));
    // Alone, the ring makes a square button.
    const box = button().getBoundingClientRect();
    expect(box.width).toBeCloseTo(box.height, 0);
  });

  it("draws no arc at nothing used", async () => {
    const { arc, meter } = await render(<ContextMeter used={0} limit={200000} />);
    expect(arc()).toBeNull();
    expect(meter().getAttribute("aria-valuetext")).toBe("0 of 200K tokens (0%)");
    expect(warn).not.toHaveBeenCalled();
  });

  it("colours its ring and percentage by level: muted, then the tones mixed 20% toward the foreground", async () => {
    const { glyph, button, rerender } = await render(<ContextMeter used={10} limit={100} />);
    expect(getComputedStyle(glyph()).color).toBe(themeColor("--muted-foreground"));
    // Alone, the ring sits in a square button with no padding of its own.
    expect(getComputedStyle(button()).paddingInlineStart).toBe("0px");
    await rerender(<ContextMeter used={85} limit={100} />);
    expect(getComputedStyle(glyph()).color).toBe(themeColor("color-mix(in oklab, var(--warning) 80%, var(--foreground))"));
    // With its percentage, the button pads it a little.
    expect(getComputedStyle(button()).paddingInlineStart).toBe("8px");
    await rerender(<ContextMeter used={99} limit={100} />);
    expect(getComputedStyle(glyph()).color).toBe(themeColor("color-mix(in oklab, var(--destructive) 80%, var(--foreground))"));
  });

  it.each([
    [158000, "calm", null],
    [159000, "warning", "80%"],
    [188000, "warning", "94%"],
    [189000, "full", "95%"],
  ])("at %i of 200K tokens it is %s, showing %s, by the percentage it shows", async (used, level, shown) => {
    const { root, percent } = await render(<ContextMeter used={used} limit={200000} />);
    expect(root()!.dataset["level"]).toBe(level);
    expect(percent()?.textContent ?? null).toBe(shown);
  });

  it("turns to the warning tone from 80%, and the destructive tone from 95%", async () => {
    const { arc, rerender } = await render(<ContextMeter used={170000} limit={200000} />);
    expect(getComputedStyle(arc()!).stroke).toBe(themeColor("color-mix(in oklab, var(--warning) 80%, var(--foreground))"));
    await rerender(<ContextMeter used={196000} limit={200000} />);
    expect(getComputedStyle(arc()!).stroke).toBe(themeColor("color-mix(in oklab, var(--destructive) 80%, var(--foreground))"));
  });

  it("names its button by the label and describes it with the value, for a keyboard user", async () => {
    const { rerender } = await render(<ContextMeter used={48000} limit={200000} />);
    const button = page.getByRole("button", { name: "Context window", exact: true });
    await expect.element(button).toHaveAccessibleDescription("48K of 200K tokens (24%)");
    await rerender(<ContextMeter used={170000} limit={200000} />);
    await expect.element(page.getByRole("button", { name: "Context window, 85%", exact: true })).toBeVisible();
  });

  it("opens its details on a press: the tokens, the share and what fills the window", async () => {
    const { button } = await render(
      <ContextMeter
        used={48000}
        limit={200000}
        breakdown={[
          { label: "System", tokens: 4000 },
          { label: "Messages", tokens: 30000 },
          { label: "Tools", tokens: 12500 },
          { label: "Files", tokens: 1500 },
        ]}
      />,
    );
    await userEvent.click(button());
    await expect.element(details()).toBeVisible();
    expect(details().element().querySelector("p")!.textContent).toBe("48K of 200K tokens (24%)");
    const rows = [...details().element().querySelectorAll("dt")].map((term) => `${term.textContent} ${term.nextElementSibling!.textContent}`);
    expect(rows).toEqual(["System 4K", "Messages 30K", "Tools 12.5K", "Files 1.5K"]);
  });

  it("shows no breakdown for an empty one", async () => {
    const { button } = await render(<ContextMeter used={48000} limit={200000} breakdown={[]} />);
    await userEvent.click(button());
    await expect.element(details()).toBeVisible();
    expect(details().element().querySelector("dl")).toBeNull();
  });

  it("leaves the page live while its details are open: a press outside reaches what it lands on", async () => {
    const pressed = vi.fn();
    const { button } = await render(
      <>
        <ContextMeter used={48000} limit={200000} />
        <button type="button" onClick={pressed} data-test-harness="">
          Elsewhere
        </button>
      </>,
    );
    await userEvent.click(button());
    await expect.element(details()).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Elsewhere" }));
    expect(pressed).toHaveBeenCalledOnce();
    await expect.element(details()).not.toBeInTheDocument();
  });

  it("writes its counts in the reader's locale once hydrated, and in en-US before", async () => {
    const format = vi.spyOn(Intl, "NumberFormat");
    expect(renderToString(<ContextMeter used={48000} limit={200000} />)).toContain("48K of 200K tokens (24%)");
    expect(format.mock.calls.length).toBeGreaterThan(0);
    expect(format.mock.calls.every((call) => call[0] === "en-US")).toBe(true);
    format.mockClear();
    await render(<ContextMeter used={48000} limit={200000} />);
    expect(format.mock.calls.length).toBeGreaterThan(0);
    expect(format.mock.calls.every((call) => call[0] === undefined)).toBe(true);
  });

  it("opens its details on Enter, and Escape closes them back to the button", async () => {
    const { button } = await render(<ContextMeter used={48000} limit={200000} />);
    button().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(details()).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(details()).not.toBeInTheDocument();
    await expect.poll(() => document.activeElement).toBe(button());
  });

  it("marks an estimate: ~ on the screen, about and estimated for a screen reader", async () => {
    const { meter, button } = await render(<ContextMeter used={48000} limit={200000} estimated breakdown={[{ label: "Messages", tokens: 48000 }]} />);
    expect(meter().getAttribute("aria-valuetext")).toBe("about 48K of 200K tokens (24%), estimated");
    await userEvent.click(button());
    await expect.element(details()).toBeVisible();
    expect(details().element().querySelector("p")!.textContent).toBe("~48K of 200K tokens (24%), estimated");
    expect(details().element().querySelector("dd")!.textContent).toBe("~48K");
  });

  it("reads past the limit as full, and keeps the real count in words", async () => {
    const { meter, root, percent } = await render(<ContextMeter used={210000} limit={200000} />);
    expect(root()!.dataset["level"]).toBe("full");
    expect(meter().getAttribute("aria-valuenow")).toBe("200000");
    expect(meter().getAttribute("aria-valuetext")).toBe("210K of 200K tokens (100%)");
    expect(percent()!.textContent).toBe("100%");
  });

  it("takes its label as its name and its details' title", async () => {
    const { button } = await render(<ContextMeter used={1000} limit={8000} label="Context" />);
    await expect.element(page.getByRole("meter", { name: "Context" })).toBeInTheDocument();
    await userEvent.click(button());
    await expect.element(page.getByRole("dialog", { name: "Context" })).toBeVisible();
  });

  it("writes the counts in en-US in the server's HTML", () => {
    const html = renderToString(<ContextMeter used={48000} limit={200000} />);
    expect(html).toContain('aria-valuetext="48K of 200K tokens (24%)"');
    expect(html).toContain('data-ouro="context-meter"');
  });

  it("sits in a Composer's actions row at the height of Send", async () => {
    await render(<Composer label="Ask your agent" onSend={() => {}} actions={<ContextMeter used={48000} limit={200000} />} />);
    const meter = page.getByRole("button", { name: "Context window" }).element();
    const send = page.getByRole("button", { name: "Send" }).element();
    expect(meter.getBoundingClientRect().height).toBeCloseTo(send.getBoundingClientRect().height, 0);
    expect(Math.abs(meter.getBoundingClientRect().top - send.getBoundingClientRect().top)).toBeLessThan(1);
  });

  it("forwards a ref to its button, and its className is layout on the root", async () => {
    let element: HTMLButtonElement | null = null;
    const { root, button } = await render(<ContextMeter used={1} limit={10} className="ms-6" ref={(node) => void (element = node)} />);
    expect(element).toBe(button());
    expect(getComputedStyle(root()!).marginInlineStart).toBe("24px");
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("ContextMeter dev messages", () => {
  it("shows nothing for a window of no size, and names the fix", async () => {
    const { root } = await render(<ContextMeter used={10} limit={0} />);
    expect(root()).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      "[ouro-ui] ContextMeter: limit is 0, so there is no window to measure and the meter shows nothing. Fix: {contextWindow ? <ContextMeter used={used} limit={contextWindow} /> : null}.",
    );
  });

  it("counts a negative use as none, and names the fix", async () => {
    const { meter } = await render(<ContextMeter used={-5} limit={100} />);
    expect(meter().getAttribute("aria-valuenow")).toBe("0");
    expect(meter().getAttribute("aria-valuetext")).toBe("0 of 100 tokens (0%)");
    expect(warn).toHaveBeenCalledWith("[ouro-ui] ContextMeter: used is -5; it counts tokens, from 0. Fix: <ContextMeter used={Math.max(0, used)} limit={limit} />.");
  });

  it.each([
    ["value", "value is not a prop; the tokens in use are used", "<ContextMeter used={48000} limit={200000} />"],
    ["max", "max is not a prop; the window's size is limit", "<ContextMeter used={48000} limit={200000} />"],
    ["contextWindow", "contextWindow is not a prop; the window's size is limit", "<ContextMeter used={used} limit={contextWindow} />"],
    ["estimate", "estimate is not a prop", "<ContextMeter used={used} limit={limit} estimated />"],
  ])("names the fix for the guessed prop %s", async (prop, problem, fix) => {
    await render(<ContextMeter used={1} limit={10} {...({ [prop]: 1 } as object)} />);
    expect(warn).toHaveBeenCalledWith(`[ouro-ui] ContextMeter: ${problem}. Fix: ${fix}.`);
  });

  it("names the fix for an appearance class", async () => {
    await render(<ContextMeter used={1} limit={10} className="text-red-500" />);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("[ouro-ui] ContextMeter: "));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('remove "text-red-500"; ContextMeter colours itself by how full the window is'));
  });
});
