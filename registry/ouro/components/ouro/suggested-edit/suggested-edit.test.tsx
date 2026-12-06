import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { SuggestedEdit, SuggestedEdits, SuggestionMark } from "@/registry/ouro/components/ouro/suggested-edit/suggested-edit";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode, width = 520) {
  const host = document.createElement("div");
  host.style.width = `${width}px`;
  host.style.padding = "12px";
  host.style.boxSizing = "border-box";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return { host, rerender: (next: ReactNode) => act(async () => root.render(next)) };
}

afterEach(async () => {
  document.documentElement.classList.remove("dark");
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const el of mounted) el.remove();
  mounted = [];
});

describe("SuggestionMark", () => {
  it("strikes the old words and underlines the new, so neither depends on colour", async () => {
    const { host } = await render(<SuggestionMark by="Copilot" old="noon" text="1 pm" />);
    expect(getComputedStyle(host.querySelector("del")!).textDecorationLine).toContain("line-through");
    expect(getComputedStyle(host.querySelector("ins")!).textDecorationLine).toContain("underline");
  });

  it("tells a screen reader who suggests what, for a replacement, an insertion and a deletion", async () => {
    const { host, rerender } = await render(<SuggestionMark by="Copilot" old="noon" text="1 pm" />);
    const heard = () => host.querySelector(".sr-only")!.textContent;
    expect(heard()).toBe('Copilot suggests replacing "noon" with "1 pm"');
    await rerender(<SuggestionMark by="Copilot" text="please" />);
    expect(heard()).toBe('Copilot suggests adding "please"');
    await rerender(<SuggestionMark by="Copilot" old="very" />);
    expect(heard()).toBe('Copilot suggests removing "very"');
  });
});

describe("SuggestedEdit", () => {
  it("is a group named by who suggests it, with the reason as its description", async () => {
    await render(<SuggestedEdit by="Copilot" old="noon" text="1 pm" why="Dana is out until 1 pm" />);
    const group = page.getByRole("group", { name: "Copilot suggests" });
    await expect.element(group).toBeInTheDocument();
    await expect.element(group).toHaveAccessibleDescription("Dana is out until 1 pm");
  });

  it("is decided by the person's press, or by Enter on the focused button", async () => {
    const onAccept = vi.fn();
    const onReject = vi.fn();
    await render(<SuggestedEdit by="Copilot" old="noon" text="1 pm" onAccept={onAccept} onReject={onReject} />);
    await pressTab();
    await expect.element(page.getByRole("button", { name: "Accept" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(onAccept).toHaveBeenCalledTimes(1);
    await pressTab();
    await expect.element(page.getByRole("button", { name: "Reject" })).toHaveFocus();
    await userEvent.keyboard(" ");
    expect(onReject).toHaveBeenCalledTimes(1);
  });

  it("offers only Reject for a stale suggestion, and says why", async () => {
    await render(<SuggestedEdit by="Copilot" old="noon" text="1 pm" stale />);
    expect(page.getByRole("button", { name: "Accept" }).query()).toBeNull();
    await expect.element(page.getByRole("button", { name: "Reject" })).toBeInTheDocument();
    await expect.element(page.getByText("You changed these words, so this can't be applied.")).toBeInTheDocument();
  });

  it("keeps a stale suggestion's words and reason visible", async () => {
    await render(<SuggestedEdit by="Copilot" old="noon" text="1 pm" why="Dana is out" stale />);
    await expect.element(page.getByText("noon")).toBeInTheDocument();
    await expect.element(page.getByText("1 pm")).toBeInTheDocument();
    await expect.element(page.getByText("Dana is out")).toBeInTheDocument();
  });

  it("keeps its buttons at least 24px and inside the card at 320px and at 800px, light and dark", async () => {
    for (const width of [320, 800]) {
      for (const dark of [false, true]) {
        document.documentElement.classList.toggle("dark", dark);
        const { host } = await render(
          <SuggestedEdit by="Copilot" old="Thursday at noon, in the big room" text="Friday at 1 pm, in the small room" why="Dana is out until 1 pm on Thursday, and the big room is booked" />,
          width,
        );
        const card = host.querySelector<HTMLElement>('[data-ouro="suggested-edit"]')!;
        const box = card.getBoundingClientRect();
        expect(card.scrollWidth, `${width}px ${dark ? "dark" : "light"}`).toBeLessThanOrEqual(card.clientWidth);
        expect(box.right).toBeLessThanOrEqual(host.getBoundingClientRect().right);
        for (const button of card.querySelectorAll("button")) {
          const b = button.getBoundingClientRect();
          expect(b.height).toBeGreaterThanOrEqual(24);
          expect(b.right).toBeLessThanOrEqual(box.right);
        }
      }
    }
  });
});

describe("SuggestedEdits", () => {
  it("says how many wait, as a polite status, and the count follows the cards", async () => {
    const { host, rerender } = await render(
      <SuggestedEdits count={3}>
        <SuggestedEdit by="Copilot" old="a" text="b" />
        <SuggestedEdit by="Copilot" old="c" text="d" />
        <SuggestedEdit by="Copilot" old="e" text="f" />
      </SuggestedEdits>,
    );
    await expect.element(page.getByRole("status")).toHaveTextContent("3 suggestions waiting");
    await rerender(
      <SuggestedEdits count={1}>
        <SuggestedEdit by="Copilot" old="e" text="f" />
      </SuggestedEdits>,
    );
    await expect.element(page.getByRole("status")).toHaveTextContent("1 suggestion waiting");
    await rerender(<SuggestedEdits count={0} />);
    expect(host.querySelector('[data-ouro="suggested-edit"]')).toBeNull();
    await expect.element(page.getByRole("status")).toHaveTextContent("0 suggestions waiting");
  });
});
