import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Command } from "@/registry/ouro/components/ouro/command/command";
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

const input = () => document.querySelector<HTMLInputElement>('[data-ouro-part="input"]')!;
const items = Array.from({ length: 40 }, (_, index) => ({ label: `Place ${index}`, onSelect: () => {} }));

beforeEach(async () => {
  await page.viewport(1280, 800);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted.splice(0)) node.remove();
});

describe("Command typing", () => {
  it("reads no computed style and no visibility while letters are typed", async () => {
    await render(<Command title="Go to" open onOpenChange={() => {}} items={items} />);
    await expect.poll(() => document.activeElement).toBe(input());
    const style = vi.spyOn(window, "getComputedStyle");
    const visibility = vi.spyOn(Element.prototype, "checkVisibility");
    await userEvent.keyboard("pla");
    await userEvent.keyboard("{Backspace}");
    expect(input().value).toBe("pl");
    expect(style).not.toHaveBeenCalled();
    expect(visibility).not.toHaveBeenCalled();
  });

  it("reads no computed style or visibility on Delete either", async () => {
    await render(<Command title="Go to" open onOpenChange={() => {}} items={items} />);
    await expect.poll(() => document.activeElement).toBe(input());
    await userEvent.keyboard("pla");
    await act(async () => input().setSelectionRange(0, 0));
    const style = vi.spyOn(window, "getComputedStyle");
    const visibility = vi.spyOn(Element.prototype, "checkVisibility");
    await userEvent.keyboard("{Delete}");
    expect(input().value).toBe("la");
    expect(style).not.toHaveBeenCalled();
    expect(visibility).not.toHaveBeenCalled();
  });

  it.each([
    ["a chord with Control", { ctrlKey: true }],
    ["a chord with Meta", { metaKey: true }],
    ["a chord with Alt", { altKey: true }],
    ["a key pressed while an input method composes", { isComposing: true }],
  ])("leaves %s to Base UI, which reads style or visibility for it", async (_name, init) => {
    await render(<Command title="Go to" open onOpenChange={() => {}} items={items} />);
    await expect.poll(() => document.activeElement).toBe(input());
    await userEvent.keyboard("pla");
    const style = vi.spyOn(window, "getComputedStyle");
    const visibility = vi.spyOn(Element.prototype, "checkVisibility");
    await act(async () => {
      input().dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true, ...init }));
    });
    expect(style.mock.calls.length + visibility.mock.calls.length).toBeGreaterThan(0);
  });

  it("still moves the highlight with the arrow keys", async () => {
    await render(<Command title="Go to" open onOpenChange={() => {}} items={items} />);
    await expect.poll(() => document.activeElement).toBe(input());
    await userEvent.keyboard("place{ArrowDown}");
    await expect.poll(() => document.querySelector("[data-highlighted]")?.getAttribute("data-ouro-command-value")).not.toBeNull();
    const before = document.querySelector("[data-highlighted]")!.getAttribute("data-ouro-command-value");
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => document.querySelector("[data-highlighted]")!.getAttribute("data-ouro-command-value")).not.toBe(before);
  });

  it("takes the list back to its top when the search changes after it was scrolled", async () => {
    await render(<Command title="Go to" open onOpenChange={() => {}} items={items} />);
    const list = document.querySelector<HTMLElement>('[role="listbox"]')!;
    await expect.poll(() => list.scrollHeight > list.clientHeight).toBe(true);
    await act(async () => {
      list.scrollTop = 200;
    });
    await expect.poll(() => list.scrollTop).toBeGreaterThan(0);
    await userEvent.click(input());
    await userEvent.keyboard("1");
    await expect.poll(() => list.scrollTop).toBe(0);
  });
  it("takes the list to its top when the key arrives in the same turn as the scroll, before its scroll event", async () => {
    await render(<Command title="Go to" open onOpenChange={() => {}} items={items} />);
    const list = document.querySelector<HTMLElement>('[role="listbox"]')!;
    await expect.poll(() => list.scrollHeight > list.clientHeight).toBe(true);
    await userEvent.click(input());
    await act(async () => {
      list.scrollTop = 200;
      const field = input();
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(field, "1");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await expect.poll(() => list.scrollTop).toBe(0);
  });
  it("chooses the highlighted command with Enter after typing", async () => {
    const onSelect = vi.fn();
    await render(<Command title="Go to" open onOpenChange={() => {}} items={[{ label: "Place 1", onSelect }, { label: "Other", onSelect: () => {} }]} />);
    await expect.poll(() => document.activeElement).toBe(input());
    await userEvent.keyboard("place");
    await expect.poll(() => document.querySelector("[data-highlighted]")?.getAttribute("data-ouro-command-value")).not.toBeNull();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => onSelect).toHaveBeenCalledTimes(1);
  });

  it("leaves a key pressed during composition, and a chord, to Base UI, which can still move the highlight", async () => {
    await render(<Command title="Go to" open onOpenChange={() => {}} items={items} />);
    await expect.poll(() => document.activeElement).toBe(input());
    await userEvent.keyboard("place");
    await expect.poll(() => document.querySelector("[data-highlighted]")).not.toBeNull();
    const before = document.querySelector("[data-highlighted]")!.getAttribute("data-ouro-command-value");
    await act(async () => {
      input().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", isComposing: true, bubbles: true, cancelable: true }));
      input().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", ctrlKey: true, bubbles: true, cancelable: true }));
    });
    expect(input().value).toBe("place");
    expect(document.querySelector("[data-highlighted]")!.getAttribute("data-ouro-command-value")).toBeTruthy();
    expect(before).toBeTruthy();
  });
});
