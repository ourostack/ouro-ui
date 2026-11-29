import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import TimeGridDemo from "./time-grid.demo";

describe("TimeGridDemo", () => {
  it.each([
    ["Sunday", new Date(2026, 10, 29, 10)],
    ["Monday", new Date(2026, 10, 30, 10)],
    ["Saturday", new Date(2026, 10, 28, 10)],
    ["Sunday across a month", new Date(2026, 4, 31, 10)],
  ])("shows the work week's events on %s", async (_day, date) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(date);
    const host = document.createElement("div");
    host.style.width = "1200px";
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(<TimeGridDemo />));
      const events = [...host.querySelectorAll('[data-ouro-part="event"]')];
      expect(events.some((event) => event.textContent?.includes("Standup"))).toBe(true);
    } finally {
      await act(async () => root.unmount());
      host.remove();
      vi.useRealTimers();
    }
  });
});
