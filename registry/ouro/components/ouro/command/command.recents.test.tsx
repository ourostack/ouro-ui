import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Command } from "@/registry/ouro/components/ouro/command/command";
import { fairShare } from "@/registry/ouro/components/ouro/command/command-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Runs in Chromium and WebKit.

const roots: Root[] = [];
const mounted: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
}

const chips = () => [...document.querySelectorAll<HTMLButtonElement>('[data-ouro-part="recent"]')];
const input = () => document.querySelector<HTMLInputElement>('[data-ouro-part="input"]')!;
const highlighted = () => document.querySelector("[data-highlighted]");

beforeEach(async () => {
  await page.viewport(1280, 800);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted.splice(0)) node.remove();
});

describe("Command recents", () => {
  const open = (onSelect = () => {}) =>
    render(
      <Command
        title="Go to"
        open
        onOpenChange={() => {}}
        recents={[{ label: "Pie", onSelect }, { label: "Soup", onSelect }, { label: "Stew", onSelect }]}
        items={[{ label: "Bread", onSelect: () => {} }, { label: "Pasta", onSelect: () => {} }]}
      />,
    );

  it("asks the browser to fit the list once for its rows, not again each time focus walks the chips", async () => {
    await open();
    await expect.poll(() => document.activeElement === input()).toBe(true);
    await act(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const box = document.querySelector('[role="listbox"]')!.parentElement!;
    const observed = vi.spyOn(ResizeObserver.prototype, "observe");
    await userEvent.keyboard("{ArrowDown}{ArrowRight}{ArrowRight}{ArrowLeft}{ArrowUp}");
    expect(observed.mock.calls.filter(([target]) => target === box)).toEqual([]);
    await userEvent.keyboard("p");
    await expect.poll(() => observed.mock.calls.filter(([target]) => target === box).length).toBe(1);
  });

  it("keeps one watch on the recents row, and reports the row again only when the chips' labels change", async () => {
    const show = (labels: string[]) =>
      act(async () =>
        roots[roots.length - 1]!.render(
          <Command
            title="Go to"
            open
            onOpenChange={() => {}}
            recents={labels.map((label) => ({ label, onSelect: () => {} }))}
            items={[{ label: "Bread", onSelect: () => {} }]}
          />,
        ),
      );
    await render(<Command title="Go to" open onOpenChange={() => {}} recents={[{ label: "Pie", onSelect: () => {} }]} items={[]} />);
    await show(["Pie"]);
    const row = document.querySelector("[data-ouro-command-recents]")!;
    const observed = vi.spyOn(ResizeObserver.prototype, "observe");
    const unobserved = vi.spyOn(ResizeObserver.prototype, "unobserve");
    const released = vi.spyOn(ResizeObserver.prototype, "disconnect");
    await show(["Pie"]);
    expect(observed.mock.calls.filter(([target]) => target === row)).toHaveLength(0);
    await show(["Pie", "Soup"]);
    expect(observed.mock.calls.filter(([target]) => target === row)).toHaveLength(1);
    expect(unobserved.mock.calls.filter(([target]) => target === row)).toHaveLength(1);
    expect(released).not.toHaveBeenCalled();
    expect(document.querySelector("[data-ouro-command-recents]")).toBe(row);
  });

  it("shares the row out again for chips whose labels changed, and keeps what it shared for a render that changes nothing", async () => {
    const show = (labels: string[]) =>
      act(async () =>
        roots[roots.length - 1]!.render(
          <Command title="Go to" open onOpenChange={() => {}} recents={labels.map((label) => ({ label, onSelect: () => {} }))} items={[{ label: "Bread", onSelect: () => {} }]} />,
        ),
      );
    await render(<Command title="Go to" open onOpenChange={() => {}} recents={[{ label: "Pie", onSelect: () => {} }]} items={[{ label: "Bread", onSelect: () => {} }]} />);
    const long = "Soup of the day with a very long name ".repeat(4);
    await show([long, "Stew of the evening with a very long name ".repeat(4)]);
    await expect.poll(() => chips().map((chip) => chip.style.maxWidth).every((width) => width !== "")).toBe(true);
    const shared = chips().map((chip) => chip.style.maxWidth);
    await show([long, "Stew of the evening with a very long name ".repeat(4)]);
    expect(chips().map((chip) => chip.style.maxWidth)).toEqual(shared);
    await show(["Pie", "Soup"]);
    await expect.poll(() => chips().map((chip) => chip.style.maxWidth)).toEqual(["", ""]);
  });

  it("asks for a fit again when only loading, the number of rows or which rows they are changes, and not when a render brings the same rows", async () => {
    const bread = { label: "Bread", onSelect: () => {} };
    const cake = { label: "Cake", onSelect: () => {} };
    const pie = { label: "Pie", onSelect: () => {} };
    const show = (items: (typeof bread)[], loading = false) =>
      act(async () =>
        roots[roots.length - 1]!.render(
          <Command title="Go to" open onOpenChange={() => {}} onQueryChange={() => {}} loading={loading} items={items} />,
        ),
      );
    await render(<Command title="Go to" open onOpenChange={() => {}} onQueryChange={() => {}} items={[bread, cake]} />);
    await expect.poll(() => document.activeElement === input()).toBe(true);
    await act(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const box = document.querySelector('[role="listbox"]')!.parentElement!;
    const observed = vi.spyOn(ResizeObserver.prototype, "observe");
    const count = () => observed.mock.calls.filter(([target]) => target === box).length;
    await show([bread, cake]);
    expect(count()).toBe(0);
    await show([bread, cake], true);
    expect(count()).toBe(1);
    await show([bread, cake], true);
    expect(count()).toBe(1);
    await show([bread], true);
    expect(count()).toBe(2);
    await show([bread, pie], true);
    expect(count()).toBe(3);
    await show([bread, cake], true);
    expect(count()).toBe(4);
  });

  it("is entered with Down, walked with Left and Right, and left with Up or Escape, which does not close the palette", async () => {
    await open();
    await expect.poll(() => document.activeElement === input()).toBe(true);
    expect(chips().map((chip) => chip.textContent)).toEqual(["Pie", "Soup", "Stew"]);
    await expect.poll(highlighted).toBeNull();
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(chips()[0]);
    expect(chips().map((chip) => chip.tabIndex)).toEqual([0, -1, -1]);
    await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
    expect(document.activeElement).toBe(chips()[2]);
    expect(chips().map((chip) => chip.tabIndex)).toEqual([-1, -1, 0]);
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(chips()[1]);
    expect(chips().map((chip) => chip.tabIndex)).toEqual([-1, 0, -1]);
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(input());
    await userEvent.keyboard("{ArrowDown}{Escape}");
    expect(document.activeElement).toBe(input());
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it("draws a solid focus ring on a chip the keyboard reaches", async () => {
    await open();
    await expect.poll(() => document.activeElement === input()).toBe(true);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(chips()[0]);
    expect(getComputedStyle(chips()[0]!).outlineStyle).toBe("solid");
  });

  it("moves the roving tabIndex when a chip is focused directly, not only when the keyboard walks to it", async () => {
    await open();
    await userEvent.keyboard("{ArrowDown}");
    expect(chips().map((chip) => chip.tabIndex)).toEqual([0, -1, -1]);
    await act(async () => void chips()[2]!.focus());
    expect(document.activeElement).toBe(chips()[2]);
    expect(chips().map((chip) => chip.tabIndex)).toEqual([-1, -1, 0]);
  });

  it("prevents the browser default on every chip key, and only Up or Escape gives focus back to the search", async () => {
    await open();
    await userEvent.keyboard("{ArrowDown}");
    const chip = chips()[0]!;
    const down = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
    await act(async () => void chip.dispatchEvent(down));
    expect(down.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(chip);
    const right = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
    await act(async () => void chip.dispatchEvent(right));
    expect(right.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(chips()[1]);
  });

  it("prevents the browser default when Down enters the chips from the search", async () => {
    await open();
    const down = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
    await act(async () => void input().dispatchEvent(down));
    expect(down.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(chips()[0]);
  });

  it("shows no recents row when recents is empty", async () => {
    await render(
      <Command title="Go to" open onOpenChange={() => {}} recents={[]} items={[{ label: "Bread", onSelect: () => {} }]} />,
    );
    expect(document.querySelector("[data-ouro-command-recents]")).toBeNull();
  });

  it("names the recents row for screen readers, defaulting to Recent", async () => {
    await open();
    expect(document.querySelector("[data-ouro-command-recents]")!.getAttribute("aria-label")).toBe("Recent");
  });

  it("takes a recentsLabel to replace the default name", async () => {
    await render(
      <Command
        title="Go to"
        open
        onOpenChange={() => {}}
        recentsLabel="Jump back in"
        recents={[{ label: "Pie", onSelect: () => {} }]}
        items={[{ label: "Bread", onSelect: () => {} }]}
      />,
    );
    expect(document.querySelector("[data-ouro-command-recents]")!.getAttribute("aria-label")).toBe("Jump back in");
  });

  it("shows an icon before a chip's label when one is given, and omits it when it is not", async () => {
    await render(
      <Command
        title="Go to"
        open
        onOpenChange={() => {}}
        recents={[
          { label: "Pie", icon: <svg data-testid="pie-icon" />, onSelect: () => {} },
          { label: "Soup", onSelect: () => {} },
        ]}
        items={[{ label: "Bread", onSelect: () => {} }]}
      />,
    );
    expect(chips()[0]!.querySelector('[data-testid="pie-icon"]')).not.toBeNull();
    expect(chips()[1]!.querySelector('[data-testid="pie-icon"]')).toBeNull();
  });

  it("shows a chip's labelContent in place of its label, and screen readers hear the label", async () => {
    await render(
      <Command
        title="Go to"
        open
        onOpenChange={() => {}}
        recents={[{ label: "Launch", labelContent: <b data-testid="drawn">🚀 Launch</b>, onSelect: () => {} }, { label: "Soup", onSelect: () => {} }]}
        items={[]}
      />,
    );
    const [launch, soup] = chips();
    expect(launch!.querySelector('[aria-hidden="true"] [data-testid="drawn"]')).not.toBeNull();
    expect(launch!.querySelector(".sr-only")!.textContent).toBe("Launch");
    await expect.element(page.getByRole("button", { name: "Launch", exact: true })).toBeInTheDocument();
    expect(soup!.textContent).toBe("Soup");
  });

  it("runs a chip when it is pressed, and gives way to the search once something is typed", async () => {
    const onSelect = vi.fn();
    await open(onSelect);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(onSelect).toHaveBeenCalledOnce();
    await userEvent.type(input(), "b");
    expect(document.querySelector<HTMLElement>("[data-ouro-command-recents]")!.hidden).toBe(true);
    await expect.poll(highlighted).not.toBeNull();
  });

  it("keeps the recents row mounted while something is typed, hidden and out of the tab order, and shows the same row again once the search is cleared", async () => {
    await render(<Command title="Go to" open onOpenChange={() => {}} recents={[{ label: "Pie", onSelect: () => {} }, { label: "Soup", onSelect: () => {} }]} items={[{ label: "Bread", onSelect: () => {} }]} />);
    const row = document.querySelector<HTMLElement>("[data-ouro-command-recents]")!;
    expect(row.hidden).toBe(false);
    expect(chips().map((chip) => chip.tabIndex)).toEqual([0, -1]);
    await userEvent.type(input(), "b");
    await expect.poll(() => row.hidden).toBe(true);
    expect(getComputedStyle(row).display).toBe("none");
    expect(chips().map((chip) => chip.tabIndex)).toEqual([-1, -1]);
    expect(document.querySelector("[data-chips-active]")).toBeNull();
    await userEvent.clear(input());
    await expect.poll(() => row.hidden).toBe(false);
    expect(getComputedStyle(row).display).not.toBe("none");
    expect(document.querySelector("[data-ouro-command-recents]")).toBe(row);
    expect(chips().map((chip) => chip.tabIndex)).toEqual([0, -1]);
    await expect.poll(() => chips().every((chip) => chip.style.maxWidth === "" || chip.style.maxWidth.endsWith("px"))).toBe(true);
  });

  it("shares no width out while the row is hidden, and shares it once the row shows again", async () => {
    const long = (word: string) => `${word} of the day with a very long name `.repeat(4);
    const show = (labels: string[]) =>
      act(async () =>
        roots[roots.length - 1]!.render(
          <Command title="Go to" open onOpenChange={() => {}} recents={labels.map((label) => ({ label, onSelect: () => {} }))} items={[{ label: "Bread", onSelect: () => {} }]} />,
        ),
      );
    await render(<Command title="Go to" open onOpenChange={() => {}} recents={[{ label: "Pie", onSelect: () => {} }]} items={[{ label: "Bread", onSelect: () => {} }]} />);
    await userEvent.type(input(), "b");
    await expect.poll(() => document.querySelector<HTMLElement>("[data-ouro-command-recents]")!.hidden).toBe(true);
    const row = document.querySelector<HTMLElement>("[data-ouro-command-recents]")!;
    const styled = vi.spyOn(window, "getComputedStyle");
    await show([long("Soup"), long("Stew")]);
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    expect(styled.mock.calls.filter(([target]) => target === row)).toEqual([]);
    styled.mockRestore();
    expect(chips().map((chip) => chip.style.maxWidth)).toEqual(["", ""]);
    await userEvent.clear(input());
    await expect.poll(() => chips().every((chip) => chip.style.maxWidth.endsWith("px"))).toBe(true);
  });

  it("keeps the empty state mounted but silent under the recents, and says it again once the recents hide", async () => {
    await render(<Command title="Go to" open onOpenChange={() => {}} recents={[{ label: "Pie", onSelect: () => {} }]} items={[]} />);
    expect(document.querySelector("[data-ouro-command-empty]")).toBeNull();
    await userEvent.type(input(), "zz");
    await expect.poll(() => document.querySelector("[data-ouro-command-empty]")).not.toBeNull();
    await userEvent.clear(input());
    await expect.poll(() => document.querySelector("[data-ouro-command-empty]")).toBeNull();
  });

  it("says nothing of an empty list while the recents show with nothing typed, and says it once something typed matches nothing", async () => {
    await render(
      <Command title="Go to" open onOpenChange={() => {}} recents={[{ label: "Pie", onSelect: () => {} }]} items={[]} />,
    );
    expect(chips()).toHaveLength(1);
    expect(document.querySelector("[data-ouro-command-empty]")).toBeNull();
    await userEvent.type(input(), "zz");
    await expect.poll(() => document.querySelector("[data-ouro-command-empty]")).not.toBeNull();
  });

  it("keeps one highlight that the pointer moves between a row and a chip, and an arrow key walks on from it", async () => {
    await render(
      <Command
        title="Go to"
        open
        onOpenChange={() => {}}
        recents={[{ label: "Pie", onSelect: () => {} }, { label: "Soup", onSelect: () => {} }]}
        items={[{ label: "Bread", onSelect: () => {} }, { label: "Cake", onSelect: () => {} }]}
      />,
    );
    const rows = () => [...document.querySelectorAll<HTMLElement>("[data-ouro-command-value]")];
    const marked = () => [...document.querySelectorAll("[data-highlighted]")];
    await userEvent.hover(rows()[0]!);
    await expect.poll(marked).toEqual([rows()[0]]);
    await userEvent.hover(chips()[0]!);
    await expect.poll(marked).toEqual([chips()[0]]);
    expect(getComputedStyle(rows()[0]!).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(chips()[1]);
    await expect.poll(() => chips().map((chip) => chip.hasAttribute("data-highlighted"))).toEqual([false, true]);
    await userEvent.hover(rows()[1]!);
    await expect.poll(() => document.activeElement === input()).toBe(true);
    await expect.poll(() => chips().some((chip) => chip.hasAttribute("data-highlighted"))).toBe(false);
    expect(getComputedStyle(rows()[1]!).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(input());
    await expect.poll(() => marked()).toEqual([rows()[0]]);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(input());
  });

  it("leaves a chip focused when a touch moves over the list, and takes the focus back for a mouse", async () => {
    await render(
      <Command
        title="Go to"
        open
        onOpenChange={() => {}}
        recents={[{ label: "Pie", onSelect: () => {} }]}
        items={[{ label: "Bread", onSelect: () => {} }]}
      />,
    );
    const list = document.querySelector<HTMLElement>("[data-ouro-command-list]")!;
    await act(() => chips()[0]!.focus());
    await act(() => list.dispatchEvent(new PointerEvent("pointermove", { pointerType: "touch", bubbles: true })));
    expect(document.activeElement).toBe(chips()[0]);
    await act(() => list.dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse", bubbles: true })));
    expect(document.activeElement).toBe(input());
  });

  it("shares the row fairly: a chip is as wide as its name up to an equal share of what the shorter ones leave, and only the longest names are cut", async () => {
    const long = "A very long name for a place a person goes back to, long enough to need the whole row by itself";
    const labels = ["Pie", "Soup", long, `${long} again`];
    const show = (names: string[]) =>
      render(
        <Command
          title="Go to"
          open
          onOpenChange={() => {}}
          recents={names.map((label) => ({ label, onSelect: () => {} }))}
          items={[{ label: "Bread", onSelect: () => {} }]}
        />,
      );
    const labelOf = (chip: HTMLElement) => chip.querySelector<HTMLElement>("[data-slot='command-recent-label']")!;
    await show(labels);
    const row = document.querySelector<HTMLElement>("[data-ouro-command-recents]")!;
    const cut = () => chips().map((chip) => labelOf(chip).scrollWidth > labelOf(chip).clientWidth + 1);
    await expect.poll(cut).toEqual([false, false, true, true]);
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
    expect(Math.abs(chips()[2]!.getBoundingClientRect().width - chips()[3]!.getBoundingClientRect().width)).toBeLessThan(2);
    const style = getComputedStyle(row);
    const used = chips().reduce((sum, chip) => sum + chip.offsetWidth, 0) + parseFloat(style.columnGap) * 3 + parseFloat(style.paddingInlineStart) + parseFloat(style.paddingInlineEnd);
    expect(used).toBeGreaterThan(row.clientWidth - 3);

    const total = () => chips().reduce((sum, chip) => sum + chip.offsetWidth, 0);
    const wide = total();
    row.style.maxWidth = "260px";
    await expect.poll(total).toBeLessThan(wide);
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
    row.style.maxWidth = "";
    await expect.poll(total).toBe(wide);
  });

  it("leaves chips whose names all fit at their own width", async () => {
    await open();
    await expect.poll(() => chips().length).toBe(3);
    expect(chips().map((chip) => chip.style.maxWidth)).toEqual(["", "", ""]);
    expect(chips().every((chip) => chip.querySelector<HTMLElement>("[data-slot='command-recent-label']")!.scrollWidth <= chip.clientWidth)).toBe(true);
  });

  it("works out the widest a chip may be from the names' widths and the room, without touching the list it is given", () => {
    const natural = [250, 80, 120];
    expect(fairShare(natural, 400)).toBe(200);
    expect(natural).toEqual([250, 80, 120]);
    expect(fairShare([50, 50], 100)).toBe(Infinity);
    expect(fairShare([100, 90, 300], 300)).toBe(110);
  });

  it("draws each recent chip as a round pill, not a squircle", async () => {
    await open();
    await expect.poll(chips).toHaveLength(3);
    for (const chip of chips()) {
      const style = getComputedStyle(chip);
      expect(chip.className).toContain("rounded-full");
      expect(style.getPropertyValue("--corner-shape")).toBe("round");
      expect(style.getPropertyValue("corner-shape")).not.toMatch(/squircle|superellipse\((?!1\))/);
      expect(style.clipPath).toBe("none");
      expect(parseFloat(style.borderTopLeftRadius)).toBeGreaterThanOrEqual(chip.getBoundingClientRect().height / 2);
    }
  });
});

describe("Command recents Escape in the dialog", () => {
  it("returns from a chip to the search without closing the palette", async () => {
    const onOpenChange = vi.fn();
    await render(<Command title="Go to" open onOpenChange={onOpenChange} recents={[{ label: "Pie", onSelect: () => {} }]} items={[{ label: "Bread", onSelect: () => {} }]} />);
    await expect.poll(() => document.activeElement === input()).toBe(true);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(chips()[0]);
    await userEvent.keyboard("{Escape}");
    expect(document.activeElement).toBe(input());
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("keeps Escape from a chip off the document, while a key it does not handle still reaches it", async () => {
    await render(<Command title="Go to" open onOpenChange={() => {}} recents={[{ label: "Pie", onSelect: () => {} }, { label: "Soup", onSelect: () => {} }]} items={[{ label: "Bread", onSelect: () => {} }]} />);
    await expect.poll(() => document.activeElement === input()).toBe(true);
    await userEvent.keyboard("{ArrowDown}");
    const seen: string[] = [];
    const listen = (event: KeyboardEvent) => void seen.push(event.key);
    document.addEventListener("keydown", listen);
    try {
      for (const key of ["a", "Escape"]) {
        await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
      }
    } finally {
      document.removeEventListener("keydown", listen);
    }
    expect(seen).toEqual(["a"]);
  });
});

describe("Command recents rule", () => {
  const rule = () => parseFloat(getComputedStyle(document.querySelector("[data-ouro-command-recents]")!).borderBottomWidth);

  it("draws its rule only while rows follow it", async () => {
    await render(<Command title="Go to" open onOpenChange={() => {}} recents={[{ label: "Pie", onSelect: () => {} }]} items={[]} />);
    await expect.poll(chips).toHaveLength(1);
    expect(rule()).toBe(0);
    expect(document.querySelector("[data-ouro-command-recents]")!.hasAttribute("data-has-options")).toBe(false);
    await act(async () => root().render(<Command title="Go to" open onOpenChange={() => {}} recents={[{ label: "Pie", onSelect: () => {} }]} items={[{ label: "Bread", onSelect: () => {} }]} />));
    await expect.poll(rule).toBeGreaterThan(0);
    expect(document.querySelector("[data-ouro-command-recents]")!.getAttribute("data-has-options")).toBe("");
    await act(async () => root().render(<Command title="Go to" open onOpenChange={() => {}} recents={[{ label: "Pie", onSelect: () => {} }]} items={[{ label: "Empty group", items: [] }]} />));
    await expect.poll(() => document.querySelector("[data-ouro-command-recents]")!.hasAttribute("data-has-options")).toBe(false);
  });
});

describe("Command recents row reports", () => {
  const palette = (labels: string[], isOpen = true) => (
    <Command
      title="Go to"
      open={isOpen}
      keepMounted
      onOpenChange={() => {}}
      recents={labels.map((label) => ({ label, onSelect: () => {} }))}
      items={[{ label: "Bread", onSelect: () => {} }]}
    />
  );
  const show = (labels: string[], isOpen = true) => act(async () => root().render(palette(labels, isOpen)));
  const reports = () => vi.spyOn(ResizeObserver.prototype, "observe");
  const rowReports = (observed: ReturnType<typeof reports>) => observed.mock.calls.filter(([target]) => (target as Element).hasAttribute("data-ouro-command-recents")).length;

  it.each([
    [["Pie"], ["Tart"]],
    [["Ab", "c"], ["A", "bc"]],
  ])("the row again when chips %j become %j with as many chips", async (before, after) => {
    await render(palette(before));
    const observed = reports();
    await show(after);
    expect(rowReports(observed)).toBe(1);
  });

  it("the row again only while the palette is open, and never for a query that hides the chips", async () => {
    await render(palette(["Pie"], false));
    const observed = reports();
    await show(["Pie", "Soup"], false);
    expect(rowReports(observed)).toBe(0);
    await show(["Pie", "Soup"]);
    await userEvent.keyboard("p");
    await expect.poll(() => document.querySelector<HTMLElement>("[data-ouro-command-recents]")!.hidden).toBe(true);
    await show(["Pie", "Soup", "Stew"]);
    expect(document.querySelector<HTMLElement>("[data-ouro-command-recents]")!.hidden).toBe(true);
  });

  it("the search focus without scrolling in the commit that opens a palette kept mounted", async () => {
    await render(palette(["Pie"], false));
    const focused = vi.spyOn(HTMLElement.prototype, "focus");
    flushSync(() => root().render(palette(["Pie"])));
    expect(focused.mock.contexts.some((node, index) => node === input() && (focused.mock.calls[index]![0] as FocusOptions | undefined)?.preventScroll === true)).toBe(true);
  });
});

const root = () => roots[roots.length - 1]!;
