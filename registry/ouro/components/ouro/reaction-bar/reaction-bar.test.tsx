import { useState, type MouseEvent, type ReactNode } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { ReactionBar, type Reaction, type ReactionBarProps, type ReactionOption } from "@/registry/ouro/components/ouro/reaction-bar/reaction-bar";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "360px";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return {
    host,
    rerender: (next: ReactNode) => act(async () => root.render(next)),
    get bar() {
      return host.querySelector<HTMLElement>('[data-ouro="reaction-bar"]');
    },
  };
}

const reactions: Reaction[] = [
  { key: "like", label: "Like", emoji: "👍", count: 3, mine: true },
  { key: "laugh", label: "Laugh", emoji: "😄", count: 1 },
];
const quick: ReactionOption[] = [
  { key: "like", label: "Like", emoji: "👍" },
  { key: "heart", label: "Heart", emoji: "❤️" },
];

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

function Toggling({ onReact }: { onReact: (key: string, trusted: boolean) => void }) {
  const [list, setList] = useState<Reaction[]>(reactions);
  return (
    <ReactionBar
      reactions={list}
      quick={quick}
      onReact={(key, event) => {
        onReact(key, event.isTrusted);
        setList((current) => {
          const found = current.find((reaction) => reaction.key === key);
          const option = quick.find((candidate) => candidate.key === key)!;
          if (!found) return [...current, { ...option, count: 1, mine: true }];
          return current.map((reaction) => (reaction.key === key ? { ...reaction, count: reaction.count + (reaction.mine ? -1 : 1), mine: !reaction.mine } : reaction));
        });
      }}
    />
  );
}

describe("ReactionBar", () => {
  it("shows each reaction as a toggle button named by its label and count", async () => {
    const { bar } = await render(<ReactionBar reactions={reactions} onReact={() => {}} />);
    await expect.element(page.getByRole("group", { name: "Reactions" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Like, 3" })).toHaveAttribute("aria-pressed", "true");
    await expect.element(page.getByRole("button", { name: "Laugh, 1" })).toHaveAttribute("aria-pressed", "false");
    expect(bar!.querySelectorAll('[data-ouro-part="reaction"]')).toHaveLength(2);
    // The emoji shows but is not read: screen readers hear the label.
    expect(bar!.querySelector('[aria-hidden="true"]:not([data-ouro-touch-target])')!.textContent).toBe("👍");
  });

  it("tints the person's own reaction", async () => {
    const { bar } = await render(<ReactionBar reactions={reactions} onReact={() => {}} />);
    const [mine, other] = [...bar!.querySelectorAll<HTMLElement>('[data-ouro="badge"]')];
    expect(mine!.className).toContain("[--ouro-tone:var(--primary)]");
    expect(other!.className).not.toContain("[--ouro-tone:var(--primary)]");
  });

  it("gives a counted reaction that is not the reader's own a soft borderless pill, like a quick reaction", async () => {
    const { bar } = await render(<ReactionBar reactions={reactions} quick={quick} onReact={() => {}} />);
    const other = bar!.querySelector<HTMLElement>('[data-ouro-part="reaction"][aria-pressed="false"]')!;
    const quickButton = bar!.querySelector<HTMLElement>('[data-ouro-part="quick"]')!;
    expect(other.className).toContain("[--ouro-bg:var(--muted)]");
    expect(other.className).not.toContain("[--ouro-bd:var(--border)]");
    // The two share the same look: only `mine`'s tint sets a reaction apart.
    expect(other.className.replace(/\s+/g, " ")).toBe(quickButton.className.replace(/\s+/g, " "));
  });

  it("calls onReact with the key and the trusted click, to add or take back a reaction", async () => {
    const onReact = vi.fn();
    await render(<Toggling onReact={onReact} />);
    await userEvent.click(page.getByRole("button", { name: "Like, 3" }));
    expect(onReact).toHaveBeenLastCalledWith("like", true);
    await expect.element(page.getByRole("button", { name: "Like, 2" })).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(page.getByRole("button", { name: "Laugh, 1" }));
    expect(onReact).toHaveBeenLastCalledWith("laugh", true);
    await expect.element(page.getByRole("button", { name: "Laugh, 2" })).toHaveAttribute("aria-pressed", "true");
  });

  it("offers quick reactions that are not there yet, and moves one to the counts once chosen", async () => {
    const onReact = vi.fn();
    const { bar } = await render(<Toggling onReact={onReact} />);
    const quickParts = () => [...bar!.querySelectorAll<HTMLElement>('[data-ouro-part="quick"]')].map((part) => part.textContent);
    // Like is already counted, so only Heart is offered.
    expect(quickParts()).toEqual(["❤️Heart"]);
    await expect.element(page.getByRole("button", { name: "Heart", exact: true })).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(page.getByRole("button", { name: "Heart", exact: true }));
    expect(onReact).toHaveBeenLastCalledWith("heart", true);
    expect(quickParts()).toEqual([]);
    await expect.element(page.getByRole("button", { name: "Heart, 1" })).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps keyboard focus on a quick reaction once chosen, and on the last one taken back", async () => {
    // This app drops a reaction nobody has left, so taking back the last Heart offers it again.
    function Dropping() {
      const [list, setList] = useState<Reaction[]>(reactions);
      return (
        <ReactionBar
          reactions={list}
          quick={quick}
          onReact={(key) =>
            setList((current) => {
              const found = current.find((reaction) => reaction.key === key);
              if (!found) return [...current, { ...quick.find((option) => option.key === key)!, count: 1, mine: true }];
              const next = found.mine ? found.count - 1 : found.count + 1;
              return next === 0 ? current.filter((reaction) => reaction.key !== key) : current.map((reaction) => (reaction === found ? { ...found, count: next, mine: !found.mine } : reaction));
            })
          }
        />
      );
    }
    const { bar } = await render(<Dropping />);
    const heart = bar!.querySelector<HTMLElement>('[data-ouro-part="quick"]')!;
    await act(async () => heart.focus());
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("button", { name: "Heart, 1" })).toHaveFocus();
    expect(document.activeElement).toBe(heart);
    expect(heart.dataset.ouroPart).toBe("reaction");
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("button", { name: "Heart", exact: true })).toHaveFocus();
    expect(document.activeElement).toBe(heart);
    expect(heart.dataset.ouroPart).toBe("quick");
  });

  /** An app that drops a reaction as it is pressed, with a Reply button after the bar. */
  function Leaving({ onMore }: { onMore?: () => void }) {
    const [list, setList] = useState<Reaction[]>(reactions);
    return (
      <div>
        <ReactionBar reactions={list} onMore={onMore} onReact={(key) => setList((current) => current.filter((reaction) => reaction.key !== key))} />
        <button type="button">Reply</button>
      </div>
    );
  }
  const pressed = async (name: string) => {
    await act(async () => (page.getByRole("button", { name }).element() as HTMLElement).focus());
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("button", { name })).not.toBeInTheDocument();
  };

  it("hands focus to the next button when a press removes a reaction, or to the one before when none follows", async () => {
    const { rerender } = await render(<Leaving key="next" onMore={() => {}} />);
    await pressed("Like, 3");
    await expect.element(page.getByRole("button", { name: "Laugh, 1" })).toHaveFocus();
    await pressed("Laugh, 1");
    await expect.element(page.getByRole("button", { name: "Add reaction" })).toHaveFocus();
    await rerender(<Leaving key="before" />);
    await pressed("Laugh, 1");
    await expect.element(page.getByRole("button", { name: "Like, 3" })).toHaveFocus();
  });

  it("hands focus to the nearest reaction left when a press removes several", async () => {
    const four: Reaction[] = ["Like", "Laugh", "Heart", "Party"].map((label) => ({ key: label, label, emoji: "🎉", count: 1 }));
    function Several({ gone }: { gone: string[] }) {
      const [list, setList] = useState(four);
      return <ReactionBar reactions={list} onReact={() => setList((current) => current.filter((reaction) => !gone.includes(reaction.key)))} />;
    }
    const { rerender } = await render(<Several key="after" gone={["Laugh", "Heart"]} />);
    await pressed("Heart, 1");
    await expect.element(page.getByRole("button", { name: "Party, 1" })).toHaveFocus();
    await rerender(<Several key="before" gone={["Heart", "Party"]} />);
    await pressed("Heart, 1");
    await expect.element(page.getByRole("button", { name: "Laugh, 1" })).toHaveFocus();
  });

  it("hands focus on after a mouse press, to a text field after the bar too", async () => {
    // WebKit takes focus from a button as it is clicked, so there is none to hand on.
    let held = false;
    function Message() {
      const [list, setList] = useState<Reaction[]>(reactions);
      const drop = (key: string, event: MouseEvent<HTMLElement>) => {
        held = event.currentTarget === document.activeElement;
        setList((current) => current.filter((reaction) => reaction.key !== key));
      };
      return (
        <div>
          <ReactionBar reactions={list} onReact={drop} />
          <input aria-label="Reply" />
        </div>
      );
    }
    await render(<Message />);
    const click = async (name: string) => {
      const reaction = page.getByRole("button", { name });
      await userEvent.click(reaction);
      await expect.element(reaction).not.toBeInTheDocument();
    };
    await click("Like, 3");
    expect(document.activeElement).toBe(held ? page.getByRole("button", { name: "Laugh, 1" }).element() : document.body);
    await click("Laugh, 1");
    expect(document.activeElement).toBe(held ? page.getByRole("textbox", { name: "Reply" }).element() : document.body);
  });

  it("hands focus on past the bar when it goes with its last reaction", async () => {
    const { host } = await render(<Leaving />);
    await pressed("Like, 3");
    await pressed("Laugh, 1");
    expect(host.querySelector('[data-ouro="reaction-bar"]')).toBeNull();
    await expect.element(page.getByRole("button", { name: "Reply" })).toHaveFocus();
  });

  it("hands focus to the control before it, beside the bar, when the bar goes and none follows it there", async () => {
    function Message() {
      const [list, setList] = useState<Reaction[]>(reactions.slice(0, 1));
      return (
        <div>
          <div>
            <a href="#riley">Riley</a>
            <ReactionBar reactions={list} onReact={() => setList([])} />
          </div>
          <button type="button">Reply</button>
        </div>
      );
    }
    await render(<Message />);
    await pressed("Like, 3");
    await expect.element(page.getByRole("link", { name: "Riley" })).toHaveFocus();
  });

  it("adds an Add reaction button with onMore, last, that opens the app's picker", async () => {
    const opened: (EventTarget | null)[] = [];
    const onMore = vi.fn((event: MouseEvent<HTMLElement>) => void opened.push(event.currentTarget));
    const { bar, rerender } = await render(<ReactionBar reactions={reactions} quick={quick} onReact={() => {}} onMore={onMore} />);
    const more = page.getByRole("button", { name: "Add reaction" });
    await expect.element(more).toHaveAttribute("aria-haspopup", "dialog");
    await expect.element(more).not.toHaveAttribute("aria-expanded");
    const buttons = [...bar!.querySelectorAll<HTMLElement>("button")];
    expect(buttons.at(-1)!.dataset.ouroPart).toBe("more");
    expect(buttons.at(-1)!.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
    await userEvent.click(more);
    expect(onMore).toHaveBeenCalledTimes(1);
    expect(opened).toEqual([buttons.at(-1)]);
    await rerender(<ReactionBar reactions={reactions} quick={quick} onReact={() => {}} onMore={onMore} moreOpen />);
    await expect.element(more).toHaveAttribute("aria-expanded", "true");
    await rerender(<ReactionBar reactions={reactions} quick={quick} onReact={() => {}} onMore={onMore} moreOpen={false} />);
    await expect.element(more).toHaveAttribute("aria-expanded", "false");
  });

  it("shows the Add reaction button alone when there is nothing else, and takes other words", async () => {
    const onMore = vi.fn();
    const { host } = await render(<ReactionBar reactions={[]} onMore={onMore} moreLabel="Ajouter une réaction" />);
    expect(host.querySelectorAll("button")).toHaveLength(1);
    await userEvent.click(page.getByRole("button", { name: "Ajouter une réaction" }));
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  it("shows who reacted in a tooltip on hover and keyboard focus, read as the reaction's description, and after a read-only one", async () => {
    const tooltip = () => document.querySelector<HTMLElement>('[data-ouro="tooltip"]')?.textContent;
    const withWho: Reaction[] = [{ ...reactions[0]!, tooltip: "You and Riley Example" }, reactions[1]!];
    const { rerender, host } = await render(<ReactionBar reactions={withWho} quick={quick} onReact={() => {}} />);
    const like = page.getByRole("button", { name: "Like, 3", exact: true });
    await expect.element(like).toHaveAccessibleDescription("You and Riley Example");
    await expect.element(page.getByRole("button", { name: "Laugh, 1", exact: true })).not.toHaveAttribute("aria-describedby");
    await userEvent.hover(like);
    await expect.poll(tooltip).toBe("You and Riley Example");
    await userEvent.unhover(like);
    await expect.poll(tooltip).toBeUndefined();
    // Without who reacted, a reaction's tooltip is its name, from the keyboard too.
    await pressTab();
    expect(document.activeElement!.textContent).toBe("😄Laugh, 1");
    await expect.poll(tooltip).toBe("Laugh");
    await userEvent.keyboard("{Escape}");
    await expect.poll(tooltip).toBeUndefined();
    await rerender(<ReactionBar reactions={withWho} />);
    expect(host.querySelector('[data-ouro="badge"]')!.textContent).toBe("👍Like, 3, including you, You and Riley Example");
  });

  it("names the Add reaction button in a tooltip on hover", async () => {
    await render(<ReactionBar reactions={reactions} onMore={() => {}} />);
    await userEvent.hover(page.getByRole("button", { name: "Add reaction" }));
    await expect.poll(() => document.querySelector<HTMLElement>('[data-ouro="tooltip"]')?.textContent).toBe("Add reaction");
    await userEvent.unhover(document.body);
  });

  it("keeps the counts but turns off reacting when disabled", async () => {
    const onReact = vi.fn();
    const onMore = vi.fn();
    const { bar } = await render(<ReactionBar reactions={reactions} quick={quick} onReact={onReact} onMore={onMore} disabled />);
    const buttons = [...bar!.querySelectorAll<HTMLButtonElement>("button")];
    expect(buttons).toHaveLength(4);
    expect(buttons.every((button) => button.disabled)).toBe(true);
    buttons[0]!.click();
    buttons[3]!.click();
    expect(onReact).not.toHaveBeenCalled();
    expect(onMore).not.toHaveBeenCalled();
  });

  it("with disabledReason, keeps every reaction focusable, does nothing on press, and shows and describes the reason", async () => {
    const onReact = vi.fn();
    const onMore = vi.fn();
    const { bar } = await render(<ReactionBar reactions={reactions} quick={quick} onReact={onReact} onMore={onMore} disabledReason="You're offline" />);
    const buttons = [...bar!.querySelectorAll<HTMLButtonElement>("button")];
    expect(buttons).toHaveLength(4);
    for (const button of buttons) {
      expect(button.disabled).toBe(false);
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(document.getElementById(button.getAttribute("aria-describedby")!)!.textContent).toBe("You're offline");
      button.click();
    }
    expect(onReact).not.toHaveBeenCalled();
    expect(onMore).not.toHaveBeenCalled();
    await pressTab();
    expect(document.activeElement).toBe(buttons[0]);
    await expect.poll(() => document.querySelector<HTMLElement>('[data-ouro="tooltip"]')?.textContent).toBe("You're offline");
  });

  it("is read-only without onReact, and says which reaction is yours", async () => {
    const { bar } = await render(<ReactionBar reactions={reactions} />);
    expect(bar!.querySelector("button")).toBeNull();
    const [mine, other] = [...bar!.querySelectorAll<HTMLElement>('[data-ouro="badge"]')];
    expect(mine!.textContent).toBe("👍Like, 3, including you");
    expect(mine!.className).toContain("[--ouro-tone:var(--primary)]");
    expect(other!.textContent).toBe("😄Laugh, 1");
  });

  it("takes other words for the group and the person's own reaction", async () => {
    const { bar } = await render(<ReactionBar reactions={reactions} label="Réactions" mineLabel="dont vous" />);
    await expect.element(page.getByRole("group", { name: "Réactions" })).toBeVisible();
    expect(bar!.querySelector('[data-ouro="badge"]')!.textContent).toBe("👍Like, 3, dont vous");
  });

  it("renders nothing with nothing to show", async () => {
    const { host, rerender } = await render(<ReactionBar reactions={[]} onReact={() => {}} />);
    expect(host.childElementCount).toBe(0);
    await rerender(<ReactionBar reactions={[]} quick={quick} onReact={() => {}} />);
    expect(host.querySelectorAll('[data-ouro-part="quick"]')).toHaveLength(2);
  });

  it("gives each button press feedback and a touch target, as Badge does", async () => {
    const { bar } = await render(<ReactionBar reactions={reactions} quick={quick} onReact={() => {}} onMore={() => {}} />);
    expect(bar!.querySelectorAll("button")).toHaveLength(4);
    for (const button of bar!.querySelectorAll<HTMLElement>("button")) {
      expect(button.dataset.ouroControl).toBe("reaction-bar");
      expect(button.classList.contains("press")).toBe(true);
      expect(button.querySelector("[data-ouro-touch-target]")).not.toBeNull();
    }
  });

  it("renders in server HTML and hydrates without a warning", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const node = <ReactionBar reactions={reactions} quick={quick} onReact={() => {}} />;
    const html = renderToString(node);
    expect(html).toContain('aria-pressed="true"');
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    mounted.push(host);
    const recoverable = vi.fn();
    let root!: Root;
    await act(async () => {
      root = hydrateRoot(host, node, { onRecoverableError: recoverable });
    });
    roots.push(root);
    expect(recoverable).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("forwards a ref and lets app layout classes win", async () => {
    let element: HTMLDivElement | null = null;
    const { bar } = await render(<ReactionBar reactions={reactions} className="mt-4" ref={(node) => void (element = node)} />);
    expect(element).toBe(bar);
    expect(getComputedStyle(bar!).marginTop).toBe("16px");
  });

  it("wraps each reaction count in a cap-height-trimmed span so numerals center vertically", async () => {
    const { host } = await render(<ReactionBar reactions={reactions} onReact={() => {}} />);
    const counts = host.querySelectorAll('[data-slot="reaction-bar-count"]');
    expect(counts.length).toBe(reactions.length);
    for (const count of counts) {
      expect(count.className).toContain("[text-box:trim-both_cap_alphabetic]");
    }
  });
});

describe("ReactionBar development messages", () => {
  it("warns of nothing when the props are right", async () => {
    await render(<ReactionBar reactions={reactions} />);
    await render(<ReactionBar reactions={reactions} quick={quick} onReact={() => {}} />);
    await render(<ReactionBar reactions={reactions} onReact={() => {}} onMore={() => {}} moreOpen={false} moreLabel="Add" />);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["missing reactions", { reactions: undefined }, "reactions is missing", "<ReactionBar reactions={message.reactions} onReact={react}>"],
    ["onReactionClick", { onReactionClick: () => {} }, "onReactionClick is not a prop", "<ReactionBar onReact={(key) => react(key)}>"],
    ["items", { items: [] }, "items is not a prop", "<ReactionBar reactions={message.reactions}>"],
    ["quick without onReact", { quick, onReact: undefined }, "quick reactions need onReact, so they are hidden", "<ReactionBar quick={quick} onReact={react}>"],
    ["onAddReaction", { onAddReaction: () => {} }, "onAddReaction is not a prop", "<ReactionBar onMore={openPicker}>"],
    ["moreOpen without onMore", { moreOpen: true }, "moreOpen needs onMore, which opens the picker", "<ReactionBar onMore={openPicker} moreOpen={pickerOpen}>"],
  ])("names the fix for %s", async (_name, extra, problem, fix) => {
    const props = { reactions, onReact: () => {}, ...extra } as unknown as ReactionBarProps;
    const { host } = await render(<ReactionBar {...props} />);
    expect(warn).toHaveBeenCalledWith(`[ouro-ui] ReactionBar: ${problem}. Fix: ${fix}.`);
    expect(host.querySelector("[items]")).toBeNull();
  });

  it("checks the className", async () => {
    await render(<ReactionBar reactions={reactions} className="bg-blue-500" />);
    expect(warn).toHaveBeenCalledWith(
      '[ouro-ui] ReactionBar: "bg-blue-500" sets appearance, and className is for layout only. Fix: remove "bg-blue-500"; ReactionBar takes its colors from the theme.',
    );
  });
});
