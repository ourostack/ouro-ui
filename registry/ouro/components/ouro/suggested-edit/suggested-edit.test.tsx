import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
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
  it("draws a leading mark inside the card before the name, hidden from a screen reader, and nothing when it is left out", async () => {
    const { host, rerender } = await render(<SuggestedEdit by="Copilot" old="noon" text="1 pm" leading={<i data-testid="mark" />} />);
    const card = host.querySelector('[data-slot="suggested-edit"]')!;
    const lead = card.querySelector('[data-slot="leading"]')!;
    const by = card.querySelector('[data-slot="by"]')!;
    expect(lead.contains(card.querySelector('[data-testid="mark"]'))).toBe(true);
    expect(lead.getAttribute("aria-hidden")).toBe("true");
    expect(lead.compareDocumentPosition(by) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(lead.getBoundingClientRect().right).toBeLessThanOrEqual(by.getBoundingClientRect().left + 1);
    await rerender(<SuggestedEdit by="Copilot" old="noon" text="1 pm" />);
    expect(host.querySelector('[data-slot="leading"]')).toBeNull();
  });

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
    await vi.waitFor(() => expect(host.querySelector('[data-ouro="suggested-edit"]')).toBeNull(), { timeout: 10_000 });
    await expect.element(page.getByRole("status")).toHaveTextContent("0 suggestions waiting");
  });

  const cards = (props: { stale?: boolean } = {}) =>
    ["a", "b", "c"].map((word) => <SuggestedEdit key={word} by="Copilot" old={word} text={word.toUpperCase()} stale={word === "b" && props.stale} />);
  const list = (words: string[], props: { stale?: boolean } = {}) => (
    <SuggestedEdits count={words.length}>{cards(props).filter((card) => words.includes(String(card.key)))}</SuggestedEdits>
  );
  const accept = (host: Element, at: number) => host.querySelectorAll<HTMLElement>("[data-ouro-part='accept']")[at]!;

  it("moves focus to the next card's Accept when the focused card is decided", async () => {
    const { host, rerender } = await render(list(["a", "b", "c"]));
    accept(host, 0).focus();
    await rerender(list(["b", "c"]));
    expect(document.activeElement).toBe(accept(host, 1));
  });

  it("moves focus to the previous card's Accept when the last card is decided, and to Reject when that card is stale", async () => {
    const { host, rerender } = await render(list(["a", "b", "c"]));
    accept(host, 2).focus();
    await rerender(list(["a", "b"]));
    expect(document.activeElement).toBe(accept(host, 1));
    const stale = await render(list(["b", "c"], { stale: true }));
    accept(stale.host, 0).focus();
    await stale.rerender(list(["b"], { stale: true }));
    expect(document.activeElement).toBe(stale.host.querySelector("[data-ouro-part='reject']"));
  });

  it("moves focus to the list itself when the last card is decided", async () => {
    const { host, rerender } = await render(list(["a"]));
    accept(host, 0).focus();
    await rerender(list([]));
    expect(document.activeElement).toBe(host.querySelector("[data-ouro='suggested-edits']"));
    await vi.waitFor(() => expect(host.querySelector("[data-ouro='suggested-edit']")).toBeNull(), { timeout: 10_000 });
    expect(document.activeElement).toBe(host.querySelector("[data-ouro='suggested-edits']"));
  });

  it("leaves focus alone when a card that does not have it is removed", async () => {
    const { host, rerender } = await render(list(["a", "b", "c"]));
    accept(host, 2).focus();
    await rerender(list(["a", "c"]));
    expect(document.activeElement).toBe(accept(host, 2));
  });

  it("eases a leaving card closed so the next card glides up over several frames", async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    const { host, rerender } = await render(list(["a", "b", "c"]));
    const second = host.querySelectorAll<HTMLElement>("[data-ouro='suggested-edit']")[1]!;
    const first = host.querySelector<HTMLElement>("[data-ouro='suggested-edit']")!;
    const start = second.getBoundingClientRect().top;
    await rerender(list(["b", "c"]));
    const seen = new Set<number>();
    for (let frame = 0; frame < 120 && host.querySelectorAll("[data-slot='suggested-edit-slot']").length > 2; frame++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      seen.add(Math.round(second.getBoundingClientRect().top));
    }
    const end = second.getBoundingClientRect().top;
    expect(first.isConnected).toBe(false);
    expect(host.querySelectorAll("[data-slot='suggested-edit-slot']").length).toBe(2);
    expect(end).toBeLessThan(start - 40);
    const between = [...seen].filter((top) => top < start - 1 && top > end + 1);
    expect(between.length).toBeGreaterThanOrEqual(3);
  });

  it("takes a single card, not only a list of them", async () => {
    const { host, rerender } = await render(
      <SuggestedEdits count={1}>
        <SuggestedEdit key="only" by="Copilot" old="a" text="A" />
      </SuggestedEdits>,
    );
    expect(host.querySelectorAll("[data-ouro='suggested-edit']").length).toBe(1);
    await rerender(<SuggestedEdits count={0}>{null}</SuggestedEdits>);
    expect(host.querySelectorAll("[data-slot='suggested-edit-slot']").length).toBe(1);
  });

  it("keeps each card that is still leaving once, and in the list, when another card goes", async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    const { host, rerender } = await render(list(["a", "b", "c"]));
    await rerender(list(["b", "c"]));
    await rerender(list(["c"]));
    expect(host.querySelectorAll("[data-slot='suggested-edit-slot']").length).toBe(3);
    expect(host.querySelectorAll("[data-leaving]").length).toBe(2);
    expect(host.querySelectorAll("[data-ouro='suggested-edit']").length).toBe(3);
  });

  it("stops a card leaving when it comes back before it has closed", async () => {
    await commands.emulateMedia({ reducedMotion: "no-preference" });
    const { host, rerender } = await render(list(["a", "b", "c"]));
    await rerender(list(["b", "c"]));
    expect(host.querySelectorAll("[data-leaving]").length).toBe(1);
    await rerender(list(["a", "b", "c"]));
    expect(host.querySelectorAll("[data-leaving]").length).toBe(0);
    expect(host.querySelectorAll("[data-slot='suggested-edit-slot']").length).toBe(3);
    expect(host.querySelectorAll("[data-ouro='suggested-edit']").length).toBe(3);
  });

  it("closes at once under reduced motion", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    try {
      const { host, rerender } = await render(list(["a", "b"]));
      const gone = host.querySelector("[data-ouro='suggested-edit']")!;
      await rerender(list(["b"]));
      // short poll: with reduced motion nothing eases, so the card is gone at once, not after a close.
      await vi.waitFor(() => expect(host.querySelectorAll("[data-slot='suggested-edit-slot']").length).toBe(1), { timeout: 200 });
      expect(gone.isConnected).toBe(false);
    } finally {
      await commands.emulateMedia({ reducedMotion: "no-preference" });
    }
  });
});
