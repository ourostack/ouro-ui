import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { ConversationList, type ConversationListItem } from "@/registry/ouro/components/ouro/conversation-list/conversation-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const roots: Root[] = [];
const nodes: Element[] = [];
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of nodes.splice(0)) node.remove();
});

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "360px";
  document.body.append(host);
  nodes.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return host;
}

const items: ConversationListItem[] = [
  { id: "trail", title: "Trail crew", preview: "Meet at the gate.", time: "9:41", menu: [{ label: "Pin", onClick: () => {} }] },
  { id: "ana", title: "Ana Lind", preview: "Notes attached.", time: "Tue", menu: [{ label: "Pin", onClick: () => {} }] },
  { id: "plain", title: "No menu here", preview: "Nothing to do.", time: "Mon" },
];

const list = (selectedId?: string) => <ConversationList label="Conversations" items={items} selectedId={selectedId} onSelect={() => {}} />;
const rowOf = (host: Element, title: string) => [...host.querySelectorAll<HTMLElement>('[data-ouro-part="row"]')].find((row) => row.textContent!.includes(title))!;
const moreOf = (row: Element) => row.parentElement!.querySelector<HTMLElement>('[data-ouro-part="more"]');
const style = (element: Element) => getComputedStyle(element);
const box = (element: Element) => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return [x, y, width, height].map(Math.round);
};
/** The opacity an element shows, once no fade of its opacity is running. */
const shownAtOnce = (element: Element) => {
  expect(element.getAnimations().map((animation) => (animation as CSSTransition).transitionProperty)).not.toContain("opacity");
  return style(element).opacity;
};
/** Whether resting a mouse on the row runs a fade of the element's opacity. */
const fadesOnHover = async (row: Element, element: Element) => {
  let faded = false;
  const onRun = (event: Event) => {
    faded ||= event.target === element && (event as TransitionEvent).propertyName === "opacity";
  };
  element.addEventListener("transitionrun", onRun);
  await userEvent.hover(row);
  await expect.poll(() => style(element).opacity).toBe("1");
  element.removeEventListener("transitionrun", onRun);
  await userEvent.unhover(row);
  return faded;
};
const color = (value: string) => {
  const probe = document.createElement("i");
  probe.style.background = value;
  document.body.append(probe);
  const resolved = style(probe).backgroundColor;
  probe.remove();
  return resolved;
};

describe("ConversationList hover", () => {
  it.each(["rows", "windowed rows", "section"] as const)("keeps hovered %s clear of the selected row", async (kind) => {
    const entries = kind === "windowed rows"
      ? [...items, ...Array.from({ length: 20 }, (_, index) => ({ id: `extra-${index}`, title: `Extra ${index}` }))]
      : items;
    const host = await render(
      <ConversationList
        label="Conversations"
        items={kind === "section" ? entries.map((item) => ({ ...item, section: "recent" })) : entries}
        sections={kind === "section" ? [{ id: "recent", title: "Recent", menu: [{ label: "Pin", onClick: () => {} }] }] : undefined}
        selectedId={kind === "section" ? "trail" : "ana"}
        onSelect={() => {}}
      />,
    );
    const first = kind === "section" ? host.querySelector<HTMLElement>('[data-ouro-part="section"]')! : rowOf(host, "Trail crew");
    const second = rowOf(host, kind === "section" ? "Trail crew" : "Ana Lind");
    await userEvent.hover(first);
    await expect.poll(() => style(first).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    const probe = document.createElement("span");
    probe.style.cssText = "position:absolute;visibility:hidden;width:var(--ouro-gap-min)";
    host.append(probe);
    expect(second.getBoundingClientRect().top - first.getBoundingClientRect().bottom)
      .toBeGreaterThanOrEqual(probe.getBoundingClientRect().width - 0.5);
  });

  it("draws a hovered row as a quiet fill with 6px corners and no edge, and a hovered selected row in the selected tokens", async () => {
    const host = await render(list("ana"));
    const plain = rowOf(host, "Trail crew");
    const selected = rowOf(host, "Ana Lind");
    expect(style(plain).boxShadow).toBe("none");
    expect(style(selected).boxShadow).toBe("none");
    await userEvent.hover(plain);
    await expect.poll(() => style(plain).backgroundColor).toBe(color("var(--ouro-row-hover)"));
    expect(style(plain).borderTopLeftRadius).toBe("6px");
    // A fill alone: an edge as well would be a third look beside the open row's fill and the focus ring.
    expect(style(plain).boxShadow).toBe("none");
    await userEvent.hover(selected);
    await expect.poll(() => style(selected).backgroundColor).toBe(color("var(--ouro-row-selected-hover)"));
    expect(style(selected).backgroundColor).not.toBe(color("var(--ouro-row-hover)"));
    // The open row is marked by its selected fill alone (#3477).
    expect(style(selected).boxShadow).toBe("none");
  });

  it("draws the theme's hover edge on a hovered row under more contrast, and none on the open row", async () => {
    const host = await render(list("ana"));
    const plain = rowOf(host, "Trail crew");
    const selected = rowOf(host, "Ana Lind");
    await commands.emulateMedia({ contrast: "more" });
    try {
      await userEvent.hover(plain);
      await expect.poll(() => style(plain).boxShadow).not.toBe("none");
      await userEvent.hover(selected);
      await expect.poll(() => style(selected).backgroundColor).toBe(color("var(--ouro-row-selected-hover)"));
      expect(style(selected).boxShadow).toBe("none");
    } finally {
      await commands.emulateMedia({ contrast: "no-preference" });
    }
  });

  it("reads the app's own row tokens", async () => {
    const host = await render(list());
    host.style.setProperty("--ouro-row-hover", "rgb(1, 2, 3)");
    host.style.setProperty("--ouro-row-radius", "10px");
    const row = rowOf(host, "Trail crew");
    await userEvent.hover(row);
    await expect.poll(() => style(row).backgroundColor).toBe("rgb(1, 2, 3)");
    expect(style(row).borderTopLeftRadius).toBe("10px");
  });

  it("swaps the time for a more button on hover and on focus, only for a row with a menu", async () => {
    const host = await render(list());
    const row = rowOf(host, "Trail crew");
    const more = moreOf(row)!;
    const time = row.querySelector<HTMLElement>("[data-ouro-conversation-time]")!;
    expect(moreOf(rowOf(host, "No menu here"))).toBeNull();
    expect(more.textContent).toContain("More options for Trail crew");
    expect(style(more).opacity).toBe("0");
    expect(style(time).opacity).toBe("1");
    await userEvent.hover(row);
    await expect.poll(() => style(more).opacity).toBe("1");
    await expect.poll(() => style(time).opacity).toBe("0");
    await userEvent.unhover(row);
    await expect.poll(() => style(more).opacity).toBe("0");
    row.focus();
    await expect.poll(() => style(more).opacity).toBe("1");
    await expect.poll(() => style(time).opacity).toBe("0");
  });

  it("shows a row's more button at once to keyboard focus, and fades it in for a mouse", async () => {
    const host = await render(list());
    const row = rowOf(host, "Ana Lind");
    const more = moreOf(row)!;
    const time = row.querySelector<HTMLElement>("[data-ouro-conversation-time]")!;
    await act(async () => rowOf(host, "Trail crew").focus());
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(row);
    expect([shownAtOnce(more), shownAtOnce(time)]).toEqual(["1", "0"]);
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(more);
    expect(shownAtOnce(more)).toBe("1");
    await act(async () => more.blur());
    await expect.poll(() => style(more).opacity).toBe("0");
    expect(await fadesOnHover(row, more)).toBe(true);
  });

  it("shows a section's more button and handle at once to keyboard focus", async () => {
    const host = await render(
      <ConversationList
        label="Conversations"
        items={items.map((item) => ({ ...item, section: "recent" }))}
        sections={[{ id: "recent", title: "Recent", reorderable: true, menu: [{ label: "Rename", onClick: () => {} }] }, { id: "older", title: "Older", reorderable: true }]}
        onSectionsReorder={() => {}}
        onSelect={() => {}}
      />,
    );
    const header = host.querySelector<HTMLElement>('[data-ouro-part="section"]')!;
    const more = moreOf(header)!;
    const handle = header.parentElement!.querySelector<HTMLElement>('[data-ouro-part="section-handle"]')!;
    expect([style(more).opacity, style(handle).opacity]).toEqual(["0", "0"]);
    await act(async () => rowOf(host, "Trail crew").focus());
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(header);
    expect([shownAtOnce(more), shownAtOnce(handle)]).toEqual(["1", "1"]);
  });

  it("holds the row and the time's slot steady through hover and focus", async () => {
    const host = await render(list());
    const row = rowOf(host, "Trail crew");
    const time = row.querySelector<HTMLElement>("[data-ouro-conversation-time]")!;
    const before = [box(row), box(time), box(rowOf(host, "Ana Lind"))];
    await userEvent.hover(row);
    await expect.poll(() => style(moreOf(row)!).opacity).toBe("1");
    expect([box(row), box(time), box(rowOf(host, "Ana Lind"))]).toEqual(before);
    row.focus();
    expect([box(row), box(time), box(rowOf(host, "Ana Lind"))]).toEqual(before);
    const slot = box(moreOf(row)!);
    expect(slot[0]! + slot[2]!).toBeLessThanOrEqual(before[0]![0]! + before[0]![2]!);
    // The button sits over the time's slot: its end edge is the time's, whatever the font makes of the time's width.
    expect(Math.abs(slot[0]! + slot[2]! - (before[1]![0]! + before[1]![2]!))).toBeLessThanOrEqual(2);
  });

  it("opens the row's menu from the more button, by keyboard too", async () => {
    const host = await render(list());
    const row = rowOf(host, "Ana Lind");
    row.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(moreOf(row));
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("menu", { name: "Ana Lind" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => document.activeElement).toBe(row);
    await userEvent.keyboard("{ArrowRight}{ArrowLeft}");
    expect(document.activeElement).toBe(row);
  });

  it("keeps the more button out of the tab order and lets Left and Escape hand focus back to the row", async () => {
    const host = await render(list());
    const row = rowOf(host, "Ana Lind");
    const more = moreOf(row)!;
    expect(more.tabIndex).toBe(-1);
    row.focus();
    const right = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
    await act(async () => {
      row.dispatchEvent(right);
    });
    expect(right.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(more);
    for (const key of ["ArrowLeft", "Escape"]) {
      more.focus();
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      await act(async () => {
        more.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(row);
    }
    more.focus();
    const other = new KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true });
    more.dispatchEvent(other);
    expect(other.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(more);
  });

  it("reserves the end slot only for what fills it: a time, a menu, or a mark or unread dot on the title line", async () => {
    const slots = async (item: ConversationListItem) => {
      const host = await render(<ConversationList label="Conversations" items={[item]} onSelect={() => {}} />);
      return [...host.querySelectorAll('[data-ouro-part="row"] .shrink-0.flex.items-center.gap-2')];
    };
    expect(await slots({ id: "a", title: "A" })).toHaveLength(0);
    expect(await slots({ id: "b", title: "B", mark: "★" })).toHaveLength(1);
    expect(await slots({ id: "c", title: "C", unread: true })).toHaveLength(1);
    expect(await slots({ id: "d", title: "D", preview: "p", mark: "★", unread: true })).toHaveLength(0);
    expect(await slots({ id: "e", title: "E", time: "9:41" })).toHaveLength(1);
    expect(await slots({ id: "f", title: "F", menu: [{ label: "Pin", onClick: () => {} }] })).toHaveLength(1);
  });

  it("gives the slot the more button's width only when the row has a menu", async () => {
    const host = await render(list());
    const slotOf = (title: string) => rowOf(host, title).querySelector<HTMLElement>("[data-ouro-conversation-time]")!.parentElement!;
    expect(style(slotOf("Ana Lind")).minWidth).toBe("28px");
    expect(style(slotOf("No menu here")).minWidth).not.toBe("28px");
  });

  it("draws an edge on a shown more button in forced colours, where its hover background is gone (#2489)", async () => {
    const host = await render(list());
    const row = rowOf(host, "Trail crew");
    const more = moreOf(row)!;
    expect(style(more).borderTopWidth).toBe("0px");
    await commands.emulateMedia({ forcedColors: "active" });
    try {
      await userEvent.hover(row);
      await expect.poll(() => style(more).opacity).toBe("1");
      expect(style(more).borderTopStyle).toBe("solid");
      expect(style(more).borderTopWidth).not.toBe("0px");
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });

  it("rules a row under forced colours, leaving the list unboxed, and shows the open row in the highlight colours (#3098)", async () => {
    const host = await render(list("ana"));
    const plain = rowOf(host, "Trail crew");
    const selected = rowOf(host, "Ana Lind");
    expect(style(plain).borderTopWidth).toBe("0px");
    await commands.emulateMedia({ forcedColors: "active" });
    try {
      await expect.poll(() => parseFloat(style(plain).borderBottomWidth)).toBeGreaterThan(0);
      expect(style(host.querySelector('[data-ouro="conversation-list"]')!).borderTopWidth).toBe("0px");
      expect(style(plain).borderTopWidth).toBe("0px");
      expect(style(selected).backgroundColor).toBe(color("Highlight"));
      expect(style(selected).color).toBe(color("HighlightText"));
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });

  it("gives the more button and the section grip a hit area of at least 24px to a mouse, the size they draw unchanged", async () => {
    const host = await render(
      <ConversationList
        label="Conversations"
        items={[{ ...items[0]!, section: "team" }]}
        sections={[{ id: "team", title: "My team", reorderable: true, menu: [{ label: "Rename" }] }]}
        onSectionsReorder={() => {}}
        onSelect={() => {}}
      />,
    );
    const header = host.querySelector<HTMLElement>('[data-ouro-part="section"]')!;
    const controls = [moreOf(rowOf(host, "Trail crew"))!, header.parentElement!.querySelector<HTMLElement>('[data-ouro-part="more"]')!, host.querySelector<HTMLElement>('[data-ouro-part="section-handle"]')!];
    for (const control of controls) {
      const drawn = control.getBoundingClientRect();
      expect([Math.round(drawn.width), Math.round(drawn.height)]).toEqual([28, 20]);
      // A 24px square centred on it: every point the browser hit-tests there lands on the control.
      const [cx, cy] = [drawn.x + drawn.width / 2, drawn.y + drawn.height / 2];
      for (const dx of [-11.5, 0, 11.5]) for (const dy of [-11.5, 0, 11.5]) expect(document.elementFromPoint(cx + dx, cy + dy)?.closest("[data-ouro-part]")).toBe(control);
    }
  });
});

describe("ConversationList actions", () => {
  const pressed: string[] = [];
  afterEach(() => void pressed.splice(0));
  const actionsFor = (id: string, extra?: ReactNode) => (
    <>
      <button type="button" aria-label="Archive" onClick={() => pressed.push(`archive:${id}`)}>
        A
      </button>
      <button type="button" aria-label="Flag" onClick={() => pressed.push(`flag:${id}`)}>
        F
      </button>
      {extra}
    </>
  );
  const mail = (extra: Partial<ConversationListItem> = {}): ConversationListItem[] => [
    { id: "jordan", title: "Jordan Lee", preview: "The quarterly numbers are in.", time: "9:41", unread: true, actions: actionsFor("jordan"), ...extra } as ConversationListItem,
    { id: "alex", title: "Alex Rivera", preview: "Lunch on Friday?", time: "Tue", actions: actionsFor("alex") },
  ];
  const barOf = (row: Element) => row.parentElement!.querySelector<HTMLElement>("[data-ouro-conversation-actions]")!;
  const named = (bar: Element, name: string) => bar.querySelector<HTMLElement>(`[aria-label="${name}"]`)!;
  const middle = (element: Element) => {
    const { top, height } = element.getBoundingClientRect();
    return top + height / 2;
  };

  it.each(["short", "long"] as const)("shows a row's actions in a raised bar over its end on hover and on keyboard focus, and the row holds still, in a %s list", async (length) => {
    const items = length === "long" ? [...mail(), ...Array.from({ length: 20 }, (_, index) => ({ id: `more-${index}`, title: `Thread ${index}` }))] : mail();
    const host = await render(<ConversationList label="Mail" items={items} onSelect={() => {}} />);
    // The second row: in a long list its slot carries the gap above it as padding.
    const row = rowOf(host, "Alex Rivera");
    const bar = barOf(row);
    const time = row.querySelector<HTMLElement>("[data-ouro-conversation-time]")!;
    expect(bar.getAttribute("role")).toBe("toolbar");
    expect(bar.getAttribute("aria-label")).toBe("Actions for Alex Rivera");
    expect(style(bar).opacity).toBe("0");
    const before = [box(row), box(time), box(rowOf(host, "Jordan Lee"))];
    await userEvent.hover(row);
    await expect.poll(() => style(bar).opacity).toBe("1");
    await expect.poll(() => style(time).opacity).toBe("0");
    expect(style(bar).pointerEvents).toBe("auto");
    expect([box(row), box(time), box(rowOf(host, "Jordan Lee"))]).toEqual(before);
    // Raised on the popover surface at the row's end, centred on the row.
    expect(style(bar).backgroundColor).toBe(color("var(--popover)"));
    expect(style(bar).boxShadow).not.toBe("none");
    const [rowBox, barBox] = [row.getBoundingClientRect(), bar.getBoundingClientRect()];
    expect(barBox.right).toBeLessThanOrEqual(rowBox.right);
    expect(barBox.right).toBeGreaterThan(rowBox.right - 16);
    expect(Math.abs(middle(bar) - middle(row))).toBeLessThanOrEqual(1);
    await userEvent.unhover(row);
    await expect.poll(() => style(bar).opacity).toBe("0");
    await expect.poll(() => style(time).opacity).toBe("1");
    await act(async () => rowOf(host, "Jordan Lee").focus());
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(row);
    await expect.poll(() => style(bar).opacity).toBe("1");
    await expect.poll(() => style(time).opacity).toBe("0");
  });

  it("shows a row's bar at once to keyboard focus, and fades it in for a mouse", async () => {
    const host = await render(<ConversationList label="Mail" items={mail()} onSelect={() => {}} />);
    const row = rowOf(host, "Alex Rivera");
    const bar = barOf(row);
    const time = row.querySelector<HTMLElement>("[data-ouro-conversation-time]")!;
    await act(async () => rowOf(host, "Jordan Lee").focus());
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(row);
    expect([shownAtOnce(bar), shownAtOnce(time)]).toEqual(["1", "0"]);
    await userEvent.keyboard("{ArrowRight}");
    expect(bar.contains(document.activeElement)).toBe(true);
    expect(shownAtOnce(bar)).toBe("1");
    await act(async () => (document.activeElement as HTMLElement).blur());
    await expect.poll(() => style(bar).opacity).toBe("0");
    expect(await fadesOnHover(row, bar)).toBe(true);
  });

  it("keeps a clicked row's time, with no bar, once the mouse has left it", async () => {
    const host = await render(<ConversationList label="Mail" items={mail({ menu: [{ label: "Mark as read", onClick: () => {} }] })} onSelect={() => {}} />);
    const row = rowOf(host, "Jordan Lee");
    const time = row.querySelector<HTMLElement>("[data-ouro-conversation-time]")!;
    await userEvent.click(row, { position: { x: 20, y: 20 } });
    expect(document.activeElement).toBe(row);
    await userEvent.unhover(row);
    await expect.poll(() => style(barOf(row)).opacity).toBe("0");
    await expect.poll(() => style(time).opacity).toBe("1");
  });

  it("fades the row's other end marks under the bar", async () => {
    const host = await render(<ConversationList label="Mail" items={mail()} onSelect={() => {}} />);
    const row = rowOf(host, "Jordan Lee");
    const dot = row.querySelector<HTMLElement>("[data-ouro-conversation-unread]")!;
    expect(style(dot).opacity).toBe("1");
    await userEvent.hover(row);
    await expect.poll(() => style(dot).opacity).toBe("0");
  });

  it("reaches the actions with the arrow keys from the row, out of the Tab order, and goes back with Left or Escape", async () => {
    // The open row comes after: a Tab from an action must still leave the list, not land on it.
    const host = await render(<ConversationList label="Mail" items={mail()} selectedId="alex" onSelect={() => {}} />);
    const after = document.createElement("button");
    after.textContent = "After";
    host.append(after);
    const row = rowOf(host, "Jordan Lee");
    const bar = barOf(row);
    const [archive, flag] = [named(bar, "Archive"), named(bar, "Flag")];
    const stops = () => [...host.querySelectorAll<HTMLElement>('[data-ouro="conversation-list"] button')].filter((button) => button.tabIndex >= 0);
    // The list is still one Tab stop: no action is a stop of its own.
    expect(stops()).toEqual([rowOf(host, "Alex Rivera")]);
    await act(async () => rowOf(host, "Alex Rivera").focus());
    await userEvent.keyboard("{ArrowUp}");
    const keys = async (key: string) => {
      await userEvent.keyboard(key);
      return document.activeElement;
    };
    expect(await keys("{ArrowRight}")).toBe(archive);
    await expect.poll(() => style(bar).opacity).toBe("1");
    expect(await keys("{ArrowRight}")).toBe(flag);
    expect(await keys("{ArrowRight}")).toBe(flag);
    expect(await keys("{ArrowLeft}")).toBe(archive);
    expect(await keys("{ArrowLeft}")).toBe(row);
    expect(await keys("{ArrowRight}")).toBe(archive);
    expect(await keys("{End}")).toBe(flag);
    expect(await keys("{Home}")).toBe(archive);
    expect(await keys("{Escape}")).toBe(row);
    await keys("{ArrowRight}");
    // Focus among a row's actions keeps that row the Tab stop.
    expect(stops()).toEqual([row]);
    await pressTab({ shift: true });
    expect(document.activeElement).toBe(row);
    await keys("{ArrowRight}");
    await pressTab();
    expect(document.activeElement).toBe(after);
  });

  it("runs an action without choosing its row, and keeps the bar while a menu of its actions is open", async () => {
    const chosen: string[] = [];
    const host = await render(
      <ConversationList
        label="Mail"
        items={mail({ actions: actionsFor("jordan", <button type="button" aria-label="Move to" aria-haspopup="menu" aria-expanded="true">M</button>) })}
        selectedId="alex"
        onSelect={(id) => chosen.push(id)}
      />,
    );
    const row = rowOf(host, "Jordan Lee");
    const bar = barOf(row);
    // A menu of the actions is open: the bar stays, and the time stays faded under it.
    expect(style(bar).opacity).toBe("1");
    expect(style(row.querySelector("[data-ouro-conversation-time]")!).opacity).toBe("0");
    const other = barOf(rowOf(host, "Alex Rivera"));
    await userEvent.hover(rowOf(host, "Alex Rivera"));
    await expect.poll(() => style(other).opacity).toBe("1");
    await userEvent.click(named(other, "Archive"));
    expect(pressed).toEqual(["archive:alex"]);
    expect(chosen).toEqual([]);
  });

  /** A mailbox whose Archive takes a row away: `archive` says what else it does. */
  function Inbox({ start, archive = "remove", menu = false }: { start: string[]; archive?: "remove" | "replace" | "away"; menu?: boolean }) {
    const [ids, setIds] = useState(start);
    const [away, setAway] = useState(false);
    const take = (id: string) => {
      setIds((all) => (archive === "replace" ? ["Cleo Park", "Dev Rao"] : all.filter((one) => one !== id)));
      if (archive === "away") setAway(true);
    };
    return (
      <>
        <ConversationList
          label="Mail"
          items={ids.map((id) => ({
            id,
            title: id,
            time: "9:41",
            ...(menu
              ? { menu: [{ label: "Archive", onClick: () => take(id) }] }
              : {
                  actions: (
                    <button type="button" aria-label="Archive" onClick={() => take(id)}>
                      A
                    </button>
                  ),
                }),
          }))}
          onSelect={() => {}}
        />
        {/* An undo prompt that takes focus as it shows, in the commit that takes the row away. */}
        {away && (
          <button type="button" ref={(button) => button?.focus()}>
            Undo
          </button>
        )}
      </>
    );
  }
  const emptyOf = (host: Element) => host.querySelector<HTMLElement>('[data-ouro="conversation-list"] > p');
  const archiveFrom = async (row: HTMLElement) => {
    expect(document.activeElement).toBe(row);
    await userEvent.keyboard("{ArrowRight}{Enter}");
  };

  it("hands focus to the row now in its place when an action takes its row away, the row before it at the end, and the empty message after the last", async () => {
    const host = await render(<Inbox start={["Ana Lind", "Ben Ito", "Cleo Park", "Dev Rao"]} />);
    await act(async () => rowOf(host, "Ben Ito").focus());
    await archiveFrom(rowOf(host, "Ben Ito"));
    await expect.poll(() => document.activeElement).toBe(rowOf(host, "Cleo Park"));
    await userEvent.keyboard("{ArrowDown}");
    // The last row goes: focus goes to the row just before it, not the first.
    await archiveFrom(rowOf(host, "Dev Rao"));
    await expect.poll(() => document.activeElement).toBe(rowOf(host, "Cleo Park"));
    await archiveFrom(rowOf(host, "Cleo Park"));
    await expect.poll(() => document.activeElement).toBe(rowOf(host, "Ana Lind"));
    expect(host.querySelectorAll('[data-ouro-part="row"]')).toHaveLength(1);
    // The last row goes: the empty message takes focus, out of the Tab order.
    await archiveFrom(rowOf(host, "Ana Lind"));
    // The element itself: once the list is empty, the page's body reads "Nothing here yet" too.
    await expect.poll(() => document.activeElement === emptyOf(host)).toBe(true);
    expect(emptyOf(host)!.textContent).toBe("Nothing here yet");
    expect(emptyOf(host)!.tabIndex).toBe(-1);
  });

  it("hands focus to the list's first row when every row it was among has gone", async () => {
    const host = await render(<Inbox start={["Ana Lind", "Ben Ito"]} archive="replace" />);
    await act(async () => rowOf(host, "Ana Lind").focus());
    await archiveFrom(rowOf(host, "Ana Lind"));
    await expect.poll(() => document.activeElement).toBe(rowOf(host, "Cleo Park"));
  });

  it("leaves focus where the app put it as the row went", async () => {
    const host = await render(<Inbox start={["Ana Lind", "Ben Ito"]} archive="away" />);
    await act(async () => rowOf(host, "Ana Lind").focus());
    await archiveFrom(rowOf(host, "Ana Lind"));
    await expect.poll(() => document.activeElement?.textContent).toBe("Undo");
    // A frame later, it is still there.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(document.activeElement?.textContent).toBe("Undo");
  });

  it("keeps the arrow keys walking the rows in order after a row's menu closes with the row still there", async () => {
    const host = await render(
      <ConversationList
        label="Mail"
        items={["Ana Lind", "Ben Ito", "Cleo Park"].map((id) => ({ id, title: id, menu: [{ label: "Pin", onClick: () => {} }] }))}
        onSelect={() => {}}
      />,
    );
    await act(async () => rowOf(host, "Ben Ito").focus());
    await userEvent.keyboard("{Shift>}{F10}{/Shift}");
    await userEvent.click(page.getByRole("menuitem", { name: "Pin" }));
    await expect.poll(() => document.activeElement).toBe(rowOf(host, "Ben Ito"));
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(rowOf(host, "Cleo Park"));
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(document.activeElement).toBe(rowOf(host, "Ana Lind"));
  });

  it("hands focus to the empty message when a menu entry takes the last row away", async () => {
    const host = await render(<Inbox start={["Ana Lind"]} menu />);
    await act(async () => rowOf(host, "Ana Lind").focus());
    await userEvent.keyboard("{Shift>}{F10}{/Shift}");
    await userEvent.click(page.getByRole("menuitem", { name: "Archive" }));
    await expect.poll(() => document.activeElement === emptyOf(host)).toBe(true);
  });

  it("steps over a disabled or undrawn control, and leaves a key alone that an action or its popup takes", async () => {
    const host = await render(
      <ConversationList
        label="Mail"
        items={[
          {
            id: "ana",
            title: "Ana Lind",
            time: "9:41",
            menu: [{ label: "Pin", onClick: () => {} }],
            actions: (
              <>
                <button type="button" aria-label="Archive">
                  A
                </button>
                <button type="button" aria-label="Snooze" disabled>
                  S
                </button>
                <button type="button" aria-label="Flag" onKeyDown={(event) => event.key === "ArrowLeft" && event.preventDefault()}>
                  F
                </button>
                {createPortal(
                  <button type="button" aria-label="Popup item">
                    P
                  </button>,
                  document.body,
                )}
              </>
            ),
          },
        ]}
        onSelect={() => {}}
      />,
    );
    const row = rowOf(host, "Ana Lind");
    const bar = barOf(row);
    const [archive, flag, more] = [named(bar, "Archive"), named(bar, "Flag"), bar.querySelector<HTMLElement>('[data-ouro-part="more"]')!];
    const key = async (target: HTMLElement, name: string) => {
      const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
      await act(async () => {
        target.dispatchEvent(event);
      });
      return event.defaultPrevented;
    };
    await act(async () => row.focus());
    expect(await key(row, "ArrowRight")).toBe(true);
    expect(document.activeElement).toBe(archive);
    // End reaches the bar's own more button, not the row's, which a mouse's pointer leaves undrawn.
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(more);
    await userEvent.keyboard("{Home}{ArrowRight}");
    expect(document.activeElement).toBe(flag);
    // Flag takes Left itself, so the bar leaves it be.
    expect(await key(flag, "ArrowLeft")).toBe(true);
    expect(document.activeElement).toBe(flag);
    expect(await key(flag, "ArrowRight")).toBe(true);
    expect(document.activeElement).toBe(more);
    // A key in a popup an action opened passes the bar by.
    const popup = document.querySelector<HTMLElement>('[aria-label="Popup item"]')!;
    await act(async () => popup.focus());
    expect(await key(popup, "ArrowLeft")).toBe(false);
    expect(document.activeElement).toBe(popup);
  });

  it("keeps focus on a row whose actions have nothing to reach", async () => {
    const host = await render(
      <ConversationList
        label="Mail"
        items={[
          {
            id: "ana",
            title: "Ana Lind",
            actions: (
              <button type="button" aria-label="Archive" disabled>
                A
              </button>
            ),
          },
        ]}
        onSelect={() => {}}
      />,
    );
    const row = rowOf(host, "Ana Lind");
    await act(async () => row.focus());
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(row);
  });

  it("hands focus to the row now in its place when a menu entry takes its row away", async () => {
    const host = await render(<Inbox start={["Ana Lind", "Ben Ito", "Cleo Park"]} menu />);
    await act(async () => rowOf(host, "Ben Ito").focus());
    await userEvent.keyboard("{Shift>}{F10}{/Shift}");
    await expect.element(page.getByRole("menu", { name: "Ben Ito" })).toBeVisible();
    await userEvent.click(page.getByRole("menuitem", { name: "Archive" }));
    await expect.poll(() => document.activeElement).toBe(rowOf(host, "Cleo Park"));
    expect(host.querySelectorAll('[data-ouro-part="row"]')).toHaveLength(2);
  });

  it("ends the bar with the more button when the row has a menu too", async () => {
    const host = await render(<ConversationList label="Mail" items={mail({ menu: [{ label: "Mark as read", onClick: () => {} }] })} onSelect={() => {}} />);
    const row = rowOf(host, "Jordan Lee");
    const bar = barOf(row);
    const mores = [...row.parentElement!.querySelectorAll<HTMLElement>('[data-ouro-part="more"]')];
    // One more button shows to a mouse: the bar's own, after the actions; the row's own is the finger's.
    const shown = mores.filter((more) => more.getClientRects().length > 0);
    expect(shown).toHaveLength(1);
    expect(bar.lastElementChild).toBe(shown[0]);
    expect(shown[0]!.tabIndex).toBe(-1);
    await act(async () => rowOf(host, "Alex Rivera").focus());
    await userEvent.keyboard("{ArrowUp}{ArrowRight}{ArrowRight}{ArrowRight}");
    expect(document.activeElement).toBe(shown[0]);
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("menu", { name: "Jordan Lee" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => document.activeElement).toBe(row);
  });
});
