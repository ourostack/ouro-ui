import type { ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import CalendarPageDemo from "../calendar-demo";
import CalendarDemo from "./calendar.demo";
import DatePickerDemo from "./date-picker.demo";
import TimeGridDemo from "./time-grid.demo";

const demos: [string, ComponentType][] = [
  ["Calendar", CalendarDemo],
  ["DatePicker", DatePickerDemo],
  ["TimeGrid", TimeGridDemo],
  ["the calendar page", CalendarPageDemo],
];

const days: [string, Date][] = [
  ["a Saturday", new Date(2026, 10, 28, 10)],
  ["a Sunday", new Date(2026, 10, 29, 10)],
  ["the year's last Sunday", new Date(2026, 11, 27, 23, 30)],
  ["the year's last day", new Date(2026, 11, 31, 10)],
  ["the new year's first day", new Date(2027, 0, 1, 0, 5)],
];

describe("date-dependent demos", () => {
  it.each(demos.flatMap(([name, Demo]) => days.map(([day, date]) => [name, day, Demo, date] as const)))("%s mounts on %s", async (_name, _day, Demo, date) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(date);
    const host = document.createElement("div");
    host.style.width = "1200px";
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(<Demo />));
      expect(host.querySelector("[data-ouro]")).not.toBeNull();
    } finally {
      await act(async () => root.unmount());
      host.remove();
      vi.useRealTimers();
    }
  });

  it("the time grid shows its work week's events on every one of those days", async () => {
    for (const [, date] of days) {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(date);
      const host = document.createElement("div");
      host.style.width = "1200px";
      document.body.append(host);
      const root = createRoot(host);
      try {
        await act(async () => root.render(<TimeGridDemo />));
        const titles = [...host.querySelectorAll('[data-ouro-part="event"]')].map((event) => event.textContent ?? "");
        expect(titles.some((text) => text.includes("Standup")), String(date)).toBe(true);
      } finally {
        await act(async () => root.unmount());
        host.remove();
        vi.useRealTimers();
      }
    }
  });
});
