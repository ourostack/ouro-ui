import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTint } from "@/registry/ouro/lib/ouro/testing/press";
import { rotate } from "@/registry/ouro/lib/ouro/testing/rotate";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Command, type CommandEntry } from "@/registry/ouro/components/ouro/command/command";

// Runs in the `touch` project: Chromium as a 390x844 phone with a coarse pointer.

let root: Root | undefined;
const nodes: Element[] = [];
afterEach(async () => {
  await act(() => root?.unmount());
  for (const node of nodes.splice(0)) node.remove();
  await rotate(390, 844);
});

const popup = () => document.querySelector<HTMLElement>("[data-ouro-presentation]");
const input = () => page.getByRole("combobox", { name: "Search commands" }).element() as HTMLInputElement;

async function openFromTap(props: { searchDivider?: "always" | "focus" } = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  nodes.push(host);
  root = createRoot(host);
  const run = () => {};
  const items = Array.from({ length: 30 }, (_, index) => ({ label: `Recipe ${index + 1}`, onSelect: run }));
  await act(() => root!.render(<Command title="Command palette" trigger={<Button>Search</Button>} {...props} items={[{ label: "Recipes", items }]} />));
  await commands.tap('[data-ouro="button"]');
  await expect
    .poll(() => {
      const element = popup();
      return Boolean(element && !element.hasAttribute("data-starting-style") && element.getAnimations().length === 0);
    })
    .toBe(true);
  return popup()!;
}

describe("Command on a phone", () => {
  it("keeps the commands 44px to a finger at a compact --spacing", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    const items = [{ label: "Recipes", items: [{ label: "Recipe 1", onSelect: () => {} }] }];
    await act(() => root!.render(<Command title="Command palette" trigger={<Button>Search</Button>} {...props} items={items} loading loadingLabel="Loading" />));
    await commands.tap('[data-ouro="button"]');
    await expect
      .poll(() => {
        const element = popup();
        return Boolean(element && !element.hasAttribute("data-starting-style") && element.getAnimations().length === 0);
      })
      .toBe(true);
    const sizes = () => [
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].map((option) => option.getBoundingClientRect().height),
      [document.querySelector<HTMLElement>("[data-ouro-command-search] svg")!.getBoundingClientRect().width],
    ];
    expect(sizes()).toEqual([[44], [16]]);
    document.body.style.setProperty("--spacing", "0.2rem");
    try {
      expect(sizes()).toEqual([[44], [16]]);
    } finally {
      document.body.style.removeProperty("--spacing");
    }
  });

  it("opens from a tap as a full-height sheet focused on itself, with 44px commands and a 16px search input", async () => {
    const element = await openFromTap();
    expect(element.getAttribute("data-ouro-presentation")).toBe("sheet");
    await expect.poll(() => document.activeElement).toBe(element);
    expect(getComputedStyle(input()).fontSize).toBe("16px");
    for (const option of document.querySelectorAll<HTMLElement>('[role="option"]')) {
      expect(option.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }
  });

  it("keeps the search input where it was while results filter down to none", async () => {
    await openFromTap();
    const top = input().getBoundingClientRect().top;
    await userEvent.click(input());
    await userEvent.type(input(), "Recipe 30");
    await expect.poll(() => document.querySelectorAll('[role="option"]').length).toBe(1);
    expect(input().getBoundingClientRect().top).toBe(top);
    await userEvent.type(input(), "zz");
    await expect.poll(() => document.querySelectorAll('[role="option"]').length).toBe(0);
    expect(input().getBoundingClientRect().top).toBe(top);
    // The empty state sits right under the search, above where the keyboard rises, not in the middle of the sheet.
    const empty = document.querySelector("[data-ouro-command-empty]")!.getBoundingClientRect();
    expect(empty.top - input().getBoundingClientRect().bottom).toBeLessThan(24);
  });

  it("scrolls the list with the search input pinned at the top", async () => {
    const element = await openFromTap();
    const top = input().getBoundingClientRect().top;
    const content = element.querySelector<HTMLElement>("[data-ouro-sheet-content]")!;
    content.scrollTop = 600;
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    expect(content.scrollTop).toBeGreaterThan(0);
    expect(input().getBoundingClientRect().top).toBe(top);
    expect(popup()).toBe(element);
    // The sheet's body scrolls the list; the list itself does not, so it keeps no padding of its own.
    const listbox = element.querySelector<HTMLElement>('[role="listbox"]')!;
    expect(getComputedStyle(listbox).overflowY).toBe("visible");
    expect(getComputedStyle(listbox).paddingTop).toBe("0px");
  });
  it('draws the sheet search line at rest by default, and with "focus" only while the input has keyboard focus', async () => {
    const line = (element: Element) => getComputedStyle(element.querySelector("[data-ouro-command-search]")!).borderBottomColor;
    const clear = "rgba(0, 0, 0, 0)";
    const rest = await openFromTap();
    await expect.poll(() => document.activeElement).toBe(input());
    (document.activeElement as HTMLElement).blur();
    expect(line(rest)).not.toBe(clear);
    await act(() => root?.unmount());
    nodes.splice(0).forEach((node) => node.remove());
    const sheet = await openFromTap({ searchDivider: "focus" });
    await expect.poll(() => document.activeElement).toBe(input());
    await userEvent.keyboard("{Tab}");
    expect(document.activeElement).not.toBe(input());
    expect(line(sheet)).toBe(clear);
    await act(async () => input().focus({ focusVisible: true } as FocusOptions));
    expect(line(sheet)).not.toBe(clear);
  });

  it("takes the sheet's scrolled body back to the top at once when the search changes", async () => {
    const element = await openFromTap();
    const content = element.querySelector<HTMLElement>("[data-ouro-sheet-content]")!;
    let before = 0;
    await act(async () => {
      content.scrollTop = 600;
      before = content.scrollTop;
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input(), "Recipe");
      input().dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(before).toBeGreaterThan(0);
    expect(content.scrollTop).toBe(0);
    await expect.poll(() => content.scrollHeight > content.clientHeight).toBe(true);
  });
});

describe("Command pressed and closing on a phone", () => {
  const run = () => {};
  const entries: CommandEntry[] = [
    { label: "New recipe", onSelect: run },
    { label: "Import from a link", onSelect: run },
    { label: "Switch theme", onSelect: run },
  ];

  async function openEntries(items: CommandEntry[] = entries) {
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    root = createRoot(host);
    await act(() => root!.render(<Command title="Command palette" trigger={<Button>Search</Button>} items={items} />));
    await commands.tap('[data-ouro="button"]');
    await expect
      .poll(() => {
        const element = popup();
        return Boolean(element && !element.hasAttribute("data-starting-style") && element.getAnimations().length === 0);
      })
      .toBe(true);
    return popup()!;
  }

  it("tints a command on pointer-down, from the press alone", async () => {
    const sheet = await openEntries();
    const item = [...sheet.querySelectorAll<HTMLElement>('[role="option"]')][2]!;
    const { rest, pressed, active } = await pressTint(item);
    expect(active).toBe(true);
    expect(pressed).not.toBe(rest);
  });

  it("keeps showing what it showed while the sheet slides out after a command runs", async () => {
    const onSelect = vi.fn();
    await openEntries([{ label: "Switch theme", onSelect }, { label: "Sign out", onSelect: run }]);
    await userEvent.type(input(), "swi");
    await expect.poll(() => document.querySelectorAll('[role="option"]').length).toBe(1);
    // Recorded on every frame from before the press: on a loaded runner the sheet can finish
    // sliding out before the keyboard command returns, and a read after it would see nothing.
    const seen = new Set<string>();
    let closing = 0;
    let watching = true;
    const watch = () => {
      if (!watching) return;
      if (popup()) {
        seen.add(`${document.querySelectorAll('[role="option"]').length} ${input().value}`);
        if (onSelect.mock.calls.length > 0) closing++;
      }
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
    try {
      await userEvent.keyboard("{Enter}");
      expect(onSelect).toHaveBeenCalledOnce();
      await expect.poll(() => popup()).toBeNull();
    } finally {
      watching = false;
    }
    expect(closing).toBeGreaterThan(0);
    expect([...seen]).toEqual(["1 swi"]);
  });
});
