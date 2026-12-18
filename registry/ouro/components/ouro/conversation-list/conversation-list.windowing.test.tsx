import { Activity, Profiler, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { CONVERSATION_ROW_HEIGHT, CONVERSATION_ROW_HEIGHT_TIGHT, ConversationList, type ConversationListItem, type ConversationListProps, type ConversationListSection } from "@/registry/ouro/components/ouro/conversation-list/conversation-list";
import { planConversationWindow, stepConversationOverscan } from "@/registry/ouro/components/ouro/conversation-list/conversation-list-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchLayoutReads } from "@/registry/ouro/lib/ouro/testing/layout-reads";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const avatarRenders = vi.hoisted(() => ({ count: 0 }));
// Each row renders one avatar, so counting avatar renders counts row renders. The mock path is
// relative because the installer rewrites import statements, not module strings.
vi.mock("../avatar/avatar", async (original) => {
  const actual = await original<typeof import("../avatar/avatar")>();
  return {
    ...actual,
    Avatar: (props: Parameters<typeof actual.Avatar>[0]) => {
      avatarRenders.count += 1;
      return actual.Avatar(props);
    },
  };
});

const roots: Root[] = [];
let mounted: Element[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

/** Renders into a 360 by 400 pixel pane that scrolls, as an app's sidebar does, under a header 60 pixels tall. */
const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

async function render(node: ReactNode, height = 400, settle = true) {
  const header = document.createElement("div");
  header.style.height = "60px";
  const pane = document.createElement("div");
  pane.style.cssText = `width: 360px; height: ${height}px; overflow-y: auto`;
  document.body.append(header, pane);
  mounted.push(header, pane);
  const root = createRoot(pane);
  roots.push(root);
  await act(async () => root.render(node));
  if (settle) await frames();
  return {
    pane,
    root,
    rerender: async (next: ReactNode) => {
      await act(async () => root.render(next));
      await frames();
    },
    list: () => pane.querySelector<HTMLUListElement>('[data-ouro="conversation-list"] > ul')!,
    rows: () => [...pane.querySelectorAll<HTMLButtonElement>('[data-ouro-part="row"]')],
    ids: () => [...pane.querySelectorAll<HTMLButtonElement>('[data-ouro-part="row"]')].map((row) => row.querySelector("[data-ouro-conversation-title]")!.textContent),
  };
}

const many = (count: number, extra: (index: number) => Partial<ConversationListItem> = () => ({})): ConversationListItem[] =>
  Array.from({ length: count }, (_, index) => ({ id: `c${index}`, title: `c${index}`, preview: "The latest message.", time: "9:41", ...extra(index) }) as ConversationListItem);

/** Scrolls the pane, and waits for the frames that draw the overscan, a few rows each, until the rows drawn stop changing. */
const scrollPane = async (pane: HTMLElement, top: number) => {
  await scrollPaneAtOnce(pane, top);
  const drawn = () => [...pane.querySelectorAll("[data-ouro-conversation-title]")].map((title) => title.textContent).join();
  let was = "";
  for (let frame = 0; frame < 40 && drawn() !== was; frame++) {
    was = drawn();
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
  }
};

/** Scrolls the pane, and looks before the frame that draws the overscan. */
const scrollPaneAtOnce = (pane: HTMLElement, top: number) =>
  act(async () => {
    pane.scrollTop = top;
    pane.dispatchEvent(new Event("scroll"));
  });

/** Whether an element shows whole inside the pane. */
const inView = (element: Element, pane: HTMLElement) => {
  const box = element.getBoundingClientRect();
  const view = pane.getBoundingClientRect();
  return box.top >= view.top - 0.5 && box.bottom <= view.bottom + 0.5;
};

const titleOf = (element: Element | null) => element?.querySelector("[data-ouro-conversation-title], [data-ouro-conversation-section-title]")?.textContent;

const visibleRows = (pane: HTMLElement) => {
  const view = pane.getBoundingClientRect();
  return [...pane.querySelectorAll<HTMLElement>('[data-ouro-part="row"]')]
    .flatMap((row) => {
      const box = row.getBoundingClientRect();
      const slot = row.parentElement!.getBoundingClientRect();
      return box.height > 0 && box.bottom > view.top && box.top < view.bottom
        ? [{ id: titleOf(row), top: box.top, bottom: box.bottom, slotTop: slot.top, slotBottom: slot.bottom }]
        : [];
    });
};

/** Whether the rows drawn fill the band `expectBand` checks, without failing the test while they don't. */
function bandHolds(pane: HTMLElement) {
  try {
    expectBand(pane, ["c0"]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks that the rows rendered, other than those kept, are exactly those that reach the pane's view widened by 320
 * pixels each way: one run of rows in order, each reaching it, with the rows on either side of the run outside it.
 */
function expectBand(pane: HTMLElement, kept: readonly string[]) {
  const list = pane.querySelector<HTMLElement>('[data-ouro="conversation-list"] > ul')!;
  const listTop = list.getBoundingClientRect().top;
  const view = pane.getBoundingClientRect();
  const top = Math.max(view.top, 0) - listTop - 320;
  const bottom = Math.min(view.bottom, innerHeight) - listTop + 320;
  const slots = [...list.querySelectorAll<HTMLElement>('[data-ouro-part="row"]')]
    .filter((row) => !kept.includes(titleOf(row)!))
    .map((row) => ({ index: Number(titleOf(row)!.slice(1)), start: row.parentElement!.getBoundingClientRect().top - listTop, end: row.parentElement!.getBoundingClientRect().top - listTop + row.parentElement!.offsetHeight }));
  expect(slots.map((slot) => slot.index)).toEqual(slots.map((_, at) => slots[0]!.index + at));
  for (const slot of slots) expect(slot.end > top && slot.start < bottom, `c${slot.index} reaches the view`).toBe(true);
  const [first, last] = [slots[0]!, slots.at(-1)!];
  const count = Number(list.querySelector("li")!.getAttribute("aria-setsize"));
  if (first.index > 1) expect(first.start, `c${first.index - 1} is outside the view`).toBeLessThanOrEqual(top);
  if (last.index < count - 1) expect(last.end, `c${last.index + 1} is outside the view`).toBeGreaterThanOrEqual(bottom);
}

describe("ConversationList windowing", () => {
  it.each(["comfortable", "compact"] as const)("keeps the themed gap between scrolled windowed %s rows", async (density) => {
    const view = await render(<ConversationList label="Conversations" items={many(200)} density={density} onSelect={() => {}} />);
    view.pane.style.setProperty("--ouro-gap-min", "12px");
    await frames();
    await scrollPane(view.pane, 3000);
    await expect.poll(() => {
      const rows = visibleRows(view.pane);
      return rows.length < 2 ? null : rows[1]!.top - rows[0]!.bottom;
    }).toBeCloseTo(12, 1);
  });

  it("forces no layout while a windowed list mounts, and then sets its window from the observer's first callback", async () => {
    const warm = document.createElement("div");
    document.body.append(warm);
    mounted.push(warm);
    const warmRoot = createRoot(warm);
    roots.push(warmRoot);
    // The development theme check reads the root's style once per page, for any component, so it runs before the watch.
    await act(async () => warmRoot.render(<ConversationList label="Warm" items={many(2)} onSelect={() => {}} />));
    const pane = document.createElement("div");
    document.body.append(pane);
    mounted.push(pane);
    const root = createRoot(pane);
    roots.push(root);
    const reads = watchLayoutReads();
    flushSync(() => root.render(<ConversationList label="Conversations" items={many(200)} onSelect={() => {}} />));
    const mount = reads.names();
    reads.stop();
    expect(mount).toEqual([]);
    const view = { pane, rows: () => [...pane.querySelectorAll<HTMLButtonElement>('[data-ouro-part="row"]')] };
    const first = view.rows().length;
    await frames();
    await scrollPane(view.pane, 3000);
    expect(view.rows().length).toBeGreaterThan(0);
    expect(first).toBeGreaterThan(0);
    await expect.poll(() => Math.round(view.rows()[0]!.parentElement!.getBoundingClientRect().top - view.pane.querySelector('[data-ouro="conversation-list"] > ul')!.getBoundingClientRect().top)).toBe(0);
  });

  it("lets an unscrolled observer yield its row update instead of committing it synchronously", async () => {
    const pane = document.createElement("div");
    pane.style.cssText = "width: 360px; height: 400px; overflow-y: auto";
    document.body.append(pane);
    mounted.push(pane);
    const root = createRoot(pane);
    roots.push(root);
    let commits = 0;
    flushSync(() => root.render(<Profiler id="list" onRender={() => commits++}><ConversationList label="Chats" items={many(200)} firstViewHeight={400} onSelect={() => {}} /></Profiler>));
    const mountedCommits = commits;
    const observed = await new Promise<{ commits: number; top: number }>((resolve) => {
      const observer = new ResizeObserver(() => {
        observer.disconnect();
        resolve({ commits, top: pane.scrollTop });
      });
      observer.observe(pane);
    });
    expect(mountedCommits).toBeGreaterThan(0);
    expect(observed.top).toBe(0);
    expect(observed.commits).toBe(mountedCommits);
    await frames();
    expect(commits).toBeGreaterThan(mountedCommits);
  });

  it("fills the scrolled view in the native scroll event before it paints", async () => {
    const view = await render(<ConversationList label="Chats" items={many(200)} onSelect={() => {}} />);
    const first = await new Promise<{ trusted: boolean; top: number; rows: ReturnType<typeof visibleRows> }>((resolve) => {
      view.pane.addEventListener("scroll", (event) => resolve({ trusted: event.isTrusted, top: view.pane.scrollTop, rows: visibleRows(view.pane) }), { once: true });
      view.pane.scrollTop = 3000;
    });
    expect(first.trusted).toBe(true);
    expect(first.top).toBeGreaterThan(0);
    expect(first.rows.length).toBeGreaterThan(0);
    const viewport = view.pane.getBoundingClientRect();
    expect(first.rows[0]!.slotTop).toBeLessThanOrEqual(viewport.top);
    expect(first.rows.at(-1)!.slotBottom).toBeGreaterThanOrEqual(viewport.bottom);
    await frames();
    expect(first.top).toBe(view.pane.scrollTop);
    expect(first.rows).toEqual(visibleRows(view.pane));
  });

  it("fills a restored view in the first observer callback before it paints", async () => {
    const pane = document.createElement("div");
    pane.style.cssText = "width: 360px; height: 400px; overflow-y: auto";
    document.body.append(pane);
    mounted.push(pane);
    const root = createRoot(pane);
    roots.push(root);
    flushSync(() => root.render(<ConversationList label="Chats" items={many(200)} firstViewHeight={400} onSelect={() => {}} />));
    const first = await new Promise<{ top: number; rows: ReturnType<typeof visibleRows> }>((resolve) => {
      const observer = new ResizeObserver(() => {
        observer.disconnect();
        resolve({ top: pane.scrollTop, rows: visibleRows(pane) });
      });
      observer.observe(pane);
      pane.scrollTop = 3000;
    });
    expect(first.top).toBeGreaterThan(0);
    expect(first.rows.length).toBeGreaterThan(0);
    const viewport = pane.getBoundingClientRect();
    expect(first.rows[0]!.slotTop).toBeLessThanOrEqual(viewport.top);
    expect(first.rows.at(-1)!.slotBottom).toBeGreaterThanOrEqual(viewport.bottom);
    await frames();
    expect(first.top).toBe(pane.scrollTop);
    expect(first.rows).toEqual(visibleRows(pane));
  });

  it("lays nothing out, and commits once, when a long list's rows land in place of others, and then measures them from the observer", async () => {
    const pane = document.createElement("div");
    pane.style.cssText = "width: 360px; height: 400px; overflow-y: auto";
    document.body.append(pane);
    mounted.push(pane);
    const root = createRoot(pane);
    roots.push(root);
    let commits = 0;
    const list = (items: ConversationListItem[]) => (
      <Profiler id="list" onRender={() => commits++}>
        <ConversationList label="Chats" items={items} onSelect={() => {}} />
      </Profiler>
    );
    // The cached page an app opens with, then the fresh one, with other conversations and longer previews.
    await act(async () => root.render(list(many(200))));
    await frames();
    await frames();
    const fresh = many(200, (index) => ({ id: `n${index}`, title: `n${index}`, preview: "A longer latest message, ".repeat(1 + (index % 3)) }));
    const reads = watchLayoutReads();
    commits = 0;
    flushSync(() => root.render(list(fresh)));
    const landing = reads.names();
    reads.stop();
    expect(landing).toEqual([]);
    expect(commits).toBe(1);
    // The rows that landed are measured once the page is laid out, and the first stays at the top of the list.
    const rows = () => [...pane.querySelectorAll<HTMLButtonElement>('[data-ouro-part="row"]')];
    await frames();
    await frames();
    expect(rows()[0]!.querySelector("[data-ouro-conversation-title]")!.textContent).toBe("n0");
    const ul = pane.querySelector('[data-ouro="conversation-list"] > ul')!;
    expect(Math.round(rows()[0]!.parentElement!.getBoundingClientRect().top - ul.getBoundingClientRect().top)).toBe(0);
    await scrollPane(pane, 3000);
    // The window follows the scroll as before (the first row stays, as the list's Tab stop).
    expect(rows().some((row) => row.querySelector("[data-ouro-conversation-title]")!.textContent === "n5")).toBe(false);
  });

  it("keeps a row's menu open where it opened while the row scrolls out of the window, and puts focus back on the row, drawn again", async () => {
    const view = await render(<ConversationList label="Chats" items={many(200, () => ({ menu: [{ label: "Pin", onClick: () => {} }] }))} onSelect={() => {}} />);
    const row = view.rows()[2]!;
    await act(async () => row.focus());
    await userEvent.keyboard("{Shift>}{F10}{/Shift}");
    const menu = page.getByRole("menu", { name: "c2" });
    await expect.element(menu).toBeVisible();
    const at = (menu.element() as HTMLElement).getBoundingClientRect().top;
    await scrollPane(view.pane, 4000);
    await frames();
    expect(row.isConnected).toBe(false);
    await expect.element(menu).toBeVisible();
    expect((menu.element() as HTMLElement).getBoundingClientRect().top).toBe(at);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => document.activeElement?.querySelector("[data-ouro-conversation-title]")?.textContent).toBe("c2");
    expect(inView(document.activeElement!, view.pane)).toBe(true);
  });

  it("forces no layout while a windowed list whose rows have menus mounts", async () => {
    const warm = document.createElement("div");
    document.body.append(warm);
    mounted.push(warm);
    const warmRoot = createRoot(warm);
    roots.push(warmRoot);
    await act(async () => warmRoot.render(<ConversationList label="Warm" items={many(2)} onSelect={() => {}} />));
    const pane = document.createElement("div");
    document.body.append(pane);
    mounted.push(pane);
    const root = createRoot(pane);
    roots.push(root);
    const reads = watchLayoutReads();
    flushSync(() => root.render(<ConversationList label="Chats" items={many(200, () => ({ menu: [{ label: "Pin", onClick: () => {} }] }))} onSelect={() => {}} />));
    const mount = reads.names();
    reads.stop();
    expect(mount).toEqual([]);
  });

  it("forces no style or layout while a list with many sections mounts", async () => {
    const warm = document.createElement("div");
    document.body.append(warm);
    mounted.push(warm);
    const warmRoot = createRoot(warm);
    roots.push(warmRoot);
    await act(async () => warmRoot.render(<ConversationList label="Warm" items={many(2)} onSelect={() => {}} />));
    const pane = document.createElement("div");
    document.body.append(pane);
    mounted.push(pane);
    const root = createRoot(pane);
    roots.push(root);
    const sections = Array.from({ length: 12 }, (_, index) => ({ id: `s${index}`, title: `Section ${index}` }));
    const items = many(60).map((item, index) => ({ ...item, section: `s${index % 12}` }));
    const reads = watchLayoutReads();
    flushSync(() => root.render(<ConversationList label="Sectioned" sections={sections} items={items} onSelect={() => {}} />));
    const mount = reads.names();
    reads.stop();
    expect(mount).toEqual([]);
  });

  it("lays nothing out in the commit that switches the open conversation, to one in view or out of it", async () => {
    const list = (id: string) => <ConversationList label="Conversations" items={many(200)} selectedId={id} onSelect={() => {}} />;
    const view = await render(list("c1"));
    await frames();
    for (const id of ["c2", "c3", "c150"]) {
      const reads = watchLayoutReads();
      flushSync(() => view.root.render(list(id)));
      reads.stop();
      expect(reads.names()).toEqual([]);
      await frames();
    }
    await expect.poll(() => view.pane.querySelector('[aria-current="true"], [aria-selected="true"]') !== null).toBe(true);
    // The reveal the switch needs comes in a frame after the commit.
    await expect
      .poll(() => {
        const row = view.pane.querySelector('[aria-current="true"], [aria-selected="true"]')!.getBoundingClientRect();
        const box = view.pane.getBoundingClientRect();
        return row.bottom > box.top && row.top < box.bottom;
      })
      .toBe(true);
  });

  it("draws nothing for a closed section out of the window, even when it holds the open conversation", async () => {
    // The open conversation's row is kept drawn wherever it is, but a closed section shows none of its rows, so with its
    // header outside the window the section draws nothing at all, not an empty item.
    const sections: ConversationListSection[] = [{ id: "late", title: "Late", defaultOpen: false }];
    const items = many(300, (index) => (index === 299 ? { section: "late" } : {}));
    const view = await render(<ConversationList label="Chats" items={items} sections={sections} selectedId="c299" onSelect={() => {}} />);
    expect(view.rows().length).toBeGreaterThan(0);
    expect(view.pane.querySelector('[data-ouro-conversation-section="late"]')).toBeNull();
  });

  it("never shows a list with no items for an open section whose rows are all outside the window", async () => {
    const sections: ConversationListSection[] = [{ id: "a", title: "First" }];
    const view = await render(<ConversationList label="Chats" items={many(300, () => ({ section: "a" }))} sections={sections} onSelect={() => {}} />);
    await scrollPane(view.pane, 6000);
    await scrollPane(view.pane, 6000);
    const header = view.pane.querySelector<HTMLButtonElement>('[data-ouro-part="section"]')!;
    const lists = [...view.pane.querySelectorAll('[role="list"], ul')].filter((list) => list.querySelectorAll(":scope > li").length === 0);
    expect(lists).toEqual([]);
    expect(document.getElementById(header.getAttribute("aria-controls")!)).not.toBeNull();
    for (const row of view.pane.querySelectorAll("li[aria-posinset]")) expect(row.getAttribute("aria-setsize")).not.toBeNull();
  });

  it("lays nothing out when it renders again with the same rows, and measures a row that changes size once the page is laid out", async () => {
    const list = (count: number) => <ConversationList label="Conversations" items={many(200, (index) => (index === 0 ? { unread: count % 2 === 0 } : {}))} onSelect={() => {}} />;
    const view = await render(list(0));
    const frames = () => act(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await frames();
    for (let count = 1; count <= 5; count++) {
      const reads = watchLayoutReads();
      await view.rerender(list(count));
      reads.stop();
      expect(reads.names()).toEqual([]);
    }
    const second = () => view.rows()[1]!.parentElement!.getBoundingClientRect().top;
    const before = second();
    await view.rerender(<ConversationList label="Conversations" items={many(200, (index) => (index === 0 ? { context: "Replied in a thread" } : {}))} onSelect={() => {}} />);
    await frames();
    expect(second()).toBeGreaterThan(before);
  });

  it("reads no style to find the boxes around it again when an Activity hides it and shows it again, and still follows a scroll", async () => {
    const list = (mode: "visible" | "hidden") => <Activity mode={mode}><ConversationList label="Conversations" items={many(200)} onSelect={() => {}} /></Activity>;
    const view = await render(list("visible"));
    await frames();
    const styles = vi.spyOn(window, "getComputedStyle");
    await view.rerender(list("hidden"));
    await view.rerender(list("visible"));
    await frames();
    const around = styles.mock.calls.filter(([element]) => element.contains(view.list()));
    styles.mockRestore();
    expect(around).toEqual([]);
    await scrollPane(view.pane, 3000);
    // The window moved with the scroll: rows far down the list render, in view (the first row stays, as the Tab stop).
    await expect.poll(() => view.rows().some((row) => Number(titleOf(row)!.slice(1)) > 30 && inView(row, view.pane))).toBe(true);
  });

  it("reads the visual viewport's height once, and again only after the viewport resizes, however often the list renders", async () => {
    const list = (selectedId: string) => <ConversationList label="Conversations" items={many(200)} selectedId={selectedId} onSelect={() => {}} />;
    const view = await render(list("c0"));
    const viewport = window.visualViewport!;
    // A resize drops the height kept from before, so the next render reads it once.
    await act(async () => viewport.dispatchEvent(new Event("resize")));
    const reads = vi.spyOn(VisualViewport.prototype, "height", "get");
    await view.rerender(list("c1"));
    expect(reads).toHaveBeenCalledTimes(1);
    for (const selectedId of ["c2", "c3", "c4"]) await view.rerender(list(selectedId));
    expect(reads).toHaveBeenCalledTimes(1);
    await act(async () => viewport.dispatchEvent(new Event("resize")));
    await view.rerender(list("c5"));
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it("observes each row's slot once, so a selection change re-measures none of them", async () => {
    const list = (selectedId: string) => <ConversationList label="Conversations" items={many(200)} selectedId={selectedId} onSelect={() => {}} />;
    const view = await render(list("c0"));
    const observed = vi.spyOn(ResizeObserver.prototype, "observe");
    for (const selectedId of ["c1", "c2", "c3"]) await view.rerender(list(selectedId));
    await frames();
    expect(observed.mock.calls.filter(([target]) => view.pane.contains(target as Element) && target !== view.pane)).toEqual([]);
    observed.mockRestore();
  });

  it("lets a scrolled observer yield its row update to the next frame, so no commit runs inside a resize delivery", async () => {
    let commits = 0;
    const view = await render(<Profiler id="list" onRender={() => commits++}><ConversationList label="Conversations" items={many(200)} onSelect={() => {}} /></Profiler>);
    await scrollPane(view.pane, 3000);
    await frames();
    const slot = view.rows()[0]!.parentElement!;
    const before = commits;
    slot.style.minHeight = `${slot.getBoundingClientRect().height + 40}px`;
    const inDelivery = await new Promise<number>((resolve) => {
      // Made after the list's own observer, it reports after it in the same delivery.
      const after = new ResizeObserver(() => {
        after.disconnect();
        resolve(commits);
      });
      after.observe(slot);
    });
    expect(inDelivery).toBe(before);
    await expect.poll(() => commits).toBeGreaterThan(before);
  });

  it("cancels a row update waiting for a frame when it unmounts, and when another resize takes its place", async () => {
    const view = await render(<ConversationList label="Conversations" items={many(200)} onSelect={() => {}} />);
    await scrollPane(view.pane, 3000);
    await frames();
    const request = vi.spyOn(window, "requestAnimationFrame");
    const cancel = vi.spyOn(window, "cancelAnimationFrame");
    const slot = view.rows()[0]!.parentElement!;
    const delivered = () =>
      new Promise<void>((resolve) => {
        const after = new ResizeObserver(() => {
          after.disconnect();
          resolve();
        });
        after.observe(slot);
      });
    slot.style.minHeight = `${slot.getBoundingClientRect().height + 40}px`;
    await delivered();
    const first = request.mock.results.at(-1)!.value;
    slot.style.minHeight = `${slot.getBoundingClientRect().height + 40}px`;
    await delivered();
    expect(cancel.mock.calls.map(([id]) => id)).toContain(first);
    const second = request.mock.results.at(-1)!.value;
    await act(async () => view.root.unmount());
    expect(cancel.mock.calls.map(([id]) => id)).toContain(second);
  });

  it("observes the slot of each row it renders, and places the rows below one that is resized outside a render", async () => {
    const observed = vi.spyOn(ResizeObserver.prototype, "observe");
    const view = await render(<ConversationList label="Conversations" items={many(200)} onSelect={() => {}} />);
    const frames = () => act(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await frames();
    const targets = observed.mock.calls.map(([target]) => target);
    observed.mockRestore();
    const slots = view.rows().map((row) => row.parentElement!);
    expect(slots.length).toBeGreaterThan(0);
    for (const slot of slots) expect(targets.filter((target) => target === slot)).toHaveLength(1);
    const second = () => slots[1]!.getBoundingClientRect().top;
    const before = second();
    slots[0]!.style.minHeight = `${slots[0]!.getBoundingClientRect().height + 40}px`;
    await frames();
    expect(second()).toBeGreaterThan(before);
  });

  it("renders only the rows near the view of a long list, in a list as tall as all of them", async () => {
    const { list, rows, ids, pane } = await render(<ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />);
    await scrollPane(pane, 0);
    expectBand(pane, []);
    expect(rows().length).toBeLessThan(30);
    expect(ids().slice(0, 3)).toEqual(["c0", "c1", "c2"]);
    // The first row starts at the list's top, and each row is as tall as the first, with the gap a short list puts between rows.
    expect(rows()[0]!.getBoundingClientRect().top).toBe(list().getBoundingClientRect().top);
    const step = rows()[1]!.getBoundingClientRect().top - rows()[0]!.getBoundingClientRect().top;
    expect(list().getBoundingClientRect().height).toBeCloseTo(step * 499 + rows()[0]!.offsetHeight, 0);
    // Screen readers hear where a row is in the whole list.
    expect(rows().map((row) => row.parentElement!.getAttribute("aria-posinset")).slice(0, 2)).toEqual(["1", "2"]);
    expect(rows()[0]!.parentElement!.getAttribute("aria-setsize")).toBe("500");
    // The list holds rows only.
    expect([...list().childNodes].every((node) => node.nodeName === "LI")).toBe(true);
  });

  it("keeps a list of 20 conversations whole, as a short list always was", async () => {
    const { rows, list, rerender, pane } = await render(<ConversationList label="Conversations" items={many(20)} onSelect={() => {}} />);
    await expect.poll(() => rows().length).toBe(20);
    expect(rows()[0]!.parentElement!.hasAttribute("aria-setsize")).toBe(false);
    expect(list().style.height).toBe("");
    await rerender(<ConversationList label="Conversations" items={many(21)} onSelect={() => {}} />);
    expect(list().style.height).not.toBe("");
    // Grown long, the list follows its pane's scroll.
    await rerender(<ConversationList label="Conversations" items={many(200)} onSelect={() => {}} />);
    await scrollPane(pane, 5000);
    expectBand(pane, ["c0"]);
  });

  it("draws the rows in view at once after a jump, and the overscan a few rows a frame after it", async () => {
    const { pane } = await render(<ConversationList label="Conversations" items={many(200)} onSelect={() => {}} />);
    const list = pane.querySelector<HTMLElement>('[data-ouro="conversation-list"] > ul')!;
    // Each batch of DOM changes is one commit: what it adds in the view, and outside it.
    const commits: { inView: number; outside: number }[] = [];
    const observer = new MutationObserver((records) => {
      const added = records
        .flatMap((record) => [...record.addedNodes])
        .filter((node): node is HTMLElement => node instanceof HTMLElement)
        .flatMap((node) => (node.matches('[data-ouro-part="row"]') ? [node] : [...node.querySelectorAll<HTMLElement>('[data-ouro-part="row"]')]));
      if (added.length === 0) return;
      const view = pane.getBoundingClientRect();
      const reaches = (row: HTMLElement) => {
        const box = row.getBoundingClientRect();
        return box.bottom > Math.max(view.top, 0) && box.top < Math.min(view.bottom, innerHeight);
      };
      commits.push({ inView: added.filter(reaches).length, outside: added.filter((row) => !reaches(row)).length });
    });
    observer.observe(list, { childList: true, subtree: true });
    await scrollPaneAtOnce(pane, 5000);
    await expect.poll(() => (bandHolds(pane) ? "filled" : "filling")).toBe("filled");
    observer.disconnect();
    expect(commits[0]!.inView).toBeGreaterThan(0);
    expect(Math.max(...commits.map((commit) => commit.outside))).toBeLessThanOrEqual(4);
    expect(commits.filter((commit) => commit.outside > 0).length).toBeGreaterThan(1);
    expectBand(pane, ["c0"]);
  });

  it("keeps each overscan commit to four rows when two animation frames fire before React commits the first", async () => {
    const { pane } = await render(<ConversationList label="Conversations" items={many(200)} onSelect={() => {}} />);
    const list = pane.querySelector<HTMLElement>('[data-ouro="conversation-list"] > ul')!;
    const commits: { inView: number; outside: number }[] = [];
    const observer = new MutationObserver((records) => {
      const added = records
        .flatMap((record) => [...record.addedNodes])
        .filter((node): node is HTMLElement => node instanceof HTMLElement)
        .flatMap((node) => (node.matches('[data-ouro-part="row"]') ? [node] : [...node.querySelectorAll<HTMLElement>('[data-ouro-part="row"]')]));
      if (added.length === 0) return;
      const view = pane.getBoundingClientRect();
      const reaches = (row: HTMLElement) => {
        const box = row.getBoundingClientRect();
        return box.bottom > Math.max(view.top, 0) && box.top < Math.min(view.bottom, innerHeight);
      };
      commits.push({ inView: added.filter(reaches).length, outside: added.filter((row) => !reaches(row)).length });
    });
    observer.observe(list, { childList: true, subtree: true });
    const queued = new Map<number, FrameRequestCallback>();
    let nextId = 0;
    const realRaf = window.requestAnimationFrame;
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      const id = ++nextId;
      queued.set(id, cb);
      return id;
    });
    const cancelSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
      queued.delete(id);
    });
    const take = () => {
      const entry = queued.entries().next();
      if (entry.done) return undefined;
      queued.delete(entry.value[0]);
      return entry.value[1];
    };
    try {
      pane.scrollTop = 5000;
      pane.dispatchEvent(new Event("scroll"));
      const first = take();
      expect(first).toBeTypeOf("function");
      first!(16);
      const second = take();
      expect(second).toBeTypeOf("function");
      second!(32);
    } finally {
      rafSpy.mockRestore();
      cancelSpy.mockRestore();
      for (const cb of queued.values()) realRaf.call(window, cb);
    }
    await expect.poll(() => (bandHolds(pane) ? "filled" : "filling")).toBe("filled");
    observer.disconnect();
    expect(Math.max(...commits.map((commit) => commit.outside))).toBeLessThanOrEqual(4);
    expectBand(pane, ["c0"]);
  });

  it("follows the scrolling pane, not a clipping box between it and the list", async () => {
    const { pane, ids } = await render(
      <div style={{ overflow: "hidden" }}>
        <ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />
      </div>,
    );
    await scrollPane(pane, 5000);
    expect(ids()).not.toContain("c1");
  });

  it("follows the nearest scrolling box when the pane around it scrolls too", async () => {
    const { pane, ids } = await render(
      <div data-inner style={{ height: 300, overflowY: "auto" }}>
        <ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />
      </div>,
      800,
    );
    await scrollPane(pane.querySelector<HTMLElement>("[data-inner]")!, 5000);
    expect(ids()).not.toContain("c1");
  });

  it("renders the rows a scroll reaches, in order, and drops the rows it leaves", async () => {
    const { pane, ids, rows } = await render(<ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />);
    const step = rows()[1]!.getBoundingClientRect().top - rows()[0]!.getBoundingClientRect().top;
    await scrollPane(pane, step * 250);
    const now = ids();
    // The first row stays, as the list's Tab stop; the rows near the view follow it.
    expect(now[0]).toBe("c0");
    expect(now).toContain("c250");
    expectBand(pane, ["c0"]);
    // The rows sit where they would in the whole list.
    const row = rows().find((element) => titleOf(element) === "c250")!;
    expect(row.getBoundingClientRect().top - pane.getBoundingClientRect().top).toBeCloseTo(0, -1);
    // Scrolling the page, or a box beside the list, leaves the rows as they were.
    await act(async () => document.dispatchEvent(new Event("scroll")));
    await act(async () => document.body.dispatchEvent(new Event("scroll")));
    expect(ids()).toEqual(now);
  });

  it("renders exactly the rows the view and 320 pixels past each edge reach, a few pixels of scroll at a time", async () => {
    const { pane } = await render(<ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />);
    // Steps of 7 pixels land a row's edge exactly on the view's widened top (at 434) and bottom (at 322).
    for (let top = 0; top <= 700; top += 7) {
      await scrollPane(pane, top);
      expectBand(pane, ["c0"]);
    }
  });

  it("does not limit the rows to a box around the list that does not clip it", async () => {
    const { pane } = await render(
      <div style={{ height: 40 }}>
        <ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />
      </div>,
    );
    await scrollPane(pane, 0);
    expectBand(pane, []);
  });

  it("renders the first screenful in server HTML and hydrates without a warning", async () => {
    const node = <ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />;
    const host = document.createElement("div");
    host.style.cssText = "width: 360px; height: 400px; overflow-y: auto";
    host.innerHTML = renderToString(node);
    document.body.append(host);
    mounted.push(host);
    // As many rows as the first 1000 pixels hold at a comfortable row's 64 pixels, before anything is measured.
    expect(host.querySelectorAll('[data-ouro-part="row"]')).toHaveLength(16);
    const error = vi.spyOn(console, "error");
    const recoverable = vi.fn();
    await act(async () => {
      roots.push(hydrateRoot(host, node, { onRecoverableError: recoverable }));
    });
    expect(recoverable).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    await frames();
    await scrollPane(host, 0);
    expectBand(host, []);
  });

  it("moves focus to the last row with End and back with Home, rendering and showing the row it reaches", async () => {
    const { pane, rows } = await render(<ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />);
    await act(async () => rows()[0]!.focus());
    await userEvent.keyboard("{End}");
    expect(titleOf(document.activeElement)).toBe("c499");
    expect(inView(document.activeElement!, pane)).toBe(true);
    expect((document.activeElement as HTMLButtonElement).tabIndex).toBe(0);
    await userEvent.keyboard("{ArrowUp}");
    expect(titleOf(document.activeElement)).toBe("c498");
    await userEvent.keyboard("{Home}");
    expect(titleOf(document.activeElement)).toBe("c0");
    expect(pane.scrollTop).toBe(0);
  });

  it("lets the row End reached go once focus leaves the list and the view returns to the top (#2042)", async () => {
    const { pane, rows } = await render(<ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />);
    await act(async () => rows()[0]!.focus());
    await userEvent.keyboard("{End}");
    expect(titleOf(document.activeElement)).toBe("c499");
    // Focus leaves the list, so no row is kept for it, and the view goes back to the top.
    await act(async () => (document.activeElement as HTMLElement).blur());
    await scrollPane(pane, 0);
    await expect.poll(() => { try { expectBand(pane, []); return "ok"; } catch (error) { return (error as Error).message; } }).toBe("ok");
  });

  it("walks down past the rows first rendered with the Down arrow, scrolling only as far as the row with focus needs", async () => {
    const { pane, rows } = await render(<ConversationList label="Conversations" items={many(80)} onSelect={() => {}} />, 200);
    await act(async () => rows()[0]!.focus());
    for (let index = 1; index <= 30; index++) {
      await userEvent.keyboard("{ArrowDown}");
      expect(titleOf(document.activeElement)).toBe(`c${index}`);
      const box = document.activeElement!.getBoundingClientRect();
      // A row already in view leaves the pane where it was; one below it comes up to the pane's bottom edge.
      if (index < 3) expect(pane.scrollTop).toBe(0);
      else expect(Math.abs(box.bottom - pane.getBoundingClientRect().bottom)).toBeLessThan(1);
    }
    // The pane's scroll events land after the last key, and the window follows them.
    // The poll returns the failing band check's message, so a timeout's diff names which check the window never met.
    await expect.poll(() => { try { expectBand(pane, ["c0"]); return "ok"; } catch (error) { return (error as Error).message; } }).toBe("ok");
  });

  it("scrolls no further back to a row the keyboard reached before it rendered once the next key moves focus on", async () => {
    const { pane, rows } = await render(<ConversationList label="Conversations" items={many(80)} onSelect={() => {}} />, 200);
    const last = rows().at(-1)!;
    const reached = `c${Number(titleOf(last)!.slice(1)) + 1}`;
    await act(async () => last.focus());
    // Two keys with no frame between them, as a key held down or a fast runner sends them: the second moves focus on
    // before a quiet frame lets go of the first's reach.
    const down = () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    await act(async () => down());
    expect(titleOf(document.activeElement)).toBe(reached);
    await act(async () => {
      down();
      pane.scrollTop = 2000;
      pane.dispatchEvent(new Event("scroll"));
    });
    await frames();
    expect(pane.scrollTop).toBe(2000);
  });

  it("moves on from a row with focus that the pane scrolled away from, showing the next row at the nearest edge", async () => {
    const { pane, rows } = await render(<ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />);
    // The row is in view. Without preventScroll, WebKit's scroll to it runs on a timer and could bring it back after the scroll below.
    await act(async () => rows()[5]!.focus({ preventScroll: true }));
    await scrollPane(pane, 15000);
    expect(titleOf(document.activeElement)).toBe("c5");
    await userEvent.keyboard("{ArrowDown}");
    expect(titleOf(document.activeElement)).toBe("c6");
    expect(Math.abs(document.activeElement!.getBoundingClientRect().top - pane.getBoundingClientRect().top)).toBeLessThan(1);
  });

  it("scrolls a short list to the row the keyboard reaches as the browser scrolls to anything that takes focus", async () => {
    const { pane, rows } = await render(<ConversationList label="Conversations" items={many(12)} onSelect={() => {}} />, 120);
    // WebKit scrolls to an element that takes focus on a timer, which can fire after the key press or focus() returns.
    const shown = () => inView(document.activeElement!, pane);
    await act(async () => rows()[0]!.focus());
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");
    await expect.poll(shown).toBe(true);
    const before = pane.scrollTop;
    await userEvent.keyboard("{ArrowDown}");
    expect(titleOf(document.activeElement)).toBe("c4");
    await expect.poll(shown).toBe(true);
    const after = pane.scrollTop;
    expect(after).toBeGreaterThan(before);
    // The same move made by the browser alone: focus from the row before, with the pane where it was.
    await act(async () => rows()[3]!.focus({ preventScroll: true }));
    await scrollPane(pane, before);
    await act(async () => rows()[4]!.focus());
    await expect.poll(() => pane.scrollTop).toBe(after);
  });

  it("is one Tab stop on the open conversation, however far down it is", async () => {
    const { pane } = await render(
      <>
        <button type="button">Before</button>
        <ConversationList label="Conversations" items={many(500)} selectedId="c400" onSelect={() => {}} />
      </>,
    );
    await scrollPane(pane, 0);
    await act(async () => pane.querySelector("button")!.focus());
    await pressTab();
    expect(titleOf(document.activeElement)).toBe("c400");
    // The browser's own scroll to the row Tab reached, which WebKit runs on a timer.
    await expect.poll(() => inView(document.activeElement!, pane)).toBe(true);
  });

  it("renders the open conversation far down the list and scrolls it into view, and again when another opens", async () => {
    const { pane, rerender, ids } = await render(<ConversationList label="Conversations" items={many(500)} selectedId="c420" onSelect={() => {}} />);
    const current = () => pane.querySelector('[aria-current="true"]');
    expect(titleOf(current())).toBe("c420");
    expect(inView(current()!, pane)).toBe(true);
    expect(ids()).not.toContain("c1");
    await rerender(<ConversationList label="Conversations" items={many(500)} selectedId="c10" onSelect={() => {}} />);
    expect(titleOf(current())).toBe("c10");
    expect(inView(current()!, pane)).toBe(true);
  });

  it("retains the viewport for automatic selection without losing the current row or subsequent explicit reveal", async () => {
    const { pane, rerender } = await render(<ConversationList label="Conversations" items={many(500)} selectedId="c420" revealSelection={false} onSelect={() => {}} />);
    const current = () => pane.querySelector('[aria-current="true"]');
    expect(titleOf(current())).toBe("c420");
    expect(pane.scrollTop).toBe(0);
    await rerender(<ConversationList label="Conversations" items={many(500)} selectedId="c430" revealSelection={false} onSelect={() => {}} />);
    expect(titleOf(current())).toBe("c430");
    expect(pane.scrollTop).toBe(0);
    await act(async () => (current() as HTMLElement).focus({ preventScroll: true }));
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => inView(document.activeElement!, pane)).toBe(true);
    await rerender(<ConversationList label="Conversations" items={many(500)} selectedId="c440" onSelect={() => {}} />);
    expect(inView(current()!, pane)).toBe(true);
  });

  it("brings the open conversation to the middle of the view when it opens out of view, and leaves one that opens in view where it is", async () => {
    const { pane, rerender } = await render(<ConversationList label="Conversations" items={many(500)} selectedId="c420" onSelect={() => {}} />);
    const middle = () => {
      const row = pane.querySelector('[aria-current="true"]')!.getBoundingClientRect();
      const view = pane.getBoundingClientRect();
      return Math.abs((row.top + row.bottom) / 2 - (view.top + view.bottom) / 2);
    };
    expect(middle()).toBeLessThan(1);
    const scrolled = pane.scrollTop;
    await rerender(<ConversationList label="Conversations" items={many(500)} selectedId="c422" onSelect={() => {}} />);
    expect(pane.scrollTop).toBe(scrolled);
    await rerender(<ConversationList label="Conversations" items={many(500)} selectedId="c10" onSelect={() => {}} />);
    expect(middle()).toBeLessThan(1);
  });

  it("reads no row heights in a scroll's own event, which only moves the window", async () => {
    const { pane } = await render(<ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />);
    pane.scrollTop = 120;
    await frames();
    const reads = watchLayoutReads();
    pane.dispatchEvent(new Event("scroll"));
    reads.stop();
    expect(reads.reads.filter((read) => read.name === "offsetHeight")).toEqual([]);
  });

  it("measures no rows when the open conversation switches to one in view, or to one not rendered", async () => {
    const { pane, rerender } = await render(<ConversationList label="Conversations" items={many(500)} selectedId="c1" onSelect={() => {}} />);
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight")!;
    let reads = 0;
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get() {
        reads++;
        return descriptor.get!.call(this);
      },
    });
    try {
      await rerender(<ConversationList label="Conversations" items={many(500)} selectedId="c3" onSelect={() => {}} />);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      expect(reads).toBe(0);
      expect(pane.scrollTop).toBe(0);
      await rerender(<ConversationList label="Conversations" items={many(500)} selectedId="c400" onSelect={() => {}} />);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      expect(reads).toBeGreaterThan(0);
    } finally {
      Object.defineProperty(HTMLElement.prototype, "offsetHeight", descriptor);
    }
  });

  it("brings a rendered conversation that opens below the view to the middle of it", async () => {
    const { pane, rows, rerender } = await render(<ConversationList label="Conversations" items={many(500)} selectedId="c1" onSelect={() => {}} />);
    const box = (id: string) => rows().find((row) => titleOf(row) === id)!.getBoundingClientRect();
    pane.style.height = `${box("c3").bottom - pane.getBoundingClientRect().top}px`;
    await rerender(<ConversationList label="Conversations" items={many(500)} selectedId="c3" onSelect={() => {}} />);
    expect(pane.scrollTop).toBe(0);
    expect(rows().some((row) => titleOf(row) === "c8")).toBe(true);
    await rerender(<ConversationList label="Conversations" items={many(500)} selectedId="c8" onSelect={() => {}} />);
    await expect
      .poll(() => {
        const row = pane.querySelector('[aria-current="true"]')!.getBoundingClientRect();
        const view = pane.getBoundingClientRect();
        return Math.abs((row.top + row.bottom) / 2 - (view.top + view.bottom) / 2);
      })
      .toBeLessThan(1);
  });

  it("leaves the view where it is when a list grows long, or long again after another conversation opened", async () => {
    const { pane, rerender, list } = await render(<ConversationList label="Conversations" items={many(20)} selectedId="c15" onSelect={() => {}} />);
    expect(pane.scrollTop).toBe(0);
    await rerender(<ConversationList label="Conversations" items={many(21)} selectedId="c15" onSelect={() => {}} />);
    expect(list().style.height).not.toBe("");
    expect(pane.scrollTop).toBe(0);
    await rerender(<ConversationList label="Conversations" items={many(20)} selectedId="c18" onSelect={() => {}} />);
    await rerender(<ConversationList label="Conversations" items={many(21)} selectedId="c18" onSelect={() => {}} />);
    expect(pane.scrollTop).toBe(0);
  });

  it("counts a row whose edge meets the view's edge as in view when it opens", async () => {
    const { pane, rows, list, rerender } = await render(<ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />);
    const box = (id: string) => rows().find((row) => titleOf(row) === id)!.getBoundingClientRect();
    // A row in view near the bottom stays where it is.
    await rerender(<ConversationList label="Conversations" items={many(500)} selectedId="c5" onSelect={() => {}} />);
    expect(pane.scrollTop).toBe(0);
    // The pane ends exactly at a row's bottom edge, and then starts exactly at another row's top edge.
    pane.style.height = `${box("c6").bottom - pane.getBoundingClientRect().top}px`;
    await rerender(<ConversationList label="Conversations" items={many(500)} selectedId="c6" onSelect={() => {}} />);
    expect(pane.scrollTop).toBe(0);
    const top = box("c10").top - list().getBoundingClientRect().top;
    await scrollPane(pane, top);
    await rerender(<ConversationList label="Conversations" items={many(500)} selectedId="c10" onSelect={() => {}} />);
    expect(pane.scrollTop).toBe(top);
  });

  it("shows the row with focus at once when Home or End leaves focus where it is, and lets the pane scroll away after", async () => {
    const { pane, rows } = await render(<ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />);
    // In view already; preventScroll leaves no scroll to it on WebKit's timer to undo the scroll below.
    await act(async () => rows()[0]!.focus({ preventScroll: true }));
    await scrollPane(pane, 3000);
    await userEvent.keyboard("{Home}");
    expect(titleOf(document.activeElement)).toBe("c0");
    expect(pane.scrollTop).toBe(0);
    await scrollPane(pane, 3000);
    await act(async () => pane.dispatchEvent(new Event("scroll")));
    expect(pane.scrollTop).toBe(3000);
    await userEvent.keyboard("{End}");
    expect(titleOf(document.activeElement)).toBe("c499");
    await scrollPane(pane, 3000);
    await userEvent.keyboard("{End}");
    expect(inView(document.activeElement!, pane)).toBe(true);
    await scrollPane(pane, 3000);
    await act(async () => pane.dispatchEvent(new Event("scroll")));
    expect(pane.scrollTop).toBe(3000);
  });

  it("keeps the row with focus, and the Tab stop on it, when the window loses focus", async () => {
    const { pane, rows } = await render(<ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />);
    const row = rows()[5]!;
    // In view already; preventScroll leaves no scroll to it on WebKit's timer to undo the scroll below.
    await act(async () => row.focus({ preventScroll: true }));
    // The window losing focus blurs the row while it stays the page's focused element.
    await act(async () => row.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    await scrollPane(pane, 15000);
    expect(row.isConnected).toBe(true);
    expect(document.activeElement).toBe(row);
    expect(row.tabIndex).toBe(0);
  });

  it("keeps the open conversation in view while the rows measured first move the estimate for the rows above it", async () => {
    const items = many(500, (index) => (index < 30 ? { subtitle: "A second line", context: "Mentioned you in a channel" } : {}));
    const { pane } = await render(<ConversationList label="Conversations" items={items} selectedId="c430" onSelect={() => {}} />);
    expect(inView(pane.querySelector('[aria-current="true"]')!, pane)).toBe(true);
  });

  it("lets the pane scroll away from the open conversation once it has shown", async () => {
    const { pane } = await render(<ConversationList label="Conversations" items={many(500)} selectedId="c250" onSelect={() => {}} />);
    expect(pane.scrollTop).toBeGreaterThan(0);
    await scrollPane(pane, 0);
    await act(async () => pane.dispatchEvent(new Event("scroll")));
    expect(pane.scrollTop).toBe(0);
  });

  it("keeps the rows in view in place while rows above them are measured", async () => {
    // The rows seen first are short and the rest taller (a subtitle adds a line), so each tall row measured moves the
    // estimate for the rows above it that are not measured yet.
    const items = many(500, (index) => (index < 30 ? {} : { subtitle: "A second line" }));
    const { pane, rows } = await render(<ConversationList label="Conversations" items={items} onSelect={() => {}} />);
    await scrollPane(pane, 15000);
    const where = () => {
      const row = rows().find((element) => element.getBoundingClientRect().bottom > pane.getBoundingClientRect().top + 1)!;
      return { id: titleOf(row), top: row.getBoundingClientRect().top - pane.getBoundingClientRect().top };
    };
    const before = where();
    const scrolled = pane.scrollTop;
    await scrollPane(pane, scrolled - 500);
    // The list scrolled on by what the rows above grew, so the rows in view did not move.
    expect(pane.scrollTop).toBeGreaterThan(scrolled - 500);
    const row = rows().find((element) => titleOf(element) === before.id)!;
    // Within a pixel: WebKit scrolls to whole pixels.
    expect(Math.abs(row.getBoundingClientRect().top - pane.getBoundingClientRect().top - (before.top + 500))).toBeLessThan(1);
    // Every row rendered after the Tab stop is where its measured neighbours put it: no gap and no overlap.
    const boxes = rows()
      .slice(1)
      .map((element) => element.parentElement!.getBoundingClientRect());
    boxes.slice(1).forEach((box, index) => expect(box.top).toBeCloseTo(boxes[index]!.bottom, 0));
  });

  it("leaves the rows in view where they show when a row leaves or joins above the view, and shows a row joining at the top", async () => {
    const items = many(500);
    const { pane, rows, rerender } = await render(<ConversationList label="Conversations" items={items} onSelect={() => {}} />);
    await scrollPane(pane, 15000);
    const first = () => rows().find((element) => element.getBoundingClientRect().top >= pane.getBoundingClientRect().top - 0.5)!;
    const id = titleOf(first());
    const top = () => rows().find((element) => titleOf(element) === id)!.getBoundingClientRect().top - pane.getBoundingClientRect().top;
    // Within a pixel each time: WebKit scrolls to whole pixels.
    let before = top();
    await rerender(<ConversationList label="Conversations" items={items.filter((item) => item.id !== "c3")} onSelect={() => {}} />);
    expect(Math.abs(top() - before)).toBeLessThan(1);
    before = top();
    await rerender(<ConversationList label="Conversations" items={[...items.slice(0, 3), { ...items[0]!, id: "new", title: "new" }, ...items.slice(3)]} onSelect={() => {}} />);
    expect(Math.abs(top() - before)).toBeLessThan(1);
    // A list at its top shows the row that joins above its first row.
    await scrollPane(pane, 0);
    await rerender(<ConversationList label="Conversations" items={[{ ...items[0]!, id: "newer", title: "newer" }, ...items]} onSelect={() => {}} />);
    expect(pane.scrollTop).toBe(0);
    expect(titleOf(rows()[0]!)).toBe("newer");
  });

  it("holds the rows in view to the pixel when a section and its row join above them, with rows of mixed heights not yet measured", async () => {
    // Rows of two heights give the estimate for a slot not measured yet a fraction; a whole-pixel estimate keeps the scroll that holds the view exact.
    const items = many(500, (index) => ({ section: "old", ...(index % 7 === 0 ? { subtitle: "A second line" } : {}) }));
    const sections = (titles: string[]) => titles.map((id) => ({ id, title: id }));
    const list = (rows: ConversationListItem[], titles: string[]) => <ConversationList label="Conversations" items={rows} sections={sections(titles)} onSelect={() => {}} />;
    const { pane, rows, rerender } = await render(list(items, ["old"]));
    await scrollPane(pane, 15000);
    const first = () => rows().find((element) => element.getBoundingClientRect().top >= pane.getBoundingClientRect().top - 0.5)!;
    const id = titleOf(first());
    const top = () => rows().find((element) => titleOf(element) === id)!.getBoundingClientRect().top - pane.getBoundingClientRect().top;
    const before = top();
    await rerender(list([{ ...items[0]!, id: "new", title: "new", section: "new" }, ...items], ["new", "old"]));
    expect(Math.abs(top() - before)).toBeLessThan(0.25);
  });

  it("holds the first row in view where it shows when the row before it leaves, and when that row itself moves to the top", async () => {
    const nameOf = (element: Element) => titleOf(element)!;
    const items = many(500);
    const { pane, rows, rerender } = await render(<ConversationList label="Conversations" items={items} onSelect={() => {}} />);
    await scrollPane(pane, 15000);
    const paneTop = () => pane.getBoundingClientRect().top;
    const first = () => rows().find((element) => element.getBoundingClientRect().bottom > paneTop() + 1)!;
    const place = (id: string) => rows().find((element) => nameOf(element) === id)!.getBoundingClientRect().top - paneTop();
    const id = nameOf(first());
    const at = items.findIndex((item) => item.title === id);
    // The row before the first row in view leaves: that row keeps the row after it, so it keeps its place.
    let before = place(id);
    await rerender(<ConversationList label="Conversations" items={items.filter((_, index) => index !== at - 1)} onSelect={() => {}} />);
    expect(Math.abs(place(id) - before)).toBeLessThan(1);
    // The first row in view moves to the top of the list: neither neighbour is the one it had, so the row after it keeps its place instead.
    const next = nameOf(rows().find((element) => nameOf(element) === id)!.nextElementSibling ?? rows()[rows().findIndex((element) => nameOf(element) === id) + 1]!);
    before = place(next);
    const rest = items.filter((_, index) => index !== at - 1);
    const moved = [rest[at - 1]!, ...rest.slice(0, at - 1), ...rest.slice(at)];
    await rerender(<ConversationList label="Conversations" items={moved} onSelect={() => {}} />);
    expect(Math.abs(place(next) - before)).toBeLessThan(1);
  });

  it("holds the first row in view where it shows when the row after it leaves, and holds the first row when one joins above it or it leaves", async () => {
    const nameOf = (element: Element) => titleOf(element)!;
    const items = many(500);
    const { pane, rows, rerender } = await render(<ConversationList label="Conversations" items={items} onSelect={() => {}} />);
    await scrollPane(pane, 15000);
    const paneTop = () => pane.getBoundingClientRect().top;
    const place = (id: string) => rows().find((element) => nameOf(element) === id)!.getBoundingClientRect().top - paneTop();
    const id = nameOf(rows().find((element) => element.getBoundingClientRect().bottom > paneTop() + 1)!);
    const at = items.findIndex((item) => item.title === id);
    // The row after the first row in view leaves: the first row kept the row before it, so it keeps its place, and nothing scrolls.
    const before = place(id);
    const scrolled = pane.scrollTop;
    const rest = items.filter((_, index) => index !== at + 1);
    await rerender(<ConversationList label="Conversations" items={rest} onSelect={() => {}} />);
    expect(Math.abs(place(id) - before)).toBeLessThan(1);
    expect(pane.scrollTop).toBe(scrolled);
    // Scrolled partly past the first row, a row that joins above it leaves the first row's slot where it shows. The slot,
    // not the row: a row after the first takes the gap above it inside its slot.
    await scrollPane(pane, 20);
    const slot = () => rows().find((element) => nameOf(element) === "c0")!.parentElement!.getBoundingClientRect().top - paneTop();
    const first = slot();
    await rerender(<ConversationList label="Conversations" items={[{ ...items[0]!, id: "new", title: "new" }, ...rest]} onSelect={() => {}} />);
    expect(Math.abs(slot() - first)).toBeLessThan(1);
    // The first row, scrolled partly out of view, leaves: the list shows from the row after it.
    await scrollPane(pane, 20);
    await rerender(<ConversationList label="Conversations" items={rest.slice(1)} onSelect={() => {}} />);
    expect(pane.scrollTop).toBe(0);
    expect(nameOf(rows()[0]!)).toBe("c1");
  });

  it("leaves the scroll where it is when every row moves, so no row in view kept a neighbour", async () => {
    const items = many(500);
    const { pane, rows, rerender } = await render(<ConversationList label="Conversations" items={items} onSelect={() => {}} />);
    await scrollPane(pane, 15000);
    const scrolled = pane.scrollTop;
    const row = rows()[0]!.getBoundingClientRect().height;
    await rerender(<ConversationList label="Conversations" items={items.toReversed()} onSelect={() => {}} />);
    // Only measuring the rows newly drawn moves it, by less than a row.
    expect(Math.abs(pane.scrollTop - scrolled)).toBeLessThan(row);
  });

  it("measures compact rows, which are shorter, when the density changes", async () => {
    const { list, rerender } = await render(<ConversationList label="Conversations" items={many(200)} onSelect={() => {}} />);
    const comfortable = list().getBoundingClientRect().height;
    await rerender(<ConversationList label="Conversations" items={many(200)} density="compact" onSelect={() => {}} />);
    expect(list().getBoundingClientRect().height).toBeLessThan(comfortable * 0.8);
    const shown = [...list().querySelectorAll<HTMLElement>('[data-ouro-part="row"]')];
    const step = shown[1]!.getBoundingClientRect().top - shown[0]!.getBoundingClientRect().top;
    expect(list().getBoundingClientRect().height).toBeCloseTo(step * 199 + shown[0]!.offsetHeight, 0);
  });

  it("follows the pane's height when it grows", async () => {
    const { pane } = await render(<ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />, 100);
    await frames();
    pane.style.height = "400px";
    await expect.poll(() => pane.querySelectorAll('[data-ouro-part="row"]').length).toBeGreaterThan(12);
    // The first size the observer reports is the one the window is kept against, so a pane that grew before that
    // report counts as unchanged; a further step after it is a change.
    await frames();
    pane.style.height = "401px";
    await expect.poll(() => {
      try { expectBand(pane, []); return true; } catch { return false; }
    }).toBe(true);
  });

  it("stops following the page once it is gone", async () => {
    const { root } = await render(<ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />);
    const error = vi.fn();
    addEventListener("error", error);
    await act(async () => root.unmount());
    await act(async () => {
      dispatchEvent(new Event("resize"));
      document.dispatchEvent(new Event("scroll"));
    });
    removeEventListener("error", error);
    expect(error).not.toHaveBeenCalled();
  });

  it("renders in a page that scrolls, with no pane around it, and follows the window's height", async () => {
    const host = document.createElement("div");
    host.style.width = "360px";
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<ConversationList label="Conversations" items={many(500)} onSelect={() => {}} />));
    const count = () => host.querySelectorAll('[data-ouro-part="row"]').length;
    await frames();
    const tall = count();
    const [width, height] = [innerWidth, innerHeight];
    await page.viewport(width, 300);
    await expect.poll(count).toBeLessThan(tall);
    const small = count();
    await page.viewport(width, height);
    // The resize is a change of size, so the window then grows to the taller view and its overscan.
    await expect.poll(count).toBeGreaterThan(small);
    const top = host.getBoundingClientRect().top + scrollY;
    await act(async () => {
      window.scrollTo({ top: top + 10000 });
      document.dispatchEvent(new Event("scroll"));
    });
    expect(scrollY).toBeGreaterThan(top + 9000);
    expect([...host.querySelectorAll('[data-ouro-part="row"]')].filter((row) => row.getBoundingClientRect().top >= 0 && row.getBoundingClientRect().bottom <= innerHeight).length).toBeGreaterThan(5);
    await act(async () => window.scrollTo({ top: 0 }));
  });
});

describe("ConversationList windowing with sections", () => {

  it("keeps every element its first frame painted once the observer's first callback brings the real heights, until a scroll", async () => {
    const items = many(400, (index) => ({ section: `s${Math.floor(index / 100)}` }));
    const sections = [0, 1, 2, 3].map((n) => ({ id: `s${n}`, title: n === 1 ? "Harbor" : `S${n}` }));
    const pane = document.createElement("div");
    pane.style.cssText = "width: 360px; height: 400px; overflow-y: auto";
    document.body.append(pane);
    mounted.push(pane);
    const root = createRoot(pane);
    roots.push(root);
    flushSync(() => root.render(<ConversationList label="Chats" items={items} sections={sections} onSelect={() => {}} />));
    const everything = () => [...pane.querySelectorAll("*")];
    const first = everything();
    expect(first.length).toBeGreaterThan(0);
    await frames();
    await frames();
    expect(first.filter((node) => !node.isConnected).map((node) => node.outerHTML.slice(0, 80))).toEqual([]);
    await scrollPane(pane, 3000);
    expect(everything().length).toBeGreaterThan(0);
  });
  it("draws a window on its first frame that the settled screen only equals, at a 1100 by 800 window whose rows are shorter than the estimate", async () => {
    const items = many(400, (index) => ({ section: `s${Math.floor(index / 100)}` }));
    const sections = [0, 1, 2, 3].map((n) => ({ id: `s${n}`, title: n === 1 ? "Harbor" : `S${n}` }));
    const style = document.createElement("style");
    style.textContent = '[data-ouro="conversation-list"] [data-ouro-part="row"] { height: 44px }';
    document.head.append(style);
    mounted.push(style);
    const pane = document.createElement("div");
    pane.style.cssText = "width: 360px; height: 800px; overflow-y: auto";
    document.body.append(pane);
    mounted.push(pane);
    const root = createRoot(pane);
    roots.push(root);
    // The 44px rows are estimated at 40, so the first frame's rows reach as far as the settled screen's overscan does.
    flushSync(() => root.render(<ConversationList label="Chats" items={items} sections={sections} estimatedRowHeight={40} onSelect={() => {}} />));
    const everything = () => pane.querySelectorAll("*").length;
    const first = everything();
    await frames();
    await frames();
    await frames();
    expect(everything()).toBe(first);
  });
  it("keeps frame one's element set when sections of two 44px rows sit in a tall pane, as in an app's chat list", async () => {
    const style = document.createElement("style");
    style.textContent =
      '[data-ouro="conversation-list"] [data-ouro-part="row"] { height: 44px } [data-ouro="conversation-list"] [data-ouro-part="section"] { height: 32px }';
    document.head.append(style);
    mounted.push(style);
    const items = many(49, (index) => ({ section: `s${Math.floor(index / 2)}` }));
    const sections = Array.from({ length: 25 }, (_, n) => ({ id: `s${n}`, title: `S${n}` }));
    const changed: string[] = [];
    for (const paneHeight of [800, 1000]) {
      for (const offset of [0, 60]) {
        const pane = document.createElement("div");
        pane.style.cssText = `width: 360px; height: ${paneHeight}px; overflow-y: scroll`;
        const above = document.createElement("div");
        above.style.height = `${offset}px`;
        const host = document.createElement("div");
        pane.append(above, host);
        document.body.append(pane);
        const root = createRoot(host);
        flushSync(() => root.render(<ConversationList label="Chats" items={items} sections={sections} estimatedRowHeight={44} onSelect={() => {}} />));
        const first = [...host.querySelectorAll("*")];
        await frames();
        await frames();
        await frames();
        const settled = host.querySelectorAll("*").length;
        if (first.some((node) => !node.isConnected) || settled !== first.length)
          changed.push(`${paneHeight}px pane, ${offset}px above: ${first.length} elements, then ${settled}`);
        flushSync(() => root.unmount());
        pane.remove();
      }
    }
    expect(changed).toEqual([]);
  });
  it("keeps every element where frame one put it, for rows and headers shorter than the estimates, in sections of mixed sizes", async () => {
    const style = document.createElement("style");
    style.textContent =
      '[data-ouro="conversation-list"] [data-ouro-part="row"] { height: 56px } [data-ouro="conversation-list"] [data-ouro-part="section"] { height: 32px }';
    document.head.append(style);
    mounted.push(style);
    const items = many(120, (index) => ({ section: `s${[0, 1, 1, 2, 2, 2, 3, 3, 3, 3][index % 10]! + 4 * Math.floor(index / 10)}` }));
    const sections = Array.from({ length: 48 }, (_, n) => ({ id: `s${n}`, title: `S${n}` }));
    const moved: string[] = [];
    for (const paneHeight of [800, 940]) {
      const pane = document.createElement("div");
      pane.style.cssText = `width: 360px; height: ${paneHeight}px; overflow-y: scroll`;
      document.body.append(pane);
      const root = createRoot(pane);
      flushSync(() => root.render(<ConversationList label="Chats" items={items} sections={sections} estimatedRowHeight={56} onSelect={() => {}} />));
      const where = () => new Map([...pane.querySelectorAll("*")].map((node) => [node, `${node.getBoundingClientRect().top},${node.getBoundingClientRect().left}`]));
      const first = where();
      await frames();
      await frames();
      await frames();
      const settled = where();
      if (settled.size !== first.size) moved.push(`${paneHeight}px: ${first.size} elements, then ${settled.size}`);
      for (const [node, place] of first) {
        if (settled.has(node) && settled.get(node) !== place) moved.push(`${paneHeight}px: ${node.tagName} ${node.textContent?.slice(0, 12)} at ${place}, then ${settled.get(node)}`);
      }
      flushSync(() => root.unmount());
      pane.remove();
    }
    expect(moved).toEqual([]);
  });
  it("keeps every row of a windowed list shorter than the view, whose window never reaches the view's bottom", async () => {
    const style = document.createElement("style");
    style.textContent = '[data-ouro="conversation-list"] [data-ouro-part="row"] { height: 20px }';
    document.head.append(style);
    mounted.push(style);
    const pane = document.createElement("div");
    pane.style.cssText = "width: 360px; height: 800px; overflow-y: auto";
    document.body.append(pane);
    mounted.push(pane);
    const root = createRoot(pane);
    roots.push(root);
    flushSync(() => root.render(<ConversationList label="Chats" items={many(21)} onSelect={() => {}} />));
    const first = pane.querySelectorAll('[data-ouro-part="row"]').length;
    await frames();
    await frames();
    expect(first).toBeGreaterThan(0);
    expect(pane.querySelectorAll('[data-ouro-part="row"]').length).toBeGreaterThanOrEqual(first);
  });
  const sections: ConversationListSection[] = [
    { id: "a", title: "First" },
    { id: "b", title: "Second" },
    { id: "c", title: "Third" },
  ];
  const items = many(600, (index) => ({ section: ["a", "b", "c"][Math.floor(index / 200)] }));
  const headers = (pane: HTMLElement) => [...pane.querySelectorAll<HTMLButtonElement>('[data-ouro-part="section"]')].map(titleOf);

  it("keeps rows under their headers in order, and closes and opens a section", async () => {
    const { pane, ids, list } = await render(<ConversationList label="Chats" items={items} sections={[sections[0]!, sections[1]!, { ...sections[2]!, defaultOpen: false }]} onSelect={() => {}} />);
    // Only the sections with a control near the view render, closed or open.
    expect(headers(pane)).toEqual(["First"]);
    expect(pane.querySelectorAll("li[data-ouro-conversation-section]")).toHaveLength(1);
    expect(ids()[0]).toBe("c0");
    const first = pane.querySelector<HTMLButtonElement>('[data-ouro-part="section"]')!;
    expect(first.closest("li")!.getAttribute("aria-setsize")).toBe("3");
    const group = document.getElementById(first.getAttribute("aria-controls")!)!;
    expect(group.getAttribute("aria-label")).toBe("First");
    expect([...group.childNodes].every((node) => node.nodeName === "LI")).toBe(true);
    const open = list().getBoundingClientRect().height;
    await userEvent.click(first);
    expect(first.getAttribute("aria-expanded")).toBe("false");
    // Closed, the first section's rows go and the next section comes up under it.
    expect(headers(pane)).toEqual(["First", "Second"]);
    expect(pane.querySelectorAll("li[data-ouro-conversation-section]")).toHaveLength(2);
    expect(ids()[0]).toBe("c200");
    expect(list().getBoundingClientRect().height).toBeLessThan(open * 0.75);
    await userEvent.click(first);
    expect(ids()[0]).toBe("c0");
    expect(headers(pane)).toEqual(["First"]);
  });

  it("spaces rows and headers as a short list does", async () => {
    const gaps = (pane: HTMLElement) => {
      const controls = [...pane.querySelectorAll('[data-ouro-control="conversation-list"]')].slice(0, 6).map((control) => control.getBoundingClientRect());
      const list = pane.querySelector("ul")!.getBoundingClientRect();
      return [controls[0]!.top - list.top, ...controls.slice(1).map((box, index) => Math.round((box.top - controls[index]!.bottom) * 100) / 100)];
    };
    const few = [...many(2), ...many(2, () => ({ section: "a" })).map((item, index) => ({ ...item, id: `a${index}` })), ...many(2, () => ({ section: "b" })).map((item, index) => ({ ...item, id: `b${index}` }))];
    const short = await render(<ConversationList label="Chats" items={few} sections={sections} onSelect={() => {}} />);
    const fill = many(100, () => ({ section: "c" })).map((item, index) => ({ ...item, id: `f${index}` }));
    const long = await render(<ConversationList label="Chats" items={[...few, ...fill]} sections={sections} onSelect={() => {}} />);
    expect(long.list().style.height).not.toBe("");
    expect(gaps(long.pane)).toEqual(gaps(short.pane));
    for (const pane of [short.pane, long.pane]) {
      pane.style.setProperty("--ouro-gap-min", "12px");
      pane.style.setProperty("--spacing", "3px");
    }
    await frames();
    expect(gaps(short.pane)).toEqual([0, 12, 18, 12, 12, 18]);
    expect(gaps(long.pane)).toEqual(gaps(short.pane));
  });

  it("estimates the rows and headers it has not measured from those it has, so the list's height holds as it scrolls", async () => {
    const many_sections = Array.from({ length: 30 }, (_, index) => ({ id: `s${index}`, title: `Section ${index}` }));
    const rows = many(120, (index) => ({ section: `s${Math.floor(index / 4)}` }));
    const { pane, list } = await render(<ConversationList label="Chats" items={rows} sections={many_sections} onSelect={() => {}} />);
    const height = list().getBoundingClientRect().height;
    for (let top = 0; top < height; top += 300) await scrollPane(pane, top);
    expect(list().getBoundingClientRect().height).toBeCloseTo(height, 0);
  });

  it("moves from a section's last row to the next header with the Down arrow, and reaches the last row with End", async () => {
    const { pane } = await render(<ConversationList label="Chats" items={items} sections={sections} selectedId="c199" onSelect={() => {}} />);
    await act(async () => pane.querySelector<HTMLButtonElement>('[aria-current="true"]')!.focus());
    await userEvent.keyboard("{ArrowDown}");
    expect(titleOf(document.activeElement)).toBe("Second");
    expect(inView(document.activeElement!, pane)).toBe(true);
    await userEvent.keyboard("{End}");
    expect(titleOf(document.activeElement)).toBe("c599");
    expect(inView(document.activeElement!, pane)).toBe(true);
    // A row in a section knows its place in that section.
    expect(document.activeElement!.parentElement!.getAttribute("aria-posinset")).toBe("200");
    expect(document.activeElement!.parentElement!.getAttribute("aria-setsize")).toBe("200");
    expect(document.activeElement!.closest("li[data-ouro-conversation-section]")!.getAttribute("aria-posinset")).toBe("3");
  });

  it("paints a short list's first commit as its finished screen, with no rows added after it", async () => {
    const items = many(50, (index) => ({ section: index % 2 ? "a" : "b" }));
    const sections = [
      { id: "a", title: "A" },
      { id: "b", title: "B" },
    ];
    const first = renderToString(<ConversationList label="Chats" items={items} sections={sections} onSelect={() => {}} />);
    const firstRows = first.split('data-ouro-part="row"').length - 1;
    expect(firstRows).toBeGreaterThan(0);
    expect(firstRows).toBeLessThan(50);

    const view = await render(<ConversationList label="Chats" items={items} sections={sections} onSelect={() => {}} />);
    expect(view.rows().length).toBeLessThan(50);
    expect(view.pane.scrollTop).toBe(0);
  });

  it("mounts only the rows the list's own height shows on the first frame, with each row's position and the set's size intact, and no blank at the first scroll", async () => {
    const pane = document.createElement("div");
    pane.style.cssText = "width: 360px; height: 400px; overflow-y: auto";
    document.body.append(pane);
    mounted.push(pane);
    const root = createRoot(pane);
    roots.push(root);
    flushSync(() => root.render(<ConversationList label="Chats" items={many(500)} onSelect={() => {}} />));
    const first = [...pane.querySelectorAll<HTMLElement>('[data-ouro-part="row"]')];
    // The window's height at a comfortable row's 64 pixels: an upper bound on the list's own height.
    expect(first).toHaveLength(Math.ceil(innerHeight / 64));
    expect(first.map((row) => row.closest("li")!.getAttribute("aria-posinset"))).toEqual(first.map((_, at) => String(at + 1)));
    expect(new Set(first.map((row) => row.closest("li")!.getAttribute("aria-setsize")))).toEqual(new Set(["500"]));
    // The first frame's rows already fill the pane, so nothing is blank before the first callback sets the window.
    expect(first.at(-1)!.parentElement!.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(pane.getBoundingClientRect().bottom);
    await frames();
    await scrollPane(pane, 200);
    expectBand(pane, []);
    await scrollPane(pane, 1500);
    expectBand(pane, ["c0"]);
  });

  it("renders its first view once, with no layout read in the mount commit, at the window's height", () => {
    const pane = document.createElement("div");
    pane.style.cssText = "width: 360px; height: 400px; overflow-y: auto";
    document.body.append(pane);
    mounted.push(pane);
    const root = createRoot(pane);
    roots.push(root);
    let commits = 0;
    const reads = watchLayoutReads();
    flushSync(() =>
      root.render(
        <Profiler id="list" onRender={() => commits++}>
          <ConversationList label="Chats" items={many(500)} onSelect={() => {}} />
        </Profiler>,
      ),
    );
    const names = reads.names();
    reads.stop();
    expect(names).toEqual([]);
    expect(commits).toBe(1);
    const rows = [...pane.querySelectorAll<HTMLElement>('[data-ouro-part="row"]')];
    expect(rows.length).toBeLessThanOrEqual(Math.ceil(innerHeight / 64) + Math.ceil(320 / 64));
    expect(rows.length).toBeGreaterThanOrEqual(Math.floor(400 / 64));
    expect(rows.map((row) => row.closest("li")!.getAttribute("aria-posinset"))).toEqual(rows.map((_, at) => String(at + 1)));
    expect(new Set(rows.map((row) => row.closest("li")!.getAttribute("aria-setsize")))).toEqual(new Set(["500"]));
  });

  it("sizes its first view from firstViewHeight when given, still in one render", () => {
    const pane = document.createElement("div");
    pane.style.cssText = "width: 360px; height: 400px; overflow-y: auto";
    document.body.append(pane);
    mounted.push(pane);
    const root = createRoot(pane);
    roots.push(root);
    let commits = 0;
    flushSync(() =>
      root.render(
        <Profiler id="list" onRender={() => commits++}>
          <ConversationList label="Chats" items={many(500)} firstViewHeight={200} onSelect={() => {}} />
        </Profiler>,
      ),
    );
    expect(commits).toBe(1);
    expect(pane.querySelectorAll('[data-ouro-part="row"]')).toHaveLength(4);
  });

  it("mounts ceil(view height / row height) rows on the first frame for each density and for estimatedRowHeight, not the rows of a shorter assumed height", () => {
    const count = (props: { density?: "comfortable" | "compact"; estimatedRowHeight?: number }) => {
      const pane = document.createElement("div");
      pane.style.cssText = "width: 360px; height: 400px; overflow-y: auto";
      document.body.append(pane);
      const root = createRoot(pane);
      flushSync(() => root.render(<ConversationList label="Chats" items={many(200)} firstViewHeight={900} onSelect={() => {}} {...props} />));
      const rows = pane.querySelectorAll('[data-ouro-part="row"]').length;
      flushSync(() => root.unmount());
      pane.remove();
      return rows;
    };
    expect(count({})).toBe(Math.ceil(900 / 64));
    expect(count({ density: "compact" })).toBe(Math.ceil(900 / 40));
    expect(count({ estimatedRowHeight: 44 })).toBe(Math.ceil(900 / 44));
    expect(count({ density: "compact", estimatedRowHeight: 50 })).toBe(Math.ceil(900 / 50));
    // A height under one pixel is no estimate: the density's rows are used.
    expect(count({ estimatedRowHeight: 0 })).toBe(Math.ceil(900 / 64));
    expect(count({ estimatedRowHeight: 0.5 })).toBe(Math.ceil(900 / 64));
    expect(count({ estimatedRowHeight: 1 })).toBe(200);
  });
  it("mounts the rows of the lines' height on the first frame, a small gap taller when tight, and the compact density's rows over the lines'", () => {
    const count = (props: Partial<ConversationListProps>) => {
      const pane = document.createElement("div");
      pane.style.cssText = "width: 360px; height: 400px; overflow-y: auto";
      document.body.append(pane);
      const root = createRoot(pane);
      flushSync(() => root.render(<ConversationList label="Chats" items={many(200)} firstViewHeight={780} onSelect={() => {}} {...props} />));
      const rows = pane.querySelectorAll('[data-ouro-part="row"]').length;
      flushSync(() => root.unmount());
      pane.remove();
      return rows;
    };
    expect(count({ lines: "three-line" })).toBe(Math.ceil(780 / CONVERSATION_ROW_HEIGHT["three-line"]));
    expect(count({ lines: "three-line", spacing: "tight" })).toBe(Math.ceil(780 / (CONVERSATION_ROW_HEIGHT_TIGHT["three-line"] + 2)));
    expect(count({ lines: "three-line", density: "compact" })).toBe(Math.ceil(780 / 40));
  });

  it("renders exactly the rows that start inside the first view on a short list's first commit", () => {
    const count = (density: "comfortable" | "compact") =>
      renderToString(<ConversationList label="Chats" items={many(50)} density={density} onSelect={() => {}} />).split('data-ouro-part="row"').length - 1;
    // The first frame assumes rows of 64 and 40 pixels, so the first 1000 pixels start 16 and 25 of them.
    expect(count("comfortable")).toBe(16);
    expect(count("compact")).toBe(25);
  });

  it("mounts only the visible window of a windowed list's sections on the first commit, and re-renders only the two rows a selection switch touches", async () => {
    const items = many(200, (index) => ({ section: `s${Math.floor(index / 50)}` }));
    const sections = [0, 1, 2, 3].map((n) => ({ id: `s${n}`, title: `S${n}` }));
    const first = renderToString(<ConversationList label="Chats" items={items} sections={sections} onSelect={() => {}} />);
    const firstRows = first.split('data-ouro-part="row"').length - 1;
    expect(firstRows).toBeGreaterThan(0);
    expect(firstRows).toBeLessThan(40);

    avatarRenders.count = 0;
    const view = await render(<ConversationList label="Chats" items={items} sections={sections} selectedId="c1" onSelect={() => {}} />);
    expect(view.rows().length).toBeLessThan(40);
    // Measuring passes re-render rows whose offset moved, but never reach the rows beyond the window.
    expect(avatarRenders.count).toBeGreaterThanOrEqual(view.rows().length);
    expect(avatarRenders.count).toBeLessThan(items.length);

    avatarRenders.count = 0;
    await view.rerender(<ConversationList label="Chats" items={items} sections={sections} selectedId="c1" onSelect={() => {}} />);
    const before = view.rows().map((r) => r.parentElement!.getBoundingClientRect().top).join();
    avatarRenders.count = 0;
    await view.rerender(<ConversationList label="Chats" items={items} sections={sections} selectedId="c2" onSelect={() => {}} />);
    expect(view.rows().map((r) => r.parentElement!.getBoundingClientRect().top).join()).toBe(before);
    expect(avatarRenders.count).toBe(2);
    expect(view.rows().filter((row) => row.getAttribute("aria-current") === "true")).toHaveLength(1);

    avatarRenders.count = 0;
    await view.rerender(<ConversationList label="Chats" items={items} sections={sections} selectedId="c2" onSelect={() => {}} />);
    expect(avatarRenders.count).toBe(0);
  });

  it("re-renders only the two rows a selection switch touches in a short list, and calls the latest onSelect", async () => {
    const items = many(10);
    const first = vi.fn();
    const second = vi.fn();
    avatarRenders.count = 0;
    const view = await render(<ConversationList label="Chats" items={items} selectedId="c0" onSelect={first} membersLabel={(names) => names.join()} />);
    expect(avatarRenders.count).toBe(10);
    avatarRenders.count = 0;
    // An inline membersLabel, as a translated app passes it, still re-renders only the two rows.
    await view.rerender(<ConversationList label="Chats" items={items} selectedId="c3" onSelect={second} membersLabel={(names) => names.join()} />);
    expect(avatarRenders.count).toBe(2);
    await act(async () => view.rows()[5]!.click());
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith("c5");
  });
});

describe("ConversationList overscan steps", () => {
  it("fills the band on both sides after a jump to the end, where the rows below run out first, and then stops", async () => {
    let commits = 0;
    const { pane } = await render(
      <Profiler id="list" onRender={() => commits++}>
        <ConversationList label="Conversations" items={many(200)} onSelect={() => {}} />
      </Profiler>,
    );
    await scrollPane(pane, 1e6);
    expectBand(pane, ["c0"]);
    commits = 0;
    await frames();
    await frames();
    expect(commits).toBe(0);
  });
});

describe("stepConversationOverscan", () => {
  it("grows the window by at most four rows a frame, half above and half below, until it holds the target", () => {
    expect(stepConversationOverscan([30, 40], [24, 46])).toEqual([28, 42]);
    expect(stepConversationOverscan([28, 42], [24, 46])).toEqual([26, 44]);
    expect(stepConversationOverscan([26, 44], [24, 46])).toEqual([24, 46]);
  });

  it("gives one side's rows to the other when it needs fewer, and goes straight to a target it doesn't overlap", () => {
    expect(stepConversationOverscan([0, 12], [0, 20])).toEqual([0, 16]);
    expect(stepConversationOverscan([9, 20], [0, 20])).toEqual([5, 20]);
    expect(stepConversationOverscan([20, 30], [19, 40])).toEqual([19, 33]);
    // Rows drawn past the target go at once, and the other side grows.
    expect(stepConversationOverscan([2, 18], [4, 30])).toEqual([4, 22]);
    expect(stepConversationOverscan([10, 40], [4, 30])).toEqual([6, 30]);
    expect(stepConversationOverscan([0, 16], [46, 50])).toEqual([46, 50]);
    expect(stepConversationOverscan([46, 50], [0, 16])).toEqual([0, 16]);
    expect(stepConversationOverscan([0, 16], [16, 40])).toEqual([16, 40]);
    expect(stepConversationOverscan([16, 40], [0, 16])).toEqual([0, 16]);
  });
});

describe("planConversationWindow", () => {
  // Fifty rows of 50px, a 500px view and 300px of overscan.
  const offsets = Array.from({ length: 50 }, (_, index) => index * 50);
  const plan = (top: number, was: [number, number], scrolled = true) =>
    planConversationWindow({ offsets, total: 2500, top, bottom: top + 500, overscan: 300, was, scrolled });

  it("commits nothing at once for a view below the list, and fills the overscan later", () => {
    expect(plan(2600, [0, 16])).toEqual({ immediate: null, deferred: [46, 50] });
  });

  it("commits only the rows in view at once after a jump, and the overscan later", () => {
    expect(plan(1500, [0, 16])).toEqual({ immediate: [30, 40], deferred: [24, 46] });
  });

  it("commits nothing at once when the rows in view are drawn already", () => {
    expect(plan(250, [0, 16])).toEqual({ immediate: null, deferred: [0, 21] });
  });

  it("keeps the rows drawn that overlap the new window when it steps past them", () => {
    expect(plan(400, [0, 16])).toEqual({ immediate: [2, 18], deferred: [2, 24] });
  });

  it("keeps the first frame's rows before the first scroll, all at once", () => {
    expect(plan(0, [0, 8], false)).toEqual({ immediate: [0, 16], deferred: null });
    expect(plan(0, [0, 12], false)).toEqual({ immediate: null, deferred: null });
  });

  it("commits nothing at once when the rows in view are drawn, though some drawn rows reach past the new window", () => {
    expect(plan(400, [0, 30])).toEqual({ immediate: null, deferred: [2, 24] });
    expect(plan(400, [8, 30])).toEqual({ immediate: null, deferred: [2, 24] });
    expect(plan(400, [0, 18])).toEqual({ immediate: null, deferred: [2, 24] });
  });

  it("keeps none of the drawn rows that only touch the new window", () => {
    expect(plan(400, [0, 2])).toEqual({ immediate: [8, 18], deferred: [2, 24] });
    expect(plan(400, [24, 30])).toEqual({ immediate: [8, 18], deferred: [2, 24] });
  });

  it("leaves nothing for later when the rows kept and those in view fill the window", () => {
    expect(plan(0, [5, 20])).toEqual({ immediate: [0, 16], deferred: null });
    expect(plan(400, [10, 30])).toEqual({ immediate: [8, 24], deferred: [2, 24] });
  });

  it("commits nothing when the window did not change", () => {
    expect(plan(0, [0, 16])).toEqual({ immediate: null, deferred: null });
  });
});

describe("ConversationList keys", () => {
  it("builds its index of rows once for updates that keep the order, as a new preview does", async () => {
    const NativeMap = Map;
    let indexBuilds = 0;
    class CountingMap<K, V> extends NativeMap<K, V> {
      constructor(entries?: Iterable<readonly [K, V]> | null) {
        super(entries);
        const first = Array.isArray(entries) ? entries[0] : undefined;
        if (typeof first?.[0] === "string" && first[0].startsWith("row:")) indexBuilds += 1;
      }
    }
    vi.stubGlobal("Map", CountingMap);
    try {
      const initial = many(40);
      const { rerender } = await render(<ConversationList label="Chats" onSelect={() => {}} items={initial} />);
      const before = indexBuilds;
      // Preview-only update preserves key order and skips rebuilding the index.
      await rerender(<ConversationList label="Chats" onSelect={() => {}} items={many(40, () => ({ preview: "A newer message." }))} />);
      expect(indexBuilds).toBe(before);
      // Same-length reorder rebuilds the index (kills every -> some).
      const reordered = [initial[1]!, initial[0]!, ...initial.slice(2)];
      await rerender(<ConversationList label="Chats" onSelect={() => {}} items={reordered} />);
      expect(indexBuilds).toBeGreaterThan(before);
      const afterReorder = indexBuilds;
      // Prefix shrink (40 -> 39) rebuilds the index even though every remaining index matches (kills length check).
      await rerender(<ConversationList label="Chats" onSelect={() => {}} items={reordered.slice(0, 39)} />);
      expect(indexBuilds).toBeGreaterThan(afterReorder);
      const afterShrink = indexBuilds;
      // Growing (39 -> 41) also rebuilds the index.
      await rerender(<ConversationList label="Chats" onSelect={() => {}} items={many(41)} />);
      expect(indexBuilds).toBeGreaterThan(afterShrink);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
