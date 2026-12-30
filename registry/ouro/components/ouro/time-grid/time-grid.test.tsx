import axe from "axe-core";
import { createRef, Profiler, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Resizable, ResizableHandle, ResizablePanel } from "@/registry/ouro/components/ouro/resizable/resizable";
import { TimeGrid, type TimeGridEvent, type TimeGridProps } from "@/registry/ouro/components/ouro/time-grid/time-grid";
import { TimeGridNav } from "@/registry/ouro/components/ouro/time-grid/time-grid-parts";
import {
  allDayLanes,
  foldsOf,
  layoutDay,
  lineCount,
  minuteClock,
  stepTo,
  toInstant,
  scrollTimeGrid,
  toastClearance,
  viewDays,
  weekendDays,
  zonedClock,
} from "@/registry/ouro/components/ouro/time-grid/time-grid-styles";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { audit, describeFindings } from "@/registry/ouro/lib/ouro/testing/axe";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import { watchLayoutReads } from "@/registry/ouro/lib/ouro/testing/layout-reads";

// Runs in Chromium and WebKit. The grid's clock reads New York, where March 12, 2026 is a
// Thursday in daylight saving time (UTC-4), and the clock is held at 10:41 that morning.

const zone = "America/New_York";
const now = "2026-03-12T10:41:00-04:00";
const at = (day: number, time: string) => `2026-03-${String(day).padStart(2, "0")}T${time}:00-04:00`;
/** Text with every run of white space (Intl's narrow and thin spaces too) as one plain space. */
const plain = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ");

const roots: Root[] = [];
let mounted: Element[] = [];

const base: TimeGridProps = { label: "Team calendar", date: "2026-03-12", events: [], timeZone: zone, now, className: "h-[30rem]" };

async function render(props: Partial<TimeGridProps> = {}, wrap: (grid: ReactNode) => ReactNode = (grid) => grid) {
  const host = document.createElement("div");
  host.style.width = "1000px";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(wrap(<TimeGrid {...base} {...props} />)));
  // The grid opens scrolled in a resize callback, which runs before the next frame paints.
  await new Promise((done) => requestAnimationFrame(done));
  return {
    host,
    grid: host.querySelector<HTMLElement>('[data-ouro="time-grid"]')!,
    rerender: (next: Partial<TimeGridProps>) => act(async () => root.render(wrap(<TimeGrid {...base} {...next} />))),
  };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  await page.viewport(1280, 800);
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

const warnings = () => warn.mock.calls.map((call: unknown[]) => call[0]);
const events = () => [...document.querySelectorAll<HTMLElement>('[data-ouro="time-grid"] [data-ouro-event-key]')];
const named = (name: string) => events().find((element) => plain(element.getAttribute("aria-label")).includes(name))!;
const titled = (title: string) => events().find((element) => element.getAttribute("aria-label")!.startsWith(`${title}, `))!;
/**
 * Each character of an element's text, as its event draws it: drawn whole inside every box that clips it, not drawn
 * at all (on a line its box leaves out), or cut, partly inside a clipping box as a half line or a clipped word is.
 */
const characters = (element: HTMLElement) => {
  const event = element.closest<HTMLElement>("[data-ouro-event-key]") ?? element;
  const out: { char: string; drawn: boolean; cut: boolean }[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    const boxes: DOMRect[] = [];
    for (let box: HTMLElement | null = text.parentElement; box && box !== event.parentElement; box = box.parentElement) {
      if (getComputedStyle(box).overflow !== "visible") boxes.push(box.getBoundingClientRect());
    }
    for (let index = 0; index < text.data.length; index++) {
      if (!text.data[index]!.trim()) continue;
      const range = document.createRange();
      range.setStart(text, index);
      range.setEnd(text, index + 1);
      const r = range.getBoundingClientRect();
      const inside = boxes.every((b) => r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5);
      const outside = boxes.some((b) => r.right <= b.left + 0.5 || r.left >= b.right - 0.5 || r.top >= b.bottom - 0.5 || r.bottom <= b.top + 0.5);
      out.push({ char: text.data[index]!, drawn: inside, cut: !inside && !outside });
    }
  }
  return out;
};
/** What an element's event draws of its text. */
const drawnText = (element: HTMLElement) => characters(element).filter((c) => c.drawn).map((c) => c.char).join("");
/** The events that cut their text: a character partly drawn, or a line ended in "…" (a narrow card, at most 5.25rem wide, may end an overlong word with one). */
const cutEvents = () =>
  events()
    .filter((event) => characters(event).some((c) => c.cut) || [...event.querySelectorAll("*")].some((el) => (getComputedStyle(el).textOverflow === "ellipsis" && el.getBoundingClientRect().width > 84) || getComputedStyle(el).webkitLineClamp !== "none"))
    .map((event) => event.getAttribute("aria-label"));
const dayLists = () => [...document.querySelectorAll<HTMLElement>('[data-ouro-time-grid-body] ul[role="list"]')];
const viewport = () => document.querySelector<HTMLElement>('[data-ouro="time-grid"] [data-scroll-viewport]')!;
/** A range as the grid writes one across days, which browsers word differently ("Tuesday, March 10 at 9:00 AM"). */
const acrossDays = (start: string, end: string) =>
  plain(new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: zone }).formatRange(new Date(start), new Date(end)));
/** Where an event's piece sits in its day, in hours: its top and its height (with the 2px gap below it). */
const hours = (element: Element) => {
  const item = element.closest("li")!;
  return [item.offsetTop / 48, (item.offsetHeight + 2) / 48];
};
const press = async (keys: string) => {
  await userEvent.keyboard(keys);
  await act(async () => {});
};

const forum: TimeGridEvent = { id: "forum", title: "Architecture forum", start: at(12, "10:00"), end: at(12, "11:00"), status: "unanswered", description: "Main auditorium" };
const focus: TimeGridEvent = { id: "focus", title: "Focus time", start: at(12, "10:30"), end: at(12, "12:00"), tone: "secondary" };
const standup: TimeGridEvent = { id: "standup", title: "Standup", start: at(11, "09:30"), end: at(11, "09:45") };
/** An hour each morning, Sunday the 8th to Saturday the 14th, and a holiday on the Friday. */
const everyDay: TimeGridEvent[] = [
  ...[8, 9, 10, 11, 12, 13, 14].map((day) => ({ id: `morning-${day}`, title: "Morning", start: at(day, "08:00"), end: at(day, "09:00") })),
  { id: "holiday", title: "Holiday", start: "2026-03-13" },
];
const demo: TimeGridEvent = { id: "demo", title: "Demo day", start: at(13, "13:00"), end: at(13, "15:00"), tone: "success" };

describe("TimeGrid date and layout math", () => {
  it("clears a slot of a toast only when the toast is in the lower half and overlaps it, to the exact pixel", () => {
    const slot = { top: 600, bottom: 640, left: 10, right: 110 };
    const toast = { top: 640, bottom: 760, left: 0, right: 400 };
    expect(toastClearance(slot, toast, 800)).toBe(168);
    expect(toastClearance(slot, { ...toast, top: 647 }, 800)).toBe(161);
    expect(toastClearance(slot, { ...toast, top: 648 }, 800)).toBe(0);
    const high = { top: 380, bottom: 420, left: 10, right: 110 };
    expect(toastClearance(high, { ...toast, top: 400, bottom: 520 }, 800)).toBe(0);
    expect(toastClearance(high, { ...toast, top: 401, bottom: 520 }, 800)).toBe(407);
    expect(toastClearance({ ...slot, top: 760, bottom: 800 }, { ...toast, top: 740 }, 800)).toBe(0);
    expect(toastClearance({ ...slot, top: 759, bottom: 800 }, { ...toast, top: 740 }, 800)).toBe(68);
    expect(toastClearance(slot, { ...toast, left: 110 }, 800)).toBe(0);
    expect(toastClearance(slot, { ...toast, left: 109 }, 800)).toBe(168);
    expect(toastClearance(slot, { ...toast, left: 0, right: 10 }, 800)).toBe(0);
    expect(toastClearance(slot, { ...toast, left: 0, right: 11 }, 800)).toBe(168);
  });

  it("folds the events a day has no room for, at the exact widths where each fold starts", () => {
    const three = layoutDay([
      { key: "a", start: 600, end: 660 },
      { key: "b", start: 600, end: 660 },
      { key: "c", start: 600, end: 660 },
    ]);
    const split = (width: number) => foldsOf(three, width).map((fold) => [fold.shown.map((placed) => placed.key), fold.folded.map((placed) => placed.key), fold.shown.map((placed) => placed.columns)]);
    expect(split(12.5)).toEqual([]);
    expect(split(12.49)).toEqual([[["a", "b"], ["c"], [2, 2]]]);
    expect(split(11.5)).toEqual([[["a", "b"], ["c"], [2, 2]]]);
    expect(split(11.49)).toEqual([[["a"], ["b", "c"], [1]]]);
    expect(split(8.5)).toEqual([[["a"], ["b", "c"], [1]]]);
    // The first event stays while it keeps a step's width beside the chip's strip; narrower, the whole stack folds into one count.
    expect(split(5)).toEqual([[["a"], ["b", "c"], [1]]]);
    expect(split(4.99)).toEqual([[[], ["a", "b", "c"], []]]);
    // A wider chip strip, as a touch screen draws it, leaves a column fewer in the same width.
    expect(foldsOf(three, 11.5, 2.75).map((fold) => fold.shown.map((placed) => placed.key))).toEqual([["a"]]);
    // A lone event is never folded, and an event's span stays inside the columns that show.
    expect(foldsOf(layoutDay([{ key: "x", start: 0, end: 60 }]), 2)).toEqual([]);
    const spread = layoutDay([
      { key: "a", start: 0, end: 120 },
      { key: "b", start: 60, end: 90 },
      { key: "c", start: 60, end: 90 },
    ]);
    expect(foldsOf(spread, 11.5)[0]!.shown.map((placed) => [placed.key, placed.span, placed.columns])).toEqual([["a", 1, 2], ["b", 1, 2]]);
  });

  it("keeps a stack's first event, the earliest and then the longest, in a day at the minimum, folding only the rest", () => {
    const stack = layoutDay([
      { key: "later", start: 570, end: 630 },
      { key: "short", start: 540, end: 600 },
      { key: "first", start: 540, end: 660 },
    ]);
    const split = foldsOf(stack, 6.5, 2.125).map((fold) => [fold.shown.map((placed) => placed.key), fold.folded.map((placed) => placed.key)]);
    expect(split).toEqual([[["first"], ["short", "later"]]]);
  });

  it("folds a stack of two where it cannot give both their minimum, and clips a span to the columns that show", () => {
    const two = layoutDay([
      { key: "a", start: 0, end: 60 },
      { key: "b", start: 0, end: 60 },
    ]);
    expect(foldsOf(two, 9.4).map((fold) => [fold.shown.map((placed) => placed.key), fold.folded.map((placed) => placed.key)])).toEqual([[["a"], ["b"]]]);
    expect(foldsOf(two, 9.5)).toEqual([]);
    const wide = layoutDay([
      { key: "a", start: 0, end: 120 },
      { key: "b", start: 0, end: 60 },
      { key: "c", start: 0, end: 60 },
      { key: "d", start: 60, end: 120 },
    ]);
    const placedD = wide.find((placed) => placed.key === "d")!;
    expect([placedD.column, placedD.span]).toEqual([1, 2]);
    expect(foldsOf(wide, 11.5)[0]!.shown.find((placed) => placed.key === "d")!.span).toBe(1);
  });

  it("lays overlapping events side by side, spreading each over the columns free beside it", () => {
    expect(
      layoutDay([
        { key: "a", start: 600, end: 660 },
        { key: "b", start: 630, end: 720 },
        { key: "c", start: 660, end: 690 },
        { key: "d", start: 800, end: 860 },
      ]),
    ).toEqual([
      { key: "a", top: 600, bottom: 660, end: 660, column: 0, span: 1, columns: 2 },
      { key: "b", top: 630, bottom: 720, end: 720, column: 1, span: 1, columns: 2 },
      { key: "c", top: 660, bottom: 690, end: 690, column: 0, span: 1, columns: 2 },
      { key: "d", top: 800, bottom: 860, end: 860, column: 0, span: 1, columns: 1 },
    ]);
    // c sits under a in the first column, and b, which a overlaps, keeps the second; e spreads
    // over both columns once nothing overlaps it in the second.
    expect(
      layoutDay([
        { key: "a", start: 0, end: 120 },
        { key: "b", start: 60, end: 90 },
        { key: "e", start: 90, end: 110 },
      ]),
    ).toEqual([
      { key: "a", top: 0, bottom: 120, end: 120, column: 0, span: 1, columns: 2 },
      { key: "b", top: 60, bottom: 90, end: 90, column: 1, span: 1, columns: 2 },
      { key: "e", top: 90, bottom: 120, end: 120, column: 1, span: 1, columns: 2 },
    ]);
    expect(
      layoutDay([
        { key: "long", start: 540, end: 720 },
        { key: "short", start: 540, end: 570 },
        { key: "late", start: 600, end: 660 },
      ]),
    ).toEqual([
      { key: "long", top: 540, bottom: 720, end: 720, column: 0, span: 1, columns: 2 },
      { key: "short", top: 540, bottom: 570, end: 570, column: 1, span: 1, columns: 2 },
      { key: "late", top: 600, bottom: 660, end: 660, column: 1, span: 1, columns: 2 },
    ]);
  });

  it("orders events that start together longest first, and starts a new group where the last one ends", () => {
    for (const items of [
      [
        { key: "short", start: 540, end: 570 },
        { key: "long", start: 540, end: 720 },
      ],
      [
        { key: "long", start: 540, end: 720 },
        { key: "short", start: 540, end: 570 },
      ],
    ]) {
      expect(layoutDay(items).map(({ key, column }) => [key, column])).toEqual([
        ["long", 0],
        ["short", 1],
      ]);
    }
    expect(
      layoutDay([
        { key: "a", start: 0, end: 60 },
        { key: "b", start: 0, end: 60 },
        { key: "c", start: 60, end: 90 },
      ]),
    ).toEqual([
      { key: "a", top: 0, bottom: 60, end: 60, column: 0, span: 1, columns: 2 },
      { key: "b", top: 0, bottom: 60, end: 60, column: 1, span: 1, columns: 2 },
      { key: "c", top: 60, bottom: 90, end: 90, column: 0, span: 1, columns: 1 },
    ]);
    // x spreads into the third column, whose events end before it starts or start after it ends.
    expect(
      layoutDay([
        { key: "a", start: 0, end: 120 },
        { key: "b", start: 0, end: 30 },
        { key: "w", start: 0, end: 30 },
        { key: "x", start: 30, end: 60 },
        { key: "z", start: 60, end: 120 },
        { key: "y", start: 90, end: 120 },
      ]).map(({ key, column, span }) => [key, column, span]),
    ).toEqual([
      ["a", 0, 1],
      ["b", 1, 1],
      ["w", 2, 1],
      ["x", 1, 2],
      ["z", 1, 1],
      ["y", 2, 1],
    ]);
    // e spreads into the third column, whose events end before it starts.
    expect(
      layoutDay([
        { key: "a", start: 0, end: 120 },
        { key: "b", start: 0, end: 60 },
        { key: "c", start: 0, end: 30 },
        { key: "d", start: 30, end: 60 },
        { key: "e", start: 60, end: 120 },
      ]).map(({ key, column, span, columns }) => [key, column, span, columns]),
    ).toEqual([
      ["a", 0, 1, 3],
      ["b", 1, 1, 3],
      ["c", 2, 1, 3],
      ["d", 2, 1, 3],
      ["e", 1, 2, 3],
    ]);
  });

  it("takes half an hour of its column for an event under 20 minutes, and draws it to its true length, a minute at least", () => {
    expect(
      layoutDay([
        { key: "short", start: 600, end: 619 },
        { key: "point", start: 700, end: 700 },
        { key: "long", start: 800, end: 820 },
      ]).map(({ key, top, bottom, end }) => [key, top, bottom, end]),
    ).toEqual([
      ["short", 600, 630, 619],
      ["point", 700, 730, 701],
      ["long", 800, 830, 830],
    ]);
  });

  it("draws an event at least half an hour tall, never past midnight, and spreads it where its neighbours end", () => {
    expect(
      layoutDay([
        { key: "a", start: 600, end: 610 },
        { key: "b", start: 615, end: 700 },
        { key: "late", start: 1430, end: 1440 },
      ]),
    ).toEqual([
      { key: "a", top: 600, bottom: 630, end: 610, column: 0, span: 1, columns: 2 },
      { key: "b", top: 615, bottom: 700, end: 700, column: 1, span: 1, columns: 2 },
      { key: "late", top: 1430, bottom: 1440, end: 1440, column: 0, span: 1, columns: 1 },
    ]);
    expect(
      layoutDay([
        { key: "a", start: 0, end: 60 },
        { key: "b", start: 0, end: 30 },
        { key: "c", start: 0, end: 30 },
        { key: "d", start: 30, end: 60 },
      ]),
    ).toEqual([
      { key: "a", top: 0, bottom: 60, end: 60, column: 0, span: 1, columns: 3 },
      { key: "b", top: 0, bottom: 30, end: 30, column: 1, span: 1, columns: 3 },
      { key: "c", top: 0, bottom: 30, end: 30, column: 2, span: 1, columns: 3 },
      { key: "d", top: 30, bottom: 60, end: 60, column: 1, span: 2, columns: 3 },
    ]);
  });

  it("stacks all-day events in the first row free across their days", () => {
    expect(
      allDayLanes([
        { key: "b", first: 2, last: 3 },
        { key: "a", first: 0, last: 2 },
        { key: "c", first: 3, last: 3 },
        { key: "d", first: 0, last: 0 },
      ]),
    ).toEqual([
      { key: "a", first: 0, last: 2, lane: 0 },
      { key: "d", first: 0, last: 0, lane: 1 },
      { key: "b", first: 2, last: 3, lane: 1 },
      { key: "c", first: 3, last: 3, lane: 0 },
    ]);
  });

  it("stacks all-day events that start together longest first", () => {
    for (const items of [
      [
        { key: "one", first: 1, last: 1 },
        { key: "three", first: 1, last: 3 },
      ],
      [
        { key: "three", first: 1, last: 3 },
        { key: "one", first: 1, last: 1 },
      ],
    ]) {
      expect(allDayLanes(items).map(({ key, lane }) => [key, lane])).toEqual([
        ["three", 0],
        ["one", 1],
      ]);
    }
  });

  it("counts the lines an event's height holds", () => {
    expect([15, 30, 44, 45, 60, 90, 120].map((minutes) => lineCount(minutes))).toEqual([1, 1, 1, 2, 2, 4, 5]);
    // At a taller hour, the same minutes hold more lines.
    expect([15, 30, 60].map((minutes) => lineCount(minutes, 80))).toEqual([1, 2, 4]);
  });

  it("finds the week's days from the locale, without its weekend for a work week", () => {
    expect(viewDays("2026-03-12", "day", "en-US")).toEqual(["2026-03-12"]);
    expect(viewDays("2026-03-12", "week", "en-US")).toEqual(["2026-03-08", "2026-03-09", "2026-03-10", "2026-03-11", "2026-03-12", "2026-03-13", "2026-03-14"]);
    expect(viewDays("2026-03-08", "week", "en-GB")).toEqual(["2026-03-02", "2026-03-03", "2026-03-04", "2026-03-05", "2026-03-06", "2026-03-07", "2026-03-08"]);
    expect(viewDays("2026-03-12", "work-week", "en-US")).toEqual(["2026-03-09", "2026-03-10", "2026-03-11", "2026-03-12", "2026-03-13"]);
    expect(viewDays("2026-03-12", "work-week", "ar-EG")).toEqual(["2026-03-08", "2026-03-09", "2026-03-10", "2026-03-11", "2026-03-12"]);
    expect(weekendDays("en-US")).toEqual([6, 0]);
    expect(weekendDays("ar-EG")).toEqual([5, 6]);
    // India's weekend is Sunday alone, where the browser knows it (Chromium does).
    const india = new Intl.Locale("hi-IN") as Intl.Locale & { getWeekInfo?: () => { weekend: number[] }; weekInfo?: { weekend: number[] } };
    const known = india.getWeekInfo?.() ?? india.weekInfo;
    expect(weekendDays("hi-IN")).toEqual(known ? [0] : [6, 0]);
  });

  it("reads the weekend from the region where the browser has no week information", () => {
    const proto = Intl.Locale.prototype as unknown as Record<string, unknown>;
    const saved = ["getWeekInfo", "weekInfo"].map((name) => [name, Object.getOwnPropertyDescriptor(proto, name)] as const);
    try {
      for (const [name] of saved) Object.defineProperty(proto, name, { configurable: true, get: () => undefined, set: () => {} });
      expect(weekendDays("en-US")).toEqual([6, 0]);
      expect(weekendDays("ar-EG")).toEqual([5, 6]);
    } finally {
      for (const [name, descriptor] of saved) {
        if (descriptor) Object.defineProperty(proto, name, descriptor);
        else delete proto[name];
      }
    }
  });

  it("reads and writes a time zone's wall clock, across a daylight saving change", () => {
    const newYork = zonedClock(zone);
    expect(newYork.at(Date.parse("2026-03-12T14:41:00Z"))).toEqual({ day: "2026-03-12", minutes: 641 });
    expect(newYork.at(Date.parse("2026-03-13T03:30:00Z"))).toEqual({ day: "2026-03-12", minutes: 1410 });
    expect(newYork.instant("2026-03-12", 641).toISOString()).toBe("2026-03-12T14:41:00.000Z");
    // March 8 springs forward at 2 AM: 1 AM is UTC-5, 3 AM is UTC-4.
    expect(newYork.instant("2026-03-08", 60).toISOString()).toBe("2026-03-08T06:00:00.000Z");
    expect(newYork.instant("2026-03-08", 180).toISOString()).toBe("2026-03-08T07:00:00.000Z");
    expect(zonedClock("Asia/Tokyo").instant("2026-03-12", 0).toISOString()).toBe("2026-03-11T15:00:00.000Z");
  });

  it("reads instants, and nothing that is not one", () => {
    expect(toInstant("2026-03-12T10:00:00Z")?.toISOString()).toBe("2026-03-12T10:00:00.000Z");
    expect(toInstant(0)?.getTime()).toBe(0);
    expect(toInstant("soon")).toBeNull();
  });

  it("moves through events in time order and across days with the arrow keys", () => {
    const pieces = [
      { key: "all", day: 0, start: -1 },
      { key: "a", day: 0, start: 540 },
      { key: "b", day: 0, start: 900 },
      { key: "c", day: 2, start: 600 },
      { key: "d", day: 2, start: 840 },
    ];
    expect(stepTo(pieces, "a", "ArrowDown", false)).toBe("b");
    expect(stepTo(pieces, "a", "ArrowUp", false)).toBe("all");
    expect(stepTo(pieces, "all", "ArrowUp", false)).toBeUndefined();
    expect(stepTo(pieces, "d", "ArrowDown", false)).toBeUndefined();
    expect(stepTo(pieces, "c", "Home", false)).toBe("all");
    expect(stepTo(pieces, "a", "End", false)).toBe("d");
    expect(stepTo(pieces, "b", "ArrowRight", false)).toBe("d");
    expect(stepTo(pieces, "a", "ArrowRight", false)).toBe("c");
    expect(stepTo(pieces, "c", "ArrowLeft", false)).toBe("a");
    expect(stepTo(pieces, "d", "ArrowLeft", false)).toBe("b");
    expect(stepTo(pieces, "a", "ArrowLeft", true)).toBe("c");
    expect(stepTo(pieces, "c", "ArrowRight", true)).toBe("a");
    expect(stepTo(pieces, "a", "ArrowLeft", false)).toBeUndefined();
    expect(stepTo(pieces, "c", "ArrowRight", false)).toBeUndefined();
    expect(stepTo(pieces, "a", "Enter", false)).toBeUndefined();
    // Two events as near in time on the next day: the earlier.
    expect(stepTo([{ key: "x", day: 0, start: 600 }, { key: "early", day: 1, start: 540 }, { key: "late", day: 1, start: 660 }], "x", "ArrowRight", false)).toBe("early");
  });

  it("keeps one clock for every grid, moved on at each minute and stopped when the last one goes", () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-03-12T14:41:30Z"));
    const clock = minuteClock();
    expect(clock.read()).toBe(0);
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = clock.subscribe(first);
    const stopSecond = clock.subscribe(second);
    expect(clock.read()).toBe(Date.parse("2026-03-12T14:41:30Z"));
    vi.advanceTimersByTime(29_999);
    expect(first).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(clock.read()).toBe(Date.parse("2026-03-12T14:42:00Z"));
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 1]);
    vi.advanceTimersByTime(60_000);
    expect(clock.read()).toBe(Date.parse("2026-03-12T14:43:00Z"));
    stopFirst();
    vi.advanceTimersByTime(60_000);
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([2, 3]);
    stopSecond();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("TimeGrid", () => {
  it("draws every overlapping event, with no chip, until the browser has measured a day", () => {
    const events = Array.from({ length: 4 }, (_, index) => ({ id: `e${index}`, title: `Sync ${index}`, start: "2026-03-12T10:00:00Z", end: "2026-03-12T11:00:00Z" }));
    const html = renderToString(<TimeGrid {...base} timeZone="UTC" view="day" events={events} />);
    expect(html.match(/data-ouro-event-key/g)).toHaveLength(4);
    expect(html).not.toContain("time-grid-more");
  });

  async function firstFrame(listed: TimeGridProps["events"]) {
    await page.viewport(1280, 400);
    const host = document.createElement("div");
    host.style.width = "1000px";
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    flushSync(() => root.render(<TimeGrid {...base} events={listed} />));
  }
  const late = (count: number) => Array.from({ length: count }, (_, index) => {
      const minutes = 18 * 60 + index * 30;
      const time = (total: number) => `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
      return { id: `late${index}`, title: `Late ${index}`, start: at(12, time(minutes)), end: at(12, time(minutes + 30)) };
    });
  const morning = { id: "morning", title: "Morning", start: at(12, "09:00"), end: at(12, "10:00") };

  it("draws a batch of events past the first screen a task after the grid, and the events on it at once", async () => {
    await page.viewport(1280, 400);
    // Server HTML and hydration draw every event regardless of viewport height so hydration matches SSR.
    const ssr = renderToString(<TimeGrid {...base} events={[morning, ...late(9)]} />);
    expect(ssr.match(/data-ouro-event-key/g)).toHaveLength(10);
    // Before any week grid has measured, defaultMeasure provides finite hourPx/dayRem even if min-hour cannot be read yet.
    const { getPropertyValue } = CSSStyleDeclaration.prototype;
    const spy = vi.spyOn(CSSStyleDeclaration.prototype, "getPropertyValue").mockImplementation(function (this: CSSStyleDeclaration, name: string) {
      return name === "--ouro-time-grid-min-hour" ? "" : getPropertyValue.call(this, name);
    });
    try {
      await firstFrame([morning, ...late(9)]);
      expect(events().map((element) => element.getAttribute("aria-label")!.split(",")[0])).toEqual(["Morning"]);
    } finally {
      spy.mockRestore();
    }
    await expect.poll(() => events()).toHaveLength(10);
  });

  it("keeps a timed event's words whole, truncating an overlong word with an ellipsis in a narrow card", async () => {
    await render({ events: [{ id: "long", title: "Supercalifragilisticexpialidocious", start: at(12, "10:00"), end: at(12, "11:00") }] });
    const chip = named("Supercalifragilisticexpialidocious");
    const style = getComputedStyle(chip);
    expect(style.overflowWrap).toBe("normal");
    expect(style.wordBreak).toBe("normal");
    const title = [...chip.querySelectorAll<HTMLElement>("span")].find((span) => span.textContent === "Supercalifragilisticexpialidocious")!;
    for (let box = title.parentElement; box && box !== chip; box = box.parentElement) {
      if (box.className.includes("@container/text")) box.style.width = "4rem";
    }
    expect(getComputedStyle(title).textOverflow).toBe("ellipsis");
  });

  it("draws a week of days from the locale's first day, each a list named by its date, today marked", async () => {
    const { grid } = await render({ events: everyDay });
    expect(grid.dataset.view).toBe("week");
    expect(dayLists().map((list) => list.getAttribute("aria-label"))).toEqual([
      "Sunday, March 8",
      "Monday, March 9",
      "Tuesday, March 10",
      "Wednesday, March 11",
      "Thursday, March 12",
      "Friday, March 13",
      "Saturday, March 14",
    ]);
    expect(dayLists().map((list) => list.getAttribute("aria-current"))).toEqual([null, null, null, null, "date", null, null]);
    const heads = [...grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-head] > [aria-hidden]")];
    expect(heads.map((head) => head.textContent)).toEqual(["", "8Sun", "9Mon", "10Tue", "11Wed", "12Thu", "13Fri", "14Sat", "All day"]);
    expect(heads.map((head) => head.dataset.today)).toEqual([undefined, undefined, undefined, undefined, undefined, "", undefined, undefined, undefined]);
    expect(grid.querySelector("[data-scroll-viewport]")!.getAttribute("aria-label")).toBe("Team calendar");
    expect(grid.querySelector('[data-ouro-time-grid-head] ul[role="list"]')!.getAttribute("aria-label")).toBe("All day");
  });

  it("shows the work week without the weekend, or one day", async () => {
    const { rerender } = await render({ view: "work-week", events: everyDay });
    expect(dayLists().map((list) => list.getAttribute("aria-label"))).toEqual(["Monday, March 9", "Tuesday, March 10", "Wednesday, March 11", "Thursday, March 12", "Friday, March 13"]);
    await rerender({ view: "day", date: "2026-03-14", events: everyDay });
    expect(dayLists().map((list) => list.getAttribute("aria-label"))).toEqual(["Saturday, March 14"]);
    expect(document.querySelector('[data-ouro="time-grid"]')!.getAttribute("data-view")).toBe("day");
  });

  it("writes day names, hours and times in the locale", async () => {
    const { grid, rerender } = await render({ locale: "de-DE", view: "day", events: [forum], allDayLabel: "Ganztägig" });
    expect(dayLists()[0]!.getAttribute("aria-label")).toBe("Donnerstag, 12. März");
    expect(plain(grid.querySelector("[data-ouro-time-grid-body] > [aria-hidden] span")!.textContent)).toBe("01 Uhr");
    const shownRange = new Intl.DateTimeFormat("de-DE", { hour: "numeric", minute: "2-digit", timeZone: zone }).formatRange(new Date(forum.start), new Date(forum.end!));
    expect(plain(named("Donnerstag").getAttribute("aria-label"))).toBe(plain(`Architecture forum, ${shownRange}, Donnerstag, needs your answer, Main auditorium`));
    expect(plain(grid.querySelector("[data-ouro-time-grid-now-label]")!.textContent)).toBe("10:41");
    await rerender({ locale: "de-DE", view: "day", events: [forum, { id: "free", title: "Feiertag", start: "2026-03-12", end: "2026-03-13" }], allDayLabel: "Ganztägig" });
    expect(grid.querySelector("[data-ouro-time-grid-head]")!.textContent).toContain("Ganztägig");
    // The now label drops AM and PM, before the time or after it.
    await render({ locale: "ko-KR", view: "day" });
    expect(plain(document.querySelectorAll("[data-ouro-time-grid-now-label]")[1]!.textContent)).toBe("10:41");
    await render({ locale: "ja-JP", view: "day" });
    expect(document.querySelectorAll('[data-ouro="time-grid"]')[2]!.querySelector("[data-ouro-time-grid-head] span span")!.textContent).toBe("12");
    // British dates write "09/03/2026"; the header's day number is still "9".
    await render({ locale: "en-GB", view: "day", date: "2026-03-09" });
    expect(document.querySelectorAll('[data-ouro="time-grid"]')[3]!.querySelector("[data-ouro-time-grid-head] span span")!.textContent).toBe("9");
  });

  it("draws a hairline border at every half hour of the day, the half hours at half strength, with no gradient", async () => {
    const { grid } = await render({ view: "day" });
    const lines = [...grid.querySelectorAll<HTMLElement>('[data-slot="time-grid-lines"] > [data-slot="time-grid-line"]')];
    expect(lines).toHaveLength(24);
    const step = lines[23]!.offsetTop / 23;
    expect(step).toBeGreaterThan(1);
    // The half-hour line is the hour line's ::after, 1px short of half an hour past it (the hour line's own border).
    const half = (line: HTMLElement) => getComputedStyle(line, "::after");
    lines.forEach((line, index) => {
      const style = getComputedStyle(line);
      expect(style.backgroundImage).toBe("none");
      expect(style.borderTopWidth).toBe("1px");
      expect(Math.abs(line.offsetTop - index * step)).toBeLessThanOrEqual(1.5);
      expect(half(line).borderTopWidth).toBe("1px");
      expect(half(line).backgroundImage).toBe("none");
      expect(Math.abs(parseFloat(half(line).top) - (step / 2 - 1))).toBeLessThanOrEqual(1.5);
      expect(half(line).borderTopColor).toBe(half(lines[0]!).borderTopColor);
    });
    const probe = document.createElement("div");
    probe.style.borderTop = "1px solid var(--border)";
    grid.append(probe);
    const full = getComputedStyle(probe).borderTopColor;
    probe.remove();
    expect(getComputedStyle(lines[0]!).borderTopColor).toBe(full);
    expect(half(lines[0]!).borderTopColor).not.toBe(full);
  });

  it("draws the hour lines once across the days, from the gutter's edge to the end, not once per day", async () => {
    const { grid } = await render({ view: "week" });
    const days = grid.querySelectorAll('[data-slot="time-grid-day"]');
    expect(days.length).toBeGreaterThan(1);
    expect(grid.querySelectorAll('[data-slot="time-grid-lines"]')).toHaveLength(1);
    expect(grid.querySelectorAll('[data-slot="time-grid-line"]')).toHaveLength(24);
    const lines = grid.querySelector<HTMLElement>('[data-slot="time-grid-line"]')!.getBoundingClientRect();
    expect(Math.abs(lines.left - days[0]!.getBoundingClientRect().left)).toBeLessThanOrEqual(1);
    expect(Math.abs(lines.right - days[days.length - 1]!.getBoundingClientRect().right)).toBeLessThanOrEqual(1);
  });

  it("places each event by its times on the grid's clock, and moves it with the time zone", async () => {
    const { rerender } = await render({ view: "day", events: [forum] });
    const place = () => named("Thursday").closest("li")!.style;
    expect(hours(named("Thursday"))).toEqual([10, 1]);
    expect(place().insetInlineStart).toBe("0%");
    expect(place().width).toBe("100%");
    await rerender({ view: "day", events: [forum], timeZone: "Europe/London" });
    expect(hours(named("Thursday"))).toEqual([14, 1]);
    expect(plain(named("Thursday").getAttribute("aria-label"))).toBe("Architecture forum, 2:00 – 3:00 PM, Thursday, needs your answer, Main auditorium");
  });

  it("words an event's time range once and reuses it across renders, until its time zone changes the wording", async () => {
    const probe: TimeGridEvent = { id: "probe", title: "Cache probe", start: at(12, "13:17"), end: at(12, "14:23") };
    const formatRange = vi.spyOn(Intl.DateTimeFormat.prototype, "formatRange");
    const { rerender } = await render({ view: "day", events: [probe] });
    const first = formatRange.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    await rerender({ view: "day", events: [probe], now: "2026-03-12T10:42:00-04:00" });
    expect(formatRange.mock.calls.length).toBe(first);
    await rerender({ view: "day", events: [probe], timeZone: "Europe/London" });
    expect(formatRange.mock.calls.length).toBeGreaterThan(first);
    expect(plain(named("Cache probe").getAttribute("aria-label"))).toContain("5:17 – 6:23 PM");
    formatRange.mockRestore();
  });

  it("lays a day out for the width it has now after the view changes without a remount", async () => {
    const stack = [
      { id: "a", title: "Design review", start: at(10, "11:00"), end: at(10, "12:00") },
      { id: "b", title: "Pairing with Jo", start: at(10, "11:30"), end: at(10, "13:00") },
      { id: "c", title: "Venue sync", start: at(10, "11:45"), end: at(10, "12:30") },
    ];
    const { rerender } = await render({ view: "week", events: stack }, (grid) => <div style={{ width: "1200px" }}>{grid}</div>);
    const width = () => titled("Design review").closest("li")!.getBoundingClientRect().width;
    await rerender({ view: "work-week", events: stack });
    let last = -1;
    await expect.poll(() => { const stable = width() === last; last = width(); return stable && document.getAnimations().length === 0; }).toBe(true);
    const switched = width();
    await act(async () => roots.splice(0).forEach((root) => root.unmount()));
    mounted.pop()!.remove();
    await render({ view: "work-week", events: stack }, (grid) => <div style={{ width: "1200px" }}>{grid}</div>);
    await expect.poll(() => width()).toBeCloseTo(switched, 0);
  });

  it("shares a day's width between overlapping events", async () => {
    await render({ view: "day", events: [forum, focus] });
    const [first, second] = [forum, focus].map((event) => titled(event.title).closest("li")!.getBoundingClientRect()) as [DOMRect, DOMRect];
    expect(second.left - first.left).toBeCloseTo(first.width, 0);
    expect(second.width).toBeCloseTo(first.width, 0);
  });

  it("steps overlapping events over one another in a day too narrow to split, so each keeps a readable width", async () => {
    const third = { id: "third", title: "Third", start: at(12, "10:15"), end: at(12, "11:15") };
    const lone = { id: "lone", title: "Lone", start: at(12, "15:00"), end: at(12, "16:00") };
    await render({ view: "day", events: [forum, focus, third, lone] }, (grid) => <div style={{ width: "272px" }}>{grid}</div>);
    // The steps are meant, so each stepped event says it may overlap and why; an event that overlaps none says nothing of it.
    const allowsOverlap = (title: string) => (titled(title).closest("li")!.getAttribute("data-ouro-allow") ?? "").split(" ").includes("overlap");
    expect([forum, focus, third, lone].map((event) => allowsOverlap(event.title))).toEqual([true, true, true, false]);
    expect(titled(forum.title).closest("li")!.getAttribute("data-ouro-allow-why")).toMatch(/step over one another/);
    expect(titled(lone.title).closest("li")!.getAttribute("data-ouro-allow-why")).toMatch(/^An event sits where its time puts it, so events that start and end together touch\. /);
    const widths = () => [forum, focus, third].map((event) => titled(event.title).closest("li")!.getBoundingClientRect().width);
    let last: number[] = [];
    await expect
      .poll(() => {
        const stable = widths().every((width, index) => width === last[index]);
        last = widths();
        return stable;
      })
      .toBe(true);
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    for (const width of widths()) expect(width).toBeGreaterThanOrEqual(6.5 * rem - 1);
    const day = titled(forum.title).closest("ul")!.getBoundingClientRect();
    for (const event of [forum, focus, third]) expect(titled(event.title).closest("li")!.getBoundingClientRect().right).toBeLessThanOrEqual(day.right + 1);
    // An event's words end where the next one steps over it, so they are never drawn beneath it.
    const items = [forum, focus, third].map((event) => titled(event.title).closest("li")!);
    for (const item of items) {
      const left = item.getBoundingClientRect().left;
      const next = Math.min(...items.map((other) => other.getBoundingClientRect().left).filter((other) => other > left + 1));
      if (next === Infinity) continue;
      const words = item.querySelector<HTMLElement>("span.flex-none")!;
      const content = words.getBoundingClientRect().right;
      expect(content).toBeLessThanOrEqual(next + 1);
    }
  });

  it("reads the text size and the shortest hour once while the grid is resized, and again when the text size changes", async () => {
    const { host, grid } = await render({ events: [standup], className: "h-full" });
    host.style.height = "400px";
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const stacks: string[] = [];
    const original = window.getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
      if ((element === grid || element === document.documentElement) && !new Error().stack!.includes("scroll-thumb")) stacks.push("read");
      return original(element, pseudo);
    });
    const roots = () => stacks.length;
    const settle = async () => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    };
    host.style.height = "500px";
    await settle();
    const first = roots();
    host.style.height = "600px";
    await settle();
    host.style.height = "700px";
    await settle();
    expect(roots()).toBe(first);
    const hour = () => grid.style.getPropertyValue("--ouro-time-grid-fill");
    const before = hour();
    document.documentElement.style.fontSize = "24px";
    onTestFinished(() => {
      document.documentElement.style.removeProperty("font-size");
      document.documentElement.removeAttribute("data-density");
      document.documentElement.classList.remove("ouro-test-density");
      grid.style.removeProperty("--ouro-time-grid-min-hour");
    });
    host.style.height = "800px";
    await settle();
    const afterFont = roots();
    expect(afterFont).toBeGreaterThan(first);
    expect(hour()).not.toBe(before);
    document.documentElement.setAttribute("data-density", "compact");
    host.style.height = "820px";
    await settle();
    const afterDensity = roots();
    expect(afterDensity).toBeGreaterThan(afterFont);
    document.documentElement.classList.add("ouro-test-density");
    host.style.height = "840px";
    await settle();
    const afterClass = roots();
    expect(afterClass).toBeGreaterThan(afterDensity);
    grid.style.setProperty("--ouro-time-grid-min-hour", "5rem");
    host.style.height = "860px";
    await settle();
    expect(roots()).toBeGreaterThan(afterClass);
  });

  async function placedBoxes(events: TimeGridEvent[], width: string) {
    await render({ view: "day", events }, (grid) => <div style={{ width }}>{grid}</div>);
    const items = () => events.map((event) => titled(event.title).closest("li")!);
    const read = () => items().map((item) => item.getBoundingClientRect());
    let last: DOMRect[] = [];
    await expect
      .poll(() => {
        const next = read();
        const stable = next.every((box, index) => box.left === last[index]?.left && box.width === last[index]?.width);
        last = next;
        return stable;
      })
      .toBe(true);
    const day = items()[0]!.closest("ul")!.getBoundingClientRect();
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return { boxes: read(), items: items(), day, rem };
  }

  it("gives each stepped event a left offset and width from the day's width, in the order of its column", async () => {
    const third = { id: "third", title: "Third", start: at(12, "10:15"), end: at(12, "11:15") };
    const { boxes, day, rem } = await placedBoxes([forum, third, focus], "272px");
    const step = Math.max(0.75 * rem, Math.min(day.width / 3, (day.width - 6.5 * rem) / 2));
    boxes.forEach((box, column) => {
      expect(box.left - day.left).toBeCloseTo(step * column, 0);
      expect(box.width).toBeCloseTo(Math.min(Math.max(day.width / 3, 6.5 * rem), day.width - step * column), 0);
    });
  });

  it("splits a day's width evenly between two overlapping events when there is room", async () => {
    const { boxes, day } = await placedBoxes([forum, focus], "1000px");
    expect(boxes[0]!.left - day.left).toBeCloseTo(0, 0);
    expect(boxes[0]!.width).toBeCloseTo(day.width / 2, 0);
    expect(boxes[1]!.left - day.left).toBeCloseTo(day.width / 2, 0);
    expect(boxes[1]!.width).toBeCloseTo(day.width / 2, 0);
  });

  it("gives events that only touch the whole day each, and no room kept for a later one", async () => {
    const after = { id: "after", title: "After", start: at(12, "11:00"), end: at(12, "12:00") };
    const { boxes, items, day } = await placedBoxes([forum, after], "400px");
    for (const box of boxes) {
      expect(box.left - day.left).toBeCloseTo(0, 0);
      expect(box.width).toBeCloseTo(day.width, 0);
    }
    for (const item of items) expect(item.style.getPropertyValue("--ouro-time-grid-cover")).toBe("");
  });

  it("gives an event that reaches past its column the width of the free columns beside it", async () => {
    const tall = { id: "tall", title: "Tall", start: at(12, "10:00"), end: at(12, "12:00") };
    const early = { id: "early", title: "Early", start: at(12, "10:00"), end: at(12, "11:00") };
    const early2 = { id: "early2", title: "Early two", start: at(12, "10:00"), end: at(12, "11:00") };
    const late = { id: "late", title: "Late", start: at(12, "11:00"), end: at(12, "12:00") };
    const { boxes, day } = await placedBoxes([tall, early, early2, late], "1000px");
    expect(boxes[3]!.width).toBeCloseTo((day.width * 2) / 3, 0);
    expect(boxes[3]!.left - day.left).toBeCloseTo(day.width / 3, 0);
  });

  it("ends the words of a stepped event where the nearest event over it begins", async () => {
    const third = { id: "third", title: "Third", start: at(12, "10:15"), end: at(12, "11:15") };
    const { boxes, items } = await placedBoxes([forum, third, focus], "272px");
    const words = items[0]!.querySelector<HTMLElement>("span.flex-none")!.getBoundingClientRect();
    expect(words.right).toBeLessThanOrEqual(boxes[1]!.left + 1);
    expect(words.right).toBeGreaterThan(boxes[1]!.left - 0.875 * parseFloat(getComputedStyle(document.documentElement).fontSize) - 2);
    expect(items[0]!.style.getPropertyValue("--ouro-time-grid-cover")).not.toBe("");
    expect(items[2]!.style.getPropertyValue("--ouro-time-grid-cover")).toBe("");
  });

  // The columns between an event and the nearest later-column event that overlaps it in time, or null when none does.
  async function coverSteps(spans: Array<[string, string, string]>) {
    const events = spans.map(([title, from, to]) => ({ id: title, title, start: at(12, from), end: at(12, to) }));
    const { items } = await placedBoxes(events, "272px");
    return items.map((item) => {
      const cover = item.style.getPropertyValue("--ouro-time-grid-cover");
      return cover === "" ? null : Number(/\* (\d+) - 0\.875rem/.exec(cover)![1]);
    });
  }

  describe("folding overlapping events a day has no room for", () => {
    const crowd = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `c${index}`, title: `Event ${index}`, start: at(12, "09:00"), end: at(12, "12:00") }));
    const chip = () => document.querySelector<HTMLElement>('[data-ouro-part="more"]');
    const stack = () => document.querySelector<HTMLElement>('[data-ouro-part="stack"]');
    const shown = () => events().filter((element) => !["more", "stack"].includes(element.getAttribute("data-ouro-part")!)).map((element) => element.getAttribute("aria-label")!.split(",")[0]);

    it("draws every event, with no chip, where each keeps about three characters of its title", async () => {
      await render({ view: "day", events: crowd(3) }, (grid) => <div style={{ width: "272px" }}>{grid}</div>);
      await expect.poll(() => shown().length).toBe(3);
      expect([chip(), stack()]).toEqual([null, null]);
    });

    it("keeps a width on the one event a narrow day shows beside its chip", async () => {
      await render({ view: "day", events: crowd(3) }, (grid) => <div style={{ width: "222px", height: "600px" }}>{grid}</div>);
      await expect.poll(() => chip()?.getBoundingClientRect().width).toBeGreaterThan(0);
      await expect.poll(shown).toEqual(["Event 0"]);
      const lone = events().find((element) => element.getAttribute("data-ouro-part") !== "more")!.closest("li")!;
      expect(lone.style.width).not.toBe("");
      expect(lone.getBoundingClientRect().width).toBeGreaterThan(48);
    });

    it("lists the folded events in a popup no wider than 20 rem, each title cut short before its time", async () => {
      const long = "A very long meeting title that would otherwise stretch the popup across the whole screen and over its neighbours";
      const events = [0, 1, 2].map((index) => ({ id: `l${index}`, title: `${long} ${index}`, start: at(12, "09:00"), end: at(12, "12:00") }));
      await render({ view: "day", events }, (grid) => <div style={{ width: "222px", height: "600px" }}>{grid}</div>);
      await expect.poll(() => chip()?.getBoundingClientRect().width).toBeGreaterThan(0);
      await userEvent.click(chip()!);
      await expect.poll(() => page.getByRole("menuitem").elements().length).toBeGreaterThan(0);
      const items = page.getByRole("menuitem").elements();
      await expect.poll(() => items[0]!.closest<HTMLElement>('[data-ouro="menu"]')?.getBoundingClientRect().width ?? 999).toBeLessThanOrEqual(321);
      for (const item of items) {
        const title = item.querySelector<HTMLElement>("[dir=auto]")!;
        expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
      }
    });

    it("fills its whole strip, with its count on one line", async () => {
      await render({ view: "day", events: crowd(5) }, (grid) => <div style={{ width: "260px", height: "600px" }}>{grid}</div>);
      await expect.poll(() => chip()?.getBoundingClientRect().width).toBeGreaterThan(0);
      const strip = chip()!.closest("li")!.getBoundingClientRect();
      const box = chip()!.getBoundingClientRect();
      expect(box.width).toBeCloseTo(strip.width, 0);
      expect(box.height).toBeCloseTo(strip.height, 0);
      const count = chip()!.querySelector("[data-slot=time-grid-more-count]")!.getBoundingClientRect();
      expect(count.height).toBeLessThan(20);
    });

    it.each(["ltr", "rtl"] as const)("keeps the more chip clear of the day edge (%s)", async (direction) => {
      await render({ view: "day", events: crowd(5) }, (grid) => <div dir={direction} style={{ width: "260px", height: "600px" }}>{grid}</div>);
      await expect.poll(() => chip()?.getBoundingClientRect().width).toBeGreaterThan(0);
      const day = chip()!.closest<HTMLElement>("[data-ouro-time-grid-day]")!;
      // An event block sits this far inside its place, at its start and at its end.
      const block = events()[0]!;
      const place = block.closest("li")!.getBoundingClientRect();
      const inset = direction === "ltr" ? block.getBoundingClientRect().left - place.left : place.right - block.getBoundingClientRect().right;
      expect(inset).toBeGreaterThan(0);
      const column = day.getBoundingClientRect();
      const box = chip()!.getBoundingClientRect();
      const gap = direction === "ltr" ? column.right - box.right : box.left - column.left;
      expect(gap).toBeCloseTo(inset, 1);
    });

    it.each([
      { part: "stack", width: 130 },
      { part: "more", width: 260 },
    ])("keeps a short folded $part inside its time, including in forced colours", async ({ part, width }) => {
      const short = crowd(5).map((event) => ({ ...event, start: at(12, "23:59"), end: at(13, "00:00") }));
      const { grid } = await render({ view: "day", hourHeight: 3, events: short }, (content) => <div style={{ width }}>{content}</div>);
      const folded = () => grid.querySelector<HTMLElement>(`[data-ouro-part="${part}"]`);
      await expect.poll(folded).not.toBeNull();
      try {
        await commands.emulateMedia({ forcedColors: "active" });
        for (const spacing of [4, 8]) {
          grid.style.setProperty("--spacing", `${spacing}px`);
          const button = folded()!.getBoundingClientRect();
          const place = folded()!.closest("li")!.getBoundingClientRect();
          expect(place.height).toBeGreaterThan(0);
          expect(button.height).toBeGreaterThan(0);
          expect(button.bottom).toBeLessThanOrEqual(place.bottom + 0.1);
        }
      } finally {
        await commands.emulateMedia({ forcedColors: "none" });
      }
    });

    it("shows the first events and folds the rest into a +N chip that lists them, in a day about 12 rem wide", async () => {
      const onEventSelect = vi.fn();
      await render({ view: "day", events: crowd(5), onEventSelect }, (grid) => <div style={{ width: "260px" }}>{grid}</div>);
      await expect.poll(shown).toEqual(["Event 0", "Event 1"]);
      expect(plain(chip()!.textContent)).toBe("+3");
      expect(chip()!.getAttribute("aria-label")).toMatch(/^\+3 more events \S/);
      // The chip is the folded events' Tab stop, after the shown ones.
      expect(chip()!.tabIndex).toBe(-1);
      await userEvent.click(chip()!);
      await expect.element(page.getByRole("menuitem", { name: /Event 3/ })).toBeVisible();
      expect(page.getByRole("menuitem").elements().map((element) => plain(element.querySelector("[dir=auto]")!.textContent))).toEqual(["Event 2", "Event 3", "Event 4"]);
      await userEvent.click(page.getByRole("menuitem", { name: /Event 3/ }).element());
      expect(onEventSelect.mock.calls[0]![0].id).toBe("c3");
    });

    it("screenshots cleanly with the +N popup open, and leaves nothing behind for the next subject when unmounted mid-open", async () => {
      // ourostack/ouro-ui#3735: a scan that opens every overlay a story or demo offers, then
      // unmounts the subject with the overlay still open (the next path renders fresh anyway),
      // once saw `locator.screenshot` time out while this popup was open. Throttling the CPU 20x,
      // forcing 16-way overlaps and repeated open/close/unmount cycles, and reading every element
      // the floating-ui focus manager could leave behind (the scroll lock, aria-hidden siblings, a
      // stray portal node) found no rAF loop, ResizeObserver feedback loop or focus-trap leak: see
      // #3735 and the Signature line on #2469 for the investigation. This keeps the case covered.
      const { host } = await render({ view: "day", events: crowd(5) }, (inner) => <div style={{ width: "260px" }}>{inner}</div>);
      await expect.poll(shown).toEqual(["Event 0", "Event 1"]);
      await userEvent.click(chip()!);
      await expect.element(page.getByRole("menuitem", { name: /Event 3/ })).toBeVisible();
      const menu = document.querySelector<HTMLElement>('[data-ouro="menu"]')!;
      // Resolves at all: the regression this guards against is a hang, not a pixel comparison.
      await expect(page.screenshot({ element: menu, timeout: 5_000, save: false })).resolves.toBeTruthy();

      const otherBodyChildren = () => [...document.body.children].filter((element) => element !== host);
      const before = otherBodyChildren().length;
      // Unmounted directly, with the menu still open: the same cleanupStories() the touch scan runs between subjects.
      await act(async () => roots.splice(0).forEach((root) => root.unmount()));
      expect(otherBodyChildren().length).toBeLessThan(before);
      expect(document.body.hasAttribute("aria-hidden")).toBe(false);
      expect(document.body.hasAttribute("inert")).toBe(false);
      expect(getComputedStyle(document.body).overflow).toBe("visible");
    });

    it("folds by the day's width on the render that mounts, without waiting for a ResizeObserver notification", async () => {
      // A stand-in that never calls back: if the fold depended only on the observer's own
      // notification, dayWidth would stay 0 and every event would draw unfolded forever. Folding
      // here proves the width is read once, synchronously, inside the layout effect itself, before
      // the first paint, rather than only inside the observer's callback once it lands.
      const RealResizeObserver = globalThis.ResizeObserver;
      class SilentResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
      globalThis.ResizeObserver = SilentResizeObserver as unknown as typeof ResizeObserver;
      try {
        await render({ view: "day", events: crowd(5) }, (grid) => <div style={{ width: "260px" }}>{grid}</div>);
        expect(shown()).toEqual(["Event 0", "Event 1"]);
        expect(plain(chip()!.textContent)).toBe("+3");
      } finally {
        globalThis.ResizeObserver = RealResizeObserver;
      }
    });

    it("still folds at mount when only one of the week's days has events to fold", async () => {
      // A work week with four empty days and one crowded one: the guard that decides whether to
      // measure synchronously looks for any day with events to fold, not every day. A guard that
      // required every day to have events would skip the synchronous measure here, since four of
      // the five are empty, and the crowded day would draw unfolded until the observer's own
      // notification arrived.
      const RealResizeObserver = globalThis.ResizeObserver;
      class SilentResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
      globalThis.ResizeObserver = SilentResizeObserver as unknown as typeof ResizeObserver;
      try {
        await render({ view: "work-week", events: crowd(5) }, (grid) => <div style={{ width: "394px" }}>{grid}</div>);
        expect([shown(), chip()]).toEqual([[], null]);
        expect(stack()).not.toBeNull();
      } finally {
        globalThis.ResizeObserver = RealResizeObserver;
      }
    });

    it.each([["stack", "130px"], ["more", "260px"]])("opens the list of a %s button with Enter and with Space", async (part, width) => {
      await render({ view: "day", events: crowd(5) }, (grid) => <div style={{ width }}>{grid}</div>);
      const button = () => document.querySelector<HTMLElement>(`[data-ouro-part="${part}"]`);
      await expect.poll(button).not.toBeNull();
      for (const key of ["{Enter}", "{ }"]) {
        await act(async () => button()!.focus());
        await userEvent.keyboard(key);
        await expect.element(page.getByRole("menuitem", { name: /Event 3/ })).toBeVisible();
        await userEvent.keyboard("{Escape}");
        await expect.poll(() => page.getByRole("menuitem").elements()).toEqual([]);
        await expect.poll(() => document.activeElement).toBe(button());
      }
    });

    it("keeps an arrow key on the +N chip for the grid's own movement, never opening its list", async () => {
      await render({ view: "day", events: crowd(5) }, (grid) => <div style={{ width: "260px" }}>{grid}</div>);
      await expect.poll(shown).toEqual(["Event 0", "Event 1"]);
      chip()!.focus();
      await userEvent.keyboard("{ArrowDown}");
      expect(page.getByRole("menuitem").elements()).toEqual([]);
    });

    it("keeps the first event of a stack on the grid beside a +N chip in a day about the minimum wide", async () => {
      const stackAt = [
        { id: "s2", title: "Weekly sync", start: at(12, "09:30"), end: at(12, "10:15") },
        { id: "s1", title: "Design review", start: at(12, "09:00"), end: at(12, "10:00") },
        { id: "s0", title: "Sprint planning", start: at(12, "09:00"), end: at(12, "11:00") },
      ];
      await render({ view: "day", events: stackAt }, (grid) => <div style={{ width: "180px", height: "600px" }}>{grid}</div>);
      await expect.poll(chip).not.toBeNull();
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const day = chip()!.closest<HTMLElement>("[data-ouro-time-grid-day]")!.getBoundingClientRect();
      expect(day.width).toBeGreaterThanOrEqual(6.5 * rem - 1);
      expect(day.width).toBeLessThan(8 * rem);
      expect(shown()).toEqual(["Sprint planning"]);
      expect(stack()).toBeNull();
      expect(plain(chip()!.textContent)).toBe("+2");
      expect(titled("Sprint planning").getBoundingClientRect().width).toBeGreaterThan(0);
    });

    it("folds a whole stack into one count where even the first event would be under its minimum, as in a phone's work week", async () => {
      await render({ view: "day", events: crowd(3) }, (grid) => <div style={{ width: "130px" }}>{grid}</div>);
      await expect.poll(stack).not.toBeNull();
      expect([shown(), chip()]).toEqual([[], null]);
      expect(stack()!.hasAttribute("data-background")).toBe(false);
      expect(plain(stack()!.textContent)).toContain("3 events");
      // Its text hides when the column is too narrow to draw it, so the name is set outright, with the time range.
      expect(stack()!.getAttribute("aria-label")).toMatch(/^3 events \S/);
    });

    it("gives the chip the Tab stop and the current mark when a folded event is selected, and names the time of the events it holds", async () => {
      await render({ view: "day", events: crowd(5), selectedId: "c3" }, (grid) => <div style={{ width: "260px" }}>{grid}</div>);
      await expect.poll(chip).not.toBeNull();
      expect([chip()!.getAttribute("aria-current"), chip()!.tabIndex]).toEqual(["true", 0]);
      expect(chip()!.getAttribute("aria-label")).toMatch(/^\+3 more events \S/);
    });

    it("folds at 200% text, where a day of about 8 rem is too narrow for three", async () => {
      const before = document.documentElement.style.fontSize;
      document.documentElement.style.fontSize = "32px";
      try {
        await render({ view: "day", events: crowd(3) }, (grid) => <div style={{ width: "444px" }}>{grid}</div>);
        await expect.poll(shown).toEqual(["Event 0"]);
        expect(plain(chip()!.textContent)).toBe("+2");
      } finally {
        document.documentElement.style.fontSize = before;
      }
    });

    // Four overlapping events: two show, and the two later ones, which start and end at different times, fold.
    const mixed = [
      { id: "c0", title: "Event 0", start: at(12, "09:00"), end: at(12, "12:00") },
      { id: "c1", title: "Event 1", start: at(12, "09:00"), end: at(12, "12:00") },
      { id: "c2", title: "Event 2", start: at(12, "09:15"), end: at(12, "10:15") },
      { id: "c3", title: "Event 3", start: at(12, "10:00"), end: at(12, "13:00") },
    ];

    it("keeps a folded stack the whole day wide where no background event sits behind it", async () => {
      const plainStack = () => stack()!.closest("li")!;
      await render({ view: "day", events: crowd(3) }, (grid) => <div style={{ width: "130px" }}>{grid}</div>);
      await expect.poll(stack).not.toBeNull();
      expect(plainStack().style.insetInlineStart).toBe("");
    });

    it("keeps a folded stack out of the background lane where one sits behind it", async () => {
      const plainStack = () => stack()!.closest("li")!;
      const behind = [{ id: "bg", title: "Focus time", start: at(12, "08:00"), end: at(12, "13:00") }];
      await render({ view: "day", events: crowd(3), backgroundEvents: behind }, (grid) => <div style={{ width: "130px" }}>{grid}</div>);
      await expect.poll(() => plainStack().style.insetInlineStart).toBe("var(--ouro-time-grid-lane)");
    });

    it("measures the day again when the dates change and replace its column", async () => {
      const { rerender } = await render({ view: "day", events: crowd(3) }, (grid) => <div style={{ width: "292px" }}>{grid}</div>);
      await expect.poll(() => shown().length).toBe(3);
      await rerender({ view: "week", events: crowd(3) });
      await expect.poll(stack).not.toBeNull();
      expect(shown()).toEqual([]);
    });

    it("follows the day's width after the date changes and a new column replaces it", async () => {
      const onThirteenth = crowd(3).map((event) => ({ ...event, start: event.start.replace("-12T", "-13T"), end: event.end.replace("-12T", "-13T") }));
      const { rerender } = await render({ view: "day", events: crowd(3) }, (grid) => <div data-test-harness="" id="narrowing" style={{ width: "292px" }}>{grid}</div>);
      await expect.poll(() => shown().length).toBe(3);
      await rerender({ view: "day", date: "2026-03-13", events: onThirteenth });
      await expect.poll(() => shown().length).toBe(3);
      document.getElementById("narrowing")!.style.width = "130px";
      await expect.poll(stack).not.toBeNull();
      expect(shown()).toEqual([]);
    });

    it("reads the chip's count as +N in a right-to-left page", async () => {
      await render({ view: "day", events: mixed }, (grid) => <div dir="rtl" style={{ width: "260px" }}>{grid}</div>);
      await expect.poll(chip).not.toBeNull();
      const count = chip()!.querySelector<HTMLElement>('[data-slot="time-grid-more-count"]')!;
      const text = count.firstChild as Text;
      const sign = document.createRange();
      sign.setStart(text, 0);
      sign.setEnd(text, 1);
      const digits = document.createRange();
      digits.setStart(text, 1);
      digits.setEnd(text, text.length);
      expect(sign.getBoundingClientRect().left).toBeLessThan(digits.getBoundingClientRect().left);
    });

    it("places overlapping events across the whole day, as a share of 100%", async () => {
      await render({ view: "day", events: crowd(2) }, (grid) => <div style={{ width: "240px" }}>{grid}</div>);
      await expect.poll(() => shown().length).toBe(2);
      const second = events()[1]!.closest("li") as HTMLElement;
      expect(second.getAttribute("style")).toMatch(/100% - 6\.5rem/);
    });

    it("puts the chip over the time of the events it holds, in a strip the shown events stay out of", async () => {
      await render({ view: "day", events: mixed }, (grid) => <div style={{ width: "260px" }}>{grid}</div>);
      await expect.poll(chip).not.toBeNull();
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const slot = chip()!.closest("li")!;
      const first = events()[0]!.closest("li")!;
      // Event 0 runs 180 minutes, so its height is the scale; the chip runs 9:15 to 13:00 and ends 2px short.
      const perMinute = () => (first.getBoundingClientRect().height + 2) / 180;
      await expect.poll(() => (slot.getBoundingClientRect().top - first.getBoundingClientRect().top) / perMinute()).toBeCloseTo(15, 0);
      await expect.poll(() => (slot.getBoundingClientRect().height + 2) / perMinute()).toBeCloseTo(225, 0);
      const day = slot.closest<HTMLElement>("[data-ouro-time-grid-day]")!.getBoundingClientRect();
      const chipBox = slot.getBoundingClientRect();
      expect(chipBox.width + day.right - chipBox.right).toBeCloseTo(2.125 * rem, 0);
      expect(chip()!.getAttribute("aria-label")).toMatch(/^\+2 more events 9:15\D*1:00/);
      const strip = slot.getBoundingClientRect().left;
      const gap = day.right - chipBox.right;
      for (const element of shown().map((_, index) => events()[index]!)) expect(element.getBoundingClientRect().right).toBeLessThanOrEqual(strip - gap + 1);
      // A shown event that another covers keeps its text clear of the cover, within the day less the chip's strip.
      const cover = (events()[0]!.closest("li") as HTMLElement).style.getPropertyValue("--ouro-time-grid-cover");
      expect(cover).toContain("max(0.75rem, min(0.5 * calc(100cqw - var(--ouro-time-grid-chip)), (calc(100cqw - var(--ouro-time-grid-chip)) - 6.5rem) / 1))");
      // And in the plain day, less the same strip.
      expect(first.style.width).toContain("100% - var(--ouro-time-grid-chip)");
    });

    it("moves the Tab stop to the chip when it takes focus, and marks it current only when a folded event is selected", async () => {
      await render({ view: "day", events: mixed, selectedId: "c0" }, (grid) => <div style={{ width: "260px" }}>{grid}</div>);
      await expect.poll(chip).not.toBeNull();
      expect([chip()!.getAttribute("aria-current"), chip()!.tabIndex]).toEqual([null, -1]);
      chip()!.focus();
      await expect.poll(() => chip()!.tabIndex).toBe(0);
      expect(events()[0]!.tabIndex).toBe(-1);
    });

    it("chooses a folded event from the chip's list as a press on it would, with or without a handler", async () => {
      const onEventSelect = vi.fn();
      const { rerender } = await render({ view: "day", events: mixed }, (grid) => <div style={{ width: "260px" }}>{grid}</div>);
      await expect.poll(chip).not.toBeNull();
      await userEvent.click(chip()!);
      await expect.element(page.getByRole("menuitem", { name: /Event 3/ })).toBeVisible();
      await userEvent.click(page.getByRole("menuitem", { name: /Event 3/ }).element());
      await rerender({ view: "day", events: mixed, onEventSelect });
      await expect.poll(chip).not.toBeNull();
      await userEvent.click(chip()!);
      await expect.element(page.getByRole("menuitem", { name: /Event 3/ })).toBeVisible();
      await userEvent.click(page.getByRole("menuitem", { name: /Event 3/ }).element());
      const [chosen, details] = onEventSelect.mock.calls[0]!;
      expect(chosen.id).toBe("c3");
      expect(details.background).toBe(false);
      expect(details.element.getAttribute("data-ouro-event-key")).toBe(chip()!.getAttribute("data-ouro-event-key"));
    });

    it("names a whole stack's time from its earliest start to its latest end, and marks it current for any member", async () => {
      const stacked = [mixed[0]!, { ...mixed[1]!, start: at(12, "09:30"), end: at(12, "11:00") }, mixed[3]!];
      const { rerender } = await render({ view: "day", backgroundEvents: stacked, className: "h-[30rem] w-[20rem]" });
      await expect.poll(stack).not.toBeNull();
      expect(stack()!.getAttribute("aria-label")).toMatch(/9:00\D*1:00/);
      expect(stack()!.getAttribute("aria-current")).toBeNull();
      await rerender({ view: "day", backgroundEvents: stacked, className: "h-[30rem] w-[20rem]", selectedId: "c1" });
      await expect.poll(() => stack()!.getAttribute("aria-current")).toBe("true");
    });

    it("measures the new day again when the dates change, so a width that changed with them folds by the new width", async () => {
      let width = "260px";
      const later = mixed.map((event) => ({ ...event, start: event.start.replace("-12T", "-13T"), end: event.end.replace("-12T", "-13T") }));
      const { rerender } = await render({ view: "day", events: mixed }, (grid) => <div style={{ width }}>{grid}</div>);
      await expect.poll(shown).toEqual(["Event 0", "Event 1"]);
      width = "130px";
      await rerender({ date: "2026-03-13", events: later });
      await expect.poll(() => [shown(), stack() === null]).toEqual([[], false]);
    });
  });

  it("covers an event only by a later column that overlaps it, and by the nearest such column", async () => {
    // Columns: a 0, b 1, c 2, d 0, e 1. d is overlapped by c and then e, and e is the nearer column; e only touches c.
    expect(
      await coverSteps([["Aa", "09:00", "10:30"], ["Bb", "09:00", "10:00"], ["Cc", "09:30", "11:30"], ["Dd", "10:30", "12:00"], ["Ee", "11:30", "14:00"]]),
    ).toEqual([1, 1, null, 1, null]);
  });

  it("does not cover an event by a later column that starts after it ends", async () => {
    // Columns: p 0, r 1, q 1, y 2. y starts after r ends.
    expect(await coverSteps([["Pp", "09:00", "12:00"], ["Rr", "09:00", "10:00"], ["Qq", "10:00", "12:00"], ["Yy", "10:30", "11:00"]])).toEqual([1, null, 1, null]);
  });

  it("does not cover an event by a later column that ends before it starts", async () => {
    // Columns: p 0, r 1, q 1, y 2. y ends before q starts.
    expect(await coverSteps([["Pp", "09:00", "12:00"], ["Rr", "09:00", "10:00"], ["Qq", "10:00", "12:00"], ["Yy", "09:30", "10:00"]])).toEqual([1, 1, null, null]);
  });

  it("names each event by the words it shows first, its title and its time, then its day, its status and its description", async () => {
    await render({
      view: "work-week",
      events: [
        forum,
        focus,
        { id: "t", title: "Pairing", start: at(11, "11:30"), end: at(11, "13:00"), status: "tentative" },
        { id: "f", title: "Lunch", start: at(9, "12:00"), end: at(9, "13:00"), status: "free" },
        { id: "c", title: "Retro", start: at(12, "15:00"), end: at(12, "16:00"), status: "cancelled" },
        { id: "b", title: "Planning", start: at(9, "10:00"), end: at(9, "11:00"), status: "busy" },
      ],
    });
    expect(events().map((element) => plain(element.getAttribute("aria-label")))).toEqual([
      "Planning, 10:00 – 11:00 AM, Monday",
      "Lunch, 12:00 – 1:00 PM, Monday, free",
      "Pairing, 11:30 AM – 1:00 PM, Wednesday, tentative",
      "Architecture forum, 10:00 – 11:00 AM, Thursday, needs your answer, Main auditorium",
      "Focus time, 10:30 AM – 12:00 PM, Thursday",
      "Retro, 3:00 – 4:00 PM, Thursday, cancelled",
    ]);
    expect(events().map((element) => element.dataset.status)).toEqual(["busy", "free", "tentative", "unanswered", "busy", "cancelled"]);
    expect(events().map((element) => element.dataset.tone)).toEqual(["primary", "primary", "primary", "primary", "secondary", "primary"]);
    expect(warnings()).toEqual([]);
  });

  it("speaks the statuses in the words given", async () => {
    await render({
      view: "day",
      events: [forum, { id: "c", title: "Retro", start: at(12, "15:00"), end: at(12, "16:00"), status: "cancelled" }],
      statusLabels: { unanswered: "awaiting your reply" },
    });
    expect(events().map((element) => plain(element.getAttribute("aria-label")))).toEqual([
      "Architecture forum, 10:00 – 11:00 AM, Thursday, awaiting your reply, Main auditorium",
      "Retro, 3:00 – 4:00 PM, Thursday, cancelled",
    ]);
  });

  it("speaks new status words after a rerender", async () => {
    const list = [forum];
    const { rerender } = await render({ view: "day", events: list, statusLabels: { unanswered: "awaiting your reply" } });
    await rerender({ view: "day", events: list, statusLabels: { unanswered: "please answer" } });
    expect(plain(titled(forum.title).getAttribute("aria-label"))).toContain("please answer");
  });

  it("selects through the newest onEventSelect, from the first render on", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = await render({ view: "day", events: [standup, forum], onEventSelect: first });
    titled(forum.title).click();
    expect(first).toHaveBeenCalledTimes(1);
    await rerender({ view: "day", events: [standup, forum], onEventSelect: second });
    titled(forum.title).click();
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledTimes(1);
  });

  it("says an away event is out of office in its name, and draws it in the away colour whatever its tone", async () => {
    await render({ view: "day", events: [{ id: "o", title: "Offsite", start: at(12, "15:00"), end: at(12, "16:00"), status: "away", tone: "success" }, { id: "p", title: "Planning", start: at(12, "17:00"), end: at(12, "18:00"), tone: "success" }] });
    expect(plain(titled("Offsite").getAttribute("aria-label"))).toBe("Offsite, 3:00 – 4:00 PM, Thursday, out of office");
    expect(titled("Offsite").dataset.status).toBe("away");
    const probe = document.createElement("div");
    probe.style.borderTop = "3px solid var(--ouro-away)";
    document.body.append(probe);
    const away = getComputedStyle(probe).borderTopColor;
    probe.remove();
    expect(getComputedStyle(titled("Offsite")).borderInlineStartColor).toBe(away);
    expect(getComputedStyle(titled("Offsite")).backgroundColor).not.toBe(getComputedStyle(titled("Planning")).backgroundColor);
    const fillProbe = document.createElement("div");
    fillProbe.style.backgroundColor = "color-mix(in oklab, var(--ouro-away) var(--ouro-time-grid-tint), var(--background))";
    titled("Offsite").parentElement!.append(fillProbe);
    const fill = getComputedStyle(fillProbe).backgroundColor;
    fillProbe.remove();
    expect(getComputedStyle(titled("Offsite")).backgroundColor).toBe(fill);
    expect(warnings()).toEqual([]);
  });

  it("gives an event's title the lines it needs before its time, which steps out whole where no line is left", async () => {
    await render({
      view: "week",
      events: [
        { id: "long", title: "Architecture retrospective", start: at(12, "13:00"), end: at(12, "14:00") },
        { id: "short", title: "Sync", start: at(12, "15:00"), end: at(12, "16:00") },
        // Three quarters of an hour, drawn a pixel short and in an unanswered event's border: still room for its time.
        { id: "check-in", title: "Check-in", start: at(12, "17:00"), end: at(12, "17:45"), status: "unanswered" },
      ],
    });
    const parts = (title: string) => {
      const text = titled(title).querySelector<HTMLElement>(":scope > span:not([data-ouro-touch-target])")!;
      return { text: text.getBoundingClientRect(), title: text.firstElementChild as HTMLElement, time: text.querySelector<HTMLElement>("[data-slot='time-grid-event-time']")!.getBoundingClientRect() };
    };
    const long = parts("Architecture retrospective");
    // A title two words long in a day too narrow for them on one line: both lines, whole, and the time left out below
    // the box where it ends, rather than cut through its edge.
    expect(long.title.getBoundingClientRect().height).toBeGreaterThan(20);
    expect(long.title.scrollHeight).toBeLessThanOrEqual(long.title.clientHeight);
    expect(long.title.getBoundingClientRect().bottom).toBeLessThanOrEqual(long.text.bottom + 1);
    expect(long.time.top).toBeGreaterThanOrEqual(long.text.bottom);
    for (const title of ["Sync", "Check-in"]) {
      const short = parts(title);
      expect(short.time.left).toBeLessThan(short.text.right);
      expect(short.time.bottom).toBeLessThanOrEqual(short.text.bottom + 1);
    }
    expect(plain(titled("Architecture retrospective").getAttribute("aria-label"))).toBe("Architecture retrospective, 1:00 – 2:00 PM, Thursday");
  });

  it("balances a title over two lines, so its last line never holds one word alone", async () => {
    // Days about 150px wide, where the title wraps with its last word alone unless it is balanced.
    await render({ view: "week", events: [{ id: "interview", title: "Interview: front-end engineer", start: at(12, "13:00"), end: at(12, "14:00") }] }, (grid) => <div style={{ width: "1110px" }}>{grid}</div>);
    const text = titled("Interview: front-end engineer").querySelector<HTMLElement>(":scope > span:not([data-ouro-touch-target])")!.firstElementChild!.firstChild as Text;
    const rows = new Map<number, string>();
    for (let index = 0; index < text.data.length; index++) {
      const range = document.createRange();
      range.setStart(text, index);
      range.setEnd(text, index + 1);
      const top = Math.round(range.getBoundingClientRect().top);
      rows.set(top, (rows.get(top) ?? "") + text.data[index]);
    }
    const lines = [...rows.values()].map((line) => line.trim()).filter(Boolean);
    expect(lines).toHaveLength(2);
    expect(lines.at(-1)!.split(/\s+/).length).toBeGreaterThan(1);
  });

  it("never cuts an event's text with an ellipsis: each line it draws is whole, and a line that doesn't fit isn't drawn", async () => {
    const long = "Quarterly planning review with the whole leadership team";
    await render(
      {
        view: "week",
        events: [
          { id: "half", title: long, start: at(12, "09:00"), end: at(12, "09:30") },
          { id: "hour", title: `Hourly ${long}`, start: at(13, "09:00"), end: at(13, "10:00") },
          { id: "review", title: "Design review", description: "147 people · required · in the main hall", start: at(11, "09:00"), end: at(11, "11:00") },
          { id: "closed", title: `Closed for ${long}`, start: "2026-03-10" },
        ],
      },
      (grid) => <div style={{ width: "700px" }}>{grid}</div>,
    );
    await expect.poll(() => events().length).toBe(4);
    expect(cutEvents()).toEqual([]);
    // The title comes first: every event draws the start of its title, and the half hour's one line no more of it.
    for (const event of events()) expect(drawnText(event).startsWith(event.getAttribute("aria-label")!.split(" ")[0]!)).toBe(true);
    expect(drawnText(titled(long))).not.toContain("team");
  });

  it("ends the box that holds an event's lines on its last line, so no line the box leaves out is cut through its edge", async () => {
    await render(
      {
        view: "week",
        events: [
          { id: "two", title: "Design review", start: at(12, "09:00"), end: at(12, "09:45"), status: "unanswered" },
          { id: "three", title: "Architecture retrospective", description: "147 people · required", start: at(12, "11:00"), end: at(12, "12:00") },
          { id: "long", title: "Quarterly planning review with the whole leadership team", start: at(13, "09:00"), end: at(13, "10:00") },
        ],
      },
      (grid) => <div style={{ width: "700px" }}>{grid}</div>,
    );
    await expect.poll(() => events().length).toBe(3);
    for (const event of events()) {
      const box = event.querySelector<HTMLElement>(":scope > span:not([data-ouro-touch-target])")!.getBoundingClientRect();
      expect(box.height % 16).toBe(0);
      const walker = document.createTreeWalker(event, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const line of range.getClientRects()) {
          if (line.width === 0 || line.height === 0) continue;
          expect(line.top < box.bottom && line.bottom > box.bottom).toBe(false);
        }
      }
    }
  });

  it("lets Ouro check's clipped-text and lone-word rules be where an event leaves a line out on purpose", async () => {
    // Four background events at once in a day's narrow lane are one stack.
    const crowd = ["One", "Two", "Three", "Four"].map((title, index) => ({ id: `crowd-${index}`, title, start: at(12, `09:${String(index * 10).padStart(2, "0")}`), end: at(12, "10:00") }));
    await render({
      view: "day",
      className: "h-[30rem] w-[20rem]",
      events: [
        { id: "review", title: "Design review", description: "147 people · required", start: at(12, "11:00"), end: at(12, "13:00") },
        { id: "half", title: "Standup", start: at(12, "14:00"), end: at(12, "14:30") },
        { id: "closed", title: "Office closed", start: "2026-03-12" },
      ],
      backgroundEvents: crowd,
    });
    await expect.poll(() => document.querySelector('[data-ouro-part="stack"]')).not.toBeNull();
    const allows = (element: Element, rule: string) => (element.getAttribute("data-ouro-allow") ?? "").split(" ").includes(rule) && (element.getAttribute("data-ouro-allow-why") ?? "").trim() !== "";
    expect(events().length).toBe(4);
    for (const event of events()) {
      expect(allows(event.closest("li")!, "lone-word")).toBe(true);
      // Each of its lines: the title, the time and the description, a one-line event's one line, or a stack's label and time.
      const lines = [...event.querySelectorAll(":scope > span:not([data-ouro-touch-target]) > span")];
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) expect(allows(line, "clipped-text")).toBe(true);
    }
  });

  it.each([
    ["day", 900, true],
    ["week", 700, false],
  ] as const)("draws an event's description only where it fits whole on its line: a %s view at %ipx", async (view, width, whole) => {
    const description = "147 people · required · in the main hall";
    await render({ view, events: [{ id: "review", title: "Design review", description, start: at(12, "09:00"), end: at(12, "11:00") }] }, (grid) => <div style={{ width }}>{grid}</div>);
    const line = [...titled("Design review").querySelectorAll<HTMLElement>("span")].find((span) => span.textContent === description)!;
    await expect.poll(() => drawnText(line).length).toBe(whole ? description.replace(/\s/g, "").length : 0);
    expect(cutEvents()).toEqual([]);
  });

  it("draws the hour hourHeight asks for, and gives a short event the lines it holds", async () => {
    // From the first frame: the lines are measured before it paints, when any day of the week has an event.
    const host = document.createElement("div");
    host.style.width = "1000px";
    document.body.append(host);
    const first = createRoot(host);
    onTestFinished(() => {
      first.unmount();
      host.remove();
    });
    flushSync(() => first.render(<TimeGrid {...base} view="week" hourHeight={5} events={[{ id: "early", title: "Early sync", start: at(12, "08:30"), end: at(12, "09:00") }]} />));
    expect(host.querySelector<HTMLElement>("[data-ouro-event-key] > span > span[style]")?.style.getPropertyValue("--ouro-lines")).toBe("2");
    const { grid, rerender } = await render({ view: "day", events: [{ id: "half", title: "Standup", start: at(12, "09:30"), end: at(12, "10:00") }] });
    const body = grid.querySelector<HTMLElement>("[data-ouro-time-grid-body]")!;
    // At the shortest hour a half hour holds one line, the title and its start.
    expect(titled("Standup").querySelector(":scope > span > span > [data-slot='time-grid-event-time-inline']")).not.toBeNull();
    await rerender({ view: "day", hourHeight: 5, events: [{ id: "half", title: "Standup", start: at(12, "09:30"), end: at(12, "10:00") }] });
    expect(body.offsetHeight).toBe(24 * 80);
    await expect.poll(() => titled("Standup").querySelector<HTMLElement>(":scope > span > span[style]")?.style.getPropertyValue("--ouro-lines")).toBe("2");
    expect(warnings()).toEqual([]);
  });

  it("places an event's edges on whole pixels when the hour is drawn at a fractional height", async () => {
    await render({ view: "day", style: { height: 1013 }, events: [{ id: "odd", title: "Odd minutes", start: at(12, "09:07"), end: at(12, "09:41") }] });
    const body = document.querySelector<HTMLElement>("[data-ouro-time-grid-body]")!.getBoundingClientRect();
    const box = titled("Odd minutes").getBoundingClientRect();
    expect(box.top - body.top).toBeGreaterThan(0);
    expect(Math.abs(box.top - body.top - Math.round(box.top - body.top))).toBeLessThan(0.01);
    expect(Math.abs(box.height - Math.round(box.height))).toBeLessThan(0.01);
  });

  it("keeps back-to-back events flush, and an end on its hour line, when the hour is drawn at a fractional height", async () => {
    await render({
      view: "day",
      style: { height: 2917 },
      events: [
        { id: "a", title: "First slot", start: at(12, "09:00"), end: at(12, "09:30") },
        { id: "b", title: "Second slot", start: at(12, "09:30"), end: at(12, "10:00") },
        { id: "c", title: "Third slot", start: at(12, "10:00"), end: at(12, "10:30") },
      ],
    });
    // Each piece stops a gap short of its end, so the gap is the same between every pair.
    const gap = 2;
    const box = (title: string) => titled(title).parentElement!.getBoundingClientRect();
    expect(Math.abs(box("First slot").bottom + gap - box("Second slot").top)).toBeLessThan(0.01);
    expect(Math.abs(box("Second slot").bottom + gap - box("Third slot").top)).toBeLessThan(0.01);
    const line = [...document.querySelectorAll<HTMLElement>("[data-slot='time-grid-line']")].find((el) => el.style.top.includes("* 10)"))!;
    const halfTop = line.getBoundingClientRect().top + parseFloat(getComputedStyle(line, "::after").top) + 1;
    expect(Math.abs(box("Third slot").bottom + gap - halfTop)).toBeLessThan(0.1);
  });

  it("keeps an event's lines in step as a tall grid shrinks and its minimum hour changes", async () => {
    const half = { id: "half", title: "Standup", start: at(12, "09:30"), end: at(12, "10:00") };
    const { rerender } = await render({ view: "day", style: { height: 2200 }, hourHeight: 3, events: [half] });
    const lines = () => titled("Standup").querySelector<HTMLElement>(":scope > span > span[style]")?.style.getPropertyValue("--ouro-lines") || null;
    expect(lines()).toBe("2");
    await rerender({ view: "day", style: { height: 400 }, hourHeight: 3, events: [half] });
    await expect.poll(lines).toBeNull();
    await rerender({ view: "day", style: { height: 400 }, hourHeight: 5, events: [half] });
    await expect.poll(lines).toBe("2");
    await rerender({ view: "day", style: { height: 2200 }, hourHeight: 3, events: [half] });
    await expect.poll(lines).toBe("2");
  });

  it("counts an event's lines in rem, so a larger root text size draws no more lines than fit", async () => {
    document.documentElement.style.fontSize = "18px";
    onTestFinished(() => {
      document.documentElement.style.fontSize = "";
    });
    await render({ view: "week", events: [{ id: "hour", title: "Interview: front-end engineer for the platform team", start: at(12, "14:00"), end: at(12, "15:00") }] });
    const event = titled("Interview: front-end engineer for the platform team");
    const text = event.querySelector<HTMLElement>(":scope > span:not([data-ouro-touch-target])")!;
    const title = text.firstElementChild as HTMLElement;
    await expect.poll(() => title.style.getPropertyValue("--ouro-lines")).toBe("2");
    expect(title.getBoundingClientRect().bottom).toBeLessThanOrEqual(text.getBoundingClientRect().bottom + 1);
  });

  it("shows the title first, then the time and the description as the event's height allows", async () => {
    await render({
      view: "day",
      events: [
        { id: "short", title: "Standup", start: at(12, "09:30"), end: at(12, "09:45") },
        { id: "hour", title: "Design review", start: at(12, "13:00"), end: at(12, "14:00"), description: "Room 2" },
        { id: "long", title: "Launch rehearsal", start: at(12, "15:00"), end: at(12, "16:30"), description: "Room 4" },
        { id: "bare", title: "Writing", start: at(12, "17:00"), end: at(12, "18:30") },
        { id: "three", title: "Workshop", start: at(12, "19:00"), end: at(12, "20:15"), description: "Lab" },
        { id: "half", title: "Check-in", start: at(12, "21:00"), end: at(12, "21:45") },
      ],
    });
    const parts = (title: string) => [...titled(title).querySelectorAll(":scope > span:not([data-ouro-touch-target]) > span")].map((part) => plain(part.textContent));
    expect(parts("Standup")).toEqual(["Standup 9:30 AM"]);
    expect(titled("Standup").querySelector('[dir="auto"]')!.textContent).toBe("Standup");
    expect(parts("Design review")).toEqual(["Design review", "1:00 – 2:00 PM"]);
    expect(parts("Launch rehearsal")).toEqual(["Launch rehearsal", "3:00 – 4:30 PM", "Room 4"]);
    expect(parts("Writing")).toEqual(["Writing", "5:00 – 6:30 PM"]);
    const lines = (title: string) => titled(title).querySelector<HTMLElement>(":scope > span > span[style]")!.style.getPropertyValue("--ouro-lines");
    expect([lines("Design review"), lines("Launch rehearsal"), lines("Writing")]).toEqual(["2", "4", "4"]);
    expect(parts("Workshop")).toEqual(["Workshop", "7:00 – 8:15 PM", "Lab"]);
    expect(titled("Workshop").querySelectorAll('[dir="auto"]')).toHaveLength(1);
    expect(plain(titled("Check-in").getAttribute("aria-label"))).toBe("Check-in, 9:00 – 9:45 PM, Thursday");
    // Each name starts with the words its event shows, in the order it shows them; the end of a one-line event's time comes after.
    expect(plain(titled("Standup").getAttribute("aria-label"))).toBe("Standup, 9:30 AM – 9:45 AM, Thursday");
    expect(plain(titled("Launch rehearsal").getAttribute("aria-label"))).toBe("Launch rehearsal, 3:00 – 4:30 PM, Room 4, Thursday");
    expect(plain(titled("Design review").getAttribute("aria-label"))).toBe("Design review, 1:00 – 2:00 PM, Thursday, Room 2");
    for (const title of ["Standup", "Design review", "Launch rehearsal", "Writing", "Workshop", "Check-in"]) {
      const shown = parts(title).join(" ").replace(/[^\p{L}\p{N} ]/gu, "").replace(/ +/g, " ").trim();
      expect(plain(titled(title).getAttribute("aria-label")).replace(/[^\p{L}\p{N} ]/gu, "").replace(/ +/g, " ")).toContain(shown);
    }
  });

  it("puts all-day events in their own row, across the days they cover", async () => {
    const { grid } = await render({
      events: [
        { id: "offsite", title: "Team offsite", start: "2026-03-10", end: "2026-03-11", tone: "success" },
        { id: "closed", title: "Office closed", start: "2026-03-13" },
        { id: "backwards", title: "Typo", start: "2026-03-09", end: "2026-03-01" },
        { id: "trip", title: "Trip", start: "2026-03-01", end: "2026-03-09" },
        { id: "away", title: "Away", start: "2026-03-14", end: "2026-03-20" },
        { id: "gone", title: "Last month", start: "2026-02-10" },
        { id: "later", title: "Next week", start: "2026-03-15" },
      ],
    });
    const row = grid.querySelector('[data-ouro-time-grid-head] ul[role="list"]')!;
    const items = [...row.querySelectorAll("li")];
    expect(items.map((item) => [item.textContent, item.style.gridColumn, item.style.gridRow])).toEqual([
      ["Trip", "1 / 3", "1"],
      ["Typo", "2 / 3", "2"],
      ["Team offsite", "3 / 5", "1"],
      ["Office closed", "6 / 7", "1"],
      ["Away", "7 / 8", "1"],
    ]);
    expect(plain(titled("Team offsite").getAttribute("aria-label"))).toBe("Team offsite, Tuesday, March 10 – Wednesday, March 11, All day");
    expect(plain(titled("Office closed").getAttribute("aria-label"))).toBe("Office closed, Friday, All day");
    expect((row as HTMLElement).style.minHeight).toBe("4.25rem");
    expect(grid.style.getPropertyValue("--ouro-time-grid-head")).toBe("7.25rem");
  });

  it("leaves out an all-day event that falls only on the weekend of a work week, and lists no empty day", async () => {
    const { grid } = await render({ view: "work-week", events: [{ id: "sat", title: "Hike", start: "2026-03-14", end: "2026-03-15" }] });
    expect(events()).toEqual([]);
    expect(grid.querySelectorAll("ul")).toHaveLength(0);
    expect(grid.querySelector("[data-ouro-time-grid-head]")!.textContent).not.toContain("All day");
  });

  it("puts a timed event of a day or more in the all-day row, and cuts one across midnight into each day", async () => {
    const { grid } = await render({
      events: [
        { id: "conference", title: "Conference", start: at(10, "09:00"), end: at(12, "09:00") },
        { id: "whole", title: "Whole day", start: at(13, "00:00"), end: at(14, "00:00") },
        { id: "days", title: "Two days", start: at(9, "00:00"), end: at(11, "00:00"), status: "free" },
        { id: "late", title: "Release night", start: at(12, "22:00"), end: at(13, "02:00") },
        { id: "midnight", title: "Evening", start: at(9, "21:00"), end: at(10, "00:00") },
        { id: "past", title: "Old trip", start: at(1, "09:00"), end: at(3, "09:00") },
        { id: "border", title: "Long weekend", start: "2026-03-07T12:00:00-05:00", end: at(9, "12:00") },
        { id: "toMidnight", title: "Hackathon", start: at(13, "09:00"), end: at(15, "00:00") },
        { id: "fromMidnight", title: "Fasting", start: at(11, "00:00"), end: at(12, "12:00") },
      ],
    });
    const row = [...grid.querySelectorAll('[data-ouro-time-grid-head] li')].map((item) => [item.textContent, (item as HTMLElement).style.gridColumn]);
    expect(row).toEqual([
      ["Long weekend", "1 / 3"],
      ["Two days", "2 / 4"],
      ["Conference", "3 / 6"],
      ["Fasting", "4 / 6"],
      ["Hackathon", "6 / 8"],
      ["Whole day", "6 / 7"],
    ]);
    expect(plain(titled("Hackathon").getAttribute("aria-label"))).toBe(`Hackathon, ${acrossDays(at(13, "09:00"), at(15, "00:00"))}`);
    expect(plain(titled("Fasting").getAttribute("aria-label"))).toBe(`Fasting, ${acrossDays(at(11, "00:00"), at(12, "12:00"))}`);
    expect(plain(titled("Two days").getAttribute("aria-label"))).toBe("Two days, Monday, March 9 – Tuesday, March 10, All day, free");
    expect(plain(titled("Conference").getAttribute("aria-label"))).toBe(`Conference, ${acrossDays(at(10, "09:00"), at(12, "09:00"))}`);
    expect(plain(titled("Whole day").getAttribute("aria-label"))).toBe("Whole day, Friday, All day");
    await expect.poll(() => events().filter((element) => element.getAttribute("aria-label")!.includes("Release night"))).toHaveLength(2);
    const night = events().filter((element) => element.getAttribute("aria-label")!.includes("Release night"));
    expect(night.map(hours)).toEqual([
      [22, 2],
      [0, 2],
    ]);
    expect(night.map((element) => plain(element.querySelectorAll(":scope > span > span")[1]!.textContent))).toEqual(["10:00 PM – 2:00 AM", "10:00 PM – 2:00 AM"]);
    expect(plain(night[0]!.getAttribute("aria-label"))).toBe(`Release night, 10:00 PM – 2:00 AM, ${acrossDays(at(12, "22:00"), at(13, "02:00"))}`);
    const evening = events().filter((element) => element.getAttribute("aria-label")!.includes("Evening"));
    expect(evening).toHaveLength(1);
    expect(plain(evening[0]!.getAttribute("aria-label"))).toBe("Evening, 9:00 PM – 12:00 AM, Monday");
    expect(hours(evening[0]!)).toEqual([21, 3]);
  });

  it("draws an event with no length as a short one, and leaves out events with times it cannot read", async () => {
    await render({
      view: "day",
      events: [
        { id: "point", title: "Deadline", start: at(12, "17:00"), end: at(12, "17:00") },
        { id: "nostart", title: "Broken", start: "soon", end: at(12, "10:00") },
        { id: "noend", title: "Open", start: at(12, "10:00") },
        { id: "backwards", title: "Backwards", start: at(12, "11:00"), end: at(12, "10:00") },
      ],
    });
    expect(events().map((element) => plain(element.getAttribute("aria-label")))).toEqual(["Deadline, 5:00 PM, Thursday"]);
    expect(warnings().filter((message: string) => message.includes('"point"'))).toEqual([]);
    expect(hours(named("Thursday"))[0]).toBe(17);
    expect(hours(named("Thursday"))[1]).toBeLessThan(0.2);
  });

  // The roving Tab stop, in parts: each key goes to the browser and back, about half a second
  // apiece on a loaded runner, so one test of every key ran out of time (issue #545).
  /** Elsewhere than a Mac, where ⌘ and ⌥ with an arrow are its missing Home, End and Page keys. */
  const notMac = () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
    if ("userAgentData" in navigator) vi.spyOn(navigator as Navigator & { userAgentData: { platform: string } }, "userAgentData", "get").mockReturnValue({ platform: "Windows" } as never);
  };
  const roving = [forum, focus, standup, demo, { id: "closed", title: "Office closed", start: "2026-03-13" }];

  it("is one Tab stop, whose arrow keys do not scroll the page as well", async () => {
    notMac();
    await render({ view: "work-week", events: roving });
    expect(events().filter((element) => element.tabIndex === 0)).toEqual([titled("Standup")]);
    expect(events().filter((element) => element.tabIndex === -1)).toHaveLength(4);
    titled("Standup").focus();
    const key = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
    titled("Standup").dispatchEvent(key);
    expect(key.defaultPrevented).toBe(true);
  });

  it("is one Tab stop: the arrow keys move through events in time order and across days", async () => {
    notMac();
    await render({ view: "work-week", events: roving });
    titled("Standup").focus();
    await press("{ArrowDown}");
    expect(document.activeElement).toBe(titled("Architecture forum"));
    expect(events().filter((element) => element.tabIndex === 0)).toEqual([titled("Architecture forum")]);
    await press("{ArrowDown}");
    expect(document.activeElement).toBe(titled("Focus time"));
    await press("{ArrowRight}");
    expect(document.activeElement).toBe(titled("Demo day"));
    await press("{ArrowUp}");
    expect(document.activeElement).toBe(titled("Office closed"));
  });

  it("moves the Tab stop to the first event with Home and the last with End, and no further back than the first", async () => {
    notMac();
    await render({ view: "work-week", events: roving });
    titled("Office closed").focus();
    await press("{Home}");
    expect(document.activeElement).toBe(titled("Standup"));
    await press("{ArrowLeft}");
    expect(document.activeElement).toBe(titled("Standup"));
    await press("{End}");
    expect(document.activeElement).toBe(titled("Demo day"));
    await press("{ArrowLeft}");
    expect(document.activeElement).toBe(titled("Focus time"));
  });

  it("leaves the arrow keys with a modifier, and other keys, to the browser", async () => {
    notMac();
    const keys = vi.fn();
    await render({ view: "work-week", events: roving, onKeyDown: keys });
    titled("Focus time").focus();
    await press("{Alt>}{ArrowDown}{/Alt}");
    await press("{Control>}{ArrowDown}{/Control}");
    await press("{Meta>}{ArrowDown}{/Meta}");
    await press("{PageDown}");
    expect(document.activeElement).toBe(titled("Focus time"));
    expect(keys).toHaveBeenCalled();
  });

  it("leaves a key the app handled first, and keys pressed elsewhere in the grid, alone", async () => {
    notMac();
    const { grid } = await render({ events: [forum, focus], onKeyDown: (event) => event.preventDefault(), view: "day" });
    grid.querySelector<HTMLElement>("[data-ouro-event-key]")!.focus();
    await press("{ArrowDown}");
    expect(document.activeElement).toBe(grid.querySelector("[data-ouro-event-key]"));
    await render({ view: "work-week", events: roving });
    const second = [...document.querySelectorAll<HTMLElement>('[data-ouro="time-grid"]')][1]!;
    second.querySelector<HTMLElement>("[data-scroll-viewport]")!.focus();
    await press("{ArrowDown}");
    expect(document.activeElement).toBe(second.querySelector("[data-scroll-viewport]"));
    expect(second.contains(document.activeElement)).toBe(true);
  });

  it("moves to the next or previous period with Page Down and Page Up, or Alt with the arrows, and to today with Alt+Shift+Y", async () => {
    const onDateChange = vi.fn();
    const { rerender } = await render({ events: [forum, standup], onDateChange });
    titled("Architecture forum").focus();
    await press("{PageDown}");
    await press("{PageUp}");
    await press("{Alt>}{ArrowDown}{/Alt}");
    await press("{Alt>}{ArrowUp}{/Alt}");
    await press("{Alt>}{Shift>}{KeyY}{/Shift}{/Alt}");
    const today = zonedClock(zone).at(Date.now()).day;
    expect(onDateChange.mock.calls.map((call) => call[0])).toEqual(["2026-03-19", "2026-03-05", "2026-03-19", "2026-03-05", today]);
    // Focus stays on the event; the app moves the days.
    expect(document.activeElement).toBe(titled("Architecture forum"));
    // A day's view moves a day; other modifiers, and keys the app took, move nothing.
    onDateChange.mockClear();
    await rerender({ view: "day", events: [forum], onDateChange, onKeyDown: (event) => event.key === "PageUp" && event.preventDefault() });
    titled("Architecture forum").focus();
    await press("{PageDown}");
    await press("{Control>}{PageDown}{/Control}");
    await press("{Shift>}{PageDown}{/Shift}");
    await press("{Meta>}{ArrowDown}{/Meta}");
    await press("{Alt>}{Control>}{KeyY}{/Control}{/Alt}");
    await press("{Alt>}{Shift>}{Meta>}{KeyY}{/Meta}{/Shift}{/Alt}");
    await press("{Shift>}{KeyY}{/Shift}");
    await press("{KeyY}");
    await press("{Alt>}{Shift>}{KeyZ}{/Shift}{/Alt}");
    await press("{PageUp}");
    expect(onDateChange.mock.calls.map((call) => call[0])).toEqual(["2026-03-13"]);
    // With it, the grid takes the key, so the page does not scroll as well.
    const taken = new KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true });
    titled("Architecture forum").dispatchEvent(taken);
    expect(taken.defaultPrevented).toBe(true);
    // Without onDateChange, Page Down is the page's.
    await rerender({ view: "day", events: [forum] });
    titled("Architecture forum").focus();
    const key = new KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true });
    titled("Architecture forum").dispatchEvent(key);
    expect(key.defaultPrevented).toBe(false);
  });

  it("reads ⌘↑ and ⌘↓ as Home and End on a Mac", async () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    if ("userAgentData" in navigator) vi.spyOn(navigator as Navigator & { userAgentData: { platform: string } }, "userAgentData", "get").mockReturnValue({ platform: "macOS" } as never);
    await render({ view: "work-week", events: [forum, focus, standup, demo] });
    titled("Architecture forum").focus();
    await press("{Meta>}{ArrowDown}{/Meta}");
    expect(document.activeElement).toBe(titled("Demo day"));
    await press("{Meta>}{ArrowUp}{/Meta}");
    expect(document.activeElement).toBe(titled("Standup"));
  });

  it("takes events that start together longest first", async () => {
    await render({ view: "day", events: [{ id: "quick", title: "Quick sync", start: at(12, "10:00"), end: at(12, "10:15") }, forum] });
    expect(events().filter((element) => element.tabIndex === 0)).toEqual([titled("Architecture forum")]);
  });

  it("lines an event's title and time up on the same side in a right-to-left page", async () => {
    await render({ view: "day", events: [{ id: "tall", title: "Planning", start: at(12, "10:00"), end: at(12, "12:00") }], locale: "en-US" }, (grid) => (
      <div dir="rtl" style={{ width: 600 }}>
        {grid}
      </div>
    ));
    const event = titled("Planning");
    const time = event.querySelector<HTMLElement>("[data-slot='time-grid-event-time']")!;
    const title = [...event.querySelectorAll<HTMLElement>("span")].find((span) => span.textContent === "Planning")!;
    const gap = (element: HTMLElement) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return event.getBoundingClientRect().right - range.getBoundingClientRect().right;
    };
    await expect.poll(() => Math.abs(gap(title) - gap(time)) < 1).toBe(true);
    expect(gap(title)).toBeLessThan(event.getBoundingClientRect().width / 2);
  });

  it.each([
    ["week", 390, false],
    ["day", 900, true],
  ] as const)("shows an event's whole time range only where it fits: a %s view at %ipx", async (view, width, whole) => {
    await render({ view, events: [{ id: "tall", title: "Planning", start: at(12, "10:00"), end: at(12, "12:00") }], locale: "en-US" }, (grid) => (
      <div style={{ width, height: 600 }}>{grid}</div>
    ));
    const time = titled("Planning").querySelector<HTMLElement>("[data-slot='time-grid-event-time']")!;
    const end = time.querySelector<HTMLElement>("[data-slot='time-grid-event-time-end']")!;
    // The end shares the time's line where it fits, and otherwise wraps onto a line that isn't drawn.
    await expect.poll(() => end.getBoundingClientRect().top < time.getBoundingClientRect().bottom).toBe(whole);
    expect(time.textContent).toBe("10:00 AM – 12:00 PM");
  });

  it("swaps Left and Right in a right-to-left page", async () => {
    await render({ events: [forum, standup], locale: "en-US" }, (grid) => <div dir="rtl">{grid}</div>);
    titled("Standup").focus();
    await press("{ArrowLeft}");
    expect(document.activeElement).toBe(titled("Architecture forum"));
    await press("{ArrowRight}");
    expect(document.activeElement).toBe(titled("Standup"));
  });

  it("draws a week of events in fewer elements, with the same accessible names and hit areas", async () => {
    const { grid } = await render({ view: "week", events: [forum, standup, { id: "closed", title: "Office closed", start: "2026-03-12" }] });
    expect(grid.querySelector("[data-ouro-touch-target]")).toBeNull();
    expect(grid.querySelector("bdi")).toBeNull();
    // Hour labels hold text alone, and an event's start is the text beside its end.
    for (const label of grid.querySelectorAll('[data-slot="time-grid-hour-label"]')) expect(label.childElementCount).toBe(0);
    const end = titled("Architecture forum").querySelector('[data-slot="time-grid-event-time-end"]')!;
    expect(end.previousSibling?.nodeType).toBe(Node.TEXT_NODE);
    expect(plain(end.parentElement!.textContent)).toMatch(/^10:00\s*–\s*11:00\s*AM/);
    // Names are read from the event, not its parts, and the hit area is still there to a mouse.
    expect(titled("Architecture forum").getAttribute("aria-label") ?? titled("Architecture forum").textContent).toContain("Architecture forum");
    expect(grid.querySelectorAll("*").length).toBeLessThanOrEqual(135);
  });

  it("keeps an event's time range in reading order in a right-to-left page", async () => {
    await render({ view: "day", events: [forum], locale: "en-US" }, (grid) => <div dir="rtl">{grid}</div>);
    const range = titled("Architecture forum").querySelector<HTMLElement>('span[dir="ltr"]')!;
    expect(range.textContent).toMatch(/^\d+:\d+\s*–\s*\d+:\d+/);
    expect(getComputedStyle(range).unicodeBidi).toBe("isolate");
    expect(getComputedStyle(range).justifyContent).toMatch(/end$/);
  });

  it("keeps the hour labels in reading order in a right-to-left page", async () => {
    await render({ view: "day", events: [forum], locale: "en-US" }, (grid) => <div dir="rtl">{grid}</div>);
    const labels = [...document.querySelectorAll<HTMLElement>('[data-slot="time-grid-hour-label"]')];
    expect(labels.length).toBeGreaterThan(0);
    const gutter = labels[0]!.parentElement!.getBoundingClientRect();
    for (const label of labels) {
      expect(label.getAttribute("dir")).toBe("ltr");
      expect(label.querySelector("bdi")).toBeNull();
      expect(getComputedStyle(label).unicodeBidi).toBe("isolate");
      expect(label.getBoundingClientRect().left - gutter.left).toBeLessThan(gutter.right - label.getBoundingClientRect().right);
    }
  });

  it("gives a short event and an all-day one a hit area at least 24px tall, without drawing them taller", async () => {
    await render({ view: "day", events: [{ ...standup, start: at(12, "09:30"), end: at(12, "09:45") }, { id: "closed", title: "Office closed", start: "2026-03-12" }] });
    for (const title of ["Standup", "Office closed"]) {
      const event = titled(title);
      event.scrollIntoView({ block: "center" });
      const box = event.getBoundingClientRect();
      expect(box.height).toBeLessThan(24);
      const missed = [0.5, 6, 12, 18, 23.5].filter((dy) => document.elementFromPoint(box.left + 8, box.top + dy)?.closest("[data-ouro-event-key]") !== event);
      expect(missed).toEqual([]);
    }
  });

  it("takes a piece shorter than a line up so its text is centred on it, and leaves a tall one's text at its top", async () => {
    await render({ view: "day", events: [{ ...standup, start: at(12, "09:30"), end: at(12, "09:45") }, { ...forum, start: at(12, "11:00"), end: at(12, "13:00") }] });
    const lift = (title: string) => parseFloat(getComputedStyle(titled(title).querySelector<HTMLElement>("span.flex-none")!).marginTop);
    expect(lift("Standup")).toBeLessThan(0);
    expect(lift(forum.title)).toBe(0);
    const line = (title: string) => titled(title).querySelector<HTMLElement>("span.flex-none > span.flex-wrap")!.getBoundingClientRect().height;
    expect(line("Standup")).toBeLessThanOrEqual(titled("Standup").getBoundingClientRect().height);
    expect(line(forum.title)).toBe(16);
  });

  it("sets a one-line piece that fits its line at the full line, and only a shorter one smaller", async () => {
    await render({ view: "day", events: [{ ...standup, start: at(12, "09:30"), end: at(12, "09:45") }, { ...focus, start: at(12, "11:00"), end: at(12, "11:30") }] });
    const line = (title: string) => titled(title).querySelector<HTMLElement>("span.flex-none > span.flex-wrap")!.getBoundingClientRect().height;
    expect(line("Standup")).toBe(10);
    expect(line("Focus time")).toBe(16);
  });

  it("puts the Tab stop on the selected event, outlines it and marks it current", async () => {
    const { rerender } = await render({ view: "work-week", events: [forum, focus, standup], selectedId: "focus" });
    expect(events().filter((element) => element.tabIndex === 0)).toEqual([titled("Focus time")]);
    expect(events().map((element) => element.getAttribute("aria-current"))).toEqual([null, null, "true"]);
    await rerender({ events: [forum, focus, standup], selectedId: "gone" });
    expect(events().filter((element) => element.tabIndex === 0)).toEqual([titled("Standup")]);
    await rerender({ events: [], selectedId: null });
    expect(events()).toEqual([]);
  });

  it("moves the selection without formatting any event's time again, and keeps the other events' own nodes", async () => {
    const list = [{ ...standup, start: at(12, "09:30"), end: at(12, "09:45") }, { ...focus, start: at(12, "11:00"), end: at(12, "11:30") }, { ...forum, start: at(12, "14:00"), end: at(12, "15:00") }];
    const { rerender } = await render({ view: "day", events: list, selectedId: "standup" });
    const before = events();
    const original = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, "format")!;
    const formattedAt: number[] = [];
    Object.defineProperty(Intl.DateTimeFormat.prototype, "format", {
      configurable: true,
      get(this: Intl.DateTimeFormat) {
        const bound: (date?: Date | number) => string = original.get!.call(this);
        return (date?: Date | number) => {
          formattedAt.push(new Date(date ?? 0).getTime());
          return bound(date);
        };
      },
    });
    try {
      await rerender({ view: "day", events: list, selectedId: "focus" });
    } finally {
      Object.defineProperty(Intl.DateTimeFormat.prototype, "format", original);
    }
    const starts = list.flatMap((event) => [new Date(event.start).getTime(), new Date(event.end).getTime()]);
    expect(formattedAt.filter((time) => starts.includes(time))).toEqual([]);
    events().forEach((element, index) => expect(element).toBe(before[index]));
    expect(events().map((element) => element.getAttribute("aria-current"))).toEqual(before.map((element) => (element === titled("Focus time") ? "true" : null)));
  });

  it("draws keyboard focus apart from selection, at once: a ring outside the event, where selection is a deeper fill", async () => {
    await render({ view: "day", events: [forum, focus], selectedId: "forum" });
    const colour = (value: string) => {
      const probe = document.createElement("span");
      probe.style.color = value;
      document.body.append(probe);
      mounted.push(probe);
      return getComputedStyle(probe).color;
    };
    const look = (element: Element) => {
      const style = getComputedStyle(element);
      return { outline: style.outlineStyle, offset: style.outlineOffset, outlineColour: style.outlineColor, shadow: style.boxShadow };
    };
    const selected = titled("Architecture forum");
    const unfocused = look(selected);
    expect(unfocused.outline).toBe("none");
    expect(unfocused.shadow).toBe("none");
    // The keyboard reaches the selected event: the ring shows, in the theme's ring colour, with a gap, and the fill stays.
    titled("Focus time").focus();
    await press("{ArrowUp}");
    expect(document.activeElement).toBe(selected);
    const focused = look(selected);
    expect([focused.outline, focused.offset, focused.outlineColour]).toEqual(["solid", "2px", colour("var(--ring)")]);
    // Keyboard focus draws its ring and colours at once (as its popover closes, the ring is back in the ring's colour on
    // the same frame), where a pointer's hover still eases.
    expect(getComputedStyle(selected).transitionDuration).toBe("0s");
    expect(focused.shadow).toBe(unfocused.shadow);
    // An event that is not selected shows the same ring when focused.
    await press("{ArrowDown}");
    expect(document.activeElement).toBe(titled("Focus time"));
    expect([look(titled("Focus time")).outline, look(titled("Focus time")).offset, look(titled("Focus time")).shadow]).toEqual(["solid", "2px", "none"]);
  });

  it("calls onEventSelect with the event pressed, or opened with Enter, and moves the Tab stop there", async () => {
    const select = vi.fn();
    await render({ events: [forum, focus], onEventSelect: select, view: "day" });
    await userEvent.click(titled("Focus time"));
    await act(async () => {});
    expect(select).toHaveBeenLastCalledWith(focus, { element: titled("Focus time"), background: false });
    expect(titled("Focus time").tabIndex).toBe(0);
    titled("Architecture forum").focus();
    await press("{Enter}");
    expect(select).toHaveBeenLastCalledWith(forum, { element: titled("Architecture forum"), background: false });
    expect(titled("Architecture forum").tagName).toBe("BUTTON");
    expect(titled("Architecture forum").getAttribute("type")).toBe("button");
    expect(titled("Architecture forum").dataset.ouroControl).toBe("time-grid");
    expect(titled("Architecture forum").dataset.ouroPart).toBe("event");
  });

  it("takes a press on an event without onEventSelect", async () => {
    await render({ view: "day", events: [forum] });
    await userEvent.click(titled("Architecture forum"));
    await act(async () => {});
    expect(titled("Architecture forum").tabIndex).toBe(0);
  });

  it("makes an event with href a link", async () => {
    const select = vi.fn();
    await render({ events: [{ ...forum, href: "#forum" }], onEventSelect: select, view: "day" });
    const link = titled("Architecture forum");
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("#forum");
    expect(link.dataset.ouroPart).toBe("event-link");
    expect(link.dataset.ouroControl).toBe("time-grid");
    await userEvent.click(link);
    expect(select).toHaveBeenCalledWith(expect.objectContaining({ id: "forum" }), { element: link, background: false });
  });

  describe("keyboard slots", () => {
    const named = (grid: HTMLElement) => {
      const focus = grid.querySelector<HTMLElement>('[role="grid"]')!;
      const id = focus.getAttribute("aria-activedescendant");
      return plain(id ? document.getElementById(id)!.textContent : null);
    };
    const open = async (props: Partial<TimeGridProps> = {}, wrap?: (grid: ReactNode) => ReactNode) => {
      const slot = vi.fn();
      const { grid } = await render({ view: "week", onSlotSelect: slot, ...props }, wrap);
      const focus = grid.querySelector<HTMLElement>('[role="grid"]')!;
      await act(async () => focus.focus());
      return { grid, focus, slot };
    };

    it("is a Tab stop named by the app's label, and names the slot it lands on at now", async () => {
      const { grid, focus } = await open();
      expect(focus.getAttribute("aria-label")).toBe("Time slots");
      expect(document.activeElement).toBe(focus);
      expect(named(grid)).toBe("Thursday, March 12, 10:30 AM");
    });

    it("leaves the slots with Tab and Shift+Tab, never holding focus, and is one stop ahead of the events", async () => {
      const { grid, focus } = await open();
      await pressTab();
      expect(document.activeElement).not.toBe(focus);
      expect(grid.querySelectorAll('[role="grid"][tabindex="0"]')).toHaveLength(1);
      expect(focus.getAttribute("aria-activedescendant")).toBeNull();
      await pressTab({ shift: true });
      expect(document.activeElement).toBe(focus);
      expect(focus.getAttribute("tabindex")).toBe("0");
    });

    it("returns to the slot it was on when focus leaves the grid and comes back, as after a dialog closes", async () => {
      const { grid, focus } = await open();
      await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowRight}");
      const was = named(grid);
      await act(async () => focus.blur());
      expect(focus.getAttribute("aria-activedescendant")).toBeNull();
      await act(async () => focus.focus());
      expect(named(grid)).toBe(was);
    });

    it("returns to the last slot of the last day exactly, and to the last day left when the view shows fewer", async () => {
      const onSlotSelect = vi.fn();
      const { grid, rerender } = await render({ view: "week", onSlotSelect });
      const focus = grid.querySelector<HTMLElement>('[role="grid"]')!;
      await act(async () => focus.focus());
      await userEvent.keyboard("{End}{ArrowRight}{ArrowRight}{ArrowRight}");
      const was = named(grid);
      expect(was).toBe("Saturday, March 14, 11:30 PM");
      await act(async () => focus.blur());
      await act(async () => focus.focus());
      expect(named(grid)).toBe(was);
      await act(async () => focus.blur());
      await rerender({ view: "day", onSlotSelect });
      await act(async () => grid.querySelector<HTMLElement>('[role="grid"]')!.focus());
      expect(named(grid)).toBe("Thursday, March 12, 11:30 PM");
    });

    it("moves a slot with Up and Down, an hour with Page Up and Page Down, and to the day's ends with Home and End", async () => {
      const { grid } = await open();
      await userEvent.keyboard("{ArrowDown}");
      expect(named(grid)).toBe("Thursday, March 12, 11:00 AM");
      await userEvent.keyboard("{ArrowUp}{ArrowUp}");
      expect(named(grid)).toBe("Thursday, March 12, 10:00 AM");
      await userEvent.keyboard("{PageDown}");
      expect(named(grid)).toBe("Thursday, March 12, 11:00 AM");
      await userEvent.keyboard("{PageUp}{PageUp}");
      expect(named(grid)).toBe("Thursday, March 12, 9:00 AM");
      await userEvent.keyboard("{Home}");
      expect(named(grid)).toBe("Thursday, March 12, 12:00 AM");
      await userEvent.keyboard("{End}");
      expect(named(grid)).toBe("Thursday, March 12, 11:30 PM");
    });

    it("keeps Home, End, Page Up and Page Down the same in right-to-left", async () => {
      const { grid } = await open({}, (node) => <div dir="rtl">{node}</div>);
      await userEvent.keyboard("{Home}");
      expect(named(grid)).toBe("Thursday, March 12, 12:00 AM");
      await userEvent.keyboard("{End}");
      expect(named(grid)).toBe("Thursday, March 12, 11:30 PM");
      await userEvent.keyboard("{PageUp}");
      expect(named(grid)).toBe("Thursday, March 12, 10:30 PM");
    });

    it("moves a day with Left and Right, mirrored in right-to-left, and stops at the edges", async () => {
      const { grid } = await open();
      await userEvent.keyboard("{ArrowRight}");
      expect(named(grid)).toBe("Friday, March 13, 10:30 AM");
      await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
      expect(named(grid)).toBe("Wednesday, March 11, 10:30 AM");
      await userEvent.keyboard("{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}");
      expect(named(grid)).toBe("Sunday, March 8, 10:30 AM");
    });

    it("mirrors Left and Right in right-to-left", async () => {
      const { grid } = await open({}, (inner) => <div dir="rtl">{inner}</div>);
      await userEvent.keyboard("{ArrowLeft}");
      expect(named(grid)).toBe("Friday, March 13, 10:30 AM");
    });

    it("selects the slot with Enter or Space, for the grid's slot length", async () => {
      const { slot } = await open({ slotMinutes: 60 });
      await userEvent.keyboard("{Enter}");
      expect(slot).toHaveBeenLastCalledWith({ start: new Date("2026-03-12T10:00:00-04:00"), end: new Date("2026-03-12T11:00:00-04:00") });
      await userEvent.keyboard("{ArrowDown} ");
      expect(slot).toHaveBeenLastCalledWith({ start: new Date("2026-03-12T11:00:00-04:00"), end: new Date("2026-03-12T12:00:00-04:00") });
    });

    it("keeps Enter and Space from scrolling the page or pressing a button while they select a slot", async () => {
      const { focus } = await open();
      for (const key of ["Enter", " "]) {
        const press = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
        await act(async () => void focus.dispatchEvent(press));
        expect(press.defaultPrevented).toBe(true);
      }
    });

    it("moves an hour with Page Down on the slots, and leaves the period to Alt+Down, and drops the cursor on blur", async () => {
      const onDateChange = vi.fn();
      const { grid } = await open({ onDateChange });
      await userEvent.keyboard("{PageDown}");
      expect(onDateChange).not.toHaveBeenCalled();
      await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
      expect(onDateChange).toHaveBeenCalledTimes(1);
      await act(async () => (grid.querySelector<HTMLElement>('[role="grid"]')!).blur());
      expect(grid.querySelector("[data-ouro-time-grid-cursor]")).toBeNull();
    });

    it("keeps a cursor on a day that exists when the view shrinks under a focused grid", async () => {
      const slot = vi.fn();
      const { grid, rerender } = await render({ view: "week", onSlotSelect: slot });
      await act(async () => grid.querySelector<HTMLElement>('[role="grid"]')!.focus());
      await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
      await rerender({ view: "day", onSlotSelect: slot });
      expect(named(grid)).toBe("Thursday, March 12, 10:30 AM");
      await userEvent.keyboard("{Enter}");
      expect(slot).toHaveBeenCalledTimes(1);
    });

    it("draws the keyboard's slot as an empty dashed outline, not a filled card that reads as an event", async () => {
      const { grid } = await open();
      const style = getComputedStyle(grid.querySelector<HTMLElement>("[data-ouro-time-grid-cursor]")!);
      expect(style.borderStyle).toBe("dashed");
      expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    });

    it.each(["ltr", "rtl"] as const)("keeps an occupied keyboard slot's time and day visible without covering the event in %s", async (dir) => {
      const event = { id: "busy", title: "Architecture forum", start: at(12, "10:00"), end: at(12, "11:00") };
      const { grid } = await open({ view: "day", events: [event] }, (inner) => <div dir={dir}>{inner}</div>);
      const cursor = grid.querySelector<HTMLElement>("[data-ouro-time-grid-cursor]")!;
      const time = grid.querySelector<HTMLElement>('[data-slot="time-grid-slot-text"]')!;
      const header = grid.querySelector<HTMLElement>("[data-ouro-time-grid-head]")!;
      const occupied = grid.querySelector<HTMLElement>('[data-ouro-event-key]')!;
      expect(plain(time.textContent)).toBe("10:30 AM");
      expect(header.contains(time)).toBe(true);
      const day = grid.querySelector<HTMLElement>("[data-ouro-time-grid-cursor-day]")!;
      expect(day.textContent?.trim()).toContain("12");
      expect(getComputedStyle(day.querySelector(".rounded-full")!).outlineStyle).toBe("solid");
      const a = time.getBoundingClientRect();
      const b = occupied.getBoundingClientRect();
      expect(a.right <= b.left - 2 || b.right <= a.left - 2 || a.bottom <= b.top - 2 || b.bottom <= a.top - 2).toBe(true);
      expect(named(grid)).toBe("Thursday, March 12, 10:30 AM");
      await userEvent.keyboard("{ArrowDown}");
      expect(cursor.querySelector('[data-slot="time-grid-slot-text"]')?.textContent).toContain("11:00");
      expect(grid.querySelector("[data-ouro-time-grid-cursor-day]")).toBeNull();
    });

    it("marks only the occupied day and gives other days their full slot width", async () => {
      const event = { id: "busy", title: "Architecture forum", start: at(12, "10:00"), end: at(12, "11:00") };
      const { grid } = await open({ view: "week", events: [event] });
      const header = grid.querySelector<HTMLElement>("[data-ouro-time-grid-head]")!;
      const marked = () => [...header.querySelectorAll<HTMLElement>("[data-ouro-time-grid-cursor-day]")];
      const slot = () => grid.querySelector<HTMLElement>("[data-ouro-time-grid-cursor]")!;
      const inset = () => parseFloat(getComputedStyle(slot()).insetInlineStart);
      expect(marked()).toHaveLength(1);
      expect(marked()[0]!.textContent).toContain("12");
      const todayInset = inset();
      const days = [...header.children].slice(1, 8);
      expect(days.filter((day) => getComputedStyle(day.querySelector(".rounded-full")!).outlineStyle === "solid")).toEqual(marked());
      await userEvent.keyboard("{ArrowLeft}");
      expect(marked()).toEqual([]);
      expect(header.querySelector('[data-slot="time-grid-slot-text"]')).toBeNull();
      expect(slot().querySelector('[data-slot="time-grid-slot-text"]')?.textContent).toContain("10:30");
      expect(inset()).toBeLessThan(todayInset);
    });

    it("scrolls a slot clear of the sticky day header", async () => {
      const { grid } = await open();
      const cursor = grid.querySelector<HTMLElement>("[data-ouro-time-grid-cursor]")!;
      const head = grid.querySelector<HTMLElement>("[data-ouro-time-grid-head]")!;
      expect(head.getBoundingClientRect().height).toBeGreaterThan(0);
      expect(parseFloat(cursor.style.scrollMarginTop)).toBeCloseTo(head.getBoundingClientRect().height, 0);
    });

    it("names a different cell as the active descendant after each arrow, so a screen reader announces the move", async () => {
      const { focus } = await open();
      const seen = [focus.getAttribute("aria-activedescendant")];
      for (const key of ["{ArrowDown}", "{ArrowRight}", "{ArrowUp}"]) {
        await userEvent.keyboard(key);
        seen.push(focus.getAttribute("aria-activedescendant"));
      }
      expect(new Set(seen).size).toBe(seen.length);
      expect(document.getElementById(seen.at(-1)!)!.getAttribute("role")).toBe("gridcell");
    });

    it("scrolls the slot into view only as far as needed", async () => {
      const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
      try {
        await open();
        const cursorCalls = scroll.mock.calls.filter((_, i) => (scroll.mock.contexts[i] as HTMLElement).hasAttribute("data-ouro-time-grid-cursor"));
        expect(cursorCalls.at(-1)).toEqual([{ block: "nearest", inline: "nearest" }]);
      } finally {
        scroll.mockRestore();
      }
    });

    it("starts on the first day at the working day's start when now is outside the week the grid shows", async () => {
      const { grid } = await open({ now: "2026-03-20T15:10:00-04:00", workingHours: { start: 9, end: 17 } });
      expect(named(grid)).toBe("Sunday, March 8, 9:00 AM");
    });

    it("starts on today, at the slot holding now, even when the working day starts earlier", async () => {
      const { grid } = await open({ workingHours: { start: 8, end: 17 }, slotMinutes: 60 });
      expect(named(grid)).toBe("Thursday, March 12, 10:00 AM");
    });

    it("stops at the last day, and at the last slot whatever its length", async () => {
      const { grid } = await open({ slotMinutes: 60 });
      await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}");
      expect(named(grid)).toBe("Saturday, March 14, 10:00 AM");
      await userEvent.keyboard("{End}{ArrowDown}{PageDown}");
      expect(named(grid)).toBe("Saturday, March 14, 11:00 PM");
      await userEvent.keyboard("{Home}{ArrowUp}{PageUp}");
      expect(named(grid)).toBe("Saturday, March 14, 12:00 AM");
    });

    it("starts at the slot holding now when today is the week's first day", async () => {
      const { grid } = await open({ date: "2026-03-08", now: "2026-03-08T14:10:00-04:00", workingHours: { start: 9, end: 17 } });
      expect(named(grid)).toBe("Sunday, March 8, 2:00 PM");
    });

    it("lands on a slot in view, leaving the scroll alone, when now is hours above what the grid shows", async () => {
      const slot = vi.fn();
      const { grid } = await render({ view: "week", onSlotSelect: slot, now: "2026-03-12T04:10:00-04:00", workingHours: { start: 8, end: 17 } }, (grid) => <div style={{ width: "1000px", height: "400px" }}>{grid}</div>);
      const viewport = grid.querySelector<HTMLElement>("[data-scroll-viewport]")!;
      await expect.poll(() => viewport.scrollTop).toBeGreaterThan(0);
      const before = viewport.scrollTop;
      await act(async () => grid.querySelector<HTMLElement>('[role="grid"]')!.focus());
      await expect.poll(() => viewport.scrollTop).toBe(before);
      const body = grid.querySelector<HTMLElement>("[data-ouro-time-grid-body]")!;
      const cell = plain(document.getElementById(grid.querySelector('[role="grid"]')!.getAttribute("aria-activedescendant")!)!.textContent);
      const minutes = (/(\d+):(\d+) (AM|PM)/.exec(cell) ?? []).slice(1);
      const at = (((Number(minutes[0]) % 12) + (minutes[2] === "PM" ? 12 : 0)) * 60 + Number(minutes[1])) / 1440 * body.offsetHeight;
      expect(at).toBeGreaterThanOrEqual(before - 1);
      expect(at).toBeLessThan(before + body.offsetHeight / 24);
    });

    it("starts on the day's last slot when now is in its last minutes", async () => {
      const { grid } = await open({ now: "2026-03-12T23:50:00-04:00" });
      expect(named(grid)).toBe("Thursday, March 12, 11:30 PM");
    });

    it("moves back from the last day by one day, after pressing Right past it", async () => {
      const { grid } = await open();
      await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowLeft}");
      expect(named(grid)).toBe("Friday, March 13, 10:30 AM");
    });

    it("draws the cursor at its slot's top, one slot tall", async () => {
      const heights: number[] = [];
      for (const slotMinutes of [30, 60] as const) {
        const { grid } = await open({ slotMinutes });
        heights.push(grid.querySelector<HTMLElement>("[data-ouro-time-grid-cursor]")!.getBoundingClientRect().height);
      }
      const [short, tall] = heights as [number, number];
      expect(short).toBeGreaterThan(0);
      expect(tall).toBeCloseTo(short * 2, 0);
    });

    it("draws no slots, and throws nothing, when the date is not a date", async () => {
      const { grid } = await render({ view: "week", date: "not a date", onSlotSelect: vi.fn() });
      expect(grid.querySelector('[role="grid"]')).toBeNull();
    });

    it("scrolls the slot below the sticky day header, from either end of the day", async () => {
      const { grid } = await open({ className: "h-[20rem]" });
      const clear = () => {
        const cursor = grid.querySelector<HTMLElement>("[data-ouro-time-grid-cursor]")!.getBoundingClientRect();
        const head = grid.querySelector<HTMLElement>("[data-ouro-time-grid-head]")!.getBoundingClientRect();
        const area = viewport().getBoundingClientRect();
        return [cursor.top >= head.bottom - 1, cursor.bottom <= area.bottom + 1];
      };
      await userEvent.keyboard("{End}");
      await expect.poll(() => clear()[0]).toBe(true);
      await userEvent.keyboard("{Home}");
      await expect.poll(() => clear()[0]).toBe(true);
      await expect.poll(() => clear()[1]).toBe(true);
    });

    it("scrolls the slot clear of a toast over the bottom of the page", async () => {
      const toast = document.createElement("div");
      toast.setAttribute("data-ouro-toast-id", "t");
      toast.style.cssText = "position:fixed;inset-inline:0;bottom:0;height:5rem;background:#ccc";
      document.body.append(toast);
      try {
        const { grid } = await open({ className: "h-[calc(100vh-1rem)]" });
        const cursor = grid.querySelector<HTMLElement>("[data-ouro-time-grid-cursor]")!;
        await userEvent.keyboard("{Home}");
        await expect.poll(() => viewport().scrollTop).toBe(0);
        const { top, height } = cursor.getBoundingClientRect();
        const steps = Math.ceil((toast.getBoundingClientRect().top - top) / height);
        await userEvent.keyboard("{ArrowDown}".repeat(steps));
        const gap = () => toast.getBoundingClientRect().top - cursor.getBoundingClientRect().bottom;
        await expect.poll(() => gap() >= 8 && gap() < 60).toBe(true);
        expect(cursor.style.scrollMarginBottom).toBe(`${innerHeight - toast.getBoundingClientRect().top + 8}px`);
        toast.remove();
        await userEvent.keyboard("{ArrowUp}");
        await expect.poll(() => cursor.style.scrollMarginBottom).toBe("");
      } finally {
        toast.remove();
      }
    });

    it("keeps clearing the slot while a toast slides in late, then stops once the grid is gone", async () => {
      const request = window.requestAnimationFrame.bind(window);
      const frames = vi.spyOn(window, "requestAnimationFrame");
      const toast = document.createElement("div");
      toast.setAttribute("data-ouro-toast-id", "t");
      toast.style.cssText = "position:fixed;inset-inline:0;bottom:0;height:5rem;background:#ccc;display:none";
      document.body.append(toast);
      try {
        const { grid } = await open({ className: "h-[calc(100vh-1rem)]" });
        const cursor = grid.querySelector<HTMLElement>("[data-ouro-time-grid-cursor]")!;
        // The loop clears for a bounded run of frames after a move, so the toast appears in the first frame that runs after it, never on a timer a loaded runner can outlast.
        let armed = true;
        frames.mockImplementation((callback) =>
          request((time) => {
            callback(time);
            if (armed) toast.style.display = "block";
            armed = false;
          }),
        );
        await userEvent.keyboard("{End}");
        await expect.poll(() => viewport().scrollTop).toBeGreaterThan(0);
        await expect.poll(() => cursor.style.scrollMarginBottom).not.toBe("");
        await userEvent.keyboard("{ArrowUp}");
        const started = frames.mock.calls.length;
        // real clock: the loop is a bounded run of animation frames, so the count is read once they have all run
        await new Promise((resolve) => setTimeout(resolve, 1500));
        expect(frames.mock.calls.length - started).toBeLessThanOrEqual(40);
        await act(async () => roots.splice(0).forEach((root) => root.unmount()));
        const after = frames.mock.calls.length;
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        expect(frames.mock.calls.length - after).toBe(2);
      } finally {
        toast.remove();
        frames.mockRestore();
      }
    });

    it("draws the slot with an outline-weight border that forced colours keep, and adds nothing without onSlotSelect", async () => {
      const { grid } = await open();
      const cursor = grid.querySelector<HTMLElement>("[data-ouro-time-grid-cursor]")!;
      expect(cursor.className).toContain("forced-colors:border-[Highlight]");
      expect(getComputedStyle(cursor).borderTopWidth).toBe("2px");
      const plainGrid = (await render({ view: "week" })).grid;
      expect(plainGrid.querySelector('[role="grid"]')).toBeNull();
      expect(plainGrid.querySelector("[data-ouro-time-grid-cursor]")).toBeNull();
    });
  });

  it("gives onSlotSelect the dragged range, from the first slot to the end of the last, whichever way it is dragged", async () => {
    const slot = vi.fn();
    const { grid } = await render({ view: "day", onSlotSelect: slot });
    const slots = grid.querySelector<HTMLElement>("[data-ouro-time-grid-slots]")!;
    const y = (minutes: number) => {
      const box = slots.getBoundingClientRect();
      return box.top + (box.height * minutes) / 1440;
    };
    const fire = (type: string, minutes: number) => slots.dispatchEvent(new PointerEvent(type, { bubbles: true, clientY: y(minutes), pointerType: "mouse", button: 0, pointerId: 41 }));
    fire("pointerdown", 605);
    await act(async () => {});
    fire("pointermove", 725);
    await act(async () => {});
    expect(grid.querySelector("[data-ouro-time-grid-drag]")).not.toBeNull();
    expect(plain(grid.querySelector("[data-ouro-time-grid-drag]")!.textContent)).toBe("10:00 AM – 12:30 PM");
    fire("pointerup", 725);
    slots.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: y(725) }));
    await act(async () => {});
    expect(slot).toHaveBeenCalledTimes(1);
    expect(slot).toHaveBeenLastCalledWith({ start: new Date("2026-03-12T10:00:00-04:00"), end: new Date("2026-03-12T12:30:00-04:00") });
    fire("pointerdown", 725);
    await act(async () => {});
    fire("pointermove", 605);
    await act(async () => {});
    fire("pointerup", 605);
    expect(slot).toHaveBeenLastCalledWith({ start: new Date("2026-03-12T10:00:00-04:00"), end: new Date("2026-03-12T12:30:00-04:00") });
    await act(async () => {});
    expect(grid.querySelector("[data-ouro-time-grid-drag]")).toBeNull();
  });

  it("draws no hovered-slot label over the dragged range, so only the range's own start and end are named", async () => {
    const { grid } = await render({ view: "day", onSlotSelect: vi.fn() });
    const slots = grid.querySelector<HTMLElement>("[data-ouro-time-grid-slots]")!;
    const y = (minutes: number) => {
      const box = slots.getBoundingClientRect();
      return box.top + (box.height * minutes) / 1440;
    };
    const fire = (type: string, minutes: number) => slots.dispatchEvent(new PointerEvent(type, { bubbles: true, clientY: y(minutes), pointerType: "mouse", button: 0, pointerId: 43 }));
    const labels = () => [...grid.querySelectorAll("[data-ouro-time-grid-slot]")].map((node) => plain(node.textContent));
    fire("pointermove", 605);
    await act(async () => {});
    expect(labels()).toEqual(["10:00 AM"]);
    fire("pointerdown", 605);
    await act(async () => {});
    fire("pointermove", 725);
    await act(async () => {});
    expect(plain(grid.querySelector("[data-ouro-time-grid-drag]")!.textContent)).toBe("10:00 AM – 12:30 PM");
    expect(labels()).toEqual([]);
    fire("pointerup", 725);
    await act(async () => {});
    expect(labels()).toEqual(["12:00 PM"]);
  });

  it("shows the dragged range as it grows, and only reads Escape while a drag is held", async () => {
    const slot = vi.fn();
    const { grid } = await render({ view: "day", onSlotSelect: slot });
    const slots = grid.querySelector<HTMLElement>("[data-ouro-time-grid-slots]")!;
    const y = (minutes: number) => {
      const box = slots.getBoundingClientRect();
      return box.top + (box.height * minutes) / 1440;
    };
    const fire = (type: string, minutes: number) => slots.dispatchEvent(new PointerEvent(type, { bubbles: true, clientY: y(minutes), pointerType: "mouse", button: 0, pointerId: 45 }));
    const click = (minutes: number) => slots.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: y(minutes) }));
    const preview = () => grid.querySelector<HTMLElement>("[data-ouro-time-grid-drag]");
    const key = (name: string) => document.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
    // An Escape with no drag held swallows nothing.
    key("Escape");
    click(605);
    expect(slot).toHaveBeenCalledTimes(1);
    // A press shows no range until it moves to another slot, and a zero-length drag gives none.
    fire("pointerdown", 605);
    await act(async () => {});
    expect(preview()).toBeNull();
    fire("pointerup", 605);
    expect(slot).toHaveBeenCalledTimes(1);
    click(605);
    expect(slot).toHaveBeenCalledTimes(2);
    // Dragged up from 12:05 to 10:05, the range covers 10:00 to 12:30; another key leaves it held.
    fire("pointerdown", 725);
    await act(async () => {});
    fire("pointermove", 605);
    await act(async () => {});
    key("a");
    await act(async () => {});
    await expect
      .poll(() => {
        const box = preview()!.getBoundingClientRect();
        const slotsBox = slots.getBoundingClientRect();
        return [Math.round(((box.top - slotsBox.top) / slotsBox.height) * 1440), Math.round((box.height / slotsBox.height) * 1440)];
      })
      .toEqual([600, 150]);
    fire("pointercancel", 605);
    await act(async () => {});
    expect(preview()).toBeNull();
    // Once the drag has ended, Escape is no longer listened to, so the next click still selects.
    key("Escape");
    click(905);
    expect(slot).toHaveBeenCalledTimes(3);
  });

  it("keeps a drag to the day it began in, and swallows only the click that ends it", async () => {
    const slot = vi.fn();
    const { grid } = await render({ view: "work-week", onSlotSelect: slot });
    const [first, second] = [...grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-slots]")];
    const y = (minutes: number) => {
      const box = first!.getBoundingClientRect();
      return box.top + (box.height * minutes) / 1440;
    };
    const fire = (target: HTMLElement, type: string, minutes: number) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientY: y(minutes), pointerType: "mouse", button: 0, pointerId: 47 }));
    fire(first!, "pointerdown", 605);
    await act(async () => {});
    fire(second!, "pointermove", 725);
    await act(async () => {});
    expect(grid.querySelector("[data-ouro-time-grid-drag]")).toBeNull();
    fire(first!, "pointermove", 725);
    await act(async () => {});
    fire(first!, "pointerup", 725);
    first!.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: y(725) }));
    expect(slot).toHaveBeenCalledTimes(1);
    first!.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: y(905) }));
    expect(slot).toHaveBeenCalledTimes(2);
  });

  it("starts a drag only from the primary mouse button, and captures the pointer so the drag follows it out of the column", async () => {
    const slot = vi.fn();
    const { grid } = await render({ view: "day", onSlotSelect: slot });
    const slots = grid.querySelector<HTMLElement>("[data-ouro-time-grid-slots]")!;
    const box = slots.getBoundingClientRect();
    const y = (minutes: number) => box.top + (box.height * minutes) / 1440;
    const fire = (type: string, minutes: number, pointerType: string, button: number) =>
      slots.dispatchEvent(new PointerEvent(type, { bubbles: true, clientY: y(minutes), pointerType, button, pointerId: 46 }));
    const capture = vi.spyOn(slots, "setPointerCapture").mockImplementation(() => {});
    const preview = () => grid.querySelector("[data-ouro-time-grid-drag]");
    for (const [pointerType, button] of [["touch", 0], ["mouse", 2], ["pen", 0]] as const) {
      fire("pointerdown", 605, pointerType, button);
      await act(async () => {});
      fire("pointermove", 725, pointerType, button);
      await act(async () => {});
      expect(preview()).toBeNull();
    }
    expect(capture).not.toHaveBeenCalled();
    fire("pointerdown", 605, "mouse", 0);
    await act(async () => {});
    expect(capture).toHaveBeenCalledWith(46);
    fire("pointermove", 725, "mouse", 0);
    await act(async () => {});
    expect(preview()).not.toBeNull();
  });

  it("ends a drag without a range on Escape or a cancelled pointer, and a touch or a drag back to its start still gives one slot", async () => {
    const slot = vi.fn();
    const { grid } = await render({ view: "day", onSlotSelect: slot });
    const slots = grid.querySelector<HTMLElement>("[data-ouro-time-grid-slots]")!;
    const y = (minutes: number) => {
      const box = slots.getBoundingClientRect();
      return box.top + (box.height * minutes) / 1440;
    };
    const fire = (type: string, minutes: number, pointerType = "mouse") => slots.dispatchEvent(new PointerEvent(type, { bubbles: true, clientY: y(minutes), pointerType, button: 0, pointerId: 43 }));
    const click = (minutes: number) => slots.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: y(minutes) }));
    expect(getComputedStyle(slots).userSelect).toBe("none");
    fire("pointerdown", 605);
    await act(async () => {});
    fire("pointermove", 725);
    await act(async () => {});
    expect(grid.querySelector("[data-ouro-time-grid-drag]")).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await act(async () => {});
    expect(grid.querySelector("[data-ouro-time-grid-drag]")).toBeNull();
    fire("pointerup", 725);
    click(725);
    expect(slot).not.toHaveBeenCalled();
    fire("pointerdown", 605);
    await act(async () => {});
    fire("pointermove", 725);
    await act(async () => {});
    fire("pointercancel", 725);
    await act(async () => {});
    expect(grid.querySelector("[data-ouro-time-grid-drag]")).toBeNull();
    expect(slot).not.toHaveBeenCalled();
    // The click a cancelled drag swallowed does not outlive the next press: a touch tap still selects its slot.
    fire("pointerdown", 905, "touch");
    click(905);
    expect(slot).toHaveBeenCalledTimes(1);
    expect(slot).toHaveBeenLastCalledWith({ start: new Date("2026-03-12T15:00:00-04:00"), end: new Date("2026-03-12T15:30:00-04:00") });
    fire("pointerdown", 605);
    await act(async () => {});
    await act(async () => {});
    fire("pointermove", 725);
    await act(async () => {});
    fire("pointermove", 605);
    await act(async () => {});
    fire("pointerup", 605);
    click(605);
    expect(slot).toHaveBeenCalledTimes(2);
    expect(slot).toHaveBeenLastCalledWith({ start: new Date("2026-03-12T10:00:00-04:00"), end: new Date("2026-03-12T10:30:00-04:00") });
  });

  it("presses an empty slot with onSlotSelect, and shows a mouse the slot first", async () => {
    // WebKit sends a mouse move of its own when the page changes under a resting pointer, so the
    // pointer an earlier press left over the grid would show a slot of its own.
    const corner = document.createElement("div");
    Object.assign(corner.style, { position: "fixed", top: "0", left: "0", width: "8px", height: "8px" });
    document.body.append(corner);
    await userEvent.hover(corner);
    corner.remove();
    const slot = vi.fn();
    const { grid, rerender } = await render({ view: "day", onSlotSelect: slot });
    const slots = grid.querySelector<HTMLElement>("[data-ouro-time-grid-slots]")!;
    expect(slots.getAttribute("aria-hidden")).toBe("true");
    // the grid scrolls once its first resize is observed, so read the box at each use
    const y = (minutes: number) => {
      const box = slots.getBoundingClientRect();
      return box.top + (box.height * minutes) / 1440;
    };
    slots.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientY: y(605), pointerType: "mouse" }));
    await act(async () => {});
    expect(plain(grid.querySelector("[data-ouro-time-grid-slot]")!.textContent)).toBe("10:00 AM");
    expect((grid.querySelector("[data-ouro-time-grid-slot]") as HTMLElement).style.top).toBe("round(calc(var(--ouro-time-grid-hour) * 10), 1px)");
    expect((grid.querySelector("[data-ouro-time-grid-slot]") as HTMLElement).style.height).toBe("round(calc(var(--ouro-time-grid-hour) * 0.5), 1px)");
    slots.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: y(605) }));
    expect(slot).toHaveBeenLastCalledWith({ start: new Date("2026-03-12T10:00:00-04:00"), end: new Date("2026-03-12T10:30:00-04:00") });
    slots.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse", relatedTarget: document.body }));
    await act(async () => {});
    expect(grid.querySelector("[data-ouro-time-grid-slot]")).toBeNull();
    slots.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientY: y(605), pointerType: "touch" }));
    await act(async () => {});
    expect(grid.querySelector("[data-ouro-time-grid-slot]")).toBeNull();
    // The last slot of the day ends at midnight; a 15 or 60 minute slot follows slotMinutes.
    slots.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: y(1455) }));
    expect(slot).toHaveBeenLastCalledWith({ start: new Date("2026-03-12T23:30:00-04:00"), end: new Date("2026-03-13T00:00:00-04:00") });
    await rerender({ view: "day", onSlotSelect: slot, slotMinutes: 15 });
    slots.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: y(620) }));
    expect(slot).toHaveBeenLastCalledWith({ start: new Date("2026-03-12T10:15:00-04:00"), end: new Date("2026-03-12T10:30:00-04:00") });
    await rerender({ view: "day", onSlotSelect: slot, slotMinutes: 60 });
    slots.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: y(-5) }));
    expect(slot).toHaveBeenLastCalledWith({ start: new Date("2026-03-12T00:00:00-04:00"), end: new Date("2026-03-12T01:00:00-04:00") });
  });

  it("has no slots to press without onSlotSelect", async () => {
    const { grid } = await render({ view: "day" });
    expect(grid.querySelector("[data-ouro-time-grid-slots]")).toBeNull();
  });

  it("keeps back-to-back events a spacing step apart", async () => {
    const early: TimeGridEvent = { id: "early", title: "Early", start: at(12, "09:30"), end: at(12, "10:00") };
    const late: TimeGridEvent = { id: "late", title: "Late", start: at(12, "10:00"), end: at(12, "11:00") };
    const { grid } = await render({ view: "day", events: [early, late] });
    for (const spacing of [4, 8]) {
      grid.style.setProperty("--spacing", `${spacing}px`);
      const first = titled("Early").getBoundingClientRect();
      const second = titled("Late").getBoundingClientRect();
      expect(second.top - first.bottom).toBeGreaterThanOrEqual(spacing / 2);
    }
  });

  it.each(["busy", "free", "unanswered"] as const)("keeps a short %s event inside its place when the spacing step is larger than its duration on screen", async (status) => {
    const short: TimeGridEvent[] = ["23:58", "23:54", "23:48"].map((start) => ({
      id: start, title: start, start: at(12, start), end: at(13, "00:00"), status,
    }));
    const { grid } = await render({ view: "day", hourHeight: 3, style: { height: 400 }, events: short });
    for (const forcedColors of ["none", "active"] as const) {
      await commands.emulateMedia({ forcedColors });
      for (const spacing of [4, 8]) {
        grid.style.setProperty("--spacing", `${spacing}px`);
        for (const { title } of short) {
          const event = titled(title).getBoundingClientRect();
          const place = titled(title).closest("li")!.getBoundingClientRect();
          expect(place.height).toBeGreaterThan(0);
          expect(event.height).toBeGreaterThan(0);
          expect(event.bottom).toBeLessThanOrEqual(place.bottom + 0.1);
        }
      }
    }
  });

  it.each(["free", "unanswered"] as const)("keeps %s all-day outlines and background bars at their intended weight", async (status) => {
    const allDay: TimeGridEvent = { id: "all-day", title: "All day", start: "2026-03-12", status };
    const background: TimeGridEvent = { id: "background", title: "Background", start: at(12, "09:00"), end: at(12, "10:00"), status };
    await render({ view: "week", events: [allDay], backgroundEvents: [background] });
    expect(getComputedStyle(titled("All day")).borderTopWidth).toBe("1px");
    const bar = events().find((element) => element.hasAttribute("data-background"))!;
    expect(getComputedStyle(bar).borderTopWidth).toBe("0px");
  });

  it.each(["ltr", "rtl"] as const)("keeps the now label a spacing step clear of the dot in %s", async (direction) => {
    const { grid } = await render({ view: "day" }, (content) => <div dir={direction}>{content}</div>);
    const label = grid.querySelector<HTMLElement>("[data-slot='time-grid-now-text']")!.getBoundingClientRect();
    const dot = grid.querySelector<HTMLElement>("[data-ouro-time-grid-now='today'] span")!.getBoundingClientRect();
    const gap = direction === "ltr" ? dot.left - label.right : label.left - dot.right;
    expect(gap).toBeGreaterThanOrEqual(2);
  });

  it.each(["ltr", "rtl"] as const)("keeps both slot outlines clear of the now dot in %s", async (direction) => {
    const { grid } = await render({ view: "day", slotMinutes: 30, onSlotSelect: vi.fn() }, (content) => <div dir={direction}>{content}</div>);
    const focus = grid.querySelector<HTMLElement>("[data-slot='time-grid-slots']")!;
    const slots = grid.querySelector<HTMLElement>("[data-ouro-time-grid-slots]")!;
    const dot = grid.querySelector<HTMLElement>("[data-ouro-time-grid-now='today'] span")!;
    const gap = () => {
      const mark = grid.querySelector<HTMLElement>("[data-ouro-time-grid-slot]")!.getBoundingClientRect();
      const point = dot.getBoundingClientRect();
      return direction === "ltr" ? mark.left - point.right : point.left - mark.right;
    };
    await act(async () => focus.focus());
    for (const spacing of [4, 8]) {
      grid.style.setProperty("--spacing", `${spacing}px`);
      expect(gap()).toBeGreaterThanOrEqual(spacing / 2);
    }
    await act(async () => focus.blur());
    const box = slots.getBoundingClientRect();
    await act(async () => slots.dispatchEvent(new PointerEvent("pointermove", {
      bubbles: true, pointerType: "mouse", clientY: box.top + box.height * (10 * 60 + 41) / 1440,
    })));
    expect(gap()).toBeGreaterThanOrEqual(4);
  });

  it.each(["focus", "hover"] as const)("keeps slot text legible where the now line crosses it on %s", async (state) => {
    const { grid } = await render({ view: "day", slotMinutes: 30, onSlotSelect: vi.fn() });
    const focus = grid.querySelector<HTMLElement>("[data-slot='time-grid-slots']")!;
    const slots = grid.querySelector<HTMLElement>("[data-ouro-time-grid-slots]")!;
    const line = grid.querySelector<HTMLElement>("[data-ouro-time-grid-now='today']")!;
    if (state === "focus") await act(async () => focus.focus());
    else {
      const box = slots.getBoundingClientRect();
      await act(async () => slots.dispatchEvent(new PointerEvent("pointermove", {
        bubbles: true, pointerType: "mouse", clientY: box.top + box.height * (10 * 60 + 41) / 1440,
      })));
    }
    const slot = grid.querySelector<HTMLElement>("[data-ouro-time-grid-slot]")!;
    const text = slot.querySelector<HTMLElement>("[data-slot='time-grid-slot-text']")!;
    expect(text).not.toBeNull();
    expect(line.getBoundingClientRect().top).toBeGreaterThan(text.getBoundingClientRect().top);
    expect(line.getBoundingClientRect().top).toBeLessThan(text.getBoundingClientRect().bottom);
    expect(getComputedStyle(text).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(Number(getComputedStyle(text).zIndex)).toBeGreaterThan(Number(getComputedStyle(line).zIndex));
    expect(getComputedStyle(slot).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  it("keeps the slots focus ring above the grid lines and events", async () => {
    const { grid } = await render({ view: "day", events: [forum], onSlotSelect: vi.fn() });
    const slots = grid.querySelector<HTMLElement>("[data-slot='time-grid-slots']")!;
    await userEvent.keyboard("{ArrowDown}");
    await act(async () => slots.focus());
    expect(slots.matches(":focus-visible")).toBe(true);
    const level = Number(getComputedStyle(slots).zIndex);
    expect(level).toBeGreaterThan(Number(getComputedStyle(titled("Architecture forum")).zIndex));
    expect(level).toBeGreaterThan(Number(getComputedStyle(grid.querySelector("[data-ouro-time-grid-now='today']")!).zIndex));
  });

  it("runs the now line across today, under the events, with the time beside it", async () => {
    const { grid } = await render({ events: [forum], nowAdornment: <span data-testid="sun">☀</span> });
    const lines = [...grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-now]")];
    expect(lines.map((line) => line.dataset.ouroTimeGridNow)).toEqual(["", "", "", "", "today", "", ""]);
    expect(lines.every((line) => line.style.top === "round(calc(var(--ouro-time-grid-hour) * 10.683333333333334), 1px)" && line.getAttribute("aria-hidden") === "true")).toBe(true);
    const line = lines[4]!;
    const event = titled("Architecture forum");
    expect(Number(getComputedStyle(line).zIndex)).toBeLessThan(Number(getComputedStyle(event).zIndex));
    expect(getComputedStyle(event).backgroundColor).not.toMatch(/rgba\(.*,\s*0\)|transparent/);
    expect(line.querySelectorAll("span")).toHaveLength(1);
    expect(lines[0]!.querySelectorAll("span")).toHaveLength(0);
    const label = grid.querySelector<HTMLElement>("[data-ouro-time-grid-now-label]")!;
    expect(plain(label.textContent)).toBe("☀10:41");
    expect(label.closest("[aria-hidden]")).not.toBeNull();
    expect(label.style.top).toBe(line.style.top);
    expect([getComputedStyle(line).borderTopWidth, getComputedStyle(lines[0]!).borderTopWidth]).toEqual(["2px", "1px"]);
    // The hour label the now line would cover gives way: 11 AM is 19 minutes away.
    const hours = [...grid.querySelectorAll("[data-ouro-time-grid-body] > [aria-hidden]:not([data-slot=time-grid-lines]) > span:not([data-ouro-time-grid-now-label])")].map((span) => plain(span.textContent));
    expect(hours).toHaveLength(22);
    expect(hours).not.toContain("11 AM");
    expect(hours).toContain("10 AM");
    const tenLabel = [...grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-body] > [aria-hidden]:not([data-slot=time-grid-lines]) > span")].find((span) => plain(span.textContent) === "10 AM")!;
    expect(tenLabel.style.top).toBe("round(calc(var(--ouro-time-grid-hour) * 10), 1px)");
  });

  it("draws the now line over the selected event, so the line stays readable across it", async () => {
    const { grid, rerender } = await render({ view: "day", now: at(12, "10:20"), events: [forum], selectedId: "forum" });
    const line = () => grid.querySelector<HTMLElement>('[data-ouro-time-grid-now="today"]')!;
    const above = () => Number(getComputedStyle(line()).zIndex) > Number(getComputedStyle(titled("Architecture forum")).zIndex);
    const hands: TimeGridEvent = { id: "hands", title: "All hands", start: at(12, "10:00"), end: at(12, "11:00") };
    const allHands = () => events().find((element) => plain(element.getAttribute("aria-label")).includes("All hands"))!;
    expect(above()).toBe(true);
    await rerender({ view: "day", now: at(12, "10:20"), events: [forum], expandedId: "forum" });
    expect(above()).toBe(true);
    await rerender({ view: "day", now: at(12, "10:20"), events: [forum], backgroundEvents: [hands], expandedId: "hands" });
    expect(Number(getComputedStyle(line()).zIndex)).toBeGreaterThan(Number(getComputedStyle(allHands()).zIndex));
    await rerender({ view: "day", now: at(12, "10:20"), events: [forum] });
    expect(above()).toBe(false);
  });

  it("hides the hour the now line is within 20 minutes of, in a day too", async () => {
    const { grid } = await render({ view: "day", now: at(12, "10:40") });
    expect(grid.querySelector('[data-ouro-time-grid-now="today"]')).not.toBeNull();
    const hours = [...grid.querySelectorAll("[data-ouro-time-grid-body] > [aria-hidden]:not([data-slot=time-grid-lines]) > span:not([data-ouro-time-grid-now-label])")].map((span) => plain(span.textContent));
    expect(hours).not.toContain("11 AM");
    expect(hours).toContain("10 AM");
  });

  it("hides an hour only where the now label would cover it at the hour drawn", async () => {
    const read = (grid: HTMLElement) => [...grid.querySelectorAll("[data-ouro-time-grid-body] > [aria-hidden] > span:not([data-ouro-time-grid-now-label])")].map((span) => plain(span.textContent));
    // At 5 rem/hour, 1 rem is 12 minutes: 8:41 (19 min before 9 AM) keeps 9 AM, while 8:48 (12 min) hides it.
    const { grid, rerender } = await render({ view: "day", now: at(12, "08:41"), hourHeight: 5 });
    expect(read(grid)).toContain("9 AM");
    expect(read(grid)).toContain("8 AM");
    await rerender({ view: "day", now: at(12, "08:48"), hourHeight: 5 });
    expect(read(grid)).not.toContain("9 AM");
    // A non-positive hourHeight falls back to the default 3 rem/hour (20 min window), hiding 9 AM at 8:41 while keeping 8 AM.
    await rerender({ view: "day", now: at(12, "08:41"), hourHeight: 0 });
    expect(read(grid)).not.toContain("9 AM");
    expect(read(grid)).toContain("8 AM");
    await rerender({ view: "day", now: at(12, "08:41"), hourHeight: -1 });
    expect(read(grid)).not.toContain("9 AM");
    expect(read(grid)).toContain("8 AM");
  });

  it("lays its header, row of whole days and body out in one column per day after the hours", async () => {
    const { grid } = await render({ events: everyDay });
    const tracks = (element: Element) => getComputedStyle(element).gridTemplateColumns.split(" ").length;
    expect(tracks(grid.querySelector("[data-ouro-time-grid-head]")!)).toBe(8);
    expect(tracks(grid.querySelector("[data-ouro-time-grid-body]")!)).toBe(8);
    const row = grid.querySelector('[data-ouro-time-grid-head] ul[role="list"]')!;
    expect([getComputedStyle(row).gridColumnStart, tracks(row)]).toEqual(["2", 7]);
    const { grid: none } = await render({ date: "soon" });
    expect(tracks(none.querySelector("[data-ouro-time-grid-head]")!)).toBe(2);
  });

  it("draws no now line when today is not shown, and keeps every hour", async () => {
    const { grid } = await render({ date: "2026-03-20", events: [{ id: "later", title: "Later", start: "2026-03-20T09:00:00-04:00", end: "2026-03-20T10:00:00-04:00" }] });
    expect(dayLists()).toHaveLength(1);
    expect(grid.querySelector("[data-ouro-time-grid-now]")).toBeNull();
    expect(grid.querySelector("[data-ouro-time-grid-now-label]")).toBeNull();
    expect(dayLists().every((list) => !list.hasAttribute("aria-current"))).toBe(true);
    expect(grid.querySelectorAll("[data-ouro-time-grid-body] > [aria-hidden]:not([data-slot=time-grid-lines]) > span")).toHaveLength(23);
  });

  it("follows the browser's clock without now, moving the line each minute", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-03-12T14:41:30Z"));
    const { grid } = await render({ now: undefined });
    const top = () => grid.querySelector<HTMLElement>('[data-ouro-time-grid-now="today"]')!.style.top;
    expect(top()).toBe("round(calc(var(--ouro-time-grid-hour) * 10.683333333333334), 1px)");
    await act(async () => vi.advanceTimersByTime(30_000));
    expect(top()).toBe("round(calc(var(--ouro-time-grid-hour) * 10.7), 1px)");
    expect(warnings()).toEqual([]);
  });

  it("opens half an hour before the working day's start, whether or not today shows", async () => {
    const { rerender } = await render();
    const hour = () => document.querySelector<HTMLElement>("[data-ouro-time-grid-body]")!.offsetHeight / 24;
    // Browsers round scrollTop to whole pixels, or not.
    const near = async (expected: number) => expect.poll(() => Math.abs(viewport().scrollTop - expected)).toBeLessThan(1);
    await near(hour() * 7.5 - 8);
    await rerender({ date: "2026-03-20" });
    await near(hour() * 7.5 - 8);
    await rerender({ date: "2026-03-27", workingHours: { start: 0, end: 8 } });
    await near(0);
    await rerender({ date: "2026-04-03", workingHours: { start: 10, end: 18 } });
    await near(hour() * 9.5 - 8);
  });

  it("draws its day header as glass over the hours scrolled beneath it, with no mask on the scroller", async () => {
    await render();
    await expect.poll(() => viewport().hasAttribute("data-overflow-y-start")).toBe(true);
    expect(getComputedStyle(viewport()).maskImage).toBe("none");
    const head = viewport().querySelector<HTMLElement>("[data-ouro-time-grid-head]")!;
    expect(getComputedStyle(head).backdropFilter).toBe("blur(24px)");
    await expect.poll(() => Number(getComputedStyle(head).backgroundColor.match(/\/ ([\d.]+)\)/)?.[1])).toBeCloseTo(0.88, 2);
    // The edge is a soft shadow, not a hairline, so an hour rule under it is never a second line of the same weight. It is a
    // layer of its own that fades by opacity, so no frame repaints a shadow.
    const edge = () => getComputedStyle(head, "::after");
    expect(edge().boxShadow).not.toBe("none");
    await expect.poll(() => edge().opacity).toBe("1");
    expect(getComputedStyle(head).boxShadow).toBe("none");
    expect(getComputedStyle(head).transitionProperty).not.toMatch(/shadow/);
    expect(getComputedStyle(head).borderBottomColor).toBe("rgba(0, 0, 0, 0)");
    await expect.poll(() => getComputedStyle(head).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    viewport().scrollTop = 0;
    await expect.poll(() => viewport().hasAttribute("data-overflow-y-start")).toBe(false);
    await expect.poll(() => getComputedStyle(head).backdropFilter).toBe("none");
    await expect.poll(() => getComputedStyle(head).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    await expect.poll(() => edge().opacity).toBe("0");
    expect(warnings()).toEqual([]);
  });

  it("draws the day header without the blur under forced colours, where the system draws the surface", async () => {
    await commands.emulateMedia({ forcedColors: "active" });
    await render();
    await expect.poll(() => viewport().hasAttribute("data-overflow-y-start")).toBe(true);
    const head = viewport().querySelector<HTMLElement>("[data-ouro-time-grid-head]")!;
    await expect.poll(() => getComputedStyle(head).backdropFilter).toBe("none");
  });

  it("covers the hour labels with an opaque corner cell where they scroll under the glass header", async () => {
    await render();
    const corner = viewport().querySelector<HTMLElement>('[data-slot="time-grid-corner"]')!;
    expect(getComputedStyle(corner).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  });

  it("tells each tone's start bar apart under forced colours, where every colour becomes the system's", async () => {
    await commands.emulateMedia({ forcedColors: "active" });
    const tones = ["primary", "secondary", "success", "warning", "destructive"] as const;
    await render({ view: "day", events: tones.map((tone, index) => ({ id: tone, title: tone, start: at(12, `${String(index + 8).padStart(2, "0")}:00`), end: at(12, `${String(index + 8).padStart(2, "0")}:30`), tone })) });
    const bar = (tone: string) => {
      const style = getComputedStyle(events().find((event) => event.getAttribute("aria-label")?.startsWith(tone))!);
      return `${style.borderInlineStartWidth} ${style.borderInlineStartStyle}`;
    };
    await expect.poll(() => new Set(tones.map(bar)).size).toBe(tones.length);
  });

  it("gives the +N menu an edge under forced colours, where its shadow and ring vanish", async () => {
    await commands.emulateMedia({ forcedColors: "active" });
    const crowd = Array.from({ length: 3 }, (_, index) => ({ id: `c${index}`, title: `Event ${index}`, start: at(12, "09:00"), end: at(12, "12:00") }));
    await render({ view: "day", events: crowd }, (grid) => <div style={{ width: "222px", height: "600px" }}>{grid}</div>);
    await expect.poll(() => document.querySelector<HTMLElement>('[data-ouro-part="more"]')?.getBoundingClientRect().width).toBeGreaterThan(0);
    await userEvent.click(document.querySelector<HTMLElement>('[data-ouro-part="more"]')!);
    await expect.poll(() => page.getByRole("menuitem").elements().length).toBeGreaterThan(0);
    const menu = page.getByRole("menuitem").elements()[0]!.closest<HTMLElement>('[data-ouro="menu"]')!;
    expect(getComputedStyle(menu).borderTopWidth).not.toBe("0px");
  });

  it.each(["light", "dark"])("keeps the glass day header's text legible over the busiest event beneath it (%s)", async (scheme) => {
    document.documentElement.classList.toggle("dark", scheme === "dark");
    try {
      await render();
      await expect.poll(() => viewport().hasAttribute("data-overflow-y-start")).toBe(true);
      const head = viewport().querySelector<HTMLElement>("[data-ouro-time-grid-head]")!;
      const rgba = (css: string) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d", { willReadFrequently: true })!;
        context.fillStyle = css;
        context.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data as unknown as number[];
        return [r!, g!, b!, a! / 255] as const;
      };
      const luminance = ([r, g, b]: readonly number[]) => {
        const [lr, lg, lb] = [r!, g!, b!].map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * lr! + 0.7152 * lg! + 0.0722 * lb!;
      };
      const ratio = (a: readonly number[], b: readonly number[]) => {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi! + 0.05) / (lo! + 0.05);
      };
      await expect.poll(() => rgba(getComputedStyle(head).backgroundColor)[3] > 0.5 && head.getAnimations({ subtree: true }).length === 0).toBe(true);
      const tint = rgba(getComputedStyle(head).backgroundColor);
      // The worst thing that can scroll under the glass is the page's foreground colour, unblurred.
      const probe = head.appendChild(document.createElement("span"));
      probe.className = "text-foreground";
      const worst = rgba(getComputedStyle(probe).color);
      probe.remove();
      const over = [0, 1, 2].map((channel) => tint[channel]! * tint[3] + worst[channel]! * (1 - tint[3]));
      const labels = [...head.querySelectorAll<HTMLElement>("*")].filter((element) => rgba(getComputedStyle(element).backgroundColor)[3] === 0 && [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== ""));
      expect(labels.length).toBeGreaterThan(0);
      for (const label of labels) {
        expect(ratio(rgba(getComputedStyle(label).color), over), label.textContent!).toBeGreaterThanOrEqual(4.5);
      }
    } finally {
      document.documentElement.classList.remove("dark");
    }
  });

  it("opens scrolled in the commit's microtask, before any frame paints", async () => {
    const host = document.createElement("div");
    host.style.cssText = "width: 1000px; height: 400px";
    document.body.append(host);
    const root = createRoot(host);
    onTestFinished(() => {
      root.unmount();
      host.remove();
    });
    // The resize observer's report has not run yet: a frame drawn now is the first frame.
    flushSync(() => root.render(<TimeGrid label="Team calendar" date="2026-03-12" view="work-week" workingHours={{ start: 9, end: 17 }} events={[{ id: "a", title: "Standup", start: at(12, "10:00"), end: at(12, "10:30") }]} />));
    await Promise.resolve();
    expect(host.querySelector<HTMLElement>("[data-scroll-viewport]")!.scrollTop).toBeGreaterThan(100);
  });

  const writesOf = (viewport: HTMLElement) => {
    const writes: number[] = [];
    let value = viewport.scrollTop;
    Object.defineProperty(viewport, "scrollTop", {
      configurable: true,
      get: () => value,
      set: (next: number) => {
        writes.push(next);
        value = next;
      },
    });
    return writes;
  };

  it("makes no scroll write when it unmounts before the commit's microtask runs", async () => {
    const host = document.createElement("div");
    host.style.cssText = "width: 1000px; height: 400px";
    document.body.append(host);
    onTestFinished(() => host.remove());
    const root = createRoot(host);
    flushSync(() => root.render(<TimeGrid label="Team calendar" date="2026-03-12" view="work-week" workingHours={{ start: 9, end: 17 }} events={[]} />));
    const viewport = host.querySelector<HTMLElement>("[data-scroll-viewport]")!;
    const writes = writesOf(viewport);
    flushSync(() => root.unmount());
    await Promise.resolve();
    expect(writes).toEqual([]);
  });

  // The resize observer is held, so only the commit can open the grid; scrollTop writes are counted.
  const holdObserver = (onTestFinished_: typeof onTestFinished) => {
    const Real = globalThis.ResizeObserver;
    class Held implements ResizeObserver {
      static all: Held[] = [];
      constructor(private callback: ResizeObserverCallback) {
        Held.all.push(this);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
      fire() {
        this.callback([], this);
      }
    }
    globalThis.ResizeObserver = Held;
    onTestFinished_(() => {
      globalThis.ResizeObserver = Real;
    });
    return Held;
  };

  it("opens an empty day scrolled in its commit, with the resize observer held past painted frames", async () => {
    const host = document.createElement("div");
    host.style.cssText = "width: 1000px; height: 400px";
    document.body.append(host);
    const root = createRoot(host);
    holdObserver(onTestFinished);
    onTestFinished(() => {
      root.unmount();
      host.remove();
    });
    flushSync(() => root.render(<TimeGrid label="Team calendar" date="2026-03-12" view="day" workingHours={{ start: 9, end: 17 }} events={[]} />));
    for (let frame = 0; frame < 2; frame++) await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    expect(host.querySelector<HTMLElement>("[data-scroll-viewport]")!.scrollTop).toBeGreaterThan(100);
  });

  it("writes no scroll under an inert ancestor, and exactly one once it is shown", async () => {
    const host = document.createElement("div");
    host.style.cssText = "width: 1000px; height: 400px";
    host.inert = true;
    document.body.append(host);
    const root = createRoot(host);
    onTestFinished(() => {
      root.unmount();
      host.remove();
    });
    flushSync(() => root.render(<TimeGrid label="Team calendar" date="2026-03-12" view="day" workingHours={{ start: 9, end: 17 }} events={[]} />));
    const viewport = host.querySelector<HTMLElement>("[data-scroll-viewport]")!;
    const writes = writesOf(viewport);
    for (let frame = 0; frame < 2; frame++) await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    expect(writes).toEqual([]);
    host.inert = false;
    await expect.poll(() => writes.length).toBe(1);
    // Once opened, both the inert observer and the resize observer are disconnected, so later inert toggles and resizes write nothing.
    host.inert = true;
    await Promise.resolve();
    host.inert = false;
    await Promise.resolve();
    host.style.width = "800px";
    for (let frame = 0; frame < 3; frame++) await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    expect(writes).toHaveLength(1);
    expect(viewport.scrollTop).toBeGreaterThan(100);
  });

  it("writes no scroll while its body has no height, and one once it is sized", async () => {
    const host = document.createElement("div");
    host.style.cssText = "width: 1000px; height: 400px; display: none";
    document.body.append(host);
    const root = createRoot(host);
    onTestFinished(() => {
      root.unmount();
      host.remove();
    });
    flushSync(() => root.render(<TimeGrid label="Team calendar" date="2026-03-12" view="day" workingHours={{ start: 9, end: 17 }} events={[]} />));
    const viewport = host.querySelector<HTMLElement>("[data-scroll-viewport]")!;
    const writes = writesOf(viewport);
    for (let frame = 0; frame < 2; frame++) await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    expect(writes).toEqual([]);
    host.style.display = "";
    await expect.poll(() => writes.length).toBe(1);
    expect(viewport.scrollTop).toBeGreaterThan(100);
  });

  it("opens before the earlier of the working day's start and the week's first event, not at now", async () => {
    // Where a grid opens, in hours from midnight.
    const opensAt = async (props: Partial<TimeGridProps>) => {
      const { grid } = await render(props);
      const hour = grid.querySelector<HTMLElement>("[data-ouro-time-grid-body]")!.offsetHeight / 24;
      const scroller = grid.querySelector<HTMLElement>("[data-scroll-viewport]")!;
      await expect.poll(() => scroller.scrollTop).toBeGreaterThan(0);
      return scroller.scrollTop / hour;
    };
    const mk = (day: number, from: string, to: string): TimeGridEvent => ({ id: `${day}${from}`, title: "Event", start: at(day, from), end: at(day, to) });
    // Now at 10:41 does not move it: the working day opens it at 7:30.
    expect(await opensAt({ now: at(12, "10:41"), events: [forum] })).toBeCloseTo(7.5 - 8 / 48, 1);
    expect(await opensAt({ now: at(12, "03:30"), events: [standup] })).toBeCloseTo(7.5 - 8 / 48, 1);
    // An event before the working day, on any day shown, pulls it earlier: half an hour before that event.
    expect(await opensAt({ now: at(12, "10:41"), events: [mk(14, "06:00", "06:45")] })).toBeCloseTo(5.5 - 8 / 48, 1);
    // One after the working day's start doesn't push it later.
    expect(await opensAt({ now: at(12, "10:41"), events: [mk(13, "14:00", "15:00")] })).toBeCloseTo(7.5 - 8 / 48, 1);
    // An event that starts after the working day's start opens whole, half an hour before its start.
    expect(await opensAt({ now: at(12, "10:41"), events: [mk(13, "07:10", "09:00")] })).toBeCloseTo(6 + 40 / 60 - 8 / 48, 1);
    // Events fetched after the grid opened move it once, unless the reader has scrolled since.
    const { grid, rerender } = await render({ now: at(12, "10:41"), events: [] });
    const scroller = grid.querySelector<HTMLElement>("[data-scroll-viewport]")!;
    const hour = grid.querySelector<HTMLElement>("[data-ouro-time-grid-body]")!.offsetHeight / 24;
    await expect.poll(() => scroller.scrollTop / hour).toBeCloseTo(7.5 - 8 / 48, 1);
    await rerender({ now: at(12, "10:41"), events: [mk(12, "05:00", "06:00")] });
    await expect.poll(() => scroller.scrollTop / hour).toBeCloseTo(4.5 - 8 / 48, 1);
    await rerender({ now: at(12, "10:41"), events: [] });
    await expect.poll(() => scroller.scrollTop / hour).toBeCloseTo(7.5 - 8 / 48, 1);
    scroller.scrollTop = hour * 12;
    await rerender({ now: at(12, "10:41"), events: [mk(12, "05:00", "06:00")] });
    // The observer's first callback follows the frame's animation callbacks, so wait out two frames.
    for (let frame = 0; frame < 2; frame++) await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    expect(scroller.scrollTop / hour).toBeCloseTo(12, 1);
  });

  it("opens with today's now line in view when the working day's opening would leave it below the first screen", async () => {
    const { grid } = await render({ now: at(12, "20:00"), view: "day", events: [] });
    const scroller = grid.querySelector<HTMLElement>("[data-scroll-viewport]")!;
    await expect.poll(() => scroller.scrollTop).toBeGreaterThan(7.5 * 48);
    const label = grid.querySelector<HTMLElement>("[data-ouro-time-grid-now-label]")!;
    expect(label.getBoundingClientRect().top).toBeGreaterThan(scroller.getBoundingClientRect().top);
    expect(label.getBoundingClientRect().bottom).toBeLessThan(scroller.getBoundingClientRect().bottom);
  });

  it("opens an hour above the now line with opensAtNow, only where today is shown", async () => {
    const opensAt = async (props: Partial<TimeGridProps>) => {
      const { grid } = await render(props);
      const hour = grid.querySelector<HTMLElement>("[data-ouro-time-grid-body]")!.offsetHeight / 24;
      const scroller = grid.querySelector<HTMLElement>("[data-scroll-viewport]")!;
      await expect.poll(() => scroller.scrollTop).toBeGreaterThan(0);
      return scroller.scrollTop / hour;
    };
    expect(await opensAt({ now: at(12, "10:41"), opensAtNow: true, events: [] })).toBeCloseTo(9 + 41 / 60 - 8 / 48, 1);
    expect(await opensAt({ now: at(12, "10:41"), opensAtNow: true, date: "2026-03-20", events: [] })).toBeCloseTo(7.5 - 8 / 48, 1);
    expect(await opensAt({ now: at(12, "10:41"), opensAtNow: true, view: "day", events: [] })).toBeCloseTo(9 + 41 / 60 - 8 / 48, 1);
  });

  it("opens a now line past the first screen a little below the middle, and one inside the first screen at the working day's opening", async () => {
    // Where the grid opens, in minutes from midnight, and how many minutes its viewport shows.
    const opensAt = async (props: Partial<TimeGridProps>) => {
      const { grid } = await render({ view: "day", events: [], ...props });
      const scroller = grid.querySelector<HTMLElement>("[data-scroll-viewport]")!;
      const perMinute = grid.querySelector<HTMLElement>("[data-ouro-time-grid-body]")!.offsetHeight / 1440;
      await expect.poll(() => scroller.scrollTop).toBeGreaterThan(0);
      return { top: (scroller.scrollTop + 8) / perMinute, shown: scroller.clientHeight / perMinute };
    };
    const clock = (total: number) => `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(Math.round(total % 60)).padStart(2, "0")}`;
    const first = await opensAt({ now: at(12, "20:00") });
    const shown = first.shown;
    expect(first.top).toBeCloseTo(1200 - shown * 0.6, 0);
    // The opening is 7:30 less half an hour; a line past that screen's last half hour moves it.
    const edge = 450 + shown - 30;
    expect((await opensAt({ now: at(12, clock(edge + 20)) })).top).toBeCloseTo(edge + 20 - shown * 0.6, 0);
    expect((await opensAt({ now: at(12, clock(edge - 20)) })).top).toBeCloseTo(450, 0);
    // A line on the very minute the screen's last half hour begins is still inside it.
    expect(shown).toBeCloseTo(600, 0);
    expect((await opensAt({ now: at(12, clock(edge)) })).top).toBeCloseTo(450, 0);
  });

  it("opens at the working day's opening when the viewport has no height to place a now line in", async () => {
    const { grid } = await render({ view: "day", events: [], now: at(12, "20:00"), className: "h-0 overflow-hidden" });
    const scroller = grid.querySelector<HTMLElement>("[data-scroll-viewport]")!;
    const perMinute = grid.querySelector<HTMLElement>("[data-ouro-time-grid-body]")!.offsetHeight / 1440;
    await expect.poll(() => scroller.scrollTop).toBeGreaterThan(0);
    expect((scroller.scrollTop + 8) / perMinute).toBeCloseTo(450, 0);
  });

  it("scrollTimeGrid moves an opened grid for the page's own layout, and the grid still opens again where an earlier event arrives", async () => {
    const { grid, rerender } = await render({ now: at(12, "10:41"), events: [] });
    const scroller = grid.querySelector<HTMLElement>("[data-scroll-viewport]")!;
    const hour = grid.querySelector<HTMLElement>("[data-ouro-time-grid-body]")!.offsetHeight / 24;
    await expect.poll(() => scroller.scrollTop / hour).toBeCloseTo(7.5 - 8 / 48, 1);
    scrollTimeGrid(scroller, hour * 12);
    expect(scroller.scrollTop / hour).toBeCloseTo(12, 1);
    await rerender({ now: at(12, "10:41"), events: [{ id: "early", title: "Early", start: at(12, "05:00"), end: at(12, "06:00") }] });
    await expect.poll(() => scroller.scrollTop / hour).toBeCloseTo(4.5 - 8 / 48, 1);
  });

  it("opens a grid laid out under an inert ancestor as that ancestor stops being inert", async () => {
    const wrap = (inert: boolean) => (inner: ReactNode) => <div {...(inert ? { inert: true } : {})}>{inner}</div>;
    const { grid } = await render({ now: at(12, "10:41"), events: [] }, wrap(true));
    const scroller = grid.querySelector<HTMLElement>("[data-scroll-viewport]")!;
    for (let frame = 0; frame < 3; frame++) await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    expect(scroller.scrollTop).toBe(0);
    grid.parentElement!.removeAttribute("inert");
    await expect.poll(() => scroller.scrollTop).toBeGreaterThan(0);
  });

  it("keeps a grid inert ancestor's attribute writes from opening it while it is still inert", async () => {
    const { grid } = await render({ now: at(12, "10:41"), events: [] }, (inner) => <div {...{ inert: true }}>{inner}</div>);
    const scroller = grid.querySelector<HTMLElement>("[data-scroll-viewport]")!;
    for (let frame = 0; frame < 3; frame++) await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    grid.parentElement!.setAttribute("inert", "");
    for (let frame = 0; frame < 3; frame++) await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    expect(scroller.scrollTop).toBe(0);
  });

  it("scrollTimeGrid leaves a viewport that has not opened alone", () => {
    const viewport = document.createElement("div");
    expect(() => scrollTimeGrid(viewport, 100)).not.toThrow();
    expect(viewport.scrollTop).toBe(0);
  });

  it("opens again at an earlier event after the page moved the whole grid without the reader scrolling", async () => {
    const { grid, rerender } = await render({ now: at(12, "10:41"), events: [] });
    const scroller = grid.querySelector<HTMLElement>("[data-scroll-viewport]")!;
    const hour = grid.querySelector<HTMLElement>("[data-ouro-time-grid-body]")!.offsetHeight / 24;
    await expect.poll(() => scroller.scrollTop / hour).toBeCloseTo(7.5 - 8 / 48, 1);
    grid.parentElement!.style.paddingTop = "40px";
    await rerender({ now: at(12, "10:41"), events: [{ id: "early", title: "Early", start: at(12, "05:00"), end: at(12, "06:00") }] });
    await expect.poll(() => scroller.scrollTop / hour).toBeCloseTo(4.5 - 8 / 48, 1);
    grid.parentElement!.style.paddingTop = "";
  });

  it("stacks a day's number over its weekday name before the name is cut, in a seven-day grid 580px wide", async () => {
    const { grid } = await render({ view: "week" }, (inner) => <div style={{ width: "580px" }}>{inner}</div>);
    const heads = [...grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-head] > [data-ouro-time-grid-marked], [data-ouro-time-grid-head] > .group\\/day")];
    expect(heads.length).toBe(7);
    await expect
      .poll(() => heads.every((head) => [...head.querySelectorAll<HTMLElement>("span.truncate")].every((name) => name.scrollWidth <= name.clientWidth)))
      .toBe(true);
  });

  it("tints a marked day's column from its header to its last hour, and says why in words", async () => {
    const { host, grid } = await render({ events: [{ id: "away", title: "Flight", start: at(12, "10:00"), end: at(12, "11:00") }], renderDaySummary: () => "2 events", markedDays: { "2026-03-12": { label: "Out of office" }, "2026-03-13": { label: "Holiday", tone: "success" } } });
    const heads = [...grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-head] > [data-ouro-time-grid-marked]")];
    expect(heads.map((head) => head.textContent)).toEqual(["12ThuOut of office", "13FriHoliday"]);
    const columns = [...grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-body] [data-ouro-time-grid-mark]")];
    expect(columns.map((column) => column.textContent)).toEqual(["Thursday, March 12, Out of office", "Friday, March 13, Holiday"]);
    const summaries = [...grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-summary]")].map((summary) => summary.getAttribute("aria-label"));
    expect(summaries).toContain("Thursday, March 12, Out of office");
    // The day's list of events says it too, and a marked header is marked by the bare attribute.
    expect([...grid.querySelectorAll<HTMLElement>('[data-ouro-time-grid-body] ul[role="list"]')].map((list) => list.getAttribute("aria-label"))).toContain("Thursday, March 12, Out of office");
    for (const head of heads) expect(head.getAttribute("data-ouro-time-grid-marked")).toBe("");
    const clear = "rgba(0, 0, 0, 0)";
    for (const tinted of [...heads, ...columns]) expect(getComputedStyle(tinted).backgroundColor).not.toBe(clear);
    expect(getComputedStyle(heads[0]!).backgroundColor).not.toBe(getComputedStyle(heads[1]!).backgroundColor);
    // Its parts carry their names (docs/guides/part-names.md).
    for (const part of ["time-grid-mark-label", "time-grid-mark", "time-grid-mark-name"]) expect(grid.querySelectorAll(`[data-slot="${part}"]`)).toHaveLength(2);
    // Each tone tints in its own colour.
    const all = await render({ view: "week", markedDays: { "2026-03-09": { label: "a" }, "2026-03-10": { label: "b", tone: "secondary" }, "2026-03-11": { label: "c", tone: "success" }, "2026-03-12": { label: "d", tone: "warning" }, "2026-03-13": { label: "e", tone: "destructive" } } });
    const tints = [...all.grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-body] [data-ouro-time-grid-mark]")].map((column) => getComputedStyle(column).backgroundColor);
    expect(new Set(tints).size).toBe(5);
    const oof = await render({ view: "week", markedDays: { "2026-03-09": { label: "a", tone: "success" }, "2026-03-10": { label: "b", tone: "away" } } });
    const oofTints = [...oof.grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-body] [data-ouro-time-grid-mark]")].map((column) => getComputedStyle(column).backgroundColor);
    expect(oofTints).toHaveLength(2);
    expect(oofTints[0]).not.toBe(oofTints[1]);
    const tintProbe = document.createElement("div");
    tintProbe.style.backgroundColor = "color-mix(in oklab, var(--ouro-away) calc(var(--ouro-time-grid-tint) / 2), transparent)";
    oof.grid.querySelectorAll("[data-ouro-time-grid-body] [data-ouro-time-grid-mark]")[1]!.append(tintProbe);
    expect(oofTints[1]).toBe(getComputedStyle(tintProbe).backgroundColor);
    tintProbe.remove();
    expect(tints).not.toContain(clear);
    // An unmarked day keeps the page's own colour.
    expect(grid.querySelectorAll("[data-ouro-time-grid-head] > [data-ouro-time-grid-marked]")).toHaveLength(2);
    expect(describeFindings(await audit({ include: [host] }))).toBe("");
    expect(warnings()).toEqual([]);
  });

  it("shades the hours outside the working day, and the weekend", async () => {
    const { grid } = await render({ workingHours: { start: 9.5, end: 18 } });
    const columns = [...grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-body] > div:not([aria-hidden])")];
    const shades = columns.map((column) => [...column.querySelectorAll<HTMLElement>("[data-ouro-time-grid-off]")].map((shade) => [shade.style.height, shade.style.top]));
    expect(shades[0]).toEqual([["", ""]]);
    expect(shades[6]).toEqual([["", ""]]);
    expect(shades[1]).toEqual([
      ["round(calc(var(--ouro-time-grid-hour) * 9.5), 1px)", ""],
      ["", "round(calc(var(--ouro-time-grid-hour) * 18), 1px)"],
    ]);
    expect(columns.every((column) => [...column.querySelectorAll("[data-ouro-time-grid-off]")].every((shade) => shade.getAttribute("aria-hidden") === "true"))).toBe(true);
  });

  it("takes week as a view without a message", async () => {
    const { grid } = await render({ view: "week", workingHours: { start: 0, end: 24 } });
    expect(grid.dataset.view).toBe("week");
    expect(grid.querySelector<HTMLElement>("[data-ouro-time-grid-off]:not(.inset-0)")!.style.height).toBe("round(calc(var(--ouro-time-grid-hour) * 0), 1px)");
    expect(warnings()).toEqual([]);
  });

  it("draws each status in its event's tone, from the theme", async () => {
    const statusEvent = (status: TimeGridEvent["status"], hour: number, tone: TimeGridEvent["tone"] = "success"): TimeGridEvent => ({
      id: String(status),
      title: String(status),
      start: at(12, `${String(hour).padStart(2, "0")}:00`),
      end: at(12, `${String(hour + 1).padStart(2, "0")}:00`),
      status,
      tone,
    });
    const { grid } = await render({
      view: "day",
      events: [
        statusEvent("busy", 9),
        statusEvent("tentative", 11),
        statusEvent("free", 13),
        statusEvent("unanswered", 15),
        statusEvent("cancelled", 17),
        { ...statusEvent("busy", 19, "warning"), id: "amber" },
        { ...statusEvent("busy", 20, "destructive"), id: "red" },
        { ...statusEvent("busy", 21, "primary"), id: "blue" },
      ],
    });
    expect(events().map((element) => element.dataset.tone)).toEqual(["success", "success", "success", "success", "success", "warning", "destructive", "primary"]);
    expect(warnings()).toEqual([]);
    const probe = document.createElement("span");
    grid.append(probe);
    const color = (value: string) => {
      probe.style.color = value;
      return getComputedStyle(probe).color;
    };
    const style = (title: string) => getComputedStyle(titled(title));
    const [busy, tentative, free, unanswered, cancelled] = ["busy", "tentative", "free", "unanswered", "cancelled"].map(style);
    expect(busy!.borderInlineStartColor).toBe(color("var(--success)"));
    expect(busy!.borderInlineStartWidth).toBe("3px");
    expect([busy!.borderTopWidth, busy!.borderInlineStartStyle]).toEqual(["0px", "solid"]);
    expect(busy!.backgroundColor).not.toBe(color("var(--background)"));
    expect(getComputedStyle(events()[5]!).borderInlineStartColor).toBe(color("var(--warning)"));
    expect(getComputedStyle(events()[5]!).backgroundColor).not.toBe(busy!.backgroundColor);
    expect([tentative!.borderInlineStartStyle, tentative!.backgroundImage.startsWith("repeating-linear-gradient")]).toEqual(["dashed", true]);
    expect([tentative!.backgroundColor, free!.backgroundColor, unanswered!.backgroundColor, cancelled!.backgroundColor]).toEqual(Array(4).fill(color("var(--background)")));
    expect([free!.borderTopWidth, free!.borderTopStyle, free!.borderInlineStartWidth, free!.borderTopColor]).toEqual(["1px", "solid", "3px", color("var(--success)")]);
    expect([unanswered!.borderTopWidth, unanswered!.borderTopStyle]).toEqual(["1px", "dashed"]);
    expect([cancelled!.borderInlineStartStyle, cancelled!.textDecorationLine]).toEqual(["dotted", "line-through"]);
    probe.remove();
  });

  it("takes layout classes on the root and passes its attributes and ref through", async () => {
    const ref = createRef<HTMLDivElement>();
    let called: HTMLDivElement | null = null;
    const { grid } = await render({ ref, id: "calendar", style: { maxWidth: 900 }, className: "h-[20rem] mt-4" });
    expect(ref.current).toBe(grid);
    expect(grid.id).toBe("calendar");
    expect(grid.style.maxWidth).toBe("900px");
    expect(grid.getBoundingClientRect().height).toBe(320);
    expect(getComputedStyle(grid).marginTop).toBe("16px");
    await render({ ref: (element) => void (called = element) });
    expect(called).toBe(document.querySelectorAll('[data-ouro="time-grid"]')[1]);
    expect(warnings()).toEqual([]);
  });

  it("is 36rem tall by default, with 48px hours", async () => {
    const { grid } = await render({ className: undefined });
    expect(grid.getBoundingClientRect().height).toBe(576);
    expect(grid.querySelector<HTMLElement>("[data-ouro-time-grid-body]")!.offsetHeight).toBe(48 * 24);
  });

  it("grows its hours to fill a grid taller than a day, so the day ends at the grid's foot, and shrinks them back with it", async () => {
    await page.viewport(1280, 1800);
    // No scroll bar to come and go, so each change below reaches the grid only through the box it changes.
    const still = document.createElement("style");
    still.textContent = "[data-ouro='time-grid'] [data-scroll-viewport] { scrollbar-width: none; overflow-y: hidden !important }";
    document.head.append(still);
    mounted.push(still);
    const { grid, rerender } = await render({ className: "h-[1500px]" });
    const body = grid.querySelector<HTMLElement>("[data-ouro-time-grid-body]")!;
    const head = grid.querySelector<HTMLElement>("[data-ouro-time-grid-head]")!;
    // The day fills the room under the header, to the pixel, with every hour as tall.
    await expect.poll(() => Math.abs(head.offsetHeight + body.offsetHeight - viewport().clientHeight)).toBeLessThanOrEqual(1);
    expect(body.offsetHeight).toBeGreaterThan(48 * 24);
    expect(viewport().scrollHeight - viewport().clientHeight).toBeLessThanOrEqual(1);
    // A taller grid gives them more room.
    await rerender({ className: "h-[1700px]" });
    await expect.poll(() => Math.abs(head.offsetHeight + body.offsetHeight - viewport().clientHeight)).toBeLessThanOrEqual(1);
    // A taller header, with a row of all-day events, leaves the hours less room, and they follow.
    await rerender({ className: "h-[1700px]", events: [{ id: "all", title: "Holiday", start: "2026-03-12" }, { id: "all2", title: "Offsite", start: "2026-03-12" }] });
    await expect.poll(() => Math.abs(head.offsetHeight + body.offsetHeight - viewport().clientHeight)).toBeLessThanOrEqual(1);
    // Shorter than a day again: 48px hours.
    still.remove();
    await rerender({ className: "h-[30rem]" });
    await expect.poll(() => body.offsetHeight).toBe(48 * 24);
  });

  it("writes UTC with no now on the server, hydrates without a mismatch, then reads the browser's zone and clock", async () => {
    // The reader is in Tokyo, whatever zone the test browser runs in.
    const { DateTimeFormat } = Intl;
    Object.assign(Intl, {
      DateTimeFormat: class extends DateTimeFormat {
        constructor(locales?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions) {
          super(locales, { ...options, timeZone: options?.timeZone ?? "Asia/Tokyo" });
        }
      },
    });
    onTestFinished(() => void Object.assign(Intl, { DateTimeFormat }));
    // 14:41 UTC on the 12th is 23:41 in Tokyo, the same day.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-03-12T14:41:00Z"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const props = { ...base, timeZone: undefined, now: undefined, view: "day" as const, events: [{ id: "e", title: "Sync", start: "2026-03-12T14:00:00Z", end: "2026-03-12T15:00:00Z" }] };
    const html = renderToString(<TimeGrid {...props} />);
    expect(html).not.toContain("data-ouro-time-grid-now");
    expect(html).toContain("round(calc(var(--ouro-time-grid-hour) * 14), 1px)");
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    mounted.push(host);
    let root: Root | undefined;
    await act(async () => {
      root = hydrateRoot(host, <TimeGrid {...props} />);
    });
    roots.push(root!);
    expect(errors).not.toHaveBeenCalled();
    // 14:00 UTC is 23:00 in Tokyo. Once the browser knows it is 23:41, the now line is drawn, and the grid opens with it in view.
    expect(hours(host.querySelector("[data-ouro-event-key]")!)).toEqual([23, 1]);
    expect(host.querySelector('[data-ouro-time-grid-now="today"]')).not.toBeNull();
    const scroller = host.querySelector<HTMLElement>("[data-scroll-viewport]")!;
    await expect.poll(() => scroller.scrollTop).toBeGreaterThan(7.5 * 48);
    const label = host.querySelector<HTMLElement>("[data-ouro-time-grid-now-label]")!;
    expect(label.getBoundingClientRect().top).toBeGreaterThan(scroller.getBoundingClientRect().top);
    expect(label.getBoundingClientRect().bottom).toBeLessThan(scroller.getBoundingClientRect().bottom);
  });

  it("draws a handful of events past the first screen with it, so none arrives after the first frame", async () => {
    await firstFrame([morning, ...late(8)]);
    expect(events()).toHaveLength(9);
  });

  it("renders on a server, which has no viewport to bound the first screen by", () => {
    vi.stubGlobal("visualViewport", undefined);
    onTestFinished(() => void vi.unstubAllGlobals());
    const html = renderToString(<TimeGrid {...base} events={[{ id: "late", title: "Late", start: at(12, "22:00"), end: at(12, "23:00") }]} />);
    expect(html).toContain("Late");
  });

  it("starts a grid of the same days from the last measure, so it folds as it first draws, not after a second draw", async () => {
    const crowd = Array.from({ length: 6 }, (_, index) => ({ id: `e${index}`, title: `Sync ${index}`, start: "2026-03-12T10:00:00Z", end: "2026-03-12T11:00:00Z" }));
    const { host } = await render({ timeZone: "UTC", view: "day", events: crowd });
    host.style.width = "200px";
    await act(async () => void (await new Promise((done) => requestAnimationFrame(done))));
    await expect.poll(() => document.querySelector("[data-slot=time-grid-more-item]")).not.toBeNull();
    // Server HTML stays unmeasured so hydration matches a fresh server render.
    const html = renderToString(<TimeGrid {...base} timeZone="UTC" view="day" events={crowd} />);
    expect(html).not.toContain("time-grid-more");
    // A subsequent client mount seeds directly from lastMeasure on its first commit (before layout effects settle width).
    const secondHost = document.createElement("div");
    secondHost.style.width = "900px";
    document.body.append(secondHost);
    mounted.push(secondHost);
    const secondRoot = createRoot(secondHost);
    roots.push(secondRoot);
    // Spy on ResizeObserver/getBoundingClientRect so we observe the seeded initial render before width measurement overrides it.
    const protoRect = Element.prototype.getBoundingClientRect;
    const rectSpy = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this.hasAttribute("data-ouro-time-grid-day")) return new DOMRect(0, 0, Number.NaN, 100);
      return protoRect.call(this);
    });
    try {
      flushSync(() => secondRoot.render(<TimeGrid {...base} timeZone="UTC" view="day" events={crowd} />));
      expect(secondHost.querySelector("[data-slot=time-grid-more-item]")).not.toBeNull();
    } finally {
      rectSpy.mockRestore();
    }
  });

  it("defers events both before and after the first screen when opensAtNow opens past early events, and cancels timers on unmount", async () => {
    const early = { id: "early", title: "Early", start: at(12, "05:00"), end: at(12, "06:00") };
    const mid = { id: "mid", title: "Midday", start: at(12, "10:00"), end: at(12, "11:00") };
    const nativeRaf = window.requestAnimationFrame.bind(window);
    const reqFrame = vi.spyOn(window, "requestAnimationFrame");
    const cancelFrame = vi.spyOn(window, "cancelAnimationFrame");
    const setTimer = vi.spyOn(window, "setTimeout");
    const clearTimer = vi.spyOn(window, "clearTimeout");
    try {
      await page.viewport(1280, 400);
      const host = document.createElement("div");
      host.style.width = "1000px";
      document.body.append(host);
      mounted.push(host);
      const root = createRoot(host);
      roots.push(root);
      reqFrame.mockClear();
      flushSync(() => root.render(<TimeGrid {...base} now={at(12, "10:00")} opensAtNow events={[early, mid, ...late(9)]} />));
      const titles = [...host.querySelectorAll<HTMLElement>("[data-ouro-event-key]")].map((element) => element.getAttribute("aria-label")!.split(",")[0]);
      expect(titles).toEqual(["Midday"]);
      setTimer.mockClear();
      await new Promise<void>((done) => nativeRaf(() => done()));
      const frameIds = reqFrame.mock.results.map((r) => r.value);
      const timerIds = setTimer.mock.results.map((r) => r.value);
      expect(frameIds.length).toBeGreaterThan(0);
      expect(timerIds.length).toBeGreaterThan(0);
      flushSync(() => root.unmount());
      expect(frameIds.every((id) => cancelFrame.mock.calls.some(([arg]) => arg === id))).toBe(true);
      expect(timerIds.every((id) => clearTimer.mock.calls.some(([arg]) => arg === id))).toBe(true);
    } finally {
      reqFrame.mockRestore();
      cancelFrame.mockRestore();
      setTimer.mockRestore();
      clearTimer.mockRestore();
    }
  });

  it("does not remember a measure taken while hidden, so the next grid of the same days draws", async () => {
    const crowd = Array.from({ length: 6 }, (_, index) => ({ id: `e${index}`, title: `Sync ${index}`, start: "2026-03-12T10:00:00Z", end: "2026-03-12T11:00:00Z" }));
    const { getPropertyValue } = CSSStyleDeclaration.prototype;
    const spy = vi.spyOn(CSSStyleDeclaration.prototype, "getPropertyValue").mockImplementation(function (this: CSSStyleDeclaration, name: string) {
      return name === "--ouro-time-grid-chip" || name === "--ouro-time-grid-min-hour" ? "" : getPropertyValue.call(this, name);
    });
    try {
      await render({ timeZone: "UTC", view: "week", events: crowd });
      // A subsequent client mount while still unable to measure must keep finite hourPx so first-screen events still draw.
      await firstFrame([morning, ...late(9)]);
      expect(events().map((element) => element.getAttribute("aria-label")!.split(",")[0])).toContain("Morning");
    } finally {
      spy.mockRestore();
    }
    let html = "";
    expect(() => void (html = renderToString(<TimeGrid {...base} timeZone="UTC" view="week" events={crowd} />))).not.toThrow();
    expect(html).not.toContain("NaN");
    await render({ timeZone: "UTC", view: "week", events: crowd });
  });

  it("hydrates without a mismatch when the server's engine spaced a time range differently from this browser's", async () => {
    const props = {
      ...base,
      timeZone: undefined,
      view: "day" as const,
      events: [
        { id: "e", title: "Sync", start: "2026-03-12T14:00:00Z", end: "2026-03-12T16:00:00Z" },
        { id: "trip", title: "Trip", start: "2026-03-11T14:00:00Z", end: "2026-03-13T16:00:00Z" },
        { id: "fair", title: "Fair", start: "2026-03-11", end: "2026-03-13" },
      ],
    };
    // The server is Node, whose ICU writes "2:00\u2009–\u20094:00\u202fPM" where Chrome and Safari write "2:00 – 4:00 PM".
    const { formatRange } = Intl.DateTimeFormat.prototype;
    const spy = vi.spyOn(Intl.DateTimeFormat.prototype, "formatRange").mockImplementation(function (this: Intl.DateTimeFormat, start, end) {
      return formatRange.call(this, start, end).replace(" – ", "\u2009–\u2009").replace(/ ([AP]M)/, "\u202f$1");
    });
    let html: string;
    try {
      html = renderToString(<TimeGrid {...props} />);
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
    expect(html).toContain("2:00 – 4:00 PM");
    expect(html).toContain("Wednesday, March 11 at 2:00 PM – Friday, March 13 at 4:00 PM");
    expect(html).toMatch(/Wednesday, March 11 – \w+day, March 1\d/);
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    mounted.push(host);
    const onRecoverableError = vi.fn();
    await act(async () => void roots.push(hydrateRoot(host, <TimeGrid {...props} />, { onRecoverableError })));
    expect(onRecoverableError).not.toHaveBeenCalled();
  });

  it("draws no now line before the browser knows the time, even on the first day of 1970", () => {
    const html = renderToString(<TimeGrid {...base} now={undefined} timeZone="UTC" date="1970-01-01" view="day" events={[]} />);
    expect(html).not.toContain("data-ouro-time-grid-now");
    expect(html).not.toContain('aria-current="date"');
  });

  it("orders an all-day event before one at midnight, and draws an event of no length at midnight", async () => {
    await render({
      view: "day",
      events: [
        { id: "midnight", title: "Backup", start: at(12, "00:00"), end: at(12, "00:30") },
        { id: "holiday", title: "Holiday", start: "2026-03-12" },
        { id: "retreat", title: "Retreat", start: at(12, "06:00"), end: at(13, "08:00") },
        { id: "reminder", title: "Reminder", start: at(12, "00:00"), end: at(12, "00:00") },
      ],
    });
    expect(events().filter((element) => element.tabIndex === 0)).toEqual([titled("Holiday")]);
    titled("Holiday").focus();
    await press("{ArrowDown}");
    expect(document.activeElement).toBe(titled("Retreat"));
    await press("{ArrowDown}");
    expect(document.activeElement).toBe(titled("Backup"));
    await press("{ArrowDown}");
    expect(document.activeElement).toBe(titled("Reminder"));
    expect(hours(titled("Reminder"))[1]).toBeLessThan(0.2);
  });

  describe("development messages", () => {
    it("asks for a label and an ISO date, and draws no days without one", async () => {
      await render({ label: "", date: "3/12/2026" });
      expect(dayLists()).toEqual([]);
      expect(warnings()).toEqual(
        expect.arrayContaining([
          '[ouro-ui] TimeGrid: label is required; it names the grid for screen readers. Fix: <TimeGrid label="Team calendar">.',
          '[ouro-ui] TimeGrid: date="3/12/2026" is not an ISO date (YYYY-MM-DD). Fix: <TimeGrid date="2026-03-12">.',
        ]),
      );
    });

    it("shows a week for a view, slot or working day it does not know, and the clock for a now it cannot read", async () => {
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      vi.setSystemTime(new Date("2026-03-12T14:41:00Z"));
      const slot = vi.fn();
      const { grid } = await render({
        view: "month" as never,
        slotMinutes: 20 as never,
        now: "soon",
        workingHours: { start: 18, end: 9 },
        onSlotSelect: slot,
      });
      expect(grid.dataset.view).toBe("week");
      expect(grid.querySelector('[data-ouro-time-grid-now="today"]')).not.toBeNull();
      expect(grid.querySelector<HTMLElement>("[data-ouro-time-grid-off]:not(.inset-0)")!.style.height).toBe("round(calc(var(--ouro-time-grid-hour) * 8), 1px)");
      const slots = grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-slots]")[4]!;
      const box = slots.getBoundingClientRect();
      slots.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: box.top + (box.height * 605) / 1440 }));
      expect(slot).toHaveBeenLastCalledWith({ start: new Date("2026-03-12T10:00:00-04:00"), end: new Date("2026-03-12T10:30:00-04:00") });
      await render({ workingHours: { start: -1, end: 9 } });
      await render({ workingHours: { start: 8, end: 25 } });
      await render({ workingHours: { start: 8, end: 8 } });
      expect(warnings()).toEqual(
        expect.arrayContaining([
          '[ouro-ui] TimeGrid: view="month" is not a view; use "day", "work-week" or "week". Fix: <TimeGrid view="week">.',
          "[ouro-ui] TimeGrid: slotMinutes={20} is not a slot length; use 15, 30 or 60. Fix: <TimeGrid slotMinutes={30}>.",
          '[ouro-ui] TimeGrid: now="soon" is not a date. Fix: <TimeGrid now={new Date()}>, or leave it out to follow the clock.',
          '[ouro-ui] TimeGrid: workingHours={"start":18,"end":9} is not a working day; start and end are hours from 0 to 24, start first. Fix: <TimeGrid workingHours={{ start: 8, end: 17 }}>.',
          '[ouro-ui] TimeGrid: workingHours={"start":-1,"end":9} is not a working day; start and end are hours from 0 to 24, start first. Fix: <TimeGrid workingHours={{ start: 8, end: 17 }}>.',
          '[ouro-ui] TimeGrid: workingHours={"start":8,"end":25} is not a working day; start and end are hours from 0 to 24, start first. Fix: <TimeGrid workingHours={{ start: 8, end: 17 }}>.',
          '[ouro-ui] TimeGrid: workingHours={"start":8,"end":8} is not a working day; start and end are hours from 0 to 24, start first. Fix: <TimeGrid workingHours={{ start: 8, end: 17 }}>.',
        ]),
      );
      expect(warnings()).toHaveLength(7);
    });

    it("names what is wrong with an event, and draws it in the defaults", async () => {
      await render({
        view: "day",
        events: [
          { ...forum, tone: "danger" as never, status: "maybe" as never },
          { ...focus, tone: "brand" as never },
          { ...forum, ...({ allDay: true, color: "red" } as object) },
          { ...forum, title: "Forum again" },
          { id: "nostart", title: "Broken", start: "soon", end: at(12, "10:00") },
          { id: "noend", title: "Open", start: at(12, "10:00") },
          { id: "backwards", title: "Backwards", start: at(12, "11:00"), end: at(12, "10:00") },
        ],
      });
      expect(events().map((element) => [element.dataset.tone, element.dataset.status])).toEqual([
        ["primary", "busy"],
        ["primary", "unanswered"],
        ["primary", "unanswered"],
        ["primary", "busy"],
      ]);
      expect(new Set(events().map((element) => element.dataset.ouroEventKey)).size).toBe(4);
      expect(plain(events()[0]!.getAttribute("aria-label"))).toBe("Architecture forum, 10:00 – 11:00 AM, Thursday, Main auditorium");
      expect(warnings()).toEqual(
        expect.arrayContaining([
          '[ouro-ui] TimeGrid: event "forum": tone="danger" is not a tone; use "primary", "secondary", "success", "warning" or "destructive". Fix: { tone: "destructive" }.',
          '[ouro-ui] TimeGrid: event "focus": tone="brand" is not a tone; use "primary", "secondary", "success", "warning" or "destructive". Fix: { tone: "primary" }.',
          '[ouro-ui] TimeGrid: event "forum": status="maybe" is not a status; use "busy", "tentative", "free", "unanswered", "cancelled" or "away" (out of office). Fix: { status: "away" }.',
          "[ouro-ui] TimeGrid: event \"forum\": allDay is not a field; an all-day event's start is a date. Fix: { start: \"2026-03-12\" }.",
          '[ouro-ui] TimeGrid: event "forum": color is not a field; colours come from the theme. Fix: { tone: "success" }.',
          '[ouro-ui] TimeGrid: two events have id "forum". Fix: give each event its own id.',
          '[ouro-ui] TimeGrid: event "nostart" has start="soon", which is not a date. Fix: { start: "2026-03-12T09:00:00Z" }, or start: "2026-03-12" for all day.',
          '[ouro-ui] TimeGrid: event "noend" has no end. Fix: { start, end: "2026-03-12T10:00:00Z" }.',
          '[ouro-ui] TimeGrid: event "backwards" ends before it starts. Fix: { start, end } with end after start.',
        ]),
      );
      expect(warnings()).toHaveLength(9);
    });

    it("names a background event that is all day, and leaves it out", async () => {
      await render({
        backgroundEvents: [
          { id: "away", title: "Away", start: "2026-03-12" },
          { id: "trip", title: "Trip", start: at(10, "09:00"), end: at(11, "09:00") },
          { id: "hands", title: "All hands", start: at(12, "10:00"), end: at(12, "11:00"), tone: "danger" as never },
          { id: "hands", title: "All hands again", start: at(12, "13:00"), end: at(12, "14:00") },
        ],
        events: [{ id: "hands", title: "Own", start: at(12, "09:00"), end: at(12, "09:30") }],
      });
      expect(events().map((element) => element.dataset.ouroEventKey)).toEqual(["4:hands", "bg:4:hands", "bg:4:hands#3"]);
      expect(warnings()).toEqual([
        '[ouro-ui] TimeGrid: background event "away" is all day, and background events are timed. Fix: pass it in events, or give it a start and end time.',
        '[ouro-ui] TimeGrid: background event "trip" lasts a day or more, and background events are shorter. Fix: pass it in events, or give it a start and end time.',
        '[ouro-ui] TimeGrid: two background events have id "hands". Fix: give each event its own id.',
        '[ouro-ui] TimeGrid: event "hands": tone="danger" is not a tone; use "primary", "secondary", "success", "warning" or "destructive". Fix: { tone: "destructive" }.',
      ]);
    });

    it("names the real prop for the props agents guess, and the layout class for appearance", async () => {
      await render({
        ...({ defaultView: "week", defaultDate: "2026-03-12", onSelectEvent: () => {}, onSelectSlot: () => {}, scrollToTime: new Date() } as object),
        className: "bg-red-500",
      });
      expect(warnings()).toEqual(
        expect.arrayContaining([
          '[ouro-ui] TimeGrid: defaultView is not a prop; the app keeps the view. Fix: <TimeGrid view="work-week">.',
          '[ouro-ui] TimeGrid: defaultDate is not a prop; the app keeps the date. Fix: <TimeGrid date="2026-03-12">.',
          "[ouro-ui] TimeGrid: onSelectEvent is not a prop. Fix: <TimeGrid onEventSelect={(event) => open(event.id)}>.",
          "[ouro-ui] TimeGrid: onSelectSlot is not a prop. Fix: <TimeGrid onSlotSelect={({ start, end }) => create(start, end)}>.",
          "[ouro-ui] TimeGrid: scrollToTime is not a prop; the grid opens at the working day's start or the first event. Fix: <TimeGrid workingHours={{ start: 8, end: 17 }}>.",
          '[ouro-ui] TimeGrid: "bg-red-500" sets appearance, and className is for layout only. Fix: <TimeGrid className="h-[40rem]" />, and set colors in your theme\'s CSS variables, or tone on an event.',
        ]),
      );
      expect(document.querySelector('[data-ouro="time-grid"]')!.hasAttribute("defaultView")).toBe(false);
    });
  });
});

describe("TimeGrid plain event hover", () => {
  it("fills a hovered free or tentative event with --ouro-time-grid-hover, and with the accent colour where the theme sets none", async () => {
    const { host, grid } = await render({
      view: "day",
      events: [
        { id: "lunch", title: "Lunch", start: at(12, "12:00"), end: at(12, "13:00"), status: "free" },
        { id: "pairing", title: "Pairing", start: at(12, "14:00"), end: at(12, "15:00"), status: "tentative" },
      ],
    });
    const probe = document.createElement("span");
    probe.style.backgroundColor = "var(--accent)";
    grid.append(probe);
    const accent = getComputedStyle(probe).backgroundColor;
    for (const title of ["Lunch", "Pairing"]) {
      await userEvent.hover(titled(title));
      await expect.poll(() => titled(title).matches(":hover")).toBe(true);
      await expect.poll(() => getComputedStyle(titled(title)).backgroundColor).toBe(accent);
    }

    host.style.setProperty("--ouro-time-grid-hover", "rgb(12, 34, 56)");
    for (const title of ["Lunch", "Pairing"]) {
      await userEvent.hover(titled(title));
      await expect.poll(() => titled(title).matches(":hover")).toBe(true);
      await expect.poll(() => getComputedStyle(titled(title)).backgroundColor).toBe("rgb(12, 34, 56)");
    }
  });
});

describe("TimeGrid plain event press", () => {
  it("fills a pressed free or tentative event with --ouro-time-grid-event-active-bg, and with the accent colour where the theme sets none", async () => {
    const { host, grid } = await render({
      view: "day",
      events: [
        { id: "lunch", title: "Lunch", start: at(12, "12:00"), end: at(12, "13:00"), status: "free" },
        { id: "pairing", title: "Pairing", start: at(12, "14:00"), end: at(12, "15:00"), status: "tentative" },
      ],
    });
    const probe = document.createElement("span");
    probe.style.backgroundColor = "var(--accent)";
    grid.append(probe);
    const accent = getComputedStyle(probe).backgroundColor;
    const expectPressed = async (title: string, color: string) => {
      await commands.pointerPress({ selector: `[aria-label^="${title}, "]`, action: "down" });
      try {
        await expect.poll(() => titled(title).matches(":active")).toBe(true);
        await expect.poll(() => getComputedStyle(titled(title)).backgroundColor).toBe(color);
      } finally {
        await commands.pointerPress({ action: "up" });
      }
    };
    for (const title of ["Lunch", "Pairing"]) await expectPressed(title, accent);

    host.style.setProperty("--ouro-time-grid-event-active-bg", "rgb(12, 34, 56)");
    for (const title of ["Lunch", "Pairing"]) await expectPressed(title, "rgb(12, 34, 56)");
  });
});

describe("TimeGrid background events", () => {
  const hands: TimeGridEvent = { id: "hands", title: "All hands", start: at(12, "10:00"), end: at(12, "11:00"), tone: "success", description: "412 people" };
  const review: TimeGridEvent = { id: "review", title: "Budget review", start: at(12, "10:30"), end: at(12, "11:30") };
  const early: TimeGridEvent = { id: "early", title: "Early sync", start: at(10, "09:00"), end: at(10, "09:30") };
  /** The element of the event whose name has `words`. */
  const spokenAs = (words: string) => events().find((element) => plain(element.getAttribute("aria-label")).includes(words))!;
  const lanes = () => [...document.querySelectorAll<HTMLElement>("[data-ouro-time-grid-background]")];

  it("draws background events in a lane at each day's start, beside the person's own", async () => {
    const { rerender } = await render({ events: [forum, standup], backgroundEvents: [hands, review, early] });
    expect(lanes().map((lane) => lane.getAttribute("aria-label"))).toEqual(["Tuesday, March 10, Other calendars", "Thursday, March 12, Other calendars"]);
    expect(lanes().map((lane) => [lane.offsetWidth, getComputedStyle(lane).borderInlineEndWidth])).toEqual([
      [12, "0px"],
      [12, "0px"],
    ]);
    expect(events().map((element) => plain(element.getAttribute("aria-label")))).toEqual([
      "Early sync, 9:00 AM – 9:30 AM, Tuesday, Other calendars",
      "Standup, 9:30 AM – 9:45 AM, Wednesday",
      "Architecture forum, 10:00 – 11:00 AM, Thursday, needs your answer, Main auditorium",
      "All hands, 10:00 – 11:00 AM, Thursday, Other calendars, 412 people",
      "Budget review, 10:30 – 11:30 AM, Thursday, Other calendars",
    ]);
    expect(spokenAs("All hands").dataset.background).toBe("");
    // Under the person's own, so a background event's touch target never covers them.
    expect([getComputedStyle(spokenAs("All hands")).zIndex, getComputedStyle(titled("Standup")).zIndex]).toEqual(["9", "10"]);
    expect(titled("Standup").dataset.background).toBeUndefined();
    // Overlapping background events share their lane; the person's own start after it, on every day.
    expect(["All hands", "Budget review"].map((title) => spokenAs(title).closest("li")!.style.width)).toEqual(["50%", "50%"]);
    const column = (element: Element) => element.closest("[data-ouro-time-grid-body] > div")!.getBoundingClientRect().left;
    // Standup's day has no background event, so it keeps the day's full width.
    expect(titled("Standup").getBoundingClientRect().left - column(titled("Standup"))).toBe(9);
    expect(titled("Architecture forum").getBoundingClientRect().left - column(titled("Architecture forum"))).toBe(21);
    // In a week each is a slim bar in its tone, on no fill of its own.
    const swatch = (title: string) => getComputedStyle(spokenAs(title).querySelector("[data-ouro-time-grid-bar]")!).backgroundColor;
    expect(swatch("All hands")).not.toBe(swatch("Budget review"));
    expect(getComputedStyle(spokenAs("All hands")).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    // An away background event's bar is the away colour, whatever its tone.
    await rerender({ events: [forum, standup], backgroundEvents: [{ ...hands, status: "away" }, review] });
    const probe = document.createElement("div");
    probe.style.borderTop = "3px solid var(--ouro-away)";
    document.body.append(probe);
    const away = getComputedStyle(probe).borderTopColor;
    probe.remove();
    expect(getComputedStyle(spokenAs("All hands").querySelector("[data-ouro-time-grid-bar]")!).borderTopColor).toBe(away);
    await rerender({ events: [forum, standup], backgroundEvents: [hands, review] });
    // The lane's name follows backgroundLabel; with no background events there is no lane.
    await rerender({ events: [forum, standup], backgroundEvents: [hands], backgroundLabel: "In the crowd" });
    expect(lanes().map((lane) => lane.getAttribute("aria-label"))).toEqual(["Thursday, March 12, In the crowd"]);
    expect(plain(spokenAs("All hands").getAttribute("aria-label"))).toBe("All hands, 10:00 – 11:00 AM, Thursday, In the crowd, 412 people");
    await rerender({ events: [forum, standup], backgroundEvents: [] });
    expect(lanes()).toEqual([]);
    expect(titled("Standup").getBoundingClientRect().left - column(titled("Standup"))).toBe(9);
  });

  it.each(["ltr", "rtl"] as const)("leaves room for the background lane only where a background event shares an event's time (%s)", async (direction) => {
    if (direction === "rtl") {
      document.documentElement.dir = "rtl";
      onTestFinished(() => {
        document.documentElement.dir = "";
      });
    }
    const busy: TimeGridEvent = { id: "busy", title: "Room booked", start: at(12, "10:00"), end: at(12, "11:00") };
    const during: TimeGridEvent = { id: "during", title: "During", start: at(12, "10:30"), end: at(12, "11:30") };
    const after: TimeGridEvent = { id: "after", title: "After", start: at(12, "14:00"), end: at(12, "15:00") };
    await render({ view: "day", events: [during, after], backgroundEvents: [busy] });
    const body = titled("After").closest("[data-ouro-time-grid-body] > div")!.getBoundingClientRect();
    const lane = body.width;
    const inset = (title: string) => {
      const box = titled(title).getBoundingClientRect();
      return direction === "ltr" ? box.left - body.left : body.right - box.right;
    };
    expect(inset("During")).toBeGreaterThanOrEqual(lane * 0.4);
    expect(inset("After")).toBeLessThanOrEqual(10);
    expect(titled("After").getBoundingClientRect().width).toBeGreaterThan(lane * 0.9);
  });

  it("keeps the full width for events that only touch a background event's time", async () => {
    const busy: TimeGridEvent = { id: "busy", title: "Room booked", start: at(12, "10:00"), end: at(12, "11:00") };
    const ev = (id: string, from: string, to: string): TimeGridEvent => ({ id, title: id, start: at(12, from), end: at(12, to) });
    await render({ view: "day", events: [ev("Before", "08:00", "10:00"), ev("Touching", "11:00", "11:45"), ev("First", "13:00", "14:00"), ev("Second", "13:30", "14:30")], backgroundEvents: [busy] });
    const body = titled("Before").closest("[data-ouro-time-grid-body] > div")!.getBoundingClientRect();
    const inset = (title: string) => titled(title).getBoundingClientRect().left - body.left;
    expect([inset("Before"), inset("Touching")]).toEqual([9, 9]);
    expect(inset("First")).toBe(9);
  });

  it("shares the lane across a stack that overlaps a background event through one event", async () => {
    const busy: TimeGridEvent = { id: "busy", title: "Room booked", start: at(12, "10:00"), end: at(12, "11:00") };
    const ev = (id: string, from: string, to: string): TimeGridEvent => ({ id, title: id, start: at(12, from), end: at(12, to) });
    const { grid } = await render({ view: "day", events: [ev("First", "10:30", "11:30"), ev("Second", "11:15", "12:15")], backgroundEvents: [busy] });
    const body = titled("First").closest("[data-ouro-time-grid-body] > div")!.getBoundingClientRect();
    const lane = grid.ownerDocument.querySelector<HTMLElement>("[data-ouro-time-grid-background]")!.offsetWidth;
    const half = (body.width - lane) / 2;
    const box = (title: string) => titled(title).getBoundingClientRect();
    // The stack overlaps the background event through its first event only, yet both leave the lane free and share what is left.
    expect(box("First").left - body.left).toBeCloseTo(lane + 9, 0);
    expect(Math.abs(box("Second").left - body.left - (lane + half + 9))).toBeLessThan(2.5);
    expect(Math.abs(box("Second").width - (half - 16))).toBeLessThan(2.5);
  });

  it("leaves the text of overlapping background events uncovered, since they split the width rather than step", async () => {
    const back = (id: string, from: string, to: string): TimeGridEvent => ({ id, title: id, start: at(12, from), end: at(12, to) });
    await render({ view: "day", events: [], backgroundEvents: [back("Room one", "10:00", "11:00"), back("Room two", "10:30", "11:30")] });
    const items = [...document.querySelectorAll<HTMLElement>("[data-ouro-time-grid-background] li, li")].filter((item) => item.style.getPropertyValue("--ouro-time-grid-cover") !== "");
    expect(items).toEqual([]);
  });

  it("keeps a week's bar clear of its own focus ring, hovered or current, alone or beside others", async () => {
    const third: TimeGridEvent = { ...review, id: "third", title: "Other sync" };
    await userEvent.keyboard("{ArrowDown}");
    for (const [behind, selectedId] of [[[hands], "hands"], [[hands, review, third], undefined], [[hands, review, third], "third"]] as const) {
      const { rerender } = await render({ view: "work-week", events: [forum], backgroundEvents: [...behind], selectedId, className: "h-[30rem] w-[390px]" });
      for (const bar of events().filter((element) => element.dataset.background !== undefined)) {
        (document.activeElement as HTMLElement).blur();
        await userEvent.hover(bar);
        bar.focus({ focusVisible: true } as FocusOptions);
        await expect.poll(() => bar.matches(":focus-visible") && bar.matches(":hover")).toBe(true);
        const fill = bar.querySelector("[data-ouro-time-grid-bar]")!.getBoundingClientRect();
        const box = bar.getBoundingClientRect();
        const { outlineOffset } = getComputedStyle(bar);
        const gap = Number.parseFloat(outlineOffset);
        expect(fill.left, plain(bar.getAttribute("aria-label"))).toBeGreaterThanOrEqual(box.left - gap);
        expect(fill.right, plain(bar.getAttribute("aria-label"))).toBeLessThanOrEqual(box.right + gap);
      }
      await rerender({ events: [] });
    }
  });

  it("names a week's thin bars in a tooltip, and labels them in a day", async () => {
    const { rerender } = await render({ events: [forum], backgroundEvents: [hands, { ...review, href: "#review" }] });
    const bar = spokenAs("All hands");
    expect(bar.tagName).toBe("BUTTON");
    expect(bar.textContent).toBe("");
    expect(bar.offsetWidth).toBeLessThanOrEqual(6);
    expect(spokenAs("Budget review").tagName).toBe("A");
    expect(spokenAs("Budget review").getAttribute("href")).toBe("#review");
    expect(spokenAs("Budget review").textContent).toBe("");
    // A slim bar in the event's tone, which widens under a mouse.
    const swatch = bar.querySelector<HTMLElement>("[data-ouro-time-grid-bar]")!;
    expect([swatch.getAttribute("aria-hidden"), swatch.offsetWidth]).toEqual(["true", 4]);
    // Rounded by half its width, not a pill radius: a percentage radius is half the height on a tall box, which a squircle
    // fallback would draw as a long taper that loses the bar's lower end.
    expect(getComputedStyle(swatch).borderTopLeftRadius).toBe("2px");
    // The press target rounds the same way, so a fallback clip on it cannot cut the bar short of its own corner.
    expect(getComputedStyle(bar).borderTopLeftRadius).toBe("2px");
    await userEvent.hover(bar);
    expect(swatch.offsetWidth).toBe(6);
    await expect.poll(() => plain(document.querySelector('[data-ouro="tooltip"]')?.textContent)).toBe("10:00 – 11:00 AMAll hands");
    expect([...document.querySelector('[data-ouro="tooltip"]')!.children].map((line) => plain(line.textContent))).toEqual(["10:00 – 11:00 AM", "All hands"]);
    await userEvent.unhover(bar);
    // A day has room: each shows its title and time like the person's own, in a wider lane.
    await rerender({ view: "day", events: [forum], backgroundEvents: [hands] });
    const parts = [...spokenAs("All hands").querySelectorAll(":scope > span:not([data-ouro-touch-target]) > span")].map((part) => plain(part.textContent));
    expect(parts).toEqual(["All hands", "10:00 – 11:00 AM"]);
    // A step off the page whatever its tone, with the tone on its start edge.
    const fill = getComputedStyle(spokenAs("All hands")).backgroundColor;
    expect([fill === getComputedStyle(titled("Architecture forum")).backgroundColor, fill === "rgba(0, 0, 0, 0)"]).toEqual([false, false]);
    expect(getComputedStyle(spokenAs("All hands")).borderInlineStartWidth).toBe("3px");
    expect([getComputedStyle(lanes()[0]!).borderInlineEndStyle, getComputedStyle(lanes()[0]!).borderInlineEndWidth]).toEqual(["solid", "0px"]);
    const lane = lanes()[0]!;
    // 40% of the day's column, at least 7rem.
    expect(Math.abs(lane.getBoundingClientRect().width - lane.parentElement!.clientWidth * 0.4)).toBeLessThan(1);
    await render({ view: "day", events: [forum], backgroundEvents: [hands], className: "h-[30rem] w-[20rem]" });
    expect(lanes()[1]!.offsetWidth).toBe(112);
    expect(titled("Architecture forum").getBoundingClientRect().left).toBeGreaterThanOrEqual(lane.getBoundingClientRect().right);
  });

  it("gives a day's lane 40% of a wide day, past 32rem, so a wide window has room to label each event", async () => {
    await render({ view: "day", events: [forum], backgroundEvents: [hands, review], className: "h-[30rem] w-[160rem]" });
    const lane = lanes()[0]!;
    expect(Math.abs(lane.getBoundingClientRect().width - lane.parentElement!.clientWidth * 0.4)).toBeLessThan(1);
    expect(lane.offsetWidth).toBeGreaterThan(32 * 16);
    expect(titled("Architecture forum").getBoundingClientRect().left).toBeGreaterThanOrEqual(lane.getBoundingClientRect().right);
  });

  it("gives a week's thin bar a hit area at least 24px square to a mouse from its top corner, without growing the bar", async () => {
    const short: TimeGridEvent = { id: "short", title: "Quick sync", start: at(10, "14:00"), end: at(10, "14:15") };
    const { rerender } = await render({ events: [standup], backgroundEvents: [early, short] });
    for (const title of ["Early sync", "Quick sync"]) {
      const bar = spokenAs(title);
      bar.scrollIntoView({ block: "center" });
      const box = bar.getBoundingClientRect();
      // The bar itself stays a slim press target in its share of the lane.
      expect(box.width).toBeLessThanOrEqual(12);
      expect(bar.querySelector<HTMLElement>("[data-ouro-time-grid-bar]")!.offsetWidth).toBe(4);
      const [x, y] = [box.left, box.top];
      const missed: string[] = [];
      for (let dx = 0.5; dx <= 23.5; dx += 2.5) {
        for (let dy = 0.5; dy <= 23.5; dy += 2.5) {
          if (document.elementFromPoint(x + dx, y + dy)?.closest("[data-ouro-event-key]") !== bar) missed.push(`${dx},${dy}`);
        }
      }
      expect(missed).toEqual([]);
    }
    // The person's own event beside a bar stays on top of the bar's hit area.
    await rerender({ events: [{ id: "own", title: "Own sync", start: at(10, "09:00"), end: at(10, "10:00") }], backgroundEvents: [early, short] });
    titled("Own sync").scrollIntoView({ block: "center" });
    const own = titled("Own sync").getBoundingClientRect();
    expect(own.left).toBeLessThan(spokenAs("Early sync").getBoundingClientRect().left + 24);
    expect(document.elementFromPoint(own.left + 2, own.top + 4)?.closest("[data-ouro-event-key]")).toBe(titled("Own sync"));
  });

  it("draws a day's background events too narrow to read as one count that opens their list", async () => {
    const crowd: TimeGridEvent[] = ["Engineering sync", "Evaluation review", "Search experiments", "Partner briefing"].map((title, index) => ({
      id: `crowd-${index}`,
      title,
      start: at(12, `09:${String(index * 10).padStart(2, "0")}`),
      end: at(12, index === 0 ? "10:20" : index === 3 ? "09:50" : "10:00"),
    }));
    const onEventSelect = vi.fn();
    // Starting as the block's last event ends, it is a stack of its own.
    const later = { ...hands, start: at(12, "10:20"), end: at(12, "11:30") };
    const narrow = { events: [forum], backgroundEvents: [...crowd, later], selectedId: "crowd-1", className: "h-[30rem] w-[20rem]", onEventSelect, stackLabel: (count: number) => `${count} crowd` };
    // A week draws each as a bar, however narrow.
    const { rerender } = await render({ ...narrow, view: "week" });
    const stack = () => document.querySelector<HTMLElement>('[data-ouro-part="stack"]');
    expect(stack()).toBeNull();
    // Four side by side in a day's 112px lane would be 28px each: one block with their count and time instead.
    await rerender({ ...narrow, view: "day" });
    await expect.poll(stack).not.toBeNull();
    expect(plain(stack()!.textContent)).toBe("4 crowd 9:00 – 10:20 AM");
    expect(stack()!.getAttribute("data-background")).toBe("");
    // No background event sits behind a background stack, so it spans the day.
    expect(stack()!.closest("li")!.style.insetInlineStart).toBe("");
    // From the first one's start to the last one's end.
    expect(hours(stack()!)).toEqual([9, 80 / 60]);
    // The block holds the selected event, so it says so; it is the Tab stop, as the first event in time.
    expect(stack()!.getAttribute("aria-current")).toBe("true");
    expect([stack()!.tabIndex, titled("Architecture forum").tabIndex]).toEqual([0, -1]);
    await expect.element(page.getByRole("button", { name: /^4 crowd/ })).toBeVisible();
    expect(crowd.map((event) => events().some((element) => (element.getAttribute("aria-label") ?? "").startsWith(`${event.title}, `)))).toEqual([false, false, false, false]);
    // All hands, alone at its time, keeps its own label.
    expect(spokenAs("All hands")).toBeDefined();
    // The arrow keys reach the block as one stop, in time order with the rest.
    titled("Architecture forum").focus();
    await press("{ArrowUp}");
    expect(document.activeElement).toBe(stack());
    // An arrow on the block moves on, not into its list, and takes the Tab stop with it.
    await press("{ArrowDown}");
    expect(document.activeElement).toBe(titled("Architecture forum"));
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect([stack()!.tabIndex, titled("Architecture forum").tabIndex]).toEqual([-1, 0]);
    // Focus on the block, by a click or the app, makes it the Tab stop again.
    await act(async () => stack()!.focus());
    expect([stack()!.tabIndex, titled("Architecture forum").tabIndex]).toEqual([0, -1]);
    // Enter opens their list, and choosing one tells the app, as a press on it would.
    await press("{Enter}");
    const menu = page.getByRole("menu");
    await expect.element(menu).toBeVisible();
    expect([...menu.element().querySelectorAll('[role="menuitem"]')].map((item) => plain(item.textContent))).toEqual([
      "Engineering sync 9:00 – 10:20 AM",
      "Evaluation review 9:10 – 10:00 AM",
      "Search experiments 9:20 – 10:00 AM",
      "Partner briefing 9:30 – 9:50 AM",
    ]);
    await userEvent.click(menu.getByRole("menuitem", { name: /^Search experiments/ }));
    expect(onEventSelect).toHaveBeenCalledWith(crowd[2], { element: stack(), background: true });
    // The same day grown wide enough to read each: each draws as before.
    await rerender({ ...narrow, view: "day", className: "h-[30rem] w-[90rem]" });
    await expect.poll(stack).toBeNull();
    expect(crowd.every((event) => events().some((element) => (element.getAttribute("aria-label") ?? "").startsWith(`${event.title}, `)))).toBe(true);
  });

  it("folds a stack when any of its events is too narrow, even beside one wide enough, and counts it in its own words by default", async () => {
    // Three columns: the long one and two short ones, then one that spreads over the two columns free beside it.
    const spread: TimeGridEvent[] = [
      { id: "long", title: "Long review", start: at(12, "09:00"), end: at(12, "11:00") },
      { id: "short-1", title: "Short one", start: at(12, "09:00"), end: at(12, "09:30") },
      { id: "short-2", title: "Short two", start: at(12, "09:00"), end: at(12, "09:30") },
      { id: "wide", title: "Wide one", start: at(12, "10:00"), end: at(12, "10:30") },
    ];
    // A 32rem grid leaves a lane of about 180px: 60px for each of three columns, 120px for one spread over two.
    await render({ view: "day", backgroundEvents: spread, className: "h-[30rem] w-[32rem]" });
    const stack = () => document.querySelector<HTMLElement>('[data-ouro-part="stack"]');
    await expect.poll(stack).not.toBeNull();
    expect(plain(stack()!.textContent)).toBe("4 events 9:00 – 11:00 AM");
    // None of its events is selected.
    expect(stack()!.hasAttribute("aria-current")).toBe(false);
    // Without onEventSelect, choosing one from the list does nothing more.
    await userEvent.click(stack()!);
    await userEvent.click(page.getByRole("menuitem", { name: /^Wide one/ }));
    await expect.poll(() => document.querySelector('[role="menu"]')).toBeNull();
  });

  it("takes the arrow keys through background events in time order with the rest", async () => {
    await render({ view: "day", events: [forum, focus], backgroundEvents: [hands, { ...review, start: at(12, "09:00") }] });
    // The person's own events come first in the page, each day's background lane after them.
    expect(events().map((element) => element.dataset.ouroEventKey)).toEqual(["0:forum", "0:focus", "bg:0:review", "bg:0:hands"]);
    expect(events().filter((element) => element.tabIndex === 0)).toEqual([spokenAs("Budget review")]);
    spokenAs("Budget review").focus();
    await press("{ArrowDown}");
    expect(document.activeElement).toBe(titled("Architecture forum"));
    await press("{ArrowDown}");
    expect(document.activeElement).toBe(spokenAs("All hands"));
    await press("{ArrowDown}");
    expect(document.activeElement).toBe(titled("Focus time"));
  });

  it("takes the person's own event first, then background events longest first, when they start together", async () => {
    const short: TimeGridEvent = { id: "short", title: "Quick sync", start: at(12, "10:00"), end: at(12, "10:30") };
    const long: TimeGridEvent = { id: "long", title: "Offsite prep", start: at(12, "10:00"), end: at(12, "11:30") };
    await render({ view: "day", events: [forum], backgroundEvents: [short, long] });
    const order = [titled("Architecture forum")];
    titled("Architecture forum").focus();
    for (let step = 0; step < 2; step++) {
      await press("{ArrowDown}");
      order.push(document.activeElement as HTMLElement);
    }
    expect(order).toEqual([titled("Architecture forum"), spokenAs("Offsite prep"), spokenAs("Quick sync")]);
  });

  it("draws a bar filled when busy, and outlined in its tone for every other status", async () => {
    const statuses = ["busy", "tentative", "free", "unanswered", "cancelled"] as const;
    await render({
      backgroundEvents: statuses.map((status, index) => ({ id: status, title: status, status, start: at(9 + index, "10:00"), end: at(9 + index, "11:00") })),
    });
    const looks = statuses.map((status) => {
      const swatch = getComputedStyle(events().find((element) => element.getAttribute("aria-label")!.startsWith(`${status}, `))!.querySelector("[data-ouro-time-grid-bar]")!);
      return [swatch.backgroundColor === "rgba(0, 0, 0, 0)", swatch.borderTopWidth, swatch.borderTopStyle];
    });
    expect(looks).toEqual([
      [false, "0px", "solid"],
      [true, "1px", "solid"],
      [true, "1px", "solid"],
      [true, "1px", "dashed"],
      [true, "1px", "dotted"],
    ]);
  });

  it("tells onEventSelect which element was pressed, and marks the one whose popover is open", async () => {
    const select = vi.fn();
    const { rerender } = await render({ events: [forum], backgroundEvents: [hands], onEventSelect: select });
    await userEvent.click(spokenAs("All hands"));
    expect(select).toHaveBeenLastCalledWith(hands, { element: spokenAs("All hands"), background: true });
    expect(spokenAs("All hands").tabIndex).toBe(0);
    expect(events().map((element) => element.getAttribute("aria-expanded"))).toEqual([null, null]);
    const before = getComputedStyle(spokenAs("All hands")).outlineStyle;
    await rerender({ events: [forum], backgroundEvents: [hands], onEventSelect: select, expandedId: "hands" });
    expect(events().map((element) => element.getAttribute("aria-expanded"))).toEqual([null, "true"]);
    expect(events().map((element) => element.getAttribute("aria-haspopup"))).toEqual([null, "dialog"]);
    expect([before, getComputedStyle(spokenAs("All hands")).outlineStyle]).toEqual(["none", "solid"]);
    expect(spokenAs("All hands").querySelector<HTMLElement>("[data-ouro-time-grid-bar]")!.offsetWidth).toBe(6);
    await rerender({ events: [forum], backgroundEvents: [hands], onEventSelect: select, expandedId: null });
    expect(events().map((element) => element.getAttribute("aria-expanded"))).toEqual([null, null]);
    expect(events().map((element) => element.getAttribute("aria-haspopup"))).toEqual([null, null]);
  });

  it("puts the app's summary under each day's header, where screen readers read it", async () => {
    const { grid, rerender } = await render({
      view: "work-week",
      events: [forum],
      renderDaySummary: (day) => (
        <span style={{ display: "block", height: day === "2026-03-12" ? 40 : 16 }}>{day === "2026-03-12" ? "3 meetings" : "Free"}</span>
      ),
    });
    const summaries = [...grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-summary]")];
    expect(summaries.map((cell) => [cell.getAttribute("role"), cell.getAttribute("aria-label"), cell.textContent, cell.closest("[aria-hidden]")])).toEqual([
      ["group", "Monday, March 9", "Free", null],
      ["group", "Tuesday, March 10", "Free", null],
      ["group", "Wednesday, March 11", "Free", null],
      ["group", "Thursday, March 12", "3 meetings", null],
      ["group", "Friday, March 13", "Free", null],
    ]);
    // Each sits in its day's column, under the date.
    const heads = [...grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-head] > [aria-hidden][class*='group/day']")];
    expect(summaries.map((cell, index) => [Math.round(cell.getBoundingClientRect().left), cell.getBoundingClientRect().top >= heads[index]!.getBoundingClientRect().bottom])).toEqual(
      heads.map((head) => [Math.round(head.getBoundingClientRect().left), true]),
    );
    const head = grid.querySelector<HTMLElement>("[data-ouro-time-grid-head]")!;
    await expect.poll(() => grid.style.getPropertyValue("--ouro-time-grid-head")).toBe(`${head.offsetHeight}px`);
    const tall = head.offsetHeight;
    await rerender({ view: "work-week", events: [forum] });
    expect(grid.querySelector("[data-ouro-time-grid-summary]")).toBeNull();
    expect(tall - head.offsetHeight).toBeGreaterThanOrEqual(40);
    expect(grid.style.getPropertyValue("--ouro-time-grid-head")).toBe("5.75rem");
  });
});

describe("TimeGrid day summaries", () => {
  it("reads the header's and the viewport's size once, not on every commit", async () => {
    const summary = (day: string) => <span style={{ display: "block", height: 16 }}>{day}</span>;
    const { grid, rerender } = await render({ view: "work-week", events: [forum], renderDaySummary: summary });
    const head = grid.querySelector<HTMLElement>("[data-ouro-time-grid-head]")!;
    const viewport = grid.querySelector<HTMLElement>("[data-scroll-viewport]")!;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
    const watch = watchLayoutReads();
    await rerender({ view: "work-week", events: [{ ...forum }], renderDaySummary: summary });
    await rerender({ view: "work-week", events: [{ ...forum }], renderDaySummary: (day) => summary(day) });
    watch.stop();
    expect(watch.reads.filter((read) => read.target === head || read.target === viewport)).toEqual([]);
  });
});

describe("TimeGrid memoized chrome", () => {
  it("draws the day summaries again only when a day or the summary changes, not on a render with the same props", async () => {
    const summary = vi.fn((day: string) => <span>{day}</span>);
    const events = [forum];
    const { rerender } = await render({ view: "work-week", events, renderDaySummary: summary });
    const drawn = summary.mock.calls.length;
    expect(drawn).toBeGreaterThan(0);
    await rerender({ view: "work-week", events, renderDaySummary: summary });
    expect(summary).toHaveBeenCalledTimes(drawn);
    await rerender({ view: "work-week", events, renderDaySummary: (day) => summary(day) });
    expect(summary.mock.calls.length).toBeGreaterThan(drawn);
  });

  it("commits nothing when an event that already holds the tab stop is pressed", async () => {
    let commits = 0;
    const { grid } = await render({ events: [forum] }, (tree) => <Profiler id="grid" onRender={() => commits++}>{tree}</Profiler>);
    const first = grid.querySelector<HTMLElement>("[data-ouro-event-key]")!;
    expect(first.tabIndex).toBe(0);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const before = commits;
    await act(async () => first.click());
    expect(commits).toBe(before);
  });

  it("follows the clock and the marked days when they change on a rerender", async () => {
    const { grid, rerender } = await render({ view: "day", now: at(12, "10:20"), markedDays: { "2026-03-12": { label: "Holiday" } } });
    const label = () => plain(grid.querySelector("[data-slot='time-grid-now-text']")!.textContent);
    const hours = () => [...grid.querySelectorAll("[data-ouro-time-grid-body] > [aria-hidden]:not([data-slot=time-grid-lines]) > span:not([data-ouro-time-grid-now-label])")].map((span) => plain(span.textContent));
    const marks = () => [...grid.querySelectorAll("[data-slot='time-grid-mark-label']")].map((span) => span.textContent);
    expect(label()).toBe("10:20");
    expect(marks()).toEqual(["Holiday"]);
    expect(hours()).toHaveLength(22);
    expect(hours()).not.toContain("10 AM");
    await rerender({ view: "day", now: at(12, "15:45"), markedDays: { "2026-03-12": { label: "Offsite" } } });
    expect(label()).toBe("3:45");
    expect(marks()).toEqual(["Offsite"]);
    expect(hours()).toHaveLength(22);
    expect(hours()).toContain("10 AM");
    expect(hours()).not.toContain("4 PM");
    await rerender({ view: "day", now: undefined, markedDays: { "2026-03-12": { label: "Offsite" } } });
    expect(hours()).toHaveLength(23);
  });
});

describe("TimeGrid mount reads", () => {
  it("measures a populated grid before writing its sizing, without another synchronous layout read", () => {
    const host = document.createElement("div");
    host.style.width = "1000px";
    document.body.append(host);
    const root = createRoot(host);
    const RealResizeObserver = globalThis.ResizeObserver;
    class SilentResizeObserver implements ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = SilentResizeObserver;
    onTestFinished(() => {
      globalThis.ResizeObserver = RealResizeObserver;
      root.unmount();
      host.remove();
    });

    const reads = watchLayoutReads();
    const setProperty = CSSStyleDeclaration.prototype.setProperty;
    let firstWrite = -1;
    vi.spyOn(CSSStyleDeclaration.prototype, "setProperty").mockImplementation(function (this: CSSStyleDeclaration, name, value, priority) {
      const grid = host.querySelector<HTMLElement>("[data-ouro='time-grid']");
      if (this === grid?.style && (name === "--ouro-time-grid-head" || name === "--ouro-time-grid-fill") && firstWrite < 0) firstWrite = reads.reads.length;
      setProperty.call(this, name, value, priority);
    });
    flushSync(() =>
      root.render(<TimeGrid {...base} view="week" hourHeight={3} style={{ height: 2200 }} events={[{ id: "early", title: "Early sync", start: at(12, "08:30"), end: at(12, "09:00") }]} renderDaySummary={() => <span>Free</span>} />),
    );
    reads.stop();

    const grid = host.querySelector<HTMLElement>("[data-ouro='time-grid']")!;
    expect(firstWrite).toBeGreaterThanOrEqual(0);
    expect(reads.reads.slice(firstWrite).filter((read) => read.target instanceof Element && grid.contains(read.target)).map((read) => read.name)).toEqual([]);
    expect(host.querySelector<HTMLElement>("[data-ouro-event-key] > span > span[style]")?.style.getPropertyValue("--ouro-lines")).toBe("2");
  });

  it("fills its room after it mounts", async () => {
    const host = document.createElement("div");
    host.style.cssText = "height: 400px; display: flex; flex-direction: column";
    document.body.append(host);
    const root = createRoot(host);
    onTestFinished(() => {
      root.unmount();
      host.remove();
    });
    flushSync(() => root.render(<TimeGrid label="Team calendar" date="2026-03-12" view="work-week" events={[]} />));
    const grid = host.querySelector<HTMLElement>("[data-ouro='time-grid']")!;
    await expect.poll(() => grid.style.getPropertyValue("--ouro-time-grid-fill")).not.toBe("");
  });
});

describe("TimeGrid day summaries added later", () => {
  it("measures the header once summaries appear on a grid that opened without them", async () => {
    const { grid, rerender } = await render({ view: "work-week", events: [forum] });
    await rerender({ view: "work-week", events: [forum], renderDaySummary: () => <span style={{ display: "block", height: 40 }}>Free</span> });
    const head = grid.querySelector<HTMLElement>("[data-ouro-time-grid-head]")!;
    await expect.poll(() => grid.style.getPropertyValue("--ouro-time-grid-head")).toBe(`${head.offsetHeight}px`);
  });
});

describe("TimeGrid label in name", () => {
  // What a speech-input user can say to press an event must be in its name (WCAG 2.5.3, Label in
  // Name). axe's label-content-name-mismatch joins the text nodes a control shows with nothing
  // between them, so lines a column stacks run together ("Standup9:30 AM") unless a space parts them.
  async function labelInName(node: Element): Promise<string[]> {
    const result = await axe.run({ include: [node] }, { runOnly: ["label-content-name-mismatch"], resultTypes: ["violations", "incomplete"] });
    return [...result.violations, ...result.incomplete].flatMap((rule) => rule.nodes.map(() => rule.id));
  }
  const day: TimeGridEvent[] = [
    { id: "short", title: "Standup", start: at(12, "09:30"), end: at(12, "09:45") },
    { id: "hour", title: "Design review", start: at(12, "13:00"), end: at(12, "14:00"), description: "Room 2" },
    { id: "long", title: "Launch rehearsal", start: at(12, "15:00"), end: at(12, "16:30"), description: "Room 4" },
    { id: "unanswered", title: "Architecture forum + prep", start: at(12, "10:00"), end: at(12, "11:00"), status: "unanswered" },
    { id: "holiday", title: "Holiday", start: "2026-03-12" },
  ];

  it("shows each event's lines as words its name holds in order, on one line, two or three", async () => {
    await render({ view: "day", events: day });
    const shown = events().filter((event) => !event.hasAttribute("data-background"));
    expect(shown).toHaveLength(day.length);
    for (const event of shown) expect(await labelInName(event), event.getAttribute("aria-label")!).toEqual([]);
    expect(plain(titled("Launch rehearsal").textContent)).toBe("Launch rehearsal 3:00 – 4:30 PM Room 4");
    expect(plain(titled("Architecture forum + prep").textContent)).toBe("Architecture forum + prep 10:00 – 11:00 AM");
  });

  it("the same event with its lines run together fails the rule, so the check can fail", async () => {
    await render({ view: "day", events: day });
    await expect.poll(() => viewport().scrollTop).toBeGreaterThan(0);
    const event = titled("Launch rehearsal");
    for (const node of [...event.querySelectorAll("span")].flatMap((span) => [...span.childNodes])) if (node.nodeType === Node.TEXT_NODE && !node.textContent!.trim()) node.remove();
    expect(plain(event.textContent)).toBe("Launch rehearsal3:00 – 4:30 PMRoom 4");
    expect(await labelInName(event)).toEqual(["label-content-name-mismatch"]);
  });
});

describe("TimeGrid slot preview", () => {
  // The preview follows a mouse over an empty slot (#324): the audit passes with it showing, in
  // both schemes, and its text never draws under an event.
  afterEach(() => document.documentElement.classList.remove("dark"));

  const preview = (grid: HTMLElement) => grid.querySelector<HTMLElement>("[data-ouro-time-grid-slot]");
  const previewText = (grid: HTMLElement) => (preview(grid) ? plain(preview(grid)!.textContent) : null);
  /** Moves the real mouse to a minute of a day's column; returns the point, in the viewport. */
  async function hover(grid: HTMLElement, minutes: number, day = 0) {
    const slots = grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-slots]")[day]!;
    const position = { x: slots.offsetWidth / 2, y: (slots.offsetHeight * minutes) / 1440 };
    await userEvent.hover(slots, { position });
    const box = slots.getBoundingClientRect();
    return { x: box.left + position.x, y: box.top + position.y, slots };
  }
  /** The box of the text a preview draws, which a reader must see clear of every event. */
  const textBox = (element: HTMLElement) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect();
  };
  const meets = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  it.each(["light", "dark"] as const)("passes the audit with the preview showing over an empty slot (%s)", async (scheme) => {
    document.documentElement.classList.toggle("dark", scheme === "dark");
    const late: TimeGridEvent = { id: "late", title: "Late review", start: at(12, "13:00"), end: at(12, "14:00"), status: "unanswered" };
    const { host, grid } = await render({ view: "day", events: [late], onSlotSelect: vi.fn() });
    await hover(grid, 9 * 60 + 15);
    await expect.poll(() => previewText(grid)).toBe("9:00 AM");
    expect(describeFindings(await audit({ include: [host] }))).toBe("");
  });

  it("shows the preview clear of an event that ends where its slot starts, or starts where it ends", async () => {
    const earlier: TimeGridEvent = { id: "earlier", title: "Standup", start: at(12, "09:00"), end: at(12, "10:00") };
    const later: TimeGridEvent = { id: "later", title: "Late review", start: at(12, "10:30"), end: at(12, "11:00") };
    const { grid } = await render({ view: "day", events: [earlier, later], onSlotSelect: vi.fn() });
    await hover(grid, 10 * 60 + 5);
    await expect.poll(() => previewText(grid)).toBe("10:00 AM");
    for (const event of events()) expect(meets(textBox(preview(grid)!), event.getBoundingClientRect())).toBe(false);
  });

  it("shows no preview where one of the person's own events would cover the slot, and shows one again once the pointer is clear", async () => {
    const covering: TimeGridEvent = { id: "covering", title: "Design review", start: at(12, "10:10"), end: at(12, "11:00") };
    const { grid } = await render({ view: "day", events: [covering], onSlotSelect: vi.fn() });
    await hover(grid, 9 * 60 + 15);
    await expect.poll(() => previewText(grid)).toBe("9:00 AM");
    // The slot from 10:00 to 10:30 is where the event starts at 10:10, so its text would sit under the card.
    const point = await hover(grid, 10 * 60 + 5);
    expect(document.elementFromPoint(point.x, point.y)).toBe(point.slots);
    await expect.poll(() => previewText(grid)).toBeNull();
    await hover(grid, 9 * 60 + 15);
    await expect.poll(() => previewText(grid)).toBe("9:00 AM");
  });

  it.each(["ltr", "rtl"] as const)("shows the preview past the background lane where a background event covers the slot (%s)", async (direction) => {
    // The lane sits at the day's start, which is the right in a right-to-left page; the preview starts past it there too.
    if (direction === "rtl") {
      document.documentElement.dir = "rtl";
      onTestFinished(() => {
        document.documentElement.dir = "";
      });
    }
    const busy: TimeGridEvent = { id: "busy", title: "Room booked", start: at(12, "10:10"), end: at(12, "11:00") };
    const { grid } = await render({ view: "day", backgroundEvents: [busy], onSlotSelect: vi.fn() });
    const slots = grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-slots]")[0]!;
    const lane = slots.parentElement!.querySelector<HTMLElement>("[data-ouro-time-grid-background]")!;
    // The point is over the slot's empty part past the lane, where a pointer can reach it.
    const point = await hover(grid, 10 * 60 + 5);
    expect(document.elementFromPoint(point.x, point.y)).toBe(slots);
    await expect.poll(() => previewText(grid)).toBe("10:00 AM");
    const box = preview(grid)!.getBoundingClientRect();
    const laneBox = lane.getBoundingClientRect();
    if (direction === "ltr") expect(box.left).toBeGreaterThanOrEqual(laneBox.right);
    else expect(box.right).toBeLessThanOrEqual(laneBox.left);
    const text = textBox(preview(grid)!);
    for (const bar of grid.querySelectorAll<HTMLElement>("[data-background]")) expect(meets(text, bar.getBoundingClientRect())).toBe(false);
  });

  it("starts the preview past the lane only in a slot a background event shares", async () => {
    const early: TimeGridEvent = { id: "early", title: "Room booked", start: at(12, "10:00"), end: at(12, "11:00") };
    const late: TimeGridEvent = { id: "late", title: "Room held", start: at(12, "15:00"), end: at(12, "16:00") };
    const { grid } = await render({ view: "day", backgroundEvents: [early, late], onSlotSelect: vi.fn() });
    const slots = grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-slots]")[0]!;
    const inset = () => preview(grid)!.getBoundingClientRect().left - slots.getBoundingClientRect().left;
    await hover(grid, 10 * 60 + 5);
    await expect.poll(() => previewText(grid)).toBe("10:00 AM");
    const past = inset();
    expect(past).toBeGreaterThan(50);
    // Where the background event ends, or has not begun, the slot has the day's width.
    await hover(grid, 11 * 60 + 5);
    await expect.poll(() => previewText(grid)).toBe("11:00 AM");
    expect(inset()).toBeLessThan(past);
    await hover(grid, 9 * 60 + 35);
    await expect.poll(() => previewText(grid)).toBe("9:30 AM");
    expect(inset()).toBeLessThan(past);
  });

  it("keeps the preview of a day that no event covers, beside another day's event", async () => {
    const other: TimeGridEvent = { id: "other", title: "Design review", start: at(12, "10:10"), end: at(12, "11:00") };
    const { grid } = await render({ view: "week", events: [other], onSlotSelect: vi.fn() });
    await hover(grid, 10 * 60 + 5, 5);
    await expect.poll(() => previewText(grid)).toBe("10:00 AM");
  });

  it("gives other days their full hover preview while today's clears the now marker", async () => {
    const { grid } = await render({ view: "week", onSlotSelect: vi.fn() });
    const days = [...grid.querySelectorAll<HTMLElement>("[data-ouro-time-grid-slots]")];
    const inset = (day: number) => days[day]!.querySelector<HTMLElement>("[data-ouro-time-grid-slot]")!.getBoundingClientRect().left - days[day]!.getBoundingClientRect().left;
    await hover(grid, 10 * 60 + 41, 4);
    await expect.poll(() => days[4]!.querySelector("[data-ouro-time-grid-slot]") !== null).toBe(true);
    const todayInset = inset(4);
    await hover(grid, 10 * 60 + 41, 5);
    await expect.poll(() => days[5]!.querySelector("[data-ouro-time-grid-slot]") !== null).toBe(true);
    expect(todayInset - inset(5)).toBeGreaterThanOrEqual(4);
  });
});

describe("TimeGridNav", () => {
  const mountNav = () => {
    const onDateChange = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const show = (view: "day" | "week") => act(async () => root.render(<TimeGridNav date="2026-03-12" view={view} timeZone={zone} onDateChange={onDateChange} />));
    return { onDateChange, root, show };
  };

  it("draws Today with the quiet outline of a secondary button, not a tinted border", async () => {
    const { show } = mountNav();
    await show("week");
    const probe = document.createElement("div");
    document.body.append(probe);
    mounted.push(probe);
    const quiet = createRoot(probe);
    roots.push(quiet);
    await act(async () => quiet.render(<Button variant="outline" tone="secondary" size="sm">Quiet</Button>));
    const border = (name: string) => getComputedStyle(Array.from(document.querySelectorAll("button")).find((button) => button.textContent === name)!).borderColor;
    expect(border("Today")).toBe(border("Quiet"));
  });

  it("draws Previous and Next as named chevron icons, each tooltip saying its words and its key", async () => {
    const { show } = mountNav();
    await show("week");
    // Previous and Next are icons, named for screen readers; each tooltip says its words and its key.
    expect(["Previous week", "Next week"].map((name) => page.getByRole("button", { name }).element().querySelector("svg") !== null)).toEqual([true, true]);
    expect(["Today", "Previous week", "Next week"].map((name) => page.getByRole("button", { name, exact: true }).element().getAttribute("data-variant"))).toEqual(["outline", "plain", "plain"]);
    // A chevron back and one forward.
    expect(["Previous week", "Next week"].map((name) => page.getByRole("button", { name }).element().querySelector("path")!.getAttribute("d"))).toEqual(["M10 3.5L5.5 8l4.5 4.5", "M6 3.5L10.5 8 6 12.5"]);
    const tipFor = async (name: string) => {
      await userEvent.hover(page.getByRole("button", { name, exact: true }));
      await expect.poll(() => [...document.querySelectorAll('[data-ouro="tooltip"]')].find((tip) => tip.textContent!.startsWith(name))).toBeDefined();
      const tip = [...document.querySelectorAll('[data-ouro="tooltip"]')].find((element) => element.textContent!.startsWith(name))!;
      return plain(tip.querySelector('[data-ouro="kbd"]')!.textContent).replace(/ /g, "");
    };
    expect(await tipFor("Today")).toMatch(/^(⌥|Alt).*(⇧|Shift).*Y$/);
    expect(await tipFor("Previous week")).toMatch(/^(⌥|Alt).*↑/);
    expect(await tipFor("Next week")).toMatch(/^(⌥|Alt).*↓/);
    expect(warnings()).toEqual([]);
  });

  it("moves the date by the view's day or week and to today", async () => {
    const { onDateChange, show } = mountNav();
    await show("week");
    await userEvent.click(page.getByRole("button", { name: "Next week" }));
    await userEvent.click(page.getByRole("button", { name: "Previous week" }));
    await userEvent.click(page.getByRole("button", { name: "Today" }));
    expect(onDateChange.mock.calls.map((call) => call[0])).toEqual(["2026-03-19", "2026-03-05", zonedClock(zone).at(Date.now()).day]);
    onDateChange.mockClear();
    await show("day");
    await userEvent.click(page.getByRole("button", { name: "Next day" }));
    await userEvent.click(page.getByRole("button", { name: "Previous day" }));
    expect(onDateChange.mock.calls.map((call) => call[0])).toEqual(["2026-03-13", "2026-03-11"]);
  });

  it("disables Today, Previous and Next while disabled, so the date stays where it is", async () => {
    const { onDateChange, root } = mountNav();
    await act(async () => root.render(<TimeGridNav date="2026-03-12" onDateChange={onDateChange} disabled />));
    for (const name of ["Today", "Previous week", "Next week"]) {
      const button = page.getByRole("button", { name }).element() as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      button.click();
    }
    expect(onDateChange).not.toHaveBeenCalled();
  });

  it("takes its own labels and warns about an appearance class", async () => {
    const { onDateChange, root } = mountNav();
    await act(async () => root.render(<TimeGridNav date="2026-03-12" onDateChange={onDateChange} labels={{ today: "Heute", previous: "Vorherige Woche", next: "Nächste Woche" }} />));
    await expect.element(page.getByRole("button", { name: "Nächste Woche" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Heute" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Vorherige Woche" })).toBeVisible();
    // Layout classes only: an appearance class says so in development.
    await act(async () => root.render(<TimeGridNav date="2026-03-12" onDateChange={onDateChange} className="bg-red-500" />));
    expect(warnings().join(" ")).toContain('[ouro-ui] TimeGridNav: "bg-red-500" sets appearance, and className is for layout only. Fix: remove "bg-red-500"; TimeGridNav draws Ouro\'s own buttons.');
  });
});

describe("TimeGrid beside a resizing handle", () => {
  it("measures once when the drag ends, not on each frame of it", async () => {
    let commits = 0;
    await render({ view: "week", events: [{ id: "a", title: "Standup", start: at(12, "09:00"), end: at(12, "10:00") }], className: "h-[24rem]" }, (grid) => (
      <div style={{ height: "384px" }}>
        <Resizable>
          <ResizablePanel label="Notes" defaultSize={20} minSize={10} maxSize={60}>
            Notes
          </ResizablePanel>
          <ResizableHandle />
          <ResizablePanel label="Week">
            <Profiler id="grid" onRender={() => commits++}>
              {grid}
            </Profiler>
          </ResizablePanel>
        </Resizable>
      </div>
    ));
    const handle = document.querySelector<HTMLElement>('[role="separator"]')!;
    const dayWidth = () => document.querySelector<HTMLElement>("[data-ouro-time-grid-day]")!.getBoundingClientRect().width;
    const before = dayWidth();
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const during: number[] = [];
    const watch = new MutationObserver(() => during.push(commits));
    watch.observe(handle.closest("[data-ouro=resizable]")!, { attributes: true, attributeFilter: ["data-ouro-resizing"] });
    await commands.drag({ from: [x, y], to: [x + 200, y], steps: 12, durationMs: 400 });
    watch.disconnect();
    await expect.poll(() => dayWidth()).toBeLessThan(before);
    // The drag's own frames re-render the grid for nothing it shows; what its size settles at is read once at the end.
    expect(during).toHaveLength(2);
    expect(during[1]! - during[0]!).toBe(0);
    expect(commits - during[1]!).toBeLessThanOrEqual(3);
  });

  it("skips the synchronous day layout read while mounted inside an inert ancestor, leaving only the observer's", async () => {
    const origRect = HTMLElement.prototype.getBoundingClientRect;
    const readsOf = async (inert: boolean) => {
      let dayReads = 0;
      HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
        if (this.hasAttribute("data-ouro-time-grid-day")) dayReads++;
        return origRect.call(this);
      };
      try {
        await render(
          { view: "week", events: [{ id: "a", title: "Standup", start: at(12, "09:00"), end: at(12, "10:00") }], className: "h-[24rem]" },
          (grid) => <div {...(inert ? { inert: true } : {})} style={{ height: "384px" }}>{grid}</div>,
        );
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return dayReads;
      } finally {
        HTMLElement.prototype.getBoundingClientRect = origRect;
      }
    };
    const visible = await readsOf(false);
    await act(async () => roots.splice(0).forEach((root) => root.unmount()));
    const hidden = await readsOf(true);
    expect(hidden).toBeLessThan(visible);
  });
});

describe("TimeGrid bottom edge", () => {
  it("draws a hairline under the scroller while hours are hidden below, and none once the end is reached", async () => {
    await render();
    const scroller = viewport();
    await expect.poll(() => scroller.hasAttribute("data-overflow-y-end")).toBe(true);
    expect(getComputedStyle(scroller).boxShadow).toMatch(/0px -1px 0px 0px inset|inset 0px -1px 0px 0px/);
    scroller.scrollTop = scroller.scrollHeight;
    await expect.poll(() => scroller.hasAttribute("data-overflow-y-end")).toBe(false);
    expect(getComputedStyle(scroller).boxShadow).toBe("none");
  });
});
