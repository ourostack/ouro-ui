import type { ReactNode } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
let mounted: Element[] = [];

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

const SLOT = "data-ouro-message-list-slot";
const DIVIDER = '[data-slot="message-list-divider"]';

/** Today at the given local hour and minute, moved by whole days. */
const at = (hour: number, minute: number, days = 0) => {
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  date.setDate(date.getDate() + days);
  return date;
};

/** An ISO string, as an app's server would send it. */
const iso = (date: Date) => date.toISOString();

const time = (date: Date) => date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

function chat(dates: readonly Date[], props: { timeDividers?: number | false } = {}): ReactNode {
  return (
    <MessageList label="Conversation" style={{ height: 600 }} {...props}>
      {dates.map((date, index) => (
        <Message key={index} id={`m${index}`} variant="chat" role={index % 2 ? "assistant" : "user"} name={index % 2 ? "Ouro" : "Ana"} time={time(date)} dateTime={iso(date)}>
          {`Message ${index}`}
        </Message>
      ))}
    </MessageList>
  );
}

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return { host, rerender: (next: ReactNode) => act(async () => root.render(next)) };
}

/** Each divider's text, with the key of the message it stands before. */
const dividers = (host: Element) =>
  [...host.querySelectorAll<HTMLElement>(DIVIDER)].map((divider) => ({
    key: divider.closest(`[${SLOT}]`)!.getAttribute(SLOT),
    text: divider.textContent,
    next: divider.nextElementSibling?.id,
  }));

describe("MessageList time dividers", () => {
  it("writes its days and times with formatters it keeps, not ones built or read from the date for each divider", async () => {
    const dates = [at(9, 0, -9), at(9, 0, -4), at(9, 0, -1), at(9, 0)];
    const list = chat(dates);
    await render(list);
    const made = [vi.spyOn(Intl, "DateTimeFormat"), vi.spyOn(Intl, "RelativeTimeFormat")];
    const read = [vi.spyOn(Date.prototype, "toLocaleDateString"), vi.spyOn(Date.prototype, "toLocaleTimeString")];
    try {
      const { host } = await render(list);
      expect(dividers(host)).toHaveLength(4);
      for (const spy of [...made, ...read]) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of [...made, ...read]) spy.mockRestore();
    }
  });

  it("draws a centred divider before the first message, and before one that comes after 15 quiet minutes, never between closer ones", async () => {
    const first = at(9, 0);
    const dates = [first, new Date(+first + 5 * 60_000), new Date(+first + 19 * 60_000), new Date(+first + 34 * 60_000), new Date(+first + 35 * 60_000)];
    const { host } = await render(chat(dates));
    // 19 is 14 minutes after 5, short of 15; 34 is 15 after 19.
    expect(dividers(host).map(({ next }) => next)).toEqual(["m0", "m3"]);
    const divider = host.querySelector<HTMLElement>(DIVIDER)!;
    expect(divider.textContent).toBe(`Today ${time(first)}`);
    // Its day stands out from its time, both in the theme's muted colour, centred across the list.
    expect(Number(getComputedStyle(divider.querySelector("span")!).fontWeight)).toBeGreaterThan(Number(getComputedStyle(divider).fontWeight));
    expect(getComputedStyle(divider).textAlign).toBe("center");
    const box = divider.getBoundingClientRect();
    const list = host.querySelector("[data-ouro-message-list-scroller]")!.getBoundingClientRect();
    expect(Math.abs(box.left - list.left - (list.right - box.right))).toBeLessThanOrEqual(1);
    // A screen reader reads the day and time with the conversation, as a time.
    expect(divider.matches("time")).toBe(true);
    expect(divider.getAttribute("dateTime")).toBe(iso(first));
    expect(divider.getAttribute("aria-hidden")).toBeNull();
  });

  it("reads a time only from a dateTime written as text, so a message without one draws no divider", async () => {
    const { host } = await render(
      <MessageList label="Conversation" style={{ height: 600 }}>
        <Message id="m0" variant="chat" role="user" name="Ana" dateTime={null as unknown as string}>
          Message 0
        </Message>
        <Message id="m1" variant="chat" role="assistant" name="Ouro">
          Message 1
        </Message>
      </MessageList>,
    );
    expect(dividers(host)).toEqual([]);
  });

  it("names the weekday from two to six days back, and the date a week back, on a later day or in another year", async () => {
    const twoDays = at(12, 0, -2);
    const sixDays = at(12, 0, -6);
    const week = at(12, 0, -7);
    const lastYear = new Date(new Date().getFullYear() - 1, 5, 15, 12, 0);
    const tomorrow = at(12, 0, 1);
    const { host } = await render(chat([lastYear, week, sixDays, twoDays, tomorrow]));
    const short = (date: Date, year?: "numeric") => date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year });
    const long = (date: Date) => date.toLocaleDateString(undefined, { weekday: "long" });
    const thisYear = (date: Date) => (date.getFullYear() === new Date().getFullYear() ? undefined : "numeric");
    expect(dividers(host).map(({ text }) => text)).toEqual([
      `${short(lastYear, "numeric")} ${time(lastYear)}`,
      `${short(week, thisYear(week))} ${time(week)}`,
      `${long(sixDays)} ${time(sixDays)}`,
      `${long(twoDays)} ${time(twoDays)}`,
      `${short(tomorrow, thisYear(tomorrow))} ${time(tomorrow)}`,
    ]);
  });

  it("measures the quiet time from the last message with a time, past any without one", async () => {
    const first = at(9, 0);
    const later = new Date(+first + 20 * 60_000);
    const { host } = await render(
      <MessageList label="Conversation" style={{ height: 600 }}>
        <Message id="m0" variant="chat" role="user" name="Ana" time={time(first)} dateTime={iso(first)}>
          Message 0
        </Message>
        <Message id="m1" variant="chat" role="assistant" name="Ouro">
          Message 1
        </Message>
        <Message id="m2" variant="chat" role="user" name="Ana" time={time(later)} dateTime={iso(later)}>
          Message 2
        </Message>
      </MessageList>,
    );
    expect(dividers(host).map(({ next }) => next)).toEqual(["m0", "m2"]);
  });

  it("starts each day with one, saying Yesterday, the weekday within the week, and the date beyond", async () => {
    const weekAgo = at(10, 5, -9);
    const threeDays = at(18, 20, -3);
    const yesterday = at(23, 50, -1);
    const today = at(0, 2);
    const { host } = await render(chat([weekAgo, threeDays, yesterday, today]));
    const texts = dividers(host).map(({ text }) => text);
    const date = weekAgo.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", ...(weekAgo.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
    expect(texts).toEqual([
      `${date} ${time(weekAgo)}`,
      `${threeDays.toLocaleDateString(undefined, { weekday: "long" })} ${time(threeDays)}`,
      `Yesterday ${time(yesterday)}`,
      // Twelve quiet minutes, but a new day.
      `Today ${time(today)}`,
    ]);
  });

  it("takes another quiet gap in minutes, or none with false, and breaks a continued run where it draws", async () => {
    const first = at(9, 0);
    const dates = [first, new Date(+first + 20 * 60_000), new Date(+first + 50 * 60_000)];
    const { host, rerender } = await render(chat(dates, { timeDividers: 30 }));
    expect(dividers(host).map(({ next }) => next)).toEqual(["m0", "m2"]);
    await rerender(chat(dates, { timeDividers: false }));
    expect(host.querySelector(DIVIDER)).toBeNull();
    await rerender(
      <MessageList label="Conversation" style={{ height: 600 }}>
        <Message id="a" variant="chat" role="assistant" name="Ouro" time="9:00 AM" dateTime={iso(first)}>
          Morning
        </Message>
        <Message id="b" variant="chat" role="assistant" name="Ouro" time="9:40 AM" dateTime={iso(dates[2]!)} continued>
          Still there?
        </Message>
      </MessageList>,
    );
    const later = host.querySelector("#b")!;
    expect(later.previousElementSibling?.matches(DIVIDER)).toBe(true);
    // The divider starts a new run: the message shows its avatar and name again.
    expect(later.hasAttribute("data-continued")).toBe(false);
  });

  it("keeps each divider in the slot of the message after it, so a long conversation draws and measures them together", async () => {
    const first = at(0, 0, -2);
    // 300 messages 20 minutes apart: a divider before each.
    const dates = Array.from({ length: 300 }, (_, index) => new Date(+first + index * 20 * 60_000));
    const { host } = await render(chat(dates));
    const slots = [...host.querySelectorAll(`[${SLOT}]`)];
    // Windowed: far fewer drawn than held.
    expect(slots.length).toBeLessThan(100);
    for (const slot of slots) {
      expect(slot.children).toHaveLength(2);
      expect(slot.children[0]!.matches(DIVIDER)).toBe(true);
      expect(slot.children[1]!.matches('[data-ouro="message"]')).toBe(true);
    }
  });

  it("draws none in server HTML, and each after hydration in the reader's own time zone, with no mismatch", async () => {
    const first = at(9, 0);
    const node = chat([first, new Date(+first + 60 * 60_000)]);
    const html = renderToString(node);
    expect(html).not.toContain("message-list-divider");
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    mounted.push(host);
    const recoverable: unknown[] = [];
    await act(async () => void roots.push(hydrateRoot(host, node, { onRecoverableError: (error) => recoverable.push(error) })));
    expect(recoverable).toEqual([]);
    await expect.poll(() => dividers(host).map(({ text }) => text)).toEqual([`Today ${time(first)}`, `Today ${time(new Date(+first + 60 * 60_000))}`]);
  });
});
