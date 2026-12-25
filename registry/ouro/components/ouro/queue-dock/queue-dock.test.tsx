import { useState, type ReactNode } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { expectAxRendered } from "@/registry/ouro/ax/component";
import { QueueDock, type QueuedMessage } from "@/registry/ouro/components/ouro/queue-dock/queue-dock";
import { queueDockAx, shortText } from "@/registry/ouro/components/ouro/queue-dock/queue-dock-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";
import { parseDuration } from "@/registry/ouro/lib/ouro/testing/motion";

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode, width = 480) {
  const host = document.createElement("div");
  host.style.width = `${width}px`;
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return {
    host,
    rerender: (next: ReactNode) => act(async () => root.render(next)),
    get dock() {
      return host.querySelector<HTMLElement>('[data-ouro="queue-dock"]');
    },
    parts(name: string) {
      return [...host.querySelectorAll<HTMLElement>(`[data-slot="queue-dock-${name}"]`)];
    },
    buttons(part: "edit" | "send-now" | "remove") {
      return [...host.querySelectorAll<HTMLButtonElement>(`[data-ouro-control="queue-dock"][data-ouro-part="${part}"]`)];
    },
  };
}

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

const said = () => warn.mock.calls.map((call: unknown[]) => String(call[0]));

const queued: QueuedMessage[] = [
  { id: "q1", text: "Make one of them vegetarian, please." },
  { id: "q2", text: "And keep everything under forty minutes, start to finish." },
];

/** A dock over a Composer stand-in, whose buttons take messages out of the queue as an app would. */
function Dock({ items: initial = queued, edit = true }: { items?: QueuedMessage[]; edit?: boolean }) {
  const [items, setItems] = useState(initial);
  const take = (id: string) => setItems((current) => current.filter((item) => item.id !== id));
  return (
    <>
      <QueueDock items={items} onRemove={take} onSendNow={take} onEdit={edit ? take : undefined} />
      <textarea aria-label="Message your agent" />
    </>
  );
}

describe("QueueDock", () => {
  it("keeps the dock and Send now in place from the last frame of arrival through animationend", async () => {
    let arrival!: Animation;
    const watch = (node: HTMLElement | null) => {
      if (node) arrival = node.getAnimations()[0]!;
    };
    const view = await render(<QueueDock ref={watch} items={queued} onSendNow={() => {}} onRemove={() => {}} />);
    const dock = view.dock!;
    const row = view.parts("item")[0]!;
    const button = view.buttons("send-now")[0]!;
    await arrival.ready;
    const duration = Number(arrival.effect!.getComputedTiming().duration);
    const read = () => ({
      top: button.getBoundingClientRect().top,
      opacity: Number(getComputedStyle(dock).opacity) * Number(getComputedStyle(row).opacity),
    });
    const channel = new MessageChannel();
    try {
      let previous = read();
      while (arrival.playState === "running") {
        await new Promise(requestAnimationFrame);
        // A busy frame crosses the end on the compositor's clock. Seeking skips WebKit's stale frame.
        const last = Number(arrival.currentTime) >= duration * 0.85;
        if (last) {
          const end = Number(arrival.startTime) + duration;
          while (performance.now() <= end) { /* hold the rendering turn */ }
        }
        // A task posted from the frame reads what was painted before the next tick delivers animationend.
        await new Promise<void>((resolve) => {
          channel.port1.onmessage = () => resolve();
          channel.port2.postMessage(null);
        });
        const painted = read();
        expect(painted.top).toBeLessThanOrEqual(previous.top);
        expect(painted.opacity).toBeGreaterThanOrEqual(previous.opacity);
        previous = painted;
        if (last) break;
      }
      await expect.poll(() => dock.getAnimations({ subtree: true }).length).toBe(0);
      expect(read().top).toBeLessThanOrEqual(previous.top);
      expect(read().opacity).toBe(1);
    } finally {
      channel.port1.close();
      channel.port2.close();
    }
  });

  it("accepts Send now during the rise or reduced-motion fade and releases each arrival separately", async () => {
    for (const reduced of [false, true]) {
      await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
      try {
        await expect.poll(() => matchMedia("(prefers-reduced-motion: reduce)").matches).toBe(reduced);
        const send = vi.fn();
        const hold = (node: HTMLElement | null) => {
          node?.getAnimations({ subtree: true }).forEach((animation) => animation.pause());
        };
        const view = await render(<QueueDock ref={hold} items={queued} onSendNow={send} onRemove={() => {}} />);
        const dock = view.dock!;
        const rows = view.parts("item");
        const arrivals = [dock, ...rows].map((part) => part.getAnimations()[0]!);
        await Promise.all(arrivals.map((animation) => animation.ready));
        const duration = parseDuration(getComputedStyle(dock).getPropertyValue(reduced ? "--ouro-duration-fast" : "--ouro-duration-base"));
        for (const animation of arrivals) {
          expect(animation.effect!.getComputedTiming().duration).toBe(duration);
          animation.currentTime = 0;
        }
        const button = view.buttons("send-now")[0]!;
        const positions = () => [dock, button].map((part) => part.getBoundingClientRect().top);
        const start = positions();
        const opacity = () => [dock, ...rows].map((part) => getComputedStyle(part).opacity);
        expect(opacity()).toEqual(["0", "0", "0"]);
        for (const animation of arrivals) animation.currentTime = duration / 2;
        const middle = positions();
        for (const alpha of opacity()) {
          expect(Number(alpha)).toBeGreaterThan(0);
          expect(Number(alpha)).toBeLessThan(1);
        }
        button.click();
        expect(send).toHaveBeenCalledWith("q1");
        // A row finishing first must not release the dock's own arrival.
        arrivals.pop()!.finish();
        await expect.poll(() => rows[1]!.getAnimations().length).toBe(0);
        expect(positions()).toEqual(middle);
        for (const animation of arrivals) animation.finish();
        await expect.poll(() => dock.getAnimations({ subtree: true }).length).toBe(0);
        const end = positions();
        const rise = reduced ? 0 : parseFloat(getComputedStyle(document.documentElement).fontSize) / 2;
        expect(start.map((top, index) => top - end[index]!)).toEqual([rise, rise]);
        expect(opacity()).toEqual(["1", "1", "1"]);
        if (reduced) expect(middle).toEqual(end);
        else expect(middle[1]).toBeGreaterThan(end[1]!);
      } finally {
        await commands.emulateMedia({ reducedMotion: "no-preference" });
      }
    }
  });

  it("lists each message in full, in order, with Edit, Send now and Remove named by its start", async () => {
    const onEdit = vi.fn();
    const onSendNow = vi.fn();
    const onRemove = vi.fn();
    const long = "Before you start on the list:\nwe already have rice, lentils and onions, so leave those off.";
    const view = await render(<QueueDock items={[...queued, { id: "q3", text: long }]} onEdit={onEdit} onSendNow={onSendNow} onRemove={onRemove} />);
    await expect.element(page.getByRole("region", { name: "3 messages queued" })).toBeVisible();
    expect(view.parts("text").map((text) => text.textContent)).toEqual([...queued.map((item) => item.text), long]);
    expect(view.dock!.querySelector("ol")!.children).toHaveLength(3);
    // In full, its line break kept, never cut short.
    const text = view.parts("text")[2]!;
    expect(getComputedStyle(text).whiteSpace).toBe("pre-wrap");
    expect(text.scrollHeight).toBeLessThanOrEqual(text.clientHeight + 1);
    expect(text.getClientRects()[0]!.height).toBeGreaterThan(Number.parseFloat(getComputedStyle(text).lineHeight) * 1.5);
    await userEvent.click(page.getByRole("button", { name: "Edit “Make one of them vegetarian, please.”" }));
    await userEvent.click(page.getByRole("button", { name: "Send now “And keep everything under forty minutes…”" }));
    await userEvent.click(page.getByRole("button", { name: "Remove “Before you start on the list: we already…”" }));
    expect(onEdit).toHaveBeenCalledWith("q1");
    expect(onSendNow).toHaveBeenCalledWith("q2");
    expect(onRemove).toHaveBeenCalledWith("q3");
    expect(view.buttons("edit")[0]!.textContent).toContain("Edit");
  });

  it("names a button by the message's start: whole, or cut after a word, or at 39 characters when no word ends past the middle", async () => {
    await render(
      <QueueDock
        items={[
          { id: "a", text: "Twenty-one characters and nineteen more." },
          { id: "b", text: "https://example.com/recipes/a-very-long-path-with-no-spaces-at-all" },
          { id: "c", text: "Hi there, https://example.com/recipes/a-very-long-path" },
          { id: "d", text: "abcdefghijklmnopqrst xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" },
        ]}
        onRemove={() => {}}
      />,
    );
    await expect.element(page.getByRole("button", { name: "Remove “Twenty-one characters and nineteen more.”" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Remove “https://example.com/recipes/a-very-long…”" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Remove “Hi there, https://example.com/recipes/a…”" })).toBeVisible();
    // A word that ends exactly at the middle is too early to cut after.
    await expect.element(page.getByRole("button", { name: "Remove “abcdefghijklmnopqrst xxxxxxxxxxxxxxxxxx…”" })).toBeVisible();
  });

  it("names a button by the message's start on one line, its runs of spaces and line breaks made one space, and every mark that ended the cut word dropped", () => {
    expect(shortText("Make  it\n\nvegetarian")).toBe("Make it vegetarian");
    expect(shortText("  Thanks!\t")).toBe("Thanks!");
    expect(shortText("Before anything else, please wait... afterwards")).toBe("Before anything else, please wait…");
    expect(shortText("Before anything else, please wait?!, afterwards")).toBe("Before anything else, please wait…");
  });

  it("offers Edit and Send now only with their handlers, and renders nothing with no messages", async () => {
    const view = await render(<QueueDock items={queued} onRemove={() => {}} />);
    expect(view.buttons("edit")).toHaveLength(0);
    expect(view.buttons("send-now")).toHaveLength(0);
    expect(view.buttons("remove")).toHaveLength(2);
    await view.rerender(<QueueDock items={[queued[0]!]} onRemove={() => {}} />);
    await expect.element(page.getByRole("region", { name: "1 message queued" })).toBeVisible();
    await view.rerender(<QueueDock items={[]} onRemove={() => {}} />);
    expect(view.dock).toBeNull();
    expect(view.host.childElementCount).toBe(0);
  });

  it("puts its buttons beside each message in a wide dock and under it in a narrow one", async () => {
    const wide = await render(<QueueDock items={queued} onEdit={() => {}} onSendNow={() => {}} onRemove={() => {}} />, 560);
    const text = wide.parts("text")[0]!.getBoundingClientRect();
    const actions = wide.parts("actions")[0]!.getBoundingClientRect();
    expect(actions.left).toBeGreaterThanOrEqual(text.right);
    expect(actions.top).toBeLessThan(text.bottom);
    const narrow = await render(<QueueDock items={queued} onEdit={() => {}} onSendNow={() => {}} onRemove={() => {}} />, 320);
    // The dock rises as it arrives, and WebKit rounds a layer in flight to its own grid: measure it at rest.
    await expect.poll(() => narrow.host.getAnimations({ subtree: true }).length).toBe(0);
    const narrowText = narrow.parts("text")[0]!.getBoundingClientRect();
    const narrowActions = narrow.parts("actions")[0]!.getBoundingClientRect();
    // Layout rounds to 1/64 px, so the row beneath can start a fraction above the text's bottom edge.
    expect(narrowActions.top).toBeGreaterThanOrEqual(narrowText.bottom - 1 / 32);
    // Under the message, the first button's label lines up with the message's text.
    const label = narrow.buttons("edit")[0]!.querySelector('[data-slot="button-label"]')!.getBoundingClientRect();
    expect(Math.abs(label.left - narrowText.left)).toBeLessThanOrEqual(1);
    // Edit and Remove are quiet; Send now carries the accent.
    expect(narrow.buttons("edit")[0]!.getAttribute("data-tone")).toBe("secondary");
    expect(narrow.buttons("remove")[0]!.getAttribute("data-tone")).toBe("secondary");
    expect(narrow.buttons("send-now")[0]!.getAttribute("data-tone")).toBe("primary");
  });

  it("scrolls its list once it is taller than about four messages, and keeps the heading in view", async () => {
    const many = Array.from({ length: 12 }, (_, index) => ({ id: `q${index}`, text: `Queued message number ${index + 1}` }));
    const view = await render(<QueueDock items={many} onRemove={() => {}} />);
    const list = view.parts("list")[0]!;
    expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
    expect(list.clientHeight).toBeLessThanOrEqual(240);
    list.scrollTop = list.scrollHeight;
    expect(view.parts("heading")[0]!.getBoundingClientRect().top).toBeGreaterThanOrEqual(view.dock!.getBoundingClientRect().top);
  });

  it("says the count when it changes, and when the last one leaves", async () => {
    const view = await render(<QueueDock items={[]} onRemove={() => {}} />);
    const heard = watchAnnouncements();
    try {
      await view.rerender(<QueueDock items={[queued[0]!]} onRemove={() => {}} />);
      await expect.poll(() => heard.count("1 message queued")).toBe(1);
      await view.rerender(<QueueDock items={queued} onRemove={() => {}} />);
      await expect.poll(() => heard.count("2 messages queued")).toBe(1);
      // A render that leaves the count as it was says nothing more.
      await view.rerender(<QueueDock items={[...queued].reverse()} onRemove={() => {}} />);
      await view.rerender(<QueueDock items={[]} onRemove={() => {}} />);
      await expect.poll(() => heard.count("No messages queued")).toBe(1);
      expect(heard.count("2 messages queued")).toBe(1);
    } finally {
      heard.stop();
    }
  });

  it("still says the count when the app renders again with new labels before it is said", async () => {
    // The page's clock is held, so the wait before an announcement passes only when the test says.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const heard = watchAnnouncements();
    try {
      const view = await render(<QueueDock items={[queued[0]!]} onRemove={() => {}} labels={{ heading: (count) => `${count} queued` }} />);
      await view.rerender(<QueueDock items={queued} onRemove={() => {}} labels={{ heading: (count) => `${count} queued` }} />);
      await act(async () => vi.advanceTimersByTime(500));
      // A new inline heading, as an app that translates passes on every render.
      await view.rerender(<QueueDock items={queued} onRemove={() => {}} labels={{ heading: (count) => `${count} queued` }} />);
      // It waits a moment after the action, so the screen reader first says what the action itself made it say.
      await act(async () => vi.advanceTimersByTime(900));
      expect(heard.count("2 queued")).toBe(0);
      await act(async () => vi.advanceTimersByTime(1100));
      expect(heard.count("2 queued")).toBe(1);
    } finally {
      heard.stop();
      vi.useRealTimers();
    }
  });

  it("says nothing for the messages it mounts with", async () => {
    // The page's clock is held, so the wait before an announcement passes at once.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const heard = watchAnnouncements();
    try {
      const view = await render(<QueueDock items={queued} onRemove={() => {}} />);
      await view.rerender(<QueueDock items={[...queued]} onRemove={() => {}} labels={{ heading: (count) => `${count} waiting` }} />);
      await act(async () => vi.advanceTimersByTime(2000));
      expect(heard.changes.filter((change) => change.text !== "")).toEqual([]);
      // The same clock carries a change through, so the silence above is not the clock's.
      await view.rerender(<QueueDock items={[queued[0]!]} onRemove={() => {}} />);
      await act(async () => vi.advanceTimersByTime(2000));
      expect(heard.count("1 message queued")).toBe(1);
    } finally {
      heard.stop();
      vi.useRealTimers();
    }
  });

  it("hands focus to the next message when one leaves, and to the Composer when the last does", async () => {
    const view = await render(<Dock />);
    await act(async () => view.buttons("remove")[0]!.focus());
    await userEvent.keyboard("{Enter}");
    expect(view.parts("text").map((text) => text.textContent)).toEqual([queued[1]!.text]);
    await expect.poll(() => document.activeElement).toBe(view.buttons("edit")[0]);
    // The last one leaves: focus goes to the Composer under the dock.
    await act(async () => view.buttons("send-now")[0]!.focus());
    await userEvent.keyboard("{Enter}");
    expect(view.dock).toBeNull();
    await expect.poll(() => document.activeElement).toBe(view.host.querySelector("textarea"));
    // With nothing after it, focus goes to the message before it.
    const end = await render(<Dock edit={false} />);
    await act(async () => end.buttons("remove")[1]!.focus());
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.activeElement).toBe(end.buttons("remove")[0]);
  });

  it("takes its words in another language", async () => {
    await render(
      <QueueDock
        items={[queued[0]!]}
        onEdit={() => {}}
        onSendNow={() => {}}
        onRemove={() => {}}
        labels={{ heading: (count) => `${count} en espera`, edit: "Editar", sendNow: "Enviar ya", remove: "Quitar" }}
      />,
    );
    await expect.element(page.getByRole("region", { name: "1 en espera" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Editar “Make one of them vegetarian, please.”" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Enviar ya “Make one of them vegetarian, please.”" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Quitar “Make one of them vegetarian, please.”" })).toBeVisible();
    const view = await render(<QueueDock items={[queued[0]!]} onRemove={() => {}} labels={{ empty: "Nada en espera" }} />);
    const heard = watchAnnouncements();
    try {
      await view.rerender(<QueueDock items={[]} onRemove={() => {}} labels={{ empty: "Nada en espera" }} />);
      await expect.poll(() => heard.count("Nada en espera")).toBe(1);
    } finally {
      heard.stop();
    }
  });

  it("declares edit, send now and remove the person's, each on the button that does it", async () => {
    const view = await render(<QueueDock items={queued} onEdit={() => {}} onSendNow={() => {}} onRemove={() => {}} />);
    expectAxRendered(queueDockAx, view.host);
    expect(queueDockAx.actions.map((action) => [action.id, "personOnly" in action && typeof action.personOnly === "string"])).toEqual([
      ["edit", true],
      ["send-now", true],
      ["remove", true],
    ]);
    expect(queueDockAx.reads.map((read) => read.id)).toEqual(["queue"]);
    for (const entry of [...queueDockAx.reads, ...queueDockAx.actions]) expect(entry.summary).toMatch(/^[A-Z].{8,}\.$/);
  });

  it("says nothing in development with only its own props", async () => {
    await render(<QueueDock items={queued} onEdit={() => {}} onSendNow={() => {}} onRemove={() => {}} labels={{ remove: "Take out" }} className="mb-2" />);
    expect(warn).not.toHaveBeenCalled();
  });

  it("renders in server HTML and hydrates without a mismatch", async () => {
    const node = <QueueDock items={queued} onRemove={() => {}} />;
    const html = renderToString(node);
    expect(html).toContain('data-ouro="queue-dock"');
    expect(html).toContain("2 messages queued");
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    mounted.push(host);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await act(async () => {
      roots.push(hydrateRoot(host, node));
    });
    expect(errors).not.toHaveBeenCalled();
  });

  it("names the fix for a guessed prop in development", async () => {
    // @ts-expect-error messages is not a prop.
    await render(<QueueDock items={queued} onRemove={() => {}} messages={queued} />);
    // @ts-expect-error queue is not a prop.
    await render(<QueueDock items={queued} onRemove={() => {}} queue={queued} />);
    // @ts-expect-error onDelete is not a prop.
    await render(<QueueDock items={queued} onRemove={() => {}} onDelete={() => {}} />);
    // @ts-expect-error onCancel is not a prop.
    await render(<QueueDock items={queued} onRemove={() => {}} onCancel={() => {}} />);
    // @ts-expect-error onSteer is not a prop.
    await render(<QueueDock items={queued} onRemove={() => {}} onSteer={() => {}} />);
    expect(said()).toEqual(
      expect.arrayContaining([
        "[ouro-ui] QueueDock: messages is not a prop; the queued messages are items. Fix: <QueueDock items={[{ id, text }]}>.",
        "[ouro-ui] QueueDock: queue is not a prop; the queued messages are items. Fix: <QueueDock items={[{ id, text }]}>.",
        "[ouro-ui] QueueDock: onDelete is not a prop. Fix: <QueueDock onRemove={(id) => unqueue(id)}>.",
        "[ouro-ui] QueueDock: onCancel is not a prop. Fix: <QueueDock onRemove={(id) => unqueue(id)}>.",
        "[ouro-ui] QueueDock: onSteer is not a prop; sending one at once is onSendNow. Fix: <QueueDock onSendNow={(id) => sendNow(id)}>.",
      ]),
    );
  });

  it("names the fix for an appearance class, and leaves a layout class alone", async () => {
    await render(<QueueDock items={queued} onRemove={() => {}} className="mb-2 bg-card" />);
    expect(said().some((line: string) => line.startsWith("[ouro-ui] QueueDock: ") && line.includes('remove "bg-card"; QueueDock sets its own look from the theme'))).toBe(true);
    expect(said().some((line: string) => line.includes("mb-2"))).toBe(false);
  });
});
